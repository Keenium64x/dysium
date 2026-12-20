// The system blueprint compiled into the product map's node graph.
//
// the owner, 2026-12-17: the system builder is the planning of every project,
// and everything in Dysium follows it, including later changes: "remove a part
// of the tree and then everything would follow, where the code implementation
// is also stored in the tree". The node graph is what the rest of Dysium
// already reads: realization records (the code that realises each node, at
// its contract revision), change impact (changed nodes, the edges that carry
// the change to their consumers, and the files to change), build bindings and
// allowed files, page-map check, DYSIUM.md and the workspace trees. So the
// system section is the one place a system is planned, and its nodes and
// edges are compiled from it on every fill, never edited by hand:
//
//   doctype.<id>  the data: schema, business logic, states, security
//   unit.<id>     a functional unit: who, flow, facts, UI, entries and exits,
//                 the stations it owns, its value as the acceptance
//   page.<id>     a page: the home of its doctypes (data), their entry
//                 (controls), its units as ordered blocks, its exits
//
// Edges: a unit needs the doctypes it captures or shows (prerequisite), a
// page needs its units (prerequisite), and a page showing a doctype whose home
// is another page shares that page's data. A change in the system becomes add,
// amend and retire operations on these nodes; an element removed from the
// system retires its node, and impact reads the files to change or remove off
// the node's realization records.

import { PRODUCT_CONTRACT_AREAS } from "./product-map.mjs"
import { cascadeWebsite } from "./website-blueprint.mjs"
import { compileWebsite, WEB_STAGE, webNodeKind, websiteNodeIds, websitePathOfNode } from "./website-compile.mjs"
import { calculationLogic } from "./calculation-plan.mjs"
import { DIMENSIONS, splitStation, systemCategories, systemMethod, systemPages, systemRelatedness } from "./system-blueprint.mjs"

export const SYSTEM_EDGE_PREFIX = "sys:"
// The nodes the blueprint compiles: a system's data, units and pages, and a
// website's threads, blocks, joins and pages (lib/website-compile.mjs).
export const isBlueprintNode = (nodeId) => /^(doctype|unit|page)\./.test(nodeId) || Boolean(webNodeKind(nodeId))
// The acceptance criterion each kind of node is proved by.
const ACCEPTANCE = { doctype: "stored", unit: "value", page: "assembled", thread: "runs", block: "lands", join: "hands" }
export const acceptanceOf = (nodeId) => `${nodeId}.${webNodeKind(nodeId) === "page" ? "reads" : ACCEPTANCE[webNodeKind(nodeId) ?? nodeId.split(".")[0]]}`
const list = (value) => Array.isArray(value) ? value : []
const text = (value, fallback) => typeof value === "string" && value.trim() ? value.trim() : fallback
const slug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x"
const na = (reason) => ({ applicability: "not-applicable", reason })
const req = (value) => ({ applicability: "required", value })
const answerText = (station) => station ? list(station.answers).map((row) => row.response === "custom" ? row.detail : `${row.response}${row.detail ? ` (${row.detail})` : ""}`).join(" + ") || station.notNeeded || "" : ""
const LIKELY = { high: 3, medium: 2, low: 1 }

// The node id each system element compiles to. An id once retired is never
// reused (map identity is permanent), so an element added again after its
// removal compiles to the next free revision of its id.
export function systemNodeIds(system, map = null) {
  const used = new Map((map?.nodes ?? []).map((node) => [node.id, node]))
  const ids = new Map()
  const pick = (base) => {
    let id = base, n = 2
    while (used.get(id)?.lifecycle === "retired") id = `${base}.r${n++}`
    return id
  }
  for (const row of list(system.doctypes)) ids.set(`doctypes.${row.id}`, pick(`doctype.${slug(row.id)}`))
  for (const row of list(system.units)) ids.set(`units.${row.id}`, pick(`unit.${slug(row.id)}`))
  for (const row of list(system.pages)) ids.set(`pages.${row.id}`, pick(`page.${slug(row.id).replace(/^page-/, "")}`))
  for (const [path, id] of websiteNodeIds(system.website, pick)) ids.set(path, id)
  return ids
}

// The system path a compiled node came from (units.sell for unit.sell), read
// off the map's system section so a removed element is still named.
export function systemPathOfNode(map, nodeId) {
  const system = map?.system ?? {}
  if (webNodeKind(nodeId)) return websitePathOfNode(system.website, nodeId)
  for (const [field, prefix] of [["doctypes", "doctype"], ["units", "unit"], ["pages", "page"]]) {
    const match = new RegExp(`^${prefix}\\.([a-z0-9-]+)(?:\\.r\\d+)?$`).exec(nodeId)
    if (match) return `${field}.${list(system[field]).find((row) => slug(row.id).replace(field === "pages" ? /^page-/ : /^$/, "") === match[1])?.id ?? match[1]}`
  }
  return null
}

function dataContract(doctype, system) {
  const logic = list(doctype.logic)
  return {
    id: slug(doctype.id), object: doctype.name ?? doctype.id, lifetime: text(doctype.lifetime, "persistent: kept until removed through its manage station"),
    fields: list(doctype.fields).map((field) => ({ name: field.name, type: text(field.type, "text"), lifetime: "with the record", default: field.default ?? null,
      units: field.units ?? null, validation: field.required ? ["required"] : [] })),
    relationships: list(doctype.relations).map((row) => {
      const target = list(system.doctypes).find((other) => other.id === row.to)
      const field = list(doctype.fields).find((entry) => new RegExp(`\\b${target?.name ?? row.to}\\b`, "i").test(entry.type ?? ""))?.name ?? slug(row.to)
      return { field, targetObject: target?.name ?? row.to, cardinality: /many-to-many|one-to-many/.test(row.kind ?? "") ? "many" : /optional/.test(row.kind ?? "") ? "optional-one" : "one", onDelete: row.onDelete ?? "keep the record; the link is cleared" }
    }),
    validation: logic.length ? logic : [`${doctype.name ?? doctype.id} is checked by its fields`],
    ...(Number.isInteger(doctype.maxRecords) ? { maxRecords: doctype.maxRecords } : {}),
  }
}

function accessFor(people, doctypeIds, system, label) {
  if (!people.length) return na(`No person is assigned to ${label} yet (a gap of the system blueprint)`)
  const security = doctypeIds.map((id) => {
    const doctype = list(system.doctypes).find((row) => row.id === id)
    return doctype ? `${doctype.name}: ${answerText(doctype.stations?.security) || "not decided"}` : null
  }).filter(Boolean).join("; ") || "no stored data"
  return req(people.map((person) => ({ id: slug(person.id), role: person.name ?? person.id, organizationContext: "the business the system serves",
    objectAuthority: security, entitlements: list(person.permissions).join(", ") || "as the role allows", enforcementOwner: doctypeIds.map((id) => `doctype.${slug(id)}`).join(", ") || label,
    positiveCases: [`${person.name ?? person.id} uses ${label}`], denialCases: [`Someone without ${list(person.permissions).join(", ") || "the role"} cannot use ${label}`] })))
}

function controlsFor(stations, system) {
  const rows = []
  for (const ref of stations) {
    const [doctypeId, dimension] = splitStation(ref)
    if (!["create", "manage"].includes(dimension)) continue
    const doctype = list(system.doctypes).find((row) => row.id === doctypeId)
    if (!doctype) continue
    const station = doctype.stations?.[dimension]
    if (!station || station.notNeeded) continue
    const how = answerText(station)
    rows.push({ id: `${dimension}-${slug(doctype.id)}`, label: `${dimension === "create" ? "Add" : "Manage"} ${doctype.name}`,
      visibility: answerText(doctype.stations?.security) || "everyone who reaches it", enabled: "always", action: `${dimension} ${doctype.name} by ${how}`,
      validation: list(doctype.fields).filter((field) => field.required).map((field) => `${field.name} required`).join(", ") || "the fields' own checks",
      feedback: `${doctype.name} is saved and shown`, resultRefresh: "the list it belongs to", enters: doctype.name })
  }
  return rows
}

function statesFor(stations, system) {
  const rows = []
  for (const ref of stations) {
    const [doctypeId, dimension] = splitStation(ref)
    if (dimension !== "state") continue
    const doctype = list(system.doctypes).find((row) => row.id === doctypeId)
    const how = answerText(doctype?.stations?.state)
    if (!doctype || !how || how === "none") continue
    rows.push({ id: `state-${slug(doctype.id)}`, condition: `${doctype.name} moves through its states`, presentation: how, recovery: `${doctype.name} can be corrected through its manage station` })
  }
  return rows
}

function verification(id, condition, targetId, proof, positive, denial) {
  return req([{ id, observableCondition: condition, targetId, proofMethod: proof, positiveCases: positive, denialCases: denial, independentReviewRequired: false }])
}

// Where an element is built is recorded once it is built: the files are its
// realization record (product blueprint realize), so the plan never guesses
// file paths ahead of the code.
function boundary(stage) { return na(`Built at the ${stage} stage; the files that realise it are recorded on its realization record when it is built`) }

function complete(contract, reasonFor) {
  for (const area of PRODUCT_CONTRACT_AREAS) if (!contract[area]) contract[area] = area === "exceptions" ? req([]) : na(reasonFor(area))
  return contract
}

// How a unit is shown: the representation of its main station (the first it
// lists that has one), with the other standard responses of that station as
// the alternatives it beat.
export function unitSelection(unit, system, method, sourceRef, blockId) {
  // The unit's stations in the order the planner listed them, its main one
  // first; the first with a catalogued representation is how it is shown.
  for (const hit of list(unit.stations).map(splitStation)) {
    const dimension = hit[1]
    const doctype = list(system.doctypes).find((row) => row.id === hit[0])
    const station = doctype?.stations?.[dimension]
    const responses = method.dimensions.find((row) => row.id === dimension)?.responses ?? []
    const chosen = list(station?.answers).map((row) => responses.find((entry) => entry.id === row.response)).find((entry) => entry?.representation)
    if (!doctype || !chosen) continue
    const rejected = responses.filter((entry) => entry.representation && entry.representation !== chosen.representation)
      .map((entry) => ({ id: entry.representation, why: `${entry.id} is a standard ${dimension} response not chosen for ${doctype.name}` }))
    if (!rejected.length) continue
    return { id: `${slug(unit.id)}-${chosen.representation}`, provider: "catalogue/representations.json", revision: "1", publicInterface: [chosen.representation], readiness: "missing",
      hash: sourceRef.hash, sourceRef, rejectedAlternatives: rejected, representation: chosen.representation,
      shows: { object: doctype.name, scope: dimension === "use" && chosen.representation === "metric-summary" ? "summary" : ["create", "manage"].includes(dimension) && chosen.representation !== "list" ? "one-subject" : "collection" },
      dataFlow: [`block:${blockId}`], supportedStates: ["empty", "loading", "ready", "error"] }
  }
  return null
}

const constraintsFor = (unit, owner) => {
  const stated = list(unit.constraints).map((row, index) => ({ id: `${slug(unit.id)}-c${index + 1}`, revision: 1, category: "other",
    description: typeof row === "string" ? row : row.text ?? JSON.stringify(row), ownerId: owner, measure: "as stated", budget: "as stated", verification: "checked when the unit is proved", sourceIds: [], authorityIds: [], status: "accepted" }))
  // An explored unit's decisions bind the build, each with what forced it and
  // what it beat; its measures are budgets the built unit is proved against.
  const explored = unit.exploration ?? {}
  const decided = list(explored.decisions).filter((row) => typeof row.decision === "string" && row.decision.trim()).map((row) => ({ id: `${slug(unit.id)}-d-${slug(row.id)}`, revision: 1, category: "other",
    description: `Decision: ${row.decision}${list(row.because).length ? ` Because: ${list(row.because).join(", ")}.` : ""}${list(row.beat).length ? ` Beat: ${list(row.beat).map((alt) => `${alt.option} (${alt.why})`).join("; ")}.` : ""}`,
    ownerId: owner, measure: "the built unit does this", budget: "as decided", verification: "checked when the unit is proved", sourceIds: [], authorityIds: [], status: "accepted" }))
  const measured = list(explored.measures).filter((row) => typeof row.measure === "string" && row.target).map((row) => ({ id: `${slug(unit.id)}-m-${slug(row.id)}`, revision: 1, category: "performance",
    description: row.measure, ownerId: owner, measure: row.measure, budget: row.target, verification: "measured on the built unit", sourceIds: [], authorityIds: [], status: "accepted" }))
  const rows = [...stated, ...decided, ...measured]
  return rows.length ? req(rows) : null
}

// The compiled nodes and edges of a system, before identity and lifecycle are
// reconciled with the map they go into.
export function compileSystem(system, { map = null, targetId = "app", method = systemMethod(map), source = null } = {}) {
  const origin = (map?.sources ?? []).find((row) => row.kind === "user") ?? source
  const sourceRef = origin ? { sourceId: origin.id, sourceRevision: String(origin.revision ?? "1"), locator: origin.locator, section: null, hash: origin.hash } : null
  const ids = systemNodeIds(system, map)
  const nodeOf = (path) => ids.get(path)
  const people = new Map(list(system.people).map((row) => [row.id, row]))
  const units = list(system.units)
  const decidedPages = list(system.pages).length > 0
  const pages = decidedPages ? systemPages(system, systemCategories(system, systemRelatedness(system, method), method).categories, method) : { pages: [], pageOf: new Map() }
  const pageOfUnit = (unitId) => pages.pageOf.get(unitId)?.[0] ?? null
  const homeOf = new Map()
  for (const page of pages.pages) for (const doctypeId of list(page.home)) if (!homeOf.has(doctypeId)) homeOf.set(doctypeId, page.id)
  const unitName = (id) => id === "open-app" ? "opening the app" : units.find((row) => row.id === id)?.name ?? id
  const nodes = [], edges = []
  const edge = (from, to, kind, sections, rationale) => edges.push({ id: `${SYSTEM_EDGE_PREFIX}${kind}:${from}:${to}`, from, to, kind, interfaceId: null, affectedSections: sections, rationale })

  for (const doctype of list(system.doctypes)) {
    const id = nodeOf(`doctypes.${doctype.id}`), home = homeOf.get(doctype.id)
    const users = units.filter((unit) => list(unit.stations).some((ref) => splitStation(ref)[0] === doctype.id))
    const who = [...new Set(users.flatMap((unit) => list(unit.people)))].map((pid) => people.get(pid)).filter(Boolean)
    const stationsText = DIMENSIONS.filter((dim) => doctype.stations?.[dim]).map((dim) => `${dim}: ${answerText(doctype.stations[dim])}`).join("; ")
    const contract = {
      data: req([dataContract(doctype, system)]),
      businessLogic: list(doctype.logic).length ? req({ owner: id, invariants: list(doctype.logic), calculations: [], transitions: [], corrections: [`${doctype.name} is corrected through its manage station`], sideEffects: [], auditRules: [] }) : na(`${doctype.name} has no business logic in the system blueprint`),
      actorsAccess: accessFor(who, [doctype.id], system, doctype.name),
      states: statesFor([`${doctype.id}.state`], system).length ? req(statesFor([`${doctype.id}.state`], system)) : na(`${doctype.name} has no states (state station: ${answerText(doctype.stations?.state) || "not answered"})`),
      buildRealization: boundary("data: the doctype, its schema and its business logic"),
      verification: verification(`${id}.stored`, `${doctype.name} records are stored with ${list(doctype.fields).map((field) => field.name).join(", ") || "their fields"}${list(doctype.logic).length ? ` and ${list(doctype.logic).join("; ")}` : ""}`, targetId,
        "Create, read, change and remove a record through the data layer", [`A valid ${doctype.name} is saved`], list(doctype.fields).some((field) => field.required) ? [`A ${doctype.name} without ${list(doctype.fields).filter((field) => field.required).map((field) => field.name).join(", ")} is refused`] : [`An invalid ${doctype.name} is refused`]),
    }
    nodes.push({ id, parentId: home ? nodeOf(`pages.${home}`) : null, title: doctype.name ?? doctype.id, purpose: text(doctype.purpose, `The ${doctype.name} data`),
      outcome: text(doctype.purpose, `The ${doctype.name} data`), scope: stationsText ? `Stations: ${stationsText}` : `${doctype.name} data`,
      contract: complete(contract, (area) => `The system blueprint keeps ${area} on the units and pages that use ${doctype.name}, not on the data`), system: `doctypes.${doctype.id}` })
  }

  for (const unit of units) {
    const id = nodeOf(`units.${unit.id}`), page = pageOfUnit(unit.id)
    const doctypeIds = [...new Set(list(unit.stations).map((ref) => splitStation(ref)[0]))]
    const who = list(unit.people).map((pid) => people.get(pid)).filter(Boolean)
    const flow = text(unit.flow, null)
    // An explored unit (method revision 3) is built from its exploration: the
    // loop it walked, the variants that break it, what it writes, how it is
    // misused, the decisions its realities forced and its measures.
    const explored = unit.exploration ?? null
    const loop = list(explored?.loop).filter((row) => text(row.action, null))
    const steps = loop.length ? loop.map((row) => row.action) : flow ? flow.split(/,|;|\bthen\b/).map((row) => row.trim()).filter(Boolean) : []
    const sees = loop.map((row) => text(row.sees, null))
    const controls = controlsFor(list(unit.stations), system), states = statesFor(list(unit.stations), system)
    const entries = list(unit.entries).map((row) => `${unitName(row.from)} (${row.likelihood})`)
    const worked = calculationLogic(unit, system.doctypes, id)
    const exits = unit.exitsNone ? [] : list(unit.exits).map((row) => `${unitName(row.to)} (${row.likelihood}${row.via ? `, ${row.via}` : ""})`)
    const contract = {
      actorsAccess: accessFor(who, doctypeIds, system, unit.name),
      workflow: flow ? req({ trigger: entries.join(", ") || "the person opens it", completion: exits.length ? `exits to ${exits.join(", ")}` : "the unit ends here", prerequisites: doctypeIds.map((dt) => `doctype.${slug(dt)}`),
        steps: steps.map((action, index) => ({ id: `${slug(unit.id)}-s${index + 1}`, action, owner: who[0]?.name ?? "the person using it", result: sees[index] ?? (index === steps.length - 1 ? text(unit.value, "the unit's value") : "the next step"), sideEffects: [] })),
        alternatives: list(explored?.variants).filter((row) => text(row.handling, null)).map((row, index) => ({ condition: `${row.kind ? `${row.kind}: ` : ""}${text(row.case, row.kind ?? "a variant")}`,
          steps: [{ id: `${slug(unit.id)}-v${index + 1}`, action: row.handling, owner: who[0]?.name ?? "the person using it", result: row.handling, sideEffects: [] }], result: row.handling })),
        transitions: [],
        sideEffects: list(explored?.consequences).map((row) => `${text(row.writes, "It writes")}${list(row.readBy).length ? `; read by ${list(row.readBy).map(unitName).join(", ")}` : ""}${row.ifWrong ? `; if wrong: ${row.ifWrong}` : ""}`),
        auditRules: list(explored?.misuse).map((row) => `${text(row.how, "Misuse")}${row.by ? ` (by ${row.by})` : ""}${row.caughtBy ? `: caught by ${row.caughtBy}` : ": caught by nothing yet"}${row.seenBy?.length ? `, seen by ${row.seenBy.join(", ")}` : ""}`) }) : na(`${unit.name} has no flow description yet (a gap of the system blueprint)`),
      // Only where it works something out: a unit that does not keeps the contract it was built to.
      ...(worked ? { businessLogic: req(worked) } : {}),
      data: doctypeIds.length ? req(doctypeIds.map((dt) => list(system.doctypes).find((row) => row.id === dt)).filter(Boolean).map((dt) => dataContract(dt, system))) : na(`${unit.name} owns no data station`),
      controls: controls.length ? req(controls) : na(`${unit.name} creates and manages nothing; it shows or uses data`),
      layout: unit.ui?.layout ? req({ owner: id, anatomy: unit.ui.layout, contentPriority: text(unit.value, unit.name), density: "as the facts need it", overflow: "scroll within the unit",
        responsiveRules: list(unit.facts).filter((fact) => /ipad|phone|mobile|tablet|desktop|screen/i.test(fact))
          .concat(list(explored?.realities).filter((row) => row.device || row.posture).map((row) => `${people.get(row.person)?.name ?? row.person ?? "A person"}: ${[row.device, row.posture].filter(Boolean).join(", ")}`))
          .concat(["mobile by default"]),
        ...(list(unit.ui.generators).length ? { template: unit.ui.generators.join("-") } : {}) }) : na(`${unit.name} has no UI decided yet (a gap of the system blueprint)`),
      states: states.length ? req(states) : na(`${unit.name} manages no state`),
      nonfunctional: constraintsFor(unit, id) ?? na(`${unit.name} states no constraints`),
      components: (() => { const pick = sourceRef && unitSelection(unit, system, method, sourceRef, `block.${slug(unit.id)}`); return pick ? req([pick]) : na(`${unit.name} shows no doctype through a station with a catalogued representation`) })(),
      buildRealization: boundary(`unit: ${list(unit.ui?.generators).length ? `built with the ${unit.ui.generators.join(", ")} generator${unit.ui.generators.length > 1 ? "s" : ""}` : "built on its page"}`),
      verification: verification(`${id}.value`, text(unit.value, `${unit.name} adds its value`), targetId,
        `${who.map((row) => row.name).join(" or ") || "A person"} uses it${list(unit.facts).length ? ` (${list(unit.facts).join(", ")})` : ""}: ${flow ?? "its flow"}`,
        [text(unit.value, unit.name), ...list(explored?.measures).filter((row) => row.target).map((row) => `${row.measure}: ${row.target}`)],
        [`${unit.name} does not change data it does not own`, ...list(explored?.misuse).filter((row) => row.caughtBy).map((row) => `${row.how}: caught by ${row.caughtBy}`)]),
    }
    nodes.push({ id, parentId: page ? nodeOf(`pages.${page}`) : null, title: unit.name ?? unit.id, purpose: text(unit.value, unit.name), outcome: text(unit.value, unit.name),
      scope: `Stations: ${list(unit.stations).join(", ") || "none"}. Facts: ${list(unit.facts).join(", ") || "none"}${explored?.why?.trigger ? `. Why: ${explored.why.trigger}; today without it: ${explored.why.today ?? "not said"}; success: ${explored.why.success ?? "not said"}` : ""}`,
      contract: complete(contract, (area) => `The system blueprint holds no ${area} for this functional unit`), system: `units.${unit.id}` })
    for (const dt of doctypeIds) if (nodeOf(`doctypes.${dt}`)) edge(id, nodeOf(`doctypes.${dt}`), "prerequisite", ["data"], `${unit.name} captures or shows ${list(system.doctypes).find((row) => row.id === dt)?.name ?? dt}`)
  }

  for (const page of pages.pages) {
    const id = nodeOf(`pages.${page.id}`)
    if (!id) continue
    const pageUnits = list(page.units).map((uid) => units.find((row) => row.id === uid)).filter(Boolean)
      .sort((a, b) => Math.max(0, ...list(b.entries).map((row) => LIKELY[row.likelihood] ?? 2)) - Math.max(0, ...list(a.entries).map((row) => LIKELY[row.likelihood] ?? 2)))
    const home = list(page.home).map((dt) => list(system.doctypes).find((row) => row.id === dt)).filter(Boolean)
    const controls = controlsFor(pageUnits.flatMap((unit) => list(unit.stations)).filter((ref) => list(page.home).includes(splitStation(ref)[0])), system)
    // A doctype shown here whose home is another page: shares its data, and
    // exits to that home (the single source of truth rule).
    const shown = [...new Set(pageUnits.flatMap((unit) => list(unit.stations)).map((ref) => splitStation(ref)[0]))].filter((dt) => homeOf.has(dt) && homeOf.get(dt) !== page.id)
    const homePages = [...new Set(shown.map((dt) => homeOf.get(dt)))]
    const pageName = (pid) => pages.pages.find((row) => row.id === pid)?.name ?? pid
    const unitExits = [...new Set(pageUnits.flatMap((unit) => unit.exitsNone ? [] : list(unit.exits)).map((row) => pageOfUnit(row.to)).filter((pid) => pid && pid !== page.id))]
    const exits = [...new Set([...homePages, ...unitExits])].map((pid) => `${pageName(pid)}${homePages.includes(pid) ? ` (home of ${shown.filter((dt) => homeOf.get(dt) === pid).map((dt) => list(system.doctypes).find((row) => row.id === dt)?.name ?? dt).join(", ")})` : ""}`)
    const priorities = ["critical", "primary", "secondary", "reference"]
    const blocks = pageUnits.map((unit, index) => ({ id: `block.${slug(unit.id)}`, ownerId: nodeOf(`units.${unit.id}`), purpose: text(unit.value, unit.name),
      priority: index === 0 ? (controls.length || exits.length ? "critical" : "primary") : priorities[Math.min(index, 2)],
      ...(index === 0 && (controls.length || exits.length) ? { leadsTo: controls[0]?.id ?? exits[0] } : {}) }))
    const entryRoutes = [...new Set(pageUnits.flatMap((unit) => list(unit.entries)).map((row) => row.from === "open-app" ? "the app menu" : pageOfUnit(row.from) && pageOfUnit(row.from) !== page.id ? pageName(pageOfUnit(row.from)) : null).filter(Boolean))]
    const contract = {
      data: home.length ? req(home.map((dt) => dataContract(dt, system))) : na(`A utility page: it is the home of no doctype and shows ${pageUnits.map((unit) => unit.name).join(", ")}`),
      controls: controls.length ? req(controls) : na(home.length ? `${home.map((dt) => dt.name).join(", ")} ${home.length > 1 ? "are" : "is"} entered by business logic or a feed, not a control` : "A utility page enters nothing"),
      pageNavigation: req({ location: `/${slug(page.name)}`, purpose: text(page.purpose, page.name), entryRoutes: entryRoutes.length ? entryRoutes : ["the app menu"], orderedBlocks: blocks, auxiliaryFlows: [], exits }),
      layout: req({ owner: id, anatomy: text(page.layout, pageUnits.map((unit) => unit.ui?.layout).filter(Boolean).join("; ") || "decided at page design"),
        contentPriority: pageUnits.map((unit) => unit.name).join(", then "), density: "as the units' facts need", overflow: "scroll", responsiveRules: ["mobile by default"] }),
      buildRealization: boundary("page assembly: the units placed on the page in their order"),
      verification: verification(`${id}.assembled`, `${page.name} opens with ${pageUnits.map((unit) => unit.name).join(", ")}${home.length ? ` and is the one home of ${home.map((dt) => dt.name).join(", ")}` : ""}`, targetId,
        "Open the page, use each unit, follow each exit", [`${page.name} shows ${pageUnits.map((unit) => unit.name).join(", ")}`], home.length ? [`${home.map((dt) => dt.name).join(", ")} cannot be edited on any other page`] : [`${page.name} edits nothing`]),
    }
    nodes.push({ id, parentId: null, title: page.name, purpose: text(page.purpose, page.name), outcome: text(page.purpose, page.name), scope: text(page.scope, page.name),
      contract: complete(contract, (area) => `The system blueprint keeps ${area} on the functional units of this page`), system: `pages.${page.id}` })
    for (const unit of pageUnits) edge(id, nodeOf(`units.${unit.id}`), "prerequisite", ["pageNavigation", "layout"], `${page.name} places ${unit.name}`)
    for (const pid of homePages) if (nodeOf(`pages.${pid}`)) edge(id, nodeOf(`pages.${pid}`), "shares-data", ["data", "pageNavigation"], `${page.name} shows ${shown.filter((dt) => homeOf.get(dt) === pid).map((dt) => list(system.doctypes).find((row) => row.id === dt)?.name ?? dt).join(", ")} read-only; its home is ${pageName(pid)}`)
  }
  const website = compileWebsite(system.website, { system, nodeOf, targetId })
  nodes.push(...website.nodes); edges.push(...website.edges)
  return { nodes, edges, ids }
}

const stripSystem = ({ system, ...node }) => node
const comparable = (node) => JSON.stringify({ parentId: node.parentId, title: node.title, purpose: node.purpose, outcome: node.outcome, scope: node.scope, contract: node.contract })

function patchFor(before, after) {
  const patch = {}
  for (const key of ["parentId", "title", "purpose", "outcome", "scope"]) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) patch[key] = after[key]
  const contract = {}
  for (const area of PRODUCT_CONTRACT_AREAS) if (JSON.stringify(before.contract[area]) !== JSON.stringify(after.contract[area])) {
    const old = before.contract[area], next = after.contract[area]
    // Same applicability: keys the new area no longer has are removed (null).
    contract[area] = old.applicability === next.applicability ? { ...Object.fromEntries(Object.keys(old).filter((key) => !(key in next)).map((key) => [key, null])), ...next } : next
  }
  if (Object.keys(contract).length) patch.contract = contract
  return patch
}

// The operations that bring the map's compiled nodes in line with its system,
// and what each removal and change leaves behind: the operations are what the
// change record carries, so the history shows each element added, changed or
// retired with the fill that did it.
export function systemOperations(base, system, { sourceId, authorityId, reason, targetId = "app", source = null, moves = {} } = {}) {
  const compiled = compileSystem(system, { map: base, targetId, source })
  const existing = new Map((base.nodes ?? []).filter((node) => node.lifecycle === "active" && isBlueprintNode(node.id)).map((node) => [node.id, node]))
  const operations = [], consequences = []
  const wanted = new Set(compiled.nodes.map((node) => node.id))
  // Pages first so a unit or doctype can be moved under them, then data, then units.
  const order = (node) => /^(web\.)?page\./.test(node.id) ? 0 : node.id.startsWith("doctype.") ? 1 : 2
  for (const node of [...compiled.nodes].sort((a, b) => order(a) - order(b))) {
    const authorityIds = [authorityId]
    const old = existing.get(node.id)
    if (!old) {
      operations.push({ kind: "add", node: { ...stripSystem(node), parentId: node.parentId && (wanted.has(node.parentId) || existing.has(node.parentId)) ? node.parentId : null, lifecycle: "active", contractRevision: 1, sourceIds: [sourceId], authorityIds, status: "accepted",
        inheritedConstraintIds: [], openDecisionIds: [], retirement: null } })
      consequences.push({ kind: "added", nodeId: node.id, path: node.system, title: node.title })
    } else if (comparable(old) !== comparable(node)) {
      const patch = patchFor(old, node)
      const authorities = [...new Set([...old.authorityIds, authorityId])]
      if (authorities.length !== old.authorityIds.length) patch.authorityIds = authorities
      const sources = [...new Set([...old.sourceIds, sourceId])]
      if (sources.length !== old.sourceIds.length) patch.sourceIds = sources
      operations.push({ kind: "amend", nodeId: node.id, patch })
      consequences.push({ kind: "changed", nodeId: node.id, path: node.system, title: node.title, areas: Object.keys(patch.contract ?? {}), moved: "parentId" in patch })
    }
  }
  for (const [id, node] of existing) if (!wanted.has(id)) {
    // An element whose meaning moved names where it went, so its code and the
    // user's sentences go with it instead of being dropped.
    const path = systemPathOfNode(base, id), moved = list(moves[path])
    operations.push({ kind: "retire", nodeId: id, reason: moved.length ? `Now ${moved.join(", ")}: ${text(reason, "moved in the blueprint")}` : text(reason, "Removed from the system blueprint"), authorityId, successorIds: [...new Set(moved.map((to) => compiled.ids.get(to)).filter(Boolean))] })
    consequences.push({ kind: "retired", nodeId: id, path, title: node.title, ...(moved.length ? { moved } : {}) })
  }
  return { operations, edges: compiled.edges, consequences, ids: compiled.ids }
}

// What removing elements from the system takes with it, inside the system
// itself: a removed doctype's stations leave every unit that owned them; a
// removed unit leaves its page, and the exits and entries that pointed at it;
// a removed page releases its units to the 'not yet on a page' branch; a
// removed person leaves the units they used. Each is listed, so the change
// shows everything that followed.
export function cascadeRemovals(system, removed) {
  const next = structuredClone(system), followed = []
  const gone = { doctypes: new Set(removed.doctypes ?? []), units: new Set(removed.units ?? []), pages: new Set(removed.pages ?? []), people: new Set(removed.people ?? []) }
  for (const unit of list(next.units)) {
    const kept = list(unit.stations).filter((ref) => !gone.doctypes.has(splitStation(ref)[0]))
    if (kept.length !== list(unit.stations).length) { followed.push({ path: `units.${unit.id}.stations`, because: `owned stations of removed doctype(s) ${[...gone.doctypes].join(", ")}`, removed: list(unit.stations).filter((ref) => !kept.includes(ref)) }); unit.stations = kept }
    const exits = list(unit.exits).filter((row) => !gone.units.has(row.to))
    if (exits.length !== list(unit.exits).length) { followed.push({ path: `units.${unit.id}.exits`, because: "exited to a removed unit", removed: list(unit.exits).filter((row) => gone.units.has(row.to)).map((row) => row.to) }); unit.exits = exits }
    const entries = list(unit.entries).filter((row) => !gone.units.has(row.from))
    if (entries.length !== list(unit.entries).length) { followed.push({ path: `units.${unit.id}.entries`, because: "was entered from a removed unit", removed: list(unit.entries).filter((row) => gone.units.has(row.from)).map((row) => row.from) }); unit.entries = entries }
    const people = list(unit.people).filter((pid) => !gone.people.has(pid))
    if (people.length !== list(unit.people).length) { followed.push({ path: `units.${unit.id}.people`, because: "used by a removed person", removed: list(unit.people).filter((pid) => gone.people.has(pid)) }); unit.people = people }
  }
  for (const doctype of list(next.doctypes)) {
    const relations = list(doctype.relations).filter((row) => !gone.doctypes.has(row.to))
    if (relations.length !== list(doctype.relations).length) { followed.push({ path: `doctypes.${doctype.id}.relations`, because: "related to a removed doctype", removed: list(doctype.relations).filter((row) => gone.doctypes.has(row.to)).map((row) => row.to) }); doctype.relations = relations }
  }
  for (const page of list(next.pages)) {
    const units = list(page.units).filter((uid) => !gone.units.has(uid))
    if (units.length !== list(page.units).length) { followed.push({ path: `pages.${page.id}.units`, because: "held a removed unit", removed: list(page.units).filter((uid) => gone.units.has(uid)) }); page.units = units }
    const home = list(page.home).filter((dt) => !gone.doctypes.has(dt))
    if (home.length !== list(page.home).length) { followed.push({ path: `pages.${page.id}.home`, because: "was the home of a removed doctype", removed: list(page.home).filter((dt) => gone.doctypes.has(dt)) }); page.home = home }
  }
  for (const category of list(next.categories)) {
    const units = list(category.units).filter((uid) => !gone.units.has(uid))
    if (units.length !== list(category.units).length) { followed.push({ path: `categories.${category.id}.units`, because: "held a removed unit", removed: list(category.units).filter((uid) => gone.units.has(uid)) }); category.units = units }
  }
  if (gone.pages.size) for (const page of list(system.pages).filter((row) => gone.pages.has(row.id))) if (list(page.units).length) followed.push({ path: `pages.${page.id}`, because: "its units are no longer on a page until a page takes them", removed: [], released: list(page.units) })
  if (next.website) {
    const cascade = cascadeWebsite(next.website, removed.website ?? {})
    next.website = cascade.website; followed.push(...cascade.followed)
    for (const reader of list(next.website.readers)) if (gone.people.has(reader.person)) { followed.push({ path: `website.readers.${reader.id}.person`, because: "was a removed person", removed: [reader.person] }); delete reader.person }
  }
  next.relatedness = list(next.relatedness).filter((row) => !gone.units.has(row.a) && !gone.units.has(row.b))
  for (const field of ["assumptions", "questions"]) if (next[field]) next[field] = next[field].filter((row) => ![...gone.doctypes].some((id) => row.about.startsWith(`doctypes.${id}.`) || row.about === `doctypes.${id}`) && ![...gone.units].some((id) => row.about.startsWith(`units.${id}.`)) && ![...gone.pages].some((id) => row.about === `pages.${id}`))
  return { system: next, followed }
}

const STAGE_OF = (nodeId) => webNodeKind(nodeId) ? WEB_STAGE[webNodeKind(nodeId)] : nodeId.startsWith("doctype.") ? "data" : nodeId.startsWith("unit.") ? "unit" : "page assembly"

// Each compiled element with the code that realises it, read off the
// realization records: built at its current contract revision, stale (built
// at an older one, so the change it went through is owed to its code),
// unbuilt, or retired with files still to remove.
export function systemRealization(map, realization = null) {
  const records = realization?.records ?? []
  // The files of an element that moved belong to its successors, as existing
  // code to check against their plan, not as code to remove.
  const filesOf = (nodeId) => records.filter((row) => row.nodeId === nodeId && row.implementationOwners.length).sort((a, b) => b.contractRevision - a.contractRevision)[0]?.implementationOwners ?? []
  const inherited = new Map()
  for (const node of map?.nodes ?? []) if (node.lifecycle === "retired") for (const to of node.retirement?.successorIds ?? []) if (filesOf(node.id).length) inherited.set(to, [...(inherited.get(to) ?? []), { title: node.title, files: filesOf(node.id) }])
  return (map?.nodes ?? []).filter((node) => isBlueprintNode(node.id)).map((node) => {
    const mine = records.filter((row) => row.nodeId === node.id)
    const current = mine.find((row) => row.contractRevision === node.contractRevision && row.status !== "superseded" && row.implementationOwners.length)
    const older = mine.filter((row) => row.implementationOwners.length).sort((a, b) => b.contractRevision - a.contractRevision)[0]
    const moved = !mine.length && node.lifecycle === "active" ? inherited.get(node.id) ?? [] : []
    const files = moved.length ? [...new Set(moved.flatMap((row) => row.files))] : (current ?? older)?.implementationOwners ?? []
    const path = systemPathOfNode(map, node.id)
    // Code recorded as partial (existing code a replan or change found that
    // still owes the difference it names) is not built: it is rework.
    const state = node.lifecycle === "retired" ? (files.length && !node.retirement?.successorIds?.length ? "remove" : "removed") : moved.length ? "partial" : current ? (current.status === "partial" ? "partial" : "built") : older ? "stale" : "unbuilt"
    return { nodeId: node.id, path, title: node.title, stage: STAGE_OF(node.id), lifecycle: node.lifecycle, contractRevision: node.contractRevision,
      realizedRevision: (current ?? older)?.contractRevision ?? null, status: (current ?? older)?.status ?? null, files, state,
      remaining: moved.length ? [`existing code of ${moved.map((row) => row.title).join(", ")}, to check against this plan`] : current?.status === "partial" ? current.remainingDifference ?? [] : [],
      pageId: /^(web\.)?page\./.test(node.parentId ?? "") ? systemPathOfNode(map, node.parentId)?.split(".").at(-1) ?? null : null, retiredBecause: node.retirement?.reason ?? null }
  })
}

