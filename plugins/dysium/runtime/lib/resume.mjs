import { readdir } from "node:fs/promises"
import { resolve } from "node:path"
import { inspectWorkLedgerFiles, summarizeAuditedWork } from "./workflow-recovery-audit.mjs"
import { inspectQuestionWorkFiles, nextQuestionStation } from "./question-workflow-context.mjs"
import { detectArchitecture, resolveArchitectureAdapter } from "./architecture.mjs"
import { findConfig, loadConfig } from "./config.mjs"
import { exists, readJson, writeGeneratedJson } from "./io.mjs"
import { inspectCampaignFiles, loadWorkPlanLedgers, summarizeCampaign, summarizeLedger } from "./work-plan.mjs"
import { inspectCommonProductEntry } from "./product-map-adapter.mjs"

// =============================================================================
// region PROJECT RESUMPTION
// =============================================================================

const artifacts = [
  ["project-orientation", ".desyium/brief.json"], ["brand-discovery", ".desyium/moodboard.json"],
  ["brand-interpretation", ".desyium/brand.json"], ["complete-theme", "desyium.config.json"],
  ["executable-foundation", "src/desyium/index.js"], ["page-block-architecture", ".desyium/pages"],
  ["context-restoration", ".desyium/context/project.json"], ["design-acceptance", ".desyium/design-review.json"],
]

const inferStation = async (projectRoot, config, hint) => {
  if (hint) return { id: hint, reason: "explicit station hint" }
  let current = "project-orientation"
  const evidence = []
  for (const [station, path] of artifacts) if (await exists(resolve(projectRoot, path))) { current = station; evidence.push(path) }
  if (config?.blocks?.length) { current = "block-production"; evidence.push(`${config.blocks.length} selected blocks`) }
  if (config?.experiences?.length) { current = "experience-production"; evidence.push(`${config.experiences.length} registered experiences`) }
  const reviewPath = resolve(projectRoot, ".desyium/design-review.json")
  if (await exists(reviewPath)) {
    try {
      const review = await readJson(reviewPath)
      if (review.userVerdict?.status === "rejected") { current = "design-polish"; evidence.push("user design verdict is rejected") }
    } catch (error) { return { id: current, reason: "Design review artifact requires repair", evidence, errors: [{ file: reviewPath, errors: [error.message] }] } }
  }
  return { id: current, reason: evidence.at(-1) ?? "no Desyium artifacts yet", evidence }
}

export const inspectProjectState = async (requestedRoot, { frontend, station } = {}) => {
  const recoveryErrors = []
  let detected, architecture
  try { detected = await detectArchitecture(requestedRoot, { frontend }) }
  catch (error) {
    recoveryErrors.push({ source: "architecture-detection", errors: [error.message] })
    detected = { requestedRoot: resolve(requestedRoot), projectRoot: resolve(requestedRoot, frontend ?? "."),
      id: "unresolved", framework: "unknown", profile: "unresolved", confidence: "unresolved" }
  }
  try { architecture = await resolveArchitectureAdapter(detected) }
  catch (error) { recoveryErrors.push({ source: "architecture-catalogue", errors: [error.message] }) }
  if (recoveryErrors.length) architecture = { id: "unresolved", name: "Unresolved architecture", status: "unresolved", preserve: [], detected }
  const found = await findConfig(detected.projectRoot)
  let config = null
  if (found && !found.legacy) {
    try { config = await loadConfig(detected.projectRoot) }
    catch (error) { recoveryErrors.push({ source: found.path, errors: [error.message] }) }
  }
  const currentStation = await inferStation(detected.projectRoot, config, station)
  const entries = await readdir(detected.projectRoot).catch(() => [])
  const mode = config ? "resume" : architecture.status === "ready" ? "initialize-or-adapt" : "adapt"
  const missingHandoffs = []
  for (const failure of recoveryErrors) missingHandoffs.push(`Workflow input ${failure.source} requires repair: ${failure.errors.join("; ")}`)
  const inspectedQuestions = await inspectQuestionWorkFiles(detected.projectRoot)
  const openQuestions = inspectedQuestions.records.filter(work => !work.complete)
  const selectedQuestionWork = openQuestions.find(work => work.id === inspectedQuestions.activeWorkId)
    ?? (openQuestions.length === 1 ? openQuestions[0] : null)
  for (const failure of currentStation.errors ?? []) missingHandoffs.push(`Workflow artifact ${failure.file} requires repair: ${failure.errors.join("; ")}`)
  for (const failure of inspectedQuestions.errors) missingHandoffs.push(`Question work ${failure.file} requires repair: ${failure.errors.join("; ")}`)
  // A cold session is told where the map is, not only that work is open: the
  // rendered Functionality Map is what the router says memory must hold, and
  // a session that cannot find it re-derives the plan from artifacts.
  for (const work of openQuestions) missingHandoffs.push(`Open question work ${work.id}, revision ${work.revision ?? 0}: ${nextQuestionStation(work)}. Functionality map: desyium question map ${work.id}. Original request: ${work.request}`)
  if (!config) missingHandoffs.push("Desyium project configuration")
  if (architecture.status !== "ready") missingHandoffs.push(`Executable ${architecture.name} adapter (${architecture.status})`)
  // An open work ledger outranks the inferred station. Resuming from artifacts
  // alone reported "executable-foundation" while a nine-station ledger sat open
  // at station three, which is how a resumed session abandons the plan.
  const inspectedWork = await inspectWorkLedgerFiles(detected.projectRoot)
  const workLedgers = inspectedWork.records.map(summarizeAuditedWork)
  for (const failure of inspectedWork.errors) missingHandoffs.push(`Work ledger ${failure.id ?? failure.file} requires repair: ${failure.errors.join("; ")}`)
  const openWork = workLedgers.filter((ledger) => !ledger.finished)
  const unmetWork = workLedgers.filter((ledger) => ledger.finished && ledger.goalMet === false)
  for (const ledger of openWork) missingHandoffs.push(`Open work plan ${ledger.id} (${ledger.planId}) at station ${ledger.nextStation}, ${ledger.complete}/${ledger.total} complete`)
  for (const ledger of unmetWork) missingHandoffs.push(`Work plan ${ledger.id} closed with its goal unmet: ${ledger.goalVerdict}`)
  // A campaign outranks both, because it is the only record of the whole route
  // to production. Without it a resumed session sees one open plan, finishes it,
  // and reports done while the rest of the route sits unclaimed in a file
  // nobody read. The next leg's recorded intent is surfaced here so the method
  // is read back rather than reinvented.
  // One corrupt campaign file used to empty this list, so an interrupted
  // route disappeared from resume while its ledgers stayed. Readable campaigns
  // are summarised; the broken one is named below as a recovery error.
  const inspectedCampaigns = await inspectCampaignFiles(detected.projectRoot)
  const campaigns = inspectedCampaigns.campaigns.map((campaign) => summarizeCampaign(campaign))
  const openCampaigns = campaigns.filter((campaign) => !campaign.finished)
  for (const campaign of openCampaigns) {
    missingHandoffs.push(`Open campaign ${campaign.id} at leg ${campaign.nextLeg}, ${campaign.complete}/${campaign.total} legs complete. Goal: ${campaign.goal}`)
    if (!campaign.nextLegIntent) missingHandoffs.push(`Campaign ${campaign.id} leg ${campaign.nextLeg} has no recorded intent, so its method would have to be reinvented`)
    if (campaign.uncovered.length) missingHandoffs.push(`Campaign ${campaign.id} covers no plan for: ${campaign.uncovered.join(", ")}`)
  }
  const productEntry = inspectCommonProductEntry(detected.projectRoot)
  if (productEntry?.route === "recover" || productEntry?.blockers?.length) missingHandoffs.push(`Product map requires ${productEntry.route}: ${JSON.stringify(productEntry.blockers ?? productEntry.next?.blockers ?? [])}`)
  return {
    schemaVersion: 1, inspectedAt: new Date().toISOString(), requestedRoot: detected.requestedRoot,
    projectRoot: detected.projectRoot, mode: openWork.length || openQuestions.length ? "resume" : mode, architecture, currentStation,
    desyium: { initialized: Boolean(config), legacyConfig: Boolean(found?.legacy), selections: config ? { theme: config.theme, components: config.components.length, primitives: config.primitives.length, blocks: config.blocks.length, surfaces: config.surfaces.length, experiences: config.experiences.length } : null },
    preservedBoundaries: architecture.preserve,
    existingSignals: entries.filter((name) => ["src", "app", "pages", "frontend", "package.json", "hooks.py", "desyium.config.json", ".desyium"].includes(name)),
    missingHandoffs,
    recoveryErrors,
    workPlans: { open: openWork, goalUnmet: unmetWork, invalid: inspectedWork.errors },
    questionWork: { open: openQuestions, all: inspectedQuestions.records, invalid: inspectedQuestions.errors,
      activeWorkId: inspectedQuestions.activeWorkId ?? null, selectedId: selectedQuestionWork?.id ?? null },
    campaigns: { open: openCampaigns, all: campaigns, invalid: inspectedCampaigns.errors },
    productEntry,
    nextValidStation: productEntry?.route === "recover" || productEntry?.blockers?.length ? "product-map-recovery"
      : inspectedWork.errors.length || inspectedQuestions.errors.length || inspectedCampaigns.errors.length ? "workflow-ledger-recovery"
      : recoveryErrors.length || currentStation.errors?.length ? "workflow-artifact-recovery"
      : selectedQuestionWork ? nextQuestionStation(selectedQuestionWork)
      : openQuestions.length ? "question-work-selection"
      : openWork[0]?.nextStation ? openWork[0].nextStation
      : missingHandoffs.some((item) => item.startsWith("Executable")) ? "architecture-adaptation"
      : currentStation.id,
    nextValidLeg: openCampaigns[0]?.nextLeg ?? null,
  }
}

export const saveResumeReport = async (projectRoot, report) => {
  await writeGeneratedJson(resolve(projectRoot, ".desyium/resume.json"), report)
  return report
}

// endregion PROJECT RESUMPTION
