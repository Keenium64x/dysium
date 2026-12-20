// A website page built from its plan (desyium page make, page brief).
//
// The plan decides what a block says, how it conveys it, what it stands on,
// how it moves and how it meets its neighbours. This reads those decisions
// and the catalogue (blocks, primitives, recipes, connections, experiences)
// and writes the page: data, not markup. Where the plan has not decided, it
// chooses from the catalogue, gives the reason and names what it passed over,
// so the choice can be taken back in the plan. What no catalogue holds is the
// drawing: one component per block that shows something, owned by the project.

import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, relative, resolve } from "node:path"
import { resolveInside } from "./paths.mjs"
import { pageNeighbours } from "./website-blueprint.mjs"
import { webSlug } from "./website-compile.mjs"
import { compilePairConnectionSeed, resolvePairConnectionBrief } from "../assets/runtime/block-relationship-runtime.js"
import { surface } from "../assets/runtime/visual-surface-runtime.js"
import { seoRecord } from "./page-scaffold.mjs"
import { governing, readPrinciples } from "./principles.mjs"

const CATALOGUE = new URL("../catalogue/", import.meta.url)
const list = (value) => Array.isArray(value) ? value : []
const by = (rows) => new Map(list(rows).map((row) => [row.id, row]))
const words = (value) => `${value ?? ""}`.trim()
const same = (a, b) => words(a).toLowerCase().replace(/\W+/g, " ").trim() === words(b).toLowerCase().replace(/\W+/g, " ").trim()
const pascal = (value) => webSlug(value).split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join("")
const hash = (value) => createHash("sha256").update(value).digest("hex")
export const UNDRAWN = "data-to-draw"

let shelf = null
export function siteCatalogue() {
  if (!shelf) {
    const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, CATALOGUE), "utf8")), blocks = read("blocks"), components = read("components")
    shelf = { features: read("features").features, jobs: by(components.jobs), components: by(components.components), layouts: read("layouts").layouts, blocks: by(blocks.blocks), types: by(blocks.types), connections: by(read("connections").profiles), experiences: by(read("experiences").experiences), primitives: by(read("primitives").primitives), recipes: by(read("recipes").recipes) }
  }
  return shelf
}

// ---------------------------------------------------------------------------
// Which block tells it
// ---------------------------------------------------------------------------
const PICTURE = /portrait|picture|photo|screen|drawing|image|video|logo|map|diagram|scene|illustration|model/i
const STEPS = new Set(["how-it-works", "sequential-features", "timeline-history", "workflow-stepper", "sticky-scrollytelling"])
const LISTS = new Set(["capability-overview", "resource-discovery", "team", "values-principles", "product-grid", "faq", "customer-logo-wall", "use-case-chapter"])
const CLOSING = new Set(["final-cta", "primary-conversion", "contact-lead-form", "newsletter"])

function read(block) {
  const parts = list(block.content).filter((part) => words(part.says)), title = words(block.says) || words(block.message) || block.name
  const text = parts.filter((part) => !same(part.says, title) && !PICTURE.test(part.part) && !(block.action && same(part.says, block.action.label)))
  return { title, text, pictures: parts.filter((part) => PICTURE.test(part.part)) }
}

function chooseBlock(block, { first, previous, brand }) {
  const { text } = read(block), type = block.type, how = block.conveyed?.how, seen = words(block.design?.seen), figures = text.filter((part) => /\d/.test(part.says) && part.says.length < 40)
  const planned = words(block.design?.block)
  if (planned) return [planned, "the plan names it"]
  if (type === "global-navigation" || type === "footer") return [type === "footer" ? "site-footer" : "global-navigation", "it frames the page"]
  // A brand whose proof is things that can be looked at, not sourced numbers.
  const unproved = brand?.evidencePolicy === "artifact-only" && !figures.some((part) => part.proof)
  if (how === "count" && figures.length > 1 && !unproved) return ["proof-band", `${figures.length} figures make the point`]
  if (how === "compare" && text.length >= 2) return ["comparison", "two ways are read side by side"]
  if (how === "witness" && text.length) return ["testimonial", "someone else says it"]
  if (STEPS.has(type) && text.length >= 2 && !(seen && block.motion?.level === "scroll")) return ["how-it-works", `${text.length} steps in order`]
  if (block.energy !== "peak" && text.length >= (LISTS.has(type) || block.energy === "dense" ? 2 : 5)) return ["index-list", `${text.length} things of one kind`]
  if (seen && (block.energy === "peak" || block.motion?.level === "spatial" || (block.motion?.level === "scroll" && text.length >= 3))) return ["stage", "what is seen carries it"]
  if (how === "tell" && text.length >= 3) return ["how-it-works", `${text.length} steps in order`]
  if ((CLOSING.has(type) || block.leaves === "acting") && block.action && !seen) return ["action-band", "it asks for the step the page is for"]
  if (seen) return [first ? "hero-split" : "editorial-feature", previous === "editorial-feature" ? "words and picture, turned round from the block above" : "words and picture explain one idea"]
  return ["statement", "it is said, with nothing beside it"]
}

// Every page a visitor can open is in the header or behind its last entries: the
// seventh page of a site was simply missing from its navigation.
const openPages = (pages) => [...pages.values()].filter((page) => !page.landing && page.path && /^\/[^/:*[]+\/?$/.test(page.path) && page.nav !== false && page.id !== "missing-page").map((page) => ({ label: page.name, href: page.path }))
const chunks = (rows, size) => Array.from({ length: Math.ceil(rows.length / size) }, (_, at) => rows.slice(at * size, (at + 1) * size))
const destinationsOf = (pages) => { const open = openPages(pages)
  if (open.length <= 8) return open
  const beyond = chunks(open.slice(6), 8), names = ["More", "Also here"]
  if (beyond.length > 2) throw new Error(`${open.length} pages are asked to be in the navigation, and 22 is the most it holds. Set "nav": false on the ones reached from another page.`)
  return [...open.slice(0, 6), ...beyond.map((children, at) => ({ label: names[at], children }))] }

const figureOf = (says) => /[~<>+]?\s*[R$€£]?\s*\d[\d\s.,]*\s*(?:%|k|m|x|\+)?/i.exec(says)?.[0].trim() ?? says
function propsFor(as, block, { first, site, pages, turned }) {
  const { title, text } = read(block), headingLevel = first ? "h1" : "h2", [lead, ...others] = text, summary = lead?.says ?? (same(block.message, title) ? "" : words(block.message))
  const rows = (parts) => parts.map((part) => ({ title: part.part, text: part.says, ...(part.to && pages.get(part.to)?.path ? { href: pages.get(part.to).path } : {}) }))
  const facts = others.map((part) => part.says)
  return {
    "global-navigation": { props: { brandName: site, destinations: destinationsOf(pages), ...(block.action ? { actionLabel: block.action.label, actionHref: pages.get(block.action.to)?.path ?? "/" } : {}) } },
    "site-footer": { props: { brandName: site, summary } },
    "proof-band": { props: { eyebrow: "", title, items: text.map((part) => ({ value: figureOf(part.says), label: same(figureOf(part.says), part.says) ? part.part : words(part.says.replace(figureOf(part.says), "")) || part.part })) } },
    comparison: { props: { title, headingLevel, before: { title: text[0]?.part, text: text[0]?.says }, after: { title: text[1]?.part, text: text[1]?.says } }, facts: text.slice(2).map((part) => part.says) },
    testimonial: { props: { title, headingLevel, quote: lead?.says, who: others[0]?.says ?? lead?.part, role: others[1]?.says ?? "" } },
    "how-it-works": { props: { eyebrow: "", title, headingLevel, steps: text.map((part) => ({ title: part.part, description: part.says })) } },
    "index-list": { props: { title, headingLevel, items: rows(text) } },
    "action-band": { props: { title, summary, actionLabel: block.action?.label, actionHref: pages.get(block.action?.to)?.path ?? block.action?.to ?? "#" }, link: true },
    "hero-split": { props: { title, summary }, facts },
    "editorial-feature": { props: { title, body: summary, reversed: turned }, facts },
    stage: text.length >= 3 && ["scroll", "spatial"].includes(block.motion?.level) && !first ? { props: { title, headingLevel, side: turned ? "end" : "start", chapters: rows(text) } } : { props: { title, headingLevel, summary, side: turned ? "end" : "start" }, facts },
    statement: { props: { title, headingLevel, summary, points: rows(others) } },
  }[as] ?? { props: { title, summary }, facts }
}

// ---------------------------------------------------------------------------
// What it stands on: ground and primitives
// ---------------------------------------------------------------------------
const DARK = /night|dark|black|navy|ink|midnight|charcoal|pine|deep/i, LIGHT = /paper|light|white|parchment|cream|sand|linen|day/i
const groundOf = (block) => { const said = words(block.design?.ground); return DARK.test(said) ? "dark" : LIGHT.test(said) ? "light" : "theme" }
const ROLE = { foundation: ["tonal-radial", "atmospheric-field", "horizon-field", "tonal-linear"], lighting: ["focal-glow", "directional-beam", "edge-light"], structure: ["cartesian-grid", "parallel-lines", "concentric-rings", "perspective-grid", "polar-grid"], pattern: ["dot-matrix", "wave-lines", "diagonal-lines"], material: ["grain", "speckle"], transition: ["gradient-seam"], frame: ["corner-marks", "surface-frame"], mask: ["vignette-field"] }
const BUDGET = { peak: 3, steady: 1, quiet: 1, dense: 0 }

// One motif a page, so its blocks belong together and two pages do not share
// one look. Taken from the page itself, so a rebuild never reshuffles it.
const pick = (ids, key) => ids[Number.parseInt(hash(key).slice(0, 6), 16) % ids.length]

function chooseSurface(block, { page, threads, shelf, brand }) {
  const id = `${webSlug(page.id)}-${webSlug(block.id)}`, on = `[data-site-block='${block.id}']`, planned = list(block.design?.primitives)
  const make = (layers, concept) => surface({ id, on, layers, concept, edgeTreatment: "continuous" })
  const recipe = shelf.recipes.get(block.design?.recipe)
  if (recipe) return { value: surface({ ...recipe.recipe, id, on, edgeTreatment: "continuous" }), layers: recipe.requiredPrimitives, decided: recipe.name, because: "the plan names this recipe" }
  if (planned.length) return { value: make(planned.map((row) => typeof row === "string" ? row : [row.id, row.values ?? {}]), words(block.design?.why) || block.name), layers: planned.map((row) => row.id ?? row), decided: planned.map((row) => row.id ?? row).join(", "), because: "the plan names them" }
  if (block.frame) return { value: null, layers: [], decided: "none", because: "it frames the page" }
  const running = threads.find((thread) => list(thread.touches).some((row) => row.block === block.id) && /drawing|scene|canvas|camera|backdrop/i.test(thread.name))
  if (running) return { value: null, layers: [], decided: "none of its own", because: `"${running.name}" already runs behind it` }
  const roles = list(shelf.types.get(block.type)?.primitiveRoles).filter((role) => ROLE[role]), budget = Math.min(BUDGET[block.energy] ?? 1, brand?.primitives?.layerBudget ?? 3)
  const liked = (role) => { const preferred = ROLE[role].filter((id) => list(brand?.primitives?.preferred).includes(id)); return preferred.length ? preferred : ROLE[role] }
  const layers = roles.slice(0, budget).map((role) => pick(liked(role), `${page.id}:${role}`))
  if (!layers.length) return { value: null, layers: [], decided: "a plain ground", because: budget ? "its type asks for no field" : "it is dense, so nothing competes with the words" }
  return { value: make(layers, `${block.name}: ${roles.slice(0, budget).join(", ")}`), layers, decided: layers.join(", "), because: `${words(block.energy) || "steady"} block of type ${block.type}: ${roles.slice(0, budget).join(", ")}, from this page's motif${layers.some((id) => list(brand?.primitives?.preferred).includes(id)) ? " in the theme's own primitives" : ""}` }
}

// ---------------------------------------------------------------------------
// How it moves, and how it meets the next
// ---------------------------------------------------------------------------
// The markers an experience needs, and the blocks that carry them.
const CARRIES = { "entrance-hierarchy": null, "kinetic-headline": ["statement", "stage"], "pinned-chapter-story": ["stage"] }
function chooseMotion(block, as, { props, shelf }) {
  const level = block.motion?.level, planned = block.motion?.experienceId, record = shelf.experiences.get(planned)
  if (!level || level === "still" || block.frame) return { experience: null, decided: "still", because: level === "still" ? "the plan holds it still" : block.frame ? "it frames the page" : "no motion is planned" }
  const told = planned !== "pinned-chapter-story" || list(props.chapters).length > 1
  if (record && told && planned in CARRIES && (!CARRIES[planned] || CARRIES[planned].includes(as))) return { experience: planned, decided: record.name, because: "the plan names it" }
  if (record) return { experience: null, drawn: planned, decided: `${record.name}, in its drawing`, because: "what moves is what is drawn, so the drawing mounts it" }
  if (level === "scroll" && as === "stage" && list(props.chapters).length > 1) return { experience: "pinned-chapter-story", decided: "Pinned chapter story", because: "its chapters change one scene as the reader scrolls" }
  return { experience: "entrance-hierarchy", decided: "Entrance in reading order", because: `${level} motion with no experience named` }
}

const FLUSH = new Set(["flush"])
export function connectionContract(profile, from, to, id, shelf) {
  const type = (block) => shelf.types.get(block.type) ?? shelf.types.get("editorial-feature")
  const seed = compilePairConnectionSeed(type(from), type(to), { id, fromBlock: from.id, toBlock: to.id })
  const kind = profile.boundary ?? "flush", flush = FLUSH.has(kind)
  return { id, treatment: profile.treatment, mode: profile.id === "quiet-boundary" ? "quiet-boundary" : "edge-continuity", fromBlock: from.id, toBlock: to.id, fieldScope: flush ? "connected-pair" : "edge-bands", boundary: { kind },
    coordinateSpace: seed.coordinateSpace, edgeBands: seed.edgeBands, responsive: seed.responsive, reducedMotion: seed.reducedMotion, fallback: seed.fallback, ...(kind === "overlap" ? { overlap: { enabled: true, depth: 48, unit: "px" } } : {}) }
}

// What the connector system itself reads off two neighbours.
export function suggestConnection(from, to, shelf = siteCatalogue()) {
  const a = groundOf(from), b = groundOf(to)
  if (a !== b && [a, b].includes("dark")) return { id: a === "dark" ? "pine-to-parchment" : "parchment-to-pine", because: `the ground turns from ${a === "dark" ? "dark to light" : "light to dark"}` }
  const types = [from, to].map((block) => shelf.types.get(block.type))
  if (!types.every(Boolean)) return { id: "quiet-boundary", because: "one of them is not a catalogue block type" }
  const { fieldDecision } = resolvePairConnectionBrief(...types), treatment = compilePairConnectionSeed(...types).treatment
  return { id: fieldDecision.boundary === "quiet" ? "quiet-boundary" : shelf.connections.has(treatment) ? treatment : "same-material-continuity", because: `${types[0].id} releases ${fieldDecision.family}, and ${types[1].id} receives it` }
}

function chooseJoin(pair, { blocks, shelf }) {
  const from = blocks.get(pair.from), to = blocks.get(pair.to), id = pair.join?.id ?? `${pair.from}-to-${pair.to}`, planned = pair.join?.connection
  const suggested = suggestConnection(from, to, shelf), profile = shelf.connections.get(planned) ?? shelf.connections.get(planned === "custom" ? "quiet-boundary" : suggested.id)
  return { id, from: from.id, to: to.id, connection: profile.id, because: planned === "custom" ? `drawn by hand: ${pair.join.detail ?? "its own treatment"}` : planned ? words(pair.join.why) || "the plan names it" : suggested.because, decided: Boolean(planned), ...(planned === "custom" ? { drawn: pair.join.detail ?? true } : {}),
    contract: connectionContract(profile, from, to, id, shelf) }
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
const cutAtWord = (text, at) => text.length <= at ? text : text.slice(0, at + 1).replace(/[\s,;:.]+\S*$/, "")
// A block shows what it was given or refuses it: a list cut short in silence
// is a plan the page does not keep.
const BOUNDS = { steps: 6, chapters: 6, points: 6, facts: 6 }
const withinBounds = (block, as, props, facts) => {
  const over = Object.entries({ ...BOUNDS, items: as === "index-list" ? 12 : 6 }).find(([key, most]) => (key === "facts" ? facts : list(props[key])).length > most)
  if (over) throw new Error(`${block.name} has more ${over[0]} than one block shows (at most ${over[1]}). Split the block in the plan, or give the list its own page.`)
}
// What a search result and a shared link say. It is what the page itself says
// first, never its job in the plan: "Tell a stranger who the owner is" is an
// instruction to the builder, and the home page was titled with it.
const publicWords = (page, blocks, site) => {
  const opening = list(page.blocks).map((id) => blocks.get(id)).find((block) => block && !block.frame), { title, text } = opening ? read(opening) : { title: "", text: [] }
  const line = text.find((part) => words(part.says).split(" ").length >= 5)?.says, says = words(line) || words(opening?.message) || words(page.job), name = words(title) || page.name
  const message = words(opening?.message), description = says.length < 60 && message && !same(message, says) ? `${says.replace(/[.]$/, "")}. ${message}` : says
  const heading = name.replace(/[.]$/, ""), owner = site && !same(heading, site) ? ` | ${site}` : "", told = `${heading}: ${says.replace(/[.]$/, "")}`
  return { title: cutAtWord(page.landing && told.length <= 70 ? told : `${heading}${owner}`, 70), description: cutAtWord(description, 155) }
}
export const publicWordsOf = (website, pageId, site = "") => publicWords(by(website.pages).get(pageId), by(website.blocks), site)
export function resolveSitePage(website, pageId, { site = "", shelf = siteCatalogue(), brand = null } = {}) {
  const pages = by(website.pages), page = pages.get(pageId), blocks = by(website.blocks), threads = list(website.threads)
  if (!page) throw new Error(`The website plan has no page "${pageId}". It has: ${[...pages.keys()].join(", ")}.`)
  const rows = []; let previous = null, first = true, turned = false
  for (const block of list(page.blocks).map((id) => blocks.get(id)).filter(Boolean)) {
    const lead = first && !block.frame, [as, why] = chooseBlock(block, { first: lead, previous, brand })
    if (!shelf.blocks.has(as)) throw new Error(`${block.name}: no catalogue block is called "${as}". Choose one of ${[...shelf.blocks.keys()].join(", ")}, or add it.`)
    if (["stage", "editorial-feature"].includes(as)) turned = ["stage", "editorial-feature"].includes(previous) ? !turned : false
    const { props, facts = [], link: own } = propsFor(as, block, { first: lead, site: site || page.name, pages, turned }), ground = groundOf(block), field = chooseSurface(block, { page, threads, shelf, brand }), motion = chooseMotion(block, as, { props, shelf })
    withinBounds(block, as, props, facts)
    const seen = words(block.design?.seen) || read(block).pictures.map((part) => part.says).join("; "), action = block.action && !block.frame && !own ? { label: block.action.label, href: pages.get(block.action.to)?.path ?? block.action.to ?? "#" } : null
    rows.push({ id: block.id, name: block.name, as: block.frame ? (as === "site-footer" ? "footer" : "header") : "section", block: as, ground, energy: block.energy ?? "steady", props, facts, action, surface: field.value, layers: field.layers,
      motion: { experience: motion.experience }, seen: block.frame ? "" : seen, drawnMotion: motion.drawn ?? null,
      decisions: [{ about: "block", decided: as, because: why }, { about: "ground", decided: ground, because: words(block.design?.ground) || "the theme's own" }, { about: "field", decided: field.decided, because: field.because }, { about: "motion", decided: motion.decided, because: motion.because }] })
    if (!block.frame) { first = false; previous = as }
  }
  const joins = pageNeighbours(website, page).map((pair) => chooseJoin(pair, { blocks, shelf }))
  const head = { path: page.path ?? `/${webSlug(page.name)}`, ...publicWords(page, blocks, site) }
  return { id: page.id, name: page.name, ...head, seo: seoRecord({ ...head, routePath: head.path, site: site || null }), blocks: rows, joins }
}

// What the built page breaks of the principles it was handed, found in what
// the plan makes and not in what anybody says about it.
export function againstPrinciples(website, resolved, { brand = null } = {}) {
  const found = [], add = (from, rule, what) => found.push({ from, rule, what }), blocks = by(website.blocks), page = by(website.pages).get(resolved.id)
  const titles = resolved.blocks.filter((row) => row.props.headingLevel === "h1" || row.block === "hero-split")
  if (resolved.blocks.some((row) => row.as === "section") && titles.length !== 1) add("seo-structure", "Exactly one h1 per route", titles.length ? `${titles.map((row) => row.name).join(" and ")} are both the page's main heading` : `no block holds the page's main heading: ${resolved.blocks.find((row) => row.as === "section").name} opens it as ${resolved.blocks.find((row) => row.as === "section").block}, which has none`)
  if (!resolved.description) add("seo-structure", "Every indexable route states", "the page has no description")
  const twin = list(website.pages).find((row) => row.id !== page.id && resolved.description && same(publicWords(row, blocks, "").description, resolved.description))
  if (twin) add("seo-structure", "Two routes share", `${twin.name} has the same description`)
  for (const row of resolved.blocks) {
    const plan = blocks.get(row.id), budget = brand?.primitives?.layerBudget
    if (budget && row.layers.length > budget) add("primitives-surfaces", "The layer budget is exceeded", `${row.name} stands on ${row.layers.length} primitives; the theme allows ${budget}`)
    if (list(brand?.recipes?.avoid).includes(plan.design?.recipe)) add("tokens-theme", "Theme identity governs", `${row.name} uses ${plan.design.recipe}, which the theme avoids`)
    if (brand?.evidencePolicy === "artifact-only" && row.block === "proof-band" && !list(plan.content).some((part) => /\d/.test(part.says ?? "") && part.proof)) add("website-builder", "A claim is shown, not only said", `${row.name} counts figures with no proof named, and the brand has no sourced numbers`)
  }
  return found
}

// The facts that decide which rules a block is handed.
const factsOf = (row, plan, lead) => [...(lead ? ["opening"] : []), ...(row.layers.length ? ["layered"] : []), ...(row.motion.experience || row.drawnMotion ? ["moving"] : []), ...(row.block === "proof-band" || plan.conveyed?.how === "count" ? ["figures"] : [])]
const pageFields = (entry) => ({ id: entry.id, useWhen: entry.useWhen, avoidWhen: entry.avoidWhen })

// ---------------------------------------------------------------------------
// What the builder is handed: the meaning, the choices and what is left
// ---------------------------------------------------------------------------
export function sitePageBrief(website, pageId, { site = "", shelf = siteCatalogue(), only = null, brand = null, principles = readPrinciples() } = {}) {
  const page = by(website.pages).get(pageId), resolved = resolveSitePage(website, pageId, { site, shelf, brand }), opening = resolved.blocks.find((row) => row.as === "section")?.id, blocks = by(website.blocks), claims = by(website.claims)
  const short = (record, keys) => Object.fromEntries(["id", ...keys].map((key) => [key, record[key]]))
  return { page: { id: page.id, name: page.name, path: resolved.path, job: page.job, experience: page.experience ?? null, remembered: page.remembered ?? null, arrives: page.arrives, leaves: page.leaves, design: page.design ?? null },
    brand, rules: { page: governing("page", principles, { when: ["website"] }), everyBlock: governing("block", principles), ...(resolved.blocks.some((row) => row.seen) ? { whatYouDraw: governing("drawing", principles, { when: resolved.blocks.some((row) => row.drawnMotion) ? ["moving"] : [] }) } : {}) }, against: againstPrinciples(website, resolved, { brand }),
    pagePatterns: shelf.layouts.filter((entry) => entry.status === "ready" && !entry.fits && /landing|page|funnel|stack|gateway|grid/.test(entry.id) && !/shell|surface|row|rhythm/.test(entry.id)).map(pageFields),
    threads: list(website.threads).filter((row) => list(row.touches).some((touch) => list(page.blocks).includes(touch.block))).map((row) => ({ id: row.id, name: row.name, carries: row.carries, driver: row.driver, touches: list(row.touches).filter((touch) => list(page.blocks).includes(touch.block)) })),
    blocks: resolved.blocks.filter((row) => !only || row.id === only).map((row) => { const plan = blocks.get(row.id), type = shelf.types.get(plan.type), next = resolved.joins.find((join) => join.from === row.id), before = resolved.joins.find((join) => join.to === row.id), own = governing("block", principles, { when: factsOf(row, plan, row.id === opening), only: true })
      return { id: row.id, name: row.name, message: plan.message, says: plan.says, answers: plan.answers, claims: list(plan.claims).map((id) => claims.get(id)?.claim ?? id), conveyed: plan.conveyed ?? null, design: plan.design ?? null, motion: plan.motion ?? null, reads: list(plan.reads),
        chosen: row.decisions, draw: row.seen ? { file: `src/drawings/${pascal(row.id)}Seen.vue`, seen: row.seen, motion: row.drawnMotion ? short(shelf.experiences.get(row.drawnMotion), ["template", "mountExport", "anatomy", "reducedMotion", "performanceBudget", "cleanup", "fallback"]) : null } : null,
        joins: { above: before ? { from: before.from, connection: before.connection, because: before.because } : null, below: next ? { to: next.to, connection: next.connection, because: next.because } : null },
        ...(own.follow.length ? { rules: own } : {}),
        couldUse: { components: list(type?.componentRoles).map((role) => shelf.jobs.get(role)).filter((job) => job?.implementation).map((job) => ({ job: job.id, use: list(shelf.components.get(job.implementation)?.exports).map((entry) => entry.public) })),
          features: shelf.features.filter((entry) => ["ready", "ready-template"].includes(entry.status) && list(entry.blockTypes).includes(plan.type)).map((entry) => ({ id: entry.id, semanticJob: entry.semanticJob, motionOff: entry.motionOff, performance: entry.performance })),
          type: type ? short(type, ["job", "failureModes", "successMeasure"]) : null,
          primitives: list(type?.primitiveRoles).filter((role) => ROLE[role]).map((role) => ({ role, choose: ROLE[role].map((id) => ({ id, purpose: shelf.primitives.get(id)?.purpose })) })),
          recipes: plan.energy === "peak" ? [...shelf.recipes.values()].map((entry) => short(entry, ["useWhen", "avoidWhen", "requiredPrimitives"])) : [],
          experiences: [...shelf.experiences.values()].filter((entry) => list(entry.blockTypes).some((name) => `${plan.type}`.includes(name) || name.includes(`${plan.type}`))).map((entry) => short(entry, ["semanticJob", "when", "avoid"])),
          connections: next && !next.decided ? [...shelf.connections.values()].map((entry) => short(entry, ["useWhen", "avoidWhen"])) : [] } } }),
    change: "Change the plan, then run desyium page make again: design.block, design.ground, design.recipe or design.primitives, motion.experienceId, and a join's connection. The page file is never edited by hand." }
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------
// vite-ssg writes each page to a file before any browser runs it, so its title
// and description have to be said while it renders. It brings the head manager.
const prerendered = (root) => { try { const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")); return "vite-ssg" in { ...dependencies, ...devDependencies } } catch { return false } }
const header = "<!-- @generated by desyium from the website plan. Change the plan, then run: desyium page make"
export function buildSitePage({ projectRoot, config, website, pageId, site = "", brand = null, principles = readPrinciples() }) {
  const head = prerendered(projectRoot), shelf = siteCatalogue(), page = resolveSitePage(website, pageId, { site, shelf, brand }), folder = `${config.paths.source}/pages/${webSlug(page.id)}`, name = pascal(page.id)
  const file = (path) => resolveInside(projectRoot, path), drawn = page.blocks.filter((row) => row.seen).map((row) => ({ id: row.id, name: `${pascal(row.id)}Seen`, path: file(`${config.paths.source}/drawings/${pascal(row.id)}Seen.vue`), seen: row.seen, row }))
  const used = [...new Set(page.blocks.map((row) => row.block))].map((id) => shelf.blocks.get(id)), motions = [...new Set(page.blocks.map((row) => row.motion.experience).filter(Boolean))].map((id) => shelf.experiences.get(id))
  const data = { id: page.id, site, path: page.path, title: page.title, description: page.description, seo: page.seo, blocks: page.blocks.map(({ id, as, ground, energy, props, facts, action, surface: recipe, motion }) => ({ id, as, ground, energy, props, ...(facts.length ? { facts } : {}), ...(action ? { action } : {}), ...(recipe ? { surface: recipe } : {}), ...(motion.experience ? { motion } : {}) })), joins: page.joins.map(({ id, from, to, connection, contract }) => ({ id, from, to, connection, contract })) }
  const vue = `${header} ${page.id} -->
<script setup>
${head ? `import { useHead } from "@unhead/vue"\nimport { pageHead } from "@/desyium/page-head-runtime.js"\n` : ""}import SystemSitePage from "@/desyium/SystemSitePage.vue"
import { ${used.map((row) => row.public).sort().join(", ")} } from "@/desyium"
${motions.map((row) => `import { ${row.mountExport} } from "@/experiences/${row.id}.js"\n`).join("")}${drawn.map((row) => `import ${row.name} from "@/drawings/${row.name}.vue"\n`).join("")}import page from "./${webSlug(page.id)}.page.json"

const blocks = { ${page.blocks.map((row) => `${JSON.stringify(row.id)}: ${shelf.blocks.get(row.block).public}`).join(", ")} }
const motions = { ${motions.map((row) => `${JSON.stringify(row.id)}: ${row.mountExport}`).join(", ")} }
${head ? "\nuseHead(pageHead(page.seo))\n" : ""}</script>

<template>
  <SystemSitePage :page="page" :blocks="blocks" :motions="motions">
${drawn.map((row) => `    <template #${row.id}><${row.name} /></template>`).join("\n")}
  </SystemSitePage>
</template>
`
  for (const entry of drawn) entry.text = toDraw(entry, governing("drawing", principles, { when: entry.row.drawnMotion ? ["moving"] : [] }))
  return { page, data, vue, drawn, rules: governing("page", principles, { when: ["website"] }), against: againstPrinciples(website, page, { brand }), blocks: used.map((row) => row.id), components: [...new Set(used.flatMap((row) => list(row.components)))], primitives: [...new Set(["solid-field", ...page.blocks.flatMap((row) => row.layers), ...used.flatMap((row) => list(row.primitives))])], experiences: motions,
    files: [[file(`${folder}/${webSlug(page.id)}.page.json`), `${JSON.stringify(data, null, 2)}\n`], [file(`${folder}/${name}Page.vue`), vue]] }
}

const toDraw = (entry, rules) => `<script setup>
// Yours to draw: ${entry.row.name}.
// What is seen: ${entry.seen.replace(/\s+/g, " ")}
${entry.row.drawnMotion ? `// It moves with the catalogue's ${entry.row.drawnMotion}: desyium experience apply ${entry.row.drawnMotion} --target "[data-site-block='${entry.id}']"\n` : ""}// Read the whole block first: desyium page brief <page> --block ${entry.id}
// Held to:
${rules.follow.map((row) => `//   ${row.rule}`).join("\n")}
${rules.refuse.map((row) => `//   Refuse: ${row.rule}`).join("\n")}
// Remove ${UNDRAWN} once it is drawn. Until then the page check lists it.
</script>

<template>
  <figure class="to-draw" ${UNDRAWN} role="img" aria-label="${entry.seen.replace(/"/g, "'").replace(/\s+/g, " ")}"><figcaption>${entry.seen.replace(/[<>{}]/g, "").replace(/\s+/g, " ")}</figcaption></figure>
</template>

<style scoped>
.to-draw { display: grid; min-height: min(52vh, 30rem); margin: 0; padding: var(--spacing-m); place-items: end start; border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-card); color: var(--theme-text-muted); }
figcaption { max-width: 34ch; font-size: var(--font-size--1); }
</style>
`

// What the plan makes is written again each time; what a person finishes
// (a drawing, a unit) is started once and never touched after.
export async function writeSitePage(built) {
  const put = async (path, text) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, text, "utf8") }
  for (const [path] of built.files) if (path.endsWith(".vue") && existsSync(path) && !readFileSync(path, "utf8").startsWith("<!-- @generated by desyium")) throw new Error(`${path} is hand-written. Move it aside first.`)
  for (const [path, text] of built.files) await put(path, text)
  const started = []; for (const entry of built.drawn) if (!existsSync(entry.path)) { await put(entry.path, entry.text); started.push(entry.id) }
  return started
}

// A page is right when it is what its plan builds and every picture is drawn.
// The name a site was made with, kept in its pages so a later make or check
// asks for nothing the project already knows.
export function siteNameOf(projectRoot, config) {
  const folder = resolve(projectRoot, config.paths.source, "pages")
  for (const name of existsSync(folder) ? readdirSync(folder) : []) { const path = resolve(folder, name, `${name}.page.json`); if (existsSync(path)) { const { site } = JSON.parse(readFileSync(path, "utf8")); if (site) return site } }
  return null
}
export function checkSitePage(projectRoot, built) {
  const here = (path) => relative(projectRoot, path), errors = []
  for (const [path, text] of built.files) if (!existsSync(path)) errors.push(`${here(path)} is missing: run desyium page make ${built.page.id}`); else if (readFileSync(path, "utf8") !== text) errors.push(`${here(path)} is not what the plan builds: run desyium page make ${built.page.id}`)
  const undrawn = built.drawn.filter((entry) => !existsSync(entry.path) || readFileSync(entry.path, "utf8").includes(built.kind === "app" ? "data-to-build " : `${UNDRAWN} `)).map((entry) => ({ block: entry.id, file: here(entry.path), seen: entry.seen }))
  for (const row of list(built.against)) errors.push(`against ${row.from}, "${row.rule}": ${row.what}`)
  return { errors, undrawn }
}

// ---------------------------------------------------------------------------
// One record of a page
// ---------------------------------------------------------------------------
// Everything that used to read .desyium/pages/<id>.json (the readiness chain,
// the context packet, the design review, the doctor) reads a planned page in
// the same shape, so a page has one record whichever command made it.
export function pageRecordFromPlan(website, pageId, { revision = null, ...options } = {}) {
  const shelf = options.shelf ?? siteCatalogue(), page = by(website.pages).get(pageId), plans = by(website.blocks), readers = by(website.readers)
  let resolved = null, errors = []
  try { resolved = resolveSitePage(website, pageId, { ...options, shelf }); errors = againstPrinciples(website, resolved, options).map((row) => `${pageId}: ${row.what} (${row.from})`) } catch (error) { errors = [`${pageId}: ${error.message}`] }
  const blocks = list(resolved?.blocks).map((row, index) => { const plan = plans.get(row.id), type = shelf.types.get(plan.type)
    return { order: index + 1, id: row.id, type: plan.type, builtAs: row.block, job: plan.message ?? type?.job ?? row.name, says: plan.says ?? null, incomingState: plan.arrives ?? null, outgoingState: plan.leaves ?? null, contentContract: list(plan.content).map((part) => part.part), componentJobs: list(type?.componentRoles), primitiveRoles: list(type?.primitiveRoles), primitives: row.layers,
      motionContract: { mode: row.motion.experience || row.drawnMotion ? "experience" : "still", experienceId: row.motion.experience ?? row.drawnMotion }, handoffTo: resolved.blocks[index + 1]?.id ?? null } })
  return { source: "website-plan", revision, id: page.id, purpose: page.job, audience: list(page.readers).map((id) => readers.get(id)?.name ?? id).join(", "), primaryAction: page.action?.label ?? page.actionNone ?? null, route: { path: resolved?.path ?? page.path }, seoMetadata: resolved?.seo ?? null, blocks,
    connections: list(resolved?.joins).map(({ from, to, connection, because, decided }) => ({ from, to, connection, because, decided })), selections: { components: [...new Set(blocks.flatMap((row) => list(shelf.blocks.get(row.builtAs)?.components)))].sort(), primitives: [...new Set(blocks.flatMap((row) => row.primitives))].sort(), experiences: [...new Set(blocks.map((row) => row.motionContract.experienceId).filter(Boolean))].sort() }, gaps: [], errors }
}

// Pages planned before the website plan come into it whole: what each block is
// for, what the reader holds before and after it, and how neighbours meet. What
// the older record never asked (the claim, the words, why) is left for the plan
// to ask, so nothing is invented and nothing is dropped.
export function websiteFromPageRecords(records) {
  const slug = (value) => webSlug(value) || "reader", readers = new Map(), pages = [], blocks = [], joins = [], { connections, types } = siteCatalogue()
  for (const record of records) {
    const reader = slug(`${record.audience ?? "visitor"}`.split(/\s+/).slice(0, 4).join(" ")), rows = list(record.blocks).map((row) => ({ row, id: `${record.id}-${row.type}${list(record.blocks).filter((other) => other.type === row.type && other.order < row.order).length || ""}` }))
    if (!readers.has(reader)) readers.set(reader, { id: reader, name: words(record.audience) || "Visitor", primary: readers.size === 0, basis: "assumed" })
    pages.push({ id: record.id, name: record.id === "home" ? "Home" : record.id.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" "), path: record.route?.path ?? (record.id === "home" ? "/" : `/${record.id}`), job: record.purpose, readers: [reader], landing: record.id === "home", blocks: rows.map(({ id }) => id), ...(record.primaryAction && !/^TODO/.test(record.primaryAction) ? { action: { label: record.primaryAction, to: record.id } } : {}), basis: "assumed" })
    for (const { row, id } of rows) { const frame = ["global-navigation", "footer"].includes(row.type)
      blocks.push({ id, name: row.type.split("-").map((word, index) => index ? word : word[0].toUpperCase() + word.slice(1)).join(" "), type: types.has(row.type) ? row.type : "custom", ...(frame ? { frame: true } : {}), message: row.job, removed: row.outgoingState ? `The reader would not get to: ${row.outgoingState}` : undefined, content: list(row.contentContract).map((part) => ({ part, status: "to-make" })), ...(row.motionContract?.experienceId ? { motion: { level: "micro", experienceId: row.motionContract.experienceId } } : {}), ...(row.surfaceContract?.recipeId ? { design: { recipe: row.surfaceContract.recipeId } } : {}), basis: "assumed" }) }
    for (const edge of list(record.connectionContract?.contracts)) { const from = rows.find(({ row }) => row.order === edge.fromBlockOrder), to = rows.find(({ row }) => row.order === edge.toBlockOrder)
      if (from && to && !from.row.type.match(/navigation/) && to.row.type !== "footer") joins.push({ id: `${from.id}-to-${to.id}`, from: from.id, to: to.id, page: record.id, hands: edge.relationship?.fromOutgoingState ?? from.row.outgoingState, picksUp: edge.relationship?.toIncomingState ?? to.row.incomingState, ...(connections.has(edge.treatment) ? { connection: edge.treatment } : edge.mode === "quiet-boundary" ? { connection: "quiet-boundary" } : {}) }) }
  }
  return { readers: [...readers.values()], pages, blocks: blocks.map((row) => JSON.parse(JSON.stringify(row))), joins }
}
