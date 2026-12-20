import { copyFile, mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { assetRoot, catalogueRoot, resolveInside } from "./paths.mjs"
import { exists, readJson } from "./io.mjs"

// =============================================================================
// region EXPERIENCE RESOLUTION AND APPLICATION
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const requiredExperienceCategories = new Set(["element", "block", "multi-block", "scroll", "hover", "advanced", "spatial"])
const requiredSpatialProofs = ["webgl unavailable", "semantic fallback", "reduced motion", "resize framing", "context loss", "resource disposal"]
const spatialContractKeys = ["rendererOwner", "orchestratorOwner", "webglUnavailable", "reducedMotion", "validationProof"]

export const loadExperiences = () => readJson(resolve(catalogueRoot, "experiences.json"))

const hasItems = (value) => Array.isArray(value) && value.length > 0

const includesProof = (proof, term) => hasItems(proof) && proof.some((item) => `${item}`.toLowerCase().includes(term))

const validateExperienceCategories = (catalogue, errors) => {
  const categoryIds = new Set()
  for (const category of catalogue?.categories ?? []) {
    if (!idPattern.test(category.id ?? "")) errors.push(`${category.id ?? "category"}: invalid category id`)
    if (categoryIds.has(category.id)) errors.push(`${category.id}: duplicate category`)
    categoryIds.add(category.id)
    for (const key of ["scope", "selectionRule", "compositionRole"]) if (!category[key]) errors.push(`${category.id}: ${key} is required`)
  }
  for (const categoryId of requiredExperienceCategories) {
    if (!categoryIds.has(categoryId)) errors.push(`categories: ${categoryId} category is required`)
  }
  return categoryIds
}

const validateCompositionRules = (catalogue, categoryIds, errors) => {
  const ruleIds = new Set()
  for (const rule of catalogue?.compositionRules ?? []) {
    if (!idPattern.test(rule.id ?? "")) errors.push(`${rule.id ?? "composition-rule"}: invalid composition rule id`)
    if (ruleIds.has(rule.id)) errors.push(`${rule.id}: duplicate composition rule`)
    ruleIds.add(rule.id)
    for (const key of ["rule", "proof"]) if (!rule[key]) errors.push(`${rule.id}: ${key} is required`)
    if (!hasItems(rule.appliesTo)) {
      errors.push(`${rule.id}: appliesTo is required`)
    } else {
      for (const categoryId of rule.appliesTo) if (!categoryIds.has(categoryId)) errors.push(`${rule.id}: unknown category ${categoryId}`)
    }
  }
  for (const ruleId of ["one-page-owner", "fallback-chain", "teardown-boundary"]) {
    if (!ruleIds.has(ruleId)) errors.push(`compositionRules: ${ruleId} rule is required`)
  }
}

const validateSpatialExperience = (item, errors) => {
  if (item.engine !== "three" && item.category !== "spatial") return
  if (item.engine !== "three") errors.push(`${item.id}: spatial experience must use three engine`)
  if (item.category !== "spatial") errors.push(`${item.id}: three experience must use spatial category`)
  if (!item.dependencies?.includes("three")) errors.push(`${item.id}: spatial experience requires three dependency`)
  if (!hasItems(item.selectionExamples?.pages)) errors.push(`${item.id}: spatial experience requires page selection examples`)
  if (!hasItems(item.selectionExamples?.blocks)) errors.push(`${item.id}: spatial experience requires block selection examples`)
  if (!item.spatialContract) {
    errors.push(`${item.id}: spatialContract is required`)
    return
  }
  for (const key of spatialContractKeys) if (!item.spatialContract[key]) errors.push(`${item.id}: spatialContract.${key} is required`)
  if (!hasItems(item.spatialContract.validationProof)) errors.push(`${item.id}: spatialContract.validationProof is required`)
  if (item.spatialContract.fallbackRequired !== true) errors.push(`${item.id}: spatialContract.fallbackRequired must be true`)
  for (const proof of requiredSpatialProofs) {
    if (!includesProof(item.spatialContract.validationProof, proof)) errors.push(`${item.id}: spatial proof must include ${proof}`)
  }
}

export const validateExperiences = (catalogue) => {
  const errors = []
  const categoryIds = validateExperienceCategories(catalogue, errors)
  validateCompositionRules(catalogue, categoryIds, errors)
  const capabilityIds = new Set()
  for (const capability of catalogue?.capabilities ?? []) {
    if (!idPattern.test(capability.id ?? "")) errors.push(`${capability.id ?? "capability"}: invalid capability id`)
    if (capabilityIds.has(capability.id)) errors.push(`${capability.id}: duplicate capability`)
    capabilityIds.add(capability.id)
    for (const key of ["family", "selectWhen", "avoidWhen", "registration", "motionOff"]) if (!capability[key]) errors.push(`${capability.id}: ${key} is required`)
    if (!Array.isArray(capability.jobs) || !capability.jobs.length) errors.push(`${capability.id}: jobs are required`)
  }
  const ids = new Set()
  for (const item of catalogue?.experiences ?? []) {
    if (!idPattern.test(item.id ?? "")) errors.push(`${item.id ?? "experience"}: invalid id`)
    if (ids.has(item.id)) errors.push(`${item.id}: duplicate id`)
    ids.add(item.id)
    for (const key of ["status", "engine", "category", "semanticJob", "responsive", "reducedMotion", "performanceBudget", "cleanup", "fallback"]) if (!item[key]) errors.push(`${item.id}: ${key} is required`)
    if (item.category && !categoryIds.has(item.category)) errors.push(`${item.id}: unknown category ${item.category}`)
    if (item.status === "ready") {
      if (!item.template) errors.push(`${item.id}: ready experience requires executable template`)
      if (!item.mountExport) errors.push(`${item.id}: ready experience requires mountExport`)
      if (!item.proof?.length) errors.push(`${item.id}: ready experience requires proof contract`)
    }
    validateSpatialExperience(item, errors)
  }
  return errors
}

export const resolveCapability = async ({ id, query } = {}) => {
  const catalogue = await loadExperiences()
  const terms = [query].filter(Boolean).join(" ").toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (catalogue.capabilities ?? []).filter((item) => {
    if (id) return item.id === id
    const haystack = [item.id, item.plugin, item.family, item.selectWhen, item.avoidWhen, ...(item.jobs ?? [])].filter(Boolean).join(" ").toLowerCase()
    return !terms.length || terms.every((term) => haystack.includes(term))
  })
  if (id && !matches.length) throw new Error(`Unknown GSAP capability: ${id}`)
  return matches
}

export const resolveExperience = async ({ id, query, blockType, need } = {}) => {
  const catalogue = await loadExperiences()
  const terms = [query, blockType, need].filter(Boolean).join(" ").toLowerCase().split(/\s+/).filter(Boolean)
  const matches = catalogue.experiences.filter((item) => {
    if (id) return item.id === id
    const haystack = [item.id, item.name, item.semanticJob, item.category, ...(item.blockTypes ?? []), ...(item.when ?? [])].join(" ").toLowerCase()
    return !terms.length || terms.every((term) => haystack.includes(term))
  })
  if (id && !matches.length) throw new Error(`Unknown experience: ${id}`)
  return matches
}

export const applyExperience = async ({ projectRoot, config, experience, source, target }) => {
  if (experience.status !== "ready") throw new Error(`${experience.id} is ${experience.status}; only ready experiences can be applied.`)
  const destination = source ?? `src/experiences/${experience.id}.js`
  const destinationPath = resolveInside(projectRoot, destination)
  if (await exists(destinationPath)) throw new Error(`Refusing to overwrite existing experience source: ${destination}`)
  await mkdir(dirname(destinationPath), { recursive: true })
  await copyFile(resolve(assetRoot, "experiences", experience.template), destinationPath)
  const registration = { id: experience.id, source: destination, target, status: "ready", engine: experience.engine, mountExport: experience.mountExport }
  const experiences = [...config.experiences.filter((item) => item.id !== experience.id), registration].sort((a, b) => a.id.localeCompare(b.id))
  return { config: { ...config, experiences }, registration, dependencies: experience.dependencies ?? [] }
}

// endregion EXPERIENCE RESOLUTION AND APPLICATION

// =============================================================================
// region PROJECT MOTION AUDIT
// =============================================================================

// The motion-safety and motion-cost stations ran `experience check`, which
// validates only the shared catalogue, so a project passed both with no
// reduced-motion rule, no pause control and animated layout properties
// (DYI-dcd3121ee19f). This reads the project's own source instead. It is a
// static scan: what only a rendered page can show is named in notMeasured, so
// a clean scan is never read as a rendered pass.
const MOTION_SOURCE = /\.(?:css|scss|sass|less|vue|svelte|html|jsx?|tsx?|mjs)$/
const SKIPPED_DIRECTORIES = new Set(["node_modules", "dist", "build", ".git", ".desyium", ".vite", "coverage"])
const LAYOUT_PROPERTIES = "width|height|min-width|min-height|max-width|max-height|top|left|right|bottom|inset|margin(?:-[a-z]+)?|padding(?:-[a-z]+)?"
const LAYOUT_TRANSITION = new RegExp(`transition(?:-property)?\\s*:[^;}"]*\\b(?:${LAYOUT_PROPERTIES})\\b`, "i")
const LAYOUT_DECLARATION = new RegExp(`(?:^|[{;\\s])(?:${LAYOUT_PROPERTIES})\\s*:`, "i")

const motionSourceFiles = async (root, directory = root, found = []) => {
  const { readdir } = await import("node:fs/promises")
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!SKIPPED_DIRECTORIES.has(entry.name)) await motionSourceFiles(root, resolve(directory, entry.name), found) }
    else if (MOTION_SOURCE.test(entry.name)) found.push(resolve(directory, entry.name))
  }
  return found
}

// The body of each @keyframes rule, found by brace counting so nested
// percentage blocks stay inside it.
const keyframeBodies = (text) => {
  const bodies = []
  for (const match of text.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)) {
    let depth = 1, index = match.index + match[0].length
    while (index < text.length && depth) { if (text[index] === "{") depth++; else if (text[index] === "}") depth--; index++ }
    bodies.push({ name: match[1], body: text.slice(match.index + match[0].length, index - 1) })
  }
  return bodies
}

export const auditProjectMotion = async (projectRoot) => {
  const { readFile } = await import("node:fs/promises")
  const { relative } = await import("node:path")
  const files = await motionSourceFiles(projectRoot)
  const findings = []
  let moves = false, reducedMotion = false, pauseControl = false
  const continuous = []
  for (const path of files) {
    const text = await readFile(path, "utf8")
    const file = relative(projectRoot, path)
    if (/prefers-reduced-motion/.test(text)) reducedMotion = true
    if (/animation-play-state|\.pause\(\)/.test(text)) pauseControl = true
    if (/@keyframes|\banimation(?:-name)?\s*:|\btransition\s*:|\bgsap\b/.test(text)) moves = true
    for (const { name, body } of keyframeBodies(text)) {
      if (LAYOUT_DECLARATION.test(body)) findings.push({ rule: "layout-property-animated", file, detail: `@keyframes ${name} animates a layout property; animate transform or opacity instead` })
    }
    for (const line of text.split(/\r?\n/)) {
      if (LAYOUT_TRANSITION.test(line)) findings.push({ rule: "layout-property-animated", file, detail: `transition on a layout property: ${line.trim().slice(0, 120)}` })
      if (/\banimation(?:-iteration-count)?\s*:[^;}]*\binfinite\b/.test(line)) continuous.push({ file, line: line.trim().slice(0, 120) })
    }
  }
  if (moves && !reducedMotion) findings.push({ rule: "no-reduced-motion", file: "(project)", detail: "the project moves but no source declares a prefers-reduced-motion rule" })
  if (continuous.length && !pauseControl) for (const row of continuous) findings.push({ rule: "continuous-motion-without-pause", file: row.file, detail: `continuous motion with no pause control anywhere in the project (animation-play-state or a pause call): ${row.line}` })
  return {
    projectRoot,
    scanned: files.length,
    findings,
    notMeasured: [
      "reduced-motion emulation: whether the rendered page actually stops moving under prefers-reduced-motion needs a browser",
      "long tasks caused by motion: main-thread cost of the running animation needs a rendered performance trace",
      "whether a pause control is visible and reachable on the rendered page, beyond its presence in source",
    ],
  }
}

// endregion PROJECT MOTION AUDIT
