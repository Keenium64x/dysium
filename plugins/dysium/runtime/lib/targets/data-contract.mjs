// =============================================================================
// region STACK-FREE DATA CONTRACT
// =============================================================================

// The backend blueprint names fields with Frappe fieldtypes because Frappe was
// the first server. Targets need a neutral vocabulary instead, so a Dart model,
// a SQLite table and a JS client are all generated from one contract. The
// blueprint stays the source; this is a projection of it. See STACK_TARGETS.md.

const FIELD_TYPES = {
  Data: "string", "Small Text": "text", Text: "text", "Long Text": "text", "Text Editor": "text", "Markdown Editor": "text", "HTML Editor": "text", Code: "text",
  Password: "string", "Read Only": "string", Phone: "string", Autocomplete: "string", Color: "string", Barcode: "string", Signature: "text",
  Int: "int", Rating: "decimal",
  Float: "decimal", Currency: "decimal", Percent: "decimal", Duration: "decimal",
  Check: "bool",
  Date: "date", Datetime: "datetime", Time: "string",
  JSON: "json", Geolocation: "json", Table: "json", "Table MultiSelect": "json",
  Link: "link", "Dynamic Link": "link",
  Select: "select",
  Attach: "string", "Attach Image": "string", Image: "string",
}

const LAYOUT_FIELDTYPES = new Set(["Section Break", "Column Break", "Tab Break", "HTML", "Heading", "Button", "Fold"])

const words = (value) => `${value ?? ""}`.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean)
export const pascalCase = (value) => words(value).map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join("") || "Record"
export const camelCase = (value) => { const pascal = pascalCase(value); return pascal[0].toLowerCase() + pascal.slice(1) }
export const snakeCase = (value) => words(value).map((word) => word.toLowerCase()).join("_") || "record"

// Every record carries these, whatever the server. `name` is Frappe's key and
// the local database's primary key, so a local-first app can sync later.
const SYSTEM_FIELDS = [
  { name: "name", column: "name", type: "string", required: false, system: true },
  { name: "modified", column: "modified", type: "datetime", required: false, system: true },
]

const field = (row) => {
  const type = FIELD_TYPES[row.fieldtype] ?? "string"
  return {
    name: camelCase(row.fieldname),
    column: row.fieldname,
    label: row.label ?? row.fieldname,
    type,
    required: Boolean(row.reqd),
    ...(type === "select" ? { options: `${row.options ?? ""}`.split("\n").map((option) => option.trim()).filter(Boolean) } : {}),
    ...(type === "link" && row.options ? { target: row.options } : {}),
    ...(row.default != null ? { default: row.default } : {}),
    sourceFieldtype: row.fieldtype,
  }
}

export const buildDataContract = (blueprint) => {
  if (!blueprint?.domain?.docTypes) throw new Error("A data contract needs a backend blueprint with domain.docTypes. Run desyium system compile or desyium target emit --prompt.")
  const entities = blueprint.domain.docTypes.filter((doctype) => !doctype.istable).map((doctype) => ({
    name: pascalCase(doctype.name),
    doctype: doctype.name,
    table: snakeCase(doctype.name),
    resource: camelCase(doctype.name),
    purpose: doctype.purpose ?? null,
    fields: [...SYSTEM_FIELDS, ...(doctype.fields ?? []).filter((row) => !LAYOUT_FIELDTYPES.has(row.fieldtype) && !["name", "modified"].includes(row.fieldname)).map(field)],
  }))
  const services = (blueprint.domain.services ?? []).map((service) => ({
    name: camelCase(service.endpoint ?? service.name),
    endpoint: snakeCase(service.endpoint ?? service.name),
    purpose: service.purpose ?? null,
    guest: (service.permissions ?? []).includes("Guest"),
  }))
  return { schemaVersion: 1, id: blueprint.id, source: blueprint.source ?? `.desyium/frappe/${blueprint.id}/backend.json`, entities, services }
}

export const validateDataContract = (contract) => {
  const errors = []
  if (!contract?.entities?.length) errors.push("data contract has no entities")
  const names = new Set()
  for (const entity of contract?.entities ?? []) {
    if (names.has(entity.name)) errors.push(`duplicate entity ${entity.name}`)
    names.add(entity.name)
    const fields = new Set()
    for (const row of entity.fields) {
      if (fields.has(row.name)) errors.push(`${entity.name}: duplicate field ${row.name}`)
      fields.add(row.name)
    }
  }
  return errors
}

// endregion STACK-FREE DATA CONTRACT
