// Dysium as one shippable system: the CLI, the catalogue, the skills that
// teach agents to use it, and the router that tells a cold session where to
// start. Measured 2026-12-07: the package shipped bin, lib and catalogue but no
// skills and no router, so a second computer or a fresh chat had the engine
// and nothing that told an agent to use it; the skills lived in three drifted
// copies; project hooks still ran two retired runtimes; and the router named
// one of them as current. This module installs the whole system and checks
// that what is installed is one system.

import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { methodRoot, sharedRoot } from "./registers.mjs"

import { dysiumProjectRoots, isDysiumPackage, projectPlane } from "./project-align.mjs"
import { staleHookRules } from "./question-workflow-cli.mjs"

export const PACKAGE_ROOT = resolve(import.meta.dirname, "..")
// What this copy carries. A plugin has its skills beside the runtime, where the
// app finds them by itself; produce-websites reads its owner's notes and is in
// the source but not in what ships.
export const PACKAGED_SKILLS = ["dysium", "desyium-operations", "produce-websites"].filter((name) => existsSync(join(PACKAGE_ROOT, "skills", name)))
export const inPlugin = (root = PACKAGE_ROOT) => existsSync(join(root, "../.claude-plugin/plugin.json"))
const routerSource = [join(PACKAGE_ROOT, "skills/dysium/SKILL.md"), join(PACKAGE_ROOT, "../skills/dysium/SKILL.md")].find((path) => existsSync(path))
export const RETIRED_RUNTIMES = ["desyium-product-planning", "desyium-recovery-claude"]

const skipped = (name) => name === "__pycache__" || name.endsWith(".pyc") || name === ".DS_Store"

const filesUnder = (root) => {
  if (!existsSync(root)) return []
  const out = []
  const base = realpathSync(root)
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (skipped(name)) continue
      const path = join(dir, name)
      const stat = lstatSync(path)
      if (stat.isDirectory()) walk(path)
      else if (stat.isFile()) out.push(relative(base, path))
    }
  }
  walk(base)
  return out
}

// A content digest of a skill folder: same files, same bytes, same digest,
// whatever the filesystem's block size says about its size.
export const skillDigest = (root) => {
  if (!existsSync(root)) return null
  const real = realpathSync(root)
  const hash = createHash("sha1")
  for (const file of filesUnder(real)) hash.update(file).update("\0").update(readFileSync(join(real, file))).update("\0")
  return hash.digest("hex").slice(0, 12)
}

export const skillDifference = (a, b) => {
  const left = new Set(filesUnder(a)), right = new Set(filesUnder(b))
  const realA = existsSync(a) ? realpathSync(a) : a, realB = existsSync(b) ? realpathSync(b) : b
  return {
    onlyInFirst: [...left].filter((file) => !right.has(file)),
    onlyInSecond: [...right].filter((file) => !left.has(file)),
    changed: [...left].filter((file) => right.has(file) && !readFileSync(join(realA, file)).equals(readFileSync(join(realB, file)))),
  }
}

export const authoritativeSkillsRoot = () => resolve(methodRoot(), "../skills")

const copySkill = (source, destination) => {
  mkdirSync(dirname(destination), { recursive: true })
  cpSync(realpathSync(source), destination, { recursive: true, force: true, filter: (path) => !skipped(path.split("/").pop()) })
}

// What a copy from source to destination would do, without doing it.
const plannedCopy = (source, destination, { force = false } = {}) => {
  if (!existsSync(source)) return { action: "missing-source", source, destination }
  let link = null
  try { if (lstatSync(destination).isSymbolicLink()) link = readlinkSync(destination) } catch { /* absent */ }
  if (link) return { action: "leave-symlink", source, destination, detail: `links to ${link}; the link target is what gets checked` }
  if (!existsSync(destination)) return { action: "create", source, destination }
  if (skillDigest(source) === skillDigest(destination)) return { action: "identical", source, destination }
  return { action: force ? "replace" : "differs", source, destination, detail: force ? "replaced with --force" : "left alone; pass --force to replace it", difference: skillDifference(source, destination) }
}

// desyium skills sync: refreshes the package's skills from the authoritative
// copy, so the package is the shipping snapshot and never a fourth original.
export function syncPackagedSkills({ apply = false, from = authoritativeSkillsRoot() } = {}) {
  const steps = PACKAGED_SKILLS.map((name) => plannedCopy(join(from, name), join(PACKAGE_ROOT, "skills", name), { force: true }))
  if (apply) for (const step of steps) if (step.action === "create" || step.action === "replace") copySkill(step.source, step.destination)
  return { from, to: join(PACKAGE_ROOT, "skills"), applied: apply, steps }
}

const desyiumHome = (home) => join(home, ".desyium")

const ours = "# written by Dysium: starts the copy installed last"
// The desyium command, in a folder of Dysium's own so it never takes the place
// of one somebody put on their path. A plugin moves to a new folder with each
// version, so its hook writes this again at the start of a session.
export function writeCommand({ runtime = PACKAGE_ROOT, home = process.env.HOME || homedir(), apply = true } = {}) {
  const folder = join(home, ".desyium/bin"), bin = join(runtime, "bin/desyium.mjs"), steps = []
  const files = process.platform === "win32"
    ? ["desyium.cmd", "dysium.cmd"].map((name) => [name, `@rem ${ours}\r\n@node "${bin}" %*\r\n`])
    : ["desyium", "dysium"].map((name) => [name, `#!/bin/sh\n${ours}\nif command -v node >/dev/null 2>&1; then exec node "${bin}" "$@"; fi\nexec "${process.execPath}" "${bin}" "$@"\n`])
  for (const [name, text] of files) { const path = join(folder, name), now = existsSync(path) ? readFileSync(path, "utf8") : null
    if (now === text) { steps.push({ path, action: "identical" }); continue }
    if (now !== null && !now.includes(ours)) { steps.push({ path, action: "leave", detail: "somebody else's file" }); continue }
    if (apply) { mkdirSync(folder, { recursive: true }); writeFileSync(path, text, { mode: 0o755 }) }
    steps.push({ path, action: now === null ? "create" : "replace" }) }
  const reachable = (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":").includes(folder)
  return { folder, steps, reachable }
}

// desyium install: puts the packaged skills where Claude Code and Codex read
// them, the portable router at ~/.desyium/DYSIUM.md, and a config naming where
// the shared bins live on a machine without an operating memory. Dry run by
// default; never overwrites a differing skill without --force, never replaces a
// symlink, and never edits the user's own instruction files: it prints the
// lines to add instead.
export function planInstall({ home = homedir(), apply = false, force = false } = {}) {
  const steps = []
  for (const agentHome of [join(home, ".claude/skills"), join(home, ".codex/skills")]) {
    for (const name of PACKAGED_SKILLS) steps.push({ kind: "skill", ...plannedCopy(join(PACKAGE_ROOT, "skills", name), join(agentHome, name), { force }) })
  }
  const router = join(desyiumHome(home), "DYSIUM.md")
  // The dysium skill is the router. The copy at a fixed place is for an
  // assistant that reads instructions from a file and has no skills.
  const routerText = readFileSync(routerSource, "utf8").replace(/^---\n[\s\S]*?\n---\n+/, "").replaceAll("](references/", `](${join(dirname(routerSource), "references")}/`)
  const routerSame = existsSync(router) && readFileSync(router, "utf8") === routerText
  steps.push({ kind: "router", action: routerSame ? "identical" : existsSync(router) ? "replace" : "create", source: routerSource, destination: router })

  const configPath = join(desyiumHome(home), "config.json")
  const ownMemory = existsSync(join(methodRoot(), "CONTEXT_INDEX.md"))
  const config = { methodRoot: join(desyiumHome(home), "method"), sharedRoot: join(desyiumHome(home), "shared"), installedFrom: PACKAGE_ROOT }
  steps.push(ownMemory || existsSync(configPath)
    ? { kind: "config", action: "identical", destination: configPath, detail: ownMemory ? `shared bins stay at ${sharedRoot()}` : "config already present" }
    : { kind: "config", action: "create", destination: configPath, detail: `shared bins at ${config.sharedRoot}` })

  if (apply) {
    for (const step of steps) {
      if (step.kind === "skill" && (step.action === "create" || step.action === "replace")) copySkill(step.source, step.destination)
      if (step.kind === "router" && step.action !== "identical") { mkdirSync(dirname(step.destination), { recursive: true }); writeFileSync(step.destination, routerText) }
      if (step.kind === "config" && step.action === "create") {
        mkdirSync(config.methodRoot, { recursive: true }); mkdirSync(config.sharedRoot, { recursive: true })
        writeFileSync(step.destination, `${JSON.stringify(config, null, 2)}\n`)
      }
    }
  }
  const command = writeCommand({ home, apply })
  for (const step of command.steps) steps.push({ kind: "command", action: step.action, destination: step.path, ...(step.detail ? { detail: step.detail } : {}) })
  const bin = join(PACKAGE_ROOT, "bin/desyium.mjs")
  if (inPlugin()) return { applied: apply, steps, plugin: "The skills, the hook and the project tools come with the plugin, so there is nothing else to add.",
    thenAdd: command.reachable ? {} : { path: `To use desyium in your own terminal too, add ${command.folder} to your PATH. Assistants do not need it.` } }
  return {
    applied: apply,
    steps,
    thenAdd: {
      ...(command.reachable ? {} : { path: `Add ${command.folder} to your PATH.` }),
      claudeInstructions: `Add to ~/.claude/CLAUDE.md: "To plan or build an app, a system or a website, use the dysium skill."`,
      codexInstructions: `Add the same line to ~/.codex/AGENTS.md. An assistant without skills reads ${router} instead.`,
      claudeMcp: `claude mcp add dysium-projects -- node ${bin} project mcp`,
      codexMcp: `[mcp_servers.dysium-projects] command = "node", args = ["${bin}", "project", "mcp"] in ~/.codex/config.toml`,
      check: "desyium doctor --system",
    },
  }
}

const readJsonSafe = (path) => { try { return JSON.parse(readFileSync(path, "utf8")) } catch { return null } }

// Every folder a Claude Code session has worked in, from its own config, plus
// the Dysium project registry's roots: the places a stale hook could live.
// The recorded folders alone found 1 of 11 live settings files naming a
// retired runtime, because most projects keep hooks in apps/<name> or the
// repository root rather than the folder a session was opened in. So the
// recorded folders are joined by a bounded walk of the home folder and the
// projects folder: every directory up to four levels down that has .claude.
const UNWALKED = new Set(["node_modules", ".git", ".cache", ".npm", ".nvm", ".local", ".codex", ".claude", "dist", "build", ".venv", "venv"])
const foldersWithClaudeSettings = (start, depth = 4) => {
  const found = []
  const walk = (dir, level) => {
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    if (entries.some((entry) => entry.name === ".claude" && entry.isDirectory())) found.push(dir)
    if (level >= depth) return
    for (const entry of entries) if (entry.isDirectory() && !UNWALKED.has(entry.name) && !entry.name.startsWith(".")) walk(join(dir, entry.name), level + 1)
  }
  if (existsSync(start)) walk(start, 0)
  return found
}
const knownProjectFolders = (home, extraRoots = []) => {
  const claude = readJsonSafe(join(home, ".claude.json"))
  const projectsFolder = resolve(sharedRoot(), "..")
  return [...new Set([...Object.keys(claude?.projects ?? {}), ...extraRoots, ...foldersWithClaudeSettings(home), ...foldersWithClaudeSettings(projectsFolder, 2)])].filter((path) => existsSync(path))
}

// Rules (catalogue, skills, agents, hooks, lib, bin, schema) changed in the
// runtime's own checkout and older than an hour: younger ones are work in
// progress. Untracked .desyium records are the runtime's own planning, not rules.
const RULE_FOLDERS = ["catalogue", "skills", "agents", "hooks", "lib", "bin", "schema", "assets"]
export function uncommittedRuntimeRules(root, { now = Date.now(), graceMs = 60 * 60 * 1000 } = {}) {
  let output = ""
  try { output = execFileSync("git", ["-C", root, "status", "--porcelain", "--", ...RULE_FOLDERS], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) }
  catch { return [] }
  return output.split("\n").filter(Boolean).map((line) => line.slice(3).trim()).filter((path) => {
    try { return now - statSync(join(root, path)).mtimeMs > graceMs } catch { return true }
  })
}

// desyium doctor --system: is what is installed one system?
export function inspectSystem({ home = homedir(), projectRoots = [], invokedAs = process.argv[1], planeRoots = dysiumProjectRoots({ home, extraRoots: projectRoots }), runtimeChanges = uncommittedRuntimeRules } = {}) {
  const checks = []
  const add = (name, ok, detail, fix = null) => checks.push({ name, ok, detail, ...(fix ? { fix } : {}) })
  const real = (path) => { try { return realpathSync(path) } catch { return null } }

  // One runtime: the command being run, the MCP server and the wrapper all
  // resolve to this package.
  const running = real(invokedAs) ? resolve(dirname(real(invokedAs)), "..") : null
  add("one runtime: this command", running === PACKAGE_ROOT, `running ${running ?? "unknown"}; package ${PACKAGE_ROOT}`)
  const claude = readJsonSafe(join(home, ".claude.json"))
  const mcp = claude?.mcpServers?.["dysium-projects"]
  if (!mcp && inPlugin()) add("one runtime: MCP server", true, "dysium-projects comes with the plugin")
  else if (!mcp) add("one runtime: MCP server", false, "no dysium-projects server in ~/.claude.json", `claude mcp add dysium-projects -- node ${join(PACKAGE_ROOT, "bin/desyium.mjs")} project mcp`)
  else {
    const command = [mcp.command, ...(mcp.args ?? [])].join(" ")
    let target = command
    const wrapper = real(mcp.command)
    if (wrapper && lstatSync(wrapper).isFile() && lstatSync(wrapper).size < 4096) target += ` ${readFileSync(wrapper, "utf8")}`
    add("one runtime: MCP server", target.includes(PACKAGE_ROOT) && !RETIRED_RUNTIMES.some((name) => target.includes(`/${name}/`)), `dysium-projects runs ${command}`)
  }

  // A rule edited into the canonical runtime and left uncommitted is read by
  // the session that wrote it and lost to every branch, merge and install
  // after it (DYI-de9ced0a035f: catalogue/principles.json sat uncommitted
  // through three sessions in December 2026).
  const pending = runtimeChanges(PACKAGE_ROOT)
  add("runtime rules committed", pending.length === 0,
    pending.length ? `${pending.length} file(s) changed in the canonical runtime more than an hour ago and never committed:\n    ${pending.join("\n    ")}` : "the canonical runtime's rules are all committed",
    pending.length ? `commit them on a branch in ${PACKAGE_ROOT} (or a worktree) and merge, or restore them if they were abandoned` : null)

  // Stale hooks anywhere a session has worked, Dysium project or not: a rule
  // that starts a hook script from another checkout runs old Dysium there.
  const stale = []
  for (const folder of knownProjectFolders(home, projectRoots)) {
    // A checkout of the Dysium package is a development tree; it may start
    // its own or another tree's hook on purpose while that tree is tested.
    if (isDysiumPackage(folder)) continue
    for (const file of [".claude/settings.json", ".claude/settings.local.json"]) {
      const path = join(folder, file)
      if (!existsSync(path)) continue
      const text = readFileSync(path, "utf8")
      const named = RETIRED_RUNTIMES.filter((name) => text.includes(name))
      let otherCheckout = 0
      try { otherCheckout = staleHookRules(JSON.parse(text)).length } catch {}
      if (named.length || otherCheckout) stale.push(`${path} (${named.length ? named.join(", ") : `${otherCheckout} rule(s) start another checkout's hook`})`)
    }
  }
  add("project hooks use this runtime", stale.length === 0, stale.length ? `${stale.length} settings file(s) still start a retired runtime or another checkout:\n    ${stale.join("\n    ")}` : "no project hook names a retired runtime or another checkout",
    stale.length ? "desyium project align --apply (the user approves: it rewrites each project's .claude/settings.local.json, keeping a backup)" : null)

  // Every project on the same plane. A project whose hooks start another
  // checkout runs old Dysium in every session there, and one with no hooks
  // tells a cold session nothing; one with no declared prefix names its plans
  // however the session likes. Hooks are matched by the hook script's path,
  // so a stale rule is found whatever owner root it was installed with: the
  // name list alone called a live project's hooks current while they started an old
  // checkout (2026-12-08).
  const off = []
  for (const root of planeRoots) {
    try {
      const plane = projectPlane(root)
      if (!plane.aligned) off.push(`${root} (${[plane.hooks.removedStale ? `${plane.hooks.removedStale} stale hook rule(s)` : null, plane.hooks.added.length && !plane.hooks.removedStale ? `missing ${plane.hooks.added.join(", ")}` : null, plane.naming.declared ? null : "no naming prefix declared", plane.overview ? null : "no DYSIUM.md"].filter(Boolean).join("; ")})`)
    } catch (error) { off.push(`${root} (${error.message})`) }
  }
  add("every project on the same plane", off.length === 0, off.length ? `${off.length} of ${planeRoots.length} project(s) differ from the setup:\n    ${off.join("\n    ")}` : `${planeRoots.length} project(s) carry current hooks, a declared naming prefix and DYSIUM.md`,
    off.length ? "desyium project align --apply (rewrites stale hooks, declares a prefix and writes any missing DYSIUM.md)" : null)

  // Skill drift: the authoritative copy, the package snapshot, and what each
  // agent actually loads should be the same bytes.
  for (const name of PACKAGED_SKILLS) {
    const copies = { authoritative: join(authoritativeSkillsRoot(), name), package: join(PACKAGE_ROOT, "skills", name), codex: join(home, ".codex/skills", name), claude: join(home, ".claude/skills", name) }
    const digests = Object.fromEntries(Object.entries(copies).filter(([, path]) => existsSync(path)).map(([where, path]) => [where, skillDigest(path)]))
    const distinct = new Set(Object.values(digests))
    const reference = digests.authoritative ? "authoritative" : "package"
    let onlyExtras = true
    const drift = Object.keys(digests).filter((where) => digests[where] !== digests[reference]).map((where) => {
      const difference = skillDifference(copies[reference], copies[where])
      if (difference.onlyInFirst.length || difference.changed.length) onlyExtras = false
      return `${where} differs from ${reference}: ${[difference.onlyInSecond.length ? `extra ${difference.onlyInSecond.join(", ")}` : "", difference.onlyInFirst.length ? `missing ${difference.onlyInFirst.join(", ")}` : "", difference.changed.length ? `changed ${difference.changed.join(", ")}` : ""].filter(Boolean).join("; ")}`
    })
    add(`skill ${name} is one copy`, distinct.size <= 1, distinct.size <= 1 ? `${Object.keys(digests).join(", ")} match` : drift.join("\n    "),
      distinct.size <= 1 ? null
        // Copying never deletes, so files that exist only in a local copy
        // survive every sync; telling the reader to sync again was a loop.
        : onlyExtras ? `the extra files exist only in the local copy, and no sync removes them: move them into ${copies[reference]} if they are wanted, otherwise delete them`
          : "desyium skills sync --apply (package from authoritative), then desyium install --apply --force (agents from package)")
  }

  // The router naming a retired runtime by path sends a cold session there.
  for (const file of ["CONTEXT_INDEX.md", "CLAUDE_BOOTSTRAP.md"]) {
    const path = join(methodRoot(), file)
    if (!existsSync(path)) continue
    const hits = readFileSync(path, "utf8").split(/\r?\n/).map((text, index) => ({ text, line: index + 1 }))
      .filter(({ text }) => RETIRED_RUNTIMES.some((name) => new RegExp(`/home/[^/\\s]+/${name}\\b`).test(text)))
    add(`router ${file} names only this runtime`, hits.length === 0, hits.length ? hits.map(({ line }) => `line ${line} names a retired runtime by path`).join("; ") : "no retired runtime named by path")
  }

  // The local router cache Codex reads. Five files had fallen weeks behind
  // the original, among them the router and the bootstrap, and nothing said so.
  const cache = join(home, ".codex/working_method")
  if (existsSync(cache) && existsSync(methodRoot()) && realpathSync(cache) !== realpathSync(methodRoot())) {
    const stale = readdirSync(methodRoot()).filter((name) => name.endsWith(".md"))
      .filter((name) => !existsSync(join(cache, name)) || !readFileSync(join(cache, name)).equals(readFileSync(join(methodRoot(), name))))
    add("router cache matches the authoritative router", stale.length === 0, stale.length ? `${cache} differs for ${stale.join(", ")}` : `${cache} matches ${methodRoot()}`,
      stale.length ? `copy the newer authoritative files over the cache: cp "${methodRoot()}"/<file> ${cache}/` : null)
  }

  // The package carries what another machine needs.
  const manifest = readJsonSafe(join(PACKAGE_ROOT, "package.json"))
  const shipped = new Set(manifest?.files ?? [])
  const needed = ["bin", "lib", "catalogue", "hooks", "skills/dysium", "skills/desyium-operations"]
  add("package ships the whole system", needed.every((entry) => shipped.has(entry)), `files: ${[...shipped].join(", ")}`)
  add("shared bins reachable", existsSync(sharedRoot()), `shared root ${sharedRoot()}`, existsSync(sharedRoot()) ? null : "desyium install --apply writes ~/.desyium/config.json with a local shared root")

  return { ok: checks.every((check) => check.ok), packageRoot: PACKAGE_ROOT, checks }
}
