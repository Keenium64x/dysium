import { resolveProjectAuthority } from "./product-map-memory.mjs"
import { readProductMap } from "./product-map-store.mjs"
import { readProductWorkspaceModel } from "./product-workspace.mjs"
import { registeredIntake, projectIntakeSources } from "./project-intake.mjs"
import { readProjectIssues } from "./project-issues.mjs"

const stop = new Set("what which when where how who why was were are the this that can you tell about project general idea overview summary explain give show history previous prior changed change build built".split(" "))
const termsOf = value => [...new Set((value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter(term => !stop.has(term)))]
const compact = (value, limit = 320) => typeof value === "string" && value.length > limit ? value.slice(0, limit).trimEnd() + "…" : value ?? null
const score = (text, terms) => {
  const words = new Set((String(text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []))
  return terms.filter(term => words.has(term)).length
}

export function readProjectBrief(root, query = "") {
  if (typeof query !== "string" || query.length > 500) throw new Error("Project query must be at most 500 characters")
  const projects = [{ root }]
  const { projects: [card] } = readProductWorkspaceModel({ projects })
  const data = readProductWorkspaceModel({ projects, projectKey: card.key })
  const terms = termsOf(query).slice(0, 12)
  const rows = data.features ?? []
  const matches = terms.length ? rows.map(row => ({ row, score: 4 * score(row.title + " " + row.id, terms) +
    score([row.purpose, row.outcome, row.scope, ...row.requirements.map(req => req.description)].join(" "), terms) }))
    .filter(row => row.score > 0).sort((a, b) => b.score - a.score).map(row => row.row)
    : (data.tree ?? []).flatMap(node => rows.filter(row => row.id === node.id))
  const selected = matches.slice(0, 5)
  const ids = new Set(selected.map(row => row.id))
  const sources = new Set(selected.flatMap(row => [...row.sourceIds, ...row.requirements.flatMap(req => (req.anchors ?? []).map(anchor => anchor.sourceId))]))
  const intake = data.exploration ? registeredIntake(root) : null
  const availableSources = intake ? projectIntakeSources(intake, { includeText: true }).map(source => ({
    ...source, locator: source.textPath ?? source.locator
  })) : data.sources ?? []
  if (intake && terms.length) {
    const ranked = availableSources.map(source => ({ id: source.id, score: score(source.id + " " + source.exactText, terms) }))
      .filter(row => row.score > 0).sort((a, b) => b.score - a.score)
    for (const row of ranked.slice(0, 3)) sources.add(row.id)
  }
  if (!terms.length || !sources.size) for (const source of availableSources.filter(row => row.kind === "user" || row.id === "initial-request").slice(0, 2)) sources.add(source.id)
  const anchors = selected.flatMap(row => row.requirements.flatMap(req => req.anchors ?? []))
  const excerpt = source => {
    const anchor = anchors.find(row => row.sourceId === source.id && row.kind === "span")
    if (anchor) return compact(source.exactText?.slice(anchor.start, anchor.end), 360)
    const text = source.exactText
    const lower = text?.toLowerCase()
    const position = terms.map(term => lower?.indexOf(term) ?? -1).find(index => index >= 0)
    return compact(text?.slice(Math.max(0, (position ?? 0) - 60)), 360)
  }
  const decisions = (data.decisions ?? []).filter(row =>
    selected.some(node => node.openDecisionIds.includes(row.id) || row.affectedObjects?.some(ref => ref.id === node.id)) ||
    terms.length && score(row.question + " " + row.resultingMeaning, terms)).slice(0, 5)
  const history = []
  if (/\b(history|previous|prior|changed|superseded)\b/i.test(query) && (data.project.revision ?? 0) > 1 && data.project.status !== "draft") {
    const authority = resolveProjectAuthority(root)
    for (let revision = data.project.revision - 1; revision > Math.max(0, data.project.revision - 4); revision--) {
      try {
        const { map } = readProductMap(authority, { revision })
        const relevant = map.nodes.filter(node => ids.has(node.id) &&
          rows.find(current => current.id === node.id)?.contractRevision !== node.contractRevision)
        if (relevant.length) history.push({ revision, changeId: map.change.id, reason: compact(map.change.reason),
          nodes: relevant.map(node => ({ id: node.id, revision: node.contractRevision, outcome: compact(node.outcome) })) })
      } catch (error) { history.push({ revision, unavailable: error.message }) }
    }
  }
  const issues = terms.length ? readProjectIssues(root, { includeShared: true })
    .filter(row => score(row.id + " " + row.summary, terms) || row.events.some(event => ids.has(event.nodeId)))
    .slice(0, 4).map(({ id, status, summary }) => ({ id, status, summary: compact(summary) })) : []
  const progress = data.progress?.nodes ?? []
  const evidenceIds = new Set(progress.filter(row => ids.has(row.nodeId)).flatMap(row => row.evidenceIds))
  return {
    projectId: data.project.projectId, title: data.exploration?.title ?? data.project.label, state: data.project.status, revision: data.project.revision,
    purpose: compact(data.map?.purpose ?? data.exploration?.purpose ?? matches[0]?.purpose ?? data.sources?.find(source => source.id === "initial-request")?.exactText, 550),
    next: data.entry?.next ? { type: data.entry.next.type ?? data.entry.next.kind,
      questionId: data.entry.next.questionId ?? null, workId: data.entry.next.workId ?? null } : null, query, unmatched: terms.length > 0 && !selected.length,
    aspects: selected.map(row => ({ id: row.id, parentId: row.parentId, title: row.title, outcome: compact(row.outcome),
      requirements: row.requirements.slice(0, 4).map(req => ({ id: req.id, description: compact(req.description), status: req.acceptanceStatus })),
      proof: progress.find(proof => proof.nodeId === row.id)?.proofState ?? null })),
    decisions: decisions.map(row => ({ id: row.id, question: compact(row.question), resolution: compact(row.resultingMeaning), status: row.status })),
    work: (data.stages?.mappedQuestions ?? []).filter(row => row.nodeIds.some(id => ids.has(id))).slice(0, 8).map(row => ({
      workId: row.workId, questionId: row.questionId, phase: row.phase, question: row.question, outcome: row.outcome,
      summary: row.summary, invocation: row.invocation, observed: row.observed === true })),
    sources: availableSources.filter(row => sources.has(row.id)).slice(0, 6).map(row => ({
      id: row.id, locator: row.locator, revision: row.revision, hash: row.hash, excerpt: excerpt(row) })),
    evidence: (data.realization?.evidence ?? []).filter(row => evidenceIds.has(row.id)).slice(0, 6).map(row => ({
      id: row.id, targetId: row.targetId, observation: compact(row.observation), provenance: row.provenance })),
    history, issues
  }
}
