import { readdir, readFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { findConfig, loadConfig } from "./config.mjs"
import { exists } from "./io.mjs"
import { packageRoot, resolveInside } from "./paths.mjs"
import { publishedSystem } from "./planned-system.mjs"

// =============================================================================
// region SYSTEM MATURITY AUDIT
// =============================================================================

const contracted = "contracted"
const scaffolded = "scaffolded"
const integrated = "integrated"
const runtimeProven = "runtime-proven"
const productionReady = "production-ready"

const levels = [contracted, scaffolded, integrated, runtimeProven, productionReady]
const levelRank = Object.fromEntries(levels.map((level, index) => [level, index + 1]))
const blockedRank = 0

const maturityStation = ({ id, station, responsibility, contract = false, scaffold = false, integration = false, runtimeProof = false, clearImplementation = false, evidence = {}, nextBuildAction }) => {
  const gates = { contract, scaffold, integration, runtimeProof, clearImplementation }
  const gateLevels = [
    [contracted, contract],
    [scaffolded, scaffold],
    [integrated, integration],
    [runtimeProven, runtimeProof],
    [productionReady, clearImplementation],
  ]
  const firstBlockedGate = gateLevels.findIndex(([, passed]) => !passed)
  const level = firstBlockedGate === -1 ? productionReady : firstBlockedGate === 0 ? "blocked" : gateLevels[firstBlockedGate - 1][0]
  const blockers = Object.entries(gates)
    .filter(([, passed]) => !passed)
    .map(([gate]) => gate)
  return {
    id,
    station,
    responsibility,
    maturity: level,
    gates,
    blockers,
    evidence,
    nextBuildAction,
  }
}

const summarizeMaturity = (items) => {
  const summary = Object.fromEntries(["blocked", ...levels].map((level) => [level, 0]))
  for (const item of items) summary[item.maturity] += 1
  const score = items.reduce((total, item) => total + (levelRank[item.maturity] ?? blockedRank), 0)
  const possible = items.length * levelRank[productionReady]
  const overall = items.reduce((current, item) => {
    const itemRank = levelRank[item.maturity] ?? blockedRank
    const currentRank = levelRank[current] ?? blockedRank
    return itemRank < currentRank ? item.maturity : current
  }, productionReady)
  return {
    ...summary,
    stations: items.length,
    score,
    possible,
    percent: possible ? Math.round((score / possible) * 100) : 0,
    status: overall,
    productionReady: overall === productionReady,
  }
}

const listJsonFiles = async (root) => {
  if (!await exists(root)) return []
  const entries = await readdir(root, { withFileTypes: true })
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => resolve(root, entry.name))
}

const listDirectories = async (root) => {
  if (!await exists(root)) return []
  const entries = await readdir(root, { withFileTypes: true })
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
}

const readText = async (path) => (await exists(path)) ? readFile(path, "utf8") : ""

const hasAny = (text, terms) => {
  const normalized = `${text ?? ""}`.toLowerCase()
  return terms.some((term) => normalized.includes(term))
}

const directoryHasJson = async (projectRoot, relativePath) => (await listJsonFiles(resolveInside(projectRoot, relativePath))).length > 0

const directoryHasContracts = async (projectRoot, relativePath) => (await exists(resolveInside(projectRoot, relativePath))) && (
  (await listJsonFiles(resolveInside(projectRoot, relativePath))).length > 0 ||
  (await listDirectories(resolveInside(projectRoot, relativePath))).length > 0
)

const readJsonIfPresent = async (path) => (await exists(path)) ? JSON.parse(await readText(path)) : null

const manifestFilePath = (entry, { projectRoot, backendRoot }) => {
  if (entry.startsWith("/")) return entry
  if (backendRoot && entry.startsWith(`${backendRoot}/`)) return entry
  return resolveInside(projectRoot, entry)
}

const manifestFileText = async (entry, { projectRoot, backendRoot }) => {
  const primary = manifestFilePath(entry, { projectRoot, backendRoot })
  if (await exists(primary)) return readText(primary)
  if (backendRoot) {
    const backendRelative = resolve(backendRoot, entry)
    if (await exists(backendRelative)) return readText(backendRelative)
    const appRelative = resolve(dirname(backendRoot), entry)
    if (await exists(appRelative)) return readText(appRelative)
  }
  return ""
}

const readManifestFileText = async (manifest, { projectRoot }) => {
  const backendRoot = manifest?.backend?.appPath ?? manifest?.appPath ?? null
  const files = manifest?.files ?? []
  return (await Promise.all(files.map((entry) => manifestFileText(entry, { projectRoot, backendRoot })))).join("\n")
}

const loadProjectEvidence = async (projectRoot) => {
  const configInfo = await findConfig(projectRoot)
  const config = configInfo ? await loadConfig(projectRoot) : null
  const selectedOwners = (config?.components?.length ?? 0) + (config?.blocks?.length ?? 0) + (config?.primitives?.length ?? 0) + (config?.experiences?.length ?? 0) + (config?.surfaces?.length ?? 0)
  const sourceRoot = config ? resolveInside(projectRoot, config.paths.source) : resolveInside(projectRoot, "src")
  const projectText = [
    await readText(resolve(projectRoot, "package.json")),
    await readText(resolve(projectRoot, "vite.config.js")),
    await readText(resolve(projectRoot, "vite.config.mjs")),
    await readText(resolve(projectRoot, "vite.config.ts")),
    await readText(resolve(sourceRoot, "main.js")),
    await readText(resolve(sourceRoot, "main.ts")),
    await readText(resolve(sourceRoot, "router.js")),
    await readText(resolve(sourceRoot, "router.ts")),
  ].join("\n")
  const appSourceManifests = await Promise.all((await listDirectories(resolveInside(projectRoot, ".desyium/app"))).map(async (id) => readJsonIfPresent(resolveInside(projectRoot, `.desyium/app/${id}/source.json`))))
  const frappeScaffoldManifests = await Promise.all((await listDirectories(resolveInside(projectRoot, ".desyium/frappe"))).map(async (id) => readJsonIfPresent(resolveInside(projectRoot, `.desyium/frappe/${id}/scaffold.json`))))
  const integrationScaffoldManifests = await Promise.all((await listDirectories(resolveInside(projectRoot, ".desyium/integrations"))).map(async (id) => readJsonIfPresent(resolveInside(projectRoot, `.desyium/integrations/${id}/scaffold.json`))))
  const appSourceText = (await Promise.all(appSourceManifests.filter(Boolean).map((manifest) => readManifestFileText(manifest, { projectRoot })))).join("\n")
  const frappeScaffoldText = (await Promise.all(frappeScaffoldManifests.filter(Boolean).map((manifest) => readManifestFileText(manifest, { projectRoot })))).join("\n")
  const integrationScaffoldText = (await Promise.all(integrationScaffoldManifests.filter(Boolean).map((manifest) => readManifestFileText(manifest, { projectRoot })))).join("\n")
  // What the published plan holds counts as held: asking for the same thing in
  // the older records too told a planned project to write it down twice.
  const system = publishedSystem(projectRoot)?.map.system ?? null, held = (...rows) => Boolean(system) && rows.some((row) => Array.isArray(row) && row.length > 0)
  const rules = [...(system?.doctypes ?? []).flatMap((row) => row.logic ?? []), ...(system?.units ?? []).flatMap((row) => row.calculations ?? [])]
  return {
    planned: Boolean(system),
    hasConfig: Boolean(configInfo),
    selectedOwners,
    hasProjectBrief: await exists(resolveInside(projectRoot, ".desyium/brief.json")),
    hasBrand: await exists(resolveInside(projectRoot, ".desyium/brand.json")),
    hasMoodboard: await exists(resolveInside(projectRoot, ".desyium/moodboard.json")),
    hasPlanning: Boolean(system) || await directoryHasJson(projectRoot, ".desyium/planning"),
    hasProofs: (await listDirectories(resolveInside(projectRoot, ".desyium/proofs"))).length > 0,
    hasBusinessLogic: held(rules) || await directoryHasJson(projectRoot, ".desyium/business-logic"),
    hasIntents: Boolean(system) || await directoryHasJson(projectRoot, ".desyium/intents"),
    hasModules: Boolean(system) || await directoryHasContracts(projectRoot, ".desyium/modules"),
    hasFrappeBlueprints: held(system?.doctypes) || (await listDirectories(resolveInside(projectRoot, ".desyium/frappe"))).length > 0,
    hasFrappeScaffolds: frappeScaffoldManifests.some(Boolean),
    hasAppManifests: appSourceManifests.some(Boolean),
    hasIntegrationPlans: (await listDirectories(resolveInside(projectRoot, ".desyium/integrations"))).length > 0,
    hasIntegrationScaffolds: integrationScaffoldManifests.some(Boolean),
    hasPages: held(system?.pages, system?.website?.pages) || await directoryHasJson(projectRoot, ".desyium/pages"),
    hasForms: await directoryHasContracts(projectRoot, ".desyium/forms"),
    hasProjectContext: await exists(resolveInside(projectRoot, ".desyium/context/project.json")),
    sourceMentionsGeneratedApp: hasAny(projectText, ["dysium-app", "desyium/app", "router.js", "src/dysium-app"]),
    hasImplementedFrappeScaffold: Boolean(frappeScaffoldText) && !hasAny(frappeScaffoldText, ["notimplementederror", "todo", "replace with concrete", "implement validation for"]),
    hasImplementedIntegrationScaffold: Boolean(integrationScaffoldText) && !hasAny(integrationScaffoldText, ["notimplementederror", "todo", "replace generated backend", "implement "]),
    hasImplementedAppSource: Boolean(appSourceText) && !hasAny(appSourceText, ["placeholder", "replace generated block contract placeholders"]),
  }
}

const loadSourceEvidence = async () => {
  const files = {
    cli: await readText(resolve(packageRoot, "bin/desyium.mjs")),
    readme: await readText(resolve(packageRoot, "README.md")),
    system: await readText(resolve(packageRoot, "lib/system.mjs")),
    intent: await readText(resolve(packageRoot, "lib/intent.mjs")),
    frappe: await readText(resolve(packageRoot, "lib/frappe.mjs")),
    integration: await readText(resolve(packageRoot, "lib/integration.mjs")),
    appSource: await readText(resolve(packageRoot, "lib/app-source.mjs")),
    tests: await readText(resolve(packageRoot, "test/cli.test.mjs")),
  }
  const all = Object.values(files).join("\n")
  return {
    files,
    hasRuntimeTests: hasAny(files.tests, ["system compile", "app emit", "frappe scaffold", "integration scaffold", "system audit"]),
    hasFrappeStubs: hasAny(files.frappe, ["notimplementederror", "replace with concrete frappe", "replace with service/input/output/permission proof"]),
    hasIntegrationStubs: hasAny(files.integration, ["notimplementederror", "replace generated backend"]),
    hasGeneratedPlaceholders: hasAny(files.appSource, ["placeholder", "replace generated block contract placeholders"]),
    hasLocalScaffoldDisclaimer: hasAny(files.readme, ["still local scaffolding", "not the final backend implementation", "intentionally raise `notimplementederror`"]),
    hasMaturityCommand: hasAny(files.cli, ["system maturity", "buildsystemmaturityaudit"]),
    hasMaturityTests: hasAny(files.tests, ["system maturity"]),
    hasBuildFactory: hasAny(files.cli, ["const buildcommand", "planning-intake", "proof-workbook", "business-logic", "frappe-scaffold"]),
    hasIntentCompiler: hasAny(files.system + files.intent, ["backend-first", "frappe", "domain", "usecase", "app-composition"]),
    hasAppEmitter: hasAny(files.appSource + files.cli, ["emitappsource", "router.js", "seo.js", "src/dysium-app"]),
    hasValidationCommands: hasAny(files.cli, ["system check", "app check", "frappe check", "integration check", "proof check", "logic check"]),
    hasRegistryCommands: hasAny(files.cli, ["component", "primitive", "block", "recipe", "theme", "syncproject"]),
  }
}

export const buildSystemMaturityAudit = async (projectRoot) => {
  const [project, source] = await Promise.all([
    loadProjectEvidence(projectRoot),
    loadSourceEvidence(),
  ])
  const items = [
    maturityStation({
      id: "DSM-001",
      station: "project-setup",
      responsibility: "Initialize a consumer project with config, selected owners, install paths, and validation entry points.",
      contract: project.hasConfig,
      scaffold: project.selectedOwners > 0,
      integration: source.hasRegistryCommands,
      runtimeProof: source.hasValidationCommands,
      clearImplementation: project.hasConfig && project.selectedOwners > 0,
      evidence: { hasConfig: project.hasConfig, selectedOwners: project.selectedOwners },
      nextBuildAction: project.selectedOwners > 0 ? "Keep install and sync checks tied to every generated owner." : "Select project owners through setup, page plan, recipe apply, or explicit add commands.",
    }),
    maturityStation({
      id: "DSM-002",
      station: "planning",
      responsibility: "Turn raw intent into planning memory, feature priorities, open questions, and downstream station handoffs.",
      contract: source.hasBuildFactory,
      scaffold: project.hasPlanning,
      integration: source.hasBuildFactory && source.hasIntentCompiler,
      runtimeProof: source.hasRuntimeTests,
      clearImplementation: project.hasPlanning,
      evidence: { hasPlanning: project.hasPlanning, hasBuildFactory: source.hasBuildFactory },
      nextBuildAction: project.hasPlanning ? "Harden planning output against real project memory and question routing." : "Plan it by filling the blueprint: desyium product blueprint method, then desyium product blueprint fill.",
    }),
    maturityStation({
      id: "DSM-003",
      station: "business-logic",
      responsibility: "Capture inputs, outputs, decisions, visibility, backend services, DocTypes, and proof requirements before UI work.",
      contract: source.hasIntentCompiler,
      scaffold: project.hasBusinessLogic,
      integration: project.hasIntents || project.hasModules,
      runtimeProof: project.hasProofs,
      clearImplementation: project.hasBusinessLogic && project.hasProofs && project.hasImplementedFrappeScaffold,
      evidence: { hasBusinessLogic: project.hasBusinessLogic, hasProofs: project.hasProofs, projectHasImplementedFrappeScaffold: project.hasImplementedFrappeScaffold },
      nextBuildAction: project.hasImplementedFrappeScaffold ? "Bind business logic proofs to generated backend services." : "Replace generated backend service/test stubs with concrete business-rule implementation and tests.",
    }),
    maturityStation({
      id: "DSM-004",
      station: "frappe-backend",
      responsibility: "Compile DocTypes, permissions, services, use-case bindings, fixtures, and backend tests for a Frappe app.",
      contract: project.hasFrappeBlueprints || source.hasIntentCompiler,
      scaffold: project.hasFrappeScaffolds,
      integration: project.hasFrappeScaffolds,
      runtimeProof: project.hasFrappeScaffolds && project.hasImplementedFrappeScaffold,
      clearImplementation: project.hasFrappeScaffolds && project.hasImplementedFrappeScaffold,
      evidence: { hasFrappeBlueprints: project.hasFrappeBlueprints, hasFrappeScaffolds: project.hasFrappeScaffolds, projectHasImplementedFrappeScaffold: project.hasImplementedFrappeScaffold },
      nextBuildAction: project.hasFrappeScaffolds ? "Implement generated Python services and backend tests, then add a Frappe runtime proof command." : "Run build or frappe scaffold with --app-path, then implement the generated backend station.",
    }),
    maturityStation({
      id: "DSM-005",
      station: "frontend-app-source",
      responsibility: "Emit Vue routes, shells, views, SEO helpers, app CSS, and host integration instructions from app composition contracts.",
      contract: source.hasAppEmitter,
      scaffold: project.hasAppManifests,
      integration: project.sourceMentionsGeneratedApp,
      runtimeProof: source.hasRuntimeTests,
      clearImplementation: project.hasAppManifests && project.sourceMentionsGeneratedApp && project.hasImplementedAppSource,
      evidence: { hasAppManifests: project.hasAppManifests, sourceMentionsGeneratedApp: project.sourceMentionsGeneratedApp, projectHasImplementedAppSource: project.hasImplementedAppSource },
      nextBuildAction: project.hasImplementedAppSource ? "Keep host router and generated app manifests validated together." : "Replace generated route block placeholders with real block implementations once backend services are ready.",
    }),
    maturityStation({
      id: "DSM-006",
      station: "specialist-integrations",
      responsibility: "Plan and scaffold provider integrations such as payments, notifications, importers, schemas, and API services.",
      contract: hasAny(source.files.integration, ["integration plan", "provider", "specialist"]),
      scaffold: project.hasIntegrationPlans || project.hasIntegrationScaffolds,
      integration: project.hasIntegrationScaffolds,
      runtimeProof: project.hasIntegrationScaffolds && project.hasImplementedIntegrationScaffold,
      clearImplementation: project.hasIntegrationScaffolds && project.hasImplementedIntegrationScaffold,
      evidence: { hasIntegrationPlans: project.hasIntegrationPlans, hasIntegrationScaffolds: project.hasIntegrationScaffolds, projectHasImplementedIntegrationScaffold: project.hasImplementedIntegrationScaffold },
      nextBuildAction: project.hasIntegrationScaffolds ? "Replace provider backend stubs with real provider calls, secrets, and tests." : "Run integration plan and scaffold for prompt-inferred providers, then implement provider services.",
    }),
    maturityStation({
      id: "DSM-007",
      station: "design-system-registry",
      responsibility: "Provide reusable tokens, themes, components, primitives, blocks, layouts, recipes, and owner-safe generation boundaries.",
      contract: source.hasRegistryCommands,
      scaffold: project.selectedOwners > 0 || project.hasPages,
      integration: project.hasPages || project.hasBrand || project.hasMoodboard,
      runtimeProof: source.hasRuntimeTests,
      clearImplementation: project.selectedOwners > 0 && source.hasRuntimeTests,
      evidence: { selectedOwners: project.selectedOwners, hasPages: project.hasPages, hasBrand: project.hasBrand, hasMoodboard: project.hasMoodboard },
      nextBuildAction: "Continue promoting repeated project records into reusable catalogue records only after runtime proof.",
    }),
    maturityStation({
      id: "DSM-008",
      station: "knowledge-layer",
      responsibility: "Keep briefs, brand memory, moodboards, project context packets, and durable backlog tied to generated work.",
      contract: project.hasProjectBrief || source.hasLocalScaffoldDisclaimer,
      scaffold: project.hasBrand || project.hasMoodboard || project.hasProjectContext,
      integration: project.hasProjectContext,
      runtimeProof: project.hasProjectContext && source.hasValidationCommands,
      clearImplementation: project.hasProjectBrief && project.hasBrand && project.hasProjectContext,
      evidence: { hasProjectBrief: project.hasProjectBrief, hasBrand: project.hasBrand, hasMoodboard: project.hasMoodboard, hasProjectContext: project.hasProjectContext },
      nextBuildAction: project.hasProjectContext ? "Sync project memory after each compiler hardening slice." : "Build a context packet so future agents inherit the project contract instead of rereading chat.",
    }),
    maturityStation({
      id: "DSM-009",
      station: "maturity-governance",
      responsibility: "Separate category coverage from implementation maturity so green audits cannot hide scaffold-only work.",
      contract: source.hasMaturityCommand,
      scaffold: source.hasMaturityCommand,
      integration: source.hasMaturityCommand,
      runtimeProof: source.hasMaturityTests,
      clearImplementation: source.hasMaturityCommand && source.hasMaturityTests,
      evidence: { hasMaturityCommand: source.hasMaturityCommand, hasMaturityTests: source.hasMaturityTests },
      nextBuildAction: "Use system maturity in release checks before calling any project production-ready.",
    }),
  ]
  return {
    schemaVersion: 1,
    command: "system maturity",
    maturityScale: levels,
    project: { root: projectRoot, hasConfig: project.hasConfig, selectedOwners: project.selectedOwners },
    summary: summarizeMaturity(items),
    blockers: items.filter((item) => item.maturity !== productionReady).map(({ id, station, maturity, blockers, nextBuildAction }) => ({ id, station, maturity, blockers, nextBuildAction })),
    items,
  }
}

// endregion SYSTEM MATURITY AUDIT
