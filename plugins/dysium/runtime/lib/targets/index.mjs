import { readdir, readFile, writeFile, mkdir } from "node:fs/promises"
import { createHash } from "node:crypto"
import { dirname, relative, resolve } from "node:path"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { assetRoot, catalogueRoot, resolveInside } from "../paths.mjs"
import { copyOwnedFile, exists, readJson, writeJson, writeOwnedFile } from "../io.mjs"
import { findConfig, loadConfig } from "../config.mjs"
import { buildFrappeBackendBlueprint, buildIntentContract, frappeBackendPath, saveFrappeBackendBlueprint, saveIntentContract } from "../intent.mjs"
import { plannedBackend } from "../frappe.mjs"
import { buildDataContract, validateDataContract } from "./data-contract.mjs"

import { loadDesignTokens } from "./design-tokens.mjs"

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")

// =============================================================================
// region STACK TARGET ROUTING
// =============================================================================

// Routes a project to its ui, data and server targets and runs them over the
// same stack-free context. The decision is made once here; no generator
// branches on framework. See Projects/WebsiteDevPipeline/architecture/STACK_TARGETS.md.

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const KINDS = ["ui", "data", "server", "deploy"]

export const loadTargets = () => readJson(resolve(catalogueRoot, "targets.json"))

// Which owner realises each target. The registry's rule reads as if every
// target were one module under lib/targets/, and a map review of
// a portfolio project found its map treating vue-vite that way although no
// lib/targets/vue-vite.mjs exists: its output comes from the existing
// generators the record names as owner (DYI-bdc6441055ba). The product
// exploration packet carries this table so a planner cannot assume a module.
const targetModulePath = (module) => fileURLToPath(new URL(module, import.meta.url))
export const targetRealisations = (catalogue) => (catalogue?.targets ?? []).map((target) => {
  const module = target.module && target.module !== "existing" ? targetModulePath(target.module) : null
  return { id: target.id, kind: target.kind, status: target.status ?? null, module: module && existsSync(module) ? module : null,
    realisedBy: module ? `${target.export} in ${module}` : target.owner ?? (target.kind === "data" ? `the data contract, through the ui and server targets that name ${target.id}` : "no owner named") }
})

export const validateTargets = (catalogue) => {
  const errors = []
  const ids = new Set()
  for (const target of catalogue?.targets ?? []) {
    if (!idPattern.test(target.id ?? "")) errors.push(`target id ${target.id} must be kebab-case`)
    if (ids.has(target.id)) errors.push(`duplicate target ${target.id}`)
    ids.add(target.id)
    if (!KINDS.includes(target.kind)) errors.push(`${target.id}: kind must be ${KINDS.join(", ")}`)
    if (target.kind !== "data" && !target.module) errors.push(`${target.id}: ui and server targets name a module`)
    if (target.module && target.module !== "existing" && !target.export) errors.push(`${target.id}: a module target names its export`)
    if (target.module && target.module !== "existing" && !existsSync(targetModulePath(target.module))) errors.push(`${target.id}: module ${target.module} does not exist under lib/targets`)
    if (target.module === "existing" && !target.owner) errors.push(`${target.id}: a target realised by existing generators names the owner that realises it`)
  }
  for (const target of catalogue?.targets ?? []) {
    for (const ref of [...(target.data ?? []), ...(target.requires ?? []), ...(target.deploy ?? [])]) if (!ids.has(ref)) errors.push(`${target.id}: unknown target ${ref}`)
  }
  return errors
}

const matches = async (root, detect = {}) => {
  const files = new Set(await readdir(root).catch(() => []))
  const has = (pattern) => pattern.includes("*") ? [...files].some((file) => new RegExp(`^${pattern.replace(/\./g, "\\.").replace(/\*/g, ".*")}$`).test(file)) : files.has(pattern)
  if (!(detect.files ?? []).every(has)) return false
  if ((detect.absent ?? []).some(has)) return false
  if (detect.configFiles && !detect.configFiles.some(has)) return false
  if (detect.packages) {
    const pkg = await readJson(resolve(root, "package.json")).catch(() => ({}))
    const packages = { ...pkg.dependencies, ...pkg.devDependencies }
    if (!detect.packages.every((name) => packages[name])) return false
  }
  return true
}

// A planning root (a registered project or its .desyium/intake) holds no
// source files to detect from, so it may declare its stack in
// .desyium/stack.json. Read from the root, then from the project root an
// intake folder belongs to.
const readStackDeclaration = async (root) => {
  const candidates = [root]
  if (root.endsWith(`${"/"}.desyium/intake`)) candidates.push(resolve(root, "../.."))
  for (const candidate of candidates) {
    const path = resolve(candidate, ".desyium/stack.json")
    if (await exists(path)) return { stack: await readJson(path), path }
  }
  return null
}

// Flags win, then desyium.config.json `stack`, then .desyium/stack.json, then the project's own files.
export const resolveTargets = async (projectRoot, { ui, data, server, deploy, platform } = {}) => {
  const root = resolve(projectRoot)
  const catalogue = await loadTargets()
  const configInfo = await findConfig(root)
  const declared = await readStackDeclaration(root)
  const fromConfig = configInfo ? (await loadConfig(root)).stack ?? null : null
  const configured = fromConfig ?? declared?.stack ?? {}
  const configuredFrom = fromConfig ? "desyium.config.json stack" : declared ? declared.path : null
  const byKind = (kind) => catalogue.targets.filter((target) => target.kind === kind)
  let uiTarget = ui ?? configured.ui ?? null
  let reason = ui ? "flag" : configured.ui ? `${configuredFrom} ui` : null
  if (!uiTarget) for (const target of byKind("ui")) if (await matches(root, target.detect)) { uiTarget = target.id; reason = `detected ${(target.detect.files ?? []).join(", ")}`; break }
  const uiRecord = catalogue.targets.find((target) => target.id === uiTarget && target.kind === "ui") ?? null
  if (uiTarget && !uiRecord) throw new Error(`Unknown ui target ${uiTarget}. Known: ${byKind("ui").map((target) => target.id).join(", ")}`)
  const dataTarget = data ?? configured.data ?? uiRecord?.data?.[0] ?? null
  if (dataTarget && uiRecord && !uiRecord.data.includes(dataTarget)) throw new Error(`${uiRecord.id} does not pair with data target ${dataTarget}. It pairs with: ${uiRecord.data.join(", ")}`)
  const dataRecord = catalogue.targets.find((target) => target.id === dataTarget && target.kind === "data") ?? null
  const serverTarget = server ?? configured.server ?? (dataRecord?.requires ?? []).find((id) => catalogue.targets.find((target) => target.id === id)?.kind === "server") ?? null
  const deployTarget = deploy ?? configured.deploy ?? null
  const deployRecord = deployTarget ? catalogue.targets.find((target) => target.id === deployTarget && target.kind === "deploy") ?? null : null
  if (deployTarget && !deployRecord) throw new Error(`Unknown deploy target ${deployTarget}. Known: ${byKind("deploy").map((target) => target.id).join(", ")}`)
  if (deployRecord && uiRecord && !(uiRecord.deploy ?? []).includes(deployRecord.id)) throw new Error(`${uiRecord.id} does not deploy to ${deployRecord.id}. It deploys to: ${(uiRecord.deploy ?? []).join(", ") || "nothing yet"}`)
  return {
    projectRoot: root,
    ui: uiRecord ? { id: uiRecord.id, reason, status: uiRecord.status } : { id: null, reason: "no ui target matched; pass --ui or set desyium.config.json stack.ui" },
    data: dataRecord ? { id: dataRecord.id } : { id: null },
    server: serverTarget ? { id: serverTarget } : { id: null },
    deploy: deployRecord ? { id: deployRecord.id } : { id: null },
    options: { appModule: configured.appModule ?? null, serverRoot: configured.serverRoot ?? null, extra: { platform: platform ?? configured.platform ?? undefined, webRoot: configured.webRoot ?? undefined, publish: configured.publish ?? undefined, nodeVersion: configured.nodeVersion ?? undefined, fonts: Array.isArray(configured.fonts) ? configured.fonts.map((font) => ({ ...font, file: typeof font?.file === "string" ? resolve(root, font.file) : font?.file })) : undefined, supabaseAccess: configured.supabaseAccess ?? {}, supabaseMigration: configured.supabaseMigration ?? null } },
  }
}

const loadTheme = async (themeId) => {
  if (!themeId) return null
  const themes = (await readJson(resolve(catalogueRoot, "themes.json"))).themes
  const theme = themes.find((record) => record.id === themeId)
  if (!theme) throw new Error(`Unknown theme ${themeId}`)
  return theme
}

// The data contract comes from the saved backend blueprint, or from a prompt
// compiled in memory; no Vue project is needed for either.
export const loadEmitContext = async ({ projectRoot, intentId, prompt, name, theme }) => {
  if (!idPattern.test(intentId ?? "")) throw new Error("target emit needs a kebab-case intent id")
  const blueprintPath = frappeBackendPath(projectRoot, intentId)
  let blueprint
  // A published plan is the contract; a prompt beside it would invent a second.
  if (plannedBackend(projectRoot, intentId)) blueprint = plannedBackend(projectRoot, intentId)
  else if (prompt) {
    const contract = buildIntentContract({ id: intentId, prompt, name })
    blueprint = buildFrappeBackendBlueprint(contract)
    blueprint.__contract = contract
  } else if (await exists(blueprintPath)) blueprint = await readJson(blueprintPath)
  else throw new Error(`No data contract for ${intentId}: pass --prompt "<what the app does>" or run desyium system compile ${intentId}.`)
  const data = buildDataContract(blueprint)
  const errors = validateDataContract(data)
  if (errors.length) throw new Error(errors.join("\n"))
  const configInfo = await findConfig(projectRoot)
  const themeRecord = await loadTheme(theme ?? (configInfo ? (await loadConfig(projectRoot)).theme : null))
  const layouts = (await readJson(resolve(catalogueRoot, "layouts.json"))).layouts
  const formLayouts = (await readJson(resolve(catalogueRoot, "form-layouts.json"))).layouts ?? []
  const formSystemPath = resolve(projectRoot, `.desyium/forms/${intentId}/contract.json`)
  const formSystem = await exists(formSystemPath) ? await readJson(formSystemPath) : null
  return { blueprint, data, theme: themeRecord, tokens: await loadDesignTokens({ theme: themeRecord }), layouts, formLayouts, formSystem }
}

const runTarget = async (record, context) => {
  if (record.module === "existing") return { files: [], dependencies: [], next: [`${record.emit} (the existing ${record.id} generators own this target)`] }
  const module = await import(new URL(record.module, import.meta.url))
  return module[record.export](context)
}

const sameContent = async (path, content) => await exists(path) && (await readFile(path, "utf8")) === content

export const emitTargets = async ({ projectRoot, intentId, prompt = null, name = null, ui, data, server, deploy, platform, appModule, serverRoot, theme, write = false, force = false }) => {
  const root = resolve(projectRoot)
  const routed = await resolveTargets(root, { ui, data, server, deploy, platform })
  const catalogue = await loadTargets()
  const context = await loadEmitContext({ projectRoot: root, intentId, prompt, name, theme })
  const stack = { ...Object.fromEntries(Object.entries(routed.options.extra).filter(([, value]) => value !== undefined)), appModule: appModule ?? routed.options.appModule, dataTargets: [routed.data.id].filter(Boolean) }
  const plans = []
  if (routed.ui.id) {
    const record = catalogue.targets.find((target) => target.id === routed.ui.id)
    plans.push({ target: record.id, root, ...(await runTarget(record, { ...context, stack })) })
  }
  if (routed.server.id) {
    const record = catalogue.targets.find((target) => target.id === routed.server.id)
    const backendRoot = resolve(serverRoot ?? routed.options.serverRoot ?? root)
    plans.push({ target: record.id, root: backendRoot, ...(await runTarget(record, { ...context, stack: { ...stack, projectRoot: backendRoot } })) })
  }
  if (routed.deploy.id) {
    const record = catalogue.targets.find((target) => target.id === routed.deploy.id)
    // A deploy target builds whatever the ui target produced, so it is told
    // which ui that is and where the project lives to read its build setup.
    plans.push({ target: record.id, root, ...(await runTarget(record, { ...context, stack: { ...stack, uiTarget: routed.ui.id, projectRoot: root } })) })
  }
  const written = [], unchanged = [], patched = [], manual = []
  const manifestPath = resolveInside(root, `.desyium/targets/${intentId}/manifest.json`)
  const previousBinaries = (await exists(manifestPath) ? await readJson(manifestPath) : null)?.binaries ?? {}
  const binaries = {}
  if (write) {
    // Ownership is checked for every destination before anything is written, so a refused
    // emit leaves the project exactly as it was instead of half regenerated.
    const ownedMarkers = ["//", "#", "<!--", "/*"].flatMap((prefix) => ["desyium", ["@keenan", "design-system"].join("/")].map((name) => `${prefix} @generated by ${name}`))
    for (const plan of plans) {
      for (const file of plan.files) {
        const path = resolve(plan.root, file.path)
        if (file.sourcePath) {
          // A bundled binary (a font) cannot carry a marker, so it is owned when its bytes
          // are the ones the previous emit recorded for this path.
          if (!await exists(file.sourcePath)) throw new Error(`Source file not found: ${file.sourcePath}`)
          if (force || !await exists(path)) continue
          const current = await readFile(path)
          if (current.equals(await readFile(file.sourcePath))) continue
          if (previousBinaries[relative(root, path)] !== sha256(current)) throw new Error(`Refusing to overwrite non-generated file: ${path}`)
          continue
        }
        if (force || !await exists(path)) continue
        const current = await readFile(path, "utf8")
        const next = file.copyFrom ? await readFile(resolve(assetRoot, file.copyFrom), "utf8") : file.content
        if (current === next) continue
        if (file.copyFrom && !next.startsWith("// @generated by desyium")) throw new Error(`Refusing to overwrite existing file: ${path}`)
        if (!ownedMarkers.some((marker) => current.startsWith(marker))) throw new Error(`Refusing to overwrite non-generated file: ${path}`)
      }
    }
    if (context.blueprint.__contract) {
      await saveIntentContract(root, context.blueprint.__contract)
      await saveFrappeBackendBlueprint(root, context.blueprint.__contract)
    }
    for (const plan of plans) {
      for (const file of plan.files) {
        const path = resolve(plan.root, file.path)
        if (file.sourcePath) {
          const bytes = await readFile(file.sourcePath)
          binaries[relative(root, path)] = sha256(bytes)
          if (await exists(path) && (await readFile(path)).equals(bytes)) { unchanged.push(path); continue }
          await mkdir(dirname(path), { recursive: true })
          await writeFile(path, bytes)
          written.push(path)
          continue
        }
        if (file.copyFrom) {
          const source = resolve(assetRoot, file.copyFrom)
          const content = await readFile(source, "utf8")
          if (await sameContent(path, content)) { unchanged.push(path); continue }
          // A marked asset is owned like generated text, so a changed component reaches every consumer on re-emit.
          if (content.startsWith("// @generated by desyium")) await writeOwnedFile(path, content, { force })
          else await copyOwnedFile(source, path, { force })
        } else {
          if (await sameContent(path, file.content)) { unchanged.push(path); continue }
          await mkdir(dirname(path), { recursive: true })
          await writeOwnedFile(path, file.content, { force })
        }
        written.push(path)
      }
      for (const patch of plan.patches ?? []) {
        const path = resolve(plan.root, patch.path)
        if (!await exists(path)) { manual.push({ path, reason: "file not found; is --server-root the app repository and --app-module its package?" }); continue }
        const outcome = patch.plan(await readFile(path, "utf8"))
        if (outcome.status === "append") { await writeFile(path, outcome.content, "utf8"); patched.push(path) }
        else if (outcome.status === "manual") manual.push({ path, reason: outcome.reason })
        else unchanged.push(path)
      }
    }
  }
  const manifest = {
    schemaVersion: 1,
    intentId,
    generatedAt: new Date().toISOString(),
    route: routed,
    dataContract: { source: context.data.source, entities: context.data.entities.map((entity) => entity.name), services: context.data.services.map((service) => service.endpoint) },
    theme: context.theme?.id ?? null,
    targets: plans.map((plan) => ({ target: plan.target, root: plan.root, files: plan.files.map((file) => relative(plan.root, resolve(plan.root, file.path))), dependencies: plan.dependencies, next: plan.next })),
    write: write ? { written, unchanged, patched, manual } : null,
    binaries: write ? binaries : previousBinaries,
  }
  if (write) await writeJson(manifestPath, manifest)
  return { manifest, plans }
}

// endregion STACK TARGET ROUTING
