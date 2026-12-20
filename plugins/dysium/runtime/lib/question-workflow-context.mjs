import { readdir, readFile } from "node:fs/promises"
import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { readQuestionWork } from "./question-workflow-store.mjs"
import { openFollowups, questionWorkStatus } from "./question-workflow.mjs"
import { nextQuestionAction } from "./question-workflow-next.mjs"
import { loadPrinciples, resolvePrincipleContext } from "./principles.mjs"

// =============================================================================
// region QUESTION WORKFLOW CONTEXT
// =============================================================================

async function jsonNames(directory) {
  try { return (await readdir(directory)).filter(name => name.endsWith(".json")).sort() }
  catch (error) { if (error.code === "ENOENT") return []; throw error }
}

export async function inspectQuestionWorkFiles(projectRoot) {
  return inspectQuestionWorkFilesSync(projectRoot)
}

export function inspectQuestionWorkFilesSync(projectRoot) {
  const root = resolve(projectRoot), directory = resolve(root, ".desyium/question-workflow")
  const records = [], errors = []
  let activeWorkId = null
  let names
  try { names = readdirSync(directory).filter(name => name.endsWith(".json")).sort() }
  catch (error) { return { records, errors: error.code === "ENOENT" ? [] : [{ file: directory, errors: [error.message] }] } }
  for (const file of names) {
    try {
      if (file === "active") continue
      if (file === "active.json") {
        const binding = JSON.parse(readFileSync(resolve(directory, file), "utf8"))
        if (!["workId", "packetId", "sessionId", "actor", "projectRoot"].every(key => typeof binding[key] === "string" && binding[key].trim())
          || resolve(binding.projectRoot) !== root) throw new Error("Invalid active question binding metadata")
        activeWorkId = binding.workId
        continue
      }
      const work = readQuestionWork(root, file.slice(0, -5))
      const status = questionWorkStatus(work)
      const discoveredQuestions = Object.entries(work.answers).flatMap(([questionId, answer]) =>
        openFollowups(work, answer).map(question => ({ questionId, question })))
      records.push({ ...status, action: nextQuestionAction(work), complete: status.complete && !discoveredQuestions.length, request: work.request, path: resolve(directory, file),
        projectRoot: root, targetUrl: work.targetUrl,
        nextQuestions: (status.ready ?? []).map(id => ({ id,
          phase: id === "map-review" ? "map-review" : work.graph.questions.find(row => row.id === id).phase })),
        constraints: work.graph?.constraints ?? [],
        discoveredQuestions })
    } catch (error) { errors.push({ file, errors: [error.message] }) }
  }
  if (activeWorkId && !records.some(work => work.id === activeWorkId)) errors.push({ file: "active.json", errors: ["Active binding refers to missing or invalid question work"] })
  return { records, errors, activeWorkId }
}

export function nextQuestionStation(work) {
  if (work.action.type === "exploration") return work.action.exploreScope ? `problem-exploration:${work.action.exploreScope}` : "problem-exploration"
  if (work.action.type === "merge") return "problem-exploration:merge"
  if (work.action.type === "revise-map") return "question-map-revision"
  if (work.action.type === "blocked") return "question-scope-resolution"
  if (work.action.type === "complete") return "question-complete"
  return `question-${work.action.phase}`
}

// Resolve only a recorded binding. An unbound general investigation must not
// inherit arbitrary website principles just because the CLI owns a catalogue.
export async function resolveQuestionStationContext(root, work, { catalogue } = {}) {
  const directory = resolve(root, ".desyium/work"), bindings = [], errors = []
  for (const file of await jsonNames(directory)) {
    try {
      const ledger = JSON.parse(await readFile(resolve(directory, file), "utf8"))
      for (const station of ledger.stations ?? []) if (station.questionWork?.id === work.id)
        bindings.push({ ledgerId: ledger.id, ledgerPath: resolve(directory, file), station })
    } catch (error) { errors.push({ file, errors: [error.message] }) }
  }
  if (bindings.length > 1) throw new Error("Question work has multiple station bindings; choose one deliberately")
  if (!bindings.length) return { binding: null, principles: null, ledgerErrors: errors,
    routingGap: "Question work is not bound to a station; resolve governing system context before implementation." }
  const { ledgerId, ledgerPath, station } = bindings[0]
  if (station.questionWork.revision !== work.revision) throw new Error("Question station binding is stale; rebind the current map deliberately")
  if (station.status === "complete") throw new Error("Bound station is already complete; reopen it before dispatch")
  // The plan can refuse the bound station, and until now nothing on the
  // dispatch path asked. A work bound to station 4 issued packets with full
  // principles for thirteen revisions while stations 2 and 3 were pending and
  // authorizeStation refused it by name. That is this map's own named defect:
  // the station that produces something visible runs before the stations that
  // decide its inputs. Asking the question is cheap; answering it correctly is
  // the distinction between phases. Exploring a blocked station is how it gets
  // unblocked, so analysis, solution and review may run and say they are
  // exploring an unauthorized station. A build may not: it would write the
  // station's artifact before the stations deciding its inputs have closed.
  // A user-inspection gate decided provisionally, by name, counts as decided
  // here: the contract says such a gate does not stop the build.
  const earlier = (ledgerStations => ledgerStations.filter(row => row.order < station.order && !["complete", "provisional"].includes(row.status)).map(row => row.id))(
    JSON.parse(await readFile(ledgerPath, "utf8")).stations ?? [])
  const stationAuthorized = earlier.length === 0
  // The project's ui target scopes target-specific principles; unknown stays null (all apply).
  let target = null
  try {
    const { resolveTargets } = await import("./targets/index.mjs")
    target = (await resolveTargets(root)).ui.id ?? null
  } catch { target = null }
  const request = { station: station.principleStation ?? station.id, artifact: station.artifact,
    responsibility: station.responsibility, constraints: work.graph?.constraints?.map(row => row.description) ?? [], target }
  const available = catalogue ?? await loadPrinciples(root)
  const matched = available.routes.filter(row => row.stations.includes(request.station) || row.artifacts.includes(request.artifact))
  return { binding: { ledgerId, ledgerPath, stationId: station.id, revision: work.revision, stationAuthorized, blockedBy: earlier },
    stationAuthorization: stationAuthorized ? { authorized: true, blockedBy: [] }
      : { authorized: false, blockedBy: earlier,
          reason: `Station ${station.id} cannot run before ${earlier.join(", ")} complete. Analysis, solution and review may explore it; a build packet may not be issued against it.` },
    principles: matched.length ? resolvePrincipleContext(request, available) : null, ledgerErrors: errors,
    routingGap: matched.length ? null : `No principle route owns station ${request.station} and artifact ${request.artifact}.`,
    limitation: "Catalogue invariants and owner-section names are delivered here. External owner fragments and observed compliance still require retrieval and review." }
}

// endregion QUESTION WORKFLOW CONTEXT
