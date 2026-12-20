// The website blueprint: how a website is planned, beside the system builder
// and in the same map. the owner, 2026-12-19: "With websites it's not about data
// it's about the message and everything flows from that ... the meaning blocks
// hold, like the message they convey and how, and the purpose of the block and
// how the block connects up and down with other blocks, and the design of the
// block and the motion of the block ... then a page consideration is what flow
// of blocks do you want, what experience are you after and how to convey it."
//
// The method is catalogue/website-method/<revision>.json. A project's
// blueprint keeps one set of people and global parts (brand, UI, typography);
// its `website` section holds, in planning order:
//   message   the one thing to believe, the action, what is never said
//   readers   who arrives, from where, what they believe, want and doubt
//   claims    what the message rests on, each with the seven answers and proof
//   story     the moments the claims are told in
//   pages     one job each: arriving and leaving state, experience, action,
//             exits, and the ordered blocks
//   blocks    one communication job each: what it answers, says, shows, how it
//             looks and moves, and how it holds in every reading
//   joins     the handoff between two neighbouring blocks
//   threads   what runs through several blocks or pages, with its one driver
//
// Everything else is computed here, pure: the belief curve of a page, its skim
// line, its rhythm, the neighbours that owe a join, which claims are delivered
// and proved, which pages can be reached, and the gaps. Nothing here writes.

import { suggestConnection } from "./site-build.mjs"
import { readFileSync, readdirSync } from "node:fs"
import { createHash } from "node:crypto"
import { explorationState } from "./system-explore.mjs"

const CATALOGUE = new URL("../catalogue/", import.meta.url)
const METHOD_DIR = new URL("website-method/", CATALOGUE)
const releasedHashes = JSON.parse(readFileSync(new URL("released.json", METHOD_DIR), "utf8")).hashes
const methods = new Map()
const list = (value) => Array.isArray(value) ? value : []
const text = (value) => typeof value === "string" && value.trim().length > 0
const by = (rows) => new Map(list(rows).map((row) => [row.id, row]))

export function websiteMethod(revision = null) {
  const available = readdirSync(METHOD_DIR).filter((name) => /^\d+\.json$/.test(name)).map((name) => Number(name.slice(0, -5))).sort((a, b) => a - b)
  const selected = revision ?? available.at(-1)
  if (!available.includes(selected)) throw new Error(`Website method revision ${selected} does not exist`)
  if (!methods.has(selected)) {
    const method = JSON.parse(readFileSync(new URL(`${selected}.json`, METHOD_DIR), "utf8"))
    methods.set(selected, Object.freeze({ ...method, ref: { id: method.id, revision: method.revision, hash: releasedHashes[selected] ?? createHash("sha256").update(JSON.stringify(method)).digest("hex") } }))
  }
  return methods.get(selected)
}

// The catalogue a website chooses from: block types, the treatments of a join
// and the motion experiences (catalogue/blocks, connections, experiences).
let vocabulary = null
export function websiteVocabulary() {
  if (!vocabulary) {
    const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, CATALOGUE), "utf8"))
    vocabulary = { types: by(read("blocks").types), connections: by(read("connections").profiles), experiences: by(read("experiences").experiences) }
  }
  return vocabulary
}

export const WEBSITE_LISTS = Object.freeze(["readers", "claims", "pages", "blocks", "joins", "threads"])

// A path into the website section: website.message, website.story or
// website.<list>.<id>.
export function websitePathExists(website, path) {
  const [, field, id] = String(path).split(".")
  if (!website) return false
  if (["message", "story"].includes(field)) return Boolean(website[field])
  return WEBSITE_LISTS.includes(field) && list(website[field]).some((row) => row.id === id)
}

// ---------------------------------------------------------------------------
// Structure: every reference resolves.
// ---------------------------------------------------------------------------
export function validateWebsite(website, system = {}) {
  const issues = [], push = (path, message) => issues.push({ code: "INCOMPLETE_CONTRACT", path: `system.website.${path}`, message })
  if (!website) return issues
  let method
  try { method = websiteMethod(website.method?.revision ?? null) } catch (error) { push("method", error.message); return issues }
  if (website.method && website.method.hash !== method.ref.hash) push("method", `Website method revision ${method.revision} does not match the pinned hash`)
  for (const field of WEBSITE_LISTS) {
    const seen = new Set()
    for (const row of list(website[field])) { if (seen.has(row.id)) push(`${field}.${row.id}`, `${field} ${row.id} appears twice`); seen.add(row.id) }
  }
  const ids = Object.fromEntries(WEBSITE_LISTS.map((field) => [field, new Set(list(website[field]).map((row) => row.id))]))
  const needs = (path, refs, field, label) => { for (const ref of list(refs)) if (!ids[field].has(ref)) push(path, `names unknown ${label} ${ref}`) }
  const { types, connections, experiences } = websiteVocabulary()
  const people = new Set(list(system.people).map((row) => row.id)), doubts = new Set(), moments = new Set()
  if (website.message?.mode && !method.modes.some((row) => row.id === website.message.mode)) push("message.mode", `${website.message.mode} is not a mode of the method (${method.modes.map((row) => row.id).join(", ")})`)
  for (const reader of list(website.readers)) {
    if (reader.person && !people.has(reader.person)) push(`readers.${reader.id}.person`, `names ${reader.person}, who is not one of the project's people`)
    for (const doubt of list(reader.doubts)) { const key = `${reader.id}.${doubt.id}`; if (doubts.has(key)) push(`readers.${reader.id}.doubts`, `doubt ${doubt.id} appears twice`); doubts.add(key) }
  }
  for (const claim of list(website.claims)) {
    needs(`claims.${claim.id}.needs`, claim.needs, "claims", "claim"); needs(`claims.${claim.id}.readers`, claim.readers, "readers", "reader")
  }
  const order = new Map(), circular = new Set()
  const depth = (id, trail = []) => {
    if (trail.includes(id)) { if (!circular.has(id)) push(`claims.${id}.needs`, `claims need each other in a circle: ${[...trail.slice(trail.indexOf(id)), id].join(" → ")}`); trail.forEach((row) => circular.add(row)); return 0 }
    if (!order.has(id)) order.set(id, 1 + Math.max(0, ...list(list(website.claims).find((row) => row.id === id)?.needs).map((next) => depth(next, [...trail, id]))))
    return order.get(id)
  }
  for (const claim of list(website.claims)) depth(claim.id)
  for (const moment of list(website.story?.moments)) {
    if (moments.has(moment.id)) push(`story.${moment.id}`, `moment ${moment.id} appears twice`)
    moments.add(moment.id); needs(`story.${moment.id}`, moment.claims, "claims", "claim")
  }
  for (const page of list(website.pages)) {
    const at = `pages.${page.id}`
    needs(`${at}.readers`, page.readers, "readers", "reader"); needs(`${at}.home`, page.home, "claims", "claim"); needs(`${at}.blocks`, page.blocks, "blocks", "block")
    needs(`${at}.exits`, list(page.exits).map((row) => row.to), "pages", "page")
    for (const id of list(page.moments)) if (!moments.has(id)) push(`${at}.moments`, `names unknown moment ${id}`)
    if (new Set(list(page.blocks)).size !== list(page.blocks).length) push(`${at}.blocks`, "places the same block twice")
  }
  const proofs = new Set(list(website.claims).flatMap((claim) => list(claim.proof).map((row) => `${claim.id}.${row.id}`)))
  for (const block of list(website.blocks)) {
    const at = `blocks.${block.id}`
    if (block.type && block.type !== "custom" && !types.has(block.type)) push(`${at}.type`, `${block.type} is not a block type of the catalogue (desyium list block-types), or custom`)
    needs(`${at}.claims`, block.claims, "claims", "claim"); needs(`${at}.links`, block.links, "pages", "page")
    for (const ref of list(block.doubts)) if (!doubts.has(ref)) push(`${at}.doubts`, `answers unknown doubt ${ref} (written <reader>.<doubt>)`)
    for (const part of list(block.content)) if (part.proof && !proofs.has(part.proof)) push(`${at}.content`, `shows unknown proof ${part.proof} (written <claim>.<proof>)`)
    if (block.motion?.experienceId && !experiences.has(block.motion.experienceId)) push(`${at}.motion`, `${block.motion.experienceId} is not a registered experience (desyium experience find)`)
    // What a choice rests on: a claim, a reader, one of their doubts, or a thread.
    for (const part of ["conveyed", "design", "motion"]) for (const ref of list(block[part]?.because)) if (!ids.claims.has(ref) && !ids.readers.has(ref) && !doubts.has(ref) && !ids.threads.has(ref) && !moments.has(ref)) push(`${at}.${part}`, `rests on ${ref}, which is no claim, reader, doubt, moment or thread`)
  }
  const pairs = new Set()
  for (const join of list(website.joins)) {
    needs(`joins.${join.id}`, [join.from, join.to], "blocks", "block"); needs(`joins.${join.id}`, join.page ? [join.page] : [], "pages", "page")
    if (join.connection && join.connection !== "custom" && !connections.has(join.connection)) push(`joins.${join.id}`, `${join.connection} is not a connection of the catalogue (${[...connections.keys()].join(", ")}), or custom`)
    const key = `${join.page ?? "*"}|${join.from}|${join.to}`
    if (pairs.has(key)) push(`joins.${join.id}`, `${join.from} to ${join.to} is joined twice`); pairs.add(key)
  }
  for (const thread of list(website.threads)) needs(`threads.${thread.id}`, list(thread.touches).map((row) => row.block), "blocks", "block")
  return issues
}

// ---------------------------------------------------------------------------
// Derived.
// ---------------------------------------------------------------------------
const plainWords = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

// The neighbours of a page: each pair of blocks that follow one another. The
// frame (navigation, footer, rail) surrounds the page and owes no join.
export function pageNeighbours(website, page) {
  const blocks = by(website.blocks), flow = list(page.blocks).map((id) => blocks.get(id)).filter((row) => row && !row.frame)
  return flow.slice(1).map((block, index) => {
    const from = flow[index].id, to = block.id
    const rows = list(website.joins).filter((row) => row.from === from && row.to === to)
    return { page: page.id, from, to, join: rows.find((row) => row.page === page.id) ?? rows.find((row) => !row.page) ?? null }
  })
}

function suggestJoin(from, to) {
  if (!from || !to) return "quiet-boundary, unless the handoff itself carries meaning"
  const { id, because } = suggestConnection(from, to)
  return `${id}, because ${because}; unless the handoff itself carries another meaning`
}

export function websitePage(website, page, method) {
  const blocks = by(website.blocks), stage = new Map(method.stages.map((row, index) => [row.id, index]))
  const placed = list(page.blocks).map((id) => blocks.get(id)).filter(Boolean), flow = placed.filter((row) => !row.frame)
  const findings = [], find = (step, about, textValue) => findings.push({ step, about: `${page.id}.${about}`, page: page.id, text: `${page.name}: ${textValue}` })
  const title = (id) => method.stages.find((row) => row.id === id)?.title.toLowerCase() ?? id
  // The belief curve: where the reader stands after each block, and the
  // places a block asks for a state the page has not earned yet.
  let reached = stage.get(page.arrives) ?? null
  const curve = []
  for (const block of flow) {
    const from = stage.get(block.arrives) ?? null, to = stage.get(block.leaves) ?? null
    const jump = reached !== null && from !== null && from > reached
    if (jump) find("flow", `jump.${block.id}`, `"${block.name}" expects a reader who is ${title(block.arrives)}, and the page has only made them ${method.stages[reached].title.toLowerCase()} by then`)
    if (from !== null && to !== null && to < from) find("flow", `loses.${block.id}`, `"${block.name}" leaves the reader less convinced than it found them (${title(block.arrives)} to ${title(block.leaves)})`)
    if (to !== null) reached = Math.max(reached ?? to, to)
    curve.push({ block: block.id, from, to, reached, jump })
  }
  const target = stage.get(page.leaves) ?? null
  if (flow.length && target !== null && reached !== null && reached < target) find("flow", "short", `is meant to leave the reader ${title(page.leaves)}, and its blocks only take them to ${method.stages[reached].title.toLowerCase()}`)
  // Rhythm: where the page raises its voice, and where it lets go.
  flow.forEach((block, index) => {
    const next = flow[index + 1]
    if (!next) return
    if (block.energy === "peak" && next.energy === "peak") find("flow", `rhythm.${block.id}`, `"${block.name}" and "${next.name}" are both peaks, side by side, so neither is one`)
    if (block.energy === "dense" && next.energy === "dense") find("flow", `rhythm.${block.id}`, `"${block.name}" and "${next.name}" are both dense, with nothing between them to breathe`)
    const look = plainWords(block.design?.composition)
    if (look && look === plainWords(next.design?.composition)) find("blocks", `same.${block.id}`, `"${block.name}" and "${next.name}" are composed the same way, side by side`)
  })
  const paced = flow.filter((row) => row.energy)
  if (flow.length >= method.page.quietFrom && paced.length === flow.length && !flow.some((row) => row.energy === "quiet") && !text(page.rhythmWhy)) find("flow", "quiet", `has ${flow.length} blocks and no quiet one`)
  const signatures = placed.filter((row) => row.motion?.signature)
  if (signatures.length > method.page.maxSignatures) find("motion", "signatures", `has ${signatures.length} signature moments (${signatures.map((row) => row.name).join(", ")}); ${method.page.maxSignatures} at most, or none of them is one`)
  // Alive and visual: a page of several blocks answers the reader's scroll, and
  // is mostly seen. Restraint is a choice too, so it is said on the page.
  if (flow.length >= method.page.aliveFrom && !text(page.restraint)) {
    const decided = flow.filter((row) => row.motion?.level), wordsOnly = flow.filter((row) => !text(row.design?.seen) && text(row.design?.seenNone))
    if (decided.length === flow.length && !flow.some((row) => ["scroll", "spatial"].includes(row.motion.level))) find("motion", "still", `has ${flow.length} blocks and nothing answers the reader's scroll: plan what it drives, or say why the page is still`)
    if (wordsOnly.length / flow.length > method.page.wordsAbove) find("blocks", "words", `is words alone in ${wordsOnly.length} of ${flow.length} blocks: show something, or say why it is read and not seen`)
  }
  // The same words twice in a row of headlines, and a block that does nothing
  // for the message.
  const said = new Map()
  for (const block of flow) {
    const words = plainWords(block.says)
    if (words && said.has(words)) find("blocks", `repeat.${block.id}`, `"${block.name}" says the same headline as "${said.get(words)}"`)
    if (words) said.set(words, block.name)
    if (!list(block.claims).length && !list(block.doubts).length && !block.action) find("flow", `idle.${block.id}`, `"${block.name}" delivers no claim, answers no doubt and carries no action, so it should go`)
  }
  // A claim told before the claim it rests on.
  const told = new Map(); flow.forEach((block, index) => { for (const id of list(block.claims)) if (!told.has(id)) told.set(id, index) })
  const claims = by(website.claims)
  for (const [id, at] of told) for (const need of list(claims.get(id)?.needs)) if (told.has(need) && told.get(need) > at) find("flow", `order.${id}`, `tells "${claims.get(id).claim}" before "${claims.get(need).claim}", which it rests on`)
  return { flow: flow.map((row) => row.id), frame: placed.filter((row) => row.frame).map((row) => row.id), curve, reached: reached === null ? null : method.stages[reached].id,
    skim: flow.map((row) => ({ block: row.id, says: row.says ?? null })), signatures: signatures.map((row) => row.id), neighbours: pageNeighbours(website, page), findings }
}

// The pages a reader can get to from the landing page by what the pages, their
// blocks and the frame link to.
export function websiteReach(website) {
  const pages = list(website.pages), blocks = by(website.blocks), known = by(pages)
  const start = pages.find((row) => row.landing) ?? pages[0]
  const links = new Map(pages.map((page) => [page.id, new Set([...list(page.exits).map((row) => row.to), page.action?.to, ...list(page.blocks).flatMap((id) => [blocks.get(id)?.action?.to, ...list(blocks.get(id)?.links)])].filter((id) => known.has(id) && id !== page.id))]))
  const reached = new Map(start ? [[start.id, 0]] : []), queue = start ? [start.id] : []
  while (queue.length) { const at = queue.shift(); for (const to of links.get(at) ?? []) if (!reached.has(to)) { reached.set(to, reached.get(at) + 1); queue.push(to) } }
  return { start: start?.id ?? null, links: pages.map((page) => ({ page: page.id, to: [...links.get(page.id)], clicks: reached.get(page.id) ?? null })), unreached: pages.filter((page) => !page.unlisted && !reached.has(page.id)).map((page) => page.id) }
}

// Pages that are one page in other colours: the same kinds of block, in the
// same order, moving the same way. Each later page names the earlier ones it
// repeats; a page meant to be the same says why on its experience.
export function websiteAlike(website, method) {
  const blocks = by(website.blocks), seen = [], findings = []
  for (const page of list(website.pages)) {
    const shape = list(page.blocks).map((id) => blocks.get(id)).filter((row) => row && !row.frame).map((row) => [row.type, row.motion?.level, row.motion?.experienceId].join("|"))
    if (shape.length < 2) continue
    const same = seen.filter((row) => common(row.shape, shape) / Math.max(row.shape.length, shape.length) >= method.page.sameFrom)
    if (same.length && !text(page.experience?.sameWhy)) findings.push({ step: "site-pages", about: `${page.id}.alike`, page: page.id, with: same.map((row) => row.page.id),
      text: `${page.name}: has the same blocks, in the same order, moving the same way as ${same.map((row) => row.page.name).join(", ")}. In other colours that is one page: give it an experience of its own, or say why it is the same` })
    seen.push({ page, shape })
  }
  return findings
}
// The longest run of blocks two pages share in the same order.
function common(a, b) {
  const row = new Array(b.length + 1).fill(0)
  for (const x of a) { let diagonal = 0; for (let j = 1; j <= b.length; j += 1) { const above = row[j]; row[j] = x === b[j - 1] ? diagonal + 1 : Math.max(row[j], row[j - 1]); diagonal = above } }
  return row[b.length]
}

const walkState = (page, method) => explorationState({ exploration: list(page.rounds).length ? { rounds: page.rounds } : null }, { exploration: { maxChallengeRounds: method.maxWalkRounds } })
const WALK_LABEL = { unexplored: "not walked", drafted: "not walked yet", challenged: "walked, another walk owed", settled: "settled" }

// ---------------------------------------------------------------------------
// Gaps: what a website plan still owes, step by step.
// ---------------------------------------------------------------------------
export function websiteGaps(website, method, derived) {
  const gaps = [], add = (step, about, textValue, resolve = "decide", extra = {}) => gaps.push({ id: `${step}:website.${about}`, step, about: `website.${about}`, text: textValue, resolve, ...extra })
  const need = (row, label, at, step, parts) => { for (const [part, words, resolve] of parts) { const value = row[part]; if (Array.isArray(value) ? !value.length : typeof value === "object" && value ? false : !text(value)) add(step, `${at}.${part}`, `${label}: ${words}`, resolve) } }
  const message = website.message ?? {}
  if (!text(message.statement)) add("message", "message.statement", "What is the one thing someone should believe after seeing this website?", "ask")
  if (!text(message.action)) add("message", "message.action", "What should someone do once they believe it?", "ask")
  if (!text(message.mode)) add("message", "message.mode", `The kind of website is not chosen (${method.modes.map((row) => row.id).join(", ")})`)
  else if (!list(message.beat).length) add("message", "message.beat", `The site is planned as ${message.mode}, and no other kind was weighed against it`)
  const readers = list(website.readers), claims = list(website.claims), pages = list(website.pages), blocks = list(website.blocks)
  if (!readers.length) add("readers", "readers", "Who is this website for, and where do they come from?", "ask")
  else if (!readers.some((row) => row.primary)) add("readers", "readers.primary", "No reader is marked as the one the site is for first")
  for (const reader of readers) {
    const at = `readers.${reader.id}`
    // The user knows who reads their site; a reader Dysium made up is asked
    // about before a message, a page or a word rests on them.
    if (reader.basis === "assumed") add("readers", `${at}.exists`, `${reader.name} is not in your words. Is this someone the website is for?`, "ask", { why: `${pages.filter((page) => list(page.readers).includes(reader.id)).length} page(s) and ${claims.filter((claim) => list(claim.readers).includes(reader.id)).length} claim(s) rest on them` })
    need(reader, reader.name, at, "readers", [["arrivesFrom", "where they come from is not said", "assume-or-ask"], ["device", "what they read it on is not said", "assume-or-ask"], ["time", "how much time they give it is not said", "assume-or-ask"],
      ["wants", "what they came for is not said", "assume-or-ask"], ["before", "what they believe before is not said", "assume-or-ask"], ["after", "what they should believe after is not said"], ["doubts", "no doubt is named, and everyone has one", "assume-or-ask"]])
    for (const doubt of list(reader.doubts)) if (!text(doubt.letStand) && !blocks.some((block) => list(block.doubts).includes(`${reader.id}.${doubt.id}`))) add("claims", `${at}.doubts.${doubt.id}`, `${reader.name} doubts "${doubt.doubt}" and no block answers it`)
  }
  if (!claims.length) add("claims", "claims", "The message rests on no claims yet: what has to be true for it to be believed?")
  else if (!claims.some((row) => row.main)) add("claims", "claims.main", "No claim is marked main: which ones does the message stand or fall on?")
  const titled = Object.fromEntries(method.questions.map((row) => [row.id, row.title.toLowerCase().replace(/\?$/, "")]))
  for (const claim of claims) {
    const at = `claims.${claim.id}`, label = `"${claim.claim}"`
    if (claim.main) {
      need(claim, label, at, "claims", method.questions.filter((row) => row.id !== "proof").map((row) => [row.id, `${titled[row.id]} is not answered`, "assume-or-ask"]))
      if (!list(claim.proof).length) add("claims", `${at}.proof`, `${label}: what proves it is not answered`, "ask")
      if (!blocks.some((block) => list(block.claims).includes(claim.id))) add("flow", `${at}.delivered`, `${label} is a main claim and no block delivers it`)
      const homes = pages.filter((page) => list(page.home).includes(claim.id))
      if (pages.length && !homes.length) add("site-pages", `${at}.home`, `${label} has no page that argues it in full`)
      if (homes.length > 1) add("site-pages", `${at}.homes`, `${label} is argued in full on ${homes.map((page) => page.name).join(" and ")}: one page owns it and the rest point there`)
      if (list(website.story?.moments).length && !list(website.story.moments).some((row) => list(row.claims).includes(claim.id))) add("story", `${at}.told`, `${label} is never told in the story`)
    }
    for (const proof of list(claim.proof)) {
      if (proof.status === "needed") add("claims", `${at}.proof.${proof.id}`, proof.askUser ?? `${label} needs proof only you can give: ${proof.what}`, "ask")
      else if (!proof.status) add("claims", `${at}.proof.${proof.id}`, `${label}: whether the proof "${proof.what}" exists is not said`, "assume-or-ask")
      else if (blocks.length && claim.main && !blocks.some((block) => list(block.content).some((part) => part.proof === `${claim.id}.${proof.id}`))) add("blocks", `${at}.shown.${proof.id}`, `The proof "${proof.what}" for ${label} is in no block's content`)
    }
    // Told, not shown: every block that delivers the claim only says it.
    const delivering = blocks.filter((block) => list(block.claims).includes(claim.id) && block.conveyed?.how)
    if (claim.main && delivering.length && delivering.every((block) => !method.conveyances.find((row) => row.id === block.conveyed.how)?.shows)) add("blocks", `${at}.only-said`, `${label} is only ever said, by ${delivering.map((block) => block.name).join(", ")}; something should show it`)
  }
  const story = website.story ?? {}, moments = list(story.moments)
  if (!moments.length) add("story", "story", "The story is not told yet: the moments from arriving to acting, each a question in the reader's mind")
  else {
    if (!text(story.model)) add("story", "story.model", "The story model is not named")
    if (!list(story.beat).length) add("story", "story.beat", "No other order of telling was weighed against this one")
    for (const moment of moments) {
      need(moment, `Moment ${moment.question ?? moment.id}`, `story.${moment.id}`, "story", [["question", "the question in the reader's mind is not said"], ["answer", "the answer it gets is not said"], ["feeling", "how it should feel is not said"]])
      if (pages.length && !pages.some((page) => list(page.moments).includes(moment.id))) add("site-pages", `story.${moment.id}.page`, `The moment "${moment.question ?? moment.id}" is on no page`)
    }
    const told = new Map(); moments.forEach((moment, index) => { for (const id of list(moment.claims)) if (!told.has(id)) told.set(id, index) })
    for (const claim of claims) for (const id of list(claim.needs)) if (told.has(claim.id) && told.has(id) && told.get(id) > told.get(claim.id)) add("story", `story.order.${claim.id}`, `The story tells "${claim.claim}" before "${claims.find((row) => row.id === id)?.claim}", which it rests on`)
  }
  if (!pages.length) add("site-pages", "pages", "No page is planned (desyium list page-sets shows which pages each kind of site needs)")
  else if (pages.length > 1 && !pages.some((row) => row.landing)) add("site-pages", "pages.landing", "No page is marked as the one readers land on first")
  for (const page of pages) {
    const at = `pages.${page.id}`
    need(page, page.name, at, "site-pages", [["job", "its one job is not said"], ["path", "its address is not decided"], ["readers", "who it is for is not said"], ["arrives", "the state readers arrive in is not said"], ["leaves", "the state they should leave in is not said"], ["remembered", "the one thing remembered is not said"]])
    if (!text(page.experience?.feeling)) add("site-pages", `${at}.experience`, `${page.name}: the experience it is after is not said`)
    else {
      if (!text(page.experience.how)) add("site-pages", `${at}.experience.how`, `${page.name}: how the experience "${page.experience.feeling}" is conveyed is not said`)
      if (!list(page.experience.beat).length) add("site-pages", `${at}.experience.beat`, `${page.name}: no other experience was weighed against this one`)
    }
    if (!page.action && !text(page.actionNone)) add("site-pages", `${at}.action`, `${page.name}: what the reader should do is not said`)
    if (!list(page.exits).length && !text(page.exitsNone)) add("site-pages", `${at}.exits`, `${page.name} leads nowhere`)
    if (!list(page.blocks).length) add("flow", `${at}.blocks`, `${page.name} has no blocks yet`)
    for (const row of derived.pages.get(page.id).neighbours) {
      const name = (id) => blocks.find((block) => block.id === id)?.name ?? id, between = `${name(row.from)} → ${name(row.to)}`
      if (!row.join) { add("joins", `${at}.joins.${row.from}.${row.to}`, `${page.name}: ${between} is not joined: what is handed down, what is picked up and how`, "decide", { suggestion: suggestJoin(blocks.find((block) => block.id === row.from), blocks.find((block) => block.id === row.to)) }); continue }
    }
    if (!list(page.rounds).some((round) => round.kind === "challenge" && round.by) && list(page.blocks).length) add("walk", `${at}.walk`, `${page.name} has not been walked by anyone yet`, "explore")
    else if (list(page.blocks).length) {
      const state = walkState(page, method), open = list(page.rounds).flatMap((round) => list(round.findings)).filter((finding) => (finding.outcome ?? "open") === "open")
      for (const finding of open.filter((row) => text(row.askUser))) add("walk", `${at}.walk.${finding.id}`, `${page.name}: ${finding.askUser}`, "ask", { why: finding.text })
      const unasked = open.filter((row) => !text(row.askUser)).length
      if (unasked) add("walk", `${at}.walk.open`, `${page.name}: ${unasked} finding(s) from a walk are not answered`, "explore")
      else if (!open.length && state.state === "drafted") add("walk", `${at}.walk`, `${page.name} has only been walked by its own planner`, "explore")
      else if (!open.length && state.state === "challenged") add("walk", `${at}.walk.again`, `${page.name}: the last walk found something, so another is owed until one finds nothing new`, "explore")
    }
  }
  for (const block of blocks) {
    const at = `blocks.${block.id}`, label = block.name
    if (!pages.some((page) => list(page.blocks).includes(block.id))) add("flow", `${at}.page`, `${label} is on no page`)
    need(block, label, at, "flow", [["type", "its type is not chosen from the catalogue"], ["removed", "what would be lost without it is not said"], ...(block.frame ? [] : [["answers", "the question it answers is not said"], ["arrives", "the state it meets the reader in is not said"], ["leaves", "the state it leaves them in is not said"], ["energy", "its energy is not said"]])])
    if (!block.frame) need(block, label, at, "blocks", [["message", "its message is not said"]])
    if (!block.frame && !text(block.says) && !text(block.saysNone)) add("blocks", `${at}.says`, `${label}: its headline is not written in real words`)
    if (!list(block.content).length) add("blocks", `${at}.content`, `${label}: its content is not listed in reading order`)
    for (const part of list(block.content)) if (part.status === "needed") add("blocks", `${at}.content.${plainWords(part.part).replaceAll(" ", "-")}`, `${label} needs content only you can give: ${part.part}`, "ask")
    if (!block.action && !text(block.actionNone)) add("blocks", `${at}.action`, `${label}: its action is not said, nor that it has none`)
    // The three choices that make a block: how it conveys, looks and moves.
    // Each rests on something the plan holds and names what it beat.
    for (const [part, words, value, step] of [["conveyed", "how it conveys its message", block.conveyed?.how, "blocks"], ["design", "its design", block.design?.composition, "blocks"], ["motion", "its motion", block.motion?.level, "motion"]]) {
      if (block.frame && part === "conveyed") continue
      if (!text(value)) { add(step, `${at}.${part}`, `${label}: ${words} is not decided`); continue }
      const row = block[part]
      if (!list(row.because).length && !text(row.why)) add(step, `${at}.${part}.because`, `${label}: ${words} rests on no claim, reader or doubt`)
      if (!list(row.beat).length && !(part === "motion" && row.level === "still")) add(step, `${at}.${part}.beat`, `${label}: ${words} names nothing it beat`)
    }
    if (block.design?.composition) need(block.design, label, `${at}.design`, "blocks", [["grid", "its place on the grid is not said"], ["ground", "the ground it stands on is not said"], ["first", "what the eye goes to first is not said"]])
    if (!block.frame && block.design?.composition && !text(block.design.seen) && !text(block.design.seenNone)) add("blocks", `${at}.design.seen`, `${label}: what is seen in it, rather than read, is not said, nor why it is words alone`)
    const motion = block.motion
    if (motion && motion.level !== "still") {
      if (!text(motion.tells)) add("motion", `${at}.motion.tells`, `${label} moves, and what the motion tells is not said`)
      if (!text(motion.reduced)) add("motion", `${at}.motion.reduced`, `${label} moves, and its still form is not said`)
      if (["scroll", "spatial"].includes(motion.level) && !motion.experienceId && !text(motion.detail)) add("motion", `${at}.motion.experience`, `${label}: no registered experience is named, nor the gap it fills`)
    }
    for (const read of method.reads) {
      const row = list(block.reads).find((entry) => entry.kind === read.id)
      if (!text(row?.handling) && !text(row?.none)) add("blocks", `${at}.reads.${read.id}`, `${label}, ${read.title.toLowerCase()}: ${read.asks}`)
    }
  }
  const neighbours = new Set([...derived.pages.values()].flatMap((page) => page.neighbours.map((row) => `${row.from}|${row.to}`)))
  for (const join of list(website.joins)) {
    const name = (id) => blocks.find((block) => block.id === id)?.name ?? id, label = `${name(join.from)} → ${name(join.to)}`
    if (!neighbours.has(`${join.from}|${join.to}`)) add("joins", `joins.${join.id}.stale`, `${label} are no longer neighbours on any page: move or remove the join`)
    need(join, label, `joins.${join.id}`, "joins", [["hands", "what the block above hands down is not said"], ["picksUp", "what the block below picks up is not said"], ["connection", "its treatment is not chosen from the catalogue"], ["why", "why this treatment is not said"], ["beat", "its treatment names nothing it beat"], ["phone", "its form on a phone is not said"]])
    if (join.connection && join.connection !== "quiet-boundary" && !text(join.still)) add("joins", `joins.${join.id}.still`, `${label}: its form without motion is not said`)
  }
  for (const thread of list(website.threads)) need(thread, thread.name, `threads.${thread.id}`, "motion", [["carries", "what it carries through the pages is not said"], ["driver", "what drives it is not said"], ["touches", "which blocks it runs through is not said"], ["why", "why it is worth a running thread is not said"], ["beat", "it names nothing it beat"], ["phone", "its form on a phone is not said"], ["still", "its form without motion is not said"]])
  for (const page of derived.pages.values()) for (const row of page.findings) add(row.step, `rule.${row.about}`, row.text)
  for (const id of derived.reach.unreached) add("site-pages", `pages.${id}.reach`, `${pages.find((page) => page.id === id).name} cannot be reached from the page readers land on`)
  // A skimmer's first screen: the landing page opens on the message.
  const landing = pages.find((page) => page.id === derived.reach.start), first = blocks.find((block) => block.id === derived.pages.get(landing?.id)?.flow[0])
  if (first && claims.some((claim) => claim.main) && !list(first.claims).some((id) => claims.find((claim) => claim.id === id)?.main)) add("flow", `pages.${landing.id}.opening`, `${landing.name} opens with "${first.name}", which delivers no main claim: someone who leaves after one screen never meets the message`)
  return gaps
}

// ---------------------------------------------------------------------------
// The report the views and commands read.
// ---------------------------------------------------------------------------
export function websiteReport(website, system = {}, { settled = new Set() } = {}) {
  const method = websiteMethod(website.method?.revision ?? null)
  const derived = { pages: new Map(list(website.pages).map((page) => [page.id, websitePage(website, page, method)])), reach: websiteReach(website) }
  for (const row of websiteAlike(website, method)) derived.pages.get(row.page).findings.push(row)
  const gaps = websiteGaps(website, method, derived).filter((row) => !settled.has(row.about))
  const at = (step) => gaps.filter((row) => row.step === step), open = (step, prefix) => at(step).some((row) => row.about === prefix || row.about.startsWith(`${prefix}.`))
  const tally = (step, field) => [list(website[field]).filter((row) => !open(step, `website.${field}.${row.id}`)).length, list(website[field]).length]
  const pairs = [...derived.pages.values()].flatMap((page) => page.neighbours), moments = list(website.story?.moments)
  const pagesDone = (step) => list(website.pages).filter((page) => !open(step, `website.pages.${page.id}`) && !at(step).some((row) => row.about.startsWith(`website.rule.${page.id}.`))).length
  const counts = {
    message: [3 - Math.min(3, at("message").length), 3], readers: tally("readers", "readers"), claims: tally("claims", "claims"),
    story: [moments.filter((row) => !open("story", `website.story.${row.id}`)).length, moments.length],
    "site-pages": [pagesDone("site-pages"), list(website.pages).length], flow: [pagesDone("flow"), list(website.pages).length], blocks: tally("blocks", "blocks"),
    joins: [pairs.filter((row) => row.join && !open("joins", `website.joins.${row.join.id}`)).length, pairs.length],
    motion: tally("motion", "blocks"), walk: [list(website.pages).filter((page) => walkState(page, method).state === "settled").length, list(website.pages).length],
  }
  const title = (id) => method.stages.find((row) => row.id === id)?.title ?? null
  const pages = list(website.pages).map((page) => {
    const state = walkState(page, method)
    return { ...page, ...derived.pages.get(page.id), reachedTitle: title(derived.pages.get(page.id).reached), clicks: derived.reach.links.find((row) => row.page === page.id)?.clicks ?? null,
      walk: { ...state, label: state.settledBy ? `settled by ${state.settledBy}` : WALK_LABEL[state.state] } }
  })
  const blocks = list(website.blocks).map((block) => ({ ...block, pages: list(website.pages).filter((page) => list(page.blocks).includes(block.id)).map((page) => page.id),
    threads: list(website.threads).filter((thread) => list(thread.touches).some((row) => row.block === block.id)).map((thread) => ({ id: thread.id, name: thread.name, does: thread.touches.find((row) => row.block === block.id).does ?? null })) }))
  const claims = list(website.claims).map((claim) => ({ ...claim, deliveredBy: blocks.filter((block) => list(block.claims).includes(claim.id)).map((block) => block.id), home: list(website.pages).filter((page) => list(page.home).includes(claim.id)).map((page) => page.id) }))
  const { types, connections, experiences } = websiteVocabulary()
  const brief = (rows, keys) => Object.fromEntries([...rows].map(([id, row]) => [id, keys.map((key) => row[key]).find(text) ?? id]))
  const used = (rows, ids) => [...rows].filter(([id]) => ids.has(id))
  return { method: { ...method.ref, kind: method.kind, stages: method.stages, conveyances: method.conveyances, energies: method.energies, motionLevels: method.motionLevels, reads: method.reads, questions: method.questions, modes: method.modes, page: method.page, settles: method.settles, join: method.join, thread: method.thread, block: method.block },
    steps: method.steps, counts, gaps, message: website.message ?? {}, readers: list(website.readers), claims, story: { ...(website.story ?? {}), moments }, pages, blocks, joins: list(website.joins), threads: list(website.threads), reach: derived.reach,
    catalogue: { types: brief(used(types, new Set(blocks.map((row) => row.type))), ["job"]), connections: brief(used(connections, new Set(list(website.joins).map((row) => row.connection))), ["purpose"]), experiences: brief(used(experiences, new Set(blocks.map((row) => row.motion?.experienceId))), ["job", "purpose", "semanticJob"]) } }
}

// ---------------------------------------------------------------------------
// Merge, citations and removals for a fill.
// ---------------------------------------------------------------------------
const mergeDeep = (old, next) => {
  if (!old || Array.isArray(next) || typeof next !== "object" || next === null || typeof old !== "object" || Array.isArray(old)) return next
  const merged = { ...old }
  for (const [key, value] of Object.entries(next)) if (value === null) delete merged[key]; else merged[key] = mergeDeep(old[key], value)
  return merged
}
const CITED = new Set(["readers", "claims", "pages", "blocks", "threads"])

export function mergeWebsite(base, plan, { fromIds = (refs) => refs, adopt = false } = {}) {
  const website = structuredClone(base ?? {})
  if (!website.method || adopt) website.method = { ...websiteMethod().ref }
  const cited = (row) => { if (row.from) row.from = fromIds(row.from); return row }
  if (plan.message) website.message = mergeDeep(website.message, cited(structuredClone(plan.message)))
  if (plan.story) {
    const { moments, ...story } = cited(structuredClone(plan.story))
    website.story = { ...mergeDeep(website.story, story) }
    if (moments) website.story.moments = moments
  }
  for (const field of WEBSITE_LISTS) {
    if (!(field in plan)) continue
    const rows = new Map(list(website[field]).map((row) => [row.id, row]))
    for (const input of list(plan[field])) {
      const { remove, ...row } = structuredClone(input)
      if (remove) { rows.delete(row.id); continue }
      rows.set(row.id, mergeDeep(rows.get(row.id), CITED.has(field) ? cited(row) : row))
    }
    website[field] = [...rows.values()]
  }
  return website
}

export function websiteCitations(plan) {
  const cites = [], cite = (from, label, path) => { for (const ref of list(from)) cites.push({ ref, label, path }) }
  cite(plan?.message?.from, "the message", "website.message"); cite(plan?.story?.from, "the story", "website.story")
  for (const [field, label] of [["readers", "reader"], ["claims", "claim"], ["pages", "website page"], ["blocks", "block"], ["threads", "running thread"]]) for (const row of list(plan?.[field])) cite(row.from, `${label} ${row.name ?? row.claim ?? row.id}`, `website.${field}.${row.id}`)
  return cites
}

export function websiteAssumptions(website) {
  const rows = [], add = (about, answer) => rows.push({ about, answer: String(answer), because: "Filled by Dysium where the description does not say" })
  const shown = (value) => typeof value === "string" ? value : Array.isArray(value) ? value.map((row) => typeof row === "string" ? row : row.doubt ?? row.what ?? row.part ?? row.option ?? row.id ?? "").filter(Boolean).join("; ") || "filled" : value?.composition ?? value?.how ?? value?.level ?? value?.feeling ?? "filled"
  if (website.message?.basis === "assumed") add("website.message", website.message.statement ?? "filled")
  for (const field of ["claims", "pages", "blocks", "threads"]) for (const row of list(website[field])) if (row.basis === "assumed") add(`website.${field}.${row.id}`, row.claim ?? row.job ?? row.message ?? row.carries ?? row.name)
  for (const field of ["readers", "claims", "pages", "blocks"]) for (const row of list(website[field])) for (const part of list(row.assumed)) add(`website.${field}.${row.id}.${part}`, shown(row[part]))
  return rows
}

// Removing an element takes what rested on it: a removed block leaves its
// pages, joins and threads; a removed claim leaves the blocks, moments and
// pages that carried it; a removed page leaves the links to it.
export function cascadeWebsite(website, removed) {
  const next = structuredClone(website), followed = []
  const gone = Object.fromEntries(WEBSITE_LISTS.map((field) => [field, new Set(list(removed[field]))]))
  const drop = (row, key, test, path, because) => { const before = list(row[key]), kept = before.filter((entry) => !test(entry)); if (kept.length !== before.length) { followed.push({ path: `website.${path}.${key}`, because, removed: before.filter(test).map((entry) => typeof entry === "string" ? entry : entry.to ?? entry.block ?? entry.id) }); row[key] = kept } }
  for (const page of list(next.pages)) {
    drop(page, "blocks", (id) => gone.blocks.has(id), `pages.${page.id}`, "held a removed block"); drop(page, "readers", (id) => gone.readers.has(id), `pages.${page.id}`, "was for a removed reader")
    drop(page, "home", (id) => gone.claims.has(id), `pages.${page.id}`, "argued a removed claim"); drop(page, "exits", (row) => gone.pages.has(row.to), `pages.${page.id}`, "led to a removed page")
  }
  for (const block of list(next.blocks)) {
    drop(block, "links", (id) => gone.pages.has(id), `blocks.${block.id}`, "linked to a removed page")
    drop(block, "claims", (id) => gone.claims.has(id), `blocks.${block.id}`, "delivered a removed claim"); drop(block, "doubts", (ref) => gone.readers.has(ref.split(".")[0]), `blocks.${block.id}`, "answered a removed reader's doubt")
    for (const part of ["conveyed", "design", "motion"]) if (block[part]?.because) drop(block[part], "because", (ref) => gone.claims.has(ref) || gone.readers.has(ref.split(".")[0]) || gone.threads.has(ref), `blocks.${block.id}.${part}`, "rested on a removed element")
    drop(block, "content", (part) => part.proof && gone.claims.has(part.proof.split(".")[0]), `blocks.${block.id}`, "showed the proof of a removed claim")
  }
  for (const row of [...list(next.pages), ...list(next.blocks)]) if (row.action?.to && gone.pages.has(row.action.to)) { followed.push({ path: `website.${row.blocks ? "pages" : "blocks"}.${row.id}.action`, because: "led to a removed page", removed: [row.action.to] }); delete row.action }
  for (const claim of list(next.claims)) { drop(claim, "needs", (id) => gone.claims.has(id), `claims.${claim.id}`, "rested on a removed claim"); drop(claim, "readers", (id) => gone.readers.has(id), `claims.${claim.id}`, "was for a removed reader") }
  for (const moment of list(next.story?.moments)) drop(moment, "claims", (id) => gone.claims.has(id), `story.${moment.id}`, "told a removed claim")
  const dead = list(next.joins).filter((row) => gone.blocks.has(row.from) || gone.blocks.has(row.to) || gone.pages.has(row.page))
  if (dead.length) { followed.push({ path: "website.joins", because: "joined a removed block or page", removed: dead.map((row) => row.id) }); next.joins = next.joins.filter((row) => !dead.includes(row)) }
  for (const thread of list(next.threads)) drop(thread, "touches", (row) => gone.blocks.has(row.block), `threads.${thread.id}`, "ran through a removed block")
  return { website: next, followed }
}
