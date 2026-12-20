// The website blueprint compiled into the product map's node graph, beside
// the system's (lib/system-compile.mjs), so realization records, change
// impact, build bindings, DYSIUM.md and the workspace read a website the way
// they read a system:
//
//   web.thread.<id>  what runs through several blocks, with its one driver
//   web.block.<id>   a block: its reader's change of state, content, design,
//                    motion and how it holds in every reading
//   web.join.<id>    the handoff between two neighbours, when it is more than
//                    a quiet boundary (a quiet one is the page's own spacing)
//   web.page.<id>    a page: its ordered blocks, its experience and its exits
//
// A block needs the threads that run through it, a join needs its two blocks,
// a page needs its blocks and joins, so building follows the same order.

import { PRODUCT_CONTRACT_AREAS } from "./product-map.mjs"
import { pageNeighbours, websiteMethod, websitePage } from "./website-blueprint.mjs"

const list = (value) => Array.isArray(value) ? value : []
const text = (value, fallback) => typeof value === "string" && value.trim() ? value.trim() : fallback
export const webSlug = (value) => String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x"
const na = (reason) => ({ applicability: "not-applicable", reason })
const req = (value) => ({ applicability: "required", value })

// path field -> node kind, in the order they are built.
export const WEB_KINDS = Object.freeze([["threads", "thread"], ["blocks", "block"], ["joins", "join"], ["pages", "page"]])
export const WEB_STAGE = Object.freeze({ thread: "thread", block: "block", join: "join", page: "page assembly" })
export const webNodeKind = (nodeId) => /^web\.(thread|block|join|page)\./.exec(String(nodeId))?.[1] ?? null

const needsCode = (join) => join.connection && join.connection !== "quiet-boundary"

export function websiteNodeIds(website, pick) {
  const ids = new Map()
  for (const [field, kind] of WEB_KINDS) for (const row of list(website?.[field])) if (field !== "joins" || needsCode(row)) ids.set(`website.${field}.${row.id}`, pick(`web.${kind}.${webSlug(row.id)}`))
  return ids
}

export function websitePathOfNode(website, nodeId) {
  for (const [field, kind] of WEB_KINDS) {
    const match = new RegExp(`^web\\.${kind}\\.([a-z0-9-]+)(?:\\.r\\d+)?$`).exec(nodeId)
    if (match) return `website.${field}.${list(website?.[field]).find((row) => webSlug(row.id) === match[1])?.id ?? match[1]}`
  }
  return null
}

// The nodes that carry a path of the website section: an element is its own
// node, and what is not built itself (the message, a reader, a claim, the
// story) is carried by the blocks and pages that deliver it.
export function websiteCarriers(website, path) {
  const [, field, id] = String(path).split("."), pages = list(website?.pages), blocks = list(website?.blocks)
  const at = (kind, rows) => rows.map((row) => `website.${kind}.${row.id}`)
  if (field === "message") return at("pages", pages.filter((page) => page.landing).length ? pages.filter((page) => page.landing) : pages.slice(0, 1))
  if (field === "story") return at("pages", pages.filter((page) => list(page.moments).length))
  if (field === "readers") return at("pages", pages.filter((page) => list(page.readers).includes(id)))
  if (field === "claims") return at("blocks", blocks.filter((block) => list(block.claims).includes(id)))
  return [`website.${field}.${id}`]
}

const beaten = (beat) => list(beat).length ? ` Beat: ${list(beat).map((row) => `${row.option} (${row.why})`).join("; ")}.` : ""

export function compileWebsite(website, { system = {}, nodeOf, targetId = "app" }) {
  const nodes = [], edges = []
  if (!website) return { nodes, edges }
  const method = websiteMethod(website.method?.revision ?? null)
  const stageName = (id) => method.stages.find((row) => row.id === id)?.title.toLowerCase() ?? "reading"
  const readers = new Map(list(website.readers).map((row) => [row.id, row])), claims = new Map(list(website.claims).map((row) => [row.id, row])), blocks = new Map(list(website.blocks).map((row) => [row.id, row])), pages = list(website.pages)
  const readerName = (id) => readers.get(id)?.name ?? id
  const because = (refs) => list(refs).map((ref) => { const [head, sub] = ref.split("."); return claims.get(ref)?.claim ?? (sub ? `${readerName(head)} doubts "${list(readers.get(head)?.doubts).find((row) => row.id === sub)?.doubt ?? sub}"` : readers.get(ref)?.name ?? ref) })
  const ground = (row) => [text(row?.why, null), because(row?.because).length ? `because ${because(row.because).join("; ")}` : null].filter(Boolean).join(", ")
  const edge = (from, to, sections, rationale) => { if (from && to) edges.push({ id: `sys:prerequisite:${from}:${to}`, from, to, kind: "prerequisite", interfaceId: null, affectedSections: sections, rationale }) }
  const constraint = (owner, id, category, description, measure, budget, verification) => ({ id, revision: 1, category, description, ownerId: owner, measure, budget, verification, sourceIds: [], authorityIds: [], status: "accepted" })
  const proof = (id, condition, method_, positive, denial) => req([{ id, observableCondition: condition, targetId, proofMethod: method_, positiveCases: positive, denialCases: denial, independentReviewRequired: false }])
  const readersAccess = (ids, what) => req((ids.length ? ids : ["anyone"]).map((id) => ({ id: webSlug(id), role: id === "anyone" ? "Anyone who visits" : readerName(id), organizationContext: "the public website", objectAuthority: "reads what is published; nothing held back is in the page", entitlements: "public", enforcementOwner: "the build",
    positiveCases: [`${id === "anyone" ? "Anyone" : readerName(id)} can read ${what} without signing in`], denialCases: [`Nothing marked held back can be found in ${what} or its source`] })))
  const complete = (contract, reasonFor) => { for (const area of PRODUCT_CONTRACT_AREAS) if (!contract[area]) contract[area] = area === "exceptions" ? req([]) : na(reasonFor(area)); return contract }
  const built = (what) => na(`Built at the ${what} stage; the files that realise it are recorded on its realization record when it is built`)

  for (const thread of list(website.threads)) {
    const id = nodeOf(`website.threads.${thread.id}`), touches = list(thread.touches)
    const contract = {
      states: req([{ id: `${webSlug(thread.id)}-still`, condition: "The reader prefers reduced motion", presentation: text(thread.still, "it rests in its base state"), recovery: "It runs again when the preference changes" }]),
      layout: req({ owner: id, anatomy: text(thread.carries, thread.name), contentPriority: "It never covers or delays what the reader came to read", density: "as each block needs it", overflow: "clipped to the viewport", responsiveRules: [text(thread.phone, "simplified on a phone")] }),
      nonfunctional: req([constraint(id, `${webSlug(thread.id)}-driver`, "performance", `One driver moves it: ${text(thread.driver, "not decided yet")}. No block starts its own clock for it.${beaten(thread.beat)}`, "drivers running for it", "1", "counted on the built pages")]),
      buildRealization: built("thread"),
      verification: proof(`${id}.runs`, `${thread.name} runs through ${touches.map((row) => blocks.get(row.block)?.name ?? row.block).join(", ") || "its blocks"} from one driver`, "Read each page through, then again with reduced motion and after leaving the page", touches.length ? touches.map((row) => `${blocks.get(row.block)?.name ?? row.block}: ${text(row.does, "it is there")}`) : [thread.name], ["It stops and lets go of everything it holds when its page is left"]),
    }
    nodes.push({ id, parentId: null, title: thread.name, purpose: text(thread.carries, thread.name), outcome: text(thread.carries, thread.name), scope: ground(thread) || thread.name, contract: complete(contract, (area) => `A running thread holds no ${area}`), system: `website.threads.${thread.id}` })
  }

  for (const block of blocks.values()) {
    const id = nodeOf(`website.blocks.${block.id}`), key = webSlug(block.id), on = pages.filter((page) => list(page.blocks).includes(block.id))
    const who = [...new Set(on.flatMap((page) => list(page.readers)))], told = list(block.claims).map((ref) => claims.get(ref)).filter(Boolean)
    const read = (kind) => list(block.reads).find((row) => row.kind === kind), holds = (kind) => read(kind)?.handling ?? null
    const content = list(block.content), message = text(block.message, text(told[0]?.claim, text(block.answers, block.name)))
    const held = told.flatMap((claim) => list(claim.held).map((row) => ({ claim, ...row })))
    const choice = (part, label, value) => value ? [constraint(id, `${key}-${part}`, "other", `${label}: ${value}.${ground(block[part]) ? ` ${ground(block[part])}.` : ""}${beaten(block[part]?.beat)}`, "the built block does this", "as decided", "checked when the block is proved")] : []
    const rules = [...choice("conveyed", "How it conveys its message", block.conveyed?.how ? `${method.conveyances.find((row) => row.id === block.conveyed.how)?.title ?? block.conveyed.how}${block.conveyed.detail ? `, ${block.conveyed.detail}` : ""}` : null),
      ...choice("design", "Its design", block.design?.composition), ...choice("motion", "Its motion", block.motion?.level ? `${block.motion.level}${block.motion.tells ? `, telling ${block.motion.tells}` : ""}${block.motion.experienceId ? ` (${block.motion.experienceId})` : ""}${block.motion.detail ? `, ${block.motion.detail}` : ""}` : null),
      ...held.map((row, index) => constraint(id, `${key}-held-${index + 1}`, "privacy", `Held back: ${row.what}${row.why ? ` (${row.why})` : ""}`, "found in the built page or its source", "none", "searched for in the built output")),
      ...(holds("unseen") ? [constraint(id, `${key}-unseen`, "accessibility", holds("unseen"), "read by a screen reader and worked from a keyboard", "in this order", "checked on the built block")] : [])]
    const states = [["still", "The reader prefers reduced motion", block.motion?.reduced ?? holds("still")], ["slow", "Media or script is late or never arrives", holds("slow")]].filter(([, , value]) => text(value, null)).map(([kind, condition, value]) => ({ id: `${key}-${kind}`, condition, presentation: value, recovery: "It takes its full form as soon as it can" }))
    const contract = {
      actorsAccess: readersAccess(who, block.name),
      workflow: block.frame ? na(`${block.name} frames the page; the reader passes through it, not along it`) : req({ trigger: `${text(block.answers, "The reader arrives")} (the reader is ${stageName(block.arrives)})`, completion: `The reader is ${stageName(block.leaves)}`, prerequisites: [],
        steps: (content.length ? content : [{ part: block.name, says: message }]).map((part, index, all) => ({ id: `${key}-r${index + 1}`, action: `Reads ${part.part}`, owner: who.length ? readerName(who[0]) : "The reader", result: text(part.says, index === all.length - 1 ? message : "reads on"), sideEffects: [] })),
        alternatives: method.reads.filter((row) => holds(row.id)).map((row) => ({ condition: row.title, steps: [{ id: `${key}-${row.id}`, action: holds(row.id), owner: who.length ? readerName(who[0]) : "The reader", result: holds(row.id), sideEffects: [] }], result: holds(row.id) })), transitions: [], sideEffects: [], auditRules: [] }),
      data: content.length ? req([{ id: `${key}-content`, object: `${block.name} content`, lifetime: "published with the site", fields: content.map((part) => ({ name: part.part, type: "content", lifetime: "published with the site", default: text(part.says, null), units: null, validation: [part.limit, part.proof ? `is the proof ${part.proof}` : null, part.status && part.status !== "ready" ? `still ${part.status === "needed" ? "needed from the owner" : "to be made"}` : null].filter(Boolean) })), relationships: [], validation: [text(block.says, null) ? `The headline reads: ${block.says}` : "Real content, never placeholder words"] }]) : na(`${block.name} lists no content yet (a gap of the website blueprint)`),
      controls: block.action ? req([{ id: `${key}-action`, label: block.action.label, visibility: "everyone", enabled: "always", action: `goes to ${pages.find((page) => page.id === block.action.to)?.name ?? text(block.action.to, "its destination")}`, validation: "the destination exists", feedback: "focus, hover and press states from the shared components", resultRefresh: "none" }]) : na(text(block.actionNone, `${block.name} has no action yet (a gap of the website blueprint)`)),
      layout: block.design?.composition ? req({ owner: id, anatomy: [block.design.composition, block.design.seen ? `Seen, not read: ${block.design.seen}` : null, block.design.grid ? `Grid: ${block.design.grid}` : null, block.design.ground ? `Ground: ${block.design.ground}` : null, list(block.design.components).length ? `Components: ${block.design.components.join(", ")}` : null, list(block.design.primitives).length ? `Primitives: ${block.design.primitives.join(", ")}` : null].filter(Boolean).join(". "),
        contentPriority: text(block.design.first, text(block.says, block.name)), density: text(block.energy, "steady"), overflow: "grows with its content", responsiveRules: [text(block.design.intermediate, null), text(holds("phone"), "composed again for one column")].filter(Boolean) }) : na(`${block.name} has no design decided yet (a gap of the website blueprint)`),
      states: states.length ? req(states) : na(`${block.name} has one state`),
      nonfunctional: rules.length ? req(rules) : na(`${block.name} states no choices yet`),
      buildRealization: built("block"),
      verification: proof(`${id}.lands`, block.frame ? `${block.name} is on ${on.map((page) => page.name).join(", ") || "its pages"}` : `Someone who met it ${stageName(block.arrives)} leaves it ${stageName(block.leaves)}: ${message}`, "Read it in its place on the page, on a desktop and a phone, with and without motion", [text(block.says, message), ...content.filter((part) => part.proof).map((part) => `Shows ${part.part}`)], [holds("sceptic") ? `A sceptic: ${holds("sceptic")}` : `It says nothing the plan cannot prove`, ...held.map((row) => `${row.what} does not appear`)]),
    }
    nodes.push({ id, parentId: on.length ? nodeOf(`website.pages.${on[0].id}`) : null, title: block.name, purpose: message, outcome: message, scope: `${text(block.type, "custom")} on ${on.map((page) => page.name).join(", ") || "no page"}${block.removed ? `. Without it: ${block.removed}` : ""}`,
      contract: complete(contract, (area) => `The website blueprint holds no ${area} for a block`), system: `website.blocks.${block.id}` })
    for (const thread of list(website.threads)) if (list(thread.touches).some((row) => row.block === block.id)) edge(id, nodeOf(`website.threads.${thread.id}`), ["states"], `${thread.name} runs through ${block.name}`)
  }

  for (const join of list(website.joins)) {
    const id = nodeOf(`website.joins.${join.id}`)
    if (!id) continue
    const from = blocks.get(join.from), to = blocks.get(join.to), title = `${from?.name ?? join.from} → ${to?.name ?? join.to}`, how = join.connection === "custom" ? text(join.detail, "its own treatment") : `${join.connection}${join.detail ? `, ${join.detail}` : ""}`
    const on = pages.find((page) => join.page ? page.id === join.page : pageNeighbours(website, page).some((row) => row.from === join.from && row.to === join.to))
    const contract = {
      layout: req({ owner: id, anatomy: how, contentPriority: "Neither block's content waits for it or moves because of it", density: "the smallest treatment that makes the handoff clear", overflow: "never covers content", responsiveRules: [text(join.phone, "simplified on a phone")] }),
      states: req([{ id: `${webSlug(join.id)}-still`, condition: "The reader prefers reduced motion", presentation: text(join.still, "the same relationship, at rest"), recovery: "none needed" }]),
      nonfunctional: req([constraint(id, `${webSlug(join.id)}-why`, "other", `${how}: ${text(join.why, "no reason given yet")}.${beaten(join.beat)}`, "the built join does this", "as decided", "checked between its two built blocks")]),
      buildRealization: built("join"),
      verification: proof(`${id}.hands`, `${text(join.hands, "What the block above promises")} is picked up as ${text(join.picksUp, "what the block below begins with")}`, "Read across the join on the built page, on a desktop and a phone, with and without motion", [title], ["No gap, seam or restart is seen that the plan does not name"]),
    }
    nodes.push({ id, parentId: on ? nodeOf(`website.pages.${on.id}`) : null, title, purpose: text(join.hands, title), outcome: text(join.picksUp, title), scope: how, contract: complete(contract, (area) => `A join holds no ${area}`), system: `website.joins.${join.id}` })
    for (const block of [from, to]) if (block) edge(id, nodeOf(`website.blocks.${block.id}`), ["layout"], `${title} joins ${block.name}`)
  }

  for (const page of pages) {
    const id = nodeOf(`website.pages.${page.id}`), derived = websitePage(website, page, method), placed = list(page.blocks).map((ref) => blocks.get(ref)).filter(Boolean)
    const name = (ref) => pages.find((row) => row.id === ref)?.name ?? ref, exits = [...new Set([...list(page.exits).map((row) => row.to), ...(pages.some((row) => row.id === page.action?.to) ? [page.action.to] : [])])].map(name)
    const entries = pages.filter((row) => list(row.exits).some((exit) => exit.to === page.id) || row.action?.to === page.id).map((row) => row.name)
    const flow = placed.filter((row) => !row.frame), action = page.action
    const contract = {
      actorsAccess: readersAccess(list(page.readers), page.name),
      controls: action ? req([{ id: `${webSlug(page.id)}-action`, label: action.label, visibility: "everyone", enabled: "always", action: `goes to ${name(action.to ?? "its destination")}`, validation: "the destination exists", feedback: "focus, hover and press states from the shared components", resultRefresh: "none" }]) : na(text(page.actionNone, `${page.name} has no action yet (a gap of the website blueprint)`)),
      pageNavigation: req({ location: text(page.path, `/${webSlug(page.name)}`), purpose: text(page.job, page.name), entryRoutes: [...new Set([...(page.landing ? ["search, a link or typing the address"] : []), ...entries])].length ? [...new Set([...(page.landing ? ["search, a link or typing the address"] : []), ...entries])] : ["a direct link"],
        orderedBlocks: placed.map((block) => { const index = flow.indexOf(block); return { id: `block.${webSlug(block.id)}`, ownerId: nodeOf(`website.blocks.${block.id}`), purpose: text(block.message, text(block.answers, block.name)), priority: index === 0 ? (action || exits.length ? "critical" : "primary") : block.frame ? "reference" : "secondary", ...(index === 0 && (action || exits.length) ? { leadsTo: action ? `${webSlug(page.id)}-action` : exits[0] } : {}) } }), auxiliaryFlows: [], exits }),
      layout: req({ owner: id, anatomy: text(page.design, flow.map((block) => block.design?.composition).filter(Boolean).join("; ") || "decided at page design"), contentPriority: flow.map((block) => block.name).join(", then ") || "decided with its blocks", density: flow.map((block) => block.energy).filter(Boolean).join(", ") || "decided with its blocks", overflow: "scroll",
        responsiveRules: ["every block is composed again for one column", ...(page.atmosphere ? [`Atmosphere: ${[page.atmosphere.name, page.atmosphere.changes && `changes ${page.atmosphere.changes}`, page.atmosphere.keeps && `keeps ${page.atmosphere.keeps}`].filter(Boolean).join("; ")}`] : [])] }),
      nonfunctional: page.experience?.feeling ? req([constraint(id, `${webSlug(page.id)}-experience`, "other", `The experience: ${page.experience.feeling}${page.experience.how ? `, conveyed by ${page.experience.how}` : ""}.${beaten(page.experience.beat)}`, "what a reader says they felt", text(page.remembered, page.experience.feeling), "walked on the built page")]) : na(`${page.name} says no experience yet (a gap of the website blueprint)`),
      buildRealization: built("page assembly"),
      verification: proof(`${id}.reads`, `Someone who arrives ${stageName(page.arrives)} leaves ${stageName(page.leaves)}${page.remembered ? `, remembering: ${page.remembered}` : ""}`, "Read the page top to bottom, then its headlines alone, on a desktop and a phone, with and without motion", [`${page.name} reads ${flow.map((block) => block.name).join(", ") || "its blocks"} in that order`, ...derived.skim.filter((row) => row.says).map((row) => row.says)], ["Nothing on the page asks for a belief it has not earned"]),
    }
    nodes.push({ id, parentId: null, title: page.name, purpose: text(page.job, page.name), outcome: text(page.leavesWith, text(page.remembered, text(page.job, page.name))), scope: text(page.experience?.feeling, page.name), contract: complete(contract, (area) => `The website blueprint keeps ${area} on the blocks of this page`), system: `website.pages.${page.id}` })
    for (const block of placed) edge(id, nodeOf(`website.blocks.${block.id}`), ["pageNavigation", "layout"], `${page.name} places ${block.name}`)
    for (const row of derived.neighbours) if (row.join && nodeOf(`website.joins.${row.join.id}`)) edge(id, nodeOf(`website.joins.${row.join.id}`), ["layout"], `${page.name} joins ${blocks.get(row.from)?.name} to ${blocks.get(row.to)?.name}`)
  }
  return { nodes, edges }
}
