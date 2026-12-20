// The system blueprint: how a system is planned, after the handwritten
// system builder notes (Dysium/system-builder-notes.md, transcribed
// 2026-12-17), which are blueprint method revision 2
// (catalogue/blueprint-method/2.json); revision 3 adds unit exploration
// (catalogue/blueprint-method/3.json, lib/system-explore.mjs); revision 4
// places pages by the thing worked on (catalogue/blueprint-method/4.json);
// revision 5 gives what a unit works out an established method (5.json,
// lib/calculation-plan.mjs).
//
// "A system is really just the structure around data" (p1). So the map's
// `system` section holds, in the order the notes plan it:
//   people     who uses it: permissions, features, where they go, their facts
//   globals    brand, UI, components, forms, routing, layout, typography, SEO, mobile
//   doctypes   the data, its fields and business logic; each main doctype
//              answers the seven data stations (create, view, manage, use,
//              state, type, security) from the standard responses or a
//              unique one
//   units      functional units, named after the value they add; each owns
//              the station answers it captures (a visible assignment) and has
//              its flow, facts, value point, UI, entries, exits, constraints
//   relatedness  the planner's overrides of the computed matrix
//   categories, pages, modules   when decided; otherwise they are derived
//   assumptions  what Dysium filled because it cannot stay blank, owed review
//   questions    what only the user can answer, asked once together
//
// Everything else follows from that and is computed here, pure: the gaps
// (p9: an unassigned answer is flagged, asked or assumed), the relatedness
// matrix with the reason behind every cell (p10: a good, fast method rather
// than a model judging every pair), the category tree, the pages selected
// under the single source of truth with modules for big categories (p10,
// p11, p7), and the click cost of every exit (p5). Nothing here writes.

import { calculationGaps, calculationProblems } from "./calculation-plan.mjs"
import { blueprintMethod } from "./product-map.mjs"
import { explorationAcross, explorationGaps, explorationState, validateExploration } from "./system-explore.mjs"
import { validateWebsite, websitePathExists, websiteMethod, websiteReport } from "./website-blueprint.mjs"

export const DIMENSIONS = ["create", "view", "manage", "use", "state", "type", "security"]
export const UNIT_PARTS = ["stations", "flow", "facts", "value", "ui", "entries", "exits"]
// Where the planner gives no answer and the user is not asked, the first
// standard response is the assumption Dysium starts from; it is listed as an
// assumption, never as the user's answer.
const ASSUME = { create: "form", view: "list", manage: "on-click", use: "display", state: "none", type: "none", security: "everyone" }

export const systemMethod = (map = null) => {
  const method = blueprintMethod(map?.blueprint?.revision && map.blueprint.revision >= 2 ? map.blueprint.revision : null)
  if (method.kind !== "system-builder") throw new Error(`Blueprint method revision ${method.revision} is not a system builder method`)
  return method
}
export const isSystemMap = (map) => Boolean(map?.system) || (map?.blueprint?.revision ?? 1) >= 2

// What a project's blueprint plans: a system (data first), a website (message
// first, lib/website-blueprint.mjs), or both beside each other under one set
// of people and global parts. A website alone owes none of the data steps.
export const blueprintTracks = (system) => {
  const website = Boolean(system?.website), data = !website || list(system.doctypes).length > 0 || list(system.units).length > 0
  return { system: data, website, owesWebsite: system?.kind === "website" && !website }
}

const list = (value) => Array.isArray(value) ? value : []
const text = (value) => typeof value === "string" && value.trim().length > 0
const stationId = (doctypeId, dimension) => `${doctypeId}.${dimension}`

// ---------------------------------------------------------------------------
// Structure checks: references that must resolve. A broken reference is an
// issue of the map, not a gap in the plan.
// ---------------------------------------------------------------------------
export function validateSystem(system, method = systemMethod()) {
  const issues = []
  const push = (path, message) => issues.push({ code: "INCOMPLETE_CONTRACT", path: `system.${path}`, message })
  const unique = (rows, name, key = (row) => row.id) => {
    const seen = new Set()
    for (const row of rows) { const id = key(row); if (seen.has(id)) push(`${name}.${id}`, `${name} ${id} appears twice`); seen.add(id) }
  }
  const people = list(system.people), doctypes = list(system.doctypes), units = list(system.units), pages = list(system.pages), categories = list(system.categories), modules = list(system.modules)
  unique(people, "people"); unique(doctypes, "doctypes"); unique(units, "units"); unique(pages, "pages"); unique(categories, "categories"); unique(modules, "modules")
  unique(list(system.globals), "globals", (row) => row.part)
  const doctypeIds = new Set(doctypes.map((row) => row.id)), unitIds = new Set(units.map((row) => row.id)), personIds = new Set(people.map((row) => row.id))
  const responses = new Map(method.dimensions.map((row) => [row.id, new Set(row.responses.map((entry) => entry.id))]))
  const globalParts = new Set([...method.global.parts.map((row) => row.id), ...method.global.defaults.map((row) => row.id)])
  for (const row of list(system.globals)) if (!globalParts.has(row.part)) push(`globals.${row.part}`, `The method has no global part ${row.part}`)
  for (const doctype of doctypes) {
    for (const relation of list(doctype.relations)) if (!doctypeIds.has(relation.to)) push(`doctypes.${doctype.id}.relations`, `Relation to unknown doctype ${relation.to}`)
    for (const [dimension, station] of Object.entries(doctype.stations ?? {})) {
      if (!responses.has(dimension)) { push(`doctypes.${doctype.id}.stations.${dimension}`, `The method has no data station ${dimension}`); continue }
      for (const answer of list(station.answers)) {
        if (answer.response !== "custom" && !responses.get(dimension).has(answer.response)) push(`doctypes.${doctype.id}.stations.${dimension}`, `${answer.response} is not a standard ${dimension} response; use custom with its detail`)
        if (answer.response === "custom" && !text(answer.detail)) push(`doctypes.${doctype.id}.stations.${dimension}`, "A custom answer states its detail")
      }
    }
  }
  for (const unit of units) {
    for (const ref of list(unit.stations)) {
      const [doctypeId, dimension] = splitStation(ref)
      if (!doctypeIds.has(doctypeId)) push(`units.${unit.id}.stations`, `Station ${ref} names unknown doctype ${doctypeId}`)
      else if (!DIMENSIONS.includes(dimension)) push(`units.${unit.id}.stations`, `Station ${ref} names unknown dimension ${dimension}`)
    }
    for (const flow of list(unit.exits)) if (!unitIds.has(flow.to)) push(`units.${unit.id}.exits`, `Exit to unknown unit ${flow.to}`)
    for (const flow of list(unit.entries)) if (flow.from !== "open-app" && !unitIds.has(flow.from)) push(`units.${unit.id}.entries`, `Entry from unknown unit ${flow.from} (use open-app for opening the app)`)
    for (const flow of [...list(unit.exits), ...list(unit.entries)]) if (flow.likelihood && !(flow.likelihood in method.unit.likelihood)) push(`units.${unit.id}`, `Likelihood ${flow.likelihood} is not one of ${Object.keys(method.unit.likelihood).join(", ")}`)
    for (const id of list(unit.people)) if (!personIds.has(id)) push(`units.${unit.id}.people`, `Unknown person ${id}`)
  }
  for (const row of list(system.relatedness)) {
    if (!unitIds.has(row.a) || !unitIds.has(row.b)) push(`relatedness.${row.a}|${row.b}`, "Relatedness names an unknown unit")
    if (!(row.score >= 0 && row.score <= 1)) push(`relatedness.${row.a}|${row.b}`, "Relatedness score is between 0 and 1")
    if (!text(row.because)) push(`relatedness.${row.a}|${row.b}`, "An override says why")
  }
  const categoryIds = new Set(categories.map((row) => row.id))
  for (const row of categories) {
    if (row.parentId && !categoryIds.has(row.parentId)) push(`categories.${row.id}`, `Unknown parent category ${row.parentId}`)
    for (const id of list(row.units)) if (!unitIds.has(id)) push(`categories.${row.id}`, `Unknown unit ${id}`)
  }
  const moduleIds = new Set(modules.map((row) => row.id))
  for (const page of pages) {
    for (const id of [...list(page.units), ...list(page.tabs).flatMap((tab) => list(tab.units))]) if (!unitIds.has(id)) push(`pages.${page.id}`, `Unknown unit ${id}`)
    for (const id of list(page.home)) if (!doctypeIds.has(id)) push(`pages.${page.id}.home`, `Unknown doctype ${id}`)
    if (page.module && !moduleIds.has(page.module)) push(`pages.${page.id}.module`, `Unknown module ${page.module}`)
  }
  for (const unit of units) for (const row of [...validateExploration(unit, units, system.people), ...calculationProblems(unit, doctypes)]) push(row.path, row.message)
  issues.push(...validateWebsite(system.website, system))
  return issues
}

// A path into the system blueprint, such as units.sell,
// doctypes.item.stations.view, people.staff or globals.mobile.
export function systemPathExists(system, path) {
  const [head, id, sub, dimension] = String(path).split(".")
  if (head === "website") return websitePathExists(system.website, path)
  if (head === "globals") return list(system.globals).some((row) => row.part === id)
  if (!["people", "doctypes", "units", "pages", "categories", "modules"].includes(head)) return false
  const row = list(system[head]).find((entry) => entry.id === id)
  if (!row) return false
  return head === "doctypes" && sub === "stations" ? Boolean(row.stations?.[dimension]) : true
}

export function splitStation(ref) {
  const at = String(ref).lastIndexOf(".")
  return at < 0 ? [String(ref), ""] : [String(ref).slice(0, at), String(ref).slice(at + 1)]
}

// ---------------------------------------------------------------------------
// Stations and their owners.
// ---------------------------------------------------------------------------
export function systemStations(system) {
  const owners = new Map()
  for (const unit of list(system.units)) for (const ref of list(unit.stations)) owners.set(ref, [...(owners.get(ref) ?? []), unit.id])
  const rows = []
  for (const doctype of list(system.doctypes)) {
    const dimensions = doctype.main ? DIMENSIONS : DIMENSIONS.filter((dimension) => doctype.stations?.[dimension])
    for (const dimension of dimensions) {
      const station = doctype.stations?.[dimension] ?? null, id = stationId(doctype.id, dimension)
      const answered = Boolean(station && (list(station.answers).length || text(station.notNeeded)))
      rows.push({ id, doctype: doctype.id, dimension, answers: list(station?.answers), notNeeded: station?.notNeeded ?? null, basis: station?.basis ?? (answered ? "words" : null),
        // "No state" and "No change" say there is no such station: nothing to own.
        answered, owners: owners.get(id) ?? [], needsOwner: answered && !text(station?.notNeeded) && !list(station?.answers).every((row) => row.response === "none") })
    }
  }
  return rows
}

// ---------------------------------------------------------------------------
// Relatedness: every pair of units scored from what the blueprint holds,
// each point with its reason; the planner's overrides replace a cell.
// ---------------------------------------------------------------------------
export function systemRelatedness(system, method = systemMethod()) {
  const units = list(system.units), weights = Object.fromEntries(method.relatedness.signals.map((row) => [row.id, row.weight]))
  const likely = method.unit.likelihood
  const doctypesOf = (unit) => new Map(list(unit.stations).map(splitStation).reduce((acc, [doctype, dimension]) => acc.set(doctype, [...(acc.get(doctype) ?? []), dimension]), new Map()))
  const shape = new Map(units.map((unit) => [unit.id, { doctypes: doctypesOf(unit), people: new Set(list(unit.people)) }]))
  const flowBetween = (a, b) => {
    const rows = [
      ...list(a.exits).filter((row) => row.to === b.id).map((row) => ({ value: likely[row.likelihood ?? "medium"], why: `${a.name} exits to ${b.name} (${row.likelihood ?? "medium"})` })),
      ...list(b.exits).filter((row) => row.to === a.id).map((row) => ({ value: likely[row.likelihood ?? "medium"], why: `${b.name} exits to ${a.name} (${row.likelihood ?? "medium"})` })),
      ...list(a.entries).filter((row) => row.from === b.id).map((row) => ({ value: likely[row.likelihood ?? "medium"], why: `${a.name} is entered from ${b.name} (${row.likelihood ?? "medium"})` })),
      ...list(b.entries).filter((row) => row.from === a.id).map((row) => ({ value: likely[row.likelihood ?? "medium"], why: `${b.name} is entered from ${a.name} (${row.likelihood ?? "medium"})` })),
    ]
    return rows.sort((x, y) => y.value - x.value)[0] ?? null
  }
  const overrides = new Map(list(system.relatedness).map((row) => [[row.a, row.b].sort().join("|"), row]))
  const cells = {}
  for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
    const a = units[i], b = units[j], key = [a.id, b.id].sort().join("|"), sa = shape.get(a.id), sb = shape.get(b.id)
    const reasons = []
    const flow = flowBetween(a, b)
    const flowScore = flow?.value ?? 0
    if (flow) reasons.push(flow.why)
    const shared = [...sa.doctypes.keys()].filter((id) => sb.doctypes.has(id)), all = new Set([...sa.doctypes.keys(), ...sb.doctypes.keys()])
    let dataScore = all.size ? shared.length / all.size : 0
    if (shared.length) {
      const complementary = shared.filter((id) => { const x = new Set(sa.doctypes.get(id)), y = sb.doctypes.get(id); return y.some((d) => !x.has(d)) })
      if (complementary.length) dataScore = Math.min(1, dataScore + 0.25)
      reasons.push(`both capture ${shared.join(", ")}${complementary.length ? ` (different stations of ${complementary.join(", ")})` : ""}`)
    }
    const people = [...sa.people].filter((id) => sb.people.has(id)), everyone = new Set([...sa.people, ...sb.people])
    const peopleScore = everyone.size ? people.length / everyone.size : 0
    if (people.length) reasons.push(`used by ${people.join(", ")}`)
    const hintScore = text(a.hint) && a.hint === b.hint ? 1 : 0
    if (hintScore) reasons.push(`same category hint ${a.hint}`)
    const computed = Math.round((weights.flow * flowScore + weights.data * dataScore + weights.people * peopleScore + weights.hint * hintScore) * 100) / 100
    const override = overrides.get(key)
    cells[key] = { a: a.id, b: b.id, score: override ? override.score : computed, computed, reasons, override: override ? { score: override.score, because: override.because } : null,
      signals: { flow: flowScore, data: Math.round(dataScore * 100) / 100, people: Math.round(peopleScore * 100) / 100, hint: hintScore } }
  }
  return { units: units.map((unit) => ({ id: unit.id, name: unit.name })), cells, score: (a, b) => a === b ? 1 : cells[[a, b].sort().join("|")]?.score ?? 0 }
}

// ---------------------------------------------------------------------------
// Categories: average-linkage grouping of the matrix into a tree. A decided
// category list wins; the derived tree is what the planner starts from.
// ---------------------------------------------------------------------------
function cluster(ids, score, threshold) {
  let groups = ids.map((id) => [id])
  const link = (x, y) => { let sum = 0; for (const a of x) for (const b of y) sum += score(a, b); return sum / (x.length * y.length) }
  for (;;) {
    let best = null
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const value = link(groups[i], groups[j])
      if (value >= threshold && (!best || value > best.value)) best = { i, j, value }
    }
    if (!best) return groups
    groups = [...groups.filter((_, index) => index !== best.i && index !== best.j), [...groups[best.i], ...groups[best.j]]]
  }
}

const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "group"

function categoryName(system, unitIds, taken = new Set()) {
  const units = list(system.units).filter((unit) => unitIds.includes(unit.id))
  if (units.length === 1) return units[0].name
  const hints = units.map((unit) => unit.hint).filter(text)
  const hint = hints.find((value) => hints.filter((other) => other === value).length > units.length / 2)
  if (hint) return hint
  const counts = new Map()
  for (const unit of units) for (const [doctype] of list(unit.stations).map(splitStation)) counts.set(doctype, (counts.get(doctype) ?? 0) + 1)
  const top = [...counts.entries()].sort((x, y) => y[1] - x[1])[0]
  const name = top ? list(system.doctypes).find((row) => row.id === top[0])?.name ?? top[0] : units[0]?.name ?? "Group"
  return taken.has(name) ? `${name}: ${units.map((unit) => unit.name).join(", ")}` : name
}

export function systemCategories(system, relatedness = systemRelatedness(system), method = systemMethod()) {
  if (list(system.categories).length) return { derived: false, categories: list(system.categories).map((row) => ({ ...row, units: list(row.units) })) }
  const ids = list(system.units).map((unit) => unit.id), threshold = method.relatedness.groupAt, max = method.page.maxUnits
  const categories = [], used = new Set(), names = new Set()
  const groups = cluster(ids, relatedness.score, threshold).sort((x, y) => y.length - x.length)
  for (const group of groups) {
    const name = categoryName(system, group, names); names.add(name)
    let id = `cat-${slug(name)}`; while (used.has(id)) id += "-x"; used.add(id)
    categories.push({ id, name, parentId: null, units: group })
    if (group.length > max) for (const sub of cluster(group, relatedness.score, Math.min(0.95, threshold + 0.2))) {
      const subName = categoryName(system, sub, names); names.add(subName)
      let subId = `${id}.${slug(subName)}`; while (used.has(subId)) subId += "-x"; used.add(subId)
      categories.push({ id: subId, name: subName, parentId: id, units: sub })
    }
  }
  return { derived: true, categories }
}

// ---------------------------------------------------------------------------
// Pages: decided pages are checked; otherwise they are selected from the
// category tree, each doctype's create and manage owners on its one home
// page, a big category split into a module of pages.
// ---------------------------------------------------------------------------
function homeOwners(system) {
  const owners = new Map()
  for (const unit of list(system.units)) for (const [doctype, dimension] of list(unit.stations).map(splitStation)) {
    if (["create", "manage"].includes(dimension)) owners.set(doctype, [...new Set([...(owners.get(doctype) ?? []), unit.id])])
  }
  return owners
}

// How often somebody opens the app for this page: the strongest entry from
// open-app among its units. Zero means it is only ever reached from elsewhere.
const OPENED = { high: 3, medium: 2, low: 1 }
const openedFor = (page, units, personId = null) => Math.max(0, ...page.units.map((id) => units.get(id)).filter((unit) => unit && (!personId || list(unit.people).includes(personId)))
  .flatMap((unit) => list(unit.entries).filter((row) => row.from === "open-app").map((row) => OPENED[row.likelihood ?? "medium"])))

// The doctypes a record points at, from its relations and its link and table fields.
function pointsAt(system, doctypeId) {
  const doctype = list(system.doctypes).find((row) => row.id === doctypeId)
  const named = new Set(list(doctype?.relations).map((row) => row.to))
  const types = list(doctype?.fields).map((field) => String(field.type ?? "").toLowerCase()).filter((type) => /^(dynamic )?(link|table)/.test(type)).map((type) => type.split(/[;(]/)[0])
  for (const other of list(system.doctypes)) {
    const words = [other.id.replaceAll("-", " "), String(other.name ?? "").toLowerCase().split("(")[0].trim()].filter(text)
    if (types.some((type) => words.some((word) => new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(type)))) named.add(other.id)
  }
  named.delete(doctypeId)
  return named
}

// Where a page that holds one act or one working-out belongs instead. A page
// nobody opens the app for is already out of the way, and the page somebody's
// day starts on keeps its place.
function pagePlacement(system, pages) {
  const units = new Map(list(system.units).map((unit) => [unit.id, unit])), moves = []
  const doctypes = new Map(list(system.doctypes).map((row) => [row.id, row]))
  const homeOf = (doctype, not) => pages.find((page) => page !== not && homeOwners(system).get(doctype)?.some((id) => page.units.includes(id)))
  for (const page of pages) {
    const unit = page.units.length === 1 ? units.get(page.units[0]) : null, opened = openedFor(page, units)
    if (!unit || opened === 0 || opened === 3) continue
    const creates = [...new Set(list(unit.stations).map(splitStation).filter(([, dimension]) => dimension === "create").map(([doctype]) => doctype))]
    if (creates.length !== 1) continue
    const record = doctypes.get(creates[0]), answers = list(record?.stations?.create?.answers)
    const workedOut = answers.length > 0 && answers.every((row) => ["business-logic", "feed-api"].includes(row.response))
    const objects = [...pointsAt(system, creates[0])].filter((id) => doctypes.get(id)?.main).map((id) => homeOf(id, page)).filter(Boolean)
    if (workedOut) {
      const served = list(unit.exits).map((row) => ({ page: pages.find((other) => other !== page && other.units.includes(row.to)), value: OPENED[row.likelihood ?? "medium"] })).filter((row) => row.page)
        // At equal likelihood the decision comes before the place the thing is kept.
        .sort((a, b) => b.value - a.value || objects.includes(a.page) - objects.includes(b.page))
      if (served.length) moves.push({ rule: "analysis-with-its-decision", page, into: served[0].page, unit: unit.id, text: `${page.name} is worked out by the system to serve a decision on ${served[0].page.name}; show it there instead of on a page of its own` })
    } else if (objects.length) moves.push({ rule: "act-under-its-object", page, into: objects[0], unit: unit.id, text: `${page.name} is one act that changes what ${objects[0].name} holds; make it a tab of ${objects[0].name} instead of a page of its own` })
  }
  return moves
}

export function systemPages(system, categories = systemCategories(system).categories, method = systemMethod()) {
  const units = new Map(list(system.units).map((unit) => [unit.id, unit]))
  const doctypeName = (id) => list(system.doctypes).find((row) => row.id === id)?.name ?? id
  let pages, modules, derived
  if (list(system.pages).length) {
    derived = false
    pages = list(system.pages).map((page) => ({ ...page, units: [...new Set([...list(page.units), ...list(page.tabs).flatMap((tab) => list(tab.units))])] }))
    modules = list(system.modules)
  } else {
    derived = true; pages = []; modules = []
    const roots = categories.filter((row) => !row.parentId)
    for (const root of roots) {
      const children = categories.filter((row) => row.parentId === root.id)
      if (children.length > 1) {
        modules.push({ id: `module-${slug(root.name)}`, name: root.name, purpose: `Everything about ${root.name.toLowerCase()}, split into pages because it holds more units than one page should (${root.units.length} > ${method.page.maxUnits})` })
        for (const child of children) pages.push({ id: `page-${slug(child.name)}`, name: child.name, module: `module-${slug(root.name)}`, category: child.id, units: [...child.units] })
      } else pages.push({ id: `page-${slug(root.name)}`, name: root.name, category: root.id, units: [...root.units] })
    }
    // Single source: a doctype's create and manage owners move to the page
    // that already holds most of them.
    for (const [doctype, owners] of homeOwners(system)) {
      const counts = pages.map((page) => owners.filter((id) => page.units.includes(id)).length)
      const home = pages[counts.indexOf(Math.max(...counts))]
      if (!home) continue
      for (const page of pages) if (page !== home) for (const id of owners) if (page.units.includes(id)) { page.units = page.units.filter((row) => row !== id); if (!home.units.includes(id)) home.units.push(id); (home.moved ??= []).push({ unit: id, from: page.id, because: `single source: ${doctypeName(doctype)} is created and managed in one place` }) }
    }
    pages = pages.filter((page) => page.units.length)
    // Placement (revision 4): a page holding one act or one working-out folds
    // into the page of the thing it changes or the decision it serves.
    if (method.page.maxTop) for (let move; (move = pagePlacement(system, pages)[0]);) {
      move.into.units.push(move.unit); (move.into.folded ??= []).push({ unit: move.unit, from: move.page.id, because: move.text })
      pages = pages.filter((page) => page !== move.page)
    }
    modules = modules.filter((row) => pages.some((page) => page.module === row.id))
    // A page whose units changed in the move is named for what it now holds.
    const taken = new Set(pages.filter((page) => !page.moved).map((page) => page.name))
    for (const page of pages.filter((row) => row.moved)) { page.name = categoryName(system, page.units, taken); taken.add(page.name); page.id = `page-${slug(page.name)}` }
    for (const page of pages) {
      const holds = [...homeOwners(system).entries()].filter(([, owners]) => owners.some((id) => page.units.includes(id))).map(([doctype]) => doctype)
      page.home = holds
      page.purpose = holds.length ? `The one place for ${holds.map(doctypeName).join(", ")}` : `${page.name}: ${page.units.map((id) => units.get(id)?.name).join(", ")}`
      page.scope = holds.length ? `Creates and manages ${holds.map(doctypeName).join(", ")}; anything else it shows is read-only and exits to its home page` : "Holds no record of its own; it shows and uses records homed on other pages"
      page.layout = page.units.map((id) => units.get(id)?.ui?.layout).filter(text).join("; ") || null
    }
  }
  // A page is at the top when somebody opens the app for it.
  const opens = list(system.units).some((unit) => list(unit.entries).some((row) => row.from === "open-app"))
  if (method.page.maxTop) for (const page of pages) page.level ??= !opens || openedFor(page, units) >= OPENED.medium ? "top" : "secondary"
  // Checks, decided or derived alike.
  const pageOf = new Map(); for (const page of pages) for (const id of page.units) pageOf.set(id, [...(pageOf.get(id) ?? []), page.id])
  const findings = []
  for (const [doctype, owners] of homeOwners(system)) {
    const where = [...new Set(owners.flatMap((id) => pageOf.get(id) ?? []))]
    if (where.length > 1) findings.push({ rule: "single-source", doctype, pages: where, text: `${doctypeName(doctype)} is created or managed on ${where.length} pages (${where.join(", ")}); one place does all of its CRUD, the others exit to it` })
  }
  for (const unit of list(system.units)) if (!pageOf.has(unit.id)) findings.push({ rule: "on-a-page", unit: unit.id, text: `${unit.name} is on no page` })
  for (const page of pages) {
    if (page.units.length > method.page.maxUnits && !page.module) findings.push({ rule: "module", page: page.id, text: `${page.name} holds ${page.units.length} units; a category this big becomes a module of pages` })
    for (const part of method.page.parts) if (!text(page[part.id])) findings.push({ rule: "page-parts", page: page.id, part: part.id, text: `${page.name} has no ${part.title.toLowerCase()}` })
  }
  if (method.page.maxTop) {
    for (const move of pagePlacement(system, pages)) findings.push({ rule: move.rule, page: move.page.id, into: move.into.id, text: move.text })
    // Once for the person who sees the most: the same bar serves the others.
    const bars = list(system.people).map((person) => ({ person, pages: pages.filter((page) => page.level === "top" && page.units.some((id) => list(units.get(id)?.people).includes(person.id))) }))
    const fullest = bars.sort((a, b) => b.pages.length - a.pages.length)[0]
    if (fullest?.pages.length > method.page.maxTop) findings.push({ rule: "few-top-pages", page: "top", person: fullest.person.id, text: `${fullest.person.name} sees ${fullest.pages.length} pages at the top (${fullest.pages.map((page) => page.name).join(", ")}); ${method.page.maxTop} is the most. Fold an act into the page of the thing it changes, or set a page's level to secondary` })
  }
  return { derived, pages, modules, findings, pageOf }
}

// ---------------------------------------------------------------------------
// Navigation: the click cost of every exit (p5).
// ---------------------------------------------------------------------------
export function systemNavigation(system, pages = systemPages(system)) {
  const units = new Map(list(system.units).map((unit) => [unit.id, unit]))
  const tabOf = (page, id) => list(page?.tabs).find((tab) => list(tab.units).includes(id))?.name ?? null
  const pageById = new Map(pages.pages.map((page) => [page.id, page]))
  const rows = []
  for (const unit of list(system.units)) for (const exit of list(unit.exits)) {
    const from = pages.pageOf.get(unit.id)?.[0] ?? null, to = pages.pageOf.get(exit.to)?.[0] ?? null
    let route, clicks
    if (from && from === to) { const same = tabOf(pageById.get(from), unit.id) === tabOf(pageById.get(from), exit.to); route = same ? "same page" : "same page, other tab"; clicks = same ? 0 : 1 }
    else if (exit.via === "auto") { route = "auto navigation"; clicks = 0 }
    else if (exit.via === "button") { route = "button"; clicks = 1 }
    else { route = "menu"; clicks = 2 }
    const likelihood = exit.likelihood ?? "medium"
    rows.push({ from: unit.id, to: exit.to, fromName: unit.name, toName: units.get(exit.to)?.name ?? exit.to, likelihood, fromPage: from, toPage: to, route, clicks,
      advice: clicks >= 2 && likelihood === "high" ? `Likely exit costs ${clicks} clicks: put ${units.get(exit.to)?.name ?? exit.to} on the same page, or a button on ${from ?? "its page"}` : null })
  }
  return rows
}

// ---------------------------------------------------------------------------
// Gaps: what is not filled. Each says whether it is the user's to answer or
// Dysium's to assume, and what it would assume.
// ---------------------------------------------------------------------------
const unitsUsedBy = (system, personId) => list(system.units).filter((unit) => list(unit.people).includes(personId)).map((unit) => unit.name ?? unit.id)

// What every project starts from, so each answers only what differs.
const STANDARD = {
  forms: "the Dysium form standard: one SystemRecordForm given its fields by desyium form make, laid out by size (dialog, sheet or page, two columns when there is room), grouped, with VeeValidate checking each field's own rules; where the facts are printed on a paper, the paper is read into that form (--reads) and a person saves it",
  components: "catalogue components imported from @/desyium, no raw buttons, dialogs or tables; a control the catalogue cannot hold records why; what has several causes or parts is shown as a SystemTrace; what the system works out is shown as a SystemCalculation",
}
export function systemGaps(system, method = systemMethod(), derived = null) {
  const gaps = [], add = (step, about, textValue, resolve, extra = {}) => gaps.push({ id: `${step}:${about}`, step, about, text: textValue, resolve, ...extra })
  const assumed = new Set(list(system.assumptions).map((row) => row.about)), asked = new Set(list(system.questions).map((row) => row.about))
  const settled = (about) => assumed.has(about) || asked.has(about)
  const globals = new Map(list(system.globals).map((row) => [row.part, row]))
  for (const part of [...method.global.parts, ...method.global.defaults]) {
    const about = `globals.${part.id}`
    if (!globals.has(part.id) && !settled(about)) add("global", about, `${part.title} is not decided`, part.answer ? "assume" : "assume-or-ask", { suggestion: part.answer ?? STANDARD[part.id] ?? "the house standard from the Dysium catalogue" })
  }
  const tracks = blueprintTracks(system)
  if (tracks.system && !list(system.people).length) add("description", "people", "No person who uses the system is named: who uses it, with what permissions, and where they go", "ask")
  // A person the user never named is a fact about their organisation, not a
  // design choice: it is asked before anything rests on it, and an assumption
  // owed review does not settle it.
  for (const person of list(system.people)) if (person.basis === "assumed" && !asked.has(`people.${person.id}.exists`)) {
    const uses = unitsUsedBy(system, person.id)
    add("description", `people.${person.id}.exists`, `${person.name} is not in your words. Will someone do this in the app${list(person.permissions).length ? ` (${list(person.permissions)[0]})` : ""}, and who?`, "ask", uses.length ? { why: `${uses.length} functional unit${uses.length === 1 ? "" : "s"} already rest${uses.length === 1 ? "s" : ""} on them: ${uses.join(", ")}` } : {})
  }
  for (const person of list(system.people)) for (const part of ["permissions", "features", "goesTo"]) {
    const about = `people.${person.id}.${part}`
    if (!list(person[part]).length && !settled(about)) add("description", about, `${person.name}: ${{ permissions: "what permissions they have", features: "what features they use", goesTo: "where they must go on the app" }[part]}`, "assume-or-ask")
  }
  if (tracks.system && !list(system.doctypes).length) add("data", "doctypes", "No doctype is planned: what data does the system hold?", "ask")
  for (const doctype of list(system.doctypes)) {
    if (doctype.main && !list(doctype.fields).length && !settled(`doctypes.${doctype.id}.fields`)) add("data", `doctypes.${doctype.id}.fields`, `${doctype.name} has no fields`, "assume-or-ask")
  }
  if (list(system.doctypes).length && !list(system.doctypes).some((row) => row.main)) add("data", "doctypes.main", "No doctype is marked main: which records does the system mainly capture?", "ask")
  const stations = systemStations(system)
  for (const station of stations) {
    const doctype = list(system.doctypes).find((row) => row.id === station.doctype)
    const dimension = method.dimensions.find((row) => row.id === station.dimension)
    const about = `doctypes.${station.doctype}.stations.${station.dimension}`
    if (!station.answered && !settled(about)) add("stations", about, `${doctype.name}: ${dimension.title}`, "assume-or-ask", { suggestion: ASSUME[station.dimension], options: dimension.responses.map((row) => row.id) })
    if (station.needsOwner && !station.owners.length) add("units", `stations.${station.id}`, `${doctype.name} ${dimension.id} (${station.answers.map((row) => row.response === "custom" ? row.detail : row.response).join(", ")}) is answered but no functional unit owns it`, "assume-or-ask", { station: station.id })
  }
  if (list(system.doctypes).length && !list(system.units).length) add("units", "units", "No functional unit is planned: what value does the system add, unit by unit?", "ask")
  const labels = Object.fromEntries(method.unit.parts.map((row) => [row.id, row.title]))
  for (const unit of list(system.units)) {
    const has = { stations: list(unit.stations).length, flow: text(unit.flow), facts: list(unit.facts).length, value: text(unit.value), ui: text(unit.ui?.layout), entries: list(unit.entries).length, exits: list(unit.exits).length || unit.exitsNone }
    for (const part of UNIT_PARTS) {
      const about = `units.${unit.id}.${part}`
      if (!has[part] && !settled(about)) add("units", about, `${unit.name}: ${labels[part].toLowerCase()} is not filled`, part === "facts" ? "ask" : "assume-or-ask")
    }
  }
  // Revision 5: what a unit works out has a method, and the plan stores its data.
  for (const unit of list(system.units)) for (const { about, text: said, resolve, ...more } of calculationGaps(unit, system.doctypes, method)) if (!settled(about)) add("units", about, said, resolve, more)
  // Revision 3: every unit is explored until a challenge round finds nothing
  // new (lib/system-explore.mjs). A map pinned to revision 2 has no such step.
  if (method.exploration) for (const unit of list(system.units)) for (const gap of explorationGaps(unit, system, method)) {
    if (!settled(gap.about)) add("explore", gap.about, gap.text, gap.resolve)
  }
  if (derived) for (const finding of derived.pages.findings) add(finding.rule === "page-parts" ? "pages" : finding.rule === "on-a-page" ? "pages" : "pages", `rule.${finding.rule}.${finding.page ?? finding.unit ?? finding.doctype}${finding.part ? `.${finding.part}` : ""}`, finding.text, finding.rule === "single-source" ? "decide" : "assume-or-ask")
  if (derived) for (const row of derived.navigation.filter((entry) => entry.advice)) add("navigation", `navigation.${row.from}.${row.to}`, row.advice, "decide")
  for (const question of list(system.questions)) gaps.push({ id: `asked:${question.about}`, step: "gaps", about: question.about, text: question.question, resolve: "asked", why: question.why ?? null })
  return gaps
}

// The steps a project is planned in. Alone, each method's own; together, the
// shared beginning (description, global), the system's steps, the website's,
// then the shared end (gaps, design, build), numbered as one route.
const SHARED_START = ["description", "global"], SHARED_END = ["gaps", "design", "build"]
export function blueprintSteps(method, website, tracks) {
  const shared = new Set([...SHARED_START, ...SHARED_END])
  const own = method.steps.map((step) => ({ ...step, track: shared.has(step.id) ? "shared" : "system" }))
  if (!website) return own
  if (!tracks.system) return website.steps
  const pick = (ids) => ids.map((id) => own.find((step) => step.id === id)).filter(Boolean)
  return [...pick(SHARED_START), ...own.filter((step) => step.track === "system"), ...website.steps.filter((step) => step.track === "website"), ...pick(SHARED_END)].map((step, index) => ({ ...step, order: index + 1 }))
}

// Every project has both sides, planned or not: what each one's own steps are.
const blueprintSides = (method) => [
  { id: "website", steps: websiteMethod().steps.filter((step) => step.track === "website").map((step) => step.title) },
  { id: "system", steps: method.steps.filter((step) => ![...SHARED_START, ...SHARED_END].includes(step.id)).map((step) => step.title) }
]

// ---------------------------------------------------------------------------
// The whole report the views and commands read.
// ---------------------------------------------------------------------------
export function systemReport(map, method = systemMethod(map)) {
  const system = map?.system ?? { kind: "system" }
  const stations = systemStations(system)
  const relatedness = systemRelatedness(system, method)
  const categories = systemCategories(system, relatedness, method)
  const pages = systemPages(system, categories.categories, method)
  const navigation = systemNavigation(system, pages)
  const tracks = blueprintTracks(system)
  // The website's own gaps stand beside the system's; what the plan assumed
  // or asked of the user already is settled for both the same way.
  const website = tracks.website ? websiteReport(system.website, system, { settled: new Set([...list(system.assumptions), ...list(system.questions)].map((row) => row.about)) }) : null
  const gaps = [...systemGaps(system, method, { pages, navigation }), ...(website?.gaps ?? [])]
  const across = explorationAcross(system)
  const byStep = (id) => gaps.filter((row) => row.step === id)
  const counts = {
    description: [list(system.people).length + list(system.doctypes).length + list(system.units).length + list(system.website?.readers).length > 0 ? 1 : 0, 1],
    global: [method.global.parts.length + method.global.defaults.length - byStep("global").length, method.global.parts.length + method.global.defaults.length],
    data: [list(system.doctypes).filter((row) => !row.main || list(row.fields).length).length, list(system.doctypes).length],
    stations: [stations.filter((row) => row.answered).length, stations.length],
    units: [list(system.units).filter((unit) => !byStep("units").some((gap) => gap.about.startsWith(`units.${unit.id}.`))).length, list(system.units).length],
    explore: [list(system.units).filter((unit) => !byStep("explore").some((gap) => gap.about.startsWith(`explore.${unit.id}.`))).length, list(system.units).length],
    gaps: [gaps.filter((row) => row.resolve !== "asked").length ? 0 : 1, 1],
    relatedness: [Object.keys(relatedness.cells).length, Object.keys(relatedness.cells).length],
    categories: [categories.categories.length ? 1 : 0, 1],
    pages: [pages.pages.filter((page) => !pages.findings.some((row) => row.page === page.id)).length, pages.pages.length],
    navigation: [navigation.filter((row) => !row.advice).length, navigation.length],
    design: [list(system.pages).filter((page) => page.design).length + list(system.website?.pages).filter((page) => page.design).length, Math.max((tracks.system ? pages.pages.length : 0) + list(system.website?.pages).length, 1)],
    build: [0, Math.max((tracks.system ? pages.pages.length : 0) + list(system.website?.pages).length, 1)],
    ...(website?.counts ?? {}),
  }
  // Derived categories and pages are Dysium's proposal until a fill accepts
  // them (organise) or the planner writes its own.
  const proposed = { categories: categories.derived && list(system.units).length > 0, pages: pages.derived && list(system.units).length > 0 }
  const steps = blueprintSteps(method, website, tracks).map((step) => {
    const [done, total] = counts[step.id] ?? [0, 0]
    const open = step.id === "gaps" ? gaps.filter((row) => row.resolve !== "asked") : byStep(step.id).filter((row) => row.resolve !== "asked")
    const asked = (step.id === "gaps" ? gaps : byStep(step.id)).filter((row) => row.resolve === "asked").length
    const state = step.id === "build" ? "execution" : proposed[step.id] ? "proposed" : open.length || asked ? "open" : total && done >= total ? "done" : total ? "open" : "empty"
    return { id: step.id, order: step.order, title: step.title, track: step.track, does: step.does, source: step.source, done, total, gaps: step.id === "gaps" ? 0 : open.length, outstanding: open.length, asked, state }
  })
  const doctypes = list(system.doctypes).map((doctype) => ({ ...doctype, stations: stations.filter((row) => row.doctype === doctype.id) }))
  const assumptions = list(system.assumptions)
  return { kind: system.kind ?? "system", method: { id: method.id, revision: method.revision, kind: method.kind, exploration: method.exploration ?? null }, steps, people: list(system.people), globals: list(system.globals),
    doctypes, units: list(system.units).map((unit) => ({ ...unit, page: pages.pageOf.get(unit.id)?.[0] ?? null,
      ...(method.exploration ? { explored: { ...explorationState(unit, method), upstream: across.upstream.get(unit.id) ?? [], taps: across.taps.get(unit.id) ?? null,
        gaps: gaps.filter((row) => row.step === "explore" && row.about.startsWith(`explore.${unit.id}.`)).length } } : {}) })), stations,
    matrix: { units: relatedness.units, cells: relatedness.cells },
    categories, pages: { derived: pages.derived, pages: pages.pages, modules: pages.modules, findings: pages.findings }, navigation, gaps, assumptions,
    questions: gaps.filter((row) => row.resolve === "ask" || row.resolve === "asked"),
    proposed, tracks, website: website ? { ...website, gaps: undefined, steps: undefined, counts: undefined } : null, sides: blueprintSides(method), next: steps.find((row) => ["open", "proposed"].includes(row.state)) ?? null }
}

// What the user is asked, all at once (CLAUDE.md: ask only what the
// blueprint lists, together).
export function systemQuestions(report) {
  return report.gaps.filter((row) => row.resolve === "ask" || row.resolve === "asked")
}
