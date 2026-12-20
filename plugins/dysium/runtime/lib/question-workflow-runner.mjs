import { projectIntakeSources, registeredIntake } from "./project-intake.mjs"
import { connectors } from "./machine.mjs"
import { planningDeclarationSchema, withPlanningAnswerSchema } from "./question-planning-output.mjs"
import { spawn, spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { resolve } from "node:path"
import { tmpdir } from "node:os"
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from "node:fs"
import { issueQuestionPacket, recordQuestionAnswer, explorationPacket, importQuestionGraph, scopeRequest, validateQuestionGraph, mergeScopedGraphs, questionConflictsWith, graphCoverageProblems } from "./question-workflow.mjs"
import { readQuestionWork, updateQuestionWork, writeAtomicJson, questionProductBoundary, resolveQuestionProductGuard } from "./question-workflow-store.mjs"
import { resolveQuestionStationContext } from "./question-workflow-context.mjs"
import { compileProductContext, readProductSource } from "./product-map-context.mjs"
import { resolveCurrentProductGuard, readRetainedProductSource } from "./product-map-store.mjs"
import { checkProductHistoricalInputs } from "./product-map-impact.mjs"

// =============================================================================
// region FOCUSED INVOCATION RUNNER
// =============================================================================

const evidenceSchema = { type: "array", minItems: 1, items: { type: "object", properties: {
  kind: { enum: ["file", "command", "dom", "user", "library", "reasoning"] }, reference: { type: "string" }, observation: { type: "string" }
}, required: ["kind", "reference", "observation"], additionalProperties: false } }
const checksSchema = { type: "object", properties: Object.fromEntries(["measured", "consequences", "assumptions", "coverage"].map(name => [name, {
  type: "object", properties: { finding: { type: "string" }, evidence: evidenceSchema }, required: ["finding", "evidence"], additionalProperties: false
}])), required: ["measured", "consequences", "assumptions", "coverage"], additionalProperties: false }
const answerSchema = { type: "object", properties: {
  summary: { type: "string" }, outcome: { enum: ["accept", "reject"] }, evidence: evidenceSchema, checks: checksSchema,
  followups: { type: "array", items: { type: "string" } }
}, required: ["summary", "outcome", "evidence", "checks", "followups"], additionalProperties: false }
// A build answer names what it changed and shows each protected behaviour
// surviving; a review answer shows the same preservation against the built
// result. recordQuestionAnswer refuses either without these, so the schema the
// worker is held to carries them for those two phases.
const buildAnswerSchema = { ...answerSchema, properties: { ...answerSchema.properties,
  changedFiles: { type: "array", items: { type: "string", pattern: "^(?:[^/\\\\][^\\\\]*|/[^\\\\]+)$" } },
  preservation: { type: "object", additionalProperties: evidenceSchema } },
  required: [...answerSchema.required, "changedFiles", "preservation"] }
const reviewAnswerSchema = { ...answerSchema, properties: { ...answerSchema.properties,
  preservation: { type: "object", additionalProperties: evidenceSchema } },
  required: [...answerSchema.required, "preservation"] }
const analysisAnswerSchema = { ...answerSchema, properties: { ...answerSchema.properties,
  classification: { type: "object", properties: { outcomes: { type: "array", minItems: 1, items: { type: "object", additionalProperties: true } }, requestSourceIds: { type: "array", items: { type: "string" } } }, required: ["outcomes", "requestSourceIds"], additionalProperties: false } } }
// The preservation keys are the packet's constraint ids, pinned in the
// schema so the worker cannot key by prose. The first build worker did, and
// its answer was refused after the edit was already made.
const preservationSchema = (packet) => { const ids = (packet?.constraints ?? []).map(row => row.id); return { type: "object", properties: Object.fromEntries(ids.map(id => [id, evidenceSchema])), required: ids, additionalProperties: false } }
const withPreservation = (base, packet) => ({ ...base, properties: { ...base.properties, preservation: preservationSchema(packet) } })
const baseSchemaFor = (phase, packet) => phase === "build" ? withPreservation(buildAnswerSchema, packet) : phase === "review" ? withPreservation(reviewAnswerSchema, packet) : phase === "analysis" ? analysisAnswerSchema : answerSchema

const schemaFor = (phase, packet) => withPlanningAnswerSchema(baseSchemaFor(phase, packet), packet.question?.planningOutput)

const graphSchema = { type: "object", properties: { graph: { type: "object", properties: {
  generatedBy: { type: "object", additionalProperties: true },
  purpose: { type: "string" },
  sourceUnits: { type: "array", items: { type: "object", properties: { id: { type: "string" }, start: { type: "integer" }, end: { type: "integer" }, kind: { enum: ["requirement", "context"] }, note: { type: "string" } }, required: ["id", "start", "end", "kind", "note"], additionalProperties: false } },
  requirements: { type: "array", items: { type: "object", properties: { id: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" }, description: { type: "string" }, sourceUnits: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } }, derivedFrom: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } }, disposition: { enum: ["implement", "preserve", "defer", "informational"] }, reason: { type: "string" }, acceptance: { type: "array", minItems: 1, items: { type: "string", minLength: 12 } }, outcomes: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } } }, required: ["id", "description", "sourceUnits", "derivedFrom", "disposition", "reason", "acceptance"], additionalProperties: false } },
  capabilities: { type: "array", items: { type: "object", properties: { id: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" }, requirements: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } }, currentOwner: { type: "string" }, title: { type: "string" }, kind: { enum: ["product", "delivery"] }, parentId: { type: ["string", "null"] }, evidence: evidenceSchema, desired: { type: "string" }, dependencies: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } }, preserve: { type: "array", items: { type: "string" } } }, required: ["id", "requirements", "currentOwner", "evidence", "desired", "dependencies", "preserve"], additionalProperties: false } },
  constraints: { type: "array", items: { type: "object", properties: { id: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" }, description: { type: "string" }, files: { type: "array", items: { type: "string", pattern: "^(?:[^/\\\\][^\\\\]*|/[^\\\\]+)$" } }, verification: { type: "string" } }, required: ["id", "description", "files", "verification"], additionalProperties: false } },
  questions: { type: "array", items: { type: "object", properties: { id: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" }, phase: { enum: ["analysis", "solution", "build", "review"] }, question: { type: "string" }, requirements: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } }, inputs: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } }, answerShape: { type: "string" }, allowedFiles: { type: "array", items: { type: "string", pattern: "^(?:[^/\\\\][^\\\\]*|/[^\\\\]+)$" } }, planningOutput: planningDeclarationSchema, reviewOf: { type: ["string", "null"], pattern: "^[a-z][a-z0-9-]{0,79}$" } }, required: ["id", "phase", "question", "requirements", "inputs", "answerShape", "allowedFiles", "reviewOf"], additionalProperties: false } },
  unresolved: { type: "array", items: { type: "object", properties: { question: { type: "string" }, reason: { type: "string" }, blocks: { type: "array", items: { type: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" } } }, required: ["question", "reason", "blocks"], additionalProperties: false } }
}, required: ["sourceUnits", "requirements", "capabilities", "constraints", "questions", "unresolved"], additionalProperties: false } }, required: ["graph"], additionalProperties: false }

// The map review judges a map whose claims are command-shaped: a repository
// state, a worktree list, a merge measured clean, a resume output, a check
// shown red then green. Without Bash it can only read the prose asserting
// those, so the review of revision 11 accepted the map and then stated that
// every command-shaped claim in it went unverified and that a glob had told
// it the wrong thing about a hidden .git directory. A reviewer that cannot
// run the command cannot falsify the claim, so it gets Bash like the review
// phase. It still may not edit: no Edit, Write or MultiEdit.
// A build is asked to show each check red against a violating input and then
// green; five builds in a row answered "no command was run" and recorded the
// red run as owed, and one (4720a88d) rejected itself because red then green
// could not be observed without a shell. Tests are compute, not the
// orchestrator's tokens, so the builder runs them. The file fence stays on
// native edits (the hook); a shell write around it is the documented limitation.
// Analysis and solution may read the web: a design solution has to cite real references
// (platform design documentation, captures of comparable tools), and on 23 Nov 2026 a brand
// solution rejected itself because it could only offer recalled characteristics. Reading
// the web changes nothing, so it adds no edit or shell capability.
export const toolsFor = (phase) => phase === "build" ? "Read,Glob,Grep,Edit,Write,MultiEdit,Bash" : phase === "review" || phase === "map-review" ? "Read,Glob,Grep,Bash" : phase === "analysis" || phase === "solution" ? "Read,Glob,Grep,WebFetch,WebSearch" : "Read,Glob,Grep"
// The knowledge library and the quantitative methods are the only connectors a worker gets (catalogue/library.json).
// Until 19 December 2026 the station rules told workers to research in it while the
// runner switched every connector off, so no station could follow them. A build
// follows what planning decided, so it gets none.
const libraryRules = JSON.parse(readFileSync(new URL("../catalogue/library.json", import.meta.url), "utf8"))
export function libraryFor(phase = "exploration") {
  if (!libraryRules.phases.includes(phase)) return null
  // Quant is a program on this computer: left out, with its instruction, where it is not installed.
  const { library, quant } = connectors(libraryRules), home = quant && existsSync(quant.python) && quant.homes.find(path => existsSync(resolve(path, `${quant.module.replaceAll(".", "/")}.py`)))
  const offered = [...(library ? [library] : []), ...(home ? [quant] : [])]
  if (!offered.length) return null
  return { tools: offered.flatMap(row => row.tools.map(tool => `mcp__${row.name}__${tool}`)).join(","), instruction: offered.map(row => row.instruction).join(" "),
    config: JSON.stringify({ mcpServers: { ...(library ? { [library.name]: { type: "http", url: library.url } } : {}),
      ...(home ? { [quant.name]: { command: quant.python, args: ["-m", quant.module], env: { PYTHONPATH: home } } } : {}) } }) }
}
// Exploration reads many owners; a build edits a few named files; the rest answer one question from a handful of reads.
// The map review reads every owner the graph names before judging it; the
// revision-3 review measured 99 turns and 2h19m. Twenty-five turns killed
// two of them. The cap is per phase and the review of a whole map is its own.
// Measured from the recorded answers of this project rather than guessed. The
// analysis and solution default was 25, and three of the six analyses that
// succeeded took 84, 45 and 32 turns, while router-analyze-executable-routing
// died at 26 of 25 with its finding unrecorded. A cap below the observed
// distribution is not a budget, it is a coin flip: the same question answered
// in 22 turns once and needed 84 another time, because the number of owners it
// has to open varies. 90 covers every observed run with headroom, and the
// phase-aware clock still bounds the wall time.
const turnsFor = (phase) => phase === undefined ? 60 : phase === "map-review" ? 150 : phase === "build" ? 40 : phase === "review" ? 30 : 90
// Measured from this project's recorded runs rather than guessed, the same way
// the turn cap was. Two successful analyses reached 16.2 and 16.6 minutes
// against a 20-minute clock, and stations-analyze-intake-enforcement then died
// at that clock on a re-run of a question it had already answered in 16.2. A
// margin of three minutes over the observed maximum is not a budget, it is a
// coin flip on the slow runs, which are exactly the ones doing the most work.
// 45 minutes is well clear of the distribution and still bounds a worker that
// has genuinely stopped making progress; the turn cap is the tighter limit.
const clockMsFor = (phase) => phase === "map-review" ? 10800000 : 2700000

// Responsibility: derive review source scope from accepted inputs and actual persisted effects, not model reporting alone.
function acceptedResultFiles(work, question) {
  const files = []
  for (const id of question?.inputs ?? []) {
    const answer = work.answers[id]
    if (answer?.outcome !== "accept") continue
    files.push(...(answer.changedFiles ?? []), ...Object.values(work.ownedCodeEffects ?? {}).filter(effect => effect.packetId === answer.packetId && effect.invocationId === answer.invocation).map(effect => effect.file))
  }
  return [...new Set(files.map(file => resolve(work.projectRoot, file)))]
}

// Responsibility: use measured capability owners for analysis without guessing an unresolved owner path.
function measuredOwnerFiles(work, question, snapshot) {
  const owners = [...new Set(work.graph.capabilities.filter(row => row.requirements.some(id => question.requirements.includes(id))).map(row => row.currentOwner))]
  if (!owners.length || owners.some(owner => !snapshot.map.sources.some(source => source.kind === "code" && resolve(source.locator) === resolve(work.projectRoot, owner)))) return null
  return owners.map(owner => resolve(work.projectRoot, owner))
}

// Responsibility: factor exact repeated JSON values for transport; persisted guard packets stay fully expanded.
export function encodeFocusedPacket(packet) {
  if (!packet.productContext || Object.hasOwn(packet, "packetSharedValues") || Object.hasOwn(packet, "packetEncoding")) return packet
  const values = new Map()
  let collision = false
  const collect = value => {
    if (!value || typeof value !== "object") return
    if (Object.keys(value).length === 1 && Object.hasOwn(value, "$desyiumSharedValue")) collision = true
    const key = JSON.stringify(value)
    if (key.length >= 160) {
      const row = values.get(key) ?? { value, count: 0 }
      row.count++; values.set(key, row)
    }
    Object.values(value).forEach(collect)
  }
  collect(packet)
  if (collision) return packet
  let index = 0
  for (const row of values.values()) if (row.count >= 2) row.id = "v" + ++index
  const definitions = {}, pending = new Set()
  const encode = (value, self = null) => {
    if (!value || typeof value !== "object") return value
    const row = values.get(JSON.stringify(value))
    if (row?.id && row.id !== self) { pending.add(row); return { $desyiumSharedValue: row.id } }
    return Array.isArray(value) ? value.map(item => encode(item, self)) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item, self)]))
  }
  const body = encode(packet)
  // Definitions reference only exact smaller contained values; original JSON has no cycles.
  for (const row of pending) definitions[row.id] = encode(row.value, row.id)
  const result = { ...body, packetSharedValues: definitions, packetEncoding: "Exact repeated JSON values are referenced by objects with the single key $desyiumSharedValue. Resolve recursively from packetSharedValues before interpreting any referenced field. All original values are supplied in full; no source, contract or proof is summarized. The immutable stored packet remains expanded." }
  return Buffer.byteLength(JSON.stringify(result), "utf8") < Buffer.byteLength(JSON.stringify(packet), "utf8") ? result : packet
}

/** Exploration attempts on this project that validation refused, newest last (at most five). */
export function priorExplorationRefusals(root) {
  const dir = resolve(root, ".desyium", "question-workflow", "invocations")
  if (!existsSync(dir)) return []
  const rows = []
  for (const name of readdirSync(dir).filter(file => file.endsWith(".json"))) {
    try {
      const row = JSON.parse(readFileSync(resolve(dir, name), "utf8"))
      if (row.questionId == null && row.refusedBecause) rows.push({ at: row.finishedAt ?? row.startedAt ?? null, refusedBecause: row.refusedBecause })
    } catch { /* an unreadable record is not evidence */ }
  }
  return rows.sort((a, b) => `${a.at}`.localeCompare(`${b.at}`)).slice(-5)
}

export function prepareFocusedInvocation(work, { questionId = null, binary = "claude", productContext = null, productGuard = null, bindingRequirement = work.productBindingRequirement, repairOf = null } = {}) {
  const sessionId = randomUUID()
  const actor = `worker-${sessionId}`
  let packet, next = work
  if (questionId && productContext && work.graph?.questions.find(row => row.id === questionId)?.phase === "review") {
    const question = work.graph.questions.find(row => row.id === questionId)
    const changedFiles = acceptedResultFiles(work, question)
    const missing = changedFiles.filter(file => !productContext.packet?.fragments?.some(row => !/^[a-z]+:\/\//i.test(row.sourceRef.locator) && resolve(row.sourceRef.locator) === resolve(work.projectRoot, file)))
    if (missing.length) throw new Error(`CONTEXT_INSUFFICIENT: result review omitted accepted changed-file bodies: ${missing.join(", ")}`)
  }
  if (questionId) {
    const issued = issueQuestionPacket(work, questionId, { productContext, productGuard, bindingRequirement, invocationId: sessionId, actor }); packet = issued.packet; next = issued.work
  } else {
    const intake = registeredIntake(work.projectRoot)
    const productWork = intake && intake.intake.authorRoot === work.projectRoot && intake.intake.workId === work.id
    const previousAttempts = priorExplorationRefusals(work.projectRoot)
    packet = explorationPacket(productWork ? { ...work, previousAttempts, productIntake: {
      projectId: intake.id, sourceId: intake.source.id, sourceHash: intake.source.hash
    } } : { ...work, previousAttempts })
    if (productWork) {
      packet.retainedSources = projectIntakeSources(intake)
      // The repository build questions write product files to: the project's
      // active source checkout, which start_project --source-root may place
      // outside the planning folder (DYI-89fc2dfe3f86).
      packet.sourceRoot = intake.sourceRoot
      packet.method.push(`The product's source repository is ${intake.sourceRoot}: that is where its product files are read and later built, not the planning folder, unless the two are the same folder.`)
      packet.method.push("Use the retained product-source inventory. Read only relevant exact text paths. Record which sources support the outline and identify unresolved coverage before approval.")
    }
    // A repair starts from the refused map, not from nothing, so it costs the
    // fix rather than another whole exploration.
    if (repairOf) {
      packet.repair = structuredClone(repairOf)
      packet.method.push("This invocation repairs a map the validator refused. repair.graph is that map, repair.refusedBecause the refusal and repair.problems every coverage rule it breaks. Return the complete corrected graph: keep what the refusal does not touch, fix every listed problem, read an owner again only where a fix needs it, and check the whole graph against the coverage rules before returning.")
    }
  }
  if (questionId && !packet.dispatch) {
    packet.dispatch = { actor, invocationId: sessionId, provenance: null }
    next.packets[packet.id].dispatch = structuredClone(packet.dispatch)
  }
  // The graph schema used to be an open object, so an eighteen-minute
  // exploration came back with an evidence kind the validator refuses and the
  // whole map was thrown away at answer-validation. The schema now pins the
  // enumerations the validator checks (evidence kinds, unit kinds,
  // dispositions, phases) so the worker cannot emit a value that will be
  // refused after the fact; structure beyond that stays open.
  const books = libraryFor(packet.question?.phase)
  const schema = questionId ? schemaFor(packet.question?.phase, packet) : graphSchema
  return { work: next, spec: { binary, sessionId, actor, questionId, packet,
    cwd: work.projectRoot,
    // Tools follow the phase. Analysis, solution and map review read only. A
    // build may edit, and only the files its packet names, which the
    // PreToolUse hook enforces against the bound session; a review may run
    // commands to observe the built result but may not edit. Nothing here
    // grants shell to a reader, and nothing grants Edit to a reviewer.
    // A turn cap, because an unbounded exploration ran two hours and was
    // killed by the runner's own clock with nothing recorded. A worker that
    // cannot answer inside the cap stops on max_turns, which the runner names,
    // and the packet is split rather than the clock raised.
    args: ["--print", "--output-format", "json", "--no-session-persistence", "--session-id", sessionId,
      "--max-turns", String(turnsFor(packet.question?.phase)),
      // None of the user's MCP servers for a worker. Disallowing mcp__* still
      // let the launcher start every configured server (a GitHub server was a
      // child of a read-only explorer); --strict-mcp-config loads only what
      // --mcp-config names, which is the library or nothing.
      "--strict-mcp-config", ...(books ? ["--mcp-config", books.config] : []),
      "--tools", toolsFor(packet.question?.phase), "--allowedTools", [toolsFor(packet.question?.phase), books?.tools].filter(Boolean).join(","),
      ...(books ? [] : ["--disallowedTools", "mcp__*"]),
      "--json-schema", JSON.stringify(schema)],
    stdin: JSON.stringify(encodeFocusedPacket({ ...packet, runnerInstruction: `This is one fresh invocation. Do only the packet's task. Read the required routed context and exact owners. Return the structured output. ${packet.question?.phase === "build" ? "You may edit only the exact allowedFiles using the supported guarded edit tools. Every edit needs its recorded pre-tool permit and observed post-tool effect." : "Do not edit files."}${["build", "review"].includes(packet.question?.phase) ? ` preservation is keyed by constraint id, one entry per constraint in this packet's constraints (${(packet.constraints ?? []).map(row => row.id).join(", ") || "none"}), each showing that behaviour surviving.` : ""} Do not invoke other agents or claim observations you did not make. Distinguish your reasoning from file or runtime evidence.${books ? ` ${books.instruction}` : ""}` })) } }
}

// The runner's own refusals, kept verbatim on a failure record. Anything else
// may quote the worker's output or a spawn error, so it is withheld.
const RUNNER_FAILURES = Object.freeze(["Focused invocation", "Invocation answered from session", "Build packet refused", "Station principles", "Question station binding", "Bound station"])
export const timeoutMsFor = (spec) => spec.timeoutMs ?? clockMsFor(spec.packet?.question?.phase)
export const MAX_CONCURRENT_WORKERS = 4

// The reset a 429 names, in milliseconds, or null when the result is not a
// rate limit. Bounded so a malformed reset cannot park a worker for an hour.
export function rateLimitResetMs(result) {
  let body = null
  try { body = JSON.parse(result?.stdout ?? "") } catch { return null }
  const text = typeof body?.result === "string" ? body.result : ""
  if (!body?.is_error || !/rate_limit_error|\b429\b/.test(text)) return null
  const match = text.match(/reset after (?:(\d+)m)?\s*(?:(\d+)s)?/)
  const seconds = match ? Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0) : 60
  return Math.min(Math.max(seconds + 5, 15), 300) * 1000
}

// region WORKER LOGIN HOLD
// A worker that cannot log in fails on its first turn, and so does every
// worker after it until someone logs in again. Measured 2026-12-14 on
// a portfolio project: two map reviews failed with "OAuth session expired and
// could not be refreshed" and the next ones were started anyway, each told
// to "re-dispatch unchanged". A login failure is therefore a project-wide
// stop, kept as a hold file beside the invocation records; nothing is
// dispatched while it stands, and it clears only when a login check passes.
const LOGIN_FAILURE = /failed to authenticate|oauth (?:session|token)[^.]{0,40}(?:expired|revoked|invalid)|could not be refreshed|invalid api key|please run \/login|not logged in|authentication_error/i
export function authenticationFailure(result) {
  let body = null
  try { body = JSON.parse(result?.stdout ?? "") } catch {}
  if (body && body.is_error && typeof body.result === "string" && LOGIN_FAILURE.test(body.result)) return body.result.slice(0, 200)
  if (!body && LOGIN_FAILURE.test(String(result?.stderr ?? ""))) return String(result.stderr).match(LOGIN_FAILURE)[0]
  return null
}
export const loginHoldPath = root => resolve(root, ".desyium", "question-workflow", "login-hold.json")
// Two levels. `auth status` costs nothing and catches a logged-out account;
// it cannot see a token that is present but no longer refreshes, so once a
// worker has failed to log in, clearing the hold takes one real one-turn
// call with the same environment a worker gets. A binary that does not
// answer `auth status` is not taken as logged out.
export function probeWorkerLogin(binary = "claude", { deep = false } = {}) {
  const env = focusedWorkerEnvironment(process.env)
  const status = spawnSync(binary, ["auth", "status", "--json"], { cwd: tmpdir(), env, encoding: "utf8", timeout: 30000 })
  let report = null
  try { report = JSON.parse(status.stdout) } catch {}
  if (report && report.loggedIn === false) return { ok: false, reason: "the worker account is logged out" }
  if (!deep) return { ok: true }
  const probe = spawnSync(binary, ["-p", "Reply with the single word OK.", "--output-format", "json", "--max-turns", "1", "--strict-mcp-config", "--tools", "Read"], { cwd: tmpdir(), env, encoding: "utf8", timeout: 120000 })
  const failure = authenticationFailure(probe)
  if (failure) return { ok: false, reason: failure }
  let body = null
  try { body = JSON.parse(probe.stdout) } catch {}
  return body && !body.is_error ? { ok: true } : { ok: false, reason: `the login check call did not answer (exit ${probe.status ?? probe.signal ?? "unknown"})` }
}
// Throws while the hold stands; clears it once a deep check passes. With
// `preflight` it also runs the cheap check when there is no hold, which is
// what a dispatch batch does once before it starts its workers.
export function assertWorkerLogin(root, { binary = "claude", probe = probeWorkerLogin, preflight = false } = {}) {
  const path = loginHoldPath(root)
  let hold = null
  try { hold = JSON.parse(readFileSync(path, "utf8")) } catch { hold = existsSync(path) ? { at: "unknown", reason: "unreadable hold record" } : null }
  if (!hold) {
    if (!preflight) return { held: false }
    const check = probe(binary, { deep: false })
    if (!check.ok) throw new Error(`Focused invocation refused before dispatch: ${check.reason}. Log in again (claude auth login, or /login inside Claude Code), then dispatch again. No invocation started`)
    return { held: false }
  }
  const check = probe(binary, { deep: true })
  if (!check.ok) throw new Error(`Focused invocation held: a worker failed to log in at ${hold.at} (${hold.reason}) and the login check still fails (${check.reason}). Log in again (claude auth login, or /login inside Claude Code); every dispatch for this project is held until then. No invocation started`)
  try { unlinkSync(path) } catch {}
  return { held: false, cleared: hold }
}
// endregion WORKER LOGIN HOLD

// Every worker currently running for a project, one marker file each. A
// marker whose JSON cannot be read is skipped, not trusted: it is a worker
// mid-write or a crash, and neither should block or be counted.
// A marker is removed by the dispatcher that wrote it, so a dispatcher that
// dies (killed by an outer timeout, measured 2026-11-12 on Wesp) leaves it
// behind and it blocked the same question forever. A marker is live only while
// its dispatcher pid runs; a marker without a pid (written before this check)
// is live only within its phase clock plus a margin. Stale markers are not
// counted and are not deleted here, so the evidence stays for inspection.
const STALE_MARGIN_MS = 15 * 60 * 1000
const pidAlive = (pid) => { try { process.kill(pid, 0); return true } catch (error) { return error.code === "EPERM" } }
export const markerIsLive = (marker, now = Date.now()) => {
  if (Number.isInteger(marker.dispatcherPid)) return pidAlive(marker.dispatcherPid)
  const started = Date.parse(marker.startedAt ?? "")
  if (Number.isNaN(started)) return true
  return now - started <= clockMsFor(marker.phase) + STALE_MARGIN_MS
}
export function readRunningWorkers(registryDir, { now = Date.now() } = {}) {
  let names = []
  try { names = readdirSync(registryDir).filter(name => name.endsWith(".json")) } catch { return [] }
  const markers = []
  for (const name of names) { try { markers.push(JSON.parse(readFileSync(resolve(registryDir, name), "utf8"))) } catch {} }
  return markers.filter(marker => markerIsLive(marker, now))
}
// The environment a focused worker starts with. A dispatch from inside a
// hosted Claude session (the desktop app, an SDK host) inherits that host's
// ANTHROPIC_BASE_URL, a private proxy that only accepts the host's own
// session; the worker then failed on its first turn with "Invalid API key"
// and recorded nothing (measured 2026-11-12, two projects). The host
// marks itself with CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH, so the host-bound
// values are dropped only then and the worker uses the user's own Claude
// login. A base URL the user set for a gateway, with no host marker, is kept.
const HOST_BOUND_VARIABLES = ["ANTHROPIC_BASE_URL", "CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_OAUTH_SCOPES"]
export function focusedWorkerEnvironment(parent = process.env, sessionId = null) {
  const env = { ...parent }
  if (parent.CLAUDE_CODE_SDK_HAS_HOST_AUTH_REFRESH) for (const name of HOST_BOUND_VARIABLES) delete env[name]
  if (sessionId) env.DESYIUM_FOCUSED_WORKER_SESSION = sessionId
  return env
}
export function spawnFocusedInvocation(spec, { timeoutMs = timeoutMsFor(spec) } = {}) {
  return new Promise((resolveResult, reject) => {
    // Spawned in its own process group, so the kill below reaches the tool
    // subprocesses the worker started, not only the worker. A SIGTERM to the
    // parent alone left children holding the stdout pipe open, and "close"
    // arrived forty minutes after the clock fired: a 20-minute limit became a
    // 62-minute wait with nothing recorded in between.
    const child = spawn(spec.binary, spec.args, { cwd: spec.cwd, stdio: ["pipe", "pipe", "pipe"], shell: false, detached: process.platform !== "win32",
      env: focusedWorkerEnvironment(process.env, spec.sessionId) })
    const killTree = (signal) => { try { process.platform === "win32" ? child.kill(signal) : process.kill(-child.pid, signal) } catch { try { child.kill(signal) } catch {} } }
    let stdout = "", stderr = "", exceeded = false
    const timer = setTimeout(() => { killTree("SIGTERM"); setTimeout(() => killTree("SIGKILL"), 10000).unref() }, timeoutMs)
    child.stdout.on("data", chunk => {
      stdout += chunk.toString()
      if (stdout.length > 4 * 1024 * 1024) { exceeded = true; killTree("SIGTERM") }
    })
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-16000) })
    child.on("error", error => { clearTimeout(timer); reject(error) })
    child.on("close", (code, signal) => { clearTimeout(timer); resolveResult({ code, signal, stdout, stderr, exceeded }) })
    child.stdin.on("error", () => {})
    child.stdin.end(spec.stdin)
  })
}

export async function runFocusedQuestion(root, workId, options = {}) {
  const { questionId = null, binary = "claude", execute = false, because = null, scope = null, runProcess = spawnFocusedInvocation,
    readSource = readProductSource, measureTokens = null, budget = null, guardResolver = null, repairOf = null, loginProbe = probeWorkerLogin } = options
  let { productContext = null, productGuard = null } = options
  const stored = readQuestionWork(root, workId)
  if (!questionId && scope && registeredIntake(root)?.intake.authorRoot === root) {
    throw new Error("This registered product starts with its retained brief and source inventory. Run its first exploration without a shared-system --scope.")
  }
  if (!questionId && stored.graph && !because && !scope) throw new Error("Regeneration requires a revision reason")
  // A scoped exploration works on one system's sentences and owners. Its
  // graph is kept on the work under scopedGraphs until every scope has one;
  // mergeScopedExploration then imports the whole map in one revision.
  const scopeRow = scope ? scopeRequest(stored.request).find((entry) => entry.id === scope) : null
  if (scope && !scopeRow) throw new Error(`No sentence of the request names the ${scope} system; scopes present: ${scopeRequest(stored.request).map((entry) => entry.id).join(", ")}`)
  const work = scopeRow ? { ...stored, scope: scopeRow } : stored
  let workScopeResolution = null
  if (guardResolver && questionId) productGuard = await guardResolver({ root, work, binding: productContext?.binding ?? work.productBinding, boundary: "dispatch" })
  if (questionId && work.productBinding && !productContext) {
    const scopeGuard = productGuard ?? resolveQuestionProductGuard(root, work, { historical: true, readSource })
    const scopeCheck = checkProductHistoricalInputs(scopeGuard.snapshot, work.productBinding, { observations: scopeGuard.observations })
    if (!["current", "compatible"].includes(scopeCheck.status) || scopeCheck.blockers.length || scopeCheck.changed.length) throw new Error("STALE_INPUT: governing work scope changed before fresh question compilation")
    workScopeResolution = { bindingId: work.productBinding.id, check: scopeCheck, historicalReads: work.productBinding.reads.filter(ref => ["code", "evidence"].includes(ref.kind)),
      because: "Original work code views remain historical scope; this newly issued packet freezes current accepted target contracts and observed realization code" }
    const question = questionId === "map-review" ? { phase: "map-review", allowedFiles: [], question: "Independently review the complete affected product meaning" } : work.graph.questions.find(row => row.id === questionId)
    if (!work.productTargetId) throw new Error("INCOMPLETE_CONTRACT: mapped invocation needs an explicit product target identity")
    const readFiles = question.phase === "review" ? acceptedResultFiles(work, work.graph.questions.find(row => row.id === questionId)) : ["analysis", "solution"].includes(question.phase) ? measuredOwnerFiles(work, question, scopeGuard.snapshot) : null
    productContext = compileProductContext(scopeGuard.snapshot, { workId, questionId, station: work.stationBinding ?? { ledgerId: null, stationId: work.productBinding.stationId },
      phase: question.phase, deliverable: question.question, nodeIds: questionId === "map-review" ? work.productBinding.nodeIds : work.questionTargets?.[questionId], requirementIds: [],
      allowedFiles: question.allowedFiles, ...(readFiles === null ? {} : { readFiles }), targetId: work.productTargetId }, { budget: budget ?? undefined, readFragment: ({ sourceRef, source, authority }) => readSource({ ref: sourceRef, source, locator: sourceRef.locator, authority, binding: work.productBinding }), measureTokens })
    // A context that does not fit used to reach issueQuestionPacket and fail
    // there as a bare CONTEXT_INSUFFICIENT, naming neither the measured size
    // nor the limit, so an orchestrator traced the 32000-token default by
    // hand. Refuse here with both numbers and the option that changes them.
    if (productContext.status !== "ready") {
      const measured = productContext.manifest?.measurement
      const size = measured ? `${measured.inputTokens} input with ${measured.overheadTokens + measured.reservedTokens} reserved against a limit of ${measured.limitTokens}` : "an unmeasured size"
      throw new Error(`CONTEXT_INSUFFICIENT: the product context for ${questionId} is ${productContext.status} (${size} tokens, ${measured?.method ?? "no measurement"})${productContext.blockers?.length ? `; blockers: ${productContext.blockers.map(row => typeof row === "string" ? row : row.reason ?? row.code ?? JSON.stringify(row)).join("; ").slice(0, 400)}` : ""}. ${productContext.status === "split-required" ? "Pass a larger --budget <tokens> to question run, next or dispatch, or split the bound nodes." : "Resolve the blockers before dispatch."} No invocation started.`)
    }
    productGuard = guardResolver ? await guardResolver({ root, work, binding: productContext.binding, boundary: "dispatch" })
      : resolveCurrentProductGuard(scopeGuard.snapshot.authority, productContext.binding, { readSource })
  }
  const boundary = questionId ? questionProductBoundary(root, work, { boundary: "dispatch", binding: productContext?.binding ?? work.productBinding, productGuard, readSource }) : { bindingRequirement: work.productBindingRequirement, productGuard: null }
  const prepared = prepareFocusedInvocation(work, { questionId, binary, productContext, ...boundary, repairOf })
  if (workScopeResolution) {
    prepared.spec.packet.workScopeResolution = structuredClone(workScopeResolution)
    prepared.work.packets[prepared.spec.packet.id].workScopeResolution = structuredClone(workScopeResolution)
    prepared.spec.stdin = JSON.stringify({ ...JSON.parse(prepared.spec.stdin), workScopeResolution })
  }
  const stationContext = await resolveQuestionStationContext(root, work)
  // A build writes the bound station's artifact, so it may not run while an
  // earlier station is still pending: that is the plan's ordering, and until
  // now the dispatch path never asked the plan. Analysis, solution and review
  // are how a blocked station gets unblocked, so they run and carry the
  // refusal in their packet instead of being stopped by it.
  if (prepared.spec.packet.question?.phase === "build" && stationContext.stationAuthorization?.authorized === false) {
    throw new Error(`Build packet refused: ${stationContext.stationAuthorization.reason} Close ${stationContext.stationAuthorization.blockedBy.join(", ")} first, or bind this work to the station that is next authorized. No answer recorded.`)
  }
  prepared.spec.packet.stationContext = stationContext
  if (questionId) prepared.work.packets[prepared.spec.packet.id].stationContext = stationContext
  prepared.spec.stdin = JSON.stringify({ ...JSON.parse(prepared.spec.stdin), stationContext })
  let dispatchedMeasurement = productContext?.manifest.measurement ?? null
  if (productContext) {
    const supplied = typeof measureTokens === "function" ? measureTokens(prepared.spec.stdin) : null
    const count = typeof supplied === "number" ? supplied : supplied?.tokens
    dispatchedMeasurement = { ...productContext.manifest.measurement, inputTokens: Number.isFinite(count) ? Math.ceil(count) : Buffer.byteLength(prepared.spec.stdin, "utf8"),
      method: Number.isFinite(count) ? supplied?.method ?? "supplied-token-counter" : "utf8-bytes-upper-estimate", accuracy: Number.isFinite(count) ? supplied?.accuracy ?? "caller-supplied measurement" : "conservative estimate; tokenizer not available" }
    if (dispatchedMeasurement.inputTokens + dispatchedMeasurement.overheadTokens + dispatchedMeasurement.reservedTokens > dispatchedMeasurement.limitTokens) throw new Error(`CONTEXT_INSUFFICIENT: actual dispatched packet is split-required after investigation/output reserves (${dispatchedMeasurement.inputTokens} input with ${dispatchedMeasurement.overheadTokens + dispatchedMeasurement.reservedTokens} reserved against a limit of ${dispatchedMeasurement.limitTokens} tokens); pass a larger --budget <tokens> or split the bound nodes. No invocation started`)
  }
  if (!execute) return { ...prepared.spec, preview: true, invocationStarted: false }
  assertWorkerLogin(root, { binary, probe: loginProbe })
  // Workers run in parallel when their questions are independent. The first
  // rule was one worker per work, and it made the queue a 17-hour serial
  // line: 130 questions at eight minutes each, while a measurement on this
  // project found 0 of 496 ready pairs sharing a requirement. The marker
  // registry under active/ names every running worker; a new dispatch is
  // refused only when a running one could change what this one reads: the
  // same question, a shared requirement, an input either way, a build and its
  // review, two edits of one file, or a map review beside a build or review
  // (questionConflictsWith). Nothing waits for everything any more.
  const registryDir = resolve(root, ".desyium", "question-workflow", "active")
  const running = readRunningWorkers(registryDir).filter(marker => marker.workId === workId)
  // The ceiling is the API account, not the machine. Measured 2026-10-28:
  // twelve concurrent workers and ten of fifteen died on a 429 between turn 1
  // and turn 83 with nothing recorded, while five ran to completion together.
  // The cap is set under the measured failure point and raised only by a new
  // measurement, through DESYIUM_MAX_WORKERS.
  const maxWorkers = Number(process.env.DESYIUM_MAX_WORKERS) || MAX_CONCURRENT_WORKERS
  const allRunning = readRunningWorkers(registryDir)
  if (allRunning.length >= maxWorkers) throw new Error(`Focused invocation refused: ${allRunning.length} workers are running (${allRunning.map(row => row.questionId ?? "map-review").join(", ")}) and the account-rate cap is ${maxWorkers}. Wait for one to finish; raising DESYIUM_MAX_WORKERS needs a measurement that the account accepts it.`)
  const thisQuestion = prepared.spec.packet.question ?? { id: "map-review", phase: "map-review", requirements: [], inputs: [] }
  for (const marker of running) {
    const other = marker.questionId === "map-review" ? { id: "map-review", phase: "map-review", requirements: [], inputs: [] }
      : work.graph?.questions.find(row => row.id === marker.questionId) ?? { id: marker.questionId, phase: marker.phase, requirements: [], inputs: [] }
    if (!questionConflictsWith(thisQuestion, other)) continue
    const ran = marker.startedAt ? `${Math.round((Date.now() - Date.parse(marker.startedAt)) / 60000)} min` : "unknown duration"
    throw new Error(`Focused invocation refused: a ${marker.phase ?? "question"} worker for ${workId} is in flight on ${marker.questionId ?? "map-review"} (revision ${marker.revision}, running ${ran}) and ${thisQuestion.id} shares a requirement, an input, a reviewed build or an edited file with it, or needs the map review it is running. Independent questions run in parallel (desyium question dispatch starts them all); this one waits.`)
  }
  updateQuestionWork(root, workId, current => {
    // Workers run in parallel, so the stored work legitimately changes between
    // the read above and this write: a sibling's packet was issued or its
    // answer landed. Refusing on any change (the old rule) refused two of five
    // concurrent dispatches on 2026-10-28. The packet is re-issued here, inside
    // the exclusive update, against the current record; requireReady and the
    // conflict check above still hold, and the spec's packet id is kept so the
    // worker's marker, invocation record and answer all name one packet.
    if (!questionId) {
      if (JSON.stringify(current) !== JSON.stringify(stored)) throw new Error("Work changed before runner dispatch")
      return current
    }
    if (JSON.stringify(current) === JSON.stringify(stored)) return prepared.work
    const reissued = issueQuestionPacket(scopeRow ? { ...current, scope: scopeRow } : current, questionId, { productContext, productGuard: boundary.productGuard, bindingRequirement: boundary.bindingRequirement, invocationId: prepared.spec.sessionId, actor: prepared.spec.actor })
    const packet = { ...reissued.packet, id: prepared.spec.packet.id, dispatch: prepared.spec.packet.dispatch, stationContext: prepared.spec.packet.stationContext }
    const packets = { ...reissued.work.packets }; delete packets[reissued.packet.id]; packets[packet.id] = packet
    return { ...reissued.work, packets }
  })
  const invocationPath = resolve(root, ".desyium", "question-workflow", "invocations", `${prepared.spec.sessionId}.json`)
  // The packet size is on the record from the start: every runner failure so
  // far was diagnosed by guessing how much the worker had been handed.
  const metadata = { sessionId: prepared.spec.sessionId, actor: prepared.spec.actor, questionId, revision: work.revision,
    packetId: prepared.spec.packet.id ?? null, scope: scope ?? null, phase: prepared.spec.packet.question?.phase ?? "exploration",
    client: "claude", transport: "claude-print-json", verification: "observed", stdinBytes: Buffer.byteLength(prepared.spec.stdin, "utf8"), tokenMeasurement: dispatchedMeasurement ?? { method: "utf8-bytes-upper-estimate", accuracy: "conservative estimate; tokenizer not available", inputTokens: Buffer.byteLength(prepared.spec.stdin, "utf8") }, maxTurns: Number(prepared.spec.args[prepared.spec.args.indexOf("--max-turns") + 1]), startedAt: new Date().toISOString() }
  writeAtomicJson(invocationPath, { ...metadata, outcome: "started" })
  // A build worker edits through the native tools, and the PreToolUse hook
  // admits an edit only when active.json binds this exact session to this
  // packet. Written before the spawn so the first edit is already authorised,
  // and removed after the process ends so a later session cannot inherit it.
  // Every phase writes it now, not only build. A worker of any phase has its
  // station context read before the spawn and compared when the answer comes
  // back, so an import or attach mid-flight makes the answer unrecordable. I
  // did exactly that to a 15-minute map review that returned ACCEPT with
  // seven follow-ups, twice, the second time with a memory warning me. The
  // marker is what lets the CLI refuse it instead of relying on discipline.
  // Only a build packet is written as an edit authorisation (phase: "build"
  // is what the PreToolUse hook admits), so the extra field says the phase.
  const buildPhase = prepared.spec.packet.question?.phase === "build"
  const marker = { workId, packetId: prepared.spec.packet.id, actor: prepared.spec.actor, sessionId: prepared.spec.sessionId, projectRoot: root,
    phase: prepared.spec.packet.question?.phase ?? "map-review", questionId: prepared.spec.packet.question?.id ?? "map-review", revision: work.revision, startedAt: new Date().toISOString(), authorizesEdits: buildPhase,
    dispatcherPid: process.pid }
  // Every worker writes its own marker in the registry. The single
  // active.json is what the PreToolUse hook and the product-map paths bind an
  // edit to, so only a build packet claims it; readers of active.json that
  // mean "is anything running" read the registry instead.
  const ownMarker = resolve(registryDir, `${prepared.spec.sessionId}.json`)
  const activePath = resolve(root, ".desyium", "question-workflow", "active.json")
  mkdirSync(registryDir, { recursive: true })
  writeAtomicJson(ownMarker, marker)
  if (buildPhase) writeAtomicJson(activePath, marker)
  let phase = "process", recorded = false, result
  try {
    // The marker is released whatever the process does, including throwing
    // before it produces a result: a spawn failure that left its marker behind
    // would hold a slot under the cap and refuse the next dispatch of the same
    // question as a conflict with itself.
    // active.json is released only while it still names this worker. Two
    // builds run at once; the first to finish used to unlink the binding the
    // second had written over it (a portfolio project 0c84ac92 and 3771e987).
    // The hook binds each build by its own marker, so this only keeps the
    // shared file from being taken from under whoever wrote it last.
    const releaseActive = () => { try { if (JSON.parse(readFileSync(activePath, "utf8")).sessionId === prepared.spec.sessionId) unlinkSync(activePath) } catch {} }
    const release = () => { try { unlinkSync(ownMarker) } catch {} if (buildPhase) releaseActive() }
    try {
      result = await runProcess(prepared.spec)
      // A rate limit is the account saying "not now", not the worker failing.
      // Ten of fifteen concurrent workers died on it with nothing recorded. The
      // error names its reset ("reset after 1m 4s"); the same packet is run once
      // more after that wait, under the same marker, so the retry is one
      // invocation to the ledger and the orchestrator never sees the first.
      const limited = rateLimitResetMs(result)
      if (limited !== null) { await new Promise(done => setTimeout(done, limited)); result = await runProcess(prepared.spec) }
    } finally { release() }
    const loginFailure = authenticationFailure(result)
    if (loginFailure) {
      writeAtomicJson(loginHoldPath(root), { at: new Date().toISOString(), workId, questionId: questionId ?? "exploration", invocation: prepared.spec.sessionId, reason: loginFailure })
      throw new Error(`Focused invocation could not log in: ${loginFailure}. Log in again (claude auth login, or /login inside Claude Code); every dispatch for this project is held until a login check passes, so nothing else is started to fail the same way. No answer recorded`)
    }
    if (result.code === 143 || result.signal === "SIGTERM") throw new Error(`Focused invocation was stopped by the runner's clock after ${Math.round(timeoutMsFor(prepared.spec) / 60000)} minutes without answering; the packet is too large for one invocation. Split it. No answer recorded. See ${invocationPath}`)
    // Exit 1 with a JSON body is the client reporting why (max turns, prompt
    // too long); only a non-zero exit with no parseable body is a bare failure.
    phase = "output-validation"
    let response = null
    try { response = JSON.parse(result.stdout) } catch {}
    if (!response && result.code !== 0) { phase = "process"; throw new Error(`Focused invocation failed (${result.code ?? result.signal}); no answer recorded. See ${invocationPath}`) }
    if (!response) throw new Error("Focused invocation returned invalid JSON; no answer recorded")
    if (result.exceeded) throw new Error("Focused invocation output exceeded 4 MB; no answer recorded")
    if (!response.structured_output && typeof response.result === "string" && /prompt is too long/i.test(response.result)) throw new Error(`Focused invocation was refused by the model as too long (${Buffer.byteLength(prepared.spec.stdin, "utf8")} stdin bytes); split the packet. No answer recorded`)
    // Print mode reports stop_reason "tool_use" even when the structured
    // output arrived (measured on 2.1.283: a two-turn schema reply ends on
    // tool_use with structured_output filled), so the reason is not a signal.
    // What is a signal: a max-turns stop with no output, which means the
    // worker ran out of road before answering and the packet needs splitting.
    // Measured on 2.1.283: a worker stopped by --max-turns exits 1 and reports
    // subtype "error_max_turns" with stop_reason "tool_use", never
    // stop_reason "max_turns". Two review workers died this way and were
    // recorded as bare failures; the replay of the same packet needed 99 turns.
    if (!response.structured_output && (response.subtype === "error_max_turns" || response.stop_reason === "max_turns")) throw new Error(`Focused invocation hit its turn limit before answering (${response.num_turns} turns of ${turnsFor(prepared.spec.packet.question?.phase)}); split the question or raise the limit. No answer recorded`)
    // One message used to cover three different causes, so a dropped
    // connection read as a session mismatch. Measured: a transport failure
    // arrives as subtype "success" with stop_reason "stop_sequence",
    // is_error true and result "API Error: Connection dropped (ECONNRESET)",
    // at turn 22 of a 90-turn cap, which is nothing like a worker answering
    // from the wrong session. Naming the cause is what decides whether to
    // re-dispatch unchanged or to go looking for a defect.
    if (response.session_id !== prepared.spec.sessionId) throw new Error(`Invocation answered from session ${response.session_id} rather than the one it was issued to (${prepared.spec.sessionId}); no answer recorded`)
    if (response.is_error) throw new Error(`Focused invocation reported a client error after ${response.num_turns} turns: ${typeof response.result === "string" ? response.result : response.subtype ?? "no reason given"}. Re-dispatch it unchanged if this is transport; no answer recorded`)
    if (!response.structured_output) throw new Error(`Focused invocation returned no structured output after ${response.num_turns} turns (subtype ${response.subtype ?? "none"}, stop reason ${response.stop_reason ?? "none"}); no answer recorded`)
    const output = response.structured_output
    phase = "context-validation"
    const latestStationContext = await resolveQuestionStationContext(root, work)
    // Mapped work compares its scoped contracts and retains station authority;
    // unrelated content in the whole station cannot invalidate this invocation.
    if (JSON.stringify(work.productBinding ? { binding: latestStationContext.binding, station: latestStationContext.station, principles: latestStationContext.principles } : latestStationContext) !== JSON.stringify(work.productBinding ? { binding: stationContext.binding, station: stationContext.station, principles: stationContext.principles } : stationContext)) throw new Error("Station principles or binding changed during invocation; no answer recorded")
    phase = "answer-validation"
    // Declared sources of a planning answer are filled from the retained store
    // when it is recorded (see bindDeclaredSources). An initial-planning intake
    // reads them through its project registration; read before the lock, since
    // the store may sit on a slow synced drive.
    // The registration file alone ties an intake to its authority; whether
    // the project's product entry is currently healthy does not change which
    // records the question declared (a portfolio project, 2026-12-09, recorded
    // while its entry reported an unrelated conflict).
    const declaredIds = Object.keys(prepared.spec.packet.question?.planningOutput?.sourceHashes ?? {})
    const registrationPath = resolve(root, "..", "new-project.json")
    const registration = questionId && declaredIds.length && existsSync(registrationPath) ? JSON.parse(readFileSync(registrationPath, "utf8")) : null
    const intakeSources = registration?.authorRoot === resolve(root) && registration.authority?.authorityRoot === resolve(root, "../..")
      ? Object.fromEntries(declaredIds.flatMap(id => { try { return [[id, readRetainedProductSource(registration.authority, id)]] } catch { return [] } })) : null
    // The base of a map change list is read from its invocation record, which
    // holds the worker's own output; recordQuestionAnswer checks the work's
    // event log first, so only an accepted answer to the same question is read.
    const invocationsDir = resolve(invocationPath, "..")
    const planningBase = (invocation, baseQuestion) => {
      if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(String(invocation))) return null
      let record
      try { record = JSON.parse(readFileSync(resolve(invocationsDir, invocation + ".json"), "utf8")) } catch { return null }
      return record.questionId === baseQuestion && record.outcome === "recorded" && record.code === 0 && record.verification === "observed"
        && record.structuredOutput?.outcome === "accept" ? record.structuredOutput.planningOutput ?? null : null
    }
    const next = updateQuestionWork(root, workId, current => {
      if (questionId) {
        const freshGuard = guardResolver ? guardResolver({ root, work: current, binding: prepared.spec.packet.productBinding, boundary: "answer" }) : null
        if (freshGuard && typeof freshGuard.then === "function") throw new Error("Question store guardResolver must return synchronously inside the exclusive answer update")
        const product = questionProductBoundary(root, current, { boundary: "answer", binding: prepared.spec.packet.productBinding, productGuard: freshGuard, readSource })
        const authority = product.productGuard?.snapshot?.authority
        const retainedSources = intakeSources ?? (authority ? Object.fromEntries(declaredIds.flatMap(id => {
          try { return [[id, readRetainedProductSource(authority, id)]] } catch { return [] }
        })) : {})
        return recordQuestionAnswer(current, questionId, { ...output, packetId: prepared.spec.packet.id, actor: prepared.spec.actor, invocation: prepared.spec.sessionId },
          { ...product, retainedSources, planningBase, provenance: { actor: prepared.spec.actor, invocation: prepared.spec.sessionId, client: "claude", transport: "claude-print-json", verification: "observed" } })
      }
      if (scopeRow) {
        // Validate the scoped graph against the scoped request before keeping
        // it, so a bad scope is refused now and not at merge time.
        validateQuestionGraph({ ...current, request: current.request }, { ...output.graph, generatedBy: { actor: prepared.spec.actor, invocation: prepared.spec.sessionId } })
        return { ...current, scopedGraphs: { ...(current.scopedGraphs ?? {}), [scope]: { graph: { ...output.graph, generatedBy: { actor: prepared.spec.actor, invocation: prepared.spec.sessionId } }, recordedAt: new Date().toISOString() } } }
      }
      if (JSON.stringify(current) !== JSON.stringify(work)) throw new Error("Work changed during generation")
      return importQuestionGraph(current, { ...output.graph, generatedBy: { actor: prepared.spec.actor, invocation: prepared.spec.sessionId } }, because ?? "Focused exploration generated the functional map")
    })
    recorded = true
    // Turns, wall time and cost sit on every successful record. A review that
    // ran 99 turns and 2h19m was known only because a diagnostic replay printed
    // them; the record of the same packet's earlier run held none of it.
    writeAtomicJson(invocationPath, { ...metadata, finishedAt: new Date().toISOString(), code: 0, outcome: "recorded", structuredOutput: output,
      numTurns: response.num_turns ?? null, durationMs: response.duration_ms ?? null, durationApiMs: response.duration_api_ms ?? null, costUsd: response.total_cost_usd ?? null, stopReason: response.stop_reason ?? null,
      usage: response.usage ? { input: response.usage.input_tokens ?? null, cacheCreation: response.usage.cache_creation_input_tokens ?? null, cacheRead: response.usage.cache_read_input_tokens ?? null, output: response.usage.output_tokens ?? null } : null })
    return { invocationPath, work: next }
  } catch (error) {
    // Arbitrary process output and exception text can contain secrets. Keep only
    // categorized metadata; a ledger answer remains authoritative if recorded.
    // A structured output the validator refused is still eighteen minutes of
    // work; keep it beside the failure so the map can be repaired and imported
    // with --because, instead of generated again from nothing. Only the parsed
    // structured output is kept, never raw process text.
    let refusedOutput = null
    try { refusedOutput = phase === "answer-validation" || phase === "context-validation" ? JSON.parse(result.stdout).structured_output ?? null : null } catch {}
    // A process that exits non-zero with no stdout has said why on stderr and
    // nowhere else. The record kept code 1 and nothing more, so a failed
    // review was diagnosed by replaying it. The tail is kept, bounded, only
    // for the process phase, where the worker never produced an answer that
    // could carry a secret of its own; the packet text is never stored here.
    const processStderr = phase === "process" && result ? String(result.stderr ?? "").slice(-2000) : null
    let clientReport = null
    if (phase === "output-validation" && result?.stdout) { try { const body = JSON.parse(result.stdout); clientReport = { subtype: body.subtype ?? null, stopReason: body.stop_reason ?? null, numTurns: body.num_turns ?? null, isError: body.is_error ?? null, result: typeof body.result === "string" ? body.result.slice(0, 200) : null } } catch {} }
    writeAtomicJson(invocationPath, { ...metadata, finishedAt: new Date().toISOString(),
      code: result?.code ?? null, signal: result?.signal ?? null,
      outcome: recorded ? "recorded-metadata-incomplete" : "failed", failurePhase: phase, answerRecorded: recorded,
      refusedBecause: phase === "answer-validation" || phase === "context-validation" ? error.message.slice(0, 400) : null, refusedOutput,
      ...(processStderr ? { processStderr } : {}), ...(clientReport ? { clientReport } : {}),
      // Every failure says why on its own record, not only in the message
      // thrown at whoever happened to be watching. A clock stop wrote a
      // record with no reason, no exit code and no elapsed time, so the
      // operator read "failed" and had to find the real cause in terminal
      // scrollback. The elapsed time is what distinguishes a clock kill from
      // a crash in the first second.
      //
      // Only the runner's OWN messages are kept. An exception thrown by the
      // spawn, or a parser error quoting the worker's output, carries
      // arbitrary process text and can carry a secret: the sanitization test
      // caught exactly that when this field first copied error.message
      // unconditionally. A cause the runner did not author is recorded as its
      // phase, which is all the operator needs to tell the classes apart.
      failedBecause: RUNNER_FAILURES.find(prefix => error.message.startsWith(prefix))
        ? error.message.slice(0, 400)
        : `${phase} failure; the runner did not author this message, so it is withheld in case it quotes process output`,
      elapsedMs: Date.parse(new Date().toISOString()) - Date.parse(metadata.startedAt),
      clockMs: timeoutMsFor(prepared.spec),
      ...(phase === "output-validation" && !recorded ? { refusedBecause: error.message.slice(0, 400) } : {}) })
    // A map the validator refused goes back once, to a fresh invocation given
    // the refused graph, the refusal and every coverage problem it has. Two of
    // three leg maps on a portfolio project were refused after 4 to 7 minutes and
    // regenerated from nothing; the graph was kept, and nothing used it. One
    // repair only, so a map that cannot be repaired still stops for a person,
    // and never for a change to the work under it, which is not the map's fault.
    if (!questionId && !repairOf && !recorded && phase === "answer-validation" && refusedOutput?.graph && error.message !== "Work changed during generation") {
      return runFocusedQuestion(root, workId, { ...options, repairOf: { invocation: prepared.spec.sessionId, refusedBecause: error.message.slice(0, 1000),
        problems: graphCoverageProblems(refusedOutput.graph), graph: refusedOutput.graph } })
    }
    throw error
  }
}

// endregion FOCUSED INVOCATION RUNNER

// Import the merged map once every scope the request names has a graph.
export function mergeScopedExploration(root, workId, { because = "Merged scoped explorations into one map" } = {}) {
  return updateQuestionWork(root, workId, current => {
    const scopes = scopeRequest(current.request)
    const missing = scopes.filter((scope) => !current.scopedGraphs?.[scope.id]).map((scope) => scope.id)
    if (missing.length) throw new Error(`Scopes still unexplored: ${missing.join(", ")}. Run desyium question generate ${workId} --scope <id> --execute for each.`)
    const scoped = scopes.map((scope) => ({ scopeId: scope.id, graph: current.scopedGraphs[scope.id].graph }))
    const merged = mergeScopedGraphs(scoped, { actor: "merge-of-" + scoped.map((entry) => entry.graph.generatedBy.actor).join("+"), invocation: scoped.map((entry) => entry.graph.generatedBy.invocation).join("+") })
    return importQuestionGraph(current, merged, because)
  })
}
