import { readdir } from "node:fs/promises"
import { resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region MOTION SYSTEM CONTRACTS
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const validIntensity = new Set(["quiet", "standard", "expressive"])

export const motionSystemPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/motion/${id}/contract.json`)

// Inferred only when no intensity is given, and the contract records the word
// that decided it. The old substring match had "work" in the quiet list, so a
// portfolio brief about "selected work" generated a showcase site at the
// quietest intensity with nothing saying why (DYI-e93ad7e31da1). Words now
// match whole, the bare word "work" decides nothing, and a portfolio or
// showcase brief reads as expressive.
const INTENSITY_WORDS = [
  ["expressive", ["cinematic", "bold", "expressive", "premium", "immersive", "signature", "marketing", "portfolio", "showcase"]],
  ["quiet", ["internal", "operations", "dashboard", "admin", "dense", "utilitarian"]],
]
const inferIntensity = ({ prompt = "", kind = "application" } = {}) => {
  const words = new Set(`${prompt} ${kind}`.toLowerCase().match(/[a-z]+/g) ?? [])
  for (const [intensity, list] of INTENSITY_WORDS) {
    const matched = list.find((word) => words.has(word))
    if (matched) return { intensity, because: `the brief or system kind says "${matched}"` }
  }
  return { intensity: "standard", because: "no intensity word in the brief; pass an explicit intensity to choose" }
}

const timingForIntensity = (intensity) => ({
  quiet: { durationMs: 140, easing: "cubic-bezier(.2,0,0,1)", liftPx: -2, childLiftPx: -1 },
  standard: { durationMs: 180, easing: "cubic-bezier(.2,0,0,1)", liftPx: -4, childLiftPx: -2 },
  expressive: { durationMs: 220, easing: "cubic-bezier(.16,1,.3,1)", liftPx: -6, childLiftPx: -3 },
})[intensity]

export const buildMotionSystemContract = (contract, options = {}) => {
  if (options.intensity !== undefined && !validIntensity.has(options.intensity)) throw new Error(`Motion intensity must be quiet, standard or expressive, not ${options.intensity}.`)
  const inferred = options.intensity === undefined ? inferIntensity({ prompt: contract.prompt, kind: contract.system?.kind }) : null
  const intensity = options.intensity ?? inferred.intensity
  const timing = timingForIntensity(intensity)
  return {
    schemaVersion: 1,
    id: contract.id,
    systemId: contract.id,
    responsibility: "Standardize automatic microanimations for generated Dysium cards and their sub-elements.",
    defaultPolicy: {
      enabled: options.enabled ?? true,
      intensity,
      intensitySource: inferred ? "inferred" : "explicit",
      intensityBecause: inferred ? inferred.because : "chosen explicitly",
      runtime: "css-first",
      escalationRule: "Use GSAP only for sequenced page or spatial choreography; ordinary card hover stays CSS-owned.",
      sourceLessons: ["a card that looks pressable", "an operational card's hover"],
    },
    targets: [
      {
        id: "major-card",
        selector: "[data-dysium-motion='major-card']",
        trigger: "hover-or-focus-within",
        effect: "lift-shadow-border",
        timing,
      },
      {
        id: "card-child",
        selector: "[data-dysium-motion-child]",
        trigger: "parent-hover-or-focus-within",
        effect: "synchronized-subtle-lift",
        timing: { durationMs: timing.durationMs, easing: timing.easing, liftPx: timing.childLiftPx },
      },
    ],
    accessibility: {
      reducedMotion: "Disable transform travel and keep color, outline, and shadow state changes readable.",
      keyboard: "Focus-within receives the same state as hover.",
      coarsePointer: "Keep transition but avoid relying on hover to reveal required information.",
    },
    performance: {
      properties: ["transform", "box-shadow", "border-color", "background-color"],
      layoutRule: "Never animate width, height, top, left, margin, padding, or grid placement for card hover.",
      dependencyPolicy: "No runtime dependency is installed for default microanimations.",
    },
  }
}

export const saveMotionSystemContract = async (projectRoot, motionSystem) => {
  const errors = validateMotionSystemContract(motionSystem)
  if (errors.length) throw new Error(errors.join("\n"))
  const path = motionSystemPath(projectRoot, motionSystem.id)
  await writeJson(path, motionSystem)
  return path
}

export const loadMotionSystemContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/motion")
  if (!await exists(root)) return []
  const dirs = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const loaded = await Promise.all(dirs.map(async (id) => {
    const path = motionSystemPath(projectRoot, id)
    if (!await exists(path)) return null
    return { id, name: "contract.json", contract: await readJson(path) }
  }))
  return loaded.filter(Boolean)
}

export const validateMotionSystemContract = (contract) => {
  const errors = []
  if (!contract || typeof contract !== "object") return ["Motion system contract must be an object."]
  if (contract.schemaVersion !== 1) errors.push(`${contract.id ?? "motion-system"}: motion system schemaVersion must be 1.`)
  if (!idPattern.test(contract.id ?? "")) errors.push(`Invalid motion system id: ${contract.id}`)
  if (!contract.defaultPolicy?.enabled) errors.push(`${contract.id}: motion system default policy must be enabled.`)
  if (!validIntensity.has(contract.defaultPolicy?.intensity)) errors.push(`${contract.id}: unknown motion intensity ${contract.defaultPolicy?.intensity}.`)
  if (contract.defaultPolicy?.runtime !== "css-first") errors.push(`${contract.id}: default card microanimations must be css-first.`)
  if (!Array.isArray(contract.targets) || contract.targets.length < 2) errors.push(`${contract.id}: major-card and card-child motion targets are required.`)
  for (const target of contract.targets ?? []) {
    if (!target.id) errors.push(`${contract.id}: motion target id is required.`)
    if (!target.selector) errors.push(`${contract.id}/${target.id}: selector is required.`)
    if (!target.timing?.durationMs || target.timing.durationMs > 260) errors.push(`${contract.id}/${target.id}: duration must be explicit and under 260ms.`)
  }
  if (!contract.accessibility?.reducedMotion) errors.push(`${contract.id}: reduced-motion rule is required.`)
  if (!contract.performance?.layoutRule) errors.push(`${contract.id}: layout animation prohibition is required.`)
  return errors
}

// endregion MOTION SYSTEM CONTRACTS
