import { readdir } from "node:fs/promises"
import { assertQuestionStationComplete } from "./question-workflow-bridge.mjs"
import { resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { validateOwnerSearch } from "./owners.mjs"
import { resolveInside } from "./paths.mjs"
import { DECIDING_ARTIFACTS, MINIMUM_CANDIDATES, validateSelection } from "./selection.mjs"
import { buildBuildReview, buildPlanEvaluation, buildScopeExtension, buildStationPlan, describeScopeDrift, summarizeCycle, validateBuildReview, validatePlanEvaluation, validateScopeExtension, validateStationPlan } from "./station-cycle.mjs"

// =============================================================================
// region WORK PLAN STATION SEQUENCING
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const gates = new Set(["none", "user-inspection"])
const planStatuses = new Set(["ready", "candidate", "planned"])
const planScopes = new Set(["product", "bounded"])

// A runner-up scoring within this fraction of the winner is a genuine second
// reading of the request, not a weaker guess.
const AMBIGUITY_RATIO = 0.5

const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()

export const workPlanLedgerPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/work/${id}.json`)

// Signals match on word boundaries, not substrings. A substring match on a word
// as common as "feel" sent "make it faster, it feels sluggish" through a
// six-station brand correction, which is worse than not matching at all.
//
// A multi-word signal tolerates up to two words between its own, because people
// name the thing they mean. "Add a testimonials block" did not match the signal
// "add a block" and fell through to a single-station correction, which is the
// reported failure: the request that most obviously needs a block plan got none.
// The gap is capped at two so the words still have to belong to one phrase
// rather than to opposite ends of a sentence.
const SIGNAL_GAP = String.raw`(?:\s+[a-z0-9-]+){0,2}\s+`
// A multi-word signal also matches its own plural, because it names a thing and
// things pluralize: "screen readers cannot use the nav" is the plainest
// accessibility request there is, and it missed "screen reader" on one trailing
// letter. A single-word signal stays exact. Allowing a plural there made "feel"
// match "it feels sluggish" again, which is the misroute the word-boundary rule
// above exists to prevent.
const signalPattern = (signal) => {
  const normalized = signal.toLowerCase()
  const body = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, SIGNAL_GAP)
  const plural = /\s/.test(normalized.trim()) ? "s?" : ""
  // A single word the speaker uses about themselves is how they talk, not what
  // they ask about. "I feel another problem with dysium currently is..." routed
  // to theme-correction on "feel" (measured 2026-12-08, the fresh-start route
  // of the parallel-checks request). "The spacing does not feel right" still
  // matches.
  const speaker = /\s/.test(normalized.trim()) ? "" : "(?<!\\b(?:i|we|i still|we still|i really|we really) )"
  return new RegExp(`${speaker}(?<![a-z0-9])${body}${plural}(?![a-z0-9])`)
}

export const matchesSignal = (text, signal) => signalPattern(signal).test(text)

// A request matches a plan on its own words, the classified artifact family, or
// the classified verb. Signals are weighted highest because the user's own
// phrasing is the only evidence of intent that cannot be inferred wrongly.
export const scorePlanMatch = (plan, { request = "", family = null, verb = null } = {}) => {
  const text = compactWhitespace(request).toLowerCase()
  const trigger = plan.trigger ?? {}
  const matchedSignals = (trigger.signals ?? []).filter((signal) => matchesSignal(text, signal))
  const familyMatch = family ? (trigger.families ?? []).includes(family) : false
  const verbMatch = verb ? (trigger.verbs ?? []).includes(verb) : false
  const score = matchedSignals.length * 3 + (familyMatch ? 2 : 0) + (verbMatch ? 1 : 0)
  return { planId: plan.id, score, matchedSignals, familyMatch, verbMatch }
}

// A plan opens only when the request's own words match its signals. Family and
// verb rank the plans that already matched; they never admit one on their own,
// because every page-route update matches several plans' families and would
// otherwise send a one-line correction through a multi-station rebuild.
// On a project whose system is planned with the system builder, its pages are
// the tree's pages: adding, moving or taking out a page or a part of one is a
// change to the tree (system-change), never a page rebuild beside it.
const TREE_SHAPED_PLANS = new Set(["structure-rebuild", "new-page", "new-block"])

export const selectWorkPlan = (catalogue, { request = "", family = null, verb = null, systemPlanned = false } = {}) => {
  const ready = (catalogue.workPlans ?? []).filter((plan) => plan.status === "ready")
  let scored = ready.map((plan) => ({ plan, ...scorePlanMatch(plan, { request, family, verb }) }))
    .filter((entry) => entry.matchedSignals.length > 0)
    .sort((left, right) => right.score - left.score || left.planId.localeCompare(right.planId))
  // "Add a page for events" names no word of system-change, so on a planned
  // project it opened the page plan beside the tree. The tree still owns it.
  const change = ready.find((plan) => plan.id === "system-change")
  if (systemPlanned && change && TREE_SHAPED_PLANS.has(scored[0]?.planId) && !scored.some((entry) => entry.planId === "system-change")) {
    scored.push({ ...scored[0], plan: change, planId: "system-change" })
  }
  if (systemPlanned && scored.some((entry) => entry.planId === "system-change")) {
    scored = scored.filter((entry) => !TREE_SHAPED_PLANS.has(entry.planId))
    scored.sort((left, right) => (right.planId === "system-change") - (left.planId === "system-change") || right.score - left.score)
  }
  // "Add a supplier to each item" names no signal at all, and on a planned
  // project there is only one place it can go: the tree.
  if (systemPlanned && change && !scored.length && complaintCount(request) === 0 && /\b(?:add|remove|take out|change|rename|move|show|hide|let|allow|give|split|merge|also|instead|need|want)\b/i.test(request)) {
    scored.push({ plan: change, planId: "system-change", score: 1, matchedSignals: [], familyMatch: false, verbMatch: true })
  }
  const candidates = scored.map(({ plan, ...rest }) => rest)
  // Two plans that both genuinely apply must not be resolved by score. "The
  // theme is bad, delete it and start over" is both a theme correction and a
  // rebuild; picking the higher score silently drops half the request.
  const threshold = (scored[0]?.score ?? 0) * AMBIGUITY_RATIO
  const contested = scored.filter((entry) => entry.score >= threshold).map((entry) => entry.planId)
  return { selected: scored[0] ?? null, candidates, ambiguous: contested.length > 1 ? contested : [] }
}

// "A small app for my bakery to take orders, and a website that says what we
// bake" matched no signal and was answered "unrouted" (2026-12-20, the first
// sentence of a newcomer on an empty computer). Where nothing is planned yet, a
// request for a whole thing to exist is the start of a plan, not one of the jobs
// done on a product that is there.
const THING = "(?:web ?apps?|apps?|applications?|systems?|web ?sites?|sites?|platforms?|portals?|dashboards?|tools?|software|web ?shops?|online shops?|stores?|landing pages?|portfolios?|booking page|crm|erp)"
const WHOLE = new RegExp(`\\b(?:an?|one|some|my own|our own|new|the whole|the entire)\\b[^.?!]{0,60}\\b${THING}\\b`, "i")
const MAKE = /\b(?:want|need|build|make|create|start|set ?up|plan|design|develop|like|looking for|idea for)\b/i
export const startsProduct = (request) => MAKE.test(request ?? "") && WHOLE.test(request ?? "") && complaintCount(request) === 0 && !/\b(?:add|put|place|insert)\b[^.?!]{0,40}\b(?:to|on|in|into)\b[^.?!]{0,20}\b(?:the|my|our|this)\b/i.test(request)

// A request that reads as several jobs is not routed to any of them. It was:
// a message naming four complaints matched theme-correction on the word
// "colour" and the other three were dropped, and each complaint routed alone
// matched nothing and was labelled a small correction. Both outcomes skip the
// step the user asked for by name, exploring the problem before building. So a
// request that scores more than one plan, or scores none while saying more than
// a sentence or two, is sent to problem-intake, whose first station is the
// problem list the user inspects. One ask with one plan still routes straight
// to that plan; intake is not a tax on "add a label to the nav".
const sentenceCount = (text) => compactWhitespace(text).split(/[.?!]+(?:\s+|$)/).filter((part) => part.trim()).length
// A complaint clause: a span that says something is wrong, broken, missing,
// slow, unusable, never done, or still not working. Split on sentence ends and
// on the conjunctions that join complaints ("and", "but", ", and"), then count
// the spans carrying a fault word. Not a classifier and not meant to be: the
// question it answers is whether the request names more than one thing wrong,
// which is the difference between a correction and a problem list.
const FAULT = /\b(broken|breaks?|broke|bug|buggy|wrong|fails?|failing|failed|unusable|unusably|useless|slow|slowly|lags?|laggy|hangs?|crashe?s?|crashing|missing|lacks?|lacking|never|not work\w*|doesn'?t work\w*|don'?t work\w*|won'?t|can'?t|cannot|no longer|stopped|loses?|lost|resets?|deleted|removed|disappear\w*|empty|blank|incomplete|unfinished|half[- ]?(built|done|finished)|not built|never got built|never shipped|still (?:the same|not|broken)|same (?:shit|bad)? ?results?|frustrat\w*|annoying|mess|bloat)\b/i
const requestSpans = (text) => compactWhitespace(text)
  .split(/[.?!;]+(?:\s+|$)|,?\s+(?:and|but|also|plus|while)\s+|,\s+/i)
  .map((part) => part.trim()).filter(Boolean)
const complaintCount = (text) => requestSpans(text).filter((span) => FAULT.test(span)).length
// An ask: a span that states what the speaker wants or what should be true.
// A request about Dysium itself is mostly asks, not fault words: the
// 2026-12-07 request (improvement bin, full use, gates, names, tree file,
// package) states one fault word in eight sentences, and reached intake only
// because "I feel" falsely matched theme-correction. Once that match was
// removed it routed straight into a build, skipping the problem list the user
// had accepted as its first station.
const ASK = /\b(i want|i'?d like|i would like|i need|we need|there should|should (?:not|be|have|always|never|happen|ideally)|shouldn'?t|make sure|i also want|i also see|i feel like|i feel sometimes|maybe (?:get|make|add|have)|it would be (?:good|nice|better))\b/i
const askCount = (text) => requestSpans(text).filter((span) => FAULT.test(span) || ASK.test(span)).length
export const requiresIntake = (catalogue, { request = "", family = null, verb = null } = {}) => {
  const intake = (catalogue.workPlans ?? []).find((plan) => plan.id === "problem-intake" && plan.status === "ready")
  if (!intake) return { required: false, because: "no problem-intake plan is registered" }
  const selection = selectWorkPlan(catalogue, { request, family, verb })
  const others = selection.candidates.filter((entry) => entry.planId !== "problem-intake")
  const contested = selection.ambiguous.filter((planId) => planId !== "problem-intake")
  if (selection.selected?.planId === "problem-intake") return { required: true, plan: intake, because: "the request's own words ask for exploration before building" }
  if (contested.length > 1) return { required: true, plan: intake, because: `the request reads as ${contested.length} jobs (${contested.join(", ")}); splitting it is the first station, not a choice between them` }
  const sentences = sentenceCount(request)
  if (!others.length && sentences > 2) return { required: true, plan: intake, because: `no plan recognises the request and it runs ${sentences} sentences; a long unrouted request is a problem list, not a small correction` }
  // A confident single match was the hole. Measured on a real project's request:
  // "the work desk is unusable at scale and the companion app never got built
  // properly, I need the whole thing working" matched full-redesign on the
  // phrase "whole thing" and opened a 32-station campaign with no intake and
  // no question asked, and three other phrasings of the same two complaints
  // each routed straight to a build plan. Only the catalogue's verbatim
  // signals reached intake, so the step the user asks for by name was
  // reachable only by quoting the catalogue back at it.
  //
  // What marks a problem list is not a phrase, it is that the request states
  // more distinct complaints than any one plan decides. Counting complaint
  // clauses is a weak measure and deliberately so: it is a floor that sends a
  // multi-complaint request to be split, never a classifier. One ask with one
  // plan still routes straight through, so this is not a tax on "add a label
  // to the nav".
  // A request that asks for exploration before building is intake by its own
  // words, however it is phrased. The catalogue lists twelve verbatim signals
  // ("explore this before building", "first explore"), and a user who says the
  // same thing in their own words got nothing: "Before you build anything on
  // Acme I want you to work out what is actually broken" routed to no plan
  // at all. The intent is a sequence (find out, then build), not a phrase, so
  // it is matched as one.
  if (/\b(?:before|rather than|instead of|don'?t|do not|not)\b[^.?!]{0,80}\b(?:build\w*|implement\w*|chang\w*|touch\w*|fix\w*|cod\w*)\b/i.test(request)
    && /\b(?:explor\w*|investigat\w*|understand\w*|work out|figure out|find out|diagnos\w*|analys\w*|analyz\w*|map (?:it|this|the problem)\w*|what(?:'?s| is)? (?:actually )?(?:wrong|broken|happening|going on)|extent|root cause)\b/i.test(request)) {
    return { required: true, plan: intake, because: "the request asks for the problem to be explored before anything is built, which is this plan's first station" }
  }
  // No plan may be selected here (nothing matched, or one plan tied with
  // intake), and reading its id threw "Cannot read properties of null
  // (reading 'planId')" into the hook's route line on 2026-12-08. A request
  // with several complaints and no single plan is still a problem list.
  const decider = selection.selected ? `${selection.selected.planId} decides one job` : "no single plan decides them"
  const complaints = complaintCount(request)
  if (complaints > 1) return { required: true, plan: intake,
    because: `the request states ${complaints} distinct complaints and ${decider}; splitting them is the first station, not a choice between them` }
  const asks = askCount(request)
  if (asks > 2) return { required: true, plan: intake,
    because: `the request makes ${asks} separate asks and ${decider}; listing them as problems is the first station` }
  // A plan matched only by a generic ask phrase has no evidence of which job
  // the request is. A desktop-automation request naming five new capabilities
  // (read PDFs, use AI, send mail, track in Frappe, schedule) matched
  // boundary-correction on "should be able to" alone and was sent down a
  // permission plan (DYI-a2a5547081d4). The capabilities sit in spans with no
  // ask word, so askCount missed them; the span count is what shows the list.
  const spans = requestSpans(request).length
  const signals = selection.selected?.matchedSignals ?? []
  if (selection.selected && others.length === 1 && signals.length === 1 && ASK.test(signals[0]) && spans > 2) return { required: true, plan: intake,
    because: `${selection.selected.planId} matched only the generic ask "${signals[0]}" while the request lists ${spans} things; listing them as problems is the first station` }
  return { required: false, because: selection.selected ? `one plan matched: ${selection.selected.planId} and the request states one complaint` : others.length ? "plans matched but none was selected for a short request" : "no plan matched a short request" }
}

// The goal is what the request is for, stated so it can be judged true or false
// when the last station closes. A request is what the user said; a goal is what
// must be true afterwards. Without it, stations have nothing to be measured
// against and "done" means only "I ran the commands".
export const buildGoal = ({ outcome, audience = null, succeedsWhen = [], failsIf = [], outOfScope = [] } = {}) => {
  const normalizedOutcome = compactWhitespace(outcome)
  if (!normalizedOutcome) throw new Error("A work plan requires --goal stating what must be true when the work is done.")
  const criteria = succeedsWhen.map(compactWhitespace).filter(Boolean)
  if (!criteria.length) throw new Error("A goal requires at least one --succeeds-when criterion that can be judged true or false.")
  return {
    outcome: normalizedOutcome,
    audience: compactWhitespace(audience) || null,
    succeedsWhen: criteria,
    failsIf: failsIf.map(compactWhitespace).filter(Boolean),
    outOfScope: outOfScope.map(compactWhitespace).filter(Boolean),
    // Judged only at the final station, against the criteria above.
    met: null,
    verdict: null,
  }
}

export const buildWorkPlanLedger = ({ id, plan, request, goal, catalogue = null, intakeProof = null }) => {
  const normalizedRequest = compactWhitespace(request)
  if (!normalizedRequest) throw new Error("work plan requires --request.")
  if (!plan?.stations?.length) throw new Error(`Work plan ${plan?.id ?? "unknown"} has no stations.`)
  if (!goal?.outcome) throw new Error("work plan requires a goal. Pass --goal with the outcome and at least one --succeeds-when criterion.")
  // The intake verdict was computed on both read-only routes and on no write
  // path, so `plan work` and `campaign create` opened a ledger for a request
  // the router had just said must be split first. Measured on the user's own
  // recorded request: requiresIntake returns required with problem-intake at
  // 12, system-repair at 9 and theme-correction at 6, all three contested, and
  // this work was opened as system-repair regardless, which is why its problem
  // list was never produced and had to be asked for twice.
  //
  // The guard belongs here, at the single creation point, not in
  // validateWorkPlanLedger: every ledger already on disk, this project's
  // included, was created before the rule and would fail validation forever.
  // Passing a catalogue is what opts a caller in, so a caller that does not
  // have one is unchanged rather than silently exempt.
  if (catalogue && plan.id !== "problem-intake") {
    const intake = requiresIntake(catalogue, { request: normalizedRequest })
    if (intake.required && !intakeProof) {
      throw new Error(`${plan.id} cannot open for this request: ${intake.because}. Run problem-intake first and pass it with --intake-proof <its work id> once its problem-route station is reviewed (the user's verdict on that route may still be owed: it then holds only this build's goal close), or open problem-intake instead. A --plan flag is not proof that the problems were already split.`)
    }
  }
  return {
    schemaVersion: 1,
    id,
    planId: plan.id,
    request: normalizedRequest,
    goal,
    purpose: plan.purpose,
    openedAt: new Date().toISOString(),
    revisitWhen: plan.revisitWhen ?? [],
    // The problem-intake ledger this work was routed from, and whether its
    // route was closed or still waited on the user when this opened.
    ...(intakeProof ? { intakeProof } : {}),
    stations: plan.stations.map((station, index) => ({
      order: index + 1,
      id: station.id,
      kind: station.kind ?? null,
      principleStation: station.principleStation,
      artifact: station.artifact,
      responsibility: station.responsibility,
      entry: station.entry,
      command: station.command,
      exit: station.exit,
      gate: station.gate ?? "none",
      // A station that decides how a need is met must name the existing owner
      // of that need before closing (lib/owners.mjs).
      ...(station.ownerSearch ? { ownerSearch: true } : {}),
      status: "pending",
      // What this station will actually do here, in this project, written
      // before it opens. The plan's `responsibility` says what the station is
      // for in general; this says what it means for this work. A station
      // without it is a station improvised on arrival.
      intent: null,
      // Why the intent changed, when it changes. Work at one station routinely
      // teaches you something about a later one, and a timeline that cannot be
      // revised is a timeline that gets silently abandoned instead.
      revisions: [],
      // The four phases. A station used to be one atomic close, so the
      // planning, the building and the judging happened in one pass and the
      // pass that built something was the pass that decided it was good.
      plan: null,
      planRevisions: [],
      evaluation: null,
      review: null,
      // Work the plan did not name, taken or deferred deliberately rather
      // than discovered later in a diff.
      extensions: [],
      evidence: null,
      completedAt: null,
    })),
  }
}

// Every station id the workflow can actually prove. Passed in by the caller
// that owns inspectWorkflow, so this module stays free of that dependency.
export const validateWorkPlanProofs = (catalogue, provableStations) => {
  const provable = new Set(provableStations ?? [])
  if (!provable.size) return []
  const errors = []
  for (const plan of catalogue?.workPlans ?? []) {
    for (const station of plan.stations ?? []) {
      const id = station.principleStation
      if (SYSTEM_PROVED_STATIONS.has(id)) {
        if (!station.systemStep) errors.push(`${plan.id}: station ${station.id} names principle station ${id}, which is proved by the system blueprint, so it must name the system step it carries out (systemStep).`)
        continue
      }
      if (!id || provable.has(id) || UNPROVABLE_STATIONS.has(id)) continue
      // Caught at catalogue load rather than at close time, so a station that
      // nothing can check cannot quietly join the route.
      errors.push(`${plan.id}: station ${station.id} names principle station ${id}, which Desyium cannot prove and which is not declared unprovable. Add a workflow proof for it, or add it to UNPROVABLE_STATIONS with the reason it is a judgement rather than a project state.`)
    }
  }
  return errors
}

export const validateWorkPlans = (catalogue, principleCatalogue) => {
  const errors = []
  if (catalogue?.schemaVersion !== 1) errors.push("work-plans: schemaVersion must be 1")
  const principleStations = new Set((principleCatalogue?.routes ?? []).flatMap((route) => route.stations ?? []))
  const principleArtifacts = new Set((principleCatalogue?.routes ?? []).flatMap((route) => route.artifacts ?? []))
  const ids = new Set()
  for (const plan of catalogue?.workPlans ?? []) {
    if (!idPattern.test(plan.id ?? "")) errors.push(`Invalid work plan id: ${plan.id}`)
    if (ids.has(plan.id)) errors.push(`Duplicate work plan id: ${plan.id}`)
    ids.add(plan.id)
    if (!planStatuses.has(plan.status)) errors.push(`${plan.id}: status must be ready, candidate, or planned`)
    // Scope decides whether a request opens a campaign. Without it a bounded
    // job gets gap-filled into a whole-product rebuild, so a new plan must say
    // which it is rather than inheriting a default.
    if (!planScopes.has(plan.scope)) errors.push(`${plan.id}: scope must be product (builds or rebuilds the product itself, so it opens a campaign) or bounded (one job on a product that already exists)`)
    for (const key of ["name", "purpose", "useWhen", "avoidWhen"]) if (!plan[key]) errors.push(`${plan.id}: ${key} is required`)
    if (!Array.isArray(plan.revisitWhen) || !plan.revisitWhen.length) errors.push(`${plan.id}: revisitWhen is required so a wrong plan can be reconsidered`)
    if (!Array.isArray(plan.trigger?.signals) || !plan.trigger.signals.length) errors.push(`${plan.id}: trigger.signals is required`)
    for (const key of ["families", "verbs"]) if (!Array.isArray(plan.trigger?.[key]) || !plan.trigger[key].length) errors.push(`${plan.id}: trigger.${key} is required`)
    if (!Array.isArray(plan.stations) || plan.stations.length < 2) errors.push(`${plan.id}: a work plan needs at least two stations, otherwise it is a single-station correction`)
    const stationIds = new Set()
    for (const station of plan.stations ?? []) {
      if (!idPattern.test(station.id ?? "")) errors.push(`${plan.id}: invalid station id ${station.id}`)
      if (stationIds.has(station.id)) errors.push(`${plan.id}: duplicate station id ${station.id}`)
      stationIds.add(station.id)
      for (const key of ["principleStation", "artifact", "responsibility", "entry", "command", "exit"]) {
        if (!station[key]) errors.push(`${plan.id}: station ${station.id} ${key} is required`)
      }
      if (!gates.has(station.gate ?? "none")) errors.push(`${plan.id}: station ${station.id} gate must be none or user-inspection`)
      if (!STATION_KINDS.includes(station.kind)) errors.push(`${plan.id}: station ${station.id} kind must be one of ${STATION_KINDS.join(", ")}, so it is known which later stations wait for it`)
      // A station whose principle route does not exist cannot have its
      // invariants resolved, so the station would silently build unprincipled.
      if (principleStations.size && station.principleStation && !principleStations.has(station.principleStation)) {
        errors.push(`${plan.id}: station ${station.id} references unknown principle station ${station.principleStation}`)
      }
      if (principleArtifacts.size && station.artifact && !principleArtifacts.has(station.artifact)) {
        errors.push(`${plan.id}: station ${station.id} references unknown principle artifact ${station.artifact}`)
      }
    }
    if (!(plan.stations ?? []).some((station) => (station.gate ?? "none") === "user-inspection")) {
      errors.push(`${plan.id}: at least one station must gate on user inspection, otherwise the plan can run to completion unreviewed`)
    }
  }
  return errors
}

export const validateWorkPlanLedger = (ledger) => {
  const errors = []
  if (ledger?.schemaVersion !== 1) errors.push("work ledger: schemaVersion must be 1")
  if (!idPattern.test(ledger?.id ?? "")) errors.push(`Invalid work ledger id: ${ledger?.id}`)
  if (!idPattern.test(ledger?.planId ?? "")) errors.push(`${ledger?.id}: invalid planId ${ledger?.planId}`)
  if (!ledger?.request) errors.push(`${ledger?.id}: request is required`)
  if (!ledger?.goal?.outcome) errors.push(`${ledger?.id}: goal.outcome is required so the work can be judged done rather than merely executed`)
  if (!Array.isArray(ledger?.goal?.succeedsWhen) || !ledger.goal.succeedsWhen.length) errors.push(`${ledger?.id}: goal.succeedsWhen requires at least one criterion that can be judged true or false`)
  if (!Array.isArray(ledger?.stations) || !ledger.stations.length) errors.push(`${ledger?.id}: stations are required`)
  // Each station was checked alone, so a duplicate passed: the same station twice
  // means ordering cannot be enforced between the copies and the progress count
  // disagrees with the plan it came from. The campaign validator already refuses
  // a duplicate leg for the same reason.
  const seenStations = new Set()
  for (const station of ledger?.stations ?? []) {
    if (!idPattern.test(station.id ?? "")) errors.push(`${ledger.id}: invalid station id ${station.id}`)
    if (seenStations.has(station.id)) errors.push(`${ledger.id}: duplicate station ${station.id}`)
    seenStations.add(station.id)
    if (!["pending", "provisional", "complete"].includes(station.status)) errors.push(`${ledger.id}: station ${station.id} status must be pending, provisional or complete`)
    // A provisional station is a decision somebody made in the user's absence
    // and said so. Status alone is a bare flag; the direction, who took it and
    // why are what let the user read the build against it later. And it is
    // never a verdict: a provisional station carrying one is the exact confusion
    // the rule exists to forbid.
    if (station.status === "provisional") {
      if (station.gate !== "user-inspection") errors.push(`${ledger.id}: station ${station.id} is provisional but has no user-inspection gate, so there was nothing to decide in the user's absence`)
      if (!saysSomething(station.provisional?.direction, MINIMUM_EVIDENCE) || !compactWhitespace(station.provisional?.because) || !compactWhitespace(station.provisional?.decidedBy)) {
        errors.push(`${ledger.id}: station ${station.id} is provisional without the direction, reason and decider recorded`)
      }
      if (compactWhitespace(station.gateVerdict)) errors.push(`${ledger.id}: station ${station.id} is provisional and carries a gate verdict; a provisional direction is not the user's verdict and may not be recorded as one`)
    }
    // A closed station is held to what closing it required. The validator used
    // to check only that evidence existed, so a hand-written ledger carrying
    // `evidence: "x"` passed `registry check` clean — every rule in
    // completeStation bypassed by writing the file directly.
    if (station.status === "complete" && !saysSomething(station.evidence, MINIMUM_EVIDENCE)) {
      errors.push(`${ledger.id}: station ${station.id} is complete on evidence a later reader cannot check: "${compactWhitespace(station.evidence).slice(0, 40) || "(none)"}"`)
    }
    if (station.status === "complete" && compactWhitespace(station.intent).length < MINIMUM_EVIDENCE) errors.push(`${ledger.id}: station ${station.id} is complete without a recorded intent, so what it was meant to do is unrecoverable`)
    if (station.status === "complete" && station.gate === "user-inspection" && !saysSomething(station.gateVerdict, MINIMUM_EVIDENCE)) {
      errors.push(`${ledger.id}: station ${station.id} gates on user inspection but carries no verdict a reader can tell from an assumed one`)
    }
    // The goal verdict answers whether Dysium could have done better. Held only
    // for closes made after the rule existed, so older ledgers stay valid.
    if (station.status === "complete" && ledger.goal && station.order === ledger.stations.length
      && (station.completedAt ?? "") >= IMPROVEMENT_QUESTION_SINCE
      && !(station.improvements ?? []).length && !saysSomething(station.improvementScan, MINIMUM_EVIDENCE)) {
      errors.push(`${ledger.id}: station ${station.id} closed the goal without filing an improvement or stating an improvement scan`)
    }
    if (station.status === "complete" && (station.items ?? []).some((item) => item.status !== "complete")) {
      errors.push(`${ledger.id}: station ${station.id} is complete while ${station.items.filter((item) => item.status !== "complete").length} of its own items are still open`)
    }
    for (const revision of station.revisions ?? []) {
      if (!revision.because) errors.push(`${ledger.id}: station ${station.id} has a revision with no reason, which is how a timeline drifts without anyone noticing`)
    }
  }
  return errors
}

export const loadWorkPlanLedger = async (projectRoot, id) => {
  const path = workPlanLedgerPath(projectRoot, id)
  if (!await exists(path)) return null
  return readJson(path)
}

export const loadWorkPlanLedgers = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/work")
  if (!await exists(root)) return []
  const files = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => entry.name).sort()
  const ledgers = []
  for (const file of files) ledgers.push(await readJson(resolve(root, file)))
  return ledgers
}

export const saveWorkPlanLedger = async (projectRoot, ledger, { force = false } = {}) => {
  const errors = validateWorkPlanLedger(ledger)
  if (errors.length) throw new Error(errors.join("\n"))
  const path = workPlanLedgerPath(projectRoot, ledger.id)
  const present = await exists(path)
  if (present && !force) throw new Error(`Work plan ledger already exists: ${ledger.id}. Pass --force to replace it.`)
  if (present) assertNotStale(await readJson(path).catch(() => null), ledger, "Work plan ledger")
  await writeJson(path, { ...ledger, revision: nextRevision(ledger) })
  return path
}

// The gate the whole feature exists for: a station may only run once every
// earlier station is complete. Returning the blocking set rather than a boolean
// lets the caller report exactly which steps were skipped.
// A station gating on user inspection does not stop the build. One decided
// provisionally, by name, lets the stations after it run; it stays owed to the
// user and is never counted complete.
const settled = (station) => station.status === "complete" || station.status === "provisional"

// Every station is one of three kinds. A plan station decides what will be
// built, a build station produces it, a check station verifies what was built.
// The kinds exist because a check held everything after it: authorizeStation
// waited on every earlier station, so a proof or validation in the middle of
// a plan stopped the builds after it until the check came back. Measured
// 2026-12-08 across 696 question workers: 41% of worker-busy hours were spent
// with a check-type worker running that froze the rest of the project. A
// check now waits for what it checks and holds only the final station, where
// the goal is judged over everything; nothing else waits for a check.
export const STATION_KINDS = ["plan", "build", "check"]

// Ledgers opened before kinds existed carry none. The catalogue is the owner
// of a station's kind, so an older ledger reads its kinds from there rather
// than keeping the old everything-waits rule.
export const withStationKinds = (ledger, catalogue) => {
  const plan = (catalogue?.workPlans ?? []).find((entry) => entry.id === ledger?.planId)
  if (!ledger || !plan) return ledger
  const kinds = new Map(plan.stations.map((station) => [station.id, station.kind]))
  if (!(ledger.stations ?? []).some((station) => !station.kind && kinds.get(station.id))) return ledger
  return { ...ledger, stations: ledger.stations.map((station) => station.kind ? station : { ...station, kind: kinds.get(station.id) ?? null }) }
}

export const authorizeStation = (ledger, stationId) => {
  const stations = ledger?.stations ?? []
  const target = stations.find((station) => station.id === stationId)
  if (!target) {
    return { authorized: false, reason: `Station ${stationId} is not part of work plan ${ledger?.planId}.`, blockedBy: [], station: null, nextStation: stations.find((station) => station.status === "pending")?.id ?? null }
  }
  const isFinal = target.order === stations.length
  const holds = (station) => isFinal || station.kind !== "check"
  const blockedBy = stations.filter((station) => station.order < target.order && !settled(station) && holds(station)).map((station) => station.id)
  const nextStation = stations.find((station) => station.status === "pending")?.id ?? null
  if (blockedBy.length) {
    return { authorized: false, reason: `Station ${stationId} cannot run before ${blockedBy.join(", ")} complete.`, blockedBy, station: target, nextStation }
  }
  return { authorized: true, reason: null, blockedBy: [], station: target, nextStation }
}

// Everything in a ledger that may run right now, so several stations can be
// worked at once instead of whichever one happens to be first in the list.
// A check that finds a design question has found something planning should
// have decided. It does not decide it: the miss is recorded against the plan
// station that owned the decision, the decision goes back to planning for that
// scope, and the build carries on elsewhere. Across 131 question works, 272
// mid-build map revisions came from a check's rejection or follow-up, and none
// was ever counted as a planning miss, so nothing made planning better.
export const recordPlanningMiss = (ledger, { foundBy, missedBy, finding, actor = null }) => {
  const stations = ledger?.stations ?? []
  const found = stations.find((station) => station.id === foundBy)
  if (!found) throw new Error(`plan miss --station ${foundBy} is not a station of ${ledger?.id}.`)
  const missed = stations.find((station) => station.id === missedBy)
  if (!missed) throw new Error(`plan miss --missed-by ${missedBy} is not a station of ${ledger?.id}. Name the planning station that should have decided this.`)
  if (missed.kind && missed.kind !== "plan") throw new Error(`plan miss --missed-by ${missedBy} is a ${missed.kind} station. A planning miss belongs to the plan station that should have decided it: ${stations.filter((station) => station.kind === "plan").map((station) => station.id).join(", ")}.`)
  const stated = compactWhitespace(finding)
  if (!saysSomething(stated, MINIMUM_EVIDENCE)) throw new Error(`plan miss requires --finding stating, in at least ${MINIMUM_EVIDENCE} characters, what the check found that planning should have decided.`)
  const entry = { at: new Date().toISOString(), foundBy, missedBy, finding: stated, actor: compactWhitespace(actor) || null, resolved: null }
  return { ...ledger, planningMisses: [...(ledger.planningMisses ?? []), entry] }
}

export const readyStations = (ledger) => (ledger?.stations ?? [])
  .filter((station) => station.status === "pending" && authorizeStation(ledger, station.id).authorized)
  .map((station) => ({ id: station.id, kind: station.kind ?? null, order: station.order, gate: station.gate ?? "none" }))

// Evidence was a free-text string, so a station closed on "I thought about it".
// Where a plan station names a principle station that the workflow already
// proves, that proof is the evidence, and the typed sentence is only its label.
// Station ids the workflow genuinely cannot prove, because what they decide is
// a judgement about the request rather than a state of the project: what the
// user is asking for, what rule the business wants, which boundary applies.
// Naming them is the point. Previously ANY unknown id returned "nothing to
// check", so a typo and a deliberately unprovable station were indistinguishable
// and 28 of 132 stations closed on prose with nothing saying so.
export const UNPROVABLE_STATIONS = new Set(["planning-intake", "business-logic", "frappe-backend"])

// Proved by the published system blueprint rather than the website workflow:
// a station naming the system builder carries the step it carries out
// (station.systemStep), and its close is refused until the map shows that step
// done (lib/product-map-blueprint.mjs systemStepRefusal, read in the CLI).
export const SYSTEM_PROVED_STATIONS = new Set(["system-builder", "website-builder"])

export const crossCheckStation = (station, workflow) => {
  const proven = (workflow?.stations ?? []).find((entry) => entry.id === station?.principleStation)
  if (proven) return { checkable: true, ready: proven.ready, errors: proven.errors ?? [], blockedBy: proven.blockedBy ?? [], workflowStation: proven.id, unprovable: false }
  // A station the workflow does not implement and nobody declared unprovable is
  // a hole in the proof surface, not a station that passes.
  if (SYSTEM_PROVED_STATIONS.has(station?.principleStation) && station?.systemStep) return { checkable: false, ready: true, errors: [], blockedBy: [], workflowStation: null, unprovable: false, provedBy: `system blueprint step ${station.systemStep}` }
  if (station?.principleStation && !UNPROVABLE_STATIONS.has(station.principleStation)) {
    return { checkable: true, ready: false, errors: [`No workflow proof exists for ${station.principleStation}. Either Desyium should prove it, or it belongs in UNPROVABLE_STATIONS with a reason.`], blockedBy: [], workflowStation: station.principleStation, unprovable: false }
  }
  return { checkable: false, ready: true, errors: [], blockedBy: [], workflowStation: null, unprovable: true }
}

// A station whose artifact is a decision closes only against a closed selection.
// Every other check in this function reads the prose about the work; this one
// reads an artifact that had to exist before the prose was written, and it is
// the only check that can tell a considered choice from the first option that
// came to hand. Measured before this existed: 0 of 132 station exit conditions
// required that anything was chosen over a named alternative.
export const checkSelectionEvidence = (station, selection) => {
  if (!DECIDING_ARTIFACTS.has(station?.artifact)) return { required: false, satisfied: true, errors: [] }
  if (!selection) {
    return {
      required: true,
      satisfied: false,
      errors: [`Station ${station.id} decides a ${station.artifact}, so it closes against a selection, not a sentence. Record the candidates you actually weighed:\n  desyium select open ${station.id} --decision "<what is being decided>" --criterion "<what decides it>"\n  desyium select candidate ${station.id} --id <id> --what-it-is "..." --strongest-case "..."   (at least ${MINIMUM_CANDIDATES})\n  desyium select choose ${station.id} --candidate <id> --verdict "<why this one wins against the criteria>"`],
    }
  }
  const errors = validateSelection(selection, { requireClosed: true })
  return { required: true, satisfied: errors.length === 0, errors: errors.map((error) => `selection ${selection.id}: ${error}`) }
}

// A gate the user failed is not a gate the user passed. Recording the rejection
// keeps the station open and keeps what they said, so the next pass answers it
// instead of starting from nothing. This is the gate-level half of the
// improvement round: produce, show, hear "not yet", go again.
export const recordGateFeedback = (ledger, stationId, verdict) => {
  const station = (ledger?.stations ?? []).find((entry) => entry.id === stationId)
  if (!station) throw new Error(`Work plan ${ledger?.planId} has no station ${stationId}.`)
  if (station.gate !== "user-inspection") throw new Error(`Station ${stationId} has no user-inspection gate, so there is no verdict to record.`)
  const stated = compactWhitespace(verdict)
  if (stated.length < MINIMUM_EVIDENCE) throw new Error(`Recording a rejected gate requires the verdict in at least ${MINIMUM_EVIDENCE} characters, quoting what the user actually said, because the next pass is answering it.`)
  return {
    ...ledger,
    stations: ledger.stations.map((entry) => entry.id === stationId
      ? { ...entry, status: "pending", gateFeedback: [...(entry.gateFeedback ?? []), { verdict: stated, at: new Date().toISOString() }] }
      : entry),
  }
}

// A station gating on user inspection does not stop the build. Measured
// 2026-10-20: station 2 of eight sat pending with its method recorded, its plan
// argued down and its review holding, and the first build packet the system
// ever reached was refused by name because of it. The contract says to carry
// every station forward that does not depend on the gated answer, decide the
// rest provisionally in the direction the brief's own goals imply, record each
// as provisional, and collect every gate into one review at the end. This is
// that record. It is a direction, not a verdict: the station stays owed to the
// user, is never counted complete, and closing it still needs their words.
export const decideStationProvisionally = (ledger, stationId, { direction, because, decidedBy } = {}) => {
  const authorization = authorizeStation(ledger, stationId)
  if (!authorization.station) throw new Error(authorization.reason)
  const station = authorization.station
  if (station.gate !== "user-inspection") throw new Error(`Station ${stationId} has no user-inspection gate, so there is nothing to decide in the user's absence; close it with desyium plan complete.`)
  if (station.status === "complete") throw new Error(`Station ${stationId} is already complete.`)
  if (station.status === "provisional") throw new Error(`Station ${stationId} is already decided provisionally, at ${station.provisional?.at ?? "(unrecorded)"}. A rejection reopens it; a verdict closes it.`)
  if (!authorization.authorized) throw new Error(authorization.reason)
  // The stations before it had to run for real: deciding a gate provisionally
  // is for the user's answer, not for the work that earns the question.
  if (station.review?.verdict !== "holds") throw new Error(`Station ${stationId} has no review holding against its own checks, so there is nothing finished to put in front of the user. Record the cycle first.`)
  // The last station is where the goal is judged. Deciding that in the user's
  // absence is reporting the work finished without them.
  if (station.order === (ledger.stations ?? []).length) throw new Error(`Station ${stationId} is the final station. The goal is judged there and cannot be decided provisionally.`)
  const stated = compactWhitespace(direction)
  if (stated.length < MINIMUM_EVIDENCE) throw new Error(`A provisional decision requires --direction stating, in at least ${MINIMUM_EVIDENCE} characters, what was decided and which way the brief's goals point.`)
  if (classifyGateVerdict(stated) === "continuation") throw new Error(`"${stated}" does not decide anything; a provisional direction says what the stations after this one will build on.`)
  if (!compactWhitespace(because)) throw new Error("A provisional decision requires --because naming why it is taken now rather than waiting for the user.")
  if (!compactWhitespace(decidedBy)) throw new Error("A provisional decision requires --decided-by naming who took it, so a later reader can tell it from the user's verdict.")
  return {
    ...ledger,
    stations: ledger.stations.map((entry) => entry.id === stationId
      ? { ...entry, status: "provisional", provisional: { direction: stated, because: compactWhitespace(because), decidedBy: compactWhitespace(decidedBy), at: new Date().toISOString() } }
      : entry),
  }
}

// Every one of the 132 stations names a `principleStation`, and the catalogue is
// validated against it, so an unknown one is an error. None of that makes a
// station resolve its principles: measured across one project's 82 stations and
// another's 31, not one carried a record of the invariants that governed it, and
// only 6 of the 132 stations even name `desyium principles` as their command.
// The link was declared and never exercised, which is the most expensive kind of
// system: it looks like coverage.
//
// So a station now records which invariants it applied and which rejection
// checks it ran, and the completion refuses when it has not. The evidence is the
// route's own ids, so it cannot be prose.
//
// Quoting the sentence used to be enough: a station that cited "A column of
// figures is set in proportional digits." closed on the quote and nobody ran
// anything (measured 2026-10-20, analysis 27439d7b: 66 conditions, 0 checks run
// by any station). A condition now reaches the station through
// `context.conditions` carrying a state, and a cited one is held to it:
//   check, scope station or project   needs a recorded result of running it
//   judgement                         needs a recorded, substantive verdict
//   needs-input                       needs the plan to declare the input,
//                                     then a result against it
// A `check` with scope package runs in the package suite, not in the station,
// so citing it is enough. An unmarked condition is a gap in the catalogue,
// reported as such, never a pass and never the station's fault.
export const principleAccountability = (station, context) => {
  const applied = (station?.principles?.appliedInvariants ?? []).map(compactWhitespace).filter(Boolean)
  const checked = (station?.principles?.rejectionChecks ?? []).map(compactWhitespace).filter(Boolean)
  const available = context?.systemInvariants ?? []
  const checkable = context?.rejectionConditions ?? []
  const conditions = context?.conditions ?? []
  // A citation may be the sentence or, once marked, the id.
  const byKey = new Map(conditions.flatMap((entry) => [[entry.text, entry], ...(entry.id ? [[entry.id, entry]] : [])]))
  const unsupported = [
    ...applied.filter((entry) => available.length && !available.includes(entry)).map((entry) => `invariant not in the route: ${entry}`),
    ...checked.filter((entry) => checkable.length && !checkable.includes(entry) && !byKey.has(entry)).map((entry) => `rejection check not in the route: ${entry}`),
  ]
  const results = (station?.principles?.conditionResults ?? [])
    .map((entry) => ({ id: compactWhitespace(entry?.id), result: compactWhitespace(entry?.result) }))
    .filter((entry) => entry.id)
  const resultFor = (id) => results.find((entry) => entry.id === id && saysSomething(entry.result, MINIMUM_ANSWER))
  const declared = station?.plan?.declaredInputs ?? {}
  const unmet = []
  for (const condition of new Set(checked.map((key) => byKey.get(key)).filter((entry) => entry?.id))) {
    const result = resultFor(condition.id)
    if (condition.state === "check" && condition.check?.scope !== "package" && !result) {
      unmet.push(`${condition.id}: check was not run. Its ${condition.check?.scope}-scope check (${JSON.stringify(condition.check)}) has no recorded result; record a principles.conditionResults entry {id: "${condition.id}", result: <what the run observed>}`)
    }
    if (condition.state === "judgement" && !result) {
      unmet.push(`${condition.id}: a judgement condition needs a recorded verdict, not a quote of the sentence; record a principles.conditionResults entry {id: "${condition.id}", result: <the verdict and what it was read against>}`)
    }
    if (condition.state === "needs-input") {
      if (!compactWhitespace(declared[condition.id])) unmet.push(`${condition.id}: waits on an input the station plan has not declared: ${condition.input}. Declare it on the plan as declaredInputs.${condition.id}`)
      else if (!result) unmet.push(`${condition.id}: the input is declared but nothing was checked against it; record a principles.conditionResults entry {id: "${condition.id}", result: <what was observed>}`)
    }
  }
  return {
    applied,
    checked,
    available: available.length,
    checkable: checkable.length,
    unsupported,
    unmet,
    results,
    gaps: conditions.filter((entry) => entry.state === "unmarked").map((entry) => entry.text),
    satisfied: Boolean(applied.length) && Boolean(checked.length) && !unsupported.length && !unmet.length,
  }
}

// The questions a station has to answer out loud before it closes. A station
// used to close on one sentence of evidence against its own exit condition,
// which asks "did this pass" and never "is this enough". The user's words for
// the gap: "it should ask what more is needed, does this change do what was
// asked, what more could be done, what cases does this fail against".
//
// Each is a named field rather than a longer evidence paragraph, because prose
// absorbs an unanswered question invisibly: a project's ledger closed 25 gates on
// a verdict that said in capitals it was not an approval.
export const CLOSING_QUESTIONS = Object.freeze({
  satisfies: "What exactly was asked, and in what way does this answer it? Name the request, not the task.",
  shortfall: "What is still missing or weaker than it should be? \"Nothing\" is an answer that has to be defended.",
  failsAgainst: "Which cases does this fail against? Name the inputs or states, not the category.",
  nextWorth: "What is the most valuable thing that could be built on this, and why was it not done now?",
})

export const closingAnswers = (station) => {
  const answers = station?.answers ?? {}
  const missing = Object.keys(CLOSING_QUESTIONS).filter((key) => compactWhitespace(answers[key]).length < MINIMUM_ANSWER)
  return { answers, missing, satisfied: !missing.length }
}

// When the goal verdict began asking the improvement question. Closes before
// it are not held to it.
export const IMPROVEMENT_QUESTION_SINCE = "2026-12-07T00:00:00.000Z"

// One refusal for every unmet closing rule. A single rule keeps its message
// exactly, so existing readers and tests see what they always saw; several are
// numbered under one heading. The list rides on the error as `refusals` for
// `plan complete --check`.
export const closingRefusal = (stationId, refusals) => {
  const message = refusals.length === 1
    ? refusals[0]
    : `Station ${stationId} cannot close yet: ${refusals.length} closing rules are unmet. Each names the flag or command that satisfies it.\n\n${refusals.map((rule, index) => `${index + 1}. ${rule}`).join("\n\n")}`
  return Object.assign(new Error(message), { refusals: [...refusals] })
}

export const completeStation = (ledger, stationId, { evidence, gateConfirmed = false, gateVerdict = null, goalMet = null, goalVerdict = null, workflow = null, override = null, declined = null, selection = null, reopen = null, missingArtifacts = [], questionWork = null, outcomeProofs = {}, productGuard = null, bindingRequirement = null, principles = null, answers = null, principleContext = null, artifactEvidence = null, improvements = [], improvementScan = null, waivedIssues = [], deferredBlockers = [], unfinishedFoundation = [], ownerSearch = null, blueprintGate = null, blueprintWaiver = null, inputRefusals = [] } = {}) => {
  if (bindingRequirement?.required && !ledger.stations.find(row => row.id === stationId)?.questionWork) {
    throw new Error("Adopted product station needs deliberately bound current question work before closure")
  }
  const questionClosure = assertQuestionStationComplete(ledger, stationId, questionWork, { outcomeProofs, productGuard, bindingRequirement })
  const authorization = authorizeStation(ledger, stationId)
  if (!authorization.authorized) throw new Error(authorization.reason)
  if ((unfinishedFoundation ?? []).length && authorization.station.kind && authorization.station.kind !== "plan") {
    throw new Error(`Station ${stationId} is a ${authorization.station.kind} station on a campaign leg whose earlier legs are not complete: ${unfinishedFoundation.join(", ")}. This leg's planning stations may run now, alongside them; its building and checking wait for the foundation.`)
  }

  // The second call to a mutator is where the lifecycle bugs are. Closing an
  // already-complete station silently replaced its evidence, its gate verdict
  // and — on the final station — flipped a recorded goalMet:false to true, so
  // a judged-unmet goal became met with nothing in the record saying it had
  // ever been otherwise. Redoing a station is a decision someone makes, not a
  // side effect of running the command twice.
  if (authorization.station.status === "complete" && !compactWhitespace(reopen)) {
    throw new Error(`Station ${stationId} is already complete, closed at ${authorization.station.completedAt ?? "(unrecorded)"}. Closing it again would overwrite that record, and on a final station would rewrite the goal judgement. If it genuinely must be redone, pass --reopen "<what changed that makes the recorded result wrong>".`)
  }
  // The checks below are rules about what the close states, and each is
  // reported rather than thrown, so a caller can answer all of them in one
  // pass. The ones above stay immediate: they decide whether this station may
  // be closed at all, and the rules below mean nothing until they pass.
  // `inputRefusals` carries rules the caller checked against disk, such as an
  // improvement id missing from the bin.
  const refusals = [...(inputRefusals ?? [])]
  const refuse = (message) => { refusals.push(message) }
  // Intent before evidence, for the same reason a leg needs one before it
  // opens: a station closed without a stated method was improvised, and the
  // record cannot tell that apart from a station that was planned. This is also
  // the check that makes the route binding rather than advisory, since the work
  // cannot be recorded as done unless someone wrote down what it would be.
  if (compactWhitespace(authorization.station.intent).length < MINIMUM_EVIDENCE) {
    refuse(`Station ${stationId} has no recorded intent. Run desyium plan intent ${ledger.id} --station ${stationId} --intent "<what this station will actually do here>" before doing the work, so what was planned survives being built.\n  This station is responsible for: ${authorization.station.responsibility ?? "(none stated)"}`)
  }

  const statedEvidence = compactWhitespace(evidence)
  if (!statedEvidence) refuse(`Station ${stationId} requires --evidence naming how its exit condition was met.`)

  // Evidence is a sentence a later reader has to be able to check. "x", "done"
  // and "ok" passed, which made the record worthless exactly where it matters:
  // the station closed, the ledger showed complete, and nothing recorded what
  // was actually true. A length floor is crude, but it is the difference
  // between a claim and a keystroke.
  else if (statedEvidence.length < MINIMUM_EVIDENCE) {
    // The old message quoted the rejected value back, which told the reader the
    // shape of a passing one. It names the exit condition instead.
    refuse(`Station ${stationId} needs evidence a later reader can check. State what was done and how it was verified, against this station's exit condition:\n  ${authorization.station.exit ?? "(none declared)"}`)
  }

  // A length floor measures typing, not checking: twenty-six repeated letters
  // cleared it. Evidence has to say something about this station in particular,
  // so it must carry words from the station's own exit condition. A sentence
  // that shares nothing with what the station was for is about something else.
  const exitWords = new Set(compactWhitespace(authorization.station.exit ?? "").toLowerCase().match(/[a-z][a-z-]{4,}/g) ?? [])
  if (statedEvidence.length >= MINIMUM_EVIDENCE && exitWords.size >= MINIMUM_EXIT_OVERLAP) {
    const evidenceWords = new Set(statedEvidence.toLowerCase().match(/[a-z][a-z-]{4,}/g) ?? [])
    const shared = [...exitWords].filter((word) => evidenceWords.has(word))
    if (shared.length < MINIMUM_EXIT_OVERLAP) {
      refuse(`Station ${stationId} needs evidence about this station's own exit condition, which it does not currently mention. State what was done and how it was verified against:\n  ${authorization.station.exit}`)
    }
    // Echoing the exit condition back is not evidence that it was met: the
    // exit says what should be true, the evidence says what was done and how
    // it was checked. So the evidence has to carry words the exit does not.
    const added = [...evidenceWords].filter((word) => !exitWords.has(word))
    if (shared.length >= MINIMUM_EXIT_OVERLAP && added.length < MINIMUM_EXIT_OVERLAP) {
      refuse(`Station ${stationId} restates its exit condition instead of evidencing it. The exit says what should be true; the evidence says what was done and how it was verified. Add that.`)
    }
  }

  // A station whose job is to produce something may legitimately decide it is not
  // needed, but that decision has to be declared, not argued into the evidence
  // prose. A live project's block ledger closed primitive-intent, motion-plan and
  // connection-plan with "deliberately plain", "motion DECLINED" and "no
  // block-transition element is inserted", each a few hundred well-reasoned
  // words, and the plan reported 6 of 7 stations complete while the page had no
  // visual primitive, no motion on that block and no authored seam. The longer
  // and better-argued the prose, the more certainly it passed. So declining is a
  // flag with its own reason, which makes the decline countable, reviewable and
  // visible in the record rather than hidden inside a paragraph.
  // Every artifact a station is supposed to produce. The list held four kinds
  // and so covered 12 of the catalogue's 132 stations; the other 120 could
  // write "nothing is mounted here" into the evidence prose and close, which is
  // the exact loophole this guard was added to shut. The excluded kinds are the
  // ones where the station's output is a judgement rather than a thing built:
  // a validation, an audit, a proof and a contribution decision all legitimately
  // conclude that there is nothing to do, and say so as their result.
  const JUDGEMENT_ARTIFACTS = new Set(["validation", "audit", "proof", "contribution", "intent"])
  const PRODUCING_ARTIFACTS = new Set(["primitive", "experience", "transition", "surface", "theme", "tokens", "css", "component", "block", "page", "layout", "recipe", "motion", "logic", "moodboard", "brief", "doctype", "service", "architecture", "integration"])
  const declineReason = compactWhitespace(declined)
  if (declineReason && declineReason.length < MINIMUM_EVIDENCE) {
    refuse(`Declining this station's ${authorization.station.artifact} requires at least ${MINIMUM_EVIDENCE} characters saying why nothing is needed here, because a decline is the decision most likely to be read later as an oversight.`)
  }
  if (PRODUCING_ARTIFACTS.has(authorization.station.artifact) && !declineReason && DECLINE_PROSE.test(statedEvidence)) {
    refuse(`Station ${stationId} reads as declining its own ${authorization.station.artifact} inside the evidence prose. If nothing is being produced here, say so with --declined "<why nothing is needed>" so the decision is a recorded decline rather than a sentence in a paragraph. If something is being produced, name the owner it is mounted on.`)
  }

  // Checked before the gate, because a gate asks the user to judge a result and
  // the comparison is what makes the result judgeable. Showing one option and
  // asking "is this right?" is not an inspection; it is a confirmation.
  //
  // --declined does not excuse it. Deciding that nothing is needed is a decision
  // among the things that were available, and it is the decision most worth
  // being able to reopen later: a ledger once read 6 of 7 complete while three
  // of those stations had quietly produced nothing. So a declined decision
  // records "none" as the candidate that won against the others, and the reader
  // can see what it beat.
  const selectionCheck = checkSelectionEvidence(authorization.station, selection)
  if (selectionCheck.required && !selectionCheck.satisfied) {
    const preamble = declineReason
      ? `Station ${stationId} declines its ${authorization.station.artifact}. That is a decision, not an exemption: record what it was chosen over, with "none" as the winning candidate.\n`
      : ""
    refuse(preamble + selectionCheck.errors.join("\n"))
  }

  if (authorization.station.gate === "user-inspection" && !gateConfirmed) {
    refuse(`Station ${stationId} gates on user inspection. Show the work, get the user's verdict, then pass --gate-confirmed.`)
  }

  // A gate exists because a machine cannot judge this station. Confirming it
  // without recording what the user said leaves no way to tell a real verdict
  // from an assumed one, which is the only thing the gate was protecting.
  // Every free-text field that stands in for a judgement carries the same floor
  // as evidence. They were unbounded, so "x" satisfied a user verdict, a goal
  // verdict, a decline and an override alike — and the one field that did have
  // a floor was the only one anybody wrote a sentence in.
  //
  // These verdict rules form one chain: each judges the same sentence, so only
  // the first one it breaks is reported, as before.
  const statedGateVerdict = compactWhitespace(gateVerdict)
  if (authorization.station.gate === "user-inspection" && gateConfirmed && classifyGateVerdict(statedGateVerdict) === "continuation") {
    refuse(`Station ${stationId} requires --gate-verdict judging the shown artifact; "${statedGateVerdict}" authorizes proceeding without judging what was shown.`)
  }
  else if (authorization.station.gate === "user-inspection" && gateConfirmed && !saysSomething(statedGateVerdict, MINIMUM_EVIDENCE)) {
    refuse(`Station ${stationId} gates on user inspection, so --gate-confirmed requires --gate-verdict quoting what the user actually said, in at least ${MINIMUM_EVIDENCE} characters. If they have not given a verdict, the gate is not confirmed.`)
  }
  // Requiring a non-empty verdict proved to be a different check than requiring
  // a verdict. A live project's campaign closed ten user-inspection gates on
  // "continue", "its fine continue" and "continue also use processes as
  // learning experience", each of which cleared the emptiness check and none of
  // which judged the thing that was shown. Permission to proceed is not a
  // verdict on the work: it is the answer to a different question, and reading
  // it as approval is how thirty-one stations closed on a product the owner
  // then described as terrible.
  else if (authorization.station.gate === "user-inspection" && gateConfirmed && classifyGateVerdict(statedGateVerdict) === "provisional") {
    refuse(`Station ${stationId} carries an explicitly provisional or unconfirmed verdict. It cannot be recorded as user acceptance: ${statedGateVerdict}`)
  }
  else if (authorization.station.gate === "user-inspection" && gateConfirmed && CONTINUATION_ONLY.test(statedGateVerdict)) {
    refuse(`Station ${stationId} records "${statedGateVerdict}" as the user's verdict, which authorizes proceeding without judging what was shown. Ask what they think of this station's own output and quote that, against:\n  ${authorization.station.exit ?? "(no exit condition declared)"}\nIf they only said to carry on, the gate is not confirmed.`)
  }

  // A verdict naming an unmet concern is a rejection, and a rejection closes
  // nothing. The same campaign closed page-purpose-review as complete on "my
  // concern is that nothing has been changed after going through 31 stations",
  // which is the clearest possible statement that the station had not met its
  // exit condition. The plan then reported 13 of 13 stations complete. Recording
  // it needs its own flag, so a rejection is countable rather than a sentence
  // nobody re-read.
  else if (authorization.station.gate === "user-inspection" && gateConfirmed && REJECTION_PROSE.test(statedGateVerdict)) {
    refuse(`Station ${stationId} records a verdict that reads as a rejection, not an acceptance:\n  "${statedGateVerdict}"\nA rejected station stays pending. Do what the verdict asks, show it again, and take a verdict on the new result. If the concern is genuinely about a different station, quote only what the user said about this one.`)
  }
  // A station that builds something names what it built, and the caller has
  // already checked those paths exist. Prose describing a file is not the file:
  // this is the only check in this function that can tell the difference.
  // Declining is the recorded way to produce nothing, so it is exempt.
  if (FILE_ARTIFACTS.has(authorization.station.artifact) && !declineReason && !(authorization.station.artifacts ?? []).length) {
    refuse(`Station ${stationId} produces a ${authorization.station.artifact}, so it names what it produced before it closes:\n  desyium plan artifact ${ledger.id} --station ${stationId} --path <file> --claim "<what a reader finds there>"\nIf nothing is produced here, say so with --declined.`)
  }
  if (missingArtifacts.length) {
    refuse(`Station ${stationId} names ${missingArtifacts.length} artifact(s) that do not exist:\n${missingArtifacts.map((path) => `  - ${path}`).join("\n")}\nA claim about a file nobody wrote is not evidence.`)
  }

  // A station broken into items closes when the items do. Without this the
  // checklist is advisory, which is how "build the widgets" reported complete
  // with six of twenty built.
  const openItems = (authorization.station.items ?? []).filter((item) => item.status !== "complete")
  if (openItems.length) {
    refuse(`Station ${stationId} names ${authorization.station.items.length} items and ${openItems.length} are still open:\n${openItems.map((item) => `  - ${item.id}`).join("\n")}\nClose each with desyium plan item ${ledger.id} --station ${stationId} --item <id> --evidence "...", or rename the items if the work genuinely changed shape.`)
  }


  const crossCheck = workflow ? crossCheckStation(authorization.station, workflow) : { checkable: false, ready: true, errors: [], blockedBy: [], workflowStation: null }
  const overrideReason = compactWhitespace(override)
  // The override waives the only check that reads the project rather than the
  // prose, so its reason is held to the same floor as the evidence it replaces.
  if (overrideReason && overrideReason.length < MINIMUM_EVIDENCE) {
    refuse(`--evidence-override waives the one check that reads the project rather than the claim about it, so its reason needs at least ${MINIMUM_EVIDENCE} characters naming why the proof genuinely does not apply here.`)
  }
  // The four phases, each answering to the one before it. A station that
  // closes without them did its planning, its building and its judging in one
  // pass, which is the arrangement that produces work nobody argued with.
  // Declining still produces nothing, by saying so, and needs no cycle.
  if (!declineReason) {
    // Evaluation and review are reported together when both are owed; both
    // read the plan, so neither is asked for until there is one.
    if (!authorization.station.plan) {
      refuse(`Station ${stationId} has no recorded approach. Before building, state how this will be done and what it will touch:\n  desyium plan approach ${ledger.id} --station ${stationId} --approach "..." --touches "a; b" --checks "..." --wrong-if "..."`)
    } else {
    if (!authorization.station.evaluation) {
      refuse(`Station ${stationId} has a plan nobody argued against. Evaluate it before closing:\n  desyium plan evaluate ${ledger.id} --station ${stationId} --examined "..." --verdict sound|revise`)
    }
    else if (authorization.station.evaluation.verdict === "revise") {
      refuse(`Station ${stationId} has a plan evaluated as needing revision:\n${authorization.station.evaluation.findings.map((finding) => `  - ${finding}`).join("\n")}\nRevise the approach with --because, then evaluate it again.`)
    }
    if (!authorization.station.review) {
      refuse(`Station ${stationId} has not had its result reviewed against the plan's own checks:\n${authorization.station.plan.checks.map((check) => `  - ${check}`).join("\n")}\n  desyium plan review ${ledger.id} --station ${stationId} --attempted "..." --check "<check>=<what was observed>" --verdict holds|rework`)
    }
    else if (authorization.station.review.verdict === "rework") {
      refuse(`Station ${stationId} was reviewed as needing rework:\n${authorization.station.review.findings.map((finding) => `  - ${finding}`).join("\n")}\nDo the rework and review it again, rather than closing on a result its own review rejected.`)
    }

    // Scope, both directions. Creep is work that reached past the plan;
    // shortfall is work the plan promised and never did. A station that did
    // three of the five things it said it would reads identically to one that
    // did all five, and only this says otherwise.
    const drift = describeScopeDrift(authorization.station)
    if (drift.length) {
      refuse(`Station ${stationId} and its plan came apart:\n${drift.map((line) => `  - ${line}`).join("\n")}`)
    }
    }
  }

  // A blocker is an ordering fact, not a claim to be argued with: the station
  // it names either ran or did not. Only the errors are waivable, so only they
  // have to be answered.
  const reportedFailures = crossCheck.checkable && !crossCheck.ready ? [...crossCheck.errors] : []
  const blockerIds = crossCheck.checkable && !crossCheck.ready ? [...crossCheck.blockedBy] : []
  // The comment above said blockers were not waivable, and the code waived
  // them anyway: once the failures were answered, or when there were none, any
  // override text closed a station whose prerequisite never ran. Measured
  // 2026-12-07: 16 of 30 overrides across the project roots waived nothing but
  // "blocked by" facts. A blocker now has two answers only: run the station it
  // names, or defer it to a later leg of the same campaign whose plan runs it,
  // so the prerequisite is still owed by something that will happen.
  const deferredIds = new Set((deferredBlockers ?? []).map((entry) => entry.blocker))
  const undeferredBlockers = blockerIds.filter((id) => !deferredIds.has(id))
  const reportedBlockers = undeferredBlockers.map((id) => `blocked by ${id}`)
  // An override had to be a reason for something. It was free text, so it
  // waived every failure at once while answering none of them, and nothing
  // downstream could tell which proof had been set aside. It now names the
  // failure it answers, and a reason naming a failure Desyium did not report is
  // refused: an override that does not match the error is an override of
  // something imagined.
  if (overrideReason && reportedFailures.length) {
    const answered = reportedFailures.filter((failure) => overrideReason.toLowerCase().includes(failure.toLowerCase().slice(0, Math.min(24, failure.length))))
    if (!answered.length) {
      refuse(`--evidence-override must name which reported failure it answers, by quoting it, and say why that one does not apply here. Reported:\n${reportedFailures.map((failure) => `  - ${failure}`).join("\n")}`)
    }
    else if (answered.length < reportedFailures.length) {
      const unanswered = reportedFailures.filter((failure) => !answered.includes(failure))
      refuse(`--evidence-override answers ${answered.length} of ${reportedFailures.length} reported failures. The rest are unaddressed:\n${unanswered.map((failure) => `  - ${failure}`).join("\n")}`)
    }
    // A quoted failure is still one ledger's opinion. The same Dysium defect
    // (SystemFileUploader.vue:89) was overridden in three ledgers and never
    // fixed, because each override was private to its station. Tying the
    // waiver to an open issue makes the repeat countable, puts the fix in a
    // queue, and lets the waiver expire when the issue is verified fixed.
    else if (!(waivedIssues ?? []).length) {
      refuse(`--evidence-override waives a failure Desyium measured, so it must cite the open issue that records it: --waive-issue <DYS-… or ISS-… id>.\nFind one with desyium issue list (--shared for Dysium's own defects), or report it first with desyium issue report. Waived:\n${answered.map((failure) => `  - ${failure}`).join("\n")}`)
    }
  }
  if (reportedFailures.length && !overrideReason) {
    const all = [...reportedFailures, ...reportedBlockers]
    refuse(`Station ${stationId} claims evidence, but Desyium does not prove ${crossCheck.workflowStation}:\n${all.map((reason) => `  - ${reason}`).join("\n")}\nDo the work the station names, or, if the proof genuinely does not apply here, pass --evidence-override quoting the failure it answers and --waive-issue naming the open issue that records it.`)
  }
  if (undeferredBlockers.length) {
    refuse(`Station ${stationId} is ${reportedBlockers.join(", ")}. A blocker is an ordering fact, and no override waives it.\nRun ${undeferredBlockers.join(", ")} first, or, when a later leg of this ledger's campaign runs it, pass --defer-blocker ${undeferredBlockers[0]}=<that leg's plan id> so the prerequisite stays owed.`)
  }
  // The four questions. Placed after the structural refusals deliberately: being
  // told to write four sentences before being told you forgot --evidence trains
  // people to resent the check. A station that cannot say what it still fails
  // against has not finished thinking about what it built.
  const stationWithAnswers = { ...authorization.station, answers: answers ?? authorization.station.answers }
  const closing = closingAnswers(stationWithAnswers)
  if (!closing.satisfied) {
    // The flag the caller types, not the internal key. It printed
    // --answer-failsAgainst, which is not a flag this CLI accepts.
    const flagFor = (key) => `--answer-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`
    const asked = closing.missing.map((key) => `  ${flagFor(key)} "..."   ${CLOSING_QUESTIONS[key]}`).join("\n")
    refuse(`Station ${stationId} has not answered what it built. Each needs a real sentence, not a word:\n${asked}`)
  }

  // The artifact this station exists to build, looked for where Desyium writes
  // that kind. Reported by the caller rather than resolved here, because this
  // module does not touch the filesystem.
  if (artifactEvidence?.checkable && !artifactEvidence.satisfied) {
    refuse(`Station ${stationId} claims to have built a ${artifactEvidence.artifact} and ${artifactEvidence.reason}.\nThe artifact belongs at ${artifactEvidence.home}, written by \`${artifactEvidence.owner}\`. A markdown note beside it is not the artifact: no validator reads prose, so the work cannot take part in any later check.\nIf this station genuinely produces nothing, record that with --declined "<why>".`)
  }

  // the owner, 2026-12-15: a second planning viewer and a second planning record
  // were built beside the workspace and the product map, because the station
  // that chose the approach never had to look for what already owned it.
  // validateOwnerSearch throws its own refusal; it is caught so the close can
  // still report every other unmet rule beside it.
  // The blueprint gate (lib/product-map-blueprint.mjs): the caller reads the published
  // map and passes what is still undecided. A waiver goes ahead with its
  // reason on the record; a short one is no reason.
  let blueprintRecord = null
  if (blueprintGate && !declined && !reopen) {
    const waiver = compactWhitespace(blueprintWaiver)
    if (blueprintGate.refusal && waiver.length < 40) refuse(waiver ? `--blueprint-waiver must say why this build cannot wait for the blueprint, in at least 40 characters; got ${JSON.stringify(waiver)}.\n${blueprintGate.refusal}` : blueprintGate.refusal)
    blueprintRecord = { mapRevision: blueprintGate.mapRevision ?? null, totals: blueprintGate.totals ?? null, complete: !blueprintGate.refusal, ...(blueprintGate.refusal && waiver.length >= 40 ? { waiver } : {}) }
  }
  let ownerFound = null
  if (authorization.station.ownerSearch && !declined && !reopen) {
    try { ownerFound = validateOwnerSearch(stationId, ownerSearch ?? {}) } catch (error) { refuse(error.message) }
  }

  // The principles the station was governed by, named from its own route. A
  // station whose principle route resolves and which records nothing from it
  // built against the catalogue by coincidence.
  const stationWithPrinciples = { ...authorization.station, principles: principles ?? authorization.station.principles }
  const accountability = principleAccountability(stationWithPrinciples, principleContext)
  if (principleContext && accountability.unmet.length) {
    refuse(`Station ${stationId} cites a condition it has not answered:\n${accountability.unmet.map((reason) => `  - ${reason}`).join("\n")}`)
  }
  else if (principleContext && !accountability.satisfied) {
    const detail = accountability.unsupported.length
      ? accountability.unsupported.map((reason) => `  - ${reason}`).join("\n")
      : `  - nothing recorded, though the route offers ${accountability.available} invariant(s) and ${accountability.checkable} rejection check(s)`
    refuse(`Station ${stationId} records no principles it was held to:\n${detail}\nRun desyium principles resolve --station ${authorization.station.principleStation}, then pass --applied-invariant and --rejection-check quoting the ones this station actually obeyed and ran.`)
  }

  const improvementList = improvements == null ? [] : Array.isArray(improvements) ? improvements : [improvements]
  const wellFormedImprovement = (id) => typeof id === "string" && /^(IMP|DYI)-[a-f0-9]{12}$/.test(id)
  if (!improvementList.every(wellFormedImprovement)) {
    refuse(`--improvement takes the id of a filed improvement (IMP-… or DYI-…). File it with desyium improve propose first.`)
  }
  const filedImprovements = [...new Set(improvementList.filter(wellFormedImprovement))]
  // The last station is where the goal is answered. Closing it without judging
  // the goal is how work gets called done because the commands ran.
  const isFinal = authorization.station.order === ledger.stations.length
  const goal = ledger.goal ?? null
  if (isFinal && goal) {
    if (goalMet === null) {
      refuse(`Station ${stationId} is the final station. Judge the goal against its criteria and pass --goal-met or --goal-unmet:\n${goal.succeedsWhen.map((criterion) => `  - ${criterion}`).join("\n")}`)
    }
    if (!saysSomething(goalVerdict, MINIMUM_EVIDENCE)) refuse(`Judging the goal requires --goal-verdict stating, against the criteria, what is now true, in at least ${MINIMUM_EVIDENCE} characters.`)
    // Dysium improves only if the work that uses it says where it fell short.
    // Asked as an optional habit, nobody did: across 41 project roots there
    // was a problem register and no place at all for "this could have been
    // faster or planned better". The goal verdict is the one moment every
    // piece of work passes through, so the question is asked there and the
    // work cannot be called done without an answer: improvements filed in
    // the bin, or a stated scan of what was compared and found adequate.
    // A planning miss is, by definition, something Dysium's planning could
    // have caught, so a scan saying nothing could have been better is not an
    // answer while one is recorded.
    const misses = ledger.planningMisses ?? []
    if (misses.length && !filedImprovements.length) {
      refuse(`Station ${stationId} closes a goal with ${misses.length} planning miss(es) recorded:\n${misses.map((miss) => `  - ${miss.foundBy} found what ${miss.missedBy} should have decided: ${miss.finding}`).join("\n")}\nFile how planning would have caught them (desyium improve propose --kind planning ...) and cite it with --improvement.`)
    }
    else if (!filedImprovements.length && !saysSomething(improvementScan, MINIMUM_EVIDENCE)) {
      refuse(`Station ${stationId} closes the work's goal, so it also answers whether Dysium could have done this better.\n  File each improvement first (desyium improve propose --kind <time|planning|quality|reuse|coverage|correctness> --summary ... --saves ... --where ... --evidence ..., with --shared when Dysium itself should change) and pass --improvement <id> for each,\n  or pass --improvement-scan "<which Dysium capabilities, plans or checks this work leaned on or skipped, and why none of them would have saved time or planned it better>".`)
    }
  }
  // Every rule above was collected rather than thrown, so one refusal names
  // all of them. Closing used to take four to seven commands because each rule
  // surfaced only after the previous one was fixed (DYI-8b37eb54703f).
  if (refusals.length) throw closingRefusal(stationId, refusals)
  return {
    ...ledger,
    goal: isFinal && goal && goalMet !== null ? { ...goal, met: goalMet, verdict: compactWhitespace(goalVerdict) } : goal,
    stations: ledger.stations.map((station) => station.id === stationId
      ? {
        ...station,
        status: "complete",
        evidence: compactWhitespace(evidence),
        // Recorded on the station so an overridden proof stays visible later.
        proof: crossCheck.checkable ? { workflowStation: crossCheck.workflowStation, ready: crossCheck.ready } : null,
        evidenceOverride: overrideReason || null,
        // Which open issues the override leaned on, and which blockers a later
        // leg now owes, so an expired waiver or an unpaid deferral can be found.
        waivedIssues: reportedFailures.length && overrideReason ? [...new Set(waivedIssues ?? [])] : [],
        deferredBlockers: (deferredBlockers ?? []).filter((entry) => blockerIds.includes(entry.blocker)),
        // A station that produced nothing says so in its own field, so a later
        // reader and `desyium doctor` can count the declines instead of reading
        // every paragraph to discover the page has no primitives on it.
        declined: declineReason || null,
        // The existing owner this decision extends, or the search that found none.
        ownerFound: ownerFound ?? station.ownerFound ?? null,
        ...(blueprintRecord ? { blueprint: blueprintRecord } : {}),
        // The comparison that produced this decision, kept on the station so a
        // later reader can reopen it. A decision whose alternatives are not
        // recorded cannot be argued with; it can only be accepted.
        selection: selectionCheck.required && selectionCheck.satisfied
          ? { id: selection.id, chosen: selection.chosen, candidates: selection.candidates.length, setAside: selection.candidates.filter((candidate) => candidate.id !== selection.chosen).map((candidate) => candidate.id) }
          : null,
        // What the user said, kept beside the evidence, so a later reader can
        // tell a given verdict from an assumed one.
        gateVerdict: authorization.station.gate === "user-inspection" ? compactWhitespace(gateVerdict) : null,
        // What governed it and what it still does not do, kept as fields so a
        // later reader counts them instead of re-reading every paragraph.
        principles: principleContext
          ? { routes: principleContext.routes, appliedInvariants: accountability.applied, rejectionChecks: accountability.checked, conditionResults: accountability.results, conditionGaps: accountability.gaps }
          : (stationWithPrinciples.principles ?? null),
        answers: closing.answers,
        // Improvements the work noticed, by id, and the scan stated when none
        // were found, so a later reader can see the question was asked.
        improvements: filedImprovements.length ? filedImprovements : (station.improvements ?? []),
        improvementScan: compactWhitespace(improvementScan) || null,
        // Where the artifact was found, so a later reader does not have to
        // re-derive it from the evidence prose.
        artifactEvidence: artifactEvidence?.checkable ? { artifact: artifactEvidence.artifact, home: artifactEvidence.home, found: artifactEvidence.found } : null,
        completedAt: new Date().toISOString(),
        ...(questionClosure.bound ? { questionClosure: { ...questionClosure, checkedAt: new Date().toISOString() } } : {}),
      }
      : station),
  }
}

export const summarizeLedger = (ledger) => {
  const stations = ledger?.stations ?? []
  const complete = stations.filter((station) => station.status === "complete")
  return {
    id: ledger?.id,
    planId: ledger?.planId,
    request: ledger?.request,
    complete: complete.length,
    total: stations.length,
    finished: complete.length === stations.length,
    nextStation: stations.find((station) => station.status === "pending")?.id ?? null,
    ready: readyStations(ledger),
    goal: ledger?.goal?.outcome ?? null,
    goalMet: ledger?.goal?.met ?? null,
    goalVerdict: ledger?.goal?.verdict ?? null,
    // What this plan decided not to build. A ledger reading 6 of 7 complete told
    // nobody that three of those six produced no primitive, no motion and no
    // authored seam, so "progress" and "a page with visual work on it" came
    // apart with nothing reporting the gap.
    declined: complete.filter((station) => station.declined).map((station) => ({ station: station.id, reason: station.declined })),
    // A station closed over a failing proof is not the same as one closed on a
    // passing proof, and the summary said nothing about the difference. A
    // reader counting 7 of 7 could not see that three of them waived a check.
    overridden: complete.filter((station) => station.evidenceOverride).map((station) => ({ station: station.id, waived: station.proof?.workflowStation ?? null, reason: station.evidenceOverride })),
    // Stations the system cannot check at all, named rather than silently
    // counted as proven.
    unproven: complete.filter((station) => station.proof === null && !station.declined).map((station) => station.id),
    // Rejections the user gave that a later pass answered. A station that took
    // four attempts is not the same as one that took one.
    reworked: stations.filter((station) => (station.gateFeedback ?? []).length).map((station) => ({ station: station.id, rejections: station.gateFeedback.length })),
    // Gates decided in the user's absence so the build could go on. Each is
    // still owed to them, and the stations after it were built on this.
    provisional: stations.filter((station) => station.status === "provisional").map((station) => ({ station: station.id, ...station.provisional })),
    // The cycle, per station: how far each got, how many times its plan was
    // argued down, and what its scope did. A progress count says how many
    // stations closed; this says what happened inside them.
    cycle: stations.filter((station) => station.plan || station.evaluation || station.review).map(summarizeCycle),
    // Work recorded as owed and not yet picked up by anything. Deferring is
    // legitimate; losing the deferral is the defect.
    deferred: stations.flatMap((station) => (station.extensions ?? []).filter((entry) => entry.disposition === "deferred").map((entry) => ({ station: station.id, item: entry.item, because: entry.because }))),
    // Per-item progress, so a station covering twenty things reports as twenty
    // things rather than as one pending checkbox.
    items: stations.filter((station) => (station.items ?? []).length).map((station) => ({
      station: station.id,
      complete: station.items.filter((item) => item.status === "complete").length,
      total: station.items.length,
      open: station.items.filter((item) => item.status !== "complete").map((item) => item.id),
    })),
  }
}


// =============================================================================
// region CAMPAIGN PLANNING
// =============================================================================

// A campaign is the whole route to a production result, written down before any
// of it runs. One work plan is one leg of that route. Without this, a request
// like "redo the entire website properly" had nowhere to live: the router picked
// the single best-matching plan, that plan ran its stations, and everything the
// request also needed was lost because nothing had recorded that it was owed.
//
// The rule the campaign exists to enforce: a foundation gap is never a reason to
// narrow the request. When the ask is features and the design system is absent,
// the design system becomes an earlier leg of the same campaign and the features
// leg is recorded with the intent that produced it, so depth at the foundation
// costs nothing at the top.

// Short enough that a real sentence always clears it, long enough that "done",
// "ok" and "x" never do.
const MINIMUM_EVIDENCE = 24
// How many of the exit condition's own content words the evidence must share.
// Two is enough to tie the claim to this station without becoming a
// keyword-matching game that rewards pasting the exit string back.
const MINIMUM_EXIT_OVERLAP = 2
// A length floor measures typing, so padding clears it. These two tests look
// at what the words are. Filler that says nothing about the work, and prose
// whose vocabulary is too thin for its length, are the two shapes a
// minimum-to-pass answer takes.
const EMPTY_PROSE = /^(?:\W|\b(?:it|is|was|were|the|a|an|and|or|but|not|as|so|good|bad|better|worse|best|nice|fine|ok|okay|yes|no|sure|done|other|one|this|that|thing|much|very|really|quite|more|less|same|right|correct|verified|checked|complete|completed|for|of|to|in|on|with|here|there|x+)\b)+$/i
const contentWords = (value) => new Set(`${value ?? ""}`.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [])
const saysSomething = (value, minimum) => {
  const text = compactWhitespace(value)
  if (text.length < minimum) return false
  if (EMPTY_PROSE.test(text)) return false
  return contentWords(text).size >= Math.max(4, Math.floor(text.length / 14))
}
// Artifacts whose output is a file somebody can open. A brief, a moodboard and
// an architecture are decisions recorded as structured data and validated by
// their own schemas; a block, a stylesheet or a doctype is a file, and a
// station that claims to have written one can be asked which one. This is the
// only requirement in the module that reaches the filesystem.
const FILE_ARTIFACTS = new Set(["css", "component", "block", "page", "primitive", "recipe", "surface", "theme", "tokens", "doctype", "service", "transition", "experience"])
// The same floor for each closing answer. A length floor measures typing rather
// than thinking, which is why there are four separate questions instead of one
// longer field: the shape of the record is what makes an unanswered question
// visible, not the word count.
const MINIMUM_ANSWER = 24
// Verdicts that grant permission to proceed without judging anything. Each one
// of these closed a real user-inspection gate. Matched against the whole
// verdict, not inside it: "continue, but the figures are wrong" is a judgement
// and passes, while "continue" alone does not.
const CONTINUATION_WORDS = String.raw`yes|ok|okay|sure|fine|cool|good|great|right|its fine|it's fine|that's fine|thats fine|looks fine|seems fine|all good|no concerns|approved|accept|accepted|proceed|continue|carry on|go ahead|go on|next|keep going|move on|sounds good|no problem|np|k`
// An instruction about how the agent should work in future is not a verdict on
// what was shown either, and attaching one to "continue" made the verdict long
// enough to look substantive. "continue also use processes as learning
// experience for all other sessions" closed three architecture gates.
const PROCESS_INSTRUCTION = String.raw`(?:and |also |plus )?(?:use|apply|remember|record|keep|note)\b[^.;]*?\b(?:process(?:es)?|learning|lesson|memory|sessions?|future|going forward|everywhere|globally|next time)\b[^.;]*`
const CONTINUATION_ONLY = new RegExp(String.raw`^(?:(?:${CONTINUATION_WORDS}|${PROCESS_INSTRUCTION})\b[\s,.;!-]*)+$`, "i")
// Phrasings that mean "the user rejected this". A gate confirmed on one of
// these recorded a rejection as an acceptance.
const REJECTION_PROSE = /\b(?:my concern is|i(?:'m| am) concerned|nothing has (?:been )?changed|hate|terrible|awful|makes no sense|doesn'?t make (?:any )?sense|does not make (?:any )?sense|not what i (?:want|asked)|isn'?t what i (?:want|asked)|is not what i (?:want|asked)|wasn'?t implemented|was not implemented|not implemented|doesn'?t work|does not work|still (?:wrong|broken|bad)|reject(?:ed)?|start over|redo it|bland|where is the|why (?:the )?(?:fuck|hell))\b/i
const PROVISIONAL_VERDICT = /\b(?:unconfirmed|provisional|proceed[- ]authoriz(?:ation|ed)|not (?:(?:an?|content|user|visual|actual|final|design)[ -])*(?:approval|approved|acceptance|verdict)|no (?:actual |user )?verdict)\b/i

export const classifyGateVerdict = (value) => {
  const text = compactWhitespace(value)
  if (!text) return "missing"
  if (PROVISIONAL_VERDICT.test(text)) return "provisional"
  if (CONTINUATION_ONLY.test(text)) return "continuation"
  if (REJECTION_PROSE.test(text)) return "rejection"
  return "substantive"
}
// Phrasings that mean "this station produced nothing". They are legitimate
// decisions and illegitimate as a quiet sentence inside evidence for a station
// whose artifact is the thing being skipped.
const DECLINE_PROSE = /\b(deliberately plain|no primitive is mounted|mounts? no primitive|without a primitive|motion declined|declined motion|no motion|motion is declined|deliberately still|no block-transition|no transition is inserted|not inserted|nothing is mounted|no primitive layer|declines? (?:any|all|every)?\s*(?:primitive|motion|transition))\b/i


export const campaignPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/campaign/${id}.json`)

// Every workflow station a finished product must pass, in order. A campaign is
// complete when each of these is claimed by one of its legs; a station no leg
// claims is a hole in the route, reported rather than discovered later.
//
// The three backend stations are here for the reason the rest are: a request
// that names features and never says "architecture" still needs a data model,
// and the words in a request cannot be trusted to ask for one. Deciding by
// signal is what routed an app build into a website plan. A project with no
// server side still passes them: stated-capability records that there is no
// server-side capability, and the remaining two close against that decision.
// ponytail: one spine for every product. If a pure-static campaign ever finds
// these three stations to be dead weight rather than a recorded decision, split
// this into a website spine and an application spine and have `campaign route`
// take the kind explicitly, never infer it from the request text.
export const PRODUCTION_STATIONS = [
  "project-orientation",
  "planning-intake",
  // the system builder (catalogue/blueprint-method/2.json): the system is
  // planned in the published map before its data, units and pages are built.
  "system-builder",
  "brand-discovery",
  "brand-interpretation",
  "complete-theme",
  "executable-foundation",
  "component-primitive-selection",
  "foundation-proof",
  "business-logic",
  "frappe-backend",
  "page-block-architecture",
  "block-production",
  "cross-block-composition",
  "experience-production",
  "context-restoration",
  "product-validation",
  "design-acceptance",
  "contribution-decision",
]

// What a website owes instead of a system. A system is the structure around
// data and a website the structure around a message (the owner, 2026-12-19), so a
// website's planning station is the website builder and it has no data model to
// build; a project that is both owes both. The kind is `--kind`, else what the
// project's published map already holds, else read from the request, and the
// route says which, so a wrong reading is seen and overruled.
const SYSTEM_ONLY_STATIONS = ["system-builder", "business-logic", "frappe-backend"]
const SPINE = PRODUCTION_STATIONS.flatMap((station) => station === "system-builder" ? [station, "website-builder"] : [station])
export const PRODUCT_KINDS = ["system", "website", "both"]
export const productionStations = (kind = "system") => kind === "both" ? SPINE : kind === "website" ? SPINE.filter((station) => !SYSTEM_ONLY_STATIONS.includes(station)) : PRODUCTION_STATIONS
const WEBSITE_WORDS = /\b(?:web ?sites?|landing pages?|portfolio|marketing (?:site|pages?))\b/i
const SYSTEM_WORDS = /\b(?:apps?|application|systems?|dashboards?|portal|back ?end|data ?base|data model|doctypes?|records?|log ?in|sign ?in|accounts?|permissions?|bookings?|invoices?|admin|manage|track|users? can|features?)\b/i
export const productKindOf = (request) => WEBSITE_WORDS.test(request ?? "") && !SYSTEM_WORDS.test(request) ? "website" : "system"

// Which stations each plan actually covers, read from the plan rather than
// declared twice, so a plan that gains a station gains it here too.
export const planCoverage = (plan) => [...new Set((plan?.stations ?? []).map((station) => station.principleStation).filter(Boolean))]

// A station that only checks work already done. Nearly every plan ends at one,
// so a proof station says nothing about where a leg belongs in the route: it is
// the same station whether the leg produced a data model or a finished page.
const PROOF_STATIONS = new Set(["foundation-proof", "product-validation"])

// A leg is ordered by the LAST station it PRODUCES something at, so a leg whose
// work is finished by the data model does not wait behind a leg that runs all
// the way to acceptance. Ranking by the earliest station instead put a broad plan
// first purely because it opened at project-orientation, which is how pages came
// to be ordered ahead of the data model they read from.
//
// Proof stations are excluded because they are not production. Counting them
// ranked application-architecture on product-validation, its own architecture
// proof, which sorted the requested foundation leg BELOW the page legs that read
// from its contracts: exactly the inversion this ranking exists to prevent. A
// leg that proves and nothing else keeps its proof stations, because for that leg
// checking is the work.
//
// Legs are ranked on the stations THIS campaign assigned them, not on everything
// their plan could cover, because a station another leg already claimed is not
// this leg's obligation and must not drag its position.
const legRank = (covers) => {
  const producing = covers.filter((station) => !PROOF_STATIONS.has(station))
  const ranked = (producing.length ? producing : covers).map((station) => SPINE.indexOf(station)).filter((index) => index >= 0)
  return ranked.length ? Math.max(...ranked) : SPINE.length
}

// The request named one plan; this finds every other plan the campaign needs to
// reach production, and says which station each was pulled in for. A leg carries
// `becauseOf` so a later reader knows it is owed by the original request, not
// added on a whim.
export const planCampaign = (catalogue, { request = "", family = null, verb = null, planIds = [], kind: asked = null, stations: given = null } = {}) => {
  if (asked && !PRODUCT_KINDS.includes(asked)) throw new Error(`Unknown product kind ${asked}. Use ${PRODUCT_KINDS.join(", ")}.`)
  const ready = (catalogue?.workPlans ?? []).filter((plan) => plan.status === "ready")
  const byId = new Map(ready.map((plan) => [plan.id, plan]))
  const requested = planIds.length
    ? planIds.map((id) => {
        const plan = byId.get(id)
        if (!plan) throw new Error(`Unknown work plan: ${id}. Run desyium plan list.`)
        return plan
      })
    : (() => {
        /*
         * Every plan the request genuinely matched, not just the winner.
         *
         * selectWorkPlan already scores all of them and already knows which are
         * contested, and this took `scored[0]` alone — so a request naming four
         * distinct jobs ("colour every money figure; set budgets in rands; add
         * AI categorisation; read a Gmail mailbox") came back as
         * "theme-correction is a bounded plan" with the other three silently
         * gone. A router that reports one job for a four-job request is not
         * scoping the work down, it is dropping it.
         */
        const selection = selectWorkPlan(catalogue, { request, family, verb })
        const matched = selection.ambiguous.length
          ? selection.ambiguous.map((id) => byId.get(id)).filter(Boolean)
          : [selection.selected?.plan].filter(Boolean)
        return matched
      })()

  // A plan the caller or the request named brings its own kind with it.
  const named = (id) => requested.some((plan) => plan.id === id)
  const website = named("website-architecture") || productKindOf(request) === "website"
  const system = named("application-architecture") || !website
  const kind = asked ?? (website && system ? "both" : website ? "website" : "system")
  // On a website, the request's architecture words mean the website's own.
  if (kind === "website" && !planIds.length && named("application-architecture")) {
    const swap = byId.get("website-architecture")
    requested.splice(requested.findIndex((plan) => plan.id === "application-architecture"), 1, ...(named("website-architecture") || !swap ? [] : [swap]))
  }
  const stations = given ?? productionStations(kind)

  // Gap-filling starts from what the request asked for. With no seed it would
  // reconstruct the entire production spine from nothing, which made every
  // request look identical: "make the hero button bigger" returned the same
  // four legs as "rebuild the whole product". A request that matches no plan is
  // not a campaign, and the caller is told so rather than handed a route it
  // never asked for.
  if (!requested.length) return { legs: [], uncovered: [], reason: "No work plan matches this request, so there is no product to route. Pass --plan <id,id> from desyium plan list, or treat it as a bounded correction." }

  // Only a product-scoped seed is expanded to the whole production spine. A
  // bounded plan does one job on a product that already exists, so gap-filling
  // behind it would turn "add a screen reader label to the nav" into a five-leg
  // rebuild and "the theme is bad" into a full redesign. An explicit --plan
  // list is always honoured, because that caller has already decided.
  // One bounded plan is one job, and gap-filling behind it would turn "add a
  // screen reader label to the nav" into a five-leg rebuild. SEVERAL bounded
  // plans is a different thing: the request asked for several jobs, and naming
  // only the first discards the rest. That is how a request covering a theme
  // rule, a logic change and two capabilities that do not exist yet was
  // reported as "theme-correction is a bounded plan" — three quarters of it
  // silently dropped, with nothing saying so.
  if (!planIds.length && !requested.some((plan) => plan.scope === "product")) {
    if (requested.length === 1) {
      return { legs: [], uncovered: [], reason: `${requested[0].id} is a bounded plan: it does one job on a product that already exists. Run it as a work plan with desyium plan work, or pass --plan to force a campaign.` }
    }
    // Routed as its own legs, in the order the plans were matched, without the
    // production spine a product-scoped seed would pull in.
    const boundedLegs = requested.map((plan) => ({
      planId: plan.id,
      covers: planCoverage(plan).filter((station) => stations.includes(station)),
      becauseOf: "requested",
    }))
    return {
      legs: boundedLegs,
      uncovered: [],
      reason: `This request asked for ${requested.length} distinct jobs: ${requested.map((plan) => plan.id).join(", ")}. Each is routed as its own leg. No production spine was added, because none of them is product-scoped.`,
    }
  }

  const legs = requested.map((plan) => ({ planId: plan.id, covers: planCoverage(plan).filter((station) => stations.includes(station)), becauseOf: "requested" }))
  const claimed = new Set(legs.flatMap((leg) => leg.covers))

  // A station nothing claims is filled by the plan that covers the most of what
  // is still unclaimed. Choosing by remaining coverage rather than by score
  // keeps the campaign short without letting it skip a station.
  let remaining = stations.filter((station) => !claimed.has(station))
  while (remaining.length) {
    const best = ready
      .filter((plan) => !legs.some((leg) => leg.planId === plan.id))
      .map((plan) => ({ plan, fills: planCoverage(plan).filter((station) => remaining.includes(station)) }))
      .filter((entry) => entry.fills.length)
      .sort((left, right) => right.fills.length - left.fills.length || left.plan.id.localeCompare(right.plan.id))[0]
    if (!best) break
    legs.push({ planId: best.plan.id, covers: best.fills, becauseOf: `covers ${best.fills.join(", ")}` })
    for (const station of best.fills) claimed.add(station)
    remaining = stations.filter((station) => !claimed.has(station))
  }

  legs.sort((left, right) => legRank(left.covers) - legRank(right.covers) || left.planId.localeCompare(right.planId))
  return {
    kind,
    legs: legs.map((leg, index) => ({ order: index + 1, ...leg })),
    // An unreachable station is reported, never silently dropped. It is the one
    // thing that makes "every step" a checkable claim instead of a promise.
    uncovered: remaining,
  }
}

// A leg was identified by its plan, so a campaign could not hold the same plan
// twice: "add five pages" had to become one new-page leg and four pages nobody
// recorded. A leg is now identified by plan plus the subject it runs against,
// so five pages are five legs that each carry their own intent, ledger and
// completion. A leg with no subject keys on the plan alone, which is what every
// existing campaign already is.
export const legKey = (leg) => (leg?.subject ? `${leg.planId}#${compactWhitespace(leg.subject)}` : leg?.planId)

// Callers name a leg by its key, or by plan alone when only one leg runs that
// plan. A bare plan id that matches several legs is ambiguous and resolves to
// nothing, so the caller is told to name the subject rather than silently
// getting whichever one came first.
const findLeg = (campaign, reference) => {
  const legs = campaign?.legs ?? []
  const exact = legs.find((leg) => legKey(leg) === reference)
  if (exact) return exact
  const byPlan = legs.filter((leg) => leg.planId === reference)
  return byPlan.length === 1 ? byPlan[0] : undefined
}

export const buildCampaign = ({ id, request, goal, legs, uncovered = [], catalogue = null, intakeProof = null }) => {
  const normalizedRequest = compactWhitespace(request)
  if (!normalizedRequest) throw new Error("campaign requires --request.")
  if (!goal?.outcome) throw new Error("campaign requires a goal. Pass --goal with the outcome and at least one --succeeds-when criterion.")
  if (!legs?.length) throw new Error("campaign requires at least one leg.")
  // The second creation path, found by the same analysis that found the
  // first. `campaign route` prints "intake required" for a request and
  // `campaign create` then writes its legs for that same text, so closing
  // only the work-plan path left a door of exactly the same shape open
  // beside it. A campaign commits to more stations than a work plan, so an
  // unsplit request costs more here, not less.
  //
  // problem-intake as a leg is how a campaign complies: the split happens
  // first and the remaining legs follow it.
  if (catalogue && !legs.some((leg) => leg.planId === "problem-intake")) {
    const intake = requiresIntake(catalogue, { request: normalizedRequest })
    if (intake.required && !intakeProof) {
      throw new Error(`This campaign cannot open for this request: ${intake.because}. Put problem-intake first as a leg, run it as its own work and pass the closed ledger as proof, or open problem-intake instead.`)
    }
  }
  return {
    schemaVersion: 1,
    id,
    request: normalizedRequest,
    goal,
    openedAt: new Date().toISOString(),
    uncovered,
    legs: legs.map((leg) => ({
      ...leg,
      status: "pending",
      // A leg records the ledger that ran it, so the campaign file alone is
      // enough to resume: what was done, what is next, and what it was for.
      workId: null,
      // Intent written before the leg runs is the whole point. "Keep a memory of
      // the logic as the next step with exactly how it will do it" is this
      // field: the reasoning survives the wait, so a leg deferred behind the
      // foundation is not a leg reinvented later.
      intent: leg.intent ?? null,
      completedAt: null,
    })),
  }
}

export const validateCampaign = (campaign) => {
  const errors = []
  if (campaign?.schemaVersion !== 1) errors.push("campaign: schemaVersion must be 1")
  if (!idPattern.test(campaign?.id ?? "")) errors.push(`Invalid campaign id: ${campaign?.id}`)
  if (!campaign?.request) errors.push(`${campaign?.id}: request is required`)
  if (!campaign?.goal?.outcome) errors.push(`${campaign?.id}: goal.outcome is required`)
  if (!Array.isArray(campaign?.goal?.succeedsWhen) || !campaign.goal.succeedsWhen.length) errors.push(`${campaign?.id}: goal.succeedsWhen requires at least one criterion`)
  if (!Array.isArray(campaign?.legs) || !campaign.legs.length) errors.push(`${campaign?.id}: at least one leg is required`)
  const seen = new Set()
  for (const leg of campaign?.legs ?? []) {
    if (!idPattern.test(leg?.planId ?? "")) errors.push(`${campaign?.id}: invalid leg planId ${leg?.planId}`)
    const key = legKey(leg)
    // Two legs running the same plan against the same subject are the same leg
    // recorded twice. Two legs running it against different subjects are the
    // five pages the campaign previously could not express.
    if (seen.has(key)) errors.push(`${campaign?.id}: duplicate leg ${key}. If these are different subjects, give each a --subject so the campaign can tell them apart.`)
    seen.add(key)
    if (!["pending", "running", "complete"].includes(leg?.status)) errors.push(`${campaign?.id}: leg ${leg?.planId} status must be pending, running, or complete`)
  }
  return errors
}

export const loadCampaign = async (projectRoot, id) => {
  const path = campaignPath(projectRoot, id)
  if (!await exists(path)) return null
  return readJson(path)
}

export const loadCampaigns = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/campaign")
  if (!await exists(root)) return []
  const files = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => entry.name).sort()
  const campaigns = []
  for (const file of files) campaigns.push(await readJson(resolve(root, file)))
  return campaigns
}

// One unreadable campaign file must not make every other campaign vanish from
// resume, the same hole the work ledgers had until 0a3593a. Readable campaigns
// are returned; the broken one is named with its error so it can be repaired.
export const inspectCampaignFiles = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/campaign")
  if (!await exists(root)) return { campaigns: [], errors: [] }
  const files = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith(".json")).map((entry) => entry.name).sort()
  const campaigns = [], errors = []
  for (const file of files) {
    try {
      const campaign = await readJson(resolve(root, file))
      const validation = validateCampaign(campaign)
      if (validation.length) errors.push({ file, id: campaign?.id ?? null, errors: validation })
      else campaigns.push(campaign)
    } catch (error) { errors.push({ file, id: null, errors: [error.message] }) }
  }
  return { campaigns, errors }
}

// A record carries the revision it was read at, so a save can tell "replacing the
// version I loaded" from "overwriting someone else's work". `force` only ever
// meant "a file is already there", which every call after the first has to pass,
// so it never protected anything. Two sessions each recording intent on a
// different leg of one campaign lost the first session's method silently.
const nextRevision = (record) => (Number.isInteger(record?.revision) ? record.revision : 0) + 1

const assertNotStale = (stored, incoming, kind) => {
  if (!stored) return
  const storedRevision = Number.isInteger(stored.revision) ? stored.revision : 0
  const incomingRevision = Number.isInteger(incoming.revision) ? incoming.revision : 0
  if (storedRevision > incomingRevision) {
    throw new Error(`${kind} ${incoming.id} changed on disk since it was read (stored revision ${storedRevision}, yours ${incomingRevision}). Another session has written to it. Reload it, apply your change to that version, and save again, rather than replacing work you have not seen.`)
  }
}

export const saveCampaign = async (projectRoot, campaign, { force = false } = {}) => {
  const errors = validateCampaign(campaign)
  if (errors.length) throw new Error(errors.join("\n"))
  const path = campaignPath(projectRoot, campaign.id)
  const present = await exists(path)
  if (present && !force) throw new Error(`Campaign already exists: ${campaign.id}. Pass --force to replace it.`)
  if (present) assertNotStale(await readJson(path).catch(() => null), campaign, "Campaign")
  await writeJson(path, { ...campaign, revision: nextRevision(campaign) })
  return path
}

// A leg may only open once every earlier leg is complete, for the same reason a
// station may only run once its predecessors are: the foundation legs are first
// precisely so the later ones inherit a real foundation.
// Planning is the exception. A later leg deciding what it will build reads the
// campaign, not the earlier legs' output, so it may open while they run: every
// leg can plan at once. Its build and check stations still wait for the legs
// before it (foundationBlockers), and so does closing it. Before this a leg
// could not even be planned until every leg before it had finished, so a
// campaign planned one leg, built it, then started planning the next.
export const authorizeLeg = (campaign, planId, { forPlanning = false } = {}) => {
  const leg = findLeg(campaign, planId)
  if (!leg) return { authorized: false, leg: null, blockedBy: [], reason: `Campaign ${campaign?.id} has no leg ${planId}.` }
  const blockedBy = (campaign.legs ?? []).filter((entry) => entry.order < leg.order && entry.status !== "complete").map((entry) => entry.planId)
  if (forPlanning) return { authorized: true, leg, blockedBy, planningOnly: blockedBy.length > 0, reason: null }
  if (blockedBy.length) return { authorized: false, leg, blockedBy, reason: `Leg ${planId} is blocked by unfinished earlier legs: ${blockedBy.join(", ")}. A later leg built on an unfinished foundation is the failure the campaign exists to prevent.` }
  return { authorized: true, leg, blockedBy: [], reason: null }
}

// Writing the intent is a separate act from running the leg, so the reasoning
// can be recorded while it is fresh and read back when the leg finally opens.
export const recordLegIntent = (campaign, planId, intent) => {
  const normalized = compactWhitespace(intent)
  if (!normalized) throw new Error("Recording intent requires --intent stating exactly how this leg will be carried out.")
  const leg = findLeg(campaign, planId)
  if (!leg) throw new Error(`Campaign ${campaign?.id} has no leg ${planId}.`)
  return { ...campaign, legs: campaign.legs.map((entry) => (legKey(entry) === legKey(leg) ? { ...entry, intent: normalized } : entry)) }
}

// A station's method, written before it opens. The leg already carries one of
// these; a leg is four to thirteen stations long, so a single paragraph for all
// of them is where "we will decide that later" hides.
// What a station says it produced, named so a later reader can open it. Every
// check in this module reads the prose about the work; this is the one field
// that points at the work. A path that does not exist is a claim about a file
// nobody wrote, which is the difference between "I built the widget" and a
// widget.
export const recordStationArtifact = (ledger, stationId, { path, claim } = {}) => {
  const station = (ledger?.stations ?? []).find((entry) => entry.id === stationId)
  if (!station) throw new Error(`Work plan ${ledger?.planId} has no station ${stationId}.`)
  const named = compactWhitespace(path)
  if (!named) throw new Error("Recording an artifact requires --path naming the file this station produced or changed.")
  const stated = compactWhitespace(claim)
  if (stated.length < MINIMUM_EVIDENCE) throw new Error(`Recording an artifact requires --claim stating, in at least ${MINIMUM_EVIDENCE} characters, what a reader should find in ${named}.`)
  return {
    ...ledger,
    stations: ledger.stations.map((entry) => entry.id === stationId
      ? { ...entry, artifacts: [...(entry.artifacts ?? []).filter((item) => item.path !== named), { path: named, claim: stated }] }
      : entry),
  }
}

// A station is one unit of work no matter how much it covers, so "build the
// widgets" closed on one sentence whether it meant three widgets or twenty, and
// per-item quality had nowhere to live. Naming the items turns the station into
// a checklist that counts: each item carries its own evidence, and the station
// cannot close while any of them is open.
//
// This is deliberately not a nested ledger. A sub-ledger would need its own
// plan, intent, gate and goal, and the thing that was missing was never a
// second route; it was somewhere to say that item 14 of 20 has not been done.
export const recordStationItems = (ledger, stationId, items) => {
  const station = (ledger?.stations ?? []).find((entry) => entry.id === stationId)
  if (!station) throw new Error(`Work plan ${ledger?.planId} has no station ${stationId}.`)
  if (station.status === "complete") throw new Error(`Station ${stationId} is already complete; naming its items now would describe work that is already recorded as done.`)
  const named = items.map(compactWhitespace).filter(Boolean)
  if (named.length < 2) throw new Error(`Breaking ${stationId} into items needs at least two of them, separated with ";". One item is the station.`)
  // An item id is a handle the station closes one at a time, so it has to stay
  // one token. Measured on a real project's intake: two problems written as
  // measured sentences were split on the semicolons inside their own prose and
  // recorded as five items, three of them sentence fragments with no problem
  // in them. The same separator defect has bitten this system before with
  // principles. Refusing a prose-length id is the fix; the measurement belongs
  // in the item's evidence when it closes, not in its name.
  const prose = named.filter((id) => id.length > 80 || /[.!?]\s/.test(id) || id.split(/\s+/).length > 12)
  if (prose.length) throw new Error(`An item id is a short handle, not a sentence, because the station closes one item at a time and ";" inside prose splits it: ${prose.map((id) => JSON.stringify(id.slice(0, 48) + (id.length > 48 ? "..." : ""))).join(", ")}. Use ids like "desk-iterates-without-a-bound" and put the measurement in --evidence when you close the item.`)
  const existing = new Map((station.items ?? []).map((item) => [item.id, item]))
  return {
    ...ledger,
    stations: ledger.stations.map((entry) => entry.id === stationId
      ? { ...entry, items: named.map((id) => existing.get(id) ?? { id, status: "pending", evidence: null }) }
      : entry),
  }
}

export const completeStationItem = (ledger, stationId, itemId, { evidence } = {}) => {
  const authorization = authorizeStation(ledger, stationId)
  if (!authorization.authorized) throw new Error(authorization.reason)
  const item = (authorization.station.items ?? []).find((entry) => entry.id === itemId)
  if (!item) throw new Error(`Station ${stationId} has no item ${itemId}. Named: ${(authorization.station.items ?? []).map((entry) => entry.id).join(", ") || "(none)"}`)
  const stated = compactWhitespace(evidence)
  // Each item carries the station's own evidence floor. An item closed on a
  // keystroke is the station closed on a keystroke, counted twenty times.
  if (stated.length < MINIMUM_EVIDENCE) throw new Error(`Item ${itemId} needs evidence a later reader can check, against what this station is responsible for:\n  ${authorization.station.responsibility ?? "(none stated)"}`)
  return {
    ...ledger,
    stations: ledger.stations.map((entry) => entry.id === stationId
      ? { ...entry, items: entry.items.map((candidate) => candidate.id === itemId ? { ...candidate, status: "complete", evidence: stated, completedAt: new Date().toISOString() } : candidate) }
      : entry),
  }
}

// The four phases, each refusing to run before the one it answers to. The
// order is the point: a plan evaluated after the build is a plan being
// defended, and a review run by the pass that built the thing is the pass
// marking its own work.
const phaseGuard = (ledger, stationId) => {
  const authorization = authorizeStation(ledger, stationId)
  if (!authorization.authorized) throw new Error(authorization.reason)
  if (authorization.station.status === "complete") throw new Error(`Station ${stationId} is already complete. Reopen it with desyium plan complete --reopen before changing its record.`)
  return authorization.station
}

// A station bound to question work takes its phases from the answers, not
// from the orchestrator's head. The plan phase needs the accepted analysis
// and solution answers for the station's requirements; the build phase needs
// an accepted build answer; the review phase needs an accepted review answer
// from a different actor than the build. Without the binding nothing changes,
// which is what keeps every existing unbound ledger exactly as it was.
export const questionPhaseAnswers = (station, questionWork, phase) => {
  const binding = station?.questionWork
  if (!binding) return null
  if (!questionWork || questionWork.id !== binding.id || questionWork.revision !== binding.revision) {
    throw new Error(`Station ${station.id} needs its bound current question work (${binding.id} revision ${binding.revision}); a map revision requires rebinding.`)
  }
  const wanted = { plan: ["analysis", "solution"], evaluate: ["analysis", "solution"], build: ["build"], review: ["review"] }[phase] ?? []
  const questions = (questionWork.graph?.questions ?? []).filter((question) => wanted.includes(question.phase))
  if (!questions.length) return []
  const answered = questions.filter((question) => questionWork.answers?.[question.id]?.outcome === "accept")
  const missing = questions.filter((question) => !questionWork.answers?.[question.id]).map((question) => question.id)
  const rejected = questions.filter((question) => questionWork.answers?.[question.id]?.outcome === "reject").map((question) => question.id)
  if (rejected.length) throw new Error(`Station ${station.id} ${phase} phase cannot proceed on rejected question answers: ${rejected.join(", ")}. Revise the map.`)
  if (missing.length) throw new Error(`Station ${station.id} ${phase} phase needs accepted ${wanted.join("/")} answers first; unanswered: ${missing.join(", ")}. Dispatch them with desyium question next --execute.`)
  if (phase === "review") {
    const builders = new Set(questions.map((question) => questionWork.answers?.[question.reviewOf]?.actor).filter(Boolean))
    for (const question of answered) if (builders.has(questionWork.answers[question.id].actor)) throw new Error(`Station ${station.id} review was answered by its own builder (${questionWork.answers[question.id].actor}).`)
  }
  return answered.map((question) => ({ questionId: question.id, actor: questionWork.answers[question.id].actor, invocation: questionWork.answers[question.id].invocation, summary: questionWork.answers[question.id].summary }))
}

const withStation = (ledger, stationId, changes) => ({
  ...ledger,
  stations: ledger.stations.map((entry) => (entry.id === stationId ? { ...entry, ...changes } : entry)),
})

export const recordStationPlan = (ledger, stationId, input, { because = null, questionWork = null } = {}) => {
  const station = phaseGuard(ledger, stationId)
  const consumedAnswers = questionPhaseAnswers(station, questionWork, "plan")
  const plan = buildStationPlan(input)
  const errors = validateStationPlan(plan)
  if (errors.length) throw new Error(`Station ${stationId} plan is incomplete:\n${errors.map((error) => `  - ${error}`).join("\n")}`)

  const reason = compactWhitespace(because)
  // Replacing a plan without saying why is how a station quietly becomes a
  // different station. The first plan needs no reason; every later one does.
  if (station.plan && !reason) {
    throw new Error(`Station ${stationId} already has a plan. Revising it requires --because naming what you learned that changed it:\n  current: ${station.plan.approach}`)
  }
  return withStation(ledger, stationId, {
    plan: consumedAnswers ? { ...plan, fromAnswers: consumedAnswers } : plan,
    planRevisions: station.plan ? [...(station.planRevisions ?? []), { from: station.plan, because: reason, at: new Date().toISOString() }] : (station.planRevisions ?? []),
    // A revised plan has not been argued against, and a review of the result
    // answers checks that may no longer exist.
    evaluation: null,
    review: station.plan ? null : station.review,
  })
}

export const recordPlanEvaluation = (ledger, stationId, input, { questionWork = null } = {}) => {
  const station = phaseGuard(ledger, stationId)
  const consumedAnswers = questionPhaseAnswers(station, questionWork, "evaluate")
  if (!station.plan) throw new Error(`Station ${stationId} has no plan to evaluate. Record one with desyium plan approach ${ledger.id} --station ${stationId} first.`)
  const evaluation = buildPlanEvaluation(input)
  const errors = validatePlanEvaluation(evaluation)
  if (errors.length) throw new Error(`Station ${stationId} plan evaluation is incomplete:\n${errors.map((error) => `  - ${error}`).join("\n")}`)
  return withStation(ledger, stationId, { evaluation: consumedAnswers ? { ...evaluation, fromAnswers: consumedAnswers } : evaluation })
}

export const recordBuildReview = (ledger, stationId, input, { questionWork = null } = {}) => {
  const station = phaseGuard(ledger, stationId)
  const consumedAnswers = questionPhaseAnswers(station, questionWork, "review")
  if (!station.plan) throw new Error(`Station ${stationId} has no plan, so there is nothing to review the result against.`)
  if (!station.evaluation) throw new Error(`Station ${stationId} has an unevaluated plan. Argue against the plan before judging what it produced.`)
  const review = buildBuildReview(input)
  const errors = validateBuildReview(review, station.plan)
  if (errors.length) throw new Error(`Station ${stationId} review is incomplete:\n${errors.map((error) => `  - ${error}`).join("\n")}`)
  return withStation(ledger, stationId, { review: consumedAnswers ? { ...review, fromAnswers: consumedAnswers } : review })
}

export const recordScopeExtension = (ledger, stationId, input) => {
  const station = phaseGuard(ledger, stationId)
  if (!station.plan) throw new Error(`Station ${stationId} has no plan, so there is no scope to extend. Record the plan first.`)
  const extension = buildScopeExtension(input)
  const errors = validateScopeExtension(extension)
  if (errors.length) throw new Error(`Station ${stationId} scope extension is incomplete:\n${errors.map((error) => `  - ${error}`).join("\n")}`)
  return withStation(ledger, stationId, {
    extensions: [...(station.extensions ?? []).filter((entry) => entry.item !== extension.item), extension],
  })
}

export const recordStationIntent = (ledger, stationId, intent, { because = null } = {}) => {
  const normalized = compactWhitespace(intent)
  if (normalized.length < MINIMUM_EVIDENCE) throw new Error(`Recording intent requires --intent stating, in at least ${MINIMUM_EVIDENCE} characters, what this station will actually do here. A method short enough to be a label was not a method.`)
  const station = (ledger?.stations ?? []).find((entry) => entry.id === stationId)
  if (!station) throw new Error(`Work plan ${ledger?.planId} has no station ${stationId}.`)
  if (station.status === "complete") throw new Error(`Station ${stationId} is already complete. Its intent is part of the record now; revising it would rewrite what was done.`)

  const reason = compactWhitespace(because)
  // Replacing an intent without saying why is how a timeline drifts: the new
  // plan looks like it was always the plan, and the thing that changed it is
  // lost. Changing one requires the reason; writing the first one does not.
  if (station.intent && !reason) {
    throw new Error(`Station ${stationId} already has a recorded intent. Revising it requires --because, naming what you learned that changed it:\n  current: ${station.intent}`)
  }

  return {
    ...ledger,
    stations: ledger.stations.map((entry) => entry.id === stationId
      ? {
        ...entry,
        intent: normalized,
        revisions: station.intent
          ? [...(entry.revisions ?? []), { from: station.intent, because: reason, at: new Date().toISOString() }]
          : (entry.revisions ?? []),
      }
      : entry),
  }
}

// Where the work actually is, written for someone who was not here. Progress
// counts say how many stations closed; this says what has been decided and,
// more usefully, what has not, so a half-built result is not mistaken for a
// finished one.
// What the open station still owes, in order. The phases are sequential, so
// naming the first unmet one says where the work actually is.
const nextPhase = (station) => {
  if (!station.intent) return { phase: "intent", decides: "what this station will actually do here, in this project" }
  if (!station.plan) return { phase: "plan", decides: "the approach, what it touches, how it will be checked, and when it would be wrong" }
  if (!station.evaluation) return { phase: "evaluate", decides: "whether that plan survives being argued against, before anything is built" }
  if (station.evaluation.verdict === "revise") return { phase: "plan", decides: "a revised approach answering the findings the evaluation raised" }
  if (!station.review) return { phase: "build and review", decides: "the work itself, then whether the result holds against the plan's own checks" }
  if (station.review.verdict === "rework") return { phase: "build and review", decides: "the rework the review called for, then a second review of it" }
  return { phase: "close", decides: "the evidence, and the user's verdict where the station gates on one" }
}

// Turns --defer-blocker <station>=<leg plan id> into a checked deferral: the
// leg belongs to the campaign this ledger is a leg of, comes after it, has not
// finished, and its plan really runs the blocking station. Anything else is a
// blocker waived by assertion, which is the loophole this exists to close.
export const resolveBlockerDeferrals = (ledger, campaign, catalogue, specs = []) => specs.map((spec) => {
  const [blocker, target] = String(spec).split("=").map((part) => part?.trim())
  if (!blocker || !target) throw new Error(`--defer-blocker takes <blocking station>=<later leg plan id>, not ${JSON.stringify(spec)}.`)
  if (!campaign) throw new Error(`--defer-blocker ${blocker} needs this ledger to be a leg of a campaign; ${ledger.id} is not. Run ${blocker} before this station.`)
  const legs = campaign.legs ?? []
  const current = legs.findIndex((leg) => leg.workId === ledger.id)
  const index = legs.findIndex((leg, position) => position > current && (leg.planId === target || `${leg.planId}#${leg.subject ?? ""}` === target))
  if (current < 0) throw new Error(`Ledger ${ledger.id} is not a leg of campaign ${campaign.id}.`)
  if (index < 0) throw new Error(`--defer-blocker ${spec}: campaign ${campaign.id} has no leg ${target} after this one.`)
  const leg = legs[index]
  if (leg.status === "complete") throw new Error(`--defer-blocker ${spec}: leg ${target} is already complete, so it cannot still owe ${blocker}.`)
  const plan = (catalogue?.workPlans ?? []).find((entry) => entry.id === leg.planId)
  if (!(plan?.stations ?? []).some((station) => station.principleStation === blocker || station.id === blocker)) {
    throw new Error(`--defer-blocker ${spec}: plan ${leg.planId} has no station that runs ${blocker}, so deferring to it would leave the blocker owed by nothing.`)
  }
  return { blocker, campaign: campaign.id, leg: leg.planId, legOrder: index + 1 }
})

export const reportPosition = (ledger, { campaign = null } = {}) => {
  const stations = ledger?.stations ?? []
  const complete = stations.filter((station) => station.status === "complete")
  const next = stations.find((station) => station.status === "pending") ?? null
  const leg = campaign?.legs?.find((entry) => entry.workId === ledger?.id) ?? null

  return {
    workId: ledger?.id,
    planId: ledger?.planId,
    campaign: campaign?.id ?? null,
    leg: leg ? { planId: leg.planId, order: campaign.legs.indexOf(leg) + 1, of: campaign.legs.length } : null,
    station: next ? { id: next.id, order: next.order, of: stations.length, gate: next.gate, intent: next.intent } : null,
    // Which of the four phases the open station is in, and what the next one
    // is for. A report that says "station 3 of 7" cannot tell a station that
    // has been planned and argued over from one nobody has started.
    phase: next ? nextPhase(next) : null,
    // Every station that may be worked now, not only the first pending one.
    // A check does not hold the stations after it, so a proof running in the
    // background leaves the next build ready here.
    ready: readyStations(ledger).map((row) => ({ ...row, phase: nextPhase(stations.find((station) => station.id === row.id)).phase })),
    planningMisses: ledger?.planningMisses ?? [],
    complete: complete.length,
    total: stations.length,
    // The point of this report. A station that has not run is a decision nobody
    // has made, and naming them is what stops a rendered result being judged as
    // though it were the considered one.
    notYetDecided: stations
      .filter((station) => station.status !== "complete")
      .map((station) => ({ station: station.id, decides: station.responsibility,
        // What the station has actually produced so far, which the report
        // left out entirely. A real project's intake had its method recorded,
        // two measured problems named as items and an artifact written, and
        // this report said only "not yet decided", so the work looked
        // untouched. The operating method says to trust this report before
        // reporting anything, so what it omits is what goes unsaid.
        intentRecorded: Boolean(station.intent),
        items: (station.items ?? []).map((item) => ({ id: item.id, status: item.status })),
        itemsOpen: (station.items ?? []).filter((item) => item.status !== "complete").length,
        artifacts: (station.artifacts ?? []).map((artifact) => artifact.path) })),
    awaitingUser: stations
      .filter((station) => station.status !== "complete" && station.gate === "user-inspection")
      .map((station) => station.id),
    // What was decided for them in the meantime, so the end review puts the
    // direction and what was built on it in front of them together.
    provisionallyDecided: stations
      .filter((station) => station.status === "provisional")
      .map((station) => ({ station: station.id, ...station.provisional })),
    // Everything a later leg still owes, so a report never reads as finished
    // while whole legs are untouched.
    legsRemaining: campaign
      ? campaign.legs.filter((entry) => entry.status !== "complete" && entry.planId !== leg?.planId).map((entry) => entry.planId)
      : [],
    // What the work has said about Dysium itself so far, and the question the
    // goal verdict will ask, so it is in view while the work is under way
    // rather than discovered at the last close.
    improvements: {
      filed: [...new Set(stations.flatMap((station) => station.improvements ?? []))],
      scanned: stations.some((station) => station.improvementScan),
      asks: "While building, file any way Dysium could have saved time, planned better or been used more fully: desyium improve propose. The goal verdict needs --improvement <id> or --improvement-scan.",
    },
  }
}

// The unfinished legs a ledger's building waits for, empty when the ledger is
// not a campaign leg or its foundation is done.
export const foundationBlockers = (campaign, workId) => {
  const leg = (campaign?.legs ?? []).find((entry) => entry.workId === workId)
  return leg ? authorizeLeg(campaign, leg.planId, { forPlanning: true }).blockedBy : []
}

export const attachLegWork = (campaign, planId, workId) => {
  const authorization = authorizeLeg(campaign, planId, { forPlanning: true })
  if (!authorization.authorized) throw new Error(authorization.reason)
  // Intent first. A leg opened without its stated method is the improvised
  // station order the campaign was built to replace.
  if (!authorization.leg.intent) throw new Error(`Leg ${planId} has no recorded intent. Run desyium campaign intent ${campaign.id} --leg ${planId} --intent "<exactly how this leg will be carried out>" first, so the method survives the wait rather than being reinvented when the leg opens.`)

  // Finished work is not silently discarded. Reattaching a completed leg flipped
  // it back to running, replaced the ledger that actually did it, left
  // completedAt pointing at a completion that no longer existed, and dropped the
  // campaign from 1/4 to 0/4 with nothing recorded. A leg that needs redoing is
  // a decision someone makes deliberately, not a side effect of passing a
  // different work id.
  if (authorization.leg.status === "complete") {
    throw new Error(`Leg ${planId} is already complete, finished by ledger ${authorization.leg.workId} at ${authorization.leg.completedAt}. Attaching ${workId} would discard that work and leave the campaign claiming a completion it no longer has. If the leg genuinely must be redone, say so explicitly and reopen it rather than overwriting it.`)
  }

  // Reattaching a running leg orphans the ledger already carrying it, so the
  // campaign would point at work that did not do the leg.
  if (authorization.leg.workId && authorization.leg.workId !== workId) {
    throw new Error(`Leg ${planId} is already running under ledger ${authorization.leg.workId}. Attaching ${workId} would orphan it. Finish or abandon ${authorization.leg.workId} first.`)
  }

  return { ...campaign, legs: campaign.legs.map((entry) => (legKey(entry) === legKey(authorization.leg) ? { ...entry, status: "running", workId } : entry)) }
}

export const completeLeg = (campaign, planId, { ledger, confirmedAgainstCampaignGoal = null, questionWorks = {}, bindingRequirement = null }) => {
  const leg = findLeg(campaign, planId)
  if (!leg) throw new Error(`Campaign ${campaign?.id} has no leg ${planId}.`)
  if (!leg.workId) throw new Error(`Leg ${planId} has no work ledger. Open one with desyium plan work, then attach it with desyium campaign start.`)
  // A station closed on a map that was later revised is a station closed on
  // something that no longer exists. A leg re-checks every bound station
  // against the current question work before it closes, so a revision after
  // closure cannot ride into the campaign unexamined.
  for (const station of ledger?.stations ?? []) {
    if (bindingRequirement?.required && !station.questionWork) throw new Error(`Adopted campaign leg cannot close with unbound station ${station.id}`)
    if (!station.questionWork) continue
    const work = questionWorks[station.questionWork.id]
    if (!work) throw new Error(`Leg ${planId} cannot close: station ${station.id} is bound to question work ${station.questionWork.id}, which was not supplied for revalidation.`)
    assertQuestionStationComplete(ledger, station.id, work, { bindingRequirement })
  }
  const summary = ledger ? summarizeLedger(ledger) : null
  // Attaching no longer waits for earlier legs, so closing has to. A leg made
  // only of planning stations may close early; anything that built may not
  // close on an unfinished foundation.
  const unfinishedBefore = authorizeLeg(campaign, planId, { forPlanning: true }).blockedBy
  if (unfinishedBefore.length && (ledger?.stations ?? []).some((station) => station.kind && station.kind !== "plan")) {
    throw new Error(`Leg ${planId} cannot close before the legs it builds on: ${unfinishedBefore.join(", ")}.`)
  }
  if (!summary?.finished) throw new Error(`Leg ${planId} cannot close: work ledger ${leg.workId} is at station ${summary?.nextStation ?? "unknown"}, ${summary?.complete ?? 0}/${summary?.total ?? 0} complete.`)
  if (summary.goalMet === false) throw new Error(`Leg ${planId} cannot close: work ledger ${leg.workId} closed with its goal unmet (${summary.goalVerdict}). Resolve the goal or reopen the leg.`)

  // A leg judges its own goal and nothing until now compared that judgement to
  // the campaign's. On a live project a station decided the dashboard should not be a
  // dockable workspace, built fixed sections instead, and closed its leg as met
  // while the campaign said in as many words that it fails if the dashboard
  // ships as fixed sections that do not dock. Both records were internally
  // honest and the product was the thing the campaign existed to prevent.
  //
  // The check cannot read a verdict's meaning, so it surfaces rather than
  // refuses: every failsIf is reprinted at the moment a leg closes, and closing
  // is an assertion that none of them describes what was built.
  const failsIf = campaign?.goal?.failsIf ?? []
  if (failsIf.length && !confirmedAgainstCampaignGoal) {
    throw new Error(`Leg ${planId} closed its own goal as met. Before it can close, confirm it against the campaign's failure conditions, because a leg that is internally honest can still have built the thing the campaign exists to prevent:\n${failsIf.map((rule) => `  - ${rule}`).join("\n")}\nPass --against-campaign-goal "<how this leg stands against each>" once you have checked.`)
  }

  return {
    ...campaign,
    legs: campaign.legs.map((entry) => (legKey(entry) === legKey(leg)
      ? { ...entry, status: "complete", completedAt: new Date().toISOString(), againstCampaignGoal: confirmedAgainstCampaignGoal ?? null }
      : entry)),
  }
}

export const summarizeCampaign = (campaign) => {
  const legs = campaign?.legs ?? []
  const complete = legs.filter((leg) => leg.status === "complete").length
  const next = legs.find((leg) => leg.status !== "complete") ?? null
  return {
    id: campaign?.id,
    request: campaign?.request,
    goal: campaign?.goal?.outcome,
    total: legs.length,
    complete,
    finished: complete === legs.length,
    nextLeg: next ? legKey(next) : null,
    nextLegIntent: next?.intent ?? null,
    // Which subjects each repeated plan runs against, so "five pages" reads as
    // five pieces of work rather than as one plan that happens to appear more
    // than once.
    subjects: legs.filter((leg) => leg.subject).map((leg) => ({ leg: legKey(leg), status: leg.status })),
    nextLegWorkId: next?.workId ?? null,
    uncovered: campaign?.uncovered ?? [],
  }
}


// The map is the campaign written for a person to read, so project memory holds
// the whole route rather than a note that a rebuild is happening. It is derived
// from the campaign and the catalogue, never authored separately, because a map
// maintained by hand drifts from the route it claims to describe and then
// misleads the next agent more than having none would.
export const renderCampaignMap = (campaign, catalogue) => {
  const byId = new Map((catalogue?.workPlans ?? []).map((plan) => [plan.id, plan]))
  const summary = summarizeCampaign(campaign)
  const lines = [
    `# Campaign map: ${campaign.id}`,
    "",
    `Generated from \`.desyium/campaign/${campaign.id}.json\`. Do not edit by hand; run \`desyium campaign map ${campaign.id}\` to regenerate.`,
    "",
    "## What was asked",
    "",
    campaign.request,
    "",
    "## What must be true when it is done",
    "",
    campaign.goal.outcome,
    "",
    "Succeeds when:",
    "",
    ...campaign.goal.succeedsWhen.map((criterion) => `- ${criterion}`),
  ]
  if (campaign.goal.failsIf?.length) lines.push("", "Fails if:", "", ...campaign.goal.failsIf.map((item) => `- ${item}`))
  if (campaign.goal.outOfScope?.length) lines.push("", "Out of scope:", "", ...campaign.goal.outOfScope.map((item) => `- ${item}`))
  lines.push("", `## Route: ${summary.complete} of ${summary.total} legs complete`, "")
  if (summary.uncovered.length) lines.push(`Uncovered production stations, which means this route cannot reach production as written: ${summary.uncovered.join(", ")}.`, "")

  for (const leg of campaign.legs) {
    const plan = byId.get(leg.planId)
    lines.push(`### Leg ${leg.order}: ${plan?.name ?? leg.planId} (\`${leg.planId}\`) — ${leg.status}`, "")
    lines.push(plan?.purpose ?? "", "")
    lines.push(`Pulled in because: ${leg.becauseOf}.`, "")
    // The recorded method is the reason a deferred leg survives the wait. A leg
    // with none is named as such rather than left looking finished.
    lines.push(leg.intent ? `Stated method: ${leg.intent}` : "No method recorded yet. This leg cannot open until one is, so it is not reinvented when it does.", "")
    if (leg.workId) lines.push(`Work ledger: \`${leg.workId}\`.`, "")
    lines.push("| # | Station | Builds | Responsibility | Proven when | Gate |", "|---|---|---|---|---|---|")
    for (const [index, station] of (plan?.stations ?? []).entries()) {
      const cell = (value) => `${value ?? ""}`.replace(/\|/g, "\\|")
      lines.push(`| ${index + 1} | \`${station.id}\` | ${cell(station.artifact)} | ${cell(station.responsibility)} | ${cell(station.exit)} | ${station.gate === "user-inspection" ? "user inspects" : "—"} |`)
    }
    lines.push("")
    if (plan?.revisitWhen?.length) lines.push("Revisit this leg when:", "", ...plan.revisitWhen.map((item) => `- ${item}`), "")
  }

  const gates = campaign.legs.flatMap((leg) => (byId.get(leg.planId)?.stations ?? []).filter((station) => station.gate === "user-inspection").map((station) => `${leg.planId} / ${station.id}`))
  lines.push("## Where the user's verdict is required", "", ...gates.map((gate) => `- \`${gate}\``), "")
  lines.push(`Total stations on this route: ${campaign.legs.reduce((sum, leg) => sum + (byId.get(leg.planId)?.stations?.length ?? 0), 0)}. None may be skipped, and a foundation gap makes the foundation an earlier leg rather than reducing what was asked for.`, "")
  return lines.join("\n")
}

// endregion CAMPAIGN PLANNING

// endregion WORK PLAN STATION SEQUENCING

// --intake-proof names a problem-intake ledger whose problem-route station is
// closed, read from disk rather than trusted, so the flag cannot assert a split
// that never happened. A user gate does not stop the build: a route that has
// been reviewed and waits only on the user's verdict opens the build it names,
// and that build's goal close waits for the verdict (assertIntakeRouteSettled),
// so the user still decides before anything is called done. Measured
// 2026-12-08: the planning-tree build could not open at all while its route
// sat in the user's review, which turned one gate into a stall.
export function intakeProofFrom(prior, named = prior?.id) {
  if (prior?.planId !== "problem-intake") throw new Error(`--intake-proof must name a problem-intake ledger; ${named} is ${prior?.planId ?? "missing"}.`)
  const route = (prior.stations ?? []).find((station) => station.id === "problem-route")
  const awaitingUser = route?.status === "pending" && route.gate === "user-inspection" && route.review?.verdict === "holds"
  if (route?.status !== "complete" && !awaitingUser) throw new Error(`--intake-proof ${named} has not reviewed its problem-route station, so the problems were not routed yet. Review the route (desyium plan review) and the build can open while the user's verdict is owed.`)
  return { workId: prior.id, station: route.id, status: awaitingUser ? "awaiting-user" : route.status }
}

// Whether `plan work` would open this campaign leg, asked before `plan ready`
// lists it. ready listed five legs that plan work then refused because the
// request reads as several jobs and no problem-intake route existed yet
// (DYI-a4253ad4235a). The same rule as buildWorkPlanLedger: a composite request
// needs an intake ledger whose problem-route is reviewed, and the admitted
// answer names that ledger so the printed command carries --intake-proof.
export function legAdmission(campaign, leg, { catalogue, ledgers = [] } = {}) {
  if (leg.planId === "problem-intake") return { admitted: true, intakeProof: null }
  const intake = requiresIntake(catalogue, { request: campaign?.request ?? "" })
  if (!intake.required) return { admitted: true, intakeProof: null }
  const named = [campaign.intakeProof?.workId, ...(campaign.legs ?? []).filter((row) => row.planId === "problem-intake").map((row) => row.workId)].filter(Boolean)
  const candidates = [...ledgers.filter((row) => named.includes(row.id)), ...ledgers.filter((row) => row.planId === "problem-intake" && !named.includes(row.id))]
  for (const prior of candidates) {
    try { return { admitted: true, intakeProof: intakeProofFrom(prior).workId } } catch { /* not yet proof; try the next */ }
  }
  return { admitted: false, blocker: `plan work refuses this leg until problem-intake has a reviewed problem-route: ${intake.because}` }
}

export function assertIntakeRouteSettled(ledger, intake) {
  if (ledger.intakeProof?.status !== "awaiting-user") return
  const route = (intake?.stations ?? []).find((station) => station.id === ledger.intakeProof.station)
  if (route?.status !== "complete") throw new Error(`${ledger.id} opened while the route of ${ledger.intakeProof.workId} waited on the user. Its goal is judged after the user's verdict on that route: close ${ledger.intakeProof.station} there with --gate-confirmed first.`)
}
