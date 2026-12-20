import { resolvePlanName } from "./plan-names.mjs"
import { readFileSync, existsSync, writeFileSync } from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "./args.mjs"
import { createQuestionWork, explorationPacket, importQuestionGraph, issueQuestionPacket, recordQuestionAnswer, questionWorkStatus, renderFunctionalMap, scopeRequest, validateQuestionGraph } from "./question-workflow.mjs"
import { readQuestionWork, updateQuestionWork, writeAtomicJson, questionProductBoundary } from "./question-workflow-store.mjs"
import { runFocusedQuestion, mergeScopedExploration, readRunningWorkers, MAX_CONCURRENT_WORKERS, assertWorkerLogin } from "./question-workflow-runner.mjs"
import { nextQuestionAction, dispatchPlan } from "./question-workflow-next.mjs"
import { spawn } from "node:child_process"
import { mkdirSync, openSync } from "node:fs"
import { attachQuestionWork } from "./question-workflow-bridge.mjs"
import { auditProjectWorkflow } from "./workflow-recovery-audit.mjs"
import { validateOutcomeContract, collectOutcomeProof, outcomeSourceFingerprint, assertCurrentOutcomeProof } from "./outcome-proof.mjs"

// =============================================================================
// region QUESTION CLI
// =============================================================================

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")

// The workers running for one question work, and the room left under the
// account cap once every worker in the project is counted.
function runningFor(root, workId) {
  const markers = readRunningWorkers(resolve(root, ".desyium", "question-workflow", "active"))
  const cap = Number(process.env.DESYIUM_MAX_WORKERS) || MAX_CONCURRENT_WORKERS
  const others = markers.filter(marker => marker.workId !== workId).length
  return { running: markers.filter(marker => marker.workId === workId).map(marker => ({ id: marker.questionId ?? "map-review", phase: marker.phase ?? "map-review" })),
    cap: Math.max(0, cap - others) }
}
const readJsonFile = path => JSON.parse(readFileSync(resolve(path), "utf8"))

// The product-context budget a mapped question is compiled at. Without one,
// run and dispatch compiled every packet at the 32000-token default, and a
// node citing a 218 KB memory file could not be dispatched at all. A bare
// number is the token limit; anything else is a budget file, the same JSON
// that product context --budget reads.
export function questionContextBudget(options) {
  const value = options.budget
  if (value === undefined || value === null || value === false) return null
  if (typeof value !== "string" || !value) throw new Error("--budget needs a token limit or a budget file")
  if (/^\d+$/.test(value)) {
    const limitTokens = Number(value)
    if (!Number.isSafeInteger(limitTokens) || limitTokens <= 0) throw new Error(`--budget ${value} is not a positive token limit`)
    return { limitTokens }
  }
  if (!existsSync(resolve(value))) throw new Error(`--budget ${value} is neither a token limit nor a budget file`)
  return readJsonFile(value)
}
const required = (options, key) => { if (typeof options[key] !== "string" || !options[key]) throw new Error(`--${key} is required`); return options[key] }

export const questionHelp = `Desyium question workflow (candidate)
  desyium question init <work> --request-file <text> --cwd <project> [--target-url <url>]
  desyium question explore <work> --cwd <project>
  desyium question import <work> --file <graph.json> --cwd <project> [--because <reason>] [--keep <question-id,...>] [--scope <system> [--actor <id>]]
  desyium question ask <work> <question-id|map-review> --cwd <project>
  desyium question answer <work> <question-id|map-review> --file <answer.json> --cwd <project>
  desyium question status <work> --cwd <project>
  desyium question next <work> --cwd <project> [--execute] [--budget <tokens|budget.json>]
  desyium question ready <work> --cwd <project>
  desyium question dispatch <work> --cwd <project> [--max <n>] [--binary <claude>] [--budget <tokens|budget.json>] [--execute]
  desyium question show <work> --cwd <project>
  desyium question map <work> --cwd <project> [--write <path>]
  desyium question audit --cwd <project>
  desyium question proof-register <outcome-id> --file <contract.json> --cwd <project>
  desyium question proof-collect <outcome-id> --cwd <project> [--execute]
  desyium question proof-check <outcome-id> --cwd <project>
  desyium question attach <work> --ledger <station-ledger-id> --station <station-id> --cwd <project> [--because <why the map revision changed the binding>]
  desyium question bind <work> --packet <id> --actor <id> --session <claude-session-id> --cwd <project>
  desyium question hooks-config --cwd <project>
  desyium question hooks-install --cwd <project> [--replace-from <previous-package-root> [--replace-owner-root <previous DESYIUM_OWNER_ROOT>|none]]
  desyium question hooks-remove --cwd <project>
  desyium question generate <work> --cwd <project> [--binary <claude>] [--execute] [--because <reason>] [--scope <system>]
  desyium question scopes <work> --cwd <project>
  desyium question merge <work> --cwd <project> [--because <reason>]
  desyium question run <work> <question-id|map-review> --cwd <project> [--binary <claude>] [--budget <tokens|budget.json>] [--execute]

Import revisions clear all answers/packets and archive the answers they drop in events.
--budget sets the token limit a mapped question's product context is compiled at (default 32000).
Hooks are project-scoped, opt-in, and guard native Edit/Write/MultiEdit only.
They do not authenticate actor labels, audit shell writes, or prove evidence truth.`

// routingOnly installs the two hooks that tell a cold session where the
// project stands (SessionStart, UserPromptSubmit) without the native edit
// guard. The guard denies any edit that has no bound build packet, which is
// right in a project running the question workflow and would stop all work in
// one that is not, so every project gets routing and only question-work
// projects get the guard. That is what lets every project carry the same setup.
// Hook events added after projects were first installed. Stop arrived
// 2026-12-08 with the planning-tree hand-over.
const EVENTS_ADDED_LATER = new Set(["Stop"])

export function buildQuestionHookConfig(root, { packageDirectory = packageRoot, ownerRoot = process.env.DESYIUM_OWNER_ROOT, routingOnly = false } = {}) {
  if (process.platform === "win32") throw new Error("Hook installation currently targets WSL/POSIX Claude. Run this command inside WSL; Windows hook quoting is not implemented.")
  const hookPath = resolve(packageDirectory, "hooks", "question-workflow.mjs")
  // Quote using POSIX shell quoting. Paths never become executable fragments.
  const quote = text => `'${text.replaceAll("'", "'\\''")}'`
  // The hook resolves owner paths against DESYIUM_OWNER_ROOT when a sibling
  // checkout holds the launcher. A new Claude session does not inherit the
  // environment of whoever ran the install, so without capturing it here the
  // cold-start hook died on the live project with "an absolute path must be a
  // listed owner file" and every session got no routing at all. Measured
  // 2026-10-19 immediately after installing. The install captures the value as
  // an env assignment in the command, so the hook is self-contained: the
  // routing a session receives cannot depend on how the session was launched.
  const prefix = ownerRoot ?`DESYIUM_OWNER_ROOT=${quote(resolve(ownerRoot))} ` : ""
  const command = `${prefix}${quote(process.execPath)} ${quote(hookPath)} --root ${quote(resolve(root))}`
  // Stop hands the user the planning tree after a turn that changed planning
  // (hooks/question-workflow.mjs, evaluateTreeHandover); it rides with the
  // routing hooks because every Dysium project plans, guarded or not.
  const routing = { SessionStart: [{ hooks: [{ type: "command", command }] }], UserPromptSubmit: [{ hooks: [{ type: "command", command }] }], Stop: [{ hooks: [{ type: "command", command }] }] }
  if (routingOnly) return { hooks: routing }
  // Bash rides with the native edit tools so a build worker's shell command
  // is compared against the packet's allowed files before and after it runs
  // (hooks/question-workflow.mjs, SHELL WRITE CHECK). The edit guard itself
  // still answers only Edit, Write and MultiEdit.
  const guarded = "Edit|Write|MultiEdit|Bash"
  return { hooks: {
    ...routing,
    PreToolUse: [{ matcher: guarded, hooks: [{ type: "command", command }] }],
    PostToolUse: [{ matcher: guarded, hooks: [{ type: "command", command }] }],
    PostToolUseFailure: [{ matcher: guarded, hooks: [{ type: "command", command }] }]
  } }
}

export function questionHooksInstalled(root) {
  const settingsPath = resolve(root, ".claude", "settings.local.json")
  if (!existsSync(settingsPath)) return false
  try { return JSON.stringify(readJsonFile(settingsPath)).includes(resolve(packageRoot, "hooks", "question-workflow.mjs")) } catch { return false }
}

export function requireOrchestratorExportWhenHooked(root) {
  if (questionHooksInstalled(root) && !process.env.DESYIUM_ORCHESTRATOR_SESSION) {
    throw new Error(`This project carries the question-workflow hooks, so a supplied answer needs DESYIUM_ORCHESTRATOR_SESSION exported (the SessionStart hook names the value) or the fresh-worker route: desyium question run <work> <question-id> --cwd ${root} --execute`)
  }
}

// replaceOwnerRoot names the DESYIUM_OWNER_ROOT the previous hooks were
// installed with, when it differs from this install's. Moving every project
// from a candidate tree that needed a separate owner root to a launcher that is
// its own owner changes both values at once, and an exact match on the old
// command could not be expressed before. "" means the previous hooks had none
// (the CLI spells it `--replace-owner-root none`).
export function installQuestionHooks(root, { replaceFrom, replaceOwnerRoot } = {}) {
  const settingsPath = resolve(root, ".claude", "settings.local.json")
  const original = existsSync(settingsPath) ? readFileSync(settingsPath) : null
  const settings = original ? JSON.parse(original) : {}
  const addition = buildQuestionHookConfig(root)
  const previous = replaceFrom ? buildQuestionHookConfig(root, { packageDirectory: replaceFrom,
    ...(replaceOwnerRoot === undefined ? {} : { ownerRoot: replaceOwnerRoot || undefined }) }) : null
  if (previous && resolve(replaceFrom) === packageRoot) throw new Error("Previous hook package must differ from this package")
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
  let replaced = 0, changed = false
  settings.hooks ??= {}
  for (const [event, [rule]] of Object.entries(addition.hooks)) {
    const current = settings.hooks[event] ?? []
    if (!Array.isArray(current)) throw new Error("Existing " + event + " hook configuration is invalid")
    const old = previous?.hooks[event][0]
    // A rule is the previous install's when it runs the previous command,
    // whatever tools it matched; and a rule that runs this exact command with
    // a different matcher is an older install of this package. Kept beside
    // the current rule it would run the guard twice for one tool call.
    const isOld = existing => !same(existing, rule) && ((old && sameHookCommand(existing, old)) || sameHookCommand(existing, rule))
    const oldCount = current.filter(isOld).length
    const alreadyCurrent = current.some(existing => same(existing, rule))
    // An event this package added after the previous install has nothing to
    // replace; it is added. Every other event must match the previous rule.
    if (previous && !oldCount && !alreadyCurrent && !EVENTS_ADDED_LATER.has(event)) throw new Error("No exact previous " + event + " hook found; check the package and DESYIUM_OWNER_ROOT")
    if (oldCount) {
      let haveCurrent = alreadyCurrent
      settings.hooks[event] = current.flatMap(existing => {
        if (!isOld(existing)) return [existing]
        if (haveCurrent) return []
        haveCurrent = true
        return [rule]
      })
      replaced += oldCount
    } else settings.hooks[event] = alreadyCurrent ? current : [...current, rule]
    changed ||= Boolean(oldCount || !alreadyCurrent)
  }
  const result = { settingsPath, backup: null, replaced, restartRequired: changed,
    limitation: "Native Edit/Write/MultiEdit guard. A build worker's Bash command is checked after it runs against the packet's allowed files only; other files, other tools and manual ledger edits are not a security boundary." }
  if (!changed) return result
  if (previous && readRunningWorkers(resolve(root, ".desyium/question-workflow/active")).length) throw new Error("Wait for active focused invocations before upgrading Claude hooks")
  if (original ? !existsSync(settingsPath) || !readFileSync(settingsPath).equals(original) : existsSync(settingsPath)) throw new Error("Claude settings changed during installation; retry from current settings")
  if (original) {
    result.backup = settingsPath + ".question-workflow-backup-" + Date.now() + ".json"
    writeFileSync(result.backup, original, { flag: "wx", mode: 0o600 })
  }
  writeAtomicJson(settingsPath, settings)
  return result
}

// Every hook rule this package family ever installed runs some checkout's
// hooks/question-workflow.mjs. A rule naming any checkout other than this one
// is stale, whatever owner root it was installed with, so it is matched by the
// script path rather than by rebuilding the exact old command (which needed the
// old owner root spelled exactly, and failed when it was not).
export const HOOK_SCRIPT = "hooks/question-workflow.mjs"
const sameHookCommand = (left, right) => JSON.stringify(left?.hooks) === JSON.stringify(right?.hooks)
export function staleHookRules(settings) {
  const mine = resolve(packageRoot, "hooks", "question-workflow.mjs")
  const stale = []
  for (const [event, rules] of Object.entries(settings?.hooks ?? {})) for (const rule of Array.isArray(rules) ? rules : []) {
    const text = JSON.stringify(rule)
    if (text.includes(HOOK_SCRIPT) && !text.includes(mine)) stale.push({ event, rule })
  }
  return stale
}

// Brings one project's hooks to this package: stale rules out, current rules
// in, the edit guard only where the project has question work.
export function alignProjectHooks(root, { apply = false } = {}) {
  const settingsPath = resolve(root, ".claude", "settings.local.json")
  const original = existsSync(settingsPath) ? readFileSync(settingsPath) : null
  const settings = original ? JSON.parse(original) : {}
  const hasQuestionWork = existsSync(resolve(root, ".desyium", "question-workflow"))
  const wanted = buildQuestionHookConfig(root, { routingOnly: !hasQuestionWork })
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right)
  // A rule running this checkout's exact command under an older matcher is
  // stale too: the current rule is added beside it otherwise, and both run.
  const superseded = Object.entries(wanted.hooks).flatMap(([event, [rule]]) => (Array.isArray(settings?.hooks?.[event]) ? settings.hooks[event] : [])
    .filter((existing) => sameHookCommand(existing, rule) && !same(existing, rule)).map((existing) => ({ event, rule: existing })))
  const stale = [...staleHookRules(settings), ...superseded]
  const next = structuredClone(settings)
  next.hooks ??= {}
  for (const { event, rule } of stale) next.hooks[event] = next.hooks[event].filter((existing) => !same(existing, rule))
  const added = []
  for (const [event, [rule]] of Object.entries(wanted.hooks)) {
    const current = next.hooks[event] ?? []
    if (!current.some((existing) => same(existing, rule))) { next.hooks[event] = [...current, rule]; added.push(event) }
  }
  for (const [event, rules] of Object.entries(next.hooks)) if (Array.isArray(rules) && !rules.length) delete next.hooks[event]
  const result = { root, settingsPath, mode: hasQuestionWork ? "routing and edit guard" : "routing only", removedStale: stale.length, added, changed: stale.length > 0 || added.length > 0, backup: null }
  if (!apply || !result.changed) return result
  if (readRunningWorkers(resolve(root, ".desyium/question-workflow/active")).length) throw new Error(`Wait for active focused invocations in ${root} before changing its hooks`)
  mkdirSync(dirname(settingsPath), { recursive: true })
  if (original) { result.backup = `${settingsPath}.question-workflow-backup-${Date.now()}.json`; writeFileSync(result.backup, original, { flag: "wx", mode: 0o600 }) }
  writeAtomicJson(settingsPath, next)
  return { ...result, applied: true }
}

export function removeQuestionHooks(root) {
  const settingsPath = resolve(root, ".claude", "settings.local.json")
  const settings = readJsonFile(settingsPath)
  const addition = buildQuestionHookConfig(root)
  for (const [event, rules] of Object.entries(addition.hooks)) {
    if (Array.isArray(settings.hooks?.[event])) settings.hooks[event] = settings.hooks[event].filter(existing => !rules.some(rule => JSON.stringify(existing) === JSON.stringify(rule)))
  }
  writeAtomicJson(settingsPath, settings)
  return { settingsPath, removed: true, restartRequired: true }
}

export function runQuestionCli(argv, output = value => console.log(JSON.stringify(value, null, 2))) {
  const { positionals: [action = "help", workId, questionId], options } = parseArgs(argv)
  const root = resolve(options.cwd ?? ".")
  // A worker's station context is read before it is spawned and compared when
  // its answer returns, so importing a revision or rebinding a station while
  // one runs makes its answer unrecordable. That cost a 15-minute map review
  // twice: it returned ACCEPT with seven follow-ups and the runner refused it
  // because the binding had moved underneath it. Discipline was not enough, so
  // the mutating commands refuse while any worker for this work is in flight.
  // --force is deliberately not accepted here: a flag that ordinary use must
  // pass cannot also be a guard. Wait for the worker, or stop it.
  if (["import", "attach", "answer"].includes(action)) {
    // Every running worker has a marker in the registry; the single
    // active.json is only the build packet's edit binding. A mutation is
    // refused while ANY non-build worker for this work is running, because an
    // import or attach changes the station context every one of them will be
    // compared against when it returns.
    const running = readRunningWorkers(resolve(root, ".desyium", "question-workflow", "active"))
      .filter(marker => (!workId || marker.workId === workId) && marker.phase !== "build")
    if (running.length) {
      const marker = running[0]
      const ran = marker.startedAt ? `${Math.round((Date.now() - Date.parse(marker.startedAt)) / 60000)} min` : "unknown duration"
      throw new Error(`${/^[aeiou]/i.test(marker.phase ?? "question") ? "An" : "A"} ${marker.phase ?? "question"} worker for ${marker.workId} is in flight (${marker.questionId ?? "map-review"}, revision ${marker.revision}, running ${ran}${running.length > 1 ? `, and ${running.length - 1} more` : ""}). ${action} would move the station context under it and its answer would be refused when it returns. Wait for the workers, or stop them.`)
    }
  }
  let result
  switch (action) {
    case "proof-register": {
      const contract = readJsonFile(required(options, "file")); validateOutcomeContract(contract)
      if (contract.id !== workId) throw new Error("Outcome id differs from contract")
      writeAtomicJson(resolve(root, ".desyium/outcomes", `${workId}.json`), contract); output(contract); return contract
    }
    case "proof-collect": case "proof-check": {
      if (!/^[a-z][a-z0-9-]*$/.test(workId ?? "")) throw new Error("Invalid outcome id")
      const contract = readJsonFile(resolve(root, ".desyium/outcomes", `${workId}.json`)); validateOutcomeContract(contract)
      const receiptPath = resolve(root, ".desyium/outcome-proofs", `${workId}.json`)
      if (action === "proof-check") return outcomeSourceFingerprint(root, contract).then(fingerprint => {
        assertCurrentOutcomeProof(contract, readJsonFile(receiptPath), fingerprint)
        const result = { outcomeId: workId, current: true }; output(result); return result
      })
      if (options.execute !== true) { const preview = { outcomeId: workId, preview: true, willRun: contract.probe, cwd: root, warning: "Review the probe and use disposable test data before --execute. This is not a sandbox." }; output(preview); return preview }
      return collectOutcomeProof(root, contract).then(receipt => { writeAtomicJson(receiptPath, receipt); output(receipt); return receipt })
    }
    case "audit": return auditProjectWorkflow(root).then(result => { output(result); return result })
    case "attach": return import("./work-plan.mjs").then(async ({ loadWorkPlanLedger, saveWorkPlanLedger }) => {
      const ledger = await loadWorkPlanLedger(root, required(options, "ledger"))
      const next = attachQuestionWork(ledger, required(options, "station"), readQuestionWork(root, workId), { because: typeof options.because === "string" ? options.because : null })
      await saveWorkPlanLedger(root, next, { force: true }); output(next); return next
    })
    case "generate": case "run": return runFocusedQuestion(root, workId, { questionId: action === "run" ? questionId : null, budget: questionContextBudget(options),
      binary: options.binary ?? "claude", execute: options.execute === true, because: options.because ?? null, scope: typeof options.scope === "string" ? options.scope : null }).then(result => { output(result); return result })
    case "scopes": {
      const work = readQuestionWork(root, workId)
      result = scopeRequest(work.request).map(scope => ({ id: scope.id, sentences: scope.rows.length, owners: scope.owners, explored: Boolean(work.scopedGraphs?.[scope.id]) })); break
    }
    case "merge": result = mergeScopedExploration(root, workId, { because: options.because ?? undefined }); break
    case "next": {
      const next = nextQuestionAction(readQuestionWork(root, workId))
      if (options.execute !== true) { result = next; break }
      if (next.type === "merge") { result = mergeScopedExploration(root, workId); break }
      if (!["exploration", "question"].includes(next.type)) throw new Error(`Next invocation cannot start: ${next.reason}`)
      return runFocusedQuestion(root, workId, { questionId: next.questionId ?? null, scope: next.exploreScope ?? null, binary: options.binary ?? "claude", execute: true, budget: questionContextBudget(options) })
        .then(invocation => { const result = { action: next, ...invocation }; output(result); return result })
    }
    // Everything that may start now, beside what is running. `next` names one
    // question; this names the whole non-conflicting set up to the worker cap.
    case "ready": {
      const { running, cap } = runningFor(root, workId)
      result = dispatchPlan(readQuestionWork(root, workId), { running, cap }); break
    }
    // Starts every question in the ready set as its own background worker and
    // returns at once, so a review or a build runs beside the rest of the work
    // instead of in front of it. Each worker is the ordinary `question run`,
    // with its marker, its cap check and its conflict check; only the waiting
    // moves out of the orchestrating session.
    case "dispatch": return (async () => {
      const { running, cap } = runningFor(root, workId)
      const max = Number(options.max) > 0 ? Math.min(Number(options.max), cap) : cap
      const budget = questionContextBudget(options)
      const plan = dispatchPlan(readQuestionWork(root, workId), { running, cap: max })
      const logs = resolve(root, ".desyium", "question-workflow", "dispatch")
      const stamp = new Date().toISOString().replace(/[:.]/g, "-")
      const forwarded = [...(options.binary ? ["--binary", options.binary] : []), ...(budget ? ["--budget", options.budget] : [])]
      // Each row is prepared first, exactly as its question run would prepare
      // it, without starting anything. Dispatch used to spawn every ready
      // question and report its pid, though each exited at once with
      // CONTEXT_INSUFFICIENT and the log held only that line; a row that
      // cannot be prepared is now reported as refused, with why, and not
      // started.
      const prepared = [], refused = []
      for (const row of plan.dispatch) {
        try { await runFocusedQuestion(root, workId, { questionId: row.id, binary: options.binary ?? "claude", execute: false, budget }); prepared.push(row) }
        catch (error) { refused.push({ ...row, reason: error.message.slice(0, 600) }) }
      }
      // One login check for the whole batch, before any worker starts: every
      // worker in it would otherwise fail on its first turn the same way, and
      // a worker that already failed to log in holds the batch until a real
      // check passes (assertWorkerLogin). It runs after preparation and only
      // when a worker would start: run first, a logged-out answer replaced the
      // refusal each row would have given, so "log in" was the advice for a
      // batch that could not have started logged in either.
      if (options.execute === true && prepared.length) assertWorkerLogin(root, { binary: options.binary ?? "claude", preflight: true })
      const started = prepared.map(row => {
        const args = [resolve(packageRoot, "bin", "desyium.mjs"), "question", "run", workId, row.id, "--cwd", root, "--execute", ...forwarded]
        const log = resolve(logs, `${workId}-${row.id}-${stamp}.log`)
        if (options.execute !== true) return { ...row, command: `desyium question run ${workId} ${row.id} --cwd ${JSON.stringify(root)} --execute${forwarded.length ? ` ${forwarded.map(value => /\s/.test(value) ? JSON.stringify(value) : value).join(" ")}` : ""}`, log }
        mkdirSync(logs, { recursive: true })
        const fd = openSync(log, "a")
        const child = spawn(process.execPath, args, { cwd: root, detached: true, stdio: ["ignore", fd, fd], env: process.env })
        child.unref()
        return { ...row, pid: child.pid, log }
      })
      const result = { ...plan, dispatch: started, refused, executed: options.execute === true,
        ...(refused.length ? { refusedNote: `${refused.length} ready question(s) could not be prepared and ${options.execute === true ? "were not started" : "would not start"}; each row says why.` } : {}),
        ...(options.execute === true ? { follow: `desyium question ready ${workId} --cwd ${JSON.stringify(root)} shows what is still running and what opened up` } : { preview: true, note: "Pass --execute to start these in the background." }) }
      output(result); return result
    })()
    case "help": result = { help: questionHelp }; break
    case "init": {
      // Same naming scheme as work plans and campaigns; an id left out is generated.
      const namedId = resolvePlanName(root, workId, { subject: typeof options.subject === "string" ? options.subject : "questions", kind: "question work" })
      result = updateQuestionWork(root, namedId, () => createQuestionWork({ id: namedId, projectRoot: root,
        request: readFileSync(resolve(required(options, "request-file")), "utf8"), targetUrl: options["target-url"] ?? null }), { create: true })
      // Coverage follows use. The hook is the only routing in the chain that
      // runs without the reader remembering to run it, and it was installed in
      // 2 of 11 project folders with no global install, so nine projects had
      // question work reachable and nothing routing a cold session to it.
      // Installing it everywhere would be worse: a project with no question
      // work gets a hook that reports an empty list and guards a packet that
      // does not exist. A project that just acquired question work is exactly
      // the project that needs it, so initialising the work installs it.
      // --no-hooks skips it, because a session without permission to write
      // .claude/ must still be able to create the work.
      if (options.hooks !== false && options["no-hooks"] !== true) {
        try { result = { ...result, hooks: installQuestionHooks(root) } }
        catch (error) { result = { ...result, hooks: { installed: false, because: error.message, remedy: `desyium question hooks-install --cwd ${JSON.stringify(root)}` } } }
      }
      break
    }
    case "explore": result = explorationPacket(readQuestionWork(root, workId)); break
    case "import": result = updateQuestionWork(root, workId, work => {
      // --scope imports a repaired graph into one scope's slot, so a worker's
      // refused output can be fixed by hand and merged with the others
      // instead of generated again. The repair's actor and reason are
      // recorded with it; the graph is validated now, not at merge.
      if (typeof options.scope === "string") {
        const scopes = scopeRequest(work.request).map((scope) => scope.id)
        if (!scopes.includes(options.scope)) throw new Error(`No sentence of the request names the ${options.scope} system; scopes present: ${scopes.join(", ")}`)
        const graph = readJsonFile(required(options, "file"))
        validateQuestionGraph(work, graph)
        return { ...work, scopedGraphs: { ...(work.scopedGraphs ?? {}), [options.scope]: { graph, recordedAt: new Date().toISOString(), repairedBy: options.actor ?? "manual", because: options.because ?? "imported by hand" } } }
      }
      if (work.graph && !options.because) throw new Error("Map revision requires --because")
      // An uncited answer with open follow-ups is almost always a citation
      // mistake, not a deliberate discard. I cited a question's SECOND run
      // while its THIRD was the one held, and the revision silently threw the
      // third away; separately I batched edits that touched three settled
      // answers without citing any of them. Both cost real work. The import
      // refuses and prints the exact ids to cite, because by the time the
      // event record explains the loss the answer is already gone.
      {
        const held = Object.entries(work.answers ?? {}).filter(([, row]) => (row.followups ?? []).length)
        const uncited = held.filter(([, row]) => !String(options.because).includes(String(row.invocation ?? "\u0000").slice(0, 8)))
        if (held.length && uncited.length && options["discard-uncited"] !== true) {
          throw new Error(`This revision does not cite ${uncited.length} answer(s) that carry open follow-ups, so they would be discarded: ${uncited.map(([id, row]) => `${id} (invocation ${String(row.invocation).slice(0, 8)})`).join(", ")}. Name each invocation in --because if this revision applies its follow-ups, or pass --discard-uncited if you mean to drop them.`)
        }
      }
      const keep = typeof options.keep === "string" ? options.keep.split(/[;,]/).map(entry => entry.trim()).filter(Boolean) : []
      const next = importQuestionGraph(work, readJsonFile(required(options, "file")), options.because ?? "Initial exploration", { keep })
      // The guard above only sees answers with open follow-ups. On 23 Nov 2026 a
      // revision that reworded one requirement changed the inputs of every
      // question downstream of it, and nine accepted analyses with no follow-ups
      // were invalidated because only two invocations were cited. Measure the
      // loss on the computed revision, before it is written.
      // Answers the import reopened on purpose (a rejected build, or a cited
      // answer whose requirements this revision edited) are not citation
      // mistakes, so citing them again cannot keep them; --keep does.
      const reopened = next.events?.at(-1)?.reopenedAnswers ?? {}
      const lost = (next.events?.at(-1)?.invalidatedAnswers ?? []).filter(id => work.answers?.[id]?.outcome === "accept" && !reopened[id])
      if (lost.length && options["discard-uncited"] !== true) {
        throw new Error(`This revision would invalidate ${lost.length} accepted answer(s): ${lost.map(id => `${id} (invocation ${String(work.answers[id].invocation).slice(0, 8)})`).join(", ")}. A changed requirement or input changes every dependent question. Cite each invocation in --because if this revision keeps their meaning, or pass --discard-uncited to drop them on purpose.`)
      }
      return next
    }); break
    case "ask": {
      // The runner compiles actual product sources and binds the fresh session.
      // Manual issue still serves unmapped work; mapped work uses run/next.
      const work = readQuestionWork(root, workId)
      questionProductBoundary(root, work, { boundary: "dispatch" })
      if (work.productBinding) throw new Error("Mapped questions require question run or product context to freeze actual sources and invocation")
      const issued = updateQuestionWork(root, workId, current => issueQuestionPacket(current, questionId))
      result = issued.packet; break
    }
    case "answer": {
      // In a project whose hooks carry the orchestrator rule, a supplied answer
      // file with no DESYIUM_ORCHESTRATOR_SESSION exported is the orchestrator
      // answering its own question by the one route the runner never sees
      // (gap recorded by build 039a16f4). A project without the hooks keeps
      // the manual path open; `question run` is unchanged.
      requireOrchestratorExportWhenHooked(root)
      const work = readQuestionWork(root, workId)
      // In a hooked project a packet with no dispatch record was never handed
      // to a worker, so a supplied answer to it is authored by whoever is
      // typing. The manual path stays open for projects without the hooks.
      if (questionHooksInstalled(root)) {
        const target = work.packets[readJsonFile(required(options, "file")).packetId]
        if (target && !target.dispatch) throw new Error(`Packet ${String(target.id).slice(0, 8)} was issued by question ask and never dispatched; in a hooked project an answer is recorded only from the invocation question run handed it to`)
      }
      const question = work.graph?.questions.find(row => row.id === questionId)
      const outcomeIds = question?.phase === "review" ? [...new Set(work.graph.requirements.filter(row => question.requirements.includes(row.id)).flatMap(row => row.outcomes ?? []))] : []
      const importedAnswer = readJsonFile(required(options, "file"))
      const boundary = questionProductBoundary(root, work, { boundary: "answer", binding: work.packets[importedAnswer.packetId]?.productBinding })
      if (work.productBinding) throw new Error("Mapped answers require a supported observed invocation adapter; a supplied answer file cannot declare transport provenance")
      if (!outcomeIds.length) { result = updateQuestionWork(root, workId, current => recordQuestionAnswer(current, questionId, importedAnswer, boundary)); break }
      return Promise.all(outcomeIds.map(async id => {
        const contract = readJsonFile(resolve(root, ".desyium/outcomes", `${id}.json`))
        const receipt = readJsonFile(resolve(root, ".desyium/outcome-proofs", `${id}.json`))
        return [id, { contract, receipt, currentFingerprint: await outcomeSourceFingerprint(root, contract) }]
      })).then(entries => {
        const next = updateQuestionWork(root, workId, current => recordQuestionAnswer(current, questionId, importedAnswer, { ...boundary, collectedOutcomes: Object.fromEntries(entries) }))
        output(next); return next
      })
    }
    case "status": result = questionWorkStatus(readQuestionWork(root, workId)); break
    case "show": result = readQuestionWork(root, workId); break
    case "map": {
      const markdown = renderFunctionalMap(readQuestionWork(root, workId))
      if (typeof options.write === "string") { writeFileSync(resolve(options.write), markdown, "utf8"); result = { written: resolve(options.write), bytes: markdown.length }; break }
      console.log(markdown); return { rendered: true }
    }
    case "bind": {
      const work = readQuestionWork(root, workId)
      const packetId = required(options, "packet")
      if (work.packets[packetId]?.question.phase !== "build") throw new Error("Bind requires a build packet")
      questionProductBoundary(root, work, { boundary: "dispatch", binding: work.packets[packetId].productBinding })
      if (work.packets[packetId].productBinding && (work.packets[packetId].dispatch.actor !== options.actor || work.packets[packetId].productBinding.invocationId !== options.session)) throw new Error("Mapped packet session is immutable; dispatch a fresh invocation")
      result = { workId, packetId, actor: required(options, "actor"), sessionId: required(options, "session"), projectRoot: root }
      writeAtomicJson(resolve(root, ".desyium", "question-workflow", "active.json"), result); break
    }
    case "hooks-config": result = buildQuestionHookConfig(root); break
    case "hooks-install": {
      const previousOwner = options["replace-owner-root"]
      if (previousOwner !== undefined && options["replace-from"] === undefined) throw new Error("--replace-owner-root describes the previous hooks and needs --replace-from")
      if (previousOwner !== undefined && (typeof previousOwner !== "string" || !previousOwner)) throw new Error("--replace-owner-root needs a path, or none for hooks installed without one")
      result = installQuestionHooks(root, { replaceFrom: options["replace-from"] === undefined ? undefined : required(options, "replace-from"),
        replaceOwnerRoot: previousOwner === undefined ? undefined : previousOwner === "none" ? "" : previousOwner })
      break
    }
    case "hooks-remove": result = removeQuestionHooks(root); break
    default: throw new Error(`Unknown question action ${action}`)
  }
  output(result)
  return result
}

// endregion QUESTION CLI
