import { loadLayeredRecords } from "./registry.mjs"
import { resolveBlockConnectionProfile } from "../assets/runtime/block-relationship-runtime.js"

// =============================================================================
// region LAYERED CATALOGUE RESOLUTION
// =============================================================================

export const loadComponents = (projectRoot) => loadLayeredRecords(projectRoot, "components")
export const loadPrimitives = (projectRoot) => loadLayeredRecords(projectRoot, "primitives")
export const loadRecipes = (projectRoot) => loadLayeredRecords(projectRoot, "recipes")
export const loadLayouts = (projectRoot) => loadLayeredRecords(projectRoot, "layouts")
export const loadFormLayouts = (projectRoot) => loadLayeredRecords(projectRoot, "form-layouts")
export const loadPageSets = (projectRoot) => loadLayeredRecords(projectRoot, "page-sets")
export const loadWorkPlans = (projectRoot) => loadLayeredRecords(projectRoot, "work-plans")
export const loadConnections = (projectRoot) => loadLayeredRecords(projectRoot, "connections")
export const loadBlocks = async (projectRoot) => {
  const catalogue = await loadLayeredRecords(projectRoot, "blocks")
  return { ...catalogue, types: (catalogue.types ?? []).map((type) => ({ ...type, connectionProfile: resolveBlockConnectionProfile(type) })) }
}
export const loadThemes = (projectRoot) => loadLayeredRecords(projectRoot, "themes")
export { loadExperiences } from "./experience.mjs"
export { loadFeatures } from "./feature.mjs"
export { loadArchitectures } from "./architecture.mjs"

export const findRecords = (records, query = "") => {
  const normalized = query.trim().toLowerCase()
  return records.filter((record) => !normalized || [
    record.id, record.name, record.job, record.purpose, record.category,
    record.provider, record.renderer, record.topology, record.scope, record.status,
    ...(record.keywords ?? []), ...(record.identity?.personality ?? []),
  ].filter(Boolean).join(" ").toLowerCase().includes(normalized))
}

export const resolveRecord = (records, id) =>
  records.find((record) => record.id === id || record.exports?.some((item) => item.public === id)) ?? null

// endregion LAYERED CATALOGUE RESOLUTION
