import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path"
import { createServer } from "node:http"
import { isIP } from "node:net"
import { inspectProductEntry } from "./product-map-entry.mjs"
import { readProductMap, readProductFilesystemSource } from "./product-map-store.mjs"
import { readProductSource } from "./product-map-context.mjs"
import { PRODUCT_CONTRACT_AREAS, productObjectRef, productSignatures, productTargetEvidence, hashProductValue, validateProductMap } from "./product-map.mjs"
import { registryKinds, loadLayeredRecords } from "./registry.mjs"
import { findRecords } from "./catalogue.mjs"
import { loadFeatures } from "./feature.mjs"
import { loadArchitectures } from "./architecture.mjs"
import { loadExperiences } from "./experience.mjs"
import { loadPrinciples } from "./principles.mjs"
import { loadWorkPlanLedgers } from "./work-plan.mjs"
import { readProjectIssues } from "./project-issues.mjs"
import { openNewProject } from "./project-intake.mjs"
import { readQuestionWork } from "./question-workflow-store.mjs"
import { pageTree } from "./page-responsibility.mjs"
import { blueprintFor, blueprintHistory, blueprintMirror, blueprintTree, blueprintWork, systemRealization } from "./product-map-blueprint.mjs"

const keyPattern = /^p-[a-f0-9]{20}$/
const catalogueKinds = new Set([...registryKinds, "features", "architectures", "experiences"])
const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "cross-origin-resource-policy": "same-origin" }
const staticAssets = new Map([
  ["/", ["../assets/workspace/index.html", "text/html; charset=utf-8"]],
  ["/tokens.css", ["../assets/styles/tokens.css", "text/css; charset=utf-8"]],
  ["/workspace.css", ["../assets/workspace/workspace.css", "text/css; charset=utf-8"]],
  ["/workspace.mjs", ["../assets/workspace/workspace.mjs", "text/javascript; charset=utf-8"]]
])
const json = (response, status, value) => {
  response.writeHead(status, { ...noStore, "content-type": "application/json; charset=utf-8" })
  response.end(`${JSON.stringify(value)}\n`)
}
const problem = (status, code, message) => ({ error: { code, message } })
const meaningful = value => typeof value === "string" && value.trim().length > 0
const isLoopback = host => host === "localhost" || host === "::1" || isIP(host) === 4 && host.startsWith("127.") || host.startsWith("::ffff:127.")
const safeRoot = root => {
  if (!meaningful(root) || !/^(\/|[A-Za-z]:\\)/.test(root)) throw new TypeError("Each project needs an explicit absolute root")
  return realpathSync(resolve(root))
}
const parseLocator = (root, supplied) => {
  if (supplied) return structuredClone(supplied)
  try { return JSON.parse(readFileSync(resolve(root, ".desyium", "project-authority.json"), "utf8")) }
  catch (error) { if (error.code === "ENOENT") return null; throw error }
}
const projectKey = root => `p-${createHash("sha256").update(root).digest("hex").slice(0, 20)}`

function readProjectState(project, { includeQuestionSummaries = false } = {}) {
  if (project.draftPath) {
    const map = JSON.parse(readFileSync(project.draftPath, "utf8").replace(/^\uFEFF/, ""))
    const issues = validateProductMap(map)
    if (issues.length) throw new Error(`Invalid product draft: ${issues[0].message}`)
    return { project, projectId: map.projectId, status: "draft", map, realization: null,
      entry: { route: "draft-preview", blockers: [] }, authority: null }
  }
  let entry
  try { entry = inspectProductEntry(project.root, { locator: project.locator, readSource: readProductSource, includeQuestionSummaries }) }
  catch (error) {
    return { project, status: "conflict", projectId: project.locator?.projectId ?? null, map: null, realization: null,
      entry: { route: "recover", blockers: [{ code: error.code ?? "AUTHORITY_CONFLICT", message: error.message }] }, error }
  }
  let snapshot = null
  if (entry.canonical && entry.authority) {
    try { snapshot = readProductMap(entry.authority) }
    catch (error) {
      return { project, status: "conflict", projectId: entry.authority.projectId, map: null, realization: null,
        entry: safeEntry(entry), error }
    }
  }
  const stale = (entry.projectionResults ?? []).some(row => row.required && row.status !== "current")
    || (entry.blockers ?? []).some(row => row.code === "STALE_INPUT")
  const status = !snapshot && entry.route === "initial-planning" ? "initial-planning"
    : !snapshot && entry.route === "adopt-project-map" ? "adoption-required"
    : stale ? "stale" : entry.route === "recover" ? "conflict"
      : entry.route === "diagnose" ? "diagnosis-required" : snapshot ? "ready" : "unmapped"
  return { project, projectId: entry.authority?.projectId ?? entry.projectId ?? project.locator?.projectId ?? null,
    status, map: snapshot?.map ?? null, realization: snapshot?.realization ?? null, entry: safeEntry(entry), authority: snapshot?.authority ?? entry.authority ?? null }
}

// Step 1 of the system builder, drawn: every sentence of the user's words,
// numbered, with what it landed on in the blueprint or why it is context.
function systemDescription(map) {
  const texts = new Map((map.sources ?? []).filter((source) => typeof source.exactText === "string").map((source) => [source.id, source.exactText]))
  const coverage = new Map((map.sourceCoverage ?? []).map((row) => [row.sourceItemId, row]))
  return (map.sourceItems ?? []).filter((item) => item.anchor?.kind === "span" && texts.has(item.anchor.sourceId)).map((item, index) => {
    const row = coverage.get(item.id)
    return { n: index + 1, id: item.id, sourceId: item.anchor.sourceId, text: texts.get(item.anchor.sourceId).slice(item.anchor.start, item.anchor.end).trim(),
      disposition: row?.disposition ?? item.classification ?? null, lands: row?.disposition === "covered" ? String(row.reason ?? "").replace(/^Lands on /, "") : null,
      why: row?.disposition === "covered" ? null : row?.reason ?? item.rationale ?? null }
  })
}

function workspaceBlueprint(state) {
  const repositories = (state.authority?.repositories ?? []).filter((repository) => repository.role === "active" && typeof repository.root === "string" && existsSync(repository.root)).map((repository) => repository.root)
  const built = blueprintMirror(state.map, repositories, { realization: state.realization })
  const report = blueprintFor(state.map, undefined, { built })
  const authorityRoot = state.authority?.authorityRoot ?? null
  return { totals: report.totals, complete: report.complete, instances: report.instances, built: { total: built.length, placed: built.filter((unit) => unit.mapped).length },
    // A system blueprint (method revision 2) carries its whole report: the
    // steps, station grid, functional units, matrix, categories, pages,
    // navigation and gaps the System view draws.
    ...(report.system ? { system: { ...report.system, description: systemDescription(state.map), elements: systemRealization(state.map, state.realization),
      work: (({ build, remove, design }) => ({ build, remove, design }))(blueprintWork(state.map, state.realization, report)),
      lastChange: state.map.change ? { id: state.map.change.id, reason: state.map.change.reason, revision: state.map.revision,
        operations: (state.map.change.operations ?? []).map((row) => ({ kind: row.kind, nodeId: row.nodeId ?? row.node?.id, title: row.node?.title ?? state.map.nodes.find((node) => node.id === row.nodeId)?.title ?? row.nodeId })) } : null } } : {}),
    tree: blueprintTree(report), history: authorityRoot ? blueprintHistory(resolve(authorityRoot, ".desyium", "product-map")) : [] }
}

function safeEntry(entry) {
  return {
    route: entry.route ?? "unknown",
    next: entry.next ?? null,
    blockers: (entry.blockers ?? []).map(({ code, message, path }) => ({ code, message, path })),
    projectionResults: (entry.projectionResults ?? []).map(({ id, status, required, issues }) => ({ id, status, required, issues })),
    recoveryActions: (entry.recoveryActions ?? []).map(({ kind, reason, path }) => ({ kind, reason, path })),
    operationalWork: {
      mappedQuestions: entry.operationalWork?.mappedQuestions ?? [],
      ledgers: (entry.operationalWork?.ledgers ?? []).map(row => ({ id: row.id, title: row.title ?? null, planId: row.planId ?? null,
        goal: typeof row.goal === "string" ? row.goal : row.goal?.outcome ?? null,
        succeedsWhen: row.goal?.succeedsWhen ?? [],
        currentStationId: row.currentStationId ?? row.stations?.find(station => station.status === "pending")?.id ?? null,
        stations: (row.stations ?? []).map(station => ({ id: station.id, title: station.title ?? null,
          status: station.status, order: station.order, responsibility: station.responsibility })) })),
      questions: (entry.operationalWork?.questions ?? []).map(row => ({ id: row.id, revision: row.revision, action: row.action?.type ?? null,
        questionId: row.action?.questionId ?? null, phase: row.action?.phase ?? null, station: row.station?.stationId ?? null,
        bound: Boolean(row.productBinding) }))
    }
  }
}

export function realizationSummary(map, realization, authority, project, selectedTargetId, readSource = readProductFilesystemSource) {
  if (!map || !realization) return null
  const active = map.nodes.filter(node => node.lifecycle === "active")
  const records = realization.records ?? [], evidence = realization.evidence ?? []
  const targets = authority?.targets ?? []
  const targetRows = targets.filter(target => authority.repositories?.some(repo => repo.id === target.repositoryId
    && resolve(repo.root) === project.root && repo.role === "active"))
  const target = selectedTargetId ? targets.find(row => row.id === selectedTargetId && targetRows.some(candidate => candidate.id === row.id))
    : targetRows.length === 1 ? targetRows[0] : null
  const targetId = target?.id ?? null
  const views = active.map(node => {
    const rows = records.filter(row => row.nodeId === node.id && row.targetId === targetId && row.contractRevision === node.contractRevision)
    const current = rows.at(-1) ?? null
    const evidenceRows = current ? (current.evidenceIds ?? []).map(id => evidence.find(row => row.id === id)).filter(Boolean) : []
    const criteria = node.contract?.verification?.value ?? []
    const requiredCriteria = targetId ? criteria.filter(row => row.targetId === targetId) : []
    const criteriaCovered = requiredCriteria.length > 0 && requiredCriteria.every(criterion => evidenceRows.some(row => row.targetId === targetId
      && row.provenance?.verification === "observed" && row.criterionIds?.includes(criterion.id)))
    const contractRef = productObjectRef(map, "node-contract", node.id)
    const contractCurrent = evidenceRows.length > 0 && evidenceRows.every(row => row.sourceSignature?.kind === "contract"
      && row.sourceSignature.id === node.id && row.sourceSignature.hash === contractRef.semanticHash
      && row.sourceSignature.revision === contractRef.revision)
    const nodeIds = [node.id]
    const baselineCode = productSignatures({ map }, { nodeIds }).filter(row => row.kind === "code")
    const snapshot = { map, realization, authority }
    const codeEvidenceIds = targetId && realization.codeBaselines?.length
      ? productTargetEvidence(snapshot, { nodeIds, sourceIds: baselineCode.map(ref => ref.id), targetId }).codeEvidenceIds
      : []
    const requiredCode = codeEvidenceIds.length
      ? productSignatures(snapshot, { nodeIds, targetId, evidenceIds: codeEvidenceIds, codeBaselineEvidenceIds: codeEvidenceIds }).filter(row => row.kind === "code")
      : baselineCode
    let codeCurrent = Boolean(targetId)
    const codeChecks = []
    for (const ref of requiredCode) {
      const source = map.sources.find(row => row.id === ref.id)
      const cited = evidenceRows.some(row => row.targetId === targetId && row.provenance?.verification === "observed"
        && row.codeSignatures?.some(signature => signature.id === ref.id && signature.hash === ref.hash && signature.revision === ref.revision))
      let actual = null
      try {
        if (source?.locator) actual = hashProductValue(readSource({ source, authority }).content)
      } catch {}
      const current = Boolean(cited && actual === ref.hash)
      codeCurrent &&= current
      codeChecks.push({ sourceId: ref.id, recordedHash: ref.hash, currentHash: actual, current })
    }
    const observed = Boolean(targetId && current?.status === "verified" && evidenceRows.length
      && evidenceRows.every(row => row.provenance?.verification === "observed" && row.targetId === targetId))
    const verified = Boolean(observed && contractCurrent && criteriaCovered && codeCurrent && !(current.remainingDifference ?? []).length)
    const built = Boolean(current && ["partial", "candidate", "verified", "defective"].includes(current.status))
    const gap = !verified
    return { nodeId: node.id, desired: node.status === "accepted", built, verified, gap,
      realizationStatus: current?.status ?? null, evidenceIds: evidenceRows.map(row => row.id), targetId,
      proofState: !targetId ? "target-unselected" : !current ? "no-current-record" : verified ? "current-observed-proof" : "proof-incomplete-or-stale",
      criteria: requiredCriteria.map(row => ({ id: row.id, covered: evidenceRows.some(item => item.targetId === targetId && item.provenance?.verification === "observed" && item.criterionIds?.includes(row.id)) })),
      codeChecks, contractCurrent, targetOptions: targetRows.map(row => ({ id: row.id, appId: row.appId, repositoryId: row.repositoryId, environmentId: row.environmentId })),
      remainingDifference: current?.remainingDifference ?? [] }
  })
  return { targetId, targetOptions: targetRows.map(row => ({ id: row.id, appId: row.appId, repositoryId: row.repositoryId, environmentId: row.environmentId })),
    desired: views.filter(row => row.desired).length, built: views.filter(row => row.desired && row.built).length,
    verified: views.filter(row => row.desired && row.verified).length, gaps: views.filter(row => row.desired && row.gap).length,
    nodes: views }
}

function treeFor(map) {
  const children = new Map()
  for (const node of map.nodes) {
    const parent = node.parentId ?? null
    children.set(parent, [...(children.get(parent) ?? []), node.id])
  }
  const byId = new Map(map.nodes.map(node => [node.id, node]))
  const visit = (id, seen = new Set()) => {
    if (seen.has(id)) return null
    const node = byId.get(id); if (!node) return null
    const next = new Set(seen); next.add(id)
    return { id: node.id, title: node.title, purpose: node.purpose, outcome: node.outcome, lifecycle: node.lifecycle,
      status: node.status, parentId: node.parentId, children: (children.get(id) ?? []).map(child => visit(child, next)).filter(Boolean) }
  }
  return (children.get(null) ?? []).map(id => visit(id)).filter(Boolean)
}

function detailsFor(map) {
  return map.nodes.map(node => ({ id: node.id, parentId: node.parentId, title: node.title, purpose: node.purpose,
    outcome: node.outcome, scope: node.scope, status: node.status, lifecycle: node.lifecycle, contractRevision: node.contractRevision,
    sourceIds: node.sourceIds, openDecisionIds: node.openDecisionIds, dependencies: map.edges.filter(edge => edge.from === node.id || edge.to === node.id),
    requirements: map.requirements.filter(row => row.coverage.some(link => link.nodeId === node.id)),
    contract: PRODUCT_CONTRACT_AREAS.map(id => {
      const row = node.contract?.[id]
      return { id, applicability: row?.applicability ?? "unspecified", value: row?.value ?? null, reason: row?.reason ?? null,
        ownerRef: row?.ownerRef ?? null, resolvedHash: row?.resolvedHash ?? null }
    })
  }))
}

function lastProjectWork(state) {
  const { project, authority } = state
  let latest = 0
  const noteFile = (path, owner) => {
    try {
      const file = lstatSync(path)
      if (!file.isFile() || file.mtimeMs <= latest) return
      if (owner) {
        const local = relative(owner, realpathSync(path))
        if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) return
      }
      latest = file.mtimeMs
    } catch {}
  }
  const noteFiles = (owner, directory, include) => {
    const path = resolve(owner, directory)
    try {
      if (realpathSync(path) !== path) return
      for (const file of readdirSync(path, { withFileTypes: true })) {
        if (file.isFile() && include(file.name)) noteFile(resolve(path, file.name), owner)
      }
    } catch {}
  }

  const owners = new Set([project.root])
  if (authority?.authorityRoot) owners.add(authority.authorityRoot)
  const registration = resolve(project.root, ".desyium/new-project.json")
  if (existsSync(registration)) {
    noteFile(registration, project.root)
    owners.add(resolve(project.root, ".desyium/intake"))
  }
  for (const owner of owners) {
    for (const directory of [".desyium/work", ".desyium/question-workflow", ".desyium/issues"]) {
      noteFiles(owner, directory, name => /^[a-z0-9][a-z0-9_-]*\.json$/i.test(name) && name !== "active.json")
    }
    for (const path of [".desyium/product-map/manifest.json", "PROJECT.md", "project.md", "PROJECT_MEMORY.md"]) {
      noteFile(resolve(owner, path), owner)
    }
  }
  if (authority?.memoryPath && isAbsolute(authority.memoryPath)) noteFile(authority.memoryPath)
  if (project.draftPath) noteFile(project.draftPath)

  const git = (...args) => {
    const result = spawnSync("git", ["--no-optional-locks", "-C", project.root, ...args], { encoding: "utf8", timeout: 1200, windowsHide: true })
    return result.status === 0 ? result.stdout : null
  }
  const edited = git("ls-files", "-m", "-o", "--exclude-standard", "-z", "--", ".")
  if (edited === null) noteFiles(project.root, ".", name => /\.md$/i.test(name))
  else {
    const committed = Date.parse(git("log", "-1", "--format=%cI", "--", ".")?.trim())
    if (Number.isFinite(committed)) latest = Math.max(latest, committed)
    const staged = git("diff", "--cached", "--relative", "--name-only", "-z", "--", ".") ?? ""
    for (const path of new Set([...edited.split("\0"), ...staged.split("\0")])) {
      if (path && !path.split("/").includes(".desyium")) noteFile(resolve(project.root, path), project.root)
    }
  }
  return latest > 0 ? new Date(latest).toISOString() : null
}

function projectCard(state, summary = realizationSummary(state.map, state.realization, state.authority, state.project, state.project.targetId)) {
  return { key: state.project.key, projectId: state.projectId, label: state.project.label ?? state.projectId ?? basename(state.project.root),
    status: state.status, route: state.status === "initial-planning" ? state.status : state.entry.route, revision: state.map?.revision ?? null,
    purpose: state.map?.purpose ?? null, summary: summary ? { desired: summary.desired, built: summary.built, verified: summary.verified, gaps: summary.gaps } : null,
    blockers: state.entry.blockers ?? [] }
}

function readIntakePreview(root) {
  if (!existsSync(resolve(root, ".desyium/new-project.json"))) return null
  const project = openNewProject(basename(root), dirname(root))
  if (project.status !== "initial-planning" || !project.intake) return null
  const work = readQuestionWork(project.intake.authorRoot, project.intake.workId)
  const graph = work.graph
  const capabilities = graph?.capabilities ?? []
  const title = id => id.replaceAll("-", " ").replace(/^./, first => first.toUpperCase())
  const nodes = capabilities.map(item => ({
    id: item.id, parentId: item.parentId ?? null, kind: item.kind ?? "product", title: item.title ?? title(item.id),
    purpose: item.desired, outcome: item.desired, scope: item.currentOwner, lifecycle: "active",
    status: "draft", contractRevision: work.revision, contract: {}, openDecisionIds: [], sourceIds: [project.source.id]
  }))
  const requirements = (graph?.requirements ?? []).map(row => ({
    id: row.id, description: row.description, acceptanceStatus: "Exploration requirement",
    acceptance: row.acceptance,
    coverage: capabilities.filter(item => item.requirements.includes(row.id)).map(item => ({ nodeId: item.id }))
  }))
  const edges = capabilities.flatMap(item => item.dependencies.map(to => ({ from: item.id, to, kind: "depends-on" })))
  const questions = (graph?.questions ?? []).flatMap(question => {
    const nodeIds = capabilities.filter(item => item.requirements.some(id => question.requirements.includes(id))).map(item => item.id)
    if (!nodeIds.length) return []
    const answer = work.answers[question.id]
    return [{
      workId: work.id, questionId: question.id, nodeIds, phase: question.phase,
      question: question.question, outcome: answer?.outcome ?? null,
      summary: answer?.summary ?? null, followupCount: answer?.followups?.length ?? 0,
      followups: answer?.followups ?? [],
      invocation: answer?.invocation ?? null, exploration: true
    }]
  })
  const productNodes = nodes.filter(node => node.kind === "product")
  return { exploration: { title: project.title, purpose: graph?.purpose ?? null, next: project.next, authorRoot: project.intake.authorRoot, revision: work.revision },
    tree: treeFor({ nodes: productNodes }), features: detailsFor({ nodes: productNodes, requirements, edges }), decisions: [],
    delivery: treeFor({ nodes: nodes.filter(node => node.kind === "delivery").map(node => ({
      ...node, parentId: productNodes.some(productNode => productNode.id === node.parentId) ? null : node.parentId
    })) }),
    sources: [{ id: project.source.id, kind: "Original request", locator: project.source.path, hash: project.source.hash, exactText: project.description }],
    stages: { mappedQuestions: questions, ledgers: [] } }
}

export function readProductWorkspaceModel({ projects, projectKey: selectedKey = null } = {}) {
  const configured = normalizeProjects(projects)
  if (selectedKey == null) return { projects: configured.map(project => {
    const state = readProjectState(project)
    return { ...projectCard(state), lastWorkedAt: lastProjectWork(state) }
  }) }
  if (!keyPattern.test(selectedKey)) throw Object.assign(new Error("Invalid project key"), { statusCode: 400, code: "INVALID_PROJECT_KEY" })
  const project = configured.find(row => row.key === selectedKey)
  if (!project) throw Object.assign(new Error("Unknown configured project"), { statusCode: 404, code: "UNKNOWN_PROJECT" })
  const state = readProjectState(project, { includeQuestionSummaries: true })
  const intake = !state.map && state.status === "initial-planning" ? readIntakePreview(project.root) : null
  if (intake) return { project: { ...projectCard(state), status: "initial-planning", route: "initial-planning" }, entry: { ...state.entry, route: "initial-planning", next: intake.exploration.next }, map: null, progress: null, ...intake }
  const progress = realizationSummary(state.map, state.realization, state.authority, state.project, state.project.targetId)
  return { project: projectCard(state, progress), entry: state.entry, map: state.map, realization: state.realization,
    tree: state.map ? treeFor(state.map) : null, features: state.map ? detailsFor(state.map) : null,
    // The planning tree as the owner plans: pages as branches, composed of blocks and components.
    pageTree: state.map ? pageTree(state.map) : null,
    // The blueprint: every decision the product needs, decided, assumed or
    // open, with what the repository built that the map does not place, and
    // the map's revision history (lib/product-map-blueprint.mjs).
    blueprint: state.map ? workspaceBlueprint(state) : null,
    decisions: state.map?.decisions ?? null, sources: state.map?.sources?.map(source => ({ id: source.id, kind: source.kind, locator: source.locator,
      section: source.section ?? null, revision: source.revision ?? null, hash: source.hash ?? null, status: source.status ?? null,
      exactText: source.retention ? source.exactText ?? null : null })) ?? null,
    progress,
    stages: state.entry.operationalWork ?? null,
    error: state.error ? { code: state.error.code ?? "AUTHORITY_CONFLICT", message: state.error.message } : null }
}

function normalizeProjects(projects) {
  if (!Array.isArray(projects)) throw new TypeError("projects must be an explicit registry array")
  const rows = projects.map(input => {
    const root = safeRoot(input?.root), locator = parseLocator(root, input.locator)
    if (input.locator && !meaningful(input.locator.projectId)) throw new TypeError("An explicit locator needs its declared projectId")
    return { key: projectKey(root), root, locator, draftPath: input.draftPath ? resolve(input.draftPath) : null, targetId: meaningful(input.targetId) ? input.targetId.trim() : null, label: meaningful(input.label) ? input.label.trim() : null }
  })
  if (new Set(rows.map(row => row.key)).size !== rows.length) throw new TypeError("Duplicate project roots in workspace registry")
  return rows
}

async function catalogueData(project, kind, query) {
  if (!catalogueKinds.has(kind)) throw Object.assign(new Error("Unknown catalogue kind"), { statusCode: 400, code: "UNKNOWN_CATALOGUE_KIND" })
  let data
  if (registryKinds.includes(kind)) data = await loadLayeredRecords(project.root, kind)
  else if (kind === "features") data = await loadFeatures()
  else if (kind === "architectures") data = await loadArchitectures()
  else data = await loadExperiences()
  const collection = kind === "features" ? "features" : kind === "architectures" ? "architectures" : kind === "experiences" ? "experiences" : kind
  const records = Array.isArray(data?.[collection]) ? data[collection] : []
  return { kind, query, count: records.length, records: findRecords(records, query) }
}

async function principlesData(project) {
  const catalogue = await loadPrinciples(project.root)
  return { schemaVersion: catalogue.schemaVersion, global: catalogue.global ?? null, routes: catalogue.routes ?? [] }
}

const workspaceOrigin = (host, port) => new URL(`http://${host.includes(":") ? `[${host}]` : host}:${port}`).origin

function expectedAuthority(request, host, port) {
  const header = request.headers.host
  if (!header) return false
  let parsed
  try { parsed = new URL(`http://${header}`) } catch { return false }
  if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return false
  if (parsed.hostname.toLowerCase() !== new URL(workspaceOrigin(host, port)).hostname.toLowerCase() || Number(parsed.port || 80) !== port) return false
  const origin = request.headers.origin
  if (origin) {
    try {
      const parsedOrigin = new URL(origin)
      if (parsedOrigin.protocol !== "http:" || parsedOrigin.origin !== workspaceOrigin(host, port)) return false
    } catch { return false }
  }
  return true
}

function routeKey(pathname) {
  const match = pathname.match(/^\/api\/projects\/([^/]+)$/)
  if (!match) return null
  let key
  try { key = decodeURIComponent(match[1]) } catch { return "!invalid" }
  return keyPattern.test(key) ? key : "!invalid"
}

async function readWorkspaceDetails(configured, key) {
  const value = readProductWorkspaceModel({ projects: configured, projectKey: key })
  const project = configured.find(row => row.key === key)
  try { value.issues = readProjectIssues(project.root, { includeShared: true }) }
  catch (error) { value.issues = []; value.issueError = error.message }
  const workRoot = value.exploration?.authorRoot ?? (project.draftPath ? project.root : null)
  if (!workRoot) return value
  try {
    const ledgers = await loadWorkPlanLedgers(workRoot)
    value.stages = { ...value.stages, ledgers: safeEntry({ operationalWork: { ledgers } }).operationalWork.ledgers }
  } catch {
    value.stages = { ...value.stages, ledgers: [], unavailable: true }
  }
  return value
}

export async function writeProductWorkspaceSnapshot({ projects, registeredProjects = [], path } = {}) {
  const configured = normalizeProjects(projects)
  const keys = new Set(configured.map(project => project.key))
  configured.push(...normalizeProjects(registeredProjects).filter(project => !keys.has(project.key)))
  const { projects: cards } = readProductWorkspaceModel({ projects: configured })
  const details = Object.fromEntries(await Promise.all(cards.map(async card => {
    const { map, realization, ...value } = await readWorkspaceDetails(configured, card.key)
    return [card.key, { ...value, map: map ? { purpose: map.purpose } : null }]
  })))
  const asset = url => readFileSync(new URL(staticAssets.get(url)[0], import.meta.url), "utf8")
  const snapshot = JSON.stringify({ projects: cards, details }).replaceAll("<", "\\u003c")
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'">'
  const html = asset("/")
    .replace('<link rel="stylesheet" href="/tokens.css">', () => "<style>" + asset("/tokens.css") + "</style>")
    .replace('<link rel="stylesheet" href="/workspace.css">', () => "<style>" + asset("/workspace.css") + "</style>")
    .replace('<script type="module" src="/workspace.mjs"></script>', () => csp +
      '<script type="application/json" id="workspace-snapshot">' + snapshot + '</script><script type="module">' + asset("/workspace.mjs") + "</script>")
    .replace("Local, read-only view of the declared Dysium project records.", "Local project snapshot · " + new Date().toISOString())
  const output = resolve(path)
  writeFileSync(output, html, { flag: "wx", mode: 0o600 })
  return output
}

export function startProductWorkspace({ projects, registeredProjects = null, host = "127.0.0.1", port = 0 } = {}) {
  if (!isLoopback(host)) throw new TypeError("The workspace service can bind only to a loopback host")
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new TypeError("port must be an integer from 0 to 65535")
  const explicitProjects = normalizeProjects(projects)
  const explicitKeys = new Set(explicitProjects.map(row => row.key))
  const server = createServer(async (request, response) => {
    if (!expectedAuthority(request, host, server.address()?.port ?? port)) return json(response, 403, problem(403, "FOREIGN_ORIGIN", "Request host or origin is outside this local workspace"))
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.setHeader("allow", "GET, HEAD")
      return json(response, 405, problem(405, "METHOD_NOT_ALLOWED", "This workspace is read-only"))
    }
    let url
    try { url = new URL(request.url, workspaceOrigin(host, server.address()?.port ?? port)) } catch { return json(response, 400, problem(400, "INVALID_URL", "Request URL is invalid")) }
    try {
      let value
      if (!url.pathname.startsWith("/api/")) {
        const asset = staticAssets.get(url.pathname)
        if (!asset) return json(response, 404, problem(404, "NOT_FOUND", "No such workspace asset"))
        const body = readFileSync(new URL(asset[0], import.meta.url))
        response.writeHead(200, { ...noStore, "content-type": asset[1] })
        return request.method === "HEAD" ? response.end() : response.end(body)
      }
      const configured = registeredProjects
        ? [...explicitProjects, ...normalizeProjects(registeredProjects()).filter(row => !explicitKeys.has(row.key))]
        : explicitProjects
      if (url.pathname === "/api/projects") value = readProductWorkspaceModel({ projects: configured })
      else {
        const key = routeKey(url.pathname)
        if (key) {
          if (key === "!invalid") return json(response, 400, problem(400, "INVALID_PROJECT_KEY", "Project key is invalid"))
          value = await readWorkspaceDetails(configured, key)
        } else if (url.pathname === "/api/catalogue") {
          const projectKey = url.searchParams.get("project")
          if (!projectKey || !keyPattern.test(projectKey)) return json(response, 400, problem(400, "PROJECT_REQUIRED", "Choose a configured project"))
          const project = configured.find(row => row.key === projectKey)
          if (!project) return json(response, 404, problem(404, "UNKNOWN_PROJECT", "Unknown configured project"))
          const kind = url.searchParams.get("kind") ?? "components", query = url.searchParams.get("q") ?? ""
          if (query.length > 200) return json(response, 400, problem(400, "QUERY_TOO_LONG", "Search is limited to 200 characters"))
          value = await catalogueData(project, kind, query)
        } else if (url.pathname === "/api/principles") {
          const projectKey = url.searchParams.get("project")
          if (!projectKey || !keyPattern.test(projectKey)) return json(response, 400, problem(400, "PROJECT_REQUIRED", "Choose a configured project"))
          const project = configured.find(row => row.key === projectKey)
          if (!project) return json(response, 404, problem(404, "UNKNOWN_PROJECT", "Unknown configured project"))
          value = await principlesData(project)
        } else return json(response, 404, problem(404, "NOT_FOUND", "No such workspace endpoint"))
      }
      if (request.method === "HEAD") { response.writeHead(200, { ...noStore, "content-type": "application/json; charset=utf-8" }); return response.end() }
      return json(response, 200, value)
    } catch (error) {
      const status = error.statusCode ?? 409
      return json(response, status, problem(status, error.code ?? "WORKSPACE_READ_FAILED", error.message))
    }
  })
  server.listen(port, host)
  return { server, get origin() { const address = server.address(); return address && typeof address === "object" ? workspaceOrigin(host, address.port) : null },
    close: () => new Promise((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose())) }
}
