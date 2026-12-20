// =============================================================================
// region ACCEPTANCE AUDIT
// =============================================================================

const countBy = (records, status, fallback = "ready") => records.filter((record) => (record.status ?? fallback) === status).length

export const buildAcceptanceAudit = ({ workflow, components, primitives, recipes, blocks, themes, learning }) => {
  const lifecycle = {
    components: { ready: components.components.length, discoverableJobs: components.jobs?.length ?? 0 },
    primitives: { ready: countBy(primitives.primitives, "ready"), candidate: countBy(primitives.primitives, "candidate"), planned: countBy(primitives.primitives, "planned") },
    recipes: { ready: countBy(recipes.recipes, "ready"), candidate: countBy(recipes.recipes, "candidate") },
    blocks: { ready: blocks.blocks.length, discoverableTypes: blocks.types?.length ?? 0 },
    themes: { approved: countBy(themes.themes, "approved"), reference: countBy(themes.themes, "reference"), candidate: countBy(themes.themes, "candidate") },
  }
  const missingWorkflow = workflow.stations.filter((entry) => !entry.ready).map((entry) => ({ station: entry.id, errors: entry.errors, blockedBy: entry.blockedBy }))
  const missingLearning = workflow.learning.filter((entry) => !entry.ready).map((entry) => entry.station)
  const designAcceptance = {
    status: workflow.stations.find((entry) => entry.id === "design-acceptance")?.ready ? "accepted" : "not-accepted",
    technicalStatus: workflow.stations.find((entry) => entry.id === "product-validation")?.ready ? "pass" : "fail",
  }
  return {
    valid: missingWorkflow.length === 0 && missingLearning.length === 0,
    lifecycle,
    designAcceptance,
    readyAndProven: { workflowStations: workflow.stations.filter((entry) => entry.ready).map((entry) => entry.id), learningEntries: learning.entries.length },
    discoverableReferenceOnly: { componentJobs: lifecycle.components.discoverableJobs - lifecycle.components.ready, blockTypes: lifecycle.blocks.discoverableTypes - lifecycle.blocks.ready, referenceThemes: lifecycle.themes.reference },
    plannedExperimental: { primitiveCandidates: lifecycle.primitives.candidate, primitivePlanned: lifecycle.primitives.planned, recipeCandidates: lifecycle.recipes.candidate, themeCandidates: lifecycle.themes.candidate },
    missingRequiredWorkflow: missingWorkflow,
    missingLearningEvidence: missingLearning,
  }
}

// endregion ACCEPTANCE AUDIT

// =============================================================================
// region ANALYTICS MEASUREMENT AUDIT
// =============================================================================

// No station owned analytics: a portfolio project's tag was carried only by a
// capsule obligation, so a rebuild could drop it or load it twice with every
// gate green (DYI-e961819180c1). This counts analytics loaders in the built
// pages when a build exists (each page must load the tag exactly once), and
// otherwise across the source, where a single-page app loads it once in total.
// A client-side route change sending its own page view needs a browser, so it
// is named as not measured rather than passed.
const ANALYTICS_LOADERS = [
  /googletagmanager\.com\/gtag\/js/g,
  /googletagmanager\.com\/gtm\.js/g,
  /plausible\.io\/js\//g,
  /static\.cloudflareinsights\.com\/beacon/g,
]
const ANALYTICS_SOURCE = /\.(?:html|vue|svelte|jsx?|tsx?|mjs)$/
const ANALYTICS_SKIPPED = new Set(["node_modules", ".git", ".desyium", ".vite", "coverage"])

const analyticsFiles = async (directory, accept, found = []) => {
  const { readdir } = await import("node:fs/promises")
  const { resolve } = await import("node:path")
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!ANALYTICS_SKIPPED.has(entry.name)) await analyticsFiles(resolve(directory, entry.name), accept, found) }
    else if (accept(entry.name)) found.push(resolve(directory, entry.name))
  }
  return found
}

export const auditAnalytics = async (projectRoot, { expect = null, buildDir = "dist" } = {}) => {
  const { readFile } = await import("node:fs/promises")
  const { existsSync } = await import("node:fs")
  const { relative, resolve } = await import("node:path")
  const loadsIn = (text) => ANALYTICS_LOADERS.reduce((sum, pattern) => sum + (text.match(pattern) ?? []).length, 0)
  const built = resolve(projectRoot, buildDir)
  const findings = []
  const pages = []
  if (existsSync(built)) {
    for (const path of await analyticsFiles(built, (name) => name.endsWith(".html"))) {
      const text = await readFile(path, "utf8")
      const file = relative(projectRoot, path)
      const loads = loadsIn(text)
      pages.push({ file, loads, expectedId: expect ? text.includes(expect) : null })
      if (loads > 1) findings.push({ rule: "analytics-duplicated", file, detail: `the page loads ${loads} analytics tags; it must load one` })
      if (!loads || (expect && !text.includes(expect))) findings.push({ rule: "analytics-missing", file, detail: expect ? `the page does not load ${expect}` : "the page loads no analytics tag" })
    }
    return { projectRoot, mode: "built pages", pages, findings, notMeasured: ["a client-side route change sending exactly one page view needs a browser"] }
  }
  let total = 0, carriesExpected = false
  for (const path of await analyticsFiles(projectRoot, (name) => ANALYTICS_SOURCE.test(name))) {
    const text = await readFile(path, "utf8")
    const loads = loadsIn(text)
    if (expect && text.includes(expect)) carriesExpected = true
    if (loads) pages.push({ file: relative(projectRoot, path), loads })
    total += loads
  }
  if (total > 1) findings.push({ rule: "analytics-duplicated", file: "(source)", detail: `the source loads analytics ${total} times across ${pages.map((row) => row.file).join(", ")}; a single-page app loads it once` })
  if (!total || (expect && !carriesExpected)) findings.push({ rule: "analytics-missing", file: "(source)", detail: expect ? `no source loads ${expect}` : "no source loads an analytics tag" })
  return { projectRoot, mode: "source (no build found)", pages, findings,
    notMeasured: ["each rendered route loading the tag once needs a build or a browser; the source count is the static proxy", "a client-side route change sending exactly one page view needs a browser"] }
}

// endregion ANALYTICS MEASUREMENT AUDIT
