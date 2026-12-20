import { readdir, rm } from "node:fs/promises"
import { resolve } from "node:path"
import { loadBlocks, loadComponents, loadExperiences, loadPrimitives, loadRecipes, loadThemes, resolveRecord } from "./catalogue.mjs"
import { findConfig, loadConfig } from "./config.mjs"
import { applyFormSystemToIntent, saveFormSystemContract, validateFormSystemContract } from "./form-system.mjs"
import { exists, readJson, writeJson } from "./io.mjs"
import { buildIntentBlockTypeRecord, buildIntentContract, intentBlockDrafts, intentPath, saveFrappeBackendBlueprint, saveIntentContract, saveIntentModuleContracts, summarizeIntentContract, validateFrappeBackendBlueprint, validateIntentContract, validateModuleContract } from "./intent.mjs"
import { buildIntegrationPlan, inferIntegrations, validateIntegrationPlan } from "./integration.mjs"
import { buildMotionSystemContract, saveMotionSystemContract, validateMotionSystemContract } from "./motion-system.mjs"
import { buildPageBlueprint, savePageBlueprint, validatePageBlueprint } from "./page.mjs"
import { resolveInside } from "./paths.mjs"
import { contractFromPlan, plannedApp, publishedSystem } from "./planned-system.mjs"
import { recordPath } from "./registry.mjs"
import { scaffoldBlock } from "./scaffold.mjs"

// =============================================================================
// region SYSTEM COMPILER
// =============================================================================

export const systemCompilePath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/system/${id}.json`)
export const appCompositionRoot = (projectRoot, id) => resolveInside(projectRoot, `.desyium/app/${id}`)
export const appCompositionManifestPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/app/${id}/manifest.json`)

export const buildSystemHierarchyReport = () => ({
  schemaVersion: 1,
  id: "desyium-system-hierarchy",
  layers: [
    { id: "component-job", owns: "Reusable UI responsibility and provider-neutral need.", input: "User or block need.", output: "Job id for a component implementation.", handoff: "component" },
    { id: "component", owns: "Executable provider-wrapped UI primitive with public System* export.", input: "Component job and provider source.", output: "Selectable implementation.", handoff: "block-type or executable-block" },
    { id: "block-type", owns: "Communication, action, content, component jobs, primitive roles, and handoff contract.", input: "Page purpose and audience state.", output: "Reusable block specification.", handoff: "executable-block and page" },
    { id: "executable-block", owns: "Replaceable Vue file that implements a block type.", input: "Block type, selected components, selected primitives, and brand/theme tokens.", output: "Project-owned or registry-owned Vue block source.", handoff: "page" },
    { id: "page", owns: "Route-level composition of ordered blocks with layout, connection, action, motion, and principle contracts.", input: "Page purpose, audience, primary action, and ordered block types.", output: "Page blueprint.", handoff: "system" },
    { id: "system", owns: "Compiled application contract across intent, modules, backend, forms, pages, shells, routes, app source, validation, and next stations.", input: "Prompt, planning records, business logic, selected surfaces, features, pages, and backend options.", output: "System compile report and app composition.", handoff: "app-source, Frappe scaffold, integration scaffold, and audit" },
  ],
  rules: [
    "Do not import provider components directly into app pages; import through the generated System* route.",
    "Do not make a page own reusable component behavior; pages order blocks and route intent.",
    "Do not make a block type own one fixed visual style; it owns responsibility, content, action, and handoff.",
    "Do not edit generated app or Desyium route files directly; change the owning contract, registry record, or source template.",
  ],
})

export const validateSystemHierarchyReport = (report) => {
  const errors = []
  if (report?.schemaVersion !== 1) errors.push("system hierarchy schemaVersion must be 1.")
  const expected = ["component-job", "component", "block-type", "executable-block", "page", "system"]
  const layers = report?.layers ?? []
  const ids = layers.map((layer) => layer.id)
  for (const id of expected) if (!ids.includes(id)) errors.push(`system hierarchy missing layer ${id}.`)
  for (const layer of layers) {
    for (const key of ["id", "owns", "input", "output", "handoff"]) if (!layer[key]) errors.push(`system hierarchy layer ${layer.id ?? "unknown"} missing ${key}.`)
  }
  if (!Array.isArray(report?.rules) || !report.rules.length) errors.push("system hierarchy rules are required.")
  return errors
}

const ensureIntentBlocks = async (projectRoot, contract) => {
  const blockTypesPath = recordPath("project", projectRoot, "blocks", `${contract.id}-block-types`)
  const steps = []
  const blockTypesExisted = await exists(blockTypesPath)
  await writeJson(blockTypesPath, buildIntentBlockTypeRecord(contract))
  steps.push({ station: "block-types", status: blockTypesExisted ? "updated" : "created", path: blockTypesPath })
  for (const block of intentBlockDrafts(contract)) {
    const blockPath = recordPath("project", projectRoot, "blocks", block.id)
    if (await exists(blockPath)) {
      steps.push({ station: `block:${block.id}`, status: "exists", path: blockPath })
      continue
    }
    const result = await scaffoldBlock(projectRoot, block.id, { scope: "project", job: block.job, systemId: contract.id })
    steps.push({ station: `block:${block.id}`, status: "created", path: result.recordPath, source: result.sourcePath })
  }
  return steps
}

const buildIntentPage = async (projectRoot, contract, options = {}) => {
  const blockCatalogue = await loadBlocks(projectRoot)
  const componentCatalogue = await loadComponents(projectRoot)
  const primitiveCatalogue = await loadPrimitives(projectRoot)
  const recipeCatalogue = await loadRecipes(projectRoot)
  const experienceCatalogue = await loadExperiences()
  const config = await loadConfig(projectRoot)
  const themeCatalogue = await loadThemes(projectRoot)
  const activeTheme = config.theme ? resolveRecord(themeCatalogue.themes, config.theme) : null
  const blockIds = contract.planes.experience.blocks.map((block) => block.id)
  const blueprint = buildPageBlueprint({
    id: options.pageId ?? `${contract.id}-home`,
    purpose: options.pagePurpose ?? contract.system.primaryGoal,
    audience: options.audience ?? (contract.system.kind === "ecommerce" ? "Customers and operators" : "Operators and managers"),
    primaryAction: options.primaryAction ?? contract.planes.experience.useCases[0]?.controls?.[0] ?? "Continue",
    selectedRecipeId: options.recipe ?? null,
    blockIds,
    blockTypes: blockCatalogue.types ?? [],
    componentJobs: componentCatalogue.jobs ?? [],
    components: componentCatalogue.components,
    primitives: primitiveCatalogue.primitives,
    recipes: recipeCatalogue.recipes,
    experiences: experienceCatalogue.experiences,
    theme: activeTheme,
  })
  await savePageBlueprint(projectRoot, blueprint)
  return { blueprint, validationErrors: validatePageBlueprint(blueprint, { blockTypes: blockCatalogue.types ?? [], componentJobs: componentCatalogue.jobs ?? [], components: componentCatalogue.components, primitives: primitiveCatalogue.primitives, recipes: recipeCatalogue.recipes }) }
}

const surfaceRoute = (contract, surface) => {
  if (surface === "website") return { id: "website-home", surface, path: "/", page: `${contract.id}-home`, visibility: "public", shell: "website-shell" }
  if (surface === "dashboard") return { id: "dashboard-home", surface, path: "/app", page: `${contract.id}-home`, visibility: "authenticated", shell: "dashboard-shell" }
  if (surface === "mobile") return { id: "mobile-home", surface, path: "/app/mobile", page: `${contract.id}-home`, visibility: "authenticated", shell: "mobile-shell" }
  if (surface === "native") return { id: "native-home", surface, path: "/native", page: `${contract.id}-home`, visibility: "authenticated", shell: "native-shell" }
  if (surface === "admin") return { id: "admin-home", surface, path: "/app/admin", page: `${contract.id}-home`, visibility: "hidden-admin", shell: "admin-shell" }
  if (surface === "all-forms") return { id: "all-forms", surface, path: "/app/admin/forms", page: `${contract.id}-forms`, visibility: "hidden-admin", shell: "all-forms-shell" }
  if (surface === "ecommerce") return { id: "commerce-home", surface, path: "/products", page: `${contract.id}-home`, visibility: "public", shell: "website-shell" }
  return { id: `${surface}-home`, surface, path: `/${surface}`, page: `${contract.id}-home`, visibility: "authenticated", shell: `${surface}-shell` }
}

const authActionsForShell = (shell) => {
  if (shell.surface === "website") return [{ id: "login", label: "Log in", action: "login" }]
  return [
    { id: "account", label: "Account", action: "account" },
    { id: "logout", label: "Log out", action: "logout" },
  ]
}

const navigationItemsForShell = (shell, routes) => {
  const shellRoutes = routes.filter((route) => route.shell === shell.id)
  const routeItems = shellRoutes.map((route) => ({
    id: route.id,
    label: route.surface === "all-forms" ? "Forms" : route.surface.replace(/-/g, " "),
    path: route.path,
    icon: route.surface === "dashboard" ? "LayoutDashboard" : route.surface === "mobile" || route.surface === "native" ? "Smartphone" : route.surface === "admin" || route.surface === "all-forms" ? "ShieldCheck" : "Circle",
  }))
  if (routeItems.length) return routeItems
  return [{ id: `${shell.surface}-home`, label: shell.surface.replace(/-/g, " "), path: "/", icon: "Circle" }]
}

const shellLayoutForSurface = (shell) => {
  if (["dashboard", "admin", "all-forms"].includes(shell.surface)) return "bulk-operations-shell"
  if (["mobile", "native"].includes(shell.surface)) return "bulk-operations-shell"
  return "responsive-command-surface"
}

const shellChromeForSurface = (shell) => ({
  layout: shellLayoutForSurface(shell),
  sidebar: ["dashboard", "admin", "all-forms"].includes(shell.surface)
    ? { mode: "expand-on-hover", collapsedWidth: "4.75rem", expandedWidth: "15rem", iconButtonSize: "2.75rem", preserveIconCenter: true }
    : null,
  mobileFrame: ["mobile", "native"].includes(shell.surface)
    ? { maxWidth: "430px", viewport: "100dvh", navigation: "bottom", touchTarget: "3rem", safeArea: true }
    : null,
  microinteractions: {
    duration: "180ms",
    easing: "cubic-bezier(.2, 0, 0, 1)",
    reducedMotion: true,
  },
})

const buildAppComposition = (contract, page, formSystem = null, motionSystem = null) => {
  const routes = contract.system.surfaces.map((surface) => surfaceRoute(contract, surface))
  const hiddenRoutes = routes.filter((route) => route.visibility === "hidden-admin")
  return {
    schemaVersion: 1,
    id: contract.id,
    responsibility: "Describe how the backend-first intent becomes website, dashboard, mobile, admin, SEO, and block composition artifacts.",
    sourceIntent: `.desyium/intents/${contract.id}.json`,
    sourcePage: `.desyium/pages/${page.blueprint.id}.json`,
    backend: `.desyium/frappe/${contract.id}/backend.json`,
    dependencyDirection: contract.generation.dependencyDirection,
    routes,
    shells: contract.planes.platform.shells.map((shell) => ({
      id: shell.id,
      surface: shell.surface,
      responsibility: shell.responsibility,
      features: shell.features,
      routeIds: routes.filter((route) => route.shell === shell.id).map((route) => route.id),
      layout: shellLayoutForSurface(shell),
      navigation: navigationItemsForShell(shell, routes),
      authActions: authActionsForShell(shell),
      chrome: shellChromeForSurface(shell),
      standardStates: ["loading", "error", "empty", "permission-denied", "stale-data"],
    })),
    pages: [{
      id: page.blueprint.id,
      purpose: page.blueprint.purpose,
      blocks: page.blueprint.blocks.map((block) => ({
        type: block.type,
        controls: block.contentContract.filter((entry) => entry.startsWith("control: ")).map((entry) => entry.replace("control: ", "")),
        outputs: block.contentContract.filter((entry) => entry.startsWith("output: ")).map((entry) => entry.replace("output: ", "")),
        formWorkflow: contract.planes.experience.blocks.find((entry) => entry.id === block.type)?.formWorkflow ?? null,
      })),
    }],
    forms: formSystem ? {
      required: true,
      source: `.desyium/forms/${contract.id}/contract.json`,
      workflows: formSystem.workflows.map((workflow) => ({
        id: workflow.id,
        block: workflow.block,
        backendRule: workflow.backendRule,
        frontendRule: workflow.frontendRule,
      })),
      recordForms: formSystem.recordForms ?? [],
      hiddenMaintenance: formSystem.visibility.hiddenMaintenance,
      invariant: formSystem.visibility.invariant,
    } : {
      required: false,
      workflows: [],
      hiddenMaintenance: [],
      invariant: "No form workflow was inferred for this intent.",
    },
    motion: motionSystem ? {
      required: true,
      source: `.desyium/motion/${contract.id}/contract.json`,
      defaultPolicy: motionSystem.defaultPolicy,
      targets: motionSystem.targets,
      accessibility: motionSystem.accessibility,
      performance: motionSystem.performance,
    } : null,
    seo: {
      required: Boolean(contract.planes.platform.seo),
      routes: contract.planes.platform.seo?.routes ?? [],
      metadata: {
        titleSource: "page purpose and system name",
        descriptionSource: "primary audience, primary action, and backend-visible outcome",
        canonicalSource: "route path",
      },
      validationPrompts: [
        "Every public route has a title, description, canonical path, and visible purpose.",
        "SEO copy describes the concrete workflow outcome rather than decorative brand language.",
        "Private, admin, and all-forms routes are excluded from public metadata unless explicitly allowed.",
      ],
      outputPlan: {
        ssr: contract.system.featureHints.includes("ssr") ? "required for public website routes" : "not-requested",
        static: contract.system.surfaces.includes("website") ? "generate static metadata records for public routes" : "not-requested",
      },
    },
    mobile: {
      required: contract.system.surfaces.includes("mobile") || contract.system.surfaces.includes("native"),
      pullToRefresh: contract.system.featureHints.includes("pull-to-refresh") ? "standardized-shell-behavior" : "not-requested",
      sourceRuntime: "assets/mobile/runtime",
    },
    admin: {
      hiddenAllForms: contract.system.surfaces.includes("all-forms"),
      hiddenRoutes: hiddenRoutes.map((route) => route.path),
      invariant: "Full backend maintenance is available without competing with lean workflow blocks.",
    },
    completionGates: [
      "Backend DocType fields and service contracts exist.",
      "Backend tests replace generated NotImplementedError placeholders.",
      "Page blocks expose lean controls and standardized outputs.",
      "SSR/SEO and mobile shell proof runs only when those surfaces are present.",
    ],
  }
}

const saveAppComposition = async (projectRoot, contract, page, formSystem = null, motionSystem = null) => {
  const root = appCompositionRoot(projectRoot, contract.id)
  const manifest = buildAppComposition(contract, page, formSystem, motionSystem)
  await writeJson(appCompositionManifestPath(projectRoot, contract.id), manifest)
  await writeJson(resolve(root, "routes.json"), { schemaVersion: 1, id: contract.id, routes: manifest.routes })
  await writeJson(resolve(root, "shells.json"), { schemaVersion: 1, id: contract.id, shells: manifest.shells })
  await writeJson(resolve(root, "seo.json"), { schemaVersion: 1, id: contract.id, ...manifest.seo })
  await writeJson(resolve(root, "forms.json"), { schemaVersion: 1, id: contract.id, ...manifest.forms })
  await writeJson(resolve(root, "motion.json"), { schemaVersion: 1, id: contract.id, ...manifest.motion })
  return manifest
}

const saveSpecialistIntegrationPlan = async (projectRoot, contract) => {
  const integrations = await inferIntegrations({ prompt: contract.prompt, features: contract.system.featureHints, kind: contract.system.kind })
  if (!integrations.length) return null
  const plan = await buildIntegrationPlan({
    projectRoot,
    id: contract.id,
    systemId: contract.id,
    prompt: contract.prompt,
    features: contract.system.featureHints,
    kind: contract.system.kind,
  })
  const errors = validateIntegrationPlan(plan)
  if (errors.length) throw new Error(errors.join("\n"))
  return plan
}

// With a published plan the doctypes, pages and units are already written down,
// so nothing is saved a second time: only what the plan does not hold (motion,
// and the routes and shell around its pages).
const compilePlanned = async (projectRoot, published, options, target = null) => {
  const contract = contractFromPlan(published, { ...options, projectRoot }), errors = validateIntentContract(contract)
  if (errors.length) throw new Error(errors.join("\n"))
  const motionSystem = buildMotionSystemContract({ ...contract, prompt: (published.map.system.globals ?? []).map((row) => row.answer).join(" ") || contract.prompt }, options.motionIntensity ? { intensity: options.motionIntensity } : {}), motionErrors = validateMotionSystemContract(motionSystem)
  if (motionErrors.length) throw new Error(motionErrors.join("\n"))
  const motionPath = await saveMotionSystemContract(projectRoot, motionSystem), source = (await findConfig(projectRoot)) ? (await loadConfig(projectRoot)).paths.source : "src"
  const app = target ? null : plannedApp(projectRoot, published, { id: contract.id, name: contract.system.name, source })
  if (app) await writeJson(appCompositionManifestPath(projectRoot, contract.id), app)
  const held = (id, count) => ({ id, status: "in the plan", revision: published.revision, count }), { system } = published.map, emit = target ? `desyium target emit ${contract.id} --ui ${target} --write` : null
  const report = { schemaVersion: 1, id: contract.id, generatedAt: new Date().toISOString(), command: "system compile", source: contract.source, ...(target ? { stackTarget: target } : {}), summary: summarizeIntentContract(contract),
    stations: [held("intent", 1), held("module-contracts", system.units?.length ?? 0), held("frappe-backend", system.doctypes?.length ?? 0), { id: "motion-system", status: "complete", path: motionPath, intensity: motionSystem.defaultPolicy.intensity, runtime: motionSystem.defaultPolicy.runtime },
      ...(target ? [{ id: "ui-target", status: "delegated", target, command: emit, replaces: ["blocks", "page", "app-composition"], reason: `The ${target} target generates its own components, data layer and shell.` }]
        : [held("blocks", system.website?.blocks?.length ?? 0), held("page", app.routes.length), { id: "app-composition", status: "complete", path: `.desyium/app/${contract.id}/manifest.json`, routes: app.routes.length, shells: app.shells.length, owed: app.owed }])],
    next: [...(target ? [emit] : [...(app.owed.length ? [`desyium page make (${app.owed.length} planned page(s) not made yet: ${app.owed.join(", ")})`] : []), `desyium app emit ${contract.id}`]), ...(system.doctypes?.length ? [`desyium frappe scaffold ${contract.id} --app-path <app repo>`, "desyium form make <doctype> --plan"] : []), "desyium product blueprint work"] }
  await writeJson(systemCompilePath(projectRoot, contract.id), report)
  return report
}

export const compileSystem = async (projectRoot, options) => {
  const published = publishedSystem(projectRoot)
  if (published) return compilePlanned(projectRoot, published, options)
  const initialContract = buildIntentContract(options)
  const { contract, formSystem } = applyFormSystemToIntent(initialContract)
  const formErrors = formSystem ? validateFormSystemContract(formSystem) : []
  if (formErrors.length) throw new Error(formErrors.join("\n"))
  const motionSystem = buildMotionSystemContract(contract, options.motionIntensity ? { intensity: options.motionIntensity } : {})
  const motionErrors = validateMotionSystemContract(motionSystem)
  if (motionErrors.length) throw new Error(motionErrors.join("\n"))
  const intentErrors = validateIntentContract(contract)
  if (intentErrors.length) throw new Error(intentErrors.join("\n"))
  const intentFile = await saveIntentContract(projectRoot, contract)
  const formPath = await saveFormSystemContract(projectRoot, formSystem)
  if (!formSystem) await rm(resolve(projectRoot, `.desyium/forms/${contract.id}`), { recursive: true, force: true })
  const motionPath = await saveMotionSystemContract(projectRoot, motionSystem)
  const moduleFiles = await saveIntentModuleContracts(projectRoot, contract)
  const moduleErrors = (await Promise.all(moduleFiles.map(async (path) => validateModuleContract(await readJson(path))))).flat()
  if (moduleErrors.length) throw new Error(moduleErrors.join("\n"))
  const backend = await saveFrappeBackendBlueprint(projectRoot, contract)
  const backendBlueprint = await readJson(backend.backendPath)
  const backendErrors = validateFrappeBackendBlueprint(backendBlueprint)
  if (backendErrors.length) throw new Error(backendErrors.join("\n"))
  const blockSteps = await ensureIntentBlocks(projectRoot, contract)
  const page = await buildIntentPage(projectRoot, contract, options)
  if (page.validationErrors.length) throw new Error(page.validationErrors.join("\n"))
  const app = await saveAppComposition(projectRoot, contract, page, formSystem, motionSystem)
  const appErrors = validateAppCompositionManifest(app)
  if (appErrors.length) throw new Error(appErrors.join("\n"))
  const integrations = await saveSpecialistIntegrationPlan(projectRoot, contract)
  if (!integrations) await rm(resolve(projectRoot, `.desyium/integrations/${contract.id}`), { recursive: true, force: true })
  const report = {
    schemaVersion: 1,
    id: contract.id,
    generatedAt: new Date().toISOString(),
    command: "system compile",
    summary: summarizeIntentContract(contract),
    stations: [
      { id: "intent", status: "complete", path: intentFile },
      { id: "module-contracts", status: "complete", count: moduleFiles.length, root: `.desyium/modules/${contract.id}` },
      { id: "frappe-backend", status: "complete", backend: backend.backendPath, testPlan: backend.testPlanPath },
      ...(formSystem ? [{ id: "form-system", status: "complete", path: formPath, workflows: formSystem.workflows.map((workflow) => workflow.id) }] : []),
      { id: "motion-system", status: "complete", path: motionPath, intensity: motionSystem.defaultPolicy.intensity, runtime: motionSystem.defaultPolicy.runtime },
      { id: "blocks", status: "complete", count: blockSteps.length, steps: blockSteps },
      { id: "page", status: "complete", path: `.desyium/pages/${page.blueprint.id}.json`, blocks: page.blueprint.blocks.map((block) => block.type) },
      { id: "app-composition", status: "complete", path: `.desyium/app/${contract.id}/manifest.json`, routes: app.routes.length, shells: app.shells.length },
      ...(integrations ? [{ id: "specialist-integrations", status: "complete", path: `.desyium/integrations/${contract.id}/plan.json`, count: integrations.integrations.length }] : []),
    ],
    next: [
      `desyium context build ${contract.id} --intent ${contract.id} --page ${page.blueprint.id}`,
      `Read .desyium/app/${contract.id}/manifest.json before generating routes or Vue shell code.`,
      "Implement Frappe DocTypes and services from the backend blueprint.",
      "Replace generated backend test placeholders with real Frappe tests.",
      "Replace placeholder block sources with lean workflow UI that consumes System* exports.",
      "Run desyium check and the relevant backend/frontend tests for the changed layer.",
    ],
  }
  await writeJson(systemCompilePath(projectRoot, contract.id), report)
  return report
}

// The stack-free stations every target shares. A non-Vue ui target takes the UI
// stations (blocks, page, app shell) from its own target generator instead of
// the Vue scaffolds, so its report names a ui-target station in their place.
const STACK_FREE_STATIONS = ["intent", "module-contracts", "frappe-backend"]

export const compileStackFreeSystem = async (projectRoot, options, { target }) => {
  if (!target || target === "vue-vite") throw new Error("compileStackFreeSystem is for non-Vue ui targets; vue-vite uses compileSystem.")
  const published = publishedSystem(projectRoot)
  if (published) return compilePlanned(projectRoot, published, options, target)
  const initialContract = buildIntentContract(options)
  const { contract, formSystem } = applyFormSystemToIntent(initialContract)
  const formErrors = formSystem ? validateFormSystemContract(formSystem) : []
  if (formErrors.length) throw new Error(formErrors.join("\n"))
  const motionSystem = buildMotionSystemContract(contract, options.motionIntensity ? { intensity: options.motionIntensity } : {})
  const motionErrors = validateMotionSystemContract(motionSystem)
  if (motionErrors.length) throw new Error(motionErrors.join("\n"))
  const intentErrors = validateIntentContract(contract)
  if (intentErrors.length) throw new Error(intentErrors.join("\n"))
  const intentFile = await saveIntentContract(projectRoot, contract)
  const formPath = await saveFormSystemContract(projectRoot, formSystem)
  const motionPath = await saveMotionSystemContract(projectRoot, motionSystem)
  const moduleFiles = await saveIntentModuleContracts(projectRoot, contract)
  const moduleErrors = (await Promise.all(moduleFiles.map(async (path) => validateModuleContract(await readJson(path))))).flat()
  if (moduleErrors.length) throw new Error(moduleErrors.join("\n"))
  const backend = await saveFrappeBackendBlueprint(projectRoot, contract)
  const backendErrors = validateFrappeBackendBlueprint(await readJson(backend.backendPath))
  if (backendErrors.length) throw new Error(backendErrors.join("\n"))
  const emit = `desyium target emit ${contract.id} --ui ${target} --write`
  const report = {
    schemaVersion: 1,
    id: contract.id,
    generatedAt: new Date().toISOString(),
    command: "system compile",
    stackTarget: target,
    summary: summarizeIntentContract(contract),
    stations: [
      { id: "intent", status: "complete", path: intentFile },
      { id: "module-contracts", status: "complete", count: moduleFiles.length, root: `.desyium/modules/${contract.id}` },
      { id: "frappe-backend", status: "complete", backend: backend.backendPath, testPlan: backend.testPlanPath },
      ...(formSystem ? [{ id: "form-system", status: "complete", path: formPath, workflows: formSystem.workflows.map((workflow) => workflow.id) }] : []),
      { id: "motion-system", status: "complete", path: motionPath, intensity: motionSystem.defaultPolicy.intensity, runtime: motionSystem.defaultPolicy.runtime },
      { id: "ui-target", status: "delegated", target, command: emit,
        replaces: ["blocks", "page", "app-composition"], reason: `The ${target} target generates its own components, data layer and shell from these stack-free contracts.` },
    ],
    next: [
      emit,
      "Add --data local|frappe-jwt, and for frappe-jwt --app-module <package> --server-root <app repo>, to choose the backend.",
      "Implement Frappe DocTypes and services from the backend blueprint when the data target is frappe-jwt (desyium frappe scaffold).",
      "Replace generated backend test placeholders with real Frappe tests.",
    ],
  }
  await writeJson(systemCompilePath(projectRoot, contract.id), report)
  return report
}

export const validateSystemCompileReport = (report) => {
  const errors = []
  if (report?.schemaVersion !== 1) errors.push("system compile report schemaVersion must be 1.")
  if (!report?.id) errors.push("system compile report id is required.")
  const stations = new Set((report?.stations ?? []).map((station) => station.id))
  const required = report?.stackTarget && report.stackTarget !== "vue-vite"
    ? [...STACK_FREE_STATIONS, "ui-target"]
    : ["intent", "module-contracts", "frappe-backend", "blocks", "page", "app-composition"]
  for (const station of required) if (!stations.has(station)) errors.push(`system compile report missing station ${station}.`)
  if (!report?.summary?.surfaces?.length) errors.push("system compile report summary surfaces are required.")
  if (!report?.next?.length) errors.push("system compile report next steps are required.")
  return errors
}

export const validateAppCompositionManifest = (manifest) => {
  const errors = []
  if (!manifest || typeof manifest !== "object") return ["App composition manifest must be an object."]
  if (!manifest.id) errors.push("App composition manifest id is required.")
  if (!Array.isArray(manifest.routes) || !manifest.routes.length) errors.push(`${manifest.id}: app composition routes are required.`)
  if (!Array.isArray(manifest.shells) || !manifest.shells.length) errors.push(`${manifest.id}: app composition shells are required.`)
  if (!manifest.backend) errors.push(`${manifest.id}: app composition backend path is required.`)
  if (manifest.seo?.required && !manifest.seo.routes?.length) errors.push(`${manifest.id}: SEO routes are required when SEO is enabled.`)
  if (manifest.seo?.required && !manifest.seo.metadata?.titleSource) errors.push(`${manifest.id}: SEO metadata title source is required when SEO is enabled.`)
  if (manifest.seo?.required && !manifest.seo.validationPrompts?.length) errors.push(`${manifest.id}: SEO validation prompts are required when SEO is enabled.`)
  if (manifest.seo?.required && !manifest.seo.outputPlan?.ssr) errors.push(`${manifest.id}: SEO SSR/static output plan is required when SEO is enabled.`)
  if (manifest.mobile?.required && !manifest.mobile.pullToRefresh) errors.push(`${manifest.id}: mobile shell refresh behavior must be explicit.`)
  if (manifest.forms?.required && !manifest.forms.workflows?.length) errors.push(`${manifest.id}: form workflows are required when forms are enabled.`)
  if (manifest.forms?.required && !manifest.forms.source) errors.push(`${manifest.id}: form source contract is required when forms are enabled.`)
  if (manifest.forms?.workflows?.some((workflow) => workflow.id === "operational-records") && !manifest.forms.recordForms?.length) errors.push(`${manifest.id}: operational record form mappings are required.`)
  if (manifest.motion?.required && !manifest.motion.source) errors.push(`${manifest.id}: motion source contract is required when motion is enabled.`)
  if (manifest.motion?.required && !manifest.motion.targets?.some((target) => target.id === "major-card")) errors.push(`${manifest.id}: major-card motion target is required.`)
  if (manifest.motion?.required && !manifest.motion.targets?.some((target) => target.id === "card-child")) errors.push(`${manifest.id}: card-child motion target is required.`)
  return errors
}

export const loadSystemCompileReports = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/system")
  if (!await exists(root)) return []
  return Promise.all((await readdir(root)).filter((name) => name.endsWith(".json")).sort().map(async (name) => ({ name, report: await readJson(resolve(root, name)) })))
}

export const loadAppCompositionManifests = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/app")
  if (!await exists(root)) return []
  const dirs = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const loaded = await Promise.all(dirs.map(async (id) => {
    const path = appCompositionManifestPath(projectRoot, id)
    if (!await exists(path)) return null
    return { id, name: "manifest.json", manifest: await readJson(path) }
  }))
  return loaded.filter(Boolean)
}

// endregion SYSTEM COMPILER
