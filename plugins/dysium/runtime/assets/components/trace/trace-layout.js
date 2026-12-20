// A trace: one thing, what led to it, what has been done about it, what would
// move it on, and everything it touches. Read left to right on a wide screen
// and downwards on a phone.
//
// Use it wherever a person asks "why is this so?" and the answer has more than
// one part: an alert, a follow-up, a stock difference, an odd total, a failed
// run. Learned from a follow-up flow and an alert trace, which had
// each laid out the same picture by hand.
//
//   { title, summary, nodes: [...], edges?: [...] }
//   node: { id, group, label, title, sub?, when?, tone?, kind?, parent?, to?, href?, action? }
//   edge: { source, target, label?, dashed? }   left out, they follow the groups
//
// Plain JavaScript with no imports, so the same file lays out and is tested.

export const TRACE_GROUPS = Object.freeze({
  before: "What led to it", origin: "The record it came from", subject: "The thing itself", step: "What has been done", now: "Where it stands", next: "What would move it on", linked: "What it touches",
})
export const TRACE_TONES = Object.freeze(["bad", "warn", "good", "quiet"])
export const TRACE_SIZES = Object.freeze({ width: 220, across: 96, gap: 18, row: 54, linkedInView: 6 })

const { width: W, across: ACROSS, gap: GAP, row: ROW, linkedInView: FOLD } = TRACE_SIZES
const COL = W + ACROSS
const list = (value) => Array.isArray(value) ? value : []
const inGroup = (nodes, ...groups) => nodes.filter((node) => groups.includes(node.group))

export const traceWords = (node) => [node.sub, node.when].filter(Boolean).join(" · ")
export const canOpen = (node) => Boolean(node.to || node.href || node.action || node.unfold)
// Near enough to place a box without measuring it: two lines of title at most.
export const heightOf = (node) => 46 + (`${node.title ?? ""}`.length > 25 ? 36 : 18) + (traceWords(node) ? 16 : 0)

// What is wrong with a trace, in words, or nothing.
export function traceProblems(trace) {
  const nodes = list(trace?.nodes), ids = new Set(nodes.map((node) => node.id)), problems = []
  if (!nodes.length) return ["The trace holds no nodes."]
  if (inGroup(nodes, "subject").length !== 1) problems.push(`A trace is about one thing: it has ${inGroup(nodes, "subject").length} subject nodes.`)
  if (ids.size !== nodes.length) problems.push("Two nodes share an id.")
  for (const node of nodes) {
    if (!TRACE_GROUPS[node.group]) problems.push(`${node.id}: there is no group "${node.group}".`)
    if (!`${node.title ?? ""}`.trim()) problems.push(`${node.id}: it has no title.`)
    if (node.tone && !TRACE_TONES.includes(node.tone)) problems.push(`${node.id}: there is no tone "${node.tone}".`)
    if (node.group === "linked" && !ids.has(node.parent)) problems.push(`${node.id}: what it is joined to is not in the trace.`)
  }
  for (const edge of list(trace.edges)) for (const end of [edge.source, edge.target]) if (!ids.has(end)) problems.push(`An edge names "${end}", which is not in the trace.`)
  return problems
}

// The joins a trace means when it does not write them: causes lead to the
// record, the record to the thing, the steps follow one another, and every
// next step leaves from where it stands.
export function traceEdges(trace) {
  const nodes = list(trace.nodes), by = new Map(nodes.map((node) => [node.id, node]))
  if (list(trace.edges).length) return trace.edges.filter((edge) => by.has(edge.source) && by.has(edge.target))
  const origin = inGroup(nodes, "origin")[0], subject = inGroup(nodes, "subject")[0], trail = [...inGroup(nodes, "step"), ...inGroup(nodes, "now")]
  const edges = [], join = (source, target, more = {}) => { if (source && target && source.id !== target.id) edges.push({ source: source.id, target: target.id, ...more }) }
  for (const node of inGroup(nodes, "before")) join(node, by.get(node.parent) ?? origin ?? subject)
  join(origin, subject)
  let last = subject
  for (const node of trail) { join(last, node); last = node }
  for (const node of inGroup(nodes, "next")) join(last, node, { dashed: true })
  for (const node of inGroup(nodes, "linked")) join(by.get(node.parent), node)
  return edges
}

// Past six, what one box touches folds into one box that opens the rest.
export function foldLinked(nodes, unfolded = new Set()) {
  const seen = new Map(), out = []
  for (const node of nodes) {
    if (node.group !== "linked" || unfolded.has(node.parent)) { out.push(node); continue }
    const kin = seen.get(node.parent) ?? []; kin.push(node); seen.set(node.parent, kin)
  }
  for (const [parent, kin] of seen) {
    if (kin.length <= FOLD) { out.push(...kin); continue }
    out.push(...kin.slice(0, FOLD - 1), { id: `more:${parent}`, group: "linked", parent, kind: "more", label: "And more", title: `${kin.length - FOLD + 1} more`, tone: "quiet", unfold: parent })
  }
  return out
}

// How many steps back each cause stands, so a cause of a cause is further left.
function causeLevels(nodes, edges) {
  const causes = new Set(inGroup(nodes, "before").map((node) => node.id)), level = new Map()
  const walk = (id, trail) => {
    if (level.has(id)) return level.get(id)
    if (trail.has(id)) return 0
    const ahead = edges.filter((edge) => edge.source === id && causes.has(edge.target)).map((edge) => walk(edge.target, new Set([...trail, id])))
    level.set(id, 1 + Math.max(0, ...ahead)); return level.get(id)
  }
  for (const id of causes) walk(id, new Set())
  // What a cause touches stands behind it: it is part of why.
  for (const node of inGroup(nodes, "linked")) if (causes.has(node.parent)) level.set(node.id, level.get(node.parent) + 1)
  return level
}

const total = (nodes, gap) => nodes.reduce((sum, node) => sum + heightOf(node), 0) + gap * Math.max(0, nodes.length - 1)

function across(nodes, edges, level) {
  const at = {}, side = {}
  const middleOf = (id) => { const node = nodes.find((row) => row.id === id); return at[id] ? at[id].y + heightOf(node) / 2 : 0 }
  // A column centred on the line the subject stands on.
  const column = (rows, x, gap = GAP) => { let y = -total(rows, gap) / 2; for (const node of rows) { at[node.id] = { x, y }; y += heightOf(node) + gap } }
  // What a column touches: half above it, half below, never on top of it.
  const around = (rows, x, belowOnly = false) => {
    const ids = new Set(rows.map((node) => node.id)), kin = nodes.filter((node) => node.group === "linked" && ids.has(node.parent) && !level.has(node.id))
    const above = belowOnly ? [] : kin.filter((_, index) => index % 2 === 0), below = belowOnly ? kin : kin.filter((_, index) => index % 2 === 1)
    let y = Math.min(...rows.map((node) => at[node.id].y)) - ROW
    above.forEach((node, index) => { y -= heightOf(node); at[node.id] = { x: x + (index % 2 ? 26 : -26), y }; side[node.id] = "above"; y -= GAP })
    y = Math.max(...rows.map((node) => at[node.id].y + heightOf(node))) + ROW
    below.forEach((node, index) => { at[node.id] = { x: x + (index % 2 ? -26 : 26), y }; side[node.id] = "below"; y += heightOf(node) + GAP })
  }
  const deepest = Math.max(0, ...level.values())
  let x = deepest * COL
  for (const group of ["origin", "subject"]) { const rows = inGroup(nodes, group); if (!rows.length) continue; column(rows, x); around(rows, x); x += COL }
  // Causes are laid out from the record backwards, each beside what it led to,
  // so lines do not cross more than they must.
  for (let step = 1; step <= deepest; step++) {
    const rows = nodes.filter((node) => level.get(node.id) === step)
    const aims = new Map(rows.map((node) => { const ahead = node.group === "linked" ? [node.parent] : edges.filter((edge) => edge.source === node.id && at[edge.target]).map((edge) => edge.target); return [node.id, ahead.length ? ahead.reduce((sum, id) => sum + middleOf(id), 0) / ahead.length : 0] }))
    column(rows.map((node, index) => ({ node, index })).sort((a, b) => aims.get(a.node.id) - aims.get(b.node.id) || a.index - b.index).map((row) => row.node), (deepest - step) * COL, GAP * 1.6)
    for (const node of rows) if (node.group === "linked") side[node.id] = "left"
  }
  const trail = inGroup(nodes, "step", "now")
  if (trail.length) { column(trail, x, ROW * 0.7); around(trail, x, true); x += COL }
  column(inGroup(nodes, "next"), x, GAP * 1.6)
  return { at, side }
}

// The same order, downwards, two boxes to a row where there are several.
function down(nodes, level) {
  const at = {}, side = {}; let y = 0
  const rows = (group, place) => {
    for (let index = 0; index < group.length; index += 2) {
      const pair = group.slice(index, index + 2)
      pair.forEach((node, column) => { at[node.id] = { x: pair.length === 1 ? (W + GAP) / 2 : column * (W + GAP), y }; if (place) side[node.id] = place })
      y += Math.max(...pair.map(heightOf)) + (place ? GAP : ROW * 0.8)
    }
  }
  for (let step = Math.max(0, ...level.values()); step > 0; step--) rows(nodes.filter((node) => level.get(node.id) === step))
  for (const group of ["origin", "subject", "step", "now", "next"]) {
    const own = inGroup(nodes, group), ids = new Set(own.map((node) => node.id)), kin = nodes.filter((node) => node.group === "linked" && ids.has(node.parent))
    if (!own.length) continue
    rows(own)
    if (kin.length) { y -= ROW * 0.8 - GAP * 1.6; rows(kin, "below"); y += ROW * 0.5 }
  }
  return { at, side }
}

const PORTS = { above: ["top", "bottom"], below: ["bottom", "top"], left: ["left", "right"] }

export function layoutTrace(trace, { narrow = false, unfolded = new Set() } = {}) {
  const all = list(trace?.nodes).filter((node) => TRACE_GROUPS[node.group])
  if (!all.length) return { nodes: [], edges: [] }
  const nodes = foldLinked(all, unfolded), kept = new Set(nodes.map((node) => node.id))
  const edges = [...traceEdges({ ...trace, nodes: all }).filter((edge) => kept.has(edge.source) && kept.has(edge.target)), ...nodes.filter((node) => node.unfold).map((node) => ({ source: node.parent, target: node.id }))]
  const level = causeLevels(nodes, edges), { at, side } = narrow ? down(nodes, level) : across(nodes, edges, level)
  const by = new Map(nodes.map((node) => [node.id, node]))
  return {
    nodes: nodes.map((node) => ({ ...node, x: at[node.id]?.x ?? 0, y: at[node.id]?.y ?? 0, height: heightOf(node) })),
    edges: edges.map((edge, index) => {
      const target = by.get(edge.target), linked = target.group === "linked", own = linked && target.parent === edge.source, from = at[edge.source], to = at[edge.target]
      const place = own ? side[edge.target] : linked ? (to.x < from.x - W / 2 ? "left" : to.x > from.x + W / 2 ? "" : to.y < from.y ? "above" : "below") : Math.abs(to.x - from.x) < W / 2 ? (to.y < from.y ? "above" : "below") : ""
      const [out, into] = PORTS[place] ?? (narrow ? ["bottom", "top"] : ["right", "left"])
      return { id: edge.id ?? `${edge.source}-${edge.target}-${index}`, source: edge.source, target: edge.target, out, into, linked, dashed: Boolean(edge.dashed) || target.group === "next", label: linked || narrow ? "" : edge.label ?? "" }
    }),
  }
}

// What a screen reader and a phone read: the same things, in order, as words.
export function traceInWords(trace) {
  const nodes = list(trace?.nodes), level = causeLevels(nodes, traceEdges({ ...trace, nodes }))
  const causes = inGroup(nodes, "before").map((node, index) => ({ node, index })).sort((a, b) => level.get(b.node.id) - level.get(a.node.id) || a.index - b.index).map((row) => row.node)
  return { trail: [...causes, ...inGroup(nodes, "origin"), ...inGroup(nodes, "subject"), ...inGroup(nodes, "step"), ...inGroup(nodes, "now")], next: inGroup(nodes, "next"), joined: inGroup(nodes, "linked") }
}
