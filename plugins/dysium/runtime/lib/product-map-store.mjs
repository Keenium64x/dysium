import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, closeSync, realpathSync as walkedRealpathSync, readdirSync, lstatSync, statSync } from "node:fs"
import { resolve, dirname, isAbsolute, relative, sep } from "node:path"
import { randomUUID } from "node:crypto"
import { assertProductCodeBaselines, assertProductRecord, validateProductAuthority, validateProductMap, validateProductBinding, productMapError, hashProductValue, productSemanticPayload, productObjectRef, productSignatures, assertProductReviewContext, productSourceBinding, applyConceptualChange, productCodeAbsenceHash, selectProductSourceSection } from "./product-map.mjs"
import { checkProductBinding } from "./product-map-impact.mjs"

// One system call a path. The default walks every folder in JavaScript, which on
// a synced folder was two thirds of a read of the map (97 of 147 s, 2026-12-19).
const realpathSync = walkedRealpathSync.native

// =============================================================================
// region EXPLICIT AUTHORITY AND PERSISTENCE
// =============================================================================

const safeId = id => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(id) && id !== "." && id !== ".."
const storeRoot = authority => resolve(authority.authorityRoot, ".desyium", "product-map")
const inside = (root, path) => { const delta = relative(resolve(root), resolve(path)); return delta === "" || !delta.startsWith(`..${sep}`) && delta !== ".." && !isAbsolute(delta) }
const fileHash = path => existsSync(path) ? hashProductValue(readFileSync(path)) : null
const json = path => JSON.parse(readFileSync(path, "utf8"))
const bytes = value => `${JSON.stringify(value, null, 2)}\n`
const requireId = id => { if (!safeId(id)) throw productMapError("AUTHORITY_CONFLICT", "Invalid storage identity"); return id }

function atomicJson(path, value) {
  mkdirSync(dirname(path), { recursive: true }); const temporary = `${path}.${randomUUID()}.tmp`
  try { writeFileSync(temporary, bytes(value), { flag: "wx", mode: 0o600 }); renameSync(temporary, path) }
  finally { if (existsSync(temporary)) unlinkSync(temporary) }
}
function immutableJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  if (existsSync(path)) { if (hashProductValue(json(path)) !== hashProductValue(value)) throw productMapError("PUBLICATION_CONFLICT", "Immutable record identity already contains different content"); return }
  // Written beside its final name and renamed, so a write that fails part way
  // (ENOMEM on a 3.5 MB revision) leaves nothing under an immutable identity.
  // Every caller holds the store lock, so nothing can take the name between.
  atomicJson(path, value)
}
function withStoreLock(authority, operation) {
  const root = storeRoot(authority); mkdirSync(root, { recursive: true }); const path = resolve(root, "writer.lock")
  if (!inside(realpathSync(authority.authorityRoot), realpathSync(root))) throw productMapError("AUTHORITY_CONFLICT", "Canonical product-map store resolves outside its declared authority")
  let descriptor
  try { descriptor = openSync(path, "wx", 0o600) } catch (error) { if (error.code === "EEXIST") throw productMapError("PUBLICATION_CONFLICT", "A supported writer owns the product-map lock; its lock is never guessed stale"); throw error }
  try { return operation() } finally { closeSync(descriptor); unlinkSync(path) }
}
function readManifest(authority, { required = true } = {}) {
  const path = resolve(storeRoot(authority), "manifest.json")
  if (!existsSync(path)) { if (required) throw productMapError("MISSING_SOURCE", "Declared canonical product owner has no manifest"); return null }
  const manifest = assertProductRecord(json(path), "ProductManifest")
  if (manifest.projectId !== authority.projectId || authority.mapId && manifest.mapId !== authority.mapId || resolve(manifest.authority.authorityRoot) !== resolve(authority.authorityRoot) || resolve(manifest.authority.memoryPath) !== resolve(authority.memoryPath)) throw productMapError("AUTHORITY_CONFLICT", "Locator and canonical authority disagree")
  const invalid = validateProductAuthority(manifest.authority); if (invalid.length) throw productMapError("AUTHORITY_CONFLICT", "Canonical authority is invalid", invalid)
  return manifest
}
function completeAuthority(authority) {
  const manifest = readManifest(authority, { required: false }), initialPath = resolve(storeRoot(authority), "candidate-authority.json")
  const declared = manifest?.authority ?? (existsSync(initialPath) ? json(initialPath) : authority)
  if (declared.projectId !== authority.projectId || authority.mapId && declared.mapId !== authority.mapId || resolve(declared.authorityRoot) !== resolve(authority.authorityRoot) || resolve(declared.memoryPath) !== resolve(authority.memoryPath)) throw productMapError("AUTHORITY_CONFLICT", "Initial declaration and supplied locator disagree")
  const invalid = validateProductAuthority(declared); if (invalid.length) throw productMapError("AUTHORITY_CONFLICT", "Explicit project/app/repository/target authority is required", invalid)
  if (authority.mapId && hashProductValue(authority) !== hashProductValue(declared)) throw productMapError("AUTHORITY_CONFLICT", "Supplied full authority differs from the stored explicit declaration")
  return declared
}
function expectRevision(authority, expectedRevision) {
  const manifest = readManifest(authority, { required: false }), revision = manifest?.current.mapRevision ?? 0
  if (!Number.isInteger(expectedRevision) || revision !== expectedRevision) throw productMapError("STALE_INPUT", `Canonical map revision is ${revision}; expected ${expectedRevision}`)
  return manifest
}
function recordPath(authority, directory, id) { return resolve(storeRoot(authority), directory, `${requireId(String(id))}.json`) }
function storedPath(authority, path) {
  const absolute = resolve(storeRoot(authority), path)
  if (!inside(storeRoot(authority), absolute)) throw productMapError("AUTHORITY_CONFLICT", "Canonical record escapes its authority store")
  if (existsSync(absolute) && !inside(realpathSync(storeRoot(authority)), realpathSync(absolute))) throw productMapError("AUTHORITY_CONFLICT", "Canonical record symlink escapes its authority store")
  return absolute
}

export function readProductMap(authority, { revision = null } = {}) {
  const manifest = readManifest(authority), selected = revision ?? manifest.current.mapRevision
  const mapPath = selected === manifest.current.mapRevision ? storedPath(authority, manifest.current.mapPath) : recordPath(authority, "revisions", selected)
  const raw = readFileSync(mapPath), map = assertProductRecord(JSON.parse(raw.toString("utf8")), "ProductMapRevision")
  if (map.projectId !== manifest.projectId || map.id !== manifest.mapId || map.revision !== selected || selected === manifest.current.mapRevision && (hashProductValue(raw) !== manifest.current.mapFileHash || hashProductValue(productSemanticPayload(map)) !== manifest.current.mapSemanticHash)) throw productMapError("PUBLICATION_CONFLICT", "Canonical immutable map identity or content hash conflicts")
  for (const source of map.sources) if (source.retention || !["code", "owner", "runtime"].includes(source.kind)) validateRetainedSource(manifest.authority, source)
  const publicationFolder = resolve(storeRoot(authority), "publications")
  const publication = selected === manifest.current.mapRevision ? json(recordPath(authority, "publications", manifest.current.publicationId)) :
    readdirSync(publicationFolder).filter(path => path.endsWith(".json")).map(path => { try { return json(resolve(publicationFolder, path)) } catch { return null } }).find(row => row?.candidate.mapRevision === selected && row.status !== "prepared")
  if (!publication || publication.candidateMapFileHash !== hashProductValue(raw) || publication.candidate.mapSemanticHash !== hashProductValue(productSemanticPayload(map))) throw productMapError("PUBLICATION_CONFLICT", "Canonical publication journal is missing or conflicts with immutable candidate")
  assertProductRecord(publication, "PublicationRecord")
  if (publication.candidate.projectId !== map.projectId || publication.candidate.mapId !== map.id || publication.candidate.mapRevision !== selected || publication.candidateMapPath !== relative(storeRoot(authority), mapPath)) throw productMapError("PUBLICATION_CONFLICT", "Publication journal names another immutable map identity/path")
  if (selected === manifest.current.mapRevision) for (const descriptor of manifest.projectionInventory) {
    const result = publication.projections.find(row => row.id === descriptor.id)
    if (!result || result.path !== descriptor.path || result.required !== descriptor.required || descriptor.required && (descriptor.disabledReason || result.status === "disabled")) throw productMapError("PUBLICATION_CONFLICT", "Publication journal is missing or suppressing configured projection debt")
  }
  const realizationPath = selected === manifest.current.mapRevision ? storedPath(authority, manifest.current.realizationPath) : recordPath(authority, "realization", publication.candidate.realizationRevision)
  const realization = assertProductRecord(json(realizationPath), "RealizationRevision")
  if (realization.projectId !== map.projectId || selected === manifest.current.mapRevision && (realization.revision !== manifest.current.realizationRevision || productSourceBinding({ map, realization }).realizationHash !== manifest.current.realizationHash)) throw productMapError("PUBLICATION_CONFLICT", "Canonical realization binding conflicts")
  assertProductCodeBaselines(map, realization)
  const reviewReceipts = readIndependentProductReviews(manifest.authority, { ids: publication.independentReviewIds })
  return { authority: manifest.authority, map, realization, publication, manifest, reviewReceipts }
}

// endregion EXPLICIT AUTHORITY AND PERSISTENCE

// =============================================================================
// region RETAINED ORIGINAL SOURCES
// =============================================================================

// Responsibility: retain exact original bytes and text before extraction changes meaning.
// Input: declared source identity + actual bytes/text. Output: retained SourceRecord.
export function retainProductInputSource(authority, input) {
  requireId(input.id)
  const content = input.bytes ?? input.content ?? input.exactText
  if (content === undefined || content === null) throw productMapError("MISSING_SOURCE", "Original source bytes must be supplied")
  const original = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8"), text = input.text ?? input.exactText ?? (typeof content === "string" ? content : null)
  const originalPath = resolve(storeRoot(authority), "sources", input.id, "original.bin"), textPath = text === null ? null : resolve(dirname(originalPath), "text.txt")
  const record = { id: input.id, kind: input.kind, locator: input.locator, section: input.section ?? null, revision: input.revision ?? "1",
    hash: text === null ? hashProductValue(original) : hashProductValue(text), exactText: text, status: input.status ?? (text === null ? "unresolved" : "current"),
    retention: { originalPath, originalHash: hashProductValue(original), byteLength: original.length, mediaType: input.mediaType ?? "text/plain",
      textPath, textHash: text === null ? null : hashProductValue(text), extraction: text === null ? null : input.extraction ?? { method: "exact-text", version: "1", limitations: [] } }, ...(input.sections ? { sections: input.sections } : {}) }
  assertProductRecord(record, "SourceRecord")
  return withStoreLock(authority, () => {
    const metadata = resolve(dirname(originalPath), "record.json")
    mkdirSync(dirname(originalPath), { recursive: true })
    if (!inside(realpathSync(storeRoot(authority)), realpathSync(dirname(originalPath)))) throw productMapError("AUTHORITY_CONFLICT", "Retained source directory resolves outside the canonical store")
    for (const [path, value] of [[originalPath, original], ...(textPath ? [[textPath, Buffer.from(text, "utf8")]] : [])]) {
      if (existsSync(path)) { if (fileHash(path) !== hashProductValue(value)) throw productMapError("PUBLICATION_CONFLICT", "Retained original source cannot be overwritten") }
      else writeFileSync(path, value, { flag: "wx", mode: 0o600 })
    }
    immutableJson(metadata, record); return record
  })
}

export function readRetainedProductSource(authority, sourceId) {
  const path = resolve(storeRoot(authority), "sources", requireId(sourceId), "record.json")
  const record = assertProductRecord(json(path), "SourceRecord")
  validateRetainedSource(authority, record); return record
}
function validateRetainedSource(authority, source) {
  if (!source.retention) throw productMapError("MISSING_SOURCE", `Source ${source.id} has no immutable original retention`)
  const expectedDirectory = resolve(storeRoot(authority), "sources", requireId(source.id))
  for (const [path, hash] of [[source.retention.originalPath, source.retention.originalHash], ...(source.retention.textPath ? [[source.retention.textPath, source.retention.textHash]] : [])]) {
    if (!inside(expectedDirectory, path) || !existsSync(path) || !inside(realpathSync(expectedDirectory), realpathSync(path)) || fileHash(path) !== hash) throw productMapError("MISSING_SOURCE", `Retained source ${source.id} is absent, escaped or changed`)
  }
  if (readFileSync(source.retention.originalPath).length !== source.retention.byteLength || source.exactText !== null && hashProductValue(source.exactText) !== source.retention.textHash) throw productMapError("MISSING_SOURCE", "Retained original/text metadata conflicts")
}

// endregion RETAINED ORIGINAL SOURCES

// =============================================================================
// region DRAFTS AND INDEPENDENT REVIEW
// =============================================================================

export function saveProductDraft(authority, change, { expectedRevision } = {}) {
  const declared = completeAuthority(authority); assertProductRecord(change, "ChangeRecord")
  return withStoreLock(declared, () => {
    expectRevision(declared, expectedRevision)
    if (change.baseRevision !== expectedRevision) throw productMapError("STALE_INPUT", "Draft base revision differs")
    immutableJson(recordPath(declared, "drafts", change.id), change)
    if (expectedRevision > 0) immutableJson(recordPath(declared, "drafts", `${change.id}.candidate`), applyConceptualChange(readProductMap(declared).map, change))
    return structuredClone(change)
  })
}

export function saveProductCandidate(authority, candidate, { expectedRevision } = {}) {
  const declared = completeAuthority(authority)
  return withStoreLock(declared, () => {
    expectRevision(declared, expectedRevision)
    if (candidate.revision !== expectedRevision + 1 || (candidate.baseRevision ?? 0) !== expectedRevision || candidate.id !== declared.mapId || candidate.projectId !== declared.projectId) throw productMapError("AUTHORITY_CONFLICT", "Candidate identity/base must agree with explicit authority")
    const invalid = validateProductMap(candidate); if (invalid.length) throw productMapError(invalid[0].code, "Candidate is invalid", invalid)
    for (const source of candidate.sources) if (!["code", "owner", "runtime"].includes(source.kind)) validateRetainedSource(declared, source)
    immutableJson(recordPath(declared, "drafts", candidate.change.id), candidate.change)
    if (expectedRevision === 0) immutableJson(resolve(storeRoot(declared), "candidate-authority.json"), declared)
    const path = recordPath(declared, "drafts", `${candidate.change.id}.candidate`); immutableJson(path, candidate)
    return { mapId: candidate.id, revision: candidate.revision, semanticHash: hashProductValue(productSemanticPayload(candidate)), changeId: candidate.change.id, path, expectedRevision }
  })
}
export function saveInitialProductCandidate(authority, candidate, { expectedRevision = 0 } = {}) {
  if (expectedRevision !== 0 || candidate.baseRevision !== null) throw productMapError("AUTHORITY_CONFLICT", "Initial candidate must precede canonical adoption")
  return saveProductCandidate(authority, candidate, { expectedRevision })
}
function reviewCandidate(authority, candidateRef) {
  const folder = resolve(storeRoot(authority), "drafts")
  const candidates = existsSync(folder) ? readdirSync(folder).filter(path => path.endsWith(".candidate.json")) : []
  const candidate = candidates.map(path => json(resolve(folder, path))).find(map => map.id === candidateRef.mapId && map.revision === candidateRef.revision && hashProductValue(productSemanticPayload(map)) === candidateRef.semanticHash)
  if (!candidate) throw productMapError("MISSING_SOURCE", "Independent review does not name a retained immutable exact candidate")
  return candidate
}

function resolveCandidateAuthorWork(authority, workRef) {
  const root = workRef.ownerRoot
  if (!isAbsolute(root) || ![authority.authorityRoot, ...authority.repositories.map(row => row.root)].some(path => resolve(path) === resolve(root)) || !/^[a-z][a-z0-9-]{0,79}$/.test(workRef.workId)) throw productMapError("AUTHORITY_CONFLICT", "Candidate author must reference a declared operational owner and work")
  const work = json(resolve(root, ".desyium", "question-workflow", `${workRef.workId}.json`)), answer = work.answers?.[workRef.questionId], packet = work.packets?.[answer?.packetId]
  if (!answer || answer.outcome !== "accept" || answer.revision !== work.revision || packet?.revision !== work.revision || !["analysis", "solution"].includes(packet.question?.phase) || packet.question.id !== workRef.questionId || answer.provenance?.verification !== "observed" || answer.provenance.actor !== answer.actor || answer.provenance.invocation !== answer.invocation || packet.dispatch?.actor !== answer.actor || packet.dispatch?.invocationId !== answer.invocation) throw productMapError("AUTHORITY_CONFLICT", "Candidate author requires its current accepted observed independent analysis/solution answer")
  const invocation = json(resolve(root, ".desyium", "question-workflow", "invocations", `${requireId(answer.invocation)}.json`))
  if (invocation.outcome !== "recorded" || invocation.code !== 0 || invocation.sessionId !== answer.invocation || invocation.actor !== answer.actor || invocation.packetId !== packet.id) throw productMapError("AUTHORITY_CONFLICT", "Candidate author lacks a successful supported actual invocation")
  return { workRef: { ownerRoot: resolve(root), workId: workRef.workId, questionId: workRef.questionId, packetId: packet.id }, provenance: answer.provenance,
    answerHash: hashProductValue(answer), packetHash: hashProductValue(packet) }
}

// Responsibility: persist observed author identity separately from desired meaning.
// Input: candidate change and accepted operational author reference. Output: immutable binding.
export function bindProductCandidateAuthor(authority, { changeId, ownerRoot, workId, questionId } = {}) {
  const declared = completeAuthority(authority)
  return withStoreLock(declared, () => {
    const { candidate, candidateRef } = readProductCandidate(declared, { changeId })
    expectRevision(declared, candidate.baseRevision ?? 0)
    const author = { candidate: { mapId: candidate.id, revision: candidate.revision, semanticHash: candidateRef.semanticHash }, ...resolveCandidateAuthorWork(declared, { ownerRoot, workId, questionId }) }
    immutableJson(recordPath(declared, "drafts", `${changeId}.author`), author)
    return structuredClone(author)
  })
}

export function readProductCandidateAuthor(authority, { changeId } = {}) {
  const declared = completeAuthority(authority), author = json(recordPath(declared, "drafts", `${requireId(changeId)}.author`))
  const { candidateRef } = readProductCandidate(declared, { changeId })
  const current = resolveCandidateAuthorWork(declared, author.workRef)
  if (author.candidate.mapId !== candidateRef.mapId || author.candidate.revision !== candidateRef.revision || author.candidate.semanticHash !== candidateRef.semanticHash || hashProductValue(current) !== hashProductValue({ workRef: author.workRef, provenance: author.provenance, answerHash: author.answerHash, packetHash: author.packetHash })) throw productMapError("STALE_INPUT", "Candidate author operational input or exact immutable candidate changed")
  return author
}
function resolveReviewWork(authority, receipt, candidate) {
  const root = receipt.workRef.ownerRoot
  if (!isAbsolute(root) || ![authority.authorityRoot, ...authority.repositories.map(row => row.root)].some(path => resolve(path) === resolve(root))) throw productMapError("AUTHORITY_CONFLICT", "Independent review operational owner is not declared")
  if (!/^[a-z][a-z0-9-]{0,79}$/.test(receipt.workRef.workId)) throw productMapError("AUTHORITY_CONFLICT", "Invalid operational review work identity")
  const workPath = resolve(root, ".desyium", "question-workflow", `${receipt.workRef.workId}.json`)
  if (!existsSync(workPath)) throw productMapError("MISSING_SOURCE", "Independent review operational work is missing")
  const work = json(workPath), answer = work.answers?.[receipt.workRef.questionId], packet = work.packets?.[receipt.workRef.packetId]
  const candidateBinding = packet?.productCandidate
  if (!answer || !packet || answer.outcome !== "accept" || answer.packetId !== receipt.workRef.packetId || answer.revision !== work.revision || packet.revision !== work.revision || packet.question?.id !== receipt.workRef.questionId || !["map-review", "analysis", "solution"].includes(packet.question?.phase) || !candidateBinding || candidateBinding.mapId !== candidate.id || candidateBinding.revision !== candidate.revision || candidateBinding.semanticHash !== receipt.candidate.semanticHash) throw productMapError("STALE_INPUT", "Independent review answer and issued current candidate packet do not agree")
  if (answer.provenance?.verification !== "observed" || hashProductValue(answer.provenance) !== hashProductValue(receipt.reviewer) || answer.actor !== receipt.reviewer.actor || answer.invocation !== receipt.reviewer.invocation || packet.dispatch?.actor !== answer.actor || packet.dispatch?.invocationId !== answer.invocation || packet.productBinding?.invocationId !== answer.invocation || answer.productBindingId !== packet.productBinding?.id) throw productMapError("AUTHORITY_CONFLICT", "Review identity was not observed by the supported independent adapter")
  if (hashProductValue(candidateBinding.authorProvenance) !== hashProductValue(receipt.author) || hashProductValue(packet.productBinding.reads) !== hashProductValue(receipt.inputSignatures) || hashProductValue(answer.inputSignatures) !== hashProductValue(receipt.inputSignatures)) throw productMapError("STALE_INPUT", "Review receipt input/author binding differs from its frozen observed answer")
  const invocationPath = resolve(root, ".desyium", "question-workflow", "invocations", `${requireId(answer.invocation)}.json`)
  if (!existsSync(invocationPath)) throw productMapError("MISSING_SOURCE", "Observed review transport record is missing")
  const invocation = json(invocationPath)
  if (invocation.sessionId !== answer.invocation || invocation.actor !== answer.actor || invocation.packetId !== packet.id || !["recorded", "accepted", "completed"].includes(invocation.outcome) || invocation.provenance && hashProductValue(invocation.provenance) !== hashProductValue(answer.provenance)) throw productMapError("AUTHORITY_CONFLICT", "Review transport was not recorded successfully against its issued session")
  return { work, answer, packet }
}
function validateReviewReceipt(authority, receipt, candidate) {
  assertProductRecord(receipt, "IndependentReviewReceipt")
  if (!["understanding", "consistency"].includes(receipt.purpose) || receipt.outcome !== "accept" || receipt.unresolvedDecisionIds.length || receipt.candidate.mapId !== candidate.id || receipt.candidate.revision !== candidate.revision || receipt.candidate.semanticHash !== hashProductValue(productSemanticPayload(candidate)) || receipt.author.actor === receipt.reviewer.actor || receipt.author.invocation === receipt.reviewer.invocation || receipt.author.verification !== "observed" || receipt.reviewer.verification !== "observed") throw productMapError("AUTHORITY_CONFLICT", "Candidate requires a current accepting observed independent understanding/consistency review")
  const author = readProductCandidateAuthor(authority, { changeId: candidate.change.id })
  if (hashProductValue(author.provenance) !== hashProductValue(receipt.author)) throw productMapError("AUTHORITY_CONFLICT", "Independent review author identity differs from the actual accepted observed candidate author")
  const { packet } = resolveReviewWork(authority, receipt, candidate)
  if (packet.productContext) assertProductReviewContext(candidate, packet.productContext, packet.productBinding, { candidatePath: recordPath(authority, "drafts", `${candidate.change.id}.candidate`) })
  const realization = candidate.baseRevision ? readProductMap(authority).realization : { schemaVersion: 1, projectId: candidate.projectId, revision: 0, records: [], evidence: [] }
  const snapshot = { authority, map: candidate, realization }
  const guard = guardForSnapshot(snapshot, packet.productBinding, { ownedEffects: [] })
  const check = checkProductBinding(snapshot, packet.productBinding, guard)
  if (!["current", "compatible"].includes(check.status) || check.changed.length || check.blockers.length) throw productMapError("STALE_INPUT", "Independent review's actual inputs are no longer current", check.blockers)
  return packet
}

function assertReviewSetCoverage(authority, candidate, packets) {
  const before = candidate.baseRevision ? assertProductRecord(json(recordPath(authority, "revisions", candidate.baseRevision)), "ProductMapRevision") : null
  const affectedIds = candidate.nodes.filter(node => !before || !before.nodes.some(old => old.id === node.id && productObjectRef(before, "node-contract", old.id).semanticHash === productObjectRef(candidate, "node-contract", node.id).semanticHash)).map(node => node.id)
  const covered = new Set(packets.flatMap(packet => packet.productBinding.nodeIds))
  if (affectedIds.some(id => !covered.has(id))) throw productMapError("CONTEXT_INSUFFICIENT", "Independent reviews collectively omitted affected complete feature contracts")
  // Legacy full-map packets reviewed the entire frozen candidate; a partial legacy claim is insufficient.
  const fullReview = packets.some(packet => !packet.productContext?.candidateScope && candidate.nodes.every(node => packet.productBinding.nodeIds.includes(node.id)))
  if (fullReview) return
  for (const key of ["requirements", "sourceItems", "sourceCoverage"]) {
    const rowId = row => key === "sourceCoverage" ? row.sourceItemId : row.id
    const changed = candidate[key].filter(row => !before?.[key].some(old => rowId(old) === rowId(row) && hashProductValue(old) === hashProductValue(row)))
    const reviewed = packets.flatMap(packet => key === "requirements" ? packet.productContext?.requirements ?? [] : packet.productContext?.candidateScope?.originalCoverage?.[key] ?? [])
    if (changed.some(row => !reviewed.some(actual => rowId(actual) === rowId(row) && hashProductValue(actual) === hashProductValue(row)))) throw productMapError("CONTEXT_INSUFFICIENT", `Independent reviews collectively omitted changed ${key}`)
    if (before?.[key].some(row => !candidate[key].some(current => rowId(current) === rowId(row)))) throw productMapError("CONTEXT_INSUFFICIENT", `Removing ${key} requires a complete-map review of the retained before/after meaning`)
  }
}

export function recordIndependentProductReview(authority, receipt, { expectedCandidateHash } = {}) {
  const declared = completeAuthority(authority)
  if (!expectedCandidateHash || receipt.candidate.semanticHash !== expectedCandidateHash) throw productMapError("STALE_INPUT", "Expected independent candidate semantic hash is required")
  return withStoreLock(declared, () => {
    const candidate = reviewCandidate(declared, receipt.candidate); expectRevision(declared, candidate.baseRevision ?? 0)
    validateReviewReceipt(declared, receipt, candidate)
    immutableJson(recordPath(declared, "review-receipts", receipt.id), receipt); return structuredClone(receipt)
  })
}
export function readIndependentProductReviews(authority, { ids } = {}) {
  if (!Array.isArray(ids)) throw productMapError("MISSING_SOURCE", "Explicit immutable independent review IDs are required")
  return ids.map(id => assertProductRecord(json(recordPath(authority, "review-receipts", id)), "IndependentReviewReceipt"))
}

// endregion DRAFTS AND INDEPENDENT REVIEW

// =============================================================================
// region CANONICAL PUBLICATION AND PROJECTION DEBT
// =============================================================================

export function productProjectionInventory(authority, { projectionIds = [] } = {}) {
  const views = resolve(storeRoot(authority), "views")
  const descriptor = (id, kind, path, required, disabledReason = null) => ({ id, kind, path, required, disabledReason, managedSectionId: kind === "memory" || kind === "capsule" ? `product-map:${authority.mapId}` : null })
  const required = [descriptor("memory", "memory", authority.memoryPath, true), descriptor("master", "master", resolve(views, "MASTER_SPECIFICATION.md"), true), descriptor("structure", "structure", resolve(views, "STRUCTURE.json"), true), ...[["capabilities", "CAPABILITIES"], ["dependencies", "DEPENDENCIES"], ["workflows", "WORKFLOWS"], ["page-anatomy", "PAGE_ANATOMY"]].map(([id, file]) => descriptor(id, "visual", resolve(views, `${file}.svg`), true))]
  const optional = [descriptor("capsule", "capsule", authority.capsulePath ?? resolve(authority.authorityRoot, "STATUS.md"), false, authority.capsulePath ? null : "No capsule is configured"), ...authority.repositories.map(repository => descriptor(`snapshot:${repository.id}`, "snapshot", resolve(repository.root, ".desyium", "product-map-snapshot.json"), false, "Repository snapshot is not configured"))]
  const inventory = [...required, ...optional]
  for (const declared of authority.projectionInventory ?? []) {
    assertProductRecord(declared, "ProjectionDescriptor"); const index = inventory.findIndex(row => row.id === declared.id)
    if (index >= 0 && inventory[index].required && (declared.disabledReason || declared.path !== inventory[index].path || !declared.required || declared.kind !== inventory[index].kind)) throw productMapError("AUTHORITY_CONFLICT", "Required projection inventory cannot be disabled, redirected or replaced")
    if (index < 0) inventory.push(structuredClone(declared)); else if (!inventory[index].required) inventory[index] = structuredClone(declared)
  }
  for (const id of projectionIds) if (!inventory.some(row => row.id === id)) throw productMapError("MISSING_SOURCE", `Unknown projection ${id}`)
  return inventory
}
function pendingProjections(inventory, binding) { return inventory.map(row => ({ id: row.id, path: row.path, required: row.required, expectedSource: binding, status: row.disabledReason ? "disabled" : "pending", outputHash: null, issues: [] })) }

function readPreparedPublicationCandidate(authority, publication) {
  assertProductRecord(publication, "PublicationRecord")
  const path = storedPath(authority, publication.candidateMapPath), raw = readFileSync(path)
  const candidate = assertProductRecord(JSON.parse(raw.toString("utf8")), "ProductMapRevision")
  const binding = publication.candidate
  if (hashProductValue(raw) !== publication.candidateMapFileHash || hashProductValue(productSemanticPayload(candidate)) !== binding.mapSemanticHash
    || candidate.id !== binding.mapId || candidate.projectId !== binding.projectId || candidate.revision !== binding.mapRevision
    || (candidate.baseRevision ?? 0) !== publication.expectedBaseRevision || candidate.change.id !== publication.changeId) {
    throw productMapError("PUBLICATION_CONFLICT", "Prepared publication candidate hash, identity or change conflicts")
  }
  const realization = assertProductRecord(json(recordPath(authority, "realization", binding.realizationRevision)), "RealizationRevision")
  if (hashProductValue(productSourceBinding({ map: candidate, realization })) !== hashProductValue(binding)) throw productMapError("PUBLICATION_CONFLICT", "Prepared publication realization/source binding conflicts")
  const receipts = readIndependentProductReviews(authority, { ids: publication.independentReviewIds })
  if (receipts.some(receipt => receipt.outcome !== "accept" || !["understanding", "consistency"].includes(receipt.purpose)
    || receipt.candidate.mapId !== candidate.id || receipt.candidate.revision !== candidate.revision || receipt.candidate.semanticHash !== binding.mapSemanticHash)) {
    throw productMapError("PUBLICATION_CONFLICT", "Prepared publication independent review records conflict")
  }
  const packets = receipts.map(receipt => {
    const { packet } = resolveReviewWork(authority, receipt, candidate)
    if (packet.productContext) assertProductReviewContext(candidate, packet.productContext, packet.productBinding, { candidatePath: recordPath(authority, "drafts", `${candidate.change.id}.candidate`) })
    return packet
  })
  if (!publication.reviewOwed) assertReviewSetCoverage(authority, candidate, packets)
  return candidate
}

function matchesCanonicalDesiredCandidate(snapshot, publication, candidate) {
  return publication.candidateMapPath === snapshot.manifest.current.mapPath
    && publication.candidateMapFileHash === snapshot.manifest.current.mapFileHash
    && publication.candidate.mapSemanticHash === snapshot.manifest.current.mapSemanticHash
    && candidate.id === snapshot.map.id && candidate.projectId === snapshot.map.projectId && candidate.revision === snapshot.map.revision
    && publication.changeId === snapshot.map.change.id && publication.expectedBaseRevision === (snapshot.map.baseRevision ?? 0)
}
function nextRealization(snapshot, map) {
  if (!snapshot) return { schemaVersion: 1, projectId: map.projectId, revision: 0, records: [], evidence: [] }
  const realization = structuredClone(snapshot.realization), changed = realization.records.filter(record => map.nodes.find(node => node.id === record.nodeId)?.contractRevision !== record.contractRevision)
  if (changed.length) { realization.revision++; changed.forEach(record => { record.status = "superseded"; record.remainingDifference = [...record.remainingDifference, "Desired contract changed; prior proof is historical"] }) }
  return realization
}

// Responsibility: commit exact desired truth before managed projections are rendered.
// Input: candidate + immutable review IDs and expected base. Output: canonical snapshot.
// A blueprint fill publishes with its review owed: the review runs beside
// the build and holds only the goal close (DYI-e89b34a4f30a). What it finds
// is amended by the next change; it never holds the plan back.
export function recordPublishedProductReview(authority, review) {
  const declared = completeAuthority(authority)
  return withStoreLock(declared, () => {
    const snapshot = readProductMap(declared, { revision: review.mapRevision })
    const owed = snapshot.publication?.reviewOwed
    if (!owed) throw productMapError("AUTHORITY_CONFLICT", `Map revision ${review.mapRevision} was published with its review, not with a review owed`)
    if (review.reviewer === owed.author) throw productMapError("AUTHORITY_CONFLICT", "The review of a filled blueprint must come from someone other than the planner who filled it")
    const record = { ...review, mapSemanticHash: hashProductValue(productSemanticPayload(snapshot.map)) }
    if (review.mapSemanticHash && review.mapSemanticHash !== record.mapSemanticHash) throw productMapError("STALE_INPUT", "The review read a different map than the one published at that revision")
    assertProductRecord(record, "PublishedReviewRecord")
    immutableJson(recordPath(declared, "published-reviews", record.id), record); return structuredClone(record)
  })
}
export function readPublishedProductReviews(authority) {
  const declared = completeAuthority(authority), dir = resolve(storeRoot(declared), "published-reviews")
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => name.endsWith(".json")).map((name) => assertProductRecord(json(resolve(dir, name)), "PublishedReviewRecord"))
}

export function publishProductMap(authority, candidate, { expectedRevision, change, independentReviewIds, reviewOwed = null, projectionIds = [] } = {}) {
  const declared = completeAuthority(authority)
  return withStoreLock(declared, () => {
    const previousManifest = expectRevision(declared, expectedRevision)
    if (candidate.id !== declared.mapId || candidate.projectId !== declared.projectId || candidate.revision !== expectedRevision + 1 || (candidate.baseRevision ?? 0) !== expectedRevision || !change || hashProductValue(change) !== hashProductValue(candidate.change)) throw productMapError("PUBLICATION_CONFLICT", "Candidate, declared identity and exact change do not agree")
    const invalid = validateProductMap(candidate, { forPublication: true }); if (invalid.length) throw productMapError(invalid[0].code, "Publication blocked by source, contract or authority validation", invalid)
    for (const source of candidate.sources) if (!["code", "owner", "runtime"].includes(source.kind)) validateRetainedSource(declared, source)
    let reviews = []
    if (reviewOwed) {
      if (!reviewOwed.because?.trim() || !reviewOwed.author?.trim()) throw productMapError("AUTHORITY_CONFLICT", "A review owed names who filled the plan and why it publishes before its review")
      if (independentReviewIds?.length) throw productMapError("AUTHORITY_CONFLICT", "Publish either with stored reviews or with the review owed, not both")
      independentReviewIds = []
    } else {
      if (!Array.isArray(independentReviewIds) || !independentReviewIds.length || new Set(independentReviewIds).size !== independentReviewIds.length) throw productMapError("AUTHORITY_CONFLICT", "Stored independent review IDs are required")
      reviews = readIndependentProductReviews(declared, { ids: independentReviewIds })
      assertReviewSetCoverage(declared, candidate, reviews.map(receipt => validateReviewReceipt(declared, receipt, candidate)))
    }
    const previous = previousManifest ? readProductMap(declared) : null, realization = nextRealization(previous, candidate)
    for (const node of candidate.nodes) for (const criterion of node.contract.verification.value ?? []) if (!declared.targets.some(row => row.id === criterion.targetId)) throw productMapError("AUTHORITY_CONFLICT", "Acceptance criterion names an undeclared actual target")
    const binding = productSourceBinding({ map: candidate, realization }), inventory = productProjectionInventory(declared, { projectionIds })
    const mapPath = recordPath(declared, "revisions", candidate.revision), realizationPath = recordPath(declared, "realization", realization.revision)
    immutableJson(mapPath, candidate); immutableJson(realizationPath, realization)
    const publication = { id: randomUUID(), changeId: change.id, expectedBaseRevision: expectedRevision, candidate: binding,
      candidateMapPath: relative(storeRoot(declared), mapPath), candidateMapFileHash: fileHash(mapPath), authorityIds: change.authorityIds,
      independentReviewIds: [...independentReviewIds], ...(reviewOwed ? { reviewOwed: { because: reviewOwed.because, author: reviewOwed.author } } : {}), status: "prepared", projections: pendingProjections(inventory, binding) }
    const publicationPath = recordPath(declared, "publications", publication.id); immutableJson(publicationPath, publication)
    const manifest = { schemaVersion: 1, projectId: declared.projectId, mapId: declared.mapId, authority: declared,
      current: { ...binding, mapPath: publication.candidateMapPath, mapFileHash: publication.candidateMapFileHash, realizationPath: relative(storeRoot(declared), realizationPath), publicationId: publication.id }, projectionInventory: inventory }
    expectRevision(declared, expectedRevision); atomicJson(resolve(storeRoot(declared), "manifest.json"), manifest)
    publication.status = "canonical"; atomicJson(publicationPath, publication)
    const snapshot = { authority: declared, map: structuredClone(candidate), realization, publication, manifest, reviewReceipts: reviews }
    return { status: "canonical", snapshot, map: snapshot.map, realization, manifest, publication, projections: publication.projections }
  })
}

export function recordProjectionResult(authority, publicationId, result) {
  assertProductRecord(result, "ProjectionResult")
  return withStoreLock(authority, () => {
    const manifest = readManifest(authority), publicationPath = recordPath(authority, "publications", publicationId), publication = assertProductRecord(json(publicationPath), "PublicationRecord")
    if (manifest.current.publicationId !== publication.id || hashProductValue(result.expectedSource) !== hashProductValue(productSourceBinding(readProductMap(authority)))) throw productMapError("STALE_INPUT", "Projection result is not bound to current desired and realization truth")
    const index = publication.projections.findIndex(row => row.id === result.id), descriptor = manifest.projectionInventory.find(row => row.id === result.id)
    if (index < 0 || !descriptor || result.path !== descriptor.path || result.required !== descriptor.required || descriptor.required && result.status === "disabled" || result.status === "current" && (!result.outputHash || fileHash(result.path) !== result.outputHash)) throw productMapError("PUBLICATION_CONFLICT", "Projection result does not agree with its managed inventory or observed file")
    publication.projections[index] = structuredClone(result)
    const enabled = publication.projections.filter(row => row.status !== "disabled")
    publication.status = enabled.every(row => row.status === "current") ? "complete" : enabled.some(row => ["failed", "conflict"].includes(row.status)) ? "projection-incomplete" : "projecting"
    atomicJson(publicationPath, publication); return publication
  })
}

export function inspectPublicationRecovery(authority) {
  let manifest
  try { manifest = readManifest(authority) } catch (error) { return [{ kind: "restore-source", projectId: authority.projectId, mapId: authority.mapId ?? "unknown", publicationId: null, projectionId: null, path: resolve(storeRoot(authority), "manifest.json"), reason: error.message, command: "desyium product recover" }] }
  const action = (kind, reason, extra = {}) => ({ kind, projectId: manifest.projectId, mapId: manifest.mapId, publicationId: manifest.current.publicationId, projectionId: null, path: null, reason, command: "desyium product recover", ...extra })
  let snapshot
  try { snapshot = readProductMap(authority) } catch (error) { return [action("restore-source", error.message)] }
  const actions = []
  if (snapshot.publication.status === "prepared") actions.push(action("reconcile-publication", "Manifest advanced to this exact immutable candidate; prepared journal transition remains unfinished"))
  for (const row of snapshot.publication.projections) {
    if (row.status === "disabled") continue
    if (row.status === "conflict") actions.push(action("resolve-conflict", "Projection has a manual conflict; preserve existing bytes", { projectionId: row.id, path: row.path }))
    else if (row.status !== "current" || !row.outputHash || fileHash(row.path) !== row.outputHash || hashProductValue(row.expectedSource) !== hashProductValue(productSourceBinding(snapshot))) actions.push(action("refresh-projection", "Canonical truth is accepted; this configured projection still owes fresh output", { projectionId: row.id, path: row.path }))
  }
  for (const filename of readdirSync(resolve(storeRoot(authority), "publications")).filter(path => path.endsWith(".json") && path !== `${manifest.current.publicationId}.json`)) {
    const path = resolve(storeRoot(authority), "publications", filename)
    try {
      const prepared = assertProductRecord(json(path), "PublicationRecord")
      if (prepared.status !== "prepared") continue
      const candidate = readPreparedPublicationCandidate(authority, prepared)
      const reason = matchesCanonicalDesiredCandidate(snapshot, prepared, candidate)
        ? "Interrupted prepared journal names the exact accepted canonical desired candidate; reconcile its canonical fact without taking over projection debt"
        : `Prepared candidate ${candidate.revision} has not advanced the canonical manifest; inspect or retry its exact expected base ${prepared.expectedBaseRevision}`
      actions.push(action("reconcile-publication", reason, { publicationId: prepared.id, path }))
    } catch (error) { actions.push(action("restore-source", `Noncanonical publication journal is incomplete or conflicting: ${error.message}`, { publicationId: filename.slice(0, -5), path })) }
  }
  return actions
}

export function reconcileProductPublication(authority) {
  return withStoreLock(authority, () => {
    const snapshot = readProductMap(authority)
    for (const filename of readdirSync(resolve(storeRoot(authority), "publications")).filter(path => path.endsWith(".json"))) {
      const path = resolve(storeRoot(authority), "publications", filename)
      let publication, candidate
      try {
        publication = assertProductRecord(json(path), "PublicationRecord")
        if (publication.status !== "prepared") continue
        candidate = readPreparedPublicationCandidate(authority, publication)
      } catch { continue } // Inspection exposes damaged journals; reconciliation never invents their facts.
      if (!matchesCanonicalDesiredCandidate(snapshot, publication, candidate)) continue
      publication.status = "canonical"
      atomicJson(path, publication)
      if (publication.id === snapshot.publication.id) snapshot.publication = publication
    }
    return snapshot.publication
  })
}

// endregion CANONICAL PUBLICATION AND PROJECTION DEBT

// =============================================================================
// region REALIZATION EVIDENCE
// =============================================================================

function validateRealizationEvidence(snapshot, realization) {
  assertProductRecord(realization, "RealizationRevision")
  const seen = new Set()
  for (const evidence of realization.evidence) {
    if (seen.has(evidence.id)) throw productMapError("PUBLICATION_CONFLICT", "Evidence IDs are immutable and unique"); seen.add(evidence.id)
    const target = snapshot.authority.targets.find(row => row.id === evidence.targetId)
    if (!target || target.appId !== evidence.appId || target.repositoryId !== evidence.repositoryId || target.environmentId !== evidence.environmentId) throw productMapError("AUTHORITY_CONFLICT", "Evidence app/repository/environment identity differs from the actual declared target")
    const old = snapshot.realization.evidence.find(row => row.id === evidence.id)
    if (old && hashProductValue(old) !== hashProductValue(evidence)) throw productMapError("PUBLICATION_CONFLICT", "Observed evidence cannot be rewritten under an old identity")
    for (const ref of evidence.codeSignatures) {
      const source = snapshot.map.sources.find(row => row.id === ref.id && row.kind === "code")
      if (!source || ref.kind !== "code") throw productMapError("MISSING_SOURCE", "Observed code evidence has no declared source owner")
      if (!old) { const observed = readProductFilesystemSource({ source, authority: snapshot.authority }); if (ref.hash !== hashProductValue(observed.content) || ref.revision !== (source.revision ?? "unversioned")) throw productMapError("STALE_INPUT", "Evidence code signature differs from actual current source") }
    }
  }
  for (const record of realization.records) {
    const node = snapshot.map.nodes.find(row => row.id === record.nodeId), target = snapshot.authority.targets.find(row => row.id === record.targetId)
    if (!node || !target || record.status !== "superseded" && node.contractRevision !== record.contractRevision) throw productMapError("STALE_INPUT", "Realization must bind an existing current feature contract and target")
    for (const proof of record.evidenceIds.map(id => realization.evidence.find(row => row.id === id))) {
      if (!proof) throw productMapError("MISSING_SOURCE", "Realization references missing evidence")
      if (proof.provenance.verification !== "observed" || !proof.codeSignatures.length || realization.codeBaselines.some(row => row.evidenceId === proof.id)) continue
      const current = productObjectRef(snapshot.map, "node-contract", node.id)
      if (proof.kind === "reasoning" || proof.targetId !== record.targetId || proof.sourceSignature.kind !== "contract" || proof.sourceSignature.id !== node.id || proof.sourceSignature.hash !== current.semanticHash || proof.sourceSignature.revision !== current.revision) throw productMapError("AUTHORITY_CONFLICT", "New source baseline proof must bind its exact authorized feature and target")
      const origin = record.status === "verified" ? validateObservedRealizationReview(snapshot, record, proof) : validateObservedRealizationBuild(snapshot, record, proof)
      realization.codeBaselines.push({ evidenceId: proof.id, evidenceHash: hashProductValue(proof), sourceRefs: proof.codeSignatures.map(code => { const source = snapshot.map.sources.find(row => row.kind === "code" && row.id === code.id); return { sourceId: source.id, sourceRevision: String(source.revision ?? "unversioned"), locator: source.locator, section: source.section ?? null, hash: source.hash } }), sourceMap: { projectId: snapshot.map.projectId, mapId: snapshot.map.id, mapRevision: snapshot.map.revision, semanticHash: hashProductValue(productSemanticPayload(snapshot.map)) }, origin })
    }
    if (record.status !== "verified") continue
    const evidence = record.evidenceIds.map(id => realization.evidence.find(row => row.id === id))
    if (!evidence.length || evidence.some(row => !row || row.targetId !== record.targetId || row.kind === "reasoning" || row.provenance.verification !== "observed")) throw productMapError("INCOMPLETE_CONTRACT", "Verified realization requires actual observed proof at its precise target")
    const ref = productObjectRef(snapshot.map, "node-contract", node.id), criteria = node.contract.verification.value ?? []
    for (const row of evidence) if (row.sourceSignature.kind !== "contract" || row.sourceSignature.id !== node.id || row.sourceSignature.hash !== ref.semanticHash || row.sourceSignature.revision !== ref.revision) throw productMapError("STALE_INPUT", "Behavioral evidence refers to another desired contract")
    const requiredCode = productSignatures(snapshot, { nodeIds: [node.id] }).filter(row => row.kind === "code")
    for (const source of requiredCode) if (!evidence.some(row => row.codeSignatures.some(signature => signature.id === source.id))) throw productMapError("MISSING_SOURCE", "Verified realization omitted its actual implementation code signature")
    for (const criterion of criteria.filter(row => row.targetId === record.targetId)) {
      const proof = evidence.filter(row => row.criterionIds.includes(criterion.id))
      if (!proof.length || criterion.independentReviewRequired && !proof.some(row => !record.implementationOwners.includes(row.provenance.actor))) throw productMapError("INCOMPLETE_CONTRACT", "Every target acceptance criterion needs its required independent observed proof")
    }
    for (const proof of evidence.filter(row => criteria.some(criterion => criterion.independentReviewRequired && proofCovers(row, criterion)))) validateObservedRealizationReview(snapshot, record, proof)
    if (!criteria.some(row => row.targetId === record.targetId)) throw productMapError("AUTHORITY_CONFLICT", "Target proof cannot satisfy another application's acceptance")
    if (record.remainingDifference.length) throw productMapError("INCOMPLETE_CONTRACT", "Verified realization still declares unresolved differences")
  }
  assertProductRecord(realization, "RealizationRevision")
  assertProductCodeBaselines(snapshot.map, realization)
}

function proofCovers(evidence, criterion) { return evidence.criterionIds.includes(criterion.id) && evidence.targetId === criterion.targetId }

function assertObservedReviewInputsCurrent(snapshot, work, packet, answer, record, evidence) {
  const question = work.graph?.questions?.find(row => row.id === packet.question.id)
  if (!question || hashProductValue(question) !== hashProductValue(packet.question) || !Array.isArray(question.inputs)
    || !question.reviewOf || !question.inputs.includes(question.reviewOf)) throw productMapError("STALE_INPUT", "Verified review question definition is missing or changed")
  const build = work.answers?.[question.reviewOf]
  if (!build || build.outcome !== "accept" || build.provenance?.verification !== "observed" || build.actor === answer.actor || build.invocation === answer.invocation
    || record.implementationOwners.includes(answer.actor) || question.inputs.some(id => work.answers?.[id]?.outcome !== "accept")) {
    throw productMapError("AUTHORITY_CONFLICT", "Verified review must consume current accepted inputs and remain independent of its observed builder")
  }
  const expectedInputSignature = hashProductValue({ request: work.request, question,
    requirements: work.graph.requirements.filter(row => question.requirements.includes(row.id)), constraints: work.graph.constraints,
    inputs: Object.fromEntries(question.inputs.map(id => [id, work.answers[id] ?? null])) })
  if (packet.questionInputSignature !== expectedInputSignature
    || hashProductValue(answer.inputSignatures) !== hashProductValue(packet.productBinding.reads)) throw productMapError("STALE_INPUT", "Verified review accepted-answer inputs differ from its frozen issued packet")
  if (packet.productContext?.task?.targetId !== record.targetId || evidence.targetId !== record.targetId
    || !packet.productBinding.nodeIds.includes(record.nodeId) || packet.productBinding.invocationId !== answer.invocation) throw productMapError("AUTHORITY_CONFLICT", "Verified review packet does not bind this exact node, target and observed invocation")
  for (const code of evidence.codeSignatures) {
    const frozen = packet.productBinding.reads.find(ref => ref.kind === "code" && ref.id === code.id)
    if (!frozen || hashProductValue(frozen) !== hashProductValue(code)) throw productMapError("STALE_INPUT", "Verified evidence code bytes were not the code frozen for its independent review")
  }
  const carryForward = Object.values(work.productCarryForwards ?? {}).find(receipt => receipt.bindingId === packet.productBinding.id && receipt.toMapRevision === snapshot.map.revision) ?? null
  const guard = guardForSnapshot(snapshot, packet.productBinding, { carryForward })
  const check = checkProductBinding(snapshot, packet.productBinding, guard)
  if (check.status !== "current" && !(check.status === "compatible" && carryForward) || check.changed.length || check.blockers.length) {
    throw productMapError("STALE_INPUT", "Independent review's actual code, owner, meaning or evidence inputs are no longer current", check.blockers)
  }
}

// Responsibility: authenticate a partial source result before a later stage can consume its bytes.
// Input: persisted actual accepted build, native permit/effect chain and target-bound proof. Output: refusal or one current authenticated build.
function sourceObservationOrigin(root, ref, work, packet, answer, invocation, effects = []) {
  return { ownerRoot: root, workId: ref.workId, questionId: ref.questionId, packetId: packet.id, actor: answer.actor, invocationId: answer.invocation, packetHash: hashProductValue(packet), answerHash: hashProductValue(answer), invocationHash: hashProductValue(invocation), effectsHash: hashProductValue(effects) }
}

function validateObservedRealizationBuild(snapshot, record, evidence) {
  const matches = []
  for (const ref of record.workRefs) {
    if (!/^[a-z][a-z0-9-]{0,79}$/.test(ref.workId) || !ref.questionId) continue
    for (const root of [snapshot.authority.authorityRoot, ...snapshot.authority.repositories.map(row => row.root)]) {
      const path = resolve(root, ".desyium", "question-workflow", `${ref.workId}.json`)
      if (!existsSync(path)) continue
      const work = json(path), answer = work.answers?.[ref.questionId], packet = work.packets?.[answer?.packetId]
      if (!answer || answer.outcome !== "accept" || answer.revision !== work.revision || packet?.revision !== work.revision || packet.question?.phase !== "build" || packet.question.id !== ref.questionId || answer.provenance?.verification !== "observed" || hashProductValue(answer.provenance) !== hashProductValue(evidence.provenance) || !record.implementationOwners.includes(answer.actor) || packet.dispatch?.actor !== answer.actor || packet.dispatch?.invocationId !== answer.invocation || answer.productBindingId !== packet.productBinding?.id) continue
      if (packet.productContext?.task?.targetId !== record.targetId || packet.productBinding.invocationId !== answer.invocation || !packet.productBinding.nodeIds.includes(record.nodeId)) continue
      const contract = packet.productBinding.reads.find(row => row.kind === "contract" && row.id === record.nodeId)
      if (!contract || contract.hash !== evidence.sourceSignature.hash || contract.revision !== evidence.sourceSignature.revision) continue
      const invocationPath = resolve(root, ".desyium", "question-workflow", "invocations", `${requireId(answer.invocation)}.json`)
      if (!existsSync(invocationPath)) continue
      const invocation = json(invocationPath)
      if (invocation.outcome !== "recorded" || invocation.code !== 0 || invocation.sessionId !== answer.invocation || invocation.actor !== answer.actor || invocation.packetId !== packet.id) continue
      const question = work.graph?.questions?.find(row => row.id === packet.question.id)
      if (!question || hashProductValue(question) !== hashProductValue(packet.question) || question.inputs.some(id => work.answers?.[id]?.outcome !== "accept")) throw productMapError("STALE_INPUT", "Source build question or accepted inputs changed")
      const signature = hashProductValue({ request: work.request, question, requirements: work.graph.requirements.filter(row => question.requirements.includes(row.id)), constraints: work.graph.constraints, inputs: Object.fromEntries(question.inputs.map(id => [id, work.answers[id] ?? null])) })
      if (packet.questionInputSignature !== signature || hashProductValue(answer.inputSignatures) !== hashProductValue(packet.productBinding.reads)) throw productMapError("STALE_INPUT", "Source build inputs differ from its immutable issued packet")
      if (!answer.evidence?.some(row => row.kind === evidence.kind && row.observation === evidence.observation)) throw productMapError("AUTHORITY_CONFLICT", "Source evidence is absent from its actual accepted build answer")
      const effects = Object.values(work.ownedCodeEffects ?? {}).filter(row => row.bindingId === packet.productBinding.id && row.packetId === packet.id && row.invocationId === answer.invocation)
      for (const effect of effects) {
        const consumed = work.mutationPermits?.[effect.permitId], permit = consumed?.permit
        if (consumed?.status !== "consumed" || consumed.effectId !== effect.id || !permit || permit.actor !== answer.actor || ["packetId", "bindingId", "invocationId", "toolInvocationId", "file", "targetId", "beforeHash"].some(field => permit[field] !== effect[field]) || hashProductValue(permit.inputSignatures) !== hashProductValue(packet.productBinding.reads)) throw productMapError("AUTHORITY_CONFLICT", "Source result lacks its exact consumed native mutation permit")
      }
      for (const code of evidence.codeSignatures) {
        const frozen = packet.productBinding.reads.find(row => row.kind === "code" && row.id === code.id)
        const latest = effects.filter(row => row.observation.ref.id === code.id).at(-1)
        if (!frozen || code.revision !== frozen.revision || code.hash !== (latest?.afterHash ?? frozen.hash)) throw productMapError("STALE_INPUT", "Source baseline is not the issued code or its recorded final owned effect")
      }
      const carryForward = Object.values(work.productCarryForwards ?? {}).find(row => row.bindingId === packet.productBinding.id && row.toMapRevision === snapshot.map.revision) ?? null
      const guard = guardForSnapshot(snapshot, packet.productBinding, { ownedEffects: effects, carryForward })
      const check = checkProductBinding(snapshot, packet.productBinding, guard)
      if (check.changed.length || check.blockers.length || check.status !== "current" && !(check.status === "compatible" && carryForward)) throw productMapError("STALE_INPUT", "Source build's meaning, current files or owned effects changed")
      matches.push(sourceObservationOrigin(root, ref, work, packet, answer, invocation, effects))
    }
  }
  if (matches.length !== 1) throw productMapError("INCOMPLETE_CONTRACT", "Source baseline needs one actual current accepted build and successful observed transport")
  return matches[0]
}

function validateObservedRealizationReview(snapshot, record, evidence) {
  const matches = []
  for (const ref of record.workRefs) {
    if (!/^[a-z][a-z0-9-]{0,79}$/.test(ref.workId) || !ref.questionId) continue
    for (const root of [snapshot.authority.authorityRoot, ...snapshot.authority.repositories.map(row => row.root)]) {
      const path = resolve(root, ".desyium", "question-workflow", `${ref.workId}.json`)
      if (!existsSync(path)) continue
      const work = json(path), answer = work.answers?.[ref.questionId], packet = work.packets?.[answer?.packetId]
      if (!answer || answer.outcome !== "accept" || answer.revision !== work.revision || packet?.question?.phase !== "review" || answer.provenance?.verification !== "observed" || hashProductValue(answer.provenance) !== hashProductValue(evidence.provenance) || packet.dispatch?.actor !== answer.actor || packet.dispatch?.invocationId !== answer.invocation || answer.productBindingId !== packet.productBinding?.id) continue
      const contractRead = packet.productBinding.reads.find(read => read.kind === "contract" && read.id === record.nodeId)
      if (!contractRead || contractRead.hash !== evidence.sourceSignature.hash || contractRead.revision !== evidence.sourceSignature.revision) continue
      const invocationPath = resolve(root, ".desyium", "question-workflow", "invocations", `${requireId(answer.invocation)}.json`)
      if (!existsSync(invocationPath)) continue
      const invocation = json(invocationPath)
      if (invocation.outcome !== "recorded" || invocation.sessionId !== answer.invocation || invocation.actor !== answer.actor || invocation.packetId !== packet.id || invocation.code !== 0) continue
      if (!answer.evidence?.some(proof => ["command", "dom", "runtime"].includes(proof.kind) && proof.observation === evidence.observation)) continue
      assertObservedReviewInputsCurrent(snapshot, work, packet, answer, record, evidence)
      matches.push(sourceObservationOrigin(root, ref, work, packet, answer, invocation))
    }
  }
  if (matches.length !== 1) throw productMapError("INCOMPLETE_CONTRACT", "Verified independent behavioral proof requires one current accepted operational review and its actual successful transport")
  return matches[0]
}

export function recordProductRealization(authority, update, { expectedRevision } = {}) {
  return withStoreLock(authority, () => {
    if (Object.hasOwn(update, "codeBaselines")) throw productMapError("AUTHORITY_CONFLICT", "Code source facts are recorded by the observed engine, never imported from a caller")
    const snapshot = readProductMap(authority)
    if (snapshot.realization.revision !== expectedRevision) throw productMapError("STALE_INPUT", "Realization revision changed before evidence update")
    const realization = { schemaVersion: 1, projectId: snapshot.map.projectId, revision: expectedRevision + 1,
      records: structuredClone(snapshot.realization.records), evidence: structuredClone(snapshot.realization.evidence), codeBaselines: structuredClone(snapshot.realization.codeBaselines ?? []) }
    for (const field of ["records", "evidence"]) for (const row of update[field] ?? []) { const index = realization[field].findIndex(old => old.id === row.id); if (index < 0) realization[field].push(structuredClone(row)); else realization[field][index] = structuredClone(row) }
    validateRealizationEvidence(snapshot, realization)
    const path = recordPath(authority, "realization", realization.revision); immutableJson(path, realization)
    const source = productSourceBinding({ map: snapshot.map, realization }), manifest = structuredClone(snapshot.manifest)
    manifest.current = { ...manifest.current, ...source, realizationPath: relative(storeRoot(authority), path) }
    const publication = structuredClone(snapshot.publication); publication.projections = pendingProjections(manifest.projectionInventory, source); publication.status = "canonical"
    atomicJson(resolve(storeRoot(authority), "manifest.json"), manifest); atomicJson(recordPath(authority, "publications", publication.id), publication)
    return realization
  })
}

// endregion REALIZATION EVIDENCE

// =============================================================================
// region ACTUAL SOURCE GUARDS AND REQUIRED ADOPTION
// =============================================================================

function confinedProductFile(source, authority) {
  if (!isAbsolute(source.locator)) throw productMapError("MISSING_SOURCE", "External source locator must be an explicit absolute filesystem path or a supported provider")
  const requested = resolve(source.locator)
  let resolvedLocator, missing = false, present = false
  try { lstatSync(requested); present = true; resolvedLocator = realpathSync(requested) }
  catch (error) {
    if (present || error.code !== "ENOENT") throw error
    // Only a genuinely missing leaf below a real, existing ancestor is an absence candidate.
    // lstat detects dangling symlinks; realpath on the nearest existing ancestor rejects them.
    missing = true
    const suffix = []
    let parent = requested
    while (true) {
      const next = dirname(parent)
      if (next === parent) throw error
      suffix.unshift(parent.slice(next.length).replace(/^[/\\]+/, ""))
      parent = next
      try { lstatSync(parent); break }
      catch (ancestorError) { if (ancestorError.code !== "ENOENT") throw ancestorError }
    }
    const realParent = realpathSync(parent)
    if (!statSync(realParent).isDirectory()) throw productMapError("MISSING_SOURCE", "An absent code path needs an existing directory parent")
    resolvedLocator = resolve(realParent, ...suffix)
  }
  const roots = [authority.authorityRoot, ...(authority.repositories ?? []).map(row => row.root)].filter(root => existsSync(root)).map(root => realpathSync(root))
  if (!roots.some(root => inside(root, resolvedLocator))) throw productMapError("AUTHORITY_CONFLICT", "External source resolves outside its explicitly declared authority/repository roots")
  return { resolvedLocator, missing }
}

export function readProductFilesystemSource({ source, authority }) {
  const { resolvedLocator, missing } = confinedProductFile(source, authority)
  const observed = { resolvedLocator, readId: randomUUID(), observedAt: new Date().toISOString(), verification: "observed" }
  if (missing) {
    if (source.kind !== "code" || source.section || !(source.baselineState === "absent" || source.revision === "declared-absence-v1") || source.hash !== productCodeAbsenceHash(source.locator)) throw productMapError("MISSING_SOURCE", "Existing source is missing; only a declared exact new code file may be observed absent")
    return { ...observed, content: null, method: "filesystem-absence", absenceHash: productCodeAbsenceHash(source.locator) }
  }
  return { ...observed, content: readFileSync(resolvedLocator), method: "filesystem-read" }
}
function selectActualContent(source, result) {
  if (!source.section) return result.content
  const text = Buffer.isBuffer(result.content) ? result.content.toString("utf8") : result.content
  const selected = selectProductSourceSection(source, text, { observeMarkdownChanges: true })
  if (typeof result.selectedContent === "string" && result.selectedContent !== selected) throw productMapError("MISSING_SOURCE", "Reader selected a different current source fragment")
  return selected
}

function canonicalRead(snapshot, ref) {
  const signatures = productSignatures(snapshot, { nodeIds: ref.kind === "contract" && snapshot.map.nodes.some(row => row.id === ref.id) ? [ref.id] : [],
    requirementIds: ref.kind === "contract" && snapshot.map.requirements.some(row => row.id === ref.id) ? [ref.id] : [],
    interfaceIds: ref.kind === "interface" ? [ref.id] : [], constraintIds: ref.kind === "constraint" ? [ref.id] : [], evidenceIds: ref.kind === "evidence" ? [ref.id] : [] })
  return signatures.find(row => row.kind === ref.kind && row.id === ref.id)
}
function guardForSnapshot(snapshot, binding, { readSource = readProductFilesystemSource, ownedEffects = [], carryForward = null } = {}) {
  const invalid = validateProductBinding(binding); if (invalid.length) throw productMapError("INCOMPLETE_CONTRACT", "Invalid frozen product binding", invalid)
  for (const source of snapshot.map.sources) if (source.retention || !["code", "owner", "runtime"].includes(source.kind)) validateRetainedSource(snapshot.authority, source)
  const observations = []
  for (const ref of binding.reads) {
    if (["owner", "code"].includes(ref.kind)) {
      const source = snapshot.map.sources.find(row => row.id === ref.id)
      if (!source || source.kind !== ref.kind) throw productMapError("MISSING_SOURCE", "External read has no declared source owner")
      let result
      try { result = readSource({ ref, source, locator: source.locator, binding, authority: snapshot.authority }) } catch (error) { throw productMapError(error.code === "AUTHORITY_CONFLICT" ? error.code : "MISSING_SOURCE", `Required external source ${ref.id} cannot be read: ${error.message}`) }
      if (result?.method === "filesystem-absence") {
        const actual = readProductFilesystemSource({ source, authority: snapshot.authority })
        if (source.kind !== "code" || actual.method !== "filesystem-absence" || result.verification !== "observed" || result.absenceHash !== actual.absenceHash || resolve(result.resolvedLocator) !== actual.resolvedLocator || ref.hash !== actual.absenceHash) throw productMapError("STALE_INPUT", "Declared new code requires a current physically observed confined absence")
        observations.push({ ref: { ...ref, hash: actual.absenceHash, revision: source.revision ?? "unversioned" }, locator: source.locator, resolvedLocator: actual.resolvedLocator, method: actual.method, readId: actual.readId, observedAt: actual.observedAt, fullSourceHash: actual.absenceHash, selectedContentHash: actual.absenceHash })
        continue
      }
      if (!result || result.verification !== "observed" || !["filesystem-read", "provider-read"].includes(result.method) || !(typeof result.content === "string" || Buffer.isBuffer(result.content)) || !result.resolvedLocator || !result.readId || !result.observedAt || result.method === "provider-read" && !result.revision) throw productMapError("MISSING_SOURCE", "Supported reader must return actual observed content, resolution and provider revision")
      if (result.method === "filesystem-read") { const actual = realpathSync(source.locator); if (resolve(result.resolvedLocator) !== actual || ![snapshot.authority.authorityRoot, ...snapshot.authority.repositories.map(row => row.root)].filter(existsSync).some(root => inside(realpathSync(root), actual))) throw productMapError("AUTHORITY_CONFLICT", "Observed filesystem source resolution disagrees with its confined declared path") }
      const selected = source.kind === "code" ? result.content : selectActualContent(source, result), fullSourceHash = hashProductValue(result.content), selectedContentHash = hashProductValue(selected)
      observations.push({ ref: { ...ref, hash: selectedContentHash, revision: result.revision ?? source.revision ?? "unversioned" }, locator: source.locator, resolvedLocator: result.resolvedLocator, method: result.method, readId: result.readId, observedAt: result.observedAt, fullSourceHash, selectedContentHash })
    } else {
      const current = canonicalRead(snapshot, ref); if (!current) throw productMapError("MISSING_SOURCE", `Canonical selected object ${ref.id} is absent`)
      observations.push({ ref: current, locator: `product-map:${snapshot.map.id}/${ref.kind}/${ref.id}`, resolvedLocator: `product-map:${snapshot.map.id}/${ref.kind}/${ref.id}`, method: "canonical-object-read", readId: randomUUID(), observedAt: new Date().toISOString(), fullSourceHash: current.hash, selectedContentHash: current.hash })
    }
  }
  return { snapshot, observations, ownedEffects: structuredClone(ownedEffects), carryForward: carryForward ? structuredClone(carryForward) : null }
}

export function resolveCurrentProductGuard(authority, binding, options = {}) { return guardForSnapshot(readProductMap(authority), binding, options) }

export function readProductCandidate(authority, { changeId } = {}) {
  const declared = completeAuthority(authority), path = recordPath(declared, "drafts", `${requireId(changeId)}.candidate`)
  const candidate = assertProductRecord(json(path), "ProductMapRevision")
  if (candidate.id !== declared.mapId || candidate.projectId !== declared.projectId || candidate.change.id !== changeId) throw productMapError("AUTHORITY_CONFLICT", "Stored candidate identity conflicts with authority or change")
  return { candidate, candidateRef: { mapId: candidate.id, revision: candidate.revision, semanticHash: hashProductValue(productSemanticPayload(candidate)), changeId, path, expectedRevision: candidate.baseRevision ?? 0 } }
}

export function resolveProductCandidateGuard(authority, candidateRef, binding, options = {}) {
  const declared = completeAuthority(authority), candidate = reviewCandidate(declared, candidateRef)
  expectRevision(declared, candidate.baseRevision ?? 0)
  const realization = candidate.baseRevision ? readProductMap(declared).realization : { schemaVersion: 1, projectId: candidate.projectId, revision: 0, records: [], evidence: [] }
  if (binding.mapId !== candidate.id || binding.mapRevision !== candidate.revision || binding.projectId !== candidate.projectId) throw productMapError("AUTHORITY_CONFLICT", "Candidate review binding does not match retained immutable candidate")
  return { ...guardForSnapshot({ authority: declared, map: candidate, realization, publication: null, manifest: null, reviewReceipts: [] }, binding, options), candidateReview: true, candidateRef: { mapId: candidate.id, revision: candidate.revision, semanticHash: hashProductValue(productSemanticPayload(candidate)), changeId: candidate.change.id } }
}

export function inspectProductBindingRequirement(consumerRoot) {
  const locatorPath = resolve(consumerRoot, ".desyium", "project-authority.json"), manifestPath = resolve(consumerRoot, ".desyium", "product-map", "manifest.json")
  if (!existsSync(locatorPath) && !existsSync(manifestPath)) {
    const workFolder = resolve(consumerRoot, ".desyium", "question-workflow")
    let retained = null
    if (existsSync(workFolder)) for (const path of readdirSync(workFolder).filter(path => path.endsWith(".json") && path !== "active.json").sort()) {
      let work
      try { work = json(resolve(workFolder, path)) }
      catch { continue } // Ordinary question-ledger inspection retains this record's recovery error.
      if (work?.productBindingRequirement?.required) { retained = work; break }
    }
    return retained ? { ...retained.productBindingRequirement, reason: "Retained mapped work requires deliberate authority restoration; locator is missing" } : { required: false, projectId: null, mapId: null, reason: "Consumer has no declared canonical product-map adoption", locatorHash: null }
  }
  try {
    const locator = existsSync(locatorPath) ? json(locatorPath) : json(manifestPath).authority
    if (locator.schemaVersion !== 1 || !locator.projectId || !isAbsolute(locator.authorityRoot) || !isAbsolute(locator.memoryPath)) throw productMapError("AUTHORITY_CONFLICT", "Product locator is corrupt")
    const manifest = readManifest(locator)
    if (![manifest.authority.authorityRoot, ...manifest.authority.repositories.map(row => row.root)].some(root => resolve(root) === resolve(consumerRoot))) throw productMapError("AUTHORITY_CONFLICT", "Consumer is not a declared repository or authority owner")
    return { required: true, projectId: manifest.projectId, mapId: manifest.mapId, reason: "Explicit consumer canonical product-map adoption", locatorHash: fileHash(existsSync(locatorPath) ? locatorPath : manifestPath) }
  } catch (error) { return { required: true, projectId: null, mapId: null, reason: `Declared product adoption is invalid: ${error.message}`, locatorHash: fileHash(existsSync(locatorPath) ? locatorPath : manifestPath) } }
}

export function assertRequiredProductBinding(requirement, work, { boundary, productGuard } = {}) {
  assertProductRecord(requirement, "ProductBindingRequirement")
  const required = requirement.required || work.productBindingRequirement?.required
  if (!required && !work.productBinding) return
  const candidateOnly = productGuard?.candidateReview && work.productBinding && ["dispatch", "answer"].includes(boundary)
  if (candidateOnly) {
    const phase = work.graph?.questions?.find(question => question.id === work.productBinding.questionId)?.phase ?? (work.productBinding.questionId === "map-review" ? "map-review" : null)
    if (!["analysis", "solution", "map-review"].includes(phase)) throw productMapError("AUTHORITY_CONFLICT", "Candidate guard admits only bounded read-only understanding or consistency work")
  }
  if (!candidateOnly && (!requirement.projectId || !requirement.mapId)) throw productMapError("AUTHORITY_CONFLICT", "Declared adopted project cannot downgrade corrupt authority to legacy")
  const binding = work.productBinding
  if (!binding || !productGuard || !candidateOnly && (binding.projectId !== requirement.projectId || binding.mapId !== requirement.mapId)) throw productMapError("AUTHORITY_CONFLICT", `Mapped ${boundary} needs its retained product binding and current actual-source guard`)
  if (productGuard.candidateReview && ["edit", "close"].includes(boundary)) throw productMapError("AUTHORITY_CONFLICT", "Proposed candidate review cannot authorize implementation or station closure")
  const check = checkProductBinding(productGuard.snapshot, binding, productGuard)
  if (!["current", "compatible"].includes(check.status) || check.blockers.length || check.changed.length || check.status === "compatible" && !productGuard.carryForward) throw productMapError("STALE_INPUT", "Frozen product inputs are stale or lack recorded compatibility", check.blockers)
}

// endregion ACTUAL SOURCE GUARDS AND REQUIRED ADOPTION
