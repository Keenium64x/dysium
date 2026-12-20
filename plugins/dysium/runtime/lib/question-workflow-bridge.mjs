import { questionWorkStatus, assertQuestionPacketCurrent, assertQuestionPacketDefinitionCurrent } from "./question-workflow.mjs"
import { assertCurrentOutcomeProof } from "./outcome-proof.mjs"
import { questionProductBoundary, resolveQuestionProductGuard } from "./question-workflow-store.mjs"
import { inspectProductBindingRequirement } from "./product-map-store.mjs"
import { checkProductHistoricalInputs } from "./product-map-impact.mjs"

// =============================================================================
// region STATION COMPLETION BRIDGE
// =============================================================================

// A map revision leaves the station bound to the old revision, and every
// phase recorder then refuses with "requires rebinding". The rebind is the
// same attach with a stated reason: the old binding is kept on the station
// as history, so the revision the phases were once held to stays readable.
export function attachQuestionWork(ledger, stationId, questionWork, { because = null } = {}) {
  const station = ledger.stations.find(row => row.id === stationId)
  if (!station || station.status === "complete") throw new Error("Attach questions to a pending existing station")
  if (!questionWork.graph) throw new Error("Generate the functional map before attaching it")
  questionWorkStatus(questionWork)
  const reason = typeof because === "string" ? because.trim() : ""
  if (station.questionWork && !reason) throw new Error(`Station already has a question binding (${station.questionWork.id} revision ${station.questionWork.revision}); rebinding requires --because naming the map revision that changed it`)
  if (station.questionWork && station.questionWork.id !== questionWork.id) throw new Error("A station is rebound to a revision of the same question work, not to different work")
  if (station.questionWork && station.questionWork.revision === questionWork.revision) throw new Error("Station is already bound to this revision; nothing to rebind")
  const history = station.questionWork ? [...(station.questionWorkHistory ?? []), { ...station.questionWork, replacedAt: new Date().toISOString(), because: reason }] : station.questionWorkHistory
  return { ...ledger, stations: ledger.stations.map(row => row.id === stationId ? { ...row,
    ...(history ? { questionWorkHistory: history } : {}),
    questionWork: { id: questionWork.id, revision: questionWork.revision }, ...(questionWork.productBindingRequirement?.required ? { productBindingRequirement: structuredClone(questionWork.productBindingRequirement) } : {}) } : row) }
}

export function assertQuestionStationComplete(ledger, stationId, questionWork, { outcomeProofs = {}, productGuard = null, bindingRequirement = null } = {}) {
  const station = ledger.stations.find(row => row.id === stationId)
  const binding = station?.questionWork
  const actual = questionWork?.projectRoot ? inspectProductBindingRequirement(questionWork.projectRoot) : null
  const requirement = actual?.required ? actual : bindingRequirement ?? station?.productBindingRequirement ?? ledger.productBindingRequirement
  if (!binding && requirement?.required) throw new Error("INCOMPLETE_CONTRACT: mapped station needs its product-bound question work before closure")
  if (!binding) return { bound: false }
  if (!questionWork || questionWork.id !== binding.id || questionWork.revision !== binding.revision) throw new Error("Station needs its bound current question work; a map revision requires rebinding")
  const status = questionWorkStatus(questionWork)
  if (!status.complete) throw new Error(`Question work ${binding.id} is unfinished: ${JSON.stringify(status)}`)
  const terminalInputs = [], historicalInputs = []
  if (questionWork.productBinding || requirement?.required) {
    if (Object.values(questionWork.mutationPermits ?? {}).some(record => record.status === "issued")) throw new Error("STALE_INPUT: station has unobserved partial edit effects")
    const terminalAnswers = Object.values(questionWork.answers).filter(answer => ["build", "review"].includes(questionWork.packets[answer.packetId]?.question.phase))
    if (!terminalAnswers.some(answer => questionWork.packets[answer.packetId]?.question.phase === "build") || !terminalAnswers.some(answer => questionWork.packets[answer.packetId]?.question.phase === "review")) throw new Error("INCOMPLETE_CONTRACT: mapped station needs terminal build and independent review inputs")
    for (const answer of terminalAnswers) {
      const packet = questionWork.packets[answer.packetId]
      const currentGuard = productGuard ? { ...productGuard, ownedEffects: Object.values(questionWork.ownedCodeEffects ?? {}).filter(effect => effect.bindingId === packet?.productBinding?.id),
        carryForward: Object.values(questionWork.productCarryForwards ?? {}).find(receipt => receipt.bindingId === packet?.productBinding?.id && receipt.toMapRevision === productGuard.snapshot.map.revision) ?? null } : null
      const boundary = questionProductBoundary(questionWork.projectRoot, questionWork, { boundary: "close", binding: packet?.productBinding, productGuard: currentGuard })
      const checked = assertQuestionPacketCurrent(questionWork, packet, { ...boundary, boundary: "close" })
      terminalInputs.push({ packetId: packet.id, bindingId: packet.productBinding.id, phase: packet.question.phase, check: checked.check })
    }
    for (const answer of Object.values(questionWork.answers).filter(answer => !terminalAnswers.includes(answer))) {
      const packet = questionWork.packets[answer.packetId]
      assertQuestionPacketDefinitionCurrent(questionWork, packet)
      const current = productGuard ?? resolveQuestionProductGuard(questionWork.projectRoot, questionWork, { binding: packet.productBinding, historical: true })
      if (current.candidateReview) throw new Error("AUTHORITY_CONFLICT: a draft candidate cannot close implementation")
      if (requirement?.required && (packet.productBinding.projectId !== requirement.projectId || packet.productBinding.mapId !== requirement.mapId)) throw new Error("AUTHORITY_CONFLICT: historical rationale belongs to another adopted project")
      const checked = checkProductHistoricalInputs(current.snapshot, packet.productBinding, { observations: current.observations })
      if (!["current", "compatible"].includes(checked.status) || checked.blockers.length || checked.changed.length) throw new Error(`STALE_INPUT: historical governing inputs changed: ${JSON.stringify(checked)}`)
      historicalInputs.push({ packetId: packet.id, bindingId: packet.productBinding.id, check: checked,
        historicalReads: packet.productBinding.reads.filter(ref => ["code", "evidence"].includes(ref.kind)), terminalPacketIds: terminalInputs.map(row => row.packetId),
        because: "Original code/proof views remain historical rationale; terminal current build and independent review establish the resulting code and proof" })
    }
  } else {
    // Consult the actual consumer even when optional work fields were omitted.
    questionProductBoundary(questionWork.projectRoot, questionWork, { boundary: "close", productGuard })
  }
  for (const requirement of questionWork.graph.requirements) {
    for (const id of requirement.outcomes ?? []) {
      const proof = outcomeProofs[id]
      if (!proof?.contract.requirements.includes(requirement.id)) throw new Error(`Station needs current behavioral proof ${id} for ${requirement.id}`)
      assertCurrentOutcomeProof(proof.contract, proof.receipt, proof.currentFingerprint)
    }
  }
  return { bound: true, questionWorkId: binding.id, revision: binding.revision,
    ...(questionWork.productBinding || requirement?.required ? { questionClosure: { terminalInputs, historicalInputs } } : {}) }
}

// endregion STATION COMPLETION BRIDGE
