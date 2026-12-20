#!/usr/bin/env node
import { readFileSync, existsSync, realpathSync, lstatSync, readdirSync, writeFileSync, mkdirSync, linkSync, unlinkSync, openSync, closeSync, constants } from "node:fs"
import { resolve, relative, dirname, isAbsolute, basename } from "node:path"
import { pathToFileURL } from "node:url"
import { createHash, randomUUID } from "node:crypto"
import { authorizeQuestionEdit, questionWorkStatus, recordMutationPermit, recordOwnedCodeEffect, revokeMutationPermit } from "../lib/question-workflow.mjs"
import { readQuestionWork, updateQuestionWork } from "../lib/question-workflow-store.mjs"
import { inspectQuestionWorkFilesSync } from "../lib/question-workflow-context.mjs"
import { inspectCommonProductEntry, resolveWorkProductBoundary } from "../lib/product-map-adapter.mjs"
import { packageRoot, catalogueRoot } from "../lib/paths.mjs"
import { readyStations, requiresIntake, selectWorkPlan, withStationKinds } from "../lib/work-plan.mjs"

// =============================================================================
// region PLANNING TREE HAND-OVER
// =============================================================================

// Measured 2026-12-08: in 15 Claude sessions across every project since
// 2026-12-07, no session that changed planning ever named the file that shows
// the planning tree (4,223 assistant text blocks; the only mentions came from
// the Dysium repair session). The instruction "point the user at it" had no
// carrier. This is the carrier: a turn that changed planning records cannot
// end until the reply names DYSIUM-tree.html (DYSIUM.md alone until
// 2026-12-14, when the user asked for the HTML page). It asks once per stop
// (stop_hook_active), never for a focused worker, and never when nothing in
// the planning records changed.
const PLANNING_RECORDS = ["work", "campaign", "question-workflow", "product-map", "intake"]

const turnStartedAt = (transcriptPath) => {
  let lines = []
  try { lines = readFileSync(transcriptPath, "utf8").trim().split("\n") } catch { return null }
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    let entry
    try { entry = JSON.parse(lines[index]) } catch { continue }
    if (entry.type !== "user" || entry.isMeta) continue
    const content = entry.message?.content
    const prompt = typeof content === "string" ? content : Array.isArray(content) && content.some(part => part?.type === "text") && !content.some(part => part?.type === "tool_result") ? content : null
    if (prompt && entry.timestamp) return { at: Date.parse(entry.timestamp), index, lines }
  }
  return null
}

// The final reply: assistant text after the turn's last tool call. A progress
// note mid-turn that happens to say "DYSIUM.md" is not a hand-over.
const replyAfter = (turn) => {
  const texts = []
  for (const line of turn.lines.slice(turn.index + 1)) {
    let entry
    try { entry = JSON.parse(line) } catch { continue }
    const parts = Array.isArray(entry.message?.content) ? entry.message.content : []
    if (parts.some(part => part?.type === "tool_use" || part?.type === "tool_result")) { texts.length = 0; continue }
    if (entry.type === "assistant") texts.push(...parts.filter(part => part?.type === "text").map(part => part.text))
  }
  return texts.join("\n")
}

export const changedPlanningRecords = (root, since) => {
  const changed = []
  const visit = (directory, depth) => {
    let entries = []
    try { entries = readdirSync(directory, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) { if (depth < 2 && !["invocations", "dispatch", "active", "shell-snapshots"].includes(entry.name)) visit(path, depth + 1); continue }
      try { if (lstatSync(path).mtimeMs > since) changed.push(relative(root, path)) } catch {}
    }
  }
  for (const folder of PLANNING_RECORDS) visit(resolve(root, ".desyium", folder), 0)
  return changed
}

export function evaluateTreeHandover(input, root, { worker = false } = {}) {
  if (input.stop_hook_active || worker || !input.transcript_path) return {}
  const turn = turnStartedAt(input.transcript_path)
  if (!turn || !Number.isFinite(turn.at)) return {}
  const changed = changedPlanningRecords(root, turn.at)
  if (!changed.length) return {}
  const reply = typeof input.last_assistant_message === "string" ? input.last_assistant_message : replyAfter(turn)
  // the owner, 2026-12-14: the hand-over is the HTML tree, the page he opens to
  // check that the project is planned and organised as a tree correctly.
  // the owner, 2026-12-19: a reply that only named or linked the page passed here
  // while nothing opened. Links go to the default browser; the hand-over is
  // Chrome started on the page during this turn.
  const named = /DYSIUM-tree\.html/.test(reply)
  let opened = false
  try { opened = Date.parse(JSON.parse(readFileSync(resolve(root, ".desyium/tree-opened.json"), "utf8")).openedAt) > turn.at } catch {}
  if (named && opened) return {}
  const page = resolve(root, "DYSIUM-tree.html")
  return { decision: "block", reason: `This turn changed planning records in ${root} (${changed.slice(0, 4).join(", ")}${changed.length > 4 ? `, and ${changed.length - 4} more` : ""}), and the planning tree has not been ${opened ? "named in the reply" : "opened for the user"}. Before you finish: run ${process.execPath} ${resolve(packageRoot, "bin", "desyium.mjs")} overview tree --open --cwd ${JSON.stringify(root)}, which refreshes it and opens it in Chrome (a link opens the default browser instead, so never hand over only a link; if the command fails, say so), then end your reply with the path ${page} (the tree as a page; ${resolve(root, "DYSIUM.md")} holds the same tree as text), the branch this turn worked on (quote its lines from the "Planning tree" section of DYSIUM.md), and the entries of "Assumptions still open" that sit on that branch. Do not paraphrase the tree from memory; quote the file.` }
}

// endregion PLANNING TREE HAND-OVER

// =============================================================================
// region CLAUDE HOOK ADAPTER
// =============================================================================

function canonicalTarget(path) {
  try { lstatSync(path); return realpathSync(path) }
  catch (error) {
    if (error.code !== "ENOENT") throw error
    // A dangling symlink must be denied rather than followed by a later write.
    try { if (lstatSync(path).isSymbolicLink()) throw new Error("Dangling symlink edit denied") }
    catch (inspection) { if (inspection.code !== "ENOENT") throw inspection }
    const parent = dirname(path)
    if (parent === path) throw error
    return resolve(canonicalTarget(parent), path.split(/[\\/]/).at(-1))
  }
}

const hashFile = path => createHash("sha256").update(readFileSync(path)).digest("hex")

function observedToolEffect(work, packet, permit, target) {
  const source = packet.productContext.fragments.find(row => {
    const locator = row.sourceRef.locator
    return !/^[a-z]+:\/\//i.test(locator) && canonicalTarget(isAbsolute(locator) ? locator : resolve(work.projectRoot, locator)) === target
  })?.sourceRef
  const ref = permit.inputSignatures.find(row => row.kind === "code" && row.id === source?.sourceId)
  if (!ref) throw new Error("The edited file has no frozen code input signature")
  const afterHash = hashFile(target)
  return { id: randomUUID(), packetId: permit.packetId, bindingId: permit.bindingId, targetId: permit.targetId,
    invocationId: permit.invocationId, toolInvocationId: permit.toolInvocationId, file: target,
    permitId: permit.id, beforeHash: permit.beforeHash, afterHash,
    observation: { ref: { ...ref, hash: afterHash }, locator: source.locator, resolvedLocator: target, method: "filesystem-read", readId: randomUUID(),
      observedAt: new Date().toISOString(), fullSourceHash: afterHash, selectedContentHash: afterHash } }
}

// region EXCLUSIVE NATIVE FILE CREATION
const stageDirectory = root => resolve(root, ".desyium/question-workflow/native-staging")
const stageMarker = (root, active, toolId) => resolve(stageDirectory(root), createHash("sha256").update(JSON.stringify([active.sessionId, active.packetId, toolId])).digest("hex") + ".json")
function readNativeStage(root, active, input) {
  const path = stageMarker(root, active, input.tool_use_id)
  if (!existsSync(path)) return null
  const stage = JSON.parse(readFileSync(path, "utf8"))
  if (stage.sessionId !== active.sessionId || stage.packetId !== active.packetId || stage.actor !== active.actor || stage.toolId !== input.tool_use_id || stage.marker !== path || stageDirectory(root) !== dirname(stage.payload) || stage.payload !== path + ".payload") throw new Error("Native staging identity or path conflict")
  return stage
}
function prepareNativeStage(root, active, input, permit) {
  if (input.tool_name !== "Write" || typeof input.tool_input.content !== "string") throw new Error("A declared new file requires a complete native Write input")
  // Setup owns directories. This file-creation operation never recursively
  // creates parents or follows a new parent symlink as a convenience.
  if (!lstatSync(dirname(permit.file)).isDirectory() || realpathSync(dirname(permit.file)) !== dirname(permit.file)) throw new Error("Prepare the exact declared real parent directory before issuing this build stage")
  if (process.platform !== "linux") throw new Error("Exclusive native creation needs the supported Linux directory-descriptor adapter")
  const directory = stageDirectory(root)
  try { mkdirSync(directory, { mode: 0o700 }) } catch (error) { if (error.code !== "EEXIST") throw error }
  if (realpathSync(directory) !== directory || !directory.startsWith(root + "/")) throw new Error("Native staging escapes its project owner")
  const marker = stageMarker(root, active, input.tool_use_id)
  const stage = { marker, payload: marker + ".payload", target: permit.file, permitId: permit.id, sessionId: active.sessionId, packetId: active.packetId, actor: active.actor, toolId: input.tool_use_id, expectedHash: createHash("sha256").update(input.tool_input.content).digest("hex"), status: "issued" }
  writeFileSync(marker, JSON.stringify(stage) + "\n", { flag: "wx", mode: 0o600 })
  return stage
}
function pathEntryExists(path) {
  try { lstatSync(path); return true }
  catch (error) { if (error.code === "ENOENT") return false; throw error }
}
function revokeFailedNativeStage(stage) {
  if (pathEntryExists(stage.payload)) {
    if (!lstatSync(stage.payload).isFile()) throw new Error("Failed native staging payload is not a regular file; inspect it before retry")
    unlinkSync(stage.payload)
  }
  stage.status = "revoked"
  writeFileSync(stage.marker, JSON.stringify(stage) + "\n", { mode: 0o600 })
}

function promoteNativeStage(root, active, stage, input) {
  if (stage.status !== "issued" || input.tool_name !== "Write" || ![stage.target, stage.payload].includes(resolve(input.tool_input.file_path))) throw new Error("Native tool result differs from its issued staging input")
  const payload = lstatSync(stage.payload)
  if (!payload.isFile() || payload.isSymbolicLink() || realpathSync(stage.payload) !== stage.payload || hashFile(stage.payload) !== stage.expectedHash) throw new Error("Native payload differs from the exact authorized complete Write input")
  const work = readQuestionWork(root, active.workId), packet = work.packets[active.packetId]
  const permit = Object.values(work.mutationPermits ?? {}).find(row => row.status === "issued" && row.permit.id === stage.permitId && row.permit.packetId === active.packetId && row.permit.invocationId === active.sessionId && row.permit.toolInvocationId === stage.toolId && row.permit.file === stage.target)
  if (!permit) throw new Error("Native creation requires its exact still-issued permit before touching the target")
  resolveWorkProductBoundary(root, work, { packet, boundary: "edit" })
  const parent = dirname(stage.target)
  // Open and pin the authorized existing directory; a substituted symlink
  // cannot redirect the final no-clobber link to an unrelated directory.
  const descriptor = openSync(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const handle = "/proc/self/fd/" + descriptor
    if (realpathSync(handle) !== parent) throw new Error("Declared parent changed before atomic creation")
    linkSync(stage.payload, handle + "/" + basename(stage.target))
    unlinkSync(stage.payload)
    stage.status = "promoted"; writeFileSync(stage.marker, JSON.stringify(stage) + "\n", { mode: 0o600 })
    if (realpathSync(handle) !== parent || canonicalTarget(stage.target) !== stage.target || hashFile(stage.target) !== stage.expectedHash) throw new Error("Created file or parent changed before source-effect observation")
  } finally { closeSync(descriptor) }
}
// endregion EXCLUSIVE NATIVE FILE CREATION

// Claude delivers a background task's completion, and some harness reminders,
// through UserPromptSubmit as if the user had typed them. Routed as requests,
// three task notifications in a row (a portfolio project, 2026-12-08) produced
// a seo-foundation work plan verdict for a message nobody sent. A prompt made
// only of these blocks is the harness talking; any text the user typed beside
// them is still a request and is still routed.
const NOTIFICATION_BLOCK = /<(task-notification|system-reminder|local-command-stdout|local-command-stderr|local-command-caveat)>[\s\S]*?<\/\1>/g
export const isSystemNotification = (prompt) => typeof prompt === "string" && prompt.trim() !== ""
  && prompt.replace(NOTIFICATION_BLOCK, "") !== prompt && !prompt.replace(NOTIFICATION_BLOCK, "").trim()

// region SHELL WRITE CHECK
// A build worker has Bash so it can run its checks red then green, and the
// edit guard answers only the native tools, so a shell command could change
// an allowed file with no permit and no recorded effect. a portfolio project
// build-brand-contract did exactly that with a python script. A command line
// cannot be judged for writes before it runs, so the files the packet may
// change are hashed before the command and again after it; a difference is
// sent back to the worker as a block, naming the file, before the answer is
// written. Only the bound session is checked; an orchestrator's shell is not
// this guard's business. Files outside allowedFiles are not compared, which
// is the limitation the install reports.
const shellSnapshot = (root, input) => resolve(root, ".desyium/question-workflow/shell-snapshots", createHash("sha256").update(JSON.stringify([input.session_id, input.tool_use_id ?? null])).digest("hex") + ".json")
function guardedFiles(root, bound) {
  let work
  try { work = readQuestionWork(root, bound.workId) } catch { return [] }
  const question = work.packets?.[bound.packetId]?.question
  const reviewed = question?.reviewOf ? work.graph?.questions?.find(row => row.id === question.reviewOf) : null
  return [...new Set([...(question?.allowedFiles ?? []), ...(reviewed?.allowedFiles ?? [])])]
}
const fileState = (root, file) => {
  const path = isAbsolute(file) ? file : resolve(root, file)
  try { return hashFile(path) } catch (error) { return error.code === "ENOENT" ? null : `unreadable:${error.code}` }
}
function checkShellWrite(input, root, bound) {
  if (!bound) return {}
  const path = shellSnapshot(root, input)
  if (input.hook_event_name === "PreToolUse") {
    const files = guardedFiles(root, bound)
    if (!files.length) return {}
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify({ sessionId: input.session_id, toolId: input.tool_use_id ?? null, files: Object.fromEntries(files.map(file => [file, fileState(root, file)])) }) + "\n", { mode: 0o600 })
    return {}
  }
  let snapshot = null
  try { snapshot = JSON.parse(readFileSync(path, "utf8")) } catch { return {} }
  try { unlinkSync(path) } catch {}
  const changed = Object.entries(snapshot.files ?? {}).filter(([file, before]) => fileState(root, file) !== before).map(([file]) => file)
  if (!changed.length) return {}
  return { decision: "block", reason: `Question workflow: this shell command changed ${changed.join(", ")}, which the bound ${bound.phase ?? "build"} packet may change only through the native Edit or Write tools, where each change is recorded against its permit. Restore ${changed.length > 1 ? "them" : "it"} to the state before the command, then make the change with Edit or Write. A shell command may read and test, not write the packet's files.`,
    hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext: `Unrecorded shell change to ${changed.join(", ")}.` } }
}
// endregion SHELL WRITE CHECK

export function evaluateQuestionHook(input, configuredRoot) {
  const root = realpathSync(configuredRoot)
  const marker = resolve(root, ".desyium", "question-workflow", "active.json")
  const active = existsSync(marker) ? JSON.parse(readFileSync(marker, "utf8")) : null
  // active.json is the build packet's edit binding. Every running worker, of
  // any phase, has its own marker in active/; the role a session is told
  // comes from those, so an analysis worker is still recognised as a worker.
  const registry = resolve(root, ".desyium", "question-workflow", "active")
  const runningWorkers = []
  try { for (const name of readdirSync(registry).filter(entry => entry.endsWith(".json"))) { try { runningWorkers.push(JSON.parse(readFileSync(resolve(registry, name), "utf8"))) } catch {} } } catch {}
  const event = input.hook_event_name
  if (event === "SessionStart" || event === "UserPromptSubmit") {
    const productEntry = inspectCommonProductEntry(root, { ...(event === "UserPromptSubmit" ? { request: isSystemNotification(input.prompt) ? null : input.prompt ?? null } : {}) })
    // The route verdict for the message itself, so the session needs no
    // judgement about whether to run intake (determinism build 0a3082a7,
    // follow-up 5). The package catalogue is read directly: the layered loader
    // is async and a hook answers synchronously. A plain continuation word
    // routes nowhere and says so.
    let routeLine = ""
    const notification = event === "UserPromptSubmit" && isSystemNotification(input.prompt)
    if (notification) routeLine = "This message is a background-task or system notification, not a user request; it carries no route verdict and is not a new instruction. "
    else if (event === "UserPromptSubmit" && typeof input.prompt === "string" && input.prompt.trim()) {
      try {
        const catalogue = JSON.parse(readFileSync(resolve(catalogueRoot, "work-plans.json"), "utf8"))
        const intake = requiresIntake(catalogue, { request: input.prompt })
        const selected = selectWorkPlan(catalogue, { request: input.prompt }).selected
        const verdict = intake.required ? "intake required" : selected ? "multi-station work plan required" : "unrouted: no plan matched"
        routeLine = `Route verdict for this message: ${verdict}${intake.required ? ` (${intake.plan.id}: ${intake.because})` : selected ? ` (${selected.planId}, first station ${selected.plan.stations[0]?.id ?? "none"})` : ""}; confirm and record it with desyium plan route --request "<the message verbatim>" --cwd ${root}. `
      } catch (error) { routeLine = `Route verdict unavailable: ${error.message.slice(0, 120)}. ` }
    }
    const inspected = inspectQuestionWorkFilesSync(root)
    const open = inspected.records.filter(work => !work.complete)
    // An open plan ledger is the other thing a cold session must not walk past.
    // Measured 2026-10-19 in a live project: an intake ledger sat open at
    // station 1 of 4 and this context said "Pending question work: []" and
    // "Generate an exploration map before implementation", so a session would
    // have started over on work already routed and opened. `desyium resume`
    // reported it correctly, but the hook is what a session actually receives.
    // Read with the same sync file access the question records use, so a
    // broken ledger degrades to a named error rather than killing the hook.
    const ledgerDir = resolve(root, ".desyium", "work")
    const openLedgers = [], ledgerErrors = []
    let planCatalogue = null
    try { planCatalogue = JSON.parse(readFileSync(resolve(catalogueRoot, "work-plans.json"), "utf8")) } catch {}
    if (existsSync(ledgerDir)) {
      for (const file of readdirSync(ledgerDir).filter(name => name.endsWith(".json")).sort()) {
        try {
          const ledger = withStationKinds(JSON.parse(readFileSync(resolve(ledgerDir, file), "utf8")), planCatalogue)
          const stations = ledger.stations ?? []
          const done = stations.filter(row => row.status === "complete").length
          if (!stations.length || done === stations.length) continue
          // The station to continue at is the first one nobody has decided. A
          // gate decided provisionally is owed to the user, not to this session.
          const next = stations.find(row => row.status === "pending") ?? stations.find(row => row.status !== "complete")
          openLedgers.push({ id: ledger.id, planId: ledger.planId, complete: done, total: stations.length,
            provisional: stations.filter(row => row.status === "provisional").map(row => row.id),
            station: next?.id ?? null, gate: next?.gate ?? null, decides: next?.responsibility ?? null,
            // Every station that may be worked now. A check does not hold the
            // stations after it, so more than one is usually open at once.
            ready: readyStations(ledger).map(row => `${row.id} (${row.kind ?? "station"})`),
            boundQuestionWork: stations.find(row => row.questionWork)?.questionWork?.id ?? null,
            position: `${process.execPath} ${resolve(packageRoot, "bin", "desyium.mjs")} plan position ${ledger.id} --cwd ${JSON.stringify(root)}` })
        } catch (error) { ledgerErrors.push({ file, errors: [error.message] }) }
      }
    }
    // The next action leads, and the ready list is a count plus the first
    // few ids. A cold session on a merged map was handed thirty ready
    // question ids and no action; the one thing it must do first (dispatch
    // the map review) was the first element of a list it had to parse.
    const pendingContext = open.map(work => ({ id: work.id, revision: work.revision ?? 0, path: work.path,
      // The printed command carries the owner root the hook itself was
      // installed with. Review 4c009599 measured the gap: every packet path
      // names the owner tree, and the command run from the recovery bin
      // without the variable refused with "an absolute path must be a listed
      // owner file", so a session following the hook's own routing failed.
      // Dispatch starts every ready question that conflicts with nothing
      // running, each as a background worker, and returns; `next --execute`
      // ran one worker in the foreground and the session waited on it.
      next: { type: work.action.type, questionId: work.action.questionId ?? null, phase: work.action.phase ?? null, exploreScope: work.action.exploreScope ?? null, reason: work.action.reason, command: `${process.env.DESYIUM_OWNER_ROOT ? `DESYIUM_OWNER_ROOT=${JSON.stringify(process.env.DESYIUM_OWNER_ROOT)} ` : ""}DESYIUM_ORCHESTRATOR_SESSION=${input.session_id} ${process.execPath} ${resolve(packageRoot, "bin", "desyium.mjs")} ${work.action.type === "question" ? "question dispatch" : "question next"} ${work.id} --cwd ${JSON.stringify(root)} --execute` },
      ready: work.nextQuestions.length, readySample: work.nextQuestions.slice(0, 5), rejected: work.rejected ?? [],
      discovered: work.discoveredQuestions.length, deferred: work.deferred.length, unresolved: work.unresolved?.length ?? 0 }))
    // Standing rules the user set for this project. "Do not rerun the desktop
    // UI test" lived only in conversation memory, so a release script that ran
    // the full suite broke it on 2026-12-08 (DYI-9674d7a4fb41). The project's
    // own principle routes (.desyium/principles.json, routed to the stations
    // that obey them) are that record; every session is handed their
    // invariants here, because a build or release step outside any station is
    // still bound by them.
    let standingRules = `Standing project rules: none recorded. When the user states a rule for every future session here (for example a test that must not run), record it with desyium principles promote <id> --station <id> --artifact <id> --section "..." --invariant "..." --rejection "..." --prompt "..." --scope project --cwd ${JSON.stringify(root)}, never only in conversation. `
    try {
      const projectRoutes = JSON.parse(readFileSync(resolve(root, ".desyium", "principles.json"), "utf8")).routes ?? []
      if (projectRoutes.length) standingRules = `Standing project rules (${resolve(root, ".desyium", "principles.json")}), binding on every build, test and release step, inside a station or not: ${projectRoutes.map(route => `${route.id}: ${(route.invariants ?? []).map(entry => typeof entry === "string" ? entry : entry.text).join(" ")}`).join(" | ").slice(0, 2000)}. Record a new one with desyium principles promote <id> ... --scope project, never only in conversation. `
    } catch {}
    const mine = runningWorkers.find(row => row.sessionId === input.session_id) ?? (active?.sessionId === input.session_id ? active : null)
    const status = mine ? questionWorkStatus(readQuestionWork(root, mine.workId)) : null
    const worker = Boolean(mine) || process.env.DESYIUM_FOCUSED_WORKER_SESSION === input.session_id
    const role = worker ? "This is a focused worker. Answer only the issued packet; do not orchestrate other questions."
      : `This session (${input.session_id}) is the orchestrator: route, issue packets, record fresh-worker results and show user gates. It does not answer a question itself. The refusal that stops this session answering its own question is inert unless DESYIUM_ORCHESTRATOR_SESSION is set, and a hook cannot set a variable in your shell, so every dispatch command above already carries it. Use those commands rather than a bare one, or export DESYIUM_ORCHESTRATOR_SESSION=${input.session_id} first. Dispatch with the command named in this work's next action and with no other build of this CLI: it is ${resolve(packageRoot, "bin", "desyium.mjs")}, the tree that installed this hook. The global desyium link is owned by whoever moved it last and two checkouts of this CLI disagree about whether an import keeps accepted answers, so a plain 'desyium question import' has silently thrown away paid-for worker answers.`
    return { hookSpecificOutput: { hookEventName: event, additionalContext: `${routeLine}${standingRules}Product entry: ${JSON.stringify(productEntry && { route: productEntry.route, memoryPath: productEntry.memoryPath, mapRevision: productEntry.mapRevision, realizationRevision: productEntry.realizationRevision, blockers: productEntry.blockers, next: productEntry.next })}. ` +
      `${inspected.records.length ? `Question workflow is enabled for ${root}.` : `Dysium routes work in ${root}.`} The planning tree for this project, what it is meant to do from purpose down to each requirement with every assumption still open, is ${resolve(root, "DYSIUM-tree.html")}, the Dysium workspace's Project map for this project (as text in ${resolve(root, "DYSIUM.md")}). The tree and DYSIUM.md are projections of the published product map (desyium product entry names it and the next action); pages are product-map nodes, each the one home of its information, where it is entered and where it is used, and desyium page-map check reads them. The cross-project view of the same records is the Dysium workspace (desyium product workspace). Planning first means deciding the open assumptions on a branch before building it; whenever this session changes planning, open the tree for the user with desyium overview tree --open --cwd ${JSON.stringify(root)} (it starts Chrome; a link alone does not), and end the reply with ${resolve(root, "DYSIUM-tree.html")}, the branch worked on, and its open assumptions. ${role} Orchestrate in parallel: plan every station and leg first, then work every ready station and start every question dispatch at once (desyium plan ready --cwd ${JSON.stringify(root)} lists them all). Checks run in the background beside the work and never hold it; what a check finds that planning should have decided is recorded with desyium plan miss and decided back in planning, not inside the check. Open work plan ledgers, which are routed work already underway and must not be restarted: ${JSON.stringify(openLedgers)}${ledgerErrors.length ? `. Unreadable ledgers: ${JSON.stringify(ledgerErrors)}` : ""}. Read the routed project memory. Honor the current scope; a shared-system repair does not authorize application work. Pending question work: ${JSON.stringify(pendingContext)}. Current request: ${JSON.stringify((active ? open.find(work => work.id === active.workId) : open[0])?.request ?? null)}. Invalid records: ${JSON.stringify(inspected.errors)}. Do not infer readiness from artifacts while this work remains. ${open.length || openLedgers.length ? "Work is already routed and open: continue it at the ready stations and questions named above rather than generating anything new." : inspected.records.length ? "Generate an exploration map before implementation." : "Route each request with desyium plan route before building."} Native edits need a current build packet bound to this Claude session (${input.session_id}). ${JSON.stringify(status ?? { stage: "no-bound-work" })}. A shell command that changes the packet's allowed files is caught after it runs and sent back; do not use the shell to write them. A continuation instruction is not user acceptance.` } }
  }
  if (event === "Stop") {
    const worker = runningWorkers.some(row => row.sessionId === input.session_id) || active?.sessionId === input.session_id || process.env.DESYIUM_FOCUSED_WORKER_SESSION === input.session_id
    return evaluateTreeHandover(input, root, { worker })
  }
  if (!["PreToolUse", "PostToolUse", "PostToolUseFailure"].includes(event)) return {}
  // The binding is this session's own marker in active/. Two builds running
  // at once both wrote the single active.json, so the second overwrote the
  // first's binding and the first to finish unlinked it, and the other build
  // was refused every edit (a portfolio project, 3771e987 after 0c84ac92).
  // active.json is still honoured for a binding made by hand with
  // `desyium question bind`, which writes no marker.
  const bound = runningWorkers.find(row => row.sessionId === input.session_id) ?? (active?.sessionId === input.session_id ? active : null)
  if (input.tool_name === "Bash") return checkShellWrite(input, root, bound)
  if (!["Edit", "Write", "MultiEdit"].includes(input.tool_name)) return {}
  try {
    if (!bound) throw new Error("No build packet bound to this Claude session")
    // Every phase now writes the in-flight marker so the CLI can refuse a
    // mid-flight import, but only a build packet authorises an edit. Without
    // this an analysis or review worker would inherit the edit permission
    // from a marker that exists for a different reason.
    if (bound.authorizesEdits === false) throw new Error(`The bound packet is a ${bound.phase ?? "non-build"} invocation, which never edits files`)
    if (realpathSync(bound.projectRoot) !== root) throw new Error("Bound project root mismatch")
    const inputPath = input.tool_input?.file_path
    if (typeof inputPath !== "string") throw new Error("Native edit tool must name file_path")
    const staged = event === "PreToolUse" ? null : readNativeStage(root, bound, input)
    const target = staged?.target ?? canonicalTarget(isAbsolute(inputPath) ? inputPath : resolve(input.cwd ?? root, inputPath))
    let preparedStage = null
    const inside = relative(root, target).replaceAll("\\", "/")
    // A file outside the bound project is admitted only when the packet names it
    // by its absolute owner path; the ledger validator admits no other absolute
    // path, so the exact comparison below is the whole check. The canonical
    // target is compared, so an owner reached through a symlink is denied.
    const file = isAbsolute(inside) || inside === ".." || inside.startsWith("../") ? target : inside
    if (event === "PreToolUse") {
      updateQuestionWork(root, bound.workId, work => {
        const packet = work.packets[bound.packetId]
        const product = resolveWorkProductBoundary(root, work, { packet, boundary: "edit" })
        const authorized = authorizeQuestionEdit(work, { packetId: bound.packetId, actor: bound.actor, invocationId: input.session_id,
          toolInvocationId: input.tool_use_id, file, ...product })
        if (authorized.permit && product.productGuard.observations.some(row => row.ref.kind === "code" && resolve(row.resolvedLocator) === authorized.permit.file && row.method === "filesystem-absence")) preparedStage = prepareNativeStage(root, bound, input, authorized.permit)
        return authorized.permit ? recordMutationPermit(work, authorized.permit) : work
      })
    } else {
      if (staged && event === "PostToolUse") promoteNativeStage(root, bound, staged, input)
      updateQuestionWork(root, bound.workId, work => {
        const packet = work.packets[bound.packetId]
        if (!packet?.productBinding) return work
        const matches = Object.values(work.mutationPermits ?? {}).filter(record => record.status === "issued"
          && record.permit.packetId === bound.packetId && record.permit.invocationId === input.session_id
          && record.permit.toolInvocationId === input.tool_use_id && record.permit.file === target)
        if (matches.length !== 1) throw new Error("Tool result needs its exact issued mutation permit")
        const permit = matches[0].permit
        if (event === "PostToolUseFailure") {
          if (staged && !pathEntryExists(target)) {
            revokeFailedNativeStage(staged)
            return revokeMutationPermit(work, permit.id, { because: "Native Write failed before exclusive creation; private staged payload was removed and the target stayed absent" })
          }
          if (existsSync(target) && hashFile(target) === permit.beforeHash) return revokeMutationPermit(work, permit.id, { because: "Observed failed native tool left file bytes unchanged" })
          throw new Error("Failed tool left an unrecorded partial edit; inspect it before retry")
        }
        const next = recordOwnedCodeEffect(work, bound.packetId, observedToolEffect(work, packet, permit, target))
        resolveWorkProductBoundary(root, next, { packet, boundary: "answer" })
        return next
      })
      if (staged && event === "PostToolUse") { staged.status = "observed"; writeFileSync(staged.marker, JSON.stringify(staged) + "\n", { mode: 0o600 }) }
      return { hookSpecificOutput: { hookEventName: event, additionalContext: "Native tool outcome recorded for original allowed file " + target + " against its product binding and observed file bytes. Report the original allowed file, not the private staging payload." } }
    }
    // Omit 'allow': ordinary Claude permission checks remain in force.
    return { hookSpecificOutput: { hookEventName: "PreToolUse", ...(preparedStage ? { updatedInput: { ...input.tool_input, file_path: preparedStage.payload } } : {}), additionalContext: `Edit is within the bound build packet. Preserve constraints still apply to ${file}.` } }
  } catch (error) {
    if (event !== "PreToolUse") return { decision: "block", reason: `Question workflow partial effect: ${error.message}`,
      hookSpecificOutput: { hookEventName: event, additionalContext: "Inspect the pending permit and actual file before retry or answer acceptance." } }
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `Question workflow: ${error.message}` } }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const rootIndex = process.argv.indexOf("--root")
    if (rootIndex < 0 || !process.argv[rootIndex + 1]) throw new Error("Hook requires --root")
    const input = JSON.parse(readFileSync(0, "utf8"))
    console.log(JSON.stringify(evaluateQuestionHook(input, process.argv[rootIndex + 1])))
  } catch (error) {
    // Exit 2 is the documented blocking failure path for PreToolUse.
    console.error(`Question workflow hook failed: ${error.message}`)
    process.exitCode = 2
  }
}

// endregion CLAUDE HOOK ADAPTER
