// =============================================================================
// region SYSTEM BUILDER ALIGNMENT
// =============================================================================

// the owner, 2026-12-17: "I want everything from context router to npm commands
// to runbooks and so on to be unified and aligned to the fullness of the
// planning I described." The system builder (catalogue/blueprint-method/2.json)
// is the planning method; everything that routes, runs or describes planning
// is checked against it here, so a plan, a doc or a router line that drifts
// back to the old route (stated-capability, data-ownership, page-derivation,
// representation-selection, flow-composition) is red rather than quietly
// believed. Run by test/system-builder-alignment.test.mjs, `npm run check`
// (scripts/check-system-alignment.mjs) and `desyium doctor`.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { methodRoots } from "./machine.mjs"
import { checkWholeSystem } from "./whole-system.mjs"

const PACKAGE_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)))

// The stations the system builder replaced. A plan station, or a doc naming
// one of them as the way a system is planned, is the old method.
export const RETIRED_PLANNING_STATIONS = Object.freeze([
  "stated-capability", "data-ownership", "page-derivation", "representation-selection",
  "flow-composition", "boundary-contract", "logic-contract", "backend-realisation", "architecture-proof",
])

// What every description of planning must name, and where. The package docs
// are checked always; the working-method docs (router, bootstrap, protocol,
// recipes) when their folder is present on this machine.
const PACKAGE_DOCS = ["skills/dysium", "skills/desyium-operations", "skills/produce-websites", "README.md"]
const WORKING_METHOD_DOCS = ["CONTEXT_INDEX.md", "CLAUDE_BOOTSTRAP.md", "DEEP_DEVELOPMENT_PROTOCOL.md", "TASK_RECIPES.md"]
const MUST_NAME = [
  { what: "the system builder", pattern: /system builder/i },
  { what: "planning by filling the system blueprint", pattern: /product blueprint fill/ },
  { what: "the code stored on the tree", pattern: /product blueprint realize|blueprint realize/ },
  { what: "changes and removals through the tree", pattern: /system-change/ },
  { what: "the website builder, beside the system builder", pattern: /website builder/i },
  { what: "the message a website is planned from", pattern: /\bmessage\b/ },
  { what: "website pages made from the plan by command", pattern: /desyium page make/ },
  { what: "forms made by command", pattern: /desyium form make/ },
  { what: "papers read into a form by command", pattern: /form make <id> --reads/ },
  { what: "the rules handed over where a thing is made", pattern: /desyium principles for/ },
  { what: "the whole of Dysium on one page", pattern: /desyium overview whole/ },
  { what: "several causes shown as a trace, by command", pattern: /desyium trace make/ },
  { what: "what is worked out done by an established method, by command", pattern: /desyium calculation make/ },
]

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"))

export const workingMethodRoots = methodRoots

export function checkSystemAlignment({ root = PACKAGE_ROOT, workingMethod = workingMethodRoots().filter((path) => existsSync(path)), productionStations = null, whole = false } = {}) {
  const errors = [], checked = []
  // The newest method revision: a check pinned to one file name could not see
  // a newer method land (revision 3 added unit exploration, 2026-12-18).
  const methodDir = join(root, "catalogue/blueprint-method")
  const newest = readdirSync(methodDir).filter((name) => /^\d+\.json$/.test(name)).map((name) => Number(name.slice(0, -5))).sort((a, b) => a - b).at(-1)
  const method = readJson(join(methodDir, `${newest}.json`))
  const steps = method.steps.map((step) => step.id)
  const plans = readJson(join(root, "catalogue/work-plans.json")).workPlans
  const principles = readJson(join(root, "catalogue/principles.json"))

  // 1. The system plan runs the method's steps, in the method's order.
  const architecture = plans.find((plan) => plan.id === "application-architecture")
  const site = readJson(join(root, "catalogue/website-method", `${readdirSync(join(root, "catalogue/website-method")).filter((name) => /^\d+\.json$/.test(name)).map((name) => Number(name.slice(0, -5))).sort((a, b) => a - b).at(-1)}.json`))
  const siteSteps = site.steps.map((step) => step.id)
  const stepOf = (station) => String(station.systemStep ?? "").split(":")[0]
  // The website plan runs the website method's steps, in its order, the same
  // way the system plan runs the system's.
  const website = plans.find((plan) => plan.id === "website-architecture")
  if (!website) errors.push("work plan website-architecture (the website builder) is missing")
  else {
    const seen = [...new Set(website.stations.map(stepOf).filter(Boolean))]
    if (seen.join(",") !== siteSteps.join(",")) errors.push(`website-architecture does not run the website builder's steps in order: ${seen.join(" → ")} (the method: ${siteSteps.join(" → ")})`)
    checked.push("website-architecture runs the website builder's steps in order")
  }
  const siteRoute = (principles.routes ?? []).find((entry) => entry.id === "website-builder")
  if (!siteRoute) errors.push("principle route website-builder is missing")
  else for (const rule of site.rules) if (!siteRoute.invariants.includes(rule.text)) errors.push(`principle route website-builder lost the method rule ${rule.id}: ${rule.text}`)
  if (!architecture) errors.push("work plan application-architecture (the system builder) is missing")
  else {
    const order = architecture.stations.map(stepOf).filter(Boolean)
    const firstSeen = [...new Set(order)]
    const missing = steps.filter((step) => !firstSeen.includes(step))
    if (missing.length) errors.push(`application-architecture carries no station for system builder step(s) ${missing.join(", ")}`)
    const expected = steps.filter((step) => firstSeen.includes(step))
    if (firstSeen.join(",") !== expected.join(",")) errors.push(`application-architecture runs the system builder out of order: ${firstSeen.join(" → ")} (the method: ${steps.join(" → ")})`)
    const unstepped = architecture.stations.filter((station) => station.kind !== "check" && !station.systemStep).map((station) => station.id)
    if (unstepped.length) errors.push(`application-architecture station(s) ${unstepped.join(", ")} carry out no system builder step (systemStep)`)
    checked.push("application-architecture runs the system builder's steps in order")
  }
  for (const plan of plans) for (const station of plan.stations ?? []) {
    if (station.systemStep) for (const step of String(station.systemStep).split("|")) if (![...steps, ...siteSteps].includes(step.split(":")[0])) errors.push(`${plan.id}/${station.id} names step ${step}, which neither the system builder nor the website builder has`)
    if (RETIRED_PLANNING_STATIONS.includes(station.id)) errors.push(`${plan.id}/${station.id} is a station of the planning route the system builder replaced`)
  }
  checked.push("no work plan keeps a station of the replaced planning route")

  // 2. A change to a planned system has its own plan, through the tree.
  const change = plans.find((plan) => plan.id === "system-change")
  if (!change) errors.push("work plan system-change (changing and removing through the tree) is missing")
  else {
    if (!change.stations.some((station) => /product blueprint fill/.test(station.command ?? ""))) errors.push("system-change changes no tree: none of its stations runs desyium product blueprint fill")
    if (!change.stations.some((station) => station.kind === "build" && stepOf(station) === "build")) errors.push("system-change reworks no code: it has no build station on the system builder's build step")
    checked.push("system-change changes the tree first, then reworks or removes the code the tree records")
  }

  // 3. The principle route and the production spine carry it.
  const route = (principles.routes ?? []).find((entry) => entry.id === "system-builder")
  if (!route) errors.push("principle route system-builder is missing")
  else for (const rule of method.rules ?? []) if (!route.invariants.includes(rule.text)) errors.push(`principle route system-builder lost the method rule ${rule.id}: ${rule.text}`)
  if (productionStations && !productionStations.includes("system-builder")) errors.push("the production spine (PRODUCTION_STATIONS) has no system-builder station, so a campaign can complete without planning the system")
  checked.push("the system-builder principle route holds every rule of the method")

  // 4. Every description of planning names the method, the tree and change.
  const docCheck = (label, path) => {
    if (!existsSync(path)) return
    // A skill is read with the files it sends a session to.
    const pages = statSync(path).isDirectory() ? [join(path, "SKILL.md"), ...readdirSync(join(path, "references")).filter((name) => name.endsWith(".md") && name !== "commands.md").map((name) => join(path, "references", name))] : [path]
    const text = pages.map((page) => readFileSync(page, "utf8")).join("\n"), before = errors.length
    for (const need of MUST_NAME) if (!need.pattern.test(text)) errors.push(`${label} does not describe ${need.what}`)
    for (const retired of ["page-derivation", "representation-selection", "flow-composition", "data-ownership", "stated-capability"]) {
      if (new RegExp(`\\b${retired}\\b`).test(text)) errors.push(`${label} still names ${retired}, a station of the planning route the system builder replaced`)
    }
    if (errors.length === before) checked.push(`${label} describes the system builder`)
  }
  for (const doc of PACKAGE_DOCS) docCheck(doc, join(root, doc))
  for (const folder of workingMethod) for (const doc of WORKING_METHOD_DOCS) docCheck(`${folder}/${doc}`, join(folder, doc))

  // 5. Every part is joined to the rest, and nothing has gone missing.
  if (root === PACKAGE_ROOT || whole) { const result = checkWholeSystem({ root }); errors.push(...result.errors); checked.push(...result.checked) }
  return { valid: errors.length === 0, errors, checked }
}

// endregion SYSTEM BUILDER ALIGNMENT
