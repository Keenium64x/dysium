import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region SELECTION EVIDENCE
// =============================================================================

// A station that decides something closed on one option nobody examined. The
// rule was written down in three places and enforced in none: the moodboard
// validator accepts a single territory, `themeSelection` records what was picked
// and never what was rejected, and `completeStation` accepts any sentence of 24
// characters. Measured across the catalogue, 0 of 132 station exit conditions
// require that anything was chosen over a named alternative.
//
// So the alternatives become an artifact with its own shape, written before the
// station closes, and the deciding stations cannot close without one. A decision
// is a comparison; a comparison needs something to compare against.

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()

export const selectionPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/selection/${id}.json`)

// Two is the smallest number that makes "chosen" mean anything. Three is where
// a comparison stops being a token second option written to clear the check: the
// first alternative tends to be the straw man, and the one after it is where a
// real reading of the problem shows up. The catalogue's own design decisions
// (theme, component job, layout) always had at least three plausible readings
// when anyone looked, so the floor is set where the evidence was.
export const MINIMUM_CANDIDATES = 3

// Long enough that a reason has to name something about the candidate. The
// evidence floor elsewhere is 24, which "it was not as good" clears.
const MINIMUM_REASON = 40
const MINIMUM_TAUGHT = 24

// A character floor measures typing, so it is cleared by padding, and padding
// is exactly the minimum-to-pass behaviour these rules exist to stop. These
// three checks look at what the words are rather than how many.

// Filler that clears a length floor while saying nothing about the candidate.
const EMPTY_PROSE = /^(?:\W|\b(?:it|is|was|the|a|an|and|or|but|not|as|so|good|bad|better|worse|best|nice|fine|ok|okay|other|one|this|that|option|choice|thing|much|very|really|quite|more|less|same|different|reasonable|suitable|appropriate|for|of|to|in|on|with|here|there|x+)\b)+$/i

// A reason has to carry something specific: a noun that is not on the filler
// list, repeated across candidates or not.
const distinctWords = (value) => new Set(`${value ?? ""}`.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [])

// Scaled to the field: a long field has to carry more than a short one, and a
// short specific answer ("npm registry, the Vue awesome list, two writeups")
// is not padding. A checker that fires on real work teaches people to work
// around it, which costs more than the check was worth.
const saysSomething = (value, minimum) => {
  const text = compactWhitespace(value)
  if (text.length < minimum) return false
  if (EMPTY_PROSE.test(text)) return false
  // Padding clears a length floor without adding vocabulary, so the test is
  // words per character: roughly one content word per eight characters is
  // ordinary prose, and padding falls far below it.
  return distinctWords(text).size >= Math.max(4, Math.floor(text.length / 14))
}

// Two candidates whose cases are near-identical are one candidate written
// twice. Comparing distinct vocabulary catches the copy-paste that a length
// floor cannot.
const tooSimilar = (left, right) => {
  const a = distinctWords(left)
  const b = distinctWords(right)
  if (!a.size || !b.size) return false
  const shared = [...a].filter((word) => b.has(word)).length
  return shared / Math.min(a.size, b.size) >= 0.8
}

// The artifacts whose stations decide between options rather than produce a
// single required thing. A brief has no alternatives; a theme always does.
//
// `moodboard` is deliberately absent. The structured moodboard is already a
// selection artifact of its own — it carries candidate, selected and rejected
// territories — so requiring a second comparison beside it would be duplicate
// bookkeeping that teaches people to fill one in to satisfy the other. The same
// floor is enforced there instead, in `validateMoodboard`, which is the system
// that owns that decision.
// The list started at the obvious nine and left real decisions outside it. The
// catalogue's own wording is the test: a station that says "Select registered
// motion for the semantic need", "Design how each block hands attention to the
// next" or "Decide which pages this product type needs" is choosing between
// options, whatever its artifact is called. Those are experience, transition,
// motion and page, and they are where most of what the user actually looks at
// gets decided.
//
// `tokens` is in because a semantic token value is chosen from a range, and the
// range is exactly where "it looked right" replaces a reason. `logic` and
// `doctype` are in because a data model and a business rule each have readings
// that were never written down.
export const DECIDING_ARTIFACTS = new Set([
  "theme", "component", "primitive", "recipe", "block", "layout", "surface", "architecture", "integration",
  "experience", "transition", "motion", "page", "tokens", "logic", "doctype",
  // A contribution decision chooses between making something reusable and
  // leaving it local, which is the decision most often made by default.
  "contribution",
])

export const buildSelectionDraft = ({ id, decision, station = null, criteria = [] } = {}) => ({
  schemaVersion: 1,
  id,
  station,
  decision: decision ?? "TODO: state what is being decided here",
  // What makes one candidate better than another, written before the candidates
  // are judged. Stated afterwards, criteria describe the winner.
  criteria: criteria.length ? criteria : ["TODO: name a criterion this decision is judged on"],
  candidates: [],
  // Each pass that went looking for something better than the current leader.
  // A decision is not finished when an acceptable option is found; it is
  // finished when looking again stops turning anything up. Without this a
  // selection closes on the first candidate that clears the criteria, which is
  // the "good enough to pass" result dressed as a comparison.
  rounds: [],
  chosen: null,
  verdict: null,
})

// A round is a deliberate re-ask: what was reconsidered, what the search turned
// up, and whether any of it beat the incumbent. The last round must have found
// nothing better, which is the stopping criterion — not a round count.
export const buildRound = ({ asked, searched, found, beatIncumbent = false } = {}) => ({
  asked: compactWhitespace(asked),
  searched: compactWhitespace(searched),
  found: compactWhitespace(found),
  beatIncumbent: Boolean(beatIncumbent),
})

export const buildCandidate = ({ id, name, whatItIs, strongestCase, setAsideBecause = null, taught = null, evidence = [] } = {}) => ({
  id,
  name: name ?? id,
  whatItIs: compactWhitespace(whatItIs),
  // Every candidate is argued at its best, including the ones that lose. A
  // candidate recorded only by its weakness was never a candidate; it was a
  // foil, and a comparison against foils is the single-option decision this
  // artifact exists to prevent.
  strongestCase: compactWhitespace(strongestCase),
  setAsideBecause: setAsideBecause === null ? null : compactWhitespace(setAsideBecause),
  taught: taught === null ? null : compactWhitespace(taught),
  evidence: evidence.map(compactWhitespace).filter(Boolean),
})

export const validateSelection = (selection, { requireClosed = false } = {}) => {
  const errors = []
  if (selection?.schemaVersion !== 1) errors.push("selection: schemaVersion must be 1")
  if (!idPattern.test(selection?.id ?? "")) errors.push(`selection: invalid id ${selection?.id}`)
  if (!compactWhitespace(selection?.decision) || `${selection?.decision}`.startsWith("TODO")) errors.push("selection: decision must state what is being decided")

  const criteria = (selection?.criteria ?? []).map(compactWhitespace).filter(Boolean)
  if (!criteria.length || criteria.some((criterion) => criterion.startsWith("TODO"))) {
    errors.push("selection: at least one criterion is required, stated before the candidates are judged")
  }

  const candidates = Array.isArray(selection?.candidates) ? selection.candidates : []
  const ids = new Set()
  for (const candidate of candidates) {
    const label = candidate?.id ?? "(unnamed)"
    if (!idPattern.test(candidate?.id ?? "")) errors.push(`selection: invalid candidate id ${label}`)
    if (ids.has(candidate?.id)) errors.push(`selection: duplicate candidate id ${label}`)
    ids.add(candidate?.id)
    if (!compactWhitespace(candidate?.whatItIs)) errors.push(`${label}: whatItIs is required`)
    // The check that does the real work. A losing candidate argued at its best
    // is the only evidence that the winner beat something.
    if (!saysSomething(candidate?.strongestCase, MINIMUM_REASON)) {
      errors.push(`${label}: strongestCase must argue this candidate at its best, naming what it is actually good at. Padding to ${MINIMUM_REASON} characters is not an argument.`)
    }
  }

  // Three copies of one idea are one idea. This is the check that separates a
  // comparison from the appearance of one.
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      if (tooSimilar(candidates[i]?.strongestCase, candidates[j]?.strongestCase)) {
        errors.push(`${candidates[i]?.id} and ${candidates[j]?.id} are argued in nearly the same words, so they are one candidate written twice. A comparison needs genuinely different readings of the problem.`)
      }
    }
  }

  if (candidates.length < MINIMUM_CANDIDATES) {
    errors.push(`selection: ${candidates.length} candidate(s) recorded; a decision needs at least ${MINIMUM_CANDIDATES}. A selection artifact holding one candidate is not a selection, it is an assumption nobody can reopen.`)
  }

  if (requireClosed || selection?.chosen) {
    if (!selection?.chosen || !ids.has(selection.chosen)) errors.push("selection: chosen must name one recorded candidate")
    for (const candidate of candidates) {
      if (candidate?.id === selection?.chosen) {
        if (candidate.setAsideBecause) errors.push(`${candidate.id}: the chosen candidate cannot also be set aside`)
        continue
      }
      // Each loser says why it lost and what it taught. "What it taught" is the
      // field that makes a rejected candidate worth having recorded: the
      // comparison usually changes the winner, and without this the change
      // looks like it was the plan all along.
      if (!saysSomething(candidate?.setAsideBecause, MINIMUM_REASON)) {
        errors.push(`${candidate?.id}: setAsideBecause must name what about this candidate lost against the stated criteria. "It was not as good" names nothing.`)
      }
      if (!saysSomething(candidate?.taught, MINIMUM_TAUGHT)) {
        errors.push(`${candidate?.id}: taught must state what this candidate changed about the chosen one. If it changed nothing, it was not a real alternative.`)
      }
    }
  }

  if (requireClosed && !saysSomething(selection?.verdict, MINIMUM_REASON)) {
    errors.push("selection: verdict must state, against the criteria, why the chosen candidate wins. \"It is the best one\" restates the choice rather than arguing it.")
  }

  // The stopping criterion the user asked for, written as a condition rather
  // than a count: close when a pass that went looking found nothing better.
  // A round that did find something better is not a failure, it is the reason
  // the mechanism exists; it just means another pass is owed.
  const rounds = Array.isArray(selection?.rounds) ? selection.rounds : []
  for (const [index, round] of rounds.entries()) {
    for (const field of ["asked", "searched", "found"]) {
      if (!saysSomething(round?.[field], MINIMUM_TAUGHT)) {
        errors.push(`round ${index + 1}: ${field} must say what this pass actually did. "I looked around" and "nothing better" are the shape of an answer, not an answer.`)
      }
    }
  }
  if (requireClosed) {
    if (!rounds.length) {
      errors.push("selection: no improvement round recorded. Before closing, go looking once more for something better than the current leader: desyium select round <id> --asked \"...\" --searched \"...\" --found \"...\"")
    } else if (rounds[rounds.length - 1]?.beatIncumbent) {
      errors.push("selection: the last improvement round found something better than the leader, so the search is not finished. Record the better option as a candidate and run another round.")
    }
  }

  return errors
}

export const chooseCandidate = (selection, candidateId, { verdict } = {}) => {
  const candidates = selection?.candidates ?? []
  if (!candidates.some((candidate) => candidate.id === candidateId)) {
    throw new Error(`Selection ${selection?.id} has no candidate ${candidateId}. Recorded: ${candidates.map((candidate) => candidate.id).join(", ") || "(none)"}`)
  }
  const statedVerdict = compactWhitespace(verdict)
  if (!statedVerdict) throw new Error("Choosing requires --verdict stating, against the stated criteria, why this candidate wins.")
  const next = { ...selection, chosen: candidateId, verdict: statedVerdict }
  const errors = validateSelection(next, { requireClosed: true })
  if (errors.length) throw new Error(`Selection ${selection.id} cannot close:\n${errors.map((error) => `  - ${error}`).join("\n")}`)
  return next
}

export const loadSelection = async (projectRoot, id) => {
  const path = selectionPath(projectRoot, id)
  if (!await exists(path)) return null
  return readJson(path)
}

export const saveSelection = async (projectRoot, selection) => {
  const errors = validateSelection(selection)
  // A draft is saved while incomplete on purpose: candidates are added one at a
  // time. Only the structural errors block a save; the comparison rules are
  // enforced where the decision is actually made.
  const structural = errors.filter((error) => !error.startsWith("selection: 0 candidate") && !/candidate\(s\) recorded/.test(error))
  if (structural.length) throw new Error(`Selection ${selection?.id} is invalid:\n${structural.map((error) => `  - ${error}`).join("\n")}`)
  await writeJson(selectionPath(projectRoot, selection.id), selection)
  return selection
}

export const summarizeSelection = (selection) => ({
  id: selection?.id,
  decision: selection?.decision,
  station: selection?.station ?? null,
  candidates: (selection?.candidates ?? []).length,
  rounds: (selection?.rounds ?? []).length,
  // What the next pass is for, so a half-finished search does not read as a
  // decision waiting to be rubber-stamped.
  searchFinished: Boolean((selection?.rounds ?? []).length) && !(selection?.rounds ?? [])[(selection?.rounds ?? []).length - 1]?.beatIncumbent,
  chosen: selection?.chosen ?? null,
  closed: Boolean(selection?.chosen && selection?.verdict),
  setAside: (selection?.candidates ?? []).filter((candidate) => candidate.id !== selection?.chosen).map((candidate) => ({ id: candidate.id, because: candidate.setAsideBecause, taught: candidate.taught })),
})

// endregion SELECTION EVIDENCE
