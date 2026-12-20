import { pageResponsibility, pageTree } from "./page-responsibility.mjs"
import { systemReport } from "./system-blueprint.mjs"
import { systemRealization } from "./product-map-blueprint.mjs"
// The planning tree: what the product is meant to do, from its purpose down
// to each requirement, with every assumption on the branch it belongs to.
//
// Measured 2026-12-08. Planning existed in three places that never met: a
// published product map in 1 of 40 project folders, 132 question maps holding
// 656 requirements, 277 capabilities and 246 open questions, and the work
// ledgers. DYSIUM.md drew a tree of plans and stations, so the user never saw
// the product's tree, and the only published map recorded 92 of 102 contract
// areas as "not applicable" with the reason that they would be reconciled
// later: deferred assumptions that read as settled. This module reads those
// records as they are (it writes nothing) and returns one tree in which each
// node says what is decided and what is still assumed.
//
// An assumption is anything planning has not decided yet:
// - a product-map contract area recorded as not applicable for a deferring
//   reason ("later", "not restated", "reconciled", "to be decided");
// - a product-map decision still open;
// - a question map's unresolved question, on each requirement it blocks;
// - a requirement whose solution question has no accepted answer;
// - a requirement deferred by disposition;
// - a station decided provisionally, in the user's absence.
// Everything else on a node is decided, inherited, or does not apply, and the
// tree says which.

const DEFERS = /\b(later|not restated|reconcil\w*|to be decided|tbd|not yet|deferred|pending|future revision|owed)\b/i

const clip = (text, size = 120) => {
  const value = String(text ?? "").replace(/\s+/g, " ").trim()
  return value.length > size ? `${value.slice(0, size - 1)}…` : value
}

// A product-map node: each contract area is decided (required or inherited),
// genuinely not applicable, or an assumption deferred under another name.
const productNode = (node, map) => {
  const areas = Object.entries(node.contract ?? {})
  const decided = [], notApplicable = [], open = []
  const deferred = new Map()
  for (const [area, value] of areas) {
    if (value?.applicability === "required" || value?.applicability === "inherited") decided.push(area)
    else if (value?.applicability === "not-applicable" && !DEFERS.test(value.reason ?? "")) notApplicable.push(area)
    else {
      // The same deferral is usually written once per area with the area's
      // name in front; one line per reason keeps the branch readable.
      const reason = clip(String(value?.reason ?? "no value recorded").replace(new RegExp(`^${area}\\b\\s*(?:is\\s+)?`, "i"), ""), 150)
      deferred.set(reason, [...(deferred.get(reason) ?? []), area])
    }
  }
  for (const [reason, list] of deferred) open.push({ what: `${list.length} contract area(s) not decided (${list.join(", ")}): ${reason}`, decidedBy: "a reviewed product-map revision (desyium product draft, review, publish)" })
  const decisions = (map.decisions ?? []).filter((row) => (node.openDecisionIds ?? []).includes(row.id) && !row.resultingMeaning)
  for (const row of decisions) open.push({ what: `open decision: ${clip(row.question, 140)}`, decidedBy: "a reviewed product-map revision" })
  return { id: node.id, title: node.title ?? node.id, purpose: node.purpose ?? null, kind: "product", decided, notApplicable, open, children: [], work: [] }
}

// A question map: its purpose, each capability, and each requirement with
// whether its solution has been accepted and what still blocks it.
const questionMapNode = (work) => {
  const graph = work.graph ?? {}
  const answers = work.answers ?? {}
  const questions = graph.questions ?? []
  const accepted = (question) => answers[question.id]?.outcome === "accept"
  const unresolved = graph.unresolved ?? []
  const blockersFor = (requirementId) => unresolved.filter((row) => (row.blocks ?? []).some((questionId) =>
    (questions.find((question) => question.id === questionId)?.requirements ?? []).includes(requirementId)))
  const requirementNode = (requirement) => {
    const solutions = questions.filter((question) => question.phase === "solution" && (question.requirements ?? []).includes(requirement.id))
    const open = []
    if (requirement.disposition === "defer") open.push({ what: `deferred: ${clip(requirement.reason ?? "no reason recorded")}`, decidedBy: "a later map revision that takes it up" })
    for (const row of blockersFor(requirement.id)) open.push({ what: `unresolved: ${clip(row.question, 140)}`, decidedBy: `revising the map of ${work.id} (desyium question next ${work.id})` })
    const solved = solutions.length > 0 && solutions.every(accepted)
    // Not decided yet is planning still to run, not an assumption: the
    // solution question that decides it exists and is owed. It is marked on
    // the branch and counted, so it is never mistaken for decided.
    const undecided = !solved && requirement.disposition !== "informational"
    return { id: requirement.id, title: clip(requirement.description, 150), kind: "requirement", disposition: requirement.disposition ?? null, undecided,
      decided: solved ? ["solution accepted"] : [], notApplicable: requirement.disposition === "informational" ? ["informational"] : [], open, children: [], work: [] }
  }
  const requirements = graph.requirements ?? []
  const placed = new Set()
  const capabilities = (graph.capabilities ?? []).map((capability) => {
    const children = (capability.requirements ?? []).map((id) => requirements.find((row) => row.id === id)).filter(Boolean).map((row) => { placed.add(row.id); return requirementNode(row) })
    return { id: capability.id, title: clip(capability.title ?? capability.desired ?? capability.id, 150), kind: "capability",
      owner: capability.currentOwner ? clip(capability.currentOwner, 90) : null, decided: [], notApplicable: [], open: [], children, work: [] }
  })
  const loose = requirements.filter((row) => !placed.has(row.id)).map(requirementNode)
  if (loose.length) capabilities.push({ id: "unowned", title: "Requirements no capability owns yet", kind: "capability", owner: null,
    decided: [], notApplicable: [], open: [{ what: `${loose.length} requirement(s) with no owning capability`, decidedBy: `revising the map of ${work.id}` }], children: loose, work: [] })
  const mapOpen = unresolved.map((row) => {
    const affects = [...new Set((row.blocks ?? []).flatMap((questionId) => questions.find((question) => question.id === questionId)?.requirements ?? []))]
    return { what: `unresolved: ${clip(row.question, 160)}${row.reason ? ` (${clip(row.reason, 120)})` : ""}`, decidedBy: `revising the map of ${work.id}`, affects }
  })
  const answered = questions.filter((question) => answers[question.id]).length
  const binding = work.stationBinding ? [`${work.stationBinding.ledgerId ?? "?"} / ${work.stationBinding.stationId ?? "?"}`] : []
  return { id: work.id, title: clip(graph.purpose ?? work.request ?? work.id, 150), kind: "question-map", progress: `${answered}/${questions.length} questions answered`,
    finished: questions.length > 0 && answered === questions.length, constraints: (graph.constraints ?? []).length, mapOpen,
    undecided: requirements.filter((row) => row.disposition !== "informational" && !(questions.filter((question) => question.phase === "solution" && (question.requirements ?? []).includes(row.id)).length
      && questions.filter((question) => question.phase === "solution" && (question.requirements ?? []).includes(row.id)).every(accepted))).length,
    requirementCount: requirements.filter((row) => row.disposition !== "informational").length,
    decided: [], notApplicable: [], open: [], children: capabilities, work: binding }
}

// The whole tree. With a published product map, the map is the trunk and the
// question maps hang beside it; without one, the question maps are the tree
// and the map is owed as the first leg, never invented here.
export function buildPlanningTree({ productMap = null, questions = [], ledgers = [], brief = null, documents = [] } = {}) {
  const roots = []
  let trunk = null
  if (productMap?.system && !productMap?.nodes?.length) trunk = { source: `product map ${productMap.mapId} revision ${productMap.revision} (system blueprint)`, purpose: productMap.purpose ?? null }
  if (productMap?.nodes?.length) {
    const nodes = productMap.nodes.map((node) => productNode(node, productMap))
    const byId = new Map(nodes.map((node) => [node.id, node]))
    for (const node of productMap.nodes) {
      const parent = node.parentId ? byId.get(node.parentId) : null
      if (parent) parent.children.push(byId.get(node.id))
      else roots.push(byId.get(node.id))
    }
    trunk = { source: `product map ${productMap.mapId} revision ${productMap.revision}${productMap.system ? " (system blueprint)" : ""}`, purpose: productMap.purpose ?? productMap.nodes.find((node) => !node.parentId)?.purpose ?? null }
  }
  const maps = questions.filter((work) => work.graph).map(questionMapNode)
  const provisional = ledgers.flatMap((ledger) => (ledger.stations ?? []).filter((station) => station.status === "provisional")
    .map((station) => ({ where: `${ledger.id} / ${station.id}`, what: `decided provisionally: ${clip(station.provisional?.direction, 160)}`, decidedBy: "the user's verdict at that gate" })))
  const assumptions = []
  const collect = (node, path, group) => {
    const here = [...path, node.title]
    for (const row of node.open) if (!(node.kind === "requirement" && row.what.startsWith("unresolved:"))) assumptions.push({ group, where: clip(here.slice(-2).join(" › "), 140), node: node.id, ...row })
    for (const child of node.children) collect(child, here, group)
  }
  for (const node of roots) collect(node, [], trunk?.source ?? "product map")
  for (const map of maps) {
    const group = `question map ${map.id}`
    for (const row of map.mapOpen) assumptions.push({ group, where: row.affects.length ? `requirements ${row.affects.join(", ")}` : "the whole map", what: row.what, decidedBy: row.decidedBy })
    for (const child of map.children) collect(child, [], group)
  }
  // Pages are product-map nodes with a page contract; their rules (one home
  // per data object, entry and use on each home, exits to the home of what a
  // page shows from elsewhere) are read from the map, never kept beside it.
  const pages = productMap?.nodes?.length ? pageResponsibility(productMap) : null
  // A system map is planned by the system builder (blueprint method revision
  // 2): its gaps and Dysium's assumptions are the open planning, on the
  // element each belongs to, and the code realising each element is read off
  // its realization record.
  const system = productMap?.system ? systemReport(productMap) : null
  const elements = system ? systemRealization(productMap, productMap.realization ?? null) : []
  if (system) {
    const stepTitle = (id) => system.steps.find((row) => row.id === id)?.title ?? id
    for (const gap of system.gaps) assumptions.push({ group: `${system.tracks?.system === false ? "website" : "system"} blueprint: gaps (${gap.resolve === "ask" || gap.resolve === "asked" ? "only you can answer" : "Dysium fills or asks"})`, where: `${stepTitle(gap.step)} › ${gap.about}`,
      what: `${gap.text}${gap.suggestion ? ` (would assume: ${clip(gap.suggestion, 80)})` : ""}`, decidedBy: gap.resolve === "ask" || gap.resolve === "asked" ? "your answer, asked once with the rest (desyium product blueprint ask)" : "a system fill (desyium product blueprint fill)" })
    for (const row of system.assumptions) assumptions.push({ group: `${system.tracks?.system === false ? "website" : "system"} blueprint: assumed by Dysium, owed your review`, where: row.about, what: `assumed: ${clip(row.answer, 140)}`, decidedBy: "your review; a confirmed answer is filled again with basis confirmed" })
  }
  if (pages && !system) {
    for (const row of pages.owed) assumptions.push({ group: "pages: owed in the product map", where: row.where, what: row.what, decidedBy: "a product-map change for that page node (desyium page-map check)" })
    for (const row of pages.errors) assumptions.push({ group: "pages: rules not met", where: row.where, what: row.what, decidedBy: "a product-map change, reviewed and published (desyium page-map check)" })
    // Owed branches of the page tree: blocks with no representation, and what
    // is stored or done on no page yet.
    const owedRows = (rows) => rows.flatMap((row) => [...(["block", "component", "stored", "function"].includes(row.kind) ? (row.owed ?? []).map((what) => ({ where: row.title, what })) : []), ...owedRows(row.children ?? [])])
    for (const row of owedRows(pageTree(productMap))) assumptions.push({ group: "pages: owed in the product map", where: row.where, what: row.what, decidedBy: "the system builder's page-selection step (application-architecture), as a fill of the system blueprint: desyium product blueprint fill" })
  }
  assumptions.push(...provisional.map((row) => ({ group: "provisional decisions", ...row })))
  // Planning written as prose (a brief's open questions, drafts at the
  // project root) is planning the tree cannot see yet. Each is listed as
  // unmapped rather than left out, so an empty tree never reads as "nothing
  // was planned" when the planning lives in a document.
  for (const question of brief?.openQuestions ?? []) assumptions.push({ group: "brief", where: "project brief", what: `open question: ${clip(typeof question === "string" ? question : question?.question ?? JSON.stringify(question), 160)}`, decidedBy: "the brief (desyium brief) or the product map" })
  if (!trunk && (maps.length || brief || documents.length || ledgers.length)) assumptions.unshift({ group: "product map owed", where: "the whole product",
    what: "no reviewed product map: which capabilities the product has, and what each must do, is held only in the records below and has not been decided as one structure", decidedBy: "the first leg, a product map (desyium product entry --request \"<what the product is for>\")" })
  for (const document of documents) assumptions.push({ group: "planning held outside the tree", where: document, what: "planning written as prose, not mapped into requirements and decisions", decidedBy: "a product map built from it (desyium product entry)" })
  const count = (node) => (node.kind === "question-map" ? node.mapOpen.length : node.open.filter((row) => !(node.kind === "requirement" && row.what.startsWith("unresolved:"))).length) + node.children.reduce((sum, child) => sum + count(child), 0)
  return {
    source: trunk?.source ?? (maps.length ? "question maps (no product map published yet)" : brief || documents.length ? "the project brief and planning documents (no product map or question map yet)" : "nothing planned yet"),
    purpose: trunk?.purpose ?? brief?.project?.purpose ?? null,
    brief, documents, pages, pageTree: productMap?.nodes?.length && !system ? pageTree(productMap) : [], system, elements,
    mapOwed: !trunk,
    roots, maps, assumptions,
    openCount: assumptions.length,
    openOn: (node) => count(node),
  }
}

// The tree as text. A finished question map collapses to one line so the
// active planning stays readable; its assumptions still count in the list.
export function renderPlanningTree(tree, { prefix }) {
  const out = []
  const mark = (node) => {
    const open = tree.openOn(node)
    const decided = node.decided.length
    if (node.kind === "requirement") return node.open.length ? "[?]" : decided ? "[x]" : node.notApplicable.length ? "[-]" : "[ ]"
    const own = node.open.length
    const below = open - own
    return [own ? `${own} open here` : null, below > 0 ? `${below} open below` : null].filter(Boolean).length ? `(${[own ? `${own} open here` : null, below > 0 ? `${below} open below` : null].filter(Boolean).join(", ")})` : decided ? `(${decided} decided)` : ""
  }
  const line = (node) => {
    if (node.kind === "product") return `${node.title} ${mark(node)}${node.decided.length ? ` · decided: ${node.decided.join(", ")}` : ""}`.trim()
    if (node.kind === "capability") return `${node.title} ${mark(node)}${node.owner ? ` · owner: ${node.owner}` : ""}`.trim()
    if (node.kind === "requirement") return `${mark(node)} ${node.id}: ${node.title}${node.disposition && node.disposition !== "implement" ? ` (${node.disposition})` : ""}`
    return `${node.title} ${mark(node)}`.trim()
  }
  const walk = (nodes, indent) => nodes.forEach((node, index) => {
    const last = index === nodes.length - 1
    out.push(`${indent}${last ? "└── " : "├── "}${line(node)}`)
    const next = indent + (last ? "    " : "│   ")
    const notes = [
      ...node.open.map((row) => `? ${row.what}`),
      ...(node.work ?? []).map((row) => `↳ work: ${row}`),
    ]
    notes.forEach((note) => out.push(`${next}${node.children.length ? "│ " : "  "} ${note}`))
    walk(node.children, next)
  })
  out.push("```text", `${prefix}${tree.purpose ? `: ${clip(tree.purpose, 160)}` : ""}`)
  // Pages first: the project's pages as branches, each composed of its blocks
  // and the representation chosen for each, with what is still owed beside
  // them, then whatever is stored or done but on no page yet (the owner,
  // 2026-12-16: "Every page a branch and every page further composed of more
  // and more components").
  if (tree.pageTree?.length) {
    const kinds = { page: "page", "utility-page": "utility page", block: "block", component: "shown as", unplaced: "owed", stored: "stored", function: "does" }
    const pageLine = (row) => `${kinds[row.kind] ?? row.kind}: ${clip(row.title, 80)}${row.note ? ` · ${clip(row.note, 110)}` : ""}${row.checks ? `  ${Object.entries(row.checks).map(([label, ok]) => `${ok ? "✓" : ok === false ? "✗" : "?"} ${label === "source of truth" ? "home" : label}`).join(" ")}` : ""}`
    const walkPages = (rows, indent) => rows.forEach((row, index) => {
      const last = index === rows.length - 1
      out.push(`${indent}${last ? "└── " : "├── "}${pageLine(row)}`)
      const next = indent + (last ? "    " : "│   ")
      for (const owed of row.owed ?? []) out.push(`${next}${row.children.length ? "│ " : "  "} ? ${clip(owed, 150)}`)
      walkPages(row.children, next)
    })
    out.push(`├── pages (${tree.pageTree.filter((row) => row.kind !== "unplaced").length}) from the product map`)
    walkPages(tree.pageTree, "│   ")
  }
  if (tree.system) out.push(...renderSystemBranch(tree.system, tree.elements))
  if (tree.roots.length && !tree.system) {
    out.push(`├── ${tree.source}`)
    walk(tree.roots, "│   ")
  }
  const active = tree.maps.filter((map) => !map.finished)
  const finished = tree.maps.filter((map) => map.finished)
  active.forEach((map, index) => {
    const last = index === active.length - 1 && !finished.length
    out.push(`${last ? "└── " : "├── "}question map ${map.id}: ${map.title}`)
    const indent = last ? "    " : "│   "
    out.push(`${indent}  ${map.progress} · ${map.requirementCount - map.undecided} of ${map.requirementCount} requirements decided${map.constraints ? ` · ${map.constraints} constraint(s) to keep` : ""}${tree.openOn(map) ? ` · ${tree.openOn(map)} open assumption(s)` : ""}`)
    for (const row of map.mapOpen) out.push(`${indent}  ? ${row.what}`)
    for (const row of map.work) out.push(`${indent}  ↳ work: ${row}`)
    walk(map.children, indent)
  })
  if (finished.length) {
    out.push(`└── ${finished.length} finished question map(s), every question answered`)
    finished.forEach((map, index) => out.push(`    ${index === finished.length - 1 ? "└── " : "├── "}${map.id}: ${clip(map.title, 90)}${tree.openOn(map) ? ` (${tree.openOn(map)} still open)` : ""}`))
  }
  if (!tree.roots.length && !tree.maps.length && !tree.system) {
    const leaves = []
    if (tree.brief?.project?.primaryAction) leaves.push(`primary action: ${clip(tree.brief.project.primaryAction, 140)}`)
    if (tree.brief?.audience) leaves.push(`audience: ${clip(typeof tree.brief.audience === "string" ? tree.brief.audience : tree.brief.audience.primary ?? tree.brief.audience.summary ?? JSON.stringify(tree.brief.audience), 140)}`)
    if ((tree.brief?.openQuestions ?? []).length) leaves.push(`? ${tree.brief.openQuestions.length} open question(s) in the brief`)
    for (const document of tree.documents ?? []) leaves.push(`? unmapped planning: ${document}`)
    if (!leaves.length) leaves.push("(no planning recorded yet: no brief, no map, no planning document)")
    leaves.forEach((leaf, index) => out.push(`${index === leaves.length - 1 ? "└── " : "├── "}${leaf}`))
  }
  out.push("```", "", "`[x]` decided (its solution was accepted), `[?]` rests on an open assumption (the lines marked `?` say which), `[ ]` not decided yet (its solution question is still owed), `[-]` informational only.")
  return out
}

// The website blueprint as the tree: the message, who it is for, the claims
// it rests on with their proof, then each page read top to bottom: the state
// it takes a reader from and to, its blocks in order with what each says, and
// the join between every two of them.
function renderWebsiteBranch(site, code, last) {
  const out = [], bar = last ? "    " : "│   ", stem = `│   ${bar}`
  const block = (id) => site.blocks.find((row) => row.id === id), stage = (id) => site.method.stages.find((row) => row.id === id)?.title.toLowerCase() ?? "?"
  out.push(`│   ${last ? "└── " : "├── "}website: ${clip(site.message.statement ?? "? the message is not written", 160)}`)
  out.push(`${stem}├── readers: ${site.readers.map((row) => `${row.name}${row.primary ? " (first)" : ""}`).join("; ") || "? none described"}`)
  out.push(`${stem}├── claims (${site.claims.length})`)
  site.claims.forEach((claim, index) => out.push(`${stem}│   ${index === site.claims.length - 1 ? "└── " : "├── "}${claim.main ? "" : "(supporting) "}${clip(claim.claim, 100)} · proof: ${(claim.proof ?? []).map((row) => `${clip(row.what, 50)}${row.status === "ready" ? "" : ` (${row.status ?? "?"})`}`).join("; ") || "? none"} · told by ${claim.deliveredBy.map((id) => block(id).name).join(", ") || "? no block"}`))
  if (site.story.moments.length) out.push(`${stem}├── story${site.story.model ? ` (${clip(site.story.model, 50)})` : ""}: ${site.story.moments.map((row) => clip(row.question ?? row.id, 60)).join(" → ")}`)
  for (const thread of site.threads) out.push(`${stem}├── runs through: ${thread.name} · ${clip(thread.carries ?? "?", 80)} · driven by ${clip(thread.driver ?? "?", 40)}${code(`website.threads.${thread.id}`)}`)
  out.push(`${stem}└── pages (${site.pages.length})`)
  site.pages.forEach((page, index) => {
    const end = index === site.pages.length - 1, indent = `${stem}    ${end ? "    " : "│   "}`
    out.push(`${stem}    ${end ? "└── " : "├── "}page: ${page.name} ${page.path ?? ""} · ${stage(page.arrives)} → ${stage(page.leaves)} · ${page.walk.label}${code(`website.pages.${page.id}`)}`)
    if (page.job) out.push(`${indent}  job: ${clip(page.job, 120)}`)
    if (page.experience?.feeling) out.push(`${indent}  experience: ${clip(page.experience.feeling, 120)}`)
    if (page.frame.length) out.push(`${indent}  framed by: ${page.frame.map((id) => `${block(id).name}${code(`website.blocks.${id}`)}`).join("; ")}`)
    page.flow.forEach((id, at) => {
      const row = block(id), join = page.neighbours[at]
      out.push(`${indent}${at === page.flow.length - 1 ? "└── " : "├── "}block: ${row.name} (${row.type ?? "? type"}) · ${stage(row.arrives)} → ${stage(row.leaves)} · ${row.says ? `"${clip(row.says, 70)}"` : clip(row.message ?? "? message not stated", 70)}${code(`website.blocks.${id}`)}`)
      if (join) out.push(`${indent}│     ↓ ${join.join ? `${clip(join.join.hands ?? "? what it hands down", 60)} (${join.join.connection ?? "? treatment"})${code(`website.joins.${join.join.id}`)}` : "? not joined"}`)
    })
  })
  return out
}

// The system blueprint as the tree (the system builder): the steps and
// where planning stands, the people and global layer, the data with each
// main doctype's seven stations and the unit owning each answer, then the
// pages, each the home of its doctypes, with its units in order, how each is
// shown and the code realising it, then the units on no page yet.
const STATE_MARK = { built: "built", partial: "partly built, rework owed", stale: "rework owed", unbuilt: "not built", remove: "code to remove", removed: "removed" }
export function renderSystemBranch(system, elements = []) {
  const out = []
  const element = (path) => elements.find((row) => row.path === path && row.lifecycle === "active")
  const code = (path) => { const row = element(path); return row ? ` · ${STATE_MARK[row.state] ?? row.state}${row.files.length ? `: ${row.files.slice(0, 3).join(", ")}${row.files.length > 3 ? ` +${row.files.length - 3}` : ""}` : ""}` : "" }
  const unitName = (id) => system.units.find((row) => row.id === id)?.name ?? id
  const kind = system.tracks?.website ? (system.tracks.system ? "system and website" : "website") : "system"
  out.push(`├── ${kind} blueprint (${system.kind}, method revision ${system.tracks?.system === false ? system.website.method.revision : system.method.revision}): ${system.steps.map((row) => `${row.order} ${row.title} ${row.state === "done" ? "✓" : row.state === "execution" ? "…" : row.state === "proposed" ? "~" : "?"}`).join(" · ")}`)
  out.push(`│   ├── people: ${system.people.map((row) => `${row.name} (${(row.permissions ?? []).join(", ") || "permissions not said"})`).join("; ") || "? none described"}`)
  const parts = ["brand", "ui", "components", "forms", "routing", "layout", "typography", "seo", "mobile"]
  out.push(`│   ├── global: ${parts.map((part) => { const row = system.globals.find((entry) => entry.part === part); return `${part} ${row ? clip(row.answer, 28) : "?"}` }).join(" · ")}`)
  if (system.website) out.push(...renderWebsiteBranch(system.website, code, !system.tracks.system))
  if (system.tracks?.system === false) return out
  out.push(`│   ├── data (${system.doctypes.length} doctypes)`)
  system.doctypes.forEach((doctype, index) => {
    const last = index === system.doctypes.length - 1
    out.push(`│   │   ${last ? "└── " : "├── "}${doctype.name}${doctype.main ? "" : " (supporting)"}: ${(doctype.fields ?? []).map((row) => row.name).join(", ") || "? no fields"}${code(`doctypes.${doctype.id}`)}`)
    for (const station of doctype.stations) {
      const answer = station.answered ? station.answers.map((row) => row.response === "custom" ? row.detail : row.response).join(" + ") || station.notNeeded : "?"
      out.push(`│   │   ${last ? "    " : "│   "}  ${station.dimension}: ${clip(answer, 50)}${station.basis === "assumed" ? " (assumed)" : ""}${station.owners.length ? ` → ${station.owners.map(unitName).join(", ")}` : station.needsOwner ? " → ? no unit owns it" : ""}`)
    }
  })
  const pages = system.pages.pages
  out.push(`│   ├── pages (${pages.length}${system.pages.derived ? ", derived, a proposal until accepted" : ""})`)
  pages.forEach((page, index) => {
    const last = index === pages.length - 1
    const indent = `│   │   ${last ? "    " : "│   "}`
    out.push(`│   │   ${last ? "└── " : "├── "}page: ${page.name}${page.level === "secondary" ? " (secondary)" : ""}${page.home?.length ? ` · home of ${page.home.map((id) => system.doctypes.find((row) => row.id === id)?.name ?? id).join(", ")}` : " · utility"}${code(`pages.${page.id}`)}`)
    if (page.purpose) out.push(`${indent}  purpose: ${clip(page.purpose, 120)}`)
    page.units.forEach((uid, at) => {
      const unit = system.units.find((row) => row.id === uid)
      const explored = unit?.explored ? ` · ${unit.explored.label}` : ""
      out.push(`${indent}${at === page.units.length - 1 ? "└── " : "├── "}unit: ${unit?.name ?? uid} · ${clip(unit?.value ?? "? value not stated", 70)}${explored}${code(`units.${uid}`)}`)
    })
  })
  const loose = system.units.filter((unit) => !unit.page)
  out.push(`│   ├── not yet on a page${loose.length ? `: ${loose.map((row) => `${row.name}${code(`units.${row.id}`)}`).join("; ")}` : ": nothing"}`)
  const nav = system.navigation.filter((row) => row.advice)
  out.push(`│   └── navigation: ${system.navigation.length} exit(s)${nav.length ? `; ? ${nav.map((row) => row.advice).join("; ")}` : ", none costs a likely user two clicks"}`)
  return out
}
