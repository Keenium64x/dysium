// What is true of this computer and of no other: where the operating method,
// the shared bins and the project store are, and which knowledge connectors
// exist. It is ~/.desyium/config.json, written by `desyium install`; an
// environment variable wins over it, and the defaults are folders under
// ~/.desyium. Nothing that ships may name a person's folders: until 2026-12-20
// five modules each carried the author's own paths as their default, so
// Dysium ran on one computer. `desyium release check` refuses it now.

import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"

export const machineHome = () => resolve(process.env.HOME || homedir(), ".desyium")
export const machineConfigPath = () => resolve(machineHome(), "config.json")
export const machine = () => {
  if (!existsSync(machineConfigPath())) return {}
  try { return JSON.parse(readFileSync(machineConfigPath(), "utf8")) } catch (error) { throw new Error(`${machineConfigPath()} cannot be read: ${error.message}`) }
}
const list = (value) => Array.isArray(value) ? value : []

export const methodRoot = () => process.env.DESYIUM_METHOD_ROOT || machine().methodRoot || resolve(machineHome(), "method")
// The shared Dysium project, where DYS- issues and DYI- improvements live.
export const sharedRoot = () => process.env.DESYIUM_SHARED_ROOT || machine().sharedRoot || resolve(machineHome(), "shared")
export const projectRegistry = () => process.env.DESYIUM_PROJECT_REGISTRY || machine().projectRegistry || resolve(machineHome(), "projects")
// The router documents to hold to the method: this machine's own, and any copy
// another agent reads.
export const methodRoots = (env = process.env) => [env.DESYIUM_WORKING_METHOD, methodRoot(), ...list(machine().methodCopies)].filter(Boolean)
// The names of the products built here, so a rule one of them owns is never
// promoted into the rules every project follows.
export const projectNames = () => list(machine().projectNames)
// The connectors a planning worker may read, where this computer has them.
export const connectors = (catalogue) => {
  const { knowledgeLibrary, quant } = machine()
  return { library: knowledgeLibrary?.url ? { ...catalogue, ...knowledgeLibrary } : null, quant: quant?.python ? { ...catalogue.quant, ...quant, homes: list(quant.homes) } : null }
}
