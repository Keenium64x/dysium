import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { exists } from "./io.mjs"
import { basename, relative, resolve, sep, isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"
import { resolveInside } from "./paths.mjs"
import { loadPublishedProductMap } from "./page-responsibility.mjs"

// =============================================================================
// region ARTIFACT EVIDENCE
// =============================================================================

// Every plan station declares the `artifact` it builds, and until now nothing
// compared that declaration to the project. Measured across four projects: 87
// closed stations, of which 13 claimed an artifact whose own directory does not
// exist. A live project's `logic-contract` and `architecture-proof` each closed with
// 418 lines of real contract thinking written into LOGIC_CONTRACTS.md and
// BOUNDARY_CONTRACT.md — good work, in a markdown file no validator reads,
// while `.desyium/business-logic/` and `.desyium/proofs/` were never created.
//
// That is the shape of the whole complaint: the system is built and the work
// goes somewhere the system cannot see. Prose beside the machine always looks
// like progress and never participates in a check.
//
// So an artifact kind maps to where Desyium itself writes that artifact, and a
// station claiming to have built one is asked to point at it. The paths here
// are not a new convention: each mirrors the `*Path` helper in the module that
// owns that artifact, so a drift between the two is a bug in one place.
export const ARTIFACT_HOMES = Object.freeze({
  brief: { path: ".desyium/brief.json", kind: "file", owner: "desyium brief create" },
  moodboard: { path: ".desyium/moodboard.json", kind: "file", owner: "desyium moodboard create" },
  theme: { path: ".desyium/brand.json", kind: "file", owner: "desyium brand create" },
  intent: { path: ".desyium/intents", kind: "dir", owner: "desyium intent plan" },
  logic: { path: ".desyium/business-logic", kind: "dir", owner: "desyium logic contract" },
  proof: { path: ".desyium/proofs", kind: "dir", owner: "desyium proof workbook" },
  page: { path: ".desyium/pages", kind: "dir", owner: "desyium page plan" },
  doctype: { path: ".desyium/modules", kind: "dir", owner: "desyium intent module" },
  service: { path: ".desyium/frappe", kind: "dir", owner: "desyium frappe scaffold" },
  // A context packet is what acceptance is judged against, so its absence is
  // why a later leg judges against memory instead.
  audit: { path: ".desyium/context", kind: "dir", owner: "desyium context compile" },
})

// Deliberately NOT mapped, with the reason, because an unexplained omission
// reads as an oversight and gets "fixed" into a false check:
//
//   css, tokens      - generated into the app's style directory, which the
//                      project configures; doctor already proves the theme
//                      reached the generated CSS.
//   component,
//   primitive,
//   surface, block   - live in the registry and the app's source tree, and
//                      `desyium registry check` already fails on an owner that
//                      is selected and absent. A second weaker check here would
//                      disagree with it.
//   experience,
//   motion,
//   transition       - selected from the catalogue rather than written to the
//                      project, and a station may legitimately decline one;
//                      `declined` already records that.
//   validation,
//   contribution     - their output is the evidence sentence and the gate
//                      verdict themselves, which have their own checks.
//   system           - the system blueprint and the code realising each of
//                      its elements live in the published product map, which
//                      is found through the project authority and may sit
//                      outside this folder; the station's systemStep check
//                      reads that map and refuses the close until its step is
//                      done (lib/product-map-blueprint.mjs systemStepRefusal).
export const UNMAPPED_ARTIFACTS = Object.freeze([
  "css", "tokens", "component", "primitive", "surface", "block",
  "experience", "motion", "transition", "validation", "contribution", "system",
])

// Generated scaffolding is not evidence that a station did its work.
//
// Found by trying to clear a live project's four unproduced artifacts and watching the
// audit go to zero on fiction. `desyium intent modules` inferred seven doctypes
// from the prompt — "<Project> Setting", "<Project> Event", "<Project> Lead" — with
// ZERO overlap against the app's real eleven, and `data-ownership` would have
// closed citing them. The station's own evidence names nine real facts and
// their owners; the generated file names none of them.
//
// The generators mark their own output honestly: a doctype inferred from a
// prompt carries `source: "intent-inference"`, and a Frappe scaffold carries
// `status: "scaffold"` with the rule "A generated scaffold is not implemented
// business logic". So the check reads those markers rather than guessing. An
// artifact that is entirely inferred satisfies nothing; one a person has
// shaped does.
const INFERRED_MARKERS = [
  /"authored"\s*:\s*false/,
  /"source"\s*:\s*"intent-inference"/,
  /"status"\s*:\s*"scaffold"/,
]

const looksEntirelyInferred = async (path) => {
  try {
    const text = await readFile(path, "utf8")
    if (!INFERRED_MARKERS.some((marker) => marker.test(text))) return false
    // A file that carries the marker AND no human-authored counterpart is
    // scaffolding. One that has been edited since generation keeps a marker on
    // the untouched rows, so the presence of any non-inferred source means a
    // person has been in it.
    if (/"authored"\s*:\s*true/.test(text)) return false
    return !/"source"\s*:\s*"(?!intent-inference)/.test(text)
  } catch {
    return false
  }
}

const countEntries = async (path) => {
  try {
    const entries = await readdir(path)
    return entries.filter((entry) => !entry.startsWith(".")).length
  } catch {
    return 0
  }
}

const owningPackageRoot = resolve(fileURLToPath(new URL("..", import.meta.url)))
const inside = (root, target) => {
  const path = relative(root, target)
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

const packageMechanismEvidence = async (projectRoot, station, base) => {
  const declared = station.artifacts ?? []
  const receipts = declared.filter(row => basename(row.path ?? "") === "IMPLEMENTATION_RECEIPT.json")
  if (!receipts.length) return { ...base, checkable: true, satisfied: false, reason: "IMPLEMENTATION_RECEIPT.json is not declared as a station artifact" }
  if (receipts.length !== 1) return { ...base, checkable: true, satisfied: false, reason: "Exactly one IMPLEMENTATION_RECEIPT.json must be declared" }
  try {
    // The receipt names the distribution whose commits it binds. Two trees hold
    // this CLI: the one running this check and the launcher the hooks were
    // installed with (DESYIUM_OWNER_ROOT). A receipt Codex wrote from the
    // launcher is not unproduced because Claude audits from the recovery tree;
    // the audit read "packageRoot is not the distribution that owns this
    // check" for a station that had closed correctly. Either tree is the owner;
    // the git checks below still run against the tree the receipt names.
    const receiptPath = resolveInside(projectRoot, receipts[0].path)
    const candidateOwners = [owningPackageRoot, process.env.DESYIUM_OWNER_ROOT].filter(Boolean)
    const owners = await Promise.all(candidateOwners.map(async root => { try { return resolve(await realpath(root)) } catch { return null } }))
    const receiptRoot = resolve(await realpath(projectRoot))
    const actualReceipt = resolve(await realpath(receiptPath))
    if (!inside(receiptRoot, actualReceipt)) throw new Error("receipt resolves outside the project root")
    const receipt = JSON.parse(await readFile(actualReceipt, "utf8"))
    if (receipt.kind !== "desyium-package-mechanism") throw new Error("receipt kind must be desyium-package-mechanism")
    if (!/^[a-f0-9]{40}$/.test(receipt.baselineCommit ?? "") || !/^[a-f0-9]{40}$/.test(receipt.candidateCommit ?? "")) throw new Error("receipt needs 40-character baselineCommit and candidateCommit values")
    // Closing and auditing ask different questions. At close the candidate is
    // the package as it stands: HEAD, a clean tree, the files on disk. A
    // station already closed is audited later, after other commits, often from
    // the canonical tree a task worktree was merged into and then removed. The
    // close-time test read every such receipt as unproduced the moment anything
    // else was committed (measured 2026-12-08: both mechanism-repair receipts in
    // WebsiteDevPipeline). For a closed station the question is whether the
    // candidate landed: an owning tree whose history contains it, with the
    // files hashed as they were at that commit.
    const landed = station.status === "complete"
    const gitIn = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    const holdsCandidate = (root) => { try { gitIn(root, ["merge-base", "--is-ancestor", receipt.candidateCommit, "HEAD"]); return true } catch { return false } }
    let owner = null
    try { owner = resolve(await realpath(receipt.packageRoot)) } catch { owner = null }
    if (!owners.includes(owner)) owner = landed ? owners.filter(Boolean).find(holdsCandidate) ?? null : null
    if (!owner) throw new Error("receipt packageRoot is not the distribution that owns this check")
    const manifest = JSON.parse(await readFile(resolve(owner, "package.json"), "utf8"))
    if (manifest.name !== "@keenium86x/desyium" || manifest.bin?.desyium !== "bin/desyium.mjs") throw new Error("owning distribution is not the Desyium CLI package")
    const git = args => gitIn(owner, args)
    if (landed) {
      if (!holdsCandidate(owner)) throw new Error("candidateCommit is not in the owning package's history")
    } else if (git(["rev-parse", "HEAD"]).trim() !== receipt.candidateCommit) throw new Error("package HEAD does not equal candidateCommit")
    git(["merge-base", "--is-ancestor", receipt.baselineCommit, receipt.candidateCommit])
    const changed = git(["diff", "--name-only", "--diff-filter=ACMRT", "-z", `${receipt.baselineCommit}...${receipt.candidateCommit}`]).split("\0").filter(Boolean).sort()
    const files = receipt.files
    if (!Array.isArray(files) || !files.length || !files.some(row => row.path?.endsWith(".mjs"))) throw new Error("receipt files must include at least one changed .mjs source file")
    const receiptFiles = files.map(row => row.path).sort()
    if (new Set(receiptFiles).size !== receiptFiles.length || JSON.stringify(receiptFiles) !== JSON.stringify(changed)) throw new Error("receipt file paths do not exactly match the package commit diff")
    for (const row of files) {
      if (!/^[a-f0-9]{64}$/.test(row.sha256 ?? "")) throw new Error(`invalid SHA-256 for ${row.path}`)
      if (landed) {
        let content
        try { content = execFileSync("git", ["show", `${receipt.candidateCommit}:${row.path}`], { cwd: owner, stdio: ["ignore", "pipe", "pipe"] }) } catch { throw new Error(`source is missing at candidateCommit: ${row.path}`) }
        if (createHash("sha256").update(content).digest("hex") !== row.sha256) throw new Error(`source SHA-256 differs from receipt: ${row.path}`)
        continue
      }
      const actual = resolveInside(owner, row.path)
      let resolved
      try { resolved = resolve(await realpath(actual)) } catch { throw new Error(`source is missing, not a regular file, or escapes the package root: ${row.path}`) }
      if (!inside(owner, resolved) || !(await stat(resolved)).isFile()) throw new Error(`source is missing, not a regular file, or escapes the package root: ${row.path}`)
      const hash = createHash("sha256").update(await readFile(resolved)).digest("hex")
      if (hash !== row.sha256) throw new Error(`source SHA-256 differs from receipt: ${row.path}`)
    }
    if (!landed && git(["status", "--porcelain", "--untracked-files=no"]).trim()) throw new Error("package working tree has modified or deleted tracked files outside the committed candidate")
    return { ...base, checkable: true, satisfied: true, found: files.length + 1,
      home: actualReceipt, owner, paths: [...receiptFiles.map(path => resolve(owner, path)), actualReceipt],
      reason: landed
        ? `candidate ${receipt.candidateCommit} is in ${owner}'s history, descended from ${receipt.baselineCommit}; receipt matches ${files.length} changed source file(s) at that commit`
        : `package HEAD ${receipt.candidateCommit} is descended from ${receipt.baselineCommit}; receipt matches ${files.length} changed source file(s)` }
  } catch (error) {
    return { ...base, checkable: true, satisfied: false, reason: error.message }
  }
}

// What the published plan itself holds. A project planned with the system or
// website builder keeps its description, doctypes and pages there, and asking
// it for .desyium/pages or .desyium/modules too is asking for the same thing
// to be written down twice.
const PLANNED = {
  intent: ["description of what it is and who it is for", (map) => map.system?.people?.length || map.system?.website?.message ? 1 : 0],
  doctype: ["planned doctypes", (map) => map.system?.doctypes?.length ?? 0],
  page: ["planned pages", (map) => (map.system?.pages?.length ?? 0) + (map.system?.website?.pages?.length ?? 0)],
}
const plannedEvidence = (projectRoot, artifact) => {
  if (!PLANNED[artifact]) return null
  const published = loadPublishedProductMap(projectRoot), [what, count] = PLANNED[artifact], found = published ? count(published.map) : 0
  return found ? { found, reason: `${found} ${what} in map revision ${published.revision}` } : null
}

// Reports rather than throws, so a caller can show the whole picture instead of
// the first problem. `satisfied` is true when the artifact is present, when the
// kind is deliberately unmapped, and when the station declined to produce one.
export const inspectArtifactEvidence = async (projectRoot, station) => {
  const artifact = station?.artifact ?? null
  const home = ARTIFACT_HOMES[artifact]
  const base = { artifact, home: home?.path ?? null, owner: home?.owner ?? null, found: null }
  if (station?.planId === "system-repair" && station.id === "mechanism-repair" && artifact === "logic"
    && (station.artifacts ?? []).some(row => basename(row.path ?? "") === "IMPLEMENTATION_RECEIPT.json")) {
    return packageMechanismEvidence(projectRoot, station, base)
  }
  // These registered stations observe an existing mechanism and judge its
  // authored contract. Requiring a generated app intent would fabricate a
  // consumer artifact to close a package investigation. Evidence, phases,
  // principles and any declared artifact paths are still checked by the ledger.
  if (station?.planId === "system-repair" && artifact === "intent"
    && ["failure-reproduction", "authored-contract", "blast-radius"].includes(station.id)) {
    return { ...base, checkable: false, satisfied: true, reason: "registered system-repair observation uses its recorded evidence" }
  }
  // Intake partitions a complaint; its four stations declare `intent` but
  // produce a problem list, its extent, options and a route, recorded as items
  // and a declared artifact file, never a generated app intent. Measured
  // 2026-10-20 on a live project's intake: problem-extent, fully cycled with six
  // evidenced items and its artifact declared, was refused for a missing
  // .desyium/intents. The declared artifact paths are still checked by the CLI.
  if (station?.planId === "problem-intake" && artifact === "intent") {
    return { ...base, checkable: false, satisfied: true, reason: "intake station records problems as items and a declared artifact, not a generated app intent" }
  }
  if (!home) return { ...base, checkable: false, satisfied: true, reason: "artifact has no single canonical home" }
  if (station?.declined) return { ...base, checkable: true, satisfied: true, reason: "station recorded a decline" }

  const planned = plannedEvidence(projectRoot, artifact)
  if (planned) return { ...base, home: "the published plan", owner: "desyium product blueprint fill", checkable: true, satisfied: true, ...planned }
  const path = resolveInside(projectRoot, home.path)
  if (!await exists(path)) {
    return { ...base, checkable: true, satisfied: false, found: 0, reason: `${home.path} does not exist` }
  }
  if (home.kind === "file") return { ...base, checkable: true, satisfied: true, found: 1, reason: `${home.path} is present` }

  const found = await countEntries(path)
  if (!found) return { ...base, checkable: true, satisfied: false, found: 0, reason: `${home.path} is empty` }

  const entries = (await readdir(path, { withFileTypes: true, recursive: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
  const inferredOnly = []
  for (const entry of entries) {
    if (await looksEntirelyInferred(resolve(entry.parentPath ?? path, entry.name))) inferredOnly.push(entry.name)
  }
  if (entries.length > 0 && inferredOnly.length === entries.length) {
    return {
      ...base,
      checkable: true,
      satisfied: false,
      found,
      reason: `${home.path} holds only generated scaffolding (${inferredOnly.length} file(s) marked as inferred from the prompt, nothing authored)`,
    }
  }
  return {
    ...base,
    checkable: true,
    satisfied: true,
    found,
    reason: `${home.path} holds ${found} file(s)`,
  }
}

// endregion ARTIFACT EVIDENCE
