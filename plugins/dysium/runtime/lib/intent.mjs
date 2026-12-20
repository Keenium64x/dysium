import { mkdir, readdir, rm, writeFile } from "node:fs/promises"
import { resolve } from "node:path"
import { exists, readJson, writeJson } from "./io.mjs"
import { resolveInside } from "./paths.mjs"
import { resolveDomainProfile } from "./domain-profiles.mjs"

// =============================================================================
// region INTENT CONTRACT COMPILER
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const knownSurfaces = new Set(["website", "dashboard", "mobile", "native", "admin", "all-forms", "ecommerce"])
const knownModes = new Set(["explore", "correction", "implementation"])
const knownPriorities = new Set(["backend-first", "balanced", "frontend-first"])
const knownSystemKinds = new Set(["application", "website", "operations", "ecommerce"])
const knownFeatureHints = new Set(["auth", "seo", "ssr", "mobile-shell", "pull-to-refresh", "ecommerce", "checkout", "catalogue", "cart", "orders", "inventory", "payments", "admin", "all-forms", "dashboard", "roles", "audit", "notifications", "native"])

const titleFromId = (id) => id.split("-").map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(" ")
const compactWhitespace = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()
const unique = (values) => [...new Set(values.filter(Boolean))]

const splitList = (value) => {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitList)
  return `${value}`.split(",").map((entry) => compactWhitespace(entry)).filter(Boolean)
}

const kebab = (value, fallback = "system") => {
  const id = compactWhitespace(value).toLowerCase().replace(/['"]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return idPattern.test(id) ? id : fallback
}

const hasAny = (text, terms) => terms.some((term) => text.includes(term))

const inferSystemKind = (text, explicitKind) => {
  if (explicitKind) {
    if (!knownSystemKinds.has(explicitKind)) throw new Error(`Unknown intent kind: ${explicitKind}.`)
    return explicitKind
  }
  if (hasAny(text, ["shop", "store", "ecommerce", "e-commerce", "checkout", "cart", "product catalogue", "catalogue"])) return "ecommerce"
  if (hasAny(text, ["dashboard", "admin", "operator", "operations", "stock", "inventory", "production"])) return "operations"
  if (hasAny(text, ["website", "landing", "seo", "public", "marketing"])) return "website"
  return "application"
}

const inferSurfaces = (text, explicitSurfaces, kind) => {
  const surfaces = splitList(explicitSurfaces).map((entry) => kebab(entry))
  for (const surface of surfaces) if (!knownSurfaces.has(surface)) throw new Error(`Unknown intent surface: ${surface}.`)
  if (kind === "ecommerce") surfaces.push("website", "dashboard", "mobile", "admin", "ecommerce")
  if (hasAny(text, ["website", "landing", "public", "seo"])) surfaces.push("website")
  if (hasAny(text, ["dashboard", "desktop", "operator", "operations"])) surfaces.push("dashboard")
  if (hasAny(text, ["mobile", "phone", "worker", "native", "app"])) surfaces.push("mobile")
  if (hasAny(text, ["native", "capacitor", "ios", "android"])) surfaces.push("native")
  if (hasAny(text, ["admin", "all forms", "all-forms", "setup"])) surfaces.push("admin", "all-forms")
  return unique(surfaces.length ? surfaces : ["website", "dashboard"])
}

const inferFeatures = (text, explicitFeatures, kind, surfaces) => {
  const features = splitList(explicitFeatures).map((entry) => kebab(entry))
  if (surfaces.includes("website")) features.push("seo", "ssr")
  if (surfaces.includes("mobile")) features.push("mobile-shell", "pull-to-refresh")
  if (surfaces.includes("native")) features.push("native", "mobile-shell")
  if (surfaces.includes("admin") || surfaces.includes("all-forms")) features.push("admin", "all-forms")
  if (kind === "ecommerce") features.push("ecommerce", "catalogue", "cart", "checkout", "orders", "payments", "inventory", "admin")
  if (hasAny(text, ["login", "auth", "account", "role", "tenant"])) features.push("auth", "roles")
  if (hasAny(text, ["audit", "history", "approval", "protected"])) features.push("audit")
  return unique(features).map((feature) => knownFeatureHints.has(feature) ? feature : feature)
}

const inferDocTypes = (kind, features, noun) => {
  const base = [`${noun} Setting`, `${noun} Event`]
  if (kind === "ecommerce") base.push("Product", "Product Category", "Customer", "Cart", "Sales Order", "Payment", "Inventory Location", "Inventory Event")
  else if (kind === "operations") base.push(`${noun} Item`, `${noun} Task`, `${noun} Batch`, `${noun} Audit`)
  else base.push(`${noun} Page`, `${noun} Lead`, `${noun} Submission`)
  if (features.includes("roles")) base.push(`${noun} Role Assignment`)
  if (features.includes("audit") && !base.some((entry) => entry.endsWith("Audit"))) base.push(`${noun} Audit`)
  return unique(base)
}

const inferServices = (kind, features, noun) => {
  const services = [`${noun} query service`, `${noun} command service`, `${noun} permission service`]
  if (kind === "ecommerce") services.push("catalogue service", "cart service", "checkout service", "payment confirmation service", "order fulfilment service")
  if (features.includes("seo")) services.push("public route SEO service")
  if (features.includes("pull-to-refresh")) services.push("mobile refresh service")
  if (features.includes("audit")) services.push("audit event service")
  return unique(services)
}

const snake = (value) => `${value ?? ""}`.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "system"

const field = (fieldname, label, fieldtype = "Data", options = undefined, reqd = 0) => ({
  fieldname,
  label,
  fieldtype,
  ...(options ? { options } : {}),
  reqd,
})

const commonDocTypeFields = (name) => {
  if (name.endsWith("Setting")) return [field("is_enabled", "Is Enabled", "Check"), field("default_status", "Default Status", "Data")]
  if (name.endsWith("Event")) return [field("event_type", "Event Type", "Data", undefined, 1), field("subject", "Subject", "Data", undefined, 1), field("payload", "Payload", "JSON")]
  if (name.includes("Audit")) return [field("reference_doctype", "Reference DocType", "Data"), field("reference_name", "Reference Name", "Data"), field("decision", "Decision", "Data"), field("reason", "Reason", "Small Text")]
  return [field("title", "Title", "Data", undefined, 1), field("status", "Status", "Select", "Draft\nActive\nPaused\nClosed"), field("owner_user", "Owner User", "Link", "User")]
}

const ecommerceDocTypeFields = (name) => ({
  Product: [field("product_name", "Product Name", "Data", undefined, 1), field("sku", "SKU", "Data"), field("category", "Category", "Link", "Product Category"), field("price", "Price", "Currency"), field("is_available", "Is Available", "Check")],
  "Product Category": [field("category_name", "Category Name", "Data", undefined, 1), field("parent_category", "Parent Category", "Link", "Product Category")],
  Customer: [field("customer_name", "Customer Name", "Data", undefined, 1), field("email", "Email", "Data"), field("phone", "Phone", "Data")],
  Cart: [field("customer", "Customer", "Link", "Customer"), field("cart_total", "Cart Total", "Currency"), field("status", "Status", "Select", "Open\nConverted\nAbandoned")],
  "Sales Order": [field("customer", "Customer", "Link", "Customer", 1), field("order_total", "Order Total", "Currency"), field("payment_status", "Payment Status", "Select", "Pending\nPaid\nFailed\nRefunded"), field("fulfilment_status", "Fulfilment Status", "Select", "Queued\nPicking\nDispatched\nComplete")],
  Payment: [field("sales_order", "Sales Order", "Link", "Sales Order", 1), field("amount", "Amount", "Currency", undefined, 1), field("provider", "Provider", "Data"), field("provider_reference", "Provider Reference", "Data"), field("status", "Status", "Select", "Pending\nConfirmed\nFailed")],
  "Inventory Location": [field("location_name", "Location Name", "Data", undefined, 1), field("is_active", "Is Active", "Check")],
  "Inventory Event": [field("product", "Product", "Link", "Product", 1), field("location", "Location", "Link", "Inventory Location"), field("quantity_delta", "Quantity Delta", "Float", undefined, 1), field("reason", "Reason", "Data")],
}[name])

const docTypeContractsFor = (docTypes, kind, validation, source = "intent-inference") => docTypes.map((name) => ({
  name,
  purpose: name.endsWith("Event") ? "Append-only business or audit event." : name.endsWith("Setting") ? "Project-level configuration and defaults." : "Business record owned by the domain plane.",
  exposure: name.includes("Setting") || name.includes("Audit") || name.includes("Event") ? "hidden-admin" : "workflow",
  source,
  controllerRequired: true,
  permissionsRequired: true,
  fields: kind === "ecommerce" ? ecommerceDocTypeFields(name) ?? commonDocTypeFields(name) : commonDocTypeFields(name),
  permissions: [{ role: "System Manager", read: 1, write: 1, create: 1, delete: 0, export: 1, report: 1 }],
  testsRequired: validation.backendUnitTests,
}))

const serviceContractsFor = (services, useCases) => services.map((name) => ({
  name,
  purpose: name.includes("permission") ? "Centralize role and permission decisions for generated blocks and Frappe endpoints." : name.includes("SEO") ? "Resolve public route metadata from backend truth." : name.includes("refresh") ? "Return the smallest stale-data payload required by the mobile shell." : "Backend API/service boundary consumed by use-case contracts.",
  endpoint: snake(name),
  whitelisted: true,
  ownsValidation: true,
  ownsStateTransition: /command|checkout|cart|payment|fulfil/i.test(name),
  input: ["validated kwargs from a Dysium use-case contract"],
  output: ["typed response payload for lean blocks", "standardized error state"],
  permissions: /catalogue|seo/i.test(name) ? ["Guest", "Website User", "System Manager"] : ["System Manager"],
  usedBy: useCases.filter((useCase) => name.includes(useCase.id.split("-")[0]) || /query|command|permission/i.test(name)).map((useCase) => useCase.id),
}))

const inferUseCases = (kind, features, noun) => {
  const useCases = kind === "ecommerce" ? [
    { id: "browse-catalogue", actor: "Customer", job: "Find products and understand the offer.", controls: ["Search/filter", "Category navigation"], outputs: ["Product cards", "Availability", "Price"] },
    { id: "manage-cart", actor: "Customer", job: "Choose quantities before checkout.", controls: ["Quantity", "Remove item"], outputs: ["Cart total", "Stock warnings"] },
    { id: "complete-checkout", actor: "Customer", job: "Place and pay for an order.", controls: ["Delivery details", "Payment action"], outputs: ["Order confirmation", "Payment state"] },
    { id: "fulfil-orders", actor: "Operator", job: "Process paid orders.", controls: ["Status action", "Assignment"], outputs: ["Order queue", "Exceptions"] },
  ] : [
    { id: "review-today", actor: "Operator", job: `See current ${noun.toLowerCase()} state.`, controls: ["Primary filter"], outputs: ["Key metrics", "Next required action"] },
    { id: "complete-workflow", actor: "Operator", job: "Finish the active workflow with minimal input.", controls: ["Required fields", "Submit action"], outputs: ["Result state", "Validation feedback"] },
    { id: "manage-exceptions", actor: "Manager", job: "Resolve blocked or unusual records.", controls: ["Decision action", "Note"], outputs: ["Exception list", "Audit trail"] },
  ]
  if (features.includes("all-forms")) useCases.push({ id: "maintain-system", actor: "Admin", job: "Access complete backend maintenance screens without cluttering normal workflows.", controls: ["DocType selector"], outputs: ["All forms access", "Permission state"] })
  return useCases
}

const blockForUseCase = (useCase, surfaces) => ({
  id: useCase.id,
  name: titleFromId(useCase.id),
  job: useCase.job,
  actor: useCase.actor,
  components: ["SystemButton", "SystemFieldGroup", "SystemMetric", "SystemRecordList"],
  patterns: ["FieldGroup", "MetricRow", "RecordList", "StatusFeedback"],
  controls: useCase.controls,
  outputs: useCase.outputs,
  surfaces: surfaces.filter((surface) => surface !== "all-forms"),
  disclosure: useCase.id === "maintain-system" ? "hidden-admin" : "lean-default",
})

const shellContracts = (surfaces, features) => surfaces.map((surface) => ({
  id: `${surface}-shell`,
  surface,
  responsibility: surface === "mobile" ? "Compact operator workflows with safe-area layout and refresh behavior." : surface === "website" ? "Public route presentation with SSR and SEO metadata." : surface === "all-forms" ? "Hidden full-system maintenance access." : "Application navigation, loading, errors, and permission states.",
  features: unique([
    surface === "website" ? "seo" : null,
    surface === "website" ? "ssr" : null,
    surface === "mobile" || surface === "native" ? "pull-to-refresh" : null,
    surface === "mobile" || surface === "native" ? "mobile-shell" : null,
    surface === "all-forms" ? "all-forms" : null,
    ...features.filter((feature) => ["auth", "roles", "admin"].includes(feature)),
  ]),
}))

const buildValidationPlan = (features, kind) => ({
  backendUnitTests: ["permission boundaries", "command idempotency", "state transitions", "derived totals and calculations", ...(kind === "ecommerce" ? ["cart totals", "checkout state changes", "inventory reservation"] : [])],
  contractChecks: ["intent contract validation", "module owner lookup", "page/block dependency direction"],
  frontendProof: ["generated route compiles", "lean block controls render", "loading/error/empty states exist"],
  platformProof: unique([features.includes("seo") ? "SSR/SEO metadata check" : null, features.includes("pull-to-refresh") ? "mobile pull-to-refresh lifecycle check" : null, features.includes("native") ? "native shell configuration check" : null]),
})

const seoRoutes = (systemName, primaryGoal, systemKind, surfaces, useCases) => surfaces.includes("website") ? [
  {
    path: "/",
    title: systemName,
    description: primaryGoal,
    source: "public route SEO service",
    blocks: useCases.slice(0, 3).map((useCase) => useCase.id),
  },
  ...(systemKind === "ecommerce" ? [
    { path: "/products", title: `${systemName} Products`, description: "Browse products, availability, and prices from backend catalogue truth.", source: "catalogue service", blocks: ["browse-catalogue"] },
    { path: "/checkout", title: `${systemName} Checkout`, description: "Complete checkout through backend cart, payment, and order contracts.", source: "checkout service", blocks: ["manage-cart", "complete-checkout"] },
  ] : []),
] : []

export const intentPath = (projectRoot, id) => resolveInside(projectRoot, `.desyium/intents/${id}.json`)
export const moduleContractRoot = (projectRoot, intentId) => resolveInside(projectRoot, `.desyium/modules/${intentId}`)
export const moduleContractPath = (projectRoot, intentId, moduleId) => resolveInside(projectRoot, `.desyium/modules/${intentId}/${moduleId}.json`)
export const frappeBackendPath = (projectRoot, intentId) => resolveInside(projectRoot, `.desyium/frappe/${intentId}/backend.json`)
export const frappeTestPlanPath = (projectRoot, intentId) => resolveInside(projectRoot, `.desyium/frappe/${intentId}/test-plan.py`)

export const loadIntentContract = async (projectRoot, id) => readJson(intentPath(projectRoot, id))

export const loadIntentContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/intents")
  if (!await exists(root)) return []
  return Promise.all((await readdir(root)).filter((name) => name.endsWith(".json")).sort().map(async (name) => ({ name, contract: await readJson(resolve(root, name)) })))
}

// docTypes names the records the product actually has. Without it the domain
// plane is inferred from the prompt, and on a live project (2026-12-08) that wrote
// "<name> Setting" and "<name> Event" beside eight real LG DocTypes, with no
// command to record the real ones (DYI-35600ec64c5d). Named records win over
// both the domain profile and the inference, and carry source "user-named" so
// the station evidence check reads them as decided rather than generated.
// A DocType name may hold a comma nowhere, but ";" is the CLI's own list
// separator, so both split.
const splitDocTypes = (value) => (Array.isArray(value) ? value : `${value ?? ""}`.split(/[;,]/)).map(compactWhitespace).filter(Boolean)
export const buildIntentContract = ({ id, prompt, name, kind, surfaces, features, docTypes: namedDocTypes, mode = "implementation", priority = "backend-first", planned = null }) => {
  // A published plan states all of this (lib/planned-system.mjs), so nothing is
  // inferred from its words.
  const normalizedPrompt = compactWhitespace(planned?.goal ?? prompt)
  if (!normalizedPrompt) throw new Error("intent plan requires --prompt.")
  if (!knownModes.has(mode)) throw new Error(`Unknown intent mode: ${mode}.`)
  if (!knownPriorities.has(priority)) throw new Error(`Unknown intent priority: ${priority}.`)
  const contractId = kebab(id ?? name ?? normalizedPrompt.split(" ").slice(0, 5).join(" "), "system-intent")
  const lowerPrompt = normalizedPrompt.toLowerCase()
  const systemName = compactWhitespace(name) || titleFromId(contractId)
  const systemKind = planned?.kind ?? inferSystemKind(lowerPrompt, kind)
  const targetSurfaces = planned?.surfaces ?? inferSurfaces(lowerPrompt, surfaces, systemKind)
  const featureHints = planned?.features ?? inferFeatures(lowerPrompt, features, systemKind, targetSurfaces)
  const noun = systemName.replace(/[^A-Za-z0-9 ]/g, "").trim() || titleFromId(contractId)
  const validation = buildValidationPlan(featureHints, systemKind)
  const domainProfile = planned ? null : resolveDomainProfile({ text: lowerPrompt, kind: systemKind, noun, validation })
  const useCases = planned?.useCases ?? domainProfile?.useCases ?? inferUseCases(systemKind, featureHints, noun)
  const realisedDocTypes = unique(splitDocTypes(namedDocTypes))
  const docTypeContracts = planned ? planned.docTypeContracts : realisedDocTypes.length ? docTypeContractsFor(realisedDocTypes, systemKind, validation, "user-named")
    : domainProfile?.docTypeContracts ?? docTypeContractsFor(inferDocTypes(systemKind, featureHints, noun), systemKind, validation)
  const serviceContracts = planned ? [] : domainProfile?.serviceContracts ?? serviceContractsFor(inferServices(systemKind, featureHints, noun), useCases)
  const docTypes = docTypeContracts.map((entry) => entry.name)
  const services = serviceContracts.map((entry) => entry.name)
  return {
    id: contractId,
    schemaVersion: 1,
    ...(planned ? { source: planned.source } : {}),
    mode,
    priority,
    prompt: normalizedPrompt,
    system: { name: systemName, kind: systemKind, primaryGoal: normalizedPrompt, surfaces: targetSurfaces, featureHints, domainProfile: domainProfile?.id ?? null },
    planes: {
      domain: {
        responsibility: "Own data truth, business rules, permissions, events, calculations, and tests before UI composition.",
        docTypes,
        docTypeContracts,
        services,
        serviceContracts,
        invariants: planned?.invariants ?? domainProfile?.invariants ?? ["Frontend pages must not decide business validity.", "All state transitions belong in Frappe services or DocType controllers.", "Protected history and audit events are explicit backend concerns."],
      },
      experience: { responsibility: "Expose only the controls and outputs needed for each real workflow.", useCases, blocks: useCases.map((useCase) => blockForUseCase(useCase, targetSurfaces)) },
      platform: {
        responsibility: "Provide routing, auth, loading, errors, refresh, SSR, SEO, and shell behavior without page-local plumbing.",
        shells: shellContracts(targetSurfaces, featureHints),
        seo: featureHints.includes("seo") ? {
          responsibility: "SEO metadata comes from backend/public route intent and is generated before the visible website pass.",
          routes: planned?.seo ?? seoRoutes(systemName, normalizedPrompt, systemKind, targetSurfaces, useCases),
        } : null,
      },
    },
    generation: {
      dependencyDirection: ["pages", "blocks", "patterns", "components", "adapters", "external-libraries"],
      nextCommands: planned ? [`desyium build ${contractId}`, "desyium product blueprint work"] : [`desyium intent check ${contractId}`, `desyium intent blocks ${contractId}`, `desyium context build ${contractId} --intent ${contractId}`],
      moduleContractsRequired: ["domain", "use-case", "block", "shell", "seo", "validation"],
    },
    validation,
  }
}

export const saveIntentContract = async (projectRoot, contract) => {
  const errors = validateIntentContract(contract)
  if (errors.length) throw new Error(errors.join("\n"))
  const path = intentPath(projectRoot, contract.id)
  await writeJson(path, contract)
  return path
}

export const buildIntentModuleContracts = (contract) => {
  const baseOwner = [`.desyium/intents/${contract.id}.json`]
  const useCases = contract.planes.experience.useCases
  const blocks = contract.planes.experience.blocks
  const shellModules = contract.planes.platform.shells.map((shell) => ({
    id: `shell-${shell.surface}`,
    name: `${titleFromId(shell.surface)} Shell`,
    type: "shell",
    purpose: shell.responsibility,
    owner: [...baseOwner, `.desyium/intents/${contract.id}.json#planes.platform.shells.${shell.id}`],
    dependencies: ["domain", ...useCases.map((useCase) => `use-case-${useCase.id}`)],
    usedBy: contract.system.surfaces.includes(shell.surface) ? [`surface-${shell.surface}`] : [],
    invariants: [
      "Shell behavior belongs in Dysium platform contracts, not page-local plumbing.",
      "Loading, error, permission, stale-data, and refresh behavior must be standardized here.",
    ],
    tests: contract.validation.platformProof,
  }))
  return [
    {
      id: "domain",
      name: "Domain Plane",
      type: "domain",
      purpose: contract.planes.domain.responsibility,
      owner: [...baseOwner, ".desyium/frappe", "frappe app DocTypes and services"],
      dependencies: [],
      usedBy: useCases.map((useCase) => `use-case-${useCase.id}`),
      invariants: contract.planes.domain.invariants,
      tests: contract.validation.backendUnitTests,
      contract: {
        docTypes: contract.planes.domain.docTypeContracts ?? contract.planes.domain.docTypes,
        services: contract.planes.domain.serviceContracts ?? contract.planes.domain.services,
      },
    },
    ...useCases.map((useCase) => ({
      id: `use-case-${useCase.id}`,
      name: `${titleFromId(useCase.id)} Use Case`,
      type: "use-case",
      purpose: useCase.job,
      owner: [...baseOwner, `.desyium/intents/${contract.id}.json#planes.experience.useCases.${useCase.id}`],
      dependencies: ["domain"],
      usedBy: [`block-${useCase.id}`],
      invariants: [
        "A use case names the actor, job, inputs, outputs, decisions, and failure states before UI composition.",
        "Backend capability may be larger than the controls shown in the block.",
      ],
      tests: contract.validation.contractChecks,
      contract: useCase,
    })),
    ...blocks.map((block) => ({
      id: `block-${block.id}`,
      name: `${block.name} Block`,
      type: "block",
      purpose: block.job,
      owner: [...baseOwner, `.desyium/intents/${contract.id}.json#planes.experience.blocks.${block.id}`],
      dependencies: [`use-case-${block.id}`, "patterns", "components"],
      usedBy: [`page-${contract.id}-home`],
      invariants: [
        "Blocks expose lean controls and standardized outputs.",
        "Blocks import Dysium System* exports and never provider internals.",
        "Hidden admin and all-forms access must not clutter normal workflow blocks.",
      ],
      tests: contract.validation.frontendProof,
      contract: block,
    })),
    ...shellModules,
    {
      id: "seo",
      name: "SEO And SSR",
      type: "platform",
      purpose: "Own public-route metadata, canonical route contracts, and SSR expectations where public surfaces exist.",
      owner: [...baseOwner, ".desyium/seo"],
      dependencies: ["domain", ...shellModules.map((shell) => shell.id)],
      usedBy: contract.system.surfaces.includes("website") ? ["surface-website"] : [],
      invariants: [
        "SEO and SSR are public route contracts, not repeated page-local afterthoughts.",
        "Private dashboard and admin routes must not leak protected backend data into public metadata.",
      ],
      tests: contract.system.featureHints.includes("seo") || contract.system.featureHints.includes("ssr") ? ["SSR/SEO metadata check"] : [],
    },
    {
      id: "validation",
      name: "Validation Plan",
      type: "validation",
      purpose: "Define focused proof for backend logic, contracts, frontend rendering, platform behavior, and release gates.",
      owner: [...baseOwner, ".desyium/tests"],
      dependencies: ["domain", ...blocks.map((block) => `block-${block.id}`), ...shellModules.map((shell) => shell.id)],
      usedBy: ["doctor", "release-check"],
      invariants: [
        "Run backend unit tests when business logic changes.",
        "Run frontend and platform proof in proportion to the changed surface.",
        "Full suites are release or broad infrastructure gates, not every tiny UI pass.",
      ],
      tests: [...contract.validation.backendUnitTests, ...contract.validation.contractChecks, ...contract.validation.frontendProof, ...contract.validation.platformProof],
      contract: contract.validation,
    },
  ]
}

export const saveIntentModuleContracts = async (projectRoot, contract) => {
  const modules = buildIntentModuleContracts(contract)
  const errors = modules.flatMap(validateModuleContract)
  if (errors.length) throw new Error(errors.join("\n"))
  const paths = []
  await rm(moduleContractRoot(projectRoot, contract.id), { recursive: true, force: true })
  for (const moduleContract of modules) {
    const path = moduleContractPath(projectRoot, contract.id, moduleContract.id)
    // Marked as generated, on every file rather than only the ones that happen
    // to carry an inferred doctype row. Without this, `plan audit` counted a
    // directory of module contracts inferred from a one-line prompt as the
    // evidence that a `data-ownership` station had decided anything: seven
    // invented doctypes with zero overlap against the app's real eleven. The
    // marker is removed by whoever takes ownership of the file.
    await writeJson(path, { ...moduleContract, generatedFrom: `intent:${contract.id}`, authored: false })
    paths.push(path)
  }
  return paths
}

export const buildFrappeBackendBlueprint = (contract) => ({
  id: contract.id,
  schemaVersion: 1,
  framework: "frappe",
  priority: contract.priority,
  responsibility: "Define backend truth before Dysium composes visible blocks.",
  domain: {
    docTypes: contract.planes.domain.docTypeContracts ?? docTypeContractsFor(contract.planes.domain.docTypes, contract.system.kind, contract.validation),
    services: contract.planes.domain.serviceContracts ?? serviceContractsFor(contract.planes.domain.services, contract.planes.experience.useCases),
    invariants: contract.planes.domain.invariants,
  },
  useCaseBindings: contract.planes.experience.useCases.map((useCase) => ({
    useCase: useCase.id,
    actor: useCase.actor,
    backendInputs: useCase.controls,
    backendOutputs: useCase.outputs,
    serviceDependencies: contract.planes.domain.services,
    permissionChecks: ["actor role", "record access", "state transition allowed"],
  })),
})

export const renderFrappeTestPlan = (contract) => {
  const tests = contract.validation.backendUnitTests.map((name) => `def test_${kebab(name).replace(/-/g, "_")}(frappe_site):\n    \"\"\"${name} for ${contract.system.name}.\"\"\"\n    raise NotImplementedError(\"Define the ${name} backend proof before UI completion.\")`).join("\n\n")
  return `# @generated by desyium intent plan; edit when implementing backend tests.\n# Intent: ${contract.id}\n# System: ${contract.system.name}\n\n${tests}\n`
}

export const saveFrappeBackendBlueprint = async (projectRoot, contract) => {
  const backendPath = frappeBackendPath(projectRoot, contract.id)
  const testPlanPath = frappeTestPlanPath(projectRoot, contract.id)
  // Marked generated for the same reason as the module contracts: a blueprint
  // inferred from a prompt was satisfying the `service` artifact check on a
  // `backend-realisation` station whose real work was a hand-written Frappe
  // app the generator knows nothing about. The marker is removed by whoever
  // takes ownership of the file.
  await writeJson(backendPath, { ...buildFrappeBackendBlueprint(contract), generatedFrom: `intent:${contract.id}`, authored: false })
  await writeJson(resolveInside(projectRoot, `.desyium/frappe/${contract.id}/README.json`), {
    id: contract.id,
    authored: false,
    purpose: "Dysium backend-first Frappe handoff.",
    files: {
      backend: `.desyium/frappe/${contract.id}/backend.json`,
      testPlan: `.desyium/frappe/${contract.id}/test-plan.py`,
    },
    next: [
      "Create or update Frappe DocTypes and services from backend.json.",
      "Replace generated NotImplementedError placeholders with real pytest/Frappe tests.",
      "Only compose frontend blocks after backend contracts are explicit.",
    ],
  })
  await mkdir(resolve(projectRoot, `.desyium/frappe/${contract.id}`), { recursive: true })
  await writeFile(testPlanPath, renderFrappeTestPlan(contract), "utf8")
  return { backendPath, testPlanPath }
}

export const loadModuleContracts = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/modules")
  if (!await exists(root)) return []
  const intentIds = await readdir(root)
  const loaded = await Promise.all(intentIds.map(async (intentId) => {
    const intentRoot = resolve(root, intentId)
    const files = (await readdir(intentRoot, { withFileTypes: true })).filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    return Promise.all(files.map(async (file) => ({ intentId, name: file.name, contract: await readJson(resolve(intentRoot, file.name)) })))
  }))
  return loaded.flat()
}

export const loadFrappeBackendBlueprints = async (projectRoot) => {
  const root = resolve(projectRoot, ".desyium/frappe")
  if (!await exists(root)) return []
  const intentIds = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  const loaded = await Promise.all(intentIds.map(async (intentId) => {
    const path = frappeBackendPath(projectRoot, intentId)
    if (!await exists(path)) return null
    return { intentId, name: "backend.json", blueprint: await readJson(path) }
  }))
  return loaded.filter(Boolean)
}

export const intentBlockDrafts = (contract) => contract.planes.experience.blocks.map((block, index) => ({
  id: block.id,
  job: block.job,
  incomingHandoff: index === 0 ? `User enters ${contract.system.name}.` : contract.planes.experience.blocks[index - 1].job,
  outgoingHandoff: index === contract.planes.experience.blocks.length - 1 ? "Workflow reaches a complete state or hidden maintenance handoff." : contract.planes.experience.blocks[index + 1].job,
  controls: block.controls,
  outputs: block.outputs,
  disclosure: block.disclosure,
}))

export const buildIntentBlockTypeRecord = (contract) => ({
  id: `${contract.id}-block-types`,
  blocks: [],
  types: intentBlockDrafts(contract).map((block) => ({
    id: block.id,
    category: contract.system.kind === "ecommerce" ? "Ecommerce" : contract.system.kind === "operations" ? "Operations" : "Application",
    job: block.job,
    whenToUse: `Use when ${block.actor ?? "the user"} needs to ${block.job.toLowerCase()}`,
    whenNotToUse: "Do not expose backend detail that is not needed for this workflow.",
    incomingState: block.incomingHandoff,
    outgoingState: block.outgoingHandoff,
    contentContract: [...block.controls.map((control) => `control: ${control}`), ...block.outputs.map((output) => `output: ${output}`)],
    primaryAction: block.controls[0] ?? "Continue",
    secondaryAction: block.disclosure === "hidden-admin" ? "Return to normal workflow" : "Inspect supporting detail",
    componentRoles: ["button", "stat", "link"],
    primitiveRoles: ["structure"],
    responsiveBehaviour: "Keep controls compact, outputs scannable, and preserve mobile workflow order.",
    accessibilityPerformance: "Controls have labels, outputs retain text meaning, and the block has no provider-specific imports.",
    successMeasure: "The workflow can be completed without reading the full backend schema.",
    failureModes: ["Backend fields are dumped into the interface.", "Optional maintenance controls compete with the primary workflow."],
    sourceIds: ["desyium-block-contract"],
  })),
})

export const validateIntentContract = (contract) => {
  const errors = []
  if (!contract || typeof contract !== "object") return ["Intent contract must be an object."]
  if (!idPattern.test(contract.id ?? "")) errors.push(`Invalid intent id: ${contract.id}`)
  if (!knownModes.has(contract.mode)) errors.push(`${contract.id}: mode must be ${[...knownModes].join(", ")}.`)
  if (!knownPriorities.has(contract.priority)) errors.push(`${contract.id}: priority must be ${[...knownPriorities].join(", ")}.`)
  if (!contract.prompt) errors.push(`${contract.id}: prompt is required.`)
  if (!contract.system?.name) errors.push(`${contract.id}: system.name is required.`)
  if (!contract.system?.kind) errors.push(`${contract.id}: system.kind is required.`)
  if (contract.system?.kind && !knownSystemKinds.has(contract.system.kind)) errors.push(`${contract.id}: unknown system kind ${contract.system.kind}.`)
  if (!Array.isArray(contract.system?.surfaces) || !contract.system.surfaces.length) errors.push(`${contract.id}: system.surfaces are required.`)
  for (const surface of contract.system?.surfaces ?? []) if (!knownSurfaces.has(surface)) errors.push(`${contract.id}: unknown surface ${surface}.`)
  if (!contract.planes?.domain?.responsibility) errors.push(`${contract.id}: domain plane responsibility is required.`)
  if (!contract.source && (!Array.isArray(contract.planes?.domain?.docTypes) || !contract.planes.domain.docTypes.length)) errors.push(`${contract.id}: domain DocTypes are required.`)
  if (!contract.source && (!Array.isArray(contract.planes?.domain?.services) || !contract.planes.domain.services.length)) errors.push(`${contract.id}: domain services are required.`)
  for (const doctype of contract.planes?.domain?.docTypeContracts ?? []) {
    if (!doctype.name) errors.push(`${contract.id}: domain DocType contract name is required.`)
    if (!Array.isArray(doctype.fields) || !doctype.fields.length) errors.push(`${contract.id}: ${doctype.name} requires fields.`)
  }
  for (const service of contract.planes?.domain?.serviceContracts ?? []) {
    if (!service.name) errors.push(`${contract.id}: domain service contract name is required.`)
    if (!service.endpoint) errors.push(`${contract.id}: ${service.name} requires an endpoint.`)
  }
  if (!contract.source && (!Array.isArray(contract.planes?.experience?.useCases) || !contract.planes.experience.useCases.length)) errors.push(`${contract.id}: use cases are required.`)
  if (!contract.source && (!Array.isArray(contract.planes?.experience?.blocks) || !contract.planes.experience.blocks.length)) errors.push(`${contract.id}: blocks are required.`)
  if (!Array.isArray(contract.planes?.platform?.shells) || !contract.planes.platform.shells.length) errors.push(`${contract.id}: platform shells are required.`)
  if (!Array.isArray(contract.generation?.dependencyDirection) || contract.generation.dependencyDirection.join(">") !== "pages>blocks>patterns>components>adapters>external-libraries") errors.push(`${contract.id}: dependency direction must be pages -> blocks -> patterns -> components -> adapters -> external-libraries.`)
  if (!Array.isArray(contract.validation?.backendUnitTests) || !contract.validation.backendUnitTests.length) errors.push(`${contract.id}: backend unit test plan is required.`)
  for (const useCase of contract.planes?.experience?.useCases ?? []) {
    if (!idPattern.test(useCase.id ?? "")) errors.push(`${contract.id}: invalid use-case id ${useCase.id}.`)
    if (!useCase.actor) errors.push(`${contract.id}/${useCase.id}: actor is required.`)
    if (!useCase.job) errors.push(`${contract.id}/${useCase.id}: job is required.`)
    if (!Array.isArray(useCase.controls)) errors.push(`${contract.id}/${useCase.id}: controls must be an array.`)
    if (!Array.isArray(useCase.outputs)) errors.push(`${contract.id}/${useCase.id}: outputs must be an array.`)
  }
  return errors
}

export const validateModuleContract = (contract) => {
  const errors = []
  if (!contract || typeof contract !== "object") return ["Module contract must be an object."]
  if (!idPattern.test(contract.id ?? "")) errors.push(`Invalid module id: ${contract.id}`)
  if (!contract.name) errors.push(`${contract.id}: name is required.`)
  if (!contract.type) errors.push(`${contract.id}: type is required.`)
  if (!contract.purpose) errors.push(`${contract.id}: purpose is required.`)
  for (const key of ["owner", "dependencies", "usedBy", "invariants", "tests"]) {
    if (!Array.isArray(contract[key])) errors.push(`${contract.id}: ${key} must be an array.`)
  }
  if (!contract.owner?.length) errors.push(`${contract.id}: owner is required.`)
  if (!contract.invariants?.length) errors.push(`${contract.id}: invariants are required.`)
  return errors
}

export const validateFrappeBackendBlueprint = (blueprint) => {
  const errors = []
  if (!blueprint || typeof blueprint !== "object") return ["Frappe backend blueprint must be an object."]
  if (!idPattern.test(blueprint.id ?? "")) errors.push(`Invalid Frappe backend blueprint id: ${blueprint.id}`)
  if (blueprint.framework !== "frappe") errors.push(`${blueprint.id}: framework must be frappe.`)
  if (!Array.isArray(blueprint.domain?.docTypes) || !blueprint.domain.docTypes.length) errors.push(`${blueprint.id}: DocType plan is required.`)
  if (!Array.isArray(blueprint.domain?.services) || !blueprint.domain.services.length) errors.push(`${blueprint.id}: service plan is required.`)
  for (const doctype of blueprint.domain?.docTypes ?? []) {
    if (!doctype.name) errors.push(`${blueprint.id}: backend DocType name is required.`)
    if (!Array.isArray(doctype.fields) || !doctype.fields.length) errors.push(`${blueprint.id}: ${doctype.name} fields are required.`)
  }
  for (const service of blueprint.domain?.services ?? []) {
    if (!service.name) errors.push(`${blueprint.id}: backend service name is required.`)
    if (!service.endpoint) errors.push(`${blueprint.id}: ${service.name} endpoint is required.`)
  }
  if (!Array.isArray(blueprint.useCaseBindings) || !blueprint.useCaseBindings.length) errors.push(`${blueprint.id}: use-case backend bindings are required.`)
  for (const doctype of blueprint.domain?.docTypes ?? []) {
    if (!doctype.name) errors.push(`${blueprint.id}: DocType name is required.`)
    if (!doctype.controllerRequired) errors.push(`${blueprint.id}/${doctype.name}: controllerRequired must be true.`)
    if (!doctype.permissionsRequired) errors.push(`${blueprint.id}/${doctype.name}: permissionsRequired must be true.`)
  }
  return errors
}

export const summarizeIntentContract = (contract) => ({
  id: contract.id,
  name: contract.system.name,
  kind: contract.system.kind,
  priority: contract.priority,
  surfaces: contract.system.surfaces,
  features: contract.system.featureHints,
  domainDocTypes: contract.planes.domain.docTypes,
  useCases: contract.planes.experience.useCases.map((useCase) => ({ id: useCase.id, actor: useCase.actor, job: useCase.job })),
  blocks: contract.planes.experience.blocks.map((block) => ({ id: block.id, disclosure: block.disclosure, controls: block.controls.length, outputs: block.outputs.length })),
  shells: contract.planes.platform.shells.map((shell) => ({ id: shell.id, features: shell.features })),
  validation: contract.validation,
  nextCommands: contract.generation.nextCommands,
})

// endregion INTENT CONTRACT COMPILER
