import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import { appPackage, declareLibraries, GENERATED, runtimeMethod, runtimePath, runtimeProblems, writeRuntime } from "./app-runtime.mjs"
import { calculationMethods, columnsOwed, snakeName } from "./calculation-plan.mjs"
import { findDoctype, pascalFromId } from "./form-scaffold.mjs"
import { connectors } from "./machine.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region CALCULATIONS MADE BY COMMAND
// =============================================================================
//
// `desyium calculation make <id>`: the method, the records it reads and the
// screen that shows its answer. The app gets its own copy of the methods it
// uses, with their published answers, so it needs neither this computer nor
// the quant app. A project describes which records; it writes no mathematics.

const list = (value) => Array.isArray(value) ? value : []
const hashOf = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16)
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const quantOf = () => connectors(JSON.parse(readFileSync(new URL("../catalogue/library.json", import.meta.url), "utf8"))).quant ?? { python: process.env.DESYIUM_QUANT_PYTHON ?? "", homes: [] }

// The quant app on this computer. DESYIUM_QUANT_HOME names another copy.
export function quantHome() {
  const quant = quantOf()
  const home = [process.env.DESYIUM_QUANT_HOME, ...quant.homes].filter(Boolean).find((path) => existsSync(join(path, "dysium_quant/carry.py")))
  return home && existsSync(quant.python) ? { home, python: quant.python } : null
}
function askQuant(args, what) {
  const found = quantHome()
  if (!found) throw new Error(`The quant app is not on this computer, so ${what}. It is looked for at ${quantOf().homes.join(" and ") || "the folders named under quant in ~/.desyium/config.json, and none is"}.`)
  const done = spawnSync(found.python, ["-W", "ignore", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 900_000, env: { ...process.env, PYTHONPATH: found.home, PYTHONDONTWRITEBYTECODE: "1" } })
  if (done.status !== 0) throw new Error(done.stderr.trim().split("\n").at(-1) || "The quant app did not answer.")
  return JSON.parse(done.stdout.trim().split("\n").at(-1))
}
export const chooseMethod = (need, limit = 6) => askQuant(["-c", "import json, sys; from dysium_quant.connector import choose; print(json.dumps(choose(sys.argv[1], int(sys.argv[2])), default=str))", need, String(limit)], "a method cannot be chosen by meaning").methods
export const readForms = () => askQuant(["-m", "dysium_quant.carry", "--forms"], "what each method takes cannot be read")
const carry = (keys) => askQuant(["-m", "dysium_quant.carry", ...keys], "its methods cannot be brought into this project")

export function formOf(key) {
  const form = calculationMethods()[key]
  if (!form) throw new Error(`There is no method "${key}" that runs. Find one: desyium calculation choose "what you need"`)
  return form
}

// ---------------------------------------------------------------------------
// Which field is which column
// ---------------------------------------------------------------------------
const KINDS = { date: ["Date", "Datetime"], number: ["Int", "Float", "Currency", "Percent", "Duration", "Rating", "Check"], text: ["Data", "Link", "Select", "Dynamic Link", "Small Text", "Autocomplete", "Date", "Datetime"] }
const ALIKE = [["value", "qty", "quantity", "amount", "total", "sold", "demand", "sales", "count", "units"], ["day", "date", "when", "posted", "on", "time"], ["item", "product", "sku", "article", "name"], ["price", "rate", "cost", "fee"], ["duration", "hours", "minutes", "days", "length"], ["customer", "client", "account"], ["place", "site", "location", "warehouse", "stop"]]
const alike = (column, field) => { const parts = (name) => name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), one = parts(column), two = parts(field)
  return (column === field ? 8 : 0) + one.filter((word) => two.includes(word)).length * 3 + (ALIKE.some((group) => one.some((word) => group.includes(word)) && two.some((word) => group.includes(word))) ? 2 : 0) }
const readDoctype = (root, name) => { const path = findDoctype(root, name); return path ? JSON.parse(readFileSync(path, "utf8")) : null }

// A doctype's own fields and, through its tables, the fields of their rows.
function fieldsOf(root, record) {
  return list(record.fields).filter((field) => field.fieldname).flatMap((field) => {
    if (field.fieldtype !== "Table") return [{ name: field.fieldname, type: field.fieldtype }]
    const child = readDoctype(root, field.options)
    return list(child?.fields).filter((row) => row.fieldname).map((row) => ({ name: `${field.fieldname}.${row.fieldname}`, type: row.fieldtype }))
  }).concat([{ name: "name", type: "Data" }, { name: "creation", type: "Datetime" }, { name: "modified", type: "Datetime" }])
}

// Each column takes the closest field of its own kind; what is far is left to a person.
export function deriveFields(root, columns, doctype) {
  const record = readDoctype(root, doctype)
  if (!record) throw new Error(`No doctype "${doctype}" was found in this project. Say its fields too: --data "history=${doctype}(day:posting_date, value:qty)".`)
  const taken = new Set(), fields = {}
  for (const column of columns.filter((row) => row.name !== "*")) {
    const ranked = fieldsOf(root, record).filter((field) => list(KINDS[column.kind]).includes(field.type) && !taken.has(field.name)).map((field) => ({ ...field, score: alike(column.name, field.name) - (["creation", "modified", "name"].includes(field.name) ? 1.5 : 0) })).sort((a, b) => b.score - a.score)
    const only = ranked.filter((field) => !["creation", "modified", "name"].includes(field.name))
    const best = ranked[0]?.score > 0 ? ranked[0] : !column.optional && only.length === 1 ? only[0] : null
    if (best) { fields[column.name] = best.name; taken.add(best.name) }
  }
  return fields
}

// "history=Sale(day:sold_on, value:items.qty); stock=Bin"
export function dataFromLine(line) {
  const out = {}
  for (const part of `${line}`.split(";").map((row) => row.trim()).filter(Boolean)) {
    const [, table, doctype, fields] = /^([a-z_][a-z0-9_]*)\s*=\s*([^()]+?)\s*(?:\(([^)]*)\))?$/i.exec(part) ?? []
    if (!table) throw new Error(`"${part}" is not a table: write history=Sale(day:sold_on, value:qty).`)
    out[table] = { doctype, ...(fields === undefined ? {} : { fields: Object.fromEntries(fields.split(",").map((row) => row.split(":").map((word) => word.trim())).filter(([column, field]) => column && field)) }) }
  }
  return out
}

// ---------------------------------------------------------------------------
// The description, from a line of options or from the plan
// ---------------------------------------------------------------------------
export function describeCalculation({ projectRoot, id, method, need, doctype = null, data = null, settings = {}, ask = null }) {
  const form = formOf(method), tables = Object.keys(form.columns)
  const given = data ?? (doctype ? { [tables[0]]: { doctype } } : {})
  if (doctype && !tables.length) throw new Error(`${form.name} takes only settings, so it reads no doctype.`)
  return { id, need: need ?? form.example_need, method, name: form.name,
    data: Object.fromEntries(Object.entries(given).map(([table, source]) => [table, { ...source, fields: source.fields ?? deriveFields(projectRoot, form.columns[table] ?? [], source.doctype) }])),
    settings, ask: ask ?? form.settings.map((row) => row.name) }
}

// The unit says it in the plan's words; the records have their field names.
export function calculationFromPlan(row, doctypes) {
  const form = formOf(row.method)
  return { id: row.id, need: row.need, method: row.method, name: form.name, ...(row.because ? { because: row.because } : {}),
    data: Object.fromEntries(Object.entries(row.data ?? {}).map(([table, source]) => { const planned = list(doctypes).find((entry) => entry.id === source.doctype)
      return [table, { doctype: planned?.frappeName ?? planned?.name ?? source.doctype, fields: Object.fromEntries(Object.entries(source.fields ?? {}).map(([column, field]) => [column, snakeName(field)])), ...(source.filters ? { filters: source.filters } : {}) }] })),
    settings: row.settings ?? {}, ask: row.ask ?? form.settings.map((entry) => entry.name) }
}

export function calculationIssues(projectRoot, spec) {
  const form = calculationMethods()[spec.method]
  if (!form) return [`There is no method "${spec.method}" that runs.`]
  const issues = columnsOwed(form, spec.data).map((text) => `${text[0].toUpperCase()}${text.slice(1)}.`)
  const unknown = (name) => !form.settings.some((row) => row.name === name)
  for (const name of [...Object.keys(spec.settings ?? {}), ...list(spec.ask), ...Object.keys(spec.settings_from?.fields ?? {})]) if (unknown(name)) issues.push(`${form.name} has no setting ${name}.`)
  for (const row of form.settings) if (row.kind === "choice" && spec.settings?.[row.name] !== undefined && !row.choices.includes(spec.settings[row.name])) issues.push(`${row.name} is one of ${row.choices.join(", ")}.`)
  for (const source of [...Object.values(spec.data ?? {}), ...(spec.settings_from ? [spec.settings_from] : [])]) {
    const record = readDoctype(projectRoot, source.doctype)
    if (!record) continue // another app's, such as ERPNext: the site answers for it
    const names = new Set(["owner", "modified_by", "docstatus", ...fieldsOf(projectRoot, record).map((field) => field.name)]), links = new Set(list(record.fields).filter((field) => field.fieldtype === "Link" || field.fieldtype === "Table" && !readDoctype(projectRoot, field.options)).map((field) => field.fieldname))
    for (const field of Object.values(source.fields ?? {})) if (!names.has(field) && !links.has(`${field}`.split(".")[0])) issues.push(`${source.doctype} has no field "${field}".`)
  }
  return issues
}

const folderOf = (config) => `${config.paths.source}/calculations`
const pathsOf = (root, config, id) => ({ spec: resolveInside(root, `${folderOf(config)}/${id}.calculation.json`), vue: resolveInside(root, `${folderOf(config)}/${pascalFromId(id)}Calculation.vue`) })

const renderCalculation = (spec, method) => `<!-- @generated by desyium from ${spec.id}.calculation.json. Change that file, then run: desyium calculation make ${spec.id} -->
<script setup>
import { SystemCalculation } from "@/desyium"
import { frappeCalculation } from "@/components/desyium/calculation/frappe-calculations.js"

// <${pascalFromId(spec.id)}Calculation :given="{ item: row.name }" @answered="use" /> beside the decision it serves.
defineProps({ given: { type: Object, default: () => ({}) } })
const emit = defineEmits(["answered"])
const calculate = frappeCalculation("${method}", "${spec.id}")
</script>

<template>
  <SystemCalculation :calculate="calculate" :given="given" @answered="emit('answered', $event)" />
</template>
`

export function buildCalculation({ projectRoot, config, id, described = null, appPath = null }) {
  if (!idPattern.test(id ?? "")) throw new Error(`"${id}" is not a calculation id: use small letters and dashes, like order-size.`)
  const app = appPackage(projectRoot, { appPath })
  if (!app) throw new Error("There is no Frappe app beside this project to keep the method in. Place SystemCalculation from @/desyium and give it your own calculate function.")
  const paths = pathsOf(projectRoot, config, id), existed = existsSync(paths.spec)
  if (!existed && !described) throw new Error(`There is no calculation ${id} yet. Choose its method (desyium calculation choose "what you need"), then: --method <key> --doctype "Name", or --plan.`)
  const spec = described ?? JSON.parse(readFileSync(paths.spec, "utf8"))
  return { id, app, paths, spec, existed, derived: Boolean(described), issues: calculationIssues(projectRoot, spec), vue: renderCalculation(spec, runtimeMethod(app, "calculation.calculate")) }
}

// The copy in the app carries the labels the screen asks with.
const served = (spec) => { const form = calculationMethods()[spec.method]
  return { ...spec, asks: form.settings.filter((row) => list(spec.ask).includes(row.name)) } }
const recordOf = (spec) => ({ [`calculations/${spec.id}.calculation.json`]: served(spec) })
const readSpecs = (root, config) => { const folder = resolveInside(root, folderOf(config))
  return existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".calculation.json")).sort().map((name) => JSON.parse(readFileSync(join(folder, name), "utf8"))) : [] }

// The method files, under the app's own name.
function engineFiles(app, carried) {
  return Object.fromEntries(Object.entries(carried.files).map(([path, text]) => { const own = text.replaceAll("dysium_quant.engine", `${app.name}.dysium.quant`); return [`quant/${path}`, `${GENERATED} ${hashOf(own)}\n${own}`] }))
}
const carriedPath = (app) => runtimePath(app, "quant", "carried.json")
const readCarried = (app) => existsSync(carriedPath(app)) ? JSON.parse(readFileSync(carriedPath(app), "utf8")) : null

export async function writeCalculations({ projectRoot, config, calculations, force = false }) {
  const { app } = calculations[0]
  for (const one of calculations) {
    if (one.issues.length) throw new Error(`${one.id} cannot be built yet:\n${one.issues.map((row) => `  ${row}`).join("\n")}`)
    if (one.existed && one.derived && readFileSync(one.paths.spec, "utf8") !== `${JSON.stringify(one.spec, null, 2)}\n` && !force) throw new Error(`${relative(projectRoot, one.paths.spec)} already exists and differs. Run desyium calculation make ${one.id} to build from it, or pass --force to describe it again.`)
  }
  // Every calculation of this app shares one copy of the methods it uses.
  const specs = new Map([...readSpecs(projectRoot, config), ...calculations.map((one) => one.spec)].map((spec) => [spec.id, spec]))
  const carried = carry([...new Set([...specs.values()].map((spec) => spec.method))].sort()), files = engineFiles(app, carried)
  const record = { methods: carried.methods, libraries: carried.libraries, files: Object.fromEntries(Object.entries(files).map(([path, text]) => [path, hashOf(text)])) }
  const backend = await writeRuntime(projectRoot, app, ["calculation"], { ...files, "quant/carried.json": record, ...Object.assign({}, ...[...specs.values()].map(recordOf)) })
  const written = []
  for (const one of calculations) {
    await mkdir(dirname(one.paths.spec), { recursive: true })
    await writeFile(one.paths.spec, `${JSON.stringify(one.spec, null, 2)}\n`, "utf8"); await writeFile(one.paths.vue, one.vue, "utf8")
    written.push({ id: one.id, spec: relative(projectRoot, one.paths.spec), vue: relative(projectRoot, one.paths.vue) })
  }
  return { written, backend, libraries: carried.libraries, package: await declareLibraries(app, carried.libraries), method: runtimeMethod(app, "calculation.calculate"), folder: relative(projectRoot, runtimePath(app)), app: app.name }
}

export function checkCalculations(projectRoot, config, only = null) {
  const ids = only ? [only] : readSpecs(projectRoot, config).map((spec) => spec.id)
  return ids.map((id) => {
    let one; try { one = buildCalculation({ projectRoot, config, id }) } catch (error) { return { id, errors: [error.message] } }
    const command = `desyium calculation make ${id}`
    if (one.issues.length) return { id, errors: one.issues }
    const errors = runtimeProblems(projectRoot, one.app, ["calculation"], recordOf(one.spec), command), carried = readCarried(one.app)
    if (!carried?.methods?.[one.spec.method]) errors.push(`This app does not hold ${one.spec.name}: run ${command}`)
    for (const [path, hash] of Object.entries(carried?.files ?? {})) { const file = runtimePath(one.app, path), now = existsSync(file) ? hashOf(readFileSync(file, "utf8")) : null
      if (now !== hash) errors.push(`${relative(projectRoot, file)} ${now ? "was changed by hand, so its published answers prove nothing" : "is missing"}: run ${command}`) }
    if (!existsSync(one.paths.vue) || readFileSync(one.paths.vue, "utf8") !== one.vue) errors.push(`${relative(projectRoot, one.paths.vue)} is not what its description builds: run ${command}`)
    return { id, errors }
  })
}

// endregion CALCULATIONS MADE BY COMMAND
