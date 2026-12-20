import { systemPathExists, validateSystem } from "./system-blueprint.mjs"
import { createHash, randomUUID } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { isAbsolute, resolve, relative, sep } from "node:path"

// =============================================================================
// region SHARED RECORD BOUNDARIES
// =============================================================================

const schema = JSON.parse(readFileSync(new URL("../schema/product-map.schema.json", import.meta.url), "utf8"))
const clone = value => structuredClone(value)
const issue = (code, path, message) => ({ code, path, message })
export const PRODUCT_CONTRACT_AREAS = Object.freeze(Object.keys(schema.$defs.FeatureContract.properties.contract.properties))

export function productMapError(code, message, issues = []) {
  const error = new Error(message); error.code = code; error.issues = issues; return error
}

function validateSchema(value, rule, path, issues) {
  if (rule.$ref) return validateSchema(value, schema.$defs[rule.$ref.split("/").at(-1)], path, issues)
  if (rule.anyOf) {
    const alternatives = rule.anyOf.map(candidate => { const found = []; validateSchema(value, candidate, path, found); return found })
    if (alternatives.some(found => !found.length)) return
    issues.push(...alternatives.sort((a, b) => a.length - b.length)[0]); return
  }
  if (rule.enum && !rule.enum.includes(value)) issues.push(issue("INCOMPLETE_CONTRACT", path, `Expected one of ${rule.enum.join(", ")}`))
  const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value
  const types = Array.isArray(rule.type) ? rule.type : rule.type ? [rule.type] : []
  if (types.length && !types.some(expected => expected === type || expected === "integer" && Number.isInteger(value))) {
    issues.push(issue("INCOMPLETE_CONTRACT", path, `Expected ${types.join(" or ")}`)); return
  }
  if (typeof value === "string") {
    if (rule.minLength && value.trim().length < rule.minLength) issues.push(issue("INCOMPLETE_CONTRACT", path, "Required content is empty"))
    if (rule.pattern && !new RegExp(rule.pattern).test(value)) issues.push(issue("INCOMPLETE_CONTRACT", path, "Invalid identifier or content hash"))
  }
  if (typeof value === "number" && rule.minimum !== undefined && value < rule.minimum) issues.push(issue("INCOMPLETE_CONTRACT", path, "Revision or offset is out of range"))
  if (Array.isArray(value)) {
    if (value.length < (rule.minItems ?? 0)) issues.push(issue("INCOMPLETE_CONTRACT", path, "Required collection is empty or incomplete"))
    value.forEach((row, index) => validateSchema(row, rule.items ?? {}, `${path}[${index}]`, issues))
  }
  if (value && type === "object") {
    for (const field of rule.required ?? []) if (!(field in value)) issues.push(issue("INCOMPLETE_CONTRACT", `${path}.${field}`, "Required field is missing"))
    if (Object.keys(value).length < (rule.minProperties ?? 0)) issues.push(issue("INCOMPLETE_CONTRACT", path, "An amendment must state changed fields"))
    for (const [field, row] of Object.entries(value)) {
      if (rule.properties?.[field]) validateSchema(row, rule.properties[field], `${path}.${field}`, issues)
      else if (rule.additionalProperties === false) issues.push(issue("INCOMPLETE_CONTRACT", `${path}.${field}`, "Unknown contract field"))
      else if (rule.additionalProperties && typeof rule.additionalProperties === "object") validateSchema(row, rule.additionalProperties, `${path}.${field}`, issues)
    }
  }
}

// Responsibility: validate the single shared record schema. Input: record and type.
// Output: serializable issues. Decision: structural readiness; handoff: domain checks.
export function validateProductRecord(value, typeName = "ProductMapRevision") {
  if (!schema.$defs[typeName]) throw productMapError("INCOMPLETE_CONTRACT", `Unknown shared record ${typeName}`)
  const issues = []; validateSchema(value, schema.$defs[typeName], typeName, issues); return issues
}
export const validateProductBinding = binding => validateProductRecord(binding, "ProductBinding")
export const validateMutationPermit = permit => validateProductRecord(permit, "MutationPermit")
export const validateOwnedCodeEffect = effect => validateProductRecord(effect, "OwnedCodeEffect")
export const validateContextCompilation = result => validateProductRecord(result, "ContextCompilation")
export const validateIndependentProductReview = receipt => validateProductRecord(receipt, "IndependentReviewReceipt")

export function assertProductRecord(value, typeName) {
  const issues = validateProductRecord(value, typeName)
  if (issues.length) throw productMapError(issues[0].code, `Invalid ${typeName}: ${issues[0].path}: ${issues[0].message}`, issues)
  return value
}

export function validateProductAuthority(authority) {
  const issues = validateProductRecord(authority, "ProjectAuthority")
  if (issues.length) return issues
  for (const [field, path] of [["authorityRoot", authority.authorityRoot], ["memoryPath", authority.memoryPath], ...authority.repositories.map(row => [`repositories.${row.id}.root`, row.root])]) {
    if (!isAbsolute(path)) issues.push(issue("AUTHORITY_CONFLICT", field, "Authority locations must be explicit absolute paths"))
  }
  checkUnique(authority.repositories, "repositories", issues); checkUnique(authority.targets, "targets", issues)
  for (const target of authority.targets) {
    const repository = authority.repositories.find(row => row.id === target.repositoryId)
    if (!repository || repository.appId !== target.appId) issues.push(issue("AUTHORITY_CONFLICT", `targets.${target.id}`, "Target app/repository identity does not agree with its declared owner"))
  }
  return issues
}

// endregion SHARED RECORD BOUNDARIES

// =============================================================================
// region SEMANTIC HASHES AND SIGNATURES
// =============================================================================

export function canonicalProductJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalProductJson).join(",")}]`
  return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonicalProductJson(value[key])}`).join(",")}}`
}

export function hashProductValue(value) {
  return createHash("sha256").update(Buffer.isBuffer(value) || typeof value === "string" ? value : canonicalProductJson(value), "utf8").digest("hex")
}

// Distinguish a declared absent code path from an empty file while binding the claim to its exact locator.
export function productCodeAbsenceHash(locator) {
  if (!isAbsolute(locator)) throw productMapError("AUTHORITY_CONFLICT", "Declared absent code file needs an absolute path")
  return hashProductValue({ kind: "declared-code-absence-v1", locator: resolve(locator) })
}

function meaning(value) {
  if (Array.isArray(value)) return value.map(meaning)
  if (!value || typeof value !== "object") return value
  const omitted = new Set(["acceptedObjects", "reviewReceipts", "publication", "observedAt", "authoredAt", "createdAt", "updatedAt", "timestamp", "acceptanceStatus"])
  // Acceptance status is not desired meaning. Data defaults named status are.
  if (value.contractRevision && value.contract || value.role && value.scope || value.resultingMeaning || value.category && value.ownerId && value.sourceIds && value.authorityIds) omitted.add("status")
  return Object.fromEntries(Object.entries(value).filter(([key]) => !omitted.has(key)).map(([key, row]) => [key,
    key === "affectedObjects" ? row.map(({ semanticHash, ...ref }) => meaning(ref)) : meaning(row)]))
}

// Responsibility: isolate desired meaning from its acceptance receipts and execution.
// Input: map revision. Output: acyclic canonical semantic payload; handoff: hashing.
export function productSemanticPayload(map) {
  return meaning({ schemaVersion: map.schemaVersion, id: map.id, projectId: map.projectId, revision: map.revision,
    baseRevision: map.baseRevision, purpose: map.purpose, nodes: map.nodes, requirements: map.requirements,
    edges: map.edges, sources: map.sources, sourceItems: map.sourceItems, sourceCoverage: map.sourceCoverage,
    globalConstraints: map.globalConstraints, decisions: map.decisions, authorities: map.authorities, change: map.change, system: map.system })
}

export function productObjectRef(map, kind, id) {
  let value, revision
  if (kind === "map") { value = productSemanticPayload(map); revision = map.revision; if (id !== map.id) value = null }
  else if (kind === "node-contract") { value = map.nodes.find(row => row.id === id); revision = value?.contractRevision }
  else if (kind === "requirement") { value = map.requirements.find(row => row.id === id); revision = value?.revision }
  else if (kind === "constraint") { value = map.globalConstraints.find(row => row.id === id) ?? map.nodes.flatMap(row => row.contract.nonfunctional.value ?? []).find(row => row.id === id); revision = value?.revision }
  else if (kind === "decision") { value = map.decisions.find(row => row.id === id); revision = value?.revision }
  else if (kind === "change") { value = id === map.change.id ? map.change : null; revision = map.revision }
  else if (kind === "interface") { value = map.nodes.flatMap(row => [...(row.contract.services.value ?? []), ...(row.contract.components.value ?? [])]).find(row => row.id === id); revision = value?.revision ?? map.nodes.find(row => [...(row.contract.services.value ?? []), ...(row.contract.components.value ?? [])].some(owner => owner.id === id))?.contractRevision }
  if (!value) throw productMapError("MISSING_SOURCE", `No ${kind} object ${id}`)
  return { kind, id, revision: String(revision), semanticHash: hashProductValue(kind === "map" ? value : meaning(value)) }
}

export function productSourceBinding(snapshot) {
  return { projectId: snapshot.map.projectId, mapId: snapshot.map.id, mapRevision: snapshot.map.revision,
    mapSemanticHash: hashProductValue(productSemanticPayload(snapshot.map)), realizationRevision: snapshot.realization.revision,
    realizationHash: hashProductValue(meaning(snapshot.realization)) }
}

function sourceReferences(value, output = new Set()) {
  if (Array.isArray(value)) value.forEach(row => sourceReferences(row, output))
  else if (value && typeof value === "object") { if (value.sourceId) output.add(value.sourceId); Object.values(value).forEach(row => sourceReferences(row, output)) }
  return output
}

// Responsibility: keep a code baseline inside the exact declared app/repository target.
function targetOwnsCode(snapshot, sourceId, targetId) {
  const target = snapshot.authority.targets.find(row => row.id === targetId)
  const repository = snapshot.authority.repositories.find(row => row.id === target?.repositoryId && row.appId === target.appId && row.role === "active")
  const source = snapshot.map.sources.find(row => row.id === sourceId && row.kind === "code")
  if (!repository || !source || !isAbsolute(source.locator)) return false
  const delta = relative(resolve(repository.root), resolve(source.locator))
  return delta !== ".." && !delta.startsWith(`..${sep}`) && !isAbsolute(delta)
}

// Responsibility: select current target proof once, separating source continuity from feature verification.
// Input: requested feature/source identities and actual target. Output: append-ordered evidence IDs and current feature records.
// Responsibility: refuse forged or rewritten engine-recorded source attestations.
export function assertProductCodeBaselines(map, realization) {
  const seen = new Set(), currentHash = (realization.codeBaselines ?? []).some(row => row.sourceMap.mapRevision === map.revision) ? hashProductValue(productSemanticPayload(map)) : null
  for (const fact of realization.codeBaselines ?? []) {
    const evidence = realization.evidence.find(row => row.id === fact.evidenceId)
    if (seen.has(fact.evidenceId) || !evidence || !evidence.codeSignatures.length || evidence.provenance.verification !== "observed" || fact.evidenceHash !== hashProductValue(evidence) || fact.sourceMap.projectId !== map.projectId || fact.sourceMap.mapId !== map.id || fact.sourceMap.mapRevision > map.revision || fact.origin.actor !== evidence.provenance.actor || fact.origin.invocationId !== evidence.provenance.invocation || fact.sourceRefs.length !== evidence.codeSignatures.length || new Set(fact.sourceRefs.map(row => row.sourceId)).size !== fact.sourceRefs.length || fact.sourceRefs.some(ref => !evidence.codeSignatures.some(code => code.kind === "code" && code.id === ref.sourceId && code.revision === ref.sourceRevision))) throw productMapError("PUBLICATION_CONFLICT", "Authenticated source baseline conflicts with its immutable evidence or original scope")
    if (fact.sourceMap.mapRevision === map.revision && fact.sourceMap.semanticHash !== currentHash) throw productMapError("STALE_INPUT", "Source baseline names different desired meaning at this revision")
    seen.add(fact.evidenceId)
  }
}

// Responsibility: use one authenticated-source rule in context compilation and live binding guards.
export function matchesProductCodeBaseline(snapshot, evidenceId, code) {
  const evidence = snapshot.realization.evidence.find(row => row.id === evidenceId), fact = snapshot.realization.codeBaselines?.find(row => row.evidenceId === evidenceId)
  const declared = snapshot.map.sources.find(row => row.id === code.id && row.kind === "code"), original = fact?.sourceRefs.find(ref => ref.sourceId === code.id)
  const target = snapshot.authority.targets.find(row => row.id === evidence?.targetId)
  return Boolean(evidence && fact && target && evidence.provenance?.verification === "observed" && evidence.appId === target.appId && evidence.repositoryId === target.repositoryId && evidence.environmentId === target.environmentId && fact.evidenceHash === hashProductValue(evidence) && fact.origin.actor === evidence.provenance.actor && fact.origin.invocationId === evidence.provenance.invocation && evidence.codeSignatures.some(row => row.kind === code.kind && row.id === code.id && row.hash === code.hash && row.revision === code.revision) && targetOwnsCode(snapshot, code.id, target.id) && declared && original && original.locator === declared.locator && original.section === (declared.section ?? null) && original.sourceRevision === String(declared.revision ?? "unversioned") && original.hash === declared.hash)
}

export function productTargetEvidence(snapshot, { nodeIds = [], sourceIds = [], targetId } = {}) {
  assertProductCodeBaselines(snapshot.map, snapshot.realization)
  const selected = new Set(nodeIds), sources = new Set(sourceIds)
  const target = snapshot.authority.targets.find(row => row.id === targetId)
  if (!target) return { records: [], evidenceIds: [], codeEvidenceIds: [] }
  const records = snapshot.realization.records.filter(record => selected.has(record.nodeId) && record.status !== "superseded" && record.targetId === targetId && snapshot.map.nodes.some(node => node.id === record.nodeId && node.lifecycle === "active" && node.contractRevision === record.contractRevision))
  const behavior = new Set(), latestCode = new Map()
  for (const evidence of snapshot.realization.evidence) {
    if (evidence.targetId !== targetId || evidence.appId !== target.appId || evidence.repositoryId !== target.repositoryId || evidence.environmentId !== target.environmentId || evidence.provenance?.verification !== "observed") continue
    const current = records.filter(record => record.nodeId === evidence.sourceSignature?.id && record.evidenceIds.includes(evidence.id))
    if (current.length) {
      const contract = productObjectRef(snapshot.map, "node-contract", evidence.sourceSignature.id)
      if (evidence.sourceSignature.kind === "contract" && evidence.sourceSignature.hash === contract.semanticHash && evidence.sourceSignature.revision === contract.revision) behavior.add(evidence.id)
    }
    const fact = snapshot.realization.codeBaselines?.find(row => row.evidenceId === evidence.id)
    if (!fact) continue
    for (const code of evidence.codeSignatures) {
      if (code.kind === "code" && sources.has(code.id) && matchesProductCodeBaseline(snapshot, evidence.id, code)) latestCode.set(code.id, evidence.id)
    }
  }
  const codeIds = new Set(latestCode.values())
  return { records: clone(records), evidenceIds: snapshot.realization.evidence.filter(row => behavior.has(row.id) || codeIds.has(row.id)).map(row => row.id), codeEvidenceIds: snapshot.realization.evidence.filter(row => codeIds.has(row.id)).map(row => row.id) }
}

export function productSignatures(snapshot, selection = {}) {
  const map = snapshot.map, signatures = [], selected = new Set(selection.nodeIds ?? []), sources = new Set(selection.sourceIds ?? [])
  if (selection.includeDescendants) { let size; do { size = selected.size; map.nodes.filter(row => selected.has(row.parentId)).forEach(row => selected.add(row.id)) } while (size !== selected.size) }
  const addObject = (kind, id) => { const ref = productObjectRef(map, kind, id); signatures.push({ kind: kind === "node-contract" || kind === "requirement" ? "contract" : kind, id, revision: ref.revision, hash: ref.semanticHash }) }
  for (const nodeId of selected) {
    const node = map.nodes.find(row => row.id === nodeId); if (!node) throw productMapError("MISSING_SOURCE", `Unknown feature ${nodeId}`)
    addObject("node-contract", nodeId); node.sourceIds.forEach(id => sources.add(id)); sourceReferences(node.contract).forEach(id => sources.add(id))
    for (const id of node.inheritedConstraintIds) addObject("constraint", id)
    for (const owner of [...(node.contract.services.value ?? []), ...(node.contract.components.value ?? [])]) addObject("interface", owner.id)
  }
  for (const id of selection.requirementIds ?? []) addObject("requirement", id)
  for (const id of selection.interfaceIds ?? []) addObject("interface", id)
  for (const id of selection.constraintIds ?? []) addObject("constraint", id)
  for (const id of [...(selection.ownerIds ?? []), ...(selection.codeIds ?? [])]) sources.add(id)
  for (const id of sources) {
    const source = map.sources.find(row => row.id === id); if (!source) throw productMapError("MISSING_SOURCE", `Unknown source ${id}`)
    if (["owner", "code"].includes(source.kind)) signatures.push({ kind: source.kind, id, hash: productExternalSourceHash(source), revision: source.revision ?? "unversioned" })
  }
  for (const id of selection.evidenceIds ?? []) {
    const evidence = snapshot.realization.evidence.find(row => row.id === id); if (!evidence) throw productMapError("MISSING_SOURCE", `Unknown evidence ${id}`)
    signatures.push({ kind: "evidence", id, hash: hashProductValue(meaning(evidence)), revision: evidence.sourceSignature.revision })
    if (evidence.provenance.verification === "observed") signatures.push(...evidence.codeSignatures.filter(ref => (!selection.codeBaselineEvidenceIds || selection.codeBaselineEvidenceIds.includes(evidence.id)) && (!selection.targetId || evidence.targetId === selection.targetId && targetOwnsCode(snapshot, ref.id, selection.targetId))))
  }
  return [...new Map(signatures.map(ref => [`${ref.kind}:${ref.id}`, ref])).values()].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`))
}

export function productExternalSourceHash(source) {
  // Code edits are whole-file effects even when context selects one code section.
  if (source.kind === "code" || !source.section) return source.hash
  const section = source.sections?.find(row => row.section === source.section)
  if (!section || section.hash !== hashProductValue(section.exactText)) throw productMapError("MISSING_SOURCE", "Selected external source section needs its retained exact text/hash")
  return section.hash
}

// endregion SEMANTIC HASHES AND SIGNATURES

// =============================================================================
// region COVERAGE AND AUTHORITY
// =============================================================================

function checkUnique(rows, path, issues) {
  const found = new Set()
  for (const row of rows) { const id = row.id ?? row.sourceItemId; if (found.has(id)) issues.push(issue("INCOMPLETE_CONTRACT", path, `Duplicate identity ${id}`)); found.add(id) }
}

export function validateSourceAnchor(map, anchor, path = "anchor") {
  const issues = validateProductRecord(anchor, "SourceAnchor"), source = map.sources.find(row => row.id === anchor?.sourceId)
  if (!source) return [...issues, issue("MISSING_SOURCE", path, "Anchor source is missing")]
  const text = source.exactText
  if (typeof text !== "string" || anchor.hash !== hashProductValue(text)) return [...issues, issue("MISSING_SOURCE", path, "Anchor needs the immutable complete text and its exact hash")]
  let excerpt
  if (anchor.kind === "span") { if (anchor.end <= anchor.start || anchor.end > text.length) issues.push(issue("MISSING_SOURCE", path, "Anchor span is outside the retained UTF-16 text")); excerpt = text.slice(anchor.start, anchor.end) }
  else { const section = source.sections?.find(row => row.section === anchor.section); excerpt = section?.exactText ?? anchor.exactText; if (!excerpt || !text.includes(excerpt) || section && section.hash !== hashProductValue(excerpt)) issues.push(issue("MISSING_SOURCE", path, "Exact retained section is unavailable")) }
  if (typeof excerpt !== "string" || hashProductValue(excerpt) !== anchor.excerptHash) issues.push(issue("MISSING_SOURCE", path, "Anchor excerpt differs from retained source"))
  return issues
}

function clauseExists(node, path) {
  const keys = path.replace(/^\/?/, "").replace(/\//g, ".").split(".").filter(Boolean)
  let value = node
  for (const key of keys) { if (!value || !(key in value)) return false; value = value[key] }
  return value !== undefined
}

export function validateProductCoverage(map) {
  const issues = []
  for (const source of map.sources.filter(row => ["user", "manual-contract"].includes(row.kind) && row.status === "current")) {
    if (typeof source.exactText !== "string") { issues.push(issue("MISSING_SOURCE", `sources.${source.id}`, "Original textual input is retained but extraction remains unresolved")); continue }
    const covered = new Uint8Array(source.exactText.length)
    for (const item of map.sourceItems.filter(row => row.anchor.sourceId === source.id)) {
      if (item.anchor.kind === "span") covered.fill(1, item.anchor.start, item.anchor.end)
      else {
        const text = source.sections?.find(row => row.section === item.anchor.section)?.exactText ?? item.anchor.exactText
        const offset = typeof text === "string" ? source.exactText.indexOf(text) : -1
        if (offset >= 0) covered.fill(1, offset, offset + text.length)
      }
    }
    if (source.exactText.split("").some((character, index) => character.trim() && !covered[index])) issues.push(issue("MISSING_SOURCE", `sources.${source.id}`, "Original input has text outside the classified source-item inventory"))
  }
  for (const item of map.sourceItems ?? []) {
    issues.push(...validateSourceAnchor(map, item.anchor, `sourceItems.${item.id}.anchor`))
    const coverage = map.sourceCoverage.find(row => row.sourceItemId === item.id)
    if (!coverage || item.classification === "actionable" && coverage.disposition === "unresolved") issues.push(issue("MISSING_SOURCE", `sourceItems.${item.id}`, "Original actionable input has no resolved disposition"))
    if (coverage && item.classification === "actionable" && coverage.disposition === "covered" && !coverage.requirementIds.length) issues.push(issue("MISSING_SOURCE", `sourceCoverage.${item.id}`, "Covered input must name accepted requirements"))
    if (item.classification === "unresolved" || item.classification === "actionable" && coverage?.disposition === "context") issues.push(issue("MISSING_SOURCE", `sourceItems.${item.id}`, "Unresolved or actionable original input cannot be silently treated as context"))
    if (item.classification === "actionable" && ["excluded", "deferred"].includes(coverage?.disposition) && !coverage.requirementIds.some(id => map.requirements.some(row => row.id === id && row.acceptanceStatus === "accepted" && row.disposition === (coverage.disposition === "excluded" ? "exclude" : "defer") && row.authorityIds.length))) issues.push(issue("AUTHORITY_CONFLICT", `sourceCoverage.${item.id}`, "Original exclusion or deferral requires an accepted reasoned requirement and scoped authority"))
    for (const id of coverage?.requirementIds ?? []) {
      const requirement = map.requirements.find(row => row.id === id)
      if (!requirement || requirement.acceptanceStatus !== "accepted" || ["proposed", "assumed"].includes(requirement.classification)) issues.push(issue("MISSING_SOURCE", `sourceCoverage.${item.id}`, "Draft, unsupported or missing requirements cannot count as accepted coverage"))
      else if (!requirement.anchors.some(anchor => anchor.sourceId === item.anchor.sourceId && anchor.hash === item.anchor.hash && anchor.excerptHash === item.anchor.excerptHash)) issues.push(issue("MISSING_SOURCE", `sourceCoverage.${item.id}`, "Requirement does not preserve this exact original source item"))
    }
  }
  for (const coverage of map.sourceCoverage ?? []) if (!map.sourceItems.some(row => row.id === coverage.sourceItemId)) issues.push(issue("MISSING_SOURCE", "sourceCoverage", "Coverage names an absent original source item"))
  for (const requirement of map.requirements ?? []) {
    for (const anchor of requirement.anchors) issues.push(...validateSourceAnchor(map, anchor, `requirements.${requirement.id}.anchors`))
    for (const id of requirement.derivedFromRequirementIds) if (!map.requirements.some(row => row.id === id)) issues.push(issue("MISSING_SOURCE", `requirements.${requirement.id}`, `Missing derived requirement ${id}`))
    if (requirement.acceptanceStatus !== "accepted") continue
    if (["proposed", "assumed"].includes(requirement.classification)) issues.push(issue("AUTHORITY_CONFLICT", `requirements.${requirement.id}`, "Unsupported proposed or assumed meaning cannot be accepted"))
    // In a system blueprint a requirement lands on its elements (a unit, a
    // doctype's station, a person, a global). Those compiled to nodes are its
    // coverage; one landing only on people or globals has no node to cover.
    if (map.system && requirement.lands) for (const path of requirement.lands) if (!systemPathExists(map.system, path)) issues.push(issue("MISSING_SOURCE", `requirements.${requirement.id}.lands`, `${path} is not in the system blueprint`))
    const landsOffNodes = map.system && requirement.lands?.length && !requirement.coverage.length && requirement.lands.every(path => /^(people|globals)\./.test(path))
    if (["implement", "preserve"].includes(requirement.disposition) && !landsOffNodes) {
      if (!requirement.coverage.length || !requirement.acceptanceCriterionIds.length) issues.push(issue("INCOMPLETE_CONTRACT", `requirements.${requirement.id}`, "Accepted meaning needs feature clauses and observable verification"))
      for (const row of requirement.coverage) {
        const node = map.nodes.find(node => node.id === row.nodeId)
        if (!node || node.lifecycle !== "active" || !row.clausePaths.length || row.clausePaths.some(path => !clauseExists(node, path))) issues.push(issue("INCOMPLETE_CONTRACT", `requirements.${requirement.id}.coverage`, "Coverage must name existing active applicable feature clauses"))
        else for (const path of row.clausePaths) { const area = path.replace(/\//g, ".").split(".").find(key => PRODUCT_CONTRACT_AREAS.includes(key)); if (area && node.contract[area].applicability === "not-applicable") issues.push(issue("INCOMPLETE_CONTRACT", `requirements.${requirement.id}.coverage`, "An inapplicable clause cannot implement accepted meaning")) }
      }
      const criteria = map.nodes.filter(node => requirement.coverage.some(row => row.nodeId === node.id)).flatMap(node => node.contract.verification.value ?? [])
      for (const id of requirement.acceptanceCriterionIds) if (!criteria.some(row => row.id === id)) issues.push(issue("INCOMPLETE_CONTRACT", `requirements.${requirement.id}`, `Acceptance criterion ${id} is not owned by a covered feature`))
    }
    if (["exclude", "defer"].includes(requirement.disposition) && (!requirement.reason || !requirement.authorityIds.length)) issues.push(issue("AUTHORITY_CONFLICT", `requirements.${requirement.id}`, "Exclusion or deferral requires reason and scoped authority"))
    if (!["derived", "inherited"].includes(requirement.classification) && !requirement.anchors.length) issues.push(issue("MISSING_SOURCE", `requirements.${requirement.id}`, "Explicit meaning requires retained original anchors"))
  }
  return issues
}

function authorizationChain(map, authority, visited = new Set()) {
  if (!authority || authority.status !== "accepted" || visited.has(authority.id)) return false
  visited.add(authority.id)
  if (authority.role === "user-authorization") return authority.kind === "explicit" && authority.sourceAnchors.length > 0 && authority.sourceAnchors.every(anchor => !validateSourceAnchor(map, anchor).length) && authority.sourceIds.some(id => map.sources.some(source => source.id === id && ["user", "manual-contract"].includes(source.kind) && source.status === "current"))
  if (!["derived-decision", "shared-owner"].includes(authority.role) || !authority.derivedFromAuthorityIds.length) return false
  return authority.derivedFromAuthorityIds.every(id => authorizationChain(map, map.authorities.find(row => row.id === id), new Set(visited)))
}

function scopedAuthority(map, ids, object, nodeId = null, section = "*", mapHash = hashProductValue(productSemanticPayload(map))) {
  return ids.some(id => {
    const authority = map.authorities.find(row => row.id === id)
    if (!authorizationChain(map, authority)) return false
    if (nodeId && authority.scope.nodeIds.length && !authority.scope.nodeIds.includes(nodeId) && !authority.scope.nodeIds.includes("*")) return false
    if (!authority.scope.sections.includes("*") && !authority.scope.sections.includes(section)) return false
    return authority.acceptedObjects.some(ref => ref.kind === object.kind && ref.id === object.id && ref.revision === object.revision && ref.semanticHash === object.semanticHash || ref.kind === "map" && ref.id === map.id && ref.revision === String(map.revision) && ref.semanticHash === mapHash)
  })
}

export function validateProductAuthorization(map) {
  const issues = [], mapHash = hashProductValue(productSemanticPayload(map))
  const inspect = (kind, row, ids, nodeId, section) => { const ref = productObjectRef(map, kind, row.id); if (!scopedAuthority(map, ids, ref, nodeId, section, mapHash)) issues.push(issue("AUTHORITY_CONFLICT", `${kind}.${row.id}`, "No current exact-object authorization within the applicable source and scope")) }
  for (const node of map.nodes) {
    if (node.status !== "accepted") issues.push(issue("AUTHORITY_CONFLICT", `nodes.${node.id}`, "Feature contract remains draft"))
    inspect("node-contract", node, node.authorityIds, node.id, "contract")
    for (const [section, area] of Object.entries(node.contract)) if (area.applicability === "required" && !scopedAuthority(map, node.authorityIds, productObjectRef(map, "node-contract", node.id), node.id, section, mapHash)) issues.push(issue("AUTHORITY_CONFLICT", `nodes.${node.id}.contract.${section}`, "Contract section is outside the current authorization"))
  }
  for (const row of map.requirements.filter(row => row.acceptanceStatus === "accepted")) inspect("requirement", row, row.authorityIds, null, "requirements")
  for (const row of map.globalConstraints) { if (row.status !== "accepted") issues.push(issue("AUTHORITY_CONFLICT", `globalConstraints.${row.id}`, "Global constraint is draft")); inspect("constraint", row, row.authorityIds, null, "constraints") }
  for (const row of map.decisions.filter(row => row.status === "accepted")) inspect("decision", row, row.authorityIds, null, "decisions")
  inspect("change", map.change, map.change.authorityIds, null, "change")
  return issues
}

export function validateProductMap(map, { forPublication = false } = {}) {
  const issues = validateProductRecord(map)
  if (issues.length) return issues
  for (const field of ["nodes", "edges", "sources", "sourceItems", "sourceCoverage", "requirements", "authorities", "decisions", "globalConstraints"]) checkUnique(map[field], field, issues)
  for (const source of map.sources) if ((source.baselineState === "absent" || source.revision === "declared-absence-v1") && (source.kind !== "code" || source.section || !isAbsolute(source.locator) || source.hash !== productCodeAbsenceHash(source.locator))) issues.push(issue("INCOMPLETE_CONTRACT", `sources.${source.id}`, "Absent baseline must be an exact absolute code path with its path-bound fingerprint"))
  const sourceIds = new Set(map.sources.map(row => row.id)), nodeIds = new Set(map.nodes.map(row => row.id)), authorityIds = new Set(map.authorities.map(row => row.id)), decisions = new Map(map.decisions.map(row => [row.id, row]))
  for (const node of map.nodes) {
    if (node.parentId && !nodeIds.has(node.parentId)) issues.push(issue("MISSING_SOURCE", `nodes.${node.id}.parentId`, "Parent feature does not exist"))
    const visited = new Set([node.id]); let parent = node.parentId
    while (parent && nodeIds.has(parent)) { if (visited.has(parent)) { issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}`, "Primary hierarchy contains a cycle")); break } visited.add(parent); parent = map.nodes.find(row => row.id === parent).parentId }
    for (const id of node.sourceIds) if (!sourceIds.has(id)) issues.push(issue("MISSING_SOURCE", `nodes.${node.id}.sourceIds`, `Missing source ${id}`))
    for (const id of node.authorityIds) if (!authorityIds.has(id)) issues.push(issue("AUTHORITY_CONFLICT", `nodes.${node.id}.authorityIds`, `Missing authority ${id}`))
    for (const id of node.inheritedConstraintIds) if (!map.globalConstraints.some(row => row.id === id)) issues.push(issue("MISSING_SOURCE", `nodes.${node.id}.inheritedConstraintIds`, `Missing global constraint ${id}`))
    for (const id of sourceReferences(node.contract)) if (!sourceIds.has(id)) issues.push(issue("MISSING_SOURCE", `nodes.${node.id}.contract`, `Missing exact owner/research source ${id}`))
    if (node.lifecycle === "retired" && !node.retirement || node.lifecycle === "active" && node.retirement) issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.retirement`, "Lifecycle and retirement history disagree"))
    for (const id of node.retirement?.successorIds ?? []) if (!nodeIds.has(id) || id === node.id) issues.push(issue("MISSING_SOURCE", `nodes.${node.id}.retirement`, "Historical successor is missing or self-referential"))
    if (node.retirement && !authorityIds.has(node.retirement.authorityId)) issues.push(issue("AUTHORITY_CONFLICT", `nodes.${node.id}.retirement`, "Retirement names an absent authority"))
    for (const [section, area] of Object.entries(node.contract)) {
      if (area.applicability === "inherited") { const source = map.sources.find(row => row.id === area.ownerRef.sourceId); if (!source || source.hash !== area.ownerRef.hash || area.resolvedHash !== area.ownerRef.hash || source.revision !== area.ownerRef.sourceRevision) issues.push(issue("MISSING_SOURCE", `nodes.${node.id}.contract.${section}`, "Inherited owner is missing or not resolved at its declared hash/revision")) }
      // A component chosen in the plan and not built yet is work the build
      // owes, not a reason to refuse the plan: publishing a page before its
      // parts exist is how building starts (DYI-b66b969fa2c2: publication
      // waited for built components while building waited for publication).
      // Only a retired owner cannot be chosen.
      if (forPublication && area.applicability === "required" && section === "components") for (const owner of area.value) if (owner.readiness === "retired") issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.components.${owner.id}`, "Resolved public owner is not ready"))
    }
    if (forPublication && node.lifecycle === "active") {
      if (node.contract.verification.applicability !== "required") issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.verification`, "Active features need observable acceptance"))
      for (const id of node.openDecisionIds) if (!decisions.has(id) || decisions.get(id).status !== "accepted") issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.openDecisionIds`, "Required decision remains unresolved"))
      for (const row of node.contract.exceptions.value ?? []) if (row.blocking) issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}.exceptions`, "Blocking exception remains unresolved"))
    }
  }
  for (const edge of map.edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to) || edge.from === edge.to) issues.push(issue("MISSING_SOURCE", `edges.${edge.id}`, "Relationship endpoint is missing or self-referential"))
    if (edge.interfaceId) { try { productObjectRef(map, "interface", edge.interfaceId) } catch { issues.push(issue("MISSING_SOURCE", `edges.${edge.id}`, "Relationship names a missing public interface")) } }
  }
  const prerequisites = map.edges.filter(row => row.kind === "prerequisite")
  const cyclic = (id, trail) => prerequisites.some(edge => edge.from === id && (trail.has(edge.to) || cyclic(edge.to, new Set([...trail, edge.to]))))
  for (const node of map.nodes) if (cyclic(node.id, new Set([node.id]))) issues.push(issue("INCOMPLETE_CONTRACT", `nodes.${node.id}`, "Prerequisite dependencies contain a cycle"))
  for (const authority of map.authorities) {
    for (const id of authority.sourceIds) if (!sourceIds.has(id)) issues.push(issue("MISSING_SOURCE", `authorities.${authority.id}`, `Missing authority source ${id}`))
    for (const anchor of authority.sourceAnchors) issues.push(...validateSourceAnchor(map, anchor, `authorities.${authority.id}.sourceAnchors`))
    for (const id of authority.derivedFromAuthorityIds) if (!authorityIds.has(id)) issues.push(issue("AUTHORITY_CONFLICT", `authorities.${authority.id}`, `Missing derivation ${id}`))
  }
  issues.push(...validateBlueprintAnswers(map))
  // The system blueprint (method revision 2): its references must resolve.
  if (map.system) issues.push(...validateSystem(map.system, systemMethodFor(map)))
  if (forPublication) issues.push(...validateProductCoverage(map), ...validateProductAuthorization(map))
  return issues
}

// endregion COVERAGE AND AUTHORITY

// =============================================================================
// region BLUEPRINT METHOD
// =============================================================================

// The map is the blueprint of the product. The blueprint method
// (catalogue/blueprint-method/<revision>.json) names every decision a product
// needs, in the order building takes them, each for the product or for one
// actor, stored record, page, block, component or control the map holds. A map
// pins the method revision it is planned under, so the state of every decision
// follows from the map alone: decided by a contract slot or an answered
// decision record, assumed from the pinned default, or open. A newer method is
// adopted by a change, never silently (the owner, 2026-12-16: "what if the theory
// changes ... a git tree type thing for the blueprint and planning").
const BLUEPRINT_METHOD_DIR = new URL("../catalogue/blueprint-method/", import.meta.url)
const releasedHashes = JSON.parse(readFileSync(new URL("released.json", BLUEPRINT_METHOD_DIR), "utf8")).hashes
const blueprintMethods = new Map()
export function blueprintMethod(revision = null) {
  const available = readdirSync(BLUEPRINT_METHOD_DIR).filter(name => /^\d+\.json$/.test(name)).map(name => Number(name.slice(0, -5))).sort((a, b) => a - b)
  const selected = revision ?? available.at(-1)
  if (!available.includes(selected)) throw productMapError("MISSING_SOURCE", `Blueprint method revision ${selected} does not exist`)
  if (!blueprintMethods.has(selected)) {
    const method = JSON.parse(readFileSync(new URL(`${selected}.json`, BLUEPRINT_METHOD_DIR), "utf8"))
    blueprintMethods.set(selected, Object.freeze({ ...method, ref: { id: method.id, revision: method.revision, hash: releasedHashes[selected] ?? hashProductValue(method) } }))
  }
  return blueprintMethods.get(selected)
}
export const currentBlueprintMethodRef = () => clone(blueprintMethod().ref)
// A map published before the method existed is read under revision 1.
export const pinnedBlueprintMethod = map => blueprintMethod(map?.blueprint?.revision ?? 1)
// The method a system blueprint is read under: the map's own pin when it is a
// system builder method, otherwise the newest one.
function systemMethodFor(map) {
  const pinned = map?.blueprint?.revision ? blueprintMethod(map.blueprint.revision) : null
  return pinned?.kind === "system-builder" ? pinned : blueprintMethod()
}

const contractList = (node, name) => node?.contract?.[name]?.applicability === "required" && Array.isArray(node.contract[name].value) ? node.contract[name].value : []
// What the map holds that per-instance decisions are made for. Adding a page,
// actor or record to the map brings every decision it needs with it.
export function productBlueprintInstances(map) {
  const nodes = (map?.nodes ?? []).filter(node => node.lifecycle !== "retired")
  const root = nodes.find(node => !node.parentId) ?? null
  const actors = new Map(), objects = new Map(), components = [], controls = [], blocks = []
  for (const node of nodes) {
    for (const actor of contractList(node, "actorsAccess")) {
      const key = String(actor.role ?? actor.id).toLowerCase()
      if (!actors.has(key)) actors.set(key, { id: actor.id, title: actor.role ?? actor.id, nodeId: node.id, entry: actor })
    }
    for (const record of contractList(node, "data")) {
      const key = String(record.object ?? record.id).toLowerCase()
      if (!objects.has(key)) objects.set(key, { id: record.id, title: record.object ?? record.id, nodeId: node.id, entry: record })
    }
    for (const selection of contractList(node, "components")) components.push({ id: `${node.id}:${selection.id}`, title: selection.id, nodeId: node.id, entry: selection })
    for (const control of contractList(node, "controls")) controls.push({ id: `${node.id}:${control.id}`, title: control.label ?? control.id, nodeId: node.id, entry: control })
  }
  const pages = nodes.filter(node => node.contract?.pageNavigation?.applicability === "required").map(node => ({ id: node.id, title: node.title ?? node.id, nodeId: node.id, node }))
  for (const page of pages) for (const block of page.node.contract.pageNavigation.value?.orderedBlocks ?? []) blocks.push({ id: `${page.id}:${block.id}`, title: block.id, nodeId: page.id, entry: block })
  return { product: [{ id: null, title: root?.title ?? map?.projectId ?? "The product", nodeId: root?.id ?? null }],
    actor: [...actors.values()], object: [...objects.values()], page: pages, block: blocks, component: components, control: controls }
}

// An answer names the method decision and the instance it answers; both must
// exist under the pinned method, and one decision has one live answer.
export function validateBlueprintAnswers(map) {
  const issues = [], answers = (map.decisions ?? []).filter(row => row.blueprint && !["rejected", "superseded"].includes(row.status))
  if (!answers.length && !map.blueprint) return issues
  let method
  try { method = pinnedBlueprintMethod(map) } catch (error) { return [issue("MISSING_SOURCE", "blueprint", error.message)] }
  if (map.blueprint && map.blueprint.hash !== method.ref.hash) issues.push(issue("STALE_INPUT", "blueprint", `Blueprint method revision ${method.ref.revision} does not match the pinned hash`))
  const instances = productBlueprintInstances(map), seen = new Set()
  for (const row of answers) {
    const decision = (method.decisions ?? []).find(entry => entry.id === row.blueprint.decisionId)
    if (!decision) { issues.push(issue("MISSING_SOURCE", `decisions.${row.id}.blueprint`, `Blueprint method revision ${method.ref.revision} has no decision ${row.blueprint.decisionId}`)); continue }
    if (decision.scope === "product" ? row.blueprint.instanceId !== null : !instances[decision.scope].some(entry => entry.id === row.blueprint.instanceId)) {
      issues.push(issue("MISSING_SOURCE", `decisions.${row.id}.blueprint`, decision.scope === "product" ? "A product decision answers no instance" : `No ${decision.scope} ${row.blueprint.instanceId} is in the map`))
    }
    const key = `${row.blueprint.decisionId}|${row.blueprint.instanceId}`
    if (seen.has(key)) issues.push(issue("PUBLICATION_CONFLICT", `decisions.${row.id}.blueprint`, `${key} is answered twice; supersede the older answer`))
    seen.add(key)
  }
  return issues
}

// endregion BLUEPRINT METHOD

// =============================================================================
// region CONCEPTUAL REVISION TRANSFORMATIONS
// =============================================================================

export function createProductMap(input) {
  const map = { schemaVersion: 1, id: input.id ?? randomUUID(), projectId: input.projectId, revision: input.revision ?? 1,
    baseRevision: input.baseRevision ?? null, purpose: input.purpose, nodes: [], edges: [], sources: [], sourceItems: [], sourceCoverage: [], requirements: [], authorities: [], decisions: [], globalConstraints: [], ...clone(input) }
  map.change ??= { id: randomUUID(), baseRevision: map.baseRevision ?? 0, reason: "Initial proposed product map", sourceIds: map.sources.map(row => row.id), authorityIds: [], operations: [] }
  // A new map is planned under the current blueprint method. A map drafted
  // as feature nodes (the revision 1 shape) stays on revision 1 until it is
  // planned again as a system.
  map.blueprint ??= map.system || !map.nodes.length ? currentBlueprintMethodRef() : clone(blueprintMethod(1).ref)
  const issues = validateProductMap(map); if (issues.length) throw productMapError(issues[0].code, "Invalid proposed product map", issues)
  return map
}

function mergePatch(current, patch) {
  if (Array.isArray(patch) || !patch || typeof patch !== "object") return clone(patch)
  // A contract area is a discriminated record. A new applicability variant
  // replaces the old one because its reason, value, or owner fields differ.
  if (Object.hasOwn(patch, "applicability") && Object.hasOwn(current, "applicability") &&
    patch.applicability !== current.applicability) return clone(patch)
  const output = clone(current)
  for (const [key, value] of Object.entries(patch)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) throw productMapError("INCOMPLETE_CONTRACT", "Unsafe patch field")
    output[key] = value && typeof value === "object" && !Array.isArray(value) && current?.[key] && typeof current[key] === "object" ? mergePatch(current[key], value) : clone(value)
  }
  return output
}

function findNode(map, id) {
  const node = map.nodes.find(row => row.id === id); if (!node) throw productMapError("MISSING_SOURCE", `Unknown feature ${id}`); return node
}
function addNode(map, node) {
  if (map.nodes.some(row => row.id === node.id)) throw productMapError("PUBLICATION_CONFLICT", "Feature identity cannot be reused")
  map.nodes.push(clone(node))
}
function retireNode(map, id, operation, successors) {
  const node = findNode(map, id)
  if (node.lifecycle !== "active") throw productMapError("PUBLICATION_CONFLICT", "Retired feature identity cannot be rewritten")
  node.lifecycle = "retired"; node.contractRevision++; node.retirement = { reason: operation.reason, authorityId: operation.authorityId, successorIds: successors }
  // The retired record is authorised by the authority that retired it.
  if (operation.authorityId && !node.authorityIds.includes(operation.authorityId)) node.authorityIds = [...node.authorityIds, operation.authorityId]
  for (const successor of successors) map.edges.push({ id: randomUUID(), from: id, to: successor, kind: "replaces", interfaceId: null, affectedSections: ["*"], rationale: operation.reason })
}
function applyOperation(map, operation) {
  if (operation.kind === "add") return addNode(map, operation.node)
  if (operation.kind === "amend") {
    const node = findNode(map, operation.nodeId)
    if (operation.patch.id !== undefined || operation.patch.contractRevision !== undefined || operation.patch.lifecycle !== undefined || operation.patch.retirement !== undefined) throw productMapError("PUBLICATION_CONFLICT", "Amendment cannot replace stable identity, revision or lifecycle")
    if (node.lifecycle !== "active") throw productMapError("PUBLICATION_CONFLICT", "Retired meaning is historical")
    const next = mergePatch(node, operation.patch); next.contractRevision = node.contractRevision + 1; map.nodes[map.nodes.indexOf(node)] = next; return
  }
  if (operation.kind === "move") { const node = findNode(map, operation.nodeId); if (node.lifecycle !== "active") throw productMapError("PUBLICATION_CONFLICT", "Retired meaning is historical"); node.parentId = operation.parentId; node.contractRevision++; return }
  const oldIds = operation.kind === "merge" ? operation.nodeIds : [operation.nodeId]
  const successors = operation.kind === "split" ? operation.successors : ["merge", "replace"].includes(operation.kind) ? [operation.successor] : []
  for (const node of successors) addNode(map, node)
  for (const id of oldIds) retireNode(map, id, operation, operation.kind === "retire" ? operation.successorIds : successors.map(row => row.id))
}

// Responsibility: construct a new desired revision while retaining identity history.
// Input: base plus discriminated change. Output: independent validated candidate.
export function applyConceptualChange(base, change) {
  assertProductRecord(change, "ChangeRecord")
  if (change.baseRevision !== base.revision) throw productMapError("STALE_INPUT", "Change was prepared against another map revision")
  const map = clone(base); map.baseRevision = base.revision; map.revision++; map.change = clone(change)
  // Adopting a newer blueprint method is a change of its own, made on purpose.
  if (change.blueprint) {
    const method = blueprintMethod(change.blueprint.revision)
    if (method.ref.hash !== change.blueprint.hash || method.ref.id !== change.blueprint.id) throw productMapError("STALE_INPUT", "Change names a blueprint method that does not match its stored revision")
    if (base.blueprint && change.blueprint.revision < base.blueprint.revision) throw productMapError("PUBLICATION_CONFLICT", "A map cannot return to an older blueprint method")
    map.blueprint = clone(change.blueprint)
  }
  // The system blueprint is replaced whole by the change that carries it;
  // the fill merges it with the base before it gets here.
  if (change.system) {
    map.system = clone(change.system)
    // The system's edges are compiled whole with it: the old ones go, the
    // change carries the current ones (lib/system-compile.mjs).
    map.edges = map.edges.filter(edge => !String(edge.id).startsWith("sys:"))
  }
  for (const operation of change.operations) applyOperation(map, operation)
  for (const field of ["requirements", "sources", "sourceItems", "sourceCoverage", "authorities", "decisions", "globalConstraints", "edges"]) {
    for (const row of change[field] ?? []) {
      const id = row.id ?? row.sourceItemId, index = map[field].findIndex(existing => (existing.id ?? existing.sourceItemId) === id)
      if (index >= 0 && ["sources", "sourceItems"].includes(field) && hashProductValue(map[field][index]) !== hashProductValue(row)) throw productMapError("PUBLICATION_CONFLICT", "Original source identities and items are immutable; use a new ID")
      if (index < 0) map[field].push(clone(row)); else map[field][index] = clone(row)
    }
  }
  const issues = validateProductMap(map); if (issues.length) throw productMapError(issues[0].code, "Invalid conceptual candidate", issues)
  return map
}

// endregion CONCEPTUAL REVISION TRANSFORMATIONS


// =============================================================================
// region CONTENT-ADDRESSED CANDIDATE REVIEW
// =============================================================================

// Responsibility: expose complete selected contracts with retrievable, hash-bound global meaning.
// Input: immutable candidate and actual selected node IDs. Output: deterministic review index.
// Responsibility: give non-requirement source classification one explicit global review owner.
export function productGlobalSourceContext(map, nodeIds) {
  const ownerNodeIds = map.nodes.filter(node => node.parentId === null && node.lifecycle === "active").map(node => node.id)
  const included = !ownerNodeIds.length || nodeIds.some(id => ownerNodeIds.includes(id))
  const sourceCoverage = included ? map.sourceCoverage.filter(row => !row.requirementIds.length) : []
  const ids = new Set(sourceCoverage.map(row => row.sourceItemId))
  const sourceItems = map.sourceItems.filter(row => ids.has(row.id))
  return { ownerNodeIds, included, sourceCoverage, sourceItems, anchors: sourceItems.map(row => clone(row.anchor)) }
}

export function productReviewScope(candidate, nodeIds, candidatePath) {
  if (!isAbsolute(candidatePath ?? "") || !Array.isArray(nodeIds) || !nodeIds.length || new Set(nodeIds).size !== nodeIds.length || nodeIds.some(id => !candidate.nodes.some(node => node.id === id))) throw productMapError("CONTEXT_INSUFFICIENT", "Review scope requires an absolute retained candidate path and unique existing complete contracts")
  const selected = new Set(nodeIds)
  const requirementIds = new Set(candidate.requirements.filter(row => !row.coverage.length || row.coverage.some(ref => selected.has(ref.nodeId))).map(row => row.id))
  const globalContext = productGlobalSourceContext(candidate, nodeIds)
  const sourceCoverage = candidate.sourceCoverage.filter(row => globalContext.included && !row.requirementIds.length || row.requirementIds.some(id => requirementIds.has(id)))
  const itemIds = new Set(sourceCoverage.map(row => row.sourceItemId))
  return {
    schemaVersion: 1, candidatePath, mapId: candidate.id, revision: candidate.revision,
    semanticHash: hashProductValue(productSemanticPayload(candidate)),
    selectedContracts: candidate.nodes.filter(node => selected.has(node.id)).map(node => productObjectRef(candidate, "node-contract", node.id)),
    outline: candidate.nodes.map(({ id, parentId, title, purpose, outcome, lifecycle }) => ({ id, parentId, title, purpose, outcome, lifecycle })),
    edges: clone(candidate.edges), globalConstraints: clone(candidate.globalConstraints), decisions: clone(candidate.decisions), authorities: clone(candidate.authorities),
    sources: candidate.sources.map(({ id, kind, locator, section, revision, hash, retention }) => ({ id, kind, locator, section, revision, hash, ...(retention ? { retention: clone(retention) } : {}) })),
    globalContextReview: { ownerNodeIds: globalContext.ownerNodeIds, included: globalContext.included, responsibility: "Root review verifies context-only source classifications from their exact original text. Feature reviews retain complete applicable requirement coverage. Collective publication still refuses every unreviewed source item/coverage row." },
    originalCoverage: { sourceItems: clone(candidate.sourceItems.filter(row => itemIds.has(row.id))), sourceCoverage: clone(sourceCoverage) },
    coverage: Object.fromEntries(["requirements", "sourceItems", "sourceCoverage"].map(key => [key, { count: candidate[key].length, hash: hashProductValue(candidate[key]) }])),
    expansion: "Read the immutable candidate and retained originals at these paths when a cross-contract or source-coverage question needs expansion; request a new focused packet if complete required context does not fit."
  }
}

// Responsibility: reject a claimed scope unless its complete contents match the actual candidate.
export function assertProductReviewContext(candidate, context, binding, { candidatePath = null } = {}) {
  const identity = context?.productCandidate
  if (!identity || identity.mapId !== candidate.id || identity.revision !== candidate.revision || identity.semanticHash !== hashProductValue(productSemanticPayload(candidate))) throw productMapError("STALE_INPUT", "Review identity differs from the actual immutable candidate")
  if (!context.candidateScope) {
    if (hashProductValue(context.candidateMeaning) !== identity.semanticHash) throw productMapError("STALE_INPUT", "Review must freeze the complete actual candidate meaning")
    return
  }
  const path = candidatePath ?? context.candidateScope.candidatePath
  const expected = productReviewScope(candidate, binding.nodeIds, path)
  if (context.candidateMeaning || hashProductValue(context.candidateScope) !== hashProductValue(expected)) throw productMapError("STALE_INPUT", "Review scope index differs from the actual retained candidate or selected contracts")
  const nodes = context.nodes ?? [], requirements = context.requirements ?? []
  if (nodes.length !== binding.nodeIds.length || new Set(nodes.map(node => node.id)).size !== nodes.length || nodes.some(node => !binding.nodeIds.includes(node.id))) throw productMapError("CONTEXT_INSUFFICIENT", "Review must contain exactly its complete bound contracts")
  for (const node of nodes) if (productObjectRef({ ...candidate, nodes: [node] }, "node-contract", node.id).semanticHash !== productObjectRef(candidate, "node-contract", node.id).semanticHash) throw productMapError("STALE_INPUT", "Review contains an altered or incomplete feature contract")
  if (new Set(requirements.map(row => row.id)).size !== requirements.length || requirements.some(row => !candidate.requirements.some(actual => actual.id === row.id && hashProductValue(actual) === hashProductValue(row)))) throw productMapError("STALE_INPUT", "Review contains invented, duplicated or altered requirement rows")
  for (const requirement of candidate.requirements.filter(row => !row.coverage.length || row.coverage.some(ref => binding.nodeIds.includes(ref.nodeId)))) {
    const actual = requirements.find(row => row.id === requirement.id)
    if (!actual || hashProductValue(actual) !== hashProductValue(requirement)) throw productMapError("CONTEXT_INSUFFICIENT", "Review omitted or altered a requirement covering its complete contracts")
  }
}

// endregion CONTENT-ADDRESSED CANDIDATE REVIEW

// =============================================================================
// region EXACT SOURCE FRAGMENTS
// =============================================================================

// Responsibility: select current exact declared content and verify structured owner identity.
// Input: typed source and actual complete text. Output: physically present selected bytes as text.
export function selectProductSourceSection(source, text, { observeMarkdownChanges = false } = {}) {
  if (!source.section) return text
  const declared = source.sections?.find(row => row.section === source.section)
  const structured = source.section.startsWith("json:") || source.section.startsWith("approved-sections:")
  if (declared && (hashProductValue(declared.exactText) !== declared.hash || (structured || !observeMarkdownChanges) && !text.includes(declared.exactText))) throw productMapError("MISSING_SOURCE", "Declared exact source fragment changed or is absent")
  if (source.section.startsWith("json:")) {
    if (!declared) throw productMapError("MISSING_SOURCE", "Structured JSON selection needs its exact retained fragment")
    const document = JSON.parse(text)
    let selected
    if (source.section === "json:global") selected = document.global
    else if (source.section.startsWith("json:route:") || source.section.startsWith("json:record:")) {
      const match = source.section.startsWith("json:route:") ? [null, "routes", source.section.slice(11)] : /^json:record:([^:]+):(.+)$/.exec(source.section)
      const rows = match && document[match[1]]
      const matches = Array.isArray(rows) ? rows.filter(row => row.id === match[2]) : []
      if (matches.length !== 1) throw productMapError("MISSING_SOURCE", "JSON owner record is missing or ambiguous")
      selected = matches[0]
    } else if (source.section.startsWith("json:/")) {
      selected = document
      for (const part of source.section.slice(6).split("/")) {
        const key = part.replaceAll("~1", "/").replaceAll("~0", "~")
        if (!selected || typeof selected !== "object" || !Object.hasOwn(selected, key)) throw productMapError("MISSING_SOURCE", "JSON owner pointer is absent")
        selected = selected[key]
      }
    } else throw productMapError("MISSING_SOURCE", "Unsupported JSON owner selector")
    if (selected === undefined || hashProductValue(selected) !== hashProductValue(JSON.parse(declared.exactText))) throw productMapError("MISSING_SOURCE", "JSON owner identity differs from its declared exact fragment")
    return declared.exactText
  }
  if (source.section.startsWith("approved-sections:")) {
    if (!declared) throw productMapError("MISSING_SOURCE", "Approved-section selection needs its exact retained fragment")
    const ids = source.section.slice(18).split(",").map(Number)
    if (!ids.length || ids.some(id => !Number.isInteger(id) || id <= 0)) throw productMapError("MISSING_SOURCE", "Invalid approved-section selector")
    const headings = [...text.matchAll(/^## (\d+)\. .+$/gm)]
    const selected = ids.map(id => { const matches = headings.map((row, index) => ({ row, index })).filter(({ row }) => Number(row[1]) === id); if (matches.length !== 1) throw productMapError("MISSING_SOURCE", "Approved section is missing or ambiguous"); return matches[0] })
    const start = Math.min(...selected.map(({ row }) => row.index)), end = Math.max(...selected.map(({ index }) => headings[index + 1]?.index ?? text.length))
    const actual = text.slice(start, end)
    if (actual !== declared.exactText) throw productMapError("MISSING_SOURCE", "Current approved sections differ from the retained exact fragment")
    return actual
  }
  const lines = text.split(/(?<=\n)/), starts = lines.map((line, index) => ({ line, index })).filter(({ line }) => line.trim() === source.section || line.replace(/^#+\s*/, "").trim() === source.section)
  if (!starts.length && declared && text.includes(declared.exactText)) return declared.exactText // Explicit literal fragments do not claim JSON record identity.
  if (starts.length !== 1) throw productMapError("MISSING_SOURCE", "Source section is missing or ambiguous")
  const start = starts[0].index, level = lines[start].match(/^#+/)?.[0].length
  let end = start + 1
  while (end < lines.length && !(level && /^#+\s/.test(lines[end]) && lines[end].match(/^#+/)[0].length <= level)) end++
  const actual = lines.slice(start, end).join("")
  if (declared && !observeMarkdownChanges && actual !== declared.exactText) throw productMapError("MISSING_SOURCE", "Current source section differs from its declared exact fragment")
  return actual
}

// endregion EXACT SOURCE FRAGMENTS
