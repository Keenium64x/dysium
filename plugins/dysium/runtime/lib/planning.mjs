import { mkdir, readdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { resolveProjectAuthority } from "./product-map-memory.mjs"

// =============================================================================
// region PRODUCT PLANNING INTAKE
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
// Features and surfaces are ids, so commas separate them. Audience,
// stakeholders and style are sentences describing people, and comma-splitting
// turned "The lodge manager, who buys weekly, and the chef, who draws stock
// daily" into four audiences, two of which are relative clauses. The planning
// contract's whole claim is that audience consequences drive complexity and
// density, so an audience list of sentence fragments is the one field that
// cannot afford this.
//
// Semicolon first, like business-logic.mjs, principles.mjs and
// proof-workbook.mjs.
const splitList = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitList)
  const text = `${value}`
  const parts = text.includes(";") ? text.split(";") : text.split(",")
  return parts.map((entry) => compactWhitespace(entry)).filter(Boolean)
}

const splitSentences = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitSentences)
  return `${value}`.split(";").map((entry) => compactWhitespace(entry)).filter(Boolean)
}

const kebab = (value, fallback = "product-plan") => {
  const id = compactWhitespace(value).toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return idPattern.test(id) ? id : fallback
}

const includesAny = (text, patterns) => patterns.some((pattern) => pattern.test(text))
const markdownList = (items, fallback = "Not captured yet.") => {
  const values = splitList(items)
  return values.length ? values.map((item) => `- ${item}`).join("\n") : `- ${fallback}`
}

const inferFeatures = (text) => {
  const features = []
  if (includesAny(text, [/inventory|stock|warehouse|buy/])) features.push("inventory")
  if (includesAny(text, [/receipt|upload|ocr|document|scan/])) features.push("document-intake")
  if (includesAny(text, [/cook|kitchen|production|make food|recipe/])) features.push("production")
  if (includesAny(text, [/dashboard|report|stat|metric|analytics/])) features.push("dashboard")
  if (includesAny(text, [/admin|crud|form|all forms|settings/])) features.push("admin-forms")
  if (includesAny(text, [/payment|checkout|cart|order|ecommerce|shop/])) features.push("commerce")
  return [...new Set(features)]
}

const inferBusinessLogic = (text) => {
  const logic = []
  if (includesAny(text, [/calculate|formula|math|optimise|optimize|cost|price|margin/])) logic.push("calculation")
  if (includesAny(text, [/when|after|trigger|post|submit|approve|workflow/])) logic.push("triggered-workflow")
  if (includesAny(text, [/stock|inventory|balance|movement|ledger/])) logic.push("state-projection")
  if (includesAny(text, [/buy|plan|schedule|forecast|availability/])) logic.push("planning-decision")
  return [...new Set(logic)]
}

const inferStyle = (text) => {
  const style = []
  if (includesAny(text, [/brand|style|theme|colour|color|font|design/])) style.push("brand-and-theme")
  if (includesAny(text, [/simple|easy|baby|low complexity/])) style.push("low-complexity-interface")
  if (includesAny(text, [/technical|finance|dense|advanced|complex/])) style.push("dense-technical-interface")
  if (includesAny(text, [/mobile|phone|native/])) style.push("mobile")
  return [...new Set(style)]
}

const question = (id, section, prompt, blockedArtifact) => ({ id, section, prompt, blockedArtifact })

const missingQuestions = ({ audience, stakeholders, features, businessLogic, style, frontendSurfaces, backendSurfaces }) => {
  const questions = []
  if (!audience.length) questions.push(question("audience-primary", "audience", "Who wants or uses this app first?", "brief.audience.primary"))
  if (!stakeholders.length) questions.push(question("stakeholders", "stakeholders", "Who else is affected by the app, even if they do not use it directly?", "planning.stakeholders"))
  if (!features.length) questions.push(question("core-features", "features", "What must the app actually do in the first useful version?", "intent.system.featureHints"))
  if (!businessLogic.length) questions.push(question("business-logic", "businessLogic", "What decisions, calculations, approvals, or state changes happen after a user submits something?", "business-logic contract"))
  if (!style.length) questions.push(question("brand-style", "style", "How should the app feel to the target user, and what should it avoid?", "brand/theme"))
  if (!frontendSurfaces.length) questions.push(question("frontend-surfaces", "frontend", "Which surfaces are needed: website, dashboard, mobile, admin, all-forms, or ecommerce?", "intent.system.surfaces"))
  if (!backendSurfaces.length) questions.push(question("backend-surfaces", "backend", "Which backend records, services, permissions, and audit events must exist?", "intent.planes.domain"))
  return questions
}

export const planningContractPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/planning/${id}.json`)

export const buildPlanningContract = ({ id, prompt, audience, stakeholders, features, businessLogic, style, frontendSurfaces, backendSurfaces } = {}) => {
  const normalizedPrompt = compactWhitespace(prompt)
  if (!normalizedPrompt) throw new Error("planning intake requires --prompt.")
  const text = normalizedPrompt.toLowerCase()
  const contract = {
    schemaVersion: 1,
    id: kebab(id ?? normalizedPrompt.split(" ").slice(0, 5).join(" "), "product-plan"),
    prompt: normalizedPrompt,
    purpose: "Classify raw project ideas before implementation and expose the missing questions that shape architecture, design, and business logic.",
    sections: {
      features: [...new Set([...splitList(features), ...inferFeatures(text)])],
      businessLogic: [...new Set([...splitList(businessLogic), ...inferBusinessLogic(text)])],
      audience: splitSentences(audience),
      stakeholders: splitSentences(stakeholders),
      style: [...new Set([...splitSentences(style), ...inferStyle(text)])],
      frontendSurfaces: splitList(frontendSurfaces),
      backendSurfaces: splitList(backendSurfaces),
    },
    decisions: {
      buildStartRule: "Start from the smallest useful corner, then expand outward once the behavior is proven.",
      audienceRule: "Audience consequences drive complexity, density, copy, and visible controls.",
      businessRule: "Business logic is described as input, output, trigger, decision, and handoff before code.",
    },
  }
  return {
    ...contract,
    openQuestions: missingQuestions(contract.sections),
  }
}

export const validatePlanningContract = (contract) => {
  const errors = []
  if (contract?.schemaVersion !== 1) errors.push("planning: schemaVersion must be 1")
  if (!idPattern.test(contract?.id ?? "")) errors.push(`Invalid planning id: ${contract?.id}`)
  if (!contract?.prompt) errors.push(`${contract?.id ?? "planning"}: prompt is required`)
  for (const section of ["features", "businessLogic", "audience", "stakeholders", "style", "frontendSurfaces", "backendSurfaces"]) {
    if (!Array.isArray(contract?.sections?.[section])) errors.push(`${contract?.id}: sections.${section} must be an array`)
  }
  if (!Array.isArray(contract?.openQuestions)) errors.push(`${contract?.id}: openQuestions must be an array`)
  for (const entry of contract?.openQuestions ?? []) {
    if (!idPattern.test(entry.id ?? "")) errors.push(`${contract.id}: invalid question id ${entry.id}`)
    if (!entry.section || !entry.prompt || !entry.blockedArtifact) errors.push(`${contract.id}: question ${entry.id} needs section, prompt, and blockedArtifact`)
  }
  return errors
}

export const savePlanningContract = async (projectRoot, contract, { force = false } = {}) => {
  const errors = validatePlanningContract(contract)
  if (errors.length) throw new Error(errors.join("\n"))
  const path = planningContractPath(projectRoot, contract.id)
  if (await exists(path) && !force) throw new Error(`Planning contract already exists: ${contract.id}. Pass --force to replace it.`)
  await writeJson(path, contract)
  return path
}

export const buildPlanningMemoryNote = (contract, { sourcePath } = {}) => `# ${contract.id} Project Memory Seed

## Context Routing

Read this file when resuming planning for ${contract.id}, converting planning intake into implementation contracts, or checking whether project memory matches the .desyium planning source.

Source contract: ${sourcePath ?? `.desyium/planning/${contract.id}.json`}

## Purpose

${contract.prompt}

## Features

${markdownList(contract.sections?.features)}

## Business Logic

${markdownList(contract.sections?.businessLogic)}

## Audience

${markdownList(contract.sections?.audience)}

## Stakeholders

${markdownList(contract.sections?.stakeholders)}

## Style And Branding

${markdownList(contract.sections?.style)}

## Frontend Surfaces

${markdownList(contract.sections?.frontendSurfaces)}

## Backend Surfaces

${markdownList(contract.sections?.backendSurfaces)}

## Decisions

- Build start: ${contract.decisions?.buildStartRule ?? "Not captured yet."}
- Audience: ${contract.decisions?.audienceRule ?? "Not captured yet."}
- Business logic: ${contract.decisions?.businessRule ?? "Not captured yet."}

## Open Questions

${(contract.openQuestions ?? []).length ? contract.openQuestions.map((question) => `- ${question.prompt} (blocks ${question.blockedArtifact})`).join("\n") : "- None."}
`

export const planningMemoryPath = ({ memoryRoot, projectName, id, path }) => {
  if (path) return resolve(path)
  if (!memoryRoot) throw new Error("planning memory sync requires --memory-root or --memory-path.")
  return resolve(memoryRoot, "Projects", projectName ?? id, "PROJECT_MEMORY_SEED.md")
}

export const syncPlanningMemory = async (contract, { memoryRoot, projectName, path, write = false, force = false, sourcePath, consumerRoot } = {}) => {
  const destination = planningMemoryPath({ memoryRoot, projectName, id: contract.id, path })
  const authority = consumerRoot && await exists(resolve(consumerRoot, ".desyium/project-authority.json")) ? resolveProjectAuthority(consumerRoot) : null
  if (write && (destination === authority?.memoryPath || /(?:^|[\\/])PROJECT_MEMORY\.md$/i.test(destination))) {
    throw new Error("Planning intake is a seed. Refresh canonical PROJECT_MEMORY.md through product memory after accepted adoption; --force cannot overwrite the canonical owner.")
  }
  const ownership = { kind: "intake-seed", canonicalOwner: authority?.memoryPath ?? null, adopted: false }
  const content = buildPlanningMemoryNote(contract, { sourcePath })
  if (!write) return { destination, content, written: false, ownership }
  if (!force && await exists(destination)) throw new Error(`Refusing to overwrite existing project memory seed: ${destination}. Pass --force to replace it.`)
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, content, "utf8")
  return { destination, content, written: true, ownership }
}

export const loadPlanningContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/planning")
  if (!await exists(root)) return []
  const files = (await readdir(root)).filter((name) => name.endsWith(".json")).sort()
  return Promise.all(files.map(async (name) => ({ name, contract: await readJson(resolve(root, name)) })))
}

// endregion PRODUCT PLANNING INTAKE
