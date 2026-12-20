import { randomUUID } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync } from "node:fs"
import { basename, resolve } from "node:path"
import { methodRoot, sharedRoot } from "./machine.mjs"
import { resolveProjectAuthority } from "./product-map-memory.mjs"
import { writeAtomicJson } from "./question-workflow-store.mjs"

// =============================================================================
// region REGISTER ENGINE
// =============================================================================

// One durable, lockable, two-scope record store shared by every Dysium bin: the
// issue register (problems) and the improvement register (ideas). A register is
// a definition, not a copy of this code: its folder, id prefixes, event fields
// and the transition that each event makes. Project scope lives in the project
// owner's .desyium/<folder>; shared scope lives in the Dysium platform project,
// so what one project learns reaches the next.

// Where the bins live is this computer's own (lib/machine.mjs).
export { methodRoot, sharedRoot }

const json = (path) => JSON.parse(readFileSync(path, "utf8"))

export function projectOwner(root) {
  const absolute = realpathSync(root)
  if (existsSync(resolve(absolute, ".desyium/project-authority.json")) || existsSync(resolve(absolute, ".desyium/product-map/manifest.json"))) {
    const authority = resolveProjectAuthority(absolute)
    return { root: realpathSync(authority.authorityRoot), id: authority.projectId }
  }
  return { root: absolute, id: basename(absolute) }
}

export function createRegister(definition) {
  const { noun, folder, sharedPrefix, projectPrefix, fields, optional, transition, legacy = () => [] } = definition
  const idPattern = new RegExp(`^(?:${sharedPrefix}|${projectPrefix})-[a-f0-9]{3,32}$`)

  const store = (root, { create = false } = {}) => {
    const base = realpathSync(root)
    const parent = resolve(base, ".desyium")
    if (existsSync(parent) && (realpathSync(parent) !== parent || !lstatSync(parent).isDirectory())) throw new Error("Project metadata must stay inside its owner")
    const directory = resolve(parent, folder)
    if (create) mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (existsSync(directory) && (realpathSync(directory) !== directory || !lstatSync(directory).isDirectory())) throw new Error(`${noun} directory must be inside the project owner`)
    return directory
  }

  const readOne = (directory, id) => {
    if (typeof id !== "string" || !idPattern.test(id)) throw new Error(`Invalid ${noun.toLowerCase()} ID`)
    const path = resolve(directory, id + ".json")
    if (!existsSync(path)) return null
    if (!lstatSync(path).isFile()) throw new Error(`${noun} file must be a regular file`)
    const record = json(path)
    if (record.schemaVersion !== 1 || record.id !== id || !Array.isArray(record.events)) throw new Error(`${noun} record is invalid`)
    return record
  }

  const readAt = (root) => {
    const directory = store(root)
    return existsSync(directory) ? readdirSync(directory).filter((name) => name.endsWith(".json") && idPattern.test(name.slice(0, -5)))
      .map((name) => readOne(directory, name.slice(0, -5))) : []
  }

  const read = (root, { shared = false, includeShared = false } = {}) => {
    const owner = projectOwner(root)
    const sharedDirectory = sharedRoot()
    const sharedView = shared || owner.root === sharedDirectory || owner.id === "dysium-platform"
    const rows = new Map()
    if ((sharedView || includeShared) && existsSync(sharedDirectory)) {
      for (const row of legacy()) if (sharedView || row.legacy.projectId === owner.id) rows.set(row.id, row)
      for (const row of readAt(sharedDirectory)) {
        if (sharedView || row.legacy?.projectId === owner.id || row.events.some((event) => event.projectId === owner.id && event.projectRoot === owner.root)) rows.set(row.id, row)
      }
    }
    if (!shared) for (const row of readAt(owner.root)) rows.set(row.id, row)
    return [...rows.values()].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.id.localeCompare(b.id))
  }

  const record = (root, type, input, { shared = false } = {}) => {
    if (!Object.hasOwn(fields, type) || !input || typeof input !== "object" || Array.isArray(input)) throw new Error(`Unsupported ${noun.toLowerCase()} event`)
    const details = {}
    for (const field of ["actor", ...fields[type], ...optional[type]]) {
      const value = input[field]
      if (value === undefined && optional[type].includes(field)) continue
      if (typeof value !== "string" || !value.trim() || value.length > 5000) throw new Error(`Supply ${noun.toLowerCase()} ${field} as text up to 5000 characters`)
      details[field] = value.trim()
    }
    const owner = projectOwner(root)
    const directory = store(shared ? sharedRoot() : owner.root, { create: true })
    const id = input.id ?? (shared ? `${sharedPrefix}-` : `${projectPrefix}-`) + randomUUID().replaceAll("-", "").slice(0, 12)
    if (typeof id !== "string" || !idPattern.test(id)) throw new Error(`Invalid ${noun.toLowerCase()} ID`)
    const lock = resolve(directory, id + ".lock")
    try { mkdirSync(lock, { mode: 0o700 }) }
    catch (error) { if (error.code === "EEXIST") throw new Error(`${noun} is being updated. Retry from the current record.`); throw error }
    try {
      let current = readOne(directory, id) ?? (shared ? legacy().find((row) => row.id === id) : null)
      const opening = definition.opening ?? "report"
      if (!current) {
        if (type !== opening || input.id) throw new Error(`${noun} does not exist. Omit id to ${opening} a new ${noun.toLowerCase()}.`)
        current = { schemaVersion: 1, id, scope: shared ? "shared" : "project", summary: details.summary, status: definition.initialStatus, events: [] }
      }
      const { status, eventType } = transition(current, type, details, owner)
      const at = new Date().toISOString()
      const event = { id: randomUUID(), type: eventType, at, projectId: owner.id, projectRoot: owner.root, ...details }
      const result = { ...current, schemaVersion: 1, status, updatedAt: at, events: [...current.events, event] }
      writeAtomicJson(resolve(directory, id + ".json"), result)
      return result
    } finally { rmdirSync(lock) }
  }

  return { noun, folder, idPattern, read, record, store }
}

// endregion REGISTER ENGINE
