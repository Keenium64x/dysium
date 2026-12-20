import { readFileSync } from "node:fs"

// =============================================================================
// region WHAT A UNIT WORKS OUT
// =============================================================================
//
// the owner, 2026-12-19: "quant should be just a branch of dysium build into it
// used by default on projects and it should work automatically". So a unit
// that works something out names an established method while it is planned,
// and the plan stores the data that method takes. catalogue/calculations.json
// says what each method takes; it is written from the quant app by
// `desyium calculation sync`, so a plan is checked where quant is not installed.

const list = (value) => Array.isArray(value) ? value : []
const said = (value) => typeof value === "string" && value.trim().length > 0
export const CALCULATIONS_FILE = new URL("../catalogue/calculations.json", import.meta.url)
let shelf = null
export const calculationMethods = () => shelf ??= JSON.parse(readFileSync(CALCULATIONS_FILE, "utf8")).methods
export const snakeName = (value) => `${value ?? ""}`.trim().split(".").map((part) => part.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")).join(".")

// The words of a unit that say it works something out, or null.
export function worksOut(unit, method) {
  const words = [unit.name, unit.value, unit.flow, unit.hint, ...list(unit.facts)].filter(said).join(". ")
  for (const pattern of list(method?.calculation?.words)) { const found = new RegExp(`\\b(?:${pattern})`, "i").exec(words); if (found) return found[0] }
  return null
}

// What a method takes and this mapping does not give it. `*` takes any other column.
export function columnsOwed(form, data = {}) {
  const owed = []
  for (const [table, source] of Object.entries(data ?? {})) {
    if (!form.columns[table]) { owed.push(`${form.name} takes no table called ${table}: it takes ${Object.keys(form.columns).join(", ") || "only settings"}`); continue }
    const names = new Set(form.columns[table].map((row) => row.name)), given = Object.keys(source?.fields ?? {})
    for (const row of form.columns[table]) if (row.name !== "*" && !row.optional && !said(source?.fields?.[row.name])) owed.push(`${table} needs a field for ${row.name} (${row.kind})`)
    if (names.has("*")) { if (!given.some((name) => !names.has(name))) owed.push(`${table} needs at least one measured field beside ${[...names].filter((name) => name !== "*").join(", ")}`) }
    else for (const name of given) if (!names.has(name)) owed.push(`${table} has no column ${name}: it has ${[...names].join(", ")}`)
  }
  if (Object.keys(form.columns).length && !Object.keys(data ?? {}).length) owed.push(`it needs ${Object.entries(form.columns).map(([name, rows]) => `${name} (${rows.filter((row) => row.name !== "*" && !row.optional).map((row) => row.name).join(", ")})`).join(" and ")}, and no doctype is named for it`)
  return owed
}

// Broken references: a method, doctype or setting that does not exist.
export function calculationProblems(unit, doctypes) {
  const problems = [], seen = new Set(), known = new Map(list(doctypes).map((row) => [row.id, row]))
  for (const row of list(unit.calculations)) {
    const at = `units.${unit.id}.calculations.${row.id}`, form = calculationMethods()[row.method]
    if (seen.has(row.id)) problems.push({ path: at, message: `Calculation ${row.id} appears twice` }); seen.add(row.id)
    if (said(row.method) && !form) problems.push({ path: at, message: `There is no method ${row.method} that runs: find one with desyium calculation choose` })
    for (const source of Object.values(row.data ?? {})) if (source?.doctype && !known.has(source.doctype)) problems.push({ path: at, message: `It reads unknown doctype ${source.doctype}` })
    if (form) for (const name of [...Object.keys(row.settings ?? {}), ...list(row.ask)]) if (!form.settings.some((entry) => entry.name === name)) problems.push({ path: at, message: `${form.name} has no setting ${name}: it has ${form.settings.map((entry) => entry.name).join(", ") || "none"}` })
  }
  return problems
}

// What is still to decide before this unit can be built.
export function calculationGaps(unit, doctypes, method) {
  if (!method?.calculation) return []
  const rows = list(unit.calculations), at = `units.${unit.id}.calculations`
  if (!rows.length) {
    const word = said(unit.calculationsNone) ? null : worksOut(unit, method)
    return word ? [{ about: at, text: `${unit.name} works something out ("${word}") and no method is chosen for it`, resolve: "assume-or-ask", suggestion: `desyium calculation choose "${(said(unit.value) ? unit.value : unit.name).replaceAll('"', "'")}", then put the method on the unit as calculations; or say in calculationsNone why it needs none` }] : []
  }
  const known = new Map(list(doctypes).map((row) => [row.id, row]))
  return rows.flatMap((row) => {
    const form = calculationMethods()[row.method], gaps = [], add = (part, text) => gaps.push({ about: `${at}.${row.id}.${part}`, text: `${unit.name}: ${text}`, resolve: "assume-or-ask" })
    if (!form) return [{ about: `${at}.${row.id}.method`, text: `${unit.name}: "${row.need}" has no method chosen`, resolve: "assume-or-ask", suggestion: `desyium calculation choose "${row.need.replaceAll('"', "'")}"` }]
    if (!said(row.because)) add("because", `why ${form.name} fits "${row.need}", and what it beat, is not said`)
    for (const text of columnsOwed(form, row.data)) add("data", `${form.name} cannot run: ${text}. Store it on a doctype`)
    for (const [table, source] of Object.entries(row.data ?? {})) {
      const doctype = known.get(source?.doctype), held = new Set(list(doctype?.fields).map((field) => snakeName(field.name)))
      if (!doctype?.fields?.length) continue
      // A dotted field goes through a table or a link, which holds its own fields.
      for (const [column, field] of Object.entries(source.fields ?? {})) if (said(field) && !held.has(snakeName(field).split(".")[0]) && !["name", "creation", "modified", "owner"].includes(snakeName(field))) add("data", `${doctype.name} does not store "${field}", which ${form.name} takes as ${table} ${column}. Add the field to the doctype`)
    }
    return gaps
  })
}

// The unit's contract: what it works out, by what, from which fields.
export function calculationLogic(unit, doctypes, owner) {
  const rows = list(unit.calculations).filter((row) => calculationMethods()[row.method])
  if (!rows.length) return null
  const called = (id) => list(doctypes).find((row) => row.id === id)?.name ?? id
  return { owner, invariants: ["An answer is shown only after its method reproduces its published answers on that site", "Figures that cannot give an answer are refused in words, never guessed"],
    calculations: rows.map((row) => ({ id: row.id, expression: `${calculationMethods()[row.method].name} (${row.method}): ${row.need}`, inputs: Object.values(row.data ?? {}).flatMap((source) => Object.entries(source.fields ?? {}).map(([column, field]) => `${called(source.doctype)}.${field} as ${column}`)), units: null, rounding: "as the method reports it" })),
    transitions: [], corrections: ["A wrong answer is corrected by correcting the records it read"], sideEffects: [], auditRules: [] }
}

// endregion WHAT A UNIT WORKS OUT
