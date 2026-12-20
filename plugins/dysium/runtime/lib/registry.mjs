import { homedir, platform } from "node:os"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { cp, mkdir, readdir } from "node:fs/promises"
import { catalogueRoot, packageRoot } from "./paths.mjs"
import { exists, readJson, writeJson } from "./io.mjs"

// =============================================================================
// region LAYERED REGISTRY STORAGE
// =============================================================================

export const registryKinds = Object.freeze(["components", "primitives", "recipes", "layouts", "form-layouts", "page-sets", "work-plans", "connections", "blocks", "themes"])

export const userDataRoot = () => {
  if (process.env.DESYIUM_DATA_DIR) return resolve(process.env.DESYIUM_DATA_DIR)
  if (platform() === "win32") return resolve(process.env.LOCALAPPDATA ?? homedir(), "Desyium")
  if (platform() === "darwin") return resolve(homedir(), "Library", "Application Support", "Desyium")
  return resolve(process.env.XDG_DATA_HOME ?? resolve(homedir(), ".local", "share"), "desyium")
}

export const registryRoot = (scope, projectRoot) => {
  if (scope === "builtin") return catalogueRoot
  if (scope === "user") return resolve(userDataRoot(), "registry")
  if (scope === "project") return resolve(projectRoot, ".desyium", "registry")
  throw new Error(`Unknown registry scope: ${scope}`)
}

// A component brings the siblings its own source imports. Read from the source,
// not listed in the record, so a new import can never leave a project that does
// not build (a calendar was shipped without the empty state it imports).
export const withRequiredComponents = (catalogue, ids) => {
  const all = new Set()
  const take = (id) => {
    if (all.has(id)) return
    all.add(id)
    const folder = catalogue.find((row) => row.id === id)?.bundledSource
    const root = folder && resolve(packageRoot, folder)
    if (!root || !existsSync(root)) return
    for (const file of readdirSync(root).filter((name) => /\.(vue|js|ts)$/.test(name))) for (const [, need] of readFileSync(resolve(root, file), "utf8").matchAll(/from\s+["']\.\.\/([a-z0-9-]+)\//g)) take(need)
  }
  ids.forEach(take)
  return [...all]
}

export const initializeUserRegistry = async () => {
  for (const kind of registryKinds) await mkdir(resolve(registryRoot("user"), kind), { recursive: true })
  return registryRoot("user")
}

export const recordPath = (scope, projectRoot, kind, id) => {
  assertKind(kind)
  if (scope === "builtin") throw new Error("The built-in registry is immutable. Use --scope user or --scope project.")
  return resolve(registryRoot(scope, projectRoot), kind, `${id}.json`)
}

export const sourceRoot = (scope, projectRoot, kind, id) => resolve(registryRoot(scope, projectRoot), "sources", kind, id)

export const loadLayeredRecords = async (projectRoot, kind) => {
  assertKind(kind)
  const base = await readJson(resolve(catalogueRoot, `${kind}.json`))
  const builtins = kind === "primitives" ? [...(base.primitives ?? []), ...(base.candidates ?? [])] : (base[kind] ?? [])
  const records = new Map(builtins.map((record) => [record.id, normalizeRecord(kind, { ...record, scope: "builtin" })]))
  const layeredArrays = Object.fromEntries(Object.entries(base).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, new Map(value.map((record) => [record.id, record]))]))
  for (const scope of ["user", "project"]) {
    for (const record of await loadScopeRecords(scope, projectRoot, kind)) {
      if (!isCollectionOnlyRecord(kind, record)) records.set(record.id, normalizeRecord(kind, { ...record, scope }))
      for (const [key, values] of Object.entries(record)) {
        if (!Array.isArray(values)) continue
        layeredArrays[key] ??= new Map()
        for (const value of values) if (value?.id) layeredArrays[key].set(value.id, { ...value, scope })
      }
    }
  }
  return { ...base, ...Object.fromEntries(Object.entries(layeredArrays).map(([key, values]) => [key, [...values.values()]])), [kind]: [...records.values()] }
}

const normalizeRecord = (kind, record) => kind === "blocks" && !record.public
  ? { ...record, public: `System${record.id.split("-").map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join("")}` }
  : record

const isCollectionOnlyRecord = (kind, record) => kind === "blocks"
  && Array.isArray(record.types)
  && Array.isArray(record.blocks)
  && !record.job
  && !record.source

export const installRecordSource = async ({ projectRoot, kind, record }) => {
  if (record.bundledSource && record.scope === "builtin") {
    const origin = resolve(packageRoot, record.bundledSource)
    const destination = resolve(projectRoot, record.projectSource ?? record.source?.replace(/^@\//, "src/"))
    if (!await exists(origin)) throw new Error(`${record.id}: bundled source is missing at ${origin}`)
    await cp(origin, destination, { recursive: true, force: true })
    return destination
  }
  if (!record.registrySource || !["user", "project"].includes(record.scope)) return null
  if (record.scope === "project") {
    const local = resolve(projectRoot, record.projectSource ?? record.source?.replace(/^@\//, "src/"))
    if (!await exists(local)) throw new Error(`${record.id}: project source is missing at ${local}`)
    return local
  }
  const origin = resolve(registryRoot(record.scope, projectRoot), record.registrySource)
  const destination = resolve(projectRoot, record.projectSource ?? record.source?.replace(/^@\//, "src/"))
  if (!await exists(origin)) throw new Error(`${record.id}: registry source is missing at ${origin}`)
  if (!await exists(destination)) await cp(origin, destination, { recursive: true })
  return destination
}

export const exportUserRegistry = async (destination) => {
  await initializeUserRegistry()
  const manifest = { schemaVersion: 1, exportedAt: new Date().toISOString(), source: "desyium-user-registry" }
  await mkdir(destination, { recursive: true })
  await cp(registryRoot("user"), resolve(destination, "registry"), { recursive: true, force: true })
  await writeJson(resolve(destination, "desyium-registry.json"), manifest)
  return destination
}

export const importUserRegistry = async (source, { force = false } = {}) => {
  if (!await exists(resolve(source, "desyium-registry.json"))) throw new Error("Import source is not a Desyium registry export.")
  await initializeUserRegistry()
  await mergeTree(resolve(source, "registry"), registryRoot("user"), force)
  return registryRoot("user")
}

const loadScopeRecords = async (scope, projectRoot, kind) => {
  const directory = resolve(registryRoot(scope, projectRoot), kind)
  if (!await exists(directory)) return []
  const files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort()
  return Promise.all(files.map((name) => readJson(resolve(directory, name))))
}

const mergeTree = async (source, destination, force) => {
  if (!await exists(source)) return
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = resolve(source, entry.name)
    const to = resolve(destination, entry.name)
    if (entry.isDirectory()) {
      await mkdir(to, { recursive: true })
      await mergeTree(from, to, force)
    } else if (force || !await exists(to)) {
      await mkdir(dirname(to), { recursive: true })
      await cp(from, to, { force: true })
    }
  }
}

const assertKind = (kind) => {
  if (!registryKinds.includes(kind)) throw new Error(`Unknown registry kind: ${kind}`)
}

// endregion LAYERED REGISTRY STORAGE
