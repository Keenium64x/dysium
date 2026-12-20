// Unit exploration (blueprint method revision 3): the thinking that makes a
// functional unit's design follow from reality. Revision 2 gave each unit one
// line per part; the owner's review of a live app's units (2026-12-18) found that
// thin: "I would expect much more loops and processes and exploration and
// thinking for each one of the realities around why this functional unit
// exists, how it will be used and the consequences of that."
//
// A unit's `exploration` holds, by id so that decisions can cite them:
//   why           trigger, today (without it), success, measure
//   realities     one per person: frequency, place, device, posture, mind,
//                 skill, incentive (bad faith included), interruptions
//   loop          each step: action, what the screen shows, taps
//   variants      what breaks the loop and its handling; every standard kind
//                 (catalogue/blueprint-method/3.json) handled or set aside
//   misuse        how it is gamed or fails, by whom, cost, what catches it
//   consequences  what it writes, which units read it, what breaks if wrong
//   decisions     each with the ids it rests on and the alternatives it beat
//   measures      each with a target
//   rounds        a draft, then challenge rounds by someone else, each with
//                 its findings and what each changed; a correction round
//                 holds the user's own words and what they changed
//
// Everything here is pure: the gaps an exploration still has, its maturity
// (unexplored, drafted, challenged, settled) and what is derived across units
// (who feeds each unit, its tap count). Nothing writes.

const list = (value) => Array.isArray(value) ? value : []
const text = (value) => typeof value === "string" && value.trim().length > 0

// The ids an exploration declares, and what each is, so a decision's
// `because` resolves and the page can show what a decision rests on.
export function explorationIds(exploration) {
  const ids = new Map()
  if (exploration?.why) ids.set("why", { section: "why", label: "Why it exists" })
  for (const section of ["realities", "loop", "variants", "misuse", "consequences", "measures"]) {
    for (const row of list(exploration?.[section])) if (text(row?.id)) ids.set(row.id, { section, label: row.person ?? row.action ?? row.case ?? row.how ?? row.writes ?? row.measure ?? row.id })
  }
  return ids
}

// Structure faults: a citation or a reading unit that does not exist. These
// are issues of the map (validateSystem), not gaps in the thinking.
export function validateExploration(unit, units, people = []) {
  const issues = [], exploration = unit.exploration
  if (!exploration) return issues
  const push = (path, message) => issues.push({ path: `units.${unit.id}.exploration.${path}`, message })
  const ids = explorationIds(exploration), seen = new Set()
  for (const section of ["realities", "loop", "variants", "misuse", "consequences", "decisions", "measures"]) {
    for (const row of list(exploration[section])) {
      if (!text(row?.id)) { push(section, `every ${section} entry needs an id`); continue }
      if (seen.has(row.id)) push(`${section}.${row.id}`, `${row.id} is used twice in this exploration`)
      seen.add(row.id)
    }
  }
  for (const decision of list(exploration.decisions)) for (const ref of list(decision.because)) if (!ids.has(ref)) push(`decisions.${decision.id}`, `cites ${ref}, which this exploration does not declare`)
  const unitIds = new Set(units.map((row) => row.id))
  for (const row of list(exploration.consequences)) for (const reader of list(row.readBy)) if (!unitIds.has(reader)) push(`consequences.${row.id}`, `is read by ${reader}, which is not a functional unit`)
  for (const row of list(exploration.realities)) if (text(row.person) && !list(unit.people).includes(row.person)) push(`realities.${row.id}`, `explores ${row.person}, who is not among the unit's people`)
  const personIds = new Set(list(people).map((row) => row.id))
  if (personIds.size) for (const row of list(exploration.misuse)) for (const reader of list(row.seenBy)) if (!personIds.has(reader)) push(`misuse.${row.id}`, `is seen by ${reader}, who is not one of the system's people`)
  return issues
}

// Where the loop stands: unexplored, drafted (no independent challenge yet),
// challenged (a challenge found something, so another is owed, or at the round
// limit a finding is still open), settled. `label` says which, for every view.
export function explorationState(unit, method) {
  const rounds = list(unit.exploration?.rounds)
  const explorer = rounds.find((row) => row.kind === "draft")?.by ?? null
  const challenges = rounds.filter((row) => row.kind === "challenge")
  const independent = challenges.filter((row) => row.by && row.by !== explorer)
  const last = rounds.at(-1) ?? null
  // A finding left open stays open in whichever round raised it, until a later
  // fill records its outcome: a newer round does not close it.
  const open = challenges.flatMap((row) => list(row.findings)).filter((row) => (row.outcome ?? "open") === "open")
  const max = method?.exploration?.maxChallengeRounds ?? 3
  const findings = challenges.reduce((sum, row) => sum + list(row.findings).length, 0)
  const changed = challenges.reduce((sum, row) => sum + list(row.findings).filter((finding) => finding.outcome === "changed").length, 0)
  let state = "unexplored", settledBy = null
  if (unit.exploration) state = independent.length ? "challenged" : "drafted"
  if (last?.kind === "challenge" && last.by !== explorer && !list(last.findings).length) { state = "settled"; settledBy = "a round that found nothing new" }
  else if (independent.length >= max && !open.length) { state = "settled"; settledBy = `the limit of ${max} challenge rounds` }
  const atLimit = independent.length >= max
  const label = state === "unexplored" ? "not explored" : state === "drafted" ? "explored, not challenged"
    : state === "settled" ? (list(last.findings).length ? "settled at the round limit, last changes unchallenged" : "settled, nothing new found")
    : atLimit ? "waiting on open questions" : "challenged, another round owed"
  return { state, label, settledBy, explorer, rounds: rounds.length, challenges: independent.length, findings, changed, open: open.length, last: last ? { kind: last.kind, by: last.by ?? null, findings: list(last.findings).length } : null }
}

// The gaps an exploration still has. Each is open until the exploration
// answers it or an assumption names it (it cannot stay blank).
export function explorationGaps(unit, system, method) {
  const gaps = [], spec = method.exploration
  const add = (about, textValue) => gaps.push({ about: `explore.${unit.id}.${about}`, text: `${unit.name}: ${textValue}`, resolve: "explore" })
  const exploration = unit.exploration
  if (!exploration) { add("unexplored", "not explored yet: why it exists, each person's reality, the loop, variants, misuse, consequences, decisions, measures"); return gaps }
  const why = exploration.why ?? {}
  for (const part of spec.sections.find((row) => row.id === "why").parts) if (!text(why[part])) add(`why.${part}`, `why it exists has no ${part === "today" ? "account of today without it" : part}`)
  const people = list(unit.people), realities = list(exploration.realities)
  for (const person of people) if (!realities.some((row) => row.person === person)) add(`realities.${person}`, `${personName(system, person)}'s reality is not explored`)
  for (const row of realities) {
    const missing = ["frequency", "device", "mind", "incentive"].filter((part) => !text(row[part]))
    if (missing.length) add(`realities.${row.id}.thin`, `${personName(system, row.person)}'s reality says nothing of ${missing.join(", ")}`)
  }
  const loop = list(exploration.loop)
  if (!loop.length) add("loop", "the loop is not walked step by step")
  for (const step of loop) if (!text(step.sees)) add(`loop.${step.id}.sees`, `loop step "${step.action ?? step.id}" does not say what the screen shows`)
  const variants = list(exploration.variants), setAside = new Map(list(exploration.notApplicable).map((row) => [row.kind, row.why]))
  for (const kind of spec.sections.find((row) => row.id === "variants").kinds) {
    if (!variants.some((row) => row.kind === kind.id) && !text(setAside.get(kind.id))) add(`variants.${kind.id}`, `no variant for "${kind.asks.replace(/\.$/, "").toLowerCase()}", and it is not said not to apply`)
  }
  for (const row of variants) if (!text(row.handling)) add(`variants.${row.id}.handling`, `variant "${row.case ?? row.id}" has no handling`)
  const misuse = list(exploration.misuse)
  if (!misuse.length && !text(exploration.misuseNone)) add("misuse", "no misuse or failure is explored, and none is said to be impossible")
  for (const row of misuse) if (!text(row.caughtBy)) add(`misuse.${row.id}.caught`, `misuse "${row.how ?? row.id}" is caught by nothing`)
  // A catch only the culprit reads catches nothing: misuse by one of the
  // system's people names who sees the catch, and someone else must.
  const peopleIds = new Set(list(system.people).map((row) => row.id))
  for (const row of misuse) {
    if (!text(row.caughtBy) || !peopleIds.has(row.by)) continue
    const seenBy = list(row.seenBy)
    if (!seenBy.length) add(`misuse.${row.id}.seen`, `misuse "${row.how ?? row.id}" says what catches it, not who sees the catch`)
    else if (seenBy.every((reader) => reader === row.by)) add(`misuse.${row.id}.independent`, `misuse "${row.how ?? row.id}" is caught only where ${personName(system, row.by)}, the one who would do it, sees it`)
  }
  const writes = list(unit.stations).some((ref) => /\.(create|manage|state|use)$/.test(ref))
  const consequences = list(exploration.consequences)
  if (writes && !consequences.length) add("consequences", "it writes data but no consequence downstream is explored")
  for (const row of consequences) if (!text(row.ifWrong)) add(`consequences.${row.id}.wrong`, `consequence "${row.writes ?? row.id}" does not say what breaks if it is wrong`)
  const decisions = list(exploration.decisions)
  if (!decisions.length) add("decisions", "no design decision is traced to its realities")
  for (const row of decisions) {
    if (!list(row.because).length) add(`decisions.${row.id}.because`, `decision "${row.decision ?? row.id}" rests on no reality`)
    if (!list(row.beat).length) add(`decisions.${row.id}.beat`, `decision "${row.decision ?? row.id}" names no alternative it beat`)
  }
  // A fact that changes nothing was not thought through: every reality and
  // misuse is cited by a decision, or (misuse) caught by something named.
  const cited = new Set(decisions.flatMap((row) => list(row.because)))
  for (const row of realities) if (!cited.has(row.id)) add(`realities.${row.id}.unused`, `${personName(system, row.person)}'s reality changes no decision`)
  const measures = list(exploration.measures)
  if (!measures.length) add("measures", "no measure says how we would know it works")
  for (const row of measures) if (!text(row.target)) add(`measures.${row.id}.target`, `measure "${row.measure ?? row.id}" has no target`)
  const state = explorationState(unit, method)
  if (state.state === "drafted") add("rounds.challenge", list(exploration.rounds).some((row) => row.kind === "challenge") ? "challenged only by its own explorer: an independent challenge round is owed" : "not challenged yet: someone else walks it as each person, a hostile one, a newcomer and on a bad day")
  // An open finding that rests on a fact only the user has is asked, not
  // assumed: it reaches product blueprint ask with its question.
  const open = list(exploration.rounds).filter((row) => row.kind === "challenge").flatMap((row) => list(row.findings).map((finding) => ({ ...finding, round: row.round }))).filter((row) => (row.outcome ?? "open") === "open")
  const latest = list(exploration.rounds).at(-1)?.round
  for (const row of open.filter((finding) => text(finding.askUser))) gaps.push({ about: `explore.${unit.id}.ask.${row.round === latest ? row.id : `r${row.round}.${row.id}`}`, text: `${unit.name}: ${row.askUser}`, resolve: "ask", why: row.text })
  const unasked = open.filter((finding) => !text(finding.askUser)).length
  const limit = spec.maxChallengeRounds ?? 3
  if (unasked) add("rounds.open", `${unasked} challenge finding${unasked === 1 ? "" : "s"} ${unasked === 1 ? "is" : "are"} not answered`)
  else if (state.state === "challenged" && state.challenges < limit) add("rounds.again", `the latest challenge found ${state.last?.findings ?? 0} thing${state.last?.findings === 1 ? "" : "s"}; another challenge round is owed until one finds nothing new`)
  return gaps
}

const personName = (system, id) => list(system.people).find((row) => row.id === id)?.name ?? id ?? "A person"

// Derived across units: who feeds each unit (the readers named in other
// units' consequences) and what one pass of its loop costs in taps.
export function explorationAcross(system) {
  const units = list(system.units), upstream = new Map(units.map((row) => [row.id, []]))
  for (const unit of units) for (const row of list(unit.exploration?.consequences)) for (const reader of list(row.readBy)) {
    upstream.get(reader)?.push({ from: unit.id, writes: row.writes ?? null, ifWrong: row.ifWrong ?? null })
  }
  const taps = new Map(units.map((unit) => {
    const steps = list(unit.exploration?.loop)
    return [unit.id, steps.length && steps.every((step) => Number.isFinite(step.taps)) ? steps.reduce((sum, step) => sum + step.taps, 0) : null]
  }))
  return { upstream, taps }
}
