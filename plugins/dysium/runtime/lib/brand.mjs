import { exists, readJson, writeOnce } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { selectedTerritory } from "./moodboard.mjs"

// =============================================================================
// region PROJECT BRAND AUTHORITY
// =============================================================================

const incomplete = (value) => !value || (typeof value === "string" && value.startsWith("TODO"))

export const projectBrandPath = (projectRoot) => resolveInside(projectRoot, ".desyium/brand.json")

export const buildProjectBrandDraft = ({ brief, moodboard } = {}) => {
  const territory = selectedTerritory(moodboard)
  return {
    $schema: "../node_modules/@keenium86x/desyium/schema/brand.schema.json",
    schemaVersion: 1,
    id: "project-brand",
    name: brief?.project?.name ?? "TODO: name the brand",
    status: "draft",
    provenance: {
      brief: ".desyium/brief.json",
      territory: territory?.id ?? null,
      rule: "Confirmed evidence is interpreted explicitly; references contribute principles but never declare brand truth.",
    },
    truth: {
      meaning: brief?.company?.meaning ?? "TODO: why the company exists",
      intent: brief?.company?.intent ?? "TODO: what change the company is trying to make",
      evidence: brief?.company?.evidence ?? ["TODO: evidence supporting the promise"],
      audience: brief?.audience?.primary ?? "TODO: primary audience",
      audienceNeeds: brief?.audience?.needs ?? ["TODO: audience need"],
      desiredPerception: brief?.audience?.desiredPerception ?? ["TODO: desired perception"],
      category: "TODO: category and conventions",
      differentiation: "TODO: how this brand is meaningfully different",
      antiPositioning: ["TODO: category behavior this brand refuses"],
      constraints: brief?.constraints ?? [],
      // What proof exists. "artifact-only" says there are no sourced
      // numbers, logos or customer results, so proof blocks plan against
      // inspectable artifacts instead (lib/page.mjs evidencePolicies).
      evidencePolicy: "sourced",
    },
    positioning: {
      statement: "TODO: concise positioning statement grounded in truth",
      promise: "TODO: the promise the audience can understand",
      reasonsToBelieve: brief?.company?.evidence ?? ["TODO: proof"],
    },
    identity: {
      personality: ["TODO: personality"], values: ["TODO: values"], tensions: ["TODO: productive tensions"],
      antiValues: ["TODO: anti-values"], recognitionCues: ["TODO: recognizable behavior without the logo"],
    },
    messaging: {
      hierarchy: ["TODO: primary message", "TODO: supporting message", "TODO: proof message"],
      voice: ["TODO: voice characteristic"], vocabulary: ["TODO: preferred vocabulary"], avoid: ["TODO: language to avoid"],
    },
    selectedTerritory: territory ? {
      id: territory.id, concept: territory.concept, sharedVisualGrammar: territory.sharedVisualGrammar,
      projectTranslationBoundary: territory.projectTranslationBoundary,
    } : null,
    interpretations: [{
      id: "TODO-interpretation", source: "TODO: exact confirmed evidence or decision",
      meaning: "TODO: what that evidence means for this brand", implication: "TODO: visual, verbal, or behavioral implication",
      owner: "TODO: token | component | primitive | block | page | content", expression: "TODO: exact system expression",
      proof: "TODO: touchpoint that will prove the interpretation", confidence: "proposed",
    }],
    proofPlan: ["TODO: component proof", "TODO: block proof", "TODO: complete page or application proof"],
    openQuestions: brief?.openQuestions ?? [],
  }
}

export const validateProjectBrand = (brand) => {
  const errors = []
  if (brand?.schemaVersion !== 1) errors.push("brand: schemaVersion must be 1")
  if (!new Set(["draft", "approved"]).has(brand?.status)) errors.push("brand: status must be draft or approved")
  for (const [path, value] of [["name", brand?.name], ["truth.meaning", brand?.truth?.meaning], ["truth.intent", brand?.truth?.intent], ["truth.audience", brand?.truth?.audience], ["truth.category", brand?.truth?.category], ["truth.differentiation", brand?.truth?.differentiation], ["positioning.statement", brand?.positioning?.statement], ["positioning.promise", brand?.positioning?.promise]]) {
    if (incomplete(value)) errors.push(`brand: ${path} is incomplete`)
  }
  for (const key of ["personality", "values", "tensions", "antiValues", "recognitionCues"]) {
    const value = brand?.identity?.[key]
    if (!Array.isArray(value) || !value.length || value.some(incomplete)) errors.push(`brand: identity.${key} is incomplete`)
  }
  for (const key of ["evidence", "audienceNeeds", "desiredPerception", "antiPositioning"]) {
    const value = brand?.truth?.[key]
    if (!Array.isArray(value) || !value.length || value.some(incomplete)) errors.push(`brand: truth.${key} is incomplete`)
  }
  for (const key of ["hierarchy", "voice", "vocabulary", "avoid"]) {
    const value = brand?.messaging?.[key]
    if (!Array.isArray(value) || !value.length || value.some(incomplete)) errors.push(`brand: messaging.${key} is incomplete`)
  }
  if (brand?.truth?.evidencePolicy !== undefined && !new Set(["sourced", "artifact-only"]).has(brand.truth.evidencePolicy)) errors.push("brand: truth.evidencePolicy must be sourced or artifact-only")
  if (!brand?.selectedTerritory?.id) errors.push("brand: selectedTerritory is required")
  if (!Array.isArray(brand?.interpretations) || !brand.interpretations.length) errors.push("brand: interpretations are required")
  for (const interpretation of brand?.interpretations ?? []) {
    for (const key of ["id", "source", "meaning", "implication", "owner", "expression", "proof", "confidence"]) if (incomplete(interpretation[key])) errors.push(`brand: interpretation.${key} is incomplete`)
    if (!new Set(["confirmed", "proposed", "open"]).has(interpretation.confidence)) errors.push(`brand: interpretation ${interpretation.id} confidence must be confirmed, proposed, or open`)
  }
  if (!Array.isArray(brand?.proofPlan) || !brand.proofPlan.length || brand.proofPlan.some(incomplete)) errors.push("brand: proofPlan is incomplete")
  return errors
}

export const createProjectBrand = async (projectRoot, input) => {
  const brand = buildProjectBrandDraft(input)
  if (!await writeOnce(projectBrandPath(projectRoot), `${JSON.stringify(brand, null, 2)}\n`)) throw new Error("Refusing to overwrite .desyium/brand.json. Edit the authored brand directly.")
  return brand
}

export const loadProjectBrand = async (projectRoot, { optional = false } = {}) => {
  if (!await exists(projectBrandPath(projectRoot))) {
    if (optional) return null
    throw new Error("Project brand is missing. Run desyium brand create after approving the brief and moodboard.")
  }
  return readJson(projectBrandPath(projectRoot))
}

// What a build command is handed of the brand, from the one record each part
// has: the plan's global brand part says what it is, .desyium/brand.json holds
// the approved detail and what proof exists, the theme holds how it is drawn.
// the owner, 2026-12-19: "there was still the concept of brand to page to block
// to component that was also built in". It was, and `page make` read only the
// name.
export const brandForBuild = ({ brand = null, theme = null, system = null } = {}) => {
  const said = (value) => Array.isArray(value) ? value.filter((entry) => !incomplete(entry)) : incomplete(value) ? null : value
  const part = (id) => (system?.globals ?? []).find((row) => row.part === id), planned = part("brand")
  return {
    name: said(brand?.name), says: planned?.answer ?? said(brand?.positioning?.statement), ...(planned?.basis === "assumed" ? { assumed: true } : {}),
    status: brand?.status ?? null, evidencePolicy: brand?.truth?.evidencePolicy ?? "sourced",
    voice: said(brand?.messaging?.voice) ?? theme?.voice?.tone ?? [], avoid: [...said(brand?.messaging?.avoid) ?? [], ...theme?.voice?.avoid ?? []], vocabulary: said(brand?.messaging?.vocabulary) ?? [],
    recognisedBy: said(brand?.identity?.recognitionCues) ?? [], refuses: [...said(brand?.truth?.antiPositioning) ?? [], ...theme?.prohibitions ?? []],
    theme: theme ? { id: theme.id, hierarchy: theme.composition?.hierarchy ?? null, density: theme.composition?.density ?? null, motion: theme.motion?.character ?? null } : null,
    primitives: { preferred: theme?.primitiveTreatment?.preferred ?? [], layerBudget: theme?.primitiveTreatment?.layerBudget ?? null, rule: theme?.primitiveTreatment?.rule ?? null },
    recipes: { preferred: theme?.recipeTreatment?.preferred ?? [], avoid: theme?.recipeTreatment?.avoid ?? [] },
    typography: part("typography")?.answer ?? null, look: part("ui")?.answer ?? null,
    // What a builder would otherwise guess. Named here, where it is needed.
    missing: [...(planned || brand ? [] : ["the plan says nothing of the brand (its global part brand)"]), ...(brand ? [] : ["no approved brand record: voice, words to avoid, what makes it recognisable and what proof exists (desyium brand create)"]), ...(theme ? [] : ["no theme is chosen, so every page uses the default one (desyium list themes, desyium theme)"])],
  }
}

// endregion PROJECT BRAND AUTHORITY
