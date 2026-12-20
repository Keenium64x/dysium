import { mkdir, readdir, writeFile } from "node:fs/promises"
import { basename, resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region BUSINESS-LOGIC PROOF WORKBOOK
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
// A name list separates on commas. An expression and a scenario do not: a
// formula contains commas as arguments and a scenario contains them between its
// input values. `--formulas "shortfall=max(0, needed - available)"` became the
// two broken formulas "shortfall=max(0" and "needed - available)", and
// `--scenarios "covered|needed=100,available=120|shortfall=0|no move"` split
// mid-scenario and produced a second scenario named `available-120`. A proof
// workbook exists to get arithmetic right before it becomes code, so a splitter
// that mangles the arithmetic defeats the station entirely.
//
// Semicolon first, like business-logic.mjs and principles.mjs.
const splitList = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitList)
  const text = `${value}`
  const parts = text.includes(";") ? text.split(";") : text.split(",")
  return parts.map((entry) => compactWhitespace(entry)).filter(Boolean)
}

// Expressions and scenarios never split on a comma at all, because a comma
// inside one is syntax rather than a delimiter.
const splitExpressions = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitExpressions)
  return `${value}`.split(";").map((entry) => compactWhitespace(entry)).filter(Boolean)
}

// Scenario fields may themselves contain semicolon-separated input values.
// Prefer arrays/newlines; retain legacy separators only before another complete
// four-column row, never in the middle of this row's inputs or decision.
const splitScenarios = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitScenarios)
  const text = `${value}`
  if (!text.includes("|")) return splitExpressions(text)
  const rows = []
  for (const line of text.split(/\r?\n/)) {
    let start = 0, columns = 0
    for (let index = 0; index < line.length; index++) {
      if (line[index] === "|") columns++
      if (line[index] === ";" && columns >= 3 && /^\s*[^|;\r\n]+\|/.test(line.slice(index + 1))) {
        rows.push(line.slice(start, index)); start = index + 1; columns = 0
      }
    }
    rows.push(line.slice(start))
  }
  return rows.map(compactWhitespace).filter(Boolean)
}

const kebab = (value, fallback = "proof-workbook") => {
  const id = compactWhitespace(value).toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return idPattern.test(id) ? id : fallback
}

const csvEscape = (value) => {
  const text = `${value ?? ""}`
  return /[",\n\r]/.test(text) ? `"${text.replaceAll("\"", "\"\"")}"` : text
}

const csv = (headers, rows) => `${headers.join(",")}\n${rows.map((row) => headers.map((header) => csvEscape(row[header])).join(",")).join("\n")}\n`

export const proofWorkbookRoot = (projectRoot, id) => resolveInside(projectRoot, `.desyium/proofs/${id}`)
export const proofWorkbookContractPath = (projectRoot, id) => resolve(proofWorkbookRoot(projectRoot, id), "contract.json")

const defaultInputs = (items) => items.length ? items : ["primary-input", "secondary-input"]
const defaultOutputs = (items) => items.length ? items : ["computed-output"]
const defaultFormulas = (items, outputs) => items.length ? items : outputs.map((output) => `${output}=TODO`)
const defaultScenarios = (items) => items.length ? items : ["happy-path", "edge-case"]
const parseScenario = (scenario) => {
  const [name, inputValues, expectedOutputs, decision] = scenario.split("|").map(compactWhitespace)
  return {
    name: kebab(name, "scenario"),
    inputValues: inputValues || "TODO",
    expectedOutputs: expectedOutputs || "TODO",
    decision: decision || "TODO",
  }
}

export const buildProofWorkbookContract = ({ id, prompt, inputs, outputs, formulas, scenarios } = {}) => {
  const workbookId = kebab(id ?? prompt, "logic-proof")
  const inputRows = defaultInputs(splitList(inputs)).map((name) => ({
    name: kebab(name, "input"),
    label: compactWhitespace(name),
    source: "doctype-field-or-user-entry",
    example: "TODO",
    notes: "Define where this value comes from before coding the calculation.",
  }))
  const outputRows = defaultOutputs(splitList(outputs)).map((name) => ({
    name: kebab(name, "output"),
    label: compactWhitespace(name),
    destination: "frontend-visible-output-or-backend-record",
    expected: "TODO",
    notes: "Define who needs to see this output and why.",
  }))
  const suppliedFormulas = splitExpressions(formulas)
  const formulaRows = defaultFormulas(suppliedFormulas, outputRows.map((output) => output.name)).map((formula) => {
    const output = kebab(formula.split("=")[0], "computed-output")
    return {
      name: output,
      expression: compactWhitespace(formula),
      inputs: inputRows.filter((input) => formula.includes(input.label)).map((input) => input.name).join(";"),
      output,
      proofStatus: suppliedFormulas.length ? "specified" : "draft",
    }
  })
  const scenarioRows = defaultScenarios(splitScenarios(scenarios)).map(parseScenario)
  return {
    schemaVersion: 1,
    id: workbookId,
    prompt: compactWhitespace(prompt),
    responsibility: "Prove business logic, calculations, and input-output behavior before backend implementation.",
    format: "csv-workbook",
    sheets: {
      inputs: inputRows,
      outputs: outputRows,
      formulas: formulaRows,
      scenarios: scenarioRows,
    },
    handoff: {
      next: "Use this proof to write the backend service, DocType fields, frontend-visible outputs, and validation tests.",
      frontendRule: "Expose only the outputs and actions users need; keep backend calculation details out of the main interface.",
    },
  }
}

export const validateProofWorkbookContract = (contract) => {
  const errors = []
  if (!idPattern.test(contract?.id ?? "")) errors.push(`Invalid proof workbook id: ${contract?.id}`)
  if (contract?.schemaVersion !== 1) errors.push(`${contract?.id ?? "proof"}: schemaVersion must be 1`)
  if (!contract?.responsibility) errors.push(`${contract?.id}: responsibility is required`)
  for (const sheet of ["inputs", "outputs", "formulas", "scenarios"]) {
    if (!Array.isArray(contract?.sheets?.[sheet]) || !contract.sheets[sheet].length) errors.push(`${contract?.id}: ${sheet} sheet requires rows`)
  }
  for (const row of contract?.sheets?.inputs ?? []) {
    if (!idPattern.test(row.name ?? "")) errors.push(`${contract.id}: invalid input row name ${row.name}`)
    if (!row.label) errors.push(`${contract.id}: input ${row.name} label is required`)
  }
  for (const row of contract?.sheets?.outputs ?? []) {
    if (!idPattern.test(row.name ?? "")) errors.push(`${contract.id}: invalid output row name ${row.name}`)
    if (!row.destination) errors.push(`${contract.id}: output ${row.name} destination is required`)
  }
  for (const row of contract?.sheets?.formulas ?? []) {
    if (!idPattern.test(row.name ?? "")) errors.push(`${contract.id}: invalid formula row name ${row.name}`)
    if (!row.expression) errors.push(`${contract.id}: formula ${row.name} expression is required`)
    if (!row.output) errors.push(`${contract.id}: formula ${row.name} output is required`)
    if (!(contract?.sheets?.outputs ?? []).some((output) => output.name === row.output)) errors.push(`${contract.id}: formula ${row.name} references undeclared output ${row.output}`)
  }
  return errors
}

export const saveProofWorkbook = async (projectRoot, contract, { force = false } = {}) => {
  const errors = validateProofWorkbookContract(contract)
  if (errors.length) throw new Error(errors.join("\n"))
  const root = proofWorkbookRoot(projectRoot, contract.id)
  if (await exists(proofWorkbookContractPath(projectRoot, contract.id)) && !force) throw new Error(`Proof workbook already exists: ${contract.id}. Pass --force to replace it.`)
  await mkdir(root, { recursive: true })
  await writeJson(proofWorkbookContractPath(projectRoot, contract.id), contract)
  await writeFile(resolve(root, "inputs.csv"), csv(["name", "label", "source", "example", "notes"], contract.sheets.inputs), "utf8")
  await writeFile(resolve(root, "outputs.csv"), csv(["name", "label", "destination", "expected", "notes"], contract.sheets.outputs), "utf8")
  await writeFile(resolve(root, "formulas.csv"), csv(["name", "expression", "inputs", "output", "proofStatus"], contract.sheets.formulas), "utf8")
  await writeFile(resolve(root, "scenarios.csv"), csv(["name", "inputValues", "expectedOutputs", "decision"], contract.sheets.scenarios), "utf8")
  return {
    id: contract.id,
    root,
    files: ["contract.json", "inputs.csv", "outputs.csv", "formulas.csv", "scenarios.csv"].map((name) => resolve(root, name)),
  }
}

export const loadProofWorkbookContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/proofs")
  if (!await exists(root)) return []
  const dirs = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const contracts = []
  for (const dir of dirs) {
    const path = proofWorkbookContractPath(projectRoot, dir)
    if (await exists(path)) contracts.push({ id: dir, name: basename(path), contract: await readJson(path) })
  }
  return contracts
}

// endregion BUSINESS-LOGIC PROOF WORKBOOK
