import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { resolve, isAbsolute, relative, sep } from "node:path"
import { createHash } from "node:crypto"
import { resolveProjectAuthority, inspectProductProjections, refreshProductProjections } from "./product-map-memory.mjs"
import { hashProductValue, productSourceBinding, productObjectRef } from "./product-map.mjs"
import { readProductMap, inspectPublicationRecovery, inspectProductBindingRequirement, resolveCurrentProductGuard, readRetainedProductSource } from "./product-map-store.mjs"
import { checkProductBinding } from "./product-map-impact.mjs"
import { readQuestionWork } from "./question-workflow-store.mjs"
import { assertQuestionPacketDefinitionCurrent } from "./question-workflow.mjs"
import { nextQuestionAction } from "./question-workflow-next.mjs"
import { blueprintWork } from "./product-map-blueprint.mjs"
import { validateWorkPlanLedger } from "./work-plan.mjs"

// =============================================================================
// region OPERATIONAL RESTORATION
// =============================================================================

const issue = (code, path, message) => ({ code, path, message })
const hashBytes = value => createHash("sha256").update(value).digest("hex")
const meaningful = value => typeof value === "string" && Boolean(value.trim())
const sameValue = (left, right) => hashProductValue(left) === hashProductValue(right)
const quote = value => JSON.stringify(value)
const command = (operation, root) => `desyium ${operation} --cwd ${quote(root)}`
const readJson = path => JSON.parse(readFileSync(path, "utf8"))
const canonicalPath = path => existsSync(path) ? realpathSync.native(resolve(path)) : resolve(path)
const within = (root, path) => { const part = relative(canonicalPath(root), path); return part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part) }

function jsonPaths(directory) {
  try { return readdirSync(directory).filter(name => name.endsWith(".json")).sort().map(name => resolve(directory, name)) }
  catch (error) { if (error.code === "ENOENT") return []; throw error }
}

function inspectLedgers(root) {
  const records = [], blockers = []
  for (const path of jsonPaths(resolve(root, ".desyium/work"))) {
    try {
      const ledger = readJson(path), errors = validateWorkPlanLedger(ledger)
      if (errors.length) throw new Error(errors.join("; "))
      records.push({ ...ledger, path, ownerRoot: root })
    } catch (error) { blockers.push(issue("AUTHORITY_CONFLICT", path, `Operational ledger requires recovery: ${error.message}`)) }
  }
  return { records, blockers }
}

function inspectQuestionRecords(root, ledgers) {
  const records = [], blockers = []
  let active = null
  for (const path of jsonPaths(resolve(root, ".desyium/question-workflow"))) {
    try {
      if (path.includes(`${process.platform === "win32" ? "\\" : "/"}active${process.platform === "win32" ? "\\" : "/"}`)) continue
      if (path.endsWith(`${process.platform === "win32" ? "\\" : "/"}active.json`)) {
        active = readJson(path)
        if (!["workId", "packetId", "sessionId", "actor", "projectRoot"].every(key => meaningful(active[key]))
          || canonicalPath(active.projectRoot) !== canonicalPath(root)) throw new Error("Active invocation metadata does not name this operational owner")
        continue
      }
      const workId = path.slice(path.lastIndexOf(process.platform === "win32" ? "\\" : "/") + 1, -5)
      const work = readQuestionWork(root, workId), action = nextQuestionAction(work)
      const stations = ledgers.flatMap(ledger => ledger.stations.filter(station => station.questionWork?.id === work.id)
        .map(station => ({ ledgerId: ledger.id, ledgerPath: ledger.path, stationId: station.id, status: station.status,
          revision: station.questionWork.revision, order: station.order, nextStationId: ledger.stations.find(row => row.status === "pending")?.id ?? null })))
      if (stations.length > 1) blockers.push(issue("AUTHORITY_CONFLICT", path, "Question work is attached to multiple operational stations"))
      if (stations.some(station => station.revision !== work.revision)) blockers.push(issue("STALE_INPUT", path, "Question station binding is stale"))
      records.push({ id: work.id, revision: work.revision, ownerRoot: root, path, request: work.request,
        productBinding: work.productBinding ?? null, bindingRequirement: work.productBindingRequirement ?? null,
        action, station: stations.length === 1 ? stations[0] : null, work })
    } catch (error) { blockers.push(issue("AUTHORITY_CONFLICT", path, `Question work requires recovery: ${error.message}`)) }
  }
  if (active && !records.some(row => row.id === active.workId && row.work.packets[active.packetId])) blockers.push(issue("AUTHORITY_CONFLICT", "active.json", "Active invocation refers to missing question work or packet"))
  return { records, blockers, active }
}

function inspectOperationalWork(authority, consumerRoot) {
  const roots = [...new Set([authority.authorityRoot, ...authority.repositories.filter(row => row.role === "active").map(row => canonicalPath(row.root)), canonicalPath(consumerRoot)])]
  const ledgers = [], questions = [], blockers = [], active = []
  for (const root of roots) {
    const inspectedLedgers = inspectLedgers(root)
    const inspectedQuestions = inspectQuestionRecords(root, inspectedLedgers.records)
    ledgers.push(...inspectedLedgers.records); questions.push(...inspectedQuestions.records)
    blockers.push(...inspectedLedgers.blockers, ...inspectedQuestions.blockers)
    if (inspectedQuestions.active) active.push({ ...inspectedQuestions.active, ownerRoot: root })
  }
  return { ledgers, questions, active, blockers }
}

function inspectPartialEffects(operational, authority) {
  const effects = [], blockers = []
  for (const record of operational.questions) {
    const work = record.work
    if (record.action.type === "complete") continue
    const byFile = new Map()
    for (const effect of Object.values(work.ownedCodeEffects ?? {})) {
      const path = canonicalPath(isAbsolute(effect.file) ? effect.file : resolve(record.ownerRoot, effect.file))
      const packet = work.packets[effect.packetId], target = authority.targets.find(row => row.id === effect.targetId)
      const repository = authority.repositories.find(row => row.id === target?.repositoryId)
      if (!packet || repository?.role !== "active" || !within(repository.root, path)
        || !(packet.question?.allowedFiles ?? []).some(file => canonicalPath(isAbsolute(file) ? file : resolve(record.ownerRoot, file)) === path)) {
        blockers.push(issue("AUTHORITY_CONFLICT", path, "Owned effect is outside its frozen file scope and actual active target; no file contents were read")); continue
      }
      byFile.set(path, [...(byFile.get(path) ?? []), effect])
    }
    for (const [path, chain] of byFile) {
      const terminals = chain.filter(effect => !chain.some(other => other.id !== effect.id && other.beforeHash === effect.afterHash))
      if (terminals.length !== 1) {
        blockers.push(issue("AUTHORITY_CONFLICT", path, "Recorded owned effects have an ambiguous file chain; inspect before retry"))
        effects.push(...chain.map(effect => ({ ...effect, recoveryStatus: "ambiguous-owned-effect-chain" })))
        continue
      }
      const effect = terminals[0]
      const packet = work.packets[effect.packetId]
      const answered = work.answers[packet?.question?.id]?.outcome === "accept"
      const current = existsSync(path) ? hashBytes(readFileSync(path)) : null
      if (!answered || current !== effect.afterHash) {
        effects.push({ ...effect, recoveryStatus: current === effect.afterHash ? "recorded-partial-invocation" : "changed-after-owned-effect", currentHash: current })
        blockers.push(issue("STALE_INPUT", path, answered ? "File changed after its recorded owned effect" : "Interrupted invocation has owned edits without an accepted build answer; inspect before retry"))
      }
    }
    for (const permitRecord of Object.values(work.mutationPermits ?? {})) {
      if (permitRecord.status !== "issued") continue
      const permit = permitRecord.permit
      const path = isAbsolute(permit.file) ? permit.file : resolve(record.ownerRoot, permit.file)
      const packet = work.packets[permit.packetId], target = authority.targets.find(row => row.id === permit.targetId)
      const repository = authority.repositories.find(row => row.id === target?.repositoryId)
      if (!packet || repository?.role !== "active" || !within(repository.root, canonicalPath(path))
        || !(packet.question?.allowedFiles ?? []).some(file => canonicalPath(isAbsolute(file) ? file : resolve(record.ownerRoot, file)) === canonicalPath(path))) {
        blockers.push(issue("AUTHORITY_CONFLICT", path, "Issued permit is outside its actual frozen file/target boundary; no file contents were read")); continue
      }
      const current = existsSync(path) ? hashBytes(readFileSync(path)) : null
      if (current !== permit.beforeHash) blockers.push(issue("STALE_INPUT", path, `Unconsumed mutation permit ${permit.id} has an unrecorded file effect; inspect actual bytes before retry`))
      else blockers.push(issue("PUBLICATION_CONFLICT", path, `Mutation permit ${permit.id} remains issued; confirm the invocation outcome before reissuing`))
    }
  }
  return { effects, blockers }
}

function mappedQuestionSummaries(operational, map) {
  const nodes = new Set(map.nodes.map(node => node.id))
  const compact = (text, limit) => typeof text === "string" ? text.length > limit ? text.slice(0, limit).trimEnd() + "…" : text : null
  return operational.questions.flatMap(({ work, station }) => {
    if (work.productBinding?.mapId !== map.id || work.productBinding.projectId !== map.projectId) return []
    return (work.graph?.questions ?? []).flatMap(question => {
      const nodeIds = (work.questionTargets?.[question.id] ?? []).filter(id => nodes.has(id))
      if (!nodeIds.length) return []
      const answer = work.answers[question.id]
      const binding = work.packets[answer?.packetId]?.productBinding
      const observed = Boolean(binding && binding.id === answer.productBindingId &&
        binding.mapId === map.id && binding.projectId === map.projectId &&
        nodeIds.every(id => binding.nodeIds.includes(id)) &&
        answer.provenance?.verification === "observed" && answer.provenance.invocation === answer.invocation)
      return [{
        workId: work.id, questionId: question.id, nodeIds, phase: question.phase,
        question: compact(question.question, 360), stationId: station?.stationId ?? null,
        outcome: answer?.outcome ?? null, summary: compact(answer?.summary, 500),
        followupCount: answer?.followups?.length ?? 0, followups: (answer?.followups ?? []).slice(0, 3).map(text => compact(text, 220)), invocation: answer?.invocation ?? null,
        mapRevision: binding?.mapRevision ?? null, observed,
        fromCurrentMap: observed && binding.mapRevision === map.revision && answer.revision === work.revision
      }]
    })
  })
}

function exposedOperational(operational) {
  return { ledgers: operational.ledgers.map(ledger => ({ id: ledger.id, planId: ledger.planId, ownerRoot: ledger.ownerRoot,
    path: ledger.path, goal: ledger.goal, currentStationId: ledger.stations.find(station => station.status === "pending")?.id ?? null,
    remainingStationIds: ledger.stations.filter(station => station.status === "pending").map(station => station.id) })),
  questions: operational.questions.map(({ work, ...record }) => record), active: operational.active }
}

// endregion OPERATIONAL RESTORATION

// =============================================================================
// region CLASSIFICATION VALIDATION
// =============================================================================

function assessmentWork(assessment, operational) {
  const ref = assessment?.workRef
  return operational.questions.find(record => record.id === ref?.workId
    && (!ref.ownerRoot || canonicalPath(ref.ownerRoot) === canonicalPath(record.ownerRoot))) ?? null
}

function validateStoredAssessment(snapshot, assessment, operational, request) {
  const blockers = [], record = assessmentWork(assessment, operational), ref = assessment?.workRef
  if (!record) return { blockers: [issue("MISSING_SOURCE", "assessment.workRef", "Classification must resolve an existing registered focused-analysis work record")], record: null }
  const work = record.work, packet = work.packets?.[ref.packetId], answer = work.answers?.[ref.questionId]
  if (!meaningful(assessment.id) || !Number.isInteger(assessment.revision) || assessment.revision < 1
    || !Array.isArray(assessment.outcomes) || !assessment.outcomes.length) blockers.push(issue("INCOMPLETE_CONTRACT", "assessment", "Classification needs a stable identity, revision and inspected outcomes"))
  if (packet?.question?.id !== ref.questionId || packet?.question?.phase !== "analysis"
    || answer?.outcome !== "accept" || answer.packetId !== ref.packetId || answer.revision !== work.revision
    || packet.revision !== work.revision) blockers.push(issue("STALE_INPUT", "assessment.workRef", "Classification requires an issued current analysis packet and its accepted answer"))
  if (!packet?.productBinding || !sameValue(packet.productBinding, assessment.binding)
    || answer?.productBindingId !== assessment.binding?.id) blockers.push(issue("AUTHORITY_CONFLICT", "assessment.binding", "Classification binding must equal the frozen issued analysis binding and accepted answer"))
  if (assessment.binding?.workId !== work.id || assessment.binding?.questionId !== ref.questionId
    || (record.station && assessment.binding?.stationId !== record.station.stationId)) blockers.push(issue("AUTHORITY_CONFLICT", "assessment.binding", "Classification binding names a different work, question or actual operational station"))
  try { assertQuestionPacketDefinitionCurrent(work, packet) }
  catch (error) { blockers.push(issue(error.code ?? "STALE_INPUT", "assessment.workRef", `Focused analysis inputs are no longer current: ${error.message}`)) }
  const provenance = answer?.provenance
  if (provenance?.verification !== "observed" || !sameValue(provenance, assessment.provenance)
    || provenance.actor !== answer?.actor || provenance.invocation !== answer?.invocation
    || packet?.dispatch?.actor !== provenance.actor || packet?.dispatch?.invocationId !== provenance.invocation
    || !meaningful(provenance.transport) || !["claude", "codex", "other"].includes(provenance.client)) {
    blockers.push(issue("AUTHORITY_CONFLICT", "assessment.provenance", "Classification provenance must match an adapter-observed accepted analysis invocation"))
  }
  try {
    if (!meaningful(provenance?.invocation) || !/^[a-zA-Z0-9-]+$/.test(provenance.invocation)) throw new Error("Invalid observed invocation identity")
    const invocation = readJson(resolve(record.ownerRoot, ".desyium/question-workflow/invocations", `${provenance.invocation}.json`))
    if (invocation.sessionId !== provenance.invocation || invocation.actor !== provenance.actor
      || invocation.packetId !== ref.packetId || invocation.questionId !== ref.questionId || invocation.revision !== work.revision
      || invocation.code !== 0 || invocation.outcome !== "recorded" || invocation.verification !== "observed"
      || invocation.client !== provenance.client || invocation.transport !== provenance.transport) throw new Error("Observed invocation record differs from the accepted analysis")
  } catch (error) { blockers.push(issue("AUTHORITY_CONFLICT", "assessment.provenance", `Classification has no matching successful supported invocation record: ${error.message}`)) }
  const stored = answer?.classification
  if (!stored || !sameValue(stored.outcomes, assessment.outcomes)
    || !sameValue(stored.requestSourceIds, assessment.requestSourceIds)) blockers.push(issue("AUTHORITY_CONFLICT", "assessment.outcomes", "Caller findings differ from the classification recorded by the accepted focused analysis"))
  const sources = []
  if (!Array.isArray(assessment.requestSourceIds) || !assessment.requestSourceIds.length) blockers.push(issue("MISSING_SOURCE", "assessment.requestSourceIds", "Exact feedback sources must be retained under the canonical product authority"))
  else for (const id of assessment.requestSourceIds) {
    try {
      const source = readRetainedProductSource(snapshot.authority, id)
      if (["rejected", "superseded"].includes(source.status)) throw new Error("Feedback source has a rejected or superseded disposition")
      sources.push(source)
    } catch (error) { blockers.push(issue(error.code ?? "MISSING_SOURCE", `assessment.requestSourceIds.${id}`, `Retained feedback source cannot be verified: ${error.message}`)) }
  }
  if (request !== null && request !== undefined && (!meaningful(request) || !sources.some(source => source.exactText === request))) blockers.push(issue("AUTHORITY_CONFLICT", "assessment.requestSourceIds", "Assessment does not preserve the exact current feedback in its immutable request sources"))
  return { blockers, record, sources }
}

function validateContractReferences(snapshot, assessment, resolvedEvidence) {
  const blockers = []
  if (new Set(assessment.outcomes.map(outcome => outcome.id)).size !== assessment.outcomes.length) blockers.push(issue("INCOMPLETE_CONTRACT", "assessment.outcomes", "Classification outcome IDs must be unique"))
  for (const outcome of assessment.outcomes ?? []) {
    const path = `assessment.outcomes.${outcome.id ?? "unknown"}`
    if (![outcome.nodeIds, outcome.currentContractRefs, outcome.evidenceIds, outcome.affectedInterfaceIds].every(Array.isArray)) {
      blockers.push(issue("INCOMPLETE_CONTRACT", path, "Classification node, contract, evidence and interface references must be explicit arrays")); continue
    }
    resolvedEvidence[outcome.id] = []
    if (!meaningful(outcome.id) || !["known-defect", "different-need", "incomplete-contract", "shared-owner-change", "insufficient-evidence"].includes(outcome.finding)
      || !meaningful(outcome.observedMismatch) || !meaningful(outcome.intendedOutcome)) blockers.push(issue("INCOMPLETE_CONTRACT", path, "Classification outcome needs inspected mismatch, intended outcome and an allowed finding"))
    if (!Array.isArray(outcome.nodeIds) || !outcome.nodeIds.length || outcome.nodeIds.some(id => !snapshot.map.nodes.some(node => node.id === id && node.lifecycle === "active"))) blockers.push(issue("MISSING_SOURCE", path, "Classification must locate actual active product nodes"))
    const refs = outcome.currentContractRefs ?? []
    for (const id of outcome.nodeIds ?? []) {
      const expected = productObjectRef(snapshot.map, "node-contract", id)
      if (!refs.some(ref => sameValue(ref, expected))) blockers.push(issue("STALE_INPUT", path, `Outcome does not name the exact current contract for ${id}`))
    }
    for (const ref of refs) {
      try { if (!sameValue(ref, productObjectRef(snapshot.map, ref.kind, ref.id))) blockers.push(issue("STALE_INPUT", path, "Outcome refers to superseded product meaning")) }
      catch (error) { blockers.push(issue("MISSING_SOURCE", path, `Contract reference cannot resolve: ${error.message}`)) }
    }
    if (outcome.finding !== "insufficient-evidence" && (!Array.isArray(outcome.evidenceIds) || !outcome.evidenceIds.length)) blockers.push(issue("MISSING_SOURCE", path, "A proven classification needs inspectable current evidence"))
    for (const evidenceId of outcome.evidenceIds ?? []) {
      const evidence = snapshot.realization.evidence.find(row => row.id === evidenceId)
      if (!evidence && outcome.finding !== "known-defect") {
        try {
          const source = readRetainedProductSource(snapshot.authority, evidenceId)
          if (["rejected", "superseded"].includes(source.status)) throw new Error("Source evidence is rejected or superseded")
          resolvedEvidence[outcome.id].push({ id: evidenceId, kind: "retained-source", source })
        } catch (error) { blockers.push(issue(error.code ?? "MISSING_SOURCE", path, `Conceptual evidence ${evidenceId} has no verified immutable source: ${error.message}`)) }
        continue
      }
      const target = snapshot.authority.targets.find(row => row.id === evidence?.targetId)
      const repo = snapshot.authority.repositories.find(row => row.id === target?.repositoryId)
      if (!evidence || !target || evidence.appId !== target.appId || evidence.repositoryId !== target.repositoryId
        || evidence.environmentId !== target.environmentId || repo?.role !== "active") blockers.push(issue("AUTHORITY_CONFLICT", path, `Evidence ${evidenceId} does not resolve to the actual active app/repository/environment`))
      if (outcome.finding === "known-defect" && (evidence?.provenance?.verification !== "observed"
        || !meaningful(evidence?.observation) || !["file", "command", "dom", "runtime"].includes(evidence?.kind))) blockers.push(issue("MISSING_SOURCE", path, `Known defect needs adapter-observed behavior; ${evidenceId} does not establish it`))
      if (evidence) resolvedEvidence[outcome.id].push({ id: evidenceId, kind: "realization", evidence })
      if (outcome.finding === "known-defect" && evidence) {
        const signature = evidence.sourceSignature
        const linked = snapshot.realization.records.find(record => outcome.nodeIds.includes(record.nodeId) && record.targetId === evidence.targetId
          && (signature?.kind !== "contract" || record.nodeId === signature.id)
          && record.evidenceIds.includes(evidence.id) && !["rejected", "superseded"].includes(record.status)
          && record.contractRevision === snapshot.map.nodes.find(node => node.id === record.nodeId)?.contractRevision)
        const node = snapshot.map.nodes.find(row => outcome.nodeIds.includes(row.id)
          && (signature?.kind === "contract" ? row.id === signature.id : signature?.kind === "code" && row.id === linked?.nodeId))
        const expected = node ? productObjectRef(snapshot.map, "node-contract", node.id) : null
        if (!expected || !linked || (signature.kind === "contract" && (signature.revision !== expected.revision || signature.hash !== expected.semanticHash))) {
          blockers.push(issue("STALE_INPUT", path, `Known-defect evidence ${evidenceId} does not bind the exact current affected node contract or realization`))
        }
        const criteria = node?.contract.verification.applicability === "required" ? node.contract.verification.value : []
        if (!Array.isArray(evidence.criterionIds) || !evidence.criterionIds.length || !Array.isArray(criteria)
          || evidence.criterionIds.some(id => !criteria.some(criterion => criterion.id === id && criterion.targetId === evidence.targetId))) {
          blockers.push(issue("MISSING_SOURCE", path, `Known-defect evidence ${evidenceId} does not resolve a current affected acceptance criterion at its actual target`))
        }
      }
    }
    if (outcome.finding === "known-defect" && (outcome.nodeIds ?? []).some(id => snapshot.map.nodes.find(node => node.id === id)?.status !== "accepted")) blockers.push(issue("INCOMPLETE_CONTRACT", path, "A known defect must restore an accepted current contract"))
    for (const interfaceId of outcome.affectedInterfaceIds ?? []) {
      if (!snapshot.map.edges.some(edge => edge.interfaceId === interfaceId)) blockers.push(issue("MISSING_SOURCE", path, `Affected interface ${interfaceId} is not a declared current relationship`))
    }
    if (outcome.finding === "shared-owner-change" && !(outcome.nodeIds ?? []).some(id =>
      snapshot.map.nodes.find(node => node.id === id)?.authorityIds.some(authorityId => snapshot.map.authorities.some(authority => authority.id === authorityId && authority.role === "shared-owner" && authority.status === "accepted")))) {
      blockers.push(issue("MISSING_SOURCE", path, "Shared-owner change must identify a current applicable shared authority"))
    }
  }
  return blockers
}

function validateClassification(snapshot, assessment, operational, { readSource, request } = {}) {
  const stored = validateStoredAssessment(snapshot, assessment, operational, request)
  if (stored.blockers.length) return { ...stored, classification: null }
  const resolvedEvidence = {}, blockers = validateContractReferences(snapshot, assessment, resolvedEvidence)
  try {
    const receipts = Object.values(stored.record.work.productCarryForwards ?? {}).filter(receipt => receipt.bindingId === assessment.binding.id
      && receipt.toMapRevision === snapshot.map.revision)
    if (receipts.length > 1 && !receipts.every(receipt => sameValue(receipt.checkedSignatures, receipts[0].checkedSignatures))) throw Object.assign(new Error("Recorded carry-forward receipts disagree"), { code: "AUTHORITY_CONFLICT" })
    const carryForward = receipts[0] ?? null
    const guard = resolveCurrentProductGuard(snapshot.authority, assessment.binding, { readSource,
      ownedEffects: Object.values(stored.record.work.ownedCodeEffects ?? {}), carryForward })
    const checked = checkProductBinding(guard.snapshot, assessment.binding, { observations: guard.observations,
      ownedEffects: guard.ownedEffects, carryForward: guard.carryForward })
    for (const outcome of assessment.outcomes.filter(row => row.finding === "known-defect")) {
      for (const resolved of resolvedEvidence[outcome.id] ?? []) {
        const sourceCode = resolved.evidence?.sourceSignature?.kind === "code" ? [resolved.evidence.sourceSignature] : []
        for (const signature of [...sourceCode, ...(resolved.evidence?.codeSignatures ?? [])]) {
          if (!guard.observations.some(observation => sameValue(observation.ref, signature))) blockers.push(issue("STALE_INPUT", `assessment.outcomes.${outcome.id}`,
            `Known-defect code evidence ${signature.id} is missing a matching current observed input`))
        }
      }
    }
    if (checked.status !== "current" && !(checked.status === "compatible" && carryForward)) blockers.push(...checked.blockers,
      issue("STALE_INPUT", "assessment.binding", `Classification binding is ${checked.status}; issue a fresh current analysis or record compatibility`))
  } catch (error) { blockers.push(issue(error.code ?? "MISSING_SOURCE", "assessment.binding", `Current analysis inputs cannot be observed: ${error.message}`)) }
  return { blockers, record: stored.record, sources: stored.sources, resolvedEvidence, classification: blockers.length ? null : structuredClone(assessment) }
}

// endregion CLASSIFICATION VALIDATION

// =============================================================================
// region COMMON ENTRY DECISION
// =============================================================================

function action(kind, operation, root, { workId = null, stationId = null, questionId = null, nodeIds = [], blockers = [], ...extra } = {}) {
  return { kind, operation: command(operation, root), workId, stationId, questionId, nodeIds, blockers, ...extra }
}

function baseDecision(root, bindingRequirement) {
  return { authority: null, canonical: null, memoryPath: null, mapRevision: null, realizationRevision: null,
    projectionResults: [], bindingRequirement, classification: null, outcomes: [], next: action("choose-work", "resume --json --no-write", root),
    partialEffects: [], blockers: [], requestSources: [], classificationEvidence: {}, operationalWork: { ledgers: [], questions: [], active: [] }, recoveryActions: [], route: "choose-work" }
}

function assessmentActions(snapshot, classified, root) {
  const assessment = classified.classification, record = classified.record
  const stationId = record.station?.status === "pending" ? record.station.stationId : null
  return assessment.outcomes.map(outcome => {
    const details = { workId: record.id, stationId, questionId: assessment.workRef.questionId, nodeIds: outcome.nodeIds,
      outcomeId: outcome.id, finding: outcome.finding, contractRefs: outcome.currentContractRefs,
      evidenceIds: outcome.evidenceIds, affectedInterfaceIds: outcome.affectedInterfaceIds,
      resolvedEvidence: classified.resolvedEvidence[outcome.id] ?? [],
      intendedOutcome: outcome.intendedOutcome, observedMismatch: outcome.observedMismatch,
      ownerPaths: [...new Set(snapshot.map.nodes.filter(node => outcome.nodeIds.includes(node.id)).flatMap(node => [
        ...node.sourceIds, ...node.authorityIds.flatMap(id => snapshot.map.authorities.find(authority => authority.id === id)?.sourceIds ?? [])])
        .map(id => snapshot.map.sources.find(source => source.id === id)).filter(source => source && ["owner", "code"].includes(source.kind))
        .map(source => source.locator))] }
    if (!stationId) return action("bind-station", "plan position --json", root, { ...details,
      blockers: [issue("MISSING_SOURCE", "assessment.binding.stationId", "Choose and attach the exact operational station before any build")],
      requiredInput: "Explicit ledger and station; do not inherit an arbitrary current station" })
    if (outcome.finding === "known-defect") return action("build", `product context --assessment ${quote(assessment.id)}`, root,
      { ...details, preservesMeaning: true, requiredPhases: [...(outcome.affectedInterfaceIds.length ? ["bounded-impact"] : []), "solution", "build", "independent-review"], sourceBinding: productSourceBinding(snapshot) })
    if (outcome.finding === "insufficient-evidence") return action("diagnose", `product diagnose --assessment ${quote(assessment.id)}`, root, details)
    return action("impact", `product impact --assessment ${quote(assessment.id)}`, root,
      { ...details, publishesBeforeBuild: true, requiredPhases: ["impact", "amend", "independent-map-review", "publish", "build", "independent-review"] })
  })
}

function resumeAction(operational, root) {
  const open = operational.questions.filter(row => row.action.type !== "complete")
  const activeIds = operational.active.map(row => `${row.ownerRoot}:${row.workId}`)
  const selected = open.filter(row => activeIds.includes(`${row.ownerRoot}:${row.id}`))
  const record = selected.length === 1 ? selected[0] : open.length === 1 ? open[0] : null
  if (!record && (open.length > 1 || operational.ledgers.filter(row => row.stations.some(station => station.status === "pending")).length > 1)) return action("choose-work", "plan position --json", root,
    { choices: open.map(row => ({ workId: row.id, ownerRoot: row.ownerRoot, path: row.path, next: row.action })) })
  if (record) {
    if (record.station?.status === "complete") return action("recover", "product recover --json", record.ownerRoot,
      { workId: record.id, blockers: [issue("AUTHORITY_CONFLICT", record.path, "Incomplete question work is attached to a completed station")] })
    if (record.station && record.station.nextStationId !== record.station.stationId) return action("resume", `plan position ${quote(record.station.ledgerId)} --json`, record.ownerRoot,
      { workId: record.id, stationId: record.station.nextStationId, because: "An earlier station remains owed" })
    if (["build", "review"].includes(record.action.phase) && (!record.productBinding || !record.station)) return action("bind-station", `product diagnose --work ${quote(record.id)}`, record.ownerRoot,
      { workId: record.id, stationId: record.station?.stationId ?? null, questionId: record.action.questionId,
        blockers: [issue("AUTHORITY_CONFLICT", record.path, "Mapped build or review requires deliberate product adoption and an actual operational station before mutation or closure")] })
    return action("resume", `question next ${quote(record.id)} --json`, record.ownerRoot,
      { workId: record.id, stationId: record.station?.stationId ?? null, questionId: record.action.questionId ?? null,
        nodeIds: record.productBinding?.nodeIds ?? [], pendingAction: record.action })
  }
  const ledger = operational.ledgers.find(row => row.stations.some(station => station.status === "pending"))
  return ledger ? action("resume", `plan position ${quote(ledger.id)} --json`, ledger.ownerRoot,
    { workId: ledger.id, stationId: ledger.stations.find(row => row.status === "pending").id, goal: ledger.goal })
    : action("choose-work", "product map --json", root)
}

/** The next action a published map's blueprint asks for when no work is in flight. */
export function blueprintNextAction(snapshot, root) {
  const work = blueprintWork(snapshot.map, snapshot.realization)
  const blueprint = { complete: work.complete, decide: work.decide.length, build: work.build.length, assumed: work.review[0]?.assumed ?? 0 }
  const first = work.decide[0], ready = work.build.filter(row => row.ready)
  if (first) return { blueprint, action: action("amend", `product blueprint --stage ${first.stage} --open --json`, root,
    { because: `The blueprint has ${first.open + first.waiting + first.proposed} undecided in ${first.title}. Decide them yourself from the user's words and the code, in one plan: product blueprint fill --plan <plan.json> --request <the user's words>. Ask the user only what product blueprint ask still lists after that.` }) }
  // A system blueprint designs every page before anything is built.
  const design = (work.design ?? []).filter(row => row.ready)
  if (design.length) return { blueprint: { ...blueprint, design: design.length }, action: action("design", "product blueprint pages", root, { pageIds: design.map(row => row.pageId),
    because: `Planning is complete; ${design.length} page(s) are not designed: ${design.slice(0, 3).map(row => row.title).join(", ")}. Design each from its functional units (layout, the generators they name), then record it on the page (pages[].design) in a fill.` }) }
  // A system's removals first: code realising an element taken out of the
  // tree is removed before anything is built on top of the new shape.
  const removal = (work.remove ?? []).filter(row => row.ready !== false)
  if (removal.length) return { blueprint: { ...blueprint, remove: removal.length }, action: action("remove", "product blueprint work --json", root, { nodeIds: removal.map(row => row.nodeId),
    because: `${removal.length} element(s) were taken out of the system and their code is still there: ${removal.slice(0, 3).map(row => `${row.title} (${(row.files ?? []).join(", ")})`).join("; ")}. Remove those files, then record it: product blueprint realize --element <path> --removed.` }) }
  if (ready.length) return { blueprint, action: action(ready.every(row => row.kind === "rework") ? "rework" : "build", "product blueprint work --json", root, { nodeIds: ready.map(row => row.nodeId),
    because: `${ready.length} decided part(s) are not realised at their current contract: ${ready.slice(0, 3).map(row => `${row.kind === "rework" ? "rework " : ""}${row.title} (${row.reason})`).join("; ")}. Build each, then record its files: product blueprint realize --element <path> --files <file,...>.` }) }
  return { blueprint, action: null }
}

/** Inspect canonical truth, observed diagnosis and operational state without accepting or issuing work. */
export function inspectProductEntry(consumerRoot, { request = null, assessment = null, locator = null, readSource, includeQuestionSummaries = false } = {}) {
  const root = canonicalPath(consumerRoot), locatorPath = resolve(root, ".desyium/project-authority.json")
  let requirement
  try { requirement = inspectProductBindingRequirement(root) }
  catch (error) {
    const decision = baseDecision(root, { required: true, projectId: null, mapId: null,
      reason: "Declared adoption cannot downgrade through a corrupt locator", locatorHash: existsSync(locatorPath) ? hashBytes(readFileSync(locatorPath)) : null })
    decision.blockers = [issue(error.code ?? "AUTHORITY_CONFLICT", locatorPath, error.message)]
    decision.route = "recover"; decision.next = action("recover", "product recover --json", root, { blockers: decision.blockers })
    return decision
  }
  if (locator && !requirement.required) requirement = { required: true, projectId: locator.projectId ?? null, mapId: null,
    reason: "Explicit project authority selected for adoption/inspection", locatorHash: hashProductValue(locator) }
  const decision = baseDecision(root, requirement)
  if (!requirement.required && !locator && !existsSync(locatorPath)) {
    decision.route = "adopt-project-map"; decision.next = action("adopt", "product memory --adopt --json", root,
      { requiredInput: "Explicit project ID, canonical authority root, memory path, repository/app/target identities and original-source inventory" })
    return decision
  }
  let snapshot, operational
  try {
    decision.authority = resolveProjectAuthority(root, { locator }); decision.memoryPath = decision.authority.memoryPath
    if (!decision.authority.mapId) {
      const owner = decision.authority.authorityRoot
      const registrationPath = resolve(owner, ".desyium/new-project.json")
      if (existsSync(registrationPath)) {
        const registration = readJson(registrationPath)
        const authorRoot = resolve(owner, ".desyium/intake")
        if (registration.schemaVersion !== 1 || registration.id !== decision.authority.projectId ||
          registration.authority?.authorityRoot !== owner || registration.authorRoot !== authorRoot ||
          !existsSync(authorRoot) || canonicalPath(authorRoot) !== authorRoot) throw new Error("Initial project registration does not match its declared authority")
        const work = readQuestionWork(authorRoot, "initial-product-plan")
        decision.route = "initial-planning"
        // A new product is planned by the system builder's first fill, which
        // publishes revision 1. Only a ledger that already holds a question
        // graph is carried on by the question route it started on.
        if (!work.graph && !Object.keys(work.answers ?? {}).length) {
          const request = resolve(owner, ".desyium/product-map/sources/initial-request/text.txt")
          decision.next = action("plan", `product blueprint fill --plan <plan.json> --request ${quote(request)} --dry-run`, owner, { workId: work.id,
            because: "Plan the system with the system builder: read the retained request and write one system plan (people, globals, doctypes with their seven stations, functional units) for its first fill, which publishes revision 1. Ask the user only what product blueprint ask lists after it." })
          return decision
        }
        const next = nextQuestionAction(work)
        decision.next = action(next.type, "question next " + quote(work.id), authorRoot, {
          workId: work.id, questionId: next.questionId ?? null, phase: next.phase ?? null
        })
        return decision
      }
      decision.route = "adopt-project-map"; decision.next = action("adopt", "product memory --adopt --json", root,
        { requiredInput: "Review active manual contracts, rejected history, seed sources, identity boundaries and explicit memory placement before canonical publication" })
      return decision
    }
    snapshot = readProductMap(decision.authority)
    decision.canonical = productSourceBinding(snapshot); decision.mapRevision = snapshot.map.revision
    decision.realizationRevision = snapshot.realization.revision
    const projections = inspectProductProjections(snapshot)
    decision.projectionResults = projections.results
    decision.recoveryActions = inspectPublicationRecovery(decision.authority)
    operational = inspectOperationalWork(decision.authority, root); decision.operationalWork = exposedOperational(operational)
    if (includeQuestionSummaries) {
      decision.operationalWork.mappedQuestions = mappedQuestionSummaries(operational, snapshot.map)
      decision.operationalWork.ledgers = decision.operationalWork.ledgers.map((row, index) => ({
        ...row, stations: operational.ledgers[index].stations
      }))
    }
    const partial = inspectPartialEffects(operational, decision.authority); decision.partialEffects = partial.effects
    decision.blockers.push(...operational.blockers, ...partial.blockers)
    if (decision.recoveryActions.some(row => row.kind !== "refresh-projection")) decision.blockers.push(...decision.recoveryActions.filter(row => row.kind !== "refresh-projection")
      .map(row => issue(row.kind === "restore-source" ? "MISSING_SOURCE" : "PUBLICATION_CONFLICT", row.path ?? "publication", row.reason)))
    if (decision.blockers.length) {
      decision.route = "recover"; decision.next = action("recover", "product recover --json", root, { blockers: decision.blockers }); return decision
    }
    if (request !== null || assessment !== null) {
      if (!assessment) {
        decision.route = "diagnose"; decision.next = action("diagnose", "product diagnose --json", root,
          { because: "No accepted current focused assessment distinguishes a known defect from different or incomplete desired meaning" }); return decision
      }
      const classified = validateClassification(snapshot, assessment, operational, { readSource, request })
      decision.requestSources = classified.sources ?? []
      decision.classificationEvidence = classified.resolvedEvidence ?? {}
      decision.blockers.push(...classified.blockers)
      if (!classified.classification) {
        decision.route = "diagnose"; decision.next = action("diagnose", "product diagnose --json", root, { blockers: classified.blockers }); return decision
      }
      decision.classification = classified.classification
      decision.outcomes = assessmentActions(snapshot, classified, root)
      const conceptual = decision.outcomes.filter(row => row.kind === "impact")
      const overlapping = conceptual.find(row => decision.outcomes.some(other => other.kind === "build" && other.nodeIds.some(id => row.nodeIds.includes(id))))
      decision.next = overlapping ?? decision.outcomes[0]
      const findings = assessment.outcomes.map(row => row.finding)
      decision.route = findings.includes("shared-owner-change") ? "shared-owner-change"
        : findings.some(row => ["different-need", "incomplete-contract"].includes(row)) ? "conceptual-change"
        : findings.includes("insufficient-evidence") ? "diagnose" : "local-defect"
      return decision
    }
    const debt = decision.projectionResults.filter(row => row.required && row.status !== "current")
    if (debt.length) {
      decision.route = "recover"; decision.next = action("recover", "product memory --refresh --json", root,
        { blockers: debt.flatMap(row => row.issues), projectionIds: debt.map(row => row.id), preservesCanonicalRevision: true }); return decision
    }
    decision.next = resumeAction(operational, root)
    // Nothing in flight: the blueprint says what comes next. Decide its
    // earliest open stage, then place what is built but unplaced, then build
    // the decided nodes not yet realised (lib/product-map-blueprint.mjs).
    if (decision.next.kind === "choose-work" && !decision.next.choices?.length) {
      const next = blueprintNextAction(snapshot, root)
      decision.blueprint = next.blueprint
      if (next.action) decision.next = next.action
    }
    decision.route = decision.next.kind === "recover" ? "recover" : decision.next.kind === "choose-work" ? "choose-work" : decision.next.kind === "amend" ? "blueprint" : decision.next.kind === "build" ? "blueprint-build" : "resume"
    return decision
  } catch (error) {
    decision.blockers.push(issue(error.code ?? "AUTHORITY_CONFLICT", error.path ?? "product-entry", error.message))
    decision.route = "recover"; decision.next = action("recover", "product recover --json", root, { blockers: decision.blockers })
    return decision
  }
}

/** Repair projection debt only; restoration never rewrites canonical product meaning or operational answers. */
export function restoreProductEntry(consumerRoot, { repairProjections = true, request = null, assessment = null, locator = null, readSource, memoryPlacement = null } = {}) {
  const options = { request, assessment, locator, readSource }
  const decision = inspectProductEntry(consumerRoot, options)
  if (!repairProjections || !decision.canonical || decision.partialEffects.length
    || decision.blockers.some(row => !["MISSING_SOURCE", "STALE_INPUT"].includes(row.code))) return decision
  if (decision.projectionResults.some(row => ["pending", "failed", "conflict"].includes(row.status))) {
    try { refreshProductProjections(decision.authority, { expectedMapRevision: decision.canonical.mapRevision, memoryPlacement }) }
    catch (error) { return { ...decision, route: "recover", blockers: [...decision.blockers, issue(error.code ?? "PUBLICATION_CONFLICT", error.path ?? "projection", error.message)] } }
    return inspectProductEntry(consumerRoot, options)
  }
  return decision
}

// endregion COMMON ENTRY DECISION
