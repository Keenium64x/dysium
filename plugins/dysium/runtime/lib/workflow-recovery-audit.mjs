import { readdir, readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { createHash } from "node:crypto"
import { validateWorkPlanLedger, summarizeLedger, classifyGateVerdict } from "./work-plan.mjs"
import { inspectArtifactEvidence } from "./artifact-evidence.mjs"
import { exists } from "./io.mjs"

// =============================================================================
// region CROSS-PROJECT WORKFLOW AUDIT
// =============================================================================

// Read records individually. One invalid historical record must not make every
// open plan disappear from resume, which the old catch(() => []) allowed.
export async function inspectWorkLedgerFiles(projectRoot) {
  const directory = resolve(projectRoot, ".desyium/work")
  if (!await exists(directory)) return { records: [], errors: [] }
  const records = [], errors = []
  for (const name of (await readdir(directory)).filter(name => name.endsWith(".json")).sort()) {
    const path = resolve(directory, name)
    try {
      const content = await readFile(path, "utf8")
      const ledger = JSON.parse(content)
      const validation = validateWorkPlanLedger(ledger)
      records.push({ path, fingerprint: createHash("sha256").update(content).digest("hex"), ledger, validation })
      if (validation.length) errors.push({ file: name, id: ledger.id, errors: validation })
    } catch (error) { errors.push({ file: name, errors: [error.message] }) }
  }
  return { records, errors }
}

export function summarizeAuditedWork(record) {
  const { ledger, validation } = record
  if (!Array.isArray(ledger.stations)) return { id: ledger.id, valid: false, finished: false, errors: validation }
  const summary = summarizeLedger(ledger)
  return { ...summary, valid: validation.length === 0, finished: validation.length === 0 && summary.finished,
    claimedFinished: summary.finished, errors: validation }
}

export async function auditProjectWorkflow(projectRoot) {
  const inspected = await inspectWorkLedgerFiles(projectRoot)
  const findings = inspected.errors.map(row => ({ kind: "invalid-ledger", ...row }))
  let closed = 0, userGates = 0, missingCycles = 0, unacceptedVerdicts = 0, missingPrinciples = 0, absentArtifacts = 0
  for (const { ledger } of inspected.records) {
    for (const station of ledger.stations ?? []) {
      if (station.status !== "complete") continue
      closed++
      const location = { work: ledger.id, station: station.id }
      if (!station.plan || !station.evaluation || !station.review) {
        missingCycles++; findings.push({ kind: "missing-cycle", ...location, missing: ["plan", "evaluation", "review"].filter(key => !station[key]) })
      }
      if (station.gate === "user-inspection") {
        userGates++
        const classification = classifyGateVerdict(station.gateVerdict)
        if (classification !== "substantive") {
          unacceptedVerdicts++; findings.push({ kind: "unaccepted-gate", ...location, classification, quote: station.gateVerdict ?? null })
        }
      }
      if (station.principleStation && !(station.principles?.appliedInvariants?.length && station.principles?.rejectionChecks?.length)) {
        missingPrinciples++; findings.push({ kind: "unrecorded-principles", ...location, principleStation: station.principleStation })
      }
      try {
        const artifact = await inspectArtifactEvidence(projectRoot, { ...station, planId: ledger.planId })
        if (artifact.checkable && !artifact.satisfied) {
          absentArtifacts++; findings.push({ kind: "unproduced-artifact", ...location, artifact })
        }
      } catch (error) { findings.push({ kind: "artifact-inspection-error", ...location, error: error.message }) }
    }
  }
  return { schemaVersion: 1, projectRoot: resolve(projectRoot), inspectedAt: new Date().toISOString(),
    readOnly: true, summary: { ledgers: inspected.records.length, invalidLedgers: inspected.errors.length, closed, userGates,
      missingCycles, unacceptedVerdicts, missingPrinciples, absentArtifacts }, findings,
    work: inspected.records.map(summarizeAuditedWork),
    limitation: "This audits recorded workflow and canonical artifacts. Substantive text is not authenticated user approval; file presence is not proof of a working feature." }
}

// endregion CROSS-PROJECT WORKFLOW AUDIT
