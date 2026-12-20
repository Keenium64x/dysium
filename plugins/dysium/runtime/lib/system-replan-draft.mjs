// Replanning an intake draft into the system builder.
//
// a0a0e65 replans a published map planned before the system builder: every
// active node says which system elements now carry it. A product whose intake
// drafted a candidate but never published it (a portfolio project, 2026-12-18:
// revision 9, 23 nodes, 107 decisions from 58 planning waves) had no route
// in: product blueprint fill started from an empty map, so the system would
// be planned beside the draft and nothing would prove the draft's planning
// was carried. The owner: "use new dysium but make sure no planning was in vain".
//
// The draft becomes the base of a replan, so fillSystem's own accounting
// applies: every draft node must be carried by named elements or retired with
// its reason, and the request's sentences land again on the system. What the
// draft held beyond its nodes is carried, never dropped:
//   requirements  anchored in the request are superseded by the sentences
//                 landing again (each names what carries it now)
//   decisions     stay in the map as they were (pending: the planner's
//                 choices, owed the user's one review, never the user's verdict);
//                 a retired node names its successors, so each decision it
//                 held still leads to the elements that carry it
//   constraints   carried, owned by the first successor of their old owner
//   sources       every planning record stays retained, classified whole as
//                 context: the decisions it records are the map's own
//   authority     the draft's planner authority is carried as the planner's,
//                 derived from the user's words, never as the user's own
import { fillSystem } from "./product-map-blueprint.mjs"
import { hashProductValue, productObjectRef, productSemanticPayload, validateProductMap } from "./product-map.mjs"

const list = (value) => Array.isArray(value) ? value : []

// The draft as the base a replan reads: revision 0 of a product whose nodes
// are the plan before the system builder.
export function draftReplanBase(draft, requestSourceId, { targets = null, targetId = null } = {}) {
  if (!draft?.nodes?.length) throw new Error("The draft holds no nodes to replan")
  if (draft.system) throw new Error("The draft is already a system blueprint: fill it directly")
  const request = list(draft.sources).find((row) => row.id === requestSourceId)
  if (!request?.exactText) throw new Error(`The draft does not retain the user's words as ${requestSourceId}: replan against the words it was planned from (--source-id)`)
  const base = structuredClone(draft)
  Object.assign(base, { revision: 0, baseRevision: null, change: null })
  delete base.blueprint
  const carried = new Set()
  // The draft's own nodes are the plan being replaced; the replan retires
  // each with its successors.
  for (const node of base.nodes) if (node.lifecycle === "active") { node.status = "accepted"; node.authorityIds.forEach((id) => carried.add(id)) }
  // An intake criterion that names something other than a declared target
  // (a portfolio project's named their own node) is proved at the plan's target,
  // or publication refuses the whole map over a retired node.
  let retargeted = 0
  if (targets && targetId) for (const node of base.nodes) for (const row of list(node.contract?.verification?.value)) if (!targets.includes(row.targetId)) { row.targetId = targetId; retargeted++ }
  // Requirements planned from the request are superseded as its sentences
  // land again; others follow their nodes to the successors.
  for (const row of base.requirements) if (row.acceptanceStatus === "draft") { row.acceptanceStatus = "accepted"; row.authorityIds.forEach((id) => carried.add(id)) }
  for (const row of list(base.globalConstraints)) { row.status = "accepted"; row.authorityIds.forEach((id) => carried.add(id)) }
  // The request is classified again, sentence by sentence, by the fill. An
  // item that is already one sentence of it is kept, so a sentence the draft
  // read as context stays context; any other reading of it (the whole request
  // as one item) is replaced by the sentences.
  const sentence = new RegExp(`^${requestSourceId.replace(/[^A-Za-z0-9._:-]+/g, "-").replace(/[.]/g, "\\.")}\\.s\\d+$`)
  const requestItems = new Set(base.sourceItems.filter((row) => row.anchor?.sourceId === requestSourceId && !sentence.test(row.id)).map((row) => row.id))
  base.sourceItems = base.sourceItems.filter((row) => !requestItems.has(row.id))
  base.sourceCoverage = base.sourceCoverage.filter((row) => !requestItems.has(row.sourceItemId))
  // Every other planning record is kept whole as context.
  for (const source of base.sources) {
    if (source.id === requestSourceId || typeof source.exactText !== "string" || !source.exactText.trim()) continue
    if (base.sourceItems.some((row) => row.anchor?.sourceId === source.id)) continue
    const id = `${source.id}.whole`, text = source.exactText
    base.sourceItems.push({ id, anchor: { kind: "span", sourceId: source.id, start: 0, end: text.length, hash: hashProductValue(text), excerptHash: hashProductValue(text) }, classification: "context",
      rationale: `Planning record ${source.id} of the intake draft, carried whole by the replan into the system builder: the decisions it records are the map's decision records` })
    base.sourceCoverage.push({ sourceItemId: id, requirementIds: [], disposition: "context", reason: "A planning record, not the user's words: carried whole as context" })
  }
  return { base, carriedAuthorityIds: [...carried], retargeted }
}

// Fill the system against the draft: the replan, then what the draft held
// beyond its nodes carried onto the system.
export function fillSystemFromDraft(draft, source, plan, options = {}) {
  const { base, carriedAuthorityIds, retargeted } = draftReplanBase(draft, source.id, { targets: options.targets ?? null, targetId: plan.targetId ?? null })
  const filled = fillSystem(base, source, plan, options)
  const candidate = filled.candidate
  const words = candidate.authorities.find((row) => row.role === "user-authorization" && row.kind === "explicit" && row.sourceIds.includes(source.id))
  if (!words) throw new Error("The replan did not retain the user's words as their own authority")
  // A constraint owned by a retired node is owned by its first successor.
  const successor = new Map(filled.replaced.map((row) => [row.nodeId, row.successorIds[0] ?? null]))
  for (const row of list(candidate.globalConstraints)) if (successor.has(row.ownerId)) {
    const next = successor.get(row.ownerId)
    if (!next) throw new Error(`Constraint ${row.id} was owned by ${row.ownerId}, which the replan retires without a successor node: carry that node by a doctype, unit or page`)
    row.ownerId = next
  }
  // The draft's planner authority is the planner's: derived from the user's
  // words and accepting this revision, never the user's verdict.
  for (const id of carriedAuthorityIds) {
    const row = candidate.authorities.find((entry) => entry.id === id)
    if (!row || row.role === "user-authorization") continue
    Object.assign(row, { kind: "derived", status: "accepted", role: "derived-decision", derivedFromAuthorityIds: [words.id],
      because: `${row.because ? `${row.because} ` : ""}Carried by the replan into the system builder: the planner's decisions, owed the user's one review, not the user's verdict.` })
  }
  // Owners moved, so the revision the fill's own authorities accepted is
  // stamped again: every authority accepting this map accepts it as carried.
  const ref = productObjectRef(candidate, "map", candidate.id)
  for (const row of candidate.authorities) row.acceptedObjects = row.acceptedObjects.map((entry) => entry.kind === "map" && entry.id === candidate.id ? ref : entry)
  for (const id of carriedAuthorityIds) { const row = candidate.authorities.find((entry) => entry.id === id); if (row && row.role !== "user-authorization") row.acceptedObjects = [ref] }
  if (hashProductValue(productSemanticPayload(candidate)) !== ref.semanticHash) throw new Error("Carrying the draft's authority changed the map's meaning")
  filled.issues = validateProductMap(candidate, { forPublication: true })
  filled.carried = { authorities: carriedAuthorityIds, decisions: list(candidate.decisions).filter((row) => row.status === "pending").length,
    constraints: list(candidate.globalConstraints).length, sources: list(candidate.sources).length, retargetedCriteria: retargeted }
  return filled
}
