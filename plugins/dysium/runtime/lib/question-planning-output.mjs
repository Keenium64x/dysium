import { readFileSync } from "node:fs"
import { applyConceptualChange, assertProductRecord, hashProductValue, validateProductMap, validateSourceAnchor } from "./product-map.mjs"

const definitions = JSON.parse(readFileSync(new URL("../schema/product-map.schema.json", import.meta.url), "utf8")).$defs
const ref = type => ({ $ref: "#/$defs/" + type })
const rows = type => ({ type: "array", minItems: 1, items: ref(type) })
const sourceBundle = {
  requirements: rows("RequirementRecord"), sources: rows("SourceRecord"),
  sourceItems: rows("SourceItem"), sourceCoverage: rows("OriginalSourceCoverage")
}
const kinds = {
  "product-map": { map: ref("ProductMapRevision") },
  "feature-contract": { features: rows("FeatureContract"), ...sourceBundle },
  requirements: sourceBundle,
  "conceptual-change": { change: ref("ChangeRecord") }
}
const idPattern = "^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$"
const hashPattern = "^[a-f0-9]{64}$"
const id = { type: "string", pattern: idPattern }
const object = properties => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false })
export const planningDeclarationSchema = object({
  kind: { enum: Object.keys(kinds) }, projectId: id, baseRevision: { type: "integer", minimum: 0 },
  nodeIds: { type: "array", minItems: 1, uniqueItems: true, items: id },
  sourceHashes: { type: "object", minProperties: 1, additionalProperties: { type: "string", pattern: hashPattern } }
})
const check = (ok, message) => { if (!ok) throw new Error("Invalid planning output: " + message) }
const keysMatch = (value, properties) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === Object.keys(properties).length && Object.keys(properties).every(key => Object.hasOwn(value, key))
const validId = value => typeof value === "string" && new RegExp(idPattern).test(value)

export function validatePlanningDeclaration(declaration, phase) {
  if (declaration === undefined) return
  check(["analysis", "solution"].includes(phase), "only analysis and solution questions can declare planning records")
  check(keysMatch(declaration, planningDeclarationSchema.properties) && Object.hasOwn(kinds, declaration.kind), "declare a supported record kind and scope")
  const { projectId, baseRevision, nodeIds, sourceHashes } = declaration
  check(validId(projectId) && Number.isSafeInteger(baseRevision) && baseRevision >= 0, "declare the project and base revision")
  check(Array.isArray(nodeIds) && nodeIds.length && nodeIds.every(validId) && new Set(nodeIds).size === nodeIds.length, "declare unique target node IDs")
  check(sourceHashes && typeof sourceHashes === "object" && !Array.isArray(sourceHashes) && Object.keys(sourceHashes).length &&
    Object.entries(sourceHashes).every(([key, hash]) => validId(key) && typeof hash === "string" && new RegExp(hashPattern).test(hash)), "declare retained source IDs and hashes")
}

// A product map can outgrow one structured answer: a portfolio project's map
// reached about 300,000 characters, and candidate revision 5 (invocation
// 14a30f18, 2026-12-09) hit the single-call output limit three times and came
// back as a reject carrying its changes in prose. So a product-map answer may
// instead name an earlier accepted answer to the same question as its base and
// list whole-record changes against that answer's map. The runtime resolves it
// to the full map before any validation, so the recorded answer, the draft and
// the review all see an ordinary map, and every map check still applies.
// Changes are whole records keyed by id (sourceCoverage by sourceItemId); a
// field inside a record is never patched.
const MAP_COLLECTIONS = {
  nodes: ["FeatureContract", "id"], edges: ["Relationship", "id"], sources: ["SourceRecord", "id"],
  sourceItems: ["SourceItem", "id"], sourceCoverage: ["OriginalSourceCoverage", "sourceItemId"],
  requirements: ["RequirementRecord", "id"], authorities: ["AuthorityRecord", "id"],
  decisions: ["DecisionRecord", "id"], globalConstraints: ["ConstraintRecord", "id"]
}
const mapChangesSchema = () => object({
  base: object({ invocation: id }),
  upsert: object(Object.fromEntries(Object.entries(MAP_COLLECTIONS).map(([key, [type]]) => [key, { type: "array", items: ref(type) }]))),
  remove: object(Object.fromEntries(Object.keys(MAP_COLLECTIONS).map(key => [key, { type: "array", uniqueItems: true, items: id }]))),
  purpose: { anyOf: [{ type: "string", minLength: 1 }, { type: "null" }] },
  change: ref("ChangeRecord")
})

// readBase(invocation) returns the base answer's planning output, already
// checked by the caller to be an accepted answer to the same question. A base
// that is itself a change list is resolved in turn.
export function resolvePlanningChanges(output, readBase, depth = 0) {
  if (output?.kind !== "product-map" || !output.changes) return output
  check(depth < 20, "map change list chains through too many bases")
  const { base, upsert = {}, remove = {}, purpose = null, change } = output.changes
  check(validId(base?.invocation), "map change list must name its base invocation")
  const prior = resolvePlanningChanges(readBase(base.invocation), readBase, depth + 1)
  check(prior?.kind === "product-map" && prior.map && typeof prior.map === "object", "map change list base is not a recorded product-map answer")
  check(change && typeof change === "object", "map change list must carry the new change record")
  const next = { ...prior.map }
  for (const [key, [, field]] of Object.entries(MAP_COLLECTIONS)) {
    const removed = remove[key] ?? [], added = (upsert[key] ?? []).map(row => row?.[field])
    check(Array.isArray(remove[key] ?? []) && Array.isArray(upsert[key] ?? []), `map change list ${key} must be lists`)
    check(new Set(added).size === added.length, `map change list upserts a ${key} record twice`)
    check(!added.some(value => removed.includes(value)), `map change list both upserts and removes the same ${key} record`)
    let rows = Array.isArray(prior.map[key]) ? [...prior.map[key]] : []
    for (const gone of removed) {
      check(rows.some(row => row?.[field] === gone), `map change list removes ${key} ${gone}, which its base does not hold`)
      rows = rows.filter(row => row?.[field] !== gone)
    }
    for (const row of upsert[key] ?? []) {
      const at = rows.findIndex(existing => existing?.[field] === row?.[field])
      if (at < 0) rows.push(row); else rows[at] = row
    }
    next[key] = rows
  }
  if (purpose !== null) next.purpose = purpose
  next.change = change
  return { kind: "product-map", map: next }
}

export function withPlanningAnswerSchema(base, declaration) {
  if (!declaration) return base
  const record = object({ kind: { enum: [declaration.kind] }, ...kinds[declaration.kind] })
  const forms = declaration.kind === "product-map" ? [record, object({ kind: { enum: ["product-map"] }, changes: mapChangesSchema() })] : [record]
  const defs = {}
  const visit = value => {
    if (!value || typeof value !== "object") return
    if (value.$ref) {
      const name = value.$ref.split("/").at(-1)
      if (!Object.hasOwn(defs, name)) {
        defs[name] = definitions[name]
        visit(defs[name])
      }
    }
    Object.values(value).forEach(visit)
  }
  forms.forEach(visit)
  return { ...base, $defs: defs, required: [...base.required, "planningOutput"],
    properties: { ...base.properties, planningOutput: { anyOf: [...forms, { type: "null" }] } } }
}

function validateBundle(bundle, scope) {
  const { sources, sourceItems, sourceCoverage, requirements } = bundle
  const checkUnique = (rows, key) => check(new Set(rows.map(row => row[key])).size === rows.length, "duplicate planning records")
  checkUnique(sources, "id")
  checkUnique(sourceItems, "id")
  checkUnique(sourceCoverage, "sourceItemId")
  checkUnique(requirements, "id")
  check(sources.length === Object.keys(scope.sourceHashes).length &&
    sources.every(row => Object.hasOwn(scope.sourceHashes, row.id) && scope.sourceHashes[row.id] === row.hash), "retained source IDs or hashes differ from the question")
  check(sources.every(row => row.exactText === null || hashProductValue(row.exactText) === row.hash), "retained source text differs from its hash")
  const items = new Set(sourceItems.map(row => row.id))
  const reqs = new Set(requirements.map(row => row.id))
  check(sourceItems.length === sourceCoverage.length &&
    sourceCoverage.every(row => items.has(row.sourceItemId) && row.requirementIds.every(id => reqs.has(id))), "source coverage must join local source items to local requirements")
  for (const item of sourceItems) check(!validateSourceAnchor(bundle, item.anchor).length, "invalid source item anchor")
  for (const row of requirements) {
    check(row.anchors.every(anchor => !validateSourceAnchor(bundle, anchor).length), "invalid requirement anchor")
    check(row.coverage.every(link => scope.nodeIds.includes(link.nodeId)), "requirement targets a node outside the question")
  }
}

// A question declares the exact retained sources it hands the worker, by id and
// hash, and those records are immutable in the product-map store. Asking the
// worker to echo each 64-digit hash back only adds a transcription channel: on
// a portfolio project (2026-12-08) a complete product map, invocation 6a62b780,
// was refused for one transposed digit in 55 hashes. So a source whose id the
// question declared takes the declared hash when the answer is recorded. An id
// the question did not declare is left as written, so validateBundle still
// refuses an extra or missing source, and a non-null exactText is still
// checked against the bound hash.
//
// Anchors are validated against a source's exact text, so the text has to be
// store-owned here too, not only at draft: invocation 248a3738 (revision 49)
// listed every source with exactText null, as told, and was refused for an
// invalid anchor. `retained` maps a declared id to its retained record; its
// exact text is taken only when the record's hash is the declared one.
export function bindDeclaredSources(declaration, output, retained = {}) {
  if (!declaration?.sourceHashes || !output || typeof output !== "object") return output
  const fill = row => {
    const hash = declaration.sourceHashes[row.id], record = retained?.[row.id]
    return record?.hash === hash && typeof record.exactText === "string" ? { ...row, hash, exactText: record.exactText } : { ...row, hash }
  }
  const bind = rows => Array.isArray(rows) ? rows.map(row => row && typeof row === "object" && Object.hasOwn(declaration.sourceHashes, row.id)
    ? fill(row) : row) : rows
  const next = { ...output }
  if (Array.isArray(next.map?.sources)) next.map = { ...next.map, sources: bind(next.map.sources) }
  if (Array.isArray(next.sources)) next.sources = bind(next.sources)
  if (Array.isArray(next.change?.sources)) next.change = { ...next.change, sources: bind(next.change.sources) }
  return next
}

export function validatePlanningAnswer(declaration, answer, map) {
  if (!declaration || answer.outcome !== "accept") {
    check(answer.planningOutput == null, "only an accepted question with a declared output may return planning records")
    return
  }
  const output = answer.planningOutput
  const { kind, projectId, baseRevision, nodeIds, sourceHashes } = declaration
  check(keysMatch(output, { kind: {}, ...kinds[kind] }) && output.kind === kind, "answer must supply the declared record kind")
  if (map) {
    check(map.projectId === projectId && map.revision === baseRevision, "question is based on another project or revision")
    check(Object.entries(sourceHashes).every(([id, hash]) => map.sources.every(row => row.id !== id || row.hash === hash)), "retained source changed")
  }
  for (const [key, schema] of Object.entries(kinds[kind])) {
    const value = output[key]
    const type = (schema.items ?? schema).$ref.split("/").at(-1)
    if (schema.type === "array") check(Array.isArray(value) && value.length, key + " needs at least one record")
    for (const row of schema.type === "array" ? value : [value]) assertProductRecord(row, type)
  }
  const inScope = ids => ids.every(id => nodeIds.includes(id))
  if (kind === "product-map") {
    const plan = output.map
    check(plan.projectId === projectId && (plan.baseRevision ?? 0) === baseRevision && plan.revision === baseRevision + 1, "map project or revision differs from the question")
    check(inScope(plan.nodes.map(row => row.id)), "map includes nodes outside the question")
    check(!validateProductMap(plan).length, "map violates the product-map contract")
    validateBundle(plan, declaration)
  } else if (kind === "conceptual-change") {
    const change = output.change
    check(change.baseRevision === baseRevision && change.operations.length, "change needs the declared base revision and at least one operation")
    check(Object.keys(sourceHashes).length === new Set(change.sourceIds).size &&
      change.sourceIds.every(id => Object.hasOwn(sourceHashes, id)), "change source IDs differ from the question")
    if (change.sources) check(change.sources.every(row => Object.hasOwn(sourceHashes, row.id) && sourceHashes[row.id] === row.hash &&
      (row.exactText === null || hashProductValue(row.exactText) === row.hash)), "change includes undeclared or changed source")
    const touched = change.operations.flatMap(op => [
      op.node?.id, op.node?.parentId, op.nodeId, op.parentId, op.successor?.id, op.successor?.parentId,
      ...(op.nodeIds ?? []), ...(op.successors ?? []).flatMap(row => [row.id, row.parentId]), ...(op.successorIds ?? [])
    ].filter(Boolean))
    check(inScope([...touched, ...(change.requirements ?? []).flatMap(row => row.coverage.map(link => link.nodeId)), ...(change.edges ?? []).flatMap(row => [row.from, row.to])]), "change targets nodes outside the question")
    if (map) {
      const proposed = applyConceptualChange(map, change)
      const prior = new Map(map.nodes.map(node => [node.id, hashProductValue(node)]))
      check(inScope(proposed.nodes.filter(node => prior.get(node.id) !== hashProductValue(node)).map(node => node.id)), "change modifies a node outside the question")
    }
  } else {
    if (kind === "feature-contract") check(inScope(output.features.map(row => row.id)), "feature is outside the question")
    validateBundle(output, declaration)
  }
}
