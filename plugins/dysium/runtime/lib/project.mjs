import { copyFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { relative, resolve } from "node:path"
import { createConfig, distributionPackageName, saveConfig, systemVersion } from "./config.mjs"
import { exists, readJson, writeJson, writeOnce } from "./io.mjs"
import { applyPreset, resolvePreset } from "./presets.mjs"
import { assetRoot } from "./paths.mjs"
import { shadcnUtilitySource } from "./install.mjs"

// =============================================================================
// region PROJECT DETECTION AND SCAFFOLDING
// =============================================================================

const projectNamePattern = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/

export const assertProjectName = (name) => {
  if (!projectNamePattern.test(name ?? "")) throw new Error("Project name must be a valid lowercase npm package name.")
  return name
}

export const assertCreatableTarget = async (target) => {
  if (!await exists(target)) return
  // A freshly initialised repository holds only .git, and is the ordinary
  // place to scaffold a product (DYI-37ace662ce91).
  // So is the folder a project was planned in: its records, its words and the
  // plan it was filled from (plan.json), which no file of a frontend is called.
  const frontend = ["package.json", "package-lock.json", "jsconfig.json", "tsconfig.json", "components.json", "desyium.config.json"]
  const entries = (await readdir(target)).filter((entry) => ![".git", ".desyium", ".claude", ".DS_Store"].includes(entry) && !/^(?:DYSIUM|README|LICENSE|CLAUDE|AGENTS)\b/i.test(entry) && !/\.(?:txt|md)$/i.test(entry) && !(/\.json$/i.test(entry) && !frontend.includes(entry)))
  if (entries.length) throw new Error(`Target directory is not empty: ${target}`)
}

const isVuePackage = async (root) => {
  if (!await exists(resolve(root, "package.json"))) return false
  const packageJson = await readJson(resolve(root, "package.json"))
  const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies }
  return Boolean(dependencies.vue) && (
    await exists(resolve(root, "vite.config.js"))
    || await exists(resolve(root, "vite.config.ts"))
    || await exists(resolve(root, "vite.config.mjs"))
  )
}

const detectCanonicalDoppioFrontend = async (root) => {
  const canonical = resolve(root, "frontend")
  if (await isVuePackage(canonical)) return canonical

  const entries = await readdir(root).catch(() => [])
  const vueDirectories = []
  for (const name of entries) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const candidate = resolve(root, name)
    if (candidate === canonical) continue
    if (await isVuePackage(candidate)) vueDirectories.push(relative(root, candidate))
  }

  if (vueDirectories.length) {
    throw new Error(
      `Doppio/Frappe projects must use the canonical frontend directory. Found ${vueDirectories.join(", ")}. Rename the SPA to frontend or pass --frontend frontend after creating it.`
    )
  }

  throw new Error("No canonical Doppio frontend found. Run bench add-spa with the SPA source at frontend, then run desyium init --profile doppio --frontend frontend.")
}

export const detectProject = async (requestedRoot, { profile = "auto", frontend } = {}) => {
  const root = resolve(requestedRoot)
  if (frontend) {
    const selected = resolve(root, frontend)
    if (!await isVuePackage(selected)) throw new Error(`The selected frontend is not a supported Vue/Vite package: ${selected}`)
    if (profile === "doppio" && relative(root, selected) !== "frontend") {
      throw new Error("Doppio/Frappe projects must use --frontend frontend so Desyium mutates the same app-level source folder every Dysium Frappe project uses.")
    }
    return { requestedRoot: root, projectRoot: selected, profile: profile === "auto" ? "doppio" : profile }
  }
  if (profile !== "doppio" && await isVuePackage(root)) return { requestedRoot: root, projectRoot: root, profile: "vue" }
  if (profile === "doppio") return { requestedRoot: root, projectRoot: await detectCanonicalDoppioFrontend(root), profile: "doppio" }
  const candidates = []
  for (const name of ["frontend", "client", "web", "ui"]) {
    const candidate = resolve(root, name)
    if (await isVuePackage(candidate)) candidates.push(candidate)
  }
  if (profile === "doppio" || candidates.length) {
    if (candidates.length === 1) return { requestedRoot: root, projectRoot: candidates[0], profile: "doppio" }
    if (candidates.length > 1) throw new Error(`Multiple Vue frontends found. Pass --frontend <path>: ${candidates.map((item) => relative(root, item)).join(", ")}`)
  }
  if (!await exists(resolve(root, "package.json"))) throw new Error("No package.json found. Run from a Vue/Vite frontend or pass --frontend for a Doppio app.")
  throw new Error("Desyium currently supports Vue 3 + Vite and Doppio-generated Vue frontends.")
}

export const createVueProject = async ({ target, name, packageManager = "npm", preset = "minimal", packageSpec }) => {
  assertProjectName(name)
  await assertCreatableTarget(target)
  await mkdir(resolve(target, "src"), { recursive: true })
  const selectedPreset = resolvePreset(preset)
  const ssg = selectedPreset.rendering === "ssg"
  const packageJson = {
    name,
    private: true,
    version: "0.0.0",
    type: "module",
    scripts: { dev: "vite", build: ssg ? "vite-ssg build && node scripts/sitemap.mjs" : "vite build", preview: "vite preview" },
    // vite-ssg 29 requires these node lines (measured 2026-12-08), so the
    // constraint travels with the project instead of failing on a host.
    ...(ssg ? { engines: { node: "^22.22.2 || ^24.15.0 || >=26.0.0" } } : {}),
    dependencies: {
      vue: "^3.5.13",
      ...(selectedPreset.experiencePolicy?.dependency ? { [selectedPreset.experiencePolicy.dependency]: "^3.15.0" } : {}),
      // vue-router 5 peer-requires vite 7 or 8, which @vitejs/plugin-vue 5
      // does not accept; 4.6 is the line vite-ssg and vite 6 both take.
      ...(ssg || selectedPreset.id === "app" ? { "vue-router": "^4.6.5" } : {}),
      ...(ssg ? { "@unhead/vue": "^3.5.5" } : {}),
    },
    devDependencies: {
      // What Dysium writes does not need Dysium to run, so a project names it
      // only when asked to pin one. A line for it by default made npm install
      // fail wherever the package is not published (2026-12-20).
      ...(packageSpec ? { [distributionPackageName]: packageSpec } : {}),
      "@vitejs/plugin-vue": "^5.2.1",
      autoprefixer: "^10.4.20",
      postcss: "^8.4.49",
      tailwindcss: "^3.4.17",
      // @unhead/vue 3.5, which vite-ssg 29 brings, peer-requires vite
      // >=6.4.6, and npm refused the install on vite 5 (measured 2026-12-15).
      // 6.4 is the newest line @vitejs/plugin-vue 5 accepts.
      vite: ssg ? "^6.4.6" : "^5.4.11",
      ...(ssg ? { "vite-ssg": "^29.1.0" } : {}),
    }
  }
  await writeJson(resolve(target, "package.json"), packageJson)
  await writeOnce(resolve(target, ".gitignore"), `node_modules/\ndist/\n.vite/\nauto-imports.d.ts\ncomponents.d.ts\n*.log\n.DS_Store\n`)
  await writeOnce(resolve(target, "index.html"), `<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${name}</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>\n`)
  await writeOnce(resolve(target, "vite.config.js"), `import path from "node:path"\nimport vue from "@vitejs/plugin-vue"\nimport { defineConfig } from "vite"\n\nexport default defineConfig({\n  plugins: [vue()],\n  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },\n})\n`)
  await writeOnce(resolve(target, "postcss.config.js"), `export default { plugins: { tailwindcss: {}, autoprefixer: {} } }\n`)
  await writeOnce(resolve(target, "tailwind.config.js"), tailwindConfig)
  await writeOnce(resolve(target, "jsconfig.json"), `${JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["./src/*"] } }, exclude: ["node_modules", "dist"] }, null, 2)}\n`)
  await writeOnce(resolve(target, "components.json"), `${JSON.stringify({ "$schema": "https://shadcn-vue.com/schema.json", style: "new-york", typescript: false, tailwind: { config: "tailwind.config.js", css: "src/styles/app.css", baseColor: "neutral", cssVariables: true }, aliases: { components: "@/components", utils: "@/lib/utils", ui: "@/components/ui", composables: "@/composables", lib: "@/lib" } }, null, 2)}\n`)
  await writeOnce(resolve(target, "src/styles/app.css"), `@tailwind base;\n@tailwind components;\n@tailwind utilities;\n\nhtml,body,#app{min-height:100%;margin:0}body{background:var(--theme-canvas);color:var(--theme-text);font-family:var(--font-family-b)}*{box-sizing:border-box}\n`)
  await writeOnce(resolve(target, "src/lib/utils.js"), shadcnUtilitySource)
  if (ssg) await writePrerenderedEntry(target, name, selectedPreset)
  else {
    await writeOnce(resolve(target, "src/main.js"), `import { createApp } from "vue"\nimport App from "./App.vue"\nimport "@/styles/desyium/index.css"\nimport "@/styles/app.css"\n\ncreateApp(App).mount("#app")\n`)
    await writeOnce(resolve(target, "src/App.vue"), starterApp(selectedPreset))
  }
  let config = applyPreset(createConfig({ packageManager, preset }), selectedPreset)
  if (selectedPreset.experiencePolicy?.installByDefault) {
    const id = selectedPreset.experiencePolicy.default
    const source = `src/experiences/${id}.js`
    await mkdir(resolve(target, "src/experiences"), { recursive: true })
    await copyFile(resolve(assetRoot, `experiences/${id}.js`), resolve(target, source))
    config = { ...config, experiences: [{ id, source, target: "[data-experience-root]", status: "ready", engine: "gsap" }] }
  }
  await saveConfig(target, config)
  return { projectRoot: target, config, preset: selectedPreset }
}

export const inspectVueEntry = async (projectRoot) => {
  for (const path of ["src/main.js", "src/main.ts", "src/main.jsx", "src/main.tsx"]) {
    if (await exists(resolve(projectRoot, path))) return path
  }
  return null
}

export const integrationInstructions = async (projectRoot, config, profile) => ({
  profile,
  entry: await inspectVueEntry(projectRoot),
  styleImport: `import "@/${relative(config.paths.source, `${config.paths.styles}/index.css`).replaceAll("\\", "/")}"`,
  publicImport: `import * as System from "@/${relative(config.paths.source, config.paths.system).replaceAll("\\", "/")}"`,
})

export const applyStyleIntegration = async (projectRoot, config) => {
  const entry = await inspectVueEntry(projectRoot)
  if (!entry) throw new Error("No supported Vue application entry found under src/main.*")
  const path = resolve(projectRoot, entry)
  const current = await readFile(path, "utf8")
  const specifier = `@/${relative(config.paths.source, `${config.paths.styles}/index.css`).replaceAll("\\", "/")}`
  if (current.includes(specifier)) return { entry, changed: false, specifier }
  await writeFile(path, `import ${JSON.stringify(specifier)}\n${current}`, "utf8")
  return { entry, changed: true, specifier }
}

// The prerendered entry: vite-ssg owns the router and the head manager, so
// main.js exports createApp instead of mounting, App.vue is only the router
// outlet, and each page states its own title and description. The 404 route
// renders to dist/404.html, which Netlify serves for a miss, so a dead link
// answers 404 instead of the home page. Pages added later join routes.js; the
// sitemap step reads the built HTML, so it lists exactly what was rendered.
const writePrerenderedEntry = async (target, name, preset) => {
  await writeOnce(resolve(target, "src/main.js"), `import { ViteSSG } from "vite-ssg"\nimport App from "./App.vue"\nimport { routes } from "./routes.js"\nimport "@/styles/desyium/index.css"\nimport "@/styles/app.css"\n\n// vite-ssg renders every static route to HTML at build time and hydrates it in the browser.\nexport const createApp = ViteSSG(App, { routes, scrollBehavior: () => ({ top: 0 }) })\n`)
  await writeOnce(resolve(target, "src/routes.js"), `// Every static path here is prerendered by vite-ssg. Dynamic paths (with :params) are not, unless listed in ssgOptions.includedRoutes.\nexport const routes = [\n  { path: "/", name: "home", component: () => import("./pages/HomePage.vue") },\n  { path: "/404", name: "not-found", component: () => import("./pages/NotFoundPage.vue") },\n  { path: "/:pathMatch(.*)*", component: () => import("./pages/NotFoundPage.vue") },\n]\n`)
  await writeOnce(resolve(target, "src/App.vue"), `<script setup>\nimport { useHead } from "@unhead/vue"\n\n// index.html's own <title> is the site name, so it is not suffixed twice.\nconst site = ${JSON.stringify(name)}\nuseHead({ htmlAttrs: { lang: "en" }, titleTemplate: (title) => (title && title !== site ? \`\${title} · \${site}\` : site) })\n</script>\n\n<template>\n  <RouterView />\n</template>\n`)
  await writeOnce(resolve(target, "src/pages/HomePage.vue"), starterApp(preset, { head: `import { useHead } from "@unhead/vue"\n\nuseHead({ meta: [{ name: "description", content: "Replace with the page's own description, one or two sentences." }] })\n` }))
  await writeOnce(resolve(target, "src/pages/NotFoundPage.vue"), `<script setup>\nimport { useHead } from "@unhead/vue"\n\nuseHead({ title: "Page not found", meta: [{ name: "robots", content: "noindex" }] })\n</script>\n\n<template>\n  <main class="not-found">\n    <h1>Page not found</h1>\n    <p><RouterLink to="/">Go to the home page</RouterLink></p>\n  </main>\n</template>\n\n<style scoped>\n.not-found{display:grid;min-height:100vh;place-content:center;gap:var(--spacing-xs);padding:var(--spacing-l)}\n</style>\n`)
  await writeOnce(resolve(target, "scripts/sitemap.mjs"), sitemapScript)
}

// Runs after vite-ssg build over the HTML it wrote, so the sitemap is the
// rendered inventory: a noindex page and the 404 page are left out. The
// address comes from SITE_URL, or URL, which Netlify sets on every build.
const sitemapScript = `// Written by desyium create --preset website. Lists every prerendered page in dist/sitemap.xml.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, relative, sep } from "node:path"

const dist = "dist"
const site = (process.env.SITE_URL ?? process.env.URL ?? "").replace(/\\/+$/, "")
if (!site) {
  console.warn("sitemap: set SITE_URL (Netlify sets URL) to write dist/sitemap.xml; skipped.")
  process.exit(0)
}
const pages = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  return entry.isDirectory() ? pages(path) : entry.name.endsWith(".html") ? [path] : []
})
const noindex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i
const paths = pages(dist)
  .filter((file) => !noindex.test(readFileSync(file, "utf8")))
  .map((file) => "/" + relative(dist, file).split(sep).join("/").replace(/(?:^|\\/)index\\.html$/, "").replace(/\\.html$/, ""))
  .map((path) => path.replace(/\\/$/, "") || "/")
  .filter((path) => path !== "/404")
  .sort()
const escape = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
writeFileSync(join(dist, "sitemap.xml"), \`<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\\n\${paths.map((path) => \`  <url><loc>\${escape(site + path)}</loc></url>\`).join("\\n")}\\n</urlset>\\n\`)
const robots = join(dist, "robots.txt")
const line = \`Sitemap: \${site}/sitemap.xml\`
const current = existsSync(robots) ? readFileSync(robots, "utf8") : "User-agent: *\\nAllow: /\\n"
if (!/^Sitemap:/m.test(current)) writeFileSync(robots, \`\${current.replace(/\\n?$/, "\\n")}\${line}\\n\`)
console.log(\`sitemap: \${paths.length} page(s) -> dist/sitemap.xml\`)
`

const starterApp = (preset, { head = "" } = {}) => {
  const primitiveSetup = preset.primitives.length
    ? `import { VisualSurface, surface } from "@/desyium"\n\n// Neutral construction proof only. Replace through the project brand primitive plan.\nconst recipe = surface({\n  id: "starter-surface",\n  on: "[data-page='starter']",\n  layers: ${JSON.stringify(preset.primitives.slice(0, 3), null, 2)},\n})\n`
    : ""
  const visualSurface = preset.primitives.length ? "<VisualSurface :recipe=\"recipe\" />" : ""
  const experienceSetup = preset.experiencePolicy?.installByDefault
    ? `import { useDesyiumPageExperiences } from "@/desyium/use-desyium-page-experiences.js"\nimport { mountEntranceHierarchy } from "@/experiences/entrance-hierarchy.js"\n\nuseDesyiumPageExperiences([{ root: "[data-experience-root]", mount: mountEntranceHierarchy }])\n`
    : ""
  return `<script setup>\n${head}${primitiveSetup}${experienceSetup}</script>\n\n<template>\n  <main data-page="starter" data-experience-root class="starter">\n    ${visualSurface}\n    <section class="starter__content" data-experience-item>\n      <p class="starter__eyebrow" data-experience-item>Desyium · ${preset.name} preset</p>\n      <h1 data-experience-item>The system is installed.</h1>\n      <p data-experience-item>Build through the generated public route, selected components, and code-owned visual recipes.</p>\n    </section>\n  </main>\n</template>\n\n<style scoped>\n.starter{position:relative;isolation:isolate;display:grid;min-height:100vh;place-items:center;padding:var(--spacing-l);overflow:hidden}.starter__content{position:relative;z-index:1;width:min(44rem,100%)}.starter__eyebrow{color:var(--theme-primary);font-size:var(--font-size--1);letter-spacing:.12em;text-transform:uppercase}h1{font:var(--font-weight-bold) var(--font-size-4)/var(--font-line-height-1) var(--font-family-a);margin:var(--spacing-xs) 0}p{font-size:var(--font-size-0);line-height:var(--font-line-height-5)}\n</style>\n`
}

const tailwindConfig = `export default {\n  darkMode: ["selector", "[data-theme='dark']"],\n  content: ["./index.html", "./src/**/*.{vue,js,ts,jsx,tsx}"],\n  theme: {\n    extend: {\n      colors: {\n        border: "var(--theme-border)", input: "var(--theme-border)", ring: "var(--theme-primary)",\n        background: "var(--theme-canvas)", foreground: "var(--theme-text)",\n        primary: { DEFAULT: "var(--theme-primary)", foreground: "var(--theme-primary-foreground)" },\n        secondary: { DEFAULT: "var(--theme-secondary)", foreground: "var(--theme-secondary-foreground)" },\n        destructive: { DEFAULT: "var(--theme-error)", foreground: "var(--theme-error-foreground)" },\n        muted: { DEFAULT: "var(--theme-surface)", foreground: "var(--theme-text-muted)" },\n        accent: { DEFAULT: "var(--theme-accent-soft)", foreground: "var(--theme-text)" },\n        popover: { DEFAULT: "var(--theme-popup)", foreground: "var(--theme-text)" },\n        card: { DEFAULT: "var(--theme-surface-raised)", foreground: "var(--theme-text)" },\n      },\n      borderRadius: { lg: "var(--component-radius-card)", md: "var(--component-radius-field)", sm: "var(--component-radius-button)" },\n    },\n  },\n  plugins: [],\n}\n`

// endregion PROJECT DETECTION AND SCAFFOLDING
