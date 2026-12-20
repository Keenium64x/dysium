import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region OPERATOR LEARNING EVIDENCE
// =============================================================================

export const requiredLearningStations = [
  "project-orientation",
  "brand-discovery",
  "brand-interpretation",
  "complete-theme",
  "executable-foundation",
  "component-primitive-selection",
  "foundation-proof",
  "page-block-architecture",
  "block-production",
  "cross-block-composition",
  "context-restoration",
  "product-validation",
  "design-acceptance",
  "contribution-decision"
]

export const learningLedgerPath = (projectRoot) => resolveInside(projectRoot, ".desyium/learning.json")

const hasDecisionEvidence = (entry) => Boolean(entry?.decision && entry?.rejectedAlternative && entry?.observedResult && entry?.lesson && (!(["fail", "recovered"].includes(entry?.result)) || entry?.correctiveLesson))

export const validateLearningEntry = (entry, { allowLegacy = false } = {}) => {
  const errors = []
  if (!requiredLearningStations.includes(entry?.station)) errors.push(`learning: unknown station ${entry?.station}`)
  if (!entry?.command) errors.push("learning: command is required")
  if (!entry?.artifact) errors.push("learning: artifact or evidence path is required")
  if (!new Set(["pass", "fail", "recovered"]).has(entry?.result)) errors.push("learning: result must be pass, fail, or recovered")
  if (!entry?.lesson) errors.push("learning: lesson is required")
  if (!allowLegacy) {
    if (!entry?.decision) errors.push("learning: design or implementation decision is required")
    if (!entry?.rejectedAlternative) errors.push("learning: rejectedAlternative is required")
    if (!entry?.observedResult) errors.push("learning: observedResult is required")
    if (["fail", "recovered"].includes(entry?.result) && !entry?.correctiveLesson) errors.push("learning: correctiveLesson is required for fail or recovered evidence")
  }
  return errors
}

export const validateLearningLedger = (ledger, { requireCoverage = false } = {}) => {
  const errors = []
  if (ledger?.schemaVersion !== 1 || !Array.isArray(ledger?.entries)) return ["learning: invalid ledger contract"]
  ledger.entries.forEach((entry, index) => errors.push(...validateLearningEntry(entry, { allowLegacy: true }).map((error) => `entry ${index + 1}: ${error}`)))
  if (requireCoverage) {
    const proven = new Set(ledger.entries.filter((entry) => ["pass", "recovered"].includes(entry.result) && hasDecisionEvidence(entry)).map((entry) => entry.station))
    for (const station of requiredLearningStations) if (!proven.has(station)) errors.push(`learning: station has no successful evidence: ${station}`)
  }
  return errors
}

export const loadLearningLedger = async (projectRoot) => {
  const path = learningLedgerPath(projectRoot)
  return await exists(path) ? readJson(path) : { schemaVersion: 1, entries: [] }
}

export const recordLearningEvidence = async (projectRoot, entry) => {
  const errors = validateLearningEntry(entry)
  if (errors.length) throw new Error(errors.join("\n"))
  const ledger = await loadLearningLedger(projectRoot)
  const recorded = { id: ledger.entries.length + 1, recordedAt: new Date().toISOString(), ...entry }
  const next = { schemaVersion: 1, entries: [...ledger.entries, recorded] }
  await writeJson(learningLedgerPath(projectRoot), next)
  return recorded
}

export const learningCoverage = (ledger) => {
  const proven = new Set(ledger.entries.filter((entry) => ["pass", "recovered"].includes(entry.result) && hasDecisionEvidence(entry)).map((entry) => entry.station))
  return requiredLearningStations.map((station) => ({ station, ready: proven.has(station), evidence: ledger.entries.filter((entry) => entry.station === station).length }))
}

// endregion OPERATOR LEARNING EVIDENCE
