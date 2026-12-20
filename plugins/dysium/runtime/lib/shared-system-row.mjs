import { readFile } from "node:fs/promises"
import { basename, dirname } from "node:path"
import { SHARED_SYSTEM_OWNERS } from "./question-workflow.mjs"

// The shared-system row in the operating-method index is what sends a
// shared-system complaint to the shared system instead of to an application
// cited inside it. Build e70f2092 put it there; nothing read it back. This
// reads the index at DESYIUM_METHOD_ROOT (or a given path) and asserts the row
// is first under its heading, names every method-root owner the question
// workflow resolves, carries both cwd-bound commands, and names no command the
// CLI does not have (the platform-source row went stale that way for two
// weeks). Proven red against test/fixtures/context-index-before-shared-system-row.md.
const KNOWN_VERBS = new Set(["plan", "campaign", "question", "product", "principles", "doctor", "resume", "intent", "select", "registry", "release", "sync", "init", "check", "new"])

export async function inspectSharedSystemRow(indexPath = SHARED_SYSTEM_OWNERS.contextRouter) {
  const problems = []
  let text = null
  try { text = await readFile(indexPath, "utf8") } catch { return { name: "shared-system index row", valid: true, detail: "no operating memory on this computer, so there is no index to hold a row" } }
  const lines = text.split("\n")
  const heading = lines.findIndex((line) => /^Known project maps:/.test(line))
  if (heading < 0) problems.push("no 'Known project maps:' heading")
  const first = heading < 0 ? "" : (lines.slice(heading + 1).find((line) => line.trim().length) ?? "")
  if (!/^- Shared system/.test(first)) problems.push(`first row under the heading is not the shared-system row: ${first.slice(0, 60) || "(none)"}`)
  for (const [key, path] of Object.entries(SHARED_SYSTEM_OWNERS)) if (key !== "note" && typeof path === "string" && dirname(path) === dirname(indexPath) && !first.includes(basename(path))) problems.push(`row does not name owner ${basename(path)}`)
  for (const command of ["desyium plan route", "desyium plan position"]) if (!first.includes(command) || !first.includes("--cwd")) problems.push(`row does not carry the cwd-bound command ${command}`)
  for (const match of first.matchAll(/`desyium ([a-z-]+)/g)) if (!KNOWN_VERBS.has(match[1])) problems.push(`row names a command the CLI does not have: desyium ${match[1]}`)
  return { name: "shared-system index row", valid: problems.length === 0, detail: problems.length ? problems.join("; ") : `${indexPath} routes shared-system work to its own row, first under Known project maps` }
}
