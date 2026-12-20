#!/usr/bin/env node
// Starts Dysium from wherever this skill was put: the runtime beside it in a
// plugin, the copy packed into the skill, an installed package, or the command
// already on this computer. `dysium.mjs --where` says which.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url)), skill = resolve(here, "..")
const entry = (folder) => { const path = join(folder, "bin/desyium.mjs"); return existsSync(path) ? path : null }

// A skill uploaded on its own carries the runtime as one packed file, unpacked
// once for each version.
function unpacked() {
  const packed = join(skill, "runtime.tgz")
  if (!existsSync(packed)) return null
  const version = readFileSync(join(skill, "runtime.version"), "utf8").trim(), home = join(process.env.HOME || homedir(), ".desyium/runtime"), folder = join(home, version)
  if (!entry(folder)) {
    const half = `${folder}.${process.pid}`
    mkdirSync(half, { recursive: true })
    execFileSync("tar", ["-xzf", packed, "-C", half])
    try { renameSync(half, folder) } catch { rmSync(half, { recursive: true, force: true }) }
  }
  return entry(folder)
}

const major = Number(process.versions.node.split(".")[0])
if (major < 20) { console.error(`Dysium needs Node 20 or newer; this is ${process.version}.`); process.exit(1) }
const found = entry(resolve(skill, "../../runtime")) ?? entry(resolve(skill, "../..")) ?? unpacked()
const args = process.argv.slice(2)
if (args[0] === "--where") { console.log(found ?? "the desyium command on this computer"); process.exit(0) }
const run = found ? spawnSync(process.execPath, [found, ...args], { stdio: "inherit" }) : spawnSync("desyium", args, { stdio: "inherit", shell: process.platform === "win32" })
if (run.error) { console.error("Dysium was not found beside this skill, and there is no desyium command on this computer. Install the Dysium plugin, or the package."); process.exit(1) }
process.exit(run.status ?? 1)
