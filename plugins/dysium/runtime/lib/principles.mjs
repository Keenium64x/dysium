import { projectNames } from "./machine.mjs"
import { exists, readJson, writeJson } from "./io.mjs"
import { catalogueRoot } from "./paths.mjs"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

// =============================================================================
// region PRINCIPLE CONTEXT ROUTER
// =============================================================================

// A principle a project owns does not belong in the shared catalogue. The
// exact-quantity route of one project sat there from 2026-09-30 and resolved for
// every project's business-logic station, including another's, whose sixteen
// contracts then recorded a rule they were never held to. The
// router's own sentence says project-only exceptions live in project memory
// or .desyium/project-policy.json, not in a global design law. So a project
// may carry .desyium/principles.json, merged over the shared catalogue when a
// project root is given; a shared route of the same id is replaced, never
// duplicated, and the merged result is validated as one catalogue.
export const projectPrinciplesPath = (projectRoot) => resolve(projectRoot, ".desyium", "principles.json")
export const loadPrinciples = async (projectRoot = null) => {
  const shared = await readJson(resolve(catalogueRoot, "principles.json"))
  if (!projectRoot) return shared
  const path = projectPrinciplesPath(projectRoot)
  if (!await exists(path)) return shared
  const project = await readJson(path)
  const routes = new Map((shared.routes ?? []).map((route) => [route.id, { ...route, scope: "builtin" }]))
  for (const route of project.routes ?? []) routes.set(route.id, { ...route, scope: "project" })
  const merged = { ...shared, routes: [...routes.values()] }
  const errors = validatePrinciples(merged)
  if (errors.length) throw new Error(`${path}: ${errors.join("; ")}`)
  return merged
}
// The same merged catalogue for a command that writes while it reads.
export const readPrinciples = (projectRoot = null) => {
  const read = (path) => JSON.parse(readFileSync(path, "utf8")), shared = read(principlesPath())
  if (!projectRoot || !existsSync(projectPrinciplesPath(projectRoot))) return shared
  const routes = new Map(shared.routes.map((route) => [route.id, { ...route, scope: "builtin" }]))
  for (const route of read(projectPrinciplesPath(projectRoot)).routes ?? []) routes.set(route.id, { ...route, scope: "project" })
  return { ...shared, routes: [...routes.values()] }
}
export const principlesPath = () => resolve(catalogueRoot, "principles.json")

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
// Station and artifact ids are genuine lists, so a comma separates them.
// An id list separates on commas; a sentence does not. `--invariant "A rule,
// with a comma, in it"` became three invariants, two of them fragments, which is
// how a principle catalogue fills with rules nobody can obey. The CLI's own
// repeated-flag error tells callers to separate entries with ";", so that is
// what the splitter honours first. Same shape as business-logic.mjs, which hit
// this before.
const splitList = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitList)
  const text = `${value}`
  const parts = text.includes(";") ? text.split(";") : text.split(",")
  return parts.map((entry) => compactWhitespace(entry)).filter(Boolean)
}

// Prose fields never split on a comma at all: an invariant, a rejection
// condition and a validation prompt are each one sentence, and a comma inside
// one is punctuation rather than a delimiter.
const splitSentences = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitSentences)
  return `${value}`.split(";").map((entry) => compactWhitespace(entry)).filter(Boolean)
}

// An invariant, a rejection condition and a validation prompt are sentences,
// and sentences contain commas. Splitting them on one turned "A quantity must
// be exact, not shipped behind a tolerance" into two half-rules, each of which
// reads as a complete instruction and neither of which says what the author
// meant. A semicolon stays the explicit separator for genuinely several rules,
// because nobody writes one by accident.
const splitProse = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitProse)
  return `${value}`.split(";").map((entry) => compactWhitespace(entry)).filter(Boolean)
}

const kebab = (value, fallback = "principle-route") => {
  const id = compactWhitespace(value).toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return idPattern.test(id) ? id : fallback
}

export const buildPrincipleRoute = ({ id, station, artifact, section, invariant, rejection, prompt } = {}) => ({
  id: kebab(id ?? section ?? station ?? artifact, "principle-route"),
  stations: splitList(station),
  artifacts: splitList(artifact),
  sections: splitProse(section).length ? splitProse(section) : ["Project-specific principle"],
  invariants: splitProse(invariant).length ? splitProse(invariant) : ["TODO: define the rule this route must preserve."],
  rejectionConditions: splitProse(rejection).length ? splitProse(rejection) : ["TODO: define what should be rejected when this principle is violated."],
  validationPrompts: splitProse(prompt).length ? splitProse(prompt) : ["TODO: define the validation question for this route."],
})

// A rejection condition is a bare sentence until a check is written for it;
// then it becomes { id, text, state, check? | input? } with the sentence kept
// verbatim as text. Measured 2026-10-20: 66 conditions, all prose, and a
// station closed by quoting one. Three states, not two: 43 are decidable by a
// script, 11 once an input is declared, 12 need a human verdict, and a two-state
// marker misfiles the 11 either way. A check is a REFERENCE to an existing test
// ({file, test}) or doctor check ({doctor}), never an inline command, because
// the bodies already live in the test suite. "unmarked" is what a string means
// and cannot be authored; it is a gap the resolver reports, not a state.
const conditionStates = new Set(["check", "judgement", "needs-input"])
const checkScopes = new Set(["package", "station", "project"])
const validateConditions = (owner, conditions, ids, errors) => {
  for (const entry of conditions ?? []) {
    if (typeof entry === "string") continue
    const label = `${owner}/${entry?.id ?? "?"}`
    if (!idPattern.test(entry?.id ?? "")) errors.push(`${label}: a structured condition needs a kebab-case id`)
    else if (ids.has(entry.id)) errors.push(`${label}: duplicate condition id ${entry.id}; ids are unique across the catalogue`)
    ids.add(entry?.id)
    if (!compactWhitespace(entry?.text)) errors.push(`${label}: a structured condition keeps its text; the sentence is never replaced by the check`)
    if (!conditionStates.has(entry?.state)) errors.push(`${label}: state must be check, judgement or needs-input, not ${entry?.state}`)
    if (entry?.state === "needs-input" && !compactWhitespace(entry.input)) errors.push(`${label}: needs-input must name the missing input`)
    if (entry?.state === "check") {
      const check = entry.check ?? {}
      if (!check.doctor && !(check.file && check.test)) errors.push(`${label}: a check is a reference to an existing test {file, test} or doctor check {doctor}; this one carries no reference`)
      if (!checkScopes.has(check.scope)) errors.push(`${label}: check.scope must say package, station or project`)
    }
  }
}

export const validatePrinciples = (catalogue) => {
  const errors = []
  if (catalogue?.schemaVersion !== 1) errors.push("principles: schemaVersion must be 1")
  const ids = new Set()
  const conditionIds = new Set()
  validateConditions("global", catalogue?.global?.rejectionConditions, conditionIds, errors)
  for (const route of catalogue?.routes ?? []) {
    if (!idPattern.test(route.id ?? "") || ids.has(route.id)) errors.push(`principles: invalid or duplicate route ${route.id}`)
    ids.add(route.id)
    for (const field of ["stations", "artifacts", "sections", "invariants", "rejectionConditions", "validationPrompts"]) {
      if (!Array.isArray(route[field]) || !route[field].length) errors.push(`${route.id}: ${field} is required`)
    }
    validateConditions(route.id, route.rejectionConditions, conditionIds, errors)
  }
  // A scoped sentence must exist word for word, or the scope silently scopes nothing.
  const sentences = new Set([catalogue?.global, ...(catalogue?.routes ?? [])].flatMap((owner) =>
    ["sections", "invariants", "rejectionConditions", "validationPrompts"].flatMap((field) => (owner?.[field] ?? []).map(conditionText))))
  for (const [sentence, targets] of Object.entries(catalogue?.targetScope ?? {})) {
    if (!sentences.has(sentence)) errors.push(`principles: targetScope names a sentence no route holds: ${sentence.slice(0, 80)}`)
    if (!Array.isArray(targets) || !targets.length || targets.some((id) => !idPattern.test(id))) errors.push(`principles: targetScope for "${sentence.slice(0, 40)}" must list target ids`)
  }
  errors.push(...validateAtBuild(catalogue))
  return errors
}

// ---------------------------------------------------------------------------
// At the point of building
// ---------------------------------------------------------------------------
// the owner, 2026-12-19: "what is going on with the whole principles idea and
// injecting a principle of how to build at the point of building. Is that
// being done at all." Measured that day: no build command read a principle,
// and stations closed with principles recorded were 0 of 50 in one project and 0
// of 30 in another. The router above answers a station that asks; this hands
// the rules over with the thing being made, whether or not anyone asks.
export const BUILD_FACTS = Object.freeze(["website", "system", "opening", "layered", "moving", "figures", "collection"])
const startsOnce = (entries, start) => (entries ?? []).filter((entry) => conditionText(entry).startsWith(start)).length === 1
const ownerOf = (catalogue, id) => id === "global" ? catalogue.global : catalogue.routes.find((route) => route.id === id)

const validateAtBuild = (catalogue) => {
  const at = catalogue?.atBuild, errors = []
  if (!at) return errors
  const reached = new Set(Object.keys(at.decidedBefore ?? {}))
  for (const [kind, rows] of Object.entries(at.kinds ?? {})) for (const row of rows) {
    const owner = ownerOf(catalogue, row.route), label = `principles at build, ${kind}/${row.route}`
    if (!owner) { errors.push(`${label}: no such route`); continue }
    reached.add(row.route)
    if (row.when && !BUILD_FACTS.includes(row.when)) errors.push(`${label}: "${row.when}" is not a fact a build command knows (${BUILD_FACTS.join(", ")})`)
    for (const start of row.rules ?? []) if (!startsOnce(owner.invariants, start)) errors.push(`${label}: no one rule starts "${start}"`)
    for (const start of row.refuse ?? []) if (!startsOnce(owner.rejectionConditions, start)) errors.push(`${label}: no one rejection starts "${start}"`)
  }
  for (const route of catalogue.routes) if ((route.scope ?? "builtin") === "builtin" && !reached.has(route.id) && !reaches(route).length)
    errors.push(`principles: ${route.id} reaches no build command and does not say what it decides instead (atBuild.kinds or atBuild.decidedBefore)`)
  return errors
}

// A route nobody placed, a project's own above all, still reaches the kind its
// stations and artifacts name.
const BUILT_AT = [["page", ["page-block-architecture"], ["page", "layout", "seo"]], ["block", ["block-production"], ["block"]], ["unit", ["block-production", "component-primitive-selection"], ["block", "component"]], ["doctype", ["frappe-backend"], ["doctype", "service"]], ["theme", ["complete-theme"], ["theme", "tokens"]]]
// A station Dysium has no name for says nothing about where a rule belongs, so
// such a rule goes by what it is about: one promoted for "seo" reaches a page.
const reaches = (route) => {
  const about = BUILT_AT.filter(([, , artifacts]) => route.artifacts.some((id) => artifacts.includes(id))), exact = about.filter(([, stations]) => route.stations.some((id) => stations.includes(id)))
  return (exact.length ? exact : about).map(([kind]) => kind)
}

// `when` holds the facts of the thing in hand; `only` asks for just the rules
// those facts bring, when the rest were handed over already.
export const governing = (kind, catalogue, { when = [], target = null, only = false } = {}) => {
  const rows = catalogue.atBuild?.kinds?.[kind]
  if (!rows) throw new Error(`Nothing is built as "${kind}". Use ${Object.keys(catalogue.atBuild?.kinds ?? {}).join(", ")}.`)
  const placed = new Set([...Object.values(catalogue.atBuild.kinds).flat().map((row) => row.route), ...Object.keys(catalogue.atBuild.decidedBefore ?? {})])
  const loose = catalogue.routes.filter((route) => !placed.has(route.id) && reaches(route).includes(kind) && (route.scope === "project" || !when.includes("website") && kind !== "block")).map((route) => ({ route: route.id }))
  const fits = (entry) => { const text = conditionText(entry), targets = catalogue.targetScope?.[text]; return !/^TODO\b/.test(text) && !(target && targets && !targets.includes(target)) }
  const take = (entries, starts) => (entries ?? []).filter((entry) => fits(entry) && (!starts || starts.some((start) => conditionText(entry).startsWith(start))))
  const follow = [], refuse = []
  for (const row of [...rows, ...(only ? [] : loose)]) {
    if (row.when ? !when.includes(row.when) : only) continue
    const owner = ownerOf(catalogue, row.route)
    for (const entry of take(owner.invariants, row.rules)) follow.push({ rule: conditionText(entry), from: row.route })
    for (const entry of take(owner.rejectionConditions, row.refuse)) refuse.push({ rule: conditionText(entry), from: row.route, ...(entry.state === "check" ? { checked: entry.id } : {}) })
  }
  return { kind, follow, refuse }
}
export const rulesAsText = ({ follow, refuse }, indent = "  ") => [...follow.map((row) => `${indent}${row.rule}`), ...refuse.map((row) => `${indent}Refuse: ${row.rule}`)].join("\n")

export const promotePrincipleRoute = async (route, { force = false, scope = "user", projectRoot = null } = {}) => {
  // scope "project" writes the project's own .desyium/principles.json; "user"
  // keeps the prior behaviour of writing the shared catalogue. A route whose
  // id names a project is refused at user scope, because that is how a
  // one project's rule came to govern another.
  if (!["user", "project"].includes(scope)) throw new Error("Principle promotion scope must be user or project.")
  if (scope === "project" && !projectRoot) throw new Error("Project-scope promotion needs the project root.")
  if (scope === "user" && projectNames().some((name) => route.id.startsWith(`${name}-`))) {
    throw new Error(`${route.id} names a project, so it is a project-only exception: promote it with --scope project from that project, not into the shared catalogue every project resolves.`)
  }
  const target = scope === "project" ? projectPrinciplesPath(projectRoot) : principlesPath()
  const current = scope === "project"
    ? (await exists(target) ? await readJson(target) : { schemaVersion: 1, routes: [] })
    : await readJson(principlesPath())
  const next = { ...current, routes: [...(current.routes ?? [])] }
  const existingIndex = next.routes.findIndex((entry) => entry.id === route.id)
  if (existingIndex >= 0 && !force) throw new Error(`Principle route already exists: ${route.id}. Pass --force to replace it.`)
  if (existingIndex >= 0) next.routes[existingIndex] = route
  else next.routes.push(route)
  const errors = validatePrinciples(scope === "project" ? { ...next, schemaVersion: 1 } : next)
  if (errors.length) throw new Error(errors.join("\n"))
  await writeJson(target, next)
  return { path: target, route, scope }
}

const conditionText = (entry) => (typeof entry === "string" ? entry : entry.text)
const describeCondition = (entry, source) => (typeof entry === "string"
  ? { id: null, text: entry, state: "unmarked", source }
  : { id: entry.id, text: entry.text, state: entry.state, source, ...(entry.check ? { check: entry.check } : {}), ...(entry.input ? { input: entry.input } : {}) })

// Precedence, as the catalogue's own precedence key states it: at a station a
// route names, that route's entry governs over a conflicting global entry, and
// the global entry stays in the set labelled source global so the reader sees
// both. The global block names no station, so the only override path is a
// project route for the station; builtin routes are never ranked against
// global, because measured against the catalogue no global entry contradicts a
// route entry as written and the two near-misses are a scope mismatch and an
// overlap, not conflicts. Route-versus-route is not ranked at all; those are
// declaredConflicts awaiting the user's verdict.
// ponytail: "conflicting" is decided by lexical overlap, two shared significant
// tokens between a project-route entry and a global entry in the same field.
// Ceiling: a project entry that contests a global rule in fresh words is ranked
// none, and one that merely restates it is ranked governs. Upgrade: an explicit
// `overrides: <entry id>` on the project entry once invariants and prompts carry
// ids the way conditions now can.
const stopWords = new Set(["that", "this", "with", "from", "there", "here", "into", "than", "then", "when", "which", "their", "they", "them", "what", "were", "have", "been", "each", "only", "also", "over", "through", "rather", "never", "always"])
const significantTokens = (text) => new Set(text.toLowerCase().split(/[^a-z0-9@/.-]+/).filter((token) => token.length >= 4 && !stopWords.has(token)))
const entriesConflict = (a, b) => {
  const tokens = significantTokens(a)
  let shared = 0
  for (const token of significantTokens(b)) if (tokens.has(token)) shared += 1
  return shared >= 2
}

// `target` is the project's ui target id (catalogue/targets.json). A sentence
// listed in catalogue.targetScope applies only to the targets it names: a plain
// HTML or Flutter project was being held to "import through @/desyium"
// (DYS-a5f6faccc63e). Withheld sentences are returned in outOfTarget, never
// dropped silently. With no target known, every sentence applies as before.
export const resolvePrincipleContext = ({ station, artifact, responsibility, decisions = [], constraints = [], target = null }, catalogue) => {
  if (!station && !artifact) throw new Error("principles resolve requires --station or --artifact.")
  const targetScope = catalogue.targetScope ?? {}
  const outOfTarget = []
  const routes = catalogue.routes.filter((route) => route.stations.includes(station) || route.artifacts.includes(artifact))
  if (!routes.length) throw new Error(`No principle route matches station ${station ?? "none"} and artifact ${artifact ?? "none"}.`)
  const matchedBy = (route) => {
    const byStation = route.stations.includes(station)
    const byArtifact = route.artifacts.includes(artifact)
    return byStation && byArtifact ? "both" : byStation ? "station" : "artifact"
  }
  // Read order is the old Set order exactly: global first, then routes in
  // catalogue order, first occurrence of a sentence wins. The four flat arrays
  // are derived from these entries, so they cannot drift from the provenance.
  const emit = (field, pick) => {
    const seen = new Map()
    const add = (raw, source, scope, by) => {
      const entry = conditionText(raw)
      const targets = targetScope[entry]
      if (target && targets && !targets.includes(target)) {
        if (!outOfTarget.some((row) => row.entry === entry)) outOfTarget.push({ field, entry, source, appliesTo: targets })
        return
      }
      if (!seen.has(entry)) seen.set(entry, { field, entry, source, scope, matchedBy: by, rank: "none", raw })
    }
    for (const raw of pick(catalogue.global ?? {}) ?? []) add(raw, "global", "builtin", null)
    for (const route of routes) for (const raw of pick(route) ?? []) add(raw, route.id, route.scope ?? "builtin", matchedBy(route))
    const emitted = [...seen.values()]
    const globals = emitted.filter((entry) => entry.source === "global")
    for (const entry of emitted) {
      if (entry.scope !== "project" || !["station", "both"].includes(entry.matchedBy)) continue
      for (const global of globals) {
        if (!entriesConflict(entry.entry, global.entry)) continue
        entry.rank = "governs"
        global.rank = "retained"
      }
    }
    return emitted
  }
  const fields = {
    sections: emit("sections", (owner) => owner.sections),
    systemInvariants: emit("systemInvariants", (owner) => owner.invariants),
    rejectionConditions: emit("rejectionConditions", (owner) => owner.rejectionConditions),
    validationPrompts: emit("validationPrompts", (owner) => owner.validationPrompts),
  }
  const strings = (field) => fields[field].map((entry) => entry.entry)
  return {
    request: { station: station ?? null, artifact: artifact ?? null, responsibility: responsibility ?? null, decisions, constraints, target },
    routes: routes.map((route) => route.id),
    outOfTarget,
    sections: strings("sections"),
    systemInvariants: strings("systemInvariants"),
    rejectionConditions: strings("rejectionConditions"),
    validationPrompts: strings("validationPrompts"),
    // Structured sibling of rejectionConditions, same order, same text; every
    // reader of the string array keeps seeing exactly what it saw before.
    conditions: fields.rejectionConditions.map((entry) => describeCondition(entry.raw, entry.source)),
    provenance: {
      entries: Object.values(fields).flat().map(({ raw, ...entry }) => entry),
      routes: routes.map((route) => ({ id: route.id, scope: route.scope ?? "builtin", matchedBy: matchedBy(route) })),
    },
  }
}

export const validatePrincipleDecision = (decision, catalogue) => {
  const requiredFields = [
    "station",
    "artifact",
    "responsibility",
    "sections",
    "decisions",
    "rejectedAlternatives",
    "systemExpression",
    "validation",
    "revisitCondition",
    "principleRoutes",
    "appliedInvariants",
    "rejectionChecks",
    "validationPrompts",
  ]
  const errors = requiredFields.filter((field) => {
    const value = decision?.[field]
    return value == null
      || value === ""
      || (Array.isArray(value) && value.length === 0)
      || (typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0)
  }).map((field) => `missing: ${field}`)
  if (!decision?.station || !decision?.artifact) return errors

  let context
  try {
    context = resolvePrincipleContext(decision, catalogue)
  } catch (error) {
    return [...errors, error.message]
  }

  const compareEvidence = (field, allowed) => {
    const unsupported = (decision[field] ?? []).filter((entry) => !allowed.includes(entry))
    if (unsupported.length) errors.push(`${field}: unsupported evidence ${unsupported.join(" | ")}`)
  }
  // A decision is judged against the catalogue as it stands, and the
  // catalogue moves: a live project's sixteen contracts recorded the two routes that
  // existed on 2026-10-02, and two more were added to the same station on
  // 10-08 and 10-11; its component decision quoted an invariant that was
  // reworded on 10-08. Both then read as "unsupported evidence", the same
  // words used for an invented rule. They are not invented, they are stale,
  // and the fix is to re-resolve the decision, not to doubt it. Say which.
  const missingRoutes = context.routes.filter((route) => !(decision.principleRoutes ?? []).includes(route))
  if (missingRoutes.length) errors.push(`principleRoutes: stale, the catalogue now routes ${missingRoutes.join(", ")} to this station as well; re-resolve the decision with desyium principles resolve --station ${decision.station} --artifact ${decision.artifact} and record the current routes`)
  compareEvidence("principleRoutes", context.routes)
  compareEvidence("sections", context.sections)
  compareEvidence("appliedInvariants", context.systemInvariants)
  // A condition may be cited by its id as well as by its sentence, so a
  // reworded rule does not turn the evidence citing it into "unsupported".
  compareEvidence("rejectionChecks", [...context.rejectionConditions, ...context.conditions.map((entry) => entry.id).filter(Boolean)])
  compareEvidence("validationPrompts", context.validationPrompts)
  if (errors.some((entry) => entry.includes("unsupported evidence")) && context.routes.some((route) => (decision.principleRoutes ?? []).includes(route))) {
    errors.push(`decision was recorded against routes ${(decision.principleRoutes ?? []).join(", ")} whose sentences have since changed; a quoted sentence the route no longer carries is stale rather than invented. Re-resolve and re-record, do not delete the decision.`)
  }
  return errors
}

// endregion PRINCIPLE CONTEXT ROUTER
