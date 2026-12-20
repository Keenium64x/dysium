// Every project on the same plane: the same Dysium setup in every folder that
// carries Dysium records, whatever work it has or has not done yet.
//
// Measured 2026-12-08 across the 13 project roots with work ledgers: session
// hooks were current in 3, pointed at an old checkout in 3 and were absent in
// 7; a naming prefix was declared in 1. A cold session in most projects was
// therefore told nothing about routed work, ready stations or the improvement
// bin, and the plans it opened were named by whatever came to mind.
//
// The setup is what a project carries regardless of its history:
// - routing hooks from this runtime (SessionStart, UserPromptSubmit), and the
//   native edit guard only where the project runs question work;
// - a declared naming prefix, so every plan id follows one scheme;
// - DYSIUM.md, the generated overview.
// What a project has not yet done (a product map, a campaign) is not faked
// here; DYSIUM.md lists it as owed.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { NAMING_FILE, projectPrefix } from "./plan-names.mjs"
import { refreshOverview } from "./project-overview.mjs"
import { sharedRoot } from "./registers.mjs"
import { alignProjectHooks } from "./question-workflow-cli.mjs"

const UNWALKED = new Set(["node_modules", ".git", ".cache", ".npm", ".nvm", ".local", ".codex", ".claude", "dist", "build", ".venv", "venv", ".desyium"])

export const isDysiumPackage = (dir) => {
  try { return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name === "@keenium86x/desyium" } catch { return false }
}

// A folder whose Claude settings start a Dysium hook is a Dysium project too,
// even with no records yet: measured 2026-12-08, seven such folders (repository roots
// among them) still ran a retired
// runtime's edit guard while the record-only walk never reached them.
const startsDysiumHook = (dir) => [".claude/settings.json", ".claude/settings.local.json"].some((file) => {
  try { return readFileSync(join(dir, file), "utf8").includes("hooks/question-workflow.mjs") } catch { return false }
})

// A project root holds a .desyium folder with records of any kind (work
// ledgers, a product map, or design records such as a brand), or settings
// that start a Dysium hook.
// Checkouts of the Dysium package itself are development trees, not projects,
// and a .desyium inside another .desyium is a record folder, not a root.
// Frozen copies (a history/ snapshot, an *archive* or *copy* folder, a
// mktemp build folder such as build.m9aQKy) are records of what was, not
// projects anyone works in, so aligning them would rewrite history. A *backup*
// folder is one too: on 2026-12-16 align wrote hooks into
// an untracked backup folder (DYI-88dd90c7a3c2). A frozen
// folder the caller names itself is still considered.
const FROZEN = /\/(history|[^/]*(archive|copy|backup)[^/]*|[^/]+\.[A-Za-z0-9]{6})\//i
function dysiumCandidateRoots({ home = homedir(), extraRoots = [], onlyRoots = null } = {}) {
  const found = new Set()
  const consider = (dir, { named = false } = {}) => {
    // The home folder's .desyium holds the installed router, not a project.
    if (resolve(dir) === resolve(home) || isDysiumPackage(dir) || dir.includes("/.desyium/") || (!named && FROZEN.test(`${dir}/`))) return
    let names = []
    try { names = readdirSync(join(dir, ".desyium")) } catch {}
    if (names.length || startsDysiumHook(dir)) found.add(resolve(dir))
  }
  const walk = (dir, level, depth) => {
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    if (entries.some((entry) => (entry.name === ".desyium" || entry.name === ".claude") && entry.isDirectory())) consider(dir)
    if (level >= depth) return
    for (const entry of entries) if (entry.isDirectory() && !UNWALKED.has(entry.name) && !entry.name.startsWith(".")) walk(join(dir, entry.name), level + 1, depth)
  }
  // Named roots are the whole run: --root used to add its folder to a full
  // discovery, so seven runs each naming one project aligned all 39 and the
  // backup folder with them (DYI-88dd90c7a3c2).
  if (onlyRoots?.length) {
    for (const root of onlyRoots) consider(resolve(root), { named: true })
    return [...found].sort()
  }
  walk(home, 0, 5)
  walk(resolve(sharedRoot(), ".."), 0, 3)
  for (const root of extraRoots) consider(resolve(root), { named: true })
  return [...found].sort()
}

// A product authority lists the repositories it reads, each with a role. A
// repository it lists only as a reference (a prior version, an intake folder)
// belongs to someone else's history, and aligning it changes every later
// session opened there. Measured 2026-12-09 22:58: align installed hooks and
// wrote DYSIUM.md and naming.json into another folder, the
// prior-portfolio reference of a portfolio project's authority. A folder is
// reference only when some authority lists it with a role other than active
// and none lists it as active or as its own authority root. Authorities are
// read where they are kept: any record directly in a project's .desyium (the
// project's authority, an intake registration, a source authority) and the
// product map's manifest and candidate authority.
const authorityRecords = (root) => {
  const files = []
  try { for (const name of readdirSync(join(root, ".desyium"))) if (name.endsWith(".json")) files.push(join(root, ".desyium", name)) } catch {}
  files.push(join(root, ".desyium", "product-map", "manifest.json"), join(root, ".desyium", "product-map", "candidate-authority.json"))
  const records = []
  for (const file of files) {
    let value = null
    try { value = JSON.parse(readFileSync(file, "utf8")) } catch { continue }
    const authority = Array.isArray(value?.repositories) ? value : Array.isArray(value?.authority?.repositories) ? value.authority : null
    if (authority) records.push({ file, authority })
  }
  return records
}
export function referenceOnlyRoots(roots) {
  const owned = new Set(), references = new Map()
  for (const root of roots) for (const { file, authority } of authorityRecords(root)) {
    if (typeof authority.authorityRoot === "string") owned.add(resolve(authority.authorityRoot))
    for (const repository of authority.repositories) {
      if (typeof repository?.root !== "string") continue
      const path = resolve(repository.root)
      if (repository.role === "active") owned.add(path)
      else if (!references.has(path)) references.set(path, `registered as the ${repository.role ?? "unnamed-role"} repository ${repository.id} of ${authority.projectId ?? "an unnamed product"} (${file}); align never writes into a repository a product only reads`)
    }
  }
  return new Map([...references].filter(([path]) => !owned.has(path)))
}
export function discoverProjectRoots(options = {}) {
  const roots = dysiumCandidateRoots(options)
  const reference = referenceOnlyRoots(roots)
  return { roots: roots.filter((root) => !reference.has(root)), skipped: roots.filter((root) => reference.has(root)).map((root) => ({ root, because: reference.get(root) })) }
}
export const dysiumProjectRoots = (options = {}) => discoverProjectRoots(options).roots

// Where one project stands against the setup, and what aligning would change.
export function projectPlane(root, { apply = false } = {}) {
  const hooks = alignProjectHooks(root, { apply })
  const naming = projectPrefix(root)
  let namingWritten = false
  if (!naming.declared && apply) {
    mkdirSync(join(root, ".desyium"), { recursive: true })
    writeFileSync(join(root, NAMING_FILE), `${JSON.stringify({ prefix: naming.prefix, declaredBy: "desyium project align", note: "Derived from the project folder; edit the prefix if it should read differently." }, null, 2)}\n`)
    namingWritten = true
  }
  return { root, hooks: { mode: hooks.mode, removedStale: hooks.removedStale, added: hooks.added, changed: hooks.changed, applied: Boolean(hooks.applied), backup: hooks.backup },
    naming: { prefix: naming.prefix, declared: naming.declared || namingWritten, written: namingWritten },
    overview: existsSync(join(root, "DYSIUM.md")),
    // DYSIUM.md is part of the setup: on 2026-12-08 ten of thirteen roots with
    // work ledgers had none a day after the overview shipped, and nothing said
    // so until someone ran a state-changing command there (DYI-2717949b007b).
    aligned: !hooks.changed && naming.declared && existsSync(join(root, "DYSIUM.md")) }
}

export async function alignProjects({ apply = false, home = homedir(), extraRoots = [], onlyRoots = null } = {}) {
  const { roots, skipped } = discoverProjectRoots({ home, extraRoots, onlyRoots })
  // A named root that is not a Dysium project is said, not silently dropped.
  const missing = (onlyRoots ?? []).map((root) => resolve(root)).filter((root) => !roots.includes(root) && !skipped.some((row) => row.root === root))
  for (const root of missing) skipped.push({ root, because: "named with --root but holds no .desyium records and starts no Dysium hook, so it is not a Dysium project" })
  const rows = skipped.map((row) => ({ ...row, skipped: true, aligned: false }))
  for (const root of roots) {
    try {
      const row = projectPlane(root, { apply })
      if (apply) { const written = await refreshOverview(root); row.overview = Boolean(written) || row.overview }
      rows.push(apply ? { ...row, aligned: true } : row)
    } catch (error) { rows.push({ root, aligned: false, error: error.message }) }
  }
  return { apply, projects: rows.length - skipped.length, aligned: rows.filter((row) => row.aligned).length, skipped: skipped.length, rows }
}
