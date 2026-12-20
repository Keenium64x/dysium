import { resolve, relative, isAbsolute, sep } from "node:path"
import { matchesProductCodeBaseline, hashProductValue, productSignatures, productObjectRef, productExternalSourceHash, validateProductBinding, validateProductRecord, validateOwnedCodeEffect } from "./product-map.mjs"
import { blueprintDiff } from "./product-map-blueprint.mjs"

// =============================================================================
// region DEPENDENCY IMPACT
// =============================================================================

const issue = (code, path, message) => ({ code, path, message })
const key = ref => `${ref.kind}:${ref.id}`
const equalRef = (a, b) => !!b && a.kind === b.kind && a.id === b.id && a.hash === b.hash && a.revision === b.revision
const meaningChanged = (before, after, kind, id) => {
  try { return productObjectRef(before, kind, id).semanticHash !== productObjectRef(after, kind, id).semanticHash } catch { return true }
}

function selectedSourceMeaning(source) {
  if (!source) return null
  let hash
  try { hash = ["owner", "code"].includes(source.kind) ? productExternalSourceHash(source) : source.hash } catch { hash = null }
  return { id: source.id, kind: source.kind, locator: source.locator, section: source.section, revision: source.revision, hash, status: source.status }
}
function referencedSources(value, result = new Set()) {
  if (Array.isArray(value)) value.forEach(row => referencedSources(row, result))
  else if (value && typeof value === "object") { if (value.sourceId) result.add(value.sourceId); Object.values(value).forEach(row => referencedSources(row, result)) }
  return result
}
function realizedCodeSignatures(snapshot) {
  return new Map((snapshot.realization?.evidence ?? []).filter(row => row.provenance.verification === "observed").flatMap(row => row.codeSignatures).map(ref => [ref.id, ref]))
}

export function assessProductImpact(before, after, { bindings = [] } = {}) {
  const oldMap = before.map ?? before, newMap = after.map ?? after
  const changedNodes = [...new Set([...oldMap.nodes.map(row => row.id), ...newMap.nodes.map(row => row.id)])].filter(id => meaningChanged(oldMap, newMap, "node-contract", id))
  const changedSourceIds = [...new Set([...oldMap.sources.map(row => row.id), ...newMap.sources.map(row => row.id)])].filter(id => hashProductValue(selectedSourceMeaning(oldMap.sources.find(row => row.id === id))) !== hashProductValue(selectedSourceMeaning(newMap.sources.find(row => row.id === id))))
  const oldCode = realizedCodeSignatures(before), newCode = realizedCodeSignatures(after)
  const changedCodeIds = [...new Set([...oldCode.keys(), ...newCode.keys()])].filter(id => !equalRef(oldCode.get(id) ?? { kind: "code", id, hash: oldMap.sources.find(row => row.id === id)?.hash, revision: oldMap.sources.find(row => row.id === id)?.revision }, newCode.get(id) ?? { kind: "code", id, hash: newMap.sources.find(row => row.id === id)?.hash, revision: newMap.sources.find(row => row.id === id)?.revision }))
  const changedFacets = []
  for (const id of changedNodes) {
    const oldNode = oldMap.nodes.find(row => row.id === id), newNode = newMap.nodes.find(row => row.id === id)
    if (!oldNode || !newNode) changedFacets.push({ nodeId: id, section: "identity", beforeHash: oldNode ? hashProductValue(oldNode) : null, afterHash: newNode ? hashProductValue(newNode) : null })
    else for (const section of ["parentId", "title", "purpose", "outcome", "scope", "lifecycle", ...Object.keys(newNode.contract)]) {
      const a = oldNode.contract[section] ?? oldNode[section], b = newNode.contract[section] ?? newNode[section]
      if (hashProductValue(a ?? null) !== hashProductValue(b ?? null)) changedFacets.push({ nodeId: id, section, beforeHash: hashProductValue(a ?? null), afterHash: hashProductValue(b ?? null) })
    }
  }
  const affected = new Set(changedNodes), obligations = []
  const changedInputs = new Set([...changedSourceIds, ...changedCodeIds]), inputObligations = []
  for (const node of newMap.nodes) {
    const reads = new Set([...node.sourceIds, ...referencedSources(node.contract)])
    for (const sourceId of changedInputs) if (reads.has(sourceId)) { affected.add(node.id); inputObligations.push({ nodeId: node.id, sourceId, kind: newMap.sources.find(row => row.id === sourceId)?.kind ?? oldMap.sources.find(row => row.id === sourceId)?.kind ?? "code" }) }
  }
  let size
  do {
    size = affected.size
    for (const edge of [...oldMap.edges, ...newMap.edges]) {
      let consumer = null
      if (["prerequisite", "consumes-interface", "governed-by"].includes(edge.kind) && affected.has(edge.to)) consumer = edge.from
      if (["affects-consumer", "produces-interface"].includes(edge.kind) && affected.has(edge.from)) consumer = edge.to
      if (edge.kind === "shares-data" && (affected.has(edge.from) || affected.has(edge.to))) consumer = affected.has(edge.from) ? edge.to : edge.from
      if (consumer && !affected.has(consumer)) { affected.add(consumer); obligations.push({ nodeId: consumer, edgeId: edge.id, interfaceId: edge.interfaceId, sections: edge.affectedSections, because: edge.rationale }) }
    }
  } while (size !== affected.size)
  const changedConstraints = [...new Set([...oldMap.globalConstraints.map(row => row.id), ...newMap.globalConstraints.map(row => row.id)])].filter(id => meaningChanged(oldMap, newMap, "constraint", id))
  for (const node of newMap.nodes) if (node.inheritedConstraintIds.some(id => changedConstraints.includes(id))) affected.add(node.id)
  const reviews = [...affected].map(nodeId => ({ nodeId, required: changedNodes.includes(nodeId) || changedConstraints.length || inputObligations.some(row => row.nodeId === nodeId && row.kind !== "code") ? ["understanding", "consistency", ...(changedFacets.some(row => row.nodeId === nodeId && ["actorsAccess", "services", "businessLogic"].includes(row.section)) ? ["denial-proof"] : [])] : ["implementation"] }))
  const staleEvidenceIds = (before.realization?.evidence ?? []).filter(row => affected.has(row.sourceSignature.id) || row.codeSignatures.some(ref => changedInputs.has(ref.id))).map(row => row.id)
  const bindingChecks = after.map ? bindings.map(binding => ({ bindingId: binding.id, check: checkProductBinding(after, binding, { observations: [] }) })) : bindings.map(binding => ({ bindingId: binding.id, affected: binding.nodeIds.some(id => affected.has(id)) }))
  // Where the change lands in the product: the blueprint decisions it moves,
  // and the files the realization records say realise each affected node, so
  // the code to change is read off the plan rather than searched for.
  const blueprint = blueprintDiff(oldMap, newMap)
  const realizedFiles = (before.realization?.records ?? []).filter(row => affected.has(row.nodeId) || blueprint.some(entry => entry.nodeId === row.nodeId))
    .map(row => ({ nodeId: row.nodeId, status: row.status, files: row.implementationOwners, contractRevision: row.contractRevision }))
  return { fromMapRevision: oldMap.revision, toMapRevision: newMap.revision, changedNodeIds: changedNodes, blueprint, realizedFiles,
    changedFacets, changedSourceIds, changedCodeIds, changedConstraintIds: changedConstraints, affectedNodeIds: [...affected], consumerObligations: obligations, inputObligations, staleEvidenceIds,
    implementationOnly: !changedNodes.length && !changedConstraints.length && inputObligations.length > 0 && inputObligations.every(row => row.kind === "code"), reviews, bindingChecks }
}

// endregion DEPENDENCY IMPACT

// =============================================================================
// region CURRENT BINDING CHECKS
// =============================================================================

function currentCanonicalRead(snapshot, ref) {
  try {
    if (ref.kind === "contract") {
      const kind = snapshot.map.nodes.some(row => row.id === ref.id) ? "node-contract" : "requirement"
      const object = productObjectRef(snapshot.map, kind, ref.id); return { kind: ref.kind, id: ref.id, hash: object.semanticHash, revision: object.revision }
    }
    if (["interface", "constraint"].includes(ref.kind)) { const object = productObjectRef(snapshot.map, ref.kind, ref.id); return { kind: ref.kind, id: ref.id, hash: object.semanticHash, revision: object.revision } }
    if (ref.kind === "evidence") return productSignatures(snapshot, { evidenceIds: [ref.id] }).find(row => row.kind === "evidence" && row.id === ref.id)
    return null
  } catch { return null }
}

function allowedEffect(snapshot, binding, effect) {
  const files = binding.nodeIds.flatMap(id => snapshot.map.nodes.find(row => row.id === id)?.contract.buildRealization.value?.allowedFiles ?? [])
  const roots = snapshot.authority.repositories.filter(row => row.role === "active").map(row => row.root)
  const allowed = files.some(file => resolve(file) === resolve(effect.file) || roots.some(root => resolve(root, file) === resolve(effect.file)))
  const target = snapshot.authority.targets.find(row => row.id === effect.targetId)
  return allowed && target && snapshot.authority.repositories.some(row => { const delta = relative(row.root, effect.file); return row.id === target.repositoryId && row.role === "active" && delta && delta !== ".." && !delta.startsWith(`..${sep}`) && !isAbsolute(delta) })
}

function effectiveCodeRead(snapshot, binding, expected, observation, ownedEffects, blockers) {
  const source = snapshot.map.sources.find(row => row.id === expected.id)
  const effects = ownedEffects.filter(effect => effect.observation.ref.kind === "code" && effect.observation.ref.id === expected.id)
  let hash = expected.hash; const seenPermits = new Set(), seenIds = new Set()
  for (const effect of effects) {
    const invalid = validateOwnedCodeEffect(effect)
    if (invalid.length || effect.bindingId !== binding.id || binding.invocationId && effect.invocationId !== binding.invocationId || effect.beforeHash !== hash || effect.afterHash !== effect.observation.selectedContentHash || effect.afterHash !== effect.observation.ref.hash || effect.observation.method !== "filesystem-read" || resolve(effect.file) !== resolve(effect.observation.resolvedLocator) || source && resolve(source.locator) !== resolve(effect.file) || seenPermits.has(effect.permitId) || seenIds.has(effect.id) || !allowedEffect(snapshot, binding, effect)) {
      blockers.push(issue("STALE_INPUT", `ownedEffects.${effect.id}`, "Owned mutation does not join the binding, allowed target/file or observed single-use effect chain")); return null
    }
    seenPermits.add(effect.permitId); seenIds.add(effect.id); hash = effect.afterHash
  }
  return observation ? { ...observation.ref, hash: observation.selectedContentHash } : null
}

function validateCarryForward(binding, snapshot, receipt, checked) {
  return !validateProductRecord(receipt, "CompatibilityReceipt").length && receipt.bindingId === binding.id && receipt.fromMapRevision === binding.mapRevision && receipt.toMapRevision === snapshot.map.revision && hashProductValue([...receipt.checkedSignatures].sort((a, b) => key(a).localeCompare(key(b)))) === hashProductValue([...checked].sort((a, b) => key(a).localeCompare(key(b))))
}

// Responsibility: compare the frozen read set with actual canonical and external reads.
// Input: snapshot, binding, observations/effects/optional compatibility receipt.
// Output: exact changed reads and blockers; decision: readiness at the boundary.
export function checkProductBinding(snapshot, binding, { observations, ownedEffects = [], carryForward = null } = {}) {
  const blockers = validateProductBinding(binding), checked = [], changed = []
  const result = status => ({ status, bindingId: binding?.id ?? "invalid", fromMapRevision: binding?.mapRevision ?? 1, toMapRevision: snapshot.map.revision, checked, changed, blockers })
  if (blockers.length) return result("blocked")
  if (binding.projectId !== snapshot.map.projectId || binding.mapId !== snapshot.map.id || binding.mapRevision > snapshot.map.revision || binding.realizationRevision > snapshot.realization.revision) blockers.push(issue("AUTHORITY_CONFLICT", "binding", "Frozen binding belongs to another product or a future revision"))
  if (!Array.isArray(observations)) blockers.push(issue("MISSING_SOURCE", "observations", "Required actual-source observations were not supplied"))
  const observed = new Map()
  for (const observation of observations ?? []) {
    const invalid = validateProductRecord(observation, "SignatureObservation"); if (invalid.length) { blockers.push(...invalid); continue }
    if (observed.has(key(observation.ref))) blockers.push(issue("MISSING_SOURCE", "observations", "Conflicting duplicate actual-source observation"))
    observed.set(key(observation.ref), observation)
  }
  let required = []
  try { required = productSignatures(snapshot, { nodeIds: binding.nodeIds }) } catch (error) { blockers.push(issue(error.code ?? "MISSING_SOURCE", "binding.nodeIds", error.message)) }
  for (const ref of required) if (!binding.reads.some(row => key(row) === key(ref))) blockers.push(issue("MISSING_SOURCE", "binding.reads", `Required contract/owner read ${key(ref)} is omitted`))
  for (const expected of binding.reads) {
    const observation = observed.get(key(expected)); let current
    if (["owner", "code"].includes(expected.kind)) {
      const source = snapshot.map.sources.find(row => row.id === expected.id)
      if (!source || source.kind !== expected.kind || !observation || observation.method === "canonical-object-read" || observation.ref.hash !== observation.selectedContentHash || observation.locator !== source.locator) blockers.push(issue("MISSING_SOURCE", `binding.reads.${expected.id}`, "External owner/code input lacks an actual current content read"))
      current = expected.kind === "code" ? effectiveCodeRead(snapshot, binding, expected, observation, ownedEffects, blockers) : observation?.ref ?? null
      const effects = ownedEffects.filter(effect => effect.observation.ref.id === expected.id)
      const effectiveHash = effects.at(-1)?.afterHash ?? expected.hash
      const expectedCurrent = expected.kind === "code" ? { ...expected, hash: effectiveHash } : expected
      if (!equalRef(expectedCurrent, current)) changed.push({ expected, observed: current, reason: effects.length ? "Observed code differs from recorded owned effects" : "Actual external input content/revision changed" })
      const evidenceBaseline = expected.kind === "code" && binding.reads.filter(ref => ref.kind === "evidence").some(ref => matchesProductCodeBaseline(snapshot, ref.id, expected))
      let declaredHash
      try { declaredHash = source ? productExternalSourceHash(source) : null } catch (error) { blockers.push(issue("MISSING_SOURCE", expected.id, error.message)) }
      if (source && declaredHash !== expected.hash && !evidenceBaseline) changed.push({ expected, observed: { kind: expected.kind, id: source.id, hash: declaredHash, revision: source.revision ?? "unversioned" }, reason: "Canonical external input declaration changed without an immutable observed build-evidence baseline" })
    } else {
      current = currentCanonicalRead(snapshot, expected)
      if (!observation || observation.method !== "canonical-object-read" || !equalRef(current, observation.ref) || observation.selectedContentHash !== current?.hash) blockers.push(issue("MISSING_SOURCE", `binding.reads.${expected.id}`, "Canonical read was not delivered by the fresh guard"))
      if (!equalRef(expected, current)) changed.push({ expected, observed: current, reason: "Selected canonical meaning or proof changed" })
    }
    if (current) checked.push(current)
  }
  for (const effect of ownedEffects) if (!binding.reads.some(ref => ref.kind === "code" && ref.id === effect.observation.ref.id)) blockers.push(issue("STALE_INPUT", `ownedEffects.${effect.id}`, "Effect has no issued code baseline"))
  if (blockers.length) return result("blocked")
  if (changed.length) return result("stale")
  if (binding.mapRevision !== snapshot.map.revision) {
    if (carryForward && !validateCarryForward(binding, snapshot, carryForward, checked)) { blockers.push(issue("STALE_INPUT", "carryForward", "Compatibility receipt names another binding, revision or current signature set")); return result("blocked") }
    return result("compatible")
  }
  return result("current")
}

// endregion CURRENT BINDING CHECKS

// =============================================================================
// region HISTORICAL RATIONALE CHECKS
// =============================================================================

// Responsibility: retain old analysis rationale after an observed authorized build.
// Code/evidence reads remain historic; this result never authorizes edits or closure.
export function checkProductHistoricalInputs(snapshot, binding, { observations } = {}) {
  const blockers = validateProductBinding(binding), changed = [], checked = []
  const result = status => ({ status, bindingId: binding?.id ?? "invalid", fromMapRevision: binding?.mapRevision ?? 1, toMapRevision: snapshot.map.revision, checked, changed, blockers })
  if (blockers.length) return result("blocked")
  if (binding.projectId !== snapshot.map.projectId || binding.mapId !== snapshot.map.id || binding.mapRevision > snapshot.map.revision) blockers.push(issue("AUTHORITY_CONFLICT", "binding", "Historical rationale belongs to another product or a future revision"))
  if (!Array.isArray(observations)) blockers.push(issue("MISSING_SOURCE", "observations", "Historical desired/owner inputs need fresh actual observations"))
  for (const expected of binding.reads.filter(ref => !["code", "evidence"].includes(ref.kind))) {
    const matches = (observations ?? []).filter(row => key(row.ref) === key(expected))
    if (matches.length !== 1 || validateProductRecord(matches[0], "SignatureObservation").length) { blockers.push(issue("MISSING_SOURCE", expected.id, "Missing or conflicting historical meaning observation")); continue }
    const observation = matches[0], current = expected.kind === "owner" ? observation.ref : currentCanonicalRead(snapshot, expected)
    if (expected.kind === "owner") {
      const source = snapshot.map.sources.find(row => row.id === expected.id && row.kind === "owner")
      if (!source || observation.method === "canonical-object-read" || observation.locator !== source.locator || observation.ref.hash !== observation.selectedContentHash) blockers.push(issue("MISSING_SOURCE", expected.id, "Historical owner was not actually read at its declared locator"))
    } else if (observation.method !== "canonical-object-read" || !equalRef(current, observation.ref)) blockers.push(issue("MISSING_SOURCE", expected.id, "Historical meaning observation is not canonical/current"))
    if (!equalRef(expected, current)) changed.push({ expected, observed: current, reason: "Historical desired meaning or owner input changed" })
    if (current) checked.push(current)
  }
  return result(blockers.length ? "blocked" : changed.length ? "stale" : binding.mapRevision === snapshot.map.revision ? "current" : "compatible")
}

// endregion HISTORICAL RATIONALE CHECKS
