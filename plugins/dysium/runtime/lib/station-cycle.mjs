// =============================================================================
// region STATION CYCLE
// =============================================================================

// A station was one atomic close: intent in, evidence out, and everything
// between them invisible. So the planning, the building and the judging all
// happened in one pass, in one head, and the pass that built something was the
// same pass that decided it was good. Nothing separated deciding how to do the
// work from doing it, and nothing separated doing it from judging it, which is
// the arrangement that produces work nobody argued with.
//
// A station now runs four phases, and each one answers to the one before it:
//
//   plan      state the approach, what it will touch, what it will not, how it
//             will be checked, and what would make it the wrong approach
//   evaluate  argue against that plan before any of it is built, because a
//             plan reviewed after implementation is a plan being defended
//   build     do the work, against the plan's declared scope
//   review    judge the result against the plan's own checks, adversarially,
//             and say what was tried that did not break it
//
// The phases are separate records rather than one, so a later reader can see
// which part was thin. They are written to be answerable by different readers:
// the evaluate phase names findings against the plan, the review phase names
// what it attempted. A phase that records agreement without saying what it
// examined is the rubber stamp this exists to prevent.

const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()

// Matched to the evidence floor elsewhere in the system, so a phase cannot be
// closed on a keystroke while a station cannot.
const MINIMUM_PROSE = 24
const MINIMUM_ARGUMENT = 40

// Filler that clears a length floor while saying nothing, and the thin-
// vocabulary test from lib/selection.mjs. A length floor measures typing.
const EMPTY_PROSE = /^(?:\W|\b(?:it|is|was|were|the|a|an|and|or|but|not|as|so|good|bad|fine|ok|okay|yes|no|sure|done|right|correct|verified|checked|complete|looks|seems|all|every|this|that|thing|much|very|really|quite|more|less|same|for|of|to|in|on|with|here|there|x+)\b)+$/i
const contentWords = (value) => new Set(`${value ?? ""}`.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [])
const saysSomething = (value, minimum) => {
  const text = compactWhitespace(value)
  if (text.length < minimum) return false
  if (EMPTY_PROSE.test(text)) return false
  return contentWords(text).size >= Math.max(4, Math.floor(text.length / 14))
}

// What a plan is answerable for. `touches` and `excludes` are the scope: the
// first is what this station may change, the second is what it must leave
// alone. Both are stated before the work, because a scope written afterwards
// describes whatever happened.
export const buildStationPlan = ({ approach, touches = [], excludes = [], checks = [], wrongIf, declaredInputs = {} } = {}) => ({
  approach: compactWhitespace(approach),
  // The inputs a needs-input rejection condition waits for, keyed by that
  // condition's id. Declared on the plan, before the work, because an input
  // supplied at close time was chosen to match the result.
  declaredInputs: Object.fromEntries(Object.entries(declaredInputs ?? {}).map(([id, value]) => [compactWhitespace(id), compactWhitespace(value)])),
  touches: touches.map(compactWhitespace).filter(Boolean),
  excludes: excludes.map(compactWhitespace).filter(Boolean),
  // How this plan will be shown to have worked, written before it is carried
  // out so the check cannot be chosen to match the result.
  checks: checks.map(compactWhitespace).filter(Boolean),
  // The condition under which this is the wrong approach. A plan that cannot
  // name one has not been compared against anything.
  wrongIf: compactWhitespace(wrongIf),
  recordedAt: new Date().toISOString(),
})

export const validateStationPlan = (plan) => {
  const errors = []
  if (!saysSomething(plan?.approach, MINIMUM_ARGUMENT)) errors.push("plan: approach must state how this station will actually be carried out here")
  if (!plan?.touches?.length) errors.push('plan: touches must name what this station will change, so the work can be held to it. Separate several with ";".')
  if (!plan?.checks?.length) errors.push("plan: checks must name how this plan will be shown to have worked, stated before it is carried out")
  for (const check of plan?.checks ?? []) {
    if (!saysSomething(check, MINIMUM_PROSE)) errors.push(`plan: check "${check.slice(0, 30)}" must be something a later reader can actually run or look at`)
  }
  // The field that makes a plan a choice rather than an announcement.
  if (!saysSomething(plan?.wrongIf, MINIMUM_ARGUMENT)) {
    errors.push("plan: wrongIf must name the condition under which this approach is the wrong one. A plan with no such condition was not chosen, it was assumed.")
  }
  for (const [id, value] of Object.entries(plan?.declaredInputs ?? {})) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) errors.push(`plan: declaredInputs key "${id}" is not a condition id; key each declared input by the kebab-case id of the needs-input condition it answers`)
    if (!value) errors.push(`plan: declaredInputs.${id} declares nothing`)
  }
  const overlap = (plan?.touches ?? []).filter((item) => (plan?.excludes ?? []).includes(item))
  if (overlap.length) errors.push(`plan: ${overlap.join(", ")} is named as both touched and excluded`)
  return errors
}

// The adversarial pass over the plan, before anything is built. It is written
// to be answerable by a reader who did not write the plan: it must say what it
// examined, and a verdict of sound must say what was tried against it.
export const buildPlanEvaluation = ({ examined, findings = [], verdict, verdictBecause } = {}) => ({
  examined: compactWhitespace(examined),
  findings: findings.map(compactWhitespace).filter(Boolean),
  verdict: compactWhitespace(verdict),
  verdictBecause: compactWhitespace(verdictBecause),
  recordedAt: new Date().toISOString(),
})

const EVALUATION_VERDICTS = new Set(["sound", "revise"])

export const validatePlanEvaluation = (evaluation) => {
  const errors = []
  if (!EVALUATION_VERDICTS.has(evaluation?.verdict)) errors.push("evaluation: verdict must be sound or revise")
  if (!saysSomething(evaluation?.examined, MINIMUM_ARGUMENT)) {
    errors.push("evaluation: examined must say what was actually argued against in this plan. A review that does not say what it looked at cannot be told from one that looked at nothing.")
  }
  if (evaluation?.verdict === "revise" && !evaluation?.findings?.length) {
    errors.push("evaluation: a verdict of revise requires at least one finding naming what must change")
  }
  // A plan passed without an attempt on it is a plan nobody read. This is the
  // check that stops the evaluate phase becoming a rubber stamp.
  if (evaluation?.verdict === "sound" && !saysSomething(evaluation?.verdictBecause, MINIMUM_ARGUMENT)) {
    errors.push("evaluation: a verdict of sound requires --because naming what was tried against the plan that did not break it. Agreement with no attempt behind it is not a review.")
  }
  for (const finding of evaluation?.findings ?? []) {
    if (!saysSomething(finding, MINIMUM_PROSE)) errors.push(`evaluation: finding "${finding.slice(0, 30)}" must name something specific about this plan`)
  }
  return errors
}

// The pass over what was built, against the plan's own checks. Separate from
// the evidence a station already records, because evidence says what was done
// and this says whether it holds.
// A review says who judged, not only what was judged. The authored-contract
// station of this project's own ledger carries a three-check review with no
// actor at all, and the CLI accepted a single --check until commit 6d6912f, so
// that record cannot have come from the command: something wrote it another
// way and nothing on the record says what. A reviewer whose identity is
// unrecorded cannot be held against the rule that a builder may not review
// its own work.
export const buildBuildReview = ({ attempted, againstChecks = [], findings = [], verdict, verdictBecause, actor = null, recordedBy = null } = {}) => ({
  attempted: compactWhitespace(attempted),
  // Each of the plan's checks, answered. A review that skips one is a review
  // that chose which of its own criteria to apply.
  againstChecks: againstChecks.map((entry) => ({ check: compactWhitespace(entry?.check), result: compactWhitespace(entry?.result) })).filter((entry) => entry.check),
  findings: findings.map(compactWhitespace).filter(Boolean),
  verdict: compactWhitespace(verdict),
  verdictBecause: compactWhitespace(verdictBecause),
  ...(actor ? { actor: compactWhitespace(actor) } : {}),
  // How the record got here: the CLI path, or something else. An unrecorded
  // provenance is itself the finding.
  recordedBy: compactWhitespace(recordedBy) || "unrecorded",
  recordedAt: new Date().toISOString(),
})

const REVIEW_VERDICTS = new Set(["holds", "rework"])

export const validateBuildReview = (review, plan) => {
  const errors = []
  if (!REVIEW_VERDICTS.has(review?.verdict)) errors.push("review: verdict must be holds or rework")
  if (!saysSomething(review?.attempted, MINIMUM_ARGUMENT)) {
    errors.push("review: attempted must say what was actually tried against the built result, not that it was looked at")
  }
  // Every check the plan declared has to be answered, by name. This is what
  // stops a plan declaring three checks and a review running the easy one.
  const answered = new Set((review?.againstChecks ?? []).map((entry) => entry.check))
  for (const check of plan?.checks ?? []) {
    if (!answered.has(check)) errors.push(`review: the plan's check "${check.slice(0, 40)}" was not answered`)
  }
  for (const entry of review?.againstChecks ?? []) {
    if (!saysSomething(entry.result, MINIMUM_PROSE)) errors.push(`review: the result for "${entry.check.slice(0, 30)}" must say what was observed, not that it passed`)
  }
  if (review?.verdict === "rework" && !review?.findings?.length) {
    errors.push("review: a verdict of rework requires at least one finding naming what must change")
  }
  if (review?.verdict === "holds" && !saysSomething(review?.verdictBecause, MINIMUM_ARGUMENT)) {
    errors.push("review: a verdict of holds requires --because naming what was tried against the result that did not break it")
  }
  return errors
}

// =============================================================================
// region SCOPE
// =============================================================================

// Scope went both ways and neither was visible. Work that reached past the
// plan was never recorded as having done so, and work the plan promised and
// never did was never recorded as missing — a station closed on three of the
// five things it said it would touch and reported the same as one that did all
// five. Creep and shortfall are the same defect seen from two sides: the plan
// and the result came apart, and nothing said so.
//
// An extension is the deliberate version of creep. Something the work turns out
// to need that the plan did not name is either taken now, with a reason, or
// deferred with the same reason, and either way it is on the record rather than
// discovered later in a diff.

export const buildScopeExtension = ({ item, because, disposition } = {}) => ({
  item: compactWhitespace(item),
  because: compactWhitespace(because),
  // taken: brought into this station's scope now. deferred: recorded as owed,
  // and reported until something picks it up.
  disposition: compactWhitespace(disposition),
  recordedAt: new Date().toISOString(),
})

const DISPOSITIONS = new Set(["taken", "deferred"])

export const validateScopeExtension = (extension) => {
  const errors = []
  if (!compactWhitespace(extension?.item)) errors.push("extension: item must name what the plan did not cover")
  if (!DISPOSITIONS.has(extension?.disposition)) errors.push("extension: disposition must be taken (brought into this station now) or deferred (recorded as owed)")
  if (!saysSomething(extension?.because, MINIMUM_ARGUMENT)) {
    errors.push("extension: because must say why the work needs this and why it belongs here rather than somewhere else")
  }
  return errors
}

// What the station actually touched, against what its plan said it would. Both
// directions are reported: anything reached that was not planned and not
// extended, and anything planned that was never reached.
export const inspectScope = (station) => {
  const plan = station?.plan ?? null
  if (!plan) return { planned: [], reached: [], unplanned: [], unreached: [], excludedButTouched: [], extensions: [], clean: true }

  const extensions = station.extensions ?? []
  const taken = new Set(extensions.filter((entry) => entry.disposition === "taken").map((entry) => entry.item))
  // A deferral is how a planned item stops being owed by this station without
  // being lost: it is recorded with its reason and reported as outstanding
  // until something picks it up. Without this the only ways to close were to
  // do the work or to quietly rewrite the plan.
  const deferred = new Set(extensions.filter((entry) => entry.disposition === "deferred").map((entry) => entry.item))
  const planned = (plan.touches ?? []).filter((item) => !deferred.has(item))
  // What the station says it touched: the artifacts it named, plus the items
  // it broke itself into. Both are already recorded for other reasons.
  const reached = [...new Set([
    ...(station.artifacts ?? []).map((entry) => entry.path),
    ...(station.items ?? []).filter((item) => item.status === "complete").map((item) => item.id),
  ])]

  const covers = (declared, actual) => actual === declared || actual.startsWith(`${declared}/`) || actual.endsWith(declared)
  const unplanned = reached.filter((actual) => !planned.some((declared) => covers(declared, actual)) && !taken.has(actual))
  const unreached = planned.filter((declared) => !reached.some((actual) => covers(declared, actual)))
  const excludedButTouched = (plan.excludes ?? []).filter((excluded) => reached.some((actual) => covers(excluded, actual)))

  return {
    planned,
    deferred: [...deferred],
    reached,
    unplanned,
    unreached,
    excludedButTouched,
    extensions,
    clean: !unplanned.length && !unreached.length && !excludedButTouched.length,
  }
}

export const describeScopeDrift = (station) => {
  const scope = inspectScope(station)
  if (scope.clean) return []
  const lines = []
  if (scope.excludedButTouched.length) {
    lines.push(`touched what the plan excluded: ${scope.excludedButTouched.join(", ")}. The plan said this station would leave these alone.`)
  }
  if (scope.unplanned.length) {
    lines.push(`reached past the plan into ${scope.unplanned.join(", ")}. Record each with desyium plan extend --item <id> --because "..." --taken, or leave it out of this station.`)
  }
  // The direction nobody reports. A station that did three of the five things
  // it promised reads identically to one that did all five.
  if (scope.unreached.length) {
    lines.push(`never reached ${scope.unreached.join(", ")}, which the plan said it would change. Either do it, or defer it with desyium plan extend --item <id> --because "..." --deferred so it stays owed.`)
  }
  return lines
}

export const summarizeCycle = (station) => {
  const scope = inspectScope(station)
  return {
    station: station?.id,
    plan: station?.plan ? { approach: station.plan.approach, touches: station.plan.touches.length, checks: station.plan.checks.length } : null,
    evaluation: station?.evaluation ? { verdict: station.evaluation.verdict, findings: station.evaluation.findings.length } : null,
    review: station?.review ? { verdict: station.review.verdict, findings: station.review.findings.length } : null,
    // How many times the plan was argued down and rebuilt. A station that took
    // three passes is not the same as one that took one, and only this says so.
    revisions: (station?.planRevisions ?? []).length,
    scope: { planned: scope.planned.length, unplanned: scope.unplanned, unreached: scope.unreached, deferred: scope.deferred ?? [], extensions: scope.extensions.length },
  }
}

// endregion SCOPE
// endregion STATION CYCLE
