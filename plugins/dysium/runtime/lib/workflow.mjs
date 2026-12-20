import { validateProjectBrief } from "./brief.mjs"
import { validateMoodboard } from "./moodboard.mjs"
import { validateProjectBrand } from "./brand.mjs"
import { validateContextPacket } from "./context.mjs"
import { learningCoverage } from "./learning.mjs"
import { validateDesignReview } from "./review.mjs"

// =============================================================================
// region WORKFLOW READINESS
// =============================================================================

const station = (id, responsibility, ownErrors, dependencies = [], evidence = []) => {
  const blockedBy = dependencies.filter((dependency) => !dependency.ready).map((dependency) => dependency.id)
  return { id, responsibility, ready: ownErrors.length === 0 && blockedBy.length === 0, errors: ownErrors, blockedBy, evidence }
}

// A transition is the seam between two blocks, so a page with one block has no
// seam to author. The check demanded SystemBlockTransition unconditionally,
// which told a single-block product to install a component it had nowhere to
// put — the kind of required-but-meaningless step that teaches people to
// satisfy a checker rather than read it.
//
// A stale blueprint does not create the requirement either. When the project
// names an active page, only that page is asked; otherwise every page that
// carries no recorded error is, because a page the system already knows is
// broken cannot be evidence about composition.
export const requiresCrossBlockComposition = (pages = [], activeBlueprintId = null) => {
  const candidates = (pages ?? []).filter((page) => {
    if (activeBlueprintId) return (page?.blueprint?.id ?? page?.id) === activeBlueprintId
    return !(page?.errors ?? []).length
  })
  const considered = candidates.length ? candidates : (activeBlueprintId ? [] : pages ?? [])
  return considered.some((page) => ((page?.blueprint?.blocks ?? page?.blocks) ?? []).length > 1)
}

export const inspectWorkflow = ({ brief, brand, moodboard, theme, config, contextPacket, pages, pageErrors = [], doctorFailures = [], learning, designReview }) => {
  const orientation = station("project-orientation", "Establish project, company, audience, purpose, and dominant action.", brief ? validateProjectBrief(brief) : ["Project brief is missing."], [], [".desyium/brief.json"])
  const discovery = station("brand-discovery", "Select a structured reference territory supported by readable evidence.", moodboard ? validateMoodboard(moodboard) : ["Structured moodboard is missing."], [orientation], [".desyium/moodboard.json"])
  const brandErrors = brand ? validateProjectBrand(brand) : ["Project brand authority is missing."]
  if (brand && brand.status !== "approved") brandErrors.push("Project brand authority must be approved before theme construction.")
  const interpretation = station("brand-interpretation", "Interpret confirmed company and audience evidence into traceable positioning, identity, messaging, system implications, and proofs.", brandErrors, [orientation, discovery], [".desyium/brand.json"])
  const themeErrors = theme ? [] : ["No active approved/reference theme is selected."]
  if (theme && config?.themeSelection?.id !== theme.id) themeErrors.push("Active theme lacks a deliberate themeSelection record; reapply it through desyium theme.")
  if (theme?.status === "reference" && !config?.themeSelection?.referenceAcknowledged) themeErrors.push("Reference theme use was not explicitly acknowledged.")
  const themeStation = station("complete-theme", "Translate approved brand interpretations and selected reference principles into a deliberately selected complete theme without promoting examples into brand truth.", themeErrors, [interpretation], [config?.theme].filter(Boolean))
  const foundation = station("executable-foundation", "Install canonical CSS, public routes, provider adapters, and runtime foundation.", doctorFailures, [themeStation], [config?.paths?.system, config?.paths?.styles].filter(Boolean))
  const selection = station("component-primitive-selection", "Select provider-owned component jobs, ready primitives, recipes, and surfaces.", config ? [] : ["Desyium config is missing."], [foundation], [...(config?.components ?? []), ...(config?.primitives ?? [])])
  const foundationProof = station("foundation-proof", "Prove selected components and surface composition before page production.", doctorFailures, [selection], (config?.surfaces ?? []).map((surface) => surface.id))
  const architecture = station("page-block-architecture", "Plan page-wide alignment, rhythm, density, focal hierarchy, ordered audience-state changes, and registry dependencies.", pages?.length ? pageErrors : ["No page is planned: fill the plan (desyium product blueprint method), or plan one page (desyium page plan)."], [foundationProof], (pages ?? []).map(({ blueprint }) => blueprint.id))
  const production = station("block-production", "Implement pages from System* wrappers, executable blocks, and registered surfaces.", config?.blocks?.length || ((pages ?? []).length > 0 && (pages ?? []).every(({ blueprint }) => blueprint?.source === "system-plan")) ? [] : ["No executable blocks are selected."], [architecture], config?.blocks ?? [])
  // Asked only of a product that actually has two adjacent blocks somewhere.
  const needsComposition = requiresCrossBlockComposition(pages, config?.activeBlueprint ?? null)
  // A page made from the plan meets its neighbours through the connectors the
  // plan decided; the transition block is how a stored blueprint did it.
  const joined = (pages ?? []).length > 0 && (pages ?? []).every(({ blueprint }) => blueprint?.source)
  const compositionErrors = !needsComposition || joined || config?.blocks?.includes("block-transition") ? [] : ["SystemBlockTransition is not selected."]
  const composition = station("cross-block-composition", "Validate real neighboring surfaces, shared axes, narrative handoffs, transition forms, and one page-level primitive grammar.", compositionErrors, [production], needsComposition ? ["SystemBlockTransition"] : ["no page has two adjacent blocks, so there is no seam to author"])
  const experience = station("experience-production", "Select and apply semantic motion or spatial experiences with responsive, reduced-motion, performance, and teardown contracts.", config?.experiences ? [] : ["Experience contract is missing from configuration."], [production], (config?.experiences ?? []).map((item) => item.id))
  const context = station("context-restoration", "Compile the active station into a portable context packet.", contextPacket ? validateContextPacket(contextPacket) : ["Generated context packet is missing."], [themeStation], [".desyium/context/project.json"])
  const validation = station("product-validation", "Prove registry, canonical assets, generated routes, pages, experiences, accessibility, layout measurements, and consumer runtime without claiming design acceptance.", doctorFailures, [composition, experience, context], ["desyium doctor"])
  const designAcceptance = station("design-acceptance", "Record evidence for composition quality and require the user's explicit visual verdict independently of technical success.", designReview ? validateDesignReview(designReview, { requireAcceptance: true }) : ["Design review is missing. Run desyium review create."], [validation], [".desyium/design-review.json"])
  const contribution = station("contribution-decision", "Classify gaps as reusable contributions or project-specific source only after technical and design acceptance.", [], [designAcceptance], ["desyium registry check"])
  const stations = [orientation, discovery, interpretation, themeStation, foundation, selection, foundationProof, architecture, production, composition, experience, context, validation, designAcceptance, contribution]
  return { valid: stations.every((entry) => entry.ready), stations, learning: learningCoverage(learning) }
}

// endregion WORKFLOW READINESS
