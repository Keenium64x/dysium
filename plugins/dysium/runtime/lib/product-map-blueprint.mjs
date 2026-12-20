import { governing, readPrinciples } from "./principles.mjs"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { applyConceptualChange, blueprintMethod, currentBlueprintMethodRef, hashProductValue, pinnedBlueprintMethod, productBlueprintInstances, productObjectRef, productSemanticPayload, validateProductMap, validateProductRecord, PRODUCT_CONTRACT_AREAS } from "./product-map.mjs"
import { inspectProductEntry } from "./product-map-entry.mjs"
import { readProductMap, readPublishedProductReviews } from "./product-map-store.mjs"
import { readProductSource } from "./product-map-context.mjs"
import { acceptanceOf, cascadeRemovals, compileSystem, isBlueprintNode, systemNodeIds, systemOperations, systemPathOfNode, systemRealization, SYSTEM_EDGE_PREFIX } from "./system-compile.mjs"
import { isSystemMap, systemPathExists, systemCategories, systemMethod, systemPages, systemQuestions, systemRelatedness, systemReport, validateSystem } from "./system-blueprint.mjs"
import { mergeWebsite, websiteAssumptions, websiteCitations, WEBSITE_LISTS } from "./website-blueprint.mjs"
import { websiteCarriers } from "./website-compile.mjs"

// The product map is the blueprint of the product (product-map.mjs, region
// BLUEPRINT METHOD). This module reads the blueprint out of a map: for the
// product and each actor, stored record, page, block, component and control it
// holds, every decision of the pinned method is decided (a contract slot or an
// accepted answer holds it), proposed (answered, not accepted), assumed (the
// method's principled default stands, owed to review), open (no answer and no
// default: it must be decided before building) or not applicable. It also
// mirrors what the repositories have built against the map's realization
// records, and diffs two maps decision by decision so a change shows what it
// moves.
//
// the owner, 2026-12-16: "the tree should be the product itself, the blueprint
// from which it is made", and "every assumption mapped out and given an
// assigned answer".

export const SCOPES = ["product", "actor", "object", "page", "block", "component", "control"]
const SCOPE_LABELS = { product: "the product", actor: "actor", object: "stored record", page: "page", block: "block", component: "component", control: "control" }

const slot = (node, name) => node?.contract?.[name] ?? null
const applicability = (node, name) => slot(node, name)?.applicability ?? null
const listOf = (node, name) => applicability(node, name) === "required" && Array.isArray(slot(node, name)?.value) ? slot(node, name).value : []
const at = (value, path) => path ? path.split(".").reduce((current, key) => current?.[key], value) : value
const filled = (value) => value !== undefined && value !== null
  && !(typeof value === "string" && !value.trim())
  && !(Array.isArray(value) && !value.length)
  && !(typeof value === "object" && !Array.isArray(value) && !Object.keys(value).length)
const summarise = (value) => {
  if (typeof value === "string") return value.length > 240 ? `${value.slice(0, 237)}...` : value
  if (Array.isArray(value)) return summarise(value.map((entry) => typeof entry === "string" ? entry : entry?.description ?? entry?.id ?? entry?.name ?? JSON.stringify(entry)).join("; "))
  if (value && typeof value === "object") return summarise(Object.entries(value).map(([key, entry]) => `${key}: ${typeof entry === "string" ? entry : JSON.stringify(entry)}`).join("; "))
  return String(value)
}

const answerFor = (map, decisionId, instanceId) => (map?.decisions ?? []).find((row) => row.blueprint?.decisionId === decisionId
  && (row.blueprint.instanceId ?? null) === instanceId && !["rejected", "superseded"].includes(row.status))

// Facts that rule decisions in. Unknown stays null: the decision applies until
// the map says otherwise, because a blueprint errs towards asking.
export function blueprintFacts(map) {
  const nodes = map?.nodes ?? []
  const text = JSON.stringify(map ?? {}).toLowerCase()
  return {
    money: /\b(money|payments?|invoices?|prices?|pricing|budgets?|ledgers?|costs?|fees?|billing)\b/.test(text) ? true : null,
    publicSurface: nodes.some((node) => /\b(public|website|marketing|landing)\b/i.test(node.title ?? "")) ? true : null,
    existingProduct: nodes.some((node) => /\b(reference|existing|legacy|migrat\w*|adopt\w*)\b/i.test(`${node.title ?? ""} ${node.purpose ?? ""}`)) ? true : null,
  }
}

// One decision for one instance.
export function decisionState(decision, instance, { map, instances, facts }) {
  const record = answerFor(map, decision.id, instance?.id ?? null)
  if (record) {
    if (record.status !== "accepted") return { state: "proposed", answer: record.resultingMeaning ?? null, source: `decision ${record.id} (${record.status})`, recordId: record.id }
    return record.blueprint.basis === "not-applicable"
      ? { state: "not-applicable", answer: record.resultingMeaning, source: `decision ${record.id}`, recordId: record.id }
      : { state: "decided", answer: record.resultingMeaning ?? null, source: `decision ${record.id}${record.blueprint.basis === "default-confirmed" ? ", the default confirmed" : ""}`, recordId: record.id }
  }
  const where = decision.recordedIn ?? {}
  if (where.map && filled(map?.[where.map])) return { state: "decided", answer: summarise(map[where.map]), source: `map ${where.map}` }
  if (where.derived) {
    const list = instances[{ actors: "actor", objects: "object", pages: "page" }[where.derived]] ?? []
    if (list.length) return { state: "decided", answer: list.map((entry) => entry.title).join("; "), source: `the map's ${where.derived}` }
  }
  if (where.slot) {
    const nodes = (map?.nodes ?? []).filter((node) => applicability(node, where.slot) === "required" && filled(slot(node, where.slot)?.value))
    if (nodes.length) return { state: "decided", answer: `recorded on ${nodes.map((node) => node.title ?? node.id).join("; ")}`, source: `contract ${where.slot}` }
  }
  if (where.page && instance?.node) {
    const [area, ...rest] = where.page.split(".")
    if (applicability(instance.node, area) === "not-applicable") return { state: "not-applicable", answer: slot(instance.node, area)?.reason ?? "marked not applicable", source: `contract ${area}` }
    const value = at(slot(instance.node, area)?.value, rest.join("."))
    if (filled(value)) return { state: "decided", answer: summarise(value), source: `contract ${where.page}` }
  }
  if (where.entry && instance?.entry && filled(instance.entry[where.entry])) {
    return { state: "decided", answer: summarise(instance.entry[where.entry]), source: `${SCOPE_LABELS[decision.scope]} ${where.entry}` }
  }
  if (decision.appliesWhen && facts?.[decision.appliesWhen] === false) return { state: "not-applicable", answer: `the product has no ${decision.appliesWhen}`, source: "facts" }
  return decision.default
    ? { state: "assumed", answer: decision.default, source: "Dysium default" }
    : { state: "open", answer: null, source: null }
}

const emptyCounts = () => ({ decided: 0, proposed: 0, assumed: 0, open: 0, "not-applicable": 0, waiting: 0 })

// What the product's active repositories have built, so the blueprint can be
// a mirror of the product and not only of what was asked for. A Vue file is a
// built unit by where it sits: an app shell (*App.vue), a page (pages/, views/,
// surfaces/), a block (blocks/) or a component (components/, ui/). A unit is
// in the blueprint when the map names its file or its name anywhere.
const UNIT_FOLDERS = [["page", /\/(pages|views|surfaces)\//], ["block", /\/blocks\//], ["component", /\/(components|ui)\//]]
const LIBRARY = /\/components\/(ui|desyium)\//
const SKIPPED = new Set(["node_modules", "dist", "build", ".git", ".desyium", "test", "tests", "__tests__", "coverage"])
export function builtUnits(repositoryRoot, { limit = 2000 } = {}) {
  const units = []
  const walk = (dir, depth) => {
    if (depth > 8 || units.length >= limit) return
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (entry.isDirectory()) { if (!SKIPPED.has(entry.name) && !entry.name.startsWith(".")) walk(join(dir, entry.name), depth + 1); continue }
      if (!entry.name.endsWith(".vue")) continue
      const path = join(dir, entry.name), relativePath = path.slice(repositoryRoot.length + 1)
      // The shared control library is one global-UI decision, not a part of
      // this product's blueprint each.
      if (LIBRARY.test(`/${relativePath}`)) continue
      const name = entry.name.replace(/\.vue$/, "")
      const kind = /App$/.test(name) && name !== "App" ? "app" : UNIT_FOLDERS.find(([, pattern]) => pattern.test(`/${relativePath}`))?.[0] ?? null
      if (kind) units.push({ kind, name, path: relativePath })
    }
  }
  walk(repositoryRoot, 0)
  return units
}
// A built unit is placed when a realization record names its file as an
// implementation owner, or when the map names it. Realization is the plan's
// own record of which files realise which node; the name is the fallback for
// work realised before the records were kept.
export function blueprintMirror(map, repositoryRoots = [], { realization = null } = {}) {
  const text = JSON.stringify(map ?? {})
  const owners = new Set((realization?.records ?? []).flatMap((record) => record.implementationOwners ?? []).map((owner) => String(owner).replace(/\\/g, "/")))
  const units = repositoryRoots.flatMap((root) => builtUnits(root).map((unit) => ({ ...unit, repository: root })))
  return units.map((unit) => {
    const absolute = `${unit.repository.replace(/\\/g, "/")}/${unit.path}`
    const realized = [...owners].some((owner) => owner === unit.path || owner === absolute || owner.endsWith(`/${unit.path}`))
    return { ...unit, realized, mapped: realized || text.includes(unit.path) || new RegExp(`\\b${unit.name}\\b`).test(text) }
  })
}

// The whole blueprint: stages in building order, each with its decisions per
// instance. A per-instance decision with no instances yet (no pages mapped)
// waits on the decision that derives them; it is listed, not counted as met.
export function blueprintFor(map, method = pinnedBlueprintMethod(map), { built = null } = {}) {
  if (method.kind === "system-builder") return systemBlueprintFor(map, method)
  const instances = productBlueprintInstances(map)
  const facts = blueprintFacts(map)
  const totals = emptyCounts()
  const open = [], assumed = []
  const stages = method.stages.slice().sort((a, b) => a.order - b.order).map((stage) => {
    const counts = emptyCounts()
    const decisions = method.decisions.filter((decision) => decision.stage === stage.id)
    const groups = []
    for (const scope of SCOPES) {
      const scoped = decisions.filter((decision) => decision.scope === scope)
      if (!scoped.length) continue
      if (!instances[scope].length) {
        counts.waiting += scoped.length; totals.waiting += scoped.length
        groups.push({ scope, instance: null, waitingOn: scope, decisions: scoped.map((decision) => ({ id: decision.id, question: decision.question, state: "waiting", answer: null, default: decision.default ?? null, principle: decision.principle })) })
        continue
      }
      for (const instance of instances[scope]) {
        const rows = scoped.map((decision) => {
          const result = decisionState(decision, instance, { map, instances, facts })
          counts[result.state] += 1; totals[result.state] += 1
          const row = { id: decision.id, question: decision.question, ...result, default: decision.default ?? null, principle: decision.principle }
          const where = { stage: stage.id, decision: decision.id, scope, instance: instance.id, instanceTitle: instance.title, nodeId: instance.nodeId ?? null, question: decision.question }
          if (result.state === "open") open.push(where)
          if (result.state === "assumed") assumed.push({ ...where, answer: result.answer })
          return row
        })
        groups.push({ scope, instance: { id: instance.id, title: instance.title, nodeId: instance.nodeId ?? null }, decisions: rows })
      }
    }
    return { id: stage.id, order: stage.order, title: stage.title, purpose: stage.purpose, counts, groups }
  })
  // Built and not in the blueprint: each is a hole in the mirror, open until
  // the map places it on a page (or records that it is retired).
  if (built) {
    const unmapped = built.filter((unit) => !unit.mapped)
    const counts = emptyCounts()
    counts.decided = built.length - unmapped.length; totals.decided += counts.decided
    counts.open = unmapped.length; totals.open += unmapped.length
    for (const unit of unmapped) open.push({ stage: "built", decision: "built.place", scope: unit.kind, instance: unit.path, instanceTitle: unit.path, nodeId: null, question: `Where does the built ${unit.kind} ${unit.name} sit in the blueprint?` })
    const kinds = ["app", "page", "block", "component"]
    stages.push({ id: "built", order: stages.length + 1, title: "Built but not in the blueprint", purpose: "What the repository already has that the map does not place. The blueprint mirrors the product: each one is placed on its page, or recorded as retired.", counts,
      groups: kinds.filter((kind) => built.some((unit) => unit.kind === kind)).map((kind) => ({ scope: kind, instance: { id: `built-${kind}`, title: `${kind}s (${built.filter((unit) => unit.kind === kind && !unit.mapped).length} of ${built.filter((unit) => unit.kind === kind).length} unplaced)`, nodeId: null },
        decisions: built.filter((unit) => unit.kind === kind).map((unit) => ({ id: `built.${unit.path}`, question: unit.path, state: unit.mapped ? "decided" : "open", answer: unit.mapped ? "named in the map" : null, default: null, principle: "The blueprint mirrors the product." })) })) })
  }
  const counted = totals.decided + totals.proposed + totals.assumed + totals.open + totals["not-applicable"]
  return {
    method: { ...(method.ref ?? { id: method.id, revision: method.revision }), stages: method.stages.length, decisions: method.decisions.length, pinned: Boolean(map?.blueprint) },
    instances: Object.fromEntries(SCOPES.map((scope) => [scope, instances[scope].length])),
    facts, totals, counted, open, assumed, stages,
    complete: totals.open === 0 && totals.waiting === 0 && totals.proposed === 0,
  }
}

// A map planned under the system builder method (revision 2) reads its
// blueprint from the system section (lib/system-blueprint.mjs). The report
// keeps the shape every reader of the blueprint knows: the method's steps are
// the stages, each gap an open decision, each assumption an assumed one.
function systemBlueprintFor(map, method) {
  const system = systemReport(map, method)
  const totals = emptyCounts(), open = [], assumed = []
  const stages = system.steps.map((step) => {
    const counts = emptyCounts()
    const gaps = system.gaps.filter((row) => row.step === step.id && row.resolve !== "asked")
    const asked = system.gaps.filter((row) => row.step === step.id && row.resolve === "asked")
    const assumptions = system.assumptions.filter((row) => assumptionStep(row.about) === step.id)
    counts.decided = Math.max(0, step.done - assumptions.length); counts.open = gaps.length; counts.waiting = asked.length; counts.assumed = assumptions.length
    // Derived categories or pages are Dysium's proposal until a fill accepts them.
    if (step.state === "proposed") { counts.proposed = 1; open.push({ stage: step.id, decision: `${step.id}.accept`, scope: "product", instance: step.id, instanceTitle: step.title, nodeId: null, question: `Accept or change the derived ${step.id} (product blueprint pages; fill with organise: true)`, resolve: "decide" }) }
    for (const key of Object.keys(counts)) totals[key] += counts[key]
    const instance = { id: step.id, title: step.title, nodeId: null }
    for (const gap of gaps) open.push({ stage: step.id, decision: gap.about, scope: "product", instance: step.id, instanceTitle: step.title, nodeId: null, question: gap.text, resolve: gap.resolve, suggestion: gap.suggestion ?? null })
    for (const row of assumptions) assumed.push({ stage: step.id, decision: row.about, scope: "product", instance: step.id, instanceTitle: step.title, nodeId: null, question: row.about, answer: row.answer })
    return { id: step.id, order: step.order, title: step.title, purpose: step.does, counts, state: step.state,
      groups: [{ scope: "product", instance, decisions: [
        ...gaps.map((gap) => ({ id: gap.about, question: gap.text, state: "open", answer: gap.suggestion ?? null, default: gap.suggestion ?? null, principle: step.does, resolve: gap.resolve })),
        ...asked.map((gap) => ({ id: gap.about, question: gap.text, state: "waiting", answer: null, default: null, principle: "Asked of the user; waiting for the answer." })),
        ...assumptions.map((row) => ({ id: row.about, question: row.about, state: "assumed", answer: row.answer, default: row.answer, principle: row.because })),
      ] }] }
  })
  return { method: { ...method.ref, kind: method.kind, stages: method.steps.length, decisions: system.stations.length, pinned: Boolean(map?.blueprint) },
    instances: { doctype: system.doctypes.length, unit: system.units.length, page: system.pages.pages.length + (system.website?.pages.length ?? 0), person: system.people.length, ...(system.website ? { reader: system.website.readers.length, claim: system.website.claims.length, block: system.website.blocks.length } : {}) },
    facts: {}, totals, counted: totals.decided + totals.assumed + totals.open, open, assumed, stages, system,
    complete: totals.open === 0 && totals.waiting === 0 }
}
const WEBSITE_STEP = { message: "message", readers: "readers", claims: "claims", story: "story", pages: "site-pages", blocks: "blocks", joins: "joins", threads: "motion" }
const assumptionStep = (about) => {
  const head = String(about).split(".")[0]
  if (head === "website") return WEBSITE_STEP[String(about).split(".")[1]] ?? "gaps"
  return { globals: "global", people: "description", doctypes: String(about).includes(".stations.") ? "stations" : "data", stations: "units", units: "units", pages: "pages", categories: "categories", relatedness: "relatedness", navigation: "navigation" }[head] ?? "gaps"
}

// The blueprint as rows of the workspace tree (the shape pageTree uses):
// stage, then the instance, then each decision with its state.
export function blueprintTree(report) {
  if (!report) return null
  const decisionRow = (at, row) => ({
    id: `${at}~${row.id}`, featureId: null, kind: `decision-${row.state}`, title: row.question,
    note: row.state === "open" ? "Open: must be decided before building"
      : row.state === "waiting" ? "Waits until the instances it is decided for are mapped"
        : row.state === "assumed" ? `Assumed: ${row.answer}` : row.answer ?? row.state,
    owed: row.state === "open" || row.state === "waiting" ? [row.state === "open" ? "decide this" : "map what it is decided for first"] : [],
    decision: { id: row.id, question: row.question, state: row.state, answer: row.answer ?? null, default: row.default ?? null, principle: row.principle ?? null, source: row.source ?? null },
    children: [],
  })
  return report.stages.map((stage) => ({
    id: `stage~${stage.id}`, featureId: null, kind: "stage", title: `${stage.order}. ${stage.title}`,
    note: `${stage.counts.decided} decided · ${stage.counts.assumed} assumed · ${stage.counts.open} open${stage.counts.waiting ? ` · ${stage.counts.waiting} waiting` : ""}`,
    purpose: stage.purpose,
    owed: stage.counts.open || stage.counts.waiting ? [`${stage.counts.open + stage.counts.waiting} decision(s) not made`] : [],
    children: stage.groups.flatMap((group) => {
      const at = `stage~${stage.id}~${group.scope}~${group.instance?.id ?? "none"}`
      const rows = group.decisions.map((row) => decisionRow(at, row))
      if (group.scope === "product") return rows
      return [{
        id: at, featureId: group.instance?.nodeId ?? null, kind: group.scope,
        title: group.instance ? group.instance.title : `No ${SCOPE_LABELS[group.scope]}s mapped yet`,
        note: group.instance ? `${rows.filter((row) => row.kind === "decision-decided").length} of ${rows.length} decided` : `${rows.length} decision(s) wait on the ${SCOPE_LABELS[group.scope]}s`,
        owed: rows.some((row) => row.owed.length) ? [`${rows.filter((row) => row.owed.length).length} not decided`] : [],
        children: rows,
      }]
    }),
  }))
}

// The map's revision history: each published revision with its reason and
// what it changed, oldest first, read from the authority's product-map folder.
export function blueprintHistory(productMapDir) {
  const dir = resolve(productMapDir, "revisions")
  if (!existsSync(dir)) return []
  const rows = []
  for (const name of readdirSync(dir).filter((entry) => /^\d+\.json$/.test(entry))) {
    let revision = null
    try { revision = JSON.parse(readFileSync(join(dir, name), "utf8").replace(/^﻿/, "")) } catch { continue }
    const change = revision.change ?? {}
    const operations = Array.isArray(change.operations) ? change.operations : []
    rows.push({
      revision: revision.revision ?? Number(name.replace(".json", "")),
      baseRevision: revision.baseRevision ?? change.baseRevision ?? null,
      reason: change.reason ?? null,
      nodes: (revision.nodes ?? []).length,
      decisions: (revision.decisions ?? []).length,
      operations: operations.map((operation) => ({ op: operation.op ?? operation.type ?? operation.kind ?? "change", target: operation.nodeId ?? operation.id ?? operation.target ?? operation.path ?? null })),
    })
  }
  return rows.sort((a, b) => a.revision - b.revision)
}

// For the build gate: the open decisions of a published map, as refusal lines.
export function blueprintRefusal(report, stationId, { limit = 12 } = {}) {
  if (!report) return `Station ${stationId} builds the product, and the project has no published product map, so its blueprint cannot be checked. Plan the product first (desyium product blueprint --cwd <project> lists what is undecided), or pass --blueprint-waiver "<why this build cannot wait>" to record why it goes ahead without one.`
  const owed = [...report.open, ...report.stages.flatMap((stage) => stage.groups.filter((group) => !group.instance).flatMap((group) => group.decisions.map((row) => ({ stage: stage.id, decision: row.id, instanceTitle: `no ${SCOPE_LABELS[group.scope]}s mapped`, question: row.question }))))]
  if (!owed.length && !report.totals.proposed) return null
  const lines = owed.slice(0, limit).map((row) => `  - ${row.stage}: ${row.question} (${row.instanceTitle})`)
  return `Station ${stationId} builds the product, and its blueprint is not complete: ${report.totals.open} open, ${report.totals.waiting} waiting on what they are decided for, ${report.totals.proposed} proposed but not accepted. Decide them in the product map first:\n${lines.join("\n")}${owed.length > limit ? `\n  ...and ${owed.length - limit} more (desyium product blueprint --cwd <project>)` : ""}\nOr pass --blueprint-waiver "<why this build cannot wait>" to record why it goes ahead.`
}

// A work-plan station that carries out one step of the system builder
// (station.systemStep) closes only when the published map shows that step,
// and every planning step before it, done. Build steps close only when every
// element of their stage is realised at its current contract revision, and
// the last build step only when no removed element still has code.
export function systemStepRefusal(read, stepId, stationId) {
  const system = read?.system
  if (!system) return `Station ${stationId} carries out step ${stepId} of the system builder, and the project has no system blueprint in a published product map. Plan it first: desyium product blueprint fill --plan <plan.json> --request <the user's words>.`
  // A plan shared by systems and websites names the step each has
  // ("navigation|walk"); the project answers for the ones it holds.
  if (String(stepId).includes("|")) {
    const held = String(stepId).split("|").filter((id) => system.steps.some((row) => row.id === id.split(":")[0]))
    return held.length ? held.map((id) => systemStepRefusal(read, id, stationId)).find(Boolean) ?? null : systemStepRefusal(read, String(stepId).split("|")[0], stationId)
  }
  const [step, stage] = String(stepId).split(":")
  const target = system.steps.find((row) => row.id === step)
  if (!target) return `Station ${stationId} names system step ${stepId}, which the system builder does not have (${system.steps.map((row) => row.id).join(", ")})`
  // A system's step waits for the system's earlier steps, a website's for the
  // website's; what both share waits for both.
  const planning = system.steps.filter((row) => row.order <= target.order && !["build"].includes(row.id) && (target.track === "shared" || row.track === "shared" || row.track === target.track))
  const unfinished = planning.filter((row) => row.state !== "done" && !(row.id === "gaps" && !system.gaps.some((gap) => gap.resolve !== "asked")))
  if (unfinished.length) return `Station ${stationId} needs the system blueprint done up to ${target.title}, and ${unfinished.map((row) => `${row.order}. ${row.title} is ${row.state}${row.outstanding ? ` (${row.outstanding} open)` : ""}`).join("; ")}. desyium product blueprint --open lists each gap; fill them in one system plan.`
  if (step !== "build") return null
  const work = read.work ?? { build: [], remove: [] }
  const owed = [...(work.build ?? []).filter((row) => !stage || row.stage.startsWith(stage)), ...(stage && stage !== "page" ? [] : work.remove ?? [])]
  return owed.length ? `Station ${stationId} builds ${stage ? `the ${stage} elements` : "the system"}, and ${owed.length} still owe code: ${owed.slice(0, 8).map((row) => `${row.kind} ${row.title}${row.files?.length ? ` (${row.files.join(", ")})` : ""}`).join("; ")}${owed.length > 8 ? "; ..." : ""}. Build each and record its files: desyium product blueprint realize --element <path> --files <file,...> (--removed for removed elements).` : null
}

// Every decision's state, keyed by decision and instance, for diffs.
export function blueprintStates(map, method = pinnedBlueprintMethod(map)) {
  const states = new Map()
  for (const stage of blueprintFor(map, method).stages) for (const group of stage.groups) {
    if (!group.instance) continue
    for (const row of group.decisions) states.set(`${row.id}|${group.instance.id ?? ""}`, { stage: stage.id, decision: row.id, question: row.question, scope: group.scope, instance: group.instance.id ?? null, instanceTitle: group.instance.title, nodeId: group.instance.nodeId ?? null, state: row.state, answer: row.answer ?? null })
  }
  return states
}

// What a change moves in the blueprint, decision by decision: answers that
// changed, decisions that appeared because a page, actor or record was added,
// and decisions that went away with what was removed. A newer pinned method
// shows up here as changed defaults.
export function blueprintDiff(before, after) {
  const a = blueprintStates(before), b = blueprintStates(after), rows = []
  for (const [key, row] of b) {
    const old = a.get(key)
    if (!old) rows.push({ change: "added", ...row })
    else if (old.state !== row.state || old.answer !== row.answer) rows.push({ change: "changed", ...row, before: { state: old.state, answer: old.answer } })
  }
  for (const [key, row] of a) if (!b.has(key)) rows.push({ change: "removed", ...row })
  return rows
}

// The theory changed: what moving this map to the current method would
// change in it. Nothing moves until a change adopts the newer method.
export function blueprintMethodChange(map) {
  const current = currentBlueprintMethodRef(), pinned = pinnedBlueprintMethod(map).ref
  if (current.revision === pinned.revision) return { pinned, current, changes: [] }
  // A different kind of method is not a diff of defaults: the map is planned
  // again under it, by a system fill (product blueprint fill with a system plan).
  if (blueprintMethod(current.revision).kind !== pinnedBlueprintMethod(map).kind) return { pinned, current, changes: [], replan: true,
    because: `Method revision ${current.revision} is the system builder: data, stations, functional units, relatedness, categories, pages. The map adopts it by its first system fill.` }
  // A newer system builder revision adds to the one the map is pinned to; a
  // fill adopts it on purpose (adoptMethod), and the map is then read under it.
  if (pinnedBlueprintMethod(map).kind === "system-builder") return { pinned, current, changes: [], adopt: true,
    because: `${blueprintMethod(current.revision).supersedes} Adopt it with a fill whose plan says "adoptMethod": true.` }
  return { pinned, current, changes: blueprintDiff(map, { ...map, blueprint: current }) }
}

// The work the blueprint asks for, derived from its state rather than
// written as a station list. Decide: each stage with decisions no default can
// answer, in building order. Build: each active node whose decisions are made
// and which has no verified realization of its current contract (never
// realised, or its contract changed since). Review: the defaults standing in
// for answers, gathered into one review. A node waits while a decision made
// for it, or for the whole product, is open.
export function blueprintWork(map, realization = null, report = blueprintFor(map), { publication = null, publishedReviews = [] } = {}) {
  if (report.system) return systemWork(map, report, { publication, publishedReviews, realization })
  const productOpen = report.open.filter((row) => row.scope === "product")
  const decide = report.stages.filter((stage) => stage.id !== "built" && (stage.counts.open || stage.counts.waiting || stage.counts.proposed)).map((stage) => ({
    kind: "decide", stage: stage.id, title: stage.title, open: stage.counts.open, waiting: stage.counts.waiting, proposed: stage.counts.proposed,
    decisions: stage.groups.flatMap((group) => group.decisions.filter((row) => ["open", "waiting", "proposed"].includes(row.state)).map((row) => ({ decision: row.id, question: row.question, state: row.state, instance: group.instance?.title ?? null }))),
    command: `desyium product blueprint --stage ${stage.id} --open`, then: "Decide them in the plan and fill it: desyium product blueprint fill --plan <plan.json> --request <the user's words>. Ask the user only what neither their words nor the code settles.",
  }))
  const records = realization?.records ?? []
  const build = []
  // The product root that holds the rest is the product, not a part to build.
  const nodes = (map?.nodes ?? []).filter((row) => row.lifecycle !== "retired")
  for (const node of nodes.filter((row) => row.parentId || !nodes.some((other) => other.parentId === row.id))) {
    const record = records.filter((row) => row.nodeId === node.id && !["rejected", "superseded"].includes(row.status)).sort((a, b) => b.contractRevision - a.contractRevision)[0] ?? null
    const unbuilt = (node.contract?.components?.applicability === "required" ? node.contract.components.value : []).filter((owner) => owner.readiness !== "ready" && owner.readiness !== "retired").map((owner) => owner.id)
    const reason = !record ? (unbuilt.length ? `never realised; components to build: ${unbuilt.join(", ")}` : "never realised") : record.status !== "verified" ? `realization is ${record.status}` : record.contractRevision < node.contractRevision ? `contract changed since it was realised (revision ${record.contractRevision} to ${node.contractRevision})` : null
    if (!reason) continue
    const waitsOn = [...productOpen, ...report.open.filter((row) => row.nodeId === node.id && row.scope !== "product")].map((row) => `${row.stage}: ${row.question}${row.instanceTitle && row.scope !== "product" ? ` (${row.instanceTitle})` : ""}`)
    build.push({ kind: "build", nodeId: node.id, title: node.title ?? node.id, reason, files: record?.implementationOwners ?? [], allowedFiles: node.contract?.buildRealization?.value?.allowedFiles ?? [], ...(waitsOn.length ? { waitsOn } : { ready: true }) })
  }
  // Built parts the map does not place: the blueprint mirrors the product, so
  // each is placed on its page or recorded as retired before more is built.
  const unplaced = report.stages.find((stage) => stage.id === "built")?.groups.flatMap((group) => group.decisions.filter((row) => row.state === "open").map((row) => row.question)) ?? []
  const place = unplaced.length ? [{ kind: "place", unplaced: unplaced.length, files: unplaced, then: "Place each on the page and block it belongs to in a product draft, or record it as retired." }] : []
  const review = report.totals.assumed ? [{ kind: "review", assumed: report.totals.assumed, command: "desyium product blueprint --assumed", then: "Confirm each default or answer it differently, in one product draft (basis default-confirmed or answered)." }] : []
  // A filled blueprint published with its review owed: one independent
  // review, in the background, holding only the goal close.
  if (publication?.reviewOwed && !publishedReviews.some((row) => row.mapRevision === map.revision)) review.unshift({ kind: "review", owed: true, mapRevision: map.revision, author: publication.reviewOwed.author,
    command: `desyium product blueprint review --revision ${map.revision} --reviewer <not ${publication.reviewOwed.author}> --outcome accept|amend --finding "..."`, then: "Run in the background beside the build; anything it finds is amended in the next fill." })
  return { decide, place, build, review, complete: report.complete }
}

// The work a system blueprint asks for: the steps with gaps, in order (each
// gap the planner fills or assumes, and what only the user can answer asked
// once); then the pages to design; then the pages to build, which wait until
// planning and design are done (closing page: "after everything is designed
// at all levels things like generators should be used to actually build it").
// Every element is built by the command that owns its kind: the plan is the
// schema, the command writes the code, and only what no catalogue holds is
// drawn by hand. Measured 2026-12-19: the work list said "Build it", so pages
// were written by hand and no project used a primitive or a connector.
const makeCommand = (row, website, node) => {
  const path = row.path ?? "", id = path.split(".").at(-1), pages = (website?.pages ?? []).filter((page) => (page.flow ?? []).some((block) => (block.id ?? block) === id))
  if (/^website\.pages\./.test(path)) return { command: `desyium page make ${id}`, context: `desyium page brief ${id}` }
  if (/^website\.blocks\./.test(path)) return { command: `desyium page make ${pages[0]?.id ?? "<page>"}`, context: `desyium page brief ${pages[0]?.id ?? "<page>"} --block ${id}` }
  if (/^website\.(joins|threads)\./.test(path)) return { command: "desyium page make", context: "desyium page brief <page>" }
  if (/^doctypes\./.test(path)) return { command: `desyium form make ${id} --plan`, context: "desyium form standard" }
  // What a unit works out is made first: the method, its data and its answer on the screen.
  const worked = node?.contract?.businessLogic?.value?.calculations ?? []
  if (/^units\./.test(path) && worked.length) return { command: `desyium calculation make --plan --unit ${id}`, components: ["calculation"], works: worked.map((one) => one.id), context: "desyium calculation standard", ...(row.pageId ? { next: `desyium page make ${row.pageId}` } : {}) }
  if (/^pages\./.test(path)) return { command: `desyium page make ${id}`, context: `desyium page brief ${id}` }
  // How the unit is shown was chosen with what it beat; the catalogue says
  // which components that is, so nobody picks them again while building.
  // What traces one thing back is made from its doctype, not drawn.
  const shown = (node?.contract?.components?.value ?? []).find((owner) => owner.representation), record = shown && representations().get(shown.representation)
  if (record?.id === "trace") return { command: `desyium trace make ${id} --doctype "<the record it is about>"`, components: record.components, shownAs: record.id, beat: (shown.rejectedAlternatives ?? []).map((row) => row.id), context: "desyium trace standard" }
  // A unit's view is started by its page, with the components it was shown as.
  if (/^units\./.test(path) && row.pageId) return { command: `desyium page make ${row.pageId}`, context: `desyium page brief ${row.pageId} --block ${id}`, ...(record ? { components: record.components, shownAs: record.id, beat: (shown.rejectedAlternatives ?? []).map((entry) => entry.id) } : {}) }
  return { command: record ? `desyium add component ${record.components.join(" ")}` : "desyium list components <job>", ...(record ? { components: record.components, shownAs: record.id, beat: (shown.rejectedAlternatives ?? []).map((row) => row.id) } : {}), context: "desyium product blueprint --stage units --open" }
}
let shelf = null
const representations = () => shelf ??= new Map(JSON.parse(readFileSync(new URL("../catalogue/representations.json", import.meta.url), "utf8")).representations.map((row) => [row.id, row]))
// The rules each element is built to, named once for the list and not on every
// row: what is asked for and how it must be built arrive together.
const heldTo = (row) => /^website\.pages\./.test(row.path ?? "") ? "page" : /^website\./.test(row.path ?? "") ? "block" : /^doctypes\./.test(row.path ?? "") ? "doctype" : /^pages\./.test(row.path ?? "") ? "appPage" : "unit"
const rulesFor = (rows) => { const kinds = [...new Set(rows.map((row) => row.heldTo).filter(Boolean))]; if (!kinds.length) return {}
  const principles = readPrinciples(); return { rules: Object.fromEntries(kinds.map((kind) => [kind, kind === "appPage" ? governing("page", principles, { when: ["system"] }) : governing(kind, principles, { when: kind === "page" ? ["website"] : kind === "unit" ? ["collection"] : [] })])) } }
const howToMake = (row) => /^website\.blocks\./.test(row.path ?? "") ? "Read its brief, make the page, then draw what it shows in src/drawings" : /^website\./.test(row.path ?? "") ? "Make it from the plan with its command" : /^doctypes\./.test(row.path ?? "") ? "Build its data, and make its form with the command" : "Build it from catalogue components (import from @/desyium), its forms with desyium form make"

function systemWork(map, report, { publication = null, publishedReviews = [], realization = null } = {}) {
  const system = report.system
  const planning = report.stages.filter((stage) => !["design", "build"].includes(stage.id))
  const decide = planning.filter((stage) => stage.counts.open || stage.counts.waiting || stage.counts.proposed).map((stage) => ({
    kind: "decide", stage: stage.id, title: stage.title, open: stage.counts.open, waiting: stage.counts.waiting, proposed: stage.counts.proposed,
    decisions: stage.groups.flatMap((group) => group.decisions.filter((row) => ["open", "waiting"].includes(row.state)).map((row) => ({ decision: row.id, question: row.question, state: row.state, resolve: row.resolve ?? null, suggestion: row.default ?? null }))),
    command: `desyium product blueprint --stage ${stage.id} --open`,
    then: "Fill them in one system plan: desyium product blueprint fill --plan <plan.json> --request <the user's words>. Assume what you can reason out (listed as assumptions, owed review); ask the user only what product blueprint ask lists.",
  }))
  const planned = !decide.length
  const toDesign = [...(system.tracks.system ? system.pages.pages : []), ...(system.website?.pages ?? []).map((page) => ({ ...page, website: true }))]
  const design = toDesign.filter((page) => !page.design).map((page) => ({ kind: "design", pageId: page.id, title: page.name, ...(page.website ? { blocks: page.flow } : { units: page.units }),
    ...(planned ? { ready: true } : { waitsOn: decide.map((row) => `${row.title}: ${row.open + row.waiting + row.proposed} open`) }) }))
  const designed = new Set([...system.pages.pages.filter((page) => page.design).map((page) => page.id), ...(system.website?.pages ?? []).filter((page) => page.design).map((page) => `website.${page.id}`)])
  // Building follows the compiled tree: the data first, then each unit once
  // its doctypes are built and its page designed, then each page once its
  // units are built. Each element is built, reworked (realised at an older
  // contract revision) or, once removed from the system, its code removed.
  const state = systemRealization(map, realization)
  const prerequisites = (nodeId) => (map.edges ?? []).filter((edge) => edge.kind === "prerequisite" && edge.from === nodeId).map((edge) => edge.to)
  const build = []
  for (const row of state.filter((entry) => entry.lifecycle === "active" && entry.state !== "built")) {
    const waits = []
    if (!planned) waits.push("planning is not complete")
    const web = row.nodeId.startsWith("web."), ownPage = /^(website\.)?pages\.(.+)$/.exec(row.path ?? "")?.[2], pageId = ownPage ?? row.pageId
    const placed = !/^(doctype|web\.thread)\./.test(row.nodeId)
    if (placed && pageId && !designed.has(web ? `website.${pageId}` : pageId)) waits.push(`page ${pageId} is not designed`)
    if (placed && !pageId) waits.push("it is on no page yet")
    for (const id of prerequisites(row.nodeId)) { const dep = state.find((entry) => entry.nodeId === id); if (dep && dep.state !== "built") waits.push(`${dep.title} is not built`) }
    build.push({ kind: ["stale", "partial"].includes(row.state) ? "rework" : "build", nodeId: row.nodeId, path: row.path, title: row.title, stage: row.stage,
      reason: row.state === "stale" ? `realised at contract revision ${row.realizedRevision}, the plan is now at ${row.contractRevision}`
        : row.state === "partial" ? `existing code realises it in part: ${row.remaining.join("; ") || "the difference is not named"}` : "never built from the blueprint",
      files: row.files, allowedFiles: row.files, heldTo: heldTo(row), ...makeCommand(row, system.website, map.nodes.find((entry) => entry.id === row.nodeId)), then: `${howToMake(row)}, then record its files: desyium product blueprint realize --element ${row.path} --files <file,...>`,
      ...(waits.length ? { waitsOn: waits } : { ready: true }) })
  }
  const remove = state.filter((entry) => entry.lifecycle === "retired" && entry.files.length).map((row) => ({ kind: "remove", nodeId: row.nodeId, path: row.path, title: row.title, files: row.files, ready: true,
    reason: `removed from the system: ${row.retiredBecause}`, then: `Remove or rewire its code, then record it: desyium product blueprint realize --element ${row.path} --removed` }))
  const review = report.totals.assumed ? [{ kind: "review", assumed: report.totals.assumed, command: "desyium product blueprint --assumed", then: "Confirm or change each assumption in one review at the end; a confirmed one is filled again with basis confirmed." }] : []
  if (publication?.reviewOwed && !publishedReviews.some((row) => row.mapRevision === map.revision)) review.unshift({ kind: "review", owed: true, mapRevision: map.revision, author: publication.reviewOwed.author,
    command: `desyium product blueprint review --revision ${map.revision} --reviewer <not ${publication.reviewOwed.author}> --outcome accept|amend --finding "..."`, then: "Run in the background beside the work; anything it finds is amended in the next fill." })
  return { decide, design, place: [], ...rulesFor(build), build, remove, review, complete: report.complete && design.length === 0 && !build.length && !remove.length, system: true }
}

// systemRealization lives beside the compiler (lib/system-compile.mjs) so
// the memory projection can read it without importing the entry route.
export { systemRealization }

// Reads a project's published map through its authority, with its
// realization records, the mirror of its active repositories and its history.
export function readProductBlueprint(root, { mirror = true } = {}) {
  const entry = inspectProductEntry(resolve(root), { readSource: readProductSource })
  if (!entry.canonical || !entry.authority) return { root: resolve(root), route: entry.route ?? null, map: null, report: null, history: [], built: [] }
  const snapshot = readProductMap(entry.authority)
  const authority = snapshot.authority ?? entry.authority
  const { map, realization } = snapshot
  const repositories = (authority.repositories ?? []).filter((repository) => repository.role === "active" && typeof repository.root === "string" && existsSync(repository.root)).map((repository) => repository.root)
  const built = mirror ? blueprintMirror(map, repositories, { realization }) : null
  return {
    root: resolve(root), route: entry.route ?? null, authorityRoot: authority.authorityRoot ?? null, projectId: map.projectId ?? null, mapRevision: map.revision ?? null,
    repositories, map, realization, report: blueprintFor(map, pinnedBlueprintMethod(map), { built }), methodChange: blueprintMethodChange(map),
    get system() { return this.report.system ?? null },
    get elements() { return this.report.system ? systemRealization(map, realization) : null },
    publication: snapshot.publication ?? null,
    get work() { return blueprintWork(map, realization, this.report, { publication: snapshot.publication, publishedReviews: readPublishedProductReviews(authority) }) },
    history: authority.authorityRoot ? blueprintHistory(resolve(authority.authorityRoot, ".desyium", "product-map")) : [],
    built: built ?? [],
  }
}

// =============================================================================
// FILLING THE BLUEPRINT DIRECTLY
// =============================================================================
//
// Planning is the planner filling the blueprint, not a graph of questions
// (the owner, 2026-12-16: "the questions aren't there for the sake of answering,
// they are there to produce actual insight to be used in the planning";
// DYI-e89b34a4f30a). The planner writes one plan: which requirements the
// user's words make, which page clauses cover each, the nodes to add or
// amend, and the blueprint answers it can give. Everything mechanical is
// generated here: the sentence inventory of the user's words with exact
// anchors, coverage, requirement and decision records, node defaults, the
// authority chain back to the user's words, and exact acceptance. What only
// insight can settle is refused: a sentence no requirement covers.

const safeId = (value) => String(value).replace(/[^A-Za-z0-9._:-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 150) || "x"

// The user's words as items: each non-empty line, split at sentence ends, so
// every character that is not whitespace belongs to exactly one item.
export function blueprintSourceItems(source) {
  const text = source.exactText, hash = hashProductValue(text), items = []
  const pattern = /[^\n]*?(?:[.!?](?=\s)|\n|$)/g
  let match
  while ((match = pattern.exec(text)) !== null) {
    if (match[0] === "" && pattern.lastIndex >= text.length) break
    if (match[0] === "") { pattern.lastIndex++; continue }
    const raw = match[0], lead = raw.length - raw.trimStart().length, body = raw.trim()
    if (!body) continue
    const start = match.index + lead, end = start + body.length
    items.push({ number: items.length + 1, text: body, anchor: { kind: "span", sourceId: source.id, start, end, hash, excerptHash: hashProductValue(text.slice(start, end)) } })
  }
  return items
}

const DEFAULT_REASON = "Not part of this node"
function completeNode(node, { sourceId, authorityId }) {
  const contract = { ...(node.contract ?? {}) }
  const defaulted = []
  for (const area of PRODUCT_CONTRACT_AREAS) if (!contract[area]) { contract[area] = { applicability: "not-applicable", reason: DEFAULT_REASON }; defaulted.push(area) }
  return { node: { parentId: null, outcome: node.purpose ?? node.title, scope: node.title, lifecycle: "active", contractRevision: 1, sourceIds: [sourceId],
    inheritedConstraintIds: [], openDecisionIds: [], retirement: null, ...node, authorityIds: [...new Set([...(node.authorityIds ?? []), authorityId])], status: "accepted", contract }, defaulted }
}

// The objects a map's authorities accept, one by one, with whether each is
// authorised in that map.
const acceptedKinds = (map) => [
  ...map.nodes.map((row) => ["node-contract", row.id, row.authorityIds]),
  ...map.requirements.filter((row) => row.acceptanceStatus === "accepted").map((row) => ["requirement", row.id, row.authorityIds]),
  ...map.decisions.filter((row) => row.status === "accepted").map((row) => ["decision", row.id, row.authorityIds]),
  ...map.globalConstraints.map((row) => ["constraint", row.id, row.authorityIds]),
]

// A project with no map yet starts from an empty revision 0: its first fill
// is revision 1, so a new product is planned the same way as a change.
export function emptyProductMap(authority, purpose, { methodRevision = null } = {}) {
  if (!purpose?.trim()) throw new Error("A new product's first plan states its purpose (plan.purpose)")
  return { schemaVersion: 1, id: authority.mapId, projectId: authority.projectId, revision: 0, baseRevision: null, purpose, nodes: [], edges: [], sources: [], sourceItems: [], sourceCoverage: [],
    requirements: [], authorities: [], decisions: [], globalConstraints: [], blueprint: methodRevision ? structuredClone(blueprintMethod(methodRevision).ref) : currentBlueprintMethodRef(), change: null }
}

export function fillBlueprint(base, source, plan, { actor = "planning session", invocation = null } = {}) {
  if (!source?.exactText) throw new Error("The user's words must be a retained text source (product blueprint fill --request <file> retains them)")
  if (!plan?.reason) throw new Error("The plan needs a reason: what this change plans, in a sentence")
  const changeId = safeId(plan.id ?? `blueprint-${source.id}-r${base.revision + 1}`)
  const userAuthority = `${safeId(source.id)}.words`, planned = `${changeId}.planned`, provisional = `${changeId}.provisional`
  const items = blueprintSourceItems(source)
  const itemOf = (ref) => typeof ref === "number" ? items[ref - 1] : items.find((item) => item.text.includes(ref))
  const context = new Map(Object.entries(plan.context ?? {}).map(([ref, why]) => [itemOf(/^\d+$/.test(ref) ? Number(ref) : ref), why]))

  // Requirements: the planner's reading of the user's words.
  const requirements = (plan.requirements ?? []).map((row) => {
    const from = (row.from ?? []).map((ref) => { const item = itemOf(ref); if (!item) throw new Error(`Requirement ${row.id} names ${JSON.stringify(ref)}, which is not a sentence of ${source.id}`); return item })
    if (!from.length) throw new Error(`Requirement ${row.id} must say which sentences of the user's words it comes from`)
    const disposition = row.disposition ?? "implement"
    return { id: safeId(row.id), revision: 1, description: row.description, anchors: from.map((item) => item.anchor), derivedFromRequirementIds: [],
      classification: "explicit", confidence: { level: "supported", because: row.because ?? `Read from the user's words: ${from.map((item) => `"${item.text.slice(0, 80)}"`).join("; ")}` },
      disposition, acceptanceStatus: "accepted", authorityIds: [planned],
      coverage: (row.covers ?? []).map((cover) => ({ nodeId: cover.nodeId, clausePaths: cover.clauses, role: disposition === "preserve" ? "preserves" : "implements" })),
      acceptanceCriterionIds: row.criteria ?? [], reason: row.reason ?? row.description, _from: from }
  })
  const uncovered = items.filter((item) => !context.has(item) && !requirements.some((row) => row._from.includes(item)))
  if (uncovered.length) {
    const error = new Error(`${uncovered.length} sentence(s) of the user's words are not covered by any requirement or marked as context. Every line becomes a requirement or says why it is not one:\n${uncovered.map((item) => `  ${item.number}. ${item.text}`).join("\n")}`)
    error.uncovered = uncovered; throw error
  }
  const sourceItems = items.map((item) => ({ id: `${safeId(source.id)}.s${item.number}`, anchor: item.anchor, classification: context.has(item) ? "context" : "actionable",
    rationale: context.has(item) ? context.get(item) : `Sentence ${item.number} of the user's words` }))
  const sourceCoverage = items.map((item, index) => {
    const ids = requirements.filter((row) => row._from.includes(item)).map((row) => row.id)
    const kinds = new Set(requirements.filter((row) => ids.includes(row.id)).map((row) => row.disposition))
    return { sourceItemId: sourceItems[index].id, requirementIds: ids,
      disposition: context.has(item) ? "context" : kinds.has("exclude") && kinds.size === 1 ? "excluded" : kinds.has("defer") && kinds.size === 1 ? "deferred" : "covered",
      reason: context.has(item) ? context.get(item) : `Covered by ${ids.join(", ")}` }
  })

  // Nodes: what the plan adds or amends, completed with defaults it names.
  const defaulted = []
  const operations = (plan.operations ?? []).map((operation) => {
    if (operation.kind === "add") {
      const done = completeNode(operation.node, { sourceId: source.id, authorityId: planned })
      const faults = validateProductRecord(done.node, "FeatureContract")
      if (faults.length) throw new Error(`Node ${done.node.id} is not a complete feature contract:\n${faults.slice(0, 12).map((row) => `  ${row.path}: ${row.message}`).join("\n")}`)
      defaulted.push({ nodeId: done.node.id, areas: done.defaulted }); return { ...operation, node: done.node }
    }
    if (operation.kind === "amend") {
      const current = base.nodes.find((row) => row.id === operation.nodeId)
      return { ...operation, patch: { ...operation.patch, authorityIds: [...new Set([...(current?.authorityIds ?? []), planned])], status: "accepted" } }
    }
    return operation
  })

  // Answers: one decision record per blueprint decision and instance. A
  // provisional answer is the planner's own choice, owed to the user's review;
  // an answer read from the user's words is planned.
  const method = pinnedBlueprintMethod(base)
  const decisions = [], supersede = []
  for (const answer of plan.answers ?? []) {
    const decision = method.decisions.find((row) => row.id === answer.decision)
    if (!decision) throw new Error(`Blueprint method revision ${method.revision} has no decision ${answer.decision}`)
    const instanceId = decision.scope === "product" ? null : answer.instance ?? null
    const id = safeId(`bp.${decision.id}.${instanceId ?? "product"}`)
    for (const old of base.decisions.filter((row) => row.blueprint?.decisionId === decision.id && (row.blueprint.instanceId ?? null) === instanceId && !["rejected", "superseded"].includes(row.status))) supersede.push({ ...old, status: "superseded" })
    decisions.push({ id: supersede.some((row) => row.id === id) ? `${id}.r${base.revision + 1}` : id, revision: 1, question: decision.question, resultingMeaning: answer.answer,
      rejectedAlternatives: answer.rejected ?? [], affectedObjects: [], authorityIds: [answer.provisional ? provisional : planned], status: "accepted",
      blueprint: { decisionId: decision.id, instanceId, basis: answer.basis ?? (answer.notApplicable ? "not-applicable" : "answered") } })
  }

  const authorities = [
    { id: userAuthority, kind: "explicit", status: "accepted", sourceIds: [source.id], scope: { nodeIds: [], sections: ["*"] }, actor: "user", invocation: null,
      because: `The user's own words, retained as source ${source.id}`, role: "user-authorization", acceptedObjects: [], sourceAnchors: items.map((item) => item.anchor), derivedFromAuthorityIds: [] },
    { id: planned, kind: "derived", status: "accepted", sourceIds: [source.id], scope: { nodeIds: [], sections: ["*"] }, actor, invocation,
      because: `Planned from the user's words: ${plan.reason}`, role: "derived-decision", acceptedObjects: [], sourceAnchors: [], derivedFromAuthorityIds: [userAuthority] },
    ...(decisions.some((row) => row.authorityIds.includes(provisional)) ? [{ id: provisional, kind: "assumed", status: "accepted", sourceIds: [source.id], scope: { nodeIds: [], sections: ["decisions"] }, actor, invocation,
      because: "The planner's own choices where the user's words do not decide; each is owed to the user's review and is not the user's verdict", role: "derived-decision", acceptedObjects: [], sourceAnchors: [], derivedFromAuthorityIds: [userAuthority] }] : []),
  ]
  const change = { id: changeId, baseRevision: base.revision, reason: plan.reason, sourceIds: [source.id], authorityIds: [planned], operations,
    requirements: requirements.map(({ _from, ...row }) => row), sources: base.sources.some((row) => row.id === source.id) ? [] : [source],
    sourceItems, sourceCoverage, authorities, decisions: [...supersede, ...decisions], ...(plan.edges ? { edges: plan.edges } : {}), ...(plan.globalConstraints ? { globalConstraints: plan.globalConstraints } : {}),
    ...(plan.adoptMethod ? { blueprint: currentBlueprintMethodRef() } : {}) }
  const candidate = applyConceptualChange(base, change)
  if (plan.purpose && plan.purpose !== candidate.purpose) candidate.purpose = plan.purpose

  // Acceptance, which sits outside the map's meaning: the planner accepts the
  // whole new map; what an earlier authority accepted and this change left
  // exactly as it was stays accepted by that authority, object by object.
  const mapRef = productObjectRef(candidate, "map", candidate.id)
  for (const row of candidate.authorities.filter((entry) => [planned, provisional].includes(entry.id))) row.acceptedObjects = [mapRef]
  const before = new Map(acceptedKinds(base).map(([kind, id]) => { try { return [`${kind}:${id}`, productObjectRef(base, kind, id)] } catch { return [`${kind}:${id}`, null] } }))
  for (const [kind, id, authorityIds] of acceptedKinds(candidate)) {
    let ref; try { ref = productObjectRef(candidate, kind, id) } catch { continue }
    const old = before.get(`${kind}:${id}`)
    if (!old || old.semanticHash !== ref.semanticHash) continue
    for (const authorityId of authorityIds ?? []) {
      const authority = candidate.authorities.find((entry) => entry.id === authorityId)
      if (authority && ![planned, provisional].includes(authority.id) && !authority.acceptedObjects.some((entry) => entry.kind === kind && entry.id === id && entry.semanticHash === ref.semanticHash)) authority.acceptedObjects.push(ref)
    }
  }
  const issues = validateProductMap(candidate, { forPublication: true })
  return { candidate, change: candidate.change, items: items.map(({ number, text }) => ({ number, text })), defaulted: defaulted.filter((row) => row.areas.length),
    provisional: decisions.filter((row) => row.authorityIds.includes(provisional)).map((row) => ({ decision: row.blueprint.decisionId, instance: row.blueprint.instanceId, answer: row.resultingMeaning })),
    issues, report: blueprintFor(candidate) }
}

// What only the user can answer, as one batch: the open decisions of the
// blueprint, grouped by stage, each with what it is decided for.
export function blueprintQuestions(report) {
  return report.stages.filter((stage) => stage.id !== "built").map((stage) => ({ stage: stage.id, title: stage.title,
    questions: stage.groups.filter((group) => group.instance).flatMap((group) => group.decisions.filter((row) => row.state === "open").map((row) => ({ decision: row.id, instance: group.instance.id, for: group.instance.title, question: row.question, principle: row.principle }))) }))
    .filter((stage) => stage.questions.length)
}

// =============================================================================
// FILLING THE SYSTEM BLUEPRINT (method revision 2)
// =============================================================================
//
// The description is the input and turns into filling the map (notes p8).
// The planner reads the user's words and writes one system plan: people,
// globals, doctypes with their station answers, functional units with their
// parts, and whatever categories or pages it decides; each element says which
// sentences it comes from. The fill merges it into the map's system section,
// refuses a sentence that lands nowhere, records each assumption as owed
// review, and makes the source, requirement and authority records. The
// relatedness, categories, pages and navigation follow from it
// (lib/system-blueprint.mjs).

export const isSystemPlan = (plan) => ["organise", "kind", "people", "globals", "doctypes", "units", "pages", "categories", "modules", "relatedness", "assumptions", "questions", "resolved", "website"].some((key) => key in (plan ?? {}))

const KEYED = { people: "id", doctypes: "id", units: "id", pages: "id", categories: "id", modules: "id", globals: "part", assumptions: "about", questions: "about" }
const WITH_FROM = new Set(["people", "globals", "doctypes", "units", "pages"])

function mergeRow(old, row) {
  if (!old) return row
  const merged = { ...old, ...row }
  if (old.stations && row.stations && !Array.isArray(row.stations)) merged.stations = { ...old.stations, ...row.stations }
  if (old.ui && row.ui) merged.ui = { ...old.ui, ...row.ui }
  return merged
}

export function mergeSystem(base, plan, { fromIds = (refs) => refs } = {}) {
  const system = structuredClone(base ?? {})
  system.kind = plan.kind ?? system.kind ?? "system"
  for (const [field, key] of Object.entries(KEYED)) {
    if (!(field in plan)) continue
    const rows = new Map((system[field] ?? []).map((row) => [row[key], row]))
    for (const input of plan[field] ?? []) {
      const { remove, ...row } = structuredClone(input)
      if (remove) { rows.delete(row[key]); continue }
      if (WITH_FROM.has(field) && row.from) row.from = fromIds(row.from)
      else delete row.from
      if (field === "doctypes") for (const station of Object.values(row.stations ?? {})) if (station.from) station.from = fromIds(station.from)
      rows.set(row[key], mergeRow(rows.get(row[key]), row))
    }
    system[field] = [...rows.values()]
  }
  if (plan.website) system.website = mergeWebsite(system.website, plan.website, { fromIds, adopt: plan.adoptMethod === true })
  if ("relatedness" in plan) {
    const rows = new Map((system.relatedness ?? []).map((row) => [[row.a, row.b].sort().join("|"), row]))
    for (const { remove, ...row } of plan.relatedness ?? []) { const id = [row.a, row.b].sort().join("|"); if (remove) rows.delete(id); else rows.set(id, row) }
    system.relatedness = [...rows.values()]
  }
  // What the user has now answered is no longer assumed or asked.
  for (const about of plan.resolved ?? []) for (const field of ["assumptions", "questions"]) if (system[field]) system[field] = system[field].filter((row) => row.about !== about)
  // An element the planner marks assumed is an assumption, owed review.
  const assumptions = new Map((system.assumptions ?? []).map((row) => [row.about, row]))
  const assume = (about, answer, because) => { if (!assumptions.has(about)) assumptions.set(about, { about, answer, because }) }
  for (const row of system.globals ?? []) if (row.basis === "assumed") assume(`globals.${row.part}`, row.answer, "Filled by Dysium where the description does not say")
  for (const doctype of system.doctypes ?? []) for (const [dimension, station] of Object.entries(doctype.stations ?? {})) if (station.basis === "assumed") assume(`doctypes.${doctype.id}.stations.${dimension}`, (station.answers ?? []).map((row) => row.response === "custom" ? row.detail : row.response).join(", ") || station.notNeeded || "not needed", "Filled by Dysium where the description does not say")
  for (const unit of system.units ?? []) for (const part of unit.assumed ?? []) assume(`units.${unit.id}.${part}`, summarise(part === "ui" ? unit.ui?.layout : part === "value" ? unit.value : unit[part]) ?? "filled", "Filled by Dysium where the description does not say")
  for (const page of system.pages ?? []) if (page.basis === "assumed") assume(`pages.${page.id}`, page.purpose ?? page.name, "Page chosen by Dysium from the category tree and the single source rule")
  for (const person of system.people ?? []) if (person.basis === "assumed") assume(`people.${person.id}`, person.name, "Filled by Dysium where the description does not say")
  if (system.website) for (const row of websiteAssumptions(system.website)) assume(row.about, row.answer, row.because)
  if (assumptions.size) system.assumptions = [...assumptions.values()]
  return system
}

function planCitations(plan) {
  const cites = []
  const cite = (from, label, path) => { for (const ref of from ?? []) cites.push({ ref, label, path }) }
  for (const row of plan.people ?? []) cite(row.from, `person ${row.name ?? row.id}`, `people.${row.id}`)
  for (const row of plan.globals ?? []) cite(row.from, `global ${row.part}`, `globals.${row.part}`)
  for (const row of plan.doctypes ?? []) {
    cite(row.from, `doctype ${row.name ?? row.id}`, `doctypes.${row.id}`)
    for (const [dimension, station] of Object.entries(row.stations ?? {})) cite(station.from, `${row.name ?? row.id} ${dimension}`, `doctypes.${row.id}.stations.${dimension}`)
  }
  for (const row of plan.units ?? []) cite(row.from, `unit ${row.name ?? row.id}`, `units.${row.id}`)
  for (const row of plan.pages ?? []) cite(row.from, `page ${row.name ?? row.id}`, `pages.${row.id}`)
  cites.push(...websiteCitations(plan.website))
  return cites
}

export function fillSystem(base, source, plan, { actor = "planning session", invocation = null } = {}) {
  if (!source?.exactText) throw new Error("The user's words must be a retained text source (product blueprint fill --request <file> retains them)")
  if (!plan?.reason) throw new Error("The plan needs a reason: what this fill plans, in a sentence")
  const changeId = safeId(plan.id ?? `system-${source.id}-r${base.revision + 1}`)
  const userAuthority = `${safeId(source.id)}.words`, planned = `${changeId}.planned`, provisional = `${changeId}.provisional`
  const items = blueprintSourceItems(source)
  // A sentence is cited by its number, a phrase of it, or the id the map
  // stores it under (so a row read back from the map fills again unchanged).
  const stored = new RegExp(`^${safeId(source.id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.s(\\d+)$`)
  const itemOf = (ref) => typeof ref === "number" || /^\d+$/.test(String(ref)) ? items[Number(ref) - 1] : stored.test(String(ref)) ? items[Number(String(ref).match(stored)[1]) - 1] : items.find((item) => item.text.includes(ref))
  const itemId = (item) => `${safeId(source.id)}.s${item.number}`
  // A sentence of other words this map already holds stays cited as it is: a
  // later correction adds its own words and never drops the earlier ones.
  const heldElsewhere = new Set((base.sourceItems ?? []).map((row) => row.id).filter((id) => !stored.test(id)))
  // Replanning: a map planned before the system builder (nodes, no system)
  // is planned again as a system. Each of its active nodes is carried by
  // named elements of the new system, or retired with the reason; nothing it
  // held is dropped without saying where it went. The user's words it was
  // planned from land again, sentence by sentence, on the system.
  const legacy = base.system ? [] : (base.nodes ?? []).filter((node) => node.lifecycle === "active" && !isBlueprintNode(node.id))
  const replanning = legacy.length > 0
  if (replanning) {
    const replaces = plan.replaces ?? {}
    const missing = legacy.filter((node) => !(node.id in replaces))
    if (missing.length) {
      const error = new Error(`This map was planned before the system builder: ${legacy.length} active node(s). A replan says, for each one, which system elements now carry it (replaces: { "<node id>": ["pages.<id>", "units.<id>", "doctypes.<id>"] }) or why it is retired (replaces: { "<node id>": { "retire": "<reason>" } }). Not yet accounted for:\n${missing.map((node) => `  ${node.id}: ${node.title}`).join("\n")}`)
      error.unaccounted = missing.map((node) => node.id); throw error
    }
    for (const id of Object.keys(replaces)) if (!legacy.some((node) => node.id === id)) throw new Error(`replaces names ${id}, which is not an active node of the map planned before the system builder`)
  }
  // A source the map already holds was covered when it was first filled; a
  // later fill against it (answering gaps, accepting the organisation) adds
  // no new sentences. A replan lands them again, on the system.
  const known = base.sources.some((row) => row.id === source.id)
  const fresh = !known || replanning
  const oldItems = new Map((base.sourceItems ?? []).map((row) => [row.id, row]))
  // A sentence the earlier plan read as context stays context unless the replan lands it.
  const oldContext = Object.fromEntries(replanning ? items.filter((item) => oldItems.get(itemId(item))?.classification === "context").map((item) => [String(item.number), oldItems.get(itemId(item)).rationale]) : [])
  const context = new Map(Object.entries(fresh ? { ...oldContext, ...(plan.context ?? {}) } : {}).map(([ref, why]) => [itemOf(ref), why]))
  if (context.has(undefined)) throw new Error("A context entry names a sentence that is not in the user's words")

  // Every sentence lands on an element of the blueprint or says why not.
  const landed = new Map()
  for (const { ref, label, path } of planCitations(plan)) {
    if (heldElsewhere.has(String(ref))) continue
    const item = itemOf(ref)
    if (!item) throw new Error(`${label} cites ${JSON.stringify(ref)}, which is not a sentence of ${source.id}`)
    landed.set(item, [...(landed.get(item) ?? []), { label, path }])
  }
  for (const item of landed.keys()) context.delete(item)
  const uncovered = fresh ? items.filter((item) => !context.has(item) && !landed.has(item)) : []
  if (uncovered.length) {
    const error = new Error(`${uncovered.length} sentence(s) of the user's words land on no doctype, unit, person, global or page, nor on the website's message, readers, claims, story, pages, blocks or threads, and are not marked context. Each one goes somewhere in the blueprint or says why not:\n${uncovered.map((item) => `  ${item.number}. ${item.text}`).join("\n")}`)
    error.uncovered = uncovered; throw error
  }

  const merged = mergeSystem(base.system, plan, { fromIds: (refs) => refs.map((ref) => heldElsewhere.has(String(ref)) ? String(ref) : itemId(itemOf(ref))) })
  // Removing an element takes what depended on it with it: stations leave the
  // units that owned them, exits and entries to a removed unit go, a page
  // drops a removed unit. Each consequence is listed in the result.
  const removed = Object.fromEntries(["doctypes", "units", "pages", "people"].map((field) => [field, (plan[field] ?? []).filter((row) => row.remove).map((row) => row.id)]))
  removed.website = Object.fromEntries(WEBSITE_LISTS.map((field) => [field, (plan.website?.[field] ?? []).filter((row) => row.remove).map((row) => row.id)]))
  const cascade = cascadeRemovals(merged, removed)
  const method = systemMethod()
  // Accepting the organisation: the derived categories and pages become the
  // map's own, each owed review as Dysium's choice (p10: the planner then
  // renames, moves or overrides them in a later fill).
  const system = plan.organise ? acceptOrganisation(cascade.system, method) : cascade.system
  const faults = validateSystem(system, method)
  if (faults.length) throw new Error(`The system plan does not hold together:\n${faults.slice(0, 20).map((row) => `  ${row.path}: ${row.message}`).join("\n")}`)
  // An element whose meaning now lives elsewhere says where (moves:
  // { "units.hero": ["website.blocks.opening"] }): the user's sentences that
  // landed on it land there, and its code is handed to what carries it now.
  const moves = plan.moves ?? {}
  for (const [path, to] of Object.entries(moves)) {
    if (!base.system || !systemPathExists(base.system, path)) throw new Error(`moves names ${path}, which is not in the blueprint being changed`)
    if (systemPathExists(system, path)) throw new Error(`moves says ${path} moved, and the plan does not remove it`)
    for (const next of to) if (!systemPathExists(system, next)) throw new Error(`moves.${path} names ${next}, which is not in the blueprint`)
  }
  // The node graph every other part of Dysium reads, compiled from the
  // system: each element added, changed or retired (lib/system-compile.mjs).
  const compiled = systemOperations(base, system, { sourceId: source.id, authorityId: planned, reason: plan.reason, targetId: plan.targetId ?? "app", source, moves: plan.moves ?? {} })
  // Each node of the earlier plan is retired with its successors, children
  // before their parents, and the edges between them go with them.
  const replaced = []
  if (replanning) {
    const depth = (node) => { let n = 0, at = node; while (at?.parentId) { n++; at = base.nodes.find((row) => row.id === at.parentId) } return n }
    for (const node of [...legacy].sort((a, b) => depth(b) - depth(a))) {
      const by = plan.replaces[node.id]
      const paths = Array.isArray(by) ? by : []
      for (const path of paths) if (!systemPathExists(system, path)) throw new Error(`replaces.${node.id} names ${path}, which is not in the system blueprint`)
      const successorIds = [...new Set(paths.map((path) => compiled.ids.get(path.split(".").slice(0, 2).join("."))).filter(Boolean))]
      const reason = Array.isArray(by) ? `Replanned into the system builder by ${changeId}: now ${paths.join(", ")}` : (typeof by?.retire === "string" && by.retire.trim()) || null
      if (!reason) throw new Error(`replaces.${node.id} needs system paths, or { "retire": "<reason>" }`)
      compiled.operations.push({ kind: "retire", nodeId: node.id, reason, authorityId: planned, successorIds })
      replaced.push({ nodeId: node.id, title: node.title, by: paths, successorIds, retired: !Array.isArray(by) ? reason : null })
    }
  }
  const nodesFor = (path) => { const [field, id] = String(path).split(".")
    if (field === "website") return websiteCarriers(system.website, path).map((row) => compiled.ids.get(row)).filter(Boolean)
    return ["doctypes", "units", "pages"].includes(field) ? [compiled.ids.get(`${field}.${id}`)].filter(Boolean) : [] }
  const coverageFor = (lands) => {
    const nodeIds = [...new Set(lands.flatMap(nodesFor))]
    return { coverage: nodeIds.map((nodeId) => ({ nodeId, clausePaths: ["contract.verification"], role: "implements" })),
      acceptanceCriterionIds: nodeIds.map(acceptanceOf) }
  }

  const requirements = !fresh ? [] : [...landed.entries()].sort((a, b) => a[0].number - b[0].number).map(([item, rows]) => ({
    id: `${safeId(source.id)}.r${item.number}`, revision: 1, description: item.text, anchors: [item.anchor], derivedFromRequirementIds: [], classification: "explicit",
    confidence: { level: "supported", because: `Planned into the system blueprint: ${rows.map((row) => row.label).join("; ")}` }, disposition: "implement", acceptanceStatus: "accepted",
    authorityIds: [planned], ...coverageFor([...new Set(rows.map((row) => row.path))]), reason: `Lands on ${rows.map((row) => row.label).join("; ")}`, lands: [...new Set(rows.map((row) => row.path))] }))
  // Requirements planned by earlier fills follow the system: what they land
  // on is re-read, and one whose every element was removed is now excluded by
  // this change, with the reason, so the user's sentence still says where it went.
  const followed = [], excludedItems = []
  // The earlier plan's requirements are superseded by the sentences landing
  // again: each names the requirements now carrying its sentences.
  // Those planned from other words follow their nodes to the successors, or
  // are excluded with the reason when their node was retired outright.
  if (replanning) for (const row of base.requirements ?? []) {
    if (row.lands || row.acceptanceStatus !== "accepted") continue
    if (row.anchors.some((anchor) => anchor.sourceId === source.id)) {
      const by = requirements.filter((next) => next.anchors.some((anchor) => row.anchors.some((old) => old.sourceId === anchor.sourceId && old.start <= anchor.start && anchor.end <= old.end))).map((next) => next.id)
      followed.push({ ...row, acceptanceStatus: "superseded", revision: (row.revision ?? 1) + 1, reason: `Replanned into the system builder by ${changeId}${by.length ? `: its sentences now land as ${by.join(", ")}` : ""}` })
      continue
    }
    const retiredHere = new Map(replaced.map((entry) => [entry.nodeId, entry]))
    if (!row.coverage.some((cover) => retiredHere.has(cover.nodeId))) continue
    const successors = [...new Set(row.coverage.flatMap((cover) => retiredHere.get(cover.nodeId)?.successorIds ?? [cover.nodeId]))]
      .filter((nodeId) => !retiredHere.has(nodeId))
    if (successors.length) {
      followed.push({ ...row, revision: (row.revision ?? 1) + 1, authorityIds: [...new Set([...row.authorityIds, planned])],
        coverage: successors.map((nodeId) => ({ nodeId, clausePaths: ["contract.verification"], role: "implements" })),
        acceptanceCriterionIds: successors.map(acceptanceOf),
        reason: `${row.reason ?? row.description}; carried by ${successors.join(", ")} after the replan ${changeId}` })
    } else {
      const reason = `What it covered was retired by the replan ${changeId}: ${row.coverage.map((cover) => retiredHere.get(cover.nodeId)?.retired).filter(Boolean).join("; ")}`
      followed.push({ ...row, revision: (row.revision ?? 1) + 1, disposition: "exclude", reason, authorityIds: [planned], coverage: [], acceptanceCriterionIds: [] })
      excludedItems.push(...(base.sourceCoverage ?? []).filter((cover) => cover.requirementIds.includes(row.id)).map((cover) => ({ ...cover, disposition: "excluded", reason })))
    }
  }
  for (const row of base.requirements ?? []) {
    if (replanning && !row.lands) continue
    if (!row.lands || row.acceptanceStatus !== "accepted" || row.disposition !== "implement") continue
    const lands = [...new Set(row.lands.flatMap((path) => systemPathExists(system, path) ? [path] : moves[path.split(".").slice(0, 2).join(".")] ?? moves[path] ?? []))]
    const next = { ...row, lands, ...coverageFor(lands) }
    if (!lands.length) {
      Object.assign(next, { disposition: "exclude", reason: `Everything it landed on was removed by ${changeId}: ${plan.reason}`, authorityIds: [planned], coverage: [], acceptanceCriterionIds: [], revision: row.revision + 1 })
      excludedItems.push(...(base.sourceCoverage ?? []).filter((cover) => cover.requirementIds.includes(row.id)).map((cover) => ({ ...cover, disposition: "excluded", reason: next.reason })))
    } else if (JSON.stringify(lands) === JSON.stringify(row.lands) && JSON.stringify(next.coverage) === JSON.stringify(row.coverage)) continue
    else Object.assign(next, { revision: row.revision + 1, authorityIds: [...new Set([...row.authorityIds, planned])] })
    followed.push(next)
  }
  const sourceItems = !fresh ? [] : items.filter((item) => !oldItems.has(itemId(item))).map((item) => ({ id: itemId(item), anchor: item.anchor, classification: context.has(item) ? "context" : "actionable",
    rationale: context.has(item) ? context.get(item) : `Sentence ${item.number} of the user's words` }))
  const sourceCoverage = !fresh ? [] : items.map((item) => ({ sourceItemId: itemId(item), requirementIds: landed.has(item) ? [`${safeId(source.id)}.r${item.number}`] : [],
    disposition: context.has(item) ? "context" : "covered", reason: context.has(item) ? context.get(item) : `Lands on ${landed.get(item).map((row) => row.label).join("; ")}` }))
  const hasAssumptions = (system.assumptions ?? []).length > 0
  const authorities = [
    ...(fresh ? [{ id: userAuthority, kind: "explicit", status: "accepted", sourceIds: [source.id], scope: { nodeIds: [], sections: ["*"] }, actor: "user", invocation: null,
      because: `The user's own words, retained as source ${source.id}`, role: "user-authorization", acceptedObjects: [], sourceAnchors: items.map((item) => item.anchor), derivedFromAuthorityIds: [] }] : []),
    { id: planned, kind: "derived", status: "accepted", sourceIds: [source.id], scope: { nodeIds: [], sections: ["*"] }, actor, invocation,
      because: `Planned from the user's words into the system blueprint: ${plan.reason}`, role: "derived-decision", acceptedObjects: [], sourceAnchors: [], derivedFromAuthorityIds: [userAuthority] },
    ...(hasAssumptions ? [{ id: provisional, kind: "assumed", status: "accepted", sourceIds: [source.id], scope: { nodeIds: [], sections: ["system"] }, actor, invocation,
      because: "What Dysium filled because it cannot stay blank; each assumption is owed to the user's review and is not the user's verdict", role: "derived-decision", acceptedObjects: [], sourceAnchors: [], derivedFromAuthorityIds: [userAuthority] }] : []),
  ]
  // Compared by hash, not by number: revision 3 was reworded twice after maps
  // were pinned to it, and a map on the earlier wording could not be filled.
  const adopt = !base.blueprint || blueprintMethod(base.blueprint.revision).kind !== "system-builder" || (plan.adoptMethod === true && base.blueprint.hash !== currentBlueprintMethodRef().hash)
  // Answers to an earlier method's questions belong to that method: a replan
  // that adopts the system builder supersedes them, and the system carries
  // what they decided.
  const supersededAnswers = replanning && adopt ? (base.decisions ?? []).filter((row) => row.blueprint && !["rejected", "superseded"].includes(row.status))
    .map((row) => ({ ...row, status: "superseded", revision: (row.revision ?? 1) + 1 })) : []
  const change = { id: changeId, baseRevision: base.revision, reason: plan.reason, sourceIds: [source.id], authorityIds: [planned], operations: compiled.operations,
    requirements: [...requirements, ...followed], sources: base.sources.some((row) => row.id === source.id) ? [] : [source], sourceItems, sourceCoverage: [...sourceCoverage, ...excludedItems], authorities, decisions: supersededAnswers, system, edges: compiled.edges,
    ...(adopt ? { blueprint: currentBlueprintMethodRef() } : {}) }
  const candidate = applyConceptualChange(base, change)
  if (plan.purpose && plan.purpose !== candidate.purpose) candidate.purpose = plan.purpose
  carryAcceptance(base, candidate, [planned, provisional])
  const issues = validateProductMap(candidate, { forPublication: true })
  return { candidate, change: candidate.change, items: fresh ? items.map(({ number, text }) => ({ number, text })) : [], landed: requirements.length, context: context.size, fresh,
    nodes: compiled.consequences, followed: cascade.followed, requirementsFollowed: followed.map((row) => ({ id: row.id, disposition: row.disposition, lands: row.lands })),
    provisional: system.assumptions ?? [], issues, report: systemReport(candidate), replaced }
}

function acceptOrganisation(system, method) {
  const relatedness = systemRelatedness(system, method)
  const categories = systemCategories(system, relatedness, method)
  const pages = systemPages(system, categories.categories, method)
  const next = structuredClone(system)
  if (categories.derived) next.categories = categories.categories.map(({ id, name, parentId, units }) => ({ id, name, parentId, units, because: "Grouped by flow relatedness (blueprint method revision 2)" }))
  if (pages.derived) {
    next.modules = pages.modules.map(({ id, name, purpose }) => ({ id, name, ...(purpose ? { purpose } : {}) }))
    next.pages = pages.pages.map(({ id, name, level, module, category, purpose, scope, home, layout, units }) => ({ id, name, ...(level ? { level } : {}), ...(module ? { module } : {}), ...(category ? { category } : {}), purpose, scope, home, ...(layout ? { layout } : {}), units, basis: "assumed" }))
    const assumptions = new Map((next.assumptions ?? []).map((row) => [row.about, row]))
    for (const page of next.pages) if (!assumptions.has(`pages.${page.id}`)) assumptions.set(`pages.${page.id}`, { about: `pages.${page.id}`, answer: `${page.name}: ${page.purpose}`, because: "Page chosen by Dysium from the category tree and the single source rule" })
    next.assumptions = [...assumptions.values()]
  }
  return next
}

// Acceptance sits outside the map's meaning: the planner accepts the whole
// new map; what an earlier authority accepted and this change left exactly
// as it was stays accepted by that authority, object by object.
function carryAcceptance(base, candidate, ownIds) {
  const mapRef = productObjectRef(candidate, "map", candidate.id)
  for (const row of candidate.authorities.filter((entry) => ownIds.includes(entry.id))) row.acceptedObjects = [mapRef]
  const before = new Map(acceptedKinds(base).map(([kind, id]) => { try { return [`${kind}:${id}`, productObjectRef(base, kind, id)] } catch { return [`${kind}:${id}`, null] } }))
  for (const [kind, id, authorityIds] of acceptedKinds(candidate)) {
    let ref; try { ref = productObjectRef(candidate, kind, id) } catch { continue }
    const old = before.get(`${kind}:${id}`)
    if (!old || old.semanticHash !== ref.semanticHash) continue
    for (const authorityId of authorityIds ?? []) {
      const authority = candidate.authorities.find((entry) => entry.id === authorityId)
      if (authority && !ownIds.includes(authority.id) && !authority.acceptedObjects.some((entry) => entry.kind === kind && entry.id === id && entry.semanticHash === ref.semanticHash)) authority.acceptedObjects.push(ref)
    }
  }
}

export { systemQuestions }

export { blueprintMethod }
