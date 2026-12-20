#!/usr/bin/env node
// The plugin's hook, the same file for Claude and for ChatGPT (Codex). It puts
// the desyium command within reach of the session, says in one line that
// Dysium is here, and inside a Dysium project hands over to the project hook.
// A folder that has nothing to do with Dysium costs a session nothing more,
// and a project that carries its own Dysium hook is left to it.
import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

// The planning store is loaded only inside a Dysium project: this runs at every
// edit and command, and everywhere else it has to cost next to nothing.
const projectRootOf = (start) => { for (let folder = resolve(start); ; folder = dirname(folder)) {
  if (existsSync(join(folder, ".desyium")) && folder !== resolve(process.env.HOME ?? "/")) return folder
  if (dirname(folder) === folder) return null } }
const hasOwnHook = (root) => [".claude/settings.json", ".claude/settings.local.json", ".codex/hooks.json"].some((file) => { try { return readFileSync(join(root, file), "utf8").includes("hooks/question-workflow.mjs") } catch { return false } })

export async function evaluatePluginHook(input, { runtime = resolve(import.meta.dirname, ".."), envFile = process.env.CLAUDE_ENV_FILE } = {}) {
  const event = input.hook_event_name, root = projectRootOf(input.cwd ?? process.cwd())
  let known = ""
  if (event === "SessionStart") {
    const { writeCommand } = await import("../lib/system-install.mjs"), command = writeCommand({ runtime })
    if (envFile) appendFileSync(envFile, `export PATH="$PATH:${command.folder}"\n`)
    known = envFile ? "The desyium command is ready in this session's shell. " : `Run desyium as: node "${join(runtime, "bin/desyium.mjs")}". `
    if (!root) return { hookSpecificOutput: { hookEventName: event, additionalContext: `Dysium is installed. ${known}When the person wants an app, a system or a website planned or built, use the dysium skill; otherwise ignore this.` } }
  }
  if (!root || hasOwnHook(root)) return known ? { hookSpecificOutput: { hookEventName: event, additionalContext: known.trim() } } : {}
  const { evaluateQuestionHook } = await import("./question-workflow.mjs"), result = evaluateQuestionHook(input, root)
  const said = result?.hookSpecificOutput?.additionalContext
  return known && said !== undefined ? { ...result, hookSpecificOutput: { ...result.hookSpecificOutput, additionalContext: `${known}The dysium skill says how to work here. ${said}` } } : result
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  try { console.log(JSON.stringify(await evaluatePluginHook(JSON.parse(readFileSync(0, "utf8"))))) }
  catch (error) { console.error(`Dysium plugin hook failed: ${error.message}`); process.exitCode = 1 }
}
