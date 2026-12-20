// DYSIUM-tree.html: the Dysium workspace's own view of one project.
//
// the owner, 2026-12-15: "I know the tree file you are using is bullshit because
// it should look like the one here [Dysium Workspace.html]. Its not a dropdown
// tree". The tree page is therefore not rendered here. It is the workspace
// snapshot (lib/product-workspace.mjs, writeProductWorkspaceSnapshot) scoped
// to this one project: the same Project map of capability nodes and
// connectors, with focus branch, entire tree, zoom and fit, each node opening
// its contract, plus the Work and Problems views. One viewer, one owner.
//
// The export reads the published product map and the ledgers, which takes
// about half a minute for a large map in a synced folder, so an overview write only
// schedules it: a detached process rewrites the page when the records it
// reads have changed since the last write, and swaps it in whole.

import { execFileSync, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

export const TREE_HTML_FILE = "DYSIUM-tree.html"
const STATE_FILE = ".desyium/tree-page.json"
const LOCK_FILE = ".desyium/tree-page.lock"
// When the page was last opened for the user: what the end-of-turn check reads.
export const TREE_OPENED_FILE = ".desyium/tree-opened.json"
const LOCK_STALE_MS = 10 * 60 * 1000

const readJson = (path) => { try { return JSON.parse(readFileSync(path, "utf8")) } catch { return null } }
const stamp = (path) => { try { const s = statSync(path); return `${path}:${s.size}:${Math.trunc(s.mtimeMs)}` } catch { return `${path}:-` } }
const files = (dir) => { try { return readdirSync(dir).filter((name) => name.endsWith(".json")).sort().map((name) => resolve(dir, name)) } catch { return [] } }

const authorityOf = (root) => {
  const authority = readJson(resolve(root, ".desyium/project-authority.json"))?.authorityRoot
  return authority && resolve(authority) !== resolve(root) && existsSync(authority) ? resolve(authority) : null
}

// What the workspace reads for this project: its product map manifest (here
// or at the authority root its locator names), its work ledgers and its
// question work. A change to any of them changes the signature.
export function treePageSignature(root) {
  const roots = [resolve(root)]
  const authority = authorityOf(root)
  if (authority) roots.push(authority)
  const parts = roots.flatMap((base) => [
    stamp(resolve(base, ".desyium/product-map/manifest.json")),
    stamp(resolve(base, ".desyium/new-project.json")),
    ...files(resolve(base, ".desyium/work")).map(stamp),
    ...files(resolve(base, ".desyium/question-workflow")).map(stamp),
  ])
  // The viewer is part of the page: a changed workspace makes an old page stale.
  for (const asset of ["workspace.mjs", "workspace.css"]) parts.push(createHash("sha256").update(readFileSync(resolve(import.meta.dirname, "../assets/workspace", asset))).digest("hex"))
  return createHash("sha256").update(parts.join("\n")).digest("hex")
}

// Writes the page now: the workspace export to a temporary file, then a
// rename over DYSIUM-tree.html so a reader never sees half a page.
export async function writeTreePage(root) {
  const { writeProductWorkspaceSnapshot } = await import("./product-workspace.mjs")
  const target = resolve(root, TREE_HTML_FILE)
  const temporary = resolve(root, `.desyium/tree-page-${process.pid}-${Date.now()}.html`)
  const signature = treePageSignature(root)
  try {
    await writeProductWorkspaceSnapshot({ projects: [{ root: resolve(root) }], path: temporary })
    renameSync(temporary, target)
  } finally {
    rmSync(temporary, { force: true })
  }
  // The project folder beside the map has the same page under the same name; a
  // copy left behind there is an old plan handed over as the current one.
  const authority = authorityOf(root)
  if (authority) copyFileSync(target, resolve(authority, TREE_HTML_FILE))
  writeFileSync(resolve(root, STATE_FILE), `${JSON.stringify({ signature, writtenAt: new Date().toISOString() }, null, 2)}\n`)
  return target
}

export const treePageIsCurrent = (root) => existsSync(resolve(root, TREE_HTML_FILE)) && readJson(resolve(root, STATE_FILE))?.signature === treePageSignature(root)

// the owner, 2026-12-18 and again 2026-12-19: the tree opens in Chrome. A link
// cannot do it (Windows hands .html and http links to the default browser,
// which is Edge), so Dysium starts Chrome itself. From WSL a Windows program
// is started through /init, which works even when the .exe registration that
// lets a shell run one directly has been lost.
const CHROMES = ["/mnt/c/Program Files/Google/Chrome/Application/chrome.exe", "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe"]
export function chromeAddress(path, { distro = process.env.WSL_DISTRO_NAME ?? "Ubuntu-22.04" } = {}) {
  const drive = resolve(path).match(/^\/mnt\/([a-z])\/(.*)$/)
  const encoded = (value) => pathToFileURL(`/${value}`).href.slice("file:///".length)
  return drive ? `file:///${drive[1].toUpperCase()}:/${encoded(drive[2])}` : `file://wsl.localhost/${distro}/${encoded(resolve(path).slice(1))}`
}

export function openInChrome(path, { chromes = CHROMES, launcher = "/init", sockets = [process.env.WSL_INTEROP, "/run/WSL/2_interop", "/run/WSL/1_interop"], run = execFileSync } = {}) {
  if (!existsSync(path)) throw new Error(`There is no page at ${path} to open`)
  const chrome = chromes.find((candidate) => existsSync(candidate)), address = chromeAddress(path)
  if (!chrome) throw new Error(`Google Chrome is not installed where Dysium looks for it, so the page was not opened: ${address}`)
  let failure
  for (const socket of [...new Set(sockets.filter((candidate) => candidate && existsSync(candidate)))]) {
    // Chrome hands the page to the window already open and exits at once; when
    // it starts the first window it stays, which is a success too.
    try { run(launcher, [chrome, chrome, address], { cwd: "/mnt/c", env: { ...process.env, WSL_INTEROP: socket }, stdio: ["ignore", "ignore", "pipe"], timeout: 15000 }); return address }
    catch (error) { if (error.code === "ETIMEDOUT") return address; failure = error }
  }
  throw new Error(`Chrome was not opened (${failure?.message?.split("\n")[0] ?? "no WSL connection to Windows was found"}). The page is ${address}`)
}

// Called by every overview write. Returns at once; the page is rewritten in
// a detached process only when its inputs changed, and one write at a time.
export function scheduleTreePage(root, { bin = resolve(import.meta.dirname, "../bin/desyium.mjs") } = {}) {
  const lock = resolve(root, LOCK_FILE)
  if (treePageIsCurrent(root)) return { scheduled: false, reason: "unchanged" }
  if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs < LOCK_STALE_MS) return { scheduled: false, reason: "already writing" }
  if (process.env.DESYIUM_TREE_PAGE === "off") return { scheduled: false, reason: "disabled" }
  writeFileSync(lock, String(process.pid))
  const child = spawn(process.execPath, [bin, "overview", "tree", "--cwd", resolve(root), "--release-lock"], { detached: true, stdio: "ignore" })
  child.unref()
  return { scheduled: true }
}

export function handOverTreePage(root, path, options) {
  const address = openInChrome(path, options)
  writeFileSync(resolve(root, TREE_OPENED_FILE), `${JSON.stringify({ openedAt: new Date().toISOString(), address }, null, 2)}\n`)
  return address
}

export const releaseTreePageLock = (root) => rmSync(resolve(root, LOCK_FILE), { force: true })
