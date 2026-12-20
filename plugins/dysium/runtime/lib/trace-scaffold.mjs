import { existsSync, readdirSync, readFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { appPackage, runtimeMethod, runtimePath, runtimeProblems, writeRuntime } from "./app-runtime.mjs"
import { findDoctype, formIdOf, pascalFromId } from "./form-scaffold.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region TRACES FROM A DOCTYPE
// =============================================================================
//
// `desyium trace make <id> --doctype "X"`: the record's own links say what led
// to it and what it touches, its history says what was done. The project
// corrects the description; nobody lays out a graph or walks records by hand.

const list = (value) => Array.isArray(value) ? value : []
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
// A link whose name says this record came out of that one.
const CAUSE = /(^|_)(source|origin|cause|reason|raised|parent|against|based|from|reference|triggered|caused|made_from|order|request|quotation|quote|booking|delivery|incident|problem|case|alert|issue)(_|$)/
// Whose system this is says nothing about why one thing is so.
const HOUSE = /^(organisation|organization|company|tenant|account_owner|naming_series)$/
// A table of the record's own that is its trail: each row has a day and what happened.
const TRAIL = /trail|event|log|history|step|activity|timeline|update/
const TONES = { bad: /overdue|fail|reject|lost|urgent|missing|missed|critical|serious|blocked|breach|error/i, warn: /open|pending|waiting|await|draft|hold|review|progress|late|due|unpaid|partial/i, good: /done|closed|paid|complete|resolved|approved|received|settled|delivered|sound|success/i }
const known = new Map()
const doctypePath = (root, name) => { const key = `${root}\n${name}`; if (!known.has(key)) known.set(key, findDoctype(root, name)); return known.get(key) }
const readDoctype = (path) => { try { const record = JSON.parse(readFileSync(path, "utf8")); return record.doctype === "DocType" ? record : null } catch { return null } }

function appDoctypes(app) {
  const found = [], walk = (dir, depth) => {
    let rows = []; try { rows = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const row of rows) {
      if (!row.isDirectory() || ["node_modules", "public", "__pycache__", "dysium"].includes(row.name) || row.name.startsWith(".")) continue
      const path = join(dir, row.name), record = dir.endsWith("/doctype") && existsSync(join(path, `${row.name}.json`)) ? readDoctype(join(path, `${row.name}.json`)) : null
      if (record) found.push(record); else if (depth < 6) walk(path, depth + 1)
    } }
  walk(app.path, 0); return found
}

export function deriveTrace({ projectRoot, app, id, doctype }) {
  const path = doctypePath(projectRoot, doctype)
  if (!path) throw new Error(`No doctype "${doctype}" was found in this project.`)
  const record = readDoctype(path), fields = list(record.fields).filter((field) => field.fieldname && field.fieldname !== "amended_from"), names = new Set(fields.map((field) => field.fieldname))
  const stands = ["status", "state", "workflow_state", "stage"].find((name) => names.has(name)), standing = fields.find((field) => field.fieldname === stands)
  const options = `${standing?.options ?? ""}`.split("\n").map((row) => row.trim()).filter(Boolean)
  const tones = Object.fromEntries(Object.entries(TONES).map(([tone, pattern], index, all) => [tone, options.filter((row) => pattern.test(row) && !all.slice(0, index).some(([, earlier]) => earlier.test(row)))]).filter(([, values]) => values.length))
  // A field that names a doctype, and the field that names the record in it.
  const pairs = [...fields.filter((field) => field.fieldtype === "Dynamic Link" && names.has(field.options)).map((field) => ({ doctype_field: field.options, field: field.fieldname })),
    // The same pair kept as plain words: source_doctype and source_name.
    ...fields.filter((field) => /_doctype$/.test(field.fieldname) && field.fieldtype !== "Dynamic Link").flatMap((field) => { const held = [field.fieldname.replace(/_doctype$/, "_name"), field.fieldname.replace(/_doctype$/, "")].find((name) => names.has(name) && !fields.some((row) => row.fieldname === name && row.fieldtype === "Dynamic Link")); return held ? [{ doctype_field: field.fieldname, field: held }] : [] })]
  const links = fields.filter((field) => field.fieldtype === "Link" && field.options && field.options !== "DocType" && !HOUSE.test(field.fieldname))
  const causes = links.filter((field) => field.options !== "User" && CAUSE.test(field.fieldname)), touches = links.filter((field) => !causes.includes(field))
  const joined = app ? appDoctypes(app).filter((other) => !other.istable && !other.issingle).flatMap((other) => list(other.fields).flatMap((field) =>
    field.fieldtype === "Link" && field.options === record.name && !(other.name === record.name) && field.fieldname !== "amended_from" ? [{ doctype: other.name, field: field.fieldname }]
      : field.fieldtype === "Dynamic Link" ? [{ doctype: other.name, doctype_field: field.options, field: field.fieldname }] : [])) : []
  const when = fields.find((field) => ["Date", "Datetime"].includes(field.fieldtype) && /happened|date|_on$|_at$/.test(field.fieldname))?.fieldname
  const summary = fields.find((field) => ["Small Text", "Long Text", "Text"].includes(field.fieldtype) && /description|summary|reason|note|detail/.test(field.fieldname))?.fieldname
  const trail = [stands, ...fields.filter((field) => /assign|owner|due/.test(field.fieldname) && ["Link", "Date", "Datetime"].includes(field.fieldtype)).map((field) => field.fieldname)].filter(Boolean)
  const own = fields.filter((field) => field.fieldtype === "Table" && TRAIL.test(field.fieldname)).map((field) => { const path = doctypePath(projectRoot, field.options), rows = list((path && readDoctype(path))?.fields), pick = (types, pattern) => (rows.find((row) => types.includes(row.fieldtype) && pattern.test(row.fieldname)) ?? rows.find((row) => types.includes(row.fieldtype)))?.fieldname
    return { table: field.fieldname, title: pick(["Select", "Data"], /event|step|action|status|title/), sub: pick(["Small Text", "Text", "Link"], /note|reason|detail|by|actor/), when: pick(["Datetime", "Date"], /^at$|_at$|_on$|date|when/) } }).find((row) => row.title && row.when)
  return Object.fromEntries(Object.entries({
    id, doctype: record.name, title: record.title_field, summary, when, stands, tones: Object.keys(tones).length ? tones : undefined,
    came_from: [...pairs, ...causes.map((field) => ({ field: field.fieldname }))], touches: touches.map((field) => ({ field: field.fieldname })), joined,
    steps: own ?? (record.track_changes ? [...new Set(trail)] : []), next: [], routes: {},
  }).filter(([, value]) => value !== undefined))
}

const tracePaths = (root, config, id) => { const folder = `${config.paths.source}/traces`
  return { spec: resolveInside(root, `${folder}/${id}.trace.json`), vue: resolveInside(root, `${folder}/${pascalFromId(id)}Trace.vue`) } }

const renderTrace = (id, method) => `<!-- @generated by desyium from ${id}.trace.json. Change that file, then run: desyium trace make ${id} -->
<script setup>
import { computed } from "vue"
import { SystemTrace } from "@/desyium"
import { frappeTrace } from "@/components/desyium/trace/frappe-traces.js"

// <${pascalFromId(id)}Trace v-model:open="tracing" :name="row.name" @go="router.push" @act="doIt" />
const props = defineProps({
  name: { type: String, required: true },
  open: { type: Boolean, default: true },
  as: { type: String, default: "sheet" },
  icons: { type: Object, default: () => ({}) },
})
const emit = defineEmits(["update:open", "go", "act"])
const read = frappeTrace("${method}", "${id}")
const load = computed(() => { const name = props.name; return () => read(name) })
</script>

<template>
  <SystemTrace :load="load" :open="open" :as="as" :icons="icons" @update:open="emit('update:open', $event)" @go="(to, node) => emit('go', to, node)" @act="(action, node) => emit('act', action, node)" />
</template>
`

export function traceIssues(projectRoot, spec) {
  const path = doctypePath(projectRoot, spec.doctype ?? ""), record = path ? readDoctype(path) : null
  if (!record) return [`There is no doctype "${spec.doctype}" in this project.`]
  const names = new Set(["name", "owner", "creation", "modified", "modified_by", "docstatus", ...list(record.fields).map((field) => field.fieldname)]), wrong = (about, name) => name && !names.has(name) ? [`${about} names "${name}", which ${spec.doctype} does not have.`] : []
  return [...["title", "sub", "summary", "when", "stands"].flatMap((key) => wrong(key, spec[key])), ...[...list(spec.came_from), ...list(spec.touches)].flatMap((row) => [...wrong("A link", row.field), ...wrong("A link", row.doctype_field)]),
    ...(Array.isArray(spec.steps) ? spec.steps.flatMap((name) => wrong("steps", name)) : wrong("steps", spec.steps?.table)), ...list(spec.next).flatMap((row) => [...(row.label ? [] : ["A next step has no label."]), ...wrong("A next step", row.when?.field)]),
    ...list(spec.joined).flatMap((row) => { const other = doctypePath(projectRoot, row.doctype), held = other && readDoctype(other); return !held ? [`joined names "${row.doctype}", which is not in this project.`] : held.fields.some((field) => field.fieldname === row.field) ? [] : [`joined: ${row.doctype} has no field "${row.field}".`] })]
}

export function buildTrace({ projectRoot, config, id, doctype = null, appPath = null }) {
  if (!idPattern.test(id ?? "")) throw new Error(`"${id}" is not a trace id: use small letters and dashes, like stock-alert.`)
  const app = appPackage(projectRoot, { appPath })
  if (!app) throw new Error("There is no Frappe app beside this project to walk records in. Place SystemTrace from @/desyium and give it the trace itself: desyium trace standard.")
  const paths = tracePaths(projectRoot, config, id), existed = existsSync(paths.spec)
  if (!existed && !doctype) throw new Error(`There is no trace ${id} yet. Say what it is about: --doctype "Name".`)
  const spec = existed && !doctype ? JSON.parse(readFileSync(paths.spec, "utf8")) : deriveTrace({ projectRoot, app, id, doctype })
  return { id, app, paths, spec, existed, derived: Boolean(doctype), issues: traceIssues(projectRoot, spec), vue: renderTrace(id, runtimeMethod(app, "trace.trace")) }
}

export async function writeTrace({ projectRoot, trace, force = false }) {
  if (trace.issues.length) throw new Error(`This trace cannot be built yet:\n${trace.issues.map((row) => `  ${row}`).join("\n")}`)
  const text = `${JSON.stringify(trace.spec, null, 2)}\n`
  if (trace.existed && trace.derived && readFileSync(trace.paths.spec, "utf8") !== text && !force) throw new Error(`${relative(projectRoot, trace.paths.spec)} already exists and differs. Run desyium trace make ${trace.id} to build from it, or pass --force to describe it again.`)
  await mkdir(dirname(trace.paths.spec), { recursive: true })
  await writeFile(trace.paths.spec, text, "utf8"); await writeFile(trace.paths.vue, trace.vue, "utf8")
  const backend = await writeRuntime(projectRoot, trace.app, ["trace"], { [`traces/${trace.id}.trace.json`]: trace.spec })
  return { spec: relative(projectRoot, trace.paths.spec), vue: relative(projectRoot, trace.paths.vue), backend, method: runtimeMethod(trace.app, "trace.trace"), folder: relative(projectRoot, runtimePath(trace.app)) }
}

export function checkTraces(projectRoot, config, only = null) {
  const folder = resolveInside(projectRoot, `${config.paths.source}/traces`)
  const ids = only ? [only] : existsSync(folder) ? readdirSync(folder).filter((name) => name.endsWith(".trace.json")).map((name) => name.slice(0, -".trace.json".length)) : []
  return ids.map((id) => {
    let trace; try { trace = buildTrace({ projectRoot, config, id }) } catch (error) { return { id, errors: [error.message] } }
    const errors = [...trace.issues, ...runtimeProblems(projectRoot, trace.app, ["trace"], { [`traces/${id}.trace.json`]: trace.spec }, `desyium trace make ${id}`)]
    if (!existsSync(trace.paths.vue) || readFileSync(trace.paths.vue, "utf8") !== trace.vue) errors.push(`${relative(projectRoot, trace.paths.vue)} is not what its description builds: run desyium trace make ${id}`)
    return { id, errors }
  })
}

// endregion TRACES FROM A DOCTYPE
