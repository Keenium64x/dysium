import { methodRoot } from "./machine.mjs"
import { validatePlanningDeclaration, validatePlanningAnswer, bindDeclaredSources, resolvePlanningChanges } from "./question-planning-output.mjs"
import { createHash, randomUUID } from "node:crypto"
import { isAbsolute, normalize, resolve } from "node:path"
import { assertCurrentOutcomeProof } from "./outcome-proof.mjs"
import { packageRoot } from "./paths.mjs"
import { readFileSync } from "node:fs"
import { targetRealisations } from "./targets/index.mjs"
import { hashProductValue, productSemanticPayload, assertProductReviewContext, validateMutationPermit, validateOwnedCodeEffect } from "./product-map.mjs"
import { checkProductBinding } from "./product-map-impact.mjs"
import { assertRequiredProductBinding } from "./product-map-store.mjs"

// =============================================================================
// region QUESTION CONTRACT
// =============================================================================

export const standingChecks = ["measured", "consequences", "assumptions", "coverage"]
const phases = ["analysis", "solution", "build", "review"]
const generic = /^(passed|pass|done|yes|ok|fine|approved|all good|none|n\/a|works)[.!\s]*$/i
const copy = value => structuredClone(value)
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const requireThat = (condition, message) => { if (!condition) throw new Error(message) }
const meaningful = value => typeof value === "string" && value.trim().length > 0 && !generic.test(value.trim())
const list = (value, label) => { requireThat(Array.isArray(value), `${label} must be an array`); return value }
const id = value => typeof value === "string" && /^[a-z][a-z0-9-]{0,79}$/.test(value)
const unique = (items, label) => requireThat(new Set(items).size === items.length, `${label} contains duplicates`)

function validateEvidence(evidence, label) {
  requireThat(list(evidence, label).length > 0, `${label} needs observations`)
  for (const row of evidence) {
    requireThat(["file", "command", "dom", "user", "library", "reasoning"].includes(row.kind), `${label}: unsupported evidence kind`)
    requireThat(meaningful(row.reference) && meaningful(row.observation), `${label}: name the source and what was observed`)
  }
}

// A file inside the project root is a relative path with no traversal. A file
// outside it (the context router, the bootstrap, another tree's catalogue) is
// named only by the absolute owner path the packet listed, copied exactly. The
// router worker wrote ../../System/Codex/... for the router files: the right
// file, in a form the hook could never scope. Any other absolute path is refused.
function validatePaths(paths, label, ownerPaths = new Set()) {
  for (const path of list(paths, label)) {
    requireThat(typeof path === "string" && path.length > 0, `${label}: paths must be strings`)
    if (isAbsolute(path)) { requireThat(ownerPaths.has(path), `${label}: an absolute path must be a listed owner file`); continue }
    requireThat(!path.includes("\\") && !path.split("/").includes("..") && !/[\*?]/.test(path), `${label}: use exact paths without traversal or globs`)
    requireThat(normalize(path) !== ".", `${label}: project root is not a file scope`)
  }
  unique(paths, label)
}

// The orchestrator's own session id, when a hook or caller has exported it.
// Claude Code hands hooks a session_id on every event; the SessionStart hook
// writes it to the environment of the shell the session runs, so any answer
// carrying that id as its invocation was recorded by the head that should
// only be routing.
export const orchestratorSession = () => process.env.DESYIUM_ORCHESTRATOR_SESSION || null

export function createQuestionWork({ id: workId, request, projectRoot, targetUrl = null }) {
  requireThat(id(workId), "Invalid work id")
  requireThat(meaningful(request), "A verbatim request is required")
  requireThat(isAbsolute(projectRoot), "projectRoot must be absolute")
  if (targetUrl !== null) requireThat(/^https?:\/\//.test(targetUrl), "targetUrl must be an HTTP URL")
  return { schemaVersion: 1, id: workId, request, projectRoot, targetUrl, revision: 0,
    graph: null, answers: {}, packets: {}, events: [] }
}

// The operating-method root and the skill root are this machine's, so they
// come from the environment with these defaults, never from a literal the
// package would ship: release check refuses a developer home path in source.
const skillRoot = () => process.env.DESYIUM_SKILL_ROOT || resolve(process.env.HOME || "", ".codex", "skills")
export const SHARED_SYSTEM_OWNERS = Object.freeze({
  contextRouter: resolve(methodRoot(), "CONTEXT_INDEX.md"),
  bootstrap: resolve(methodRoot(), "CLAUDE_BOOTSTRAP.md"),
  websiteRouter: resolve(methodRoot(), "WEBSITE_OPERATION_ROUTER.md"),
  recipes: resolve(methodRoot(), "TASK_RECIPES.md"),
  // The four-phase lifecycle (map, generated questions, independent review,
  // separate solve invocations, station binding) is routed by the index to
  // this file. A router explorer that could not read it concluded the phases
  // were unrouted and the map carried that false premise for five revisions.
  protocol: resolve(methodRoot(), "DEEP_DEVELOPMENT_PROTOCOL.md"),
  desyiumSkill: resolve(skillRoot(), "desyium-operations", "SKILL.md"),
  workPlans: "catalogue/work-plans.json",
  principles: "catalogue/principles.json",
  stations: "lib/work-plan.mjs",
  stationCycle: "lib/station-cycle.mjs",
  questions: "lib/question-workflow.mjs",
  runner: "lib/question-workflow-runner.mjs",
  // Where a station closure is actually enforced: assertQuestionStationComplete
  // and attachQuestionWork, called from work-plan.mjs:438 and :1472. A stations
  // explorer that named only work-plan.mjs read the caller and never the check,
  // so the build question for process isolation could not list the file it has
  // to edit, and the import refused the graph rather than the omission.
  stationQuestions: "lib/question-workflow-bridge.mjs",
  // The principle resolver and the per-condition test the checkable build
  // writes. Build 4720a88d rejected itself: its solution needed the validator,
  // flattener and accountability code, and the catalogue was the only owner
  // the principles scope named, so the packet could not list the files.
  principlesResolver: "lib/principles.mjs",
  principleConditionTests: "test/principle-conditions.test.mjs",
  // The integrated station fixture every accountability test closes through.
  // Part 2 of the checkable build (36b36b45) rejected itself because the spec's
  // needs-input test could only go green by changing this helper, which no
  // owner named, so the packet could not list it.
  stationFixture: "test/helpers/integrated-station-fixture.mjs",
  hook: "hooks/question-workflow.mjs",
  // Project memory and recovery are realised here, not in the router: the
  // planning memory sync, the resume report and the question-work context a
  // cold session reads. A memory scope that named only the router and the
  // question module would have explored neither owner.
  planning: "lib/planning.mjs",
  resume: "lib/resume.mjs",
  recovery: "lib/question-workflow-context.mjs",
  questionNext: "lib/question-workflow-next.mjs",
  // The project-memory writer and the canonical-authority resolver, both in
  // the product-planning expansion. A memory explorer that named only the
  // router and this module concluded nothing wrote a capability table into
  // project memory, while renderProductMemory and refreshProductProjections
  // already did, and resolveProjectAuthority is what decides whether a
  // project's map is adopted at all.
  productMemory: "lib/product-map-memory.mjs",
  // The command surface. Every route, campaign and ledger command is dispatched
  // here, and the intake bypass a build question has to close lives here too:
  // `plan work` opens a ledger without calling requiresIntake, while both
  // routes call it. The build question for that bypass named this file in its
  // analysis and could not list it in allowedFiles, because it was an owner
  // nowhere, so the station could not complete as scoped.
  commands: "bin/desyium.mjs",
  note: "Every path here is absolute and names the exact file to read; do not search for other copies of these files."
})
// The owners a product intake explorer reads. a portfolio project's first packet
// fell back to SHARED_SYSTEM_OWNERS and listed 23 Dysium source files and no
// file about building a website (DYI-65c35915020a). Planning a product reads
// the routed website owners and the catalogue records a product is composed
// from; the user's own material reaches the packet as retained sources.
export const PRODUCT_INTAKE_OWNERS = Object.freeze({
  contextRouter: SHARED_SYSTEM_OWNERS.contextRouter,
  websiteRouter: SHARED_SYSTEM_OWNERS.websiteRouter,
  recipes: SHARED_SYSTEM_OWNERS.recipes,
  desyiumSkill: SHARED_SYSTEM_OWNERS.desyiumSkill,
  workPlans: "catalogue/work-plans.json",
  principles: "catalogue/principles.json",
  pageSets: "catalogue/page-sets.json",
  blocks: "catalogue/blocks.json",
  themes: "catalogue/themes.json",
  components: "catalogue/components.json",
  note: "Every path here is absolute and names the exact file to read. These decide how a product is planned and composed; the brief and the user's references arrive as retained sources, not as owners.",
})
// A work names its owners, or takes the default for what it is about.
export const ownersFor = (work) => work.owners ?? (work.productIntake ? PRODUCT_INTAKE_OWNERS : SHARED_SYSTEM_OWNERS)

// Relative owner paths told a worker "the tree the running binary belongs
// to", and the worker went to the first Desyium tree it found, the main
// checkout, which carries none of the question workflow. It spent nine turns
// searching for files that were not there. Owners are handed out absolute,
// resolved against this module's own tree, so the explorer reads the code
// that will run its answer.
// The owner tree is the one whose code will run the answer: normally this
// module's own package, but when a sibling checkout holds the active launcher
// (two agents, one link) the shared ledger names that tree, and a command run
// from this checkout must validate against it. DESYIUM_OWNER_ROOT names it.
const packageRootFor = () => process.env.DESYIUM_OWNER_ROOT || packageRoot
export const absoluteOwners = (owners) => Object.fromEntries(Object.entries(owners).map(([key, value]) => [key, key === "note" || isAbsolute(value) ? value : resolve(packageRootFor(), value)]))
// Two trees hold this CLI: the launcher the hooks were installed with
// (DESYIUM_OWNER_ROOT) and the tree whose code actually runs (this module's).
// A graph written against one must still be able to name a file in the other,
// because the mechanisms land where the running code is while the installed
// hook names the launcher. Both resolutions are owner paths.
const ownerPathSet = (owners) => {
  const rows = Object.entries(owners).filter(([key]) => key !== "note")
  return new Set([...rows.map(([, value]) => isAbsolute(value) ? value : resolve(packageRootFor(), value)), ...rows.map(([, value]) => isAbsolute(value) ? value : resolve(packageRoot, value))])
}
// The absolute paths a work may name: its own owners and the shared-system
// owners. Product intake works read a narrower owner set (DYI-65c35915020a),
// which decides what a packet lists to read, not which paths are valid. When
// path validity followed the narrower set, every intake that named a shared
// owner stopped loading at all: a portfolio project's constraint protecting
// CLAUDE_BOOTSTRAP.md and its annealing build over lib/work-plan.mjs failed
// status, import and dispatch alike (2026-12-16).
const ownerPathsFor = (work) => new Set([...ownerPathSet(ownersFor(work)), ...ownerPathSet(SHARED_SYSTEM_OWNERS)])

// Every sentence of the request with its exact [start, end) offsets, so the
// explorer composes units from measured rows instead of counting characters.
export function sentenceTable(request) {
  const rows = []
  const pattern = /[^.?!\n]+(?:[.?!]+|$|\n)/g
  let match
  while ((match = pattern.exec(request)) !== null) {
    const raw = match[0]
    const leading = raw.length - raw.trimStart().length
    const text = raw.trim()
    if (!text) continue
    const start = match.index + leading
    rows.push({ index: rows.length, start, end: start + text.length, text })
  }
  return rows
}

// Partition a request about several named systems into one exploration per
// system. Each scope carries only its sentences and owners, so its worker has
// a packet it can finish. A sentence naming no system goes to every scope as
// context so no sentence is dropped. Scopes are measured from the request,
// not invented: a system with no sentence gets no scope.
export const SYSTEM_SCOPES = Object.freeze([
  { id: "router", words: ["router", "routing", "route", "context index", "context_index", "bootstrap"], owners: ["contextRouter", "bootstrap", "websiteRouter", "recipes", "protocol"] },
  { id: "desyium", words: ["dysium", "desyium", "design system", "cli", "doctor"], owners: ["desyiumSkill", "workPlans", "principles", "commands"] },
  { id: "principles", words: ["principle", "invariant"], owners: ["principles", "principlesResolver", "stations", "stationCycle", "principleConditionTests", "stationFixture"] },
  { id: "stations", words: ["station", "plan", "leg", "campaign", "ledger"], owners: ["workPlans", "stations", "stationCycle", "stationQuestions", "commands"] },
  { id: "workers", words: ["agent", "invocation", "question", "attention", "one problem", "process of", "processes", "subagent"], owners: ["questions", "runner", "hook", "questionNext"] },
  { id: "memory", words: ["memory", "map", "functional map", "project memory"], owners: ["contextRouter", "questions", "planning", "resume", "recovery", "protocol", "productMemory"] },
])
export function scopeRequest(request) {
  const rows = sentenceTable(request)
  const scopes = SYSTEM_SCOPES.map((scope) => ({ ...scope, rows: [] }))
  const unplaced = []
  for (const row of rows) {
    const text = row.text.toLowerCase()
    const hits = scopes.filter((scope) => scope.words.some((word) => text.includes(word)))
    if (hits.length) for (const scope of hits) scope.rows.push(row)
    else unplaced.push(row)
  }
  return scopes.filter((scope) => scope.rows.length).map(({ words, ...scope }) => ({ ...scope, context: unplaced }))
}

export function explorationPacket(work) {
  return {
    task: work.productIntake && !work.scope
      ? "Turn the original brief into an initial project structure and focused questions. Consult only listed owners that materially affect the proposal. Record open decisions and stop before editing product source."
      : work.scope
      ? `Explore the part of the request about the ${work.scope.id} system and generate the functional map and questions for that part only. Read only the owner files listed under owners, each by its absolute path, and nothing else; do not search the filesystem. Every row in contextSentences must appear as a sourceUnit of kind context with a note saying which system it belongs to, copying its start and end exactly, so that together with your requirement units every character of the request is covered. Return the structured output as soon as the owners are read. Do not edit product source.`
      : "Explore the full request and generate the functional map and questions. Read only the owner files listed under owners, each by its absolute path; do not search the filesystem. Do not edit product source.",
    workId: work.id, request: work.request, projectRoot: work.projectRoot, targetUrl: work.targetUrl,
    ...(work.productIntake ? { productIntake: copy(work.productIntake) } : {}),
    // Which stack targets have a lib/targets module and which owner realises
    // each, so a product map cannot assume a module that does not exist
    // (DYI-bdc6441055ba: vue-vite was treated like static-web).
    ...(work.productIntake ? { stackTargets: targetRealisations(JSON.parse(readFileSync(resolve(packageRoot, "catalogue", "targets.json"), "utf8"))) } : {}),
    method: [
      ...(work.productIntake ? [
        "Return the product purpose as graph.purpose and organize capabilities according to this project's needs. Include significant architecture, data ownership and integration, theme and layout, role workflows, and operational concerns when they apply. Treat these as possible branches, not a required template.",
        "Use stable capability IDs, human-readable titles, and parentId links for nested aspects. Use a null parentId for roots. Group the first level around a small set of distinct product outcomes or shared responsibilities. Set kind to delivery for workflow, tooling, handoff, or implementation-process capabilities so they stay available in Work rather than mixing with product navigation. Identify shared owners and dependencies, and group each important question under the aspect it resolves. Explain why it matters, the proposed direction, what remains open, and the evidence that would confirm it.",
        "This is initial planning. When a capability has no implementation, record that explicitly and cite the original request or reasoning. Separate proposed choices from measured facts. The intake graph prepares the product map. Actual implementation belongs in a published product contract and its bound build work.",
        "stackTargets lists each catalogue stack target with the owner that realises it. A target whose module is null has no lib/targets module; name the owner in realisedBy, never a module that does not exist."
      ] : []),
      work.productIntake ? "Read the retained brief and any applicable routed owners. Inspect actual code only when there is existing behavior to preserve."
        : "Read the routed project memory, then verify current behavior from the actual owners.",
      "Partition the original request into sourceUnits using the sentences table: each unit's start is a row's start and its end is a row's end, so offsets are copied, never counted; every non-whitespace character must be covered once.",
      "Generate requirements from those units. Record consequences, dependencies and protected behavior. Do not treat a sentence as necessarily one requirement.",
      "Distinguish requested behavior from your inferred implications. Derived requirements cite parent requirement ids.",
      "Map each capability to its current owner, observed evidence, desired behavior and acceptance checks. Every requirement that is not informational, including a preserve requirement, is listed under at least one capability's requirements. Evidence kind is one of file, command, dom, user, library, reasoning; a unit kind is requirement or context; a disposition is implement, preserve, defer or informational.",
      "Generate one focused question per invocation, with named inputs and an answer shape. Include analysis, solution, build and review for every implementation requirement. A question's inputs are the ids of other questions in this graph whose answers it needs, nothing else: never a file path, never a prose description. A capability's dependencies are the ids of other capabilities in this graph, nothing else; an owner outside this package is stated in currentOwner, not as a dependency. A dependency is what must already work for this capability to work, and the dependencies form no cycle: flow order and the handoff between two capabilities are not dependencies. A requirement's derivedFrom names requirement ids in this graph. A review question's reviewOf is the id of the build question it reviews, and that id is also in its inputs; reviewOf is null on every other phase.",
      // The coverage rules (graphCoverageProblems) were stated only as
      // "include analysis, solution, build and review", and two of three leg
      // maps on a portfolio project were refused after 4 to 7 minutes each for
      // a missing solution question and a review that did not name all of
      // its build's requirements. Each rule is stated as the validator holds it.
      "Coverage rules the map is refused on: every requirement that is not informational is named by at least one capability; every requirement whose disposition is implement is named by at least one analysis, one solution, one build and one review question; every build question has a review question whose reviewOf is that build and whose requirements include every requirement of that build; every preserve requirement needs at least one constraint. Before returning, check each requirement and each build against these rules.",
      // Both rules below are enforced at import (validateQuestionGraph) but were never stated
      // here, and three real explorations on 23 Nov 2026 were refused on them one after another.
      "Phases run in order: analysis, solution, build, review. A question's inputs may name only questions of the same or an earlier phase. When later work depends on an earlier stage having been reviewed, its analysis reads that stage's analysis or solution; the review gates the stage through question order, never as an input to an earlier-phase question.",
      "Every build question lists in allowedFiles each exact file it may change (relative to the project root, or an absolute owner path). A build with an empty allowedFiles is refused, so if you cannot yet name the files, the build belongs to a later map revision and its requirement is deferred with that reason.",
      "Compare plausible solutions where a decision matters. Keep deferred and unresolved work explicit.",
      "An independent invocation must review this map before product edits. A graph is structure, not proof that its interpretation is correct.",
      "Partition to the atomic ask: a requirement unit holds at most two sentences. A long span is context, with a note saying what it is context for.",
      "Measure each capability on its own. Its evidence says what that owner does now; preserve says what that owner must keep. A sentence copied onto every capability is refused.",
      "Write each question about what exists for its requirement in this repository. A template with the requirement description pasted in is refused. Only a build question lists allowedFiles, named the same way as constraint files; analysis, solution and review questions have an empty allowedFiles.",
      "Every requirement carries at least one observable acceptance, an informational one included: for it, state what the map records (the unit, the disposition, that no question is generated). Omit outcomes on every requirement: it holds ids of outcome contracts already registered under .desyium/outcomes, never a sentence, and a fresh exploration has none.",
      "Name the files that realise every protected behavior: a file inside the project root as a path relative to it with no traversal, a file outside it only by the absolute path listed under owners, copied exactly; any other absolute path is refused. Name owners outside this package (context router, bootstrap, project memory, hooks, the product) wherever the request names them. Do not write a review question of the whole map: map-review is reserved and issued by the system.",
      "Fill targetUrl with the address the user actually opens, never the dev server.",
      ...((work.previousAttempts ?? []).length ? ["Earlier attempts at this map were refused for the reasons in previousAttempts. Check your graph against each of them before returning it."] : []),
    ],
    // The shared system's owners live outside any one project folder. A worker
    // given only a project root explored memory files for twenty minutes and
    // never opened the router or the catalogue. Name them, so exploration of a
    // request about the system reads the system.
    owners: absoluteOwners(work.scope ? Object.fromEntries(Object.entries(ownersFor(work)).filter(([key]) => key === "note" || work.scope.owners.includes(key))) : ownersFor(work)),
    // Three real explorations of a 37-sentence request about six systems did
    // not finish inside an hour: one worker cannot read 400 KB of owners and
    // write 48 questions in one invocation. A scope narrows the packet to one
    // system's sentences and owners; the graph for that scope is merged by
    // the caller. Without a scope the whole request is the packet, as before.
    scope: work.scope ?? null,
    // A retry was never told why the previous attempt was refused, so each fresh worker
    // made a new one-off mistake. The refusals on this work travel with the packet.
    previousAttempts: (work.previousAttempts ?? []).map(({ at, refusedBecause }) => ({ at, refusedBecause })),
    // Exact character offsets on a five-thousand character request are not
    // something a model counts reliably. Hand it the sentence table with the
    // offsets already measured, so partitioning is a choice of which rows
    // form a unit, never arithmetic.
    sentences: work.scope ? work.scope.rows : sentenceTable(work.request),
    // Every row that is not this scope's is context the worker must still
    // cover: the coverage rule is over the whole request, and a worker shown
    // only its own rows plus the unplaced ones left the other scopes'
    // sentences as holes and had a good graph refused on one character.
    contextSentences: work.scope ? sentenceTable(work.request).filter((row) => !work.scope.rows.some((mine) => mine.index === row.index)) : [],
    graphShape: {
      generatedBy: { actor: "explorer-id", invocation: "unique-invocation-id" },
      sourceUnits: [{ id: "u1", start: 0, end: work.request.length, kind: "requirement", note: "what this part means" }],
      requirements: [{ id: "r1", description: "observable behavior", sourceUnits: ["u1"], derivedFrom: [], disposition: "implement", reason: "why this disposition", acceptance: ["falsifiable result"] }],
      capabilities: [{ id: "c1", requirements: ["r1"], currentOwner: "exact path or explicitly absent", evidence: [{ kind: "file", reference: "owner path", observation: "measured current behavior" }], desired: "target behavior", dependencies: [], preserve: ["behavior that must survive"] }],
      constraints: [{ id: "keep-ticker", description: "Preserve the ticking balance", files: ["src/Balance.vue"], verification: "Observe time-driven updates at the actual user URL" }],
      questions: [{ id: "analyze-r1", phase: "analysis", question: "What currently prevents this behavior?", requirements: ["r1"], inputs: [], answerShape: "cause, evidence, consequences, unknowns", allowedFiles: [], reviewOf: null }],
      unresolved: [{ question: "What requires user input?", reason: "why evidence cannot resolve it", blocks: ["question-id"] }]
    }
  }
}

function validateSourceUnits(work, graph) {
  const coverage = new Uint8Array(work.request.length)
  const units = list(graph.sourceUnits, "sourceUnits")
  unique(units.map(row => row.id), "sourceUnits")
  for (const unit of units) {
    requireThat(id(unit.id) && Number.isInteger(unit.start) && Number.isInteger(unit.end), "Invalid source unit")
    requireThat(unit.start >= 0 && unit.end > unit.start && unit.end <= work.request.length, `Invalid offsets for ${unit.id}`)
    requireThat(["requirement", "context"].includes(unit.kind) && meaningful(unit.note), `${unit.id}: classify and explain the source unit`)
    for (let index = unit.start; index < unit.end; index++) {
      requireThat(coverage[index] === 0, `Source units overlap at ${index}`)
      coverage[index] = 1
    }
  }
  for (let index = 0; index < coverage.length; index++) {
    requireThat(coverage[index] || /\s/.test(work.request[index]), `Unmapped request character at ${index}`)
  }
  return units
}

function validateRequirements(graph, units) {
  const requirements = list(graph.requirements, "requirements")
  requireThat(requirements.length > 0, "Generate at least one requirement")
  unique(requirements.map(row => row.id), "requirements")
  for (const row of requirements) {
    requireThat(id(row.id) && meaningful(row.description) && meaningful(row.reason), "Requirement needs id, description and disposition reason")
    requireThat(["implement", "preserve", "defer", "informational"].includes(row.disposition), `${row.id}: invalid disposition`)
    list(row.sourceUnits, `${row.id}.sourceUnits`)
    list(row.derivedFrom, `${row.id}.derivedFrom`)
    requireThat(row.sourceUnits.length || row.derivedFrom.length, `${row.id}: requirement has no origin`)
    requireThat(row.sourceUnits.every(unit => units.some(item => item.id === unit)), `${row.id}: unknown source unit`)
    requireThat(row.derivedFrom.every(parent => parent !== row.id && requirements.some(item => item.id === parent)), `${row.id}: unknown or self parent`)
    requireThat(list(row.acceptance, `${row.id}.acceptance`).length && row.acceptance.every(meaningful), `${row.id}: acceptance must be observable`)
    if (row.outcomes !== undefined) requireThat(list(row.outcomes, `${row.id}.outcomes`).every(id), `${row.id}: outcome ids must be valid`)
    if (graph.proofPolicy === "required" && row.disposition === "implement") requireThat(row.outcomes?.length > 0, `${row.id}: required proof policy needs an outcome contract`)
  }
  for (const unit of units.filter(row => row.kind === "requirement")) {
    requireThat(requirements.some(row => row.sourceUnits.includes(unit.id)), `${unit.id}: requirement source was dropped`)
  }
  assertAcyclic(requirements, row => row.derivedFrom, "requirement")
  return requirements
}

function assertAcyclic(rows, dependencies, label) {
  const done = new Set(), active = new Set()
  const visit = row => {
    requireThat(!active.has(row.id), `${label} dependency cycle at ${row.id}`)
    if (done.has(row.id)) return
    active.add(row.id)
    for (const dependency of dependencies(row)) visit(rows.find(item => item.id === dependency))
    active.delete(row.id); done.add(row.id)
  }
  rows.forEach(visit)
}

// Revision 1 of the first real map passed every rule below while exploring
// nothing: three source units for thirty sentences, one preserve string and one
// evidence sentence copied onto twelve capabilities, and forty-eight questions
// that were four templates with the requirement description pasted in. The
// structure held and the understanding was absent. These rules refuse that shape.
const sentenceCount = text => text.split(/[.?!]+(?:\s+|$)/).filter(part => part.trim()).length
const sharedAcross = (rows, pick) => rows.map(pick).reduce((common, items) => common.filter(item => items.includes(item)))
function validateExploration(work, units, requirements, capabilities, questions) {
  for (const unit of units.filter(row => row.kind === "requirement")) {
    const sentences = sentenceCount(work.request.slice(unit.start, unit.end))
    requireThat(sentences <= 2, `${unit.id}: spans ${sentences} sentences; partition the request to the atomic ask, or classify the span as context and say why`)
  }
  if (capabilities.length >= 3) {
    const [preserve] = sharedAcross(capabilities, row => row.preserve)
    requireThat(!preserve, `preserve "${preserve}" repeats on every capability; name what each owner must keep`)
    const [observation] = sharedAcross(capabilities, row => row.evidence.map(item => item.observation))
    requireThat(!observation, `evidence "${observation}" repeats on every capability; measure each owner`)
  }
  const residue = row => row.requirements.reduce((text, ref) => text.replaceAll(requirements.find(item => item.id === ref).description, ""), row.question).replace(/\s+/g, " ").trim().toLowerCase()
  const seen = new Map()
  for (const row of questions) {
    const key = `${row.phase}:${residue(row)}`
    requireThat(!seen.has(key), `${row.id}: same question as ${seen.get(key)} with the requirement description swapped in; ask what exists for this requirement`)
    seen.set(key, row.id)
  }
}

// Every coverage rule the map is held to, listed together rather than the
// first one thrown. An exploration refused for one missing question was run
// again from nothing and refused for the next; the repair packet carries this
// whole list, so one repair can settle all of them. validateQuestionGraph
// refuses on the first entry, in this order.
export function graphCoverageProblems(graph) {
  const requirements = Array.isArray(graph?.requirements) ? graph.requirements : []
  const capabilities = Array.isArray(graph?.capabilities) ? graph.capabilities : []
  const constraints = Array.isArray(graph?.constraints) ? graph.constraints : []
  const questions = Array.isArray(graph?.questions) ? graph.questions : []
  const names = (row, key) => Array.isArray(row?.[key]) ? row[key] : []
  const problems = []
  for (const row of requirements.filter(item => item.disposition !== "informational")) {
    if (!capabilities.some(item => names(item, "requirements").includes(row.id))) problems.push(`${row.id}: requirement has no capability owner`)
    if (row.disposition === "implement") {
      for (const phase of phases) if (!questions.some(item => item.phase === phase && names(item, "requirements").includes(row.id))) problems.push(`${row.id}: missing ${phase} question`)
    }
    if (row.disposition === "preserve" && !constraints.length) problems.push(`${row.id}: preservation needs a constraint`)
  }
  for (const build of questions.filter(row => row.phase === "build")) {
    if (!questions.some(row => row.phase === "review" && row.reviewOf === build.id && names(build, "requirements").every(ref => names(row, "requirements").includes(ref)))) problems.push(`${build.id}: no review covers its requirements`)
  }
  return problems
}

export function validateQuestionGraph(work, graph) {
  requireThat(meaningful(graph?.generatedBy?.actor) && meaningful(graph?.generatedBy?.invocation), "Graph needs generation provenance")
  requireThat(graph.purpose === undefined || meaningful(graph.purpose), "Exploration purpose must be meaningful")
  const ownerPaths = ownerPathsFor(work)
  const units = validateSourceUnits(work, graph)
  const requirements = validateRequirements(graph, units)
  const capabilities = list(graph.capabilities, "capabilities")
  unique(capabilities.map(row => row.id), "capabilities")
  for (const row of capabilities) {
    requireThat(id(row.id) && meaningful(row.currentOwner) && meaningful(row.desired), "Capability needs owner and desired behavior")
    requireThat(list(row.requirements, `${row.id}.requirements`).length && row.requirements.every(ref => requirements.some(item => item.id === ref)), `${row.id}: capability needs known requirements`)
    requireThat(row.title === undefined || meaningful(row.title), "Capability title must be meaningful")
    requireThat(row.kind === undefined || ["product", "delivery"].includes(row.kind), "Capability kind must be product or delivery")
    if (row.parentId) {
      const parent = capabilities.find(item => item.id === row.parentId)
      requireThat((row.kind ?? "product") === (parent?.kind ?? "product"), "Capability and parent must belong to the same product or delivery hierarchy")
    }
    requireThat(row.parentId == null || capabilities.some(item => item.id === row.parentId), "Capability parent must be a known capability")
    validateEvidence(row.evidence, `${row.id}.evidence`)
    requireThat(list(row.dependencies, `${row.id}.dependencies`).every(ref => capabilities.some(item => item.id === ref)), `${row.id}: unknown capability dependency`)
    requireThat(list(row.preserve, `${row.id}.preserve`).every(meaningful), `${row.id}: invalid preserved behavior`)
  }
  assertAcyclic(capabilities, row => row.dependencies, "capability")
  assertAcyclic(capabilities, row => row.parentId ? [row.parentId] : [], "capability hierarchy")
  const constraints = list(graph.constraints, "constraints")
  unique(constraints.map(row => row.id), "constraints")
  for (const row of constraints) {
    requireThat(id(row.id) && meaningful(row.description) && meaningful(row.verification), "Constraint needs a verification method")
    validatePaths(row.files, `${row.id}.files`, ownerPaths)
  }
  const questions = list(graph.questions, "questions")
  unique(questions.map(row => row.id), "questions")
  for (const row of questions) {
    requireThat(row.id !== "map-review", "map-review is reserved for the independent generation review")
    requireThat(id(row.id) && phases.includes(row.phase) && meaningful(row.question) && meaningful(row.answerShape), "Question needs a phase, question and answer shape")
    requireThat(list(row.requirements, `${row.id}.requirements`).length && row.requirements.every(ref => requirements.some(item => item.id === ref)), `${row.id}: question needs known requirements`)
    requireThat(list(row.inputs, `${row.id}.inputs`).every(ref => questions.some(item => item.id === ref)), `${row.id}: unknown input question`)
    validatePaths(row.allowedFiles, `${row.id}.allowedFiles`, ownerPaths)
    validatePlanningDeclaration(row.planningOutput, row.phase)
    requireThat(row.phase === "build" || row.allowedFiles.length === 0, `${row.id}: only build questions may mutate`)
    if (row.phase === "build") requireThat(row.allowedFiles.length > 0, `${row.id}: build needs exact allowed files`)
    if (row.phase === "review") {
      const build = questions.find(item => item.id === row.reviewOf)
      requireThat(build?.phase === "build" && row.inputs.includes(build.id), `${row.id}: review must consume a named build answer`)
    } else requireThat(row.reviewOf === null, `${row.id}: reviewOf is reserved for reviews`)
    for (const dependency of row.inputs) {
      requireThat(phases.indexOf(questions.find(item => item.id === dependency).phase) <= phases.indexOf(row.phase), `${row.id}: input belongs to a later phase`)
    }
  }
  assertAcyclic(questions, row => row.inputs, "question")
  const coverage = graphCoverageProblems(graph)
  requireThat(!coverage.length, coverage[0])
  for (const row of list(graph.unresolved, "unresolved")) {
    requireThat(meaningful(row.question) && meaningful(row.reason), "Unresolved question needs a reason")
    requireThat(list(row.blocks, "unresolved.blocks").every(ref => questions.some(item => item.id === ref)), "Unresolved question names unknown blocker")
  }
  validateExploration(work, units, requirements, capabilities, questions)
  return true
}

// Merge the graphs of several scoped explorations into one map of the whole
// request. Ids are prefixed by scope so two explorers naming "r1" do not
// collide; cross-references inside a scope are rewritten the same way. A
// span one scope classified as context and another explored as a requirement
// keeps the requirement reading: context units are dropped wherever another
// scope's requirement unit covers the same offsets, so every character is
// covered once and no sentence is read only as background.
export function mergeScopedGraphs(scoped, generatedBy) {
  const prefix = (scopeId, id) => `${scopeId}-${id}`
  const units = [], requirements = [], capabilities = [], constraints = [], questions = [], unresolved = []
  const requirementSpans = scoped.flatMap(({ graph }) => graph.sourceUnits.filter((u) => u.kind === "requirement").map((u) => [u.start, u.end]))
  const coveredByRequirement = (u) => requirementSpans.some(([a, b]) => u.start < b && u.end > a)
  // Rows come from one sentence table, so two units over the same sentence have
  // identical offsets: the first survives, the rest are the same span repeated.
  const seenSpan = new Set()
  for (const { scopeId, graph } of scoped) {
    const map = (id) => prefix(scopeId, id)
    for (const u of graph.sourceUnits) {
      if (u.kind === "context" && coveredByRequirement(u)) continue
      const key = `${u.start}:${u.end}`
      if (seenSpan.has(key)) continue
      seenSpan.add(key); units.push({ ...u, id: map(u.id) })
    }
    for (const r of graph.requirements) requirements.push({ ...r, id: map(r.id), sourceUnits: r.sourceUnits.map(map), derivedFrom: r.derivedFrom.map(map), outcomes: r.outcomes })
    for (const c of graph.capabilities) capabilities.push({ ...c, id: map(c.id), requirements: c.requirements.map(map), dependencies: c.dependencies.map(map), ...(c.parentId ? { parentId: map(c.parentId) } : {}) })
    for (const k of graph.constraints) constraints.push({ ...k, id: map(k.id) })
    for (const q of graph.questions) questions.push({ ...q, id: map(q.id), requirements: q.requirements.map(map), inputs: q.inputs.map(map), reviewOf: q.reviewOf ? map(q.reviewOf) : null })
    for (const u of graph.unresolved) unresolved.push({ ...u, blocks: u.blocks.map(map) })
  }
  // A requirement that only referenced a dropped context unit keeps its origin
  // through the requirement unit that superseded it on the same span.
  const unitIds = new Set(units.map((u) => u.id))
  const spanOwner = (id) => { const all = scoped.flatMap(({ scopeId, graph }) => graph.sourceUnits.map((u) => ({ ...u, id: prefix(scopeId, u.id) }))); const dropped = all.find((u) => u.id === id); if (!dropped) return id; const kept = units.find((u) => u.start < dropped.end && u.end > dropped.start); return kept ? kept.id : id }
  for (const r of requirements) r.sourceUnits = [...new Set(r.sourceUnits.map((id) => unitIds.has(id) ? id : spanOwner(id)))].filter((id) => unitIds.has(id))
  return { generatedBy, sourceUnits: units.sort((a, b) => a.start - b.start), requirements, capabilities, constraints, questions, unresolved }
}

export function importQuestionGraph(work, graph, reason = "Initial exploration", { productSnapshot = null, carryForward = [], keep = [] } = {}) {
  validateQuestionGraph(work, graph)
  requireThat(meaningful(reason), "Revising the map needs a reason")
  const next = copy(work)
  next.revision++; next.graph = copy(graph); next.answers = {}; next.packets = work.productBinding ? copy(work.packets) : {}
  // Unbound work: an accepted answer survives a revision when the question
  // it answered is unchanged in every input that reached the worker (its
  // text, its requirements, the constraints, its accepted inputs, and for the
  // map review the whole graph), measured by the same signature a bound
  // packet carries. Three revisions of one map each threw away every answer;
  // generating more questions must cost only the new work. The packet keeps
  // its revision so a stale packet is still refused for new answers.
  const carried = [], invalidated = []
  if (!work.productBinding && work.graph) {
    // An accepted map review whose own follow-ups are what this revision
    // applies survives it. Measured on this project 2026-10-19: fourteen
    // revisions produced zero analysis answers. Every review accepted the map
    // and named follow-ups; a follow-up blocks all dispatch until the map is
    // revised; the review hashes the whole graph, so the revision invalidated
    // the review; and the next review named new follow-ups. The system could
    // not leave the map, which is the user's own complaint reproduced at the
    // map level by the mechanism meant to prevent it.
    //
    // The carry is narrow. Only a map review, only one it accepted, only when
    // the revision's stated reason cites that review's invocation, and only
    // across a revision that adds or edits nodes rather than removing them.
    // The next review still runs, because the revision also clears the
    // follow-ups that were blocking dispatch; what changes is that the work
    // may dispatch an analysis in the meantime instead of waiting for it.
    const keptEveryNode = ["requirements", "capabilities", "constraints", "questions"].every(key =>
      (work.graph[key] ?? []).every(row => (graph[key] ?? []).some(next => next.id === row.id)))
    for (const [questionId, answer] of Object.entries(work.answers)) {
      const packet = work.packets[answer.packetId]
      const stillExists = questionId === "map-review" || graph.questions.some(row => row.id === questionId)
      let same = false
      try { same = stillExists && answer.outcome === "accept" && !(answer.followups ?? []).length && packet && questionInputSignature(work, questionId) === questionInputSignature(next, questionId) } catch { same = false }
      // The same trap applies to every answer, not only the map review. The
      // first analysis answer of this work accepted, named five follow-ups,
      // and applying them touched the requirements it had read, so the import
      // discarded it: one 22-turn answer spent to produce a revision that
      // erased it. A map review and an analysis are the same shape here, so
      // the carry is the same, keyed to the answer whose follow-ups the
      // revision cites rather than to a question id.
      // A map review hashes the whole graph, so it never survives on signature
      // alone; it survives when the revision cites it. The first version of
      // this rule also required open follow-ups, so a review that had already
      // been carried once (follow-ups cleared) was dropped by the next cited
      // revision: revision 42 cited the standing review and lost it anyway,
      // which would have cost a $6 review per build. A cited, accepted answer
      // carries whether or not it still has follow-ups to clear.
      const citesThisAnswer = answer.invocation && typeof reason === "string" && reason.includes(answer.invocation.slice(0, 8))
      if (!same && answer.outcome === "accept" && citesThisAnswer && keptEveryNode && packet && stillExists) {
        next.answers[questionId] = { ...copy(answer), followups: [],
          carriedAcrossRevision: { fromRevision: work.revision, toRevision: next.revision, because: reason,
            followupsApplied: copy(answer.followups ?? []),
            limitation: `This answer accepted revision ${work.revision} and its follow-ups were applied in revision ${next.revision}. It did not read revision ${next.revision}. Its dependents may proceed; a fresh ${questionId === "map-review" ? "map review" : "answer"} is owed only if a later revision changes what it read.` } }
        next.packets[answer.packetId] = copy(packet)
        carried.push(questionId)
        continue
      }
      if (same) { next.answers[questionId] = copy(answer); next.packets[answer.packetId] = copy(packet); carried.push(questionId) } else invalidated.push(questionId)
    }
    let changed = true
    while (changed) {
      changed = false
      for (const row of graph.questions) if (next.answers[row.id] && row.inputs.some(id => !next.answers[id])) { delete next.answers[row.id]; carried.splice(carried.indexOf(row.id), 1); invalidated.push(row.id); changed = true }
    }
  }
  if (work.productBinding && productSnapshot) {
    for (const [questionId, answer] of Object.entries(work.answers)) {
      const packet = work.packets[answer.packetId]
      const receipt = carryForward.find(row => row.bindingId === packet?.productBinding?.id && row.toMapRevision === productSnapshot.map.revision)
      if (!receipt || !Object.values(work.productCarryForwards ?? {}).some(row => hashProductValue(row) === hashProductValue(receipt))) continue
      if (packet.questionInputSignature === questionInputSignature(next, questionId) && (packet.productBinding.mapRevision === productSnapshot.map.revision || receipt.fromMapRevision === packet.productBinding.mapRevision)) next.answers[questionId] = copy(answer)
    }
    // A dependent answer cannot survive while its accepted input was invalidated.
    let changed = true
    while (changed) {
      changed = false
      for (const row of graph.questions) if (next.answers[row.id] && row.inputs.some(id => !next.answers[id])) { delete next.answers[row.id]; changed = true }
    }
  }
  // Bound work needs the same narrow cited-answer carry as unbound work, or it
  // reproduces the loop the unbound rule was written to end. Measured on
  // A live project 2026-11-15: seven reviews of one small bound work, each accepting
  // the map and naming follow-ups; a follow-up on map-review blocks every
  // question, clearing it needs a revision, and a bound revision kept no
  // answer without a product carry-forward receipt, which a graph review
  // never has. Same limits as the unbound carry: only an accepted map review,
  // only when the revision's reason cites its invocation, only when every
  // node is kept, and only when its packet was issued against the work's
  // current product binding, so a changed map still forces a fresh review.
  if (work.productBinding && work.graph) {
    const keptEveryNode = ["requirements", "capabilities", "constraints", "questions"].every(key =>
      (work.graph[key] ?? []).every(row => (graph[key] ?? []).some(other => other.id === row.id)))
    for (const [questionId, answer] of Object.entries(work.answers)) {
      if (next.answers[questionId]) continue
      const packet = work.packets[answer.packetId]
      const stillExists = questionId === "map-review" || graph.questions.some(row => row.id === questionId)
      const cites = answer?.invocation && typeof reason === "string" && reason.includes(answer.invocation.slice(0, 8))
      const sameBinding = packet?.productBinding?.mapRevision === work.productBinding.mapRevision && packet?.productBinding?.mapId === work.productBinding.mapId
      if (!(answer?.outcome === "accept" && cites && keptEveryNode && packet && stillExists && sameBinding)) continue
      next.answers[questionId] = copy(answer)
      next.followupsApplied = { ...copy(next.followupsApplied ?? work.followupsApplied ?? {}), [answer.invocation]: { questionId, fromRevision: work.revision, toRevision: next.revision, because: reason,
        followups: copy(answer.followups ?? []),
        limitation: `This answer accepted revision ${work.revision} and its follow-ups were applied in revision ${next.revision}. It did not read revision ${next.revision}. Its dependents may proceed; a fresh ${questionId === "map-review" ? "map review" : "answer"} is owed only if a later revision changes what it read.` } }
      next.packets[answer.packetId] = copy(packet)
      if (!carried.includes(questionId)) carried.push(questionId)
      const at = invalidated.indexOf(questionId); if (at >= 0) invalidated.splice(at, 1)
    }
    let changed = true
    while (changed) {
      changed = false
      for (const row of graph.questions) if (next.answers[row.id] && row.inputs.some(id => !next.answers[id])) { delete next.answers[row.id]; changed = true }
    }
  }
  // Two carries that kept answers they should not have, measured on
  // a portfolio project's initial-product-plan.
  // A build its own review rejected was carried because the revision cited
  // it (revision 10 kept build-planning-contract after review-planning-contract
  // rejected it), so the stale draft could only be dropped by leaving it
  // uncited with --discard-uncited (DYI-1481540379b4). The rejection reopens it.
  // A citation carries an answer whose follow-ups this revision applies. An
  // answer with no follow-ups was carried the same way when the revision
  // edited the requirements it had read, so a draft built on superseded
  // rulings reached review and was rejected a wave later (DYI-5a570bdc264e).
  // It is reopened for a fresh dispatch unless the caller keeps it on purpose.
  const reopened = {}
  if (work.graph) {
    for (const questionId of Object.keys(next.answers)) {
      if (questionId === "map-review") continue
      const answer = work.answers[questionId]
      if (!answer || answer.outcome !== "accept") continue
      const review = graph.questions.filter(row => row.reviewOf === questionId).map(row => [row.id, work.answers[row.id]])
        .find(([, row]) => row?.outcome === "reject" && (work.packets[row.packetId]?.inputs?.[questionId]?.invocation ?? answer.invocation) === answer.invocation)
      if (review && !keep.includes(questionId)) { reopened[questionId] = `its review ${review[0]} rejected it (invocation ${String(review[1].invocation).slice(0, 8)}), so this revision reopens it for a fresh build`; continue }
      const question = graph.questions.find(row => row.id === questionId)
      const edited = (answer.followups ?? []).length ? [] : (question?.requirements ?? []).filter(id => {
        const was = work.graph.requirements.find(row => row.id === id), now = graph.requirements.find(row => row.id === id)
        return was && now && hashProductValue(was) !== hashProductValue(now)
      })
      if (!edited.length) continue
      if (keep.includes(questionId)) { next.answers[questionId] = { ...next.answers[questionId], keptDespiteChange: `kept on purpose although revision ${next.revision} edited ${edited.join(", ")}, which it read at revision ${work.packets[answer.packetId]?.revision ?? work.revision}` }; continue }
      reopened[questionId] = `it had no follow-ups for this revision to apply, and this revision edited ${edited.join(", ")}, which it read; dispatch it again, or keep it on purpose with --keep ${questionId}`
    }
    for (const questionId of Object.keys(reopened)) {
      delete next.answers[questionId]
      const at = carried.indexOf(questionId); if (at >= 0) carried.splice(at, 1)
      if (!invalidated.includes(questionId)) invalidated.push(questionId)
    }
    let changed = Object.keys(reopened).length > 0
    while (changed) {
      changed = false
      for (const row of graph.questions) if (next.answers[row.id] && row.inputs.some(id => !next.answers[id])) {
        delete next.answers[row.id]
        reopened[row.id] = `its input ${row.inputs.filter(id => !next.answers[id]).join(", ")} was reopened, so it is dispatched again after it`
        const at = carried.indexOf(row.id); if (at >= 0) carried.splice(at, 1)
        if (!invalidated.includes(row.id)) invalidated.push(row.id)
        changed = true
      }
    }
  }
  // The tree that ran the import, not the owner root it validated against. Two
  // checkouts of this CLI disagree about the carry-forward above, and the one
  // the launcher link happens to point at silently cleared an accepted answer
  // on two revisions of a live map before a review caught it. An import is a
  // destructive operation performed by a specific build, so it says which.
  // Why each answer fell, not just that it did. A revision that edits what a
  // settled answer read invalidates it even when that answer is finished and
  // nothing is wrong: revision 23 of this project's own map cost three such
  // answers, because applying one worker's follow-ups touched requirements
  // three earlier workers had read. The operator can only avoid that if the
  // record says which edit did it, so each loss names its cause.
  const lostBecause = Object.fromEntries(invalidated.map(questionId => {
    let cause = "the answer's own inputs or text changed"
    if (reopened[questionId]) return [questionId, reopened[questionId]]
    try {
      const question = graph.questions.find(row => row.id === questionId)
      if (!question) cause = "the question no longer exists in this revision"
      else if (!(work.answers[questionId]?.outcome === "accept")) cause = "the answer was not an acceptance"
      else if (question.inputs.some(id => invalidated.includes(id))) cause = `its input ${question.inputs.filter(id => invalidated.includes(id)).join(", ")} was invalidated, so it was dropped as a dependent`
      else {
        const was = work.graph.requirements.filter(row => question.requirements.includes(row.id))
        const now = graph.requirements.filter(row => question.requirements.includes(row.id))
        const edited = was.filter(row => JSON.stringify(row) !== JSON.stringify(now.find(next => next.id === row.id)))
        if (edited.length) cause = `this revision edited ${edited.map(row => row.id).join(", ")}, which it read`
        else if (!(reason ?? "").includes(String(work.answers[questionId]?.invocation ?? "\u0000").slice(0, 8))) cause = "this revision did not cite its invocation, so its follow-ups were not the ones being applied"
      }
    } catch {}
    return [questionId, cause]
  }))
  // Only the answers this revision dropped are kept on the event. Every import
  // used to copy all of the answers held before it, carried ones included,
  // and a carried answer is still in answers: one long intake reached 104
  // events and 24.9 MB, and an import failed to write with ENOMEM on a synced
  // drive. An answer leaves answers once, so each is now stored once here.
  // Events written before this keep previousAnswers and are read as before.
  const droppedAnswers = Object.fromEntries(Object.entries(work.answers).filter(([questionId]) => !next.answers[questionId]).map(([questionId, answer]) => [questionId, copy(answer)]))
  next.events.push({ type: "graph-imported", at: new Date().toISOString(), revision: next.revision, reason, importedBy: packageRoot, droppedAnswers, carriedAnswers: carried, invalidatedAnswers: invalidated, invalidatedBecause: lostBecause, reopenedAnswers: reopened })
  return next
}

// endregion QUESTION CONTRACT

// =============================================================================
// region INVOCATION AND EVIDENCE
// =============================================================================

function questionFor(work, questionId) {
  requireThat(work.graph, "Generate and import the functional map first")
  validateQuestionGraph(work, work.graph)
  if (questionId === "map-review") return { id: "map-review", phase: "map-review", inputs: [], allowedFiles: [],
    question: "Does this generated map cover the user's intent, implications and protected behavior, using the actual repository?", answerShape: "omissions, wrong assumptions, measured owners, accept or reject", requirements: work.graph.requirements.map(row => row.id) }
  const question = work.graph.questions.find(row => row.id === questionId)
  // An unknown id is almost always a remembered or invented one, so the
  // refusal names the nearest real ids rather than only rejecting. I guessed
  // two question ids from their shape and burned a dispatch slot on
  // "Unknown question router-analyze-named-owners" with no hint that
  // router-analyze-owner-health was what I meant.
  if (!question) {
    const ids = work.graph.questions.map(row => row.id)
    const parts = String(questionId).split("-").filter(part => part.length > 3)
    const near = ids.filter(id => parts.some(part => id.includes(part))).slice(0, 6)
    requireThat(question, `Unknown question ${questionId}. ${near.length ? `Closest ids: ${near.join(", ")}.` : `This work has ${ids.length} questions;`} List them with desyium question status.`)
  }
  return question
}

// Two questions conflict when one could change what the other reads: the
// same question, a shared requirement, an input either way, or either being
// a whole-graph phase (map review hashes the graph; build and review write or
// judge the product). The same rule requireReady applies to discoveries, so
// a worker that is allowed to run beside another is also one whose follow-ups
// cannot invalidate it mid-flight.
// What a packet is current against: the request, the graph, and the answers
// to the question's own inputs. The map review reads every answer.
export function packetFingerprint(work, questionId) {
  const inputs = questionId === "map-review" ? work.answers
    : Object.fromEntries((work.graph?.questions.find(row => row.id === questionId)?.inputs ?? []).map(id => [id, work.answers[id] ?? null]))
  return digest({ request: work.request, graph: work.graph, answers: inputs })
}

// Whether two questions may not run at the same time. Map review, build and
// review used to conflict with everything, so while one ran nothing else in the
// project could be dispatched. Measured 2026-12-08 over 696 workers: 38.9 of
// 95.0 worker-busy hours (41%) passed with such a worker holding the whole
// project, 12.3 of 13.4 hours on Wesp, and only 11% of busy time had two
// workers running though four were allowed. Each now holds what it touches:
// - a map review holds builds, reviews and other map reviews, which are the
//   questions that need an accepted map; analysis and solution do not;
// - a build or review holds questions sharing a requirement or an input,
//   and any other build or review whose allowed files overlap its own, since
//   two workers editing one file is the conflict that is real.
export function questionConflictsWith(a, b) {
  if (!a || !b) return true
  if (a.id === b.id) return true
  const isMap = row => row.id === "map-review" || row.phase === "map-review"
  const edits = row => ["build", "review"].includes(row.phase)
  if (isMap(a) || isMap(b)) {
    const other = isMap(a) ? b : a
    return isMap(other) || edits(other)
  }
  if ((a.requirements ?? []).some(req => (b.requirements ?? []).includes(req))) return true
  if ((a.inputs ?? []).includes(b.id) || (b.inputs ?? []).includes(a.id)) return true
  if (a.reviewOf === b.id || b.reviewOf === a.id) return true
  if (edits(a) && edits(b)) {
    const files = new Set(a.allowedFiles ?? [])
    return (b.allowedFiles ?? []).some(file => files.has(file))
  }
  return false
}

// Why a pending question is not ready, as requireReady would refuse it, or
// null when it is. The next action listed blocked questions with only their
// unaccepted inputs and unresolved rows, so a question held by a deferred
// requirement or by the phase order showed two empty lists and the operator
// had to read requireReady to learn why.
export function questionReadiness(work, questionId) {
  // Looked up directly: questionFor validates the whole graph on each call,
  // and this runs once per blocked question after status has validated it.
  const question = questionId === "map-review" ? questionFor(work, questionId) : work.graph.questions.find(row => row.id === questionId)
  requireThat(question, `Unknown question ${questionId}`)
  const deferred = new Set(work.graph.requirements.filter(row => row.disposition === "defer").map(row => row.id))
  const accepted = id => work.answers[id]?.outcome === "accept"
  // The earlier-phase questions requireReady holds this one for, named or not
  // in its inputs: a solution waits on the analysis of its requirements, a
  // build or review on the map review and on every analysis and solution of
  // its requirements.
  const governingPhases = question.phase === "solution" ? ["analysis"] : ["build", "review"].includes(question.phase) ? ["analysis", "solution"] : []
  const waitsOn = [
    ...(["build", "review"].includes(question.phase) && !accepted("map-review") ? ["map-review"] : []),
    ...work.graph.questions.filter(row => governingPhases.includes(row.phase) && row.requirements.some(id => question.requirements.includes(id)) && !accepted(row.id)).map(row => row.id),
    ...(question.inputs ?? []).filter(id => !accepted(id))
  ]
  let reason = null
  try { requireReady(work, question) } catch (error) { reason = error.message }
  return { questionId, ready: reason === null, reason,
    deferredRequirements: question.id === "map-review" ? [] : (question.requirements ?? []).filter(id => deferred.has(id)),
    waitsOn: [...new Set(waitsOn)] }
}

function requireReady(work, question) {
  requireThat(!work.answers[question.id], `${question.id} already answered; revise the graph to reopen`)
  // A rejected map review says the map itself is wrong, so it still holds
  // everything. Any other rejection says one slice is wrong, and holds only
  // the questions that read what that slice read, the same scope a discovery
  // has below. A rejected review of one build used to stop every question in
  // the project until the map was revised.
  requireThat(work.answers["map-review"]?.outcome !== "reject" || question.id === "map-review", "A rejected answer requires a revised functional map before another invocation: the map review rejected the map itself")
  const rejectedNear = Object.entries(work.answers).filter(([id, row]) => row.outcome === "reject" && id !== "map-review").filter(([id]) => {
    if (id === question.id || question.id === "map-review") return true
    let other = null
    try { other = questionFor(work, id) } catch { return true }
    const reads = new Set([...(other.requirements ?? []), ...(other.reviewOf ? (questionFor(work, other.reviewOf)?.requirements ?? []) : [])])
    return (question.requirements ?? []).some(req => reads.has(req)) || (question.inputs ?? []).includes(id) || (question.inputs ?? []).includes(other.reviewOf)
  })
  requireThat(!rejectedNear.length, `A rejected answer on ${rejectedNear.map(([id]) => id).join(", ")} requires a revised functional map before ${question.id}, which reads what it read`)
  // A discovery blocks what it could have changed, not everything. Measured on
  // this project 2026-10-19: one accepted answer's follow-ups blocked all 37
  // other analysis questions, and not one of them reads either requirement
  // that answer read. Of 55 requirements, exactly 1 is read by more than one
  // analysis question, so the graph is almost entirely disjoint and the global
  // block was costing a full revision-and-review cycle per answer for no
  // measured risk. A build or review still waits for every analysis and
  // solution regardless, lower down, so nothing reaches a product edit on a
  // half-revised map.
  //
  // What still blocks everything: a REJECTED answer, because a rejection says
  // the map itself is wrong rather than incomplete.
  const discovered = Object.entries(work.answers).filter(([, row]) => openFollowups(work, row).length)
  const sharedWith = discovered.filter(([id]) => {
    if (id === question.id || id === "map-review" || question.id === "map-review") return true
    let other = null
    try { other = questionFor(work, id) } catch { return true }
    return (other.requirements ?? []).some(req => (question.requirements ?? []).includes(req))
      || (question.inputs ?? []).includes(id) || (other.inputs ?? []).includes(question.id)
  })
  requireThat(!sharedWith.length, `A discovered follow-up on ${sharedWith.map(([id]) => id).join(", ")} requires a revised functional map before ${question.id}, which reads what it read`)
  requireThat(question.id === "map-review" || !work.graph.requirements.some(row => row.disposition === "defer" && question.requirements.includes(row.id)), "Deferred requirements need a deliberate map revision before dispatch")
  for (const input of question.inputs) requireThat(work.answers[input]?.outcome === "accept", `${question.id} needs accepted input ${input}`)
  const blocked = work.graph.unresolved.find(row => row.blocks.includes(question.id))
  requireThat(!blocked, `${question.id} blocked by unresolved question: ${blocked?.question}`)
  // A solution is held to the analysis of what it decides, the same way a
  // build is held to its exploration below. A solution with empty inputs on
  // a requirement whose analysis has not returned ran before it (recorded as
  // a gap at WEBSITE_OPERATION_ROUTER.md#Question Lifecycle by build 039a16f4).
  if (question.phase === "solution") {
    const analyses = work.graph.questions.filter(item => item.phase === "analysis" && item.requirements.some(id => question.requirements.includes(id)))
    for (const row of analyses) requireThat(work.answers[row.id]?.outcome === "accept", `Complete analysis question ${row.id} before ${question.id}: it reads the same requirement`)
  }
  if (["build", "review"].includes(question.phase)) {
    requireThat(work.answers["map-review"]?.outcome === "accept", "An independent map review must accept before build")
    // A build waits for the exploration of what IT changes, not for the whole
    // work. Measured on this project: each build question shares a
    // requirement with about 2 of the 75 analysis and solution questions, and
    // waited for all 75. After ten analysis answers and one solution, the
    // number of edits made to the user's files was zero, and the first edit
    // was 65 answers away. The rule meant to stop building before exploring
    // had stopped building altogether.
    //
    // The scope stays strict where it matters. A build still cannot open
    // until every analysis and solution that reads one of ITS requirements is
    // accepted, which is the sentence the user actually asked for: explore
    // this before you build it. What it no longer waits for is exploration of
    // a different part of the system.
    const governing = work.graph.questions.filter(item => ["analysis", "solution"].includes(item.phase)
      && item.requirements.some(id => question.requirements.includes(id)))
    requireThat(governing.length, `${question.id} names no analysis or solution question that reads its requirements, so nothing explored what it changes`)
    for (const row of governing) {
      requireThat(work.answers[row.id]?.outcome === "accept", `Complete ${row.phase} question ${row.id} before ${question.id}: it reads the same requirement`)
    }
  }
}

// A build whose question text names a file its allowedFiles do not list has
// already been decided to edit that file; the worker then builds the half it
// may touch and records the rest as gaps (039a16f4) or rejects (4720a88d).
// Paths are matched by their last two segments so a relative owner in the
// text matches its absolute allowed form.
const PATH_IN_TEXT = /(?:^|[\s(`"'])((?:\/home\/keenan\/[\w./-]+|~\/[\w./-]+|(?:lib|bin|hooks|test|catalogue|scripts)\/[\w.-]+)\.(?:mjs|json|py|md))/g
export function filesNamedOutsideScope(question) {
  const tail = path => path.split("/").slice(-2).join("/")
  const allowed = new Set((question.allowedFiles ?? []).map(tail))
  return [...new Set([...(question.question ?? "").matchAll(PATH_IN_TEXT)].map(m => m[1]))].filter(path => !allowed.has(tail(path)))
}

export function issueQuestionPacket(work, questionId, { productContext = null, productGuard = null, invocationId = null, actor = null, bindingRequirement = work.productBindingRequirement } = {}) {
  const question = questionFor(work, questionId)
  if (question.phase === "build") {
    const outside = filesNamedOutsideScope(question)
    requireThat(!outside.length, `${questionId}: its question text names ${outside.join(", ")} but allowedFiles does not list ${outside.length === 1 ? "it" : "them"}; widen allowedFiles in a map revision or take the file out of the text before issuing a build that cannot land`)
  }
  if (work.productReviewOnly) requireThat(productGuard?.candidateReview && ["analysis", "solution", "map-review"].includes(question.phase), "AUTHORITY_CONFLICT: readonly candidate work requires its actual stored candidate guard and cannot build")
  requireReady(work, question)
  if (work.productBinding || bindingRequirement?.required) {
    requireThat(productContext?.status === "ready" && productContext.packet && productGuard, "CONTEXT_INSUFFICIENT: mapped dispatch needs a ready observed product context")
    requireThat(productContext.binding.workId === work.id && productContext.binding.questionId === questionId, "Product context targets a different question")
    requireThat(productContext.packet.task.phase === question.phase && meaningful(productContext.packet.task.deliverable), "INCOMPLETE_CONTRACT: context must name this phase's desired deliverable")
    requireThat(hashProductValue([...(productContext.packet.task.allowedFiles ?? [])].sort()) === hashProductValue([...question.allowedFiles].sort()), "AUTHORITY_CONFLICT: context edit scope differs from the declared question")
    const scopedReview = questionId === "map-review" && productContext.packet.candidateScope && productGuard.candidateReview
    const declaredTargets = scopedReview ? productGuard.snapshot.map.nodes.map(node => node.id) : questionId === "map-review" ? work.productBinding?.nodeIds : work.questionTargets?.[questionId]
    requireThat(declaredTargets?.length && (scopedReview
      ? productContext.packet.task.nodeIds.length && productContext.packet.task.nodeIds.every(id => declaredTargets.includes(id))
      : declaredTargets.every(id => productContext.binding.nodeIds.includes(id))), "INCOMPLETE_CONTRACT: product context must contain this question's declared persistent targets")
    assertRequiredProductBinding(bindingRequirement, { ...work, productBinding: productContext.binding }, { boundary: "dispatch", productGuard })
    if (productGuard.candidateReview) {
      requireThat(["analysis", "solution", "map-review"].includes(question.phase), "AUTHORITY_CONFLICT: candidate review dispatch is read-only")
      const candidate = productContext.packet.productCandidate
      requireThat(candidate && candidate.mapId === productGuard.snapshot.map.id && candidate.revision === productGuard.snapshot.map.revision && candidate.semanticHash === hashProductValue(productSemanticPayload(productGuard.snapshot.map)),
        "STALE_INPUT: candidate context must freeze the complete actual retained candidate")
      assertProductReviewContext(productGuard.snapshot.map, productContext.packet, productContext.binding, {
        candidatePath: resolve(productGuard.snapshot.authority.authorityRoot, ".desyium", "product-map", "drafts", `${productGuard.snapshot.map.change.id}.candidate.json`)
      })
    }
    const planningScope = question.planningOutput
    if (planningScope) {
      const map = productGuard.snapshot.map
      requireThat(planningScope.projectId === map.projectId && planningScope.baseRevision === map.revision,
        "STALE_INPUT: planning scope must name this bound project and revision")
      requireThat(planningScope.nodeIds.every(id => !map.nodes.some(node => node.id === id) || declaredTargets.includes(id)),
        "AUTHORITY_CONFLICT: planning scope includes an existing node outside its bound targets")
    }
    assertProductGuard(productGuard, productContext.binding)
  }
  const next = copy(work)
  const packet = { id: randomUUID(), workId: work.id, revision: work.revision,
    fingerprint: packetFingerprint(work, questionId),
    question: copy(question), request: work.request, projectRoot: work.projectRoot, targetUrl: work.targetUrl,
    requirements: work.graph.requirements.filter(row => question.requirements.includes(row.id)),
    capabilities: work.graph.capabilities.filter(row => row.requirements.some(ref => question.requirements.includes(ref))),
    // Only the constraints this question is held to. The first build packet
    // carried all 38 graph constraints and the answer was refused for not
    // proving the 29 that belonged to other scopes.
    constraints: copy(questionConstraintsFor(work, questionId)), inputs: Object.fromEntries(question.inputs.map(ref => [ref, copy(work.answers[ref])])),
    // The same absolute owner paths the explorers read. A reviewer or analyst
    // given only a project root would search for the router and the catalogue
    // the way the first explorer did, and find the wrong tree.
    owners: absoluteOwners(ownersFor(work)),
    checks: { measured: "What was measured, where, and what could falsify it?", consequences: "What else is needed, and which follow-up questions does that create?", assumptions: "Which assumptions are unverified or inferred?", coverage: "Which user requirements and preserved behaviors did this answer address?" },
    instruction: "Spend this invocation on this question only. Return summary, outcome accept/reject, evidence, four checks, actor and unique invocation. Do not claim user approval. Only build packets permit edits within allowedFiles. Name discoveries needing map revision rather than silently expanding scope." }
  // The map review judges the whole graph, so the graph rides along and the
  // per-question slices are dropped: with four scopes merged they repeated
  // 118 KB of the same rows beside it, and a reviewer reading them twice is a
  // reviewer with less room for the owners it must open.
  if (questionId === "map-review") { packet.graph = copy(work.graph); packet.requirements = []; packet.capabilities = []; packet.constraints = [] }
  if (productContext) {
    // Presentation is bounded; the signature below still freezes the original
    // complete stored request, graph constraints and accepted input records.
    const context = productContext.packet
    packet.request = context.task.deliverable
    packet.originalRequestRef = { workId: work.id, revision: work.revision, field: "request", hash: hashProductValue(work.request) }
    packet.requirements = []
    packet.capabilities = []
    delete packet.graph
    const relatedFiles = new Set([...question.allowedFiles, ...context.retrievalObservations.filter(row => ["owner", "code"].includes(row.sourceKind)).map(row => row.resolvedLocator)].map(file => resolve(work.projectRoot, file)))
    packet.constraints = copy(work.graph.constraints.filter(row => !row.files.length || row.files.some(file => relatedFiles.has(resolve(work.projectRoot, file)))))
    packet.owners = Object.fromEntries(context.retrievalObservations.filter(row => ["owner", "code"].includes(row.sourceKind)).map(row => [row.sourceRef.sourceId, row.resolvedLocator]))
    packet.inputRefs = Object.fromEntries(question.inputs.map(ref => [ref, { workId: work.id, questionId: ref, packetId: work.answers[ref].packetId, hash: hashProductValue(work.answers[ref]) }]))
    packet.inputs = Object.fromEntries(question.inputs.map(ref => {
      const { actor, invocation, provenance, revision, inputSignatures, productBindingId, packetId, ...meaning } = copy(work.answers[ref])
      return [ref, meaning]
    }))
    packet.instruction = "Use productContext's complete resulting contracts as the primary brief. Preserve its inherited constraints, exact selected source excerpts and the accepted input decisions. The original request and input references are immutable provenance. Request explicit expansion when further source is needed. Answer only this desired deliverable; only guarded build packets permit the declared edits."
    packet.productContext = copy(productContext.packet)
    if (productContext.packet.productCandidate) packet.productCandidate = copy(productContext.packet.productCandidate)
    packet.productBinding = copy(productContext.binding)
    packet.productBinding.invocationId = invocationId
    packet.productContext.binding = copy(packet.productBinding)
    packet.questionInputSignature = questionInputSignature(work, questionId)
    packet.dispatch = { actor, invocationId, provenance: null }
    next.productBindingRequirement = copy(bindingRequirement ?? work.productBindingRequirement)
  }
  next.packets[packet.id] = copy(packet)
  return { work: next, packet }
}

export function recordQuestionAnswer(work, questionId, answer, { collectedOutcomes = {}, productGuard = null, bindingRequirement = work.productBindingRequirement, provenance = null, retainedSources = {}, planningBase = null } = {}) {
  const question = questionFor(work, questionId)
  requireReady(work, question)
  const packet = work.packets[answer?.packetId]
  requireThat(packet?.question.id === questionId && (packet.productBinding || packet.revision === work.revision), "Answer needs an issued current packet")
  assertQuestionPacketCurrent(work, packet, { productGuard, bindingRequirement, boundary: "answer" })
  if (packet.productBinding) {
    requireThat(packet.dispatch?.actor === answer.actor && packet.productBinding.invocationId === answer.invocation, "Answer must match its observed bound invocation")
    requireThat(provenance?.verification === "observed" && provenance.actor === answer.actor && provenance.invocation === answer.invocation && typeof provenance.transport === "string" && ["claude", "codex", "other"].includes(provenance.client),
      "Mapped answer needs supported adapter observed provenance")
  }
  if (provenance) requireThat(provenance.verification === "observed" && provenance.actor === answer.actor && provenance.invocation === answer.invocation && packet.dispatch?.actor === answer.actor && packet.dispatch?.invocationId === answer.invocation,
    "Observed author provenance requires the supported issued invocation; legacy actor strings remain unverified")
  requireThat(meaningful(answer.actor) && meaningful(answer.invocation), "Answer needs actor and invocation provenance")
  // A packet the runner dispatched names the worker it was handed to. On
  // unmapped work nothing compared the answer against it, so a supplied answer
  // under a fabricated invocation id was accepted while the orchestrator's own
  // id was refused (review ed0e5cfc probed both on the live work). The
  // never-answers rule held by honesty; now it holds by the record.
  if (packet.dispatch) requireThat(packet.dispatch.invocationId === answer.invocation && packet.dispatch.actor === answer.actor, `Answer must come from the invocation this packet was dispatched to (${String(packet.dispatch.invocationId).slice(0, 8)}), not ${String(answer.invocation).slice(0, 8)}; only desyium question run proves authorship`)
  requireThat(!work.events.some(row => row.invocation === answer.invocation) && answer.invocation !== work.graph.generatedBy.invocation, "One invocation may answer only one question")
  // The session that routes the work may not answer it. That session is the
  // one already holding the whole conversation, which is the head the user
  // asked to keep out of each question: "the full effort of the entire model
  // should be working on only one problem at a time". An orchestrator that
  // writes an answer file and records it has done exactly what one head per
  // station did before, with a ledger entry saying otherwise.
  requireThat(answer.invocation !== orchestratorSession(), "The orchestrating session cannot answer a question; dispatch it to a fresh invocation with desyium question run")
  if (questionId === "map-review") requireThat(answer.actor !== work.graph.generatedBy.actor, "Map author cannot be its reviewer")
  if (question.phase === "review") {
    const build = work.answers[question.reviewOf]
    requireThat(build && answer.actor !== build.actor && answer.invocation !== build.invocation, "Build author cannot be its reviewer")
    requireThat(answer.evidence?.some(row => ["dom", "command"].includes(row.kind)), "Review needs runtime or command evidence, not source alone")
    if (work.targetUrl) requireThat(answer.evidence.some(row => row.reference.includes(work.targetUrl)), "Review must name the user's actual target URL")
    for (const requirement of work.graph.requirements.filter(row => answer.outcome === "accept" && question.requirements.includes(row.id))) {
      for (const outcomeId of requirement.outcomes ?? []) {
        const proof = collectedOutcomes[outcomeId]
        requireThat(proof?.contract?.requirements?.includes(requirement.id), `Review needs collected outcome ${outcomeId} for ${requirement.id}`)
        if (work.targetUrl) requireThat(proof.contract.target === work.targetUrl, "Outcome contract must target the user's actual URL")
        assertCurrentOutcomeProof(proof.contract, proof.receipt, proof.currentFingerprint)
      }
    }
  }
  requireThat(["accept", "reject"].includes(answer.outcome) && meaningful(answer.summary), "Answer needs a substantive summary and accept/reject outcome")
  // A product-map answer may be a change list against an earlier accepted
  // answer to this question (see resolvePlanningChanges). The work's own event
  // log decides which bases are legitimate; planningBase only reads the map.
  if (question.planningOutput && answer.planningOutput?.changes) {
    requireThat(typeof planningBase === "function", "A map change list is resolved only when the runner records it; dispatch with desyium question run")
    answer.planningOutput = resolvePlanningChanges(answer.planningOutput, invocation => {
      requireThat(work.events.some(row => row.type === "question-answered" && row.questionId === questionId && row.outcome === "accept" && row.invocation === invocation),
        `Map change list base ${String(invocation).slice(0, 8)} is not an accepted answer to ${questionId} in this work`)
      return planningBase(invocation, questionId)
    })
  }
  // Declared sources are store-owned; see bindDeclaredSources.
  if (question.planningOutput && answer.planningOutput) answer.planningOutput = bindDeclaredSources(question.planningOutput, answer.planningOutput, retainedSources)
  validatePlanningAnswer(question.planningOutput, answer, productGuard?.snapshot.map)
  validateEvidence(answer.evidence, "answer.evidence")
  requireThat(list(answer.followups, "answer.followups").every(meaningful), "Follow-ups must name new questions")
  for (const check of standingChecks) {
    requireThat(meaningful(answer.checks?.[check]?.finding), `Answer needs a substantive ${check} finding`)
    validateEvidence(answer.checks[check].evidence, `checks.${check}.evidence`)
  }
  if (question.phase === "build") {
    // A file inside the project root named by its absolute path is the same file
    // as its relative path. Measured 2026-11-12 (adoption-build-mappings-a):
    // the worker edited the allowed inventory.json, reported it absolutely, and
    // the answer was refused after the edit had already landed.
    if (Array.isArray(answer.changedFiles)) {
      const rootPrefix = resolve(work.projectRoot) + "/"
      answer.changedFiles = answer.changedFiles.map(file => typeof file === "string" && isAbsolute(file) && resolve(file).startsWith(rootPrefix) ? resolve(file).slice(rootPrefix.length) : file)
    }
    validatePaths(answer.changedFiles, "changedFiles", ownerPathsFor(work))
    requireThat(answer.changedFiles.every(file => question.allowedFiles.includes(file)), "Build changed a file outside its packet")
    if (packet.productBinding) {
      const effects = Object.values(work.ownedCodeEffects ?? {}).filter(effect => effect.packetId === packet.id && effect.invocationId === answer.invocation)
      requireThat(answer.changedFiles.every(file => effects.some(effect => effect.file === resolve(work.projectRoot, file))), "Build answer changedFiles needs each actual observed owned effect")
      requireThat(!Object.values(work.mutationPermits ?? {}).some(record => record.permit.packetId === packet.id && record.status === "issued"), "Build has an unobserved partial effect; inspect or revoke the permit before acceptance")
    }
  }
  if (["build", "review"].includes(question.phase)) {
    // Keyed by the constraint id the packet carried, one entry each. The
    // first build worker keyed by prose ("shared-system precedence sentence
    // TASK_RECIPES.md:27") and was refused one id at a time with no hint of
    // what the keys should have been.
    const expected = packet.constraints.map(row => row.id)
    const unknown = Object.keys(answer.preservation ?? {}).filter(key => !expected.includes(key))
    requireThat(!unknown.length, `preservation is keyed by constraint id, one entry per constraint in the packet (${expected.join(", ") || "none for this packet"}); unknown keys: ${unknown.join(", ")}`)
    for (const constraint of packet.constraints) validateEvidence(answer.preservation?.[constraint.id], `preservation.${constraint.id}`)
  }
  const next = copy(work)
  const acceptedAnswer = copy(answer)
  // Identity and input stamps belong to the observed adapter, never worker JSON.
  delete acceptedAnswer.provenance; delete acceptedAnswer.productBindingId; delete acceptedAnswer.inputSignatures
  next.answers[questionId] = { ...acceptedAnswer, revision: work.revision, ...(provenance ? { provenance: copy(provenance) } : {}), ...(packet.productBinding ? { productBindingId: packet.productBinding.id, inputSignatures: copy(packet.productBinding.reads) } : {}) }
  next.events.push({ type: "question-answered", at: new Date().toISOString(), questionId, revision: work.revision, outcome: answer.outcome, invocation: answer.invocation })
  return next
}

// The accepted map, rendered for project memory. The ledger stays the
// operational record; this is the capability table the router says every
// project memory must hold, written from the graph rather than remembered.
// Nothing here claims acceptance: unanswered, rejected and deferred work is
// printed as such, and the map-review verdict is quoted, not inferred.
export function renderFunctionalMap(work) {
  const g = work.graph
  if (!g) return `# Functionality map: ${work.id}\n\nNo map has been generated yet. Run \`desyium question generate ${work.id} --execute\`.\n`
  const status = questionWorkStatus(work)
  const review = work.answers["map-review"]
  const answerFor = (id) => work.answers[id]
  const lines = []
  lines.push(`# Functionality map: ${work.id}`, "")
  lines.push("## Context Routing", "", `Generated from \`.desyium/question-workflow/${work.id}.json\` revision ${work.revision}. The ledger is the operational record; this table is its rendering for project memory. Regenerate with \`desyium question map ${work.id}\`.`, "")
  lines.push(`Map review: ${review ? `${review.outcome} by ${review.actor} (${review.invocation}). ${review.summary}` : "not yet reviewed by an independent invocation"}`, "")
  lines.push("## Requirements", "", "| Id | Disposition | Requirement | From | Derived from | Acceptance |", "|---|---|---|---|---|---|")
  for (const r of g.requirements) lines.push(`| ${r.id} | ${r.disposition} | ${r.description} | ${r.sourceUnits.join(", ") || "derived"} | ${r.derivedFrom.join(", ") || ""} | ${r.acceptance.join("; ")} |`)
  lines.push("", "## Capabilities", "", "| Capability | Current owner | Measured now | Desired | Must keep | Depends on |", "|---|---|---|---|---|---|")
  for (const c of g.capabilities) lines.push(`| ${c.id} (${c.requirements.join(", ")}) | ${c.currentOwner} | ${c.evidence.map((e) => `${e.kind}: ${e.observation}`).join("; ")} | ${c.desired} | ${c.preserve.join("; ")} | ${c.dependencies.join(", ")} |`)
  lines.push("", "## Protected behaviour", "", "| Constraint | Files | Verified by |", "|---|---|---|")
  for (const k of g.constraints) lines.push(`| ${k.description} | ${k.files.join(", ") || "(none named)"} | ${k.verification} |`)
  lines.push("", "## Questions", "", "| Question | Phase | For | Status |", "|---|---|---|---|")
  for (const q of g.questions) {
    const a = answerFor(q.id)
    lines.push(`| ${q.id}: ${q.question} | ${q.phase} | ${q.requirements.join(", ")} | ${a ? `${a.outcome} by ${a.actor}` : status.ready.includes(q.id) ? "ready" : "pending"} |`)
  }
  if (g.unresolved.length) { lines.push("", "## Unresolved, needs the user", ""); for (const u of g.unresolved) lines.push(`- ${u.question} (${u.reason}; blocks ${u.blocks.join(", ")})`) }
  if (status.deferred.length) { lines.push("", "## Deferred, still owed", ""); for (const d of status.deferred) lines.push(`- ${d.id}: ${d.description} (${d.reason})`) }
  lines.push("", `Structural completion: ${status.complete}. ${status.limitation}`, "")
  return lines.join("\n")
}

/** Follow-ups still owed by an answer: none once a cited revision recorded them as applied. */
export function openFollowups(work, answer) {
  if (answer?.invocation && work?.followupsApplied?.[answer.invocation]) return []
  return answer?.followups ?? []
}

export function questionWorkStatus(work) {
  if (!work.graph) return { id: work.id, stage: "exploration-generation", complete: false, next: ["Generate and import a functional map"], deferred: [] }
  validateQuestionGraph(work, work.graph)
  const all = [questionFor(work, "map-review"), ...work.graph.questions]
  const pending = all.filter(row => !work.answers[row.id])
  const rejected = all.filter(row => work.answers[row.id]?.outcome === "reject").map(row => row.id)
  const ready = pending.filter(row => { try { requireReady(work, row); return true } catch { return false } }).map(row => row.id)
  const deferred = work.graph.requirements.filter(row => row.disposition === "defer")
  const discoveries = Object.entries(work.answers).flatMap(([questionId, answer]) => openFollowups(work, answer).map(question => ({ questionId, question })))
  // The most recent import, held where a reader looks before dispatching. An
  // answer lost to a revision is invisible in pending/ready (it just looks
  // unanswered), so the import that dropped it is reported beside them, with
  // the tree that did it. An event with no importedBy predates this field.
  const lastImport = [...(work.events ?? [])].reverse().find(row => row.type === "graph-imported") ?? null
  return { id: work.id, revision: work.revision,
    lastImport: lastImport && { revision: lastImport.revision, importedBy: lastImport.importedBy ?? "unrecorded (imported by a build that did not name itself)", carried: lastImport.carriedAnswers ?? [], invalidated: lastImport.invalidatedAnswers ?? Object.keys(lastImport.droppedAnswers ?? lastImport.previousAnswers ?? {}) },
    complete: pending.length === 0 && rejected.length === 0 && deferred.length === 0 && work.graph.unresolved.length === 0 && discoveries.length === 0,
    pending: pending.map(row => row.id), ready, rejected, deferred, unresolved: work.graph.unresolved,
    discoveries,
    limitation: "Structural acceptance and recorded evidence do not prove semantic correctness or user acceptance." }
}

export function authorizeQuestionEdit(work, { packetId, actor, invocationId = null, toolInvocationId = null, file, productGuard = null, bindingRequirement = work.productBindingRequirement }) {
  const packet = work.packets[packetId]
  requireThat(packet?.question.phase === "build" && (packet.productBinding || packet.revision === work.revision), "A current build packet is required")
  requireReady(work, questionFor(work, packet.question.id))
  assertQuestionPacketCurrent(work, packet, { productGuard, bindingRequirement, boundary: "edit" })
  requireThat(meaningful(actor), "A build actor id is required")
  requireThat(packet.question.allowedFiles.includes(file), `File ${file} is outside the build packet`)
  if (!packet.productBinding) return { authorized: true, permit: null, questionId: packet.question.id, file, constraints: work.graph.constraints }
  requireThat(packet.dispatch?.actor === actor && packet.productBinding.invocationId === invocationId && meaningful(toolInvocationId), "Mutation must match the bound actor, invocation and actual tool identity")
  const canonicalFile = resolve(work.projectRoot, file)
  const observed = productGuard.observations.find(row => row.ref.kind === "code" && resolve(row.resolvedLocator) === canonicalFile)
  requireThat(observed, "MISSING_SOURCE: actual before-hash for the exact file is required")
  const permit = { id: randomUUID(), packetId, bindingId: packet.productBinding.id, invocationId, actor, toolInvocationId,
    file: canonicalFile, targetId: packet.productContext.task.targetId, beforeHash: observed.fullSourceHash, inputSignatures: copy(packet.productBinding.reads),
    guardHash: hashProductValue({ binding: packet.productBinding, observations: productGuard.observations, ownedEffects: productGuard.ownedEffects }), issuedAt: new Date().toISOString() }
  requireThat(validateMutationPermit(permit).length === 0, "INCOMPLETE_CONTRACT: invalid observed mutation permit")
  return { authorized: true, permit }
}

function questionInputSignature(work, questionId) {
  const question = questionFor(work, questionId)
  // Requirements were already filtered to the ones a question names, but every
  // constraint was hashed whole, so editing one constraint invalidated every
  // answer in the work. Measured on revision 21: a principles edit touching
  // one requirement and two constraints invalidated six router answers that
  // read none of the three, costing six re-dispatches. A question has no
  // constraint list to filter by, so the signature narrows by scope prefix
  // instead: a question's id begins with its scope, and so does a
  // constraint's, which is how the merge built them. A constraint with no
  // recognised scope prefix still hashes for everyone, because an unscoped
  // constraint genuinely might govern anything.
  const constraints = questionConstraintsFor(work, questionId)
  return hashProductValue({ request: work.request, question, requirements: work.graph.requirements.filter(row => question.requirements.includes(row.id)),
    constraints, inputs: Object.fromEntries(question.inputs.map(id => [id, work.answers[id] ?? null])), ...(questionId === "map-review" ? { graph: work.graph } : {}) })
}

// The same scope rule, shared by the signature, the packet and the answer
// validator, so a worker is handed exactly the constraints it will be held to.
export function questionConstraintsFor(work, questionId) {
  const scope = String(questionId).split("-")[0]
  const scopes = new Set(work.graph.questions.map(row => String(row.id).split("-")[0]))
  return work.graph.constraints.filter(row => {
    const owner = String(row.id).split("-")[0]
    return !scopes.has(owner) || owner === scope
  })
}

function assertProductGuard(productGuard, binding) {
  requireThat(productGuard?.snapshot && Array.isArray(productGuard.observations), "STALE_INPUT: current observed product guard is required")
  const check = checkProductBinding(productGuard.snapshot, binding, { observations: productGuard.observations, ownedEffects: productGuard.ownedEffects ?? [], carryForward: productGuard.carryForward ?? null })
  requireThat(check.status === "current" || (check.status === "compatible" && productGuard.carryForward), `STALE_INPUT: ${JSON.stringify(check)}`)
  return check
}

export function assertQuestionPacketCurrent(work, packet, { productGuard = null, bindingRequirement = work.productBindingRequirement, boundary = "dispatch" } = {}) {
  requireThat(packet, "A stored issued packet is required")
  if (!packet.productBinding && !work.productBinding && !bindingRequirement?.required) {
    // The fingerprint used to hash every answer, so a sibling worker's
    // accepted answer staled every packet in flight. It now hashes what this
    // question reads: the request, the graph, and the answers to its inputs.
    requireThat(packet.fingerprint === packetFingerprint(work, packet.question?.id ?? "map-review"), "Packet is stale; issue it again")
    return { current: true, mapped: false }
  }
  assertRequiredProductBinding(bindingRequirement, { ...work, productBinding: packet.productBinding }, { boundary, productGuard })
  if (productGuard?.candidateReview) requireThat(["analysis", "solution", "map-review"].includes(packet.question.phase) && !["edit", "close"].includes(boundary), "AUTHORITY_CONFLICT: a draft candidate guard permits only read-only analysis and conceptual review")
  requireThat(packet.productBinding && packet.questionInputSignature === questionInputSignature(work, packet.question.id), "STALE_INPUT: question definition or accepted input changed")
  const check = assertProductGuard(productGuard, packet.productBinding)
  if (productGuard.carryForward) requireThat(Object.values(work.productCarryForwards ?? {}).some(row => hashProductValue(row) === hashProductValue(productGuard.carryForward)), "STALE_INPUT: compatibility receipt must be recorded before use")
  return { current: true, mapped: true, check }
}

export function assertQuestionPacketDefinitionCurrent(work, packet) {
  requireThat(packet?.productBinding && packet.questionInputSignature === questionInputSignature(work, packet.question.id), "STALE_INPUT: historical question definition or accepted inputs changed")
  return { current: true, bindingId: packet.productBinding.id }
}

export function recordMutationPermit(work, permit) {
  requireThat(validateMutationPermit(permit).length === 0, "Invalid mutation permit")
  const packet = work.packets[permit.packetId]
  requireThat(packet?.productBinding?.id === permit.bindingId && packet.productBinding.invocationId === permit.invocationId && packet.dispatch.actor === permit.actor, "Permit must match a bound issued invocation")
  requireThat(packet.question.allowedFiles.some(file => resolve(work.projectRoot, file) === permit.file), "Permit file is outside allowed files")
  requireThat(permit.targetId === packet.productContext.task.targetId && hashProductValue(permit.inputSignatures) === hashProductValue(packet.productBinding.reads), "Permit target or inputs differ from issued packet")
  requireThat(!work.mutationPermits?.[permit.id], "Mutation permit already exists")
  const next = copy(work)
  next.mutationPermits = { ...(next.mutationPermits ?? {}), [permit.id]: { permit: copy(permit), status: "issued", effectId: null, reason: null } }
  return next
}

export function recordOwnedCodeEffect(work, packetId, effect) {
  requireThat(validateOwnedCodeEffect(effect).length === 0, "Invalid observed owned effect")
  const record = work.mutationPermits?.[effect.permitId], permit = record?.permit
  requireThat(record?.status === "issued" && effect.packetId === packetId && permit.packetId === packetId, "Effect needs an issued unconsumed permit")
  for (const field of ["bindingId", "invocationId", "toolInvocationId", "file", "targetId", "beforeHash"]) requireThat(effect[field] === permit[field], `Owned effect ${field} differs from permit`)
  requireThat(effect.observation.method === "filesystem-read" && resolve(effect.observation.resolvedLocator) === effect.file && effect.observation.fullSourceHash === effect.afterHash && effect.observation.ref.kind === "code", "Effect needs the actual observed after-hash at the exact canonical file")
  const prior = Object.values(work.ownedCodeEffects ?? {}).filter(row => row.bindingId === effect.bindingId && row.file === effect.file).at(-1)
  if (prior) requireThat(prior.afterHash === effect.beforeHash, "STALE_INPUT: owned effect chain has a gap")
  requireThat(!work.ownedCodeEffects?.[effect.id], "Owned effect already exists")
  const next = copy(work)
  next.ownedCodeEffects = { ...(next.ownedCodeEffects ?? {}), [effect.id]: copy(effect) }
  next.mutationPermits[effect.permitId] = { ...copy(record), status: "consumed", effectId: effect.id }
  next.events.push({ type: "owned-code-effect", at: new Date().toISOString(), packetId, effectId: effect.id, permitId: permit.id })
  return next
}

export function revokeMutationPermit(work, permitId, { because } = {}) {
  requireThat(work.mutationPermits?.[permitId]?.status === "issued" && meaningful(because), "Revoke an issued permit with a reason")
  const next = copy(work)
  next.mutationPermits[permitId] = { ...next.mutationPermits[permitId], status: "revoked", reason: because }
  return next
}

// endregion INVOCATION AND EVIDENCE
