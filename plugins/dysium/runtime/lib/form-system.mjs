import { readdir } from "node:fs/promises"
import { resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region FORM SYSTEM CONTRACTS
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const audienceConsequenceFields = ["actor", "need", "risk", "consequence", "validationPrompt", "fallback"]

const unique = (values) => [...new Set(values.filter(Boolean))]
const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
const snake = (value) => `${value ?? ""}`.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "form"
const titleFromId = (id) => id.split("-").map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(" ")

const editableOperationalDocTypes = (contract) => (contract.planes?.domain?.docTypeContracts ?? []).filter((docType) => (
  ["workflow", "manager-setup"].includes(docType.exposure)
  && !docType.istable
  && Array.isArray(docType.fields)
  && docType.fields.some((field) => !field.hidden && !field.read_only)
))

const fieldComponentContract = (field) => {
  const type = field.fieldtype ?? "Data"
  if (type === "Check") return { public: "SystemCheckbox", kind: "checkbox" }
  if (type === "Select") return { public: "SystemSelect", kind: "select" }
  if (["Link", "Dynamic Link"].includes(type)) return { public: "SystemSelect", kind: "backend-select" }
  if (["Small Text", "Text", "Long Text", "Code", "JSON"].includes(type)) return { public: "SystemTextarea", kind: "textarea" }
  if (type === "Table") return { public: "SystemTable", kind: "child-table" }
  return {
    public: "SystemInput",
    kind: ["Currency", "Float", "Int", "Percent"].includes(type) ? "number" : type === "Date" ? "date" : type === "Datetime" ? "datetime-local" : type === "Password" ? "password" : type.startsWith("Attach") ? "file" : "text",
  }
}

const fieldGroup = (field) => {
  if (field.hidden || field.read_only) return "system-metadata"
  if (/note|description|contact|email|phone|image|source|brand|package/.test(field.fieldname)) return /note|description/.test(field.fieldname) ? "notes" : "supporting-evidence"
  if (field.reqd || /name|barcode|category|uom|price|level|serves|supplier|parent/.test(field.fieldname)) return /name|barcode|category/.test(field.fieldname) ? "identity" : "required-inputs"
  return "supporting-evidence"
}

const fieldOptionsContract = (field) => {
  if (field.fieldtype === "Select") return { type: "static", values: `${field.options ?? ""}`.split("\n").filter(Boolean) }
  if (field.fieldtype === "Link") return { type: "backend", doctype: field.options }
  if (field.fieldtype === "Dynamic Link") return { type: "backend-dynamic", doctypeField: field.options }
  if (field.fieldtype === "Table") return { type: "child-table", doctype: field.options }
  return null
}

const fieldPresentation = (docType, field) => {
  const isItem = / Item$/.test(docType.name)
  if (isItem && field.fieldname === "selling_price") return { prefix: "R", min: 0, step: 0.1 }
  if (isItem && field.fieldname === "reorder_level") return {
    min: 0,
    step: 0.1,
    hint: "The on-hand quantity at or below which this item is marked low.",
  }
  if (["Currency", "Float", "Int", "Percent"].includes(field.fieldtype)) return { min: 0, step: field.fieldtype === "Int" ? 1 : 0.1 }
  return {}
}

// A record that can be created can be corrected and taken away, by default
// (DYI-1ad7bdb44aad: a live project's client could not edit or remove stock, problems
// or vaccinations because the generator only made create paths). A submitted
// record is amended or cancelled rather than edited or deleted; a record with
// an is_active flag is removed by clearing it, so it can be restored.
const recordOperations = (docType) => {
  const noun = docType.name.replace(/^\S+\s/, "")
  if (docType.is_submittable) return [
    { id: "amend", label: `Amend ${noun}`, handler: "amend_record" },
    { id: "cancel", label: `Cancel ${noun}`, handler: "cancel_record" },
  ]
  const soft = (docType.fields ?? []).some((field) => field.fieldname === "is_active")
  return [
    { id: "update", label: "Save changes", handler: "update_record" },
    { id: "remove", label: `Remove ${noun}`, handler: soft ? "deactivate_record" : "remove_record" },
    { id: "restore", label: `Restore ${noun}`, handler: soft ? "reactivate_record" : "restore_record" },
  ]
}

const CORRECTION_PAIRS = [["update", "remove"], ["amend", "cancel"]]

const operationalRecordForm = (docType) => {
  const visibleFields = docType.fields.filter((field) => !field.hidden && field.fieldname !== "is_active")
  const fields = visibleFields.map((field) => ({
    fieldname: field.fieldname,
    label: field.label,
    fieldtype: field.fieldtype ?? "Data",
    component: fieldComponentContract(field),
    group: fieldGroup(field),
    span: ["Small Text", "Text", "Long Text", "Code", "JSON", "Table", "Attach Image"].includes(field.fieldtype) ? 2 : 1,
    required: Boolean(field.reqd),
    readOnly: Boolean(field.read_only),
    default: field.default,
    optionsSource: fieldOptionsContract(field),
    ...fieldPresentation(docType, field),
  }))
  const groupOrder = ["identity", "required-inputs", "supporting-evidence", "notes", "system-metadata"]
  return {
    id: snake(docType.name).replace(/_/g, "-"),
    doctype: docType.name,
    purpose: docType.purpose,
    layoutId: "task-first-record-form",
    fieldOrder: fields.map((field) => field.fieldname),
    groups: groupOrder.map((id) => ({ id, fields: fields.filter((field) => field.group === id).map((field) => field.fieldname) })).filter((group) => group.fields.length),
    responsive: { mobileColumns: 1, desktopColumns: 2, collapseBelow: "48rem" },
    fields,
    actions: [{ id: "submit", label: `Save ${docType.name.replace(/^\S+\s/, "")}`, handler: "setup_command" }, ...recordOperations(docType)],
    optionsSources: unique(fields.map((field) => field.optionsSource?.doctype)),
  }
}

export const formSystemPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/forms/${id}/contract.json`)

const validateFormExecutionContract = (owner, contract, errors) => {
  if (!contract?.customHandlers || !Object.keys(contract.customHandlers).length) errors.push(`${owner}: customHandlers are required.`)
  if (!contract?.validationBehavior?.mode) errors.push(`${owner}: validationBehavior.mode is required.`)
  if (!Array.isArray(contract?.validationBehavior?.serverChecks) || !contract.validationBehavior.serverChecks.length) errors.push(`${owner}: validationBehavior.serverChecks are required.`)
  if (!contract?.roleVisibility?.primaryRole) errors.push(`${owner}: roleVisibility.primaryRole is required.`)
  if (!Array.isArray(contract?.roleVisibility?.adminRoles) || !contract.roleVisibility.adminRoles.length) errors.push(`${owner}: roleVisibility.adminRoles are required.`)
}

export const inferFormWorkflows = ({ prompt = "", features = [], kind = "application" } = {}) => {
  const text = `${prompt} ${features.join(" ")} ${kind}`.toLowerCase()
  const workflows = []
  if (/\b(ai upload|upload form|receipt (?:ai|upload|ocr|review)|document (?:upload|extraction|review)|ocr (?:form|upload|review)|pydantic (?:form|schema))\b/.test(text)) workflows.push("ai-upload-review")
  if (/\b(xlsx|xls|csv|spreadsheet|workbook|importer|structured import|price import|data import|bulk import)\b/.test(text)) workflows.push("structured-importer")
  if (kind === "operations") workflows.push("operational-records")
  return unique(workflows)
}

const formDocTypes = (systemName, workflows) => {
  const prefix = compactWhitespace(systemName) || "System"
  const docTypes = []
  if (workflows.includes("ai-upload-review")) {
    docTypes.push(`${prefix} Upload Batch`, `${prefix} Extracted Draft`, `${prefix} Review Decision`)
  }
  if (workflows.includes("structured-importer")) {
    docTypes.push(`${prefix} Import Template`, `${prefix} Import Batch`, `${prefix} Import Row`)
  }
  return unique(docTypes)
}

const formServices = (systemName, workflows) => {
  const prefix = compactWhitespace(systemName) || "System"
  const services = []
  if (workflows.includes("ai-upload-review")) {
    services.push(`${prefix} upload intake service`, `${prefix} AI extraction proposal service`, `${prefix} review decision service`, `${prefix} deterministic submit service`)
  }
  if (workflows.includes("structured-importer")) {
    services.push(`${prefix} import template service`, `${prefix} workbook validation service`, `${prefix} import preview service`, `${prefix} import commit service`)
  }
  return unique(services)
}

const formUseCase = (workflow) => {
  if (workflow === "operational-records") {
    return {
      id: workflow,
      actor: "Manager",
      job: "Create and update operational setup records through layout-driven forms backed by Frappe contracts.",
      controls: ["Record type", "Required fields", "Save"],
      outputs: ["Validated record", "Audit result"],
    }
  }
  if (workflow === "structured-importer") {
    return {
      id: "structured-importer",
      actor: "Operator",
      job: "Upload a spreadsheet, validate required columns, review row-level issues, and commit deterministic records.",
      controls: ["Template", "File", "Validate", "Commit approved rows"],
      outputs: ["Header status", "Import preview", "Error rows", "Created count", "Skipped count"],
    }
  }
  return {
    id: "ai-upload-review",
    actor: "Operator",
    job: "Upload a document, receive a schema-bound AI proposal, correct it, and submit through backend-owned validation.",
    controls: ["File", "Extraction schema", "Review fields", "Approve or reject"],
    outputs: ["Upload status", "Extracted proposal", "Confidence notes", "Validation errors", "Submitted record"],
  }
}

const formAudienceConsequence = (workflow) => {
  if (workflow === "operational-records") {
    return {
      actor: "Manager",
      need: "Maintain operational setup without navigating raw backend forms.",
      risk: "Important fields become hard to find when the interface copies backend field order without task priority.",
      consequence: "Identity and operational fields must come first, with secondary metadata grouped later.",
      validationPrompt: "Can the manager complete the record from critical fields first and understand every non-obvious threshold?",
      fallback: "Keep the same schema, labels, ordering, validation, and save action in a single-column form.",
    }
  }
  if (workflow === "structured-importer") {
    return {
      actor: "Operator",
      need: "Import structured records without losing row-level evidence or committing bad data.",
      risk: "The workflow fails when imported rows commit before the operator can inspect validation results.",
      consequence: "The operator needs clear created, skipped, and error counts before the backend mutates records.",
      validationPrompt: "Can the operator validate headers, inspect row issues, and choose when approved rows commit?",
      fallback: "Keep template download, file upload, row preview, and error output available without enhanced client behavior.",
    }
  }
  return {
    actor: "Operator",
    need: "Review an AI-generated proposal before any backend-owned write becomes final.",
    risk: "The workflow fails when AI output appears authoritative or bypasses deterministic validation.",
    consequence: "The operator must see proposal confidence, validation errors, and approval state before submission.",
    validationPrompt: "Can the operator distinguish AI proposal from approved data and recover from malformed output?",
    fallback: "Keep manual review fields, approval controls, and backend validation errors available without AI enhancement.",
  }
}

const formRoleVisibility = (workflow) => ({
  primaryRole: "Operator",
  adminRoles: ["System Manager"],
  hiddenFrom: workflow === "structured-importer" ? ["Guest", "Customer"] : ["Guest"],
  allFormsAdmin: true,
  rule: "Workflow users see only task controls and standardized outputs; System Manager keeps full DocType access in hidden all-forms admin.",
})

const formValidationBehavior = (workflow) => workflow === "structured-importer" ? {
  mode: "deterministic-row-validation",
  clientChecks: ["file selected", "template selected"],
  serverChecks: ["required headers", "row schema", "duplicate policy", "commit permission"],
  blockedState: "Rows remain preview-only until validation passes and the operator commits.",
} : workflow === "operational-records" ? {
  mode: "schema-and-backend-validation",
  clientChecks: ["required fields", "numeric bounds", "available option selected"],
  serverChecks: ["field allowlist", "role permission", "business invariant", "idempotent setup command"],
  blockedState: "The form remains editable and shows field-level errors until backend validation passes.",
} : {
  mode: "proposal-review-validation",
  clientChecks: ["file selected", "schema selected", "approval decision present"],
  serverChecks: ["schema-bound AI output", "review corrections", "permission", "deterministic submit"],
  blockedState: "AI proposals remain drafts until a reviewer approves and backend validation passes.",
}

const formCustomHandlers = (workflow) => workflow === "structured-importer" ? {
  validate: "validate_import_workbook",
  preview: "preview_import_rows",
  submit: "commit_validated_import_rows",
} : workflow === "operational-records" ? {
  submit: "setup_command",
  options: "stock_bootstrap",
} : {
  extract: "create_ai_upload_proposal",
  validate: "validate_reviewed_proposal",
  submit: "submit_approved_upload",
}

const formBlock = (workflow) => {
  if (workflow === "operational-records") {
    return {
      id: workflow,
      job: "Render editable Frappe records through selected Desyium layouts and public field component owners.",
      disclosure: "workflow",
      surfaces: ["dashboard", "admin"],
      controls: ["Record type", "Required fields", "Save"],
      outputs: ["Validated record", "Audit result"],
      incomingHandoff: "A manager selects a setup record to create or update.",
      outgoingHandoff: "The backend setup command returns the saved role-scoped projection.",
      formWorkflow: workflow,
      validationBehavior: formValidationBehavior(workflow),
      roleVisibility: formRoleVisibility(workflow),
      customHandlers: formCustomHandlers(workflow),
    }
  }
  if (workflow === "structured-importer") {
    return {
      id: "structured-importer",
      job: "Expose a lean import workflow while the backend owns templates, header checks, row validation, and commit.",
      disclosure: "workflow",
      surfaces: ["dashboard", "mobile", "admin"],
      controls: ["Template", "File", "Validate", "Commit approved rows"],
      outputs: ["Header status", "Import preview", "Error rows", "Created count", "Skipped count"],
      incomingHandoff: "Operator has a data file and needs deterministic import proof.",
      outgoingHandoff: "Records are committed or blocked with row-level reasons.",
      formWorkflow: "structured-importer",
      validationBehavior: formValidationBehavior("structured-importer"),
      roleVisibility: formRoleVisibility("structured-importer"),
      customHandlers: formCustomHandlers("structured-importer"),
    }
  }
  return {
    id: "ai-upload-review",
    job: "Expose a lean upload and review workflow while AI remains proposal-only and backend submission stays deterministic.",
    disclosure: "workflow",
    surfaces: ["dashboard", "mobile", "admin"],
    controls: ["File", "Extraction schema", "Review fields", "Approve or reject"],
    outputs: ["Upload status", "Extracted proposal", "Confidence notes", "Validation errors", "Submitted record"],
    incomingHandoff: "Operator has an unstructured document and needs a safe draft.",
    outgoingHandoff: "Approved data is submitted through backend validation or returned for correction.",
    formWorkflow: "ai-upload-review",
    validationBehavior: formValidationBehavior("ai-upload-review"),
    roleVisibility: formRoleVisibility("ai-upload-review"),
    customHandlers: formCustomHandlers("ai-upload-review"),
  }
}

const formDocTypeFields = (name, workflow) => {
  if (name.includes("Upload Batch")) {
    return [
      { fieldname: "source_file", label: "Source File", fieldtype: "Attach", reqd: 1 },
      { fieldname: "status", label: "Status", fieldtype: "Select", options: "Uploaded\nExtracted\nNeeds Review\nApproved\nRejected\nSubmitted", reqd: 1 },
      { fieldname: "schema_id", label: "Schema ID", fieldtype: "Data" },
      { fieldname: "proposal_json", label: "Proposal JSON", fieldtype: "JSON" },
    ]
  }
  if (name.includes("Extracted Draft")) {
    return [
      { fieldname: "upload_batch", label: "Upload Batch", fieldtype: "Link", options: "Dynamic Link", reqd: 1 },
      { fieldname: "field_values", label: "Field Values", fieldtype: "JSON", reqd: 1 },
      { fieldname: "confidence_notes", label: "Confidence Notes", fieldtype: "Small Text" },
      { fieldname: "validation_errors", label: "Validation Errors", fieldtype: "JSON" },
    ]
  }
  if (name.includes("Review Decision")) {
    return [
      { fieldname: "reference_doctype", label: "Reference DocType", fieldtype: "Data", reqd: 1 },
      { fieldname: "reference_name", label: "Reference Name", fieldtype: "Data", reqd: 1 },
      { fieldname: "decision", label: "Decision", fieldtype: "Select", options: "Approve\nReject\nNeeds Correction", reqd: 1 },
      { fieldname: "reason", label: "Reason", fieldtype: "Small Text" },
    ]
  }
  if (name.includes("Import Template")) {
    return [
      { fieldname: "template_name", label: "Template Name", fieldtype: "Data", reqd: 1 },
      { fieldname: "target_doctype", label: "Target DocType", fieldtype: "Data", reqd: 1 },
      { fieldname: "required_headers", label: "Required Headers", fieldtype: "JSON", reqd: 1 },
      { fieldname: "is_active", label: "Is Active", fieldtype: "Check" },
    ]
  }
  if (name.includes("Import Batch")) {
    return [
      { fieldname: "template", label: "Template", fieldtype: "Link", options: `${name.replace("Import Batch", "Import Template")}`, reqd: 1 },
      { fieldname: "source_file", label: "Source File", fieldtype: "Attach", reqd: 1 },
      { fieldname: "status", label: "Status", fieldtype: "Select", options: "Uploaded\nValidated\nReady\nCommitted\nFailed", reqd: 1 },
      { fieldname: "summary_json", label: "Summary JSON", fieldtype: "JSON" },
    ]
  }
  return [
    { fieldname: "import_batch", label: "Import Batch", fieldtype: "Link", options: `${name.replace("Import Row", "Import Batch")}`, reqd: 1 },
    { fieldname: "row_number", label: "Row Number", fieldtype: "Int", reqd: 1 },
    { fieldname: "row_payload", label: "Row Payload", fieldtype: "JSON", reqd: 1 },
    { fieldname: "row_status", label: "Row Status", fieldtype: "Select", options: "Valid\nWarning\nError\nCommitted", reqd: 1 },
    { fieldname: "error_message", label: "Error Message", fieldtype: "Small Text" },
  ]
}

const formDocTypeContract = (name, workflow, testsRequired) => ({
  name,
  purpose: workflow === "structured-importer" ? "Backend-owned import state and row proof." : "Backend-owned upload, extraction, review, and submission state.",
  exposure: name.includes("Template") || name.includes("Row") || name.includes("Decision") ? "hidden-admin" : "workflow",
  layout: name.includes("Template") || name.includes("Row") || name.includes("Decision") ? "all-forms-admin-table" : "task-first-record-form",
  fieldOrder: formDocTypeFields(name, workflow).map((field) => field.fieldname),
  actions: [
    { id: "save-draft", job: "Preserve a record before business-state commit." },
    { id: "submit", job: "Submit through backend validation and workflow logic." },
  ],
  visibility: {
    allFormsAdmin: true,
    normalWorkflow: !(name.includes("Template") || name.includes("Row") || name.includes("Decision")),
  },
  source: "dysium-form-system",
  controllerRequired: true,
  permissionsRequired: true,
  fields: formDocTypeFields(name, workflow),
  permissions: [{ role: "System Manager", read: 1, write: 1, create: 1, delete: 0, export: 1, report: 1 }],
  roleVisibility: formRoleVisibility(workflow),
  customHandlers: formCustomHandlers(workflow),
  validationBehavior: formValidationBehavior(workflow),
  testsRequired,
})

const formServiceContract = (name, workflow, usedBy) => ({
  name,
  purpose: workflow === "structured-importer"
    ? "Validate, preview, and commit imported rows from backend-owned templates."
    : "Create upload proposals, keep AI output reviewable, and submit only after deterministic backend validation.",
  endpoint: snake(name),
  whitelisted: true,
  ownsValidation: true,
  ownsStateTransition: /commit|submit|decision|validation/i.test(name),
  customHandlers: formCustomHandlers(workflow),
  validationBehavior: formValidationBehavior(workflow),
  roleVisibility: formRoleVisibility(workflow),
  input: workflow === "structured-importer" ? ["template id", "attached workbook", "validated row decisions"] : ["attached file", "schema id", "review corrections", "approval decision"],
  output: workflow === "structured-importer" ? ["header status", "row preview", "error rows", "commit counts"] : ["proposal payload", "validation errors", "review status", "submitted record"],
  permissions: ["System Manager"],
  usedBy: [usedBy],
})

export const buildFormSystemContract = (contract, workflows = inferFormWorkflows({ prompt: contract.prompt, features: contract.system?.featureHints, kind: contract.system?.kind })) => {
  const selected = unique(workflows)
  const generatedWorkflows = selected.filter((workflow) => workflow !== "operational-records")
  const docTypes = formDocTypes(contract.system.name, generatedWorkflows)
  const services = formServices(contract.system.name, generatedWorkflows)
  const generatedDocTypeContracts = docTypes.map((name) => {
    const workflow = name.includes("Import") ? "structured-importer" : "ai-upload-review"
    return formDocTypeContract(name, workflow, [])
  })
  const recordForms = [
    ...selected.includes("operational-records") ? editableOperationalDocTypes(contract).map(operationalRecordForm) : [],
    ...generatedDocTypeContracts.filter((docType) => docType.exposure === "workflow").map(operationalRecordForm),
  ]
  if (!selected.length && !recordForms.length) return null
  const useCases = selected.map(formUseCase)
  const blocks = selected.map(formBlock)
  const tests = unique([
    ...selected.includes("ai-upload-review") ? ["AI extraction is proposal-only", "review approval gates deterministic submit", "schema validation rejects malformed AI output"] : [],
    ...selected.includes("structured-importer") ? ["required headers are validated", "row preview does not commit records", "commit returns created skipped and error counts"] : [],
  ])
  return {
    schemaVersion: 1,
    id: contract.id,
    systemId: contract.id,
    responsibility: "Standardize operational records, AI review, and structured imports as backend-first Dysium workflows.",
    workflows: selected.map((workflow) => ({
      id: workflow,
      sourceLessons: workflow === "operational-records"
        ? ["Frappe DocType field contracts", "selected Desyium form layout"]
        : workflow === "structured-importer"
          ? ["a kitchen stock workbook import", "deterministic row counts"]
          : ["a supplier price list read by a model", "a receipt read into an expense"],
      frontendRule: "Expose only four-ish workflow controls and standardized outputs; keep full maintenance in hidden admin/all-forms.",
      backendRule: workflow === "structured-importer" ? "Validation and commits are deterministic Frappe services." : "AI creates proposals only; Frappe services own approval and final writes.",
      audienceConsequence: formAudienceConsequence(workflow),
      roleVisibility: formRoleVisibility(workflow),
      validationBehavior: formValidationBehavior(workflow),
      customHandlers: formCustomHandlers(workflow),
      block: formBlock(workflow).id,
    })),
    domainAdditions: {
      docTypes,
      services,
      docTypeContracts: docTypes.map((name) => {
        const workflow = name.includes("Import") ? "structured-importer" : "ai-upload-review"
        return formDocTypeContract(name, workflow, tests)
      }),
      serviceContracts: services.map((name) => {
        const workflow = name.includes("import") || name.includes("workbook") ? "structured-importer" : "ai-upload-review"
        return formServiceContract(name, workflow, workflow)
      }),
    },
    recordForms,
    experienceAdditions: { useCases, blocks },
    validationAdditions: tests,
    visibility: {
      leanControlsPerWorkflow: 4,
      hiddenMaintenance: ["template fields", "raw extracted JSON", "row payloads", "audit decisions", "all DocType fields"],
      invariant: "The frontend is a workflow surface, not a copy of the backend schema.",
    },
  }
}

export const applyFormSystemToIntent = (contract, formSystem = buildFormSystemContract(contract)) => {
  if (!formSystem) return { contract, formSystem: null }
  const next = structuredClone(contract)
  next.system.featureHints = unique([...(next.system.featureHints ?? []), ...formSystem.workflows.map((workflow) => workflow.id)])
  next.planes.domain.docTypes = unique([...(next.planes.domain.docTypes ?? []), ...formSystem.domainAdditions.docTypes])
  next.planes.domain.services = unique([...(next.planes.domain.services ?? []), ...formSystem.domainAdditions.services])
  next.planes.domain.docTypeContracts = [...(next.planes.domain.docTypeContracts ?? []), ...formSystem.domainAdditions.docTypeContracts]
  next.planes.domain.serviceContracts = [...(next.planes.domain.serviceContracts ?? []), ...formSystem.domainAdditions.serviceContracts]
  next.planes.experience.useCases = [...next.planes.experience.useCases, ...formSystem.experienceAdditions.useCases]
  next.planes.experience.blocks = [...next.planes.experience.blocks, ...formSystem.experienceAdditions.blocks]
  next.validation.backendUnitTests = unique([...(next.validation.backendUnitTests ?? []), ...formSystem.validationAdditions])
  next.validation.contractChecks = unique([...(next.validation.contractChecks ?? []), "form-system contract validation"])
  next.generation.moduleContractsRequired = unique([...(next.generation.moduleContractsRequired ?? []), "form-system"])
  return { contract: next, formSystem }
}

export const saveFormSystemContract = async (projectRoot, formSystem) => {
  if (!formSystem) return null
  const errors = validateFormSystemContract(formSystem)
  if (errors.length) throw new Error(errors.join("\n"))
  const path = formSystemPath(projectRoot, formSystem.id)
  await writeJson(path, formSystem)
  return path
}

export const loadFormSystemContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/forms")
  if (!await exists(root)) return []
  const dirs = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
  const loaded = await Promise.all(dirs.map(async (id) => {
    const path = formSystemPath(projectRoot, id)
    if (!await exists(path)) return null
    return { id, name: "contract.json", contract: await readJson(path) }
  }))
  return loaded.filter(Boolean)
}

export const validateFormSystemContract = (contract) => {
  const errors = []
  if (!contract || typeof contract !== "object") return ["Form system contract must be an object."]
  if (contract.schemaVersion !== 1) errors.push(`${contract.id ?? "form-system"}: form system schemaVersion must be 1.`)
  if (!idPattern.test(contract.id ?? "")) errors.push(`Invalid form system id: ${contract.id}`)
  if (!Array.isArray(contract.workflows) || !contract.workflows.length) errors.push(`${contract.id}: form workflows are required.`)
  for (const workflow of contract.workflows ?? []) {
    if (!idPattern.test(workflow.id ?? "")) errors.push(`${contract.id}: invalid form workflow id ${workflow.id}.`)
    if (!workflow.backendRule) errors.push(`${contract.id}/${workflow.id}: backendRule is required.`)
    if (!workflow.frontendRule) errors.push(`${contract.id}/${workflow.id}: frontendRule is required.`)
    for (const field of audienceConsequenceFields) if (!workflow.audienceConsequence?.[field]) errors.push(`${contract.id}/${workflow.id}: audienceConsequence.${field} is required.`)
    validateFormExecutionContract(`${contract.id}/${workflow.id}`, workflow, errors)
  }
  const operational = contract.workflows?.some((workflow) => workflow.id === "operational-records")
  if (!operational && (!Array.isArray(contract.domainAdditions?.docTypeContracts) || !contract.domainAdditions.docTypeContracts.length)) errors.push(`${contract.id}: form DocType contracts are required.`)
  for (const docType of contract.domainAdditions?.docTypeContracts ?? []) {
    if (!docType.layout) errors.push(`${contract.id}: ${docType.name} layout is required.`)
    if (!Array.isArray(docType.fieldOrder) || !docType.fieldOrder.length) errors.push(`${contract.id}: ${docType.name} fieldOrder is required.`)
    if (!Array.isArray(docType.actions) || !docType.actions.length) errors.push(`${contract.id}: ${docType.name} actions are required.`)
    if (typeof docType.visibility?.allFormsAdmin !== "boolean") errors.push(`${contract.id}: ${docType.name} all-forms admin visibility is required.`)
    validateFormExecutionContract(`${contract.id}: ${docType.name}`, docType, errors)
  }
  if (!operational && (!Array.isArray(contract.domainAdditions?.serviceContracts) || !contract.domainAdditions.serviceContracts.length)) errors.push(`${contract.id}: form service contracts are required.`)
  for (const service of contract.domainAdditions?.serviceContracts ?? []) validateFormExecutionContract(`${contract.id}: ${service.name}`, service, errors)
  if (operational && (!Array.isArray(contract.recordForms) || !contract.recordForms.length)) errors.push(`${contract.id}: operational record forms are required.`)
  for (const form of contract.recordForms ?? []) {
    if (!form.layoutId) errors.push(`${contract.id}/${form.id}: layoutId is required.`)
    if (!Array.isArray(form.groups) || !form.groups.length) errors.push(`${contract.id}/${form.id}: layout groups are required.`)
    if (!form.responsive?.mobileColumns || !form.responsive?.desktopColumns) errors.push(`${contract.id}/${form.id}: responsive layout is required.`)
    if (!Array.isArray(form.fields) || !form.fields.length) errors.push(`${contract.id}/${form.id}: mapped fields are required.`)
    const operations = new Set((form.actions ?? []).map((action) => action.id))
    const exempt = typeof form.crudExemption === "string" && form.crudExemption.trim().length >= 20
    if (operations.has("submit") && !exempt && !CORRECTION_PAIRS.some((pair) => pair.every((id) => operations.has(id)))) {
      errors.push(`${contract.id}/${form.id}: a form that creates ${form.doctype} must also let it be corrected and removed (update and remove, or amend and cancel), or record crudExemption with the reason.`)
    }
    for (const field of form.fields ?? []) {
      if (!field.component?.public?.startsWith("System")) errors.push(`${contract.id}/${form.id}/${field.fieldname}: public System component owner is required.`)
      if (!field.group) errors.push(`${contract.id}/${form.id}/${field.fieldname}: layout group is required.`)
      if (![1, 2].includes(field.span)) errors.push(`${contract.id}/${form.id}/${field.fieldname}: field span must be 1 or 2.`)
    }
  }
  if (!Array.isArray(contract.experienceAdditions?.blocks) || !contract.experienceAdditions.blocks.length) errors.push(`${contract.id}: form blocks are required.`)
  if (contract.visibility?.leanControlsPerWorkflow > 5) errors.push(`${contract.id}: form workflows must stay lean and expose no more than five primary controls.`)
  return errors
}

// endregion FORM SYSTEM CONTRACTS
