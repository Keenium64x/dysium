import { mkdir, readFile, writeFile } from "node:fs/promises"
import { basename, resolve } from "node:path"
import { exists, readJson, writeJson, writeOnce } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { loadPublishedProductMap } from "./page-responsibility.mjs"
import { readFields } from "../assets/components/record-form/form-standard.js"

// =============================================================================
// region FRAPPE BACKEND SCAFFOLD
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const modulePattern = /^[a-z_][a-z0-9_]*$/

const snake = (value) => `${value ?? ""}`.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "system"
const className = (value) => `${value ?? ""}`.replace(/[^A-Za-z0-9]+/g, " ").trim().split(/\s+/).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join("") || "System"
const moduleTitle = (value) => `${value ?? ""}`.split(/[_-]+/).filter(Boolean).map((part) => `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}`).join(" ") || "System"
const quote = (value) => JSON.stringify(value)

const backendBlueprintPath = (projectRoot, intentId) => resolveInside(projectRoot, `.desyium/frappe/${intentId}/backend.json`)
export const frappeScaffoldManifestPath = (projectRoot, intentId) => resolveInside(projectRoot, `.desyium/frappe/${intentId}/scaffold.json`)

// The backend from the one plan. `frappe scaffold` and `target emit` read only
// a record inferred from a prompt, so the doctypes a project had planned field
// by field never reached the code that writes doctypes. A planned field is
// read by the same standard the forms use, so the form and the doctype agree.
const FIELDTYPE = { text: "Data", longtext: "Small Text", currency: "Currency", percent: "Percent", rating: "Rating", date: "Date", datetime: "Datetime", time: "Time", check: "Check", choice: "Select", multichoice: "Small Text", link: "Link", image: "Attach Image", file: "Attach", rows: "Table", email: "Data", phone: "Data", url: "Data", password: "Password" }
const DATA_OPTIONS = { email: "Email", phone: "Phone", url: "URL" }
const PLAN_PERMISSIONS = [{ role: "System Manager", read: 1, write: 1, create: 1, delete: 1, export: 1, report: 1 }]
export const backendFromPlan = (system, { id = "plan", doctype: only = null } = {}) => {
  const planned = system?.doctypes ?? [], nameOf = (row) => row.frappeName ?? row.name
  const find = (text) => planned.find((row) => [row.id, row.name, row.frappeName].some((value) => snake(value) === snake(text)))
  const chosen = only ? [find(only)].filter(Boolean) : planned
  if (only && !chosen.length) throw new Error(`The plan has no doctype "${only}". It has: ${planned.map((row) => row.name).join(", ") || "none"}.`)
  const docTypes = [], notes = []
  const fieldsOf = (owner, rows) => readFields(rows.map((row) => ({ ...row, name: snake(row.name) }))).map((field) => {
    const base = { fieldname: field.name, label: field.label, fieldtype: field.type === "number" ? (field.decimals === 0 ? "Int" : "Float") : FIELDTYPE[field.type] ?? "Data", reqd: field.required ? 1 : 0, ...(field.about || field.help ? { description: field.about ?? field.help } : {}), ...(field.default != null ? { default: field.default } : {}) }
    // "horses", "users": several of a record, said by its plural.
    const several = field.unknownType && /^[a-z][a-z ]*s$/i.test(field.unknownType) ? (/^users$/i.test(field.unknownType) ? { name: "User" } : find(field.unknownType.replace(/ies$/i, "y").replace(/s$/i, ""))) : null
    if (several) {
      const child = `${owner} ${field.label}`.slice(0, 61)
      docTypes.push({ name: child, purpose: `One of the ${field.label.toLowerCase()} on ${owner}.`, istable: true, planned: true, logic: [], permissions: [], fields: [{ fieldname: snake(nameOf(several)), label: nameOf(several), fieldtype: "Link", options: nameOf(several), reqd: 1, in_list_view: 1 }] })
      return { ...base, fieldtype: "Table", options: child }
    }
    if (field.unknownType) notes.push(`${owner}: "${field.name}" is planned as "${field.unknownType}", which names no type, so it is a short text`)
    if (field.type === "choice") return { ...base, options: (field.options ?? []).map((row) => row.value).join("\n") }
    if (field.type === "link") {
      if (/^any$/i.test(`${field.link}`)) { notes.push(`${owner}: "${field.name}" links to any record; give it a doctype field beside it (Dynamic Link)`); return { ...base, fieldtype: "Data" } }
      return { ...base, options: find(field.link) ? nameOf(find(field.link)) : field.link }
    }
    if (field.type === "rows") {
      const target = field.link ? find(field.link) : null, child = `${owner} ${target ? nameOf(target) : field.label}`.slice(0, 61)
      const columns = target ? [{ fieldname: snake(nameOf(target)), label: nameOf(target), fieldtype: "Link", options: nameOf(target), reqd: 1, in_list_view: 1 }] : fieldsOf(child, field.columns ?? []).map((row) => ({ ...row, in_list_view: 1 }))
      if (!columns.length) { notes.push(`${owner}: the plan says nothing of what one row of "${field.name}" holds, so it is left out until it does`); return null }
      docTypes.push({ name: child, purpose: `One row of ${field.label.toLowerCase()} on ${owner}.`, istable: true, planned: true, logic: [], permissions: [], fields: columns })
      return { ...base, options: child }
    }
    return { ...base, ...(DATA_OPTIONS[field.type] ? { options: DATA_OPTIONS[field.type] } : {}) }
  }).filter(Boolean)
  for (const row of chosen) {
    const logic = (row.logic ?? []).map((rule) => typeof rule === "string" ? rule : rule.text ?? rule.rule ?? JSON.stringify(rule)), who = (row.stations?.security?.answers ?? []).map((answer) => answer.detail).filter(Boolean)
    if (who.length) notes.push(`${nameOf(row)}: who may do what, to set as roles: ${who.join("; ")}`)
    const fields = fieldsOf(nameOf(row), row.fields ?? [])
    fields.slice(0, 4).forEach((field) => { if (field.fieldtype !== "Table") field.in_list_view = 1 })
    docTypes.push({ name: nameOf(row), purpose: row.purpose, planned: true, logic, permissions: PLAN_PERMISSIONS, track_changes: true, fields, testsRequired: [] })
  }
  return { id, schemaVersion: 1, framework: "frappe", source: "the published plan", notes, domain: { docTypes, services: [], invariants: docTypes.flatMap((row) => row.logic.map((rule) => `${row.name}: ${rule}`)) }, useCaseBindings: [] }
}
export const plannedBackend = (projectRoot, id, options = {}) => {
  const published = loadPublishedProductMap(projectRoot)
  return published?.map.system?.doctypes?.length ? { ...backendFromPlan(published.map.system, { id, ...options }), revision: published.revision } : null
}

export const loadFrappeBackendBlueprint = async (projectRoot, intentId, options = {}) => {
  const planned = plannedBackend(projectRoot, intentId, options)
  if (planned) return planned
  const path = backendBlueprintPath(projectRoot, intentId)
  if (!await exists(path)) throw new Error(`Frappe backend blueprint is missing: ${intentId}. Run desyium system compile ${intentId} --prompt "...".`)
  return readJson(path)
}

const serviceFunction = (service) => {
  const functionName = snake(service.endpoint ?? service.name)
  const allowedRoles = service.permissions?.filter((role) => role !== "Guest") ?? []
  const permissionLine = allowedRoles.length ? `    frappe.only_for(${quote(allowedRoles)})\n` : ""
  return `@frappe.whitelist(allow_guest=${service.permissions?.includes("Guest") ? "True" : "False"})\ndef ${functionName}(**kwargs):\n    \"\"\"${service.purpose}\"\"\"\n${permissionLine}    raise NotImplementedError(${quote(`Implement ${service.name} from the Dysium backend blueprint.`)})\n`
}

const doctypeController = (doctype) => {
  const controller = className(doctype.name)
  // A planned doctype says its own rules; one with none owes no code at all.
  if (doctype.planned) {
    const rules = doctype.logic.map((rule) => `    # ${rule.replace(/\s+/g, " ")}`).join("\n")
    return `import frappe\nfrom frappe.model.document import Document\n\n\nclass ${controller}(Document):\n    ${quote(`${doctype.purpose ?? doctype.name}`)}\n${rules ? `\n    # The plan's rules for this record, each owed here or in what calls it:\n${rules}\n    def validate(self):\n        raise NotImplementedError("Write the planned rules above, then remove this line.")\n` : ""}`
  }
  const policy = doctype.mutationPolicy
  const beforeInsert = policy?.createThroughOwner
    ? `\n    def before_insert(self):\n        if not self.flags.${policy.flag}:\n            frappe.throw(_(${quote(`${doctype.name} records must be created through ${policy.owner}.`)}))\n`
    : ""
  const updateGuard = policy?.updateThroughOwner
    ? `        if not self.is_new() and not self.flags.${policy.flag}:\n            frappe.throw(_(${quote(`${doctype.name} records must be changed through ${policy.owner}.`)}))\n`
    : policy?.immutableAudit
      ? `        if not self.is_new():\n            frappe.throw(_(${quote(`${doctype.name} audit records cannot be edited.`)}))\n`
      : ""
  const trashGuard = policy?.retirement === "deactivate"
    ? `\n    def on_trash(self):\n        frappe.throw(_(${quote(`${doctype.name} records cannot be deleted; mark the record inactive through ${policy.owner}.`)}))\n`
    : policy?.immutableAudit
      ? `\n    def on_trash(self):\n        frappe.throw(_(${quote(`${doctype.name} audit records cannot be deleted.`)}))\n`
      : ""
  const translationImport = policy ? "from frappe import _\n" : ""
  return `import frappe\n${translationImport}from frappe.model.document import Document\n\n\nclass ${controller}(Document):\n    \"\"\"${doctype.purpose}\"\"\"\n${beforeInsert}\n    def validate(self):\n${updateGuard}        raise NotImplementedError(${quote(`Implement validation for ${doctype.name}.`)})\n\n    def on_update(self):\n        pass\n${trashGuard}`
}

const renderServices = (blueprint) => `from __future__ import annotations\n\nimport frappe\n\n\n${blueprint.domain.services.map(serviceFunction).join("\n\n")}`

const renderDocTypeField = (doctype, field) => ({
  fieldname: field.fieldname,
  label: field.label,
  fieldtype: field.fieldtype,
  ...(field.options ? { options: field.options } : {}),
  reqd: field.reqd ?? 0,
  ...Object.fromEntries(["default", "description", "hidden", "in_list_view", "read_only", "unique"].filter((key) => field[key] != null).map((key) => [key, field[key]])),
})

const renderBackendTests = (blueprint) => {
  const planTests = [...new Set(blueprint.domain.docTypes.flatMap((doctype) => doctype.testsRequired ?? []))]
    .map((name) => `def test_${snake(name)}(frappe_site):\n    \"\"\"${name} from the Dysium backend validation plan.\"\"\"\n    raise NotImplementedError(${quote("Replace with concrete Frappe business-rule proof.")})`)
    .join("\n\n")
  const invariantTests = blueprint.domain.invariants.map((rule) => `def test_${snake(rule).slice(0, 70).replace(/_+$/, "")}(frappe_site):\n    \"\"\"${rule}\"\"\"\n    raise NotImplementedError(${quote("Replace with concrete Frappe business-rule proof.")})`).join("\n\n")
  const bindingTests = blueprint.useCaseBindings.map((binding) => `def test_${snake(binding.useCase)}_service_contract(frappe_site):\n    \"\"\"${binding.actor} can complete the ${binding.useCase} backend contract.\"\"\"\n    raise NotImplementedError(${quote("Replace with service/input/output/permission proof.")})`).join("\n\n")
  return `# Generated by Dysium from .desyium/frappe/${blueprint.id}/backend.json.\n# Keep these tests backend-first; UI tests do not replace them.\n\n${planTests}\n\n\n${invariantTests}\n\n\n${bindingTests}\n`
}

export const scaffoldFrappeBackend = async ({ projectRoot, intentId, appPath, moduleName, doctype = null, force = false }) => {
  if (!idPattern.test(intentId ?? "")) throw new Error("frappe scaffold requires a kebab-case intent id.")
  const blueprint = await loadFrappeBackendBlueprint(projectRoot, intentId, { doctype })
  const planned = blueprint.source === "the published plan"
  const backendRoot = resolve(appPath ?? projectRoot)
  const appModule = moduleName ? snake(moduleName) : snake(basename(backendRoot))
  if (!modulePattern.test(appModule)) throw new Error("Frappe module name must be snake_case.")
  const appPackageName = snake(basename(backendRoot))
  const rootPackageCandidate = resolve(backendRoot, appPackageName)
  const modulePackageCandidate = resolve(backendRoot, appModule)
  const rootPackageExists = await exists(resolve(rootPackageCandidate, "hooks.py"))
  const modulePackageExists = await exists(resolve(modulePackageCandidate, "hooks.py"))
  const hasFrappeAppPackage = rootPackageExists || modulePackageExists
  const appPackageRoot = rootPackageExists ? rootPackageCandidate : modulePackageCandidate
  const moduleRoot = hasFrappeAppPackage ? resolve(appPackageRoot, appModule) : appPackageRoot
  const servicePath = resolve(appPackageRoot, "dysium_services.py")
  const testPath = resolve(appPackageRoot, "tests", `test_${snake(intentId)}_backend.py`)
  const files = []
  const ownedFiles = [...(planned ? [] : [servicePath]), ...(planned && !blueprint.domain.invariants.length ? [] : [testPath])]
  await mkdir(resolve(moduleRoot, "tests"), { recursive: true })
  if (planned) {} else if (force) {
    await writeFile(servicePath, renderServices(blueprint), "utf8")
    files.push(servicePath)
  } else if (await writeOnce(servicePath, renderServices(blueprint))) files.push(servicePath)
  if (planned && !blueprint.domain.invariants.length) {} else if (force) {
    await writeFile(testPath, renderBackendTests(blueprint), "utf8")
    files.push(testPath)
  } else if (await writeOnce(testPath, renderBackendTests(blueprint))) files.push(testPath)
  for (const doctype of blueprint.domain.docTypes) {
    const doctypeSlug = snake(doctype.name)
    const doctypeRoot = resolve(moduleRoot, "doctype", doctypeSlug)
    await mkdir(doctypeRoot, { recursive: true })
    const jsonPath = resolve(doctypeRoot, `${doctypeSlug}.json`)
    const pyPath = resolve(doctypeRoot, `${doctypeSlug}.py`)
    const initPath = resolve(doctypeRoot, "__init__.py")
    ownedFiles.push(initPath, jsonPath, pyPath)
    const doctypeJson = {
      actions: [],
      allow_rename: 0,
      doctype: "DocType",
      engine: "InnoDB",
      fields: (doctype.fields ?? []).map((field) => renderDocTypeField(doctype, field)),
      index_web_pages_for_search: 0,
      links: [],
      module: moduleTitle(appModule),
      name: doctype.name,
      permissions: doctype.permissions ?? [{ role: "System Manager", read: 1, write: 1, create: 1, delete: 0, export: 1, report: 1 }],
      sort_field: "modified",
      sort_order: "DESC",
      states: [],
      ...(doctype.autoname ? { autoname: doctype.autoname } : {}),
      ...(doctype.is_submittable ? { is_submittable: 1 } : {}),
      ...(doctype.istable ? { istable: 1 } : {}),
      ...(doctype.track_changes ? { track_changes: 1 } : {}),
    }
    if (await writeOnce(initPath, "")) files.push(initPath)
    if (!await exists(jsonPath) || force) {
      await writeJson(jsonPath, doctypeJson)
      files.push(jsonPath)
    }
    if (force) {
      await writeFile(pyPath, doctypeController(doctype), "utf8")
      files.push(pyPath)
    } else if (await writeOnce(pyPath, doctypeController(doctype))) files.push(pyPath)
  }
  const manifest = {
    schemaVersion: 1,
    intentId,
    appPath: backendRoot,
    appPackage: hasFrappeAppPackage ? basename(appPackageRoot) : null,
    moduleName: appModule,
    blueprint: planned ? `the published plan, map revision ${blueprint.revision}` : `.desyium/frappe/${intentId}/backend.json`,
    ...(planned ? { notes: blueprint.notes } : {}),
    implementation: {
      status: "scaffold",
      placeholders: ownedFiles
        .filter((file) => file.endsWith(".py") && !file.endsWith("/__init__.py"))
        .map((file) => file.startsWith(backendRoot) ? file.slice(backendRoot.length + 1) : file),
      rule: "A generated scaffold is not implemented business logic. Replace placeholders, prove the services on a real Frappe site, then record the validated implementation state.",
    },
    files: ownedFiles.map((file) => file.startsWith(backendRoot) ? file.slice(backendRoot.length + 1) : file),
    writtenFiles: files.map((file) => file.startsWith(backendRoot) ? file.slice(backendRoot.length + 1) : file),
    next: [
      "Fill DocType fields and permissions from the domain contract.",
      "Implement dysium_services.py service functions.",
      "Replace generated NotImplementedError tests with concrete Frappe proofs.",
      "Only treat frontend blocks as complete after backend tests pass.",
    ],
  }
  await writeJson(frappeScaffoldManifestPath(projectRoot, intentId), manifest)
  return manifest
}

export const validateFrappeScaffoldManifest = (manifest) => {
  const errors = []
  if (manifest?.schemaVersion !== 1) errors.push("Frappe scaffold manifest schemaVersion must be 1.")
  if (!idPattern.test(manifest?.intentId ?? "")) errors.push("Frappe scaffold manifest intentId must be kebab-case.")
  if (!manifest?.appPath) errors.push("Frappe scaffold manifest appPath is required.")
  if (!modulePattern.test(manifest?.moduleName ?? "")) errors.push("Frappe scaffold manifest moduleName must be snake_case.")
  if (!Array.isArray(manifest?.files) || !manifest.files.length) errors.push("Frappe scaffold manifest files are required.")
  if (!["scaffold", "implemented", "validated"].includes(manifest?.implementation?.status)) errors.push("Frappe scaffold manifest implementation.status must be scaffold, implemented, or validated.")
  if (!manifest?.implementation?.rule) errors.push("Frappe scaffold manifest implementation rule is required.")
  if (manifest?.implementation?.status === "scaffold" && !manifest?.implementation?.placeholders?.length) errors.push("Frappe scaffold manifests require placeholder paths until implementation is recorded.")
  if (manifest?.implementation?.status === "validated" && !manifest?.implementation?.validation?.length) errors.push("Validated Frappe implementations require validation evidence.")
  if (!Array.isArray(manifest?.next) || !manifest.next.length) errors.push("Frappe scaffold manifest next steps are required.")
  return errors
}

export const recordFrappeImplementation = async (projectRoot, intentId, { status, validation = [] } = {}) => {
  if (!["implemented", "validated"].includes(status)) throw new Error("Frappe implementation status must be implemented or validated.")
  const path = frappeScaffoldManifestPath(projectRoot, intentId)
  if (!await exists(path)) throw new Error(`Frappe scaffold manifest is missing: ${intentId}.`)
  const manifest = await readJson(path)
  const backendRoot = resolve(manifest.appPath)
  const placeholderFiles = []
  for (const relativePath of manifest.implementation?.placeholders ?? []) {
    const sourcePath = resolve(backendRoot, relativePath)
    if (!await exists(sourcePath)) {
      placeholderFiles.push(`${relativePath} is missing`)
      continue
    }
    const source = await readFile(sourcePath, "utf8")
    if (source.includes("NotImplementedError")) placeholderFiles.push(relativePath)
  }
  if (placeholderFiles.length) throw new Error(`Frappe implementation still contains placeholders: ${placeholderFiles.join(", ")}`)
  const evidence = [...new Set(validation.map((entry) => `${entry}`.trim()).filter(Boolean))]
  if (status === "validated" && !evidence.length) throw new Error("Validated Frappe implementations require --validation evidence.")
  const next = {
    ...manifest,
    implementation: {
      status,
      placeholders: [],
      validation: evidence,
      rule: "This state records implementation maturity; frappe check still validates the manifest contract.",
    },
  }
  const errors = validateFrappeScaffoldManifest(next)
  if (errors.length) throw new Error(errors.join("\n"))
  await writeJson(path, next)
  return next
}

// endregion FRAPPE BACKEND SCAFFOLD
