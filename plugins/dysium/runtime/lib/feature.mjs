import { mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { assetRoot, catalogueRoot, resolveInside } from "./paths.mjs"
import { copyOwnedFile, exists, readJson, writeJson, writeOnce } from "./io.mjs"
import { applyExperience, loadExperiences } from "./experience.mjs"

// =============================================================================
// region ADVANCED FEATURE KNOWLEDGE AND COMPOSITION
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const requiredFeatureFields = ["name", "status", "family", "intensity", "semanticJob", "performance", "mobile", "motionOff", "fallback"]
const requiredLists = ["brandSignals", "blockTypes", "affinities", "conflicts", "proof"]
const requirementKinds = ["components", "primitives", "capabilities", "experiences", "specialists"]

export const loadFeatures = () => readJson(resolve(catalogueRoot, "features.json"))

export const featurePlanPath = (projectRoot, id) => resolve(projectRoot, ".desyium/features", `${id}.json`)
export const saveFeaturePlan = (projectRoot, id, plan) => writeJson(featurePlanPath(projectRoot, id), { ...plan, id })
export const loadFeaturePlan = async (projectRoot, id) => {
  const path = featurePlanPath(projectRoot, id)
  if (!await exists(path)) throw new Error(`Unknown feature plan: ${id}. Run desyium feature plan --save ${id}.`)
  return readJson(path)
}

const featureCompositionPath = (projectRoot, id) => resolve(projectRoot, ".desyium/feature-compositions", `${id}.json`)
const normalizeTargets = (plan, targets = {}) => Object.fromEntries(plan.selected.map((feature) => [feature.id, targets[feature.id] ?? `[data-feature-id="${feature.id}"]`]))

export const composeFeaturePlan = async ({ projectRoot, config, plan, targets = {}, sourceDirectory = "src/experiences", force = false } = {}) => {
  if (!plan?.id) throw new Error("feature compose requires a saved plan id.")
  const catalogue = await loadFeatures()
  const experiences = await loadExperiences()
  const featureById = new Map(catalogue.features.map((item) => [item.id, item]))
  const experienceById = new Map(experiences.experiences.map((item) => [item.id, item]))
  const resolvedTargets = normalizeTargets(plan, targets)
  let nextConfig = structuredClone(config)
  const registrations = []
  const manual = []
  const dependencies = new Set()
  for (const selected of plan.selected) {
    const feature = featureById.get(selected.id)
    if (!feature) throw new Error(`${plan.id}: unknown selected feature ${selected.id}`)
    if (feature.status === "research-candidate") { manual.push({ id: feature.id, status: feature.status, reason: "Research candidates cannot enter executable compositions." }); continue }
    if (!feature.requires.experiences.length) { manual.push({ id: feature.id, status: feature.status, specialists: feature.requires.specialists, reason: "This feature requires a project-owned composition or specialist adapter." }); continue }
    for (const experienceId of feature.requires.experiences) {
      const experience = experienceById.get(experienceId)
      if (!experience || experience.status !== "ready") { manual.push({ id: feature.id, experienceId, reason: "Required experience is not an executable ready template." }); continue }
      const source = `${sourceDirectory}/${experience.id}.js`
      const destination = resolveInside(projectRoot, source)
      if (await exists(destination) && !force) {
        const existing = nextConfig.experiences.find((item) => item.id === experience.id && item.source === source && item.target === resolvedTargets[feature.id])
        if (existing) { registrations.push(existing); (experience.dependencies ?? []).forEach((item) => dependencies.add(item)); continue }
        throw new Error(`Refusing to overwrite existing feature experience: ${source}`)
      }
      if (await exists(destination) && force) {
        await mkdir(dirname(destination), { recursive: true })
        await copyOwnedFile(resolve(assetRoot, "experiences", experience.template), destination, { force: true })
        const registration = { id: experience.id, source, target: resolvedTargets[feature.id], status: "ready", engine: experience.engine, mountExport: experience.mountExport }
        nextConfig = { ...nextConfig, experiences: [...nextConfig.experiences.filter((item) => item.id !== experience.id), registration].sort((a, b) => a.id.localeCompare(b.id)) }
        registrations.push(registration)
      } else {
        const applied = await applyExperience({ projectRoot, config: nextConfig, experience, source, target: resolvedTargets[feature.id] })
        nextConfig = applied.config
        registrations.push(applied.registration)
      }
      ;(experience.dependencies ?? []).forEach((item) => dependencies.add(item))
    }
  }
  const anatomy = Object.fromEntries(plan.selected.map((selected) => {
    const feature = featureById.get(selected.id)
    return [selected.id, { target: resolvedTargets[selected.id], experiences: feature?.requires.experiences ?? [], mobile: selected.mobile, motionOff: selected.motionOff, fallback: selected.fallback, proof: selected.proof }]
  }))
  const manifest = { schemaVersion: 1, id: plan.id, plan: `.desyium/features/${plan.id}.json`, theme: plan.theme, blockType: plan.blockType, targets: resolvedTargets, registrations, manual, dependencies: [...dependencies].sort(), required: plan.required, anatomy, lifecycleRule: "Mount through the host lifecycle adapter; every registration must unmount on route or component teardown." }
  const path = featureCompositionPath(projectRoot, plan.id)
  if (await exists(path) && !force) throw new Error(`Refusing to overwrite existing feature composition: .desyium/feature-compositions/${plan.id}.json`)
  await writeJson(path, manifest)
  const controllerPath = resolveInside(projectRoot, `src/feature-compositions/${plan.id}.js`)
  const imports = registrations.map((item, index) => `import { ${item.mountExport} as mount${index} } from "../experiences/${item.id}.js"`).join("\n")
  const definitions = registrations.map((item, index) => `  { root: ${JSON.stringify(item.target)}, mount: mount${index} }`).join(",\n")
  await writeOnce(controllerPath, `// Generated once by desyium. Project-owned composition controller.\nimport { createPageExperienceController } from "../desyium/experience-runtime.js"\n${imports}\n\n// =============================================================================\n// region ${plan.id.toUpperCase().replaceAll("-", " ")} FEATURE COMPOSITION\n// =============================================================================\n\nexport const createFeatureComposition = () => createPageExperienceController([\n${definitions}\n])\n\n// endregion ${plan.id.toUpperCase().replaceAll("-", " ")} FEATURE COMPOSITION\n`)
  manifest.controller = `src/feature-compositions/${plan.id}.js`
  await writeJson(path, manifest)
  await writeOnce(resolve(projectRoot, ".desyium/feature-compositions/README.md"), "# Desyium feature compositions\n\nGenerated composition manifests connect approved feature plans to project-owned experience source. Keep DOM anatomy in the semantic block owner and mount each registration through the host lifecycle adapter.\n")
  return { config: nextConfig, manifest }
}

export const validateFeatures = (catalogue, { components = [], componentJobs = [], primitives = [], blockTypes = [], capabilities = [], experiences = [] } = {}) => {
  const errors = []
  const statusIds = new Set((catalogue?.statuses ?? []).map((entry) => entry.id))
  const intensityIds = new Set((catalogue?.intensityTiers ?? []).map((entry) => entry.id))
  const specialistIds = new Set()
  for (const specialist of catalogue?.specialists ?? []) {
    if (!idPattern.test(specialist.id ?? "")) errors.push(`${specialist.id ?? "specialist"}: invalid specialist id`)
    if (specialistIds.has(specialist.id)) errors.push(`${specialist.id}: duplicate specialist`)
    specialistIds.add(specialist.id)
    for (const key of ["provider", "adapter", "selectWhen", "avoidWhen"]) if (!specialist[key]) errors.push(`${specialist.id}: ${key} is required`)
    if (!Array.isArray(specialist.jobs) || !specialist.jobs.length) errors.push(`${specialist.id}: jobs are required`)
  }
  const known = {
    components: new Set([...components, ...componentJobs].map((entry) => entry.id)), primitives: new Set(primitives.map((entry) => entry.id)),
    blockTypes: new Set(blockTypes.map((entry) => entry.id)), capabilities: new Set(capabilities.map((entry) => entry.id)),
    experiences: new Set(experiences.map((entry) => entry.id)), specialists: specialistIds,
  }
  const featureIds = new Set()
  for (const feature of catalogue?.features ?? []) {
    if (!idPattern.test(feature.id ?? "")) errors.push(`${feature.id ?? "feature"}: invalid feature id`)
    if (featureIds.has(feature.id)) errors.push(`${feature.id}: duplicate feature`)
    featureIds.add(feature.id)
    for (const key of requiredFeatureFields) if (!feature[key]) errors.push(`${feature.id}: ${key} is required`)
    if (!statusIds.has(feature.status)) errors.push(`${feature.id}: unknown status ${feature.status}`)
    if (!intensityIds.has(feature.intensity)) errors.push(`${feature.id}: unknown intensity ${feature.intensity}`)
    for (const key of requiredLists) if (!Array.isArray(feature[key])) errors.push(`${feature.id}: ${key} must be an array`)
    for (const kind of requirementKinds) {
      if (!Array.isArray(feature.requires?.[kind])) errors.push(`${feature.id}: requires.${kind} must be an array`)
      for (const id of feature.requires?.[kind] ?? []) if (!known[kind].has(id)) errors.push(`${feature.id}: unknown ${kind} requirement ${id}`)
    }
    for (const blockType of feature.blockTypes ?? []) if (!known.blockTypes.has(blockType)) errors.push(`${feature.id}: unknown block type ${blockType}`)
  }
  for (const feature of catalogue?.features ?? []) {
    for (const id of [...(feature.affinities ?? []), ...(feature.conflicts ?? [])]) if (!featureIds.has(id) && !known.experiences.has(id)) errors.push(`${feature.id}: unknown related feature ${id}`)
    if ((feature.conflicts ?? []).includes(feature.id)) errors.push(`${feature.id}: cannot conflict with itself`)
  }
  return errors
}

const stopWords = new Set(["and", "the", "with", "from", "into", "only", "without", "when", "where", "this", "that", "use", "uses"])
const normalizedTerms = (...values) => values.flat(Infinity).filter(Boolean).join(" ").toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2 && !stopWords.has(term))
const searchableText = (feature) => [feature.id, feature.name, feature.family, feature.semanticJob, ...(feature.brandSignals ?? []), ...(feature.blockTypes ?? [])].join(" ").toLowerCase()

export const resolveFeature = async ({ id, query, blockType, status } = {}) => {
  const catalogue = await loadFeatures()
  const terms = normalizedTerms(query, blockType)
  const matches = catalogue.features.filter((feature) => {
    if (id) return feature.id === id
    if (status && feature.status !== status) return false
    const haystack = searchableText(feature)
    return !terms.length || terms.every((term) => haystack.includes(term))
  })
  if (id && !matches.length) throw new Error(`Unknown feature: ${id}`)
  return matches
}

const themeTerms = (theme) => normalizedTerms(
  theme?.purpose, theme?.keywords, theme?.identity?.desiredPerception, theme?.identity?.personality,
  theme?.identity?.tensions, theme?.composition?.geometry, theme?.motion?.character,
  theme?.primitiveTreatment?.preferred, theme?.blockTreatment?.signature,
)

const rankFeature = ({ feature, needTerms, activeTheme, blockType }) => {
  const haystack = searchableText(feature)
  const signals = new Set((feature.brandSignals ?? []).map((item) => item.toLowerCase()))
  let score = 0
  const reasons = []
  if (blockType && feature.blockTypes.includes(blockType)) { score += 8; reasons.push(`owns ${blockType}`) }
  const needHits = needTerms.filter((term) => haystack.includes(term))
  if (needHits.length) { score += needHits.length * 4; reasons.push(`need: ${needHits.slice(0, 4).join(", ")}`) }
  const brandHits = themeTerms(activeTheme).filter((term) => [...signals].some((signal) => signal.includes(term) || term.includes(signal)))
  if (brandHits.length) { score += Math.min(12, brandHits.length * 2); reasons.push(`brand: ${[...new Set(brandHits)].slice(0, 4).join(", ")}`) }
  if (score > 0 && activeTheme?.blockTreatment?.signature?.includes(blockType)) { score += feature.intensity === "signature" ? 3 : 1; reasons.push("theme signature block") }
  if (feature.status === "ready-template") score += 3
  else if (feature.status === "supported-composition") score += 2
  else if (feature.status === "research-candidate") score -= 4
  const avoided = activeTheme?.featureTreatment?.avoid ?? []
  if (avoided.includes(feature.id) || avoided.includes(feature.family)) { score -= 30; reasons.push(`theme excludes ${feature.id}`) }
  return { feature, score, reasons }
}

const conflictsWith = (candidate, selected) => selected.some(({ feature }) => feature.conflicts.includes(candidate.id) || candidate.conflicts.includes(feature.id))

export const planFeatures = async ({ need, blockType, theme = null, limit = 5, signatureBudget = blockType ? 1 : 2, featuredBudget = blockType ? 1 : 3, quietBudget = blockType ? 2 : 6, includeResearch = false } = {}) => {
  if (!need && !blockType) throw new Error("feature plan requires --need and/or --block <type>.")
  const catalogue = await loadFeatures()
  const experiences = await loadExperiences()
  const needTerms = normalizedTerms(need)
  const ranked = catalogue.features
    .filter((feature) => includeResearch || feature.status !== "research-candidate")
    .filter((feature) => !blockType || feature.blockTypes.includes(blockType))
    .map((feature) => rankFeature({ feature, needTerms, activeTheme: theme, blockType }))
    .filter((entry) => entry.score >= 5)
    .sort((a, b) => b.score - a.score || a.feature.id.localeCompare(b.feature.id))
  const selected = []
  const rejected = []
  const intensityCount = { signature: 0, featured: 0, quiet: 0 }
  const intensityBudget = { signature: signatureBudget, featured: featuredBudget, quiet: quietBudget }
  for (const candidate of ranked) {
    if (selected.length >= limit) break
    if (intensityCount[candidate.feature.intensity] >= intensityBudget[candidate.feature.intensity]) { rejected.push({ id: candidate.feature.id, reason: `${candidate.feature.intensity} budget` }); continue }
    if (conflictsWith(candidate.feature, selected)) { rejected.push({ id: candidate.feature.id, reason: "conflicts with selected composition" }); continue }
    selected.push(candidate)
    intensityCount[candidate.feature.intensity] += 1
  }
  const required = Object.fromEntries(requirementKinds.map((kind) => [kind, [...new Set(selected.flatMap(({ feature }) => feature.requires[kind]))].sort()]))
  const capabilityById = new Map(experiences.capabilities.map((entry) => [entry.id, entry]))
  const specialistById = new Map(catalogue.specialists.map((entry) => [entry.id, entry]))
  return {
    schemaVersion: 1, need: need ?? null, blockType: blockType ?? null, theme: theme?.id ?? null,
    policy: { intensityBudget, selectedIntensity: intensityCount, selectionRule: "Rank by semantic job and brand signals, then enforce conflicts, intensity, performance, fallback, and proof." },
    selected: selected.map(({ feature, score, reasons }) => ({ id: feature.id, name: feature.name, status: feature.status, family: feature.family, intensity: feature.intensity, score, reasons, semanticJob: feature.semanticJob, performance: feature.performance, mobile: feature.mobile, motionOff: feature.motionOff, fallback: feature.fallback, requires: feature.requires, proof: feature.proof })),
    required,
    implementation: {
      capabilities: required.capabilities.map((id) => { const item = capabilityById.get(id); return { id, plugin: item?.plugin ?? null, registration: item?.registration ?? "Resolve current official documentation before implementation." } }),
      specialists: required.specialists.map((id) => { const item = specialistById.get(id); return { id, provider: item?.provider ?? null, adapter: item?.adapter ?? null, rule: item?.selectWhen ?? null } }),
      dependencyRule: "Install and import only selected capabilities and specialist adapters. A known possibility is not a page dependency until this plan selects it.",
    },
    rejected,
  }
}

// endregion ADVANCED FEATURE KNOWLEDGE AND COMPOSITION
