import { readdir } from "node:fs/promises"
import { resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { loadPrinciples, resolvePrincipleContext, validatePrincipleDecision } from "./principles.mjs"

// =============================================================================
// region BUSINESS LOGIC CONTRACTS
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
// A semicolon always separates entries. A comma does too, but only when the
// caller used no semicolons: "Transaction, Spend Category" is two doctypes,
// while "stored in cents, never a float" is one sentence that happens to
// contain a comma. Splitting on both unconditionally shredded every prose
// field into fragments; splitting on neither collapsed a list into one blob.
const splitList = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitList)
  const text = `${value}`
  const parts = text.includes(";") ? text.split(";") : text.split(",")
  return parts.map((entry) => compactWhitespace(entry)).filter(Boolean)
}

// A decision is a sentence, and a sentence contains commas. Splitting it the
// way a doctype list is split turned "stored in integer cents, never as a
// float, so no rounding can accumulate" into three decisions, one of which was
// the fragment "never as a float". The rule a reader needs is the whole
// sentence, so prose separates on semicolons like every other sentence field
// in this CLI.
const splitSentences = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitSentences)
  return `${value}`.split(";").map((entry) => compactWhitespace(entry)).filter(Boolean)
}

const kebab = (value, fallback = "business-logic") => {
  const id = compactWhitespace(value).toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return idPattern.test(id) ? id : fallback
}

export const businessLogicContractPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/business-logic/${id}.json`)

export const buildBusinessLogicContract = ({ id, prompt, trigger, inputs, outputs, decisions, services, doctypes, proof, proofRequired = true, visibleOutputs, hiddenDetails } = {}) => {
  const normalizedPrompt = compactWhitespace(prompt)
  if (!normalizedPrompt) throw new Error("business logic contract requires --prompt.")
  const outputRows = splitList(outputs).map((output) => ({
    id: kebab(output, "output"),
    label: output,
    visibility: splitList(visibleOutputs).includes(output) ? "frontend-visible" : "backend-owned",
  }))
  return {
    schemaVersion: 1,
    id: kebab(id ?? normalizedPrompt.split(" ").slice(0, 5).join(" "), "business-logic"),
    prompt: normalizedPrompt,
    responsibility: "Describe business logic as inputs, outputs, trigger, decision, backend handoff, proof, and frontend visibility before implementation.",
    trigger: compactWhitespace(trigger) || "TODO: define what starts this logic",
    inputs: splitList(inputs).map((input) => ({
      id: kebab(input, "input"),
      label: input,
      source: "doctype-field-or-user-action",
    })),
    outputs: outputRows.length ? outputRows : [{
      id: "computed-output",
      label: "Computed output",
      visibility: "frontend-visible",
    }],
    decisions: splitSentences(decisions).map((decision) => ({
      id: kebab(decision, "decision"),
      rule: decision,
      owner: "backend-service",
    })),
    backend: {
      doctypes: splitList(doctypes),
      services: splitList(services),
      handoff: "Frappe DocType controllers and whitelisted services own validation, state changes, calculations, and audit events.",
    },
    frontend: {
      visibleOutputs: splitList(visibleOutputs),
      hiddenDetails: splitList(hiddenDetails).length ? splitList(hiddenDetails) : ["calculation internals", "permission checks", "audit append details"],
      rule: "Only essential outputs and actions are exposed; backend logic remains hidden from normal workflow UI.",
    },
    proof: {
      workbookId: proof ? kebab(proof, "logic-proof") : null,
      required: Boolean(proofRequired),
      handoff: proofRequired
        ? "Create or review the proof workbook before coding calculations or optimization behavior."
        : "No proof workbook is required for this workflow contract yet; add one before coding calculations or optimization behavior.",
    },
  }
}

export const validateBusinessLogicContract = (contract) => {
  const errors = []
  if (contract?.schemaVersion !== 1) errors.push("business logic: schemaVersion must be 1")
  if (!idPattern.test(contract?.id ?? "")) errors.push(`Invalid business logic id: ${contract?.id}`)
  if (!contract?.prompt) errors.push(`${contract?.id ?? "business logic"}: prompt is required`)
  if (!contract?.trigger || contract.trigger.startsWith("TODO")) errors.push(`${contract?.id}: trigger must be defined`)
  for (const section of ["inputs", "outputs", "decisions"]) {
    if (!Array.isArray(contract?.[section])) errors.push(`${contract?.id}: ${section} must be an array`)
  }
  if (!contract?.inputs?.length) errors.push(`${contract?.id}: at least one input is required`)
  if (!contract?.outputs?.length) errors.push(`${contract?.id}: at least one output is required`)
  for (const input of contract?.inputs ?? []) {
    if (!idPattern.test(input.id ?? "")) errors.push(`${contract.id}: invalid input id ${input.id}`)
    if (!input.label || !input.source) errors.push(`${contract.id}: input ${input.id} needs label and source`)
  }
  for (const output of contract?.outputs ?? []) {
    if (!idPattern.test(output.id ?? "")) errors.push(`${contract.id}: invalid output id ${output.id}`)
    if (!new Set(["frontend-visible", "backend-owned"]).has(output.visibility)) errors.push(`${contract.id}: output ${output.id} has invalid visibility`)
  }
  if (!Array.isArray(contract?.backend?.doctypes)) errors.push(`${contract?.id}: backend.doctypes must be an array`)
  if (!Array.isArray(contract?.backend?.services) || !contract.backend.services.length) errors.push(`${contract?.id}: backend.services requires at least one service`)
  if (!contract?.frontend?.rule) errors.push(`${contract?.id}: frontend visibility rule is required`)
  if (contract?.proof?.required && !contract.proof.workbookId) errors.push(`${contract?.id}: proof.workbookId is required when proof is required`)
  return errors
}

export const validateBusinessLogicPrinciples = (contract, catalogue) => (
  validatePrincipleDecision(contract?.principleDecision, catalogue)
)

export const saveBusinessLogicContract = async (projectRoot, contract, { force = false } = {}) => {
  const principles = await loadPrinciples(projectRoot)
  const principleContext = resolvePrincipleContext(
    { station: "business-logic", artifact: "logic", responsibility: contract.responsibility },
    principles,
  )
  const completeContract = {
    ...contract,
    principleDecision: {
      station: "business-logic",
      artifact: "logic",
      responsibility: "Make domain truth, authorization, transactions, idempotency, audit, and external adapters explicit before implementation.",
      sections: principleContext.sections,
      decisions: (contract.decisions ?? []).map((decision) => decision.rule).length
        ? contract.decisions.map((decision) => decision.rule)
        : principleContext.systemInvariants,
      rejectedAlternatives: principleContext.rejectionConditions,
      systemExpression: {
        sourceOfTruth: "backend DocTypes and immutable business records",
        transactionOwner: "Frappe controllers and whitelisted services",
        proofOwner: contract.proof?.workbookId ? `.desyium/proofs/${contract.proof.workbookId}` : "focused backend tests",
      },
      validation: principleContext.validationPrompts,
      revisitCondition: "The domain source of truth, authorization model, external adapter, or transaction boundary changes.",
      principleRoutes: principleContext.routes,
      appliedInvariants: principleContext.systemInvariants,
      rejectionChecks: principleContext.rejectionConditions,
      validationPrompts: principleContext.validationPrompts,
    },
  }
  const errors = [
    ...validateBusinessLogicContract(completeContract),
    ...validateBusinessLogicPrinciples(completeContract, principles),
  ]
  if (errors.length) throw new Error(errors.join("\n"))
  const path = businessLogicContractPath(projectRoot, completeContract.id)
  if (await exists(path) && !force) throw new Error(`Business logic contract already exists: ${completeContract.id}. Pass --force to replace it.`)
  await writeJson(path, completeContract)
  return path
}

export const loadBusinessLogicContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/business-logic")
  if (!await exists(root)) return []
  const files = (await readdir(root)).filter((name) => name.endsWith(".json")).sort()
  return Promise.all(files.map(async (name) => ({ name, contract: await readJson(resolve(root, name)) })))
}

// endregion BUSINESS LOGIC CONTRACTS
