// =============================================================================
// region THE WHOLE SYSTEM
// =============================================================================
//
// the owner, 2026-12-19: "everytime I focus on fixing and improcing one part of
// dysium other functionality of it is lost." Measured that day: a second way to
// make a page had landed beside the first and read none of its brand, search or
// readiness rules; 12 catalogues were out of reach of the new route; a page
// layout builder was called by its tests and by nothing else; and no build
// command handed over a single principle. Every test was green throughout,
// because each part was tested and the joins between them were not.
//
// So the joins are declared, and checked here:
//   lib/scopes.mjs          every command, when it is used, and for a command
//                           that makes something: what it hands over, and the
//                           test that fails when it stops
//   catalogue/owners.json   every catalogue: what picks from it, what it ends
//                           up in, and the code that reads it
//   catalogue/whole-system.json   everything Dysium can do today. Losing any
//                           of it is red until it is named in `retired`.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { COMMANDS, STAGES } from "./scopes.mjs"

export const PACKAGE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)))
const RECORD = "catalogue/whole-system.json"
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))
const files = (root, folder) => existsSync(join(root, folder)) ? readdirSync(join(root, folder), { recursive: true }).map((name) => `${folder}/${name}`).filter((name) => name.endsWith(".mjs")) : []
const WORD = /[A-Za-z_$][\w$]*/g

// "desyium page make|brief <id>" in a help text is two things Dysium can do.
// Help is printed by the command line and, for the larger groups, by the
// module that owns them, so both are read.
const commandsIn = (texts, ids) => {
  const found = new Set(ids)
  for (const text of texts) for (const line of text.split(/\n|\\n/)) {
    const match = /^\s*(?:console\.log\([`"'])?\s*(?:desyium )?([a-z][a-z-]*) (.+)$/.exec(line)
    if (!match || !ids.has(match[1])) continue
    for (const part of match[2].split(/ {2,}/)[0].split(/ \| (?=[a-z])/)) {
      const words = part.split(" "), path = []
      for (const word of words) { if (!/^\[?[a-z][a-z-]*(\|[a-z][a-z-]*)*\]?$/.test(word) || path.length === 2) break; path.push(word.replace(/^\[|\]$/g, "").split("|")) }
      let heads = [match[1]]
      for (const options of path) { heads = heads.flatMap((head) => options.map((option) => `${head} ${option}`)); for (const head of heads) found.add(head) }
    }
  }
  return found
}
const HELP = /^(?: {2}desyium | {2}[a-z][a-z-]* [a-z<\[])/m
const helpTexts = (root) => ["bin/desyium.mjs", ...files(root, "lib")].map((path) => readFileSync(join(root, path), "utf8")).flatMap((text) => (text.match(/`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"/g) ?? []).map((block) => block.slice(1, -1).replaceAll("\\n", "\n")).filter((block) => HELP.test(block) && block.includes("\n")))

// Everything that could be lost: each command, each catalogue entry, each
// kind of thing whose rules are handed over, each thing a command hands over.
export function whatDysiumCanDo({ root = PACKAGE_ROOT, commands = COMMANDS } = {}) {
  const can = new Set([...commandsIn(helpTexts(root), new Set(commands.map((row) => row.id)))].map((row) => `command: ${row}`))
  for (const name of readdirSync(join(root, "catalogue")).filter((name) => name.endsWith(".json") && !["owners.json", "whole-system.json", "library.json"].includes(name))) {
    const book = readJson(join(root, "catalogue", name)), id = basename(name, ".json")
    for (const [key, rows] of Object.entries(book)) if (Array.isArray(rows)) for (const row of rows) if (row?.id) can.add(`${id}${key === id || rows.length > 5 ? "" : ` ${key}`}: ${row.id}`)
  }
  for (const row of commands) for (const hand of row.hands ?? []) can.add(`${row.id} hands over: ${hand}`)
  return [...can].sort()
}

export function checkWholeSystem({ root = PACKAGE_ROOT, commands = COMMANDS, stages = STAGES, record = null } = {}) {
  const errors = [], checked = [], unrecorded = [], at = (path) => join(root, path)
  const code = Object.fromEntries([...files(root, "lib"), ...files(root, "hooks"), ...files(root, "scripts"), "bin/desyium.mjs"].filter((path) => existsSync(at(path))).map((path) => [path, readFileSync(at(path), "utf8")]))
  const tests = Object.fromEntries(files(root, "test").map((path) => [path, readFileSync(at(path), "utf8")]))
  const owners = readJson(at("catalogue/owners.json")), principles = readJson(at("catalogue/principles.json"))

  // 1. Every catalogue is picked from somewhere and ends up in something.
  const known = commandsIn(helpTexts(root), new Set(commands.map((row) => row.id)))
  const rows = owners.catalogues ?? [], present = readdirSync(at("catalogue")).filter((name) => !name.endsWith(".md"))
  for (const name of present) if (!rows.some((row) => row.file === name)) errors.push(`catalogue/${name} is in no plan and no build: say what picks from it and what it ends up in (owners.json, catalogues)`)
  for (const row of rows) {
    if (!present.includes(row.file)) { errors.push(`owners.json names catalogue/${row.file}, which is gone`); continue }
    for (const command of [row.chosenBy, ...(row.usedBy ?? [])].filter(Boolean)) if (!known.has(command)) errors.push(`catalogue/${row.file} is said to be used by desyium ${command}, which does not exist`)
    if (!row.usedBy?.length) errors.push(`catalogue/${row.file} ends up in nothing`)
    const source = code[row.reader], word = basename(row.file, ".json")
    if (!source) errors.push(`catalogue/${row.file} names ${row.reader} as the code that reads it, which is gone`)
    else if (!source.toLowerCase().replace(/[^a-z]/g, "").includes(word.replace(/[^a-z]/g, ""))) errors.push(`${row.reader} no longer reads catalogue/${row.file}`)
  }
  checked.push(`${rows.length} catalogues are each picked from and used`)

  // 2. Every command has its moment, and one that makes something proves what
  // it hands over.
  const held = new Set()
  for (const row of commands) {
    if (!stages.some((stage) => stage.id === row.stage)) errors.push(`desyium ${row.id} has no moment it is used at (stage in lib/scopes.mjs)`)
    for (const kind of row.holds ?? []) {
      held.add(kind)
      if (!principles.atBuild?.kinds?.[kind]) errors.push(`desyium ${row.id} hands over the rules for ${kind}, which the principles catalogue does not decide (atBuild)`)
      const asked = new RegExp(`governing\\([^)]*["']${kind}["']`)
      if (!Object.entries(code).some(([, text]) => asked.test(text))) errors.push(`desyium ${row.id} no longer asks for the rules that hold for ${kind}`)
    }
    if (!(row.hands ?? []).length) continue
    if (!row.proof || !tests[row.proof]) errors.push(`desyium ${row.id} hands over ${row.hands.join(", ")}, and no test proves it (proof in lib/scopes.mjs)`)
  }
  for (const kind of Object.keys(principles.atBuild?.kinds ?? {})) if (!held.has(kind)) errors.push(`no command hands over the rules for ${kind}`)
  checked.push(`${commands.length} commands each have their moment; ${held.size} kinds of thing are made with their rules in hand`)

  // 3. Nothing works only in its own test. That is how a part is lost: the
  // command that called it moves on, and its tests stay green.
  const counts = new Map()
  for (const [path, text] of Object.entries(code)) for (const word of text.match(WORD) ?? []) { const row = counts.get(word) ?? new Map(); row.set(path, (row.get(path) ?? 0) + 1); counts.set(word, row) }
  // A target names its generator in its record, not in code.
  for (const row of readJson(at("catalogue/targets.json")).targets ?? []) if (row.export) counts.get(row.export)?.set("catalogue/targets.json", 1)
  const inTests = new Set(Object.values(tests).flatMap((text) => text.match(WORD) ?? [])), allowed = new Set((owners.onlyInTests ?? []).map((row) => row.name))
  for (const [path, text] of Object.entries(code)) if (path.startsWith("lib/")) {
    // Source a generator writes out sits in a template, not in this module.
    const own = text.replace(/`(?:\\.|[^`\\])*`/gs, (block) => block.replace(/^export /gm, "       "))
    for (const [, name] of own.matchAll(/^export (?:async )?(?:const|function\*?|class) ([A-Za-z_$][\w$]*)/gm)) {
      const uses = [...(counts.get(name) ?? new Map()).values()].reduce((sum, count) => sum + count, 0)
      if (uses < 2 && !allowed.has(name)) errors.push(`${path} ${name} is ${inTests.has(name) ? "reached only by its tests: whatever called it has moved on without it" : "called by nothing"}`)
    }
  }
  for (const name of allowed) if (!counts.has(name)) errors.push(`owners.json keeps ${name} for its tests, and it is gone`)
  checked.push("no part of lib/ works only in its own test")

  // 4. Nothing Dysium could do has gone missing without being said.
  const before = record ?? (existsSync(at(RECORD)) ? readJson(at(RECORD)) : null)
  if (!before) errors.push(`${RECORD} is missing, so nothing notices a part going missing`)
  else {
    const now = new Set(whatDysiumCanDo({ root, commands })), retired = new Map((before.retired ?? []).map((row) => [row.what, row]))
    for (const row of before.retired ?? []) if (!row.why || !("replacedBy" in row)) errors.push(`${RECORD} retires ${row.what} without saying why and what replaced it`)
    const lost = before.can.filter((what) => !now.has(what) && !retired.has(what)), added = [...now].filter((what) => !before.can.includes(what))
    for (const what of lost) errors.push(`LOST ${what}: Dysium could do this and no longer can. Bring it back, or name it in ${RECORD} under retired with why and what replaced it`)
    // Somebody else's work in progress is not this project's failure: it is
    // named here, and the package's own test refuses to ship it unrecorded.
    unrecorded.push(...added)
    if (added.length) checked.push(`${added.length} new thing(s) Dysium can do are still to record, so that losing them is noticed (${added.slice(0, 4).join("; ")}${added.length > 4 ? "; ..." : ""}): node scripts/check-system-alignment.mjs --record`)
    if (!lost.length && !added.length) checked.push(`all ${now.size} things Dysium can do are still here`)
  }
  return { valid: errors.length === 0, errors, checked, unrecorded }
}

// Adds what is new. What is gone stays listed until it is retired by name.
export function recordWholeSystem({ root = PACKAGE_ROOT } = {}) {
  const path = join(root, RECORD), before = existsSync(path) ? readJson(path) : { schemaVersion: 1, purpose: "Everything Dysium can do. An entry that stops being true is a lost part until it is named in retired, with why and what replaced it. Written by node scripts/check-system-alignment.mjs --record.", retired: [], can: [] }
  const retired = new Set(before.retired.map((row) => row.what)), can = [...new Set([...before.can, ...whatDysiumCanDo({ root })])].filter((what) => !retired.has(what)).sort()
  writeFileSync(path, `${JSON.stringify({ ...before, can }, null, 1)}\n`)
  return { path, count: can.length, added: can.length - before.can.length }
}

// endregion THE WHOLE SYSTEM
