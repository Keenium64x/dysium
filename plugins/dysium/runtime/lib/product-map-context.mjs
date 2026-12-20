import { randomUUID, createHash } from "node:crypto"
import { readFileSync, realpathSync } from "node:fs"
import { resolve, isAbsolute, relative } from "node:path"
import { productGlobalSourceContext, productTargetEvidence, productSignatures, productObjectRef, productSemanticPayload, hashProductValue, validateProductBinding, validateIndependentProductReview, productReviewScope, assertProductReviewContext, selectProductSourceSection } from "./product-map.mjs"
import { checkProductBinding } from "./product-map-impact.mjs"
import { readRetainedProductSource, readProductFilesystemSource } from "./product-map-store.mjs"

// =============================================================================
// region PRODUCT CONTEXT
// =============================================================================

const copy = value => structuredClone(value)
const bytesHash = value => createHash("sha256").update(value).digest("hex")
const issue = (code, path, message) => ({ code, path, message })
const refsIn = value => {
  if (!value || typeof value !== "object") return []
  return [...(value.sourceId && value.sourceRevision && value.locator && value.hash ? [value] : []), ...Object.values(value).flatMap(refsIn)]
}
const refFor = source => ({ sourceId: source.id, sourceRevision: String(source.revision ?? "unversioned"), locator: source.locator, section: source.section ?? null, hash: source.hash })
const ancestorIds = (map, ids) => {
  const result = new Set()
  for (const id of ids) {
    let parent = map.nodes.find(node => node.id === id)?.parentId
    while (parent && !result.has(parent)) { result.add(parent); parent = map.nodes.find(node => node.id === parent)?.parentId }
  }
  return [...result]
}

function selectContext(snapshot, task, { includeDescendants = true, includePrerequisites = true } = {}) {
  const map = snapshot.map, ids = new Set(task.nodeIds ?? [])
  let grew = true
  while (grew) {
    grew = false
    for (const node of map.nodes) if (includeDescendants && ids.has(node.parentId) && node.lifecycle === "active" && !ids.has(node.id)) { ids.add(node.id); grew = true }
  }
  // Prerequisites bring their own contracts, not every unrelated descendant they own.
  grew = true
  while (grew) {
    grew = false
    for (const edge of map.edges) if (ids.has(edge.from) && (edge.kind === "governed-by" || includePrerequisites && edge.kind === "prerequisite") && !ids.has(edge.to)) { ids.add(edge.to); grew = true }
  }
  const nodes = map.nodes.filter(node => ids.has(node.id))
  const ancestors = map.nodes.filter(node => ancestorIds(map, [...ids]).includes(node.id))
  const edges = map.edges.filter(edge => ids.has(edge.from) || ids.has(edge.to))
  const neighborIds = [...new Set(edges.flatMap(edge => [edge.from, edge.to]).filter(id => !ids.has(id)))]
  const neighbors = map.nodes.filter(node => neighborIds.includes(node.id)).map(node => {
    const related = edges.filter(edge => edge.from === node.id || edge.to === node.id)
    const affected = related.flatMap(edge => edge.affectedSections).map(path => path.replace(/^contract\./, "").split(".")[0])
    const includeComponentInterface = includePrerequisites || related.some(edge => edge.kind === "reuses-owner" || edge.interfaceId && (node.contract.components.value ?? []).some(owner => owner.id === edge.interfaceId))
    const areas = new Set(["services", ...(includeComponentInterface ? ["components"] : []), "integrations", "actorsAccess", "verification", ...affected, ...(related.some(edge => edge.kind === "shares-data") ? ["data", "businessLogic"] : [])])
    return { id: node.id, title: node.title, purpose: node.purpose, outcome: node.outcome,
      contract: Object.fromEntries(Object.entries(node.contract).filter(([key]) => areas.has("*") || areas.has(key))) }
  })
  const requirements = (map.requirements ?? []).filter(row => (task.requirementIds ?? []).includes(row.id) || task.phase === "map-review" && !row.coverage.length || row.coverage.some(ref => ids.has(ref.nodeId)))
  const constraintIds = [...new Set([...nodes, ...ancestors].flatMap(node => node.inheritedConstraintIds))]
  const constraints = map.globalConstraints.filter(row => constraintIds.includes(row.id) || !row.nodeIds?.length || row.nodeIds.some(id => ids.has(id)))
  const globalContext = task.phase === "map-review" ? productGlobalSourceContext(map, [...ids]) : null
  const selected = { purpose: map.purpose, authority: copy(snapshot.authority), task: copy(task), ...(globalContext?.included ? { originalContextAnchors: copy(globalContext.anchors), globalContextReview: { ownerNodeIds: globalContext.ownerNodeIds, responsibility: "Check the exact original context-only text for hidden actionable requirements or misclassification; it is supplied with the source fragments." } } : {}), nodes: copy(nodes), ancestorPurpose: ancestors.map(({ id, title, purpose, outcome, scope }) => ({ id, title, purpose, outcome, scope })),
    inheritedContracts: copy(ancestors.map(node => ({ id: node.id, nonfunctional: node.contract.nonfunctional, inheritedConstraintIds: node.inheritedConstraintIds }))), requirements: copy(requirements), constraints: copy(constraints), interfaces: copy(edges), consumerObligations: copy(neighbors) }
  const sourceIds = [...new Set(nodes.flatMap(node => node.sourceIds).concat(requirements.flatMap(row => row.anchors.map(anchor => anchor.sourceId)), constraints.flatMap(row => row.sourceIds ?? []), refsIn(selected).map(ref => ref.sourceId), (selected.originalContextAnchors ?? []).map(anchor => anchor.sourceId)))]
  const explicitRefs = refsIn(selected)
  const sourceRefs = [...new Map([...sourceIds.filter(id => !explicitRefs.some(ref => ref.sourceId === id)).map(id => map.sources.find(row => row.id === id)).filter(Boolean).map(refFor), ...explicitRefs].map(ref => [hashProductValue(ref), ref])).values()]
  const signatureNodeIds = [...ids, ...ancestors.map(node => node.id)]
  const codeSourceIds = [...new Set([...sourceIds, ...map.nodes.filter(node => signatureNodeIds.includes(node.id)).flatMap(node => [...node.sourceIds, ...refsIn(node.contract).map(ref => ref.sourceId)])])].filter(id => map.sources.some(source => source.id === id && source.kind === "code"))
  const proof = productTargetEvidence(snapshot, { nodeIds: [...ids], sourceIds: codeSourceIds, targetId: task.targetId })
  const evidenceIds = proof.evidenceIds
  if (proof.records.length || task.phase === "review") selected.realization = { records: copy(proof.records), evidence: copy(snapshot.realization.evidence.filter(row => evidenceIds.includes(row.id) && proof.records.some(record => record.evidenceIds.includes(row.id)))) }
  if (proof.codeEvidenceIds.length) selected.codeBaselines = { purpose: "Current authenticated source continuity for this exact target, including prior features; this does not verify the selected feature's behavior", evidence: copy(snapshot.realization.evidence.filter(row => proof.codeEvidenceIds.includes(row.id))), attestations: copy((snapshot.realization.codeBaselines ?? []).filter(row => proof.codeEvidenceIds.includes(row.evidenceId))) }
  let reads = [], signatureIssues = []
  try { reads = productSignatures(snapshot, { nodeIds: [...ids, ...ancestors.map(node => node.id)], interfaceIds: edges.map(edge => edge.interfaceId).filter(Boolean), requirementIds: requirements.map(row => row.id), constraintIds: constraints.map(row => row.id), sourceIds, evidenceIds, codeBaselineEvidenceIds: proof.codeEvidenceIds, targetId: task.targetId }) }
  catch (error) { signatureIssues = [issue("MISSING_SOURCE", "signatures", error.message)] }
  for (const id of neighborIds) {
    try { const object = productObjectRef(map, "node-contract", id); reads.push({ kind: "contract", id, hash: object.semanticHash, revision: object.revision }) }
    catch (error) { signatureIssues.push(issue("MISSING_SOURCE", `consumerObligations.${id}`, error.message)) }
  }
  reads = [...new Map(reads.map(ref => [`${ref.kind}:${ref.id}`, ref])).values()]
  return { selected, sourceRefs, reads, nodeIds: [...ids], sourceIds, signatureIssues, evidenceIds }
}

// A deliberately high UTF-8-byte upper estimate also works for code and non-ASCII text.
function measurement(text, budget, measureTokens) {
  const supplied = typeof measureTokens === "function" ? measureTokens(text) : null
  const count = typeof supplied === "number" ? supplied : supplied?.tokens
  if (supplied !== null && (!Number.isFinite(count) || count < 0)) throw new Error("CONTEXT_INSUFFICIENT: supplied token measurement is invalid")
  return { method: Number.isFinite(count) ? supplied?.method ?? "supplied-token-counter" : "utf8-bytes-upper-estimate",
    accuracy: Number.isFinite(count) ? supplied?.accuracy ?? "caller-supplied measurement" : "conservative estimate; tokenizer not available",
    inputTokens: Number.isFinite(count) ? Math.ceil(count) : Buffer.byteLength(text, "utf8"),
    overheadTokens: budget.overheadTokens, reservedTokens: budget.investigationTokens + budget.outputTokens, limitTokens: budget.limitTokens }
}

function normalizeBudget(budget = {}) {
  const result = { limitTokens: budget.limitTokens ?? 32000, overheadTokens: budget.overheadTokens ?? 2000,
    investigationTokens: budget.investigationTokens ?? 8000, outputTokens: budget.outputTokens ?? 4000 }
  for (const [key, value] of Object.entries(result)) if (!Number.isInteger(value) || value < 0) throw new Error(`CONTEXT_INSUFFICIENT: invalid ${key}`)
  if (result.limitTokens === 0 || result.investigationTokens === 0 || result.outputTokens === 0) throw new Error("CONTEXT_INSUFFICIENT: investigation and output reserves are required")
  return result
}

function retrieveFragment(snapshot, sourceRef, readFragment, reason, codeBaseline = null) {
  const source = snapshot.map.sources.find(row => row.id === sourceRef.sourceId)
  if (!source || source.status !== "current") throw new Error("Required source is missing or not current")
  const actual = readFragment({ sourceRef: copy(sourceRef), source: { ...copy(source), section: sourceRef.section }, authority: copy(snapshot.authority) })
  if (actual?.method === "filesystem-absence") {
    const observed = readProductFilesystemSource({ source, authority: snapshot.authority })
    const expected = codeBaseline?.hash ?? sourceRef.hash
    if (source.kind !== "code" || observed.method !== "filesystem-absence" || observed.absenceHash !== expected || actual.absenceHash !== observed.absenceHash || resolve(actual.resolvedLocator) !== observed.resolvedLocator) throw new Error("Declared new code file no longer matches its physically observed absence")
    const content = `Declared new code file physically observed absent: ${observed.resolvedLocator}`
    return { sourceRef: copy(sourceRef), sourceKind: source.kind, hash: observed.absenceHash, fullSourceHash: observed.absenceHash, reason, content, fullText: content, ...(codeBaseline ? { codeBaseline: copy(codeBaseline) } : {}), resolvedLocator: observed.resolvedLocator, method: observed.method, readId: observed.readId, observedAt: observed.observedAt }
  }
  if (!actual || actual.verification !== "observed" || (typeof actual.content !== "string" && !Buffer.isBuffer(actual.bytes))) throw new Error("Source reader must return actual observed content")
  if (!actual.resolvedLocator || !["filesystem-read", "provider-read"].includes(actual.method) || !actual.readId || !actual.observedAt) throw new Error("Source reader must identify its actual read and resolved locator")
  const raw = actual.bytes ?? Buffer.from(actual.content, "utf8"), fullHash = bytesHash(raw)
  const expectedFullHash = source.kind === "code" && codeBaseline ? codeBaseline.hash : sourceRef.hash
  if ((!sourceRef.section || source.kind !== "owner") && fullHash !== expectedFullHash) throw new Error("Required source payload changed since publication or its recorded realization baseline")
  let content = raw.toString("utf8")
  if (sourceRef.section) {
    if (typeof actual.selectedContent !== "string") throw new Error("Reader must return the complete exact selected section")
    content = actual.selectedContent
    if (content !== selectProductSourceSection({ ...source, section: sourceRef.section }, raw.toString("utf8"))) throw new Error("Selected fragment differs from the actual declared source section")
    const expectedSectionHash = source.sections?.find(row => row.section === sourceRef.section)?.hash
    if (source.kind !== "code" && (!expectedSectionHash || bytesHash(content) !== expectedSectionHash)) throw new Error("Required selected source section changed since publication")
  }
  if (actual.method === "provider-read" && String(actual.revision) !== sourceRef.sourceRevision) throw new Error("Provider revision changed")
  return { sourceRef: copy(sourceRef), sourceKind: source.kind, hash: bytesHash(content), fullSourceHash: fullHash, reason, content, fullText: raw.toString("utf8"), ...(codeBaseline ? { codeBaseline: copy(codeBaseline) } : {}),
    resolvedLocator: actual.resolvedLocator, method: actual.method, readId: actual.readId, observedAt: actual.observedAt }
}

function finishCompilation(binding, content, fragments, availableSources, expansions, budget, measureTokens, blockers) {
  const manifest = { fragments: fragments.map(record => ({ sourceRef: copy(record.sourceRef), hash: record.hash, reason: record.reason, tokens: measurement(record.content, budget, measureTokens).inputTokens })),
    expansions: copy(expansions), availableSources: copy(availableSources), measurement: null }
  const packet = { ...copy(content), binding: copy(binding), manifest: copy(manifest), budget: copy(budget),
    retrievalObservations: fragments.map(({ content, fullText, tokens, ...record }) => copy(record)) }
  const measured = measurement(JSON.stringify(packet), budget, measureTokens)
  manifest.measurement = measured
  packet.manifest = copy(manifest)
  const split = measured.inputTokens + measured.overheadTokens + measured.reservedTokens > measured.limitTokens
  return { status: blockers.length ? "blocked" : split ? "split-required" : "ready", packet: blockers.length || split ? null : packet,
    binding: copy(binding), manifest, blockers, suggestedSplits: split ? binding.nodeIds.map(nodeId => ({ nodeIds: [nodeId], reason: "Complete required meaning exceeds available input after investigation/output reserves" })) : [] }
}

function selectedBuildSource(snapshot, selected, fragment) {
  if (!["build", "map-review"].includes(selected.task.phase) || !["user", "manual-contract", "historical", "seed"].includes(fragment.sourceKind)) return fragment
  // An explicit contract SourceRef requires its complete declared fragment.
  if (refsIn(selected).some(ref => ref.sourceId === fragment.sourceRef.sourceId)) return fragment
  const anchors = [...new Map([...selected.requirements.flatMap(row => row.anchors), ...(selected.originalContextAnchors ?? [])].filter(anchor => anchor.sourceId === fragment.sourceRef.sourceId).map(anchor => [hashProductValue(anchor), anchor])).values()]
  if (!anchors.length) return refsIn(selected).some(ref => ref.sourceId === fragment.sourceRef.sourceId) ? fragment : null
  const excerpts = anchors.map(anchor => {
    if (anchor.hash !== fragment.fullSourceHash) throw new Error("Required original anchor differs from the physically retained complete source")
    const source = snapshot.map.sources.find(row => row.id === anchor.sourceId)
    const content = anchor.kind === "span" ? fragment.fullText.slice(anchor.start, anchor.end) : source.sections?.find(row => row.section === anchor.section)?.exactText ?? anchor.exactText
    if (typeof content !== "string" || !fragment.fullText.includes(content)) throw new Error("Required original section is absent from the actual retained payload")
    if (bytesHash(content) !== anchor.excerptHash) throw new Error("Required original excerpt differs from its exact retained anchor")
    return { anchor: copy(anchor), content }
  })
  const content = excerpts.map(row => row.content).join("\n\n")
  return { ...fragment, content, hash: bytesHash(content), anchors: excerpts.map(row => row.anchor), reason: "Complete exact original excerpts governing the selected resulting build contracts" }
}

// Responsibility: deliver code bodies for their actual role without dropping contracts or live read signatures.
function requiresImplementationBody(snapshot, selected, ref) {
  if (refsIn({ nodes: selected.nodes, inheritedContracts: selected.inheritedContracts, constraints: selected.constraints, consumerObligations: selected.consumerObligations }).some(owner => owner.sourceId === ref.sourceId)) return true
  const task = selected.task
  if (task.phase === "map-review" && !Array.isArray(task.readFiles)) return false
  const files = task.phase === "build" ? task.allowedFiles : Array.isArray(task.readFiles) ? task.readFiles : null
  if (files === null || files === undefined) return true
  const target = snapshot.authority.targets.find(row => row.id === task.targetId)
  const repository = snapshot.authority.repositories.find(row => row.id === target?.repositoryId)
  return Boolean(repository && files.some(file => resolve(repository.root, file) === resolve(ref.locator)))
}

// Responsibility: keep explicit read-only inventory expandable without hiding a governing owner.
// Input: complete selected meaning and an observed owner ref. Output: safe body deferral only.
function permitsOwnerInventory(selected, ref) {
  if (selected.task.phase !== "map-review" || !selected.task.inventorySourceIds?.includes(ref.sourceId)) return false
  const governing = { nodes: selected.nodes, inheritedContracts: selected.inheritedContracts, constraints: selected.constraints, consumerObligations: selected.consumerObligations }
  if (refsIn(governing).some(owner => owner.sourceId === ref.sourceId)) return false
  const originalAnchors = [...selected.requirements.flatMap(row => row.anchors), ...(selected.originalContextAnchors ?? [])]
  if (originalAnchors.some(anchor => anchor.sourceId === ref.sourceId)) return false
  const principleOwners = [...selected.nodes.map(node => node.contract.nonfunctional), ...selected.inheritedContracts.map(row => row.nonfunctional), ...selected.consumerObligations.map(node => node.contract.nonfunctional)]
  return ![...selected.constraints, ...principleOwners.flatMap(area => area?.value ?? [])].some(rule => rule.sourceIds?.includes(ref.sourceId))
}

export function compileProductContext(snapshot, task, { budget, readFragment, measureTokens, candidateReview = false, includeDescendants = true, includePrerequisites = true } = {}) {
  if ((!includeDescendants || !includePrerequisites) && (!candidateReview || !["analysis", "solution", "map-review"].includes(task.phase))) throw new Error("AUTHORITY_CONFLICT: exact-node selection is reserved for readonly candidate review")
  const selected = selectContext(snapshot, task, { includeDescendants, includePrerequisites }), limits = normalizeBudget(budget), blockers = [...selected.signatureIssues], fragments = [], implementationSources = []
  const binding = { id: randomUUID(), projectId: snapshot.map.projectId, mapId: snapshot.map.id, mapRevision: snapshot.map.revision,
    realizationRevision: snapshot.realization.revision, nodeIds: selected.nodeIds, reads: selected.reads, workId: task.workId, questionId: task.questionId,
    stationId: task.station?.stationId ?? null, invocationId: null }
  if (validateProductBinding(binding).length) blockers.push(issue("INCOMPLETE_CONTRACT", "binding", "Invalid persistent task binding"))
  const readonlyCandidate = candidateReview && ["analysis", "solution", "map-review"].includes(task.phase)
  for (const id of task.inventorySourceIds ?? []) if (!readonlyCandidate || task.phase !== "map-review" || !selected.sourceIds.includes(id) || snapshot.map.sources.find(source => source.id === id)?.kind !== "owner") blockers.push(issue("AUTHORITY_CONFLICT", "task.inventorySourceIds", "Only an associated observed owner can be explicit inventory during read-only candidate map review"))
  for (const nodeId of task.nodeIds ?? []) if (!snapshot.map.nodes.some(node => node.id === nodeId && (node.lifecycle === "active" || readonlyCandidate))) blockers.push(issue("INCOMPLETE_CONTRACT", `task.nodeIds.${nodeId}`, "Unknown or retired target outside an explicit readonly candidate review"))
  if (candidateReview && !readonlyCandidate) blockers.push(issue("AUTHORITY_CONFLICT", "candidateReview", "Candidate review cannot authorize build or implementation review"))
  for (const sourceId of selected.sourceIds) if (!snapshot.map.sources.some(source => source.id === sourceId)) blockers.push(issue("MISSING_SOURCE", `sources.${sourceId}`, "Required source is absent"))
  for (const nodeId of selected.nodeIds) if (!snapshot.map.nodes.some(node => node.id === nodeId)) blockers.push(issue("INCOMPLETE_CONTRACT", `nodes.${nodeId}`, "Required dependency is absent"))
  if (!snapshot.authority.targets.some(target => target.id === task.targetId)) blockers.push(issue("AUTHORITY_CONFLICT", "task.targetId", "Task must name an actual declared target identity"))
  if (!selected.nodeIds.length) blockers.push(issue("INCOMPLETE_CONTRACT", "task.nodeIds", "An explicit persistent feature target is required"))
  for (const node of selected.selected.nodes) {
    if (node.lifecycle !== "active" && !readonlyCandidate) blockers.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.lifecycle`, "Retired meaning is available only to an explicit readonly candidate review"))
    if (node.status !== "accepted" && task.phase === "build") blockers.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}`, "Build requires accepted feature meaning"))
    if (node.openDecisionIds.length && task.phase === "build") blockers.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.openDecisionIds`, "Required decisions remain open"))
  }
  if (task.phase === "build") {
    const permittedFiles = selected.selected.nodes.flatMap(node => node.contract.buildRealization.applicability === "required" ? node.contract.buildRealization.value.allowedFiles : [])
    if ((task.allowedFiles ?? []).some(file => !permittedFiles.includes(file))) blockers.push(issue("AUTHORITY_CONFLICT", "task.allowedFiles", "Requested edit exceeds the accepted build contract"))
  }
  for (const ref of selected.sourceRefs) {
    try {
      if (!readFragment) throw new Error("Required source reader unavailable")
      const codeBaseline = selected.reads.find(read => read.kind === "code" && read.id === ref.sourceId)
      const observed = retrieveFragment(snapshot, ref, readFragment, codeBaseline && codeBaseline.hash !== ref.hash ? "Required current code frozen from recorded realization evidence" : "Required contract, inherited constraint or owner", codeBaseline)
      if (observed.sourceKind === "code" && !requiresImplementationBody(snapshot, selected.selected, ref) || readonlyCandidate && observed.sourceKind === "owner" && permitsOwnerInventory(selected.selected, ref)) {
        implementationSources.push({ sourceRef: copy(ref), injected: false, role: observed.sourceKind === "owner" ? "explicit observed owner inventory" : "observed implementation inventory", reason: observed.sourceKind === "owner" ? "Explicit read-only inventory: complete governing owners, principles and original wording remain delivered. This associated owner body is retrievable; a live hash does not imply semantic inspection." : "Complete governing SourceRefs and this stage's edit/result files are delivered. This other code body remains explicitly expandable; no semantic code inspection is inferred from a hash.", resolvedLocator: observed.resolvedLocator, method: observed.method, readId: observed.readId, observedAt: observed.observedAt, observedSourceHash: observed.fullSourceHash, sourceState: observed.method === "filesystem-absence" ? "physically-absent" : "present", ...(observed.codeBaseline ? { codeBaseline: copy(observed.codeBaseline) } : {}) })
        continue
      }
      const delivered = selectedBuildSource(snapshot, selected.selected, observed)
      if (delivered) fragments.push(delivered)
    }
    catch (error) { blockers.push(issue("MISSING_SOURCE", ref.locator, error.message)) }
  }
  const content = { instruction: "Use these complete resulting product contracts as the primary task instruction. Preserve inherited constraints and exact source wording. Request an explicit expansion when more source is needed; never silently truncate or broaden the task.",
    ...(!includePrerequisites ? { reviewBoundary: "Complete selected contracts are under review here. Prerequisites appear through their complete relevant public interfaces and frozen dependency signatures; each affected prerequisite contract needs its own accepting review before publication. Request an expansion if an interface is insufficient." } : {}),
    ...selected.selected, ...(implementationSources.length ? { implementationSources } : {}), fragments: fragments.map(({ sourceRef, content, anchors }) => ({ sourceRef, content, ...(anchors ? { anchors } : {}) })) }
  return finishCompilation(binding, content, fragments, snapshot.map.sources.filter(source => source.status === "current").map(refFor), [], limits, measureTokens, blockers)
}

export function expandProductContext(snapshot, packet, { sourceRef, reason, readFragment, measureTokens } = {}) {
  if (!reason?.trim()) throw new Error("CONTEXT_INSUFFICIENT: expansion needs a reason")
  if (packet.binding.mapRevision !== snapshot.map.revision) throw new Error("STALE_INPUT: reissue against the current map before expansion")
  const available = packet.manifest.availableSources.find(ref => hashProductValue(ref) === hashProductValue(sourceRef))
  if (!available) throw new Error("MISSING_SOURCE: expansion source is not in the recorded availability manifest")
  const frozen = copy(packet), blockers = [], fragments = frozen.manifest.fragments.map(record => ({ ...copy(record), ...copy(frozen.retrievalObservations?.find(row => hashProductValue(row.sourceRef) === hashProductValue(record.sourceRef)) ?? {}) }))
  const extra = productTargetEvidence(snapshot, { sourceIds: [sourceRef.sourceId], targetId: packet.task.targetId })
  const evidenceIds = new Set([...packet.binding.reads.filter(ref => ref.kind === "evidence").map(ref => ref.id), ...extra.evidenceIds])
  const newReads = productSignatures(snapshot, { sourceIds: [sourceRef.sourceId], evidenceIds: snapshot.realization.evidence.filter(row => evidenceIds.has(row.id)).map(row => row.id), codeBaselineEvidenceIds: [...(packet.codeBaselines?.evidence ?? []).map(row => row.id), ...extra.codeEvidenceIds], targetId: packet.task.targetId })
  const binding = { ...copy(packet.binding), id: randomUUID(), reads: [...new Map([...newReads, ...packet.binding.reads].map(ref => [`${ref.kind}:${ref.id}`, ref])).values()] }
  let fragment
  try { fragment = retrieveFragment(snapshot, sourceRef, readFragment, reason, binding.reads.find(ref => ref.kind === "code" && ref.id === sourceRef.sourceId)) } catch (error) { blockers.push(issue("MISSING_SOURCE", sourceRef.locator, error.message)) }
  if (fragment) {
    fragments.push(fragment); frozen.fragments.push({ sourceRef: fragment.sourceRef, content: fragment.content })
    if (frozen.implementationSources) frozen.implementationSources = frozen.implementationSources.map(row => hashProductValue(row.sourceRef) === hashProductValue(sourceRef) ? { ...row, injected: true, expansionReason: reason, observedSourceHash: fragment.fullSourceHash, readId: fragment.readId, observedAt: fragment.observedAt } : row)
  }
  if (extra.codeEvidenceIds.length) frozen.codeBaselines = { purpose: "Current authenticated source continuity only; no inherited feature verification", evidence: [...new Map([...(frozen.codeBaselines?.evidence ?? []), ...snapshot.realization.evidence.filter(row => extra.codeEvidenceIds.includes(row.id))].map(row => [row.id, copy(row)])).values()], attestations: [...new Map([...(frozen.codeBaselines?.attestations ?? []), ...(snapshot.realization.codeBaselines ?? []).filter(row => extra.codeEvidenceIds.includes(row.evidenceId))].map(row => [row.evidenceId, copy(row)])).values()] }
  delete frozen.binding; delete frozen.manifest; delete frozen.budget
  return finishCompilation(binding, frozen, fragments.map(row => ({ ...row, content: row.content ?? packet.fragments.find(fragment => hashProductValue(fragment.sourceRef) === hashProductValue(row.sourceRef))?.content ?? "" })), packet.manifest.availableSources,
    [...packet.manifest.expansions, { sourceRef: copy(sourceRef), reason, parentBindingId: packet.binding.id, bindingId: binding.id }], packet.budget, measureTokens, blockers)
}

export function bindQuestionWorkToProduct(work, snapshot, { capabilityTargets, questionTargets, candidateReview = false } = {}) {
  if (!work.graph) throw new Error("INCOMPLETE_CONTRACT: import the question graph before binding")
  const targets = { capabilityTargets: copy(capabilityTargets ?? {}), questionTargets: copy(questionTargets ?? {}) }
  for (const row of work.graph.capabilities) if (!targets.capabilityTargets[row.id]?.length) throw new Error(`INCOMPLETE_CONTRACT: missing persistent target for ${row.id}`)
  for (const question of work.graph.questions) if (!targets.questionTargets[question.id]?.length) throw new Error(`INCOMPLETE_CONTRACT: missing persistent target for ${question.id}`)
  const nodeIds = [...new Set(Object.values(targets.capabilityTargets).flat().concat(Object.values(targets.questionTargets).flat()))]
  if (nodeIds.some(id => !snapshot.map.nodes.some(node => node.id === id && (node.lifecycle === "active" || candidateReview)))) throw new Error("INCOMPLETE_CONTRACT: unknown or retired persistent target outside readonly candidate review")
  return { ...copy(work), ...targets, productReviewOnly: Boolean(candidateReview), productBindingRequirement: { required: true, projectId: snapshot.map.projectId, mapId: snapshot.map.id, reason: "Question work deliberately adopted canonical map", locatorHash: null },
    productBinding: { id: randomUUID(), projectId: snapshot.map.projectId, mapId: snapshot.map.id, mapRevision: snapshot.map.revision, realizationRevision: snapshot.realization.revision,
      nodeIds, reads: productSignatures(snapshot, { nodeIds }), workId: work.id, questionId: "work", stationId: work.stationBinding?.stationId ?? null, invocationId: null } }
}

export function recordProductCarryForward(work, packetId, check, { actor, because } = {}) {
  const packet = work.packets[packetId]
  if (!packet?.productBinding || !["compatible", "current"].includes(check.status) || check.bindingId !== packet.productBinding.id || check.changed.length || check.blockers.length) throw new Error("STALE_INPUT: carry-forward needs a complete compatible check for the exact binding")
  const effective = packet.productBinding.reads.map(ref => { const effect = Object.values(work.ownedCodeEffects ?? {}).filter(row => row.bindingId === packet.productBinding.id && row.observation.ref.id === ref.id).at(-1); return ref.kind === "code" && effect ? { ...ref, hash: effect.afterHash } : ref })
  if (hashProductValue([...check.checked].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`))) !== hashProductValue([...effective].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`)))) throw new Error("STALE_INPUT: compatibility check omitted an issued read")
  if (!actor?.trim() || !because?.trim()) throw new Error("Carry-forward needs actor and reason")
  const receipt = { id: randomUUID(), bindingId: check.bindingId, fromMapRevision: check.fromMapRevision, toMapRevision: check.toMapRevision,
    checkedSignatures: copy(check.checked), actor, because }
  const next = copy(work)
  next.productCarryForwards = { ...(next.productCarryForwards ?? {}), [receipt.id]: receipt }
  next.events.push({ type: "product-carried-forward", packetId, receiptId: receipt.id, because })
  return next
}

// Supported filesystem reader. Provider locators need their own actual-content adapter.
export function readProductSource({ source, locator = source.locator, authority }) {
  if (source.kind === "code") {
    const observed = readProductFilesystemSource({ source: { ...source, locator }, authority })
    if (observed.method === "filesystem-absence") return observed
    if (!source.section) return { ...observed, bytes: observed.content, content: observed.content.toString("utf8") }
  }
  let retained = null
  if (source.retention && !["owner", "code", "runtime"].includes(source.kind)) {
    retained = readRetainedProductSource(authority, source.id)
    if (retained.hash !== source.hash || retained.revision !== source.revision || hashProductValue(retained.retention) !== hashProductValue(source.retention)) throw new Error("MISSING_SOURCE: retained input differs from the declared immutable source")
    if (!retained.retention.textPath) throw new Error("MISSING_SOURCE: retained attachment has no reliable extracted text")
  }
  if (!retained && /^[a-z]+:\/\//i.test(locator)) throw new Error("MISSING_SOURCE: provider reader unavailable")
  const requested = retained?.retention.textPath ?? (isAbsolute(locator) ? locator : resolve(authority.authorityRoot, locator))
  const actual = realpathSync(requested)
  const roots = [authority.authorityRoot, ...(authority.repositories ?? []).map(row => row.root)]
  if (!roots.some(root => { const rel = relative(realpathSync(root), actual); return !rel.startsWith("..") && !isAbsolute(rel) })) throw new Error("AUTHORITY_CONFLICT: source escapes declared owner roots")
  const bytes = readFileSync(actual)
  let selectedContent
  if (source.section) {
    selectedContent = selectProductSourceSection(source, bytes.toString("utf8"))
  }
  return { bytes, content: bytes.toString("utf8"), selectedContent, resolvedLocator: actual, method: "filesystem-read", readId: randomUUID(), observedAt: new Date().toISOString(), verification: "observed" }
}

export function deriveIndependentProductReview(work, questionId, { ownerRoot, purpose = "consistency", evidenceIds = [] } = {}) {
  const answer = work.answers[questionId], packet = work.packets[answer?.packetId], candidate = packet?.productCandidate
  if (!answer || answer.outcome !== "accept" || answer.followups.length || !candidate || packet.question.phase !== "map-review") throw new Error("INCOMPLETE_CONTRACT: accepting independent candidate review is required")
  if (packet.productContext.candidateScope) {
    const actual = JSON.parse(readFileSync(packet.productContext.candidateScope.candidatePath, "utf8"))
    assertProductReviewContext(actual, packet.productContext, packet.productBinding)
  } else if (hashProductValue(packet.productContext.candidateMeaning) !== candidate.semanticHash) throw new Error("STALE_INPUT: review candidate meaning differs from the frozen semantic hash")
  if (answer.provenance?.verification !== "observed" || answer.provenance.actor !== answer.actor || answer.provenance.invocation !== answer.invocation || packet.dispatch.actor !== answer.actor || packet.productBinding.invocationId !== answer.invocation) throw new Error("AUTHORITY_CONFLICT: review requires its supported observed invocation")
  if (!isAbsolute(ownerRoot) || resolve(ownerRoot) !== resolve(work.projectRoot)) throw new Error("AUTHORITY_CONFLICT: review operational root differs from the registered work owner")
  const author = candidate.authorProvenance
  if (!author || author.actor === answer.actor || author.invocation === answer.invocation) throw new Error("AUTHORITY_CONFLICT: candidate author cannot review their own meaning")
  const receipt = { id: randomUUID(), purpose, candidate: { mapId: candidate.mapId, revision: candidate.revision, semanticHash: candidate.semanticHash }, author: copy(author), reviewer: copy(answer.provenance),
    workRef: { ownerRoot, workId: work.id, questionId, packetId: packet.id }, inputSignatures: copy(packet.productBinding.reads), outcome: answer.outcome, evidenceIds: copy(evidenceIds), unresolvedDecisionIds: [] }
  if (validateIndependentProductReview(receipt).length) throw new Error("INCOMPLETE_CONTRACT: invalid candidate review receipt")
  return receipt
}

// Called with the actual stored draft by the trusted product entry adapter.
export function freezeProductCandidate(compilation, candidate, authorProvenance, { measureTokens = null, candidatePath = null, scoped = false } = {}) {
  if (compilation.status !== "ready") return copy(compilation)
  const content = copy(compilation.packet)
  content.productCandidate = { mapId: candidate.id, revision: candidate.revision, semanticHash: hashProductValue(productSemanticPayload(candidate)), changeId: candidate.change.id, authorProvenance: copy(authorProvenance) }
  if (scoped) content.candidateScope = productReviewScope(candidate, compilation.binding.nodeIds, candidatePath)
  else content.candidateMeaning = productSemanticPayload(candidate)
  assertProductReviewContext(candidate, content, compilation.binding, { candidatePath })
  delete content.binding; delete content.manifest; delete content.budget
  const fragments = compilation.manifest.fragments.map(row => ({ ...copy(row), ...copy(compilation.packet.retrievalObservations?.find(record => hashProductValue(record.sourceRef) === hashProductValue(row.sourceRef)) ?? {}), content: compilation.packet.fragments.find(fragment => hashProductValue(fragment.sourceRef) === hashProductValue(row.sourceRef))?.content ?? "" }))
  return finishCompilation(compilation.binding, content, fragments, compilation.manifest.availableSources, compilation.manifest.expansions, compilation.packet.budget, measureTokens, [])
}

// endregion PRODUCT CONTEXT
