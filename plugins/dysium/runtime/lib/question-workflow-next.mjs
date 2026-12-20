import { openFollowups, questionConflictsWith, questionReadiness, questionWorkStatus, scopeRequest } from "./question-workflow.mjs"

// =============================================================================
// region FOCUSED NEXT ACTION
// =============================================================================

const phases = ["map-review", "analysis", "solution", "build", "review"]

function remainingScope(work, status, discovered) {
  const questions = work.graph?.questions ?? []
  const requirements = work.graph?.requirements ?? []
  const pending = status.pending ?? []
  const remaining = requirements.filter(row => row.disposition === "defer"
    || (row.disposition === "preserve" && !status.complete)
    || questions.some(question => question.requirements.includes(row.id)
      && work.answers[question.id]?.outcome !== "accept"))
  return {
    requirements: { total: requirements.length, remaining: remaining.length,
      remainingIds: remaining.map(row => row.id),
      byDisposition: Object.fromEntries(["implement", "preserve", "defer", "informational"]
        .map(disposition => [disposition, remaining.filter(row => row.disposition === disposition).length])) },
    questions: { total: work.graph ? questions.length + 1 : 0, pending: pending.length,
      ready: (status.ready ?? []).length,
      blocked: pending.filter(id => !(status.ready ?? []).includes(id)).length,
      rejected: (status.rejected ?? []).length,
      byPhase: Object.fromEntries(phases.map(phase => [phase, pending.filter(id =>
        id === "map-review" ? phase === "map-review" : questions.find(row => row.id === id)?.phase === phase).length])) },
    discovered: discovered.length, deferred: (status.deferred ?? []).length,
    unresolved: (status.unresolved ?? []).length
  }
}

function pendingBlockers(work, status) {
  return (status.pending ?? []).filter(id => !status.ready.includes(id)).map(questionId => {
    const question = work.graph.questions.find(row => row.id === questionId)
    const readiness = questionReadiness(work, questionId)
    return { questionId,
      inputs: (question?.inputs ?? []).filter(id => work.answers[id]?.outcome !== "accept"),
      unresolved: status.unresolved.filter(row => row.blocks.includes(questionId)).map(row => row.question),
      deferredRequirements: readiness.deferredRequirements, waitsOn: readiness.waitsOn, reason: readiness.reason }
  })
}

function questionResult(work, result, question) {
  return { ...result, type: "question", questionId: question.id, phase: question.phase,
    allowedFiles: [...question.allowedFiles],
    independentOf: question.phase === "map-review" ? work.graph.generatedBy.actor
      : question.phase === "review" ? work.answers[question.reviewOf]?.actor : null,
    reason: `Run ${question.id}; desyium question dispatch starts it alongside every other ready question that does not conflict with it.` }
}

function nextReadyQuestion(work, status, { skipMapReview = false } = {}) {
  const deferredIds = new Set(status.deferred.map(row => row.id))
  const ready = work.graph.questions.filter(row => status.ready.includes(row.id)
    && !row.requirements.some(id => deferredIds.has(id)))
  // Close a completed build before opening another mutation scope.
  const mapped = ["analysis", "solution", "review", "build"]
    .map(phase => ready.find(row => row.phase === phase)).find(Boolean)
  // The map review gated everything, so it ran again after every revision and
  // every revision came from an answer. Measured on this project: 13 reviews
  // at $61.22 against 6 analysis answers at $11.75, five times as much spent
  // reviewing the map as answering questions about the problem.
  //
  // Only a build or a review actually requires an accepted map review
  // (requireReady in question-workflow.mjs), because only they write or judge
  // a product. An analysis or solution reads the owners and returns a finding,
  // and if the map is wrong the finding says so. So the review is dispatched
  // when something needs it or when nothing else can run, not ahead of work
  // that does not depend on it.
  if (skipMapReview || !status.ready.includes("map-review")) return mapped
  if (!mapped) return { id: "map-review", phase: "map-review", allowedFiles: [] }
  return ["review", "build"].includes(mapped.phase) ? { id: "map-review", phase: "map-review", allowedFiles: [] } : mapped
}

/** Select one invocation without issuing packets, changing the map or accepting work. */
export function nextQuestionAction(work) {
  const status = questionWorkStatus(work)
  const discovered = Object.entries(work.answers ?? {}).flatMap(([questionId, answer]) =>
    openFollowups(work, answer).map(question => ({ questionId, question })))
  const result = { workId: work.id, revision: work.revision,
    scope: remainingScope(work, status, discovered), rejected: status.rejected ?? [], discovered,
    deferred: structuredClone(status.deferred ?? []), unresolved: structuredClone(status.unresolved ?? []),
    blocked: work.graph ? pendingBlockers(work, status) : [],
    limitation: status.limitation ?? "Exploration must generate the request map before a question can be dispatched." }
  if (!work.graph) {
    if (work.productIntake) return { ...result, type: "exploration",
      reason: "Explore the retained product brief and relevant project sources before selecting a focused question." }
    // A request explored one scope at a time is partly done before any map
    // exists. Name the scopes still owed and the merge that follows, so a
    // resumed session continues the exploration rather than restarting it.
    const scopes = scopeRequest(work.request)
    const explored = Object.keys(work.scopedGraphs ?? {})
    const owed = scopes.map((scope) => scope.id).filter((id) => !explored.includes(id))
    if (scopes.length > 1 && explored.length && owed.length) return { ...result, type: "exploration", exploreScope: owed[0], owedScopes: owed, exploredScopes: explored,
      reason: `Explore the ${owed[0]} scope next (${explored.length} of ${scopes.length} scopes explored); merge once every scope has a graph.` }
    if (scopes.length > 1 && explored.length && !owed.length) return { ...result, type: "merge", exploredScopes: explored, reason: "Every scope has a graph; merge them into one map with desyium question merge." }
    if (scopes.length > 1) return { ...result, type: "exploration", exploreScope: scopes[0].id, owedScopes: scopes.map((scope) => scope.id), exploredScopes: [],
      reason: `The request names ${scopes.length} systems; explore them one scope at a time, starting with ${scopes[0].id}.` }
    return { ...result, type: "exploration", reason: "Generate and import the full request map before selecting a focused question." }
  }
  // A finding holds what it touches (requireReady), so the rest of the map
  // keeps running and the findings are collected into ONE revision once
  // nothing they leave untouched is ready. Revising on every finding is how
  // 131 question works reached 320 revisions after their first map: 130
  // after a rejection and 142 after a follow-up, each one stopping the whole
  // project. A map review is not dispatched while a revision is owed, since
  // the revision would make it review a map that no longer exists.
  const revisionOwed = discovered.length || result.rejected.length
  if (revisionOwed) {
    const question = nextReadyQuestion(work, status, { skipMapReview: true })
    if (question) return { ...questionResult(work, result, question), revisionOwed: { discovered, rejected: result.rejected,
      reason: "Findings hold only what they touch; revise the map once, with every finding, when nothing they leave untouched is ready." } }
    return { ...result, type: "revise-map",
      reason: "Nothing the findings leave untouched is ready. Resolve every discovery and rejected answer in one deliberate map revision." }
  }
  if (status.complete) return { ...result, type: "complete", reason: "All mapped questions are accepted, with no discovered, deferred or unresolved scope." }
  const question = nextReadyQuestion(work, status)
  if (question) return questionResult(work, result, question)
  // The halt names which question reads which deferred requirement, so the
  // revision that settles them can be written without reading the source.
  const readers = result.blocked.filter(row => row.deferredRequirements.length)
    .map(row => `${row.questionId} reads ${row.deferredRequirements.join(", ")}`)
  return { ...result, type: "blocked", reason: result.deferred.length
    ? `Deferred requirements remain explicit (${readers.length ? readers.join("; ") : `${result.deferred.map(row => row.id).join(", ")}, read by no pending question`}); revise their disposition deliberately before declaring completion.`
    : "No pending question is ready. Resolve the named inputs or unresolved scope before dispatching; each blocked row gives its reason." }
}

/**
 * Every question that may start now, alongside the workers already running,
 * up to the worker cap. Selected greedily in the order that closes slices
 * first (review, build, then analysis and solution), skipping any that
 * conflicts with a running or already chosen question. `question next` names
 * one; this names all of them, which is what lets checks run beside the work
 * instead of in front of it.
 */
export function dispatchPlan(work, { running = [], cap = 4 } = {}) {
  const action = nextQuestionAction(work)
  if (!work.graph) return { action, dispatch: [], held: [], running: running.map(row => row.id), cap,
    reason: action.reason }
  const status = questionWorkStatus(work)
  const deferredIds = new Set((status.deferred ?? []).map(row => row.id))
  const revisionOwed = Boolean(action.revisionOwed) || action.type === "revise-map"
  const order = { review: 0, build: 1, analysis: 2, solution: 3, "map-review": 4 }
  const asRow = id => id === "map-review" ? { id: "map-review", phase: "map-review", requirements: [], inputs: [], allowedFiles: [] }
    : work.graph.questions.find(row => row.id === id) ?? { id, phase: "unknown", requirements: [], inputs: [], allowedFiles: [] }
  const busy = running.map(row => typeof row === "string" ? asRow(row) : { ...asRow(row.id), ...row })
  const busyIds = new Set(busy.map(row => row.id))
  const candidates = (status.ready ?? []).map(asRow)
    .filter(row => !busyIds.has(row.id))
    .filter(row => !(row.requirements ?? []).some(id => deferredIds.has(id)))
    .filter(row => !(revisionOwed && row.phase === "map-review"))
    // The map review runs when `question next` would run it, or when a build
    // or review is still owed; measured 2026-12-08, holding it otherwise left
    // 24 of 122 works with next naming the map review and nothing dispatched.
    .filter(row => row.phase !== "map-review" || action.questionId === "map-review"
      || work.graph.questions.some(q => ["build", "review"].includes(q.phase) && !work.answers[q.id]))
    .sort((a, b) => (order[a.phase] ?? 9) - (order[b.phase] ?? 9))
  const chosen = [], held = []
  for (const row of candidates) {
    const blocker = [...busy, ...chosen].find(other => questionConflictsWith(row, other))
    if (blocker) { held.push({ id: row.id, heldBy: blocker.id }); continue }
    if (busy.length + chosen.length >= cap) { held.push({ id: row.id, heldBy: `the worker cap of ${cap}` }); continue }
    chosen.push(row)
  }
  return { action: action.type, revisionOwed: revisionOwed ? (action.revisionOwed ?? { discovered: action.discovered, rejected: action.rejected }) : null,
    dispatch: chosen.map(row => ({ id: row.id, phase: row.phase })), held, running: busy.map(row => row.id), cap,
    reason: chosen.length ? `Start ${chosen.length} question(s) now; none conflicts with another or with the ${busy.length} running.`
      : action.type === "revise-map" && !busy.length ? action.reason
      : busy.length ? "Everything ready conflicts with a running worker or the cap; dispatch again when one finishes."
      : action.reason }
}

// endregion FOCUSED NEXT ACTION
