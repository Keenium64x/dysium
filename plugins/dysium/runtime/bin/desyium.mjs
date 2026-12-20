#!/usr/bin/env node

import { readFile, readdir, unlink, writeFile } from "node:fs/promises"
import { inspectSharedSystemRow } from "../lib/shared-system-row.mjs"
import { isDysiumPackage } from "../lib/project-align.mjs"
import { recordRoute, requestHash } from "../lib/route-record.mjs"
import { routeContext } from "../lib/route-context.mjs"
import { SCOPES, commandScope, renderScopeReport } from "../lib/scopes.mjs"
import { basename, dirname, relative, resolve } from "node:path"
import { buildAcceptanceAudit } from "../lib/audit.mjs"
import { appSourceManifestPath, emitAppSource, loadAppSourceManifests, validateAppSourceManifest } from "../lib/app-source.mjs"
import { ALL_FORMS_ADMIN_COMPONENTS, buildAllFormsAdminScaffold, loadAllFormsAdminScaffold, validateAllFormsAdminScaffold, writeAllFormsAdminScaffold } from "../lib/all-forms-admin.mjs"
import { parseArgs, splitIds } from "../lib/args.mjs"
import { runQuestionCli, installQuestionHooks } from "../lib/question-workflow-cli.mjs"
import { runProductCli } from "../lib/product-map-cli.mjs"
import { inspectCommonProductEntry, resolveWorkProductBoundary } from "../lib/product-map-adapter.mjs"
import { inspectProductBindingRequirement } from "../lib/product-map-store.mjs"
import { readQuestionWork } from "../lib/question-workflow-store.mjs"
import { loadCurrentOutcomeProofs } from "../lib/outcome-proof-store.mjs"
import { createProjectBrief, loadProjectBrief, validateProjectBrief } from "../lib/brief.mjs"
import { createProjectBrand, loadProjectBrand, validateProjectBrand } from "../lib/brand.mjs"
import { buildBusinessLogicContract, businessLogicContractPath, loadBusinessLogicContracts, saveBusinessLogicContract, validateBusinessLogicContract, validateBusinessLogicPrinciples } from "../lib/business-logic.mjs"
import { findRecords, loadArchitectures, loadBlocks, loadComponents, loadConnections, loadExperiences, loadFeatures, loadFormLayouts, loadLayouts, loadPageSets, loadPrimitives, loadRecipes, loadThemes, loadWorkPlans, resolveRecord } from "../lib/catalogue.mjs"
import { addSelections, configName, createConfig, findConfig, loadConfig, migrateLegacyConfig, removeSelections, saveConfig } from "../lib/config.mjs"
import { existsSync } from "node:fs"
import { FORM_STANDARD } from "../assets/components/record-form/form-standard.js"
import { buildFormBlockScaffold, buildRecordForm, checkRecordForms, fieldSource, formIdOf, writeRecordForm, loadFormBlockScaffoldManifest, validateFormBlockScaffoldManifest, writeFormBlockScaffold, pascalFromId, writeDocumentReader } from "../lib/form-scaffold.mjs"
import { READER_PACKAGE } from "../lib/app-runtime.mjs"
import { buildCalculation, calculationFromPlan, checkCalculations, chooseMethod, dataFromLine, describeCalculation, formOf, readForms, writeCalculations } from "../lib/calculation.mjs"
import { CALCULATIONS_FILE, calculationMethods } from "../lib/calculation-plan.mjs"
import { buildTrace, checkTraces, writeTrace } from "../lib/trace-scaffold.mjs"
import { TRACE_GROUPS, TRACE_TONES } from "../assets/components/trace/trace-layout.js"
import { loadFormSystemContracts, validateFormSystemContract } from "../lib/form-system.mjs"
import { applyFrappeNewAppCommand, buildFrappeAppPlan, runFrappeInitializationCommand } from "../lib/frappe-project.mjs"
import { importInstructions, syncProject } from "../lib/generate.mjs"
import { describeInstall, detectPackageManager, installComponents, installPackages, installProjectDependencies } from "../lib/install.mjs"
import { buildIntentBlockTypeRecord, buildIntentContract, loadFrappeBackendBlueprints, intentBlockDrafts, intentPath, loadIntentContract, loadIntentContracts, loadModuleContracts, saveFrappeBackendBlueprint, saveIntentContract, saveIntentModuleContracts, summarizeIntentContract, validateFrappeBackendBlueprint, validateIntentContract, validateModuleContract } from "../lib/intent.mjs"
import { buildIntegrationPlan, integrationPlanPath, integrationScaffoldManifestPath, loadIntegrationPlans, loadIntegrationScaffoldManifests, loadIntegrations, scaffoldIntegrationPlan, validateIntegrationPlan, validateIntegrationScaffoldManifest, validateIntegrations } from "../lib/integration.mjs"
import { buildContextPacket, contextPacketPath, saveContextPacket, validateContextPacket } from "../lib/context.mjs"
import { exists, readJson, writeJson, writeOnce } from "../lib/io.mjs"
import { buildLayoutScaffold, writeLayoutScaffold } from "../lib/layout-scaffold.mjs"
import { learningCoverage, loadLearningLedger, recordLearningEvidence, validateLearningLedger } from "../lib/learning.mjs"
import { createMoodboard, loadMoodboard, validateMoodboard } from "../lib/moodboard.mjs"
import { loadMotionSystemContracts, validateMotionSystemContract } from "../lib/motion-system.mjs"
import { buildPageBlueprint, loadPageBlueprint, loadPageBlueprints, savePageBlueprint, validatePageBlueprint } from "../lib/page.mjs"
import { buildPageScaffoldPlan, resolvePageScaffoldBlockPlan, writePageScaffold } from "../lib/page-scaffold.mjs"
import { buildPlanningContract, loadPlanningContracts, planningContractPath, savePlanningContract, syncPlanningMemory, validatePlanningContract } from "../lib/planning.mjs"
import { resolveInside, resolveProjectRoot } from "../lib/paths.mjs"
import { buildProofWorkbookContract, loadProofWorkbookContracts, saveProofWorkbook, validateProofWorkbookContract } from "../lib/proof-workbook.mjs"
import { assessDesignReviewCheck, createDesignReview, loadDesignReview, recordTechnicalReview, recordUserVerdict, validateDesignReview } from "../lib/review.mjs"
import { buildPrincipleRoute, governing, loadPrinciples, promotePrincipleRoute, resolvePrincipleContext, rulesAsText, validatePrinciples } from "../lib/principles.mjs"
import { inspectArtifactEvidence } from "../lib/artifact-evidence.mjs"
import { applyPreset, presets, resolvePreset } from "../lib/presets.mjs"
import { planComponentBoard, removeComponentBoard, writeComponentBoard } from "../lib/component-board.mjs"
import { applyStyleIntegration, createVueProject, detectProject, integrationInstructions } from "../lib/project.mjs"
import { applyExperience, resolveCapability, resolveExperience, validateExperiences } from "../lib/experience.mjs"
import { composeFeaturePlan, loadFeaturePlan, planFeatures, resolveFeature, saveFeaturePlan, validateFeatures } from "../lib/feature.mjs"
import { inspectProjectState, saveResumeReport } from "../lib/resume.mjs"
import { validateRelease } from "../lib/release.mjs"
import { exportUserRegistry, importUserRegistry, initializeUserRegistry, installRecordSource, recordPath, registryRoot, sourceRoot, withRequiredComponents } from "../lib/registry.mjs"
import { scaffoldBlock, scaffoldComponent, scaffoldPrimitive, scaffoldRecipe, scaffoldTheme } from "../lib/scaffold.mjs"
import { inspectProject, validateBlockTypes, validateBlocks, validateComponentJobs, validateComponentLayering, validateComponents, validateConnections, validateFormLayouts, validateLayouts, validatePageSets, validatePrimitives, validateRecipes, validateThemes } from "../lib/validate.mjs"
import { inspectWorkflow } from "../lib/workflow.mjs"
import { summarizeCycle } from "../lib/station-cycle.mjs"
import { buildCandidate, buildRound, buildSelectionDraft, chooseCandidate, loadSelection, saveSelection, summarizeSelection, validateSelection } from "../lib/selection.mjs"
import { resolvePlanName } from "../lib/plan-names.mjs"
import { PRODUCTION_STATIONS, intakeProofFrom, legAdmission, assertIntakeRouteSettled, resolveBlockerDeferrals, foundationBlockers, recordPlanningMiss, withStationKinds, readyStations, STATION_KINDS, UNPROVABLE_STATIONS, scorePlanMatch, completeStationItem, decideStationProvisionally, recordBuildReview, recordGateFeedback, recordPlanEvaluation, recordScopeExtension, recordStationArtifact, recordStationItems, recordStationIntent, recordStationPlan, reportPosition, attachLegWork, authorizeLeg, renderCampaignMap, authorizeStation, buildCampaign, buildGoal, buildWorkPlanLedger, campaignPath, completeLeg, completeStation, loadCampaign, loadCampaigns, loadWorkPlanLedger, loadWorkPlanLedgers, planCampaign, recordLegIntent, saveCampaign, saveWorkPlanLedger, selectWorkPlan, startsProduct, summarizeCampaign, summarizeLedger, validateWorkPlanLedger, validateWorkPlanProofs, validateWorkPlans, workPlanLedgerPath, requiresIntake } from "../lib/work-plan.mjs"
import { inspectNativeMobileRuntime, installNativeMobileRuntime, loadApplicationFeatures, resolveApplicationFeature, validateApplicationFeatures } from "../lib/application-feature.mjs"
import { frappeScaffoldManifestPath, recordFrappeImplementation, scaffoldFrappeBackend, validateFrappeScaffoldManifest } from "../lib/frappe.mjs"
import { appCompositionManifestPath, buildSystemHierarchyReport, compileSystem, loadAppCompositionManifests, loadSystemCompileReports, systemCompilePath, validateAppCompositionManifest, validateSystemCompileReport, validateSystemHierarchyReport } from "../lib/system.mjs"
import { buildSystemBuilderAudit } from "../lib/system-builder-audit.mjs"
import { buildSystemMaturityAudit } from "../lib/system-maturity-audit.mjs"

// =============================================================================
// region CLI ORCHESTRATION
// =============================================================================

// Complete pending pipe writes before the product/question early exit.
async function exitAfterCliOutput() {
  await Promise.all([process.stdout, process.stderr].map(stream => new Promise(done => stream.write("", done))))
  process.exit(process.exitCode ?? 0)
}
// A malformed command line is a caller's mistake, so it is reported like every
// other refusal rather than as a stack trace that buries the one line that says
// what to do.
let parsedArgs
try { parsedArgs = parseArgs(process.argv.slice(2)) }
catch (error) { console.error(`desyium: ${error.message}`); process.exit(1) }
const { positionals, options } = parsedArgs
let [command = "help", subject, ...rest] = positionals
// Which subcommands change what DYSIUM.md shows. Reads are left out so that
// looking at a project never rewrites a file in it.
const READS = new Set([undefined, "help", "list", "show", "position", "station", "open", "audit", "route", "map", "status", "next", "explore", "packet", "context", "coverage"])
const STATE_CHANGING = {
  plan: (sub) => !READS.has(sub) || sub === "route",
  campaign: (sub) => !READS.has(sub),
  issue: (sub) => !READS.has(sub),
  improve: (sub) => !READS.has(sub),
  improvement: (sub) => !READS.has(sub),
  question: (sub) => !READS.has(sub),
  select: (sub) => !READS.has(sub),
}
const { refreshOverview, collectOverview, renderOverview } = await import("../lib/project-overview.mjs")
const cliRoot = () => resolve(options.cwd ?? ".")
if (command === "issue") {
  try {
    const { readProjectIssues, recordProjectIssue } = await import("../lib/project-issues.mjs")
    const root = resolve(options.cwd ?? process.cwd())
    const shared = options.shared === true
    if (!subject || subject === "help") console.log("Dysium issues\n  issue list [--shared] [--cwd <project>]\n  issue show <id> [--shared] [--cwd <project>]\n  issue report|claim|fix|verify --input <event.json> [--shared] [--cwd <project>]")
    else if (subject === "list" || subject === "show") {
      const rows = readProjectIssues(root, { shared, includeShared: true })
      if (subject === "list") console.log(JSON.stringify({ issues: rows.map(({ id, status, summary, scope, updatedAt }) => ({ id, status, summary, scope, updatedAt })) }, null, 2))
      else {
        const issue = rows.find(row => row.id === rest[0])
        if (!issue) throw new Error("Unknown issue in this project scope")
        console.log(JSON.stringify(issue, null, 2))
      }
    } else {
      if (typeof options.input !== "string") throw new Error("Issue event needs --input")
      const input = JSON.parse(await readFile(resolve(options.input), "utf8"))
      console.log(JSON.stringify(recordProjectIssue(root, subject, input, { shared }), null, 2))
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  if (!process.exitCode && STATE_CHANGING[command]?.(subject)) await refreshOverview(cliRoot())
  await exitAfterCliOutput()
}
if (command === "improve" || command === "improvement") {
  try {
    const { readImprovements, recordImprovement, similarImprovements, IMPROVEMENT_KINDS } = await import("../lib/improvements.mjs")
    const root = resolve(options.cwd ?? process.cwd())
    const shared = options.shared === true
    const text = (name) => typeof options[name] === "string" ? options[name] : undefined
    if (!subject || subject === "help") console.log(`Dysium improvements: what Dysium could do better, noticed while building
  improve list [--shared] [--status Proposed|Accepted|Built|Declined|Confirmed] [--cwd <project>]
  improve show <id> [--shared] [--cwd <project>]
  improve propose --summary "<the improvement>" --kind ${IMPROVEMENT_KINDS.join("|")} --saves "<what it saves or prevents>"
                  --where "<command, station or file where it was noticed>" --evidence "<what was observed>"
                  [--proposal "<how to build it>"] [--work <work-id>] [--id <existing id> to add a sighting] [--new] [--shared]
  improve accept <id> --owner "..." --plan "..."      improve decline <id> --reason "..."
  improve build <id> --change "..." --check "..."     improve confirm <id> --change "..." --check "..." --result pass|fail --evidence "..."
  Any action also takes --input <event.json>. --shared files against Dysium itself (DYI- ids) so every project gets it;
  without it the improvement belongs to this project (IMP- ids).`)
    else if (subject === "list" || subject === "show") {
      const rows = readImprovements(root, { shared, includeShared: true })
      if (subject === "list") {
        const status = text("status")
        console.log(JSON.stringify({ improvements: rows.filter((row) => !status || row.status === status).map(({ id, status, summary, scope, updatedAt, events }) => ({ id, status, summary, scope, kind: events[0]?.kind ?? null, sightings: events.filter((event) => ["propose", "sighting"].includes(event.type)).length, updatedAt })) }, null, 2))
      } else {
        const row = rows.find((entry) => entry.id === rest[0])
        if (!row) throw new Error("Unknown improvement in this project scope")
        console.log(JSON.stringify(row, null, 2))
      }
    } else {
      const fromFile = typeof options.input === "string" ? JSON.parse(await readFile(resolve(options.input), "utf8")) : {}
      const input = { actor: text("actor") ?? process.env.DESYIUM_ACTOR ?? "unnamed agent session", ...fromFile }
      for (const name of ["summary", "kind", "saves", "where", "evidence", "proposal", "owner", "plan", "reason", "change", "check", "result"]) if (text(name) !== undefined) input[name] = text(name)
      if (text("work")) input.workId = text("work")
      const id = rest[0] ?? text("id") ?? fromFile.id
      if (id) input.id = id
      if (subject === "propose" && !id && options.new !== true) {
        const near = similarImprovements(readImprovements(root, { shared, includeShared: true }), input)
        if (near.length) throw new Error(`This looks like an improvement already in the bin:\n${near.slice(0, 5).map((row) => `  ${row.id} [${row.status}] ${row.summary}`).join("\n")}\nAdd your evidence as a sighting with --id <id>, or pass --new if it is genuinely different.`)
      }
      console.log(JSON.stringify(recordImprovement(root, subject, input, { shared }), null, 2))
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  if (!process.exitCode && STATE_CHANGING[command]?.(subject)) await refreshOverview(cliRoot())
  await exitAfterCliOutput()
}
if (command === "target") {
  // Stack targets: route the stack-free contracts to a ui, data and server target. STACK_TARGETS.md.
  try {
    const { loadTargets, validateTargets, resolveTargets, emitTargets } = await import("../lib/targets/index.mjs")
    const root = resolve(options.cwd ?? process.cwd())
    const flag = (name) => typeof options[name] === "string" ? options[name] : undefined
    if (!subject || subject === "help") {
      console.log(`Dysium stack targets
  target list
  target resolve [--cwd <project>] [--ui <id>] [--data <id>] [--server <id>] [--deploy <id>]
  target emit <intent> [--prompt "<what the app does>"] [--name <title>] [--ui flutter|static-web|vue-vite]
              [--data frappe-jwt|supabase|local] [--server frappe-server --app-module <package> --server-root <app repo>]
              [--deploy netlify] [--platform desktop]
              [--theme <id>] [--cwd <project>] [--write] [--force]
  target check [--cwd <static project>] [--full]   grid, breakpoint and token rules for plain HTML/CSS
  Without --write, emit prints the plan and writes nothing.`)
    } else if (subject === "list") {
      const catalogue = await loadTargets()
      const errors = validateTargets(catalogue)
      if (errors.length) throw new Error(errors.join("\n"))
      console.log(JSON.stringify({ targets: catalogue.targets.map(({ id, kind, name, status, language, data }) => ({ id, kind, name, status, language: language ?? null, data: data ?? null })) }, null, 2))
    } else if (subject === "resolve") {
      console.log(JSON.stringify(await resolveTargets(root, { ui: flag("ui"), data: flag("data"), server: flag("server"), deploy: flag("deploy"), platform: flag("platform") }), null, 2))
    } else if (subject === "emit") {
      const { manifest } = await emitTargets({ projectRoot: root, intentId: rest[0], prompt: flag("prompt") ?? null, name: flag("name") ?? null,
        ui: flag("ui"), data: flag("data"), server: flag("server"), deploy: flag("deploy"), platform: flag("platform"), appModule: flag("app-module"), serverRoot: flag("server-root"),
        theme: flag("theme"), write: options.write === true, force: options.force === true })
      console.log(JSON.stringify(manifest, null, 2))
    } else if (subject === "check") {
      const { checkStaticProject } = await import("../lib/targets/static-check.mjs")
      const report = await checkStaticProject(root)
      console.log(JSON.stringify(options.full === true ? report : { ...report, violations: report.violations.slice(0, 40), shown: Math.min(40, report.violations.length), total: report.violations.length }, null, 2))
      if (!report.ok) process.exitCode = 1
    } else throw new Error(`Unknown target action ${subject}. Run desyium target help.`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  await exitAfterCliOutput()
}
if (command === "project") {
  try {
    const { startNewProject, openNewProject, listNewProjects, defaultProjectRegistry } = await import("../lib/project-intake.mjs")
    const registry = typeof options.registry === "string" ? options.registry : defaultProjectRegistry
    if (subject === "mcp") {
      const { serveProjectIntake } = await import("../lib/project-intake-mcp.mjs")
      await serveProjectIntake(registry)
    } else if (subject === "start") {
      if (typeof options["request-file"] !== "string") throw new Error("project start needs --request-file")
      const description = await readFile(resolve(options["request-file"]), "utf8")
      console.log(JSON.stringify(startNewProject({ id: rest[0], title: options.title, description,
        ...(typeof options["source-root"] === "string" ? { sourceRoot: resolve(options["source-root"]) } : {}),
        ...(typeof options["target-url"] === "string" ? { targetUrl: options["target-url"] } : {}) }, registry), null, 2))
    } else if (subject === "open") console.log(JSON.stringify(openNewProject(rest[0], registry), null, 2))
    else if (subject === "coverage") {
      // How much of Dysium this planning root uses, one capability per row with
      // the command that starts it. The same rows head DYSIUM.md.
      const root = cliRoot()
      const { readProjectIssues } = await import("../lib/project-issues.mjs")
      const { readImprovements } = await import("../lib/improvements.mjs")
      const safe = (read) => { try { return read() } catch { return [] } }
      const data = await collectOverview(root, { issues: safe(() => readProjectIssues(root, { includeShared: true })), improvements: safe(() => readImprovements(root, { includeShared: true })) })
      console.log(JSON.stringify({ root, inUse: data.coverage.filter((row) => row.used).length, of: data.coverage.length, coverage: data.coverage }, null, 2))
    }
    else if (subject === "align") {
      // Every project on the same plane: routing hooks from this runtime (the
      // edit guard only where question work runs), a declared naming prefix
      // and a fresh DYSIUM.md. Dry run unless --apply.
      const { alignProjects } = await import("../lib/project-align.mjs")
      // --root names the whole run (repeatable); --include adds a folder to a
      // full discovery, which is what --root used to do.
      const paths = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]).filter((entry) => typeof entry === "string").map((entry) => resolve(entry))
      const onlyRoots = paths(options.root)
      const result = await alignProjects({ apply: Boolean(options.apply), onlyRoots: onlyRoots.length ? onlyRoots : null, extraRoots: paths(options.include) })
      console.log(JSON.stringify(result, null, 2))
      if (!options.apply) console.error(`Dry run: nothing was written. Pass --apply to align ${onlyRoots.length ? "the named project(s)" : "every project"}.`)
    }
    else if (subject === "brief") {
      const { readProjectBrief } = await import("../lib/project-recall.mjs")
      const root = rest[0] ? openNewProject(rest[0], registry).root : resolve(options.cwd ?? process.cwd())
      console.log(JSON.stringify(readProjectBrief(root, options.query ?? ""), null, 2))
    }
    else if (subject === "list") console.log(JSON.stringify({ projects: listNewProjects(registry) }, null, 2))
    else if (!subject || subject === "help") console.log("Dysium projects\n  project start <id> --title <name> --request-file <path> [--source-root <checkout>] [--target-url <url>]\n  project open <id>\n  project list\n  project brief [<id>] [--cwd <root>] [--query <words>]   what the project already decided, before planning\n  project align [--apply] [--root <path>]... [--include <path>]   bring every project's Dysium settings up to the runtime; --root limits the run to the named projects, --include adds a folder to discovery; backup, archive and copy folders are skipped unless named\n  project mcp")
    else throw new Error("Unknown project action: " + subject)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  await exitAfterCliOutput()
}
if (command === "product" && subject === "workspace") {
  try {
    const { once } = await import("node:events")
    const { parseArgs: parseWorkspaceArgs } = await import("node:util")
    const { startProductWorkspace, writeProductWorkspaceSnapshot } = await import("../lib/product-workspace.mjs")
    const { values } = parseWorkspaceArgs({ args: process.argv.slice(4),
      options: { cwd: { type: "string" }, draft: { type: "string" }, catalogue: { type: "string" }, registry: { type: "string" }, export: { type: "string" }, port: { type: "string", default: "0" } } })
    if (values.catalogue && (values.cwd || values.draft)) throw new Error("Use --catalogue by itself or use --cwd and --draft for a single project")
    const projects = values.catalogue
      ? JSON.parse((await readFile(resolve(values.catalogue), "utf8")).replace(/^\uFEFF/, ""))
      : [{ root: values.cwd ?? process.cwd(), draftPath: values.draft }]
    // --registry selects the Dysium Projects store the catalogue is merged with,
    // the same option `project` takes; without it the shared store is used.
    const { listNewProjects, defaultProjectRegistry } = await import("../lib/project-intake.mjs")
    const registry = values.registry ? resolve(values.registry) : defaultProjectRegistry
    const registeredProjects = values.catalogue ? () => listNewProjects(registry).map(({ root, title }) => ({ root, label: title })) : undefined
    if (values.export) {
      const path = await writeProductWorkspaceSnapshot({ projects, registeredProjects: registeredProjects?.(), path: values.export })
      console.log(path)
      await exitAfterCliOutput()
    }
    const workspace = startProductWorkspace({ projects, port: Number(values.port), registeredProjects })
    const done = once(workspace.server, "close")
    done.catch(() => {})
    await once(workspace.server, "listening")
    console.log(workspace.origin)
    const stop = () => workspace.server.close()
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)
    await done
    process.removeListener("SIGINT", stop)
    process.removeListener("SIGTERM", stop)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  process.exit(process.exitCode ?? 0)
} else if (command === "product" || command === "product-map") {
  try { await runProductCli(command === "product-map" ? ["map", ...process.argv.slice(3)] : process.argv.slice(3)) }
  catch (error) { console.error(JSON.stringify({ error: error.message })); process.exitCode = 1 }
  await exitAfterCliOutput()
}
if (command === "question") {
  try { await runQuestionCli(process.argv.slice(3)) }
  catch (error) { console.error(JSON.stringify({ error: error.message })); process.exitCode = 1 }
  if (!process.exitCode && STATE_CHANGING[command]?.(subject)) await refreshOverview(cliRoot())
  await exitAfterCliOutput()
}
const requestedRoot = resolveProjectRoot(options.cwd ?? ".")
let projectRoot = requestedRoot
let projectProfile = options.profile ?? "auto"

const help = () => console.log(`Desyium - metadata-first system builder for Vue and Frappe

Daily commands:
  desyium product help
  desyium question help
  desyium project help                 Start or reopen a shared Dysium project
  desyium find <words>                 What already owns a need (owners first), then catalogue records
  desyium product blueprint            Every decision the product needs: decided, assumed or open
  desyium overview [tree [--open]]     Rewrite DYSIUM.md; tree writes DYSIUM-tree.html, the workspace view of the project; --open opens it in Chrome
  desyium overview whole [--open] [--out file.html]   Dysium itself on one page: every command, catalogue and rule, and what each is joined to
  desyium campaign route|create|map|intent|start   A whole-product request as ordered legs of work plans
    --kind system|website|both                     What it is: a system is planned from its data, a website from its message
  desyium issue help                   Observed problems in a project or shared (report, claim, fix, verify)
  desyium improve help                 What Dysium could do better, noticed while building (propose, list, accept)
  desyium target help                  Stack targets: route contracts to a ui, data and server target
  desyium install [--apply] [--force]  Install this runtime as the active desyium
  desyium skills sync [--apply]        Refresh the packaged skills from the canonical skill folder
  desyium new <project> [minimal|website|app] [--no-install]
  desyium setup [minimal|website|app] [--no-install]
  desyium find [query]
  desyium show <id>
  desyium add <id...> [--no-install]
  desyium remove <id...>
  desyium use <minimal|website|app> [--no-install]
  desyium theme <id|none>
  desyium surface add <id> --source <file> [--target <selector>]
  desyium surface list
  desyium surface remove <id>
  desyium resume [--station <id>] [--json] [--no-write]
  desyium architecture show [--json]
  desyium experience list [query]
  desyium experience capabilities [query]
  desyium experience capability <id>
  desyium experience find <need>
  desyium experience show <id>
  desyium experience apply <id> --target <selector> [--source <file>] [--install]
  desyium experience check          validates the shared experience catalogue only
  desyium experience audit          the project's own motion: layout properties animated, reduced-motion rule, pause control
  desyium feature list [query]
  desyium feature show <id>
  desyium feature specialists [query]
  desyium feature plan --need "..." [--block <type>] [--limit <n>] [--signature-budget <n>] [--featured-budget <n>] [--quiet-budget <n>] [--include-research] [--save <id>] [--json]
  desyium feature plan-show <id>
  desyium feature compose <plan-id> [--target <selector>] [--targets <feature=selector,...>] [--install] [--force] [--json]
  desyium feature matrix [--json]
  desyium feature check
  desyium application feature list
  desyium application feature show native-mobile-runtime
  desyium application feature add native-mobile-runtime --app-id <reverse.domain.id> --app-name "..." --production-origin https://... --root-route /app --api-namespace app.mobile_auth [--frappe-app-path path] [--roles "Role A,Role B"] [--install]
  desyium application feature check native-mobile-runtime
  desyium recipe list [query]
  desyium recipe show <id>
  desyium recipe apply <id> --surface <id> --target <selector> [--source <file>]
  desyium list layouts [query]
  desyium info layout <id>
  desyium layout scaffold <id> --target <path> [--write] [--force] [--json]
  desyium list form-layouts [query]
  desyium info form-layout <id>
  desyium list page-sets [query]
  desyium info page-set <id>
  desyium list connections [query]
  desyium info connection <id>
  desyium page make [page-id] [--site <name>] [--no-install] [--json]   a page (or all) from the plan. A website's: blocks, primitives, connectors, motion, search metadata. An app's: its layout template and a started view for each unit
  desyium page brief <page-id> [--block <block-or-unit-id>]     what to build it from: its meaning, the brand, the rules it is held to, the catalogue's options, what is left to finish
  desyium page check [page-id]                          that the page is what its plan builds, breaks none of its rules, and is finished
  desyium page show <id>                                the one record of a page
  desyium page import [--out <file.json>]               brings pages planned outside a plan into a website plan to fill
  desyium page plan <id> --purpose "..." --blocks <ordered-ids> [--audience "..."] [--primary-action "..."] [--experience-profile standard|showcase] [--recipe <id>] [--feature-plan <id>] [--apply] [--install]   one page with no plan around it yet
  desyium page scaffold <id> --purpose "..." --blocks <ordered-ids> [--route /path] [--target src/pages/Page.vue] [--write] [--force] [--json]
  desyium intent plan <id> --prompt "..." [--name "..."] [--kind application|website|operations|ecommerce] [--surfaces website,dashboard,mobile,native,admin,all-forms,ecommerce] [--features seo,ssr,ecommerce,checkout,mobile-shell,pull-to-refresh,roles,audit] [--doctypes "Realised DocType; Another"] [--mode explore|correction|implementation] [--apply]
  desyium intent show <id> [--summary]
  desyium intent check <id>
  desyium intent modules <id>
  desyium intent blocks <id>
  desyium form make <id> (--plan | --doctype "Name" | --from <file.json> | --fields "name*, kind:a|b, supplier:link Supplier") [--reads ["what papers"]] [--app-path <frappe-app>] [--force] [--no-install] [--json]
  desyium form make --plan [--json]
  desyium calculation choose "<what has to be worked out>" [--limit <n>] [--json]
  desyium calculation form <method> [--json]
  desyium calculation make <id> --method <key> [--need "..."] (--doctype "Name" | --data "history=Sale(day:sold_on, value:qty)") [--settings '{"ahead": 13}'] [--ask "ahead"] [--app-path <frappe-app>] [--force] [--no-install] [--json]
  desyium calculation make [id] --plan [--unit <unit-id>]
  desyium calculation check [id]
  desyium calculation standard
  desyium calculation sync
  desyium trace make <id> [--doctype "Name"] [--app-path <frappe-app>] [--force] [--no-install] [--json]
  desyium trace check [id]
  desyium trace standard
  desyium form plan <id> [--plan | --doctype "Name" | --from <file.json> | --fields "..."] [--json]
  desyium form standard [--json]
  desyium form check [id]
  desyium form scaffold <form-system-id> [--layout <form-layout-id>] [--target src/form-blocks/<id>] [--write] [--force] [--json]
  desyium form check <form-system-id>
  desyium form admin scaffold <form-system-id> [--route /admin/all-forms] [--target src/form-admin/<id>/AllFormsAdminView.vue] [--app-path <frappe-app-path> --module <snake_case_module>] [--write] [--force] [--json]
  desyium form admin check <form-system-id>
  desyium planning intake <id> --prompt "..." [--audience "..."] [--stakeholders "..."] [--features "..."] [--business-logic "..."] [--style "..."] [--surfaces "..."] [--backend "..."] [--force]
  desyium planning show <id>
  desyium planning check [id]
  desyium planning memory <id> --memory-root <path>|--memory-path <path> [--project-name <name>] [--write] [--force]
  desyium logic contract <id> --prompt "..." --trigger "..." --inputs "..." --outputs "..." --services "..." --proof <proof-id> [--decisions "..."] [--doctypes "..."] [--visible-outputs "..."] [--hidden-details "..."] [--force]
  desyium logic show <id>
  desyium logic check [id]
  desyium proof workbook <id> --prompt "..." [--inputs a,b] [--outputs x,y] [--formulas "x=a+b"] [--scenarios base,edge] [--force]
  desyium proof check
  desyium build <id> --prompt "..." [--planning] [--proof] [--logic] [--app-path ../frappe_app] [--module frappe_module] [--no-app-source] [--no-frappe] [--no-integrations]
  desyium system compile <id> --prompt "..." [--name "..."] [--kind application|website|operations|ecommerce] [--surfaces website,dashboard,mobile,native,admin,all-forms,ecommerce] [--features seo,ssr,ecommerce,checkout,mobile-shell,pull-to-refresh,roles,audit] [--page <id>] [--page-purpose "..."] [--audience "..."] [--primary-action "..."] [--recipe <id>] [--motion-intensity quiet|standard|expressive]
  desyium system hierarchy [--json]
  desyium system show <id>
  desyium system check <id>
  desyium system audit [--json]
  desyium system maturity [--json]
  desyium build <id> --prompt "..." [--name "..."] [--kind application|website|operations|ecommerce] [--app-path <frappe-app-path> --module <snake_case_module>] [--no-app-source] [--no-frappe] [--no-integrations] [--force]
  desyium app emit <system-id> [--force]
  desyium app check <system-id>
  desyium integration list [--json]
  desyium integration plan <id> [--system <system-id>] [--prompt "..."] [--provider <id>]
  desyium integration scaffold <plan-id> [--app-path <frappe-app-path>] [--module <snake_case_module>] [--force]
  desyium integration check <plan-id>
  desyium frappe new-app <app-name> --bench <bench-root> [--title "..."] [--apply]
  desyium frappe init --app-path <frappe-app-path> [--preset app] [--install]
  desyium frappe scaffold <id> --app-path <frappe-app-path> [--doctype "<Name>"] [--module <snake_case_module>] [--force]   Doctypes from the plan: fields, choices, links, child tables and the rules owed; without a plan, from a saved intent
  desyium frappe status <intent-id> <implemented|validated> [--validation "evidence,evidence"]
  desyium frappe check <intent-id>
  desyium brief create|show|check
  desyium brand create|show|check
  desyium moodboard create|show|check
  desyium scope [frontend|project|library|planning] [--json]
  desyium scope --of <command>
  desyium plan list
  desyium plan route --request "..." [--family <id>] [--verb <id>]
  desyium plan work [<work-id>] [--subject "<words>"] --request "..." --goal "<what must be true when done>" --succeeds-when "<criterion>; <criterion>" [--audience "..."] [--fails-if "...; ..."] [--out-of-scope "...; ..."] [--plan <id>] [--family <id>] [--verb <id>] [--force]
  desyium plan show <work-id>
  desyium plan station <work-id> [--station <id>]
  desyium plan intent <work-id> [--station <id>] --intent "..." [--because "what changed it"]
  desyium plan approach <work-id> [--station <id>] --approach "..." --touches "a; b" --checks "..." --wrong-if "..." [--excludes "c; d"] [--because "what changed it"]
  desyium plan evaluate <work-id> [--station <id>] --examined "..." --verdict sound|revise [--finding "...; ..."] [--because "what was tried that did not break it"]
  desyium plan review <work-id> [--station <id>] --attempted "..." --check "<check>=<what was observed>" --verdict holds|rework [--finding "...; ..."] [--because "..."]
  desyium plan extend <work-id> [--station <id>] --item <id> --because "..." --taken|--deferred
  desyium plan artifact <work-id> [--station <id>] --path <file> --claim "<what a reader finds there>"
  desyium plan items <work-id> [--station <id>] --items "<item>; <item>; <item>"
  desyium plan item <work-id> [--station <id>] --item <item-id> --evidence "..."
  desyium plan ready [<work-id>]   every runnable station, leg and question dispatch in the project, to work at once
  desyium plan miss <work-id> --station <check that found it> --missed-by <plan station> --finding "..."
  desyium plan rejected <work-id> [--station <id>] --verdict "<what the user said was wrong>"
  desyium plan provisional <work-id> [--station <id>] --direction "<what the stations after it build on>" --because "..." --decided-by <who>   (a user gate does not stop the build; still owed to the user)
  desyium plan position <work-id>
  desyium plan audit                 every closed station, held against the artifact it claimed to build
  desyium plan complete <work-id> [--station <id>] --evidence "..." [--check]
    --check lists every unmet closing rule at once and records nothing
    --answer-satisfies "what was asked, and how this answers it"
    --answer-shortfall "what is still missing or weaker than it should be"
    --answer-fails-against "which cases this fails against, by input or state"
    --answer-next-worth "the most valuable next thing, and why not now"
    --applied-invariant "..." --rejection-check "..."   (from desyium principles resolve, repeatable)
    --improvement <IMP-/DYI- id>   (repeatable; filed with desyium improve propose)
    --existing-owner <owner id> | --no-existing-owner "<searched for, why none fits>"   (stations that choose how a need is met; see desyium find)
    --evidence-override "<quotes the failure>" --waive-issue <open DYS-/ISS- id>   (a waived failure must be an open issue)
    --defer-blocker <station>=<later leg plan id>   (a blocker is deferred to a campaign leg that runs it, never waived)
    --improvement-scan "..."   (on the goal verdict when nothing was filed: what was compared, and why none helped)
    --condition-result "<condition id>: <what the run observed>"   (repeatable; a cited check or judgement condition needs one)
    [--selection <id>] [--reopen "what changed"] [--gate-confirmed --gate-verdict "what the user said"] [--declined "why nothing is produced here"] [--goal-met|--goal-unmet --goal-verdict "..."]
  desyium select open <id> --decision "..." --criterion "<what decides it>; <and this>" [--station <id>]
  desyium select candidate <id> --id <candidate> --what-it-is "..." --strongest-case "<argued at its best>" [--set-aside "<what lost it>"] [--taught "<what it changed>"] [--evidence "...; ..."]
  desyium select round <id> --asked "<what was reconsidered>" --searched "<where you looked>" --found "<what turned up>" [--beat-incumbent]
  desyium select choose <id> --candidate <candidate> --verdict "<why this wins against the criteria>"
  desyium select show|list [id]
  desyium principles intake <id> --station <id> --artifact <id> --section "..." --invariant "..." --rejection "..." --prompt "..."
  desyium principles promote <id> --station <id> --artifact <id> --section "..." --invariant "..." --rejection "..." --prompt "..." [--scope user|project] [--force]
  desyium principles for <page|block|drawing|unit|form|trace|doctype|calculation|theme> [--when website,system,opening,layered,moving,figures,collection] [--json]   the rules a thing is built to
  desyium principles resolve --station <id> [--artifact <id>]
  desyium context build|show|check [id] [--station <id>] [--page <id>] [--intent <id>]
  desyium workflow [--json]
  desyium review create|show|check
  desyium review technical --status pass|fail --evidence "..."
  desyium review assess <check> --status pass|fail --score 1-5 --evidence "..." [--criterion 1-5] [--finding "..."]
  desyium review verdict accepted|rejected --reviewed-by "..." [--feedback "..."]
  desyium learn record --station <id> --command "..." --artifact <path> --result pass|fail|recovered --decision "..." --rejected-alternative "..." --observed-result "..." --lesson "..." [--corrective-lesson "..."]
  desyium learn show|check
  desyium audit [--json]
  desyium audit analytics [--expect <measurement-id>] [--build-dir dist]   the analytics tag loads once per built page
  desyium design [--json] [--board] [--board-remove]
  desyium make component|primitive|recipe|block|theme <id> [--project]
  desyium check

Explicit commands:
  desyium create <project> [--preset minimal|website|app] [--no-install] [--package-spec <version|tarball|directory>]
  desyium init [--cwd path] [--profile auto|vue|doppio] [--frontend path] [--preset id] [--apply]
  desyium migrate [--cwd path] [--frontend path]
  desyium list components|component-jobs|primitives|recipes|blocks|block-types|themes [query]
  desyium info component|component-job|primitive|recipe|block|block-type|theme <id>
  desyium preset list
  desyium preset info <id>
  desyium preset apply <id> [--install]
  desyium add component|primitive|block <id...> [--install]
  desyium remove component|primitive|block <id...>
  desyium sync [--install] [--force-canonical]
  desyium doctor [--json]
  desyium page-map check [--json]          page rules over the published product map: one home per data object, entry and use on each home page, exits to the home of what a page shows from elsewhere
  desyium page-map show <node>             one page node's checklist, blocks and related homes
  desyium page-map layout <node> [--target <path> --write]   generate the page layout from the node's ordered blocks through the layout scaffold
  desyium features [--json]                 list scale, document CRUD, generated forms and component use, measured from source
  desyium features baseline [--write --because "..."]   record the debt held when the rule arrived; anything new fails desyium check

Extend and release:
  desyium create component <id> --job "..." [--provider project]
  desyium create primitive <id> --purpose "..." [--renderer css]
  desyium create recipe <id> --purpose "..." [--scope user|project]
  desyium create block <id> --job "..." [--scope user|project]
  desyium create theme <id> --purpose "..." [--scope user|project]
  desyium registry path [--scope user|project|builtin]
  desyium registry init
  desyium registry export <directory>
  desyium registry import <directory> [--force]
  desyium registry promote primitive|recipe <id> --runtime --responsive --fresh-consumer [--scope user|project]
  desyium registry promote theme <id> --references "..." --brand-meaning "..." --cross-project "..." --responsive "..." --fresh-consumer "..." [--scope user|project]
  desyium registry demote theme <id> --reason "..." [--scope user|project]
  desyium registry check
  desyium release check
  desyium release plugins [--to <folder>] [--repo owner/name]  Pack this Dysium as one plugin for Claude and ChatGPT, with a web edition of each; publishes nothing
  desyium version

Rules:
  - Import UI from the generated System* public route, never providers in pages.
  - Define visual recipes in code and render them through VisualSurface.
  - Canonical CSS is copied verbatim; migrate it only with --force-canonical.
  - Failed lookup means discover or extend the registry, never reconstruct.`)

const applySimpleAliases = () => {
  if (command === "new") {
    command = "create"
    if (rest[0] && presets.some((preset) => preset.id === rest[0]) && !options.preset) options.preset = rest.shift()
  } else if (command === "setup") {
    command = "init"
    options.apply ??= true
    if (subject && presets.some((preset) => preset.id === subject) && !options.preset) {
      options.preset = subject
      subject = undefined
    }
    if (options.preset && options.preset !== "minimal" && !options["no-install"]) options.install = true
  } else if (command === "use") {
    command = "preset"
    rest = [subject]
    subject = "apply"
    if (!options["no-install"]) options.install = true
  } else if (command === "make") {
    command = "create"
    options.scope ??= options.project ? "project" : "user"
  } else if (command === "check") {
    command = "doctor"
  }
}

applySimpleAliases()

const prepareConsumerProject = async ({ requireConfig = true } = {}) => {
  const detected = await detectProject(requestedRoot, { profile: projectProfile, frontend: options.frontend })
  projectRoot = detected.projectRoot
  projectProfile = detected.profile
  if (requireConfig) await loadConfig(projectRoot)
  return detected
}

const rows = (records, kind) => records.map((record) => kind === "components" ? ({
  id: record.id, scope: record.scope, provider: record.provider, category: record.category, job: record.job,
}) : kind === "primitives" ? ({
  id: record.id, scope: record.scope, status: record.status, renderer: record.renderer, topology: record.topology, category: record.category, purpose: record.purpose,
}) : kind === "themes" ? ({ id: record.id, scope: record.scope, status: record.status, category: record.category, purpose: record.purpose })
  : kind === "recipes" ? ({ id: record.id, scope: record.scope, status: record.status, category: record.category, layers: record.recipe?.layers?.length ?? 0, purpose: record.purpose })
  : kind === "layouts" ? ({ id: record.id, scope: record.scope, status: record.status, category: record.category, strategy: record.composition?.strategy, columns: record.composition?.columns?.join("/"), purpose: record.purpose })
  : kind === "form-layouts" ? ({ id: record.id, scope: record.scope, status: record.status, category: record.category, fields: record.fieldOrder?.length ?? 0, actions: record.actions?.length ?? 0, purpose: record.purpose })
  : kind === "page-sets" ? ({ id: record.id, scope: record.scope, status: record.status, productType: record.productType, pages: record.pages?.length ?? 0, required: record.pages?.filter((page) => page.required).length ?? 0, purpose: record.purpose })
  : kind === "connections" ? ({ id: record.id, scope: record.scope, status: record.status, category: record.category, treatment: record.treatment, boundary: record.boundary, purpose: record.purpose })
  : kind === "component-jobs" ? ({ id: record.id, owner: record.owner, category: record.category, job: record.job })
  : kind === "block-types" ? ({ id: record.id, category: record.category, job: record.job, action: record.primaryAction })
  : ({ id: record.id, scope: record.scope, category: record.category, job: record.job }))

const cataloguesByKind = async () => ({
  component: (await loadComponents(projectRoot)).components,
  primitive: (await loadPrimitives(projectRoot)).primitives,
  recipe: (await loadRecipes(projectRoot)).recipes,
  layout: (await loadLayouts(projectRoot)).layouts,
  "form-layout": (await loadFormLayouts(projectRoot)).layouts,
  "page-set": (await loadPageSets(projectRoot)).pageSets,
  connection: (await loadConnections(projectRoot)).profiles,
  block: (await loadBlocks(projectRoot)).blocks,
  theme: (await loadThemes(projectRoot)).themes,
})

const inferKinds = async (ids) => {
  const catalogues = await cataloguesByKind()
  return ids.map((id) => {
    const matches = Object.entries(catalogues).filter(([, records]) => resolveRecord(records, id))
    if (!matches.length) throw new Error(`Unknown registry ID: ${id}. Run desyium find ${id}`)
    if (matches.length > 1) throw new Error(`Ambiguous registry ID: ${id}. Use desyium add ${matches.map(([kind]) => `${kind} ${id}`).join(" or ")}`)
    return { id, kind: matches[0][0] }
  })
}

const inspectLauncherTarget = async (runningRoot) => {
  const { realpath } = await import("node:fs/promises")
  const { spawn } = await import("node:child_process")
  const which = await new Promise((done) => {
    const child = spawn("sh", ["-lc", "command -v desyium"], { stdio: ["ignore", "pipe", "ignore"] })
    let out = ""; child.stdout.on("data", (chunk) => { out += chunk }); child.on("error", () => done(null)); child.on("close", (code) => done(code === 0 ? out.trim() : null))
  })
  if (!which) return { name: "launcher target", valid: true, detail: "no desyium launcher on PATH; this binary was invoked by path" }
  const launcherRoot = resolve(await realpath(which).catch(() => which), "..", "..")
  const running = await realpath(runningRoot).catch(() => runningRoot)
  const same = launcherRoot === running
  return { name: "launcher target", valid: same, reported: !same,
    detail: same ? `desyium on PATH runs this tree (${running})` : `desyium on PATH runs ${launcherRoot}, this doctor ran from ${running}. A project invoking the launcher gets the other tree; repoint the @keenium86x/desyium link or run this tree by path.` }
}

const inspectUnlandedBranches = async (repoRoot, { maxAgeDays = 2 } = {}) => {
  const { spawn } = await import("node:child_process")
  const git = (args) => new Promise((done) => {
    const child = spawn("git", args, { cwd: repoRoot, stdio: ["ignore", "pipe", "ignore"] })
    let out = ""; child.stdout.on("data", (chunk) => { out += chunk }); child.on("error", () => done(null)); child.on("close", (code) => done(code === 0 ? out : null))
  })
  const head = (await git(["rev-parse", "HEAD"]))?.trim()
  if (!head) return { name: "unlanded branches", valid: true, detail: "running binary is not inside a git repository" }
  const refs = (await git(["for-each-ref", "--format=%(committerdate:unix) %(refname:short)", "refs/heads"]))?.trim().split("\n").filter(Boolean) ?? []
  const merged = new Set((await git(["branch", "--merged", "HEAD", "--format=%(refname:short)"]))?.trim().split("\n").filter(Boolean) ?? [])
  const now = Math.floor(Date.now() / 1000)
  const stale = refs.map((line) => { const [ts, name] = line.split(" "); return { name, ageDays: Math.floor((now - Number(ts)) / 86400) } })
    .filter((ref) => !merged.has(ref.name) && !ref.name.startsWith("preserved/") && ref.ageDays >= maxAgeDays)
    .sort((left, right) => right.ageDays - left.ageDays)
  return { name: "unlanded branches", valid: stale.length === 0,
    detail: stale.length ? `${stale.length} branch(es) the running binary does not contain, older than ${maxAgeDays} days: ${stale.map((ref) => `${ref.name} (${ref.ageDays}d)`).join(", ")}. A fix on a branch is not enforced; merge it, or delete it with the reason in the commit.` : `every branch is in HEAD ${head.slice(0, 7)} or younger than ${maxAgeDays} days` }
}

// A component the catalogue retired is still selected by projects that chose
// it when it existed. Two live projects select operational-button and
// operational-progress; both were deleted on 2026-10-07 with their jobs handed
// to button and progress, and every command then failed on "Unknown component"
// before doing anything. A retirement names its successor in componentHistory,
// and a selection of the retired id resolves to that successor and says so.
const retiredComponent = (catalogue, id) => (catalogue.componentHistory ?? []).find((entry) => entry.id === id) ?? null
const resolveSelected = (catalogue, ids, kind, history = null) => ids.map((id) => {
  const record = resolveRecord(catalogue, id)
  if (record) return record
  const retired = history ? retiredComponent(history, id) : null
  const successor = retired?.successor ? resolveRecord(catalogue, retired.successor) : null
  if (successor) { console.warn(`${kind} ${id} was retired ${retired.removed}; resolving to ${retired.successor}. Run desyium remove ${id} && desyium add ${retired.successor} to record the change.`); return successor }
  throw new Error(`Unknown ${kind}: ${id}. Run desyium list ${kind}s ${id}`)
})

const assertUsableTheme = (theme) => {
  if (theme && !["approved", "reference"].includes(theme.status)) {
    throw new Error(`Theme ${theme.id} is ${theme.status}; only approved or reference themes can be applied.`)
  }
  return theme
}

const assertUsablePrimitives = (primitives) => {
  const unavailable = primitives.filter((primitive) => primitive.status && primitive.status !== "ready")
  if (unavailable.length) throw new Error(`Only ready primitives can be selected: ${unavailable.map((item) => `${item.id} (${item.status})`).join(", ")}`)
  return primitives
}

const synchronize = async (config, { install = false } = {}) => {
  const componentCatalogue = await loadComponents(projectRoot)
  const primitiveCatalogue = await loadPrimitives(projectRoot)
  const blockCatalogue = await loadBlocks(projectRoot)
  const themeCatalogue = await loadThemes(projectRoot)
  const recipeCatalogue = await loadRecipes(projectRoot)
  const experienceCatalogue = await loadExperiences()
  const featureCatalogue = await loadFeatures()
  const architectureCatalogue = await loadArchitectures()
  // A retired id resolves to its successor, which may be selected as well: once
  // each, or the generated route exports the same name twice and nothing builds.
  const components = [...new Map(resolveSelected(componentCatalogue.components, withRequiredComponents(componentCatalogue.components, config.components ?? []), "component", componentCatalogue).map((row) => [row.id, row])).values()]
  const primitives = assertUsablePrimitives(resolveSelected(primitiveCatalogue.primitives, config.primitives ?? [], "primitive"))
  const blocks = resolveSelected(blockCatalogue.blocks, config.blocks ?? [], "block")
  const theme = config.theme ? assertUsableTheme(resolveSelected(themeCatalogue.themes, [config.theme], "theme")[0]) : null
  const brand = await loadProjectBrand(projectRoot, { optional: true })
  const principles = resolvePrincipleContext(
    { station: "component-primitive-selection", artifact: "component" },
    await loadPrinciples(projectRoot),
  )
  if (install) await installComponents(projectRoot, components, config.packageManager)
  const result = await syncProject({
    projectRoot,
    config,
    components,
    primitives,
    blocks,
    theme, brand, principles,
    catalogue: { components: componentCatalogue, primitives: primitiveCatalogue, recipes: recipeCatalogue, blocks: blockCatalogue, themes: themeCatalogue, experiences: experienceCatalogue, features: featureCatalogue, architectures: architectureCatalogue },
    forceCanonical: Boolean(options["force-canonical"]),
  })
  const { adoptNewRules } = await import("../lib/feature-use.mjs")
  if (adoptNewRules(projectRoot)) console.error("Recorded the raw controls this project already had (.desyium/feature-use-baseline.json). Anything added after this fails the component use check.")
  return { ...result, components, primitives, blocks, theme }
}

const initialize = async () => {
  const detected = await prepareConsumerProject({ requireConfig: false })
  const found = await findConfig(projectRoot)
  if (found) {
    if (found.legacy) throw new Error("Found provisional design-system.config.json. Run desyium migrate.")
    if (!options.force) throw new Error(`${configName} already exists. Run sync or pass --force to reset selection.`)
  }
  const packageManager = await detectPackageManager(projectRoot, options["package-manager"])
  const preset = resolvePreset(options.preset ?? "minimal")
  let config = applyPreset(createConfig({ packageManager, preset: preset.id, profile: detected.profile }), preset)
  config.architecture = { id: detected.profile === "doppio" ? "doppio-vue" : "vue-vite", status: "ready" }
  if (options.source) config.paths.source = options.source
  if (options.system) config.paths.system = options.system
  if (options.styles) config.paths.styles = options.styles
  await saveConfig(projectRoot, config)
  const result = await synchronize(config, { install: Boolean(options.install) })
  const instructions = await integrationInstructions(projectRoot, config, detected.profile)
  console.log(`Initialized Desyium in ${projectRoot} (${detected.profile} profile, ${preset.id} preset).`)
  // The bootstrap tells a session that a SessionStart hook will name it the
  // orchestrator and that native edits need a bound packet. Measured on
  // 2026-10-12: no project and no global settings file carried those hooks,
  // so the rule had no carrier and a cold session never heard it. A project
  // that is Desyium-initialised installs them here, additively, into its own
  // .claude/settings.local.json; --no-hooks records the decision to skip.
  const skipHooks = options["no-hooks"] === true || options.hooks === false
  if (!skipHooks && process.platform !== "win32") {
    const installed = installQuestionHooks(projectRoot)
    console.log(`Installed the question-workflow hooks into ${relative(projectRoot, installed.settingsPath)}; restart Claude in this project to load them.`)
  } else if (skipHooks) console.log("Skipped question-workflow hooks (--no-hooks); the orchestrator rule has no carrier in this project until desyium question hooks-install runs.")
  if (options.apply) {
    const applied = await applyStyleIntegration(projectRoot, config)
    console.log(`${applied.changed ? "Added" : "Found"} ${JSON.stringify(applied.specifier)} in ${applied.entry}.`)
  } else {
    console.log(`Add ${instructions.styleImport} to ${instructions.entry ?? "your Vue application entry"}. Pass --apply to let Desyium add this import.`)
  }
  console.log(`Public components and primitive APIs: ${instructions.publicImport}`)
  console.log(`Generated ${result.components.length} component record(s) and ${result.primitives.length} primitive record(s).`)
}

const createProject = async () => {
  const rawTarget = subject
  if (!rawTarget) throw new Error("create requires a project directory, component, or primitive.")
  if (["component", "primitive", "recipe", "block", "theme"].includes(rawTarget)) return createRegistryRecord(rawTarget)
  const target = resolve(requestedRoot, rawTarget)
  const packageManager = await detectPackageManager(requestedRoot, options["package-manager"])
  const preset = options.preset ?? "minimal"
  const created = await createVueProject({ target, name: options.name ?? basename(target), packageManager, preset, packageSpec: options["package-spec"] })
  projectRoot = created.projectRoot
  const result = await synchronize(created.config)
  if (!options["no-install"]) {
    try {
      await installProjectDependencies(projectRoot, packageManager)
    } catch (error) {
      console.warn(`Project files are complete, but dependency installation failed: ${error.message}`)
      console.warn(`Run ${packageManager} install in ${projectRoot}, then desyium doctor.`)
      process.exitCode = 1
      return
    }
    if (created.config.components.length) {
      await installComponents(projectRoot, result.components, packageManager)
      await synchronize(created.config)
    }
  } else if (created.config.components.length) {
    console.warn(`Skipped ${created.config.components.length} provider component installation(s); run desyium sync --install before using those exports.`)
  }
  console.log(`Created ${created.config.framework} project ${projectRoot} with the ${preset} preset.`)
  console.log(`Generated ${result.components.length} component record(s) and ${result.primitives.length} primitive record(s).`)
  if (options["no-install"]) {
    const installCommand = packageManager === "npm" ? "npm install" : `${packageManager} install`
    const syncCommand = packageManager === "npm" ? "npx desyium sync --install" : `${packageManager} desyium sync --install`
    console.log(`Next: cd ${rawTarget}; ${installCommand}; ${syncCommand}; ${packageManager === "npm" ? "npm run dev" : `${packageManager} dev`}`)
  } else {
    console.log(`Next: cd ${rawTarget}; ${packageManager === "npm" ? "npm run dev" : `${packageManager} dev`}; desyium doctor`)
  }
}

const list = async () => {
  const query = rest.join(" ")
  if (subject === "components") console.table(rows(findRecords((await loadComponents(projectRoot)).components, query), "components"))
  else if (subject === "primitives") console.table(rows(findRecords((await loadPrimitives(projectRoot)).primitives, query), "primitives"))
  else if (subject === "recipes") console.table(rows(findRecords((await loadRecipes(projectRoot)).recipes, query), "recipes"))
  else if (subject === "layouts") console.table(rows(findRecords((await loadLayouts(projectRoot)).layouts, query), "layouts"))
  else if (subject === "form-layouts") console.table(rows(findRecords((await loadFormLayouts(projectRoot)).layouts, query), "form-layouts"))
  else if (subject === "page-sets") console.table(rows(findRecords((await loadPageSets(projectRoot)).pageSets, query), "page-sets"))
  else if (subject === "connections") console.table(rows(findRecords((await loadConnections(projectRoot)).profiles, query), "connections"))
  else if (subject === "blocks") console.table(rows(findRecords((await loadBlocks(projectRoot)).blocks, query), "blocks"))
  else if (subject === "component-jobs") console.table(rows(findRecords((await loadComponents(projectRoot)).jobs ?? [], query), "component-jobs"))
  else if (subject === "block-types") console.table(rows(findRecords((await loadBlocks(projectRoot)).types ?? [], query), "block-types"))
  else if (subject === "themes") console.table(rows(findRecords((await loadThemes(projectRoot)).themes, query), "themes"))
  else throw new Error("list requires components, component-jobs, primitives, recipes, layouts, form-layouts, page-sets, connections, blocks, block-types, or themes.")
}

const layoutCommand = async () => {
  await prepareConsumerProject({ requireConfig: false })
  if (subject !== "scaffold") throw new Error("layout requires scaffold.")
  const id = rest[0]
  if (!id) throw new Error("layout scaffold requires a layout id.")
  if (typeof options.target !== "string") throw new Error("layout scaffold requires --target <path>.")
  const layoutCatalogue = await loadLayouts(projectRoot)
  const layout = resolveRecord(layoutCatalogue.layouts, id)
  if (!layout) throw new Error(`Unknown layout: ${id}. Run desyium list layouts ${id}`)
  if (layout.status !== "ready") throw new Error(`Layout ${id} is ${layout.status}; only ready layouts can be scaffolded.`)
  const scaffold = buildLayoutScaffold(layout)
  if (options.write) {
    const destination = await writeLayoutScaffold(resolve(projectRoot, options.target), scaffold, { force: Boolean(options.force) })
    if (options.json) console.log(JSON.stringify({ ...scaffold, destination, written: true }, null, 2))
    else console.log(`Wrote layout scaffold: ${destination}`)
    return
  }
  if (options.json) console.log(JSON.stringify({ ...scaffold, target: options.target, written: false }, null, 2))
  else console.log(scaffold.vue)
}

// desyium page-map: the page rules read from the published product map
// (lib/page-responsibility.mjs). Pages, what each is the home of, its entry,
// its use and what it shows from elsewhere are decided in the product map
// through the normal draft, review and publication; this only reads them.
const pageMapCommand = async () => {
  const projectRoot = resolve(requestedRoot)
  const pr = await import("../lib/page-responsibility.mjs")
  const loaded = pr.loadPublishedProductMap(projectRoot)
  if (!loaded) throw new Error("No published product map here or at the authority root named by .desyium/project-authority.json. Pages are planned in the product map: run desyium product entry to see the next action.")
  const { map } = loaded
  if (subject === "check" || !subject) {
    const report = pr.pageResponsibility(map)
    if (options.json) console.log(JSON.stringify({ mapId: loaded.mapId, revision: loaded.revision, ...report }, null, 2))
    else {
      console.log(`${loaded.mapId} revision ${loaded.revision}: ${report.pages.length} page node(s).`)
      for (const page of report.pages) console.log(`  ${page.id}: ${page.checklist.map((row) => `${row.ok ? "✓" : "✗"} ${row.label}`).join("  ")}`)
      for (const row of report.errors) console.log(`FAIL ${row.where}: ${row.what}`)
      for (const row of report.owed) console.log(`OWED ${row.where}: ${row.what}`)
      console.log(`${report.errors.length} rule(s) not met; ${report.owed.length} decision(s) owed in the product map.`)
    }
    if (report.errors.length) process.exitCode = 1
    return
  }
  const nodeId = rest[0]
  if (!nodeId) throw new Error(`desyium page-map ${subject} requires a page node id.`)
  if (subject === "show") { console.log(JSON.stringify(pr.pageResponsibility(map).pages.find((page) => page.id === nodeId) ?? null, null, 2)); return }
  if (subject === "layout") {
    const scaffold = buildLayoutScaffold(pr.pageLayout(map, nodeId))
    if (options.write) {
      if (typeof options.target !== "string") throw new Error("page-map layout --write requires --target <path>.")
      const destination = await writeLayoutScaffold(resolve(projectRoot, options.target), scaffold, { force: Boolean(options.force) })
      console.log(`Wrote the ${nodeId} layout, ${scaffold.areas.length} area(s) in map order: ${destination}`)
      return
    }
    console.log(options.json ? JSON.stringify(scaffold, null, 2) : scaffold.vue)
    return
  }
  throw new Error("desyium page-map requires check, show <node> or layout <node>.")
}

const find = async () => {
  const query = [subject, ...rest].filter(Boolean).join(" ")
  // What already owns this need in Dysium itself, before any design record: a
  // second viewer or record is built when this is not looked up first.
  const { findOwners } = await import("../lib/owners.mjs")
  const owners = findOwners(query)
  if (owners.length && query) {
    console.log("\nDysium owners (extend these; never build beside them)")
    const shown = options.all ? owners : owners.slice(0, 4)
    for (const owner of shown) {
      console.log(`  ${owner.id}: ${owner.concept}\n    owner: ${owner.owner}\n    commands: ${owner.commands.join(", ")}\n    never: ${owner.neverBuild}`)
    }
    if (owners.length > shown.length) console.log(`  and ${owners.length - shown.length} more: ${owners.slice(shown.length).map((owner) => owner.id).join(", ")} (--all shows them)`)
  }
  const catalogues = await cataloguesByKind()
  for (const [kind, records] of Object.entries(catalogues)) {
    const matches = findRecords(records, query)
    if (matches.length) {
      console.log(`\n${kind[0].toUpperCase()}${kind.slice(1)}s`)
      console.table(rows(matches, `${kind}s`))
    }
  }
  const componentJobs = findRecords((await loadComponents(projectRoot)).jobs ?? [], query)
  if (componentJobs.length) {
    console.log("\nComponent jobs (reference)")
    console.table(rows(componentJobs, "component-jobs"))
  }
  const blockTypes = findRecords((await loadBlocks(projectRoot)).types ?? [], query)
  if (blockTypes.length) {
    console.log("\nBlock types (reference)")
    console.table(rows(blockTypes, "block-types"))
  }
}

const info = async () => {
  const id = rest[0]
  if (!id) throw new Error("info requires an id.")
  const records = subject === "component" ? (await loadComponents(projectRoot)).components : subject === "component-job" ? (await loadComponents(projectRoot)).jobs : subject === "primitive" ? (await loadPrimitives(projectRoot)).primitives : subject === "recipe" ? (await loadRecipes(projectRoot)).recipes : subject === "layout" ? (await loadLayouts(projectRoot)).layouts : subject === "form-layout" ? (await loadFormLayouts(projectRoot)).layouts : subject === "page-set" ? (await loadPageSets(projectRoot)).pageSets : subject === "connection" ? (await loadConnections(projectRoot)).profiles : subject === "block" ? (await loadBlocks(projectRoot)).blocks : subject === "block-type" ? (await loadBlocks(projectRoot)).types : subject === "theme" ? (await loadThemes(projectRoot)).themes : null
  if (!records) throw new Error("info requires component, component-job, primitive, recipe, layout, form-layout, page-set, block, block-type, or theme.")
  const record = resolveRecord(records, id)
  if (!record) throw new Error(`Unknown ${subject}: ${id}`)
  console.log(JSON.stringify(record, null, 2))
}

const show = async () => {
  const id = subject
  if (!id) throw new Error("show requires a registry ID.")
  try {
    const [match] = await inferKinds([id])
    const records = (await cataloguesByKind())[match.kind]
    return console.log(JSON.stringify(resolveRecord(records, id), null, 2))
  } catch (error) {
    if (!error.message.startsWith("Unknown registry ID:")) throw error
    const reference = resolveRecord((await loadComponents(projectRoot)).jobs ?? [], id) ?? resolveRecord((await loadBlocks(projectRoot)).types ?? [], id)
    if (!reference) throw error
    return console.log(JSON.stringify(reference, null, 2))
  }
}

const presetCommand = async () => {
  if (subject === "list") return console.table(presets.map(({ id, name, job, components, primitives }) => ({ id, name, components: components.length, primitives: primitives.length, job })))
  const id = rest[0]
  if (subject === "info") return console.log(JSON.stringify(resolvePreset(id), null, 2))
  if (subject === "apply") {
    await prepareConsumerProject()
    const preset = resolvePreset(id)
    const config = applyPreset(await loadConfig(projectRoot), preset)
    await saveConfig(projectRoot, config)
    await synchronize(config, { install: Boolean(options.install) })
    console.log(`Applied ${preset.id}: ${preset.components.length} components, ${preset.primitives.length} primitives.`)
    return
  }
  throw new Error("preset requires list, info <id>, or apply <id>.")
}

const changeSelection = async (operation) => {
  await prepareConsumerProject()
  if (!["component", "primitive", "block", "theme"].includes(subject)) return changeInferredSelection(operation)
  const ids = splitIds(rest)
  if (!ids.length) throw new Error(`${command} ${subject} requires at least one id.`)
  if (subject === "theme") return changeTheme(operation, ids)
  const key = subject === "component" ? "components" : subject === "primitive" ? "primitives" : subject === "block" ? "blocks" : null
  if (!key) throw new Error(`${command} requires component, primitive, block, or theme.`)
  if (key === "blocks") return changeBlockSelection(operation, ids)
  const catalogue = key === "components" ? (await loadComponents(projectRoot)).components : (await loadPrimitives(projectRoot)).primitives
  if (operation === "add") {
    const selected = resolveSelected(catalogue, ids, subject)
    if (key === "primitives") assertUsablePrimitives(selected)
  }
  const current = await loadConfig(projectRoot)
  const config = operation === "add" ? addSelections(current, key, key === "components" ? withRequiredComponents(catalogue, ids) : ids) : removeSelections(current, key, ids)
  await saveConfig(projectRoot, config)
  const result = await synchronize(config, { install: operation === "add" && Boolean(options.install) })
  console.log(`${operation === "add" ? "Selected" : "Removed"} ${subject}: ${ids.join(", ")}`)
  if (operation === "add" && !options.install && key === "components") {
    const commands = describeInstall(resolveSelected(catalogue, ids, subject), config.packageManager)
    if (commands.length) console.log(`Provider install plan:\n${commands.map((value) => `  ${value}`).join("\n")}\nRun again with --install to execute it.`)
  }
  console.log(`Generated ${result.system}`)
}

const changeInferredSelection = async (operation) => {
  const ids = splitIds([subject, ...rest].filter(Boolean))
  if (!ids.length) throw new Error(`${command} requires at least one registry ID.`)
  const inferred = await inferKinds(ids)
  const recipes = inferred.filter((item) => item.kind === "recipe")
  if (recipes.length) throw new Error(`Recipes are emitted as code-owned surfaces. Run desyium recipe apply ${recipes[0].id} --surface <id> --target <selector>.`)
  if (operation === "add" && !options["no-install"]) options.install = true
  for (const kind of ["component", "primitive", "block", "theme"]) {
    const selected = inferred.filter((item) => item.kind === kind).map((item) => item.id)
    if (!selected.length) continue
    subject = kind
    rest = selected
    await changeSelection(operation)
  }
}

const recipeCommand = async () => {
  if (subject === "apply") await prepareConsumerProject()
  const recipesCatalogue = await loadRecipes(projectRoot)
  const primitivesCatalogue = await loadPrimitives(projectRoot)
  const errors = validateRecipes(recipesCatalogue, primitivesCatalogue)
  if (errors.length) throw new Error(errors.join("\n"))
  if (subject === "list" || !subject) {
    const query = rest.join(" ")
    return console.table(rows(findRecords(recipesCatalogue.recipes, query), "recipes"))
  }
  const recipeId = rest[0]
  if (!recipeId) throw new Error(`recipe ${subject} requires a recipe id.`)
  const entry = resolveRecord(recipesCatalogue.recipes, recipeId)
  if (!entry) throw new Error(`Unknown recipe: ${recipeId}`)
  if (subject === "show") return console.log(JSON.stringify(entry, null, 2))
  if (subject !== "apply") throw new Error("recipe requires list, show, or apply.")
  if (entry.status !== "ready") throw new Error(`Recipe ${entry.id} is ${entry.status}; only ready recipes can be applied.`)
  const surfaceId = typeof options.surface === "string" ? options.surface : null
  const target = typeof options.target === "string" ? options.target : null
  if (!surfaceId || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(surfaceId)) throw new Error("recipe apply requires --surface <kebab-case-id>.")
  if (!target) throw new Error("recipe apply requires --target <selector>.")
  const source = typeof options.source === "string" ? options.source : `src/surfaces/${surfaceId}.js`
  const sourcePath = resolveInside(projectRoot, source)
  const camelId = surfaceId.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase())
  const exportName = `${camelId.replace(/Surface$/, "")}Surface`
  const recipe = { id: surfaceId, on: target, ...entry.recipe }
  const content = `import { surface } from "@/desyium"\n\nexport const ${exportName} = surface(${JSON.stringify(recipe, null, 2)})\n`
  const config = await loadConfig(projectRoot)
  const primitiveIds = [...new Set([...(config.primitives ?? []), ...entry.requiredPrimitives])].sort()
  assertUsablePrimitives(resolveSelected(primitivesCatalogue.primitives, primitiveIds, "primitive"))
  if (!await writeOnce(sourcePath, content)) throw new Error(`Refusing to overwrite existing surface source: ${source}`)
  const surfaces = [...config.surfaces.filter((surface) => surface.id !== surfaceId), { id: surfaceId, source, target }].sort((a, b) => a.id.localeCompare(b.id))
  const next = { ...config, primitives: primitiveIds, surfaces }
  await saveConfig(projectRoot, next)
  await synchronize(next)
  console.log(`Applied recipe ${entry.id} as surface ${surfaceId}: ${source}`)
  console.log(`Selected primitive dependencies: ${entry.requiredPrimitives.join(", ")}`)
}

// A page from its plan, a website's or an app's: `page make` writes it, `page
// brief` hands over its meaning, the catalogue's options, the brand, the rules
// it is held to and what is left to finish. One plan, one record of a page.
// Every command finds the plan the same way. `page-map` and the doctor walked
// the project's roots, `page make` and `form make --plan` wanted a registered
// locator, so a live project's published plan was there for two and missing for two.
const publishedPlan = async (root) => {
  const found = options.authority ? null : (await import("../lib/page-responsibility.mjs")).loadPublishedProductMap(root)
  if (found) return { map: found.map, revision: found.revision }
  const { readProductMap } = await import("../lib/product-map-store.mjs"), { commandAuthority } = await import("../lib/product-map-cli.mjs"), { map } = readProductMap(commandAuthority(root, options))
  return { map, revision: map?.revision ?? null }
}
const pagePlan = async () => {
  const { map, revision } = await publishedPlan(projectRoot), system = map?.system
  if (!system) return null
  const config = await loadConfig(projectRoot), brandRecord = await loadProjectBrand(projectRoot, { optional: true }), { brandForBuild } = await import("../lib/brand.mjs")
  const theme = config.theme ? resolveRecord((await loadThemes(projectRoot)).themes, config.theme) : null, brand = brandForBuild({ brand: brandRecord, theme, system })
  const projectId = existsSync(resolve(projectRoot, ".desyium/project-authority.json")) ? JSON.parse(await readFile(resolve(projectRoot, ".desyium/project-authority.json"), "utf8")).projectId : ""
  const site = typeof options.site === "string" ? options.site : (await import("../lib/site-build.mjs")).siteNameOf(projectRoot, config) ?? brand.name ?? `${projectId}`.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ")
  const { appPageIds, isAppPage } = await import("../lib/app-page-build.mjs"), website = system.website ?? null, web = (website?.pages ?? []).map((page) => page.id), app = system.pages?.length ? appPageIds(map) : []
  return { map, revision, website, site, brand, ids: [...web, ...app], isWeb: (id) => web.includes(id), has: (id) => web.includes(id) || (app.length > 0 && isAppPage(map, id)) }
}
const plannedPageCommand = async (plan, { action = subject, only: asked = rest[0] } = {}) => {
  const { buildSitePage, checkSitePage, sitePageBrief, writeSitePage } = await import("../lib/site-build.mjs"), { appPageBrief, buildAppPage } = await import("../lib/app-page-build.mjs")
  const ids = asked ? [asked] : plan.ids, principles = await loadPrinciples(projectRoot), only = typeof options.block === "string" ? options.block : null
  if (["brief", "show"].includes(action)) { if (!asked) throw new Error(`page ${action} requires a page id.`); return console.log(JSON.stringify(plan.isWeb(asked) ? sitePageBrief(plan.website, asked, { site: plan.site, only, brand: plan.brand, principles }) : appPageBrief(plan.map, asked, { only, brand: plan.brand, principles }), null, 2)) }
  let config = await loadConfig(projectRoot)
  const built = ids.map((pageId) => plan.isWeb(pageId) ? buildSitePage({ projectRoot, config, website: plan.website, pageId, site: plan.site, brand: plan.brand, principles }) : buildAppPage({ projectRoot, config, map: plan.map, pageId, principles }))
  if (action === "make") {
    const gather = (key) => [...new Set(built.flatMap((row) => row[key]))], packages = [...new Set(built.flatMap((row) => row.experiences.flatMap((entry) => entry.dependencies ?? [])))]
    config = addSelections(addSelections(addSelections(config, "blocks", gather("blocks")), "components", gather("components")), "primitives", gather("primitives"))
    for (const experience of new Map(built.flatMap((row) => row.experiences).map((entry) => [entry.id, entry])).values()) if (!existsSync(resolve(projectRoot, `src/experiences/${experience.id}.js`))) config = (await applyExperience({ projectRoot, config, experience, source: null, target: "[data-site-block]" })).config
    if (packages.length && !options["no-install"]) { const has = JSON.parse(await readFile(resolve(projectRoot, "package.json"), "utf8")); const needed = packages.filter((name) => !has.dependencies?.[name] && !has.devDependencies?.[name]); if (needed.length) await installPackages(projectRoot, needed, config.packageManager) }
    await saveConfig(projectRoot, config); await synchronize(config, { install: !options["no-install"] })
    for (const row of built) row.started = await writeSitePage(row)
    if (options["no-install"] && !options.json) console.log("Nothing was installed. The page will not build until its components are: desyium sync --install")
  }
  const report = built.map((row) => ({ id: row.page.id, path: row.page.path, files: row.files.map(([path]) => relative(projectRoot, path)), ...(row.layout ? { layout: { template: row.layout.template, why: row.layout.why } } : {}),
    blocks: row.page.blocks.map((block) => ({ id: block.id, ...(block.decisions ? { decisions: block.decisions } : { shownAs: block.shownAs, components: block.components.map((entry) => entry.id) }) })), joins: row.page.joins.map(({ id, from, to, connection, because, decided }) => ({ id, from, to, connection, because, decided })), started: row.started ?? [], rules: row.rules, ...checkSitePage(projectRoot, row) }))
  if (report.some((row) => row.errors.length) && action === "check") process.exitCode = 1
  let recorded = ""
  if (action === "make") {
    const { recordMade } = await import("../lib/product-map-cli.mjs"), made = report.flatMap((row) => { const web = !row.layout, at = web ? "website." : "", left = new Map(row.undrawn.map((entry) => [entry.block, entry])), still = (id) => left.has(id) ? { remaining: `${web ? "to draw" : "to finish"}: ${left.get(id).file}` } : {}
      return [{ element: web ? `website.pages.${row.id}` : row.id, files: row.files, ...(row.undrawn.length ? { remaining: `${row.undrawn.length} ${web ? "to draw" : "to finish"}` } : {}) },
        ...row.blocks.map((block) => { const own = built.find((entry) => entry.page.id === row.id).drawn.find((entry) => entry.id === block.id); return { element: `${at}${web ? "blocks" : "units"}.${block.id}`, files: [...(web || !own ? row.files : []), ...(own ? [relative(projectRoot, own.path)] : [])], ...still(block.id) } }),
        ...(web ? row.joins.map((join) => ({ element: `website.joins.${join.id}`, files: row.files })) : [])] })
    // A unit or a block on two pages is one element with the files of both.
    const merged = [...made.reduce((all, row) => all.set(row.element, { ...all.get(row.element), ...row, files: [...new Set([...(all.get(row.element)?.files ?? []), ...row.files])] }), new Map()).values()]
    // The plan records what was written even where nobody asks it to. A project
    // whose record cannot be written still has its page.
    try { await recordMade(projectRoot, merged) } catch (error) { recorded = `Not recorded on the plan: ${error.message.split("\n")[0]} Record it with: desyium product blueprint realize --element <path> --files <file,...>` }
  }
  if (options.json) return console.log(JSON.stringify(report, null, 2))
  for (const row of report) {
    console.log(`${row.errors.length ? "FAIL" : "ok  "} ${row.id} ${row.path}: ${row.layout ? `${row.layout.template ?? "its units in order"}, ${row.blocks.length} units, ${row.undrawn.length} to finish` : `${row.blocks.length} blocks, ${row.joins.length} joins, ${row.undrawn.length} to draw`}`)
    for (const error of row.errors) console.log(`       ${error}`)
    if (asked) {
      if (row.layout) console.log(`  Layout: ${row.layout.why}`)
      for (const block of row.blocks) console.log(`  ${block.id}: ${block.decisions ? block.decisions.map((entry) => `${entry.about} ${entry.decided}`).join(", ") : `${block.shownAs ?? "how it is shown is not chosen"}${block.components.length ? `, with ${block.components.join(", ")}` : ""}`}`)
      for (const join of row.joins) console.log(`  ${join.from} > ${join.to}: ${join.connection}${join.decided ? "" : " (chosen here)"}, ${join.because}`)
    }
    for (const entry of row.undrawn) console.log(`  ${row.layout ? "To finish" : "To draw"}: ${entry.file}, ${entry.seen}`)
  }
  if (recorded) console.log(recorded)
  if (action === "make") showRules(report.find((row) => !row.layout)?.rules, report.find((row) => row.layout)?.rules)
}
// The rules go out with the thing made, so the next edit is made knowing them.
const showRules = (...sets) => { for (const set of sets.filter(Boolean)) console.log(`\nHeld to (${set.kind}):\n${rulesAsText(set)}`) }

// Pages planned before the website plan come into it: a plan to fill, with
// everything the older records decided and nothing they did not.
const importPages = async () => {
  const { loadStoredPages } = await import("../lib/page.mjs"), { websiteFromPageRecords } = await import("../lib/site-build.mjs"), stored = await loadStoredPages(projectRoot)
  if (!stored.length) throw new Error("No page was planned with desyium page plan here, so there is nothing to bring in. Start the plan with desyium product blueprint method --website.")
  const website = websiteFromPageRecords(stored.map((row) => row.blueprint)), path = typeof options.out === "string" ? options.out : ".desyium/website-from-pages.json"
  await writeJson(resolve(projectRoot, path), { reason: "Bring the pages planned before the website plan into it", kind: "website", website })
  if (options.json) return console.log(JSON.stringify({ path, pages: website.pages.length, blocks: website.blocks.length, joins: website.joins.length }, null, 2))
  console.log(`${website.pages.length} page(s), ${website.blocks.length} blocks and ${website.joins.length} joins, as a website plan: ${path}\nAdd the message, the claims and each block's own words, then: desyium product blueprint fill --plan ${path} --request "<their words>"`)
}

const pageCommand = async () => {
  if (subject === "import") { await prepareConsumerProject(); return importPages() }
  if (!["make", "brief", "check", "show", "plan", "scaffold"].includes(subject)) throw new Error("page requires make, brief, check, show, import, plan or scaffold.")
  let unread = null
  const plan = await pagePlan().catch((error) => { unread = error; return null })
  if (plan?.ids.length && (rest[0] ? plan.has(rest[0]) : ["make", "check"].includes(subject))) {
    if (subject === "plan") throw new Error(`The plan already holds page ${rest[0]}, and a page has one record. Change it there (desyium product blueprint fill), then run desyium page make ${rest[0]}.`)
    if (subject === "scaffold") { subject = "make"; console.error(`${rest[0]} is in the plan, so it is made from the plan.`) }
    await prepareConsumerProject()
    return plannedPageCommand(plan)
  }
  if (["make", "brief"].includes(subject)) throw new Error(plan ? `The plan has no page "${rest[0] ?? ""}". It has: ${plan.ids.join(", ") || "none"}.` : unread ? `The plan could not be read: ${unread.message}` : "This project has no plan of its pages. Fill one first: desyium product blueprint method --website for a website, desyium product blueprint method for an app. Pages planned with desyium page plan come into it with desyium page import.")
  await prepareConsumerProject()
  const id = rest[0]
  if (!id) throw new Error(`page ${subject ?? ""} requires a page id.`)
  const blockCatalogue = await loadBlocks(projectRoot)
  const componentCatalogue = await loadComponents(projectRoot)
  if (subject === "show") return console.log(JSON.stringify(await loadPageBlueprint(projectRoot, id), null, 2))
  if (subject === "check") {
    const primitiveCatalogue = await loadPrimitives(projectRoot)
    const recipeCatalogue = await loadRecipes(projectRoot)
    const errors = validatePageBlueprint(await loadPageBlueprint(projectRoot, id), { blockTypes: blockCatalogue.types ?? [], componentJobs: componentCatalogue.jobs ?? [], components: componentCatalogue.components, primitives: primitiveCatalogue.primitives, recipes: recipeCatalogue.recipes })
    if (errors.length) throw new Error(errors.join("\n"))
    console.log(`Page blueprint valid: ${id}.`)
    return
  }
  const primitiveCatalogue = await loadPrimitives(projectRoot)
  const recipeCatalogue = await loadRecipes(projectRoot)
  const experienceCatalogue = await loadExperiences()
  const config = await loadConfig(projectRoot)
  const themeCatalogue = await loadThemes(projectRoot)
  const activeTheme = config.theme ? resolveRecord(themeCatalogue.themes, config.theme) : null
  const requestedBlockIds = splitIds(typeof options.blocks === "string" ? [options.blocks] : [])
  const scaffoldBlockPlan = subject === "scaffold" ? resolvePageScaffoldBlockPlan({ requestedIds: requestedBlockIds, blockTypes: blockCatalogue.types ?? [], executableBlocks: blockCatalogue.blocks }) : null
  const blockIds = scaffoldBlockPlan?.blockIds ?? requestedBlockIds
  const featurePlan = typeof options["feature-plan"] === "string" ? await loadFeaturePlan(projectRoot, options["feature-plan"]) : null
  // The project brand says what proof exists; a brand with no sourced numbers,
  // logos or customer results plans proof blocks against artifacts instead.
  const brandPath = resolve(projectRoot, ".desyium/brand.json")
  const evidencePolicy = (await exists(brandPath) ? (await readJson(brandPath))?.truth?.evidencePolicy : null) ?? "sourced"
  const blueprint = buildPageBlueprint({
    id,
    purpose: typeof options.purpose === "string" ? options.purpose : null,
    audience: typeof options.audience === "string" ? options.audience : null,
    primaryAction: typeof options["primary-action"] === "string" ? options["primary-action"] : null,
    experienceProfile: typeof options["experience-profile"] === "string" ? options["experience-profile"] : "standard",
    selectedRecipeId: typeof options.recipe === "string" ? options.recipe : null,
    featurePlan,
    blockIds,
    blockTypes: blockCatalogue.types ?? [],
    componentJobs: componentCatalogue.jobs ?? [],
    components: componentCatalogue.components,
    primitives: primitiveCatalogue.primitives,
    recipes: recipeCatalogue.recipes,
    experiences: experienceCatalogue.experiences,
    theme: activeTheme,
    evidencePolicy,
  })
  if (subject === "scaffold") {
    const errors = validatePageBlueprint(blueprint, { blockTypes: blockCatalogue.types ?? [], componentJobs: componentCatalogue.jobs ?? [], components: componentCatalogue.components, primitives: primitiveCatalogue.primitives, recipes: recipeCatalogue.recipes })
    if (errors.length) throw new Error(errors.join("\n"))
    const selectedExecutableBlocks = scaffoldBlockPlan?.executableRecords?.length ? scaffoldBlockPlan.executableRecords : []
    const blockRecords = selectedExecutableBlocks.length ? selectedExecutableBlocks : blueprint.blocks.map((block) => {
      const record = resolveRecord(blockCatalogue.blocks, block.type)
      if (!record) throw new Error(`Page scaffold requires executable block: ${block.type}. Run desyium info block ${block.type} or create a block record first.`)
      return record
    })
    const plan = buildPageScaffoldPlan({
      projectRoot,
      config,
      blueprint,
      blockRecords,
      target: typeof options.target === "string" ? options.target : null,
      route: typeof options.route === "string" ? options.route : null,
    })
    if (!options.write) {
      if (options.json) return console.log(JSON.stringify({ command: "page scaffold", written: false, pageId: plan.pageId, routePath: plan.routePath, source: plan.sourceRelativePath, blueprint: plan.blueprint, blocks: plan.executableBlocks, vue: plan.vue }, null, 2))
      console.log(plan.vue)
      return
    }
    await savePageBlueprint(projectRoot, plan.blueprint)
    const next = {
      ...config,
      blocks: [...new Set([...(config.blocks ?? []), ...blockRecords.map((block) => block.id)])].sort(),
      components: [...new Set([...(config.components ?? []), ...blueprint.selections.components, ...blockRecords.flatMap((block) => block.components ?? [])])].sort(),
      primitives: [...new Set([...(config.primitives ?? []), ...blueprint.selections.primitives, ...blockRecords.flatMap((block) => block.primitives ?? [])])].sort(),
      experiences: config.experiences ?? [],
    }
    await saveConfig(projectRoot, next)
    await synchronize(next, { install: Boolean(options.install) })
    await writePageScaffold(plan, { force: Boolean(options.force) })
    if (options.json) return console.log(JSON.stringify({ command: "page scaffold", written: true, pageId: plan.pageId, routePath: plan.routePath, source: plan.sourceRelativePath, blueprint: `.desyium/pages/${plan.pageId}.json`, blocks: plan.executableBlocks }, null, 2))
    console.log(`Scaffolded page ${id}: ${plan.sourceRelativePath}`)
    console.log(`Route: ${plan.routePath}`)
    console.log(`Blueprint: .desyium/pages/${id}.json`)
    return
  }
  await savePageBlueprint(projectRoot, blueprint)
  if (options.apply) {
    const next = {
      ...config,
      components: [...new Set([...(config.components ?? []), ...blueprint.selections.components])].sort(),
      primitives: [...new Set([...(config.primitives ?? []), ...blueprint.selections.primitives])].sort(),
      experiences: config.experiences ?? [],
    }
    await saveConfig(projectRoot, next)
    await synchronize(next, { install: Boolean(options.install) })
  }
  console.log(`This page stands outside a plan. Bring it in with the others: desyium page import`)
  console.log(`Planned page ${id}: ${blueprint.blocks.length} ordered block type(s), ${blueprint.componentJobs.length} component job(s), ${blueprint.gaps.length} registry gap(s).`)
  console.log(`Blueprint: .desyium/pages/${id}.json`)
  if (blueprint.gaps.length) console.log(`Resolve before implementation: ${blueprint.gaps.map((gap) => gap.id).join(", ")}`)
}

const intentCommand = async () => {
  await prepareConsumerProject()
  // A planned project's intent is its plan: shown from there, never saved beside it.
  const { contractFromPlan, publishedSystem } = await import("../lib/planned-system.mjs"), published = publishedSystem(projectRoot)
  if (published) {
    const contract = contractFromPlan(published, { id: rest[0] ?? (["show", "check", "plan", "modules", "blocks"].includes(subject) ? undefined : subject), projectRoot })
    if (subject === "check") return printValidation(`Intent from the plan, revision ${published.revision}`, validateIntentContract(contract))
    if (options.apply || ["modules", "blocks"].includes(subject)) return console.log(`Nothing was written. The plan (revision ${published.revision}) already holds this: ${published.map.system.units?.length ?? 0} functional units and ${published.map.system.doctypes?.length ?? 0} doctypes. Change it with desyium product blueprint fill; what is left to build: desyium product blueprint work.`)
    return console.log(JSON.stringify(options.summary ? summarizeIntentContract(contract) : contract, null, 2))
  }
  const id = rest[0] ?? subject
  if (subject === "show") {
    if (!id) throw new Error("intent show requires an id.")
    if (!await exists(intentPath(projectRoot, id))) throw new Error(`Intent contract is missing: ${id}. Run desyium intent plan ${id} --prompt "...".`)
    const contract = await loadIntentContract(projectRoot, id)
    console.log(JSON.stringify(options.summary ? summarizeIntentContract(contract) : contract, null, 2))
    return
  }
  if (subject === "check") {
    if (!id) throw new Error("intent check requires an id.")
    if (!await exists(intentPath(projectRoot, id))) throw new Error(`Intent contract is missing: ${id}. Run desyium intent plan ${id} --prompt "...".`)
    printValidation(`Intent contract ${id}`, validateIntentContract(await loadIntentContract(projectRoot, id)))
    return
  }
  if (subject === "modules") {
    if (!id) throw new Error("intent modules requires an id.")
    const contract = await loadIntentContract(projectRoot, id)
    console.log(JSON.stringify(await saveIntentModuleContracts(projectRoot, contract), null, 2))
    return
  }
  if (subject === "blocks") {
    if (!id) throw new Error("intent blocks requires an id.")
    const contract = await loadIntentContract(projectRoot, id)
    const blockTypesPath = recordPath("project", projectRoot, "blocks", `${contract.id}-block-types`)
    if (!await exists(blockTypesPath)) await writeJson(blockTypesPath, buildIntentBlockTypeRecord(contract))
    const created = []
    for (const block of intentBlockDrafts(contract)) {
      const record = recordPath("project", projectRoot, "blocks", block.id)
      if (await exists(record)) {
        created.push({ id: block.id, recordPath: record, sourcePath: null, status: "exists" })
        continue
      }
      const result = await scaffoldBlock(projectRoot, block.id, { scope: "project", job: block.job })
      created.push({ id: block.id, recordPath: result.recordPath, sourcePath: result.sourcePath, status: "created" })
    }
    console.log(JSON.stringify({ blockTypesPath, blocks: created }, null, 2))
    return
  }
  if (subject !== "plan") throw new Error("intent requires plan, show, or check.")
  const contract = buildIntentContract({
    id,
    prompt: options.prompt,
    name: options.name,
    kind: options.kind,
    surfaces: options.surfaces,
    features: options.features,
    docTypes: options.doctypes,
    mode: options.mode ?? "implementation",
    priority: options.priority ?? "backend-first",
  })
  const errors = validateIntentContract(contract)
  if (errors.length) throw new Error(errors.join("\n"))
  if (options.apply) {
    const savedPath = await saveIntentContract(projectRoot, contract)
    const modulePaths = await saveIntentModuleContracts(projectRoot, contract)
    const backend = await saveFrappeBackendBlueprint(projectRoot, contract)
    console.log(`Saved intent contract: ${savedPath}`)
    console.log(`Saved ${modulePaths.length} module contract(s): .desyium/modules/${contract.id}`)
    console.log(`Saved Frappe backend blueprint: ${backend.backendPath}`)
    console.log(`Saved Frappe backend test plan: ${backend.testPlanPath}`)
    if (options.blocks) console.log(`Run desyium intent blocks ${contract.id} to create project block drafts.`)
  }
  console.log(JSON.stringify(summarizeIntentContract(contract), null, 2))
}

// Generated source brings the components it places, so a command never leaves
// a project importing what it does not have.
const bringComponents = async (config, ids) => {
  const { components } = await loadComponents(projectRoot), needed = withRequiredComponents(components, ids)
  const absent = (id) => components.find((row) => row.id === id)?.bundledSource && !existsSync(resolve(projectRoot, "src/components/desyium", id))
  const missing = needed.filter((id) => !(config.components ?? []).includes(id) || absent(id))
  if (!missing.length) return
  const next = addSelections(config, "components", needed)
  await saveConfig(projectRoot, next)
  // Only the result goes to stdout when JSON is asked for.
  const log = console.log
  if (options.json) console.log = (...args) => console.error(...args)
  try { await synchronize(next, { install: !options["no-install"] }) } finally { console.log = log }
}

// A whole form from its fields: `form make` writes it, `form plan` only says
// what it would be and why, `form standard` prints the rules.
const makeFormCommand = async () => {
  if (subject === "standard") {
    if (options.json) return console.log(JSON.stringify(FORM_STANDARD, null, 2))
    console.log("What makes a form good, the same in every project:\n")
    for (const row of FORM_STANDARD.rules) console.log(`  ${row.rule}\n    ${row.because}`)
    return
  }
  const config = await loadConfig(projectRoot)
  const planned = options.plan ? await planDoctypes(projectRoot) : []
  // With --plan and no name: every doctype a person enters through a form.
  const wanted = rest[0] ? [formIdOf(rest[0])] : planned.filter((row) => row.main !== false && (row.fields ?? []).length && (readsPapers(row) || !(row.stations?.create?.answers ?? []).every((answer) => answer.response === "none" || /scan|import|automatic/.test(answer.response)))).map((row) => formIdOf(row.id))
  if (!wanted.length) throw new Error(options.plan ? "The plan holds no doctype with fields to enter." : "form make requires a form id, or --plan for every doctype in the plan.")
  const forms = wanted.map((id) => {
    const plan = options.plan ? planned.find((row) => formIdOf(row.id) === id || formIdOf(row.name) === id) : null
    if (options.plan && !plan) throw new Error(`The plan has no doctype called ${id}. It has: ${planned.map((row) => row.id).join(", ") || "none"}.`)
    const given = ["fields", "from", "doctype"].some((key) => typeof options[key] === "string") || plan
    return buildRecordForm({ projectRoot, config, id, reads: options.reads || (plan && readsPapers(plan)) || null, source: given ? fieldSource(projectRoot, { id, plan, ...Object.fromEntries(["fields", "from", "doctype"].map((key) => [key, typeof options[key] === "string" ? options[key] : null])) }) : null })
  })
  const write = subject === "make"
  const written = []
  let reader = null
  if (write) {
    for (const form of forms) if (form.resolved.issues.length) throw new Error(`${form.id} cannot be built yet:\n${form.resolved.issues.map((row) => `  ${row}`).join("\n")}`)
    const reading = forms.some((form) => form.schema.reading)
    await bringComponents(config, ["record-form", ...(reading ? ["document-reader"] : [])])
    for (const form of forms) written.push(await writeRecordForm({ projectRoot, form, force: Boolean(options.force) }))
    if (reading) reader = await writeDocumentReader({ projectRoot, config, appPath: typeof options["app-path"] === "string" ? options["app-path"] : null })
  }
  const rules = governing("form", await loadPrinciples(projectRoot))
  if (options.json) return console.log(JSON.stringify(forms.map((form, index) => ({ id: form.id, rules, source: form.source, schema: form.schema, container: form.resolved.container, columns: form.resolved.columns, sections: form.resolved.sections.map((row) => ({ title: row.title, folded: row.folded, fields: row.fields.map((field) => ({ name: field.name, control: field.control, span: field.span })) })), decisions: form.resolved.decisions, issues: form.resolved.issues, ...(written[index] ?? {}), ...(reader?.forms.includes(form.id) ? { reader } : {}) })), null, 2))
  forms.forEach((form, index) => {
    console.log(`${form.id}: ${form.resolved.fields.length} fields from ${form.source}`)
    for (const row of form.resolved.decisions.filter((row) => row.rule !== "choice")) console.log(`  ${row.about}: ${row.decided} (${row.because})`)
    for (const section of form.resolved.sections) console.log(`  ${section.title ?? "Fields"}${section.folded ? " [folded]" : ""}: ${section.fields.map((field) => `${field.label} ${field.control.replace("System", "")}${field.span === "full" ? " full" : ""}`).join(", ")}`)
    for (const issue of form.resolved.issues) console.log(`  To fix: ${issue}`)
    if (written[index]) console.log(`  Wrote ${written[index].schema} and ${written[index].vue}. Use it: <${form.id.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join("")}Form v-model:open="adding" @saved="reload" />`)
  })
  showRules(rules)
  if (!reader) return
  console.log(`\nDocuments are read into ${reader.forms.join(", ")}: wrote ${reader.vue}${reader.backend.length ? ` and ${reader.backend.length} file(s) in ${reader.app}/dysium` : ""}. Use it: <DocumentReader @saved="reload" />`)
  if (reader.package.state === "added") console.log(`  Added ${READER_PACKAGE} to ${relative(projectRoot, reader.package.path)}. Install it in the bench: bench setup requirements --python ${reader.app}`)
  else if (reader.package.state !== "held") console.log(`  Add ${READER_PACKAGE} to the app's dependencies by hand: ${relative(projectRoot, reader.package.path)} could not be changed.`)
  console.log('  Papers are sent to a model only where the site says so, in its config: "document_reading": {"approved": true}. Until then the same form is filled in by hand.')
}

// A record entered off a paper: the plan says so in how it is created.
const readsPapers = (doctype) => { const said = `${doctype.description ?? ""} ${(doctype.stations?.create?.answers ?? []).map((answer) => `${answer.response} ${answer.detail ?? ""}`).join(" ")}`
  return /\b(scan(?:ned)?|photo(?:graph)?(?:ed)? of|upload(?:ed)? (?:the |a |its )?(?:paper|document|receipt|invoice|pdf|slip|note|photo)|read (?:from|off) (?:the |a |its )?(?:paper|document|receipt|invoice|pdf|slip|photo)|ocr|document read)/i.test(said) }

// What a screen works out: the method chosen, brought into the app and shown.
const calculationCommand = async () => {
  const given = (key) => typeof options[key] === "string" ? options[key] : null
  const takes = (form) => [...Object.entries(form.columns).map(([table, rows]) => `    ${table}: ${rows.map((row) => row.name === "*" ? "any other measured columns" : `${row.name} (${row.kind}${row.optional ? ", optional" : ""})`).join(", ")}`),
    ...(form.settings.length ? [`    told: ${form.settings.map((row) => `${row.name}${row.kind === "choice" ? ` (${row.choices.join(", ")})` : ""}`).join(", ")}`] : [])].join("\n")
  if (subject === "standard") {
    console.log(`Whatever the system works out, rather than looks up, is done by an established method. ${Object.keys(calculationMethods()).length} run here.\n
  1. While planning: desyium calculation choose "<the need>". Read when each is used and avoided; choose none when none fits.
  2. On the unit, in the plan: "calculations": [{ "id": "weekly-demand", "need": "...", "method": "ets", "because": "why, and what it beat",
       "data": { "history": { "doctype": "sale", "fields": { "period": "sold on", "value": "quantity" } } }, "ask": ["ahead"] }]
     A field the method takes and no doctype stores is added to the doctype now. Where a unit only sounds like it, say so in "calculationsNone".
  3. While building: desyium calculation make --plan --unit <unit>. The app gets its own copy of the method, which must reproduce its published answers on that site before its first answer is shown.
  4. The screen shows the answer in words first, then figures, charts, tables and what it takes for granted, and says in words when there is too little to go on.

  For one record, filter by what the screen passes: "filters": { "item": "$item" } and <WeeklyDemandCalculation :given="{ item: row.name }" />. Settings kept on a record: "settings_from": { "doctype": "Item", "name": "$item", "fields": { "order_cost": "ordering_cost" } }.`)
    return
  }
  if (subject === "choose") {
    const need = rest.join(" ").trim()
    if (!need) throw new Error('Say what has to be worked out: desyium calculation choose "how many to order of each item".')
    const rows = chooseMethod(need, Number(options.limit) || 6)
    if (options.json) return console.log(JSON.stringify(rows, null, 2))
    console.log(`For "${need}", closest first. A shortlist to judge, not a verdict:\n`)
    for (const row of rows) { const form = calculationMethods()[row.key]
      console.log(`  ${row.key}${form ? "" : "  (known, but does not run yet)"}: ${row.name}\n    Use when: ${[row.use_when].flat().join("; ")}\n    Avoid when: ${[row.avoid_when].flat().join("; ")}${form ? `\n${takes(form)}` : ""}\n`) }
    return
  }
  if (subject === "form") { const form = formOf(rest[0])
    return console.log(options.json ? JSON.stringify(form, null, 2) : `${rest[0]}: ${form.name}\n  For example: ${form.example_need}\n${takes(form)}`) }
  if (subject === "sync") {
    const held = JSON.parse(readFileSync(CALCULATIONS_FILE, "utf8")), methods = readForms(), gained = Object.keys(methods).filter((key) => !held.methods[key]), lost = Object.keys(held.methods).filter((key) => !methods[key])
    await writeFile(CALCULATIONS_FILE, `${JSON.stringify({ ...held, methods }, null, 1)}\n`)
    return console.log(`${Object.keys(methods).length} methods run. New: ${gained.join(", ") || "none"}. Gone: ${lost.join(", ") || "none"}.`)
  }
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot), id = rest[0] ? formIdOf(rest[0]) : null
  if (subject === "check") {
    const rows = checkCalculations(projectRoot, config, id)
    for (const row of rows) console.log(`${row.errors.length ? "FAIL" : "ok  "} ${row.id}${row.errors.map((text) => `\n       ${text}`).join("")}`)
    if (!rows.length) console.log('No calculations are made here yet. Run desyium calculation choose "<the need>".')
    if (rows.some((row) => row.errors.length)) process.exitCode = 1
    return
  }
  if (subject !== "make") throw new Error("calculation requires choose, form, make, check, standard or sync.")
  let described = []
  if (options.plan) {
    const system = await planSystem(projectRoot), planned = (system.units ?? []).filter((unit) => !given("unit") || unit.id === given("unit")).flatMap((unit) => unit.calculations ?? []).filter((row) => row.method && (!id || row.id === id))
    if (!planned.length) throw new Error(`The plan has no calculation with a method${id ? ` called ${id}` : given("unit") ? ` on the unit ${given("unit")}` : ""}. Put one on its unit: desyium calculation standard.`)
    described = planned.map((row) => calculationFromPlan(row, system.doctypes ?? []))
  } else {
    if (!id) throw new Error("calculation make requires an id, or --plan for every one in the plan.")
    if (given("method")) described = [describeCalculation({ projectRoot, id, method: given("method"), need: given("need"), doctype: given("doctype"), data: given("data") ? dataFromLine(given("data")) : null, settings: given("settings") ? JSON.parse(given("settings")) : {}, ask: given("ask")?.split(",").map((row) => row.trim()).filter(Boolean) ?? null })]
  }
  const calculations = (described.length ? described : [null]).map((one) => buildCalculation({ projectRoot, config, id: one?.id ?? id, described: one, appPath: given("app-path") }))
  for (const one of calculations) if (one.issues.length) throw new Error(`${one.id} cannot be built yet:\n${one.issues.map((row) => `  ${row}`).join("\n")}`)
  await bringComponents(config, ["calculation"])
  const result = await writeCalculations({ projectRoot, config, calculations, force: Boolean(options.force) })
  const rules = governing("calculation", await loadPrinciples(projectRoot))
  if (options.json) return console.log(JSON.stringify({ ...result, rules, calculations: calculations.map((one) => one.spec) }, null, 2))
  for (const [index, one] of calculations.entries()) {
    const read = Object.entries(one.spec.data ?? {}).map(([table, source]) => `${table} from ${source.doctype} (${Object.entries(source.fields).map(([column, field]) => `${column}: ${field}`).join(", ")})`)
    const left = Object.keys(formOf(one.spec.method).columns).filter((table) => !one.spec.data?.[table])
    console.log(`${one.id}: ${one.spec.name}\n  Works out: ${one.spec.need}\n  Reads: ${read.join("; ") || "only its settings"}${left.length ? `\n  Not given: ${left.join(", ")}. Add it in ${result.written[index].spec} if this need has it.` : ""}\n  A person may change: ${one.spec.ask.join(", ") || "nothing"}\n  Use it: <${pascalFromId(one.id)}Calculation :given="{ ... }" /> from ${result.written[index].vue}`)
  }
  console.log(`\nWrote ${result.backend.length} file(s) in ${result.folder}.`)
  if (result.package.state === "added") console.log(`  Added ${result.package.added.join(", ")} to ${relative(projectRoot, result.package.path)}. Install them in the bench: bench setup requirements --python ${result.app}`)
  else if (result.package.state !== "held") console.log(`  Add ${result.libraries.join(", ")} to the app's dependencies by hand: ${relative(projectRoot, result.package.path)} could not be changed.`)
  showRules(rules)
}

const traceCommand = async () => {
  if (subject === "standard") {
    console.log("A trace shows why one thing is so: what led to it, what was done, where it stands, what is next and what it touches.\n")
    for (const [id, about] of Object.entries(TRACE_GROUPS)) console.log(`  ${id.padEnd(8)} ${about}`)
    console.log(`\n  Each node: { id, group, label, title, sub?, when?, tone? (${TRACE_TONES.join(", ")}), parent?, to? | href? | action? }\n  Edges may be left out: they follow the groups. <SystemTrace :trace="{ title, summary, nodes }" /> draws one from any source; desyium trace make <id> --doctype "Name" writes one for a record.`)
    return
  }
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot), id = rest[0] ? formIdOf(rest[0]) : null
  if (subject === "check") {
    const rows = checkTraces(projectRoot, config, id)
    for (const row of rows) console.log(`${row.errors.length ? "FAIL" : "ok  "} ${row.id}${row.errors.map((text) => `\n       ${text}`).join("")}`)
    if (!rows.length) console.log("No traces are made here yet. Run desyium trace make <id> --doctype \"Name\".")
    if (rows.some((row) => row.errors.length)) process.exitCode = 1
    return
  }
  if (subject !== "make" || !id) throw new Error("trace requires make <id>, check or standard.")
  const trace = buildTrace({ projectRoot, config, id, doctype: typeof options.doctype === "string" ? options.doctype : null, appPath: typeof options["app-path"] === "string" ? options["app-path"] : null })
  if (trace.issues.length) throw new Error(`${id} cannot be built yet:\n${trace.issues.map((row) => `  ${row}`).join("\n")}`)
  await bringComponents(config, ["trace"])
  const written = await writeTrace({ projectRoot, trace, force: Boolean(options.force) })
  const rules = governing("trace", await loadPrinciples(projectRoot))
  if (options.json) return console.log(JSON.stringify({ id, spec: trace.spec, rules, ...written }, null, 2))
  const said = (rows) => (rows ?? []).map((row) => row.doctype ? `${row.doctype}.${row.field}` : row.field).join(", ") || "nothing yet"
  console.log(`${id}: a trace of ${trace.spec.doctype}\n  Came from: ${said(trace.spec.came_from)}\n  Touches: ${said(trace.spec.touches)}\n  Joined to it: ${said(trace.spec.joined)}\n  Its trail: ${Array.isArray(trace.spec.steps) ? trace.spec.steps.join(", ") || "none: the doctype does not track changes" : trace.spec.steps?.table}\n  Next steps: ${(trace.spec.next ?? []).map((row) => row.label).join(", ") || `none yet: say them in ${written.spec}`}`)
  console.log(`  Wrote ${written.spec}, ${written.vue}${written.backend.length ? ` and ${written.backend.length} file(s) in ${written.folder}` : ""}. Use it: <${pascalFromId(id)}Trace v-model:open="tracing" :name="row.name" @go="router.push" />`)
  showRules(rules)
}

const planSystem = async (root) => (await publishedPlan(root)).map?.system ?? {}
const planDoctypes = async (root) => (await planSystem(root)).doctypes ?? []

const formCommand = async () => {
  await prepareConsumerProject()
  const adminAction = subject === "admin" ? rest[0] : null
  if (["make", "plan", "standard"].includes(subject)) return makeFormCommand()
  const id = subject === "admin" ? rest[1] : rest[0]
  if (subject === "check" && (!id || existsSync(resolve(projectRoot, (await loadConfig(projectRoot)).paths.source, `forms/${id}.form.json`)))) {
    const rows = checkRecordForms(projectRoot, await loadConfig(projectRoot), id ?? null)
    for (const row of rows) console.log(`${row.errors.length ? "FAIL" : "ok  "} ${row.id}${row.container ? `: ${row.fields} fields, ${row.container}` : ""}${row.errors.map((text) => `\n       ${text}`).join("")}`)
    if (!rows.length) console.log("No forms are built from fields here yet. Run desyium form make <id>.")
    if (rows.some((row) => row.errors.length)) process.exitCode = 1
    return
  }
  if (!id) throw new Error(`form ${subject ?? ""} requires a form system id.`)
  const loadFormContract = async () => {
    const contracts = await loadFormSystemContracts(projectRoot)
    const contract = contracts.find((entry) => entry.contract.id === id)?.contract
    if (!contract) throw new Error(`Form system contract is missing: ${id}. Run desyium system compile ${id} --features ai-upload,structured-importer.`)
    return contract
  }
  if (subject === "admin") {
    if (adminAction === "check") {
      const contract = await loadFormContract()
      const manifest = await loadAllFormsAdminScaffold(projectRoot, id)
      const errors = [
        ...validateFormSystemContract(contract),
        ...await validateAllFormsAdminScaffold(projectRoot, manifest),
      ]
      printValidation(`All-forms admin ${id}`, errors)
      return
    }
    if (adminAction !== "scaffold") throw new Error("form admin requires scaffold or check.")
    const contract = await loadFormContract()
    const contractErrors = validateFormSystemContract(contract)
    if (contractErrors.length) throw new Error(contractErrors.join("\n"))
    const config = await loadConfig(projectRoot)
    const formLayouts = await loadFormLayouts(projectRoot)
    const scaffold = buildAllFormsAdminScaffold({
      projectRoot,
      config,
      contract,
      formLayouts: formLayouts.layouts,
      route: typeof options.route === "string" ? options.route : "/admin/all-forms",
      target: typeof options.target === "string" ? options.target : null,
      appPath: typeof options["app-path"] === "string" ? options["app-path"] : null,
      moduleName: typeof options.module === "string" ? options.module : null,
    })
    if (!options.write) {
      if (options.json) return console.log(JSON.stringify({ command: "form admin scaffold", written: false, ...scaffold }, null, 2))
      console.log(scaffold.vue)
      return
    }
    await bringComponents(config, ALL_FORMS_ADMIN_COMPONENTS)
    const manifest = await writeAllFormsAdminScaffold(projectRoot, scaffold, { force: Boolean(options.force), writeBackend: Boolean(options["app-path"]) })
    if (options.json) return console.log(JSON.stringify({ command: "form admin scaffold", written: true, manifest: `.desyium/forms/${id}/all-forms-admin.json`, ...manifest }, null, 2))
    console.log(`Scaffolded all-forms admin: ${manifest.route.source}`)
    console.log(`Manifest: .desyium/forms/${id}/all-forms-admin.json`)
    return
  }
  if (subject === "check") {
    const contract = await loadFormContract()
    const manifest = await loadFormBlockScaffoldManifest(projectRoot, id)
    const errors = [
      ...validateFormSystemContract(contract),
      ...await validateFormBlockScaffoldManifest(projectRoot, manifest),
    ]
    printValidation(`Form scaffold ${id}`, errors)
    return
  }
  if (subject !== "scaffold") throw new Error("form requires scaffold or check.")
  const contract = await loadFormContract()
  const contractErrors = validateFormSystemContract(contract)
  if (contractErrors.length) throw new Error(contractErrors.join("\n"))
  const config = await loadConfig(projectRoot)
  const formLayouts = await loadFormLayouts(projectRoot)
  const scaffold = buildFormBlockScaffold({
    projectRoot,
    config,
    contract,
    formLayouts: formLayouts.layouts,
    layoutId: typeof options.layout === "string" ? options.layout : "task-first-record-form",
    targetRoot: typeof options.target === "string" ? options.target : null,
  })
  if (!options.write) {
    if (options.json) return console.log(JSON.stringify({ command: "form scaffold", written: false, ...scaffold }, null, 2))
    console.log(scaffold.blocks.map((block) => block.vue).join("\n"))
    return
  }
  await bringComponents(config, ["record-form"])
  const manifest = await writeFormBlockScaffold(projectRoot, scaffold, { force: Boolean(options.force) })
  if (options.json) return console.log(JSON.stringify({ command: "form scaffold", written: true, manifest: `.desyium/forms/${id}/scaffold.json`, ...manifest }, null, 2))
  console.log(`Scaffolded form blocks: ${manifest.blocks.map((block) => block.source).join(", ")}`)
  console.log(`Manifest: .desyium/forms/${id}/scaffold.json`)
}

const planningCommand = async () => {
  await prepareConsumerProject()
  const id = rest[0]
  if (subject === "intake") {
    if (!id) throw new Error("planning intake requires an id.")
    // One set of questions: a planned project's are the plan's own.
    const published = (await import("../lib/planned-system.mjs")).publishedSystem(projectRoot)
    if (published) return console.log(`This project is planned (revision ${published.revision}), so nothing was written beside it. What is still open: desyium product blueprint ask. To change the plan: desyium product blueprint fill.`)
    const contract = buildPlanningContract({
      id,
      prompt: typeof options.prompt === "string" ? options.prompt : undefined,
      audience: options.audience,
      stakeholders: options.stakeholders,
      features: options.features,
      businessLogic: options["business-logic"],
      style: options.style,
      frontendSurfaces: options.surfaces,
      backendSurfaces: options.backend,
    })
    const path = await savePlanningContract(projectRoot, contract, { force: Boolean(options.force) })
    console.log(JSON.stringify({ id: contract.id, path, openQuestions: contract.openQuestions }, null, 2))
    return
  }
  if (subject === "show") {
    if (!id) throw new Error("planning show requires an id.")
    if (!await exists(planningContractPath(projectRoot, id))) throw new Error(`Planning contract is missing: ${id}. Run desyium planning intake ${id} --prompt "...".`)
    console.log(JSON.stringify(await readJson(planningContractPath(projectRoot, id)), null, 2))
    return
  }
  if (subject === "memory") {
    if (!id) throw new Error("planning memory requires an id.")
    const path = planningContractPath(projectRoot, id)
    if (!await exists(path)) throw new Error(`Planning contract is missing: ${id}. Run desyium planning intake ${id} --prompt "...".`)
    const contract = await readJson(path)
    const result = await syncPlanningMemory(contract, {
      memoryRoot: typeof options["memory-root"] === "string" ? options["memory-root"] : null,
      projectName: typeof options["project-name"] === "string" ? options["project-name"] : null,
      path: typeof options["memory-path"] === "string" ? options["memory-path"] : null,
      write: Boolean(options.write),
      force: Boolean(options.force),
      sourcePath: `.desyium/planning/${id}.json`,
      consumerRoot: projectRoot,
    })
    if (options.json) console.log(JSON.stringify(result, null, 2))
    else if (result.written) console.log(`Wrote project memory seed: ${result.destination}`)
    else console.log(result.content)
    return
  }
  if (subject === "check") {
    const contracts = id
      ? [{ name: `${id}.json`, contract: await readJson(planningContractPath(projectRoot, id)) }]
      : await loadPlanningContracts(projectRoot)
    const errors = contracts.flatMap(({ contract }) => validatePlanningContract(contract))
    printValidation("Planning contracts", errors)
    return
  }
  throw new Error("planning requires intake, show, memory, or check.")
}

const logicCommand = async () => {
  await prepareConsumerProject()
  const id = rest[0]
  if (subject === "contract") {
    if (!id) throw new Error("logic contract requires an id.")
    const contract = buildBusinessLogicContract({
      id,
      prompt: typeof options.prompt === "string" ? options.prompt : undefined,
      trigger: typeof options.trigger === "string" ? options.trigger : undefined,
      inputs: options.inputs,
      outputs: options.outputs,
      decisions: options.decisions,
      services: options.services,
      doctypes: options.doctypes,
      proof: typeof options.proof === "string" ? options.proof : undefined,
      visibleOutputs: options["visible-outputs"],
      hiddenDetails: options["hidden-details"],
    })
    const path = await saveBusinessLogicContract(projectRoot, contract, { force: Boolean(options.force) })
    console.log(JSON.stringify({ id: contract.id, path, proof: contract.proof, frontend: contract.frontend, rules: governing("calculation", await loadPrinciples(projectRoot)) }, null, 2))
    return
  }
  if (subject === "show") {
    if (!id) throw new Error("logic show requires an id.")
    if (!await exists(businessLogicContractPath(projectRoot, id))) throw new Error(`Business logic contract is missing: ${id}. Run desyium logic contract ${id} --prompt "...".`)
    console.log(JSON.stringify(await readJson(businessLogicContractPath(projectRoot, id)), null, 2))
    return
  }
  if (subject === "check") {
    const contracts = id
      ? [{ name: `${id}.json`, contract: await readJson(businessLogicContractPath(projectRoot, id)) }]
      : await loadBusinessLogicContracts(projectRoot)
    const principles = await loadPrinciples(projectRoot)
    const errors = contracts.flatMap(({ contract }) => [
      ...validateBusinessLogicContract(contract),
      ...validateBusinessLogicPrinciples(contract, principles),
    ])
    printValidation("Business logic contracts", errors)
    return
  }
  throw new Error("logic requires contract, show, or check.")
}

const proofCommand = async () => {
  await prepareConsumerProject()
  if (subject === "workbook") {
    const id = rest[0]
    if (!id) throw new Error("proof workbook requires an id.")
    const contract = buildProofWorkbookContract({
      id,
      prompt: typeof options.prompt === "string" ? options.prompt : undefined,
      inputs: options.inputs,
      outputs: options.outputs,
      formulas: options.formulas,
      scenarios: options.scenarios,
    })
    const result = await saveProofWorkbook(projectRoot, contract, { force: Boolean(options.force) })
    console.log(JSON.stringify(result, null, 2))
    return
  }
  if (subject === "check") {
    const contracts = await loadProofWorkbookContracts(projectRoot)
    const errors = contracts.flatMap(({ name, contract }) => [
      ...(name !== "contract.json" ? [`${name}: proof workbook file must be contract.json`] : []),
      ...validateProofWorkbookContract(contract),
    ])
    printValidation("Proof workbooks", errors)
    return
  }
  throw new Error("proof requires workbook or check.")
}

const systemCommand = async () => {
  // A non-Vue ui target (flutter, static-web) compiles the stack-free stations
  // and delegates the UI to its target, so it needs no Vue project or config.
  if (subject === "compile") {
    const { resolveTargets } = await import("../lib/targets/index.mjs")
    const routed = await resolveTargets(requestedRoot, { ui: typeof options.ui === "string" ? options.ui : undefined })
    if (routed.ui.id && routed.ui.id !== "vue-vite") {
      const { compileStackFreeSystem } = await import("../lib/system.mjs")
      const report = await compileStackFreeSystem(resolve(requestedRoot), { id: rest[0], prompt: options.prompt, name: options.name, kind: options.kind,
        surfaces: options.surfaces, features: options.features, mode: options.mode ?? "implementation", priority: options.priority ?? "backend-first",
        ...(typeof options["motion-intensity"] === "string" ? { motionIntensity: options["motion-intensity"] } : {}) }, { target: routed.ui.id })
      return console.log(JSON.stringify(report, null, 2))
    }
  }
  await prepareConsumerProject()
  const id = rest[0] ?? subject
  if (subject === "audit") {
    const audit = await buildSystemBuilderAudit(projectRoot)
    if (options.json) return console.log(JSON.stringify(audit, null, 2))
    console.log(`System-builder audit: ${audit.summary.present} present, ${audit.summary.partial} partial, ${audit.summary.missing} missing.`)
    console.table(audit.items.map((item) => ({ id: item.id, status: item.status, next: item.nextBuildAction })))
    return
  }
  if (subject === "maturity") {
    const audit = await buildSystemMaturityAudit(projectRoot)
    if (options.json) return console.log(JSON.stringify(audit, null, 2))
    console.log(`System maturity: ${audit.summary.status} (${audit.summary.score}/${audit.summary.possible}, ${audit.summary.percent}%).`)
    console.table(audit.items.map((item) => ({
      id: item.id,
      station: item.station,
      maturity: item.maturity,
      blockers: item.blockers.join(", "),
      next: item.nextBuildAction,
    })))
    return
  }
  if (subject === "hierarchy") {
    const report = buildSystemHierarchyReport()
    const errors = validateSystemHierarchyReport(report)
    if (errors.length) throw new Error(errors.join("\n"))
    if (options.json) return console.log(JSON.stringify(report, null, 2))
    console.table(report.layers.map((layer) => ({ layer: layer.id, owns: layer.owns, handoff: layer.handoff })))
    return
  }
  if (subject === "show") {
    if (!id) throw new Error("system show requires an id.")
    if (!await exists(systemCompilePath(projectRoot, id))) throw new Error(`System compile report is missing: ${id}. Run desyium system compile ${id} --prompt "...".`)
    console.log(JSON.stringify(await readJson(systemCompilePath(projectRoot, id)), null, 2))
    return
  }
  if (subject === "check") {
    if (!id) throw new Error("system check requires an id.")
    if (!await exists(systemCompilePath(projectRoot, id))) throw new Error(`System compile report is missing: ${id}. Run desyium system compile ${id} --prompt "...".`)
    const errors = validateSystemCompileReport(await readJson(systemCompilePath(projectRoot, id)))
    const appPath = appCompositionManifestPath(projectRoot, id)
    if (await exists(appPath)) errors.push(...validateAppCompositionManifest(await readJson(appPath)))
    else errors.push(`App composition manifest is missing: .desyium/app/${id}/manifest.json.`)
    printValidation(`System compile report ${id}`, errors)
    return
  }
  if (subject !== "compile") throw new Error("system requires compile, hierarchy, show, check, or audit.")
  const report = await compileSystem(projectRoot, {
    id,
    prompt: options.prompt,
    name: options.name,
    kind: options.kind,
    ...(typeof options["motion-intensity"] === "string" ? { motionIntensity: options["motion-intensity"] } : {}),
    surfaces: options.surfaces,
    features: options.features,
    mode: options.mode ?? "implementation",
    priority: options.priority ?? "backend-first",
    pageId: typeof options.page === "string" ? options.page : undefined,
    pagePurpose: typeof options["page-purpose"] === "string" ? options["page-purpose"] : undefined,
    audience: typeof options.audience === "string" ? options.audience : undefined,
    primaryAction: typeof options["primary-action"] === "string" ? options["primary-action"] : undefined,
    recipe: typeof options.recipe === "string" ? options.recipe : undefined,
  })
  console.log(JSON.stringify(report, null, 2))
}

// A frontend this build has just started opens on the planned pages, not on the
// starter. One somebody already has keeps its own entry, and is told the line.
const mountPlanned = async (app, preset) => {
  const from = app.root.replace(/^src/, "@"), put = (path, text) => writeFile(resolve(projectRoot, path), text)
  if (preset === "website") {
    await put("src/routes.js", `import { routes as planned } from "${from}/routes.js"\n\n// The planned pages, and what an address nobody planned is answered with.\nexport const routes = [\n  ...planned,\n  { path: "/404", name: "not-found", component: () => import("./pages/NotFoundPage.vue") },\n  { path: "/:pathMatch(.*)*", component: () => import("./pages/NotFoundPage.vue") },\n]\n`)
    await unlink(resolve(projectRoot, "src/pages/HomePage.vue")).catch(() => {})
  } else {
    await put("src/main.js", `import { createApp } from "vue"\nimport App from "./App.vue"\nimport { router } from "${from}/router.js"\nimport "@/styles/desyium/index.css"\nimport "@/styles/app.css"\n\ncreateApp(App).use(router).mount("#app")\n`)
    await put("src/App.vue", "<template>\n  <RouterView />\n</template>\n")
  }
}

const buildPlanned = async (id, published, started = null) => {
  const plan = await pagePlan()
  if (plan?.ids.length) await plannedPageCommand(plan, { action: "make", only: typeof options.page === "string" ? options.page : undefined })
  const report = await compileSystem(projectRoot, { id, name: options.name, ...(typeof options["motion-intensity"] === "string" ? { motionIntensity: options["motion-intensity"] } : {}) })
  const app = options["no-app-source"] || !plan?.ids.length ? null : await emitApp(report.id)
  if (started && app) { await mountPlanned(app, started); app.next = [...app.next.filter((step) => !/^Mount it/.test(step)), ...(options["no-install"] ? ["npm install"] : []), "Open it: npm run dev"] }
  const backendRoot = typeof options["app-path"] === "string" ? resolve(requestedRoot, options["app-path"]) : null
  const frappe = options["no-frappe"] || !backendRoot || !published.map.system.doctypes?.length ? null : await scaffoldFrappeBackend({ projectRoot, intentId: report.id, appPath: backendRoot, moduleName: typeof options.module === "string" ? options.module : undefined, force: Boolean(options.force) })
  if (options.json) return console.log(JSON.stringify({ schemaVersion: 1, command: "build", id: report.id, source: report.source, pages: plan?.ids ?? [], app, frappe: frappe?.files?.length ?? null, next: [...(app?.next ?? []), ...report.next] }, null, 2))
  console.log(`\nBuilt ${report.id} from the plan, revision ${published.revision}: ${plan?.ids.length ?? 0} page(s)${app ? `, the app around them in ${app.root}` : ""}${frappe ? `, ${frappe.files.length} Frappe files` : ""}.`)
  for (const step of [...(app?.next ?? []), ...(frappe || !published.map.system.doctypes?.length ? [] : [`Doctypes: desyium frappe scaffold ${report.id} --app-path <app repo>`]), "What is left, with the command for each: desyium product blueprint work"]) console.log(`Next: ${step}`)
}

// The folder a product was planned in has a plan and no code. Building there
// starts the code: the same frontend `desyium create` writes, in that folder.
const startPlannedFrontend = async (id, published) => {
  const system = published.map.system, preset = options.preset ?? (system.units?.length || system.doctypes?.length ? "app" : "website")
  const packageManager = await detectPackageManager(projectRoot, options["package-manager"])
  const created = await createVueProject({ target: projectRoot, name: id, packageManager, preset, packageSpec: options["package-spec"] })
  const result = await synchronize(created.config)
  if (options["no-install"]) { console.log(`Started the ${preset} frontend in ${projectRoot}; nothing installed yet.`); return preset }
  await installProjectDependencies(projectRoot, packageManager)
  if (created.config.components.length) { await installComponents(projectRoot, result.components, packageManager); await synchronize(created.config) }
  console.log(`Started the ${preset} frontend in ${projectRoot}.`)
  return preset
}

const buildCommand = async () => {
  const id = subject
  if (!id) throw new Error("build requires a system id.")
  // Planned: everything is built from the plan, in the order it stands on itself.
  const { publishedSystem } = await import("../lib/planned-system.mjs"), planned = publishedSystem(requestedRoot)
  let started = null
  if (planned && !options.frontend && !existsSync(resolve(requestedRoot, "package.json"))) { projectRoot = requestedRoot; started = await startPlannedFrontend(id, planned) }
  await prepareConsumerProject()
  const published = publishedSystem(projectRoot)
  if (published) return buildPlanned(id, published, started)
  if (typeof options.prompt !== "string") throw new Error("build requires --prompt.")
  const planning = options["no-planning"] ? null : buildPlanningContract({
    id,
    prompt: options.prompt,
    audience: options.audience,
    stakeholders: options.stakeholders,
    features: options.features,
    businessLogic: options["business-logic"],
    style: options.style,
    frontendSurfaces: options.surfaces,
    backendSurfaces: options.backend,
  })
  const planningPath = planning ? await savePlanningContract(projectRoot, planning, { force: Boolean(options.force) }) : null
  const businessLogicPattern = /logic|calculation|formula|pricing|cost|inventory|workflow|approval|report|metric|optimization|payment|checkout|cart|order|permission|role/i
  const proofPattern = /calculation|formula|pricing|cost|inventory|report|metric|optimization/i
  const wantsProof = Boolean(options.proof || options["business-logic"] || proofPattern.test(options.prompt))
  const proof = wantsProof ? buildProofWorkbookContract({
    id,
    prompt: options.prompt,
    inputs: options.inputs,
    outputs: options.outputs,
    formulas: options.formulas,
    scenarios: options.scenarios,
  }) : null
  const proofResult = proof ? await saveProofWorkbook(projectRoot, proof, { force: Boolean(options.force) }) : null
  const wantsLogic = Boolean(options.logic || options["business-logic"] || proof || businessLogicPattern.test(options.prompt))
  const inferredLogicInputs = planning?.sections?.businessLogic?.length ? planning.sections.businessLogic : "workflow input"
  const logic = wantsLogic ? buildBusinessLogicContract({
    id,
    prompt: options["business-logic"] ?? options.prompt,
    trigger: options.trigger ?? "system workflow action",
    inputs: options.inputs ?? inferredLogicInputs,
    outputs: options.outputs ?? "workflow result",
    decisions: options.decisions ?? planning?.sections?.businessLogic,
    services: options.services ?? `${id.replaceAll("-", "_")}.service.execute_${id.replaceAll("-", "_")}`,
    doctypes: options.doctypes ?? id,
    proof: proof?.id,
    proofRequired: Boolean(proof),
    visibleOutputs: options["visible-outputs"] ?? options.outputs ?? "workflow result",
    hiddenDetails: options["hidden-details"] ?? "backend validation, calculations, audit trail",
  }) : null
  const logicPath = logic ? await saveBusinessLogicContract(projectRoot, logic, { force: Boolean(options.force) }) : null
  const report = await compileSystem(projectRoot, {
    id,
    prompt: options.prompt,
    name: options.name,
    kind: options.kind,
    ...(typeof options["motion-intensity"] === "string" ? { motionIntensity: options["motion-intensity"] } : {}),
    surfaces: options.surfaces,
    features: options.features,
    mode: options.mode ?? "implementation",
    priority: options.priority ?? "backend-first",
    pageId: typeof options.page === "string" ? options.page : undefined,
    pagePurpose: typeof options["page-purpose"] === "string" ? options["page-purpose"] : undefined,
    audience: typeof options.audience === "string" ? options.audience : undefined,
    primaryAction: typeof options["primary-action"] === "string" ? options["primary-action"] : undefined,
    recipe: typeof options.recipe === "string" ? options.recipe : undefined,
  })
  const emitted = options["no-app-source"] ? null : await emitApp(report.id)
  const backendRoot = typeof options["app-path"] === "string" ? resolve(requestedRoot, options["app-path"]) : null
  const moduleName = typeof options.module === "string" ? options.module : undefined
  const frappe = options["no-frappe"] || !backendRoot ? null : await scaffoldFrappeBackend({
    projectRoot,
    intentId: report.id,
    appPath: backendRoot,
    moduleName,
    force: Boolean(options.force),
  })
  const integrations = options["no-integrations"] || !backendRoot ? null : await scaffoldIntegrationPlan({
    projectRoot,
    planId: report.id,
    appPath: backendRoot,
    moduleName,
    force: Boolean(options.force),
  }).catch((error) => {
    if (/Integration plan is missing/.test(error.message)) return null
    throw error
  })
  const systemErrors = validateSystemCompileReport(await readJson(systemCompilePath(projectRoot, report.id)))
  const appErrors = emitted ? validateAppSourceManifest(await readJson(appSourceManifestPath(projectRoot, report.id))) : []
  const frappeErrors = frappe ? validateFrappeScaffoldManifest(frappe) : []
  const integrationErrors = integrations ? validateIntegrationScaffoldManifest(integrations) : []
  const planningErrors = planning ? validatePlanningContract(planning) : []
  const proofErrors = proof ? validateProofWorkbookContract(proof) : []
  const logicErrors = logic ? validateBusinessLogicContract(logic) : []
  const errors = [...planningErrors, ...proofErrors, ...logicErrors, ...systemErrors, ...appErrors, ...frappeErrors, ...integrationErrors]
  if (errors.length) throw new Error(errors.join("\n"))
  const stations = [
    { id: "planning-intake", status: planning ? "present" : "skipped", command: "planning intake", artifact: planningPath ? `.desyium/planning/${report.id}.json` : null, validation: planningErrors.length ? "failed" : planning ? "passed" : "not-requested" },
    { id: "proof-workbook", status: proof ? "present" : "skipped", command: "proof workbook", artifact: proofResult ? `.desyium/proofs/${report.id}/contract.json` : null, validation: proofErrors.length ? "failed" : proof ? "passed" : "not-requested" },
    { id: "business-logic", status: logic ? "present" : "skipped", command: "logic contract", artifact: logicPath ? `.desyium/business-logic/${report.id}.json` : null, validation: logicErrors.length ? "failed" : logic ? "passed" : "not-requested" },
    { id: "system-compile", status: "present", command: "system compile", artifact: `.desyium/system/${report.id}.json`, validation: systemErrors.length ? "failed" : "passed" },
    { id: "app-source", status: emitted ? "present" : "skipped", command: "app emit", artifact: emitted?.root ?? null, validation: appErrors.length ? "failed" : emitted ? "passed" : "disabled" },
    { id: "frappe-scaffold", status: frappe ? "present" : "skipped", command: "frappe scaffold", artifact: frappe ? `.desyium/frappe/${report.id}/scaffold.json` : null, validation: frappeErrors.length ? "failed" : frappe ? "passed" : backendRoot ? "disabled" : "requires --app-path" },
    { id: "integration-scaffold", status: integrations ? "present" : "skipped", command: "integration scaffold", artifact: integrations ? `.desyium/integrations/${report.id}/scaffold.json` : null, validation: integrationErrors.length ? "failed" : integrations ? "passed" : backendRoot ? "no-plan" : "requires --app-path" },
    { id: "system-audit", status: "present", command: "system audit", artifact: "runtime report", validation: "available" },
  ]
  console.log(JSON.stringify({
    schemaVersion: 1,
    command: "build",
    id: report.id,
    summary: report.summary,
    artifacts: {
      system: `.desyium/system/${report.id}.json`,
      appSource: emitted?.root ?? null,
      frappeScaffold: frappe?.files?.length ?? null,
      integrationScaffold: integrations?.files?.length ?? null,
    },
    stations,
    next: [
      "Implement generated Frappe service placeholders and backend tests.",
      "Resolve planning open questions before expanding the next implementation slice.",
      "Use proof workbooks to confirm calculations and decisions before coding business services.",
      "Use generated app source as the frontend starting point.",
      "Change intent, form, motion, page, or backend contracts before regenerating emitted files.",
    ],
  }, null, 2))
}

// The shell's own catalogue components come with it.
const emitApp = async (id) => {
  const manifest = await emitAppSource({ projectRoot, id, force: Boolean(options.force) })
  if (manifest.components?.length) {
    const config = await loadConfig(projectRoot)
    if (manifest.components.some((component) => !config.components?.includes(component))) await bringComponents(config, manifest.components)
  }
  return manifest
}

const appCommand = async () => {
  await prepareConsumerProject()
  const id = rest[0] ?? subject
  if (!id) throw new Error("app requires a system id.")
  if (subject === "emit") {
    const manifest = await emitApp(id)
    console.log(`Emitted Dysium app source: ${manifest.root}`)
    if (manifest.owed?.length) console.log(`Planned and not made yet, so not routed: ${manifest.owed.join(", ")}. Run desyium page make.`)
    if (manifest.source === "plan") console.log(manifest.next[0])
    console.log(`Router: ${manifest.router}`)
    console.log(`Source manifest: .desyium/app/${id}/source.json`)
    return
  }
  if (subject === "check") {
    const path = appSourceManifestPath(projectRoot, id)
    if (!await exists(path)) throw new Error(`App source manifest is missing: ${id}. Run dysium app emit ${id}.`)
    printValidation(`App source ${id}`, validateAppSourceManifest(await readJson(path)))
    return
  }
  throw new Error("app requires emit or check.")
}

const integrationCommand = async () => {
  const action = subject ?? "list"
  const catalogue = await loadIntegrations()
  const catalogueErrors = validateIntegrations(catalogue)
  if (catalogueErrors.length) throw new Error(catalogueErrors.join("\n"))
  if (action === "list") {
    if (options.json) return console.log(JSON.stringify(catalogue.integrations, null, 2))
    return console.table(catalogue.integrations.map(({ id, name, family, status, job }) => ({ id, name, family, status, job })))
  }
  await prepareConsumerProject()
  const id = rest[0] ?? subject
  if (!id) throw new Error(`integration ${action} requires an id.`)
  if (action === "plan") {
    const plan = await buildIntegrationPlan({
      projectRoot,
      id,
      systemId: typeof options.system === "string" ? options.system : undefined,
      prompt: typeof options.prompt === "string" ? options.prompt : "",
      features: typeof options.features === "string" ? splitIds([options.features]) : [],
      kind: typeof options.kind === "string" ? options.kind : "application",
      provider: typeof options.provider === "string" ? options.provider : undefined,
    })
    console.log(`Saved integration plan: .desyium/integrations/${plan.id}/plan.json`)
    console.log(JSON.stringify(plan, null, 2))
    return
  }
  if (action === "scaffold") {
    const manifest = await scaffoldIntegrationPlan({
      projectRoot,
      planId: id,
      appPath: typeof options["app-path"] === "string" ? options["app-path"] : undefined,
      moduleName: typeof options.module === "string" ? options.module : undefined,
      force: Boolean(options.force),
    })
    console.log(`Scaffolded integration plan: .desyium/integrations/${manifest.id}/scaffold.json`)
    console.log(JSON.stringify(manifest, null, 2))
    return
  }
  if (action === "check") {
    const errors = []
    const path = integrationPlanPath(projectRoot, id)
    if (!await exists(path)) errors.push(`Integration plan is missing: .desyium/integrations/${id}/plan.json.`)
    else errors.push(...validateIntegrationPlan(await readJson(path)))
    const scaffoldPath = integrationScaffoldManifestPath(projectRoot, id)
    if (await exists(scaffoldPath)) errors.push(...validateIntegrationScaffoldManifest(await readJson(scaffoldPath)))
    printValidation(`Integration plan ${id}`, errors)
    return
  }
  throw new Error("integration requires list, plan, scaffold, or check.")
}

const frappeCommand = async () => {
  if (subject === "new-app") {
    const appName = rest[0]
    if (!appName) throw new Error("frappe new-app requires an app name.")
    if (typeof options.bench !== "string") throw new Error("frappe new-app requires --bench <bench-root> so the project boundary is explicit.")
    const plan = buildFrappeAppPlan({
      benchRoot: resolve(requestedRoot, options.bench),
      appName,
      appTitle: typeof options.title === "string" ? options.title : appName,
    })
    if (!options.apply) {
      console.log(JSON.stringify(plan, null, 2))
      return
    }
    const applied = await applyFrappeNewAppCommand({
      benchRoot: plan.benchRoot,
      appName,
      appTitle: plan.appTitle,
      preset: options.preset ?? "app",
      install: Boolean(options.install),
    })
    console.log(JSON.stringify(applied, null, 2))
    return
  }
  if (subject === "init") {
    if (typeof options["app-path"] !== "string") throw new Error("frappe init requires --app-path <frappe-app-path>.")
    const applied = await runFrappeInitializationCommand({
      appRoot: resolve(requestedRoot, options["app-path"]),
      preset: options.preset ?? "app",
      install: Boolean(options.install),
    })
    console.log(JSON.stringify(applied, null, 2))
    return
  }
  await prepareConsumerProject()
  const id = rest[0]
  if (!id) throw new Error(`frappe ${subject ?? ""} requires an intent id.`)
  if (subject === "scaffold") {
    if (typeof options["app-path"] !== "string") throw new Error("frappe scaffold requires --app-path <frappe-app-path>.")
    const manifest = await scaffoldFrappeBackend({
      projectRoot,
      intentId: id,
      appPath: resolve(requestedRoot, options["app-path"]),
      moduleName: typeof options.module === "string" ? options.module : undefined,
      doctype: typeof options.doctype === "string" ? options.doctype : null,
      force: Boolean(options.force),
    })
    console.log(JSON.stringify({ ...manifest, rules: governing("doctype", await loadPrinciples(projectRoot)) }, null, 2))
    return
  }
  if (subject === "check") {
    const path = frappeScaffoldManifestPath(projectRoot, id)
    if (!await exists(path)) throw new Error(`Frappe scaffold manifest is missing: ${id}. Run desyium frappe scaffold ${id} --app-path <frappe-app-path>.`)
    printValidation(`Frappe scaffold ${id}`, validateFrappeScaffoldManifest(await readJson(path)))
    return
  }
  if (subject === "status") {
    const status = rest[1] ?? options.status
    const manifest = await recordFrappeImplementation(projectRoot, id, {
      status,
      validation: splitIds([`${options.validation ?? ""}`]),
    })
    console.log(JSON.stringify(manifest.implementation, null, 2))
    return
  }
  throw new Error("frappe requires scaffold, status, or check.")
}

// =============================================================================
// region DESIGN WORKFLOW ARTIFACTS
// =============================================================================

const printValidation = (label, errors) => {
  if (errors.length) throw new Error(errors.join("\n"))
  console.log(`${label} valid.`)
}

const briefCommand = async () => {
  await prepareConsumerProject()
  if (subject === "create") {
    const brief = await createProjectBrief(projectRoot, {
      name: typeof options.name === "string" ? options.name : undefined,
      type: typeof options.type === "string" ? options.type : undefined,
      purpose: typeof options.purpose === "string" ? options.purpose : undefined,
      primaryAction: typeof options["primary-action"] === "string" ? options["primary-action"] : undefined,
      meaning: typeof options.meaning === "string" ? options.meaning : undefined,
      intent: typeof options.intent === "string" ? options.intent : undefined,
      evidence: typeof options.evidence === "string" ? options.evidence : undefined,
      audience: typeof options.audience === "string" ? options.audience : undefined,
      need: typeof options.need === "string" ? options.need : undefined,
      perception: typeof options.perception === "string" ? splitIds([options.perception]) : undefined,
    })
    console.log(`Created project brief (${brief.status}): .desyium/brief.json`)
    return
  }
  const brief = await loadProjectBrief(projectRoot)
  if (subject === "show") return console.log(JSON.stringify(brief, null, 2))
  if (subject === "check") return printValidation("Project brief", validateProjectBrief(brief))
  throw new Error("brief requires create, show, or check.")
}

const moodboardCommand = async () => {
  await prepareConsumerProject()
  if (subject === "create") {
    const moodboard = await createMoodboard(projectRoot, { id: rest[0], name: typeof options.name === "string" ? options.name : undefined })
    console.log(`Created structured moodboard with ${moodboard.territories.length} candidate territories to compare: .desyium/moodboard.json`)
    return
  }
  const moodboard = await loadMoodboard(projectRoot)
  if (subject === "show") return console.log(JSON.stringify(moodboard, null, 2))
  if (subject === "check") return printValidation("Structured moodboard", validateMoodboard(moodboard))
  throw new Error("moodboard requires create, show, or check.")
}

const brandCommand = async () => {
  await prepareConsumerProject()
  if (subject === "create") {
    const brief = await loadProjectBrief(projectRoot)
    const moodboard = await loadMoodboard(projectRoot)
    printValidation("Project brief", validateProjectBrief(brief))
    printValidation("Structured moodboard", validateMoodboard(moodboard))
    const brand = await createProjectBrand(projectRoot, { brief, moodboard })
    console.log(`Created project brand authority (${brand.status}): .desyium/brand.json`)
    return
  }
  const brand = await loadProjectBrand(projectRoot)
  if (subject === "show") return console.log(JSON.stringify(brand, null, 2))
  if (subject === "check") return printValidation("Project brand authority", validateProjectBrand(brand))
  throw new Error("brand requires create, show, or check.")
}

// Goal criteria arrive as one semicolon-separated value so the flag stays
// repeatable in spirit without changing the shared argument parser.
const splitOn = (value) => typeof value === "string" ? value.split(";").map((part) => part.trim()).filter(Boolean) : []

// Whether this project owes a system, a website or both: what the caller says,
// else what its published map already holds; null leaves the request to say.
const plannedKind = async (options, projectRoot) => {
  if (typeof options.kind === "string") return options.kind
  try {
    const { readProductBlueprint } = await import("../lib/product-map-blueprint.mjs")
    const tracks = readProductBlueprint(projectRoot, { mirror: false }).system?.tracks
    return !tracks ? null : tracks.owesWebsite ? "website" : tracks.website && tracks.system ? "both" : tracks.website ? "website" : "system"
  } catch { return null }
}

// A campaign is the route to production; a work plan is one leg of it. This
// exists because "redo the whole thing properly" had nowhere to live: the router
// picked one plan, that plan ran, and everything else the request needed was
// lost without anyone noticing it had been dropped.
const campaignCommand = async () => {
  // A campaign ledger is bookkeeping about the work, as a plan ledger is, so it
  // gets the same exemption plan has: no subject here builds or reads a
  // frontend. Requiring one meant a whole-product campaign could not open in
  // an empty repository until the frontend was scaffolded out of station order
  // (DYI-37ace662ce91: the code repository held only .git).
  const ledgerOnly = ["route", "create", "open", "show", "map", "intent", "start", "complete"]
  if (!ledgerOnly.includes(subject)) await prepareConsumerProject()
  const catalogue = await loadWorkPlans(projectRoot)
  const principleCatalogue = await loadPrinciples(projectRoot)
  const catalogueErrors = validateWorkPlans(catalogue, principleCatalogue)
  if (catalogueErrors.length) throw new Error(catalogueErrors.join("\n"))

  const splitOn = (value) => (typeof value === "string" ? value.split(";").map((entry) => entry.trim()).filter(Boolean) : [])
  // `--plan new-page#pricing,new-page#about` names two legs of the same plan
  // against different subjects. A bare id is one leg, as before.
  const planRefs = typeof options.plan === "string" ? options.plan.split(",").map((entry) => entry.trim()).filter(Boolean) : []
  const planSubjects = new Map(planRefs.map((ref) => { const [planId, subject = null] = ref.split("#"); return [ref, { planId, subject }] }))
  const planIds = [...new Set([...planSubjects.values()].map((entry) => entry.planId))]

  // route answers "what is the whole route to production for this" without
  // writing anything, so the plan can be examined before it is committed to.
  if (subject === "route") {
    if (typeof options.request !== "string") throw new Error("campaign route requires --request.")
    const campaign = planCampaign(catalogue, { request: options.request, kind: await plannedKind(options, projectRoot), family: options.family ?? null, verb: options.verb ?? null, planIds })
    const byId = new Map((catalogue.workPlans ?? []).map((plan) => [plan.id, plan]))
    // A refusal carries its reason, and printing the empty result without it
    // read as "the router found nothing" when the router had in fact decided
    // something and said why. An empty route with no explanation is the one
    // output a caller cannot act on.
    const intake = planIds.length ? { required: false } : requiresIntake(catalogue, { request: options.request, family: options.family ?? null, verb: options.verb ?? null })
    if (intake.required) {
      return console.log(JSON.stringify({ request: options.request, legs: [], uncovered: [], totalStations: 0, verdict: "intake required", intake: { planId: intake.plan.id, because: intake.because, stations: intake.plan.stations.map((station) => station.id) }, reason: "A message naming several problems is routed to problem-intake first; each problem is routed on its own once the list has the user's verdict. Pass --plan <id,id> only if the problems have already been split." }, null, 2))
    }
    if (!campaign.legs.length) {
      return console.log(JSON.stringify({ request: options.request, legs: [], uncovered: campaign.uncovered, totalStations: 0, reason: campaign.reason ?? "No work plan matches this request." }, null, 2))
    }
    return console.log(JSON.stringify({
      request: options.request,
      kind: campaign.kind,
      productEntry: inspectCommonProductEntry(projectRoot, { request: options.request,
        assessment: typeof options.assessment === "string" ? await readJson(resolve(options.assessment)) : null }),
      legs: campaign.legs.map((leg) => ({ ...leg, stations: (byId.get(leg.planId)?.stations ?? []).map((station) => station.id) })),
      uncovered: campaign.uncovered,
      totalStations: campaign.legs.reduce((sum, leg) => sum + (byId.get(leg.planId)?.stations?.length ?? 0), 0),
    }, null, 2))
  }

  if (subject === "open") {
    const campaigns = (await loadCampaigns(projectRoot)).map((campaign) => summarizeCampaign(campaign))
    if (!campaigns.length) return console.log("No campaigns in this project.")
    return console.table(campaigns.map((campaign) => ({ id: campaign.id, progress: `${campaign.complete}/${campaign.total}`, nextLeg: campaign.nextLeg ?? "-", intentRecorded: campaign.nextLeg ? Boolean(campaign.nextLegIntent) : "-", goal: campaign.goal })))
  }

  if (subject === "start" && !rest[0]) throw new Error("campaign start requires a campaign id.")

  if (subject === "create") {
    const id = resolvePlanName(projectRoot, rest[0], { subject: typeof options.subject === "string" ? options.subject : "campaign", kind: "campaign" })
    if (typeof options.request !== "string") throw new Error("campaign create requires --request.")
    if (typeof options.goal !== "string") throw new Error("campaign create requires --goal stating what must be true when the whole campaign is done.")
    const goal = buildGoal({
      outcome: options.goal,
      audience: typeof options.audience === "string" ? options.audience : null,
      succeedsWhen: splitOn(options["succeeds-when"]),
      failsIf: splitOn(options["fails-if"]),
      outOfScope: splitOn(options["out-of-scope"]),
    })
    const routed = planCampaign(catalogue, { request: options.request, kind: await plannedKind(options, projectRoot), family: options.family ?? null, verb: options.verb ?? null, planIds })
    if (!routed.legs.length) throw new Error("No work plan matches this request, so there is no campaign to build. Pass --plan <id,id> from desyium plan list.")
    // A routed leg gains one instance per named subject, so a request for five
    // pages becomes five legs rather than one leg and four pages nobody owns.
    const legs = routed.legs.flatMap((leg) => {
      const subjects = [...planSubjects.values()].filter((entry) => entry.planId === leg.planId && entry.subject).map((entry) => entry.subject)
      return subjects.length ? subjects.map((subject) => ({ ...leg, subject })) : [leg]
    })
    // Same opt-in as plan work, and the same disk-read proof: the CLI resolves
    // --intake-proof against a real ledger because lib cannot read disk.
    let campaignIntakeProof = null
    if (typeof options["intake-proof"] === "string") {
      const prior = await loadIntakeProofLedger(options["intake-proof"])
      const route = (prior?.stations ?? []).find((station) => station.id === "problem-route")
      if (prior?.planId !== "problem-intake") throw new Error(`--intake-proof must name a problem-intake ledger; ${options["intake-proof"]} is ${prior?.planId ?? "missing"}.`)
      if (route?.status !== "complete") throw new Error(`--intake-proof ${options["intake-proof"]} has not closed its problem-route station, so the problems were not routed yet.`)
      campaignIntakeProof = { workId: prior.id, station: route.id, status: route.status }
    }
    const campaign = buildCampaign({ id, request: options.request, goal, legs, uncovered: routed.uncovered, catalogue, intakeProof: campaignIntakeProof })
    const path = await saveCampaign(projectRoot, campaign, { force: Boolean(options.force) })
    return console.log(JSON.stringify({ path, ...summarizeCampaign(campaign), goalDetail: campaign.goal, legs: campaign.legs }, null, 2))
  }

  const id = rest[0]
  if (!id) throw new Error(`campaign ${subject} requires a campaign id.`)
  const campaign = await loadCampaign(projectRoot, id)
  if (!campaign) throw new Error(`Campaign is missing: ${id}. Run desyium campaign create ${id} --request "..." --goal "...".`)

  if (subject === "show") return console.log(JSON.stringify({ path: campaignPath(projectRoot, id), ...campaign }, null, 2))

  // The map is the campaign written for a person, so project memory can hold the
  // whole route instead of a note that work is under way.
  if (subject === "map") return console.log(renderCampaignMap(campaign, catalogue))

  // Intent is written before the leg runs, so a leg waiting behind the
  // foundation keeps its method instead of being reinvented when it opens.
  if (subject === "intent") {
    const planId = typeof options.leg === "string" ? options.leg : summarizeCampaign(campaign).nextLeg
    if (!planId) throw new Error(`Campaign ${id} has no pending leg.`)
    if (typeof options.intent !== "string") throw new Error(`campaign intent requires --intent stating exactly how leg ${planId} will be carried out.`)
    const next = recordLegIntent(campaign, planId, options.intent)
    await saveCampaign(projectRoot, next, { force: true })
    return console.log(JSON.stringify({ campaign: id, leg: planId, intent: next.legs.find((leg) => leg.planId === planId).intent }, null, 2))
  }

  if (subject === "start") {
    const planId = typeof options.leg === "string" ? options.leg : summarizeCampaign(campaign).nextLeg
    if (!planId) throw new Error(`Campaign ${id} has no pending leg.`)
    const workId = typeof options.work === "string" ? options.work : null
    if (!workId) throw new Error("campaign start requires --work <work-id>, the ledger that runs this leg.")
    // Any leg may start planning; its building waits for the legs before it.
    const authorization = authorizeLeg(campaign, planId, { forPlanning: true })
    if (!authorization.authorized) throw new Error(authorization.reason)
    const ledger = await loadWorkPlanLedger(projectRoot, workId)
    if (!ledger) throw new Error(`Work ledger is missing: ${workId}. Open it with desyium plan work ${workId} --plan ${planId} --request "..." --goal "...".`)
    if (ledger.planId !== planId) throw new Error(`Work ledger ${workId} runs plan ${ledger.planId}, not leg ${planId}.`)
    const next = attachLegWork(campaign, planId, workId)
    await saveCampaign(projectRoot, next, { force: true })
    return console.log(JSON.stringify({ campaign: id, leg: planId, workId, intent: authorization.leg.intent, nextStation: summarizeLedger(ledger).nextStation,
      ...(authorization.planningOnly ? { planningOnly: true, buildingWaitsFor: authorization.blockedBy, note: `Plan this leg now, alongside ${authorization.blockedBy.join(", ")}; its build and check stations open when those legs complete.` } : {}) }, null, 2))
  }

  if (subject === "complete") {
    const planId = typeof options.leg === "string" ? options.leg : summarizeCampaign(campaign).nextLeg
    if (!planId) throw new Error(`Campaign ${id} has no pending leg.`)
    const leg = campaign.legs.find((entry) => entry.planId === planId)
    const ledger = leg?.workId ? await loadWorkPlanLedger(projectRoot, leg.workId) : null
    const boundIds = [...new Set((ledger?.stations ?? []).map((station) => station.questionWork?.id).filter(Boolean))]
    const questionWorks = Object.fromEntries(boundIds.map((workId) => [workId, readQuestionWork(projectRoot, workId)]))
    const next = completeLeg(campaign, planId, {
      ledger,
      bindingRequirement: inspectProductBindingRequirement(projectRoot),
      confirmedAgainstCampaignGoal: typeof options["against-campaign-goal"] === "string" ? options["against-campaign-goal"] : null,
      questionWorks,
    })
    await saveCampaign(projectRoot, next, { force: true })
    return console.log(JSON.stringify(summarizeCampaign(next), null, 2))
  }

  throw new Error("campaign requires route, create, open, show, map, intent, start, or complete.")
}

const planCommand = async () => {
  // list and route only read the catalogue, so they answer "which stations does
  // this request open" before a project exists. The ledger subcommands write
  // into .desyium/work. A ledger lives wherever the work is recorded: the
  // shared-system ledger sits in the project memory folder, which has
  // no package.json, and "No package.json found" against it hid the station
  // position for a day. A root that already holds .desyium/work is a ledger
  // root; anything else must be a real frontend.
  // A plan ledger records which stations ran and what each decided. That is
  // bookkeeping about the work, not an artifact of a frontend, and the places
  // the work is routed from are often memory-only project folders with no
  // package.json: memory-only project roots, the shared-system repair itself.
  // Requiring a Vue project to open a ledger meant the first ledger in such a
  // project could never be created, because the exemption below only applied
  // once .desyium/work already existed. Measured 2026-10-19 on a real project's
  // intake: the router selected problem-intake and `plan work` then refused
  // with "No package.json found", so the routed first station was unreachable.
  // A plan subject that only reads or writes the ledger needs the ledger
  // directory or the intent to create one, never a frontend.
  const ledgerRoot = await exists(resolve(requestedRoot, ".desyium", "work"))
  const ledgerOnly = ["list", "route", "work", "position", "intent", "station", "complete", "open", "audit", "artifact", "items", "approach", "evaluate", "extend", "review", "feedback", "provisional", "miss", "ready"]
  if (!ledgerOnly.includes(subject) && !ledgerRoot) await prepareConsumerProject()
  const catalogue = await loadWorkPlans(projectRoot)
  const principleCatalogue = await loadPrinciples(projectRoot)
  const catalogueErrors = validateWorkPlans(catalogue, principleCatalogue)
  if (catalogueErrors.length) throw new Error(catalogueErrors.join("\n"))

  if (subject === "list") {
    return console.table((catalogue.workPlans ?? []).map((plan) => ({ id: plan.id, status: plan.status, stations: plan.stations.length, gates: plan.stations.filter((station) => station.gate === "user-inspection").length, useWhen: plan.useWhen })))
  }

  // Without this, a ledger could only be reached by remembering its id, so a
  // resumed session had no way to find the plan it was already halfway through.
  if (subject === "open") {
    const ledgers = (await loadWorkPlanLedgers(projectRoot)).map((ledger) => summarizeLedger(ledger))
    if (!ledgers.length) return console.log("No work plan ledgers in this project.")
    return console.table(ledgers.map((ledger) => ({ id: ledger.id, plan: ledger.planId, progress: `${ledger.complete}/${ledger.total}`, nextStation: ledger.nextStation ?? "-", goalMet: ledger.finished ? String(ledger.goalMet) : "pending", goal: ledger.goal })))
  }

  if (subject === "route") {
    if (typeof options.request !== "string") throw new Error("plan route requires --request.")
    if (options.intent !== undefined && !["product", "repair"].includes(options.intent)) throw new Error("Plan intent must be product or repair")
    if (options.intent !== "repair") {
      const { registeredIntake } = await import("../lib/project-intake.mjs")
      const intake = registeredIntake(projectRoot)
      // Inside a registered project still in initial planning, a request is
      // about that product unless the caller says otherwise. Keyword routing
      // here sent ordinary product clarifications to system-repair on "the
      // system" and to performance-correction on "heavy lifting" (DYS-001), and
      // the workaround was for every agent to remember --intent product. A
      // Dysium defect seen during the work goes to `issue report --shared`, and
      // a deliberate shared-system repair passes --intent repair.
      if (intake) {
        const recipe = "task.whole_product"
        const verdict = "initial product planning"
        const context = routeContext(recipe, { request: options.request, projectName: basename(projectRoot) })
        const recorded = recordRoute(intake.root, { request: options.request, verdict, firstStation: "product-exploration",
          bin: process.argv[1], productIntent: true })
        const intentSource = options.intent === "product" ? "explicit"
          : requestHash(options.request) === requestHash(intake.description) ? "registered-request" : "registered-project-default"
        return console.log(JSON.stringify({ request: options.request, verdict, recipe, context,
          routeRecord: recorded.path, previousRoute: recorded.record.previousRoute ?? null, intentSource,
          ...(intentSource === "registered-project-default" ? { repairRoute: "Pass --intent repair for a deliberate shared-system repair; record a Dysium defect with issue report --shared." } : {}),
          productEntry: { route: "initial-planning", projectId: intake.id, next: intake.next }, selected: null }, null, 2))
      }
      if (options.intent === "product" && !intake) throw new Error("Explicit product intent requires an existing registered initial-planning project")
    }
    // A project whose system is planned with the system builder changes
    // through its tree: a page-shaped request there is system-change.
    let systemPlanned = false
    try { systemPlanned = Boolean((await publishedPlan(projectRoot)).map?.system) } catch { systemPlanned = false }
    const match = selectWorkPlan(catalogue, { request: options.request, family: options.family ?? null, verb: options.verb ?? null, systemPlanned })

    // Nothing planned here and the request is for a thing to exist: plan it.
    if (options.intent !== "repair" && !systemPlanned && !existsSync(resolve(projectRoot, ".desyium/project-authority.json")) && !existsSync(resolve(projectRoot, ".desyium/work")) && !isDysiumPackage(projectRoot) && startsProduct(options.request)) {
      const recorded = recordRoute(projectRoot, { request: options.request, verdict: "new product", planId: null, firstStation: "description", candidates: [], bin: process.argv[1] })
      return console.log(JSON.stringify({ request: options.request, verdict: "new product", recipe: "task.whole_product", routeRecord: recorded.path, selected: null,
        because: "Nothing is planned in this folder yet and the request is for something new to exist, so it starts as one plan: a system, a website, or both in the same map.",
        next: ["Write the request, word for word, to a file",
          `desyium project start <id> --title "<name>" --request-file <that file> --source-root "${projectRoot}"`,
          "desyium product blueprint method --example   (a whole plan to copy the shape of; add --website for a website)",
          `desyium product blueprint fill --plan <plan.json> --request <that file> --dry-run --cwd "${projectRoot}"`] }, null, 2))
    }

    // A plan is one leg of a route. When the best-matching plan leaves
    // production stations unclaimed, answering with that plan alone is how a
    // whole-product request came to be served by a fraction of itself: "redo
    // the entire website" matched a five-station acceptance plan while
    // twenty-six other stations went unmentioned. So this command reports the
    // campaign whenever one is owed, rather than leaving the caller to guess
    // that the plan it named is not the whole job.
    // A campaign is owed when the request needs the product built or rebuilt,
    // which the winning plan alone cannot tell us: "redo the entire website"
    // scores highest on a bounded five-station acceptance plan while thirty-one
    // stations are owed, and a request naming only features scores on nothing
    // at all. So ask the route, not the winner: if it pulls in a product-scoped
    // leg the selected plan does not itself provide, the request is
    // product-sized. A bounded job on an existing product pulls in no such leg,
    // which is what keeps "add a screen reader label to the nav" one plan.
    const routed = planCampaign(catalogue, { request: options.request, kind: await plannedKind(options, projectRoot), family: options.family ?? null, verb: options.verb ?? null })
    const productLegs = routed.legs.filter((leg) => catalogue.workPlans?.find((plan) => plan.id === leg.planId)?.scope === "product")
    const campaignRequired = routed.legs.length > 1 && productLegs.some((leg) => leg.planId !== match.selected?.planId)
    const campaign = campaignRequired ? routed : { legs: [], uncovered: [] }
    // Nothing matched is not a verdict. It was reported as "single-station
    // correction", which reads as a decision that the work is small, and the
    // caller then does it by hand with no plan and no stations. Measured on
    // four real complaints: a week-long dead bank sync, a cross-tenant data
    // leak, two sessions overwriting each other, and "the app should explain
    // itself" ALL returned "single-station correction" with zero candidates —
    // while `boundary-correction` exists and covers tenant leaks and
    // concurrency precisely. Its signals are exact phrases, so "a groom can see
    // another club's horses" misses "can see other" by one word.
    //
    // The honest answer is that the router does not know. An unrouted request
    // says so, names the closest plans it scored, and asks for a --plan rather
    // than silently shrinking the work to nothing.
    // Several jobs in one message, or a long message no plan recognises, is
    // the problem list the user asked to inspect before anything is built.
    // Neither picking the top score nor calling it small is a verdict.
    const intake = requiresIntake(catalogue, { request: options.request, family: options.family ?? null, verb: options.verb ?? null })
    const verdict = intake.required
      ? "intake required"
      : !match.selected
        ? "unrouted: no plan matched"
        : campaignRequired
          ? "campaign required"
          : "multi-station work plan required"
    // The nearest misses, so an unrouted request is actionable instead of a
    // dead end. Scored on artifact family and verb alone, which is what is left
    // when no signal phrase hit.
    // No "nearest plan" suggestion here, deliberately. The first attempt scored
    // word overlap against each plan's useWhen prose and answered "the bank sync
    // is broken" with `new-website`, which is worse than silence: a confident
    // wrong pointer gets followed. Signals are exact phrases, so when none hit
    // there is genuinely no ranking to offer, and the honest output is the list
    // of all plans with what each decides.

    // The verdict is recorded so a second session routing the same message is
    // held to it; the record's path is printed so the handoff can quote it.
    const firstStation = intake.required ? intake.plan.stations[0]?.id ?? null : match.selected?.plan.stations[0]?.id ?? null
    const recorded = recordRoute(projectRoot, { request: options.request, verdict, planId: intake.required ? intake.plan.id : match.selected?.planId ?? null, firstStation, candidates: match.candidates, bin: process.argv[1] })
    return console.log(JSON.stringify({
      request: options.request,
      routeRecord: recorded.path,
      // A handoff quotes the match instead of inferring it from an unchanged mtime (review 6e77a816).
      routeRecorded: { repeated: recorded.repeated, bin: recorded.record.bin, at: recorded.record.at },
      recipe: intake.required ? "task.problem_intake" : match.selected?.plan.recipe ?? null,
      context: routeContext(intake.required ? "task.problem_intake" : match.selected?.plan.recipe ?? null, { request: options.request, projectName: basename(projectRoot) }),
      ...(intake.required ? { intake: { planId: intake.plan.id, because: intake.because, stations: intake.plan.stations.map((station) => station.id), nextStep: `desyium plan work <work-id> --plan ${intake.plan.id} --request "<the message verbatim>" --goal "<what must be true when every problem is routed>" --succeeds-when "<one criterion that can be judged true or false>"` } } : {}),
      ...(match.selected || intake.required ? {} : {
        nextStep: "No signal phrase matched, so no plan was selected and none is being guessed at. Run desyium plan list, read what each plan decides, and pass --plan <id>. An unrouted request is NOT a small one: the router failing to recognise the words is not evidence that the work is minor, and treating it as a single-station correction is how a week-long outage got built by hand with no stations.",
      }),
      productEntry: inspectCommonProductEntry(projectRoot, { request: options.request,
        assessment: typeof options.assessment === "string" ? await readJson(resolve(options.assessment)) : null }),
      selected: match.selected ? { planId: match.selected.planId, score: match.selected.score, matchedSignals: match.selected.matchedSignals, stations: match.selected.plan.stations.map((station) => station.id) } : null,
      candidates: match.candidates,
      ambiguous: match.ambiguous,
      // A request that matches no multi-station plan is a single-station
      // correction, which is the only case allowed to skip the work ledger.
      verdict,
      ...(campaignRequired
        ? {
            campaign: {
              legs: campaign.legs.map((leg) => ({ order: leg.order, planId: leg.planId, becauseOf: leg.becauseOf })),
              uncovered: campaign.uncovered,
              totalStations: campaign.legs.reduce((sum, leg) => sum + (catalogue.workPlans?.find((plan) => plan.id === leg.planId)?.stations?.length ?? 0), 0),
              reason: `The selected plan covers ${match.selected.plan.stations.length} station(s), but this request needs ${campaign.legs.length} legs to reach production. Running the selected plan alone would answer part of the request and report it done.`,
              next: `desyium campaign route --request ${JSON.stringify(options.request)}`,
            },
          }
        : {}),
    }, null, 2))
  }

  if (subject === "work") {
    const requestedId = rest[0]
    if (typeof options.request !== "string") throw new Error("plan work requires --request.")
    if (typeof options.goal !== "string") throw new Error("plan work requires --goal stating what must be true when the work is done. A request is what the user said; a goal is what must be true afterwards.")
    const goal = buildGoal({
      outcome: options.goal,
      audience: typeof options.audience === "string" ? options.audience : null,
      succeedsWhen: splitOn(options["succeeds-when"]),
      failsIf: splitOn(options["fails-if"]),
      outOfScope: splitOn(options["out-of-scope"]),
    })
    const explicit = typeof options.plan === "string" ? (catalogue.workPlans ?? []).find((entry) => entry.id === options.plan) : null
    if (typeof options.plan === "string" && !explicit) throw new Error(`Unknown work plan: ${options.plan}. Run desyium plan list.`)
    const match = explicit ? { plan: explicit } : selectWorkPlan(catalogue, { request: options.request, family: options.family ?? null, verb: options.verb ?? null }).selected
    if (!match) throw new Error(`No multi-station work plan matches this request. If it is genuinely one station, compile the operation packet directly. Otherwise pass --plan <id> from desyium plan list.`)
    // The catalogue is what opts this call into the creation-time intake
    // guard. --intake-proof names a problem-intake ledger whose problem-route
    // station is closed; it is read from disk rather than trusted, so the flag
    // cannot assert a split that never happened.
    let intakeProof = null
    if (typeof options["intake-proof"] === "string") {
      const prior = await loadIntakeProofLedger(options["intake-proof"])
      intakeProof = intakeProofFrom(prior, options["intake-proof"])
    }
    // One naming scheme: <prefix>-<subject>-<yyyymmdd>. Left out, the id is
    // generated from --subject or the plan; a new id that breaks it is refused.
    const id = resolvePlanName(projectRoot, requestedId, { subject: typeof options.subject === "string" ? options.subject : match.plan.id, kind: "work plan" })
    const ledger = buildWorkPlanLedger({ id, plan: match.plan, request: options.request, goal, catalogue, intakeProof })
    // The route the ledger was opened under travels with it, so a later
    // session reads the recipe and blocks off the ledger, not off memory.
    ledger.route = { recipe: match.plan.recipe ?? null, ...routeContext(match.plan.recipe ?? null, { request: options.request, projectName: basename(projectRoot) }), bin: process.argv[1], at: ledger.openedAt }
    const path = await saveWorkPlanLedger(projectRoot, ledger, { force: Boolean(options.force) })
    return console.log(JSON.stringify({ path, ...summarizeLedger(ledger), route: ledger.route, goalDetail: ledger.goal, stations: ledger.stations.map(({ order, id: stationId, principleStation, artifact, responsibility, command, exit, gate }) => ({ order, id: stationId, principleStation, artifact, responsibility, command, exit, gate })) }, null, 2))
  }

  // Every closed station in the project, held against the artifact it claimed.
  // A whole-project sweep rather than a per-station check, because the question
  // the user actually asks is "is any of this real", and answering it one
  // station at a time is how 12 unproduced artifacts went unnoticed across two
  // projects for a week.
  if (subject === "audit") {
    // The shared-system index row is the shared system's own record, so its
    // check reports here, where ledger commands already run from a memory-only
    // root; doctor needs a consumer project and could not reach it from the
    // shared-system cwd (review 9c2d3617).
    const sharedSystemRow = await inspectSharedSystemRow()
    const ledgers = await loadWorkPlanLedgers(projectRoot)
    const findings = []
    let closed = 0
    let checkable = 0
    for (const ledger of ledgers) {
      for (const station of ledger.stations ?? []) {
        if (station.status !== "complete") continue
        closed += 1
        // The station carries no planId of its own; the exemption for the
        // system-repair observation stations keys on it, so the audit read
        // blast-radius as unproduced while the close had passed.
        const report = await inspectArtifactEvidence(projectRoot, { ...station, planId: ledger.planId })
        if (!report.checkable) continue
        checkable += 1
        if (!report.satisfied) {
          findings.push({ work: ledger.id, station: station.id, artifact: report.artifact, expectedAt: report.home, writtenBy: report.owner, reason: report.reason })
        }
      }
    }
    return console.log(JSON.stringify({ closedStations: closed, checkable, unproduced: findings.length, findings, sharedSystemRow }, null, 2))
  }

  // Everything in the project that may be worked right now, so several pieces
  // run at once: every runnable station in every open ledger, every campaign
  // leg that may open for planning while earlier legs build, and every question
  // work with questions that can be dispatched in the background. A session
  // that reads only `position` sees one station and waits on it.
  if (subject === "ready") {
    const only = rest[0] ?? null
    const campaigns = await loadCampaigns(projectRoot)
    const ledgers = (await loadWorkPlanLedgers(projectRoot)).map((entry) => withStationKinds(entry, catalogue)).filter((entry) => !only || entry.id === only)
    const stations = []
    for (const entry of ledgers) {
      const summary = summarizeLedger(entry)
      if (summary.finished) continue
      const campaign = campaigns.find((row) => (row.legs ?? []).some((leg) => leg.workId === entry.id)) ?? null
      const waitsFor = foundationBlockers(campaign, entry.id)
      for (const row of readyStations(entry)) {
        const blockedByFoundation = waitsFor.length && row.kind && row.kind !== "plan"
        stations.push({ work: entry.id, station: row.id, kind: row.kind, gate: row.gate, ...(blockedByFoundation ? { waitsForLegs: waitsFor } : { runnable: true }) })
      }
    }
    // Each leg and question work is put through the admission check of the
    // command ready names, so what it lists as open is what those commands
    // accept; the rest is listed as held with its blocker.
    const allLedgers = only ? [] : await loadWorkPlanLedgers(projectRoot)
    const legs = only ? [] : campaigns.flatMap((campaign) => (campaign.legs ?? []).filter((leg) => leg.status === "pending").map((leg) => {
      const auth = authorizeLeg(campaign, leg.planId, { forPlanning: true })
      const admission = legAdmission(campaign, leg, { catalogue, ledgers: allLedgers })
      if (!admission.admitted) return { campaign: campaign.id, leg: leg.planId, intent: Boolean(leg.intent), held: admission.blocker }
      const proof = admission.intakeProof ? ` --intake-proof ${admission.intakeProof}` : ""
      return { campaign: campaign.id, leg: leg.planId, intent: Boolean(leg.intent), planningOnly: auth.planningOnly,
        open: leg.intent ? `desyium plan work <id> --plan ${leg.planId}${proof} ... then desyium campaign start ${campaign.id} --leg ${leg.planId} --work <id>` : `desyium campaign intent ${campaign.id} --leg ${leg.planId} --intent "..." first` }
    }))
    const questionWorks = []
    if (!only) {
      const { readdir: readDirectory } = await import("node:fs/promises")
      const dir = resolve(projectRoot, ".desyium", "question-workflow")
      const names = (await exists(dir)) ? (await readDirectory(dir)).filter((name) => name.endsWith(".json")) : []
      const { dispatchPlan } = await import("../lib/question-workflow-next.mjs")
      const { readRunningWorkers, MAX_CONCURRENT_WORKERS } = await import("../lib/question-workflow-runner.mjs")
      const markers = readRunningWorkers(resolve(dir, "active"))
      for (const name of names) {
        const workId = name.replace(/\.json$/, "")
        let work = null
        try { work = readQuestionWork(projectRoot, workId) } catch { continue }
        if (!work?.graph) continue
        const { dispatchHold } = await import("../lib/question-workflow-store.mjs")
        const hold = dispatchHold(projectRoot, work)
        if (hold) { questionWorks.push({ work: workId, held: hold }); continue }
        let plan = null
        try { plan = dispatchPlan(work, { running: markers.filter((m) => m.workId === workId).map((m) => ({ id: m.questionId ?? "map-review", phase: m.phase })), cap: Math.max(0, (Number(process.env.DESYIUM_MAX_WORKERS) || MAX_CONCURRENT_WORKERS) - markers.filter((m) => m.workId !== workId).length) }) } catch { continue }
        if (plan.dispatch.length || plan.running.length) questionWorks.push({ work: workId, dispatch: plan.dispatch.map((row) => row.id), running: plan.running, start: plan.dispatch.length ? `desyium question dispatch ${workId} --cwd ${JSON.stringify(projectRoot)} --execute` : null })
      }
    }
    // The blueprint's own work for a mapped project: each open stage to
    // decide and each decided part to build (lib/product-map-blueprint.mjs).
    let blueprint = null
    if (!only) {
      try {
        const { readProductBlueprint } = await import("../lib/product-map-blueprint.mjs")
        const read = readProductBlueprint(projectRoot, { mirror: false })
        if (read.report) {
          const work = read.work
          blueprint = { mapRevision: read.mapRevision, complete: work.complete,
            decide: work.decide.map((row) => ({ stage: row.stage, undecided: row.open + row.waiting + row.proposed, start: row.command })),
            build: work.build.filter((row) => row.ready).map((row) => ({ nodeId: row.nodeId, title: row.title, reason: row.reason })),
            buildHeld: work.build.filter((row) => !row.ready).length, assumed: work.review[0]?.assumed ?? 0,
            ...(work.system ? { system: true, design: (work.design ?? []).filter((row) => row.ready).map((row) => ({ pageId: row.pageId, title: row.title })),
              remove: (work.remove ?? []).map((row) => ({ nodeId: row.nodeId, path: row.path, title: row.title, files: row.files })),
              rework: work.build.filter((row) => row.ready && row.kind === "rework").map((row) => ({ nodeId: row.nodeId, path: row.path, files: row.files ?? [] })),
              record: "desyium product blueprint realize --element <path> --files <file,...> (or --removed)" } : {}) }
        }
      } catch { blueprint = null }
    }
    const runnable = stations.filter((row) => row.runnable)
    return console.log(JSON.stringify({ runnable: runnable.length, stations, ...(blueprint ? { blueprint } : {}), legsOpenForPlanning: legs.filter((row) => !row.held), legsHeld: legs.filter((row) => row.held),
      questionWorks: questionWorks.filter((row) => !row.held), questionWorksHeld: questionWorks.filter((row) => row.held),
      how: "Work every runnable station and start every question dispatch now; none of them waits for another. A check runs beside the work; what it finds that planning should have decided is recorded with desyium plan miss, not solved inside the check." }, null, 2))
  }

  if (["show", "station", "complete", "intent", "position", "items", "item", "rejected", "provisional", "artifact", "approach", "evaluate", "review", "extend", "miss"].includes(subject)) {
    const id = rest[0]
    if (!id) throw new Error(`plan ${subject} requires a work ledger id.`)
    // Kinds come from the catalogue, so a ledger opened before they existed
    // gets the same rule about checks as one opened today.
    const ledger = withStationKinds(await loadWorkPlanLedger(projectRoot, id), catalogue)
    if (!ledger) throw new Error(`Work plan ledger is missing: ${id}. Run desyium plan work ${id} --request "...".`)

    if (subject === "show") return console.log(JSON.stringify({ path: workPlanLedgerPath(projectRoot, id), ...ledger }, null, 2))

    // The method for ONE station, written before it runs. The leg already
    // carries a paragraph covering four to thirteen stations, which is where
    // "we will decide that later" hides.
    if (subject === "intent") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      if (typeof options.intent !== "string") throw new Error(`plan intent requires --intent stating what station ${stationId} will actually do here.`)
      const next = recordStationIntent(ledger, stationId, options.intent, { because: typeof options.because === "string" ? options.because : null })
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      const station = next.stations.find((entry) => entry.id === stationId)
      return console.log(JSON.stringify({ workId: id, station: stationId, intent: station.intent, revisions: station.revisions.length }, null, 2))
    }

    // A station covering many things, broken into the things. "Build the
    // widgets" closed on one sentence whether it meant three or twenty.
    // A gate the user failed keeps the station open and keeps what they said.
    // A check found something planning should have decided. Record it against
    // that planning station instead of deciding it inside the check.
    if (subject === "miss") {
      if (typeof options.station !== "string") throw new Error("plan miss requires --station <the station that found it>.")
      if (typeof options["missed-by"] !== "string") throw new Error("plan miss requires --missed-by <the plan station that should have decided it>.")
      const next = recordPlanningMiss(ledger, { foundBy: options.station, missedBy: options["missed-by"], finding: options.finding, actor: process.env.DESYIUM_ACTOR ?? null })
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      return console.log(JSON.stringify({ workId: id, planningMisses: next.planningMisses.length, recorded: next.planningMisses.at(-1),
        next: `Revise ${options["missed-by"]}'s decision for this scope (desyium plan intent ${id} --station ${options["missed-by"]} --intent "..." --because "..."); the rest of the build carries on. The goal close will ask which improvement makes planning catch this next time.` }, null, 2))
    }

    if (subject === "rejected") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      const next = recordGateFeedback(ledger, stationId, options.verdict)
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      const station = next.stations.find((entry) => entry.id === stationId)
      return console.log(JSON.stringify({ workId: id, station: stationId, status: station.status, rejections: station.gateFeedback.length }, null, 2))
    }

    // A gate the user has not judged yet does not stop the build. The direction
    // the brief's own goals imply is recorded by name, the stations after it
    // run, and the gate is collected into the end review still owed to them.
    if (subject === "provisional") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      const next = decideStationProvisionally(ledger, stationId, { direction: options.direction, because: options.because, decidedBy: options["decided-by"] })
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      return console.log(JSON.stringify(reportPosition(next), null, 2))
    }

    // The four phases. Each refuses to run before the one it answers to.
    if (["approach", "evaluate", "review", "extend"].includes(subject)) {
      // A finding is one sentence, and a sentence contains semicolons. The
      // separator for several findings is a repeated flag, which the parser
      // already refuses, so findings are given one at a time — the right
      // shape anyway, since each is a separate thing that must change.
      const oneFinding = (value) => (typeof value === "string" && value.trim() ? [value.trim()] : [])
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      const because = typeof options.because === "string" ? options.because : null
      // A station bound to question work takes its phases from the accepted
      // answers; the recorders refuse a phase whose answers are missing or
      // rejected. Loaded here the same way `complete` loads it.
      const boundStation = ledger.stations.find((entry) => entry.id === stationId)
      const questionWork = boundStation?.questionWork ? readQuestionWork(projectRoot, boundStation.questionWork.id) : null
      let next
      if (subject === "approach") {
        next = recordStationPlan(ledger, stationId, {
          approach: options.approach,
          touches: splitOn(options.touches),
          excludes: splitOn(options.excludes),
          checks: splitOn(options.checks),
          wrongIf: options["wrong-if"],
        }, { because, questionWork })
      } else if (subject === "evaluate") {
        next = recordPlanEvaluation(ledger, stationId, { examined: options.examined, findings: oneFinding(options.finding), verdict: options.verdict, verdictBecause: because }, { questionWork })
      } else if (subject === "review") {
        // --check "<the plan's check>=<what was observed>", given once per
        // check. Not semicolon-separated: an observation is a sentence and
        // sentences contain semicolons, which is the same defect that split
        // principle prose into half-rules.
        const checkPairs = Array.isArray(options.check) ? options.check : typeof options.check === "string" ? [options.check] : []
        const againstChecks = checkPairs.map((entry) => { const [check, ...rest] = entry.split("="); return { check: check.trim(), result: rest.join("=").trim() } })
        next = recordBuildReview(ledger, stationId, { attempted: options.attempted, againstChecks, findings: oneFinding(options.finding), verdict: options.verdict, actor: typeof options.actor === "string" ? options.actor : null, recordedBy: "desyium plan review", verdictBecause: because }, { questionWork })
      } else {
        const disposition = options.taken ? "taken" : options.deferred ? "deferred" : null
        if (!disposition) throw new Error("plan extend requires --taken (bring it into this station now) or --deferred (record it as owed).")
        next = recordScopeExtension(ledger, stationId, { item: options.item, because, disposition })
      }
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      return console.log(JSON.stringify(summarizeCycle(next.stations.find((entry) => entry.id === stationId)), null, 2))
    }

    // What this station produced, named so a reader can open it.
    if (subject === "artifact") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      const next = recordStationArtifact(ledger, stationId, { path: options.path, claim: options.claim })
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      return console.log(JSON.stringify(next.stations.find((entry) => entry.id === stationId).artifacts, null, 2))
    }

    if (subject === "items") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      if (typeof options.items !== "string") throw new Error('plan items requires --items naming them, separated with ";".')
      const next = recordStationItems(ledger, stationId, options.items.split(";"))
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      return console.log(JSON.stringify(summarizeLedger(next).items, null, 2))
    }

    if (subject === "item") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      if (typeof options.item !== "string") throw new Error("plan item requires --item naming which one closed.")
      const next = completeStationItem(ledger, stationId, options.item, { evidence: options.evidence })
      await saveWorkPlanLedger(projectRoot, next, { force: true })
      return console.log(JSON.stringify(summarizeLedger(next).items, null, 2))
    }

    // Where the work is, written for someone who was not here. Progress counts
    // say how far; this says what has not been decided, which is the thing a
    // reader needs before judging a rendered result.
    if (subject === "position") {
      const campaigns = await loadCampaigns(projectRoot)
      const campaign = campaigns.find((entry) => (entry.legs ?? []).some((leg) => leg.workId === id)) ?? null
      return console.log(JSON.stringify(reportPosition(ledger, { campaign }), null, 2))
    }

    if (subject === "station") {
      const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
      if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
      const authorization = authorizeStation(ledger, stationId)
      const principles = authorization.station
        ? resolvePrincipleContext({ station: authorization.station.principleStation, artifact: authorization.station.artifact }, principleCatalogue)
        : null
      const payload = { workId: id, planId: ledger.planId, ...authorization, principles }
      if (!authorization.authorized) {
        console.log(JSON.stringify(payload, null, 2))
        throw new Error(authorization.reason)
      }
      return console.log(JSON.stringify(payload, null, 2))
    }

    const stationId = typeof options.station === "string" ? options.station : summarizeLedger(ledger).nextStation
    if (!stationId) throw new Error(`Work plan ${id} has no pending station.`)
    const goalMet = options["goal-met"] ? true : options["goal-unmet"] ? false : null
    // A build opened while its intake route waited on the user is judged
    // only after that verdict (intakeProofFrom, lib/work-plan.mjs).
    if (goalMet !== null && ledger.intakeProof?.status === "awaiting-user") assertIntakeRouteSettled(ledger, await loadWorkPlanLedger(projectRoot, ledger.intakeProof.workId))
    // The station's claim is checked against what Desyium can actually prove,
    // so "I thought about it" no longer closes a station the project failed.
    // Ledgers routed from authoritative project memory need not be a Vue
    // consumer. Absence is distinct from corrupt existing config: a station
    // whose principle station Desyium declares unprovable gains nothing from a
    // consumer workflow, so it closes without one. Measured 2026-10-20 on the
    // A live project's intake: problem-extent, fully cycled, refused with "No
    // desyium.config.json" because this guard named only system-repair while
    // every problem-intake station is planning-intake, already in
    // UNPROVABLE_STATIONS. Any other station still needs the real workflow.
    const closingStation = ledger.stations.find((entry) => entry.id === stationId)
    const unprovable = ledger.planId === "system-repair" || UNPROVABLE_STATIONS.has(closingStation?.principleStation)
    const workflow = unprovable && !await findConfig(projectRoot)
      ? null : inspectWorkflow(await collectWorkflowEvidence())
    // A deciding station closes against its comparison. The selection defaults
    // to the station's own id, so the common case needs no extra flag and the
    // record still names which comparison produced the decision.
    // The paths the station claims are checked against the filesystem here,
    // because the library has no business reading the disk.
    const claimed = (ledger.stations.find((entry) => entry.id === stationId)?.artifacts ?? []).map((item) => item.path)
    const missingArtifacts = []
    for (const claimedPath of claimed) {
      if (!await exists(resolve(projectRoot, claimedPath))) missingArtifacts.push(claimedPath)
    }
    const selectionId = typeof options.selection === "string" ? options.selection : stationId
    const selection = await loadSelection(projectRoot, selectionId)
    // The station's own principle route, resolved here rather than trusted. A
    // station naming a principleStation proved nothing about whether anyone
    // read it: 0 of 113 recorded station closures across two projects carried
    // an invariant. A station with no resolvable route is not blocked by this.
    const station = ledger.stations.find((entry) => entry.id === stationId)
    let principleContext = null
    if (station?.principleStation) {
      try {
        principleContext = resolvePrincipleContext(
          { station: station.principleStation, artifact: station.artifact },
          await loadPrinciples(projectRoot),
        )
      } catch {
        principleContext = null
      }
    }
    const asList = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]).filter((entry) => typeof entry === "string")
    // Cited ids may come repeated or as one "a; b" / "a, b" list; ids never
    // contain either separator, so both forms mean the same thing. Sentences
    // (invariants, rejection checks) keep asList, since theirs may.
    const asIds = (value) => asList(value).flatMap((entry) => entry.split(/[;,]/)).map((entry) => entry.trim()).filter(Boolean)
    // Did the artifact this station exists to build actually land where Desyium
    // writes that kind of artifact? a live project's logic-contract station closed with
    // its nine contracts in a markdown file while .desyium/business-logic/ did
    // not exist, which no check could see.
    const artifactEvidence = station ? await inspectArtifactEvidence(projectRoot, { ...station, planId: ledger.planId, declined: options.declined ?? station.declined }) : null
    // Improvements are cited by id, and the id has to exist in the bin. A
    // made-up id would let the goal close on an answer nobody can read.
    // Rules checked here against disk are handed to completeStation rather
    // than thrown, so they are reported beside every other unmet rule.
    const inputRefusals = []
    const citedImprovements = asIds(options.improvement)
    if (citedImprovements.length) {
      const { readImprovements } = await import("../lib/improvements.mjs")
      const known = new Set([...readImprovements(projectRoot, { includeShared: true }), ...readImprovements(projectRoot, { shared: true })].map((row) => row.id))
      const unknown = citedImprovements.filter((improvementId) => !known.has(improvementId))
      if (unknown.length) inputRefusals.push(`--improvement ${unknown.join(", ")} is not in the improvement bin. File it first with desyium improve propose, then cite the id it prints.`)
    }
    // A waived failure names the open issue that records it, read from the
    // issue registers rather than trusted, so the waiver lapses when the issue
    // is fixed and the same defect waived in three ledgers is one queue entry.
    const waivedIssues = asIds(options["waive-issue"])
    if (waivedIssues.length) {
      const { readProjectIssues, OPEN_ISSUE_STATES } = await import("../lib/project-issues.mjs")
      const issues = new Map([...readProjectIssues(projectRoot, { includeShared: true }), ...readProjectIssues(projectRoot, { shared: true })].map((row) => [row.id, row]))
      for (const issueId of waivedIssues) {
        const issue = issues.get(issueId)
        if (!issue) inputRefusals.push(`--waive-issue ${issueId} is not in the issue register. Report the failure with desyium issue report, then cite the id it prints.`)
        else if (!OPEN_ISSUE_STATES.has(issue.status)) inputRefusals.push(`--waive-issue ${issueId} is ${issue.status}, not open. A fixed issue no longer excuses the failure: rerun the proof, or reopen the issue with new evidence.`)
      }
    }
    // A blocker is deferred only to a later leg of this ledger's campaign that
    // actually runs the blocking station.
    const deferSpecs = asIds(options["defer-blocker"])
    const deferredBlockers = deferSpecs.length
      ? resolveBlockerDeferrals(ledger, (await loadCampaigns(projectRoot)).find((entry) => (entry.legs ?? []).some((leg) => leg.workId === id)) ?? null, catalogue, deferSpecs)
      : []
    // The blueprint gate: a station that builds the product waits until every
    // decision the product needs is made in its published map (the owner,
    // 2026-12-16: "you first need to design every part of the house on paper
    // before you can start building it"). Without a map, only plans that
    // create product are held; a correction on an unmapped site goes ahead.
    let blueprintGate = null
    if (station?.kind === "build" && !options.declined && !options.reopen) {
      const { readProductBlueprint, blueprintRefusal } = await import("../lib/product-map-blueprint.mjs")
      let read = null
      try { read = readProductBlueprint(projectRoot, { mirror: true }) } catch { read = null }
      const createsProduct = Boolean((catalogue.workPlans ?? []).find((plan) => plan.id === ledger.planId)?.createsProduct)
      if (read?.report || createsProduct) blueprintGate = { mapRevision: read?.mapRevision ?? null, totals: read?.report?.totals ?? null, refusal: blueprintRefusal(read?.report ?? null, stationId) }
    }
    // A station that carries out a step of the system builder closes only when
    // the published system blueprint shows that step done (and, for a build
    // step, every element of its stage realised at its current contract).
    if (station?.systemStep && !options.declined && !options.reopen) {
      const { readProductBlueprint, systemStepRefusal } = await import("../lib/product-map-blueprint.mjs")
      let read = null
      try { read = readProductBlueprint(projectRoot, { mirror: false }) } catch { read = null }
      const refusal = systemStepRefusal(read, station.systemStep, stationId)
      blueprintGate = { mapRevision: read?.mapRevision ?? null, totals: read?.report?.totals ?? null, systemStep: station.systemStep, refusal: refusal ?? blueprintGate?.refusal ?? null }
    }
    const closeOptions = {
      blueprintGate,
      blueprintWaiver: typeof options["blueprint-waiver"] === "string" ? options["blueprint-waiver"] : null,
      inputRefusals,
      waivedIssues,
      deferredBlockers,
      unfinishedFoundation: foundationBlockers((await loadCampaigns(projectRoot)).find((entry) => (entry.legs ?? []).some((leg) => leg.workId === id)) ?? null, id),
      improvements: citedImprovements,
      ownerSearch: { existing: asList(options["existing-owner"]), none: typeof options["no-existing-owner"] === "string" ? options["no-existing-owner"] : null },
      improvementScan: typeof options["improvement-scan"] === "string" ? options["improvement-scan"] : null,
      questionWork: station?.questionWork ? readQuestionWork(projectRoot, station.questionWork.id) : null,
      bindingRequirement: inspectProductBindingRequirement(projectRoot),
      ...(station?.questionWork ? resolveWorkProductBoundary(projectRoot, readQuestionWork(projectRoot, station.questionWork.id), { boundary: "station-close" }) : {}),
      outcomeProofs: station?.questionWork ? await loadCurrentOutcomeProofs(projectRoot, readQuestionWork(projectRoot, station.questionWork.id)) : {},
      evidence: options.evidence,
      selection,
      gateConfirmed: Boolean(options["gate-confirmed"]),
      gateVerdict: typeof options["gate-verdict"] === "string" ? options["gate-verdict"] : null,
      workflow,
      override: typeof options["evidence-override"] === "string" ? options["evidence-override"] : null,
      declined: typeof options.declined === "string" ? options.declined : null,
      reopen: typeof options.reopen === "string" ? options.reopen : null,
      missingArtifacts,
      goalMet,
      goalVerdict: typeof options["goal-verdict"] === "string" ? options["goal-verdict"] : null,
      principleContext,
      artifactEvidence,
      principles: {
        appliedInvariants: asList(options["applied-invariant"]),
        rejectionChecks: asList(options["rejection-check"]),
        // A structured check or judgement condition is answered by its result, not by quoting it.
        conditionResults: [options["condition-result"]].flat().filter((entry) => typeof entry === "string").map((entry) => {
          const split = entry.indexOf(":")
          if (split < 1) throw new Error(`--condition-result takes "<condition id>: <what the run observed>", not ${JSON.stringify(entry)}`)
          return { id: entry.slice(0, split).trim(), result: entry.slice(split + 1).trim() }
        }),
      },
      answers: {
        satisfies: typeof options["answer-satisfies"] === "string" ? options["answer-satisfies"] : null,
        shortfall: typeof options["answer-shortfall"] === "string" ? options["answer-shortfall"] : null,
        failsAgainst: typeof options["answer-failsAgainst"] === "string" ? options["answer-failsAgainst"] : options["answer-fails-against"],
        nextWorth: typeof options["answer-nextWorth"] === "string" ? options["answer-nextWorth"] : options["answer-next-worth"],
      },
    }
    // --check runs every closing rule and records nothing, so the whole list
    // of what is still owed can be answered before the real close.
    if (options.check) {
      try {
        completeStation(ledger, stationId, closeOptions)
      } catch (error) {
        console.log(JSON.stringify({ workId: id, station: stationId, ready: false, unmet: error.refusals ?? [error.message] }, null, 2))
        process.exitCode = 1
        return
      }
      return console.log(JSON.stringify({ workId: id, station: stationId, ready: true, unmet: [] }, null, 2))
    }
    const next = completeStation(ledger, stationId, closeOptions)
    await saveWorkPlanLedger(projectRoot, next, { force: true })
    console.log(JSON.stringify(summarizeLedger(next), null, 2))
    // Asked at every close, not only the last: the moment a station ends is
    // when the friction it hit is still remembered.
    console.error(`Improvement bin: if ${stationId} showed a way Dysium could have saved time, planned better or been used more fully, file it now with desyium improve propose (--shared when Dysium itself should change). Open improvements: desyium improve list.`)
    return
  }

  throw new Error("plan requires list, route, work, show, station, items, item, position, audit, intent, provisional, rejected, or complete.")
}

// The comparison behind a decision, built one candidate at a time so the
// alternatives are written while they are still live options rather than
// reconstructed afterwards to justify the one that was always going to win.
const selectCommand = async () => {
  // A selection belongs to the station that asks for it, so it lives wherever
  // that station's ledger lives. plan complete in a memory-only ledger root
  // (no package.json) told the caller to run select choose, and select then
  // refused with "No package.json found": the station could not close. The
  // same exemption plan has: a root holding .desyium/work is a ledger root.
  if (!(await exists(resolve(requestedRoot, ".desyium", "work")))) await prepareConsumerProject()
  const splitList = (value) => (typeof value === "string" ? value.split(";").map((entry) => entry.trim()).filter(Boolean) : [])

  if (subject === "list") {
    const dir = resolveInside(projectRoot, ".desyium/selection")
    const names = await exists(dir) ? (await readdir(dir)).filter((name) => name.endsWith(".json")) : []
    const all = await Promise.all(names.map((name) => loadSelection(projectRoot, name.replace(/\.json$/, ""))))
    return console.log(JSON.stringify(all.filter(Boolean).map(summarizeSelection), null, 2))
  }

  const id = rest[0]
  if (!id) throw new Error(`select ${subject ?? ""} requires a selection id.`)

  if (subject === "show") {
    const selection = await loadSelection(projectRoot, id)
    if (!selection) throw new Error(`No selection ${id}. Open one with desyium select open ${id} --decision "..." --criterion "..."`)
    return console.log(JSON.stringify({ ...summarizeSelection(selection), errors: validateSelection(selection, { requireClosed: Boolean(selection.chosen) }) }, null, 2))
  }

  if (subject === "open") {
    if (await loadSelection(projectRoot, id)) throw new Error(`Selection ${id} already exists. Add candidates to it rather than reopening it.`)
    if (typeof options.decision !== "string") throw new Error("select open requires --decision stating what is being decided.")
    const criteria = splitList(options.criterion)
    if (!criteria.length) throw new Error('select open requires --criterion, stated before the candidates so the criteria do not end up describing the winner. Separate several with ";".')
    const draft = buildSelectionDraft({ id, decision: options.decision, station: typeof options.station === "string" ? options.station : null, criteria })
    await saveSelection(projectRoot, draft)
    return console.log(JSON.stringify(summarizeSelection(draft), null, 2))
  }

  if (subject === "candidate") {
    const selection = await loadSelection(projectRoot, id)
    if (!selection) throw new Error(`No selection ${id}. Open one first.`)
    if (selection.chosen) throw new Error(`Selection ${id} is already closed on ${selection.chosen}. Adding a candidate now would be arguing against a decision already recorded as made.`)
    if (typeof options.id !== "string") throw new Error("select candidate requires --id naming the candidate.")
    const candidate = buildCandidate({
      id: options.id,
      name: typeof options.name === "string" ? options.name : options.id,
      whatItIs: options["what-it-is"],
      strongestCase: options["strongest-case"],
      setAsideBecause: typeof options["set-aside"] === "string" ? options["set-aside"] : null,
      taught: typeof options.taught === "string" ? options.taught : null,
      evidence: splitList(options.evidence),
    })
    const next = { ...selection, candidates: [...selection.candidates.filter((entry) => entry.id !== candidate.id), candidate] }
    await saveSelection(projectRoot, next)
    return console.log(JSON.stringify(summarizeSelection(next), null, 2))
  }

  if (subject === "round") {
    const selection = await loadSelection(projectRoot, id)
    if (!selection) throw new Error(`No selection ${id}. Open one first.`)
    if (selection.chosen) throw new Error(`Selection ${id} is already closed on ${selection.chosen}.`)
    const round = buildRound({
      asked: options.asked,
      searched: options.searched,
      found: options.found,
      beatIncumbent: Boolean(options["beat-incumbent"]),
    })
    const next = { ...selection, rounds: [...(selection.rounds ?? []), round] }
    await saveSelection(projectRoot, next)
    return console.log(JSON.stringify(summarizeSelection(next), null, 2))
  }

  if (subject === "choose") {
    const selection = await loadSelection(projectRoot, id)
    if (!selection) throw new Error(`No selection ${id}.`)
    if (typeof options.candidate !== "string") throw new Error("select choose requires --candidate.")
    const next = chooseCandidate(selection, options.candidate, { verdict: options.verdict })
    await saveSelection(projectRoot, next)
    return console.log(JSON.stringify(summarizeSelection(next), null, 2))
  }

  throw new Error("select requires open, candidate, round, choose, show, or list.")
}

// Desyium is four tools in one package. Without this, a router asking "what do
// I need right now" had a flat list of 53 commands to choose from, and every
// instruction competed with every other — which is the scope problem the user
// identified, in the package rather than in the router.
const scopeCommand = () => {
  if (typeof options.of === "string") {
    const scope = commandScope(options.of)
    if (!scope) throw new Error(`No scope claims "${options.of}". Run desyium scope to see the four.`)
    console.log(JSON.stringify({ command: `desyium ${options.of}`, scope, title: SCOPES[scope].title, purpose: SCOPES[scope].purpose }, null, 2))
    return
  }
  const report = renderScopeReport(rest[0] ?? subject ?? null)
  if (options.json) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  for (const scope of report.scopes) {
    console.log(`\n${scope.title}  (desyium scope ${scope.id})`)
    console.log(`  ${scope.purpose}\n`)
    for (const entry of scope.commands) console.log(`  ${entry.command.padEnd(24)} ${entry.for}`)
  }
  if (report.otherScopes.length) {
    console.log("\nAlso available:")
    for (const other of report.otherScopes) console.log(`  desyium scope ${other.id.padEnd(10)} ${other.title}`)
  }
}

const principlesCommand = async () => {
  if (subject === "intake" || subject === "promote") {
    const id = rest[0]
    if (!id) throw new Error(`principles ${subject} requires an id.`)
    const route = buildPrincipleRoute({
      id,
      station: options.station,
      artifact: options.artifact,
      section: options.section,
      invariant: options.invariant,
      rejection: options.rejection,
      prompt: options.prompt,
    })
    if (subject === "intake") return console.log(JSON.stringify(route, null, 2))
    const result = await promotePrincipleRoute(route, { force: Boolean(options.force), scope: options.scope ?? "user", projectRoot })
    console.log(JSON.stringify({ id: result.route.id, path: result.path, stations: result.route.stations, artifacts: result.route.artifacts }, null, 2))
    return
  }
  const catalogue = await loadPrinciples(projectRoot)
  const errors = validatePrinciples(catalogue)
  if (errors.length) throw new Error(errors.join("\n"))
  if (subject === "for") {
    const set = governing(rest[0] ?? "", catalogue, { when: splitIds(typeof options.when === "string" ? [options.when] : []) })
    return console.log(options.json ? JSON.stringify(set, null, 2) : `${rulesAsText(set)}`)
  }
  if (subject !== "resolve") throw new Error("principles requires for or resolve.")
  const context = resolvePrincipleContext({
    station: typeof options.station === "string" ? options.station : null,
    artifact: typeof options.artifact === "string" ? options.artifact : null,
    responsibility: typeof options.responsibility === "string" ? options.responsibility : null,
    decisions: typeof options.decisions === "string" ? splitIds([options.decisions]) : [],
    constraints: typeof options.constraints === "string" ? splitIds([options.constraints]) : [],
  }, catalogue)
  console.log(JSON.stringify(context, null, 2))
}

// An intake ledger is routed from where the complaint was recorded, which is
// often a memory-only project folder; the plans it routes to open in the
// repositories the fixes land in. Measured 2026-10-28 on a live project's intake:
// the proof sat in the memory folder and neither routed repository
// could cite it, because this resolved the id against the new ledger's own
// root. A proof may now be a ledger id in this root or a path to the ledger
// file; planId and the closed problem-route are still required by the caller.
const loadIntakeProofLedger = async (proof) => {
  if (/[\/]/.test(proof) || proof.endsWith(".json")) {
    const path = resolve(projectRoot, proof)
    return await exists(path) ? readJson(path) : null
  }
  return loadWorkPlanLedger(projectRoot, proof)
}

const collectWorkflowEvidence = async () => {
  const config = await loadConfig(projectRoot)
  const components = await loadComponents(projectRoot)
  const primitives = await loadPrimitives(projectRoot)
  const recipes = await loadRecipes(projectRoot)
  const blocks = await loadBlocks(projectRoot)
  const themes = await loadThemes(projectRoot)
  const selectedComponents = resolveSelected(components.components, config.components ?? [], "component", components)
  const selectedPrimitives = resolveSelected(primitives.primitives, config.primitives ?? [], "primitive")
  const selectedBlocks = resolveSelected(blocks.blocks, config.blocks ?? [], "block")
  const theme = config.theme ? assertUsableTheme(resolveSelected(themes.themes, [config.theme], "theme")[0]) : null
  const checks = await inspectProject({ projectRoot, config, components: selectedComponents, primitives: selectedPrimitives, blocks: selectedBlocks, theme })
  const pages = await loadPageBlueprints(projectRoot)
  const pageErrors = pages.flatMap(({ name, blueprint }) => [
    ...(name !== `${blueprint.id}.json` ? [`${name}: filename must match page id ${blueprint.id}`] : []),
    ...validatePageBlueprint(blueprint, { blockTypes: blocks.types ?? [], componentJobs: components.jobs ?? [], components: components.components, primitives: primitives.primitives, recipes: recipes.recipes }),
  ])
  const packetPath = contextPacketPath(projectRoot, "project")
  return {
    config, components, primitives, recipes, blocks, themes, theme, pages, pageErrors,
    brief: await loadProjectBrief(projectRoot, { optional: true }),
    brand: await loadProjectBrand(projectRoot, { optional: true }),
    moodboard: await loadMoodboard(projectRoot, { optional: true }),
    contextPacket: await exists(packetPath) ? await readJson(packetPath) : null,
    doctorFailures: checks.filter((check) => !check.valid).map((check) => `${check.name}: ${check.detail}`),
    learning: await loadLearningLedger(projectRoot),
    designReview: await loadDesignReview(projectRoot, { optional: true }),
  }
}

const contextCommand = async () => {
  await prepareConsumerProject()
  const id = rest[0] ?? "project"
  const path = contextPacketPath(projectRoot, id)
  if (subject === "show") {
    if (!await exists(path)) throw new Error(`Context packet is missing: ${id}. Run desyium context build ${id}.`)
    return console.log(JSON.stringify(await readJson(path), null, 2))
  }
  if (subject === "check") {
    if (!await exists(path)) throw new Error(`Context packet is missing: ${id}. Run desyium context build ${id}.`)
    return printValidation(`Context packet ${id}`, validateContextPacket(await readJson(path)))
  }
  if (subject !== "build") throw new Error("context requires build, show, or check.")
  const evidence = await collectWorkflowEvidence()
  printValidation("Project brief", evidence.brief ? validateProjectBrief(evidence.brief) : ["Project brief is missing."])
  printValidation("Structured moodboard", evidence.moodboard ? validateMoodboard(evidence.moodboard) : ["Structured moodboard is missing."])
  printValidation("Project brand authority", evidence.brand ? validateProjectBrand(evidence.brand) : ["Project brand authority is missing."])
  if (!evidence.brief) throw new Error("Project brief is required before building context.")
  if (!evidence.moodboard) throw new Error("Structured moodboard is required before building context.")
  if (!evidence.brand) throw new Error("Project brand authority is required before building context.")
  if (evidence.brand.status !== "approved") throw new Error("Project brand authority must be approved before building context.")
  if (!evidence.theme) throw new Error("An active approved/reference theme is required before building context.")
  const pageId = typeof options.page === "string" ? options.page : null
  const page = pageId ? await loadPageBlueprint(projectRoot, pageId) : null
  const intentId = typeof options.intent === "string" ? options.intent : null
  const { contractFromPlan, publishedSystem } = await import("../lib/planned-system.mjs"), published = publishedSystem(projectRoot)
  const intent = intentId ? published ? contractFromPlan(published, { id: intentId, projectRoot }) : await loadIntentContract(projectRoot, intentId) : null
  const packet = buildContextPacket({
    id,
    station: typeof options.station === "string" ? options.station : undefined,
    artifact: typeof options.artifact === "string" ? options.artifact : undefined,
    responsibility: typeof options.responsibility === "string" ? options.responsibility : undefined,
    decisions: typeof options.decisions === "string" ? splitIds([options.decisions]) : [],
    constraints: typeof options.constraints === "string" ? splitIds([options.constraints]) : [],
    brief: evidence.brief, brand: evidence.brand, moodboard: evidence.moodboard, config: evidence.config, theme: evidence.theme, page, intent,
    principles: await loadPrinciples(projectRoot),
  })
  printValidation(`Context packet ${id}`, validateContextPacket(packet))
  await saveContextPacket(projectRoot, packet)
  console.log(`Built context packet: .desyium/context/${id}.json`)
}

const workflowCommand = async () => {
  await prepareConsumerProject()
  const evidence = await collectWorkflowEvidence()
  const workflow = inspectWorkflow(evidence)
  if (options.json) return console.log(JSON.stringify(workflow, null, 2))
  console.table(workflow.stations.map((entry) => ({ station: entry.id, status: entry.ready ? "READY" : "BLOCKED", blockedBy: entry.blockedBy.join(", "), detail: entry.errors.join(", ") || entry.evidence.join(", ") })))
  console.log(`Workflow readiness: ${workflow.stations.filter((entry) => entry.ready).length}/${workflow.stations.length} stations.`)
}

const learnCommand = async () => {
  await prepareConsumerProject()
  if (subject === "record") {
    const recorded = await recordLearningEvidence(projectRoot, {
      station: typeof options.station === "string" ? options.station : null,
      command: typeof options.command === "string" ? options.command : null,
      artifact: typeof options.artifact === "string" ? options.artifact : null,
      result: typeof options.result === "string" ? options.result : null,
      decision: typeof options.decision === "string" ? options.decision : null,
      rejectedAlternative: typeof options["rejected-alternative"] === "string" ? options["rejected-alternative"] : null,
      observedResult: typeof options["observed-result"] === "string" ? options["observed-result"] : null,
      lesson: typeof options.lesson === "string" ? options.lesson : null,
      correctiveLesson: typeof options["corrective-lesson"] === "string" ? options["corrective-lesson"] : null,
    })
    console.log(`Recorded learning evidence ${recorded.id}: ${recorded.station} (${recorded.result}).`)
    return
  }
  const ledger = await loadLearningLedger(projectRoot)
  if (subject === "show") {
    if (options.json) return console.log(JSON.stringify(ledger, null, 2))
    console.table(learningCoverage(ledger))
    return
  }
  if (subject === "check") return printValidation("Operator learning ledger", validateLearningLedger(ledger, { requireCoverage: true }))
  throw new Error("learn requires record, show, or check.")
}

const reviewCommand = async () => {
  await prepareConsumerProject()
  if (subject === "create") {
    const pages = await loadPageBlueprints(projectRoot)
    const config = await loadConfig(projectRoot)
    await createDesignReview(projectRoot, { pages, surfaces: config.surfaces ?? [] })
    console.log("Created candidate design review: .desyium/design-review.json")
    return
  }
  if (subject === "show") return console.log(JSON.stringify(await loadDesignReview(projectRoot), null, 2))
  if (subject === "check") return printValidation("Design review", validateDesignReview(await loadDesignReview(projectRoot), { requireAcceptance: true }))
  if (subject === "technical") {
    const review = await recordTechnicalReview(projectRoot, { status: typeof options.status === "string" ? options.status : null, evidence: typeof options.evidence === "string" ? options.evidence : null })
    console.log(`Recorded technical design-review status: ${review.technicalStatus}.`)
    return
  }
  if (subject === "assess") {
    const id = rest[0]
    const review = await assessDesignReviewCheck(projectRoot, { id, status: typeof options.status === "string" ? options.status : null, evidence: typeof options.evidence === "string" ? options.evidence : null, finding: typeof options.finding === "string" ? options.finding : null, score: Number.isFinite(Number(options.score)) && options.score !== true ? Number(options.score) : null, criterion: Number.isFinite(Number(options.criterion)) && options.criterion !== true ? Number(options.criterion) : null })
    const assessed = review.checks[id]
    console.log(`Assessed ${id}: ${assessed.status}, scored ${assessed.score} against a criterion of ${assessed.criterion}.`)
    return
  }
  if (subject === "verdict") {
    const status = rest[0]
    const review = await recordUserVerdict(projectRoot, { status, reviewedBy: typeof options["reviewed-by"] === "string" ? options["reviewed-by"] : null, feedback: typeof options.feedback === "string" ? options.feedback : null })
    console.log(`Recorded user design verdict: ${review.userVerdict.status}.`)
    return
  }
  throw new Error("review requires create, show, check, technical, assess, or verdict.")
}

// desyium features: what the three build features measure in this project,
// and (features baseline --write --because "...") the record of the debt a
// project held when the rule reached it. See lib/feature-use.mjs.
const featuresCommand = async () => {
  await prepareConsumerProject()
  const { featureUseChecks, featureViolations, readFeatureBaseline, writeFeatureBaseline, BASELINE_FILE } = await import("../lib/feature-use.mjs")
  if (subject === "baseline") {
    if (!options.write) {
      const found = featureViolations(projectRoot)
      console.log(`Would record ${found.scale.length} unbounded list(s), ${found.crud.length} missing document operation(s) and ${found.forms.length} hand-built form file(s) in ${BASELINE_FILE}. Pass --write --because "<why this debt is carried>".`)
      return
    }
    const baseline = writeFeatureBaseline(projectRoot, { because: typeof options.because === "string" ? options.because : "" })
    console.log(`Recorded ${baseline.scale.length + baseline.crud.length + baseline.forms.length} carried violation(s) in ${BASELINE_FILE}. Anything not in it now fails desyium check.`)
    return
  }
  const checks = featureUseChecks(projectRoot)
  if (options.json) console.log(JSON.stringify({ projectRoot, baseline: readFeatureBaseline(projectRoot), checks, violations: featureViolations(projectRoot) }, null, 2))
  else for (const check of checks) console.log(`${check.valid ? "ok  " : "FAIL"} ${check.name}: ${check.detail}`)
  if (checks.some((check) => !check.valid)) process.exitCode = 1
}

const auditCommand = async () => {
  // The analytics tag is counted from the project's pages, built or source,
  // and needs no frontend config (DYI-e961819180c1).
  if (subject === "analytics") {
    const { auditAnalytics } = await import("../lib/audit.mjs")
    const report = await auditAnalytics(projectRoot, { expect: typeof options.expect === "string" ? options.expect : null, buildDir: typeof options["build-dir"] === "string" ? options["build-dir"] : "dist" })
    console.log(JSON.stringify(report, null, 2))
    if (report.findings.length) process.exitCode = 1
    return
  }
  await prepareConsumerProject()
  const evidence = await collectWorkflowEvidence()
  const workflow = inspectWorkflow(evidence)
  const audit = buildAcceptanceAudit({ ...evidence, workflow })
  if (options.json) console.log(JSON.stringify(audit, null, 2))
  else {
    console.log(JSON.stringify(audit.lifecycle, null, 2))
    console.table(audit.missingRequiredWorkflow.map((entry) => ({ station: entry.station, blockedBy: entry.blockedBy.join(", "), errors: entry.errors.join(", ") })))
    console.log(`Missing learning evidence: ${audit.missingLearningEvidence.join(", ") || "none"}`)
  }
  if (!audit.valid) throw new Error("Acceptance audit is incomplete; resolve the reported workflow and learning evidence gaps.")
  console.log("Acceptance audit valid: core workflow and operator-learning proof are complete.")
}

// endregion DESIGN WORKFLOW ARTIFACTS

const changeBlockSelection = async (operation, ids) => {
  const catalogue = (await loadBlocks(projectRoot)).blocks
  const config = await loadConfig(projectRoot)
  const selected = operation === "add" ? [...new Set([...(config.blocks ?? []), ...ids])] : (config.blocks ?? []).filter((id) => !ids.includes(id))
  const addedBlocks = operation === "add" ? resolveSelected(catalogue, ids, "block") : []
  const componentIds = [...new Set([...(config.components ?? []), ...addedBlocks.flatMap((block) => block.components ?? [])])].sort()
  const primitiveIds = [...new Set([...(config.primitives ?? []), ...addedBlocks.flatMap((block) => block.primitives ?? [])])].sort()
  if (operation === "add") {
    resolveSelected((await loadComponents(projectRoot)).components, componentIds, "component")
    assertUsablePrimitives(resolveSelected((await loadPrimitives(projectRoot)).primitives, primitiveIds, "primitive"))
  }
  const next = { ...config, blocks: selected.sort(), components: componentIds, primitives: primitiveIds }
  await saveConfig(projectRoot, next)
  await synchronize(next, { install: operation === "add" && Boolean(options.install) })
  console.log(`${operation === "add" ? "Selected" : "Removed"} block: ${ids.join(", ")}`)
  if (operation === "add") {
    const dependencies = [...addedBlocks.flatMap((block) => [...(block.components ?? []), ...(block.primitives ?? [])])]
    if (dependencies.length) console.log(`Selected block dependencies: ${[...new Set(dependencies)].join(", ")}`)
  }
}

const changeTheme = async (operation, ids) => {
  if (ids.length !== 1) throw new Error("Select exactly one theme.")
  const catalogue = (await loadThemes(projectRoot)).themes
  const selectedTheme = operation === "add" ? assertUsableTheme(resolveSelected(catalogue, ids, "theme")[0]) : null
  if (selectedTheme?.status === "reference" && !options["reference-ok"]) {
    throw new Error(`Theme ${selectedTheme.id} is reference-only. Pass --reference-ok to deliberately adapt it; references are not inferred project brand truth.`)
  }
  const config = await loadConfig(projectRoot)
  const theme = operation === "add" ? ids[0] : null
  const next = { ...config, theme, themeSelection: selectedTheme ? { id: selectedTheme.id, scope: selectedTheme.scope, status: selectedTheme.status, referenceAcknowledged: selectedTheme.status !== "reference" || Boolean(options["reference-ok"]) } : null }
  await saveConfig(projectRoot, next)
  await synchronize(next)
  console.log(theme ? `Applied theme: ${theme}` : "Removed active theme; canonical defaults remain.")
}

const themeCommand = async () => {
  await prepareConsumerProject()
  if (!subject) {
    const config = await loadConfig(projectRoot)
    console.log(config.theme ?? "none")
    return
  }
  if (subject === "none") return changeTheme("remove", [subject])
  await changeTheme("add", [subject])
  showRules(governing("theme", await loadPrinciples(projectRoot)))
}

const designCommand = async () => {
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot)
  const design = {
    systemVersion: config.systemVersion,
    profile: config.profile,
    preset: config.preset,
    theme: config.theme,
    components: config.components,
    primitives: config.primitives,
    blocks: config.blocks,
    surfaces: config.surfaces,
    architecture: config.architecture,
    experiences: config.experiences,
  }
  // The board is what the gated component-board station actually needs: every
  // selected component rendered in its real states, in one temporary route the
  // user opens, inspects and then has removed. Without it the station named a
  // command that returned a list of names, so the inspection it gates on had
  // nothing to inspect.
  if (options["board-remove"]) {
    const removed = await removeComponentBoard(projectRoot)
    return console.log(removed ? `Removed ${relative(projectRoot, removed)}` : "No component board to remove.")
  }
  if (options.board) {
    const componentCatalogue = await loadComponents(projectRoot)
    // The board reads each component's own source to find out which props it
    // actually declares. Without this it bound whatever its state map named
    // and counted the row as rendered, so a combobox was reported as proving
    // four states it has no prop for — a station passing on its own false
    // evidence.
    const boardRecords = componentCatalogue.components ?? []
    const boardSources = {}
    for (const id of config.components) {
      const record = boardRecords.find((entry) => entry.id === id)
      const dir = record?.projectSource ?? (record?.source ?? "").replace(/^@\//, "src/").replace(/\/[^/]+\.vue$/, "")
      if (!dir) continue
      const base = resolve(projectRoot, dir.replace(/^@\//, "src/"))
      const files = await readdir(base).catch(() => [])
      const vue = files.find((name) => name.endsWith(".vue"))
      if (vue) boardSources[id] = await readFile(resolve(base, vue), "utf8").catch(() => "")
    }
    const plan = planComponentBoard({ components: config.components, theme: config.theme, records: boardRecords, sources: boardSources })
    const written = await writeComponentBoard(projectRoot, plan)
    // The coverage the board itself computed, reported here, so "every
    // component in its real states" is a number a reader can check rather
    // than a claim in a next-step line.
    const owed = plan.coverage.filter((entry) => entry.needsInteraction.length || entry.unreachable.length || entry.notExpressible?.length)
    const report = {
      path: relative(projectRoot, written),
      components: plan.components.length,
      stateRows: plan.coverage.reduce((total, entry) => total + entry.states, 0),
      rendered: plan.coverage.reduce((total, entry) => total + entry.rendered, 0),
      coverage: plan.coverage,
      // Rows nothing can put on the page, named rather than silently absent:
      // each is still a state somebody has to go and check by hand.
      checkByHand: owed.map((entry) => ({ component: entry.component, interaction: entry.needsInteraction, unreachable: entry.unreachable })),
      // A state the record declares and the component has no prop for. Either
      // the prop is missing or the state should not be claimed.
      notExpressible: plan.coverage.filter((entry) => entry.notExpressible?.length).map((entry) => ({ component: entry.component, states: entry.notExpressible })),
      states: plan.states,
      next: [
        "Add this page to the router, open it, and inspect every component in every state.",
        "Fix each defect at its owner file, not on the board.",
        "Run desyium design --board-remove when the inspection is done; the board is not a surface to maintain.",
      ],
    }
    return console.log(JSON.stringify(report, null, 2))
  }

  if (options.json) return console.log(JSON.stringify(design, null, 2))
  console.log(`Theme: ${design.theme ?? "none"}`)
  console.log(`Components: ${design.components.join(", ") || "none"}`)
  console.log(`Primitives: ${design.primitives.join(", ") || "none"}`)
  console.log(`Blocks: ${design.blocks.join(", ") || "none"}`)
  console.log(`Surfaces: ${design.surfaces.map((surface) => surface.id).join(", ") || "none"}`)
  console.log(`Architecture: ${design.architecture.id} (${design.architecture.status})`)
  console.log(`Experiences: ${design.experiences.map((item) => item.id).join(", ") || "none"}`)
}

const resumeCommand = async () => {
  const report = await inspectProjectState(requestedRoot, { frontend: options.frontend, station: typeof options.station === "string" ? options.station : null })
  projectRoot = report.projectRoot
  if (!options["no-write"]) await saveResumeReport(projectRoot, report)
  if (options.json) return console.log(JSON.stringify(report, null, 2))
  console.log(`Mode: ${report.mode}`)
  console.log(`Architecture: ${report.architecture.id} (${report.architecture.status})`)
  console.log(`Current station: ${report.currentStation.id}: ${report.currentStation.reason}`)
  console.log(`Next valid station: ${report.nextValidStation}`)
  console.log(`Preserve: ${report.preservedBoundaries.join(", ")}`)
  if (report.missingHandoffs.length) console.log(`Missing handoffs: ${report.missingHandoffs.join(", ")}`)
  // Where the project stands in Dysium as a whole, and what it is not using
  // yet, so a resumed session starts from the full system rather than the
  // part it happened to remember.
  const overview = await refreshOverview(projectRoot)
  if (overview) {
    const unused = overview.data.coverage.filter((row) => !row.used)
    console.log(`Dysium coverage: ${overview.data.coverage.length - unused.length} of ${overview.data.coverage.length} capabilities in use (${overview.path})`)
    for (const row of unused) console.log(`  not in use: ${row.label} (${row.detail}); start with ${row.start}`)
    const waiting = overview.data.awaitingUser.length + overview.data.provisional.length
    if (waiting) console.log(`Waiting on the user: ${waiting} gate(s) or provisional decision(s); see Needs you in ${overview.path}`)
  }
}

const architectureCommand = async () => {
  const report = await inspectProjectState(requestedRoot, { frontend: options.frontend })
  if (subject && subject !== "show") throw new Error("architecture requires show.")
  if (options.json) return console.log(JSON.stringify(report.architecture, null, 2))
  console.log(`${report.architecture.name}: ${report.architecture.status}`)
  console.log(`Tokens: ${report.architecture.tokenBoundary}`)
  console.log(`Components: ${report.architecture.componentBoundary}`)
  console.log(`Experiences: ${report.architecture.experienceBoundary}`)
  console.log(`Spatial: ${report.architecture.spatialBoundary}`)
}

const experienceCommand = async () => {
  const action = subject ?? "list"
  if (action === "capabilities") {
    const matches = await resolveCapability({ query: rest.join(" ") })
    if (options.json) return console.log(JSON.stringify(matches, null, 2))
    return console.table(matches.map((item) => ({ id: item.id, family: item.family, plugin: item.plugin ?? "core", job: item.jobs.join("; ") })))
  }
  if (action === "capability") {
    const [record] = await resolveCapability({ id: rest[0] })
    return console.log(JSON.stringify(record, null, 2))
  }
  if (["list", "find"].includes(action)) {
    const query = action === "find" ? rest.join(" ") : rest.join(" ")
    const matches = await resolveExperience({ query })
    if (options.json) return console.log(JSON.stringify(matches, null, 2))
    return console.table(matches.map((item) => ({ id: item.id, status: item.status, engine: item.engine, category: item.category, job: item.semanticJob })))
  }
  if (action === "show") {
    const [record] = await resolveExperience({ id: rest[0] })
    return console.log(JSON.stringify(record, null, 2))
  }
  // The project's own motion, read from its source. `check` validates the
  // shared catalogue only and never looked at a project (DYI-dcd3121ee19f).
  if (action === "audit") {
    const { auditProjectMotion } = await import("../lib/experience.mjs")
    const report = await auditProjectMotion(projectRoot)
    console.log(JSON.stringify(report, null, 2))
    if (report.findings.length) process.exitCode = 1
    return
  }
  if (action === "check") {
    const errors = validateExperiences(await loadExperiences())
    if (errors.length) throw new Error(errors.join("\n"))
    console.log("Experience catalogue valid.")
    return
  }
  if (action === "apply") {
    await prepareConsumerProject()
    const id = rest[0]
    if (!id) throw new Error("experience apply requires an id.")
    if (typeof options.target !== "string") throw new Error("experience apply requires --target <selector>.")
    const [experience] = await resolveExperience({ id })
    const config = await loadConfig(projectRoot)
    const applied = await applyExperience({ projectRoot, config, experience, source: typeof options.source === "string" ? options.source : null, target: options.target })
    if (options.install) await installPackages(projectRoot, applied.dependencies, config.packageManager)
    await saveConfig(projectRoot, applied.config)
    await synchronize(applied.config)
    console.log(`Applied experience ${id}: ${applied.registration.source}`)
    if (!options.install && applied.dependencies.length) console.log(`Required packages: ${applied.dependencies.join(", ")}. Re-run with --install or install them in the host.`)
    return
  }
  throw new Error("experience requires list, find, show, apply, check, or audit.")
}

const featureCommand = async () => {
  const action = subject ?? "list"
  const catalogue = await loadFeatures()
  if (["list", "find"].includes(action)) {
    const matches = await resolveFeature({ query: rest.join(" "), status: typeof options.status === "string" ? options.status : null })
    if (options.json) return console.log(JSON.stringify(matches, null, 2))
    return console.table(matches.map((item) => ({ id: item.id, status: item.status, family: item.family, intensity: item.intensity, performance: item.performance, job: item.semanticJob })))
  }
  if (action === "show") {
    const [record] = await resolveFeature({ id: rest[0] })
    return console.log(JSON.stringify(record, null, 2))
  }
  if (action === "specialists") {
    const query = rest.join(" ").toLowerCase()
    const matches = catalogue.specialists.filter((item) => !query || [item.id, item.provider, item.adapter, item.selectWhen, ...item.jobs].join(" ").toLowerCase().includes(query))
    if (options.json) return console.log(JSON.stringify(matches, null, 2))
    return console.table(matches.map((item) => ({ id: item.id, provider: item.provider, adapter: item.adapter, jobs: item.jobs.join("; ") })))
  }
  if (action === "plan") {
    await prepareConsumerProject()
    const config = await loadConfig(projectRoot)
    const themeCatalogue = await loadThemes(projectRoot)
    const theme = config.theme ? resolveRecord(themeCatalogue.themes, config.theme) : null
    const plan = await planFeatures({
      need: typeof options.need === "string" ? options.need : rest.join(" ") || null,
      blockType: typeof options.block === "string" ? options.block : null,
      theme,
      limit: Number.parseInt(options.limit ?? "5", 10),
      signatureBudget: Number.parseInt(options["signature-budget"] ?? (typeof options.block === "string" ? "1" : "2"), 10),
      featuredBudget: Number.parseInt(options["featured-budget"] ?? "1", 10),
      quietBudget: Number.parseInt(options["quiet-budget"] ?? "2", 10),
      includeResearch: Boolean(options["include-research"]),
    })
    if (typeof options.save === "string") await saveFeaturePlan(projectRoot, options.save, plan)
    if (options.json) return console.log(JSON.stringify(typeof options.save === "string" ? { ...plan, id: options.save } : plan, null, 2))
    console.log(`Feature plan for ${plan.blockType ?? "page"}: ${plan.selected.length} selected; intensity ${Object.entries(plan.policy.selectedIntensity).map(([id, count]) => `${id} ${count}/${plan.policy.intensityBudget[id]}`).join(", ")}.`)
    console.table(plan.selected.map((item) => ({ id: item.id, status: item.status, intensity: item.intensity, score: item.score, why: item.reasons.join("; ") })))
    if (plan.rejected.length) console.log(`Rejected by composition budget/conflicts: ${plan.rejected.map((item) => `${item.id} (${item.reason})`).join(", ")}`)
    console.log(`Required capabilities: ${plan.required.capabilities.join(", ") || "none"}`)
    console.log(`Specialist adapters: ${plan.required.specialists.join(", ") || "none"}`)
    if (typeof options.save === "string") console.log(`Saved feature plan: .desyium/features/${options.save}.json`)
    return
  }
  if (action === "plan-show") {
    await prepareConsumerProject()
    return console.log(JSON.stringify(await loadFeaturePlan(projectRoot, rest[0]), null, 2))
  }
  if (action === "compose") {
    await prepareConsumerProject()
    const id = rest[0]
    if (!id) throw new Error("feature compose requires a saved plan id.")
    const plan = await loadFeaturePlan(projectRoot, id)
    const config = await loadConfig(projectRoot)
    const componentCatalogue = await loadComponents(projectRoot)
    const primitiveCatalogue = await loadPrimitives(projectRoot)
    const executableComponents = plan.required.components.map((id) => componentCatalogue.components.find((item) => item.id === id)?.id ?? componentCatalogue.jobs.find((item) => item.id === id)?.implementation).filter(Boolean)
    const unresolvedComponents = plan.required.components.filter((id) => !componentCatalogue.components.some((item) => item.id === id) && !componentCatalogue.jobs.find((item) => item.id === id)?.implementation)
    if (unresolvedComponents.length) throw new Error(`Feature plan ${id} has unresolved component jobs: ${unresolvedComponents.join(", ")}. Contribute or install their System* implementation first.`)
    const unavailablePrimitives = plan.required.primitives.filter((id) => primitiveCatalogue.primitives.find((item) => item.id === id)?.status !== "ready")
    if (unavailablePrimitives.length) throw new Error(`Feature plan ${id} requires non-ready primitives: ${unavailablePrimitives.join(", ")}.`)
    const selectedConfig = addSelections(addSelections(config, "components", executableComponents), "primitives", plan.required.primitives)
    const targets = {}
    if (typeof options.target === "string") for (const item of plan.selected) targets[item.id] = options.target
    if (typeof options.targets === "string") for (const pair of options.targets.split(",")) {
      const separator = pair.indexOf("=")
      if (separator < 1) throw new Error("--targets uses feature-id=selector pairs separated by commas.")
      targets[pair.slice(0, separator).trim()] = pair.slice(separator + 1).trim()
    }
    const composed = await composeFeaturePlan({ projectRoot, config: selectedConfig, plan, targets, force: Boolean(options.force) })
    if (options.install) {
      await installComponents(projectRoot, componentCatalogue.components.filter((item) => executableComponents.includes(item.id)), config.packageManager)
      await installPackages(projectRoot, composed.manifest.dependencies, config.packageManager)
    }
    await saveConfig(projectRoot, composed.config)
    await synchronize(composed.config)
    if (options.json) return console.log(JSON.stringify(composed.manifest, null, 2))
    console.log(`Composed feature plan ${id}: ${composed.manifest.registrations.length} executable registration(s), ${composed.manifest.manual.length} specialist/project handoff(s).`)
    for (const item of composed.manifest.registrations) console.log(`  ready ${item.id} -> ${item.target}`)
    for (const item of composed.manifest.manual) console.log(`  handoff ${item.id}: ${item.reason}`)
    if (!options.install && composed.manifest.dependencies.length) console.log(`Required packages: ${composed.manifest.dependencies.join(", ")}. Re-run with --install or install them in the host.`)
    return
  }
  if (action === "matrix") {
    try { await prepareConsumerProject({ requireConfig: false }) } catch {}
    const components = await loadComponents(projectRoot)
    const primitives = await loadPrimitives(projectRoot)
    const blocks = await loadBlocks(projectRoot)
    const experiences = await loadExperiences()
    const matrix = {
      schemaVersion: 1,
      components: { knownJobs: components.jobs.length, executableRecords: components.components.length, executableJobs: components.jobs.filter((job) => job.implementation && components.components.some((item) => item.id === job.implementation)).length, gaps: components.jobs.filter((job) => !job.implementation || !components.components.some((item) => item.id === job.implementation)).map((job) => job.id) },
      primitives: { ready: primitives.primitives.filter((item) => item.status === "ready").length, candidates: primitives.primitives.filter((item) => item.status === "candidate").length, planned: primitives.primitives.filter((item) => item.status === "planned").length, renderers: primitives.renderers.map((item) => item.id) },
      blocks: { knownTypes: blocks.types.length, executable: blocks.blocks.length, gaps: blocks.types.filter((type) => !blocks.blocks.some((item) => item.id === type.id)).map((type) => type.id) },
      motion: { capabilities: experiences.capabilities.length, readyExperiences: experiences.experiences.filter((item) => item.status === "ready").map((item) => item.id), candidates: experiences.experiences.filter((item) => item.status !== "ready").map((item) => item.id) },
      advancedFeatures: { total: catalogue.features.length, byStatus: Object.fromEntries(catalogue.statuses.map(({ id }) => [id, catalogue.features.filter((item) => item.status === id).map((item) => item.id)])), specialistFamilies: catalogue.specialists.map((item) => ({ id: item.id, provider: item.provider, jobs: item.jobs })) },
      rule: "Known scope, executable readiness, and project selection are separate. Inspect this matrix before brand feature planning; install only the selected composition.",
    }
    if (options.json) return console.log(JSON.stringify(matrix, null, 2))
    console.log(`Components: ${matrix.components.executableJobs}/${matrix.components.knownJobs} jobs executable through ${matrix.components.executableRecords} records`)
    console.log(`Primitives: ${matrix.primitives.ready} ready, ${matrix.primitives.candidates} candidates, ${matrix.primitives.planned} planned, ${matrix.primitives.renderers.length} renderer families`)
    console.log(`Blocks: ${matrix.blocks.executable}/${matrix.blocks.knownTypes} types executable`)
    console.log(`Motion: ${matrix.motion.capabilities} GSAP capabilities, ${matrix.motion.readyExperiences.length} ready experiences`)
    console.log(`Advanced features: ${matrix.advancedFeatures.total} known, ${catalogue.specialists.length} specialist families`)
    console.log("Use --json for the complete readiness and gap map.")
    return
  }
  if (action === "check") {
    const components = await loadComponents(projectRoot)
    const primitives = await loadPrimitives(projectRoot)
    const blocks = await loadBlocks(projectRoot)
    const experiences = await loadExperiences()
    const errors = validateFeatures(catalogue, { components: components.components, componentJobs: components.jobs, primitives: primitives.primitives, blockTypes: blocks.types, capabilities: experiences.capabilities, experiences: experiences.experiences })
    if (errors.length) throw new Error(errors.join("\n"))
    console.log(`Feature catalogue valid: ${catalogue.features.length} features, ${catalogue.specialists.length} specialist families.`)
    return
  }
  throw new Error("feature requires list, find, show, specialists, matrix, plan, plan-show, compose, or check.")
}

const surfaceCommand = async () => {
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot)
  if (subject === "list" || !subject) {
    if (options.json) return console.log(JSON.stringify(config.surfaces, null, 2))
    return console.table(config.surfaces.map(({ id, source, target = "" }) => ({ id, source, target })))
  }
  const id = rest[0]
  if (!id) throw new Error(`surface ${subject} requires an id.`)
  if (subject === "add") {
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) throw new Error("Surface ID must be lowercase kebab-case.")
    if (!options.source || options.source === true) throw new Error("surface add requires --source <file>.")
    const entry = { id, source: options.source, ...(typeof options.target === "string" ? { target: options.target } : {}) }
    const surfaces = [...config.surfaces.filter((surface) => surface.id !== id), entry].sort((a, b) => a.id.localeCompare(b.id))
    const next = { ...config, surfaces }
    await saveConfig(projectRoot, next)
    await synchronize(next)
    console.log(`Registered surface ${id}: ${entry.source}`)
    return
  }
  if (subject === "remove") {
    const surfaces = config.surfaces.filter((surface) => surface.id !== id)
    const next = { ...config, surfaces }
    await saveConfig(projectRoot, next)
    await synchronize(next)
    console.log(`Removed surface registration: ${id}`)
    return
  }
  throw new Error("surface requires add, list, or remove.")
}

const applicationCommand = async () => {
  if (subject !== "feature") throw new Error("application requires feature.")
  const [action = "list", id] = rest
  const catalogue = await loadApplicationFeatures()
  const catalogueErrors = validateApplicationFeatures(catalogue)
  if (catalogueErrors.length) throw new Error(catalogueErrors.join("\n"))
  if (action === "list") {
    if (options.json) return console.log(JSON.stringify(catalogue.features, null, 2))
    return console.table(catalogue.features.map(({ id, name, status, runtime, job }) => ({ id, name, status, runtime, job })))
  }
  if (!id) throw new Error(`application feature ${action} requires a feature id.`)
  const feature = await resolveApplicationFeature(id)
  if (action === "show") return console.log(JSON.stringify(feature, null, 2))
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot)
  if (action === "add") {
    if (id !== "native-mobile-runtime") throw new Error(`Application feature ${id} does not have an installer.`)
    const result = await installNativeMobileRuntime({ projectRoot, config, options, install: Boolean(options.install) })
    await saveConfig(projectRoot, result.config)
    console.log(`Added ${id} for ${result.plan.configuration.appName}.`)
    console.log(`Production origin: ${result.plan.configuration.productionOrigin}`)
    console.log(`Manifest: ${result.plan.manifestPath}`)
    if (!options.install) console.log(`Dependencies were not installed. Re-run the add command with --install, or install the packages listed by desyium application feature show ${id}.`)
    if (!result.plan.backendRoot) console.log("The frontend is ready, but the Frappe security contract is not installed. Re-run against a clean project with --frappe-app-path, or implement the backend contract recorded in the manifest before release.")
    return
  }
  if (action === "check") {
    const checks = await inspectNativeMobileRuntime({ projectRoot, config })
    if (options.json) console.log(JSON.stringify({ valid: checks.every((check) => check.valid), projectRoot, checks }, null, 2))
    else console.table(checks.map((check) => ({ check: check.name, result: check.valid ? "PASS" : check.reported ? "REPORTED" : "FAIL", detail: check.detail })))
    const failures = checks.filter((check) => !check.valid)
    if (failures.length) throw new Error(failures.map((check) => `${check.name}: ${check.detail}`).join("\n"))
    return
  }
  throw new Error("application feature requires list, show, add, or check.")
}

const sync = async () => {
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot)
  await saveConfig(projectRoot, config)
  const result = await synchronize(config, { install: Boolean(options.install) })
  console.log(`Synchronized ${result.components.length} component record(s) and ${result.primitives.length} primitive record(s).`)
}

const doctor = async () => {
  // --system checks the installation, not a project, so it needs no project.
  if (options.system) {
    const { inspectSystem } = await import("../lib/system-install.mjs")
    const { listNewProjects, defaultProjectRegistry } = await import("../lib/project-intake.mjs")
    let projectRoots = []
    try { projectRoots = (listNewProjects(defaultProjectRegistry) ?? []).map((project) => project.root ?? project.projectRoot).filter(Boolean) } catch { projectRoots = [] }
    const report = inspectSystem({ projectRoots })
    if (options.json) console.log(JSON.stringify(report, null, 2))
    else for (const check of report.checks) console.log(`${check.ok ? "ok  " : "FAIL"} ${check.name}: ${check.detail}${check.fix ? `\n     fix: ${check.fix}` : ""}`)
    if (!report.ok) process.exitCode = 1
    return
  }
  await prepareConsumerProject()
  const config = await loadConfig(projectRoot)
  const componentCatalogue = await loadComponents(projectRoot)
  const primitiveCatalogue = await loadPrimitives(projectRoot)
  const recipeCatalogue = await loadRecipes(projectRoot)
  const layoutCatalogue = await loadLayouts(projectRoot)
  const formLayoutCatalogue = await loadFormLayouts(projectRoot)
  const pageSetCatalogue = await loadPageSets(projectRoot)
  const connectionCatalogue = await loadConnections(projectRoot)
  const blockCatalogue = await loadBlocks(projectRoot)
  const themeCatalogue = await loadThemes(projectRoot)
  const experienceCatalogue = await loadExperiences()
  const components = resolveSelected(componentCatalogue.components, config.components ?? [], "component", componentCatalogue)
  const primitives = resolveSelected(primitiveCatalogue.primitives, config.primitives ?? [], "primitive")
  const blocks = resolveSelected(blockCatalogue.blocks, config.blocks ?? [], "block")
  const theme = config.theme ? assertUsableTheme(resolveSelected(themeCatalogue.themes, [config.theme], "theme")[0]) : null
  const checks = await inspectProject({ projectRoot, config, components, primitives, blocks, theme })
  checks.push(...await inspectNativeMobileRuntime({ projectRoot, config }))
  // Build features a project runs by default: lists built for scale, CRUD on
  // every document, forms from the generator. Measured from source so a
  // project that never called the generators is told, by name, which lists,
  // documents and forms are still hand-built (lib/feature-use.mjs).
  checks.push(...(await import("../lib/feature-use.mjs")).featureUseChecks(projectRoot))
  // Built output read against the project's prohibited tokens (client names,
  // internals), the rendered-evidence check in production acceptance
  // (lib/disclosure-check.mjs).
  checks.push(await (await import("../lib/disclosure-check.mjs")).disclosureDoctorCheck({ projectRoot, config }))
  {
    // Page rules over the published product map (lib/page-responsibility.mjs).
    // Reported, not failed: a published map is changed through a reviewed
    // product draft, so a broken rule is planning owed there, and the
    // product-map review station holds it (principle route
    // system-page-responsibility-plan).
    const pr = await import("../lib/page-responsibility.mjs")
    const loaded = pr.loadPublishedProductMap(projectRoot)
    if (loaded) {
      const report = pr.pageResponsibility(loaded.map)
      const detail = `${loaded.mapId} revision ${loaded.revision}: ${report.pages.length} page node(s); ${report.errors.length} rule(s) not met${report.errors.length ? `: ${report.errors.slice(0, 4).map((row) => `${row.where}: ${row.what}`).join("; ")}` : ""}; ${report.owed.length} decision(s) owed. desyium page-map check`
      checks.push({ name: "page responsibility", valid: report.errors.length === 0, ...(report.errors.length ? { reported: true } : {}), detail })
    }
  }
  const pageBlueprints = await loadPageBlueprints(projectRoot)
  const pageErrors = pageBlueprints.flatMap(({ name, blueprint }) => [
    ...(name !== `${blueprint.id}.json` ? [`${name}: filename must match page id ${blueprint.id}`] : []),
    ...validatePageBlueprint(blueprint, { blockTypes: blockCatalogue.types ?? [], componentJobs: componentCatalogue.jobs ?? [], components: componentCatalogue.components, primitives: primitiveCatalogue.primitives, recipes: recipeCatalogue.recipes }),
  ])
  checks.push({ name: "page blueprints", valid: pageErrors.length === 0, detail: pageErrors.length ? pageErrors.join(", ") : `${pageBlueprints.length} saved plan(s) valid` })
  // A closed station whose artifact is not there. Doctor is the check people
  // actually run, and the one place this gap could have surfaced for a week and
  // did not: 12 of 56 checkable closed stations across two projects claimed an
  // artifact whose directory had never been created.
  const closedStations = (await loadWorkPlanLedgers(projectRoot)).flatMap((ledger) =>
    (ledger.stations ?? []).filter((station) => station.status === "complete").map((station) => ({ ledger: ledger.id, planId: ledger.planId, station })))
  const unproduced = []
  for (const { ledger, planId, station } of closedStations) {
    const report = await inspectArtifactEvidence(projectRoot, { ...station, planId })
    if (report.checkable && !report.satisfied) unproduced.push(`${ledger}/${station.id} claims ${report.artifact} but ${report.reason}`)
  }
  // The shared-system row in the operating-method index is what sends a
  // shared-system complaint to the shared system instead of to an application
  // cited inside it. Build e70f2092 put it there; nothing read it back. This
  // reads the live index and asserts the row is first under its heading, names
  // every owner the question workflow resolves, carries both cwd-bound
  // commands, and names no command the CLI does not have (the :175 platform
  // row went stale that way for two weeks). Proven red against the pre-edit
  // text at /tmp/CONTEXT_INDEX.before-build-scope-route.md.
  checks.push(await inspectSharedSystemRow())
  checks.push({
    name: "station artifacts",
    valid: unproduced.length === 0,
    detail: unproduced.length ? unproduced.join("; ") : `${closedStations.length} closed station(s) produced what they claimed`,
  })
  const intentContracts = await loadIntentContracts(projectRoot)
  const intentErrors = intentContracts.flatMap(({ name, contract }) => [
    ...(name !== `${contract.id}.json` ? [`${name}: filename must match intent id ${contract.id}`] : []),
    ...validateIntentContract(contract),
  ])
  checks.push({ name: "intent contracts", valid: intentErrors.length === 0, detail: intentErrors.length ? intentErrors.join(", ") : `${intentContracts.length} saved intent contract(s) valid` })
  const moduleContracts = await loadModuleContracts(projectRoot)
  const moduleErrors = moduleContracts.flatMap(({ name, contract }) => [
    ...(name !== `${contract.id}.json` ? [`${name}: filename must match module id ${contract.id}`] : []),
    ...validateModuleContract(contract),
  ])
  checks.push({ name: "module contracts", valid: moduleErrors.length === 0, detail: moduleErrors.length ? moduleErrors.join(", ") : `${moduleContracts.length} saved module contract(s) valid` })
  const frappeBlueprints = await loadFrappeBackendBlueprints(projectRoot)
  const frappeErrors = frappeBlueprints.flatMap(({ blueprint }) => validateFrappeBackendBlueprint(blueprint))
  checks.push({ name: "frappe backend blueprints", valid: frappeErrors.length === 0, detail: frappeErrors.length ? frappeErrors.join(", ") : `${frappeBlueprints.length} saved Frappe backend blueprint(s) valid` })
  const scaffoldErrors = (await Promise.all(frappeBlueprints.map(async ({ intentId }) => {
    const path = frappeScaffoldManifestPath(projectRoot, intentId)
    return await exists(path) ? validateFrappeScaffoldManifest(await readJson(path)) : []
  }))).flat()
  checks.push({ name: "frappe backend scaffolds", valid: scaffoldErrors.length === 0, detail: scaffoldErrors.length ? scaffoldErrors.join(", ") : "saved Frappe scaffold manifest(s) valid or not yet generated" })
  const systemReports = await loadSystemCompileReports(projectRoot)
  const systemErrors = systemReports.flatMap(({ name, report }) => [
    ...(name !== `${report.id}.json` ? [`${name}: filename must match system compile report id ${report.id}`] : []),
    ...validateSystemCompileReport(report),
  ])
  checks.push({ name: "system compile reports", valid: systemErrors.length === 0, detail: systemErrors.length ? systemErrors.join(", ") : `${systemReports.length} saved system compile report(s) valid` })
  const appManifests = await loadAppCompositionManifests(projectRoot)
  const appErrors = appManifests.flatMap(({ manifest }) => validateAppCompositionManifest(manifest))
  checks.push({ name: "app composition manifests", valid: appErrors.length === 0, detail: appErrors.length ? appErrors.join(", ") : `${appManifests.length} saved app composition manifest(s) valid` })
  const motionContracts = await loadMotionSystemContracts(projectRoot)
  const motionErrors = motionContracts.flatMap(({ name, contract }) => [
    ...(name !== "contract.json" ? [`${name}: motion system file must be contract.json`] : []),
    ...validateMotionSystemContract(contract),
  ])
  checks.push({ name: "motion system contracts", valid: motionErrors.length === 0, detail: motionErrors.length ? motionErrors.join(", ") : `${motionContracts.length} saved motion system contract(s) valid` })
  const formContracts = await loadFormSystemContracts(projectRoot)
  const formErrors = formContracts.flatMap(({ name, contract }) => [
    ...(name !== "contract.json" ? [`${name}: form system file must be contract.json`] : []),
    ...validateFormSystemContract(contract),
  ])
  checks.push({ name: "form system contracts", valid: formErrors.length === 0, detail: formErrors.length ? formErrors.join(", ") : `${formContracts.length} saved form system contract(s) valid` })
  const planningContracts = await loadPlanningContracts(projectRoot)
  const planningErrors = planningContracts.flatMap(({ contract }) => validatePlanningContract(contract))
  checks.push({ name: "planning contracts", valid: planningErrors.length === 0, detail: planningErrors.length ? planningErrors.join(", ") : `${planningContracts.length} saved planning contract(s) valid` })
  const logicContracts = await loadBusinessLogicContracts(projectRoot)
  const principles = await loadPrinciples(projectRoot)
  const logicErrors = logicContracts.flatMap(({ contract }) => [
    ...validateBusinessLogicContract(contract),
    ...validateBusinessLogicPrinciples(contract, principles),
  ])
  checks.push({ name: "business logic contracts", valid: logicErrors.length === 0, detail: logicErrors.length ? logicErrors.join(", ") : `${logicContracts.length} saved business logic contract(s) valid` })
  const proofContracts = await loadProofWorkbookContracts(projectRoot)
  const proofErrors = proofContracts.flatMap(({ name, contract }) => [
    ...(name !== "contract.json" ? [`${name}: proof workbook file must be contract.json`] : []),
    ...validateProofWorkbookContract(contract),
  ])
  checks.push({ name: "proof workbooks", valid: proofErrors.length === 0, detail: proofErrors.length ? proofErrors.join(", ") : `${proofContracts.length} saved proof workbook(s) valid` })
  const appSources = await loadAppSourceManifests(projectRoot)
  const appSourceErrors = appSources.flatMap(({ manifest }) => validateAppSourceManifest(manifest))
  checks.push({ name: "app source manifests", valid: appSourceErrors.length === 0, detail: appSourceErrors.length ? appSourceErrors.join(", ") : `${appSources.length} saved app source manifest(s) valid` })
  const integrationPlans = await loadIntegrationPlans(projectRoot)
  const integrationErrors = integrationPlans.flatMap(({ plan }) => validateIntegrationPlan(plan))
  checks.push({ name: "integration plans", valid: integrationErrors.length === 0, detail: integrationErrors.length ? integrationErrors.join(", ") : `${integrationPlans.length} saved integration plan(s) valid` })
  const integrationScaffolds = await loadIntegrationScaffoldManifests(projectRoot)
  const integrationScaffoldErrors = integrationScaffolds.flatMap(({ manifest }) => validateIntegrationScaffoldManifest(manifest))
  checks.push({ name: "integration scaffolds", valid: integrationScaffoldErrors.length === 0, detail: integrationScaffoldErrors.length ? integrationScaffoldErrors.join(", ") : `${integrationScaffolds.length} saved integration scaffold(s) valid` })
  const layoutErrors = validateLayouts(layoutCatalogue)
  checks.push({ name: "layout registry", valid: layoutErrors.length === 0, detail: layoutErrors.length ? layoutErrors.join(", ") : `${layoutCatalogue.layouts.length} layout record(s) valid` })
  const formLayoutErrors = validateFormLayouts(formLayoutCatalogue)
  checks.push({ name: "form layout registry", valid: formLayoutErrors.length === 0, detail: formLayoutErrors.length ? formLayoutErrors.join(", ") : `${formLayoutCatalogue.layouts.length} form layout record(s) valid` })
  const connectionErrors = validateConnections(connectionCatalogue)
  checks.push({ name: "connection registry", valid: connectionErrors.length === 0, detail: connectionErrors.length ? connectionErrors.join(", ") : `${connectionCatalogue.profiles.length} connection profile(s) valid` })
  const pageSetErrors = validatePageSets(pageSetCatalogue, blockCatalogue)
  checks.push({ name: "page set registry", valid: pageSetErrors.length === 0, detail: pageSetErrors.length ? pageSetErrors.join(", ") : `${pageSetCatalogue.pageSets.length} page set record(s) valid` })
  const workPlanCatalogue = await loadWorkPlans(projectRoot)
  const workPlanErrors = validateWorkPlans(workPlanCatalogue, principles)
  checks.push({ name: "work plan registry", valid: workPlanErrors.length === 0, detail: workPlanErrors.length ? workPlanErrors.join(", ") : `${workPlanCatalogue.workPlans.length} work plan record(s) valid` })
  // A station nothing can prove must say so rather than closing on prose with
  // the record showing a proof that never ran.
  const provableStations = inspectWorkflow({ config: null, pages: [], learning: { schemaVersion: 1, entries: [] } }).stations.map((station) => station.id)
  const proofSurfaceErrors = validateWorkPlanProofs(workPlanCatalogue, provableStations)
  checks.push({ name: "work plan proof surface", valid: proofSurfaceErrors.length === 0, detail: proofSurfaceErrors.length ? proofSurfaceErrors.join(", ") : "every station is proved by Desyium or declared unprovable" })
  // Plans, the principle route, the spine and every description of planning
  // (skills, agents, README, and the working-method router when present)
  // against the system builder (lib/system-alignment.mjs).
  {
    const { checkSystemAlignment } = await import("../lib/system-alignment.mjs")
    const alignment = checkSystemAlignment({ productionStations: PRODUCTION_STATIONS })
    checks.push({ name: "system builder alignment", valid: alignment.valid, detail: alignment.valid ? `${alignment.checked.length} part(s) of Dysium plan the system builder's way` : alignment.errors.join("; ") })
  }
  // An open ledger with an unfinished station is the visible record of work the
  // user asked for and the system has not yet carried through.
  const workLedgers = await loadWorkPlanLedgers(projectRoot)
  const workLedgerErrors = workLedgers.flatMap((ledger) => validateWorkPlanLedger(ledger))
  const summaries = workLedgers.map((ledger) => summarizeLedger(ledger))
  const openLedgers = summaries.filter((summary) => !summary.finished)
  // A ledger whose stations all closed but whose goal was judged unmet is not
  // done. Reporting it as complete is how "the commands ran" becomes "it works".
  const unmetGoals = summaries.filter((summary) => summary.finished && summary.goalMet === false)
  // Stations that closed having built nothing. A plan reading 6 of 7 complete
  // while three of those six produced no primitive, no motion and no authored
  // seam is a plan whose progress number says nothing about whether the page has
  // visual work on it. Reported rather than failed: declining can be right, and
  // it is the user who confirmed each one at its gate. What must not happen is it
  // going unnoticed.
  const declinedWork = summaries.flatMap((summary) => (summary.declined ?? []).map((entry) => ({ ledger: summary.id, ...entry })))
  const ledgerDetail = workLedgerErrors.length
    ? workLedgerErrors.join(", ")
    : [
      openLedgers.length ? `${openLedgers.length} open: ${openLedgers.map((summary) => `${summary.id} at ${summary.nextStation} (${summary.complete}/${summary.total})`).join("; ")}` : null,
      unmetGoals.length ? `${unmetGoals.length} finished with goal unmet: ${unmetGoals.map((summary) => `${summary.id} (${summary.goalVerdict})`).join("; ")}` : null,
      declinedWork.length ? `${declinedWork.length} station(s) produced nothing by decision: ${declinedWork.map((entry) => `${entry.ledger} ${entry.station} (${entry.reason})`).join("; ")}` : null,
      !openLedgers.length && !unmetGoals.length ? `${workLedgers.length} work ledger(s) complete with goals met` : null,
    ].filter(Boolean).join(" | ")
  checks.push({ name: "work plan ledgers", valid: workLedgerErrors.length === 0 && unmetGoals.length === 0, detail: ledgerDetail })
  // A campaign is the route to production, so a hole in it is a hole in the
  // product. An uncovered station means the route cannot reach production at
  // all, and a next leg with no recorded intent means its method would be
  // reinvented rather than read back.
  const campaignSummaries = (await loadCampaigns(projectRoot)).map((campaign) => summarizeCampaign(campaign))
  const openCampaigns = campaignSummaries.filter((summary) => !summary.finished)
  const holedCampaigns = campaignSummaries.filter((summary) => summary.uncovered.length)
  const methodlessCampaigns = openCampaigns.filter((summary) => summary.nextLeg && !summary.nextLegIntent)
  const campaignDetail = [
    holedCampaigns.length ? `${holedCampaigns.length} with uncovered stations: ${holedCampaigns.map((summary) => `${summary.id} (${summary.uncovered.join(", ")})`).join("; ")}` : null,
    methodlessCampaigns.length ? `${methodlessCampaigns.length} whose next leg has no recorded intent: ${methodlessCampaigns.map((summary) => `${summary.id} at ${summary.nextLeg}`).join("; ")}` : null,
    openCampaigns.length ? `${openCampaigns.length} open: ${openCampaigns.map((summary) => `${summary.id} at ${summary.nextLeg} (${summary.complete}/${summary.total})`).join("; ")}` : null,
    !campaignSummaries.length ? "no campaigns in this project" : null,
    campaignSummaries.length && !openCampaigns.length ? `${campaignSummaries.length} campaign(s) complete` : null,
  ].filter(Boolean).join(" | ")
  checks.push({ name: "campaign routes", valid: holedCampaigns.length === 0 && methodlessCampaigns.length === 0, detail: campaignDetail })
  // A fix that lives on a branch is a fix nobody has. Measured on 2026-10-12:
  // the verdict-honesty guard was described as "enforced in the CLI" while 15
  // of its 22 assertions failed on the tree every project invokes, because the
  // branch carrying it had never merged. Fifteen branches sat unmerged, the
  // oldest sixty days. This check reads the repository the running binary is
  // loaded from and names every branch it does not contain that is older than
  // two days, so a fix is reported as landed only when it has landed.
  checks.push({ ...await inspectUnlandedBranches(resolve(import.meta.dirname, "..")), reported: true })
  // The tree this binary runs from, against the tree the normal launcher
  // resolves. On 2026-10-12 the launcher ran a tree 43 commits behind the one
  // carrying the station workflow, and nothing a project ran could say so.
  // This check compares the two realpaths and names both when they differ, so
  // "which desyium is this" is answered by the doctor people actually run.
  checks.push(await inspectLauncherTarget(resolve(import.meta.dirname, "..")))
  const failures = [...validateComponents(componentCatalogue), ...validateComponentJobs(componentCatalogue), ...validateComponentLayering(componentCatalogue), ...validatePrimitives(primitiveCatalogue), ...validateRecipes(recipeCatalogue, primitiveCatalogue), ...layoutErrors, ...formLayoutErrors, ...connectionErrors, ...pageSetErrors, ...workPlanErrors, ...workLedgerErrors, ...validateBlocks(blockCatalogue), ...validateBlockTypes(blockCatalogue), ...validateThemes(themeCatalogue, componentCatalogue, recipeCatalogue, blockCatalogue, primitiveCatalogue), ...validateExperiences(experienceCatalogue), ...validateIntegrations(await loadIntegrations()), ...pageErrors, ...intentErrors, ...moduleErrors, ...frappeErrors, ...scaffoldErrors, ...systemErrors, ...appErrors, ...planningErrors, ...logicErrors, ...proofErrors, ...appSourceErrors, ...integrationErrors, ...integrationScaffoldErrors, ...checks.filter((check) => !check.valid && !check.reported && !["page blueprints", "intent contracts", "module contracts", "frappe backend blueprints", "frappe backend scaffolds", "system compile reports", "app composition manifests", "app source manifests", "integration plans", "integration scaffolds", "layout registry", "form layout registry", "connection registry", "page set registry", "work plan registry", "planning contracts", "business logic contracts", "proof workbooks"].includes(check.name)).map((check) => `${check.name}: ${check.detail}`)]
  if (options.json) console.log(JSON.stringify({ valid: failures.length === 0, profile: projectProfile, projectRoot, checks, errors: failures }, null, 2))
  else console.table(checks.map((check) => ({ check: check.name, result: check.valid ? "PASS" : check.reported ? "REPORTED" : "FAIL", detail: check.detail })))
  if (failures.length) throw new Error(failures.join("\n"))
}

const createRegistryRecord = async (kind = subject) => {
  if (kind === subject && options.scope !== "user") await prepareConsumerProject({ requireConfig: false })
  const id = kind === subject ? rest[0] : positionals[2]
  const result = kind === "component" ? await scaffoldComponent(projectRoot, id, options) : kind === "primitive" ? await scaffoldPrimitive(projectRoot, id, options) : kind === "recipe" ? await scaffoldRecipe(projectRoot, id, options) : kind === "block" ? await scaffoldBlock(projectRoot, id, options) : kind === "theme" ? await scaffoldTheme(projectRoot, id, options) : null
  if (!result) throw new Error("create requires a project path, component, primitive, recipe, block, or theme.")
  console.log(`Created registry draft: ${result.recordPath}`)
  if (result.sourcePath) console.log(`Created reusable source: ${result.sourcePath}`)
  console.log("Complete every TODO, implement its source/renderer, then run desyium registry check.")
}

const registryKindForPromotion = (kind) => {
  if (kind === "primitive") return "primitives"
  if (kind === "recipe") return "recipes"
  if (kind === "theme") return "themes"
  return null
}

const themeLifecycleProof = () => {
  const references = typeof options.references === "string" ? options.references.split(",").map((item) => item.trim()).filter(Boolean) : []
  return {
    references,
    brandMeaning: typeof options["brand-meaning"] === "string" ? options["brand-meaning"] : "",
    crossProjectUse: typeof options["cross-project"] === "string" ? options["cross-project"] : "",
    responsive: typeof options.responsive === "string" ? options.responsive : "",
    freshConsumer: typeof options["fresh-consumer"] === "string" ? options["fresh-consumer"] : "",
  }
}

// desyium overview: writes and prints DYSIUM.md for this planning root.
// --json prints the gathered data instead, for tools that want the numbers.
const overviewCommand = async () => {
  if (subject === "help") return console.log("desyium overview tree [--open] [--cwd <planning root>]   writes DYSIUM-tree.html now: the Dysium workspace's view of this project (overview writes refresh it in the background when its records change); --open refreshes it only if it is out of date and opens it in Chrome, which is how a tree is handed to the user\ndesyium overview [--cwd <planning root>] [--json]   writes DYSIUM.md: the product map, campaigns, work plans and stations, question work, open issues, the improvement bin, and Dysium coverage")
  if (subject === "whole") {
    // Dysium itself rather than a project: every part and what it is joined to.
    const { renderWholePage, WHOLE_HTML_FILE } = await import("../lib/whole-page.mjs"), path = resolve(typeof options.out === "string" ? options.out : requestedRoot, typeof options.out === "string" ? "." : WHOLE_HTML_FILE)
    const { writeFile } = await import("node:fs/promises"); await writeFile(path, renderWholePage())
    return console.log(options.open ? `Opened in Chrome: ${(await import("../lib/tree-page.mjs")).openInChrome(path)}` : path)
  }
  if (subject === "tree") {
    // DYSIUM-tree.html now, in the foreground: the workspace's view of this
    // project (lib/tree-page.mjs). Overview writes schedule the same thing in
    // the background.
    const page = await import("../lib/tree-page.mjs")
    try {
      if (!(await import("node:fs")).existsSync(resolve(projectRoot, ".desyium"))) throw new Error(`${projectRoot} has no .desyium folder, so it is not a planning root.`)
      if (options.open) {
        // The handover: refreshed when anything it shows changed, then opened.
        const path = page.treePageIsCurrent(projectRoot) ? resolve(projectRoot, page.TREE_HTML_FILE) : await page.writeTreePage(projectRoot)
        console.log(`Opened in Chrome: ${page.handOverTreePage(projectRoot, path)}`)
      } else console.log(await page.writeTreePage(projectRoot))
    } finally { if (options["release-lock"]) page.releaseTreePageLock(projectRoot) }
    return
  }
  const written = await refreshOverview(projectRoot, { quiet: false })
  if (!written) throw new Error(`${projectRoot} has no .desyium folder, so it is not a planning root. Route a request here first with desyium plan route.`)
  if (options.json) {
    const { data } = written
    return console.log(JSON.stringify({ path: written.path, prefix: data.prefix, declared: data.declared, coverage: data.coverage, needsYou: { awaitingUser: data.awaitingUser, provisional: data.provisional, expiredWaivers: data.waivers.filter((row) => row.state === "expired"), owedBlockers: data.deferrals.filter((row) => !row.paid) } }, null, 2))
  }
  process.stdout.write(await readFile(written.path, "utf8"))
}

const registryCheck = async () => {
  if (subject === "path") {
    const scope = options.scope ?? "user"
    console.log(scope === "user" ? registryRoot("user") : registryRoot(scope, requestedRoot))
    return
  }
  if (subject === "init") {
    console.log(`Initialized user registry: ${await initializeUserRegistry()}`)
    return
  }
  if (subject === "export") {
    if (!rest[0]) throw new Error("registry export requires a directory.")
    console.log(`Exported user registry to ${await exportUserRegistry(resolve(requestedRoot, rest[0]))}`)
    return
  }
  if (subject === "import") {
    if (!rest[0]) throw new Error("registry import requires a directory.")
    console.log(`Imported user registry into ${await importUserRegistry(resolve(requestedRoot, rest[0]), { force: Boolean(options.force) })}`)
    return
  }
  if (subject === "promote") {
    const [kind, id] = rest
    const registryKind = registryKindForPromotion(kind)
    if (!registryKind || !id) throw new Error("registry promote requires primitive|recipe|theme <id>.")
    const scope = options.scope ?? "user"
    if (!["user", "project"].includes(scope)) throw new Error("Promotion scope must be user or project.")
    if (kind === "theme") {
      for (const proof of ["references", "brand-meaning", "cross-project", "responsive", "fresh-consumer"]) if (!options[proof]) throw new Error(`Theme promotion requires --${proof} proof.`)
    } else {
      for (const proof of ["runtime", "responsive", "fresh-consumer"]) if (!options[proof]) throw new Error(`Promotion requires --${proof} proof.`)
    }
    const path = recordPath(scope, projectRoot, registryKind, id)
    const record = await readJson(path)
    if (record.status !== "candidate") throw new Error(`${id}: only candidate ${registryKind} can be promoted.`)
    if (kind === "primitive") {
      if (!record.implementation) throw new Error(`${id}: an implementation is required before promotion.`)
      const renderer = scope === "user"
        ? resolve(sourceRoot(scope, projectRoot, "primitives", id), "Layer.vue")
        : resolve(projectRoot, record.projectSource ?? `src/primitives/${id}`, "Layer.vue")
      const { readFile } = await import("node:fs/promises")
      const source = await readFile(renderer, "utf8")
      if (source.includes("desyium-primitive-placeholder")) throw new Error(`${id}: replace the generated placeholder renderer before promotion.`)
    }
    const promoted = kind === "theme"
      ? { ...record, status: "approved", lifecycle: { ...(record.lifecycle ?? {}), origin: scope, promotion: "Approved with reference, brand, cross-project, responsive, and fresh-consumer evidence.", demotion: "Demote when evidence becomes stale, contradicted, or too project-specific to reuse." }, lifecycleProof: themeLifecycleProof() }
      : { ...record, status: "ready", proof: { registry: true, runtime: true, responsive: true, freshConsumer: true } }
    await writeJson(path, promoted)
    const primitiveCatalogue = await loadPrimitives(projectRoot)
    const errors = kind === "primitive"
      ? validatePrimitives(primitiveCatalogue)
      : kind === "recipe"
        ? validateRecipes(await loadRecipes(projectRoot), primitiveCatalogue)
        : validateThemes(await loadThemes(projectRoot), await loadComponents(projectRoot), await loadRecipes(projectRoot), await loadBlocks(projectRoot), primitiveCatalogue)
    if (errors.length) {
      await writeJson(path, record)
      throw new Error(errors.join("\n"))
    }
    console.log(`Promoted ${kind} ${id} to ${promoted.status} in the ${scope} registry.`)
    return
  }
  if (subject === "demote") {
    const [kind, id] = rest
    if (kind !== "theme" || !id) throw new Error("registry demote requires theme <id>.")
    if (typeof options.reason !== "string") throw new Error("Theme demotion requires --reason proof.")
    const scope = options.scope ?? "user"
    if (!["user", "project"].includes(scope)) throw new Error("Demotion scope must be user or project.")
    const path = recordPath(scope, projectRoot, "themes", id)
    const record = await readJson(path)
    if (record.status !== "approved") throw new Error(`${id}: only approved themes can be demoted.`)
    await writeJson(path, { ...record, status: "candidate", lifecycle: { ...(record.lifecycle ?? {}), demotion: options.reason }, lifecycleProof: { ...(record.lifecycleProof ?? {}), demotedReason: options.reason } })
    console.log(`Demoted theme ${id} to candidate in the ${scope} registry.`)
    return
  }
  if (subject !== "check") throw new Error("registry requires path, init, export, import, promote, demote, or check.")
  try { await prepareConsumerProject({ requireConfig: false }) } catch {}
  const components = await loadComponents(projectRoot)
  const primitives = await loadPrimitives(projectRoot)
  const recipes = await loadRecipes(projectRoot)
  const layouts = await loadLayouts(projectRoot)
  const formLayouts = await loadFormLayouts(projectRoot)
  const connections = await loadConnections(projectRoot)
  const errors = [...validateComponents(components), ...validateComponentJobs(components), ...validateComponentLayering(components), ...validatePrimitives(primitives), ...validateRecipes(recipes, primitives), ...validateLayouts(layouts), ...validateFormLayouts(formLayouts), ...validateConnections(connections)]
  const blocks = await loadBlocks(projectRoot)
  errors.push(...validateBlocks(blocks))
  errors.push(...validateBlockTypes(blocks))
  const pageSets = await loadPageSets(projectRoot)
  errors.push(...validatePageSets(pageSets, blocks))
  const workPlans = await loadWorkPlans(projectRoot)
  errors.push(...validateWorkPlans(workPlans, await loadPrinciples(projectRoot)))
  const themes = await loadThemes(projectRoot)
  errors.push(...validateThemes(themes, components, recipes, blocks, primitives))
  const experiences = await loadExperiences()
  errors.push(...validateExperiences(experiences))
  const features = await loadFeatures()
  errors.push(...validateFeatures(features, { components: components.components, componentJobs: components.jobs, primitives: primitives.primitives, blockTypes: blocks.types, capabilities: experiences.capabilities, experiences: experiences.experiences }))
  errors.push(...validateApplicationFeatures(await loadApplicationFeatures()))
  const integrations = await loadIntegrations()
  errors.push(...validateIntegrations(integrations))
  errors.push(...validatePrinciples(await loadPrinciples(projectRoot)))
  if (errors.length) throw new Error(errors.join("\n"))
  console.log(`Registry valid: ${components.components.length} executable components, ${(components.jobs ?? []).length} component jobs, ${primitives.primitives.length} primitives, ${recipes.recipes.length} visual recipes, ${layouts.layouts.length} layouts, ${formLayouts.layouts.length} form layouts, ${pageSets.pageSets.length} page sets, ${workPlans.workPlans.length} work plans, ${connections.profiles.length} connection profiles, ${blocks.blocks.length} executable blocks, ${(blocks.types ?? []).length} block types, ${themes.themes.length} themes, ${experiences.experiences.length} experiences, ${features.features.length} advanced features, ${features.specialists.length} specialist families, ${integrations.integrations.length} integrations, ${primitives.renderers.length} renderers.`)
}

const migrate = async () => {
  await prepareConsumerProject({ requireConfig: false })
  const config = await migrateLegacyConfig(projectRoot)
  await synchronize(config, { install: false })
  console.log(`Migrated provisional configuration to ${configName}. The prior file is preserved as design-system.config.json.migrated.`)
}

const releaseCheck = async () => {
  if (!["check", "plugins"].includes(subject)) throw new Error("release requires check or plugins.")
  const errors = await validateRelease()
  if (errors.length) throw new Error(errors.join("\n"))
  const packageJson = await readJson(resolve(import.meta.dirname, "../package.json"))
  console.log(`Release source valid: ${packageJson.name}@${packageJson.version}.`)
  if (subject !== "plugins") return
  const { buildPlugins } = await import("../lib/ship.mjs")
  const made = buildPlugins({ repo: typeof options.repo === "string" ? options.repo : null, to: typeof options.to === "string" ? resolve(requestedRoot, options.to) : resolve(requestedRoot, "dist") })
  console.log(`\nMade ${made.to}, published ${made.published}.`)
  for (const row of made.written) console.log(`  ${row.name}${row.bytes ? `  ${(row.bytes / 1e6).toFixed(1)} MB` : row.files ? `  ${row.files} files` : ""}`)
  console.log(`\nClaude:   ${made.claude.join("\n          ")}\nChatGPT:  ${made.chatgpt.join("\n          ")}`)
}

try {
  if (["help", "--help", "-h"].includes(command)) help()
  else if (["version", "--version", "-v"].includes(command)) {
    // The package version alone said 0.4.1 for a tree 43 commits behind the
    // one carrying the integrated workflow, so "which desyium is this" could
    // not be answered from the launcher. Print the source revision beside it.
    const { spawn } = await import("node:child_process")
    const repoRoot = resolve(import.meta.dirname, "..")
    const revision = await new Promise((done) => {
      const child = spawn("git", ["-C", repoRoot, "describe", "--always", "--dirty"], { stdio: ["ignore", "pipe", "ignore"] })
      let out = ""; child.stdout.on("data", (chunk) => { out += chunk }); child.on("error", () => done(null)); child.on("close", (code) => done(code === 0 ? out.trim() : null))
    })
    console.log(`${(await readJson(resolve(import.meta.dirname, "../package.json"))).version}${revision ? ` (${revision}, ${repoRoot})` : ""}`)
  }
  else if (command === "create") await createProject()
  else if (command === "init") await initialize()
  else if (command === "migrate") await migrate()
  else if (command === "find") await find()
  else if (command === "show") await show()
  else if (command === "list") await list()
  else if (command === "info") await info()
  else if (command === "preset") await presetCommand()
  else if (command === "theme") await themeCommand()
  else if (command === "surface") await surfaceCommand()
  else if (command === "resume") await resumeCommand()
  else if (command === "architecture") await architectureCommand()
  else if (command === "experience") await experienceCommand()
  else if (command === "feature") await featureCommand()
  else if (command === "application") await applicationCommand()
  else if (command === "recipe") await recipeCommand()
  else if (command === "layout") await layoutCommand()
  else if (command === "page") await pageCommand()
  else if (command === "intent") await intentCommand()
  else if (command === "form") await formCommand()
  else if (command === "calculation") await calculationCommand()
  else if (command === "trace") await traceCommand()
  else if (command === "planning") await planningCommand()
  else if (command === "logic") await logicCommand()
  else if (command === "proof") await proofCommand()
  else if (command === "system") await systemCommand()
  else if (command === "build") await buildCommand()
  else if (command === "app") await appCommand()
  else if (command === "integration") await integrationCommand()
  else if (command === "frappe") await frappeCommand()
  else if (command === "brief") await briefCommand()
  else if (command === "brand") await brandCommand()
  else if (command === "moodboard") await moodboardCommand()
  else if (command === "plan") await planCommand()
  else if (command === "campaign") await campaignCommand()
  else if (command === "scope") scopeCommand()
  else if (command === "select") await selectCommand()
  else if (command === "principles") await principlesCommand()
  else if (command === "context") await contextCommand()
  else if (command === "workflow") await workflowCommand()
  else if (command === "review") await reviewCommand()
  else if (command === "learn") await learnCommand()
  else if (command === "audit") await auditCommand()
  else if (command === "features") await featuresCommand()
  else if (command === "page-map") await pageMapCommand()
  else if (command === "design") await designCommand()
  else if (command === "add") await changeSelection("add")
  else if (command === "remove") await changeSelection("remove")
  else if (command === "sync") await sync()
  else if (command === "doctor") await doctor()
  else if (command === "registry") await registryCheck()
  else if (command === "release") await releaseCheck()
  else if (command === "overview") await overviewCommand()
  else if (command === "install") {
    const { planInstall } = await import("../lib/system-install.mjs")
    const plan = planInstall({ apply: Boolean(options.apply), force: Boolean(options.force), ...(typeof options.home === "string" ? { home: resolve(options.home) } : {}) })
    console.log(JSON.stringify(plan, null, 2))
    if (!options.apply) console.error("Dry run: nothing was written. Pass --apply to install.")
  }
  else if (command === "skills") {
    const { syncPackagedSkills } = await import("../lib/system-install.mjs")
    if (subject !== "sync") throw new Error("skills requires sync: desyium skills sync [--apply] [--from <skills folder>] refreshes the package's skills from the authoritative copy.")
    console.log(JSON.stringify(syncPackagedSkills({ apply: Boolean(options.apply), ...(typeof options.from === "string" ? { from: resolve(options.from) } : {}) }), null, 2))
  }
  else throw new Error(`Unknown command: ${command}`)
} catch (error) {
  console.error(`desyium: ${error.message}`)
  process.exitCode = 1
}
// A planning root's DYSIUM.md follows its records: every command that changed
// them rewrites it, so the tree the user opens is the one the ledgers hold.
if (!process.exitCode && STATE_CHANGING[command]?.(subject)) await refreshOverview(projectRoot)

// endregion CLI ORCHESTRATION
