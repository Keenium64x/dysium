import { readdir } from "node:fs/promises"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { normalizeConnectionContract, validateConnectionContract } from "./connection.mjs"
import { compilePairConnectionSeed, resolveBlockConnectionProfile, resolvePairConnectionBrief, validatePairConnectionBrief } from "../assets/runtime/block-relationship-runtime.js"

// =============================================================================
// region PAGE BLUEPRINT PLANNING
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const incomplete = (value) => !value || (typeof value === "string" && value.startsWith("TODO"))
const layoutStrategies = new Set(["grid", "flex", "stack", "overlay", "flow"])
const surfacePlacements = new Set(["background", "inset", "foreground", "none"])
const surfaceScopes = new Set(["full-owner-field", "bounded-object", "none"])
const edgeTreatments = new Set(["fade", "continuous", "bounded", "none"])
const connectionModes = new Set(["quiet-boundary", "edge-continuity", "dedicated-block"])
const connectionOwners = new Set(["adjacent-block-edges", "outgoing-block", "incoming-block", "shared-edges", "dedicated-block"])
const audienceConsequenceFields = ["actor", "need", "risk", "consequence", "validationPrompt", "fallback"]
const experienceProfiles = new Set(["standard", "showcase"])
const signatureExperienceByBlock = new Map([
  ["thesis-hero", "kinetic-headline"],
  ["immediate-proof", "continuous-marquee-field"],
  ["problem-mechanism", "svg-motion-path"],
  ["how-it-works", "pinned-chapter-story"],
  ["case-study", "testimonial-horizontal-story"],
  ["capability-overview", "flip-layout-transition"],
  ["timeline-history", "svg-motion-path"],
  ["values-principles", "material-response-cards"],
  ["editorial-feature", "kinetic-headline"],
  ["final-cta", "pointer-parallax-field"],
])

const executableConnection = (contract) => normalizeConnectionContract({
  ...contract,
  owners: {
    outgoing: contract.fromBlock,
    incoming: contract.toBlock,
    outgoingSelector: `[data-block="${contract.fromBlock}"]`,
    incomingSelector: `[data-block="${contract.toBlock}"]`,
  },
  coordinateSpace: contract.coordinateSpace ?? {
    kind: "boundary-space",
    anchor: "boundary",
    axis: "vertical",
    origin: { x: 50, xUnit: "boundary-percent", y: 0, yUnit: "boundary-px" },
    radius: { x: 48, xUnit: "boundary-percent", y: 320, yUnit: "px" },
  },
  edgeBands: contract.edgeBands ?? {
    outgoing: { value: 192, unit: "px", sample: "end" },
    incoming: { value: 192, unit: "px", sample: "start" },
  },
  materialHandoff: contract.materialHandoff ?? {
    from: null,
    to: null,
    boundary: contract.mode === "quiet-boundary" ? "separate" : "continuous",
    edgeColor: "var(--desyium-block-connection, transparent)",
    tolerance: 1,
  },
  sharedLayers: contract.sharedLayers,
  overlap: contract.overlap ?? { enabled: false, depth: 0, unit: "px", owner: "shared-edges", contentSafeArea: "required" },
  stacking: { outgoing: 0, shared: 1, incoming: 0, content: 2 },
  responsive: {
    intermediate: { maxWidth: 1024, edgeBands: { outgoing: { value: 160, unit: "px" }, incoming: { value: 160, unit: "px" } } },
    mobile: { maxWidth: 640, edgeBands: { outgoing: { value: 120, unit: "px" }, incoming: { value: 120, unit: "px" } }, coordinateSpace: { origin: { x: 50, xUnit: "boundary-percent", y: 0, yUnit: "boundary-px" } } },
  },
  reducedMotion: { motion: "static-final-state" },
  fallback: { renderer: "css", preserve: "geometry-edge-color-pattern-phase" },
  proof: { adjacencyTolerance: 1, coordinateTolerance: 0.5, colorTolerance: 1 },
})

const resolveLayoutContract = (type) => {
  const headingFit = "Headings use bounded measure, balanced wrapping, overflow-wrap, and a fluid maximum that fits their assigned territory."
  if (type.id === "global-navigation") return { strategy: "flex", pageAlignment: "grid", internalComposition: "identity, destinations, and action use flex because they form one horizontal relationship", gap: "var(--grid-gutter)", padding: "var(--spacing-xs) var(--desyium-content-inset)", containment: "full-width semantic surface owns a calculated content inset; navigation content remains readable without overlap", headingFit: "none" }
  if (type.id === "footer") return { strategy: "grid", pageAlignment: "grid", internalComposition: "navigation groups use grid; legal and utility rows use flex and wrap", gap: "var(--spacing-l)", padding: "var(--spacing-xl-2xl) var(--desyium-content-inset) var(--spacing-m)", containment: "full-width semantic surface owns a calculated content inset; every group owns intrinsic padding and long labels wrap", headingFit }
  if (["final-cta", "call-to-action"].includes(type.id)) return { strategy: "flex", pageAlignment: "grid", internalComposition: "copy and the primary action form one bounded conversion row", gap: "var(--spacing-l)", padding: "var(--spacing-l-xl) var(--desyium-content-inset)", containment: "full-width surface owns the inset; copy and action wrap before collision; mobile becomes a stack", headingFit }
  if (["immediate-proof", "proof", "logo-proof"].includes(type.id)) return { strategy: "grid", pageAlignment: "grid", internalComposition: "evidence items use intrinsic repeat/stack rather than page columns", gap: "var(--spacing-m)", padding: "var(--spacing-xl-2xl) var(--desyium-content-inset)", containment: "full-width surface owns the inset; values remain attached to labels and never squeeze below readable measure", headingFit }
  if (["thesis-hero", "product-demonstration", "problem-mechanism", "how-it-works", "case-study"].includes(type.id)) return { strategy: "grid", pageAlignment: "grid", internalComposition: "page columns establish territories; action rows and local groups use flex or intrinsic grid", gap: "var(--grid-gutter)", padding: "var(--spacing-xl-2xl) var(--desyium-content-inset)", containment: "full-width semantic surface owns a calculated content inset; children use min-width: 0; bounded groups own internal padding; mobile recomposes reading order", headingFit }
  if (type.id === "block-transition") return { strategy: "overlay", pageAlignment: "flow", internalComposition: "semantic seam overlays only its own transition territory", gap: "0", padding: "0", containment: "normal document flow is preserved and the seam cannot overlap adjacent content", headingFit: "none" }
  return { strategy: "flow", pageAlignment: "grid", internalComposition: "normal semantic flow with local flex/grid chosen by content relationship", gap: "var(--spacing-m)", padding: "var(--spacing-xl-2xl) var(--desyium-content-inset)", containment: "full-width semantic surface owns a calculated content inset; content remains in flow without accidental overlap", headingFit }
}

const resolveMotionContract = (type, experienceProfile, readyExperienceIds) => {
  if (["global-navigation", "footer", "block-transition"].includes(type.id)) return { mode: "still", experienceId: null, justification: "Orientation and semantic seams stay immediately readable; component micro-interactions remain available.", targets: [], reducedMotion: "No spatial movement; preserve normal flow." }
  const signatureExperience = signatureExperienceByBlock.get(type.id)
  if (experienceProfile === "showcase" && signatureExperience && readyExperienceIds.has(signatureExperience)) return {
    mode: "experience",
    experienceId: signatureExperience,
    intensity: "signature",
    justification: `Use ${signatureExperience} to make the ${type.id} relationship observable rather than adding movement as decoration.`,
    targets: ["[data-experience-item]"],
    reducedMotion: "Preserve the same complete message and evidence in normal document flow without pinning, travel, decoding, or pointer response.",
  }
  return { mode: "experience", experienceId: "entrance-hierarchy", justification: null, targets: ["[data-experience-item]"], reducedMotion: "Render every item in its final visible state without translation." }
}

const buildAudienceConsequence = ({ audience, purpose, primaryAction, blocks }) => ({
  actor: audience || "Primary audience",
  need: purpose,
  risk: `This page fails when ${audience || "the primary audience"} cannot identify the next relevant action from the ordered blocks.`,
  consequence: primaryAction ? `The ${primaryAction} action must stay reachable, legible, and justified by the preceding content.` : "The page must preserve a clear next step and explain why it matters.",
  validationPrompt: `Can ${audience || "the primary audience"} understand the page purpose, locate the main action, and recover if a block fails or is skipped?`,
  fallback: `If motion, rich surfaces, or optional blocks fail, render the ${blocks.map((block) => block.type).join(" -> ")} sequence as readable semantic sections.`,
})
const resolveViewContract = (type, experienceProfile) => {
  const demonstrative = (type.primitiveRoles ?? []).length > 0 || (type.componentRoles ?? []).includes("responsive-media") || ["immediate-proof", "case-study", "how-it-works", "problem-mechanism"].includes(type.id)
  return {
    mode: experienceProfile === "showcase" ? "complete-view" : "flow-section",
    message: `${type.job} The view must resolve the audience state from ${type.incomingState} to ${type.outgoingState}`,
    viewportIntent: experienceProfile === "showcase" ? "Present one dominant message and its proof as a complete large-screen view before the next narrative beat enters." : "Remain a complete semantic section in normal flow.",
    completionRule: "Do not leave the primary claim, its evidence, or its action below an arbitrary fold caused by decorative spacing. Mobile may exceed one viewport when readable flow requires it.",
    evidenceMechanism: demonstrative ? "Show the claim through a concrete proof object, state change, diagram, process, project artifact, or inspectable data relationship." : "Use only content required to complete this block job; do not invent decorative proof.",
    contentNecessity: "Every visible label, number, location, date, badge, rail, and caption must clarify identity, evidence, navigation, state, or action. Remove it when the view communicates equally well without it.",
    showDontTell: demonstrative,
  }
}

const principleTrace = (type) => ({
  authorities: ["tokens-theme", "blocks-pages", ...(type.primitiveRoles?.length ? ["primitives-surfaces"] : [])],
  responsibility: "goal-before-appearance",
  hierarchy: "hierarchy-before-decoration",
  spacing: "internal-padding-defines-object; external-gap-defines-relationship",
  layout: "page-grid-establishes-territories; local-relationships-select-grid-flex-stack-overlay-or-flow",
  expression: "familiar-behavior-distinctive-brand-treatment",
  motion: "purposeful-motion-with-reduced-motion-equivalent",
})

const terminalEdge = (position) => ({
  connectionId: null,
  role: position,
  treatment: position === "page-entry" ? "enter-page-field" : "resolve-page-field",
  responsibility: position === "page-entry" ? "Establish the page's opening field without inventing a connector object." : "Resolve the page field after the final content handoff.",
})

const ambientSurface = (block) => block?.surfaceContract?.placement === "background" ? block.surfaceContract : null

const resolveConnectionContract = (fromBlock, toBlock, dedicatedBlock = null) => {
  const id = `connection-${fromBlock.order}-${toBlock.order}`
  const outgoingSurface = ambientSurface(fromBlock)
  const incomingSurface = ambientSurface(toBlock)
  const relationship = resolvePairConnectionBrief(fromBlock, toBlock)
  if (dedicatedBlock) return executableConnection({
    id,
    fromBlockOrder: fromBlock.order,
    fromBlock: fromBlock.type,
    toBlockOrder: toBlock.order,
    toBlock: toBlock.type,
    mode: "dedicated-block",
    owner: "dedicated-block",
    dedicatedBlockOrder: dedicatedBlock.order,
    treatment: "semantic-bridge",
    relationship,
    outgoingEdge: { semanticOwner: fromBlock.surfaceContract.semanticOwner, responsibility: relationship.outgoingResponsibility },
    incomingEdge: { semanticOwner: toBlock.surfaceContract.semanticOwner, responsibility: relationship.incomingResponsibility },
    sharedField: { kind: "neighboring-surfaces", id: null, rule: "The bridge samples or continues both neighboring fields and cannot become an unrelated panel." },
    continuityRule: "Use a dedicated block only when the connector owns meaningful narrative, content, or an intermediate audience state. Ordinary gradients, masks, surface matches, and primitive alignment belong to adjacent block edges.",
    mobileForm: "Keep the semantic bridge in reading order; simplify geometry and preserve both neighboring surface relationships.",
    reducedMotionForm: "Render the bridge's final semantic and visual relationship without travel, reveal, or parallax.",
  })
  if (!outgoingSurface && !incomingSurface && relationship.fieldDecision.boundary === "quiet") return executableConnection({
    id,
    fromBlockOrder: fromBlock.order,
    fromBlock: fromBlock.type,
    toBlockOrder: toBlock.order,
    toBlock: toBlock.type,
    mode: "quiet-boundary",
    owner: "adjacent-block-edges",
    dedicatedBlockOrder: null,
    treatment: "spacing-or-surface-change",
    relationship,
    outgoingEdge: { semanticOwner: fromBlock.surfaceContract.semanticOwner, responsibility: relationship.outgoingResponsibility },
    incomingEdge: { semanticOwner: toBlock.surfaceContract.semanticOwner, responsibility: relationship.incomingResponsibility },
    sharedField: { kind: "none", id: null, rule: "No connector object or shared primitive field is required." },
    continuityRule: "Use rhythm and a deliberate surface relationship. Do not insert a transition block merely to decorate the boundary.",
    mobileForm: "Preserve the same quiet separation with the mobile spacing scale.",
    reducedMotionForm: "The boundary is already static.",
  })
  const continuous = outgoingSurface?.edgeTreatment === "continuous" || incomingSurface?.edgeTreatment === "continuous" || relationship.fieldDecision.boundary === "flush"
  const owner = continuous ? "shared-edges" : outgoingSurface && !incomingSurface ? "outgoing-block" : incomingSurface && !outgoingSurface ? "incoming-block" : "shared-edges"
  const sourceRecipeIds = [outgoingSurface?.recipeId, incomingSurface?.recipeId].filter(Boolean)
  const executableSeed = compilePairConnectionSeed(fromBlock, toBlock, { id, fromBlock: fromBlock.type, toBlock: toBlock.type, relationship })
  return executableConnection({
    ...executableSeed,
    id,
    fromBlockOrder: fromBlock.order,
    fromBlock: fromBlock.type,
    toBlockOrder: toBlock.order,
    toBlock: toBlock.type,
    mode: "edge-continuity",
    owner,
    dedicatedBlockOrder: null,
    treatment: relationship.fieldDecision.family === "illumination" || relationship.fieldDecision.family === "layered" ? "connected-illumination" : relationship.fieldDecision.family === "gradient" ? "connected-gradient" : continuous ? "shared-field" : outgoingSurface ? "outgoing-gradient-fade" : "incoming-gradient-rise",
    relationship,
    outgoingEdge: { semanticOwner: fromBlock.surfaceContract.semanticOwner, responsibility: relationship.outgoingResponsibility },
    incomingEdge: { semanticOwner: toBlock.surfaceContract.semanticOwner, responsibility: relationship.incomingResponsibility },
    sharedField: { kind: relationship.fieldDecision.family, id: sourceRecipeIds.join("+") || `${id}-field`, rule: `Use ${relationship.fieldDecision.substrate}, ${relationship.fieldDecision.energyDirection}, and ${relationship.fieldDecision.depth}px of falloff depth across the complete connected pair.` },
    continuityRule: `${relationship.narrativeHandoff} Keep both blocks adjacent and render the visual handoff through one full-pair field.`,
    mobileForm: "Recalculate gradient stops and origins for the recomposed block heights; do not depend on desktop coordinates.",
    reducedMotionForm: "Keep the final matched field and remove only movement.",
  })
}

const resolveEdgeContinuity = (blocks) => {
  for (const [index, block] of blocks.entries()) {
    if (block.type !== "block-transition") continue
    if (!blocks[index - 1] || !blocks[index + 1] || blocks[index - 1].type === "block-transition" || blocks[index + 1].type === "block-transition") {
      throw new Error("A dedicated block-transition requires one non-transition content block on each side. Ordinary page entry, page exit, and adjacent gradient continuity belong to block edges.")
    }
  }
  const contracts = []
  for (let index = 0; index < blocks.length - 1;) {
    const fromBlock = blocks[index]
    const possibleConnector = blocks[index + 1]
    if (fromBlock.type === "block-transition") {
      index += 1
      continue
    }
    if (possibleConnector.type === "block-transition") {
      const toBlock = blocks[index + 2]
      if (toBlock) contracts.push(resolveConnectionContract(fromBlock, toBlock, possibleConnector))
      index += 2
      continue
    }
    contracts.push(resolveConnectionContract(fromBlock, possibleConnector))
    index += 1
  }
  return contracts
}

const attachEdgeContracts = (blocks, connectionContracts) => blocks.map((block, index) => {
  const incoming = connectionContracts.find((contract) => contract.toBlockOrder === block.order || contract.dedicatedBlockOrder === block.order)
  const outgoing = connectionContracts.find((contract) => contract.fromBlockOrder === block.order || contract.dedicatedBlockOrder === block.order)
  const edge = (contract, role) => contract ? {
    connectionId: contract.id,
    role: contract.dedicatedBlockOrder === block.order ? "dedicated-bridge" : role,
    treatment: contract.treatment,
    connectionIntent: contract.relationship?.narrativeHandoff ?? null,
    fieldFamily: contract.relationship?.fieldDecision?.family ?? contract.sharedField?.kind ?? "none",
    energyDirection: contract.relationship?.fieldDecision?.energyDirection ?? "settle-at-boundary",
    sourceOwner: contract.relationship?.fieldDecision?.sourceOwner ?? "none",
    responsibility: contract.dedicatedBlockOrder === block.order
      ? "Own the exceptional semantic bridge while remaining subordinate to both neighboring blocks."
      : role === "incoming-edge" ? contract.incomingEdge.responsibility : contract.outgoingEdge.responsibility,
  } : terminalEdge(index === 0 ? "page-entry" : "page-exit")
  return { ...block, edgeContract: { start: edge(incoming, "incoming-edge"), end: edge(outgoing, "outgoing-edge") } }
})

const pageConnectionContract = (contracts) => ({
  defaultOwner: "adjacent-block-edges",
  dedicatedBlockRule: "A connector normally lives in how one block ends, how the next begins, or both edges sharing a field. Insert a dedicated block only when the connector owns meaningful content, narrative, or an intermediate audience state.",
  gradientRule: "Resolve the relationship from both block descriptions first, then compile one full-pair field with a stable substrate, named energy direction, off-boundary source when needed, sufficient falloff depth, and responsive geometry.",
  contracts,
})

export const normalizePageBlueprint = (blueprint) => {
  if (!blueprint) return blueprint
  if (blueprint.schemaVersion === 6 && blueprint.connectionContract && blueprint.audienceConsequence && blueprint.viewSequenceContract && blueprint.evidenceContract && blueprint.blocks?.every((block) => block.edgeContract && block.connectionProfile && block.viewContract)) return blueprint
  const experienceProfile = blueprint.experienceProfile ?? "standard"
  const blocks = (blueprint.blocks ?? []).map((block) => ({
    ...block,
    connectionProfile: block.connectionProfile ?? resolveBlockConnectionProfile({ ...block, id: block.type }),
    viewContract: block.viewContract ?? resolveViewContract({ ...block, id: block.type }, experienceProfile),
  }))
  const generatedContracts = resolveEdgeContinuity(blocks)
  const existingById = new Map((blueprint.connectionContract?.contracts ?? []).map((contract) => [contract.id, contract]))
  const contracts = generatedContracts.map((generated) => executableConnection({ ...generated, ...(existingById.get(generated.id) ?? {}) }))
  const { transitionContracts: _legacyTransitionContracts, ...current } = blueprint
  const resolvedPrimaryAction = current.primaryAction ?? blocks.find((block) => block.primaryAction)?.primaryAction ?? "TODO: define one dominant page action."
  return {
    ...current,
    schemaVersion: 6,
    primaryAction: resolvedPrimaryAction,
    audienceConsequence: current.audienceConsequence ?? buildAudienceConsequence({ audience: current.audience, purpose: current.purpose, primaryAction: resolvedPrimaryAction, blocks }),
    experienceProfile,
    viewSequenceContract: current.viewSequenceContract ?? {
      rule: "Blocks form views. Each major view delivers one complete message, its necessary proof, and its next handoff before the following view competes for attention.",
      firstView: "The opening claim, proof mechanism, and primary action fit the initial large-screen viewport after persistent navigation. Do not show a clipped half-block or use empty height to manufacture importance.",
      supportingContent: "Do not add metadata, labels, counters, locations, dates, decorative rails, or explanatory copy merely to make the composition feel designed.",
      mobile: "Recompose into readable flow. View completeness is semantic, not a forced 100vh height on small screens.",
    },
    evidenceContract: current.evidenceContract ?? {
      rule: "Show before telling. Claims are paired with inspectable artifacts, diagrams, interactions, project states, qualified evidence, or concrete process relationships.",
      demonstrativeBlockOrders: blocks.filter((block) => block.viewContract.showDontTell).map((block) => block.order),
      prohibited: ["unsupported metrics", "decorative dashboards", "generic device frames", "media that repeats adjacent copy", "filler metadata"],
    },
    connectionContract: pageConnectionContract(contracts),
    blocks: attachEdgeContracts(blocks, contracts),
  }
}

export const pageBlueprintPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/pages/${id}.json`)

// What a page may cite as proof. "sourced" (the default) plans the block
// types as written, numbers and logos included, which the evidence contract
// already requires to be sourced. "artifact-only" is a brand's statement that
// it has no sourced metrics, logos or customer results: a proof block then
// plans against its artifactEvidence contract (an inspectable artifact,
// mechanism or process) instead of asking for claims nobody can source, and a
// block whose only job is numbers is refused rather than padded.
export const evidencePolicies = new Set(["sourced", "artifact-only"])
const NUMBERS_ONLY = new Set(["metric-proof"])

const applyEvidencePolicy = (type, evidencePolicy) => {
  if (evidencePolicy !== "artifact-only") return { type, evidenceBasis: null }
  if (NUMBERS_ONLY.has(type.id)) throw new Error(`${type.id} needs sourced numbers, and the brand's evidence policy is artifact-only. Use immediate-proof or case-study, which plan against inspectable artifacts.`)
  if (!type.artifactEvidence) return { type, evidenceBasis: null }
  const { contentContract, componentRoles, successMeasure } = type.artifactEvidence
  return { type: { ...type, contentContract, componentRoles, successMeasure }, evidenceBasis: "artifact-only" }
}

export const buildPageBlueprint = ({ id, purpose, audience, primaryAction, experienceProfile = "standard", selectedRecipeId, featurePlan = null, blockIds, blockTypes, componentJobs, components, primitives, recipes, experiences = [], theme, evidencePolicy = "sourced" }) => {
  if (!idPattern.test(id ?? "")) throw new Error("Page ID must be lowercase kebab-case.")
  if (!evidencePolicies.has(evidencePolicy ?? "sourced")) throw new Error(`Unknown evidence policy: ${evidencePolicy}. Use ${[...evidencePolicies].join(" or ")}.`)
  if (!purpose) throw new Error("page plan requires --purpose \"...\".")
  if (!blockIds.length) throw new Error("page plan requires --blocks <ordered-ids>.")
  if (!experienceProfiles.has(experienceProfile)) throw new Error(`Unknown experience profile: ${experienceProfile}. Use standard or showcase.`)
  const typeById = new Map(blockTypes.map((entry) => [entry.id, entry]))
  const jobById = new Map(componentJobs.map((entry) => [entry.id, entry]))
  const componentById = new Map(components.map((entry) => [entry.id, entry]))
  const primitiveById = new Map(primitives.map((entry) => [entry.id, entry]))
  const selectedRecipe = selectedRecipeId ? recipes.find((entry) => entry.id === selectedRecipeId) : null
  const readyExperienceIds = new Set(experiences.filter((entry) => entry.status === "ready").map((entry) => entry.id))
  if (selectedRecipeId && !selectedRecipe) throw new Error(`Unknown recipe: ${selectedRecipeId}. Run desyium recipe list.`)
  if (selectedRecipe && selectedRecipe.status !== "ready") throw new Error(`Recipe ${selectedRecipe.id} is ${selectedRecipe.status}; only ready recipes can be planned.`)
  if (selectedRecipe?.recipe?.scope === "bounded-object") throw new Error(`Recipe ${selectedRecipe.id} belongs to a bounded object and cannot be auto-mounted as a page-block background. Apply it directly to the chart, media stage, instrument, or proof object that owns its boundary.`)
  if (selectedRecipe && selectedRecipe.recipe?.placement !== "background") throw new Error(`Recipe ${selectedRecipe.id} is not an ambient background recipe and cannot be auto-mounted on a page block.`)
  const blocks = blockIds.map((blockId, index) => {
    if (!typeById.get(blockId)) throw new Error(`Unknown block type: ${blockId}. Run desyium list block-types ${blockId}`)
    const { type, evidenceBasis } = applyEvidencePolicy(typeById.get(blockId), evidencePolicy ?? "sourced")
    const layoutContract = resolveLayoutContract(type)
    const motionContract = resolveMotionContract(type, experienceProfile, readyExperienceIds)
    const hasActions = (type.componentRoles ?? []).includes("button")
    const hasAmbientSurface = Boolean(selectedRecipeId && index === 1 && type.id === "thesis-hero")
    return {
      order: index + 1,
      type: type.id,
      job: type.job,
      incomingState: type.incomingState,
      outgoingState: type.outgoingState,
      contentContract: type.contentContract,
      ...(evidenceBasis ? { evidenceBasis } : {}),
      primaryAction: type.primaryAction,
      secondaryAction: type.secondaryAction,
      componentJobs: type.componentRoles ?? [],
      primitiveRoles: type.primitiveRoles ?? [],
      connectionProfile: resolveBlockConnectionProfile(type),
      responsiveBehaviour: type.responsiveBehaviour,
      successMeasure: type.successMeasure,
      handoffTo: blockIds[index + 1] ?? null,
      principleTrace: principleTrace(type),
      viewContract: resolveViewContract(type, experienceProfile),
      layoutContract,
      surfaceContract: {
        placement: hasAmbientSurface ? "background" : "none",
        semanticOwner: `[data-page-block-order='${index + 1}']`,
        recipeId: hasAmbientSurface ? selectedRecipeId : null,
        scope: hasAmbientSurface ? "full-owner-field" : "none",
        edgeTreatment: hasAmbientSurface ? selectedRecipe.recipe.edgeTreatment : "none",
        boundaryReason: null,
        contentSeparation: "Content inset and primitive scope are independent. Content padding cannot define an ambient primitive's bounds.",
        rule: "Mount the surface at the semantic block root. Ambient primitives fill and blend through that field; media slots contain media only.",
      },
      actionContract: hasActions ? {
        primaryPreset: "primary-action",
        secondaryPreset: "secondary-action",
        geometry: "Consume theme button height, inline padding, gap, and button radius; never force a global large size.",
        states: "Rest, hover, active, focus-visible, disabled, and reduced-motion forms are required.",
      } : { primaryPreset: null, secondaryPreset: null, geometry: null, states: null },
      motionContract,
    }
  })
  const requiredJobIds = [...new Set(blocks.flatMap((block) => block.componentJobs))]
  const jobs = requiredJobIds.map((jobId) => {
    const job = jobById.get(jobId)
    const implementation = job?.implementation ? componentById.get(job.implementation) : null
    return {
      id: jobId,
      job: job?.job ?? "Unregistered component job.",
      owner: job?.owner ?? null,
      implementation: implementation?.id ?? null,
      publicExports: implementation?.exports?.map((entry) => entry.public) ?? [],
      status: implementation ? "ready" : "gap",
    }
  })
  const primitiveRoles = [...new Set(blocks.flatMap((block) => block.primitiveRoles))]
  const recipeSuggestions = recipes
    .filter((entry) => entry.status === "ready")
    .map((entry) => {
      const roles = [...new Set(entry.requiredPrimitives.map((primitiveId) => primitiveById.get(primitiveId)?.role).filter(Boolean))]
      const covers = primitiveRoles.filter((role) => roles.includes(role))
      const preferred = theme?.recipeTreatment?.preferred?.includes(entry.id) ?? false
      return { id: entry.id, purpose: entry.purpose, roles, covers, preferred, score: covers.length + (preferred ? 2 : 0) }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 5)
    .map(({ score, ...entry }) => entry)
  const gaps = jobs.filter((job) => job.status === "gap").map((job) => ({ kind: "component-job", id: job.id, next: `Run desyium info component-job ${job.id}; extend the registry before page implementation.` }))
  const connectionContracts = resolveEdgeContinuity(blocks)
  const connectedBlocks = attachEdgeContracts(blocks, connectionContracts)
  const substantiveBlocks = blocks.filter((block) => !["global-navigation", "footer", "block-transition"].includes(block.type))
  const focalBlock = substantiveBlocks[0]?.type ?? blocks[0]?.type ?? null
  const secondaryBlock = substantiveBlocks[1]?.type ?? null
  const quietBlocks = blocks.filter((block) => ![focalBlock, secondaryBlock, "block-transition"].includes(block.type)).map((block) => block.type)
  const focalLayerBudget = Math.max(1, theme?.primitiveTreatment?.layerBudget ?? 3)
  const secondaryLayerBudget = Math.max(1, focalLayerBudget - 1)
  const supportingLayerBudget = 1
  const pageLayerBudget = focalLayerBudget + secondaryLayerBudget + Math.min(2, quietBlocks.length) * supportingLayerBudget
  const resolvedPrimaryAction = primaryAction ?? blocks.find((block) => block.primaryAction)?.primaryAction ?? "TODO: define one dominant page action."
  return {
    schemaVersion: 6,
    id,
    purpose,
    experienceProfile,
    audience: audience ?? "TODO: define the audience entering this page.",
    primaryAction: resolvedPrimaryAction,
    theme: theme?.id ?? null,
    brandGuidance: theme ? {
      name: theme.name,
      purpose: theme.purpose,
      identity: theme.identity,
      composition: theme.composition,
      componentPresets: theme.componentTreatment?.presets ?? {},
      primitiveTreatment: theme.primitiveTreatment,
      recipeTreatment: theme.recipeTreatment,
      blockTreatment: theme.blockTreatment,
      motion: theme.motion,
      voice: theme.voice,
      responsive: theme.responsive,
      prohibitions: theme.prohibitions,
      constructionAuthority: theme.authority ?? null,
    } : null,
    audienceConsequence: buildAudienceConsequence({ audience, purpose, primaryAction: resolvedPrimaryAction, blocks }),
    hierarchy: ["page purpose", "ordered block types", "component jobs", "System* components", "provider implementations", "treatments and effects", "visual recipes"],
    compositionContract: {
      alignment: {
        largeGrid: "12 columns",
        intermediateGrid: "8 columns",
        mobileGrid: "one recomposed reading column",
        localLayoutRule: "The page grid establishes territories. Each block then selects grid, flex, stack, overlay, or flow from its content relationship.",
        intentionalOffsets: "Any offset must repeat as a page rule; isolated nudges are prohibited.",
      },
      rhythm: {
        densityProgression: "Alternate expansive orientation, compact proof, structured explanation, and decisive action; adjacent blocks must not all carry equal density.",
        verticalCadence: "Use one page spacing scale and make section padding changes correspond to narrative importance.",
        adjacency: "Block edges meet deliberately; accidental gaps, floating islands, and unrelated container widths are prohibited.",
      },
      surfaceDistribution: {
        focalBlocks: focalBlock ? [focalBlock] : [],
        quietBlocks,
        rule: "Spend the strongest contrast and richest surface treatment on the focal block; ambient treatments dissolve into their owning field and adjacent surfaces without arbitrary straight seams.",
      },
      focalHierarchy: {
        primary: focalBlock,
        progression: blocks.map((block) => block.type),
        rule: "Each block must have one focal job and must hand attention to the next block without competing with the page promise.",
      },
    },
    viewSequenceContract: {
      rule: "Blocks form views. Each major view delivers one complete message, its necessary proof, and its next handoff before the following view competes for attention.",
      firstView: "The opening claim, proof mechanism, and primary action fit the initial large-screen viewport after persistent navigation. Do not show a clipped half-block or use empty height to manufacture importance.",
      supportingContent: "Do not add metadata, labels, counters, locations, dates, decorative rails, or explanatory copy merely to make the composition feel designed.",
      mobile: "Recompose into readable flow. View completeness is semantic, not a forced 100vh height on small screens.",
    },
    evidenceContract: {
      rule: "Show before telling. Claims are paired with inspectable artifacts, diagrams, interactions, project states, qualified evidence, or concrete process relationships.",
      policy: evidencePolicy ?? "sourced",
      demonstrativeBlockOrders: blocks.filter((block) => block.viewContract.showDontTell).map((block) => block.order),
      prohibited: ["unsupported metrics", "decorative dashboards", "generic device frames", "media that repeats adjacent copy", "filler metadata", ...(evidencePolicy === "artifact-only" ? ["invented metrics, logos or customer results"] : [])],
    },
    motifContract: {
      enabled: false,
      id: null,
      selector: null,
      semanticPurpose: null,
      responsiveForm: null,
      removalRule: "No persistent guide, rail, line, or motif exists unless a project brand contract explicitly enables and proves it.",
    },
    principleContract: {
      authorities: ["Top-Tier Digital Design Principles", "Complete Brand Theme Authority Contract", "Blocks — Components in Composition", "Website Composition From Blocks"],
      traceRule: "Every block decision cites principle authority for responsibility, hierarchy, spacing, layout, expression, surface, and motion.",
      rejectionRule: "Reject technically valid output when geometry, spacing, layout strategy, surface ownership, action treatment, or motion is arbitrary or untraceable.",
    },
    motionPlan: {
      profile: experienceProfile,
      defaultExperience: experienceProfile === "showcase" ? null : "entrance-hierarchy",
      substantiveBlockOrders: blocks.filter((block) => block.motionContract.mode === "experience").map((block) => block.order),
      signatureExperienceIds: [...new Set(blocks.filter((block) => block.motionContract.intensity === "signature").map((block) => block.motionContract.experienceId))],
      signatureRule: experienceProfile === "showcase" ? "Use two or three coherent signature mechanisms across the page. Their visible state changes must explain hierarchy, sequence, comparison, or material relationship." : "Select at most one or two semantic signature mechanisms; Three.js, pinning, FLIP, and card effects require a brand or narrative reason.",
      availableReadyExperiences: experiences.filter((entry) => entry.status === "ready").map((entry) => entry.id),
      reducedMotion: "Every experience has a readable final-state equivalent and deterministic teardown.",
    },
    featurePlan: featurePlan ? {
      id: featurePlan.id,
      need: featurePlan.need,
      blockType: featurePlan.blockType,
      theme: featurePlan.theme,
      policy: featurePlan.policy,
      selected: featurePlan.selected,
      required: featurePlan.required,
      implementation: featurePlan.implementation,
      rejected: featurePlan.rejected,
      ownershipRule: "Each selected feature belongs to its named semantic block and must satisfy its mobile, motion-off, fallback, performance, cleanup, and proof contracts.",
    } : null,
    primitiveGrammar: {
      sharedTopology: theme?.authority?.primitiveLaw ?? "Use one coherent topology and origin across the page rather than unrelated effect families.",
      sharedOrigin: "Visual layers align to the page grid, focal content, or a named transition seam; arbitrary origins are prohibited.",
      pageLayerBudget,
      focalLayerBudget,
      secondaryLayerBudget,
      supportingLayerBudget,
      removalRule: "Every layer must name its hierarchy, structure, continuity, or material job; remove it when the page communicates equally well without it.",
      edgeContinuity: "Ambient primitive layers occupy the full semantic owner and dissolve into its field through fade or continuous color. A sharp edge is permitted only around a semantically bounded object.",
    },
    connectionContract: pageConnectionContract(connectionContracts),
    rules: [
      "Pages and blocks import only System* exports from @/desyium.",
      "A component-job gap must be resolved in the registry; it does not authorize page-local control invention.",
      "Primitive operations are composed through code-owned visual recipes and VisualSurface.",
      "Large layouts use 12 columns, intermediate layouts use 8, and mobile recomposes the hierarchy.",
    ],
    blocks: connectedBlocks,
    componentJobs: jobs,
    primitiveRoles,
    recipeSuggestions,
    selectedRecipe: selectedRecipe?.id ?? null,
    selections: {
      components: jobs.filter((job) => job.implementation).map((job) => job.implementation).sort(),
      primitives: [...new Set(selectedRecipe?.requiredPrimitives ?? [])].sort(),
      experiences: [...new Set(blocks.map((block) => block.motionContract.experienceId).filter(Boolean))].sort(),
    },
    gaps,
  }
}

export const validatePageBlueprint = (blueprint, catalogue) => blueprint?.source ? blueprint.errors ?? [] : validateStoredBlueprint(blueprint, catalogue)

const validateStoredBlueprint = (blueprint, { blockTypes, componentJobs, components, primitives = [], recipes = [] }) => {
  const errors = []
  if (!idPattern.test(blueprint?.id ?? "")) errors.push("Page blueprint requires a valid id.")
  if (!blueprint?.purpose) errors.push(`${blueprint?.id ?? "page"}: purpose is required`)
  if (!Array.isArray(blueprint?.blocks) || !blueprint.blocks.length) errors.push(`${blueprint?.id ?? "page"}: ordered blocks are required`)
  for (const field of audienceConsequenceFields) if (incomplete(blueprint?.audienceConsequence?.[field])) errors.push(`${blueprint?.id ?? "page"}: audienceConsequence.${field} is required`)
  if (!experienceProfiles.has(blueprint?.experienceProfile ?? "standard")) errors.push(`${blueprint?.id ?? "page"}: experienceProfile must be standard or showcase`)
  for (const field of ["rule", "firstView", "supportingContent", "mobile"]) if (incomplete(blueprint?.viewSequenceContract?.[field])) errors.push(`${blueprint?.id ?? "page"}: viewSequenceContract.${field} is required`)
  for (const field of ["rule", "demonstrativeBlockOrders", "prohibited"]) if (incomplete(blueprint?.evidenceContract?.[field]) || (field === "prohibited" && Array.isArray(blueprint?.evidenceContract?.[field]) && !blueprint.evidenceContract[field].length)) errors.push(`${blueprint?.id ?? "page"}: evidenceContract.${field} is required`)
  const composition = blueprint?.compositionContract
  for (const [section, fields] of Object.entries({ alignment: ["largeGrid", "intermediateGrid", "mobileGrid", "localLayoutRule", "intentionalOffsets"], rhythm: ["densityProgression", "verticalCadence", "adjacency"], surfaceDistribution: ["rule"], focalHierarchy: ["primary", "progression", "rule"] })) {
    for (const field of fields) if (incomplete(composition?.[section]?.[field]) || (Array.isArray(composition?.[section]?.[field]) && !composition[section][field].length)) errors.push(`${blueprint?.id ?? "page"}: compositionContract.${section}.${field} is required`)
  }
  for (const field of ["sharedTopology", "sharedOrigin", "removalRule", "edgeContinuity"]) if (incomplete(blueprint?.primitiveGrammar?.[field])) errors.push(`${blueprint?.id ?? "page"}: primitiveGrammar.${field} is required`)
  for (const field of ["pageLayerBudget", "focalLayerBudget", "secondaryLayerBudget", "supportingLayerBudget"]) if (!Number.isInteger(blueprint?.primitiveGrammar?.[field]) || blueprint.primitiveGrammar[field] < 0) errors.push(`${blueprint?.id ?? "page"}: primitiveGrammar.${field} must be a non-negative integer`)
  if ((blueprint?.primitiveGrammar?.focalLayerBudget ?? 0) + (blueprint?.primitiveGrammar?.secondaryLayerBudget ?? 0) > (blueprint?.primitiveGrammar?.pageLayerBudget ?? 0)) errors.push(`${blueprint?.id ?? "page"}: focal and secondary budgets cannot exceed pageLayerBudget`)
  const typeIds = new Set(blockTypes.map((entry) => entry.id))
  const jobIds = new Set(componentJobs.map((entry) => entry.id))
  const componentIds = new Set(components.map((entry) => entry.id))
  const primitiveIds = new Set(primitives.map((entry) => entry.id))
  const readyRecipeIds = new Set(recipes.filter((entry) => entry.status === "ready").map((entry) => entry.id))
  for (const [index, block] of (blueprint?.blocks ?? []).entries()) {
    if (block.order !== index + 1) errors.push(`${blueprint.id}: block order must be contiguous from 1`)
    if (!typeIds.has(block.type)) errors.push(`${blueprint.id}: unknown block type ${block.type}`)
    for (const field of ["mode", "message", "viewportIntent", "completionRule", "evidenceMechanism", "contentNecessity"]) if (incomplete(block.viewContract?.[field])) errors.push(`${blueprint.id}: block ${block.type} requires viewContract.${field}`)
    for (const jobId of block.componentJobs ?? []) if (!jobIds.has(jobId)) errors.push(`${blueprint.id}: block ${block.type} uses unknown component job ${jobId}`)
    if (!layoutStrategies.has(block.layoutContract?.strategy)) errors.push(`${blueprint.id}: block ${block.type} requires a valid layout strategy`)
    for (const field of ["internalComposition", "gap", "padding", "containment", "headingFit"]) if (incomplete(block.layoutContract?.[field])) errors.push(`${blueprint.id}: block ${block.type} layoutContract.${field} is required`)
    if (!surfacePlacements.has(block.surfaceContract?.placement)) errors.push(`${blueprint.id}: block ${block.type} requires a valid surface placement`)
    if (incomplete(block.surfaceContract?.semanticOwner) || incomplete(block.surfaceContract?.rule)) errors.push(`${blueprint.id}: block ${block.type} requires semantic surface ownership`)
    if (!surfaceScopes.has(block.surfaceContract?.scope)) errors.push(`${blueprint.id}: block ${block.type} requires a valid surface scope`)
    if (!edgeTreatments.has(block.surfaceContract?.edgeTreatment)) errors.push(`${blueprint.id}: block ${block.type} requires a valid surface edge treatment`)
    if (incomplete(block.surfaceContract?.contentSeparation)) errors.push(`${blueprint.id}: block ${block.type} must separate content padding from primitive scope`)
    if (block.surfaceContract?.placement === "background" && block.surfaceContract?.scope !== "full-owner-field") errors.push(`${blueprint.id}: block ${block.type} background must fill its semantic owner`)
    if (block.surfaceContract?.placement === "background" && !["fade", "continuous"].includes(block.surfaceContract?.edgeTreatment)) errors.push(`${blueprint.id}: block ${block.type} background must fade into or remain continuous with its field`)
    if (block.surfaceContract?.placement === "inset" && (block.surfaceContract?.scope !== "bounded-object" || block.surfaceContract?.edgeTreatment !== "bounded" || incomplete(block.surfaceContract?.boundaryReason))) errors.push(`${blueprint.id}: block ${block.type} inset surface requires a bounded-object scope, bounded edge, and semantic boundary reason`)
    if (block.surfaceContract?.placement === "none" && (block.surfaceContract?.scope !== "none" || block.surfaceContract?.edgeTreatment !== "none")) errors.push(`${blueprint.id}: block ${block.type} without a surface must use none scope and edge treatment`)
    if ((block.componentJobs ?? []).includes("button")) for (const field of ["primaryPreset", "geometry", "states"]) if (incomplete(block.actionContract?.[field])) errors.push(`${blueprint.id}: block ${block.type} actionContract.${field} is required`)
    if (!block.motionContract || !["experience", "still"].includes(block.motionContract.mode)) errors.push(`${blueprint.id}: block ${block.type} requires a motion decision`)
    if (block.motionContract?.mode === "experience" && incomplete(block.motionContract.experienceId)) errors.push(`${blueprint.id}: block ${block.type} requires an experience id`)
    if (block.motionContract?.mode === "still" && incomplete(block.motionContract.justification)) errors.push(`${blueprint.id}: still block ${block.type} requires justification`)
    for (const field of ["responsibility", "hierarchy", "spacing", "layout", "expression", "motion"]) if (incomplete(block.principleTrace?.[field])) errors.push(`${blueprint.id}: block ${block.type} principleTrace.${field} is required`)
    for (const field of ["blockId", "descriptionTrace", "entry", "exit", "intensity", "boundaryBias"]) if (incomplete(block.connectionProfile?.[field])) errors.push(`${blueprint.id}: block ${block.type} connectionProfile.${field} is required`)
    for (const field of ["job", "incomingState", "outgoingState", "primitiveRoles"]) if (incomplete(block.connectionProfile?.descriptionTrace?.[field]) && !Array.isArray(block.connectionProfile?.descriptionTrace?.[field])) errors.push(`${blueprint.id}: block ${block.type} connectionProfile.descriptionTrace.${field} is required`)
    if (block.connectionProfile?.descriptionTrace?.job !== block.job || block.connectionProfile?.descriptionTrace?.incomingState !== block.incomingState || block.connectionProfile?.descriptionTrace?.outgoingState !== block.outgoingState) errors.push(`${blueprint.id}: block ${block.type} connection profile must trace its authored job and audience states`)
  }
  if (blueprint?.motifContract?.enabled) for (const field of ["id", "selector", "semanticPurpose", "responsiveForm", "removalRule"]) if (incomplete(blueprint.motifContract[field])) errors.push(`${blueprint?.id ?? "page"}: enabled motif requires ${field}`)
  if (!blueprint?.principleContract?.traceRule || !blueprint?.principleContract?.rejectionRule) errors.push(`${blueprint?.id ?? "page"}: principleContract is required`)
  if ((blueprint?.experienceProfile !== "showcase" && !blueprint?.motionPlan?.defaultExperience) || !blueprint?.motionPlan?.reducedMotion) errors.push(`${blueprint?.id ?? "page"}: motionPlan is required`)
  if (blueprint?.experienceProfile === "showcase") {
    const substantive = (blueprint.blocks ?? []).filter((block) => !["global-navigation", "footer", "block-transition"].includes(block.type))
    const signature = substantive.filter((block) => block.motionContract?.mode === "experience" && block.motionContract?.experienceId !== "entrance-hierarchy")
    if (signature.length < 2) errors.push(`${blueprint.id}: showcase pages require at least two observable signature experience owners; entrance-hierarchy alone is insufficient`)
    if (!substantive.some((block) => block.viewContract?.showDontTell)) errors.push(`${blueprint.id}: showcase pages require at least one demonstrative evidence view`)
    if (!substantive.every((block) => block.viewContract?.mode === "complete-view")) errors.push(`${blueprint.id}: showcase substantive blocks must compile as complete views`)
    if (!(blueprint.motionPlan?.signatureExperienceIds?.length >= 2)) errors.push(`${blueprint.id}: showcase motionPlan requires at least two signatureExperienceIds`)
    if (!blueprint.selectedRecipe) errors.push(`${blueprint.id}: showcase pages require a ready ambient recipe owner`)
    if (!(blueprint.selections?.primitives?.length > 0)) errors.push(`${blueprint.id}: showcase pages require executable primitive selections`)
  }
  if (blueprint?.featurePlan) {
    for (const field of ["id", "need", "policy", "selected", "required", "implementation", "ownershipRule"]) if (incomplete(blueprint.featurePlan[field]) || (Array.isArray(blueprint.featurePlan[field]) && !blueprint.featurePlan[field].length)) errors.push(`${blueprint?.id ?? "page"}: featurePlan.${field} is required`)
    const selectedIds = new Set(blueprint.featurePlan.selected?.map((item) => item.id))
    if (selectedIds.size !== (blueprint.featurePlan.selected?.length ?? 0)) errors.push(`${blueprint?.id ?? "page"}: featurePlan contains duplicate selected features`)
    const signatureCount = blueprint.featurePlan.selected?.filter((item) => item.intensity === "signature").length ?? 0
    if (signatureCount > (blueprint.featurePlan.policy?.intensityBudget?.signature ?? 0)) errors.push(`${blueprint?.id ?? "page"}: featurePlan exceeds signature budget`)
  }
  const connections = blueprint?.connectionContract?.contracts
  if (!Array.isArray(connections)) errors.push(`${blueprint?.id ?? "page"}: connectionContract.contracts are required`)
  if (incomplete(blueprint?.connectionContract?.dedicatedBlockRule) || incomplete(blueprint?.connectionContract?.gradientRule)) errors.push(`${blueprint?.id ?? "page"}: connection ownership and gradient rules are required`)
  const logicalAdjacencyCount = Math.max(0, (blueprint?.blocks?.length ?? 0) - 1 - (blueprint?.blocks ?? []).filter((block) => block.type === "block-transition").length)
  if ((connections?.length ?? 0) !== logicalAdjacencyCount) errors.push(`${blueprint?.id ?? "page"}: every logical block adjacency requires exactly one connection contract`)
  const contractsById = new Map()
  for (const contract of connections ?? []) {
    if (!idPattern.test(contract?.id ?? "")) errors.push(`${blueprint?.id ?? "page"}: connection requires a stable id`)
    if (contractsById.has(contract.id)) errors.push(`${blueprint?.id ?? "page"}: duplicate connection id ${contract.id}`)
    contractsById.set(contract.id, contract)
    for (const field of ["fromBlock", "toBlock", "treatment", "outgoingEdge", "incomingEdge", "sharedField", "relationship", "continuityRule", "mobileForm", "reducedMotionForm"]) if (incomplete(contract?.[field])) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} requires ${field}`)
    for (const field of ["semanticOwner", "responsibility"]) if (incomplete(contract?.outgoingEdge?.[field])) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} outgoingEdge.${field} is required`)
    for (const field of ["semanticOwner", "responsibility"]) if (incomplete(contract?.incomingEdge?.[field])) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} incomingEdge.${field} is required`)
    for (const field of ["kind", "rule"]) if (incomplete(contract?.sharedField?.[field])) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} sharedField.${field} is required`)
    if (!connectionModes.has(contract?.mode)) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} has invalid mode`)
    if (!connectionOwners.has(contract?.owner)) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} has invalid owner`)
    const executableValidation = validateConnectionContract(contract)
    for (const error of executableValidation.errors) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} ${error}`)
    const relationshipValidation = validatePairConnectionBrief(contract.relationship)
    for (const error of relationshipValidation.errors) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} ${error}`)
    const fromBlock = blueprint?.blocks?.find((block) => block.order === contract.fromBlockOrder)
    const toBlock = blueprint?.blocks?.find((block) => block.order === contract.toBlockOrder)
    if (!fromBlock || !toBlock || fromBlock.type !== contract.fromBlock || toBlock.type !== contract.toBlock) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} does not match its named blocks`)
    if (fromBlock && toBlock && (contract.relationship?.sourceTrace?.fromJob !== fromBlock.job || contract.relationship?.sourceTrace?.fromOutgoingState !== fromBlock.outgoingState || contract.relationship?.sourceTrace?.toJob !== toBlock.job || contract.relationship?.sourceTrace?.toIncomingState !== toBlock.incomingState)) errors.push(`${blueprint?.id ?? "page"}: connection ${contract?.id ?? "unknown"} must trace both adjacent block descriptions`)
    if (contract.mode === "dedicated-block") {
      const dedicated = blueprint?.blocks?.find((block) => block.order === contract.dedicatedBlockOrder)
      if (dedicated?.type !== "block-transition" || contract.owner !== "dedicated-block") errors.push(`${blueprint?.id ?? "page"}: dedicated connection ${contract.id} requires its named block-transition owner`)
    } else if (contract.dedicatedBlockOrder !== null || contract.owner === "dedicated-block") errors.push(`${blueprint?.id ?? "page"}: edge-owned connection ${contract.id} cannot claim a dedicated block`)
  }
  for (const [index, block] of (blueprint?.blocks ?? []).entries()) {
    for (const [edgeName, edge] of Object.entries(block.edgeContract ?? {})) {
      if (!edge?.role || !edge?.treatment || !edge?.responsibility) errors.push(`${blueprint.id}: block ${block.type} ${edgeName} edge contract is incomplete`)
      if (edge.connectionId && (!edge.connectionIntent || !edge.fieldFamily || !edge.energyDirection || !edge.sourceOwner)) errors.push(`${blueprint.id}: block ${block.type} ${edgeName} edge must expose its resolved connection intent`)
      if (edge.connectionId && !contractsById.has(edge.connectionId)) errors.push(`${blueprint.id}: block ${block.type} ${edgeName} edge references unknown connection ${edge.connectionId}`)
    }
    if (!block.edgeContract?.start || !block.edgeContract?.end) errors.push(`${blueprint.id}: block ${block.type} requires start and end edge contracts`)
    if (index > 0 && block.type !== "block-transition" && !block.edgeContract?.start?.connectionId) errors.push(`${blueprint.id}: block ${block.type} incoming edge must own or share its adjacency`)
    if (index < blueprint.blocks.length - 1 && block.type !== "block-transition" && !block.edgeContract?.end?.connectionId) errors.push(`${blueprint.id}: block ${block.type} outgoing edge must own or share its adjacency`)
  }
  for (const componentId of blueprint?.selections?.components ?? []) if (!componentIds.has(componentId)) errors.push(`${blueprint.id}: unknown selected component ${componentId}`)
  for (const primitiveId of blueprint?.selections?.primitives ?? []) if (!primitiveIds.has(primitiveId)) errors.push(`${blueprint.id}: unknown selected primitive ${primitiveId}`)
  if (blueprint?.selectedRecipe && !readyRecipeIds.has(blueprint.selectedRecipe)) errors.push(`${blueprint.id}: selected recipe ${blueprint.selectedRecipe} is missing or not ready`)
  return errors
}

// ---------------------------------------------------------------------------
// One record of a page
// ---------------------------------------------------------------------------
// the owner, 2026-12-19: "make sure you aren't building ontop of already working
// systems". Two records of a page stood side by side: .desyium/pages/<id>.json
// from `page plan`, and the published plan that `page make` builds from. The
// readiness chain, the context packet, the design review and the doctor read
// only the first, so a page made from the plan did not exist for them. The
// published plan is the record. A stored blueprint is read only for a page the
// plan does not hold, and cannot be written for one it does.
export const loadPlannedPages = async (projectRoot) => {
  const { loadPublishedProductMap } = await import("./page-responsibility.mjs"), loaded = loadPublishedProductMap(projectRoot)
  if (!loaded) return []
  const { map, revision } = loaded, website = map.system?.website ?? null
  const [{ pageRecordFromPlan }, { appPageIds, pageRecordFromMap }] = await Promise.all([import("./site-build.mjs"), import("./app-page-build.mjs")])
  const brandPath = resolveInside(projectRoot, ".desyium/brand.json"), brand = await exists(brandPath) ? { evidencePolicy: (await readJson(brandPath))?.truth?.evidencePolicy } : null
  const web = (website?.pages ?? []).map((page) => pageRecordFromPlan(website, page.id, { revision, brand }))
  const app = (map.system?.pages?.length ? appPageIds(map) : []).map((id) => pageRecordFromMap(map, id, { revision })).filter((row) => !web.some((page) => page.id === row.id))
  return [...web, ...app].map((blueprint) => ({ name: `${blueprint.id}.json`, blueprint }))
}

const storedPages = async (projectRoot) => {
  const directory = resolveInside(projectRoot, ".desyium/pages")
  if (!await exists(directory)) return []
  const files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort()
  return Promise.all(files.map(async (name) => ({ name, blueprint: normalizePageBlueprint(await readJson(resolveInside(directory, name))) })))
}

export const savePageBlueprint = async (projectRoot, blueprint) => {
  if ((await loadPlannedPages(projectRoot)).some((row) => row.blueprint.id === blueprint.id)) throw new Error(`The plan already holds page ${blueprint.id}, and a page has one record. Change it there (desyium product blueprint fill), then run desyium page make ${blueprint.id}.`)
  return writeJson(pageBlueprintPath(projectRoot, blueprint.id), blueprint)
}

export const loadPageBlueprint = async (projectRoot, id) => {
  const planned = (await loadPlannedPages(projectRoot)).find((row) => row.blueprint.id === id)
  if (planned) return planned.blueprint
  const path = pageBlueprintPath(projectRoot, id)
  if (!await exists(path)) throw new Error(`Unknown page blueprint: ${id}. Run desyium page plan ${id} ...`)
  return normalizePageBlueprint(await readJson(path))
}

export const loadPageBlueprints = async (projectRoot) => {
  const planned = await loadPlannedPages(projectRoot), held = new Set(planned.map((row) => row.blueprint.id))
  return [...planned, ...(await storedPages(projectRoot)).filter((row) => !held.has(row.blueprint.id))]
}
export const loadStoredPages = storedPages

// endregion PAGE BLUEPRINT PLANNING
