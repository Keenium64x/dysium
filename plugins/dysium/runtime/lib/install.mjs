import { spawn } from "node:child_process"
import { mkdir, readdir, readFile, writeFile, stat } from "node:fs/promises"
import { exists } from "./io.mjs"
import { relative, resolve } from "node:path"

// =============================================================================
// region CROSS-PLATFORM PROCESS AND PACKAGE MANAGERS
// =============================================================================

const managers = {
  npm: {
    lockfile: "package-lock.json",
    install: (packages, dev = false) => ["npm", ["install", ...(dev ? ["--save-dev"] : []), ...packages]],
    exec: (pkg, args) => ["npx", ["--yes", pkg, ...args]],
  },
  pnpm: {
    lockfile: "pnpm-lock.yaml",
    install: (packages, dev = false) => ["pnpm", ["add", ...(dev ? ["--save-dev"] : []), ...packages]],
    exec: (pkg, args) => ["pnpm", ["dlx", pkg, ...args]],
  },
  yarn: {
    lockfile: "yarn.lock",
    install: (packages, dev = false) => ["yarn", ["add", ...(dev ? ["--dev"] : []), ...packages]],
    exec: (pkg, args) => ["npx", ["--yes", pkg, ...args]],
  },
  bun: {
    lockfile: "bun.lockb",
    alternateLockfile: "bun.lock",
    install: (packages, dev = false) => ["bun", ["add", ...(dev ? ["--dev"] : []), ...packages]],
    exec: (pkg, args) => ["bunx", [pkg, ...args]],
  },
}

export const shadcnRuntimePackages = Object.freeze([
  "@internationalized/date",
  "@lucide/vue",
  "@vueuse/core",
  "class-variance-authority",
  "clsx",
  "lucide-vue-next",
  "reka-ui",
  "tailwind-merge",
])

export const frappeDefaultShadcnItems = Object.freeze([
  "badge",
  "button",
  "calendar",
  "card",
  "checkbox",
  "command",
  "dialog",
  "dropdown-menu",
  "input",
  "label",
  "popover",
	"range-calendar",
  "progress",
  "scroll-area",
  "select",
  "separator",
  "switch",
  "table",
  "tabs",
  "textarea",
])

export const shadcnUtilitySource = `import { clsx } from "clsx"\nimport { twMerge } from "tailwind-merge"\n\nexport function cn(...inputs) {\n  return twMerge(clsx(inputs))\n}\n`
export const shadcnUtilityDeclarationSource = `export function cn(...inputs: unknown[]): string\n`

const frappeUiPackage = "frappe-ui"
const frappeUiViteImport = `import frappeui from "frappe-ui/vite"`
const frappeUiVitePlugin = "frappeui({ frappeProxy: false, jinjaBootData: false, buildConfig: false })"
const frappeUiOptimizeDeps = `optimizeDeps: { exclude: ["frappe-ui"], include: ["feather-icons"] },`
const viteConfigCandidates = Object.freeze([
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.ts",
])

export const supportedPackageManagers = Object.freeze(Object.keys(managers))

export const packageManagerCommand = (packageManager, operation, ...args) => managers[assertPackageManager(packageManager)][operation](...args)

export const assertPackageManager = (value) => {
  if (!managers[value]) throw new Error(`Unsupported package manager: ${value}. Use ${supportedPackageManagers.join(", ")}.`)
  return value
}

export const detectPackageManager = async (projectRoot, requested) => {
  if (requested) return assertPackageManager(requested)
  for (const [id, manager] of Object.entries(managers)) {
    if (await exists(resolve(projectRoot, manager.lockfile))) return id
    if (manager.alternateLockfile && await exists(resolve(projectRoot, manager.alternateLockfile))) return id
  }
  const agent = process.env.npm_config_user_agent?.split("/")[0]
  return managers[agent] ? agent : "npm"
}

export const run = (command, args, cwd, { capture = false } = {}) => new Promise((resolveRun, reject) => {
  const executable = process.platform === "win32" && !command.endsWith(".cmd") ? `${command}.cmd` : command
  const child = spawn(executable, args, { cwd, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit", shell: false })
  let stdout = ""
  let stderr = ""
  if (capture) {
    child.stdout.on("data", (chunk) => { stdout += chunk })
    child.stderr.on("data", (chunk) => { stderr += chunk })
  }
  child.on("error", reject)
  child.on("close", (code) => code === 0
    ? resolveRun({ stdout, stderr })
    : reject(new Error(`${command} exited with code ${code}${stderr ? `\n${stderr.trim()}` : ""}`)))
})

export const installProjectDependencies = async (projectRoot, packageManager) => {
  const manager = managers[assertPackageManager(packageManager)]
  const [command, args] = packageManager === "npm" ? ["npm", ["install"]] : [packageManager, ["install"]]
  return run(command, args, projectRoot)
}

// A folder is a component only once it has its index: an install that stopped
// halfway leaves the folder behind, and counting it would never repair it.
const sourceExists = async (projectRoot, source) => {
  if (!source?.startsWith("@/")) return false
  const path = resolve(projectRoot, "src", source.slice(2))
  if (await exists(`${path}.vue`) || await exists(resolve(path, "index.js")) || await exists(resolve(path, "index.ts"))) return true
  return await exists(path) && !(await stat(path)).isDirectory()
}

export const resolveMissingShadcnItems = async (projectRoot, components) => {
  const missing = []
  for (const component of components.filter((item) => item.install.type === "shadcn")) {
    if (component.bundledSource) {
      for (const item of component.install.items) {
        if (!await sourceExists(projectRoot, `@/components/ui/${item}`)) missing.push(item)
      }
    } else if (!await sourceExists(projectRoot, component.source)) {
      missing.push(...component.install.items)
    }
  }
  return unique(missing)
}

export const resolveMissingPackages = async (projectRoot, packages) => {
  const packagePath = resolve(projectRoot, "package.json")
  if (!await exists(packagePath)) return unique(packages)
  const packageJson = JSON.parse(await readFile(packagePath, "utf8"))
  const declared = { ...packageJson.dependencies, ...packageJson.devDependencies }
  return unique(packages).filter((name) => !declared[name])
}

// =============================================================================
// region TAILWIND CONFIG REPAIR
// =============================================================================

const tailwindConfigCandidates = Object.freeze([
  "tailwind.config.js",
  "tailwind.config.ts",
  "tailwind.config.mjs",
  "tailwind.config.cjs",
])

export const findTailwindConfig = async (projectRoot) => {
  for (const candidate of tailwindConfigCandidates) {
    const path = resolve(projectRoot, candidate)
    if (await exists(path)) return path
  }
  return null
}

/*
 * `shadcn-vue add` appends its own `colors:` key to theme.extend rather than
 * merging into the one already there. Two keys in one object literal is legal
 * JavaScript and the later one wins, so every brand colour this system had
 * mapped — border, input, ring, background, foreground, primary, secondary,
 * destructive, muted, accent, popover, card — silently stopped existing.
 *
 * It fails loudly only if something `@apply`s one of them, and quietly
 * everywhere else: a project whose build did not touch `border-border` would
 * ship stock neutral grey against a brand theme that still looked correct in
 * every token file.
 *
 * So the duplicate is detected and merged after every install. Reported rather
 * than silent, because a config this system rewrote is something the operator
 * should know it rewrote.
 */
export const findDuplicateColorKeys = (source) => {
  const matches = [...source.matchAll(/^[\t ]*['"]?colors['"]?\s*:\s*\{/gm)]
  return matches.map((match) => match.index)
}

const blockEnd = (source, openBraceIndex) => {
  let depth = 0
  for (let i = openBraceIndex; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1
    else if (source[i] === "}") {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

export const mergeDuplicateColorKeys = (source) => {
  const starts = findDuplicateColorKeys(source)
  if (starts.length < 2) return { source, merged: false }

  // The last one is what the installer appended; the first is the system's own.
  const lastStart = starts[starts.length - 1]
  const lastBrace = source.indexOf("{", lastStart)
  const lastEnd = blockEnd(source, lastBrace)
  if (lastEnd < 0) return { source, merged: false }

  const entries = source.slice(lastBrace + 1, lastEnd).replace(/^\s*\n/, "").replace(/\s*$/, "").replace(/,$/, "")
  if (!entries.trim()) return { source, merged: false }

  // Cut the duplicate key and whatever comma or blank line separated it from
  // its neighbour, so the object literal it lived in stays well formed.
  let cut = lastEnd + 1
  while (cut < source.length && /[,\s]/.test(source[cut])) cut += 1
  // Keep the newline and indentation that preceded the key, and keep whatever
  // followed on the cut line, which is the sibling key or the closing brace.
  let from = lastStart
  while (from > 0 && /[ \t]/.test(source[from - 1])) from -= 1
  const tail = source.slice(cut)
  const needsComma = !tail.trimStart().startsWith("}")
  const withoutDuplicate = source.slice(0, from) + (needsComma ? "" : "") + tail

  // Splice the entries into the first block, immediately before its brace, at
  // that brace's own indentation so the result reads like the rest of the file.
  const firstStart = withoutDuplicate.search(/^[\t ]*['"]?colors['"]?\s*:\s*\{/m)
  const firstBrace = withoutDuplicate.indexOf("{", firstStart)
  const firstEnd = blockEnd(withoutDuplicate, firstBrace)
  if (firstEnd < 0) return { source, merged: false }

  const head = withoutDuplicate.slice(0, firstEnd).replace(/\s*$/, "").replace(/,$/, "")
  const closing = withoutDuplicate.slice(firstEnd)
  return { source: `${head},\n${entries}\n${closing}`, merged: true }
}

/*
 * `shadcn-vue@latest` ships Tailwind v4 source. A v3 project compiles its
 * arbitrary-value syntax to NOTHING — not a fallback, nothing at all — so a
 * component installed this way renders with no width, no offset and no
 * position, which looks like a broken layout rather than a failed install.
 *
 * The sidebar is the worst case: `w-(--sidebar-width)` silently vanished, so
 * the sidebar had no width and overlapped the whole page. Nothing failed. The
 * build was green, the type-check was clean, `doctor` was 48/48 and 51 source
 * checks passed, because every one of them read source rather than rendered
 * output.
 *
 * So the installed files are converted to the syntax the project's own Tailwind
 * understands, and the conversion is reported.
 */
const v4ArbitraryValue = /\b([a-z]+(?:-[a-z]+)*)-\((--[a-z0-9-]+)\)/g

export const tailwindMajor = async (projectRoot) => {
  const packagePath = resolve(projectRoot, "package.json")
  if (!await exists(packagePath)) return null
  const packageJson = JSON.parse(await readFile(packagePath, "utf8"))
  const declared = packageJson.devDependencies?.tailwindcss ?? packageJson.dependencies?.tailwindcss
  if (!declared) return null
  const match = String(declared).match(/(\d+)/)
  return match ? Number(match[1]) : null
}

export const convertV4ArbitraryValues = (source) => {
  const converted = source.replace(v4ArbitraryValue, (_, utility, variable) => `${utility}-[${variable}]`)
  return { source: converted, changed: converted !== source }
}

export const alignProviderSyntax = async (projectRoot, uiDirectory = "src/components/ui") => {
  const major = await tailwindMajor(projectRoot)
  // Only v3 needs this. On v4 the shipped syntax is already correct, and
  // rewriting it would be the same mistake in the other direction.
  if (major !== 3) return []
  const root = resolve(projectRoot, uiDirectory)
  if (!await exists(root)) return []

  // The whole directory, not the components just asked for: installing the
  // sidebar also wrote sheet, tooltip, input, separator and button, and an
  // earlier install had already left the same syntax in SelectContent.
  const rewritten = []
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name)
      if (entry.isDirectory()) {
        await walk(path)
        continue
      }
      if (!/\.(vue|ts|js)$/.test(entry.name)) continue
      const { source, changed } = convertV4ArbitraryValues(await readFile(path, "utf8"))
      if (!changed) continue
      await writeFile(path, source, "utf8")
      rewritten.push(relative(projectRoot, path))
    }
  }
  await walk(root)
  return rewritten
}

export const repairTailwindConfig = async (projectRoot) => {
  const configPath = await findTailwindConfig(projectRoot)
  if (!configPath) return null
  const source = await readFile(configPath, "utf8")
  const { source: next, merged } = mergeDuplicateColorKeys(source)
  if (!merged) return null
  await writeFile(configPath, next, "utf8")
  return configPath
}

// endregion TAILWIND CONFIG REPAIR

export const installComponents = async (projectRoot, components, packageManager = "npm") => {
  const manager = managers[assertPackageManager(packageManager)]
  const selectedShadcnItems = unique(components.filter((item) => item.install.type === "shadcn").flatMap((item) => item.install.items))
  const shadcnItems = await resolveMissingShadcnItems(projectRoot, components)
  const packages = unique(components.flatMap((item) => item.install.packages ?? []))
  if (shadcnItems.length) {
    // Its generator resolves types from these while it writes a component, so
    // on a project without them the first install stops halfway.
    const first = await resolveMissingPackages(projectRoot, shadcnRuntimePackages)
    if (first.length) { const [command, args] = manager.install(first); await run(command, args, projectRoot) }
    const [command, args] = manager.exec("shadcn-vue@latest", ["add", "--yes", ...shadcnItems])
    await run(command, args, projectRoot)
    // The installer appends a second `colors:` key, which silently replaces
    // every brand colour mapped before it. Merged here rather than left for a
    // build to catch, because it only fails loudly if something @applies one.
    const utilityPath = resolve(projectRoot, "src/lib/utils.js")
    if (!await exists(utilityPath)) {
      await mkdir(resolve(projectRoot, "src/lib"), { recursive: true })
      await writeFile(utilityPath, shadcnUtilitySource, "utf8")
    }
    const utilityDeclarationPath = resolve(projectRoot, "src/lib/utils.d.ts")
    if (!await exists(utilityDeclarationPath)) {
      await mkdir(resolve(projectRoot, "src/lib"), { recursive: true })
      await writeFile(utilityDeclarationPath, shadcnUtilityDeclarationSource, "utf8")
    }
  }
  const runtimePackages = await resolveMissingPackages(projectRoot, [
    ...(selectedShadcnItems.length ? shadcnRuntimePackages : []),
    ...packages,
  ])
  if (runtimePackages.length) {
    const [command, args] = manager.install(runtimePackages)
    await run(command, args, projectRoot)
  }
  // Unconditional, including when the installer wrote nothing. Behind
  // `if (shadcnItems.length)` these never ran for a component already present,
  // which is precisely when a previous install's damage is still in place.
  if (selectedShadcnItems.length) {
    const repaired = await repairTailwindConfig(projectRoot)
    if (repaired) console.log(`desyium: merged a duplicate colors key the installer appended to ${repaired}`)
    // The installer ships Tailwind v4 source. On a v3 project its
    // arbitrary-value syntax compiles to nothing at all, so a component arrives
    // with no width and no position, and the result reads as a broken layout
    // rather than a failed install.
    const realigned = await alignProviderSyntax(projectRoot)
    if (realigned.length) console.log(`desyium: converted v4 arbitrary values to v3 syntax in ${realigned.length} provider file(s): ${realigned.join(", ")}`)
  }

  await ensureProviderIntegrations(projectRoot, components)
}

// =============================================================================
// region PROVIDER BUILD INTEGRATION
// =============================================================================

export const findViteConfig = async (projectRoot) => {
  for (const candidate of viteConfigCandidates) {
    const path = resolve(projectRoot, candidate)
    if (await exists(path)) return path
  }
  return null
}

const hasFrappeUiVitePlugin = (source) => source.includes("frappe-ui/vite") && /\bfrappeui\s*\(/.test(source)
const hasFrappeUiOptimizeExclusion = (source) => /optimizeDeps\s*:\s*\{[\s\S]*?exclude\s*:\s*\[[^\]]*["']frappe-ui["']/.test(source)
const hasFrappeUiOptimizeInclude = (source) => /optimizeDeps\s*:\s*\{[\s\S]*?include\s*:\s*\[[^\]]*["']feather-icons["']/.test(source)

export const hasFrappeUiViteIntegration = (source) => (
  hasFrappeUiVitePlugin(source)
  && hasFrappeUiOptimizeExclusion(source)
  && hasFrappeUiOptimizeInclude(source)
)

export const ensureFrappeUiViteIntegration = async (projectRoot) => {
  const configPath = await findViteConfig(projectRoot)
  if (!configPath) throw new Error("Frappe UI components require vite.config.js, vite.config.mjs, or vite.config.ts.")
  const current = await readFile(configPath, "utf8")
  if (hasFrappeUiViteIntegration(current)) return { configPath, changed: false }

  let integrated = current
  if (!hasFrappeUiVitePlugin(integrated)) {
    const pluginsPattern = /plugins\s*:\s*\[/
    if (!pluginsPattern.test(integrated)) {
      throw new Error(`Frappe UI components require a Vite plugins array in ${configPath}. Add frappe-ui/vite before retrying.`)
    }
    const importBoundary = [...integrated.matchAll(/^import\s.+$/gm)].at(-1)
    integrated = importBoundary
      ? `${integrated.slice(0, importBoundary.index + importBoundary[0].length)}\n${frappeUiViteImport}${integrated.slice(importBoundary.index + importBoundary[0].length)}`
      : `${frappeUiViteImport}\n${integrated}`
    integrated = integrated.replace(pluginsPattern, (match) => `${match}${frappeUiVitePlugin}, `)
  }
  if (!hasFrappeUiOptimizeExclusion(integrated) || !hasFrappeUiOptimizeInclude(integrated)) {
    if (/optimizeDeps\s*:/.test(integrated)) {
      if (!hasFrappeUiOptimizeExclusion(integrated)) {
        if (/optimizeDeps\s*:\s*\{[\s\S]*?exclude\s*:/.test(integrated)) throw new Error(`Frappe UI components require frappe-ui in optimizeDeps.exclude in ${configPath}.`)
        integrated = integrated.replace(/optimizeDeps\s*:\s*\{/, (match) => `${match} exclude: ["frappe-ui"],`)
      }
      if (!hasFrappeUiOptimizeInclude(integrated)) {
        if (/optimizeDeps\s*:\s*\{[\s\S]*?include\s*:/.test(integrated)) throw new Error(`Frappe UI components require feather-icons in optimizeDeps.include in ${configPath}.`)
        integrated = integrated.replace(/optimizeDeps\s*:\s*\{/, (match) => `${match} include: ["feather-icons"],`)
      }
    } else {
    const configRootPattern = /(export\s+default\s+(?:defineConfig\()?\{\s*)/
    if (!configRootPattern.test(integrated)) throw new Error(`Unable to locate the exported Vite configuration in ${configPath}.`)
    integrated = integrated.replace(configRootPattern, (match) => `${match}\n  ${frappeUiOptimizeDeps}\n  `)
    }
  }
  await writeFile(configPath, integrated, "utf8")
  return { configPath, changed: true }
}

export const ensureProviderIntegrations = async (projectRoot, components) => {
  const packages = new Set(components.flatMap((component) => component.install.packages ?? []))
  const results = []
  if (packages.has(frappeUiPackage)) results.push(await ensureFrappeUiViteIntegration(projectRoot))
  return results
}

// endregion PROVIDER BUILD INTEGRATION

export const installPackages = async (projectRoot, packages, packageManager = "npm", { dev = false } = {}) => {
  const selected = unique(packages)
  if (!selected.length) return
  const manager = managers[assertPackageManager(packageManager)]
  const [command, args] = manager.install(selected, dev)
  await run(command, args, projectRoot)
}

export const describeInstall = (components, packageManager = "npm") => {
  const manager = managers[assertPackageManager(packageManager)]
  const commands = []
  const shadcnItems = unique(components.filter((item) => item.install.type === "shadcn").flatMap((item) => item.install.items))
  const packages = unique(components.flatMap((item) => item.install.packages ?? []))
  if (shadcnItems.length) {
    commands.push(formatCommand(...manager.exec("shadcn-vue@latest", ["add", "--yes", ...shadcnItems])))
  }
  const runtimePackages = unique([...(shadcnItems.length ? shadcnRuntimePackages : []), ...packages])
  if (runtimePackages.length) commands.push(formatCommand(...manager.install(runtimePackages)))
  return commands
}

const unique = (values) => [...new Set(values)]
const formatCommand = (command, args) => [command, ...args].join(" ")

// endregion CROSS-PLATFORM PROCESS AND PACKAGE MANAGERS
