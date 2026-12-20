// Page responsibility, read from the published product map.
//
// the owner's page rules (2026-12-14) are decided in the persistent product map,
// not in a file beside it: a page is a node whose pageNavigation contract is
// required, the information it is the home of is its data contract, its entry
// is its controls, its use is its page purpose and ordered blocks, the
// information it shows from elsewhere is a shares-data edge to that home, and
// the representation of each element is its component selection with the
// alternatives it rejected. This module only reads that map and says which
// rules a page meets. It never writes the map; changes go through the normal
// product draft, review and publication.
//
// The rules:
// - each data object has exactly one home page;
// - a home page takes the entry of what it holds (controls) and puts it to use
//   (purpose and ordered blocks);
// - a page that holds nothing says why (data not-applicable with its reason),
//   which makes it a utility page such as Today;
// - a page that shows another page's information (shares-data) exits to that
//   home, and does not hold the same object itself;
// - each component selected for a page records the alternatives it rejected.
// An area not decided yet is owed planning, not a broken rule.

import { existsSync, readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const RULES = [
  { id: "R1", text: "One home: each stored object is held by exactly one page; it is entered and viewed there and shown read-only elsewhere." },
  { id: "R2", text: "Entry and use: a home page has a control that enters each live object it holds (control enters) and ordered blocks that put it to use; a utility page gives the reason it holds nothing." },
  { id: "R3", text: "Read-only elsewhere: a control whose enters names an object homed on another page is an error." },
  { id: "R4", text: "Exit home: a block showing an object homed on another page has a shares-data edge to that home and an exit naming it." },
  { id: "R5", text: "Representation from the catalogue: a block's representation, a control's form layout and picks component, and the layout template are catalogue ids; a representation beats at least one catalogued alternative; nothing that does not scale shows or picks from a collection that can grow (only maxRecords of 12 or fewer is bounded)." },
  { id: "R6", text: "Flow: no critical block sits behind a grouping that costs a step, and every tabs, disclosure or sheet grouping states its groupingReason; utility pages are not exempt." },
  { id: "R7", text: "Priority order: block order never rises in priority (critical, then primary, then secondary, then reference)." },
  { id: "R8", text: "Use leads to action: a critical block's leadsTo names one of the page's exits or controls." },
  { id: "same-view", text: "Same view: blocks on different pages that show the same object at the same scope use the same selection id and representation." },
]

const catalogueDir = resolve(dirname(fileURLToPath(import.meta.url)), "../catalogue")
let catalogueCache = null
// The catalogue ids R5 and R6 check against, read once.
export function pageCatalogues() {
  if (catalogueCache) return catalogueCache
  const read = (name) => readJson(resolve(catalogueDir, name)) ?? {}
  const representations = read("representations.json")
  const components = read("components.json")
  catalogueCache = {
    representations: new Map((representations.representations ?? []).map((row) => [row.id, row])),
    groupings: new Map((representations.groupings ?? []).map((row) => [row.id, row])),
    formLayouts: new Set((read("form-layouts.json").layouts ?? []).map((row) => row.id)),
    templates: new Set((read("layouts.json").layouts ?? []).map((row) => row.id)),
    pickers: new Map((components.jobs ?? []).filter((row) => row.picker).map((row) => [row.id, row.picker])),
  }
  return catalogueCache
}
const TIERS = ["critical", "primary", "secondary", "reference"]
const BOUNDED = 12

const readJson = (path) => { try { return JSON.parse(readFileSync(path, "utf8")) } catch { return null } }
const area = (node, name) => node?.contract?.[name] ?? null
const required = (node, name) => area(node, name)?.applicability === "required"
const mentions = (text, node) => {
  const value = String(text ?? "").toLowerCase()
  return [node.id, node.title].filter(Boolean).some((name) => value.includes(String(name).toLowerCase()))
}

// The published revision for a root: its own product map, or the one its
// .desyium/project-authority.json names (an app checkout points at its
// synced authority root).
// A record entered by authoring at build time: its lifetime says so.
const AUTHORED_LIFETIME = /\b(build[- ]time|authored|static content|content file|at build)\b/i

// The authority roots a root's locator names, its own and its parent's, in
// that order; the Stop hook reads planning records there as well.
export function authorityRoots(root) {
  const found = []
  for (const dir of [resolve(root), dirname(resolve(root))]) {
    const authority = readJson(resolve(dir, ".desyium/project-authority.json"))
    if (authority?.authorityRoot && !found.includes(resolve(authority.authorityRoot))) found.push(resolve(authority.authorityRoot))
  }
  return found
}

export function loadPublishedProductMap(root) {
  const candidates = [resolve(root), ...authorityRoots(root)]
  for (const base of candidates) {
    const manifest = readJson(resolve(base, ".desyium/product-map/manifest.json"))
    if (!manifest?.current?.mapPath) continue
    const path = resolve(base, ".desyium/product-map", manifest.current.mapPath)
    if (!existsSync(path)) continue
    const map = readJson(path)
    if (map) return { root: base, path, mapId: manifest.current.mapId ?? manifest.mapId ?? map.id, revision: manifest.current.mapRevision ?? map.revision, map }
  }
  return null
}

export const pageNodes = (map) => (map?.nodes ?? []).filter((node) => required(node, "pageNavigation"))

// The component selection that represents a block: the page's selection whose
// data flow names block:<id>, else the owner node's, else the owner node's only
// selection when the owner is another node.
export function blockSelection(map, page, block) {
  const selections = (node) => required(node, "components") ? area(node, "components").value ?? [] : []
  const serves = (row) => (row.dataFlow ?? []).includes(`block:${block.id}`)
  const owner = (map?.nodes ?? []).find((node) => node.id === block.ownerId)
  return selections(page).find(serves) ?? (owner ? selections(owner).find(serves) : null)
    ?? (owner && owner.id !== page.id && selections(owner).length === 1 ? selections(owner)[0] : null)
}

// R2 to R8 for one page; pushes errors as text and owed as text.
function pageRules(map, page, { homes, maxRecords, catalogues, live, utility }, pageErrors, pageOwed) {
  const nav = area(page, "pageNavigation").value ?? {}
  const blocks = nav.orderedBlocks ?? []
  const controls = required(page, "controls") ? area(page, "controls").value ?? [] : []
  const exits = nav.exits ?? []
  const grows = (object) => !(maxRecords.get(object) <= BOUNDED)
  const homeOf = (object) => homes.get(object)?.[0] ?? null
  const fail = (rule, text) => pageErrors.push(`${rule}: ${text}`)

  // R2 and R3: what each control enters.
  const entering = controls.filter((control) => control.enters)
  for (const control of entering) {
    const home = homeOf(control.enters)
    if (home && home !== page.id) fail("R3", `control ${control.id} enters ${control.enters}, whose home is ${home}; it is read-only here and exits to ${home}`)
    else if (!home) fail("R3", `control ${control.id} enters ${control.enters}, which no page is the home of`)
  }
  if (!utility && live.length && controls.length) {
    if (entering.length) for (const object of live) { if (!entering.some((control) => control.enters === object)) fail("R2", `holds ${object} but no control enters it (control enters)`) }
    else pageOwed.push(`which control enters each of ${live.join(", ")} is not stated (control enters)`)
  }

  // R5 on controls: form layout and picker.
  for (const control of controls) {
    if (control.formLayout && !catalogues.formLayouts.has(control.formLayout)) fail("R5", `control ${control.id} uses form layout ${control.formLayout}, which is not in catalogue/form-layouts.json`)
    if (control.picks) {
      const picker = catalogues.pickers.get(control.picks.component)
      if (!picker) fail("R5", `control ${control.id} picks with ${control.picks.component}, which is not a picker in catalogue/components.json`)
      else if (picker.scale === false && grows(control.picks.object)) fail("R5", `control ${control.id} picks ${control.picks.object} with ${control.picks.component}, which does not scale, and ${control.picks.object} can grow (no maxRecords of ${BOUNDED} or fewer)`)
    }
  }
  const template = required(page, "layout") ? area(page, "layout").value?.template : null
  if (template && !catalogues.templates.has(template)) fail("R5", `layout template ${template} is not in catalogue/layouts.json`)

  // R4 and R5 on blocks, through each block's selection.
  const chosen = blocks.map((block) => ({ block, selection: blockSelection(map, page, block) }))
  const usesRepresentation = chosen.some((row) => row.selection?.representation)
  const usesShows = chosen.some((row) => row.selection?.shows)
  const unshown = [], undescribed = []
  for (const { block, selection } of chosen) {
    const rep = selection?.representation
    if (!rep) {
      if (usesRepresentation) fail("R5", `block ${block.id} has no representation, though other blocks on this page record theirs`)
      else unshown.push(block.id)
    } else {
      const entry = catalogues.representations.get(rep)
      if (!entry) fail("R5", `block ${block.id} uses representation ${rep}, which is not in catalogue/representations.json`)
      if (!(selection.rejectedAlternatives ?? []).some((row) => row && typeof row === "object" && catalogues.representations.has(row.id))) fail("R5", `block ${block.id} chose ${rep} without a rejected alternative naming a catalogue representation ({id, why})`)
      const object = selection.shows?.object
      if (entry && entry.scale === false && object && (selection.shows.scope === "collection" || entry.cardinality === "collection") && grows(object)) fail("R5", `block ${block.id} shows ${object} with ${rep}, which does not scale, and ${object} can grow (no maxRecords of ${BOUNDED} or fewer)`)
    }
    const shows = selection?.shows
    if (!shows) {
      if (usesShows) fail("R4", `block ${block.id} does not state what it shows (selection shows), though other blocks on this page do`)
      else undescribed.push(block.id)
      continue
    }
    const home = homeOf(shows.object)
    if (!home || home === page.id) continue
    const homeNode = (map.nodes ?? []).find((node) => node.id === home)
    if (!(map.edges ?? []).some((edge) => edge.kind === "shares-data" && edge.from === page.id && edge.to === home)) fail("R4", `block ${block.id} shows ${shows.object}, whose home is ${home}, without a shares-data edge to it`)
    if (!exits.some((exit) => mentions(exit, homeNode))) fail("R4", `block ${block.id} shows ${shows.object}, whose home is ${home}, without an exit to it`)
  }
  if (unshown.length) pageOwed.push(`how ${unshown.join(", ")} is shown is not chosen (selection representation)`)
  if (undescribed.length) pageOwed.push(`what ${undescribed.join(", ")} shows is not stated (selection shows)`)

  // R6, R7 and R8 on the block order.
  const usesPriority = blocks.some((block) => block.priority)
  const unranked = []
  let previous = null
  for (const block of blocks) {
    const grouping = block.grouping ? catalogues.groupings.get(block.grouping) : null
    if (block.grouping && !grouping) fail("R6", `block ${block.id} uses grouping ${block.grouping}, which is not in catalogue/representations.json groupings`)
    if (grouping?.stepCost > 0 && block.priority === "critical") fail("R6", `critical block ${block.id} is behind ${block.grouping}, a step away; critical content is visible without a tap`)
    if (grouping?.stepCost > 0 && !block.groupingReason) fail("R6", `block ${block.id} is grouped in ${block.grouping} without a groupingReason, so the step it adds is not weighed`)
    if (!block.priority) { if (usesPriority) fail("R7", `block ${block.id} has no priority, though other blocks on this page do`); else unranked.push(block.id); continue }
    if (previous && TIERS.indexOf(block.priority) < TIERS.indexOf(previous.priority)) fail("R7", `block ${block.id} (${block.priority}) comes after ${previous.id} (${previous.priority}); order never rises in priority`)
    previous = block
    if (block.priority !== "critical") continue
    if (!block.leadsTo) fail("R8", `critical block ${block.id} does not name the action or exit it leads to (leadsTo)`)
    else if (!exits.includes(block.leadsTo) && !controls.some((control) => control.id === block.leadsTo)) fail("R8", `critical block ${block.id} leads to ${block.leadsTo}, which is neither an exit nor a control of this page`)
  }
  if (unranked.length) pageOwed.push(`the priority of ${unranked.join(", ")} is not stated (block priority)`)
  return chosen
}

export function pageResponsibility(map, catalogues = pageCatalogues()) {
  const nodes = map?.nodes ?? []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const pages = pageNodes(map)
  const homes = new Map()
  for (const page of pages) {
    if (!required(page, "data")) continue
    for (const record of area(page, "data").value ?? []) {
      if (!homes.has(record.object)) homes.set(record.object, [])
      homes.get(record.object).push(page.id)
    }
  }
  const maxRecords = new Map()
  for (const node of nodes) for (const record of required(node, "data") ? area(node, "data").value ?? [] : []) {
    if (Number.isInteger(record.maxRecords)) maxRecords.set(record.object, record.maxRecords)
  }
  const errors = []
  const owed = []
  const shown = new Map()
  for (const [object, owners] of homes) {
    if (owners.length > 1) errors.push({ where: owners.join(", "), what: `${object} has ${owners.length} home pages; it is entered and viewed in one place and shown read-only elsewhere` })
  }
  const report = pages.map((page) => {
    const data = area(page, "data")
    const nav = area(page, "pageNavigation").value ?? {}
    const holds = required(page, "data") ? (data.value ?? []).map((record) => record.object) : []
    const utility = data?.applicability === "not-applicable" ? data.reason : null
    const checklist = []
    const pageErrors = []
    const pageOwed = []
    let live = []
    if (!data) owed.push({ where: page.id, what: "which information this page is the home of is not decided (data contract)" })
    if (utility) checklist.push({ label: "utility page", ok: true, note: utility })
    else if (data?.applicability === "inherited") checklist.push({ label: "source of truth", ok: false, note: "data inherited from another owner; this page is the home of nothing" })
    else if (holds.length) {
      checklist.push({ label: "source of truth", ok: true, note: holds.join(", ") })
      // A content site's records are entered by authoring them in the source at
      // build time, not through a control on the page (DYI-b53ebb7f032f,
      // a portfolio project, 2026-12-15). Such a record says so in its lifetime and
      // names the check that validates what was authored.
      const records = data.value ?? []
      const authored = records.filter((record) => AUTHORED_LIFETIME.test(record.lifetime ?? ""))
      const unchecked = authored.filter((record) => !(record.validation ?? []).length)
      for (const record of unchecked) pageErrors.push(`authors ${record.object} at build time but names no check that validates it (data validation)`)
      live = holds.filter((object) => !authored.some((record) => record.object === object))
      const controls = area(page, "controls")
      if (live.length && !controls) owed.push({ where: page.id, what: `how ${live.join(", ")} is entered here is not decided (controls contract)` })
      const entry = !live.length || (required(page, "controls") && (controls.value ?? []).length > 0)
      const authoredNote = authored.map((record) => `${record.object} authored at build time, checked by ${(record.validation ?? [])[0] ?? "nothing"}`)
      checklist.push({ label: "entry", ok: entry && !unchecked.length, note: [...(live.length && entry ? [(controls.value ?? []).map((control) => control.label).join(", ")] : []), ...authoredNote].join("; ") || (controls ? "no control enters what this page holds" : "not decided") })
      if (live.length && controls && !entry) pageErrors.push(`holds ${live.join(", ")} but takes no entry for it`)
    }
    const use = Boolean(nav.purpose) && (nav.orderedBlocks ?? []).length > 0
    checklist.push({ label: "use", ok: use, note: use ? nav.purpose : nav.purpose ? "its blocks are not decided" : "no purpose stated" })
    if (!use) owed.push({ where: page.id, what: "what this page shows first and in what order is not decided (ordered blocks)" })
    else if (!(required(page, "layout") && area(page, "layout").value?.contentPriority)) owed.push({ where: page.id, what: "what matters most on this page is not stated (layout content priority), so its block order is not yet a decision" })
    const related = (map.edges ?? []).filter((edge) => edge.kind === "shares-data" && edge.from === page.id).map((edge) => {
      const home = byId.get(edge.to)
      const exits = home ? (nav.exits ?? []).some((exit) => mentions(exit, home)) : false
      if (home && !exits) pageErrors.push(`shows ${home.title ?? home.id}'s information without an exit to it`)
      return { to: edge.to, title: home?.title ?? edge.to, why: edge.rationale, opensHome: exits }
    })
    if (required(page, "components")) {
      for (const owner of area(page, "components").value ?? []) {
        if (!(owner.rejectedAlternatives ?? []).length) pageErrors.push(`selects ${owner.id} without the alternatives it rejected`)
      }
    }
    if (!holds.length && !utility && data?.applicability !== "inherited" && data) pageErrors.push("holds nothing and gives no reason")
    for (const { block, selection } of pageRules(map, page, { homes, maxRecords, catalogues, live, utility }, pageErrors, pageOwed)) {
      if (!selection?.shows?.object) continue
      const key = `${selection.shows.object} (${selection.shows.scope ?? "unscoped"})`
      if (!shown.has(key)) shown.set(key, [])
      shown.get(key).push({ page: page.id, block: block.id, view: `${selection.id} (${selection.representation ?? "no representation"})` })
    }
    for (const text of pageOwed) owed.push({ where: page.id, what: text })
    for (const text of pageErrors) errors.push({ where: page.id, what: text })
    return { id: page.id, title: page.title ?? page.id, location: nav.location ?? null, purpose: nav.purpose ?? null, role: utility ? "utility" : "source",
      holds, checklist, related, blocks: (nav.orderedBlocks ?? []).map((block) => ({ id: block.id, owner: block.ownerId, purpose: block.purpose })),
      layout: required(page, "layout") ? area(page, "layout").value : null, errors: pageErrors }
  })
  // Same view: one selection and representation per object and scope across pages.
  for (const [key, rows] of shown) {
    const views = [...new Set(rows.map((row) => row.view))]
    if (views.length < 2) continue
    const where = [...new Set(rows.map((row) => row.page))]
    if (where.length < 2) continue
    const parts = views.map((view) => `${view.replace(/ \(no representation\)$/, "")} on ${[...new Set(rows.filter((row) => row.view === view).map((row) => row.page))].join(" and ")}`)
    errors.push({ where: where.join(", "), what: `same-view: ${key} is shown with ${parts.join(" and ")}; one information kind has one view` })
  }
  // Stored information no page holds is owed, listed under Not yet on a page.
  const pageIds = new Set(pages.map((page) => page.id))
  const placed = new Set(homes.keys())
  for (const node of nodes) {
    if (pageIds.has(node.id) || !node.parentId) continue
    for (const record of required(node, "data") ? area(node, "data").value ?? [] : []) {
      if (placed.has(record.object)) continue
      placed.add(record.object)
      owed.push({ where: node.id, what: `which page is the home of ${record.object} is not decided (Not yet on a page)` })
    }
  }
  return { pages: report, errors, owed }
}

// A page layout generated from a page node's ordered blocks, in the shape the
// layout scaffold (lib/layout-scaffold.mjs) takes, so the layout generator is
// fed by the product map rather than by hand.
export function pageLayout(map, nodeId) {
  const page = pageNodes(map).find((node) => node.id === nodeId)
  if (!page) throw new Error(`No page node ${nodeId} in the product map. Page nodes are those whose pageNavigation contract is required.`)
  const nav = area(page, "pageNavigation").value
  const layout = required(page, "layout") ? area(page, "layout").value : null
  const areas = (nav.orderedBlocks ?? []).map((block) => ({ id: block.id.replace(/[^a-z0-9-]/gi, "-").toLowerCase(), job: `${block.purpose} (${block.ownerId})` }))
  if (!areas.length) throw new Error(`Page node ${nodeId} has no ordered blocks yet; decide them in the product map first.`)
  return {
    id: `page-${page.id}`.replace(/[^a-z0-9-]/gi, "-").toLowerCase(), name: `${page.title ?? page.id} (generated)`, status: "candidate", scope: "project", category: "application",
    purpose: `Generated from product map page node ${page.id}: its ordered blocks, first to last.`,
    useWhen: `${nav.location ?? page.id}.`, avoidWhen: "Any other page; generate its own from its node.",
    composition: { strategy: "grid", columns: [12, 8, 4, 1], defaultAreas: areas.map((row) => row.id) },
    areas, responsive: { rule: (layout?.responsiveRules ?? []).join(" ") || "Blocks stack in their map order at every width below desktop, so what matters most stays first." },
    tokens: { grid: "--grid-12", gap: "--spacing-s-m", padding: "--spacing-m-l" },
    validation: [layout?.contentPriority ? `Content priority: ${layout.contentPriority}` : "The first block is the most important thing on the page."],
  }
}

// The planning tree as the owner plans a system (2026-12-14, restated 2026-12-16:
// "Every page a branch and every page further composed of more and more
// components"): the project, then each page as a branch saying what it is the
// home of, what it takes entry for and what it is used for, then its blocks in
// the order of what matters most, then the representation or component chosen
// for each with the alternatives it beat. Stored information and functions no
// page owns yet hang on one "Not yet on a page" branch, so missing planning is
// visible instead of hidden. Read-only: it is drawn from the product map.
// Rows follow the workspace tree shape ({ id, title, children }) plus kind,
// featureId (the map node a click opens), note, checks and owed.
export function pageTree(map) {
  const nodes = map?.nodes ?? []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const report = pageResponsibility(map)
  const pages = pageNodes(map)
  const pageIds = new Set(pages.map((page) => page.id))
  const owedBy = (id) => report.owed.filter((row) => row.where === id).map((row) => row.what)
  const errorsBy = (id) => report.errors.filter((row) => row.where.split(", ").includes(id)).map((row) => row.what)
  const placedOwners = new Set(pages.flatMap((page) => (area(page, "pageNavigation").value?.orderedBlocks ?? []).map((block) => block.ownerId)))

  const componentRows = (owner, at) => (required(owner, "components") ? area(owner, "components").value ?? [] : []).map((selection, index) => ({
    id: `${at}~${selection.id}~${index}`, featureId: owner.id, kind: "component", title: selection.id,
    note: (selection.rejectedAlternatives ?? []).length ? `chosen over ${selection.rejectedAlternatives.join(", ")}` : "no alternatives recorded",
    owed: (selection.rejectedAlternatives ?? []).length ? [] : [`${selection.id} was chosen without the alternatives it beat`],
    children: [],
  }))

  const pageRows = report.pages.map((page) => {
    const node = byId.get(page.id)
    const check = (label) => page.checklist.find((row) => row.label === label)
    // A page-owned block's representation is a page component whose data flow
    // names it ("block:<id>"); one owned by another node uses that node's own.
    const pageComponents = componentRows(node, page.id)
    const servesBlock = (row, blockId) => (area(node, "components").value ?? []).find((selection) => row.title === selection.id)?.dataFlow?.includes(`block:${blockId}`)
    const claimed = new Set()
    const blocks = page.blocks.map((block, index) => {
      const owner = byId.get(block.owner) ?? node
      const own = owner.id === node.id
        ? pageComponents.filter((row) => servesBlock(row, block.id) && claimed.add(row.id))
        : componentRows(owner, `${page.id}#${block.id}`)
      return {
        id: `${page.id}#${block.id}`, featureId: owner.id, kind: "block", title: `${index + 1}. ${owner.id === node.id ? block.id : owner.title ?? owner.id}`,
        note: block.purpose, owed: own.length ? [] : [`how ${block.purpose.replace(/\.$/, "")} is shown is not chosen (components of ${owner.title ?? owner.id})`], children: own,
      }
    })
    return {
      id: page.id, featureId: page.id, kind: page.role === "utility" ? "utility-page" : "page", title: page.title,
      note: page.role === "utility" ? `Utility: ${check("utility page")?.note ?? "shows others' information"}` : page.holds.length ? `Home of ${page.holds.join(", ")}` : "Home of nothing decided yet",
      checks: Object.fromEntries(["source of truth", "entry", "use"].map((label) => [label, check(label)?.ok ?? null])),
      purpose: page.purpose, owed: [...owedBy(page.id), ...errorsBy(page.id)],
      children: [...blocks, ...pageComponents.filter((row) => !claimed.has(row.id)).map((row) => blocks.length
        ? { ...row, owed: [...row.owed, `which block ${row.title} serves is not stated (data flow block:<id>)`] }
        : row)],
    }
  })

  // Stored information and functions that no page owns yet.
  const homed = new Set(report.pages.flatMap((page) => page.holds))
  const unplaced = []
  for (const node of nodes) {
    if (pageIds.has(node.id) || !node.parentId) continue
    for (const record of required(node, "data") ? area(node, "data").value ?? [] : []) {
      if (!homed.has(record.object)) { homed.add(record.object); unplaced.push({ id: `stored~${record.object}`, featureId: node.id, kind: "stored", title: record.object, note: `Stored, named by ${node.title ?? node.id}`, owed: [`which page is the home of ${record.object} is not decided`], children: [] }) }
    }
    const does = required(node, "workflow") || required(node, "controls") || required(node, "outputs")
    if (does && !placedOwners.has(node.id)) unplaced.push({ id: `does~${node.id}`, featureId: node.id, kind: "function", title: node.title ?? node.id, note: node.purpose ?? "", owed: [`which page does ${node.title ?? node.id} is not decided`], children: [] })
  }
  if (unplaced.length) pageRows.push({ id: "not-placed", featureId: null, kind: "unplaced", title: "Not yet on a page", note: `${unplaced.length} stored or functional need(s) with no page`, owed: [], children: unplaced })
  return pageRows
}
