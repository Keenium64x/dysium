import { readdir, readFile } from "node:fs/promises"
import { extname, relative, resolve } from "node:path"
import { canonicalDigest, projectTokenDigest } from "./generate.mjs"
import { exists, readJson } from "./io.mjs"
import { findViteConfig, hasFrappeUiViteIntegration, shadcnRuntimePackages } from "./install.mjs"
import { loadPrinciples, validatePrincipleDecision } from "./principles.mjs"
import { loadMoodboard, validateMoodboard } from "./moodboard.mjs"
import { blockConnectionTreatments } from "../assets/runtime/block-connection-runtime.js"
import { canonicalTokensCss, derivedRoles, overlaySchemeViolations, resolveDesignTokens } from "./targets/design-tokens.mjs"

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const publicPattern = /^System[A-Z][A-Za-z0-9]*$/
const componentAdapterModes = new Set(["system-wrapper", "passthrough"])
const primitiveStatuses = new Set(["ready", "candidate", "planned"])
const layoutStatuses = new Set(["ready", "candidate", "planned"])
const layoutColumnModes = new Set(["12", "8", "4", "1", "fluid", "intrinsic"])
const requiredLayoutColumnDefaults = ["12", "8", "4", "1"]
const layoutStrategies = new Set(["grid", "flex", "stack", "overlay", "flow"])
const formLayoutStatuses = new Set(["ready", "candidate", "planned"])
const pageSetStatuses = new Set(["ready", "candidate", "planned"])
const connectionStatuses = new Set(["ready", "candidate", "planned"])
// Kept in step with boundaryKinds in assets/runtime/block-connection-runtime.js.
// The runtime accepted "cut" and this list did not, so a field change at a
// declared boundary -- dark to light, light to dark -- was implemented in the
// runtime and impossible to register as a profile.
const connectionBoundaries = new Set(["flush", "hairline", "reveal", "cut", "path", "overlap", "fold", "bridge"])
const connectionLayerKinds = new Set(["material", "gradient", "illumination", "pattern", "line", "mask", "primitive", "renderer-state"])
const connectionRendererKinds = new Set(["css", "svg", "canvas", "webgl", "three", "external"])
const parameterTypes = new Set(["number", "boolean", "color", "string", "select"])
const requiredThemeLifecycleProof = ["references", "brandMeaning", "crossProjectUse", "responsive", "freshConsumer"]
const tokenSourceExtensions = new Set([".css", ".scss", ".sass", ".vue"])
const ignoredTokenPathParts = new Set(["node_modules", "dist", "build", "coverage", ".git", ".desyium"])
const reusableValuePattern = /#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|rem|em|vh|vw|dvh|dvw|ms|s)\b|box-shadow\s*:|transition(?:-[a-z-]+)?\s*:/g

const structuralViewportLine = (line) => /min-height\s*:\s*100(?:d|s|l)?vh\b/.test(line)
const mediaQueryLine = (line) => /^\s*@(?:media|container)\b/.test(line)


/* `transition-property` names which properties animate. It carries no duration,
 * no colour and no length, so there is nothing in it to tokenise, but it does
 * contain the substring "transition:" once a colon follows the property name. */
const propertyNamePattern = /transition-property\s*:[^;}]*/g
const propertyNameListLine = (line) => {
  propertyNamePattern.lastIndex = 0
  if (!propertyNamePattern.test(line)) return false
  propertyNamePattern.lastIndex = 0
  return !reusableValuePattern.test(line.replace(propertyNamePattern, ""))
}

/* Switching an effect off is not a hard-coded value. `box-shadow: none` and
 * `transition: none` are the only way to remove an inherited effect, and a
 * token for "none" would be indirection with nothing behind it. The whole line
 * must be nothing but effects being switched off, so a rule that also sets a
 * literal length is still reported for that length. */
const effectOffPattern = /(?:transition|box-shadow|animation)[a-z-]*\s*:\s*none\s*(?:!important)?\s*/g
const effectOffLine = (line) => {
  effectOffPattern.lastIndex = 0
  if (!effectOffPattern.test(line)) return false
  effectOffPattern.lastIndex = 0
  const remainder = line.replace(effectOffPattern, "")
  return !reusableValuePattern.test(remainder)
}

/* Prose that happens to mention a measurement is not styling. A comment
 * explaining why a heading rendered at 16px is exactly the note a later reader
 * needs, and flagging it teaches authors to delete their own reasoning. */
const commentOnlyLine = (line) => /^\s*(?:\/\*|\*|\/\/)/.test(line)

/* An HTML entity is text, not styling. `&#039;` reads as a hex colour to a
 * pattern looking for one, so a legal line of copy was reported as a
 * hard-coded value. */
const htmlEntityOnlyLine = (line) => /&#\d+;|&[a-z]+;/i.test(line) && !/\b\d+(px|rem|em)\b/.test(line.replace(/&#?\w+;/g, ""))


const lineHasReusableValue = (line) => reusableValuePattern.test(line)
  && !line.includes("var(")
  && !line.includes("--")
  && !structuralViewportLine(line)
  && !mediaQueryLine(line)
  && !propertyNameListLine(line)
  && !htmlEntityOnlyLine(line)
  && !effectOffLine(line)
  && !commentOnlyLine(line)


const isTokenScanFile = (file) => tokenSourceExtensions.has(extname(file))

const shouldSkipTokenPath = (relativePath, config) => {
  const normalized = relativePath.split("\\").join("/")
  const parts = normalized.split("/")
  if (parts.some((part) => ignoredTokenPathParts.has(part))) return true
  if (normalized.startsWith(`${config.paths.source}/components/ui/`)) return true
  if (normalized.startsWith(`${config.paths.system}/`)) return true
  if (normalized.startsWith(`${config.paths.styles}/`)) return true
  if (normalized.startsWith(`${config.paths.source}/dysium-app/`)) return true
  if (normalized.includes(".generated.")) return true
  return false
}

const collectSourceFiles = async (root, { projectRoot, config }) => {
  const entries = await readdir(root, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const path = resolve(root, entry.name)
    const relativePath = relative(projectRoot, path).split("\\").join("/")
    if (shouldSkipTokenPath(relativePath, config)) continue
    if (entry.isDirectory()) files.push(...await collectSourceFiles(path, { projectRoot, config }))
    else if (entry.isFile() && isTokenScanFile(path)) files.push(path)
  }
  return files
}

/* Script is the one region of a single-file component that cannot hold styling.
 * It can legitimately contain a string like "&#039;", which matches as a hex
 * colour, or a duration inside a computed label. Template is still scanned,
 * because a utility class carries real styling: `min-w-[43rem]` is as much a
 * hard-coded length as a declaration in a stylesheet, and is the more likely
 * place for one to be smuggled in. A plain .css file is styling end to end. */
const stylingLineFilter = (file, lines) => {
  if (extname(file) !== ".vue") return () => true
  const scriptLines = new Set()
  let open = false
  lines.forEach((line, index) => {
    if (/<script[\s>]/.test(line)) { open = true; return }
    if (/<\/script>/.test(line)) { open = false; return }
    if (open) scriptLines.add(index)
  })
  return (index) => !scriptLines.has(index)
}

export const inspectTokenContract = async ({ projectRoot, config }) => {
  const sourceRoot = resolve(projectRoot, config.paths.source)
  if (!await exists(sourceRoot)) return []
  const files = await collectSourceFiles(sourceRoot, { projectRoot, config })
  const violations = []
  for (const file of files) {
    const relativePath = relative(projectRoot, file).split("\\").join("/")
    if (shouldSkipTokenPath(relativePath, config)) continue
    const content = await readFile(file, "utf8")
    if (content.startsWith("// @generated by desyium") || content.startsWith("/* @generated by desyium") || content.startsWith("<!-- @generated by desyium")) continue
    const lines = content.split(/\r?\n/)
    // A comment is prose, not a hard-coded value. Scanning line by line flagged
    // sentences that merely mention px or rem, which is how a theme station came
    // to close against a failing doctor with a long, accurate override. A checker
    // that cries wolf teaches the override habit, and then a real violation
    // passes behind the same reason. The styling filter is a separate concern:
    // it excludes a .vue file's <script> block, where a number is logic.
    let inBlockComment = false
    // An HTML comment spans lines too. Tracking only /* */ meant the opening
    // <!-- line was skipped and every line of its body was read as code, so a
    // sentence explaining why a 16px provider rail was removed was reported as
    // a hard-coded 16px. That is the cry-wolf failure this filter exists to
    // prevent, reappearing in the one comment syntax it did not follow.
    let inHtmlComment = false
    const styling = stylingLineFilter(file, lines)

    lines.forEach((line, index) => {
      if (!styling(index)) return
      reusableValuePattern.lastIndex = 0
      if (inBlockComment) {
        if (line.includes("*/")) inBlockComment = false
        return
      }
      if (inHtmlComment) {
        if (line.includes("-->")) inHtmlComment = false
        return
      }
      if (/^\s*(\/\/|\*|<!--)/.test(line)) {
        // A single-line <!-- ... --> closes itself; an unclosed one opens a run.
        if (/<!--/.test(line) && !/-->/.test(line)) inHtmlComment = true
        return
      }
      if (/\/\*/.test(line) && !/\*\//.test(line)) {
        inBlockComment = true
        return
      }
      const code = line.replace(/\/\*[^*]*\*\//g, "").replace(/\/\/.*$/, "")
      if (lineHasReusableValue(code)) violations.push(`${relativePath}:${index + 1}`)
    })
  }
  return violations
}

// A component whose `source` points straight at the vendor has nowhere to fix
// anything. There is no file to adjust when the vendor's styling resists the
// theme, no file to add the prop a block needs, and no file to hold the one
// behaviour correction the project turns out to require — so the same component
// gets reinvented locally each time instead of being corrected once.
//
// A `bundledSource` is that file. It is the pattern the project-provider
// components already use: a System*.vue that imports the vendor, re-expresses
// it in theme tokens, and owns the props the rest of the system passes. The
// rule asks for it wherever a component is a form control or operational data,
// because those are the ones a project actually has to bend: a presentational
// vendor component can usually be used as it ships.
const LAYERED_CATEGORIES = new Set(["Forms", "Operational data", "Date and time"])

export const validateComponentLayering = (catalogue) => {
  const errors = []
  for (const component of catalogue.components ?? []) {
    if (component.provider === "project" || component.provider === "specialist") continue
    if (!LAYERED_CATEGORIES.has(component.category)) continue
    if (component.bundledSource || component.projectSource) continue
    // A component exporting a set of parts — select, table, command — is a
    // composition kit rather than one control. Wrapping the set in a single
    // file would remove the composition the parts exist for, so the layer
    // belongs on whatever composes them, not here.
    if ((component.exports ?? []).length > 1) continue
    errors.push(`${component.id}: a ${component.category} component from ${component.provider} imports the vendor directly, so there is nowhere to re-express it in theme tokens, nowhere to add a prop a block needs, and nowhere to correct its behaviour. Give it a bundledSource holding a System*.vue that wraps the vendor.`)
  }
  return errors
}

export const validateComponents = (catalogue) => {
  const errors = []
  const ids = new Set()
  const publicExports = new Set()
  const providers = new Set(catalogue.providers.map((provider) => provider.id))
  catalogue.components.forEach((component) => {
    if (!idPattern.test(component.id ?? "")) errors.push(`Invalid component id: ${component.id}`)
    if (ids.has(component.id)) errors.push(`Duplicate component id: ${component.id}`)
    ids.add(component.id)
    if (!providers.has(component.provider)) errors.push(`${component.id}: unknown provider ${component.provider}`)
    if (!component.job) errors.push(`${component.id}: job is required`)
    if (!component.source) errors.push(`${component.id}: source is required`)
    if (!component.install?.type) errors.push(`${component.id}: install strategy is required`)
    if (!Array.isArray(component.states) || !component.states.length) errors.push(`${component.id}: states are required`)
    if (!Array.isArray(component.exports) || !component.exports.length) errors.push(`${component.id}: exports are required`)
    const designSchemaId = catalogue.designSchemaByCategory?.[component.category]
    if (!designSchemaId || !catalogue.designSchemas?.[designSchemaId]) errors.push(`${component.id}: category ${component.category} requires a design schema`)
    for (const key of ["treatments", "microEffects"]) {
      if (component[key] && (!Array.isArray(component[key]) || !component[key].length)) errors.push(`${component.id}: ${key} must be a non-empty array when declared`)
      const ids = new Set()
      for (const item of component[key] ?? []) {
        if (!idPattern.test(item.id ?? "")) errors.push(`${component.id}: invalid ${key} id ${item.id}`)
        if (ids.has(item.id)) errors.push(`${component.id}: duplicate ${key} id ${item.id}`)
        ids.add(item.id)
      }
    }
    component.exports?.forEach((entry) => {
      if (!publicPattern.test(entry.public ?? "")) errors.push(`${component.id}: invalid public export ${entry.public}`)
      if (publicExports.has(entry.public)) errors.push(`Duplicate public export: ${entry.public}`)
      publicExports.add(entry.public)
      if (!entry.source) errors.push(`${component.id}: provider source export is required`)
      if (entry.adapter && !componentAdapterModes.has(entry.adapter)) errors.push(`${component.id}: unknown adapter ${entry.adapter}`)
    })
  })
  return errors
}

export const validateComponentJobs = (catalogue) => {
  const errors = []
  const ids = new Set()
  for (const job of catalogue.jobs ?? []) {
    if (!idPattern.test(job.id ?? "")) errors.push(`Invalid component job id: ${job.id}`)
    if (ids.has(job.id)) errors.push(`Duplicate component job id: ${job.id}`)
    ids.add(job.id)
    if (!job.job) errors.push(`${job.id}: job is required`)
    if (!job.category) errors.push(`${job.id}: category is required`)
    if (!job.owner) errors.push(`${job.id}: owner is required`)
    if (!Array.isArray(job.states) || !job.states.length) errors.push(`${job.id}: states are required`)
    if (!job.accessibility) errors.push(`${job.id}: accessibility expectations are required`)
    if (!job.selectionRule) errors.push(`${job.id}: selection rule is required`)
    if (!Array.isArray(catalogue.ownerEvidence?.[job.owner]) || !catalogue.ownerEvidence[job.owner].length) errors.push(`${job.id}: owner ${job.owner} requires evidence`)
    for (const sourceId of catalogue.ownerEvidence?.[job.owner] ?? []) if (!catalogue.evidence?.[sourceId]) errors.push(`${job.id}: unknown owner evidence ${sourceId}`)
    if (job.implementation && !catalogue.components?.some((component) => component.id === job.implementation)) errors.push(`${job.id}: unknown executable implementation ${job.implementation}`)
  }
  const treatmentIds = new Set((catalogue.treatmentVocabulary ?? []).map((item) => item.id))
  const effectIds = new Set((catalogue.microEffectVocabulary ?? []).map((item) => item.id))
  for (const component of catalogue.components ?? []) {
    for (const item of component.treatments ?? []) if (!treatmentIds.has(item.id)) errors.push(`${component.id}: unknown treatment ${item.id}`)
    for (const item of component.microEffects ?? []) if (!effectIds.has(item.id)) errors.push(`${component.id}: unknown micro-effect ${item.id}`)
  }
  return errors
}

export const validatePrimitives = (catalogue) => {
  const errors = []
  const ids = new Set()
  const renderers = new Map(catalogue.renderers.map((renderer) => [renderer.id, renderer]))
  catalogue.primitives.forEach((primitive) => {
    if (!idPattern.test(primitive.id ?? "")) errors.push(`Invalid primitive id: ${primitive.id}`)
    if (ids.has(primitive.id)) errors.push(`Duplicate primitive id: ${primitive.id}`)
    ids.add(primitive.id)
    if (!primitiveStatuses.has(primitive.status)) errors.push(`${primitive.id}: status must be ready, candidate, or planned`)
    if (!primitive.purpose) errors.push(`${primitive.id}: purpose is required`)
    if (!primitive.role) errors.push(`${primitive.id}: role is required`)
    if (!primitive.topology) errors.push(`${primitive.id}: topology is required`)
    if (!renderers.has(primitive.renderer)) errors.push(`${primitive.id}: unknown renderer ${primitive.renderer}`)
    if (primitive.status === "ready" && renderers.get(primitive.renderer)?.status === "planned" && !primitive.implementation) errors.push(`${primitive.id}: renderer ${primitive.renderer} is not installable yet and no custom implementation is registered`)
    if (!primitive.operation) errors.push(`${primitive.id}: operation is required`)
    if (!primitive.defaults || typeof primitive.defaults !== "object") errors.push(`${primitive.id}: defaults are required`)
    const builtInOperation = catalogue.operations?.[primitive.renderer]?.includes(primitive.operation)
    if (primitive.status === "ready" && !builtInOperation && !primitive.implementation) errors.push(`${primitive.id}: ready renderer ${primitive.renderer} does not implement operation ${primitive.operation} and no custom implementation is registered`)
    if (!primitive.parameters || typeof primitive.parameters !== "object") errors.push(`${primitive.id}: parameters are required`)
    Object.keys(primitive.defaults ?? {}).forEach((key) => {
      if (!Object.hasOwn(primitive.parameters ?? {}, key)) errors.push(`${primitive.id}: default ${key} is not exposed in parameters`)
    })
    for (const [key, parameter] of Object.entries(primitive.parameters ?? {})) {
      if (!parameterTypes.has(parameter.type)) errors.push(`${primitive.id}: parameter ${key} has unknown type ${parameter.type}`)
      if (parameter.type === "select" && (!Array.isArray(parameter.options) || !parameter.options.length)) errors.push(`${primitive.id}: select parameter ${key} requires options`)
      if (parameter.type === "number" && Number.isFinite(parameter.min) && Number.isFinite(parameter.max) && parameter.min > parameter.max) errors.push(`${primitive.id}: parameter ${key} min exceeds max`)
      if (Object.hasOwn(primitive.defaults ?? {}, key)) errors.push(...validatePrimitiveValue(primitive, key, primitive.defaults[key]))
    }
    for (const key of ["fallback", "performance", "responsiveBehaviour", "reducedMotionBehaviour"]) {
      if (!primitive[key]) errors.push(`${primitive.id}: ${key} is required`)
    }
    if (!Array.isArray(primitive.failureModes) || !primitive.failureModes.length) errors.push(`${primitive.id}: failureModes are required`)
    if (!Array.isArray(primitive.sourceIds) || !primitive.sourceIds.length) errors.push(`${primitive.id}: sourceIds are required`)
    for (const sourceId of primitive.sourceIds ?? []) if (!catalogue.evidence?.[sourceId]) errors.push(`${primitive.id}: unknown sourceId ${sourceId}`)
  })
  return errors
}

export const validatePrimitiveValue = (primitive, key, value) => {
  const parameter = primitive.parameters?.[key]
  if (!parameter) return [`${primitive.id}: unexposed parameter ${key}`]
  const prefix = `${primitive.id}: parameter ${key}`
  if (parameter.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) return [`${prefix} must be a finite number`]
    if (Number.isFinite(parameter.min) && value < parameter.min) return [`${prefix} must be at least ${parameter.min}`]
    if (Number.isFinite(parameter.max) && value > parameter.max) return [`${prefix} must be at most ${parameter.max}`]
  }
  if (parameter.type === "boolean" && typeof value !== "boolean") return [`${prefix} must be boolean`]
  if (["color", "string"].includes(parameter.type) && typeof value !== "string") return [`${prefix} must be a string`]
  if (parameter.type === "select" && !parameter.options?.includes(value)) return [`${prefix} must be one of ${parameter.options?.join(", ")}`]
  return []
}

export const validateRecipes = (catalogue, primitivesCatalogue) => {
  const errors = []
  const ids = new Set()
  const primitives = new Map(primitivesCatalogue.primitives.map((primitive) => [primitive.id, primitive]))
  for (const entry of catalogue.recipes ?? []) {
    if (!idPattern.test(entry.id ?? "")) errors.push(`Invalid recipe id: ${entry.id}`)
    if (ids.has(entry.id)) errors.push(`Duplicate recipe id: ${entry.id}`)
    ids.add(entry.id)
    if (!["ready", "candidate"].includes(entry.status)) errors.push(`${entry.id}: status must be ready or candidate`)
    for (const key of ["purpose", "category", "useWhen", "avoidWhen"]) if (!entry[key]) errors.push(`${entry.id}: ${key} is required`)
    if (!Number.isInteger(entry.layerBudget) || entry.layerBudget < 1 || entry.layerBudget > 5) errors.push(`${entry.id}: layerBudget must be an integer from 1 to 5`)
    if (!Array.isArray(entry.requiredPrimitives) || !entry.requiredPrimitives.length) errors.push(`${entry.id}: requiredPrimitives are required`)
    for (const primitiveId of entry.requiredPrimitives ?? []) {
      const primitive = primitives.get(primitiveId)
      if (!primitive) errors.push(`${entry.id}: unknown primitive ${primitiveId}`)
      else if (entry.status === "ready" && primitive.status !== "ready") errors.push(`${entry.id}: ready recipe depends on ${primitiveId} (${primitive.status})`)
    }
    if (!entry.recipe?.concept || !entry.recipe?.topology || !Array.isArray(entry.recipe?.layers)) errors.push(`${entry.id}: recipe concept, topology, and layers are required`)
    if (!["background", "inset", "foreground"].includes(entry.recipe?.placement)) errors.push(`${entry.id}: recipe placement is required`)
    if (!["full-owner-field", "bounded-object"].includes(entry.recipe?.scope)) errors.push(`${entry.id}: recipe scope is required`)
    if (!["fade", "continuous", "bounded"].includes(entry.recipe?.edgeTreatment)) errors.push(`${entry.id}: recipe edgeTreatment is required`)
    if (entry.recipe?.placement === "background" && (entry.recipe?.scope !== "full-owner-field" || !["fade", "continuous"].includes(entry.recipe?.edgeTreatment))) errors.push(`${entry.id}: background recipes must fill and blend through their semantic owner`)
    if (entry.recipe?.placement === "inset" && (entry.recipe?.scope !== "bounded-object" || entry.recipe?.edgeTreatment !== "bounded" || !entry.recipe?.boundaryReason?.trim?.())) errors.push(`${entry.id}: inset recipes require bounded-object scope, bounded edge treatment, and a semantic boundary reason`)
    if ((entry.recipe?.layers?.length ?? 0) > entry.layerBudget) errors.push(`${entry.id}: recipe exceeds its layerBudget`)
    const layerIds = entry.recipe?.layers?.map((layer) => typeof layer === "string" ? layer : Array.isArray(layer) ? layer[0] : layer.id) ?? []
    for (const layerId of layerIds) if (!entry.requiredPrimitives?.includes(layerId)) errors.push(`${entry.id}: layer ${layerId} is not declared in requiredPrimitives`)
    if (!entry.recipe?.responsive?.intermediate || !entry.recipe?.responsive?.mobile) errors.push(`${entry.id}: intermediate and mobile responsive forms are required`)
    if (!entry.recipe?.motion?.reduced || typeof entry.recipe.motion.reduced !== "object") errors.push(`${entry.id}: reduced-motion form is required`)
    if (!Array.isArray(entry.sourceIds) || !entry.sourceIds.length) errors.push(`${entry.id}: sourceIds are required`)
    for (const sourceId of entry.sourceIds ?? []) if (!catalogue.evidence?.[sourceId]) errors.push(`${entry.id}: unknown sourceId ${sourceId}`)
  }
  return errors
}

export const validateLayouts = (catalogue) => {
  const errors = []
  const ids = new Set()
  let hasResponsiveColumnDefaults = false
  for (const layout of catalogue.layouts ?? []) {
    if (!idPattern.test(layout.id ?? "")) errors.push(`Invalid layout id: ${layout.id}`)
    if (ids.has(layout.id)) errors.push(`Duplicate layout id: ${layout.id}`)
    ids.add(layout.id)
    if (!layoutStatuses.has(layout.status)) errors.push(`${layout.id}: status must be ready, candidate, or planned`)
    for (const key of ["name", "purpose", "category", "useWhen", "avoidWhen"]) if (!layout[key]) errors.push(`${layout.id}: ${key} is required`)
    if (!layout.composition?.strategy || !layoutStrategies.has(layout.composition.strategy)) errors.push(`${layout.id}: composition.strategy must be grid, flex, stack, overlay, or flow`)
    if (!Array.isArray(layout.composition?.columns) || !layout.composition.columns.length) errors.push(`${layout.id}: composition.columns is required`)
    const modes = (layout.composition?.columns ?? []).map((columns) => `${columns}`)
    if (requiredLayoutColumnDefaults.every((mode, index) => modes[index] === mode)) hasResponsiveColumnDefaults = true
    for (const columns of layout.composition?.columns ?? []) {
      if (!layoutColumnModes.has(`${columns}`)) errors.push(`${layout.id}: unsupported column mode ${columns}`)
    }
    if (!Array.isArray(layout.areas) || !layout.areas.length) errors.push(`${layout.id}: areas are required`)
    for (const area of layout.areas ?? []) {
      if (!idPattern.test(area.id ?? "")) errors.push(`${layout.id}: invalid area id ${area.id}`)
      if (!area.job) errors.push(`${layout.id}: area ${area.id} job is required`)
    }
    if (!layout.responsive?.rule) errors.push(`${layout.id}: responsive.rule is required`)
    if (!layout.tokens?.grid) errors.push(`${layout.id}: tokens.grid is required`)
    if (!layout.tokens?.gap) errors.push(`${layout.id}: tokens.gap is required`)
    // A layout's tokens must be tokens. bulk-operations-shell carried 15rem,
    // 4.75rem, 430px, 2.75rem and 3rem as raw values, inside the one registry
    // whose job is to stop values being hand-written, so the app shell every
    // system uses was the least consistent thing in the project.
    for (const [role, value] of Object.entries(layout.tokens ?? {})) {
      if (!`${value}`.startsWith("--")) errors.push(`${layout.id}: tokens.${role} is the raw value ${value}. Name a token in the canonical token file instead, so one place owns it.`)
    }
    if (!Array.isArray(layout.validation) || !layout.validation.length) errors.push(`${layout.id}: validation prompts are required`)
  }
  if (!hasResponsiveColumnDefaults) errors.push("layout registry must include a 12, 8, 4, 1 responsive column default without forcing every layout to use columns.")
  return errors
}

export const validateFormLayouts = (catalogue) => {
  const errors = []
  const ids = new Set()
  for (const layout of catalogue.layouts ?? []) {
    if (!idPattern.test(layout.id ?? "")) errors.push(`Invalid form layout id: ${layout.id}`)
    if (ids.has(layout.id)) errors.push(`Duplicate form layout id: ${layout.id}`)
    ids.add(layout.id)
    if (!formLayoutStatuses.has(layout.status)) errors.push(`${layout.id}: status must be ready, candidate, or planned`)
    for (const key of ["name", "purpose", "category", "useWhen", "avoidWhen"]) if (!layout[key]) errors.push(`${layout.id}: ${key} is required`)
    if (!Array.isArray(layout.fieldOrder) || !layout.fieldOrder.length) errors.push(`${layout.id}: fieldOrder is required`)
    if (!Array.isArray(layout.actions) || !layout.actions.length) errors.push(`${layout.id}: actions are required`)
    for (const action of layout.actions ?? []) {
      if (!idPattern.test(action.id ?? "")) errors.push(`${layout.id}: invalid action id ${action.id}`)
      if (!action.job) errors.push(`${layout.id}: action ${action.id} job is required`)
    }
    if (typeof layout.visibility?.allFormsAdmin !== "boolean") errors.push(`${layout.id}: visibility.allFormsAdmin must be boolean`)
    if (!layout.visibility?.rule) errors.push(`${layout.id}: visibility.rule is required`)
    if (!layout.responsive?.rule) errors.push(`${layout.id}: responsive.rule is required`)
  }
  return errors
}

export const validatePageSets = (catalogue, blockCatalogue) => {
  const errors = []
  const ids = new Set()
  const blockTypes = new Set((blockCatalogue?.types ?? []).map((type) => type.id))
  for (const set of catalogue.pageSets ?? []) {
    if (!idPattern.test(set.id ?? "")) errors.push(`Invalid page set id: ${set.id}`)
    if (ids.has(set.id)) errors.push(`Duplicate page set id: ${set.id}`)
    ids.add(set.id)
    if (!pageSetStatuses.has(set.status)) errors.push(`${set.id}: status must be ready, candidate, or planned`)
    for (const key of ["name", "productType", "purpose", "useWhen", "avoidWhen"]) if (!set[key]) errors.push(`${set.id}: ${key} is required`)
    if (!Array.isArray(set.pages) || !set.pages.length) errors.push(`${set.id}: pages are required`)
    if (!Array.isArray(set.revisitWhen) || !set.revisitWhen.length) errors.push(`${set.id}: revisitWhen is required so a wrong page set can be reconsidered`)
    const pageIds = new Set()
    for (const page of set.pages ?? []) {
      if (!idPattern.test(page.id ?? "")) errors.push(`${set.id}: invalid page id ${page.id}`)
      if (pageIds.has(page.id)) errors.push(`${set.id}: duplicate page id ${page.id}`)
      pageIds.add(page.id)
      if (!page.route?.startsWith("/")) errors.push(`${set.id}: page ${page.id} route must start with /`)
      if (!page.job) errors.push(`${set.id}: page ${page.id} job is required`)
      if (typeof page.required !== "boolean") errors.push(`${set.id}: page ${page.id} required must be boolean`)
      if (!Array.isArray(page.blocks) || !page.blocks.length) errors.push(`${set.id}: page ${page.id} needs at least one block type`)
      for (const block of page.blocks ?? []) {
        if (blockTypes.size && !blockTypes.has(block)) errors.push(`${set.id}: page ${page.id} references unknown block type ${block}`)
      }
    }
    if (!(set.pages ?? []).some((page) => page.required)) errors.push(`${set.id}: at least one page must be required`)
  }
  return errors
}

export const validateConnections = (catalogue) => {
  const errors = []
  const ids = new Set()
  const treatments = new Set(blockConnectionTreatments)
  if (catalogue?.schemaVersion !== 1) errors.push("connections: schemaVersion must be 1")
  for (const profile of catalogue.profiles ?? []) {
    if (!idPattern.test(profile.id ?? "")) errors.push(`Invalid connection profile id: ${profile.id}`)
    if (ids.has(profile.id)) errors.push(`Duplicate connection profile id: ${profile.id}`)
    ids.add(profile.id)
    if (!connectionStatuses.has(profile.status)) errors.push(`${profile.id}: status must be ready, candidate, or planned`)
    for (const key of ["name", "category", "purpose", "useWhen", "avoidWhen", "responsive"]) if (!profile[key]) errors.push(`${profile.id}: ${key} is required`)
    if (!treatments.has(profile.treatment)) errors.push(`${profile.id}: unknown runtime treatment ${profile.treatment}`)
    if (!connectionBoundaries.has(profile.boundary)) errors.push(`${profile.id}: unsupported boundary ${profile.boundary}`)
    if (!Array.isArray(profile.layers) || !profile.layers.length) errors.push(`${profile.id}: layers are required`)
    for (const layer of profile.layers ?? []) if (!connectionLayerKinds.has(layer)) errors.push(`${profile.id}: unsupported layer ${layer}`)
    if (!Array.isArray(profile.renderers) || !profile.renderers.length) errors.push(`${profile.id}: renderers are required`)
    for (const renderer of profile.renderers ?? []) if (!connectionRendererKinds.has(renderer)) errors.push(`${profile.id}: unsupported renderer ${renderer}`)
    if (!Array.isArray(profile.validation) || !profile.validation.length) errors.push(`${profile.id}: validation prompts are required`)
  }
  if (!ids.size) errors.push("connections: at least one profile is required")
  return errors
}

export const validateBlocks = (catalogue) => {
  const errors = []
  const ids = new Set()
  catalogue.blocks.forEach((block) => {
    if (!idPattern.test(block.id ?? "")) errors.push(`Invalid block id: ${block.id}`)
    if (ids.has(block.id)) errors.push(`Duplicate block id: ${block.id}`)
    ids.add(block.id)
    if (!block.job) errors.push(`${block.id}: job is required`)
    if (!block.source) errors.push(`${block.id}: source is required`)
    if (!publicPattern.test(block.public ?? "")) errors.push(`${block.id}: valid public System* export is required`)
    if (!Array.isArray(block.components)) errors.push(`${block.id}: components selection is required`)
    if (!Array.isArray(block.primitives)) errors.push(`${block.id}: primitives selection is required`)
    if (!block.incomingHandoff || !block.outgoingHandoff) errors.push(`${block.id}: incoming and outgoing handoffs are required`)
    if (!block.responsiveBehaviour) errors.push(`${block.id}: responsive behaviour is required`)
    if (!block.layoutContract?.strategy || !["grid", "flex", "stack", "overlay", "flow"].includes(block.layoutContract.strategy)) errors.push(`${block.id}: executable layout strategy is required`)
    for (const key of ["padding", "gap", "containment"]) if (!block.layoutContract?.[key]) errors.push(`${block.id}: layoutContract.${key} is required`)
    if (!block.surfaceContract?.placement || !["background", "inset", "foreground", "none"].includes(block.surfaceContract.placement)) errors.push(`${block.id}: surface placement is required`)
    if (!block.surfaceContract?.semanticOwner) errors.push(`${block.id}: semantic surface owner is required`)
    if (!block.surfaceContract?.contentSeparation) errors.push(`${block.id}: surface content-separation rule is required`)
    if (!block.surfaceContract?.rule) errors.push(`${block.id}: surface ownership rule is required`)
    if (!["full-owner-field", "bounded-object", "none"].includes(block.surfaceContract?.scope)) errors.push(`${block.id}: valid surface scope is required`)
    if (!["fade", "continuous", "bounded", "none"].includes(block.surfaceContract?.edgeTreatment)) errors.push(`${block.id}: valid surface edge treatment is required`)
    if (block.surfaceContract?.placement === "background" && (block.surfaceContract?.scope !== "full-owner-field" || !["fade", "continuous"].includes(block.surfaceContract?.edgeTreatment))) errors.push(`${block.id}: background surface must fill and blend through its semantic owner`)
    if (block.surfaceContract?.placement === "inset" && (block.surfaceContract?.scope !== "bounded-object" || block.surfaceContract?.edgeTreatment !== "bounded" || !block.surfaceContract?.boundaryReason?.trim?.())) errors.push(`${block.id}: inset surface requires a semantic bounded-object reason`)
    if (block.surfaceContract?.placement === "none" && (block.surfaceContract?.scope !== "none" || block.surfaceContract?.edgeTreatment !== "none")) errors.push(`${block.id}: absent surface must use none scope and edge treatment`)
    if (!block.motionContract?.mode || !["experience", "still"].includes(block.motionContract.mode)) errors.push(`${block.id}: motion decision is required`)
    if (block.motionContract?.mode === "experience" && !block.motionContract.experienceId) errors.push(`${block.id}: motion experience is required`)
    if (block.motionContract?.mode === "still" && !block.motionContract.justification) errors.push(`${block.id}: still motion justification is required`)
    if ((block.components ?? []).includes("button") && !block.actionContract?.primaryPreset) errors.push(`${block.id}: primary button preset is required`)
  })
  return errors
}

export const validateBlockTypes = (catalogue) => {
  const errors = []
  const ids = new Set()
  if (!catalogue.contract?.layoutOwnerRule) errors.push("block contract layoutOwnerRule is required")
  for (const block of catalogue.types ?? []) {
    if (!idPattern.test(block.id ?? "")) errors.push(`Invalid block type id: ${block.id}`)
    if (ids.has(block.id)) errors.push(`Duplicate block type id: ${block.id}`)
    ids.add(block.id)
    for (const key of ["job", "category", "whenToUse", "whenNotToUse", "incomingState", "outgoingState", "primaryAction", "responsiveBehaviour", "successMeasure"]) {
      if (!block[key]) errors.push(`${block.id}: ${key} is required`)
    }
    if (!block.connectionProfile) errors.push(`${block.id}: connectionProfile is required`)
    for (const key of ["blockId", "descriptionTrace", "entry", "exit", "intensity", "boundaryBias"]) if (!block.connectionProfile?.[key]) errors.push(`${block.id}: connectionProfile.${key} is required`)
    if (!Array.isArray(block.connectionProfile?.entry?.acceptsFields) || !block.connectionProfile.entry.acceptsFields.length) errors.push(`${block.id}: connectionProfile.entry.acceptsFields is required`)
    if (!Array.isArray(block.connectionProfile?.exit?.preferredFields) || !block.connectionProfile.exit.preferredFields.length) errors.push(`${block.id}: connectionProfile.exit.preferredFields is required`)
    if (!Array.isArray(block.contentContract) || !block.contentContract.length) errors.push(`${block.id}: contentContract is required`)
    if (!Array.isArray(block.failureModes) || !block.failureModes.length) errors.push(`${block.id}: failureModes are required`)
    if (!Array.isArray(block.sourceIds) || !block.sourceIds.length) errors.push(`${block.id}: sourceIds are required`)
    for (const sourceId of block.sourceIds ?? []) if (!catalogue.evidence?.[sourceId]) errors.push(`${block.id}: unknown sourceId ${sourceId}`)
  }
  return errors
}

const validateThemeLifecycle = (theme, errors) => {
  if (theme.status === "reference") {
    if (!theme.brandProfile?.provenance || !theme.brandProfile?.meaning || !theme.brandProfile?.audience) errors.push(`${theme.id}: reference theme requires provenance, meaning, and audience`)
    return
  }
  if (theme.status !== "approved") return
  for (const field of requiredThemeLifecycleProof) {
    const value = theme.lifecycleProof?.[field]
    if (Array.isArray(value) ? !value.length : !value) errors.push(`${theme.id}: lifecycleProof.${field} is required for approved themes`)
  }
  if (!theme.lifecycle?.origin || !theme.lifecycle?.promotion || !theme.lifecycle?.demotion) errors.push(`${theme.id}: lifecycle origin, promotion, and demotion rules are required`)
}

export const validateThemes = (catalogue, componentCatalogue = null, recipeCatalogue = null, blockCatalogue = null, primitiveCatalogue = null) => {
  const errors = []
  const ids = new Set()
  const statuses = new Set(["candidate", "approved", "reference", "retired"])
  const components = new Map((componentCatalogue?.components ?? []).map((component) => [component.id, component]))
  const recipes = new Map((recipeCatalogue?.recipes ?? []).map((recipe) => [recipe.id, recipe]))
  const blockIds = new Set([...(blockCatalogue?.blocks ?? []), ...(blockCatalogue?.types ?? [])].map((block) => block.id))
  const primitives = new Map((primitiveCatalogue?.primitives ?? []).map((primitive) => [primitive.id, primitive]))
  const primitiveRoles = new Set((blockCatalogue?.types ?? []).flatMap((type) => type.primitiveRoles ?? []))
  catalogue.themes.forEach((theme) => {
    if (!idPattern.test(theme.id ?? "")) errors.push(`Invalid theme id: ${theme.id}`)
    if (ids.has(theme.id)) errors.push(`Duplicate theme id: ${theme.id}`)
    ids.add(theme.id)
    if (!statuses.has(theme.status)) errors.push(`${theme.id}: status must be candidate, approved, reference, or retired`)
    if (!theme.purpose) errors.push(`${theme.id}: purpose is required`)
    if (theme.darkTokens) {
      // A declared dark scheme must restate every colour role the light one sets.
      const roles = (tokens) => Object.keys(tokens ?? {}).filter((key) => key.startsWith("--theme-"))
      for (const role of roles(theme.tokens)) if (!(role in theme.darkTokens)) errors.push(`${theme.id}: darkTokens is missing ${role}`)
      for (const key of Object.keys(theme.darkTokens)) if (!key.startsWith("--theme-")) errors.push(`${theme.id}: darkTokens may only set colour roles (--theme-*), not ${key}`)
    }
    if (theme.status === "candidate" || theme.status === "retired") return
    for (const key of ["desiredPerception", "personality", "tensions", "antiValues"]) {
      if (!Array.isArray(theme.identity?.[key]) || !theme.identity[key].length) errors.push(`${theme.id}: identity.${key} is required`)
    }
    if (!theme.tokens || !Object.keys(theme.tokens).length) errors.push(`${theme.id}: semantic token configuration is required`)
    for (const [token, value] of Object.entries(theme.tokens ?? {})) {
      if (!token.startsWith("--")) errors.push(`${theme.id}: token key must be a CSS custom property: ${token}`)
      if (value === "TODO") errors.push(`${theme.id}: token ${token} is incomplete`)
    }
    for (const token of ["--component-radius-button", "--component-radius-field", "--component-radius-card", "--component-radius-block"]) if (!theme.tokens?.[token]) errors.push(`${theme.id}: construction token ${token} is required`)
    for (const key of ["hierarchy", "negativeSpace", "geometry", "density", "lighting"]) {
      if (!theme.composition?.[key] || theme.composition[key] === "TODO") errors.push(`${theme.id}: composition.${key} is required`)
    }
    const presets = theme.componentTreatment?.presets
    if (!presets || !Object.keys(presets).length) errors.push(`${theme.id}: componentTreatment.presets are required`)
    for (const presetId of ["primary-action", "secondary-action"]) if (!presets?.[presetId]) errors.push(`${theme.id}: component preset ${presetId} is required`)
    for (const [presetId, preset] of Object.entries(presets ?? {})) {
      if (!idPattern.test(presetId)) errors.push(`${theme.id}: invalid component preset id ${presetId}`)
      if (!preset.component || !preset.treatment || !preset.effect) errors.push(`${theme.id}: component preset ${presetId} requires component, treatment, and effect`)
      if (componentCatalogue && preset.component) {
        const component = components.get(preset.component)
        if (!component) errors.push(`${theme.id}: component preset ${presetId} references unknown component ${preset.component}`)
        else {
          const treatments = new Set((component.treatments ?? [{ id: "default" }]).map((item) => item.id))
          const effects = new Set((component.microEffects ?? [{ id: "none" }]).map((item) => item.id))
          if (preset.treatment && !treatments.has(preset.treatment)) errors.push(`${theme.id}: component preset ${presetId} references unavailable ${preset.component} treatment ${preset.treatment}`)
          if (preset.effect && !effects.has(preset.effect)) errors.push(`${theme.id}: component preset ${presetId} references unavailable ${preset.component} effect ${preset.effect}`)
        }
      }
    }
    if (!Array.isArray(theme.recipeTreatment?.preferred) || !theme.recipeTreatment.preferred.length) errors.push(`${theme.id}: recipeTreatment.preferred is required`)
    if (!theme.recipeTreatment?.rule) errors.push(`${theme.id}: recipeTreatment.rule is required`)
    if (recipeCatalogue) {
      for (const recipeId of theme.recipeTreatment?.preferred ?? []) {
        const recipe = recipes.get(recipeId)
        if (!recipe) errors.push(`${theme.id}: preferred recipe ${recipeId} is unknown`)
        else if (recipe.status !== "ready") errors.push(`${theme.id}: preferred recipe ${recipeId} is not ready`)
      }
      for (const recipeId of theme.recipeTreatment?.avoid ?? []) if (!recipes.has(recipeId)) errors.push(`${theme.id}: avoided recipe ${recipeId} is unknown`)
      for (const [role, recipeId] of Object.entries(theme.recipeTreatment?.byBlockRole ?? {})) {
        const recipe = recipes.get(recipeId)
        if (!idPattern.test(role)) errors.push(`${theme.id}: invalid recipe block role ${role}`)
        if (!recipe) errors.push(`${theme.id}: block role ${role} references unknown recipe ${recipeId}`)
        else if (recipe.status !== "ready") errors.push(`${theme.id}: block role ${role} references non-ready recipe ${recipeId}`)
      }
    }
    if (blockCatalogue) for (const blockId of theme.blockTreatment?.signature ?? []) if (!blockIds.has(blockId)) errors.push(`${theme.id}: signature block ${blockId} is unknown`)
    if (primitiveCatalogue) {
      if (!Number.isInteger(theme.primitiveTreatment?.layerBudget) || theme.primitiveTreatment.layerBudget < 1 || theme.primitiveTreatment.layerBudget > 5) errors.push(`${theme.id}: primitiveTreatment.layerBudget must be an integer from 1 to 5`)
      for (const primitiveId of theme.primitiveTreatment?.preferred ?? []) {
        const primitive = primitives.get(primitiveId)
        // A block's primitiveRoles (structure, material, ...) read like
        // primitive ids, and a desktop theme naming "structure" was told only
        // that it was unknown (a live project, 2026-12-08).
        if (!primitive && primitiveRoles.has(primitiveId)) errors.push(`${theme.id}: preferred primitive ${primitiveId} is unknown: ${primitiveId} is a block primitive role, not a primitive. Name primitive ids, such as solid-field for a flat material or cartesian-grid for structure; a tool that wants no ambient layer lists none.`)
        else if (!primitive) errors.push(`${theme.id}: preferred primitive ${primitiveId} is unknown`)
        else if (primitive.status !== "ready") errors.push(`${theme.id}: preferred primitive ${primitiveId} is not ready`)
      }
      // A theme that refuses a primitive family states it here as well as in the
      // prose rule. The rule is for a reader; this list is what a gate can check.
      for (const primitiveId of theme.primitiveTreatment?.avoid ?? []) {
        if (!primitives.has(primitiveId)) errors.push(`${theme.id}: avoided primitive ${primitiveId} is unknown`)
        if ((theme.primitiveTreatment?.preferred ?? []).includes(primitiveId)) errors.push(`${theme.id}: primitive ${primitiveId} is both preferred and avoided`)
      }
    }
    if (!theme.responsive || theme.responsive === "TODO") errors.push(`${theme.id}: responsive expression is required`)
    if (!Array.isArray(theme.prohibitions) || !theme.prohibitions.length) errors.push(`${theme.id}: prohibitions are required`)
    validateThemeLifecycle(theme, errors)
  })
  for (const theme of catalogue.themes) validateThemeOverlays(theme, ids, errors)
  return errors
}

// An overlay is a scope-only theme for one section's atmosphere: it overrides
// some colour roles of its theme and is applied with data-desyium-theme. It
// shares the attribute with themes, so its id may not be a theme's. Checked for
// every status, since a candidate's overlay renders the same as an approved one's.
const validateThemeOverlays = (theme, themeIds, errors) => {
  if (theme.overlays === undefined) return
  if (!Array.isArray(theme.overlays)) return errors.push(`${theme.id}: overlays must be a list`)
  const seen = new Set()
  const colourRoles = (tokens) => Object.keys(tokens ?? {})
  for (const overlay of theme.overlays) {
    const id = overlay?.id
    const name = `${theme.id}: overlay ${id}`
    if (!idPattern.test(id ?? "")) errors.push(`${theme.id}: invalid overlay id ${id}`)
    if (themeIds.has(id)) errors.push(`${theme.id}: overlay id ${id} is already a theme`)
    if (seen.has(id)) errors.push(`${theme.id}: duplicate overlay id ${id}`)
    seen.add(id)
    if (!overlay?.purpose) errors.push(`${name}: purpose is required`)
    if (!overlay?.tokens || !Object.keys(overlay.tokens).length) errors.push(`${name}: tokens must override at least one colour role`)
    for (const [field, tokens] of [["tokens", overlay?.tokens], ["darkTokens", overlay?.darkTokens]]) {
      for (const key of colourRoles(tokens)) if (!key.startsWith("--theme-")) errors.push(`${name} may only set colour roles (--theme-*) in ${field}, not ${key}`)
    }
    // Without its own dark scheme an overlay would paint its light roles over a dark page.
    if (theme.darkTokens && !overlay?.darkTokens) errors.push(`${name}: darkTokens are required, because ${theme.id} has a dark scheme`)
    if (overlay?.darkTokens) for (const key of colourRoles(overlay.tokens)) if (!(key in overlay.darkTokens)) errors.push(`${name}: darkTokens is missing ${key}`)
    // A role the theme sets directly does not follow its inputs, so the emitter cannot
    // recompute it; the overlay must say what it becomes.
    for (const [mode, tokens, base] of [["light", overlay?.tokens, theme.tokens], ["dark", overlay?.darkTokens, theme.darkTokens]]) {
      if (!tokens) continue
      for (const [role, { inputs }] of Object.entries(derivedRoles(mode))) {
        const moved = inputs.filter((input) => input in tokens)
        if (moved.length && base && role in base && !(role in tokens)) errors.push(`${name} overrides ${moved.join(", ")} but not ${role}, which ${theme.id} sets directly; restate it`)
      }
    }
  }
  // Contrast per overlay, resolved over the theme it inherits from.
  try {
    const tokens = resolveDesignTokens({ css: canonicalTokensCss(), theme })
    for (const problem of overlaySchemeViolations(tokens)) errors.push(`${theme.id}: ${problem}`)
  } catch (error) {
    errors.push(`${theme.id}: overlays could not be resolved: ${error.message}`)
  }
}

// Page blocks whose motion names an experience desyium.config.json never
// registers. a portfolio project's page records named flip-layout-transition,
// material-response-cards and continuous-marquee-field with none of them
// registered, so those blocks rendered without their motion and every check
// passed (DYI-f6c77e0f8e31).
export const inspectPageExperiences = async ({ projectRoot, config }) => {
  const registered = new Set((config.experiences ?? []).map((entry) => entry.id))
  const unregistered = []
  // Read the records as stored: normalising a page fills connection contracts
  // and refuses an older record, and the motion decision is never normalised.
  const directory = resolve(projectRoot, ".desyium/pages")
  const files = await exists(directory) ? (await readdir(directory)).filter((name) => name.endsWith(".json")).sort() : []
  for (const name of files) {
    let blueprint
    try { blueprint = await readJson(resolve(directory, name)) } catch (error) { unregistered.push(`${name}: unreadable (${error.message})`); continue }
    // The page's own default experience (entrance-hierarchy for a standard
    // page) is the planner's baseline for every block, assigned whether or not
    // anything is registered, and installed by the preset's experience policy;
    // only the experiences a page chose beyond it are held to registration.
    const baseline = blueprint.motionPlan?.defaultExperience ?? null
    for (const block of blueprint.blocks ?? []) {
      const id = block.motionContract?.mode === "experience" ? block.motionContract.experienceId : null
      if (id && id !== baseline && !registered.has(id)) unregistered.push(`${blueprint.id}: ${block.type ?? block.id} uses ${id}`)
    }
  }
  return unregistered
}

export const inspectProject = async ({ projectRoot, config, components, primitives, blocks = [], theme = null }) => {
  const checks = []
  const add = (name, valid, detail) => checks.push({ name, valid, detail })
  const system = resolve(projectRoot, config.paths.system)
  const styles = resolve(projectRoot, config.paths.styles)
  add("configuration", config.schemaVersion === 1, `schema ${config.schemaVersion}`)
  add("canonical CSS", await canonicalDigest() === await projectTokenDigest(projectRoot, config), "embedded distribution digest")
  const tokenViolations = await inspectTokenContract({ projectRoot, config })
  add("token contract", tokenViolations.length === 0, tokenViolations.length ? `hard-coded reusable values: ${tokenViolations.slice(0, 8).join(", ")}${tokenViolations.length > 8 ? ` and ${tokenViolations.length - 8} more` : ""}` : "source styling uses Desyium tokens or allowed generated scopes")
  add("generated component route", await exists(resolve(system, "components.generated.js")), `${components.length} selected`)
  add("public system route", await exists(resolve(system, "index.js")), config.paths.system)
  add("style entry", await exists(resolve(styles, "index.css")), config.paths.styles)
  add("brand theme", !config.theme || (theme && await exists(resolve(styles, "theme.generated.css"))), config.theme ?? "canonical defaults")
  add("theme lifecycle", !theme || ["approved", "reference"].includes(theme.status), theme ? `${theme.id}: ${theme.status}` : "canonical defaults")
  add("primitive runtime", !primitives.length || await exists(resolve(system, "VisualSurface.vue")), `${primitives.length} selected`)
  add("primitive readiness", primitives.every((primitive) => !primitive.status || primitive.status === "ready"), primitives.map((primitive) => `${primitive.id}:${primitive.status ?? "ready"}`).join(", ") || "none selected")
  add("primitive renderer route", !primitives.length || await exists(resolve(system, "primitive-renderers.generated.js")), `${primitives.filter((item) => item.implementation).length} custom renderer(s)`)
  // A theme names the primitive families it refuses, and until now nothing
  // compared that against what the project had actually selected. A live project's theme
  // refused every lighting and texture family in its rule and the project had
  // focal-glow, grain and tonal-radial selected, all three passing every gate.
  // A refusal nothing checks is a comment.
  const refusedPrimitives = theme ? (theme.primitiveTreatment?.avoid ?? []).filter((id) => primitives.some((primitive) => primitive.id === id)) : []
  add("primitive theme policy", refusedPrimitives.length === 0, refusedPrimitives.length ? `${theme.id} refuses: ${refusedPrimitives.join(", ")}` : theme ? `no refused primitive selected under ${theme.id}` : "canonical defaults")
  const missingSources = []
  for (const component of components) {
    if (component.source.startsWith("@/")) {
      const sourcePath = resolve(projectRoot, config.paths.source, component.source.slice(2))
      if (!await exists(sourcePath) && !await exists(`${sourcePath}.vue`) && !await exists(resolve(sourcePath, "index.js")) && !await exists(resolve(sourcePath, "index.ts"))) {
        missingSources.push(component.id)
      }
    }
  }
  // Fifteen of a live project's selections failed here after the catalogue moved
  // shadcn controls behind project wrappers on 2026-10-07: the wrapper files
  // are bundled with the package and sync copies them, but a project synced
  // before that date has none. Missing is the right verdict; the remedy is
  // one command, and the message says which.
  const bundledMissing = missingSources.filter((id) => components.find((component) => component.id === id)?.bundledSource)
  add("component sources", missingSources.length === 0, missingSources.length ? `missing: ${missingSources.join(", ")}${bundledMissing.length ? `. ${bundledMissing.length} of these are bundled wrappers the package carries; run desyium sync to copy them into ${config.paths.source}/components/desyium` : ""}` : `${components.length} selected source route(s) found or package-owned`)
  const usesShadcn = components.some((component) => component.install.type === "shadcn")
  const shadcnUtility = resolve(projectRoot, config.paths.source, "lib/utils.js")
  add("shadcn utility", !usesShadcn || await exists(shadcnUtility), usesShadcn ? (await exists(shadcnUtility) ? "src/lib/utils.js" : "missing: src/lib/utils.js") : "not required")
  const missingBlocks = []
  for (const block of blocks) {
    const sourcePath = resolve(projectRoot, config.paths.source, block.source.replace(/^@\//, ""))
    if (!await exists(sourcePath) && !await exists(`${sourcePath}.vue`) && !await exists(resolve(sourcePath, "index.js")) && !await exists(resolve(sourcePath, "index.ts"))) missingBlocks.push(block.id)
  }
  add("block sources", missingBlocks.length === 0, missingBlocks.length ? `missing: ${missingBlocks.join(", ")}` : `${blocks.length} selected block source(s) found`)
  add("generated block route", !blocks.length || await exists(resolve(system, "blocks.generated.js")), `${blocks.length} selected`)
  const selectedComponents = new Set(components.map((component) => component.id))
  const selectedPrimitives = new Set(primitives.map((primitive) => primitive.id))
  const missingBlockDependencies = blocks.flatMap((block) => [
    ...(block.components ?? []).filter((id) => !selectedComponents.has(id)).map((id) => `${block.id} -> component:${id}`),
    ...(block.primitives ?? []).filter((id) => !selectedPrimitives.has(id)).map((id) => `${block.id} -> primitive:${id}`),
  ])
  add("block dependencies", missingBlockDependencies.length === 0, missingBlockDependencies.length ? `missing: ${missingBlockDependencies.join(", ")}` : "all selected block dependencies are present")
  add("project design manifest", await exists(resolve(system, "design-manifest.generated.js")), "theme, selections, and surface registrations")
  const componentReadinessPath = resolve(projectRoot, ".desyium/component-readiness.json")
  if (await exists(componentReadinessPath)) {
    const readiness = await readJson(componentReadinessPath)
    const decision = readiness.principleDecision
    const principleErrors = validatePrincipleDecision(decision, await loadPrinciples(projectRoot))
    add("component principle decision", principleErrors.length === 0, principleErrors.join(", ") || `${decision.station}/${decision.artifact} through ${decision.principleRoutes.join(", ")}`)
    const requiredJobs = (readiness.groups ?? []).flatMap((group) => group.components ?? [])
    const missingJobOwners = requiredJobs.filter((job) => !readiness.jobOwners?.[job])
    const publicSources = [resolve(system, "components.generated.js"), resolve(system, "index.custom.js")]
    const publicSource = (await Promise.all(publicSources.map(async (path) => await exists(path) ? readFile(path, "utf8") : ""))).join("\n")
    const missingPublicOwners = [...new Set(Object.values(readiness.jobOwners ?? {}))].filter((owner) => {
      const generatedExport = new RegExp(`export\\s+const\\s+${owner}\\b`)
      const customExport = new RegExp(`export\\s*\\{[^}]*default\\s+as\\s+${owner}\\b`)
      return !generatedExport.test(publicSource) && !customExport.test(publicSource)
    })
    add("component job ownership", missingJobOwners.length === 0 && missingPublicOwners.length === 0, [
      ...missingJobOwners.map((job) => `${job}: missing owner`),
      ...missingPublicOwners.map((owner) => `${owner}: missing public export`),
    ].join(", ") || `${requiredJobs.length} job(s) resolve through ${new Set(Object.values(readiness.jobOwners ?? {})).size} public owner(s)`)
  }
  add("architecture adapter", config.architecture?.status === "ready", config.architecture ? `${config.architecture.id}: ${config.architecture.status}` : "missing architecture contract")
  const surfaceIds = new Set()
  const invalidSurfaces = []
  for (const surface of config.surfaces ?? []) {
    if (!idPattern.test(surface.id ?? "")) invalidSurfaces.push(`${surface.id ?? "unknown"}: invalid id`)
    if (surfaceIds.has(surface.id)) invalidSurfaces.push(`${surface.id}: duplicate id`)
    surfaceIds.add(surface.id)
    if (!surface.source || !await exists(resolve(projectRoot, surface.source))) invalidSurfaces.push(`${surface.id}: missing ${surface.source ?? "source"}`)
  }
  add("surface registrations", invalidSurfaces.length === 0, invalidSurfaces.length ? invalidSurfaces.join(", ") : `${surfaceIds.size} source file(s) registered`)
  const invalidExperiences = []
  const experienceIds = new Set()
  for (const experience of config.experiences ?? []) {
    if (!idPattern.test(experience.id ?? "")) invalidExperiences.push(`${experience.id ?? "unknown"}: invalid id`)
    if (experienceIds.has(experience.id)) invalidExperiences.push(`${experience.id}: duplicate id`)
    experienceIds.add(experience.id)
    if (experience.status !== "ready") invalidExperiences.push(`${experience.id}: only ready experiences may be registered`)
    if (!experience.source || !await exists(resolve(projectRoot, experience.source))) invalidExperiences.push(`${experience.id}: missing ${experience.source ?? "source"}`)
    if (!experience.target) invalidExperiences.push(`${experience.id}: target is required`)
  }
  add("experience registrations", invalidExperiences.length === 0, invalidExperiences.length ? invalidExperiences.join(", ") : `${experienceIds.size} executable experience(s) registered`)
  // A stored moodboard is held to today's rules, not the ones it passed. The
  // prior portfolio's moodboard held one territory, passed the validator of
  // its day, and was reused as a reference with nothing saying it is below
  // the floor of three (DYI-16da6ba6179e).
  let storedMoodboard = null
  try { storedMoodboard = await loadMoodboard(projectRoot, { optional: true }) } catch (error) { storedMoodboard = { unreadable: error.message } }
  if (storedMoodboard) {
    const moodboardErrors = storedMoodboard.unreadable ? [`.desyium/moodboard.json is unreadable: ${storedMoodboard.unreadable}`] : validateMoodboard(storedMoodboard)
    add("stored moodboard meets current rules", moodboardErrors.length === 0, moodboardErrors.length
      ? `${moodboardErrors.join("; ")}. Do not reuse it as a comparison until it is brought up to the current rules`
      : `${storedMoodboard.territories.length} territories, selection valid`)
  }
  const unregisteredPageExperiences = await inspectPageExperiences({ projectRoot, config })
  add("page experiences registered", unregisteredPageExperiences.length === 0, unregisteredPageExperiences.length
    ? `${unregisteredPageExperiences.join(", ")}; register each with desyium experience apply <id> --target <selector>, or change the page's motion decision`
    : "every page block's experience is registered")

  const packagePath = resolve(projectRoot, "package.json")
  if (await exists(packagePath)) {
    const packageJson = await readJson(packagePath)
    const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies }
    const required = new Set(components.flatMap((component) => component.install.packages ?? []))
    if (usesShadcn) shadcnRuntimePackages.forEach((dependency) => required.add(dependency))
    const experienceCatalogue = await readJson(resolve(import.meta.dirname, "../catalogue/experiences.json"))
    for (const registration of config.experiences ?? []) {
      const record = experienceCatalogue.experiences.find((item) => item.id === registration.id)
      for (const dependency of record?.dependencies ?? []) required.add(dependency)
    }
    const missing = [...required].filter((name) => !dependencies[name])
    add("provider packages", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : `${required.size} required package(s) declared`)
    if (required.has("frappe-ui")) {
      const viteConfig = await findViteConfig(projectRoot)
      const integrated = viteConfig ? hasFrappeUiViteIntegration(await readFile(viteConfig, "utf8")) : false
      add("Frappe UI Vite integration", integrated, integrated ? viteConfig : "missing frappe-ui/vite plugin registration")
    }
  } else {
    add("provider packages", false, "package.json not found")
  }
  return checks
}
