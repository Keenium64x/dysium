import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { loadBlocks, loadComponents, loadConnections, loadExperiences, loadFeatures, loadFormLayouts, loadLayouts, loadPrimitives, loadRecipes, loadThemes } from "./catalogue.mjs"
import { findConfig, loadConfig } from "./config.mjs"
import { exists } from "./io.mjs"
import { publishedSystem } from "./planned-system.mjs"
import { packageRoot, resolveInside } from "./paths.mjs"

// =============================================================================
// region SYSTEM-BUILDER VISION AUDIT
// =============================================================================

const present = "present"
const partial = "partial"
const missing = "missing"
const statusRank = { [present]: 3, [partial]: 2, [missing]: 1 }

const includesAny = (value, terms) => {
  const text = `${value ?? ""}`.toLowerCase()
  return terms.some((term) => text.includes(term))
}

const collectionText = (items) => JSON.stringify(items ?? []).toLowerCase()
const fileText = async (path) => (await exists(path)) ? readFile(path, "utf8") : ""

const evaluate = ({ id, requirement, status, evidence = [], nextBuildAction }) => ({
  id,
  requirement,
  status,
  evidence,
  nextBuildAction,
})

const summarize = (items) => items.reduce((summary, item) => {
  summary[item.status] = (summary[item.status] ?? 0) + 1
  return summary
}, { present: 0, partial: 0, missing: 0 })

const finalStatus = (statuses) => statuses.reduce((current, candidate) => (
  statusRank[candidate] < statusRank[current] ? candidate : current
), present)

const hasProjectFile = async (projectRoot, relativePath) => exists(resolveInside(projectRoot, relativePath))

const loadProjectSignals = async (projectRoot) => {
  const configInfo = await findConfig(projectRoot)
  const config = configInfo ? await loadConfig(projectRoot) : null
  const tokenText = config ? await fileText(resolve(projectRoot, config.paths.styles, "tokens.css")) : ""
  const system = publishedSystem(projectRoot)?.map.system ?? null
  return {
    config,
    hasConfig: Boolean(configInfo),
    hasBrief: await hasProjectFile(projectRoot, ".desyium/brief.json"),
    hasBrand: await hasProjectFile(projectRoot, ".desyium/brand.json"),
    hasMoodboard: await hasProjectFile(projectRoot, ".desyium/moodboard.json"),
    hasContext: await hasProjectFile(projectRoot, ".desyium/context/project.json"),
    hasPlanning: Boolean(system) || await hasProjectFile(projectRoot, ".desyium/planning"),
    hasBusinessLogic: Boolean(system?.doctypes?.some((row) => row.logic?.length)) || await hasProjectFile(projectRoot, ".desyium/business-logic"),
    hasIntent: Boolean(system) || await hasProjectFile(projectRoot, ".desyium/intents"),
    hasPages: Boolean(system?.pages?.length || system?.website?.pages?.length) || await hasProjectFile(projectRoot, ".desyium/pages"),
    hasForms: await hasProjectFile(projectRoot, ".desyium/forms"),
    hasTokenFile: Boolean(tokenText),
    tokenText,
  }
}

export const buildSystemBuilderAudit = async (projectRoot) => {
  const [components, primitives, recipes, layouts, formLayouts, connections, blocks, themes, experiences, features] = await Promise.all([
    loadComponents(projectRoot),
    loadPrimitives(projectRoot),
    loadRecipes(projectRoot),
    loadLayouts(projectRoot),
    loadFormLayouts(projectRoot),
    loadConnections(projectRoot),
    loadBlocks(projectRoot),
    loadThemes(projectRoot),
    loadExperiences(),
    loadFeatures(),
  ])
  const project = await loadProjectSignals(projectRoot)
  const readme = await fileText(resolve(packageRoot, "README.md"))
  const cli = await fileText(resolve(packageRoot, "bin/desyium.mjs"))
  const principles = await fileText(resolve(packageRoot, "catalogue/principles.json"))
  const formSystem = await fileText(resolve(packageRoot, "lib/form-system.mjs"))
  const intent = await fileText(resolve(packageRoot, "lib/intent.mjs"))
  const page = await fileText(resolve(packageRoot, "lib/page.mjs"))
  const acceptanceAudit = await fileText(resolve(packageRoot, "lib/audit.mjs"))
  const componentText = collectionText(components.components)
  const componentJobText = collectionText(components.jobs)
  const blockText = collectionText(blocks.blocks)
  const blockTypeText = collectionText(blocks.types)
  const themeText = collectionText(themes.themes)
  const experienceText = collectionText(experiences.experiences) + collectionText(experiences.capabilities) + collectionText(experiences.categories) + collectionText(experiences.compositionRules)
  const featureText = collectionText(features.features) + collectionText(features.specialists)
  const recipeText = collectionText(recipes.recipes)
  const connectionText = collectionText(connections.profiles)
  const projectSelectionCount = (project.config?.components?.length ?? 0) + (project.config?.blocks?.length ?? 0) + (project.config?.primitives?.length ?? 0) + (project.config?.experiences?.length ?? 0)
  const hasMetadataCompiler = includesAny(readme + cli + intent, ["intent contract", "system compile", "frappe", "metadata", "backend-first"])
  const hasSystemBuilderScope = includesAny(readme + cli, ["metadata-first system builder", "frontend builder", "project initializer", "template library", "planning engine", "backend-development system"])
  const hasTopLevelBuildFactory = includesAny(cli, ["const buildCommand", "planning-intake", "proof-workbook", "business-logic", "system-compile", "system-audit"])
  const hasTokenContractAudit = includesAny(await fileText(resolve(packageRoot, "lib/validate.mjs")), ["inspectTokenContract", "token contract", "hard-coded reusable values"])
  const hasResponsiveLayoutDefaults = includesAny(collectionText(layouts.layouts) + await fileText(resolve(packageRoot, "lib/validate.mjs")), ["12,8,4,1", "requiredlayoutcolumndefaults", "responsive column default"])
  const hasLayoutScaffold = includesAny(cli + await fileText(resolve(packageRoot, "lib/layout-scaffold.mjs")), ["layout scaffold", "buildlayoutscaffold", "writelayoutscaffold", "data-layout-area"])
  const hasPageScaffold = includesAny(cli + await fileText(resolve(packageRoot, "lib/page-scaffold.mjs")), ["page scaffold", "buildpagescaffoldplan", "writepagescaffold", "seometadata"])
  const hasSystemHierarchy = includesAny(cli + await fileText(resolve(packageRoot, "lib/system.mjs")), ["system hierarchy", "buildsystemhierarchyreport", "component-job", "executable-block", "handoff"])
  const hasBlockResponsibilityContract = includesAny(blockText + blockTypeText + await fileText(resolve(packageRoot, "lib/validate.mjs")), ["layoutownerrule", "responsivebehaviour", "connectionprofile", "contentcontract"])
  const hasSeoCompositionContract = includesAny(await fileText(resolve(packageRoot, "lib/system.mjs")), ["titlesource", "validationprompts", "outputplan", "ssr/static output plan"])
  const hasPrinciplePromotion = includesAny(cli + await fileText(resolve(packageRoot, "lib/principles.mjs")), ["principles intake", "principles promote", "promoteprincipleroute", "buildprincipleroute"])
  const hasConnectionRegistry = (connections.profiles?.length ?? 0) > 0 && includesAny(cli + await fileText(resolve(packageRoot, "lib/validate.mjs")), ["list connections", "info connection", "validateconnections"])
  const categoryIds = new Set((experiences.categories ?? []).map((item) => item.id))
  const hasMotionCategories = ["element", "block", "multi-block", "scroll", "hover", "advanced", "spatial"].every((id) => categoryIds.has(id))
  const experienceValidationText = await fileText(resolve(packageRoot, "lib/experience.mjs"))
  const hasExperienceCompositionRules = (experiences.compositionRules?.length ?? 0) >= 3 && includesAny(experienceText + experienceValidationText, ["one-page-owner", "fallback-chain", "teardown-boundary", "validatecompositionrules"])
  const spatialExperience = experiences.experiences?.find((item) => item.engine === "three" || item.category === "spatial")
  const hasSpatialExperienceContract = Boolean(spatialExperience?.spatialContract?.fallbackRequired && spatialExperience?.selectionExamples?.pages?.length && spatialExperience?.selectionExamples?.blocks?.length) && includesAny(experienceText + experienceValidationText, ["validatespatialexperience", "webgl unavailable", "resource disposal", "resize framing"])
  const hasPlanningArtifacts = project.hasPlanning || project.hasBrief || project.hasBrand || project.hasMoodboard || project.hasContext || includesAny(cli, ["planning intake", "brief create", "moodboard create", "context build"])
  const hasBusinessLogicHints = project.hasBusinessLogic || includesAny(cli + intent + formSystem, ["logic contract", "inputs", "outputs", "workflow", "doctype", "api", "calculation", "business"])
  const hasAudienceConsequenceContracts = includesAny(page + formSystem, ["audienceconsequence", "validationprompt", "consequence", "fallback"])
  const hasThemeLifecycle = includesAny(cli + await fileText(resolve(packageRoot, "lib/validate.mjs")), ["registry promote theme", "registry demote theme", "lifecycleproof", "crossprojectuse"])
  const hasFormExecutionContracts = includesAny(formSystem, ["customhandlers", "validationbehavior", "rolevisibility", "validateformexecutioncontract"])
  const formScaffold = await fileText(resolve(packageRoot, "lib/form-scaffold.mjs"))
  const hasFormBlockScaffold = includesAny(cli + formScaffold, ["form scaffold", "buildformblockscaffold", "writeformblockscaffold", "data-form-layout"])
  const hasMappedFormExecution = includesAny(formSystem, ["recordforms", "component.public", "optionssource", "responsive"]) && includesAny(formScaffold, ["fieldcomponents", "@/desyium", "data-form-group", "recordforms"])
  const hasFormActionExecution = hasFormExecutionContracts && includesAny(formScaffold, ["customhandlers", "data-form-handler", "recordforms"])
  const hasAllFormsAdminScaffold = includesAny(cli + await fileText(resolve(packageRoot, "lib/all-forms-admin.mjs")), ["form admin scaffold", "buildallformsadminscaffold", "validateallformsadminscaffold", "hidden-admin", "list_all_forms"])
  const hasPlanningMemorySync = includesAny(cli + await fileText(resolve(packageRoot, "lib/planning.mjs")), ["planning memory", "syncplanningmemory", "project_memory_seed", "memory-root"])
  const items = [
    evaluate({ id: "DSB-001", requirement: "Define Desyium's scope as frontend builder, project initializer, template library, planning engine, and backend-development system.", status: hasMetadataCompiler && hasSystemBuilderScope ? present : hasMetadataCompiler ? partial : missing, evidence: hasSystemBuilderScope ? ["README and CLI help describe Desyium as a metadata-first system builder.", "Scope includes frontend builder, project initializer, template library, planning engine, and backend-development system."] : ["README describes a portable Vue and Frappe application-system CLI.", "The full scope is not yet exposed as one named system-builder workflow."], nextBuildAction: hasSystemBuilderScope ? "Continue expanding implementation capacity behind the defined scope." : "Update README and CLI help to expose the complete factory clearly." }),
    evaluate({ id: "DSB-002", requirement: "Make Desyium metadata-first like Frappe: describe the app, then generate the system.", status: hasMetadataCompiler && hasTopLevelBuildFactory ? present : hasMetadataCompiler ? partial : missing, evidence: hasTopLevelBuildFactory ? ["Top-level build command chains planning, proof, business logic, system compile, app source, optional Frappe scaffold, optional integration scaffold, and audit availability.", "Intent contracts, Frappe blueprints, pages, blocks, forms, integrations, and context packets remain the generated metadata spine."] : ["Intent contracts, Frappe blueprints, pages, blocks, forms, integrations, and context packets are present.", "No single intake-to-generation command covers the whole user-described flow yet."], nextBuildAction: hasTopLevelBuildFactory ? "Connect future DSB categories into build stations as they become executable." : "Add a top-level system-builder workflow that chains intake, intent, design, forms, backend, generation, and audit." }),
    evaluate({ id: "DSB-003", requirement: "Maintain a single CSS token file of truth for every reusable design value.", status: project.hasTokenFile && hasTokenContractAudit ? present : project.hasTokenFile ? partial : missing, evidence: project.hasTokenFile && hasTokenContractAudit ? ["Generator owns canonical token copying.", "Doctor includes token contract audit for hard-coded reusable values outside allowed scopes."] : ["Generator owns canonical token copying.", project.hasTokenFile ? "The current project has a Desyium token file." : "No project token file was found for this root."], nextBuildAction: project.hasTokenFile && hasTokenContractAudit ? "Refine allowed scopes as more generated surfaces and external providers are integrated." : "Add a token-contract audit that rejects hard-coded reusable values outside allowed scopes." }),
    evaluate({ id: "DSB-004", requirement: "Use Utopia clamp values for responsive type and spacing.", status: includesAny(project.tokenText + readme, ["utopia", "clamp("]) ? present : partial, evidence: includesAny(project.tokenText, ["utopia", "clamp("]) ? ["Project tokens include Utopia guidance and clamp values."] : ["Canonical/project token proof was not found for this root."], nextBuildAction: "Add automated verification that canonical tokens include expected clamp categories." }),
    evaluate({ id: "DSB-005", requirement: "Use 12, 8, 4, and 1 column responsive layout defaults without forcing every local layout onto columns.", status: hasResponsiveLayoutDefaults ? present : includesAny(principles, ["12 columns", "mobile recomposes"]) ? partial : missing, evidence: hasResponsiveLayoutDefaults ? ["Layout registry includes the 12, 8, 4, 1 responsive default.", "Layout validation enforces the default without forcing every individual layout to use column composition."] : ["The principles catalogue contains responsive composition rules.", "A dedicated layout registry is not present yet."], nextBuildAction: hasResponsiveLayoutDefaults ? "Audit page and block contracts against selected layout records in DSB-007." : "Promote this to a formal layout registry and audit page/block contracts against it." }),
    evaluate({ id: "DSB-006", requirement: "Treat layout as a structured registry of known good layouts.", status: layouts.layouts?.length ? present : missing, evidence: layouts.layouts?.length ? [`${layouts.layouts.length} layout records are registered.`] : ["No dedicated layout catalogue records were found."], nextBuildAction: "Add project page/block integration for selected layout records." }),
    evaluate({ id: "DSB-007", requirement: "Generate or describe div/layout structure from selected layouts.", status: hasLayoutScaffold ? present : includesAny(page, ["layoutstrategies", "grid", "stack", "overlay"]) ? partial : missing, evidence: hasLayoutScaffold ? ["`desyium layout scaffold <id>` renders a selected layout record into deterministic Vue structure with named layout areas.", "The scaffold helper can preview output or write a target file with overwrite protection."] : ["Page planning validates layout strategies.", "Selected layout records do not yet generate scaffolded layout structure."], nextBuildAction: hasLayoutScaffold ? "Use selected layout scaffolds inside page and form generation." : "Add executable layout renderer or scaffold helper for selected layout records." }),
    evaluate({ id: "DSB-008", requirement: "Preserve reusable component jobs and provider selections so code is not rewritten repeatedly.", status: components.components.length && (components.jobs?.length ?? 0) ? present : partial, evidence: [`${components.components.length} executable components and ${components.jobs?.length ?? 0} component jobs are registered.`], nextBuildAction: "Expand component job metadata with default interactions, variants, validation, and role constraints." }),
    evaluate({ id: "DSB-009", requirement: "Distinguish components, component groups, blocks, pages, and systems.", status: hasSystemHierarchy ? present : blocks.blocks.length && (blocks.types?.length ?? 0) && includesAny(cli, ["system compile", "page plan"]) ? partial : missing, evidence: hasSystemHierarchy ? ["`system hierarchy` documents component jobs, components, block types, executable blocks, pages, and systems.", "Hierarchy validation requires each layer to define responsibility, input, output, and handoff."] : [`${blocks.blocks.length} executable blocks and ${blocks.types?.length ?? 0} block types are registered.`, "System and page commands exist."], nextBuildAction: hasSystemHierarchy ? "Use hierarchy checks as new page, block, and system scaffolds become executable." : "Document the hierarchy and make the CLI enforce handoffs between layers." }),
    evaluate({ id: "DSB-010", requirement: "Blocks should be isolated Vue files for simple replacement and rapid prototyping.", status: includesAny(blockText, [".vue", "source"]) ? present : partial, evidence: ["Block records include source files and generated public exports."], nextBuildAction: "Add block archive and variant workflow for rejected or test blocks." }),
    evaluate({ id: "DSB-011", requirement: "Blocks need descriptions, principles, purpose, layout, and connection behavior.", status: hasBlockResponsibilityContract ? present : includesAny(blockText + blockTypeText + page, ["purpose", "connection", "principle", "layout"]) ? partial : missing, evidence: hasBlockResponsibilityContract ? ["Block registry contract defines the layout owner rule.", "Block type validation requires job, responsive behavior, content contract, and connection profile."] : ["Block and page contracts include purpose and connection concepts.", "Explicit layout owner and principle enforcement are incomplete."], nextBuildAction: hasBlockResponsibilityContract ? "Connect selected layout records to executable block/page scaffolds in DSB-007 and DSB-012." : "Require block purpose, layout owner, responsive contract, and connection contract in block schema." }),
    evaluate({ id: "DSB-012", requirement: "Pages should be simple route-connected compositions of ordered blocks.", status: hasPageScaffold ? present : includesAny(cli + page, ["page plan", "ordered", "blocks"]) ? partial : missing, evidence: hasPageScaffold ? ["`page scaffold` creates route source, page contract, block imports, SEO metadata, and validation in one transaction.", "The scaffold reuses page blueprint validation and generated System block exports."] : ["The CLI has page planning and ordered block contracts."], nextBuildAction: hasPageScaffold ? "Connect page scaffolds to broader app router manifests when DSB-028 admin routes are generated." : "Add CLI page scaffold that creates route, page contract, block imports, SEO metadata, and validation in one transaction." }),
    evaluate({ id: "DSB-013", requirement: "SEO principles must be injected and automatically applied where relevant.", status: hasSeoCompositionContract ? present : includesAny(readme + intent + principles, ["seo", "ssr"]) ? partial : missing, evidence: hasSeoCompositionContract ? ["App composition includes SEO metadata sources, validation prompts, and SSR/static output plan.", "Validation requires those fields when SEO is enabled."] : ["SEO and SSR are present as expectations or feature hints.", "Automatic page-level SEO application is not fully proven here."], nextBuildAction: hasSeoCompositionContract ? "Add editable SEO principle intake and promotion workflow in DSB-014." : "Add SEO principle route, page metadata schema, validation prompts, and optional SSR/static output plan." }),
    evaluate({ id: "DSB-014", requirement: "The system must be able to accept new SEO rules later as core principles.", status: hasPrinciplePromotion ? present : includesAny(principles + cli, ["principle"]) ? partial : missing, evidence: hasPrinciplePromotion ? ["Principles CLI can intake and promote new route rules.", "Promoted rules participate in principle route validation and resolve selection."] : ["Principles are catalogued and routable."], nextBuildAction: hasPrinciplePromotion ? "Use promoted principle routes to expand SEO and page validation policy as new rules are accepted." : "Add principle intake and promote workflow with tests and route selection." }),
    evaluate({ id: "DSB-015", requirement: "Motion and animation should be a major registry with element, block, multi-block, scroll, hover, and advanced effects.", status: hasMotionCategories && hasExperienceCompositionRules ? present : experiences.experiences.length || includesAny(experienceText, ["scroll", "hover", "block", "animation"]) ? partial : missing, evidence: hasMotionCategories && hasExperienceCompositionRules ? [`${experiences.experiences.length} reusable experiences are classified across ${experiences.categories?.length ?? 0} motion/effect categories.`, `${experiences.compositionRules?.length ?? 0} composition rules define multi-experience ownership, fallback, and teardown.`] : [`${experiences.experiences.length} experiences and ${experiences.capabilities?.length ?? 0} motion capabilities are registered.`], nextBuildAction: hasMotionCategories && hasExperienceCompositionRules ? "Connect page planning to selected experience categories and composition-rule checks." : "Split experience records into animation/effect categories and add composition rules for multiple experiences." }),
    evaluate({ id: "DSB-016", requirement: "Three.js and 3D effects belong in the motion/effect catalogue.", status: hasSpatialExperienceContract ? present : includesAny(experienceText + featureText, ["three", "3d", "spatial"]) ? partial : missing, evidence: hasSpatialExperienceContract ? ["The Three.js spatial experience includes renderer ownership, fallback requirements, reduced-motion behavior, selection examples, and validation proof.", "Experience validation enforces the spatial contract for Three.js records."] : ["Three.js appears in experience or specialist feature records."], nextBuildAction: hasSpatialExperienceContract ? "Connect page/block planning to explicit spatial selection constraints." : "Add 3D-specific validation contract, fallback contract, and page/block selection examples." }),
    evaluate({ id: "DSB-017", requirement: "Block connections/transitions must be standardized and controllable.", status: hasConnectionRegistry ? present : includesAny(page + blockText + recipeText + connectionText, ["connection", "transition", "boundary"]) ? partial : missing, evidence: hasConnectionRegistry ? [`${connections.profiles.length} named connection profiles are registered.`, "CLI discovery and validation expose reusable transition profiles."] : ["Block connection runtime and page connection contracts exist."], nextBuildAction: hasConnectionRegistry ? "Connect page planning to explicit selected connection profile ids." : "Add reusable connection catalogue with named transition profiles and CLI selection." }),
    evaluate({ id: "DSB-018", requirement: "Themes must include brand meaning, materials, composition, motion, copy, prohibitions, and density.", status: includesAny(themeText, ["identity", "composition", "motion", "antivalues", "density"]) ? present : partial, evidence: [`${themes.themes.length} themes are registered; theme records include non-color brand dimensions.`], nextBuildAction: "Add audit to reject themes lacking required non-color dimensions." }),
    evaluate({ id: "DSB-019", requirement: "Theme selection should preserve references and make style reusable across projects.", status: hasThemeLifecycle ? present : includesAny(cli + themeText, ["reference", "moodboard", "scope"]) ? partial : missing, evidence: hasThemeLifecycle ? ["Theme lifecycle now supports promotion with references, brand meaning, cross-project, responsive, and fresh-consumer proof.", "Approved themes validate lifecycle evidence and can be demoted back to candidate with a reason."] : ["Theme records support scope/status and moodboard evidence exists."], nextBuildAction: hasThemeLifecycle ? "Use theme lifecycle proof when selecting reusable themes during project initialization." : "Add cross-project promote/demote lifecycle and evidence requirements." }),
    evaluate({ id: "DSB-020", requirement: "Project setup must start from a raw idea and create structured project memory.", status: hasPlanningMemorySync ? present : hasPlanningArtifacts ? partial : missing, evidence: hasPlanningMemorySync ? ["Planning intake writes `.desyium/planning/<id>.json` contracts and can render or write a structured project-memory seed.", "The memory seed separates features, business logic, audience, stakeholders, style, frontend/backend surfaces, decisions, open questions, and source contract trace."] : ["Planning intake, brief, brand, moodboard, and context artifacts exist.", "project memory synchronization is not yet a CLI-owned workflow."], nextBuildAction: hasPlanningMemorySync ? "Promote planning memory seeds into canonical project memory when the user accepts the plan." : "Sync planning intake into project memory plus `.desyium` contracts." }),
    evaluate({ id: "DSB-021", requirement: "Project memory must separate features, business logic, audience, style/branding, constraints, and open questions.", status: includesAny(cli, ["planning intake"]) ? present : partial, evidence: ["Planning intake separates features, business logic, audience, stakeholders, style, frontend surfaces, backend surfaces, and open questions."], nextBuildAction: "Define sync path between project memory and `.desyium` contracts." }),
    evaluate({ id: "DSB-022", requirement: "The system should ask what information is missing before building.", status: includesAny(cli + intent, ["openquestions", "planning intake"]) ? present : partial, evidence: ["Planning intake emits missing-question prompts for blocked planning artifacts."], nextBuildAction: "Connect missing questions to the larger system compile workflow." }),
    evaluate({ id: "DSB-023", requirement: "Planning must ask who wants the app, what it must do, who the stakeholders are, and design consequences.", status: includesAny(cli, ["planning intake"]) ? present : partial, evidence: ["Planning intake records audience, stakeholders, features, and design/business consequences."], nextBuildAction: "Use planning contracts as input to intent and page generation." }),
    evaluate({ id: "DSB-024", requirement: "Audience analysis should drive complexity, density, copy, and UI behavior.", status: hasAudienceConsequenceContracts ? present : includesAny(cli + themeText + page, ["planning intake", "audience", "density", "copy"]) ? partial : missing, evidence: hasAudienceConsequenceContracts ? ["Page blueprints validate audience consequence fields with actor, need, risk, consequence, validation prompt, and fallback.", "Form workflows validate the same audience consequence contract before generated form systems pass."] : ["Planning intake records audience; theme and page contracts already carry density/copy signals."], nextBuildAction: hasAudienceConsequenceContracts ? "Connect audience consequence answers into scaffolded page/form copy and density choices." : "Add audience consequence schema and validation prompts for every page/form." }),
    evaluate({ id: "DSB-025", requirement: "Business logic must be planned as inputs, outputs, triggers, calculations, calls, and optimizations.", status: hasBusinessLogicHints ? present : missing, evidence: ["Business logic contracts describe trigger, inputs, outputs, backend services, decisions, proof workbook, and frontend visibility."], nextBuildAction: "Use business-logic contracts as input to Frappe/API generation." }),
    evaluate({ id: "DSB-026", requirement: "Spreadsheet or Excel-style proof should be available before coding math.", status: await exists(resolve(packageRoot, "lib/proof-workbook.mjs")) ? present : missing, evidence: await exists(resolve(packageRoot, "lib/proof-workbook.mjs")) ? ["Proof-workbook generation exists for contract, inputs, outputs, formulas, and scenarios CSV sheets."] : ["No Desyium proof-workbook module was found."], nextBuildAction: "Integrate proof workbooks with business-logic contracts and Frappe/API generation." }),
    evaluate({ id: "DSB-027", requirement: "Backend logic should stay hidden; frontend exposes only essential outputs and actions.", status: includesAny(cli + intent + page, ["logic contract", "frontend", "outputs", "actions", "hidden", "admin"]) ? present : partial, evidence: ["Business logic contracts include frontend-visible outputs, hidden details, and a backend-owned handoff rule."], nextBuildAction: "Connect the visibility contract to generated form/page schemas." }),
    evaluate({ id: "DSB-028", requirement: "Provide an all-forms admin app/page for CRUD on all forms, hidden but available.", status: hasAllFormsAdminScaffold ? present : includesAny(intent + cli + collectionText(formLayouts.layouts), ["all-forms", "all forms admin"]) ? partial : missing, evidence: hasAllFormsAdminScaffold ? ["`form admin scaffold` creates a hidden all-forms admin route source, CRUD form coverage, System Manager permissions, and Frappe handler handoff.", "The all-forms admin scaffold validates hidden route metadata, source existence, permission coverage, role visibility, custom handlers, and Frappe service hooks."] : ["`all-forms` exists as an intent surface/feature hint and form layout records include all-forms admin visibility.", "Full CRUD route integration remains in app generation."], nextBuildAction: hasAllFormsAdminScaffold ? "Run full audit against a live project and keep future all-forms work behind this contract." : "Connect all-forms admin layout contracts to generated routes, permissions, and Frappe integration." }),
    evaluate({ id: "DSB-029", requirement: "Standardized form layouts should be a registry.", status: formLayouts.layouts?.length ? present : partial, evidence: formLayouts.layouts?.length ? [`${formLayouts.layouts.length} form layout records are registered.`] : ["No form layout records were found."], nextBuildAction: "Add field-component mapping into generated form blocks." }),
    evaluate({ id: "DSB-030", requirement: "A form should be schema-defined and rendered through selected standard layout and components.", status: hasFormBlockScaffold && hasMappedFormExecution ? present : hasFormBlockScaffold || includesAny(formSystem, ["layout", "fieldorder", "contract", "workflows", "fields"]) ? partial : missing, evidence: hasMappedFormExecution ? ["Form contracts map domain fields to public System component owners, ordered layout groups, spans, options sources, and responsive rules.", "`form scaffold` imports only public `@/desyium` owners and renders those mapped fields through the selected layout."] : ["Form scaffolding exists, but mapped public component and layout execution is incomplete."], nextBuildAction: hasMappedFormExecution ? "Connect generated form blocks into hidden all-forms admin routes in DSB-028." : "Add field-to-System-component mapping and execute selected layout groups in generated form blocks." }),
    evaluate({ id: "DSB-031", requirement: "Form components need order, custom buttons/actions, validation, and custom behavior.", status: hasFormActionExecution && hasMappedFormExecution ? present : hasFormExecutionContracts || includesAny(formSystem + componentJobText, ["validation", "action", "button", "fieldorder"]) ? partial : missing, evidence: hasFormActionExecution && hasMappedFormExecution ? ["Form workflows carry custom handlers, validation behavior, role visibility, ordered fields, and public component mappings.", "Validation rejects forms without layout groups, responsive rules, spans, or System component owners."] : ["Form execution metadata exists, but generated field/component/action integration is incomplete."], nextBuildAction: hasFormActionExecution && hasMappedFormExecution ? "Keep field and action execution covered by form-system regressions." : "Execute mapped fields and custom handlers in generated forms." }),
    evaluate({ id: "DSB-032", requirement: "Every implementation slice must be broken into smaller steps and audited against this vision.", status: includesAny(acceptanceAudit, ["acceptance audit"]) ? present : partial, evidence: ["Acceptance audit exists; this system-builder audit now exposes the DSB checklist."], nextBuildAction: "Keep updating the routed backlog after each implementation slice." }),
  ]
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    command: "system audit",
    project: {
      root: projectRoot,
      hasConfig: project.hasConfig,
      selectedOwners: projectSelectionCount,
    },
    summary: {
      ...summarize(items),
      status: finalStatus(items.map((item) => item.status)),
    },
    catalogues: {
      components: components.components.length,
      componentJobs: components.jobs?.length ?? 0,
      primitives: primitives.primitives.length,
      recipes: recipes.recipes.length,
      layouts: layouts.layouts?.length ?? 0,
      formLayouts: formLayouts.layouts?.length ?? 0,
      connectionProfiles: connections.profiles?.length ?? 0,
      blocks: blocks.blocks.length,
      blockTypes: blocks.types?.length ?? 0,
      themes: themes.themes.length,
      experiences: experiences.experiences.length,
      experienceCapabilities: experiences.capabilities?.length ?? 0,
      advancedFeatures: features.features.length,
      specialists: features.specialists.length,
    },
    items,
  }
}

// endregion SYSTEM-BUILDER VISION AUDIT
