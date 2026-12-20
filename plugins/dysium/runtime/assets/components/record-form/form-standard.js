// The form standard: what makes a form good, decided once for every project.
//
// A form is described by its fields. Everything else follows from them: which
// control each field gets, how wide it is, whether the form needs headings,
// one column or two, a dialog, a side sheet or a page, and how each answer is
// checked. A project writes the fields and never the markup, so every form in
// every project is laid out and checked the same way.
//
// This file is plain JavaScript with no imports: `desyium form make` runs it
// when it writes a form, and SystemRecordForm runs the same copy in the app.
// The rules were read off the forms that already worked (a yard app's form sheet,
// a research app's record dialog, a lodge app's schema form), not invented.

export const FORM_STANDARD = Object.freeze({
  revision: 1,
  limits: { dialogFields: 6, sheetFields: 14, oneColumnFields: 4, headingsFrom: 8, choicesInView: 3, shortChoice: 8, choicesInMenu: 8, tailFrom: 16, sectionFields: 12, sections: 12 },
  rules: [
    { id: "container", rule: "Up to 6 fields open in a dialog, up to 14 in a side sheet, more than that or a table of rows on a page of its own.", because: "A dialog that scrolls hides its own end; a page for two fields loses the reader's place." },
    { id: "columns", rule: "One column up to 4 fields, then two where there is room. Long text, files and rows take the full width; a phone always reads one column.", because: "Two columns shorten a long form and only confuse a short one." },
    { id: "headings", rule: "Headings appear from 8 fields, and only where a heading gathers two or more of them.", because: "Every form that grew past a screen was given headings by hand; a heading over one field is noise." },
    { id: "tail", rule: "Past 16 fields, optional groups fold away behind their heading, and open by themselves when they hold an answer or a problem.", because: "Most people never set most optional fields." },
    { id: "choice", rule: "Up to 3 short options are all in view, up to 8 are a dropdown, more are searched. A linked record is always searched, and can be added from there.", because: "A dropdown hides what could simply be read, and nobody scrolls forty options." },
    { id: "width", rule: "A field is as wide as its answer: dates, times and numbers are never stretched across the form.", because: "The size of a box says how much belongs in it." },
    { id: "check", rule: "Each answer is checked when the person leaves it, then as they correct it. Saving takes them to the first problem.", because: "Being told off while still typing, or only after saving, are both worse." },
    { id: "message", rule: "A problem is said beside its field, in words that say what to do.", because: "A red border says no without saying why." },
    { id: "condition", rule: "A field that does not apply is not shown, not checked and not saved.", because: "A hidden required field makes a form that cannot be saved." },
    { id: "footer", rule: "Save is always in sight, names what it does, and cannot be pressed twice.", because: "Double entries came from a button that did not answer." }
  ]
})

const LIMITS = FORM_STANDARD.limits
const list = (value) => Array.isArray(value) ? value : []
const words = (value) => `${value ?? ""}`.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim()
const sentence = (value) => { const text = words(value); return text.charAt(0).toUpperCase() + text.slice(1) }
// "Debit Order" reads as debit order in a sentence; an abbreviation stays.
const lower = (value) => `${value}`.split(" ").map((word) => /^[A-Z][a-z]/.test(word) || word.length === 1 ? word.toLowerCase() : word).join(" ")
const blank = (value) => value === undefined || value === null || (Array.isArray(value) ? value.length === 0 : `${value}`.trim() === "")

// ---------------------------------------------------------------------------
// Fields: every way a field is written down, read as one shape.
// ---------------------------------------------------------------------------
const TYPES = {
  data: "text", text: "text", string: "text", "read only": "text", barcode: "text", color: "text",
  "small text": "longtext", "long text": "longtext", longtext: "longtext", textarea: "longtext", code: "longtext", json: "longtext", "text editor": "longtext", "markdown editor": "longtext", "html editor": "longtext",
  int: "number", integer: "number", float: "number", number: "number", decimal: "number", currency: "currency", money: "currency", percent: "percent", rating: "rating", duration: "number",
  date: "date", datetime: "datetime", time: "time", check: "check", boolean: "check", "yes/no": "check",
  select: "choice", choice: "choice", "multi select": "multichoice", multichoice: "multichoice", "table multiselect": "multichoice", tags: "multichoice", autocomplete: "choice",
  link: "link", "dynamic link": "link", user: "link", email: "email", phone: "phone", url: "url", password: "password", "attach image": "image", image: "image", photo: "image", attach: "file", file: "file", signature: "image",
  table: "rows", rows: "rows"
}
const NAMED = [[/(^|_)e?mail($|_)/, "email"], [/(^|_)(phone|mobile|cell|tel)($|_)/, "phone"], [/(^|_)(website|url)($|_)/, "url"]]
const options = (value) => (Array.isArray(value) ? value : `${value ?? ""}`.split("\n").map((row) => row.trim()).filter(Boolean))
  .map((row) => typeof row === "object" ? { value: row.value, label: row.label ?? `${row.value}`, ...(row.disabled ? { disabled: true } : {}) } : { value: row, label: sentence(row) })

// `kind=receipt`, `eval:doc.kind=="receipt"` or { field, is } / { field, not }.
export const readCondition = (value) => {
  if (!value) return null
  if (typeof value === "object") return value
  const simple = `${value}`.replace(/^eval:\s*/, "").trim()
  const match = /^(?:doc\.)?([A-Za-z_]\w*)\s*(={1,3}|!={1,2})\s*["']?([^"'&|]+?)["']?$/.exec(simple)
  if (match) return { field: match[1], [match[2].startsWith("!") ? "not" : "is"]: match[3] }
  return /^(?:doc\.)?[A-Za-z_]\w*$/.test(simple) ? { field: simple.replace(/^doc\./, "") } : { unreadable: `${value}` }
}

// A plan says more than the type: "currency ZAR, typed by the Manager",
// "link Room; required only when the destination is a room", "table: item,
// servings". Read whole, every one of those became a plain text field. The
// type is what it starts with; the rest is kept as what is said about it.
const AMOUNT = [[/\b(cost|price|amount|total)\b/i, "currency"], [/\b(quantity|qty|units|servings|percent)\b/i, "number"], [/\b(date|from|until)$/i, "date"]]
const outsideBrackets = (text) => { const parts = [""]; let depth = 0
  for (const mark of text) { if (mark === "(") depth += 1; if (mark === ")") depth -= 1; if (mark === "," && depth <= 0) parts.push(""); else parts[parts.length - 1] += mark }
  return parts.map((part) => part.trim()).filter(Boolean) }
const columnsFrom = (text) => outsideBrackets(text.split(";")[0]).map((part) => {
  const inner = /\(([^)]*\|[^)]*)\)/.exec(part)?.[1], label = part.replace(/\(.*$/, "").trim()
  return { name: label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""), type: inner ?? AMOUNT.find(([pattern]) => pattern.test(label))?.[1] ?? "text" }
}).filter((column) => column.name && column.name.length <= 40)
function readWritten(written) {
  if (TYPES[written.toLowerCase()]) return { type: written }
  const cut = written.search(/[:;(,]/), head = (cut < 0 ? written : written.slice(0, cut)).trim(), after = cut < 0 ? "" : written.slice(cut).replace(/^[:;,\s]+/, "").trim()
  const fallback = /\bdefault (\S+?)[.,;)]*(?:\s|$)/i.exec(after)?.[1]
  const said = (text) => ({ ...(text ? { about: text } : {}), ...(fallback ? { default: /^-?\d+(\.\d+)?$/.test(fallback) ? Number(fallback) : fallback } : {}) })
  if (/^(?:table|rows)\b/i.test(head)) {
    const of = /^(?:table|rows)\s+of\s+(.+)$/i.exec(head)?.[1]
    if (of || (!/^(?:table|rows)\s+\S/i.test(head) && /[:]/.test(written[cut] ?? ""))) { const columns = columnsFrom(of ?? after); return { type: "table", columns, ...said(after.split(";").slice(1).join(";").trim()) } }
    return { type: written }
  }
  if (/\|/.test(head)) {
    // Only what follows the last choice is a note; brackets inside one are its own.
    const stop = written.search(/[:;]|,\s+default\b/), last = (stop < 0 ? written : written.slice(0, stop)).trim(), note = stop < 0 ? "" : written.slice(stop).replace(/^[:;,\s]+/, "").trim()
    const long = /\s*\(([^)]{30,})\)?$/.exec(last)
    return { type: long ? last.slice(0, long.index) : last, ...said([long?.[1], note].filter(Boolean).join("; ")) }
  }
  if (/^(?:dynamic )?link\s+\S/i.test(head)) return { type: head, ...said(after) }
  if (TYPES[head.toLowerCase()]) return { type: head, ...said(after) }
  const starts = /^(attach image|long text|small text|[a-z]+)\b\s*([A-Z]{3}\b)?\s*(.*)$/i.exec(head)
  if (starts && TYPES[starts[1].toLowerCase()] && (starts[2] || /^(on|the|of|in|at|set|when|from|by)\b/i.test(starts[3]))) return { type: starts[1], ...said([starts[3], after].filter(Boolean).join(", ")) }
  return { type: written }
}

export function readField(given) {
  const planned = readWritten(`${given.type ?? given.fieldtype ?? "text"}`.trim()), raw = { ...planned, ...given, ...(planned.columns && !given.columns ? { columns: planned.columns } : {}) }
  const name = raw.name ?? raw.fieldname, written = planned.type
  const link = /^(?:dynamic )?link[\s:(]+([^)]+)\)?$/i.exec(written), table = /^(?:table|rows)[\s:(]+([^)]+)\)?$/i.exec(written)
  const inline = /\|/.test(written) ? written.split("|").map((row) => row.trim()).filter(Boolean) : null
  let type = inline ? "choice" : link ? "link" : table ? "rows" : TYPES[written.toLowerCase()] ?? null
  const hint = `${raw.options ?? ""}`.toLowerCase()
  if (type === "text" && ["email", "phone", "url"].includes(hint)) type = hint
  else if (type === "text") type = NAMED.find(([pattern]) => pattern.test(name))?.[1] ?? "text"
  const chosen = ["choice", "multichoice"].includes(type) ? inline ? options(inline) : options(raw.options) : []
  const whole = /^int/i.test(written) || raw.whole === true
  return {
    name, type: type ?? "text", ...(type ? {} : { unknownType: written }),
    label: raw.label ?? sentence(name), required: Boolean(raw.required ?? raw.reqd),
    ...(chosen.length ? { options: chosen } : {}),
    ...(type === "link" ? { link: link?.[1].trim() ?? raw.link ?? raw.options ?? (/^user$/i.test(written) ? "User" : undefined) } : {}),
    ...(type === "rows" ? { link: table?.[1].trim() ?? raw.link ?? (typeof raw.options === "string" ? raw.options : undefined), columns: list(raw.columns ?? raw.fields).map(readField) } : {}),
    ...(["number", "currency", "percent"].includes(type) ? { decimals: raw.decimals ?? (whole ? 0 : type === "currency" ? 2 : raw.precision ? Number(raw.precision) : 2), min: raw.min ?? (raw.non_negative || type !== "number" ? 0 : undefined), max: raw.max ?? (type === "percent" ? 100 : undefined) } : {}),
    ...Object.fromEntries(["help", "about", "placeholder", "unit", "prefix", "group", "half", "wide", "creatable", "accept", "multiple", "past", "future", "maxLength", "minRows", "pattern", "patternMessage", "addLabel", "read"].filter((key) => raw[key] !== undefined).map((key) => [key, raw[key]])),
    ...(raw.description && raw.help === undefined ? { help: raw.description } : {}), ...(raw.length && raw.maxLength === undefined ? { maxLength: Number(raw.length) } : {}),
    ...(raw.default !== undefined && raw.default !== "" ? { default: raw.default } : {}),
    ...(raw.when || raw.depends_on ? { when: readCondition(raw.when ?? raw.depends_on) } : {}),
    ...(raw.requiredWhen || raw.mandatory_depends_on ? { requiredWhen: readCondition(raw.requiredWhen ?? raw.mandatory_depends_on) } : {}),
    ...(raw.readOnly || raw.read_only ? { readOnly: true } : {})
  }
}

// A field list as written by a person, by the plan, or by a Frappe doctype:
// section breaks become headings, hidden and computed fields are left out.
export function readFields(rows) {
  const fields = []; let group = null
  for (const raw of list(rows)) {
    const type = `${raw.fieldtype ?? raw.type ?? ""}`.toLowerCase()
    if (["section break", "tab break"].includes(type)) { group = raw.label || null; continue }
    if (["column break", "html", "button", "heading", "fold", "image view"].includes(type) || raw.hidden || (raw.read_only && !raw.reqd) || raw.name === "amended_from" || raw.fieldname === "amended_from") continue
    const field = readField(raw)
    fields.push(group && !field.group ? { ...field, group } : field)
  }
  return fields
}

// ---------------------------------------------------------------------------
// Controls and widths
// ---------------------------------------------------------------------------
const SHORT = new Set(["number", "currency", "percent", "date", "time", "datetime", "rating", "check"])
const FULL = new Set(["longtext", "image", "file", "rows"])

export function controlFor(field) {
  const count = list(field.options).length
  if (field.type === "choice") {
    if (!count) return { control: "SystemInput", because: "no options are listed, so it is typed" }
    if (count <= LIMITS.choicesInView || (count === 4 && field.options.every((row) => row.label.length <= LIMITS.shortChoice))) return { control: "SystemRadioGroup", because: `${count} options fit in view` }
    if (count <= LIMITS.choicesInMenu) return { control: "SystemSelect", because: `${count} options fit a dropdown` }
    return { control: "SystemCombobox", because: `${count} options are searched, not scrolled` }
  }
  return {
    multichoice: { control: "SystemMultiSelect", because: "several can be chosen" }, link: { control: "SystemCombobox", because: "a linked record is searched" },
    longtext: { control: "SystemTextarea", because: "the answer runs over lines" }, number: { control: "SystemNumberField", because: "a number" }, currency: { control: "SystemNumberField", because: "an amount" }, percent: { control: "SystemNumberField", because: "a percentage" },
    rating: { control: "SystemRating", because: "a rating" }, date: { control: "SystemDatePicker", because: "a day" }, datetime: { control: "SystemDateTimePicker", because: "a day and time" }, time: { control: "SystemTimePicker", because: "a time" },
    check: { control: "SystemCheckbox", because: "yes or no, saved with the form" }, image: { control: "SystemFileUploader", because: "a picture" }, file: { control: "SystemFileUploader", because: "a file" }, rows: { control: "SystemRecordRows", because: "several rows" }
  }[field.type] ?? { control: "SystemInput", because: "a short answer" }
}

// ---------------------------------------------------------------------------
// The form: container, columns, headings, order
// ---------------------------------------------------------------------------
const GROUPS = [
  { id: "details", title: "Details" }, { id: "amounts", title: "Amounts", has: (field) => ["currency", "percent"].includes(field.type) || (field.type === "number" && /price|cost|amount|total|rate|qty|quantity|level|weight|stock/.test(field.name)) },
  { id: "dates", title: "Dates and times", has: (field) => ["date", "datetime", "time"].includes(field.type) }, { id: "contact", title: "Contact", has: (field) => ["email", "phone", "url"].includes(field.type) || /address|contact|city|postal/.test(field.name) },
  { id: "extra", title: "Notes and files", has: (field) => ["longtext", "image", "file"].includes(field.type) }
]

export function resolveForm(schema) {
  const decisions = [], decide = (rule, about, decided, because) => decisions.push({ rule, about, decided, because })
  const fields = readFields(schema.fields).map((field) => { const pick = schema.controls?.[field.name] ? { control: schema.controls[field.name], because: "chosen by this project" } : controlFor(field); return { ...field, ...pick, ...(field.type === "rows" ? { columns: list(field.columns).map((column) => ({ ...column, ...controlFor(column) })) } : {}) } })
  const total = fields.length, rows = fields.some((field) => field.type === "rows")
  const container = schema.container ?? (rows || total > LIMITS.sheetFields ? "page" : total > LIMITS.dialogFields ? "sheet" : "dialog")
  decide("container", "Opens in", { page: "its own page", sheet: "a side sheet", dialog: "a dialog" }[container], schema.container ? "chosen by this project" : rows ? "it holds a table of rows" : `${total} field${total === 1 ? "" : "s"}`)
  const columns = schema.columns ?? (total > LIMITS.oneColumnFields ? 2 : 1)
  decide("columns", "Columns", columns === 2 ? "two where there is room" : "one", schema.columns ? "chosen by this project" : `${total} field${total === 1 ? "" : "s"}`)

  // Headings: the project's own, or read off what the fields hold.
  const named = fields.some((field) => field.group)
  const groupOf = (field) => named ? field.group ?? "Details" : total < LIMITS.headingsFrom ? "Details" : (GROUPS.find((row) => row.has?.(field)) ?? GROUPS[0]).title
  let sections = []
  for (const field of fields) { const title = groupOf(field), at = sections.find((row) => row.title === title); if (at) at.fields.push(field); else sections.push({ title, fields: [field] }) }
  if (!named) {
    const small = sections.filter((row) => row.title !== "Details" && row.fields.length < 2), keep = sections.filter((row) => !small.includes(row))
    let details = keep.find((row) => row.title === "Details")
    if (small.length && !details) { details = { title: "Details", fields: [] }; keep.unshift(details) }
    const moved = new Set([...(details?.fields ?? []), ...small.flatMap((row) => row.fields)])
    if (details) details.fields = fields.filter((field) => moved.has(field))
    sections = keep.sort((a, b) => GROUPS.findIndex((row) => row.title === a.title) - GROUPS.findIndex((row) => row.title === b.title))
  }
  // What must be answered comes first in its group, in the order it was given.
  const order = (rowsOf) => named ? rowsOf : [...rowsOf.filter((field) => !FULL.has(field.type)), ...rowsOf.filter((field) => FULL.has(field.type))]
  const heads = sections.length > 1
  sections = sections.map((section) => ({ id: section.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title: heads ? section.title : null, fields: place(order(section.fields), columns),
    folded: total > LIMITS.tailFrom && heads && section !== sections[0] && section.fields.every((field) => !field.required && !field.requiredWhen) }))
  decide("headings", "Headings", heads ? sections.map((row) => row.title).join(", ") : "none", named ? "written on the fields" : heads ? `${total} fields` : total < LIMITS.headingsFrom ? `${total} field${total === 1 ? "" : "s"}` : "nothing gathers two or more")
  if (sections.some((row) => row.folded)) decide("tail", "Folded away", sections.filter((row) => row.folded).map((row) => row.title).join(", "), `${total} fields, and nothing in it is required`)
  for (const field of fields) decide("choice", field.label, field.control, field.because)
  const issues = [...fields.flatMap((field) => [field.unknownType ? `${field.name}: no form type is called "${field.unknownType}"` : null, field.when?.unreadable ? `${field.name}: the condition "${field.when.unreadable}" must be written as field=value` : null,
    field.when?.field && !fields.some((row) => row.name === field.when.field) ? `${field.name}: shows when "${field.when.field}" is set, and the form has no such field` : null, field.type === "link" && !field.link ? `${field.name}: links to nothing` : null,
    field.type === "rows" && !list(field.columns).length ? `${field.name}: its rows have no columns` : null]).filter(Boolean),
  ...fields.map((field) => field.name).filter((name, index, all) => all.indexOf(name) !== index).map((name) => `${name}: named twice`),
  ...(sections.length > LIMITS.sections ? [`${sections.length} sections: split the form`] : [])]
  return { id: schema.id, title: schema.title ?? sentence(schema.id), noun: lower(schema.noun ?? schema.title ?? sentence(schema.id)), doctype: schema.doctype ?? null, submitLabel: schema.submitLabel ?? null, container, columns, sections, fields, decisions, issues }
}

// Two to a row where both fit. A long answer alone on its row takes it; a
// date or a number alone keeps its own size.
function place(fields, columns) {
  const isFull = (field) => columns === 1 ? !SHORT.has(field.type) || field.type === "check" : field.wide || (FULL.has(field.type) || (field.control === "SystemRadioGroup" && field.options.map((row) => row.label).join("").length > 30)) && !field.half
  const placed = []; let open = null
  for (const field of fields) {
    if (isFull(field)) { if (open && !SHORT.has(open.type)) open.span = "full"; open = null; placed.push({ ...field, span: "full" }); continue }
    const next = { ...field, span: columns === 1 ? "short" : "half" }; placed.push(next)
    open = columns === 1 ? null : open ? null : next
  }
  if (open && !SHORT.has(open.type)) open.span = "full"
  return placed
}

// ---------------------------------------------------------------------------
// Checking an answer
// ---------------------------------------------------------------------------
const holds = (condition, values) => {
  if (!condition || condition.unreadable) return true
  const value = values?.[condition.field], match = (want) => Array.isArray(want) ? want.map(String).includes(String(value ?? "")) : String(value ?? "") === String(want)
  return "is" in condition ? match(condition.is) : "not" in condition ? !match(condition.not) : !blank(value) && value !== false && value !== 0
}
export const isShown = (field, values) => !field.when || holds(field.when, values)
export const isRequired = (field, values) => field.required || Boolean(field.requiredWhen && holds(field.requiredWhen, values))
const today = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}` }
const article = (word) => /^[aeiou]/i.test(word) ? "an" : "a"

// Two dates that bound each other: start and end, from and to.
export function startOf(field, fields) {
  if (!["date", "datetime", "time"].includes(field.type)) return null
  const stem = field.name.replace(/(^|_)(end|to|until|finish)(?=_|$)/, "$1#")
  if (stem === field.name) return null
  return fields.find((row) => row !== field && row.type === field.type && ["start", "from", "begin"].some((word) => row.name === stem.replace("#", word))) ?? null
}

// What is wrong with an answer, in words that say what to do, or "".
export function fieldProblem(field, value, values, fields = []) {
  if (!isShown(field, values) || field.readOnly) return ""
  const name = lower(field.label)
  if (blank(value) || (field.type === "check" && field.required && value !== true && value !== 1)) {
    if (!isRequired(field, values)) return ""
    if (field.type === "rows") return `Add at least one ${name.replace(/s$/, "")}.`
    if (field.type === "check") return `Tick this to go on.`
    if (["image", "file"].includes(field.type)) return `Add ${article(name)} ${name}.`
    return ["link", "choice", "multichoice", "date", "datetime", "time", "rating"].includes(field.type) ? `Choose ${article(name)} ${name}.` : `Fill in the ${name}.`
  }
  if (["number", "currency", "percent"].includes(field.type)) {
    const number = Number(value)
    if (Number.isNaN(number)) return "This must be a number."
    if (field.min !== undefined && number < field.min) return field.min === 0 ? "This cannot be less than zero." : `This must be ${field.min} or more.`
    if (field.max !== undefined && number > field.max) return `This must be ${field.max} or less.`
  }
  const text = `${value}`.trim()
  if (field.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)) return "Write the whole email address, like name@example.com."
  if (field.type === "phone" && (text.replace(/\D/g, "").length < 7 || /[^\d\s()+.-]/.test(text))) return "Write the whole phone number, digits only."
  if (field.type === "url" && !/^(https?:\/\/)?[^\s/.]+\.[^\s]{2,}$/i.test(text)) return "Write the whole web address, like example.com."
  if (field.maxLength && text.length > field.maxLength) return `Keep this under ${field.maxLength} characters. It is ${text.length} now.`
  if (field.pattern && !new RegExp(field.pattern).test(text)) return field.patternMessage ?? "This is not in the form expected."
  if (["choice"].includes(field.type) && list(field.options).length && !field.options.some((row) => String(row.value) === String(value))) return "Choose one of the options."
  if (["date", "datetime"].includes(field.type)) {
    if (field.past && text.slice(0, 10) > today()) return "That day has not come yet."
    if (field.future && text.slice(0, 10) < today()) return "That day has passed."
  }
  const start = startOf(field, fields)
  if (start && !blank(values?.[start.name]) && text < `${values[start.name]}`) return `This must not be before the ${lower(start.label)}.`
  if (field.type === "rows" && field.minRows && value.length < field.minRows) return `Add at least ${field.minRows}.`
  return ""
}

// Every problem in the form, by the path of the field it belongs to.
export function formProblems(form, values) {
  const problems = {}
  for (const field of form.fields) {
    const problem = fieldProblem(field, values[field.name], values, form.fields)
    if (problem) problems[field.name] = problem
    if (field.type === "rows" && isShown(field, values)) list(values[field.name]).forEach((row, index) => field.columns.forEach((column) => { const wrong = fieldProblem(column, row[column.name], row, field.columns); if (wrong) problems[`${field.name}[${index}].${column.name}`] = wrong }))
  }
  return problems
}

const emptyOf = (field) => field.type === "check" ? Boolean(field.default && field.default !== "0") : ["multichoice", "rows"].includes(field.type) ? [] : ["number", "currency", "percent", "rating"].includes(field.type) ? (field.default === undefined ? null : Number(field.default)) : field.default === undefined ? "" : /^today$/i.test(field.default) ? today() : `${field.default}`
const given = (field, value) => field.type === "check" ? value === true || value === 1 || value === "1" : field.type === "rows" ? list(value).map((row) => ({ ...row })) : value
export const emptyRow = (field) => Object.fromEntries(field.columns.map((column) => [column.name, emptyOf(column)]))
export const startingValues = (form, record = {}) => Object.fromEntries(form.fields.map((field) => [field.name, blank(record?.[field.name]) ? emptyOf(field) : given(field, record[field.name])]))

// What is saved: only what applies, numbers as numbers, empty as null.
export const answeredValues = (form, values) => Object.fromEntries(form.fields.filter((field) => !field.readOnly).map((field) => [field.name, isShown(field, values) ? tidy(field, values[field.name]) : null]))
const tidy = (field, value) => field.type === "rows" ? list(value).map((row) => ({ ...row, ...Object.fromEntries(field.columns.map((column) => [column.name, tidy(column, row[column.name])])) })) : field.type === "check" ? (value ? 1 : 0) : blank(value) ? null : ["number", "currency", "percent"].includes(field.type) ? Number(value) : typeof value === "string" ? value.trim() : value
