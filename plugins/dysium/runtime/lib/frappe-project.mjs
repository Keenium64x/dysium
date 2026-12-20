import { spawn } from "node:child_process"
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises"
import { basename, resolve } from "node:path"
import { detectPackageManager, frappeDefaultShadcnItems, installComponents } from "./install.mjs"
import { detectProject } from "./project.mjs"
import { exists, readJson } from "./io.mjs"
import { configName } from "./config.mjs"

// =============================================================================
// region FRAPPE PROJECT INITIALIZATION
// =============================================================================

export const runCommand = (command, args, { cwd }) => new Promise((resolvePromise, reject) => {
  const child = spawn(command, args, { cwd, stdio: "inherit" })
  child.on("error", reject)
  child.on("exit", (code) => {
    if (code === 0) resolvePromise()
    else reject(new Error(`${command} ${args.join(" ")} failed with exit code ${code}`))
  })
})

const isFrappeBench = async (benchRoot) => (
  await exists(resolve(benchRoot, "sites", "apps.txt"))
  && await exists(resolve(benchRoot, "apps", "frappe"))
)

const isFrappeAppRoot = async (appRoot) => {
  const hooksPath = resolve(appRoot, basename(appRoot), "hooks.py")
  if (await exists(hooksPath)) return true
  const entries = await readdir(appRoot).catch(() => [])
  for (const name of entries) {
    if (name === "node_modules" || name.startsWith(".")) continue
    if (await exists(resolve(appRoot, name, "hooks.py"))) return true
  }
  return false
}

const loadPackageName = async (root) => {
  const packagePath = resolve(root, "package.json")
  if (!await exists(packagePath)) return null
  return (await readJson(packagePath)).name ?? null
}

const readTextIfExists = async (path) => await exists(path) ? readFile(path, "utf8") : ""

const resolveExistingFile = async (paths) => {
  for (const path of paths) {
    if (await exists(path)) return path
  }
  return null
}

const writeJsonFile = async (path, value) => {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8")
}

const ensureDesyiumPackageManager = async (frontendRoot, packageManager) => {
  const path = resolve(frontendRoot, configName)
  if (!await exists(path)) return false
  const config = await readJson(path)
  if (config.packageManager === packageManager) return false
  await writeJsonFile(path, { ...config, packageManager })
  return true
}

const parseJsonc = (source) => {
  let output = ""
  let inString = false
  let escaped = false
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    const next = source[index + 1]
    if (inString) {
      output += char
      if (escaped) {
        escaped = false
      } else if (char === "\\") {
        escaped = true
      } else if (char === "\"") {
        inString = false
      }
      continue
    }
    if (char === "\"") {
      inString = true
      output += char
      continue
    }
    if (char === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") index += 1
      output += "\n"
      continue
    }
    if (char === "/" && next === "*") {
      index += 2
      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) index += 1
      index += 1
      continue
    }
    output += char
  }
  return JSON.parse(output)
}

const defaultShadcnConfig = () => ({
  "$schema": "https://shadcn-vue.com/schema.json",
  style: "new-york",
  typescript: true,
  tailwind: {
    config: "tailwind.config.js",
    css: "src/index.css",
    baseColor: "neutral",
    cssVariables: true,
    prefix: "",
  },
  aliases: {
    components: "@/components",
    utils: "@/lib/utils",
    ui: "@/components/ui",
    composables: "@/composables",
    lib: "@/lib",
  },
  iconLibrary: "lucide",
  pointer: false,
  rtl: false,
})

const ensureJsonDirectory = async (path) => {
  await mkdir(resolve(path, ".."), { recursive: true })
}

const defaultFrappeComponentReadiness = (appName, appTitle) => ({
  schemaVersion: 1,
  id: `${appName}-component-readiness`,
  status: "draft-ready-for-audit",
  station: "component-readiness-before-screen-build",
  responsibility: "Define shell, dialog, form, table, role/session, and workflow components before custom Frappe screens or backend business logic are expanded.",
  brandDependency: "frontend/.desyium/brand.json",
  rules: [
    "Create or restore the brand packet before screen implementation.",
    "Select and sort reusable Desyium components before writing custom Vue screens.",
    "Use shadcn-vue as the default component base through a project-owned connector.",
    "Use Reka directly only when designing a primitive component from scratch; otherwise consume it through shadcn-vue.",
    "Use the canonical Doppio frontend source root at frontend/.",
    "Do not build the primary app UI in public/js or public/css.",
    "Keep private-app SEO, proprietary license, and Vue validation in place before build.",
  ],
  providerStatus: {
    defaultProvider: "shadcn-vue",
    primitiveLayer: "reka-ui via shadcn-vue internals",
    connector: "src/desyium/index.custom.js",
    requiredProviderComponents: [
      "badge",
      "button",
      "card",
      "checkbox",
      "command",
      "dialog",
      "dropdown-menu",
      "input",
      "label",
      "popover",
      "progress",
      "scroll-area",
      "select",
      "separator",
      "switch",
      "table",
      "tabs",
      "textarea",
    ],
  },
  groups: [
    { id: "shell", components: ["topbar", "mode-tabs", "operator-status", "session-actions"] },
    { id: "dialog", components: ["role-dialog", "pin-dialog", "confirmation-dialog", "record-dialog"] },
    { id: "forms", components: ["text-input", "select", "combobox", "checkbox", "switch", "textarea"] },
    { id: "tables", components: ["filter-bar", "list-view", "ledger-row", "summary-row"] },
    { id: "workflow", components: ["primary-action", "secondary-action", "progress", "status-badge"] },
  ],
  nextAudit: `Compare ${appTitle} frontend components against this inventory before adding custom business screens.`,
})

const ensureFrontendValidationScripts = async (frontendRoot, packageManager) => {
  const packagePath = resolve(frontendRoot, "package.json")
  const packageJson = await readJson(packagePath)
  const scripts = packageJson.scripts ?? {}
  const runner = packageManager === "yarn" ? "yarn validate:vue" : "npm run validate:vue"
  const build = scripts.build ?? "vite build"
  packageJson.scripts = {
    ...scripts,
    "validate:vue": scripts["validate:vue"] ?? "vue-tsc --build",
    build: build.includes("validate:vue") ? build.replace(/^npm run validate:vue/, runner) : `${runner} && ${build}`,
  }
  await writeJsonFile(packagePath, packageJson)
}

const ensureFrappeShadcnConfig = async (frontendRoot) => {
  const configPath = resolve(frontendRoot, "components.json")
  if (!await exists(configPath)) await writeJsonFile(configPath, defaultShadcnConfig())
  await mkdir(resolve(frontendRoot, "src", "components", "ui"), { recursive: true })
  await mkdir(resolve(frontendRoot, "src", "lib"), { recursive: true })
  await mkdir(resolve(frontendRoot, "src", "composables"), { recursive: true })
}

const ensureTsconfigAliasFile = async (tsconfigPath) => {
  if (!await exists(tsconfigPath)) return
  const tsconfig = parseJsonc(await readFile(tsconfigPath, "utf8"))
  tsconfig.compilerOptions = {
    ...(tsconfig.compilerOptions ?? {}),
    ignoreDeprecations: "6.0",
    baseUrl: ".",
    paths: {
      ...(tsconfig.compilerOptions?.paths ?? {}),
      "@/*": ["src/*"],
    },
  }
  await writeJsonFile(tsconfigPath, tsconfig)
}

const ensureTsconfigAlias = async (frontendRoot) => {
  await ensureTsconfigAliasFile(resolve(frontendRoot, "tsconfig.json"))
  await ensureTsconfigAliasFile(resolve(frontendRoot, "tsconfig.app.json"))
}

const ensureVueTsconfigDefaults = async (frontendRoot) => {
  const tsconfigPath = resolve(frontendRoot, "tsconfig.json")
  if (!await exists(tsconfigPath)) {
    await writeJsonFile(tsconfigPath, {
      files: [],
      references: [
        { path: "./tsconfig.app.json" },
      ],
    })
  }
  const appTsconfigPath = resolve(frontendRoot, "tsconfig.app.json")
  if (!await exists(appTsconfigPath)) {
    await writeJsonFile(appTsconfigPath, {
      extends: "@vue/tsconfig/tsconfig.dom.json",
      include: ["env.d.ts", "src/**/*", "src/**/*.vue", "vite-env.d.ts"],
      exclude: ["src/**/__tests__/*"],
      compilerOptions: {
        tsBuildInfoFile: "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
      },
    })
  }
}

const ensureFrappeLocalDevServer = async (frontendRoot, appName) => {
  const viteConfigPath = await resolveExistingFile([
    resolve(frontendRoot, "vite.config.ts"),
    resolve(frontendRoot, "vite.config.js"),
    resolve(frontendRoot, "vite.config.mts"),
    resolve(frontendRoot, "vite.config.mjs"),
  ])
  if (!viteConfigPath) return
  const localHost = `${appName}.localhost`
  let source = await readFile(viteConfigPath, "utf8")
  if (/server\s*:/.test(source)) {
    source = source
      .replace(/port:\s*\d+/, "port: 8080")
      .replace(/host:\s*['\"][^'\"]+['\"]/, `host: "${localHost}"`)
  } else {
    source = source.replace(/(export\s+default\s+(?:defineConfig\()?\{\s*)/, `$1\n  server: {\n    host: "${localHost}",\n    allowedHosts: ["${localHost}"],\n    port: 8080,\n    strictPort: true,\n  },\n  `)
    await writeFile(viteConfigPath, source, "utf8")
    return
  }
  if (!/strictPort:\s*true/.test(source)) {
    source = source.replace(/(port:\s*8080,?)/, `$1\n\t\tstrictPort: true,`)
  }
  if (!/allowedHosts:\s*\[/.test(source)) {
    source = source.replace(/(host:\s*["'][^"']+["'],?)/, `$1\n\t\tallowedHosts: ["${localHost}"],`)
  } else {
    source = source.replace(/allowedHosts:\s*\[[^\]]*\]/, `allowedHosts: ["${localHost}"]`)
  }
  await writeFile(viteConfigPath, source, "utf8")
}

const ensureVueTypeScriptSupport = async (frontendRoot) => {
  const envPath = resolve(frontendRoot, "src", "env.d.ts")
  const viteTypesPath = resolve(frontendRoot, "vite-env.d.ts")
  if (!await exists(envPath)) {
    await writeFile(envPath, `declare module "*.vue" {
\timport type { DefineComponent } from "vue"
\tconst component: DefineComponent<object, object, unknown>
\texport default component
}
`, "utf8")
  }

  if (!await exists(viteTypesPath)) {
    await writeFile(viteTypesPath, `/// <reference types="vite/client" />
`, "utf8")
  }

  const nodeTsconfigPath = resolve(frontendRoot, "tsconfig.node.json")
  if (await exists(nodeTsconfigPath)) {
    const nodeTsconfig = parseJsonc(await readFile(nodeTsconfigPath, "utf8"))
    const include = new Set(nodeTsconfig.include ?? [])
    include.add("vite.config.ts")
    include.add("vite-env.d.ts")
    nodeTsconfig.include = [...include]
    await writeJsonFile(nodeTsconfigPath, nodeTsconfig)
  }

  const proxyPath = resolve(frontendRoot, "proxyOptions.ts")
  if (await exists(proxyPath)) {
    const source = await readFile(proxyPath, "utf8")
    const typed = source
      .replace("router: function(req) {", "router: function(req: { headers: { host?: string } }) {")
      .replace("req.headers.host.split(':')[0]", "(req.headers.host ?? 'localhost').split(':')[0]")
    if (typed !== source) await writeFile(proxyPath, typed, "utf8")
  }
}

const ensureFrontendSeoDefaults = async (frontendRoot, appTitle) => {
  const indexPath = resolve(frontendRoot, "index.html")
  let html = await readTextIfExists(indexPath)
  if (!html) return
  html = html.replace(/<title>.*?<\/title>/, `<title>${appTitle}</title>`)
  const seo = [
    '<meta name="robots" content="noindex,nofollow,noarchive" />',
    '<meta name="application-name" content="__APP_TITLE__" />'.replace("__APP_TITLE__", appTitle),
    '<meta name="theme-color" content="#2f5d46" />',
  ]
  for (const tag of seo) {
    const name = tag.match(/name="([^"]+)"/)?.[1]
    if (name && html.includes(`name="${name}"`)) continue
    if (tag.includes("theme-color") && html.includes('name="theme-color"')) continue
    html = html.replace("</head>", `    ${tag}\n  </head>`)
  }
  await writeFile(indexPath, html, "utf8")
}

const ensureClosedLicense = async (appRoot, appTitle) => {
  const licensePath = resolve(appRoot, "license.txt")
  await writeFile(
    licensePath,
    `Proprietary License\n\n${appTitle} is closed-source private software. All rights reserved unless a separate written license says otherwise.\n`,
    "utf8",
  )
}

const ensureHookLicense = async (appRoot) => {
  const entries = await readdir(appRoot).catch(() => [])
  for (const name of entries) {
    const hooksPath = resolve(appRoot, name, "hooks.py")
    const candidate = resolve(appRoot, name)
    if (!(await stat(candidate)).isDirectory()) continue
    if (!await exists(hooksPath)) continue
    const source = await readFile(hooksPath, "utf8")
    if (source.includes('app_license = "proprietary"')) return
    const nextSource = /app_license = ["'][^"']+["']/.test(source)
      ? source.replace(/app_license = ["'][^"']+["']/, 'app_license = "proprietary"')
      : `${source.trimEnd()}\napp_license = "proprietary"\n`
    await writeFile(hooksPath, nextSource, "utf8")
    return
  }
}

const findSingleDoppioSpa = async (appRoot) => {
  const entries = await readdir(appRoot).catch(() => [])
  const spaDirectories = []
  for (const name of entries) {
    if (name === "frontend" || name === "node_modules" || name.startsWith(".")) continue
    const candidate = resolve(appRoot, name)
    if (!(await stat(candidate)).isDirectory()) continue
    const packageName = await loadPackageName(candidate)
    if (!packageName) continue
    if (await exists(resolve(candidate, "vite.config.js")) || await exists(resolve(candidate, "vite.config.ts"))) {
      spaDirectories.push(candidate)
    }
  }
  return spaDirectories.length === 1 ? spaDirectories[0] : null
}

export const buildFrappeAppPlan = ({ benchRoot, appName, appTitle = appName }) => ({
  schemaVersion: 1,
  station: "frappe-project-initializer",
  appName,
  appTitle,
  benchRoot,
  appRoot: resolve(benchRoot, "apps", appName),
  frontendRoot: resolve(benchRoot, "apps", appName, "frontend"),
  commands: [
    `bench init ${benchRoot}`,
    `cd ${benchRoot}`,
    "bench get-app https://github.com/NagariaHussain/doppio",
    `bench new-app ${appName}`,
    `bench add-spa --app ${appName} --name frontend --framework vue --typescript --tailwindcss`,
    `cd ${resolve(benchRoot, "apps", appName)}`,
    "desyium init --profile doppio --frontend frontend --preset app --apply",
  ],
  invariant: "A Frappe app frontend source root is always <bench>/apps/<app>/frontend.",
})

export const applyFrappeAppFrontend = async ({ appRoot, preset = "app", install = false } = {}) => {
  const resolvedAppRoot = resolve(appRoot)
  if (!await isFrappeAppRoot(resolvedAppRoot)) throw new Error(`Not a Frappe app root: ${resolvedAppRoot}`)

  const frontendRoot = resolve(resolvedAppRoot, "frontend")
  if (!await exists(frontendRoot)) {
    const spa = await findSingleDoppioSpa(resolvedAppRoot)
    if (spa) await rename(spa, frontendRoot)
  }

  const detected = await detectProject(resolvedAppRoot, { profile: "doppio", frontend: "frontend" })
  const packageManager = await detectPackageManager(detected.projectRoot)
  return {
    appRoot: resolvedAppRoot,
    frontendRoot: detected.projectRoot,
    profile: detected.profile,
    preset,
    packageManager,
    nextCommand: `desyium init --profile doppio --frontend frontend --preset ${preset}${install ? " --install" : ""} --apply`,
  }
}

export const runFrappeInitializationCommand = async ({ appRoot, appTitle = basename(resolve(appRoot)), preset = "app", install = false }) => {
  const result = await applyFrappeAppFrontend({ appRoot, preset, install })
  const initialized = await exists(resolve(result.frontendRoot, configName))
  const args = initialized
    ? ["sync", "--frontend", "frontend"]
    : ["init", "--profile", "doppio", "--frontend", "frontend", "--preset", preset, "--apply"]
  if (!initialized && install) args.push("--install")
  await runCommand(process.execPath, [resolve(import.meta.dirname, "../bin/desyium.mjs"), ...args], { cwd: result.appRoot })
  await ensureClosedLicense(result.appRoot, appTitle)
  await ensureHookLicense(result.appRoot)
  await ensureFrontendSeoDefaults(result.frontendRoot, appTitle)
  await ensureFrontendValidationScripts(result.frontendRoot, result.packageManager)
  await ensureDesyiumPackageManager(result.frontendRoot, result.packageManager)
  await ensureFrappeShadcnConfig(result.frontendRoot)
  await ensureVueTsconfigDefaults(result.frontendRoot)
  if (install) {
    await installComponents(
      result.frontendRoot,
      frappeDefaultShadcnItems.map((item) => ({
        source: `@/components/ui/${item}`,
        install: { type: "shadcn", items: [item] },
      })),
      result.packageManager,
    )
  }
  await ensureTsconfigAlias(result.frontendRoot)
  await ensureFrappeLocalDevServer(result.frontendRoot, basename(result.appRoot))
  await ensureVueTypeScriptSupport(result.frontendRoot)
  const readinessPath = resolve(result.frontendRoot, ".desyium", "component-readiness.json")
  if (!await exists(readinessPath)) {
    await ensureJsonDirectory(readinessPath)
    await writeJsonFile(readinessPath, defaultFrappeComponentReadiness(basename(result.appRoot), appTitle))
  }
  return result
}

export const applyFrappeNewAppCommand = async ({ benchRoot, appName, appTitle = appName, preset = "app", install = false }) => {
  const resolvedBenchRoot = resolve(benchRoot)
  const plan = buildFrappeAppPlan({ benchRoot: resolvedBenchRoot, appName, appTitle })
  if (!await isFrappeBench(resolvedBenchRoot)) {
    throw new Error(`Bench does not exist yet: ${resolvedBenchRoot}. Run the command plan first:\n${plan.commands.join("\n")}`)
  }

  if (!await exists(plan.appRoot)) {
    throw new Error(`Frappe app does not exist yet: ${plan.appRoot}. Run bench new-app ${appName}, then rerun desyium frappe new-app ${appName} --bench ${resolvedBenchRoot} --apply.`)
  }

  if (!await exists(plan.frontendRoot)) {
    const hasDoppio = await exists(resolve(resolvedBenchRoot, "apps", "doppio"))
    if (!hasDoppio) {
      await runCommand("bench", ["get-app", "https://github.com/NagariaHussain/doppio"], { cwd: resolvedBenchRoot })
    }
    await runCommand("bench", ["add-spa", "--app", appName, "--name", "frontend", "--framework", "vue", "--typescript", "--tailwindcss"], { cwd: resolvedBenchRoot })
  }
  const applied = await runFrappeInitializationCommand({ appRoot: plan.appRoot, appTitle, preset, install })
  return { ...plan, applied }
}

// endregion FRAPPE PROJECT INITIALIZATION
