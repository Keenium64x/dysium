import { readdir } from "node:fs/promises"
import { relative, resolve } from "node:path"
import { catalogueRoot } from "./paths.mjs"
import { exists, readJson } from "./io.mjs"

// =============================================================================
// region ARCHITECTURE RESOLUTION
// =============================================================================

export const loadArchitectures = () => readJson(resolve(catalogueRoot, "architectures.json"))

const packageSignals = async (root) => {
  if (!await exists(resolve(root, "package.json"))) return null
  const packageJson = await readJson(resolve(root, "package.json"))
  const packages = { ...packageJson.dependencies, ...packageJson.devDependencies }
  const files = new Set(await readdir(root).catch(() => []))
  if (packages.next) return { id: "next-react", framework: "react", profile: "next", confidence: "high" }
  if (packages["@sveltejs/kit"]) return { id: "sveltekit", framework: "svelte", profile: "sveltekit", confidence: "high" }
  if (packages.astro) return { id: "astro", framework: "astro", profile: "astro", confidence: "high" }
  if (packages.vue && [...files].some((file) => /^vite\.config\./.test(file))) return { id: "vue-vite", framework: "vue", profile: "vue", confidence: "high" }
  if (packages.react && [...files].some((file) => /^vite\.config\./.test(file))) return { id: "react-vite", framework: "react", profile: "react-vite", confidence: "high" }
  return { id: "generic-web", framework: "unknown", profile: "generic-web", confidence: "low" }
}

export const detectArchitecture = async (requestedRoot, { frontend } = {}) => {
  const root = resolve(requestedRoot)
  if (frontend) {
    const projectRoot = resolve(root, frontend)
    const signal = await packageSignals(projectRoot)
    if (!signal) throw new Error(`No package.json found in selected frontend: ${projectRoot}`)
    return { requestedRoot: root, projectRoot, ...signal, id: signal.id === "vue-vite" ? "doppio-vue" : signal.id, profile: signal.id === "vue-vite" ? "doppio" : signal.profile }
  }
  const rootSignal = await packageSignals(root)
  if (rootSignal && rootSignal.id !== "generic-web") return { requestedRoot: root, projectRoot: root, ...rootSignal }
  const candidates = []
  for (const name of ["frontend", "client", "web", "ui"]) {
    const projectRoot = resolve(root, name)
    const signal = await packageSignals(projectRoot)
    if (signal && signal.id !== "generic-web") candidates.push({ requestedRoot: root, projectRoot, ...signal, id: signal.id === "vue-vite" ? "doppio-vue" : signal.id, profile: signal.id === "vue-vite" ? "doppio" : signal.profile })
  }
  if (candidates.length === 1) return candidates[0]
  if (candidates.length > 1) throw new Error(`Multiple frontends found. Pass --frontend <path>: ${candidates.map((item) => relative(root, item.projectRoot)).join(", ")}`)
  if (await exists(resolve(root, "hooks.py")) || await exists(resolve(root, "modules.txt"))) return { requestedRoot: root, projectRoot: root, id: "frappe-custom", framework: "frappe", profile: "frappe-custom", confidence: "medium" }
  return { requestedRoot: root, projectRoot: root, id: "generic-web", framework: "unknown", profile: "generic-web", confidence: "low" }
}

export const resolveArchitectureAdapter = async (detected, catalogue = null) => {
  const source = catalogue ?? await loadArchitectures()
  const adapter = source.architectures.find((entry) => entry.id === detected.id) ?? source.architectures.find((entry) => entry.id === "generic-web")
  return { ...adapter, detected: { projectRoot: detected.projectRoot, requestedRoot: detected.requestedRoot, framework: detected.framework, profile: detected.profile, confidence: detected.confidence } }
}

// endregion ARCHITECTURE RESOLUTION
