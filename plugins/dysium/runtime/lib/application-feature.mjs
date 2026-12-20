import { appendFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { basename, dirname, resolve } from "node:path"
import { assetRoot, packageRoot, resolveInside } from "./paths.mjs"
import { exists, readJson, writeJson } from "./io.mjs"
import { installPackages } from "./install.mjs"

// =============================================================================
// region APPLICATION FEATURE CATALOGUE
// =============================================================================

const cataloguePath = resolve(packageRoot, "catalogue/application-features.json")
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const appIdPattern = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){2,}$/
const nativeTemplates = Object.freeze([
  ["config.js", "src/native/config.js"],
  ["secureStore.js", "src/native/secureStore.js"],
  ["auth.js", "src/native/auth.js"],
  ["availability.js", "src/native/availability.js"],
  ["lifecycle.js", "src/native/lifecycle.js"],
  ["pullToRefresh.js", "src/native/pullToRefresh.js"],
  ["NativePullToRefresh.vue", "src/components/native/NativePullToRefresh.vue"],
  ["NativeSessionGate.vue", "src/components/native/NativeSessionGate.vue"],
  ["capacitor.config.ts", "capacitor.config.ts"],
])

export const loadApplicationFeatures = async () => readJson(cataloguePath)

export const resolveApplicationFeature = async (id) => {
  const feature = (await loadApplicationFeatures()).features.find((item) => item.id === id)
  if (!feature) throw new Error(`Unknown application feature: ${id}. Run desyium application feature list.`)
  return feature
}

export const validateApplicationFeatures = (catalogue) => {
  const errors = []
  const ids = new Set()
  for (const feature of catalogue.features ?? []) {
    if (!idPattern.test(feature.id ?? "")) errors.push(`Invalid application feature id: ${feature.id}`)
    if (ids.has(feature.id)) errors.push(`Duplicate application feature id: ${feature.id}`)
    ids.add(feature.id)
    for (const key of ["name", "status", "runtime", "job"]) if (!feature[key]) errors.push(`${feature.id}: ${key} is required`)
    for (const key of ["requires", "frontendDependencies", "developmentDependencies", "backendDependencies", "securityContract"]) {
      if (!Array.isArray(feature[key])) errors.push(`${feature.id}: ${key} must be an array`)
    }
  }
  return errors
}

// endregion APPLICATION FEATURE CATALOGUE

// =============================================================================
// region NATIVE MOBILE RUNTIME PLAN
// =============================================================================

const requiredOption = (value, name) => {
  if (!value || value === true) throw new Error(`native-mobile-runtime requires --${name}.`)
  return String(value).trim()
}

const normalizeOrigin = (value) => {
  const url = new URL(requiredOption(value, "production-origin"))
  if (url.protocol !== "https:") throw new Error("--production-origin must use HTTPS.")
  return url.origin
}

const snakeCase = (value) => value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase()
const frappeScrub = (value) => value.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase()
const titleCase = (value) => value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
const classCase = (value) => titleCase(value).replace(/[^A-Za-z0-9]/g, "")

export const buildNativeMobilePlan = async ({ projectRoot, options }) => {
  const feature = await resolveApplicationFeature("native-mobile-runtime")
  const appId = requiredOption(options["app-id"], "app-id")
  if (!appIdPattern.test(appId)) throw new Error("--app-id must use reverse-domain form, for example za.co.example.admin.")
  const appName = requiredOption(options["app-name"], "app-name")
  const productionOrigin = normalizeOrigin(options["production-origin"])
  const rootRoute = requiredOption(options["root-route"], "root-route")
  if (!rootRoute.startsWith("/")) throw new Error("--root-route must start with /.")
  const backendRoot = typeof options["frappe-app-path"] === "string" ? resolve(options["frappe-app-path"]) : null
  const apiNamespace = typeof options["api-namespace"] === "string"
    ? options["api-namespace"]
    : backendRoot ? `${basename(backendRoot)}.mobile_auth` : null
  if (!apiNamespace || !/^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)+$/.test(apiNamespace)) {
    throw new Error("native-mobile-runtime requires --api-namespace or --frappe-app-path from which it can be derived.")
  }
  const roles = String(options.roles || "System Manager").split(",").map((value) => value.trim()).filter(Boolean)
  const scheme = String(options.scheme || appName.replace(/[^A-Za-z0-9]/g, "") || "DesyiumMobile")
  const appSlug = snakeCase(appName)
  const refreshEvent = `${appSlug}:native-refresh-replay`
  const manifestPath = `.desyium/application-features/${feature.id}.json`
  return {
    feature, projectRoot, backendRoot, manifestPath,
    configuration: {
      id: feature.id, status: "ready", runtime: feature.runtime, appId, appName, productionOrigin,
      apiNamespace, rootRoute, scheme, roles, refreshEvent,
    },
    frontendFiles: nativeTemplates.map(([, destination]) => destination),
  }
}

// endregion NATIVE MOBILE RUNTIME PLAN

// =============================================================================
// region APPLICATION FEATURE INSTALLER
// =============================================================================

const substitutions = (plan) => ({
  "__APP_ID__": plan.configuration.appId,
  "__APP_NAME__": plan.configuration.appName,
  "__APP_SLUG__": snakeCase(plan.configuration.appName),
  "__PRODUCTION_ORIGIN__": plan.configuration.productionOrigin,
  "__PRODUCTION_HOST__": new URL(plan.configuration.productionOrigin).host,
  "__API_NAMESPACE__": plan.configuration.apiNamespace,
  "__ROOT_ROUTE__": plan.configuration.rootRoute,
  "__AUTH_SCHEME__": plan.configuration.scheme,
  "__REFRESH_EVENT__": plan.configuration.refreshEvent,
  "__JWT_CONFIG_KEY__": `${snakeCase(plan.configuration.appName)}_mobile_jwt_secret`,
  "__JWT_ISSUER__": snakeCase(plan.configuration.appName),
  "__JWT_AUDIENCE__": `${snakeCase(plan.configuration.appName)}-mobile`,
})

const renderTemplate = async (source, values) => {
  let content = await readFile(source, "utf8")
  for (const [token, value] of Object.entries(values)) content = content.replaceAll(token, value)
  return content
}

const writeRenderedTemplate = async (source, destination, values) => {
  if (await exists(destination)) throw new Error(`Refusing to overwrite existing application feature file: ${destination}`)
  await mkdir(resolve(destination, ".."), { recursive: true })
  const content = await renderTemplate(source, values)
  await writeFile(destination, content, "utf8")
}

const addFrappeHookContract = async (backendRoot, namespace) => {
  const hooksPath = resolveInside(backendRoot, "hooks.py")
  if (!await exists(hooksPath)) throw new Error(`Frappe hooks.py was not found under ${backendRoot}.`)
  const marker = "# region DESYIUM NATIVE MOBILE RUNTIME"
  const current = await readFile(hooksPath, "utf8")
  if (current.includes(marker)) return hooksPath
  await appendFile(hooksPath, `\n\n${marker}\ndesyium_mobile_auth_hooks = ["${namespace}.validate_mobile_jwt"]\nauth_hooks = [*globals().get("auth_hooks", []), *desyium_mobile_auth_hooks]\ndesyium_mobile_after_migrate = ["${namespace}.setup_mobile_jwt_secret"]\nafter_migrate = [*globals().get("after_migrate", []), *desyium_mobile_after_migrate]\n# endregion DESYIUM NATIVE MOBILE RUNTIME\n`, "utf8")
  return hooksPath
}

const addFrappePythonDependency = async (backendRoot, dependency) => {
  const requirementsPath = resolve(dirname(backendRoot), "requirements.txt")
  if (!await exists(requirementsPath)) throw new Error(`Frappe requirements.txt was not found beside ${backendRoot}.`)
  const current = await readFile(requirementsPath, "utf8")
  const declared = current.split(/\r?\n/).some((line) => line.trim().toLowerCase().startsWith(dependency.toLowerCase()))
  if (!declared) await appendFile(requirementsPath, `${current.endsWith("\n") || !current ? "" : "\n"}${dependency}\n`, "utf8")
  return requirementsPath
}

const discoverFrappeModule = async (backendRoot) => {
  const modulesPath = resolveInside(backendRoot, "modules.txt")
  if (!await exists(modulesPath)) throw new Error(`Frappe modules.txt was not found under ${backendRoot}.`)
  const moduleName = (await readFile(modulesPath, "utf8")).split(/\r?\n/).map((value) => value.trim()).find(Boolean)
  if (!moduleName) throw new Error(`No Frappe module is declared in ${modulesPath}.`)
  const directoryEntries = await readdir(backendRoot, { withFileTypes: true })
  for (const entry of directoryEntries) {
    if (entry.isDirectory() && entry.name !== "__pycache__" && await exists(resolve(backendRoot, entry.name, "doctype"))) {
      return { moduleName, modulePath: entry.name }
    }
  }
  return { moduleName, modulePath: snakeCase(moduleName) }
}

const installFrappeBackend = async (plan, values) => {
  if (!plan.backendRoot) return null
  const { moduleName, modulePath } = await discoverFrappeModule(plan.backendRoot)
  const sessionDoctype = `${titleCase(moduleName)} Mobile Auth Session`
  const backendValues = { ...values, "__SESSION_DOCTYPE__": sessionDoctype, "__SESSION_DOCTYPE_CLASS__": classCase(sessionDoctype), "__FRAPPE_MODULE__": moduleName, "__MOBILE_ROLES__": JSON.stringify(plan.configuration.roles) }
  const sourceRoot = resolve(assetRoot, "mobile/runtime/backend")
  const authDestination = resolveInside(plan.backendRoot, "mobile_auth.py")
  const doctypeId = frappeScrub(sessionDoctype)
  const doctypeRoot = resolveInside(plan.backendRoot, `${modulePath}/doctype/${doctypeId}`)
  await writeRenderedTemplate(resolve(sourceRoot, "mobile_auth.py"), authDestination, backendValues)
  await writeRenderedTemplate(resolve(sourceRoot, "mobile_auth_session.py"), resolve(doctypeRoot, `${doctypeId}.py`), backendValues)
  await writeRenderedTemplate(resolve(sourceRoot, "mobile_auth_session.json"), resolve(doctypeRoot, `${doctypeId}.json`), backendValues)
  await writeFile(resolve(doctypeRoot, "__init__.py"), "", { flag: "wx" })
  const hooksPath = await addFrappeHookContract(plan.backendRoot, plan.configuration.apiNamespace)
  const requirementsPath = await addFrappePythonDependency(plan.backendRoot, "PyJWT")
  return { authDestination, doctypeRoot, hooksPath, requirementsPath, sessionDoctype }
}

export const installNativeMobileRuntime = async ({ projectRoot, config, options, install = false }) => {
  if ((config.applicationFeatures ?? []).some((item) => item.id === "native-mobile-runtime")) {
    throw new Error("native-mobile-runtime is already configured. Run desyium application feature check native-mobile-runtime.")
  }
  const plan = await buildNativeMobilePlan({ projectRoot, options })
  const values = substitutions(plan)
  const templateRoot = resolve(assetRoot, "mobile/runtime")
  for (const [source, destination] of nativeTemplates) {
    await writeRenderedTemplate(resolve(templateRoot, source), resolveInside(projectRoot, destination), values)
  }
  const backend = await installFrappeBackend(plan, values)
  const manifest = {
    schemaVersion: 1, feature: plan.configuration, frontendFiles: plan.frontendFiles,
    backend: backend ? { ...backend, requiredPythonPackages: plan.feature.backendDependencies } : {
      status: "contract-required", requiredPythonPackages: plan.feature.backendDependencies,
      instruction: "Re-run application feature add with --frappe-app-path to install the Frappe token issuer, rotation store, auth hook, and migration hook.",
    },
    integration: {
      sessionGate: "Mount src/components/native/NativeSessionGate.vue above the authenticated application shell.",
      lifecycle: "Call initialiseNativeLifecycle(router) after router creation and register transient back consumers where needed.",
      refresh: "Mount NativePullToRefresh and call useNativePullToRefresh with the existing application refresh callback.",
      requests: "Use nativeAuthenticatedFetch for private native API requests.",
    },
  }
  await writeJson(resolveInside(projectRoot, plan.manifestPath), manifest)
  if (install) {
    await installPackages(projectRoot, plan.feature.frontendDependencies, config.packageManager)
    await installPackages(projectRoot, plan.feature.developmentDependencies, config.packageManager, { dev: true })
  }
  return { plan, manifest, config: { ...config, applicationFeatures: [...(config.applicationFeatures ?? []), plan.configuration] } }
}

export const inspectNativeMobileRuntime = async ({ projectRoot, config }) => {
  const registration = (config.applicationFeatures ?? []).find((item) => item.id === "native-mobile-runtime")
  if (!registration) return [{ name: "native mobile runtime", valid: true, detail: "not selected" }]
  const feature = await resolveApplicationFeature(registration.id)
  const checks = []
  const add = (name, valid, detail) => checks.push({ name, valid, detail })
  const manifestPath = resolveInside(projectRoot, `.desyium/application-features/${registration.id}.json`)
  add("native runtime manifest", await exists(manifestPath), `.desyium/application-features/${registration.id}.json`)
  for (const [, path] of nativeTemplates) add(`native source ${path}`, await exists(resolveInside(projectRoot, path)), path)
  const packageJson = await readJson(resolveInside(projectRoot, "package.json"))
  const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies }
  const missing = [...feature.frontendDependencies, ...feature.developmentDependencies].filter((name) => !dependencies[name])
  add("native runtime packages", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : "all Capacitor and secure-storage packages declared")
  if (await exists(manifestPath)) {
    const manifest = await readJson(manifestPath)
    add("native backend contract", manifest.backend?.status !== "contract-required", manifest.backend?.status === "contract-required" ? manifest.backend.instruction : manifest.backend?.authDestination)
  }
  return checks
}

// endregion APPLICATION FEATURE INSTALLER
