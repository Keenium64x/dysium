// DYSIUM.md: one generated file at every planning root that shows what Dysium
// knows about the project as a tree: the product map, the campaigns and their
// legs, every work plan with its stations, the question work, the open issues
// and improvements, and how much of Dysium the project actually uses.
//
// Measured 2026-12-07: the renderers existed (product structure, campaign map,
// functional map), but the product projections were written only after a map
// was published, which one project of 41 had done, and the campaign and
// functional maps printed to stdout and were gone. The user had never been
// handed a file to read the shape of a project from. This is that file, and
// state-changing commands rewrite it so it is never stale for long.

import { featureUseCoverage } from "./feature-use.mjs"
import { TREE_HTML_FILE, scheduleTreePage } from "./tree-page.mjs"
import { pageResponsibility } from "./page-responsibility.mjs"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { checkPlanName, projectPrefix, readNaming } from "./plan-names.mjs"
import { buildPlanningTree, renderPlanningTree } from "./planning-tree.mjs"

export const OVERVIEW_FILE = "DYSIUM.md"

const readJsonSafe = (path) => { try { return JSON.parse(readFileSync(path, "utf8")) } catch { return null } }
const listJson = (root, folder) => {
  const directory = resolve(root, ".desyium", folder)
  if (!existsSync(directory)) return []
  return readdirSync(directory).filter((name) => name.endsWith(".json") && !name.endsWith(".lock"))
    .map((name) => readJsonSafe(resolve(directory, name))).filter((row) => row && typeof row === "object")
}

// The published map is in the project's own store, or, for a project whose
// authority lives elsewhere (a portfolio project: the code in the code repository,
// the map in a synced folder), in the store its authority locator names. Without
// following the locator the code folder's tree said "no product map is
// published" after revision 1 was published (2026-12-18).
const productStore = (root) => {
  const local = resolve(root, ".desyium/product-map")
  if (existsSync(resolve(local, "manifest.json"))) return local
  const locator = readJsonSafe(resolve(root, ".desyium/project-authority.json"))
  const remote = typeof locator?.authorityRoot === "string" ? resolve(locator.authorityRoot, ".desyium/product-map") : null
  return remote && existsSync(resolve(remote, "manifest.json")) ? remote : local
}
const productMap = (root) => {
  const store = productStore(root)
  const manifest = readJsonSafe(resolve(store, "manifest.json"))
  if (!manifest?.current?.mapPath) return null
  const revision = readJsonSafe(resolve(store, manifest.current.mapPath))
  // A system map carries its system blueprint and the code realising each
  // element (realization records), which the tree shows on each element.
  const realization = manifest.current.realizationPath ? readJsonSafe(resolve(store, manifest.current.realizationPath)) : null
  return { mapId: manifest.current.mapId ?? manifest.mapId, revision: manifest.current.mapRevision, nodes: revision?.nodes ?? [],
    edges: revision?.edges ?? [], decisions: revision?.decisions ?? [], purpose: typeof revision?.purpose === "string" ? revision.purpose : revision?.purpose?.statement ?? null,
    system: revision?.system ?? null, blueprint: revision?.blueprint ?? null, realization,
    views: existsSync(resolve(store, "views/MASTER_SPECIFICATION.md")) ? (store === resolve(root, ".desyium/product-map") ? ".desyium/product-map/views/MASTER_SPECIFICATION.md" : resolve(store, "views/MASTER_SPECIFICATION.md")) : null }
}

const STATION_MARK = { complete: "[x]", provisional: "[~]", pending: "[ ]" }

// Everything the file shows, gathered once so the coverage report and the
// tree are computed from the same reading.
export async function collectOverview(root, { issues = [], improvements = [] } = {}) {
  const ledgers = listJson(root, "work").sort((a, b) => String(a.openedAt ?? a.id).localeCompare(String(b.openedAt ?? b.id)))
  const campaigns = listJson(root, "campaign")
  const questions = listJson(root, "question-workflow").filter((row) => row.graph || row.request)
  const routes = existsSync(resolve(root, ".desyium/route")) ? readdirSync(resolve(root, ".desyium/route")).filter((name) => name.endsWith(".json")).length : 0
  const settings = readJsonSafe(resolve(root, ".claude/settings.json"))
  const { prefix, declared } = projectPrefix(root)
  const openIssueIds = new Set(issues.filter((row) => ["Open", "Investigating", "Reopened", "Fix awaiting verification"].includes(row.status)).map((row) => row.id))
  const knownIssueIds = new Set(issues.map((row) => row.id))
  const legOwner = new Map(campaigns.flatMap((campaign) => (campaign.legs ?? []).filter((leg) => leg.workId).map((leg) => [leg.workId, campaign.id])))

  const stationsClosed = ledgers.flatMap((ledger) => (ledger.stations ?? []).filter((station) => station.status === "complete"))
  const waivers = ledgers.flatMap((ledger) => (ledger.stations ?? []).flatMap((station) => (station.waivedIssues ?? []).map((issue) => ({
    ledger: ledger.id, station: station.id, issue,
    // Only an issue this reading can see can be judged; an unseen one is unknown, not expired.
    state: openIssueIds.has(issue) ? "open" : knownIssueIds.has(issue) ? "expired" : "unknown",
  }))))
  const legacyOverrides = ledgers.flatMap((ledger) => (ledger.stations ?? [])
    .filter((station) => station.evidenceOverride && !(station.waivedIssues ?? []).length)
    .map((station) => ({ ledger: ledger.id, station: station.id })))
  const deferrals = ledgers.flatMap((ledger) => (ledger.stations ?? []).flatMap((station) => (station.deferredBlockers ?? []).map((entry) => {
    const campaign = campaigns.find((row) => row.id === entry.campaign)
    const leg = campaign?.legs?.[entry.legOrder - 1]
    return { ledger: ledger.id, station: station.id, ...entry, paid: leg?.status === "complete" }
  })))
  const provisional = ledgers.flatMap((ledger) => (ledger.stations ?? []).filter((station) => station.status === "provisional")
    .map((station) => ({ ledger: ledger.id, station: station.id, direction: station.provisional?.direction ?? "" })))
  const awaitingUser = ledgers.flatMap((ledger) => (ledger.stations ?? []).filter((station) => station.status !== "complete" && station.gate === "user-inspection")
    .map((station) => ({ ledger: ledger.id, station: station.id })))
  // What a check found that planning should have decided (desyium plan miss).
  // Listed so the planning station that missed it is fixed, not only the build.
  const planningMisses = ledgers.flatMap((ledger) => (ledger.planningMisses ?? [])
    .map((miss) => ({ ledger: ledger.id, foundBy: miss.foundBy, missedBy: miss.missedBy, finding: miss.finding, resolved: miss.resolved ?? null })))
  const names = [...ledgers, ...campaigns, ...questions].map((row) => row.id).filter(Boolean)
  const offScheme = names.filter((id) => checkPlanName(id, { prefix: declared ? prefix : null }))

  const ratio = (part, whole) => (whole ? `${part} of ${whole}` : "none yet")
  const cycled = stationsClosed.filter((station) => station.plan && station.evaluation && station.review).length
  const cited = stationsClosed.filter((station) => (station.principles?.appliedInvariants ?? []).length || (station.principles?.rejectionChecks ?? []).length).length
  const goalClosed = ledgers.filter((ledger) => ledger.goal && typeof ledger.goal.met === "boolean")
  const goalAnswered = goalClosed.filter((ledger) => (ledger.stations ?? []).some((station) => (station.improvements ?? []).length || station.improvementScan)).length

  // What "the full might of Dysium" means for a project, one capability per
  // row, each with the command that starts using it. A row is used when the
  // project's own .desyium shows it ran, not when someone says it did.
  const coverage = [
    { id: "route", label: "Requests routed and recorded", used: routes > 0, detail: `${routes} route record(s)`, start: "desyium plan route --request \"<verbatim request>\"" },
    { id: "product-map", label: "Product map published", used: Boolean(productMap(root)), detail: productMap(root) ? `${productMap(root).mapId} revision ${productMap(root).revision}` : "no published map", start: "desyium product help" },
    { id: "campaign", label: "Whole-product campaign", used: campaigns.length > 0, detail: `${campaigns.length} campaign(s)`, start: "desyium campaign route --request \"...\"" },
    { id: "work-plans", label: "Work plans with goals", used: ledgers.some((ledger) => ledger.goal), detail: `${ledgers.filter((ledger) => ledger.goal).length} of ${ledgers.length} ledger(s) carry a goal`, start: "desyium plan work --request \"...\" --goal \"...\" --succeeds-when \"...\"" },
    { id: "problem-intake", label: "Problems split before building", used: ledgers.some((ledger) => ledger.planId === "problem-intake"), detail: `${ledgers.filter((ledger) => ledger.planId === "problem-intake").length} intake ledger(s)`, start: "desyium plan work --plan problem-intake ..." },
    { id: "station-cycle", label: "Stations planned, argued, reviewed", used: stationsClosed.length > 0 && cycled === stationsClosed.length, detail: `${ratio(cycled, stationsClosed.length)} closed station(s) went through approach, evaluate and review`, start: "desyium plan approach | evaluate | review" },
    { id: "principles", label: "Principles cited at close", used: stationsClosed.length > 0 && cited === stationsClosed.length, detail: `${ratio(cited, stationsClosed.length)} closed station(s) cite an invariant or rejection check`, start: "desyium principles resolve --station <id>" },
    { id: "question-work", label: "Station questions run as their own invocations", used: questions.length > 0, detail: `${questions.length} question work record(s)`, start: "desyium question init --request-file <file>" },
    { id: "issues", label: "Problems recorded in the issue register", used: issues.length > 0, detail: `${issues.length} issue(s) visible, ${openIssueIds.size} open`, start: "desyium issue report --input <event.json>" },
    { id: "improvements", label: "Improvements to Dysium filed while building", used: improvements.length > 0, detail: `${improvements.length} improvement(s); ${goalClosed.length ? `${goalAnswered} of ${goalClosed.length} goal verdict(s) answered the improvement question` : "no goal verdicts yet"}`, start: "desyium improve propose --kind ... --summary ... --saves ... --where ... --evidence ..." },
    { id: "naming", label: "Plan names follow one scheme", used: declared && offScheme.length === 0, detail: `${declared ? `prefix ${prefix} declared` : `no prefix declared (derived: ${prefix})`}; ${offScheme.length} name(s) off the scheme`, start: `write .desyium/naming.json {"prefix": "${prefix}"}` },
    { id: "hooks", label: "Session hooks route cold sessions here", used: JSON.stringify(settings ?? {}).includes("desyium"), detail: settings ? "project .claude/settings.json present" : "no project .claude/settings.json", start: "desyium question hooks-install" },
    // Build features, measured from the project's source rather than its
    // .desyium records: a project can run every process station and still
    // hand-build every list and form (measured 2026-12-09, a live project).
    ...featureUseCoverage(root),
  ]
  const map = productMap(root)
  // Planning documents at the root that a map should have been built from.
  const PLANNING_DOCUMENT = /(DRAFT|PLAN|VISION|FUNCTIONAL_MAP|BRIEF|SPECIFICATION|REQUEST)[^/]*\.md$/i
  const documents = map ? [] : (() => { try { return readdirSync(root).filter((name) => PLANNING_DOCUMENT.test(name) && name !== OVERVIEW_FILE).sort() } catch { return [] } })()
  const planningTree = buildPlanningTree({ productMap: map, questions, ledgers, brief: readJsonSafe(resolve(root, ".desyium/brief.json")), documents })
  // Page planning lives in the product map: a page node's data, controls,
  // page contract and shares-data edges (lib/page-responsibility.mjs).
  if (map?.nodes?.length) {
    const pages = pageResponsibility(map)
    coverage.push({ id: "page-responsibility", label: "Pages planned in the product map (one home per data object, entry, use, exits home)", used: pages.pages.length ? pages.errors.length === 0 : false,
      detail: `${pages.pages.length} page node(s); ${pages.errors.length} rule(s) not met; ${pages.owed.length} decision(s) owed`, start: "desyium page-map check" })
  }
  return { root, prefix, declared, naming: readNaming(root), productMap: map, planningTree, campaigns, ledgers, questions, routes, issues, improvements,
    openIssueIds, waivers, legacyOverrides, deferrals, provisional, awaitingUser, planningMisses, offScheme, coverage, legOwner }
}

const line = (text) => String(text ?? "").replace(/\s+/g, " ").trim()
const clip = (text, size = 110) => { const value = line(text); return value.length > size ? `${value.slice(0, size - 1)}…` : value }

export function renderOverview(data, { at = new Date().toISOString() } = {}) {
  const out = []
  const used = data.coverage.filter((row) => row.used).length
  const applicable = data.coverage.filter((row) => row.used !== null).length
  out.push(`# Dysium overview`, "")
  out.push(`Generated by \`desyium overview\` at ${at} from \`.desyium/\` in this folder. Every state-changing desyium command rewrites it; edit the records, not this file.`, "")
  out.push(`Project prefix: \`${data.prefix}\`${data.declared ? "" : " (derived, not declared)"}. Dysium coverage: ${used} of ${applicable} capabilities in use.`, "")

  out.push("## Needs you", "")
  const needs = [
    ...data.awaitingUser.map((row) => `- Gate awaiting your inspection: \`${row.ledger}\` station \`${row.station}\``),
    ...data.provisional.map((row) => `- Decided provisionally in your absence: \`${row.ledger}\` station \`${row.station}\`: ${clip(row.direction)}`),
    ...data.waivers.filter((row) => row.state === "expired").map((row) => `- Expired waiver: \`${row.ledger}\` station \`${row.station}\` waived a failure under ${row.issue}, which is no longer open. Rerun that proof.`),
    ...data.deferrals.filter((row) => !row.paid).map((row) => `- Owed blocker: \`${row.blocker}\` deferred from \`${row.ledger}\`/\`${row.station}\` to leg ${row.legOrder} (\`${row.leg}\`) of \`${row.campaign}\``),
  ]
  out.push(...(needs.length ? needs : ["Nothing is waiting on you."]), "")

  // The planning tree comes before the plans: it is what the plans are for.
  const tree = data.planningTree
  out.push("## Planning tree", "")
  out.push(`What this project is meant to do, from its purpose down to each requirement, and what is still assumed on each branch. Built from ${tree.source}.${data.productMap?.views ? ` The full specification behind it: \`${data.productMap.views}\`.` : ""}`, "")
  if (tree.mapOwed) out.push(`**No product map is published for this project yet.** The tree below is assembled from its question maps and plans; a reviewed product map (\`desyium product entry --request "<what the product is for>"\`) is the first leg owed, and until it exists the purpose and capabilities here are only as settled as the questions behind them.`, "")
  out.push(...renderPlanningTree(tree, { prefix: data.prefix }), "")
  out.push(`## Assumptions still open (${tree.openCount})`, "")
  if (tree.assumptions.length) {
    out.push("Each is a decision planning has not made yet, with the place it belongs and what decides it. Nothing here is settled by building around it.", "")
    for (const group of [...new Set(tree.assumptions.map((row) => row.group))]) {
      const rows = tree.assumptions.filter((row) => row.group === group)
      out.push(`### ${group} (${rows.length})`, "", ...rows.map((row) => `- **${row.where}**: ${row.what}. Decided by ${row.decidedBy}.`), "")
    }
  } else out.push(tree.roots.length || tree.maps.length ? "None: every branch is decided, inherited or marked as not applying." : "Nothing is planned yet, so nothing is assumed yet either.", "")

  if ((data.planningMisses ?? []).length) {
    out.push("## Planning misses", "", "What a check found that a planning station should have decided. Each is settled back at that planning station, and the goal close cites the improvement that makes planning catch it.", "")
    out.push(...data.planningMisses.map((row) => `- \`${row.ledger}\`: \`${row.foundBy}\` found what \`${row.missedBy}\` should have decided: ${clip(row.finding, 160)}`), "")
  }

  out.push("## Plans and stations", "", "The work that carries the tree out: campaigns, work plans and their stations, and the question work.", "", "```text")
  out.push(`${data.prefix}`)
  if (data.productMap) {
    out.push(`├── product map ${data.productMap.mapId} (revision ${data.productMap.revision})`)
    const children = (parent) => data.productMap.nodes.filter((node) => (node.parentId ?? null) === parent)
    const walk = (parent, indent) => children(parent).forEach((node, index, all) => {
      const last = index === all.length - 1
      out.push(`${indent}${last ? "└── " : "├── "}${node.title ?? node.id} [${node.status ?? node.lifecycle ?? "?"}]`)
      walk(node.id, indent + (last ? "    " : "│   "))
    })
    walk(null, "│   ")
  } else out.push("├── product map: none published")
  for (const campaign of data.campaigns) {
    const legs = campaign.legs ?? []
    out.push(`├── campaign ${campaign.id} (${legs.filter((leg) => leg.status === "complete").length}/${legs.length} legs)`)
    legs.forEach((leg, index) => {
      const last = index === legs.length - 1
      out.push(`│   ${last ? "└── " : "├── "}leg ${index + 1} ${leg.planId}${leg.subject ? `#${leg.subject}` : ""} [${leg.status}]${leg.workId ? ` → ${leg.workId}` : ""}`)
    })
  }
  const ledgers = data.ledgers
  ledgers.forEach((ledger, index) => {
    const last = index === ledgers.length - 1 && !data.questions.length
    const stations = ledger.stations ?? []
    const done = stations.filter((station) => station.status === "complete").length
    const goal = ledger.goal ? (typeof ledger.goal.met === "boolean" ? (ledger.goal.met ? " goal met" : " goal UNMET") : " goal open") : " no goal"
    const owner = data.legOwner.get(ledger.id)
    out.push(`${last ? "└── " : "├── "}work ${ledger.id} · ${ledger.planId} · ${done}/${stations.length} stations ·${goal}${owner ? ` · leg of ${owner}` : ""}`)
    stations.forEach((station, position) => {
      const flags = [
        station.gate === "user-inspection" ? "user gate" : null,
        station.evidenceOverride ? ((station.waivedIssues ?? []).length ? `waived under ${station.waivedIssues.join(", ")}` : "override (unlinked)") : null,
        (station.deferredBlockers ?? []).length ? `deferred ${station.deferredBlockers.map((entry) => entry.blocker).join(", ")}` : null,
        station.declined ? "declined" : null,
        (station.improvements ?? []).length ? `improvements ${station.improvements.join(", ")}` : null,
      ].filter(Boolean)
      out.push(`${last ? "    " : "│   "}${position === stations.length - 1 ? "└── " : "├── "}${STATION_MARK[station.status] ?? "[?]"} ${station.order ?? position + 1}. ${station.id}${flags.length ? ` (${flags.join("; ")})` : ""}`)
    })
  })
  data.questions.forEach((work, index) => {
    const last = index === data.questions.length - 1
    const questions = work.graph?.questions ?? []
    const answered = questions.filter((question) => (work.answers ?? {})[question.id]).length
    out.push(`${last ? "└── " : "├── "}questions ${work.id} · revision ${work.revision ?? 0} · ${answered}/${questions.length} questions answered`)
  })
  out.push("```", "", "`[x]` complete, `[~]` provisional, `[ ]` not yet decided.", "")

  out.push("## Dysium coverage", "", "| Capability | In use | Measured | Start with |", "| --- | --- | --- | --- |")
  for (const row of data.coverage) out.push(`| ${row.label} | ${row.used === null ? "n/a" : row.used ? "yes" : "**no**"} | ${row.detail} | \`${row.start.replace(/\|/g, "\\|")}\` |`)
  out.push("")

  const openIssues = data.issues.filter((row) => data.openIssueIds.has(row.id))
  out.push("## Open issues", "")
  out.push(...(openIssues.length ? openIssues.slice(0, 25).map((row) => `- ${row.id} [${row.status}${row.scope === "shared" ? ", Dysium" : ""}] ${clip(row.summary)}`) : ["None recorded."]))
  if (openIssues.length > 25) out.push(`- …and ${openIssues.length - 25} more: \`desyium issue list\``)
  out.push("")
  const openImprovements = data.improvements.filter((row) => ["Proposed", "Accepted", "Built"].includes(row.status))
  out.push("## Improvement bin", "")
  out.push(...(openImprovements.length ? openImprovements.slice(0, 25).map((row) => `- ${row.id} [${row.status}${row.scope === "shared" ? ", Dysium" : ""}] ${clip(row.summary)}`) : ["Nothing filed yet. File any way Dysium could have saved time or planned better: `desyium improve propose`."]))
  out.push("")
  if (data.legacyOverrides.length || data.offScheme.length) {
    out.push("## History kept as it was", "")
    if (data.legacyOverrides.length) out.push(`- ${data.legacyOverrides.length} station(s) closed on an override not linked to an issue, before waivers had to cite one.`)
    if (data.offScheme.length) out.push(`- ${data.offScheme.length} plan name(s) predate the naming scheme: ${data.offScheme.slice(0, 8).map((id) => `\`${id}\``).join(", ")}${data.offScheme.length > 8 ? ", …" : ""}`)
    out.push("")
  }
  return `${out.join("\n").trimEnd()}\n`
}

// Rewrites DYSIUM.md where a project already plans with Dysium. A folder with
// no .desyium is not a planning root, and gaining a file there would be noise.
export async function refreshOverview(root, { quiet = true } = {}) {
  try {
    if (!existsSync(resolve(root, ".desyium"))) return null
    const { readProjectIssues } = await import("./project-issues.mjs")
    const { readImprovements } = await import("./improvements.mjs")
    const safe = (read) => { try { return read() } catch { return [] } }
    const data = await collectOverview(root, {
      issues: safe(() => readProjectIssues(root, { includeShared: true })),
      improvements: safe(() => readImprovements(root, { includeShared: true })),
    })
    const path = resolve(root, OVERVIEW_FILE)
    writeFileSync(path, renderOverview(data))
    // The tree as a page the user opens: DYSIUM-tree.html beside it, the
    // Dysium workspace's own view of this project (lib/tree-page.mjs),
    // rewritten in the background when its records change.
    const treePath = resolve(root, TREE_HTML_FILE)
    const tree = scheduleTreePage(root)
    return { path, treePath, tree, data }
  } catch (error) {
    if (!quiet) throw error
    process.stderr.write(`desyium: DYSIUM.md was not refreshed: ${error.message}\n`)
    return null
  }
}
