import { exists, readJson, writeOnce } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region STRUCTURED MOODBOARD
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const incomplete = (value) => !value || (typeof value === "string" && value.startsWith("TODO"))
const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
// Matches the selection floor: three is where a comparison stops being one real
// option and a token foil written to clear the check.
const MINIMUM_TERRITORIES = 3
const MINIMUM_REJECTION_REASON = 40
const requiredTerritoryFields = ["concept", "desiredPerception", "sharedVisualGrammar", "alignmentRhythm", "typography", "colorMaterial", "geometryLines", "imagery", "spacingDensity", "composition", "primitiveFamilies", "motion", "systemCompatibility", "projectTranslationBoundary"]
const forbiddenThemeFields = ["activeTheme", "theme", "tokens", "constructionAuthority"]

export const moodboardPath = (projectRoot) => resolveInside(projectRoot, ".desyium/moodboard.json")

// The draft scaffolds three territories, not one. A draft that starts with a
// single territory is a draft that asks to be filled in and selected, and that
// is exactly how a conclusion ended up in the artifact meant to hold the
// comparison. Starting with three makes the alternatives the default shape of
// the work rather than extra work.
export const buildMoodboardDraft = ({ id = "primary-territory", name } = {}) => ({
  $schema: "../node_modules/@keenium86x/desyium/schema/moodboard.schema.json",
  schemaVersion: 1,
  selectedTerritory: null,
  territories: [
    buildTerritoryDraft({ id, name }),
    buildTerritoryDraft({ id: "second-territory", name: "TODO: name a genuinely different second direction" }),
    buildTerritoryDraft({ id: "third-territory", name: "TODO: name a third direction that reads the brief differently again" }),
  ],
})

const buildTerritoryDraft = ({ id, name } = {}) => ({
  id,
  name: name ?? "TODO: name this reference territory",
  concept: "TODO: state the coherent design concept",
  desiredPerception: ["TODO: define the intended audience perception"],
  sharedVisualGrammar: "TODO: name the repeated visual grammar that makes the project one world",
  alignmentRhythm: "TODO: define the shared axes, spacing rhythm, density progression, and focal cadence",
  references: [{ source: "TODO: cite a textual or structured source", evidence: "TODO: state the observed evidence", principleToBorrow: "TODO: state the principle", doNotCopy: "TODO: state what must not be copied" }],
  typography: "TODO: describe typographic character and hierarchy",
  colorMaterial: "TODO: describe color and material behavior",
  geometryLines: "TODO: describe geometry, frames, and line language",
  imagery: "TODO: describe imagery or icon direction",
  spacingDensity: "TODO: describe breathing room and density",
  composition: "TODO: describe compositional behavior",
  primitiveFamilies: ["TODO: name compatible primitive families"],
  motion: "TODO: describe motion character and reduced-motion form",
  systemCompatibility: "TODO: explain how this maps to Desyium",
  projectTranslationBoundary: "References supply evidence and principles only; the approved project theme must be translated from this project's brief and must not copy a reference identity.",
  openQuestions: [],
  status: "candidate",
  setAsideBecause: null,
})

export const validateMoodboard = (moodboard) => {
  const errors = []
  if (moodboard?.schemaVersion !== 1) errors.push("moodboard: schemaVersion must be 1")
  if (!Array.isArray(moodboard?.territories) || !moodboard.territories.length) return [...errors, "moodboard: at least one territory is required"]
  const ids = new Set()
  for (const territory of moodboard.territories) {
    if (!idPattern.test(territory?.id ?? "")) errors.push(`moodboard: invalid territory id ${territory?.id}`)
    if (ids.has(territory.id)) errors.push(`moodboard: duplicate territory id ${territory.id}`)
    ids.add(territory.id)
    if (incomplete(territory.name)) errors.push(`${territory.id}: name is incomplete`)
    if (!new Set(["candidate", "selected", "rejected"]).has(territory.status)) errors.push(`${territory.id}: status must be candidate, selected, or rejected`)
    for (const field of requiredTerritoryFields) {
      const value = territory[field]
      if (Array.isArray(value) ? !value.length || value.some(incomplete) : incomplete(value)) errors.push(`${territory.id}: ${field} is incomplete`)
    }
    for (const field of forbiddenThemeFields) if (field in territory) errors.push(`${territory.id}: moodboard territory cannot declare ${field}; references are evidence, not active theme truth`)
    if (!Array.isArray(territory.references) || !territory.references.length) errors.push(`${territory.id}: references are required`)
    for (const reference of territory.references ?? []) {
      for (const field of ["source", "evidence", "principleToBorrow", "doNotCopy"]) if (incomplete(reference[field])) errors.push(`${territory.id}: reference.${field} is incomplete`)
    }
  }
  const selected = moodboard.territories.filter((territory) => territory.status === "selected")
  if (!moodboard.selectedTerritory || !ids.has(moodboard.selectedTerritory)) errors.push("moodboard: selectedTerritory must identify one territory")
  if (selected.length !== 1 || selected[0]?.id !== moodboard.selectedTerritory) errors.push("moodboard: exactly one territory must have selected status and match selectedTerritory")

  // A moodboard holding one territory passed, and that single territory then
  // became the brand with nothing recorded about what it was preferred to. The
  // structure already had candidate/selected/rejected statuses; nothing ever
  // required more than one of them to be used, so the artifact whose whole
  // purpose is to hold a comparison routinely held a conclusion.
  if (moodboard.territories.length < MINIMUM_TERRITORIES) {
    errors.push(`moodboard: ${moodboard.territories.length} territory/territories recorded; a reference territory is chosen against others, so at least ${MINIMUM_TERRITORIES} are required. A selection artifact holding one candidate is not a selection.`)
  }
  // Each territory that lost says why, at the same depth as the one that won.
  // A rejected territory recorded only as "rejected" is a name on a list, and
  // the direction it would have taken the brand is lost with it.
  for (const territory of moodboard.territories) {
    if (territory.status !== "rejected") continue
    if (compactWhitespace(territory.setAsideBecause).length < MINIMUM_REJECTION_REASON) {
      errors.push(`${territory.id}: a rejected territory needs setAsideBecause naming, in at least ${MINIMUM_REJECTION_REASON} characters, what about it lost against this project's brief`)
    }
  }
  return errors
}

export const createMoodboard = async (projectRoot, input) => {
  const moodboard = buildMoodboardDraft(input)
  const path = moodboardPath(projectRoot)
  if (!await writeOnce(path, `${JSON.stringify(moodboard, null, 2)}\n`)) throw new Error("Refusing to overwrite .desyium/moodboard.json. Edit the authored moodboard directly.")
  return moodboard
}

export const loadMoodboard = async (projectRoot, { optional = false } = {}) => {
  const path = moodboardPath(projectRoot)
  if (!await exists(path)) {
    if (optional) return null
    throw new Error("Structured moodboard is missing. Run desyium moodboard create.")
  }
  return readJson(path)
}

export const selectedTerritory = (moodboard) => moodboard?.territories?.find((territory) => territory.id === moodboard.selectedTerritory) ?? null

// endregion STRUCTURED MOODBOARD
