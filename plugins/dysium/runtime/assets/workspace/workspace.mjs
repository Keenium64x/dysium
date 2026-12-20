const app = document.querySelector("#app")
const projectPicker = document.querySelector("#project-picker")
const projectTrigger = document.querySelector("#project-trigger")
const projectSearch = document.querySelector("#project-search")
const projectOptions = document.querySelector("#project-options")
const embedded = document.querySelector("#workspace-snapshot")
const snapshot = embedded ? JSON.parse(embedded.textContent) : null
const lastProjectStorageKey = "dysium.workspace.last-project"
let lastProjectKey = null
try { lastProjectKey = localStorage.getItem(lastProjectStorageKey) } catch {}
const statusBadge = document.querySelector("#project-status")
const state = { projects: [], projectKey: "", project: null, surface: "plan", mapView: "blueprint", featureId: "", tab: "Overview", catalogue: null, catalogueKind: "components", catalogueQuery: "", catalogueId: "", principles: null, principleId: "", issueFilter: "active" }

function node(tag, { className, text, attrs = {}, children = [] } = {}) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined) continue
    if (name.startsWith("aria-")) { element.setAttribute(name, String(value)); continue }
    if (value === false) continue
    if (name === "dataset") Object.assign(element.dataset, value)
    else if (name in element && name !== "role") element[name] = value
    else element.setAttribute(name, value === true ? "" : String(value))
  }
  element.append(...children.filter(Boolean))
  return element
}

function button(text, action, attrs = {}) {
  const result = node("button", { text, attrs: { type: "button", ...attrs } })
  result.addEventListener("click", action)
  return result
}

async function request(path) {
  if (snapshot) {
    if (path === "/api/projects") return { projects: snapshot.projects }
    const key = path.split("/").at(-1)
    if (Object.hasOwn(snapshot.details, key)) return snapshot.details[key]
    throw new Error("This view is unavailable in the local snapshot.")
  }
  const response = await fetch(path, { headers: { accept: "application/json" }, credentials: "same-origin", cache: "no-store" })
  const data = await response.json()
  if (!response.ok) throw new Error(data?.error?.message ?? `Request failed (${response.status})`)
  return data
}

function statusLabel(status) {
  return ({ draft: "Draft preview", ready: "Current", stale: "Needs refresh", conflict: "Needs recovery", "adoption-required": "Adoption needed",
    "diagnosis-required": "Needs diagnosis", "initial-planning": "Initial planning", unmapped: "Not mapped" })[status] ?? status ?? "Unknown"
}

function setStatus(status) {
  statusBadge.textContent = statusLabel(status)
  statusBadge.dataset.state = status ?? "unknown"
}

function recentlyWorkedProjects() {
  return state.projects.filter(project => project.lastWorkedAt)
    .sort((a, b) => b.lastWorkedAt.localeCompare(a.lastWorkedAt) || a.label.localeCompare(b.label))
    .slice(0, 5)
}

function fillProjectPicker() {
  const current = state.projects.find(project => project.key === state.projectKey)
  projectTrigger.textContent = current?.label ?? "Choose a project"
  const query = projectSearch.value.trim().toLowerCase()
  const sorted = [...state.projects].sort((a, b) => a.label.localeCompare(b.label))
  const recentProjects = recentlyWorkedProjects()
  const rest = sorted.filter(project => !recentProjects.includes(project))
  const rows = projects => node("ul", { className: "project-results", children: projects.map(project => {
    const select = button("", () => {
      projectPicker.open = false
      projectSearch.value = ""
      projectTrigger.focus()
      loadProject(project.key).catch(error => app.replaceChildren(notice("Project could not be loaded", error.message, "danger")))
    }, { "aria-current": project.key === state.projectKey ? "true" : null })
    select.append(node("strong", { text: project.label }), node("span", { text: statusLabel(project.status) }))
    return node("li", { children: [select] })
  }) })
  if (query) {
    const matches = sorted.filter(project => (project.label + " " + (project.projectId ?? "")).toLowerCase().includes(query))
    projectOptions.replaceChildren(matches.length ? rows(matches) : node("p", { className: "muted", text: "No matching projects." }))
    return
  }
  projectOptions.replaceChildren(...[
    recentProjects.length ? node("p", { className: "project-menu-heading", text: "Recent projects" }) : null,
    recentProjects.length ? rows(recentProjects) : null,
    rest.length ? node("details", { attrs: { open: recentProjects.length === 0 }, children: [
      node("summary", { text: "More projects (" + rest.length + ")" }), rows(rest)
    ] }) : null
  ].filter(Boolean))
}

function renderHeading(title, description, actions = []) {
  return node("div", { className: "page-heading", children: [
    node("div", { children: [node("p", { className: "eyebrow", text: "Dysium product workspace" }), node("h1", { text: title }), node("p", { className: "subheading", text: description })] }),
    node("nav", { className: "surface-nav", attrs: { "aria-label": "Workspace views" }, children: actions })
  ] })
}

function surfaceButton(label, value) {
  return button(label, async () => {
    state.surface = value
    if (value === "catalogue" && !state.catalogue) await loadCatalogue()
    if (value === "principles" && !state.principles) await loadPrinciples()
    render()
  }, { "aria-pressed": state.surface === value })
}

function summaryCards(progress) {
  // A system blueprint counts what it plans: units, pages, gaps, assumptions.
  const system = state.project?.blueprint?.system
  const rows = system ? [["Functional units", system.units.length], ["Pages", system.pages.pages.length], ["Gaps", system.gaps.length], ["Assumed, owed review", system.assumptions.length]]
    : progress ? [["Desired", progress.desired], ["Built", progress.built], ["Verified", progress.verified], ["Gaps", progress.gaps]]
    : [["Desired", null], ["Built", null], ["Verified", null], ["Gaps", null]]
  return node("div", { className: "summary-grid", attrs: { "aria-label": "Project progress" }, children: rows.map(([label, value]) =>
    node("div", { className: "summary-card", children: [node("span", { text: label }), node("strong", { text: value === null ? "—" : String(value) })] })) })
}

function notice(title, body, tone = "warning") {
  return node("section", { className: "notice-card", attrs: { "data-tone": tone, role: "status" }, children: [node("h2", { text: title }), node("p", { text: body })] })
}

function render() { renderProjectState(state.project) }

function renderProjectState(project) {
  const title = project?.label ?? "Configured project"
  if (!project || !project.map && !project.exploration) {
    const body = project?.blockers?.map(row => `${row.code}: ${row.message}`).join("\n")
    const stateTitle = project?.status === "adoption-required" ? "No canonical map is published yet"
      : project?.status === "stale" ? "Project evidence needs refresh" : project?.status === "conflict" ? "Project authority needs recovery"
        : "This project has no mapped records"
    setStatus(project?.status)
    app.replaceChildren(renderHeading(title, project?.purpose ?? "The workspace will show the declared project map and its current evidence when they are available."),
      notice(stateTitle, body || "Progress is unavailable until canonical project records can be read."),
      node("p", { className: "empty-state", text: "No progress totals are inferred for this state." }), project?.issues?.length || project?.issueError ? renderProblems(project) : null)
    return
  }
  setStatus(project.status)
  // A system planned with the system builder IS its page: the method's steps,
  // nothing from the views that came before it.
  if (project.blueprint?.system && !["catalogue", "principles", "problems"].includes(state.surface)) return app.replaceChildren(renderSystemPage(project))
  if (project.blueprint?.system) return app.replaceChildren(renderSystemHeader(project), state.surface === "catalogue" ? renderCatalogue() : state.surface === "principles" ? renderPrinciples() : renderProblems(project))
  app.replaceChildren(renderHeading(title, project.map?.purpose ?? project.exploration?.purpose ?? "Explore the initial plan and open questions.", [
    surfaceButton("Product plan", "plan"), surfaceButton("Work", "work"), surfaceButton("Problems", "problems"),
    ...(snapshot ? [] : [surfaceButton("Catalogue", "catalogue"), surfaceButton("Principles", "principles")])
  ]), project.exploration ? notice("Initial exploration", project.exploration.revision
    ? "This outline records proposed capabilities and planning questions. The detailed product map is awaiting review and publication."
    : "The original request is saved. The first exploration will propose a structure and questions.")
    : project.status === "draft" ? notice("Draft preview", "Explore the plan and its requirements here. This revision has not been published.") : summaryCards(project.progress), state.surface === "catalogue" ? renderCatalogue() : state.surface === "principles" ? renderPrinciples()
      : state.surface === "problems" ? renderProblems(project)
        : state.surface === "work" ? renderWorkStages(project.stages?.ledgers ?? [], project.exploration?.next ?? project.entry?.next, project.delivery ?? [])
          : renderPlan())
}

function findFeature(id) { return state.project?.features?.find(feature => feature.id === id) ?? null }

function treePath(rows, id) {
  for (const item of rows) {
    if (item.id === id) return [item]
    const childPath = treePath(item.children ?? [], id)
    if (childPath.length) return [item, ...childPath]
  }
  return []
}

function selectCapability(id) {
  state.featureId = id
  state.tab = "Overview"
  render()
  const cards = app.querySelectorAll(".map-node")
  const selected = [...cards].find(card => card.dataset.capabilityId === id)
  const focused = selected ?? cards[0]
  focused?.focus({ preventScroll: true })
}

const KIND_LABELS = { page: "Page", "utility-page": "Utility page", block: "Block", component: "Component", unplaced: "Owed", stored: "Stored", function: "Does",
  stage: "Stage", actor: "Actor", object: "Stored record", control: "Control", app: "App",
  "decision-decided": "Decided", "decision-assumed": "Assumed", "decision-open": "Open", "decision-waiting": "Waiting", "decision-proposed": "Proposed", "decision-not-applicable": "Not applicable" }
function capabilityCard(item, root = false) {
  if (item.kind) return plannedCard(item, root)
  const count = item.children?.length ?? 0
  const active = state.featureId === item.id
  const control = button("", () => selectCapability(item.id), {
    className: root ? "map-node map-root" : "map-node", "aria-current": active ? "true" : null,
    dataset: { capabilityId: item.id }
  })
  control.append(node("strong", { text: item.title }),
    node("span", { text: count ? String(count) + (count === 1 ? " subcapability" : " subcapabilities") : state.project.exploration ? "View plan" : "View contract" }))
  return control
}

// A node of the page tree: what kind of planning decision it is, what it
// decides, and what is still owed under it.
function plannedCard(item, root = false) {
  const owed = item.owed ?? []
  const control = button("", () => { state.mapNodeId = item.id; selectCapability(item.featureId ?? "") }, {
    className: ["map-node", `map-node--${item.kind}`, root ? "map-root" : "", owed.length ? "map-node--owed" : ""].filter(Boolean).join(" "),
    "aria-current": state.mapNodeId === item.id ? "true" : null, title: owed.length ? `Owed: ${owed.join("; ")}` : item.note ?? "",
    dataset: { capabilityId: item.featureId ?? "", planId: item.id }
  })
  const checks = item.checks ? Object.entries(item.checks).map(([label, ok]) => `${ok ? "✓" : ok === false ? "✗" : "?"} ${label === "source of truth" ? "home" : label}`).join("  ") : null
  control.append(...[node("small", { className: "map-kind", text: KIND_LABELS[item.kind] ?? item.kind }), node("strong", { text: item.title }),
    item.note ? node("span", { text: item.note }) : null, checks ? node("span", { className: "map-checks", text: checks }) : null,
    owed.length ? node("span", { className: "map-owed", text: `${owed.length} owed: ${owed[0]}` }) : null].filter(Boolean))
  return control
}

// expand is true (everything), false, or a test per item: the blueprint opens
// on its stages and opens a branch when it is chosen.
function mapBranch(items, expand) {
  if (!items.length) return null
  return node("ul", { className: "map-branches", children: items.map(item => node("li", {
    children: [capabilityCard(item), (typeof expand === "function" ? expand(item) : expand) ? mapBranch(item.children ?? [], expand) : null]
  })) })
}

const READABLE = .7
function attachMapNavigation(viewport, chart, top, label, viewKey, whole) {
  const saved = state.mapCamera?.key === viewKey ? state.mapCamera : null
  let scale = saved?.scale ?? 1
  const remember = () => {
    if (viewport.isConnected) state.mapCamera = { key: viewKey, scale, left: viewport.scrollLeft, top: viewport.scrollTop }
  }
  const apply = value => {
    scale = Math.max(.12, Math.min(2, value))
    chart.style.zoom = String(scale)
    label.textContent = Math.round(scale * 100) + "%"
  }
  const zoom = (factor, clientX, clientY) => {
    const bounds = viewport.getBoundingClientRect()
    const x = clientX ?? bounds.left + bounds.width / 2
    const y = clientY ?? bounds.top + bounds.height / 2
    const before = chart.getBoundingClientRect()
    apply(scale * factor)
    const after = chart.getBoundingClientRect()
    viewport.scrollLeft += after.left + (x - before.left) * after.width / before.width - x
    viewport.scrollTop += after.top + (y - before.top) * after.height / before.height - y
    remember()
  }
  const center = (target = chart) => {
    const visible = viewport.getBoundingClientRect()
    const focus = target.getBoundingClientRect()
    viewport.scrollLeft += focus.left + focus.width / 2 - (visible.left + viewport.clientWidth / 2)
    const top = chart.getBoundingClientRect().top
    viewport.scrollTop += top - visible.top + (chart.getBoundingClientRect().height - viewport.clientHeight) / 2
  }
  const fit = () => {
    apply(1)
    apply(Math.min(1, (viewport.clientWidth - 12) / chart.offsetWidth, (viewport.clientHeight - 12) / chart.offsetHeight))
    center()
    remember()
  }

  viewport.addEventListener("scroll", remember, { passive: true })
  viewport.addEventListener("wheel", event => {
    if (!event.deltaY || event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    event.preventDefault()
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
    zoom(Math.exp(-Math.max(-100, Math.min(100, delta)) * .004), event.clientX, event.clientY)
  }, { passive: false })
  viewport.addEventListener("keydown", event => {
    if (event.key === "+" || event.key === "=") zoom(1.2)
    else if (event.key === "-") zoom(1 / 1.2)
    else if (event.key === "0") fit()
    else return
    event.preventDefault()
  })

  let drag
  let suppressClick = false
  const finishDrag = () => { drag = undefined; delete viewport.dataset.panning }
  viewport.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick = false
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop }
  })
  viewport.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return
    const dx = drag.x - event.clientX
    const dy = drag.y - event.clientY
    if (!suppressClick) {
      if (Math.hypot(dx, dy) < 5) return
      suppressClick = true
      viewport.setPointerCapture(event.pointerId)
      viewport.dataset.panning = "true"
    }
    viewport.scrollLeft = drag.left + dx
    viewport.scrollTop = drag.top + dy
  })
  for (const type of ["pointerup", "pointercancel"]) {
    viewport.addEventListener(type, event => { if (drag?.id === event.pointerId) finishDrag() })
  }
  viewport.addEventListener("lostpointercapture", event => { if (event.target === viewport && drag?.id === event.pointerId) finishDrag() })
  viewport.addEventListener("pointerleave", () => { if (drag && !suppressClick) finishDrag() })
  viewport.addEventListener("click", event => {
    if (!suppressClick || event.detail === 0) return
    suppressClick = false
    event.preventDefault()
    event.stopPropagation()
  }, { capture: true })

  apply(scale)
  requestAnimationFrame(() => {
    if (!viewport.isConnected) return
    if (saved) {
      viewport.scrollLeft = saved.left
      viewport.scrollTop = saved.top
    } else if (whole) {
      fit()
      // A large site fitted whole is too small to read: open it at a readable
      // size on its first page, with Fit for the whole.
      if (scale < READABLE && chart.classList.contains("map-chart--site")) {
        apply(READABLE)
        const seen = viewport.getBoundingClientRect(), at = chart.getBoundingClientRect()
        viewport.scrollLeft += at.left - seen.left
        viewport.scrollTop += at.top - seen.top
      }
    }
    else center(chart.querySelector('.map-node[aria-current="true"]') ?? top)
    remember()
  })
  return { zoom, fit }
}

function mapViewToggle() {
  if (!state.project.pageTree) return null
  return node("div", { className: "map-views", attrs: { role: "group", "aria-label": "Tree view" }, children: [
    state.project.blueprint ? button("Blueprint", () => { state.mapView = "blueprint"; state.mapViewChosen = true; state.mapNodeId = ""; render() }, { "aria-pressed": state.mapView === "blueprint" ? "true" : "false" }) : null,
    button("Pages", () => { state.mapView = "pages"; state.mapNodeId = ""; render() }, { "aria-pressed": state.mapView === "pages" ? "true" : "false" }),
    button("Capabilities", () => { state.mapView = "capabilities"; render() }, { "aria-pressed": state.mapView === "capabilities" ? "true" : "false" })
  ] })
}

function renderCapabilityMap(rows, chosen) {
  const pages = rows.some(row => row.kind)
  const path = pages ? [] : treePath(rows, chosen?.id)
  const whole = state.treeMode === "whole"
  // Keep a leaf alongside its siblings when focused on a single branch.
  const branch = whole ? (rows.length === 1 ? rows[0] : null)
    : path.at(-1)?.children?.length ? path.at(-1) : path.at(-2) ?? (rows.length === 1 ? rows[0] : null)
  const ancestors = whole ? path : branch ? treePath(rows, branch.id) : []
  const crumbs = node("nav", { className: "map-crumbs", attrs: { "aria-label": "Capability path" }, children: [
    button(pages ? "All pages" : "All capabilities", () => { state.treeMode = "whole"; selectCapability("") }, { "aria-current": whole && !path.length ? "location" : null }),
    ...ancestors.map(item => button(item.title, () => { state.treeMode = "branch"; selectCapability(item.id) },
      { "aria-current": item === ancestors.at(-1) ? "location" : null }))
  ] })
  const blueprint = state.mapView === "blueprint" && rows === state.project.blueprint?.tree
  const opened = new Set(blueprint ? treePath(rows, state.mapNodeId).map(item => item.id) : [])
  const top = branch ? capabilityCard(branch, true)
    : node("div", { className: "map-node map-root map-project-root", text: blueprint ? `${state.project.project.label}: blueprint` : pages ? `${state.project.project.label}: pages` : state.project.project.label })
  const chart = node("div", { className: "map-chart", children: [top, mapBranch(branch ? branch.children ?? [] : rows, blueprint ? (whole ? true : item => opened.has(item.id)) : whole || pages)] })
  const viewport = node("div", { className: "map-scroll", attrs: { tabIndex: 0, role: "region", "aria-label": "Capability diagram",
    "aria-describedby": "map-navigation-help", dataset: { mode: whole ? "whole" : "branch" } },
    children: [node("div", { className: "map-stage", children: [chart] })] })
  const label = node("output", { className: "map-scale", text: "100%", attrs: { "aria-label": "Map zoom" } })
  const camera = rows.length ? attachMapNavigation(viewport, chart, top, label,
    JSON.stringify([state.projectKey, whole, branch?.id]), whole) : null
  const tools = camera ? node("div", { className: "map-tools", attrs: { role: "group", "aria-label": "Map navigation" }, children: [
    button(whole ? "Focus branch" : "Entire tree", () => {
      state.treeMode = whole ? "branch" : "whole"
      render()
      app.querySelector(".map-tools button")?.focus()
    }),
    button("−", () => camera.zoom(1 / 1.2), { "aria-label": "Zoom out" }),
    label,
    button("+", () => camera.zoom(1.2), { "aria-label": "Zoom in" }),
    button("Fit", camera.fit, { "aria-label": "Fit tree to view" })
  ] }) : null
  return node("section", { className: "panel capability-map", children: [
    node("div", { className: "map-heading", children: [node("h2", { text: "Project map" }), mapViewToggle(), pages ? null : crumbs, tools] }),
    rows.length ? viewport : node("p", { className: "tree-empty", text: state.mapView === "blueprint" ? "This project has no published product map, so it has no blueprint yet."
      : state.mapView === "pages" && state.project.pageTree
      ? "No page is planned in the product map yet. Planning starts from what is stored and what the app does, and derives the pages from them (the application-architecture leg)."
      : "No capabilities are recorded." }),
    rows.length ? node("p", { className: "map-help", text: "Scroll to zoom · Drag the tree to pan · Click a node to open it",
      attrs: { id: "map-navigation-help" } }) : null
  ] })
}

// The blueprint's totals and the map's history: the plan keeps its revisions
// like source code, each with the reason it changed.
function renderBlueprintSummary() {
  const blueprint = state.project.blueprint
  if (!blueprint || state.mapView !== "blueprint") return null
  const t = blueprint.totals
  const history = blueprint.history ?? []
  return node("section", { className: "panel blueprint-summary", children: [
    node("h2", { text: blueprint.complete ? "Blueprint complete" : "Blueprint not complete" }),
    node("p", { text: `${t.decided} decided · ${t.proposed} proposed · ${t.assumed} assumed by default · ${t.open} open · ${t.waiting} waiting` }),
    node("p", { className: "muted", text: `Built in the repository: ${blueprint.built.total} parts, ${blueprint.built.placed} placed in the blueprint. Building waits until nothing is open, waiting or proposed.` }),
    history.length ? node("details", { className: "blueprint-history", children: [
      node("summary", { text: `History: ${history.length} revision${history.length === 1 ? "" : "s"}` }),
      node("ol", { children: history.slice().reverse().map(row => node("li", { children: [
        node("strong", { text: `Revision ${row.revision}` }), node("span", { text: ` from ${row.baseRevision ?? "nothing"} · ${row.nodes} nodes · ${row.operations.length} change${row.operations.length === 1 ? "" : "s"}` }),
        row.reason ? node("p", { className: "muted", text: row.reason.length > 360 ? row.reason.slice(0, 357) + "..." : row.reason }) : null
      ].filter(Boolean) })) })
    ] }) : null
  ].filter(Boolean) })
}

// One blueprint decision opened: what it asks, where it stands, the default
// and the principle behind it, and how it is answered.
function renderBlueprintDecision() {
  if (state.mapView !== "blueprint") return null
  const item = treePath(state.project.blueprint?.tree ?? [], state.mapNodeId).at(-1)
  const decision = item?.decision
  if (!decision) return null
  return node("section", { className: "panel blueprint-decision", children: [
    node("small", { className: "map-kind", text: KIND_LABELS[item.kind] ?? item.kind }),
    node("h2", { text: decision.question }),
    decision.answer ? node("p", { text: `${decision.state === "assumed" ? "Assumed" : "Answer"}: ${decision.answer}` }) : node("p", { text: "Not decided. It must be decided in the product map before building." }),
    decision.principle ? node("p", { className: "muted", text: `Why: ${decision.principle}` }) : null,
    decision.source ? node("p", { className: "muted", text: `Recorded in: ${decision.source}` }) : null,
    node("p", { className: "muted", text: `Answered in the map as decision bp.${decision.id} (product) or bp.${decision.id}.<instance> (one actor, page, record, block, component or control), through a map draft.` })
  ].filter(Boolean) })
}

function renderPlan() {
  const rows = state.mapView === "blueprint" && state.project.blueprint ? state.project.blueprint.tree
    : state.project.pageTree && state.mapView === "pages" ? state.project.pageTree : state.project.tree ?? []
  const chosen = findFeature(state.featureId) ?? (rows.length === 1 ? findFeature(rows[0].id) : null)
  const detail = chosen ? renderFeature(chosen) : node("section", { className: "panel", children: [node("h2", { text: "Select a project aspect" }), node("p", { className: "muted", text: "Open a node to see what was asked for, the decisions made, and what is left to prove." })] })
  const description = state.project.exploration && state.project.sources?.[0]?.exactText
  const brief = description ? node("details", { className: "panel original-brief", children: [
    node("summary", { text: "Original description" }), node("p", { text: description })
  ] }) : null
  return node("div", { className: "plan-stack", children: [brief, renderBlueprintSummary(), renderCapabilityMap(rows, chosen), renderBlueprintDecision() ?? detail, renderDecisions(state.project.decisions ?? [])].filter(Boolean) })
}

// =============================================================================
// THE SYSTEM VIEW: the system blueprint drawn (blueprint method revision 2)
// =============================================================================
//
// One page per system, in the order the method plans it: the steps, then
// people and the global layer, the data and its station grid (every answer
// coloured by the functional unit that owns it, an unowned one flagged), the
// functional units, the flow relatedness matrix, the category tree and pages
// with their units, navigation in clicks, and the gaps: what Dysium assumes
// and what only the user can answer.

const UNIT_HUES = [152, 28, 212, 340, 88, 262, 190, 8, 120, 300, 48, 232]
const unitHue = (system, id) => UNIT_HUES[Math.max(0, system.units.findIndex((row) => row.id === id)) % UNIT_HUES.length]
const STEP_STATE = { done: "Done", open: "Open", proposed: "Proposed", execution: "Execution", empty: "Empty" }
const BASIS = { words: "from the user's words", assumed: "assumed by Dysium", asked: "asked", confirmed: "confirmed", default: "default", derived: "derived" }

const CODE_STATE = { built: "Built", partial: "Partly built", stale: "Rework owed", unbuilt: "Not built", remove: "Code to remove", removed: "Removed" }
function codeLine(system, path) {
  const row = (system.elements ?? []).find((entry) => entry.path === path && entry.lifecycle === "active")
  if (!row) return null
  return node("p", { className: "element-code", attrs: { dataset: { state: row.state }, title: `${row.nodeId} at contract revision ${row.contractRevision}` }, children: [
    node("strong", { text: `${CODE_STATE[row.state] ?? row.state}` }),
    node("span", { text: row.files.length ? ` · ${row.files.join(", ")}` : row.state === "unbuilt" ? ` · ${row.nodeId}` : "" })
  ] })
}

function unitChip(system, id, { title } = {}) {
  const unit = system.units.find((row) => row.id === id)
  const chip = node("span", { className: "unit-chip", text: unit?.name ?? id, attrs: { title: title ?? unit?.value ?? id } })
  chip.style.setProperty("--unit-hue", unitHue(system, id))
  return chip
}

function systemSection(title, intro, children, { id, className = "" } = {}) {
  return node("section", { className: `panel system-section ${className}`.trim(), attrs: { id: id ? `system-${id}` : null }, children: [
    node("h2", { text: title }), intro ? node("p", { className: "muted system-intro", text: intro }) : null, ...children
  ].filter(Boolean) })
}

function renderSystemSteps(system) {
  return node("ol", { className: "system-steps", attrs: { "aria-label": "Planning steps" }, children: system.steps.map((step) => node("li", {
    className: "system-step", attrs: { dataset: { state: step.state }, title: `${step.does} (${step.source})` }, children: [
      node("span", { className: "system-step-number", text: String(step.order) }),
      node("strong", { text: step.title }),
      node("small", { text: `${STEP_STATE[step.state] ?? step.state}${step.total ? ` · ${step.done}/${step.total}` : ""}${step.outstanding ? ` · ${step.outstanding} open` : ""}` })
    ] })) })
}

function renderSystemPeople(system) {
  if (!system.people.length) return node("p", { className: "system-gap", text: "No people are described yet: who uses it, their permissions, the features they use, where they go." })
  return node("div", { className: "system-cards", children: system.people.map((person) => node("article", { className: "system-card", children: [
    node("h3", { text: person.name }),
    person.facts?.length ? node("p", { className: "muted", text: person.facts.join(" · ") }) : null,
    node("dl", { className: "system-facts", children: [
      ["Permissions", person.permissions], ["Uses", person.features], ["Goes to", person.goesTo]
    ].flatMap(([label, values]) => [node("dt", { text: label }), node("dd", { text: values?.length ? values.join(", ") : "not said" })]) })
  ].filter(Boolean) })) })
}

function renderSystemGlobals(system) {
  const parts = ["brand", "ui", "components", "forms", "routing", "layout", "typography", "seo", "mobile"]
  const byPart = new Map(system.globals.map((row) => [row.part, row]))
  return node("div", { className: "system-globals", children: parts.map((part) => {
    const row = byPart.get(part)
    return node("div", { className: "system-global", attrs: { dataset: { state: row ? row.basis ?? "words" : "gap" } }, children: [
      node("small", { text: part === "seo" || part === "mobile" ? `${part} (default)` : part }),
      node("strong", { text: row?.answer ?? "Not decided" }),
      node("span", { className: "muted", text: row ? BASIS[row.basis ?? "words"] : "a gap: Dysium assumes it or asks" })
    ] })
  }) })
}

function stationCell(system, station) {
  if (!station) return node("td", { className: "station-cell", attrs: { dataset: { state: "none" } }, text: "" })
  const answer = station.answers.map((row) => row.response === "custom" ? row.detail : `${row.response}${row.detail ? ` (${row.detail})` : ""}`).join(" + ") || station.notNeeded || ""
  const state = !station.answered ? "gap" : station.needsOwner && !station.owners.length ? "unowned" : station.basis === "assumed" ? "assumed" : "answered"
  const cell = node("td", { className: "station-cell", attrs: { dataset: { state }, title: `${station.id}: ${station.answered ? `${answer}, ${BASIS[station.basis] ?? station.basis}` : "not answered"}${station.owners.length ? `; owned by ${station.owners.join(", ")}` : station.needsOwner ? "; no functional unit owns it" : ""}` }, children: [
    node("span", { className: "station-answer", text: station.answered ? answer : "gap" }),
    ...station.owners.map((id) => unitChip(system, id)),
    state === "unowned" ? node("span", { className: "station-flag", text: "no unit" }) : null
  ].filter(Boolean) })
  return cell
}

function renderSystemData(system) {
  const dims = ["create", "view", "manage", "use", "state", "type", "security"]
  if (!system.doctypes.length) return [node("p", { className: "system-gap", text: "No doctypes yet. The data comes first: doctypes, schemas and business logic." })]
  const grid = node("div", { className: "station-grid-wrap", children: [node("table", { className: "station-grid", children: [
    node("thead", { children: [node("tr", { children: [node("th", { text: "Doctype" }), ...dims.map((dim) => node("th", { text: dim }))] })] }),
    node("tbody", { children: system.doctypes.map((doctype) => node("tr", { children: [
      node("th", { attrs: { scope: "row" }, children: [node("strong", { text: doctype.name }), node("small", { className: "muted", text: doctype.main ? "main" : "supporting" })] }),
      ...dims.map((dim) => stationCell(system, doctype.stations.find((row) => row.dimension === dim)))
    ] })) })
  ] })] })
  const legend = node("p", { className: "station-legend", children: [
    node("span", { attrs: { dataset: { state: "answered" } }, text: "from the user's words" }), node("span", { attrs: { dataset: { state: "assumed" } }, text: "assumed" }),
    node("span", { attrs: { dataset: { state: "unowned" } }, text: "answered, no unit owns it" }), node("span", { attrs: { dataset: { state: "gap" } }, text: "gap" }),
    node("span", { className: "muted", text: "The coloured chip in a cell is the functional unit that owns the answer." })
  ] })
  const schemas = node("div", { className: "system-cards", children: system.doctypes.map((doctype) => node("article", { className: "system-card", children: [
    node("h3", { text: doctype.name }), doctype.purpose ? node("p", { className: "muted", text: doctype.purpose }) : null,
    doctype.fields?.length ? node("ul", { className: "system-fields", children: doctype.fields.map((field) => node("li", { children: [node("code", { text: field.name }), node("span", { className: "muted", text: ` ${field.type ?? ""}${field.required ? " · required" : ""}` })] })) }) : node("p", { className: "system-gap", text: "No fields yet" }),
    doctype.logic?.length ? node("p", { text: `Logic: ${doctype.logic.join("; ")}` }) : null,
    doctype.relations?.length ? node("p", { className: "muted", text: `Relates to ${doctype.relations.map((row) => `${row.to} (${row.kind ?? "link"})`).join(", ")}` }) : null,
    codeLine(system, `doctypes.${doctype.id}`)
  ].filter(Boolean) })) })
  return [grid, legend, schemas]
}
const renderSystemStations = (system) => renderSystemData(system).slice(0, 2)
const renderSystemDoctypes = (system) => system.doctypes.length ? renderSystemData(system).slice(2) : renderSystemData(system)

function renderSystemUnits(system) {
  if (!system.units.length) return [node("p", { className: "system-gap", text: "No functional units yet. Each one is named for the value it adds and owns station answers." })]
  const name = (id) => id === "open-app" ? "opening the app" : system.units.find((row) => row.id === id)?.name ?? id
  const page = (id) => system.pages.pages.find((row) => row.id === id)?.name ?? null
  return [node("div", { className: "system-cards unit-cards", children: system.units.map((unit) => {
    const card = node("article", { className: "system-card unit-card", attrs: { id: `unit-${unit.id}` }, children: [
      node("header", { children: [unitChip(system, unit.id), unit.page ? node("small", { className: "muted", text: `on ${page(unit.page) ?? unit.page}` }) : node("small", { className: "system-gap", text: "on no page" })] }),
      node("p", { className: "unit-value", text: unit.value ?? "Value not stated" }),
      node("dl", { className: "system-facts", children: [
        ["Stations", (unit.stations ?? []).join(", ") || "none"], ["Flow", unit.flow], ["Facts", (unit.facts ?? []).join(" · ")],
        ["UI", [unit.ui?.layout, unit.ui?.generators?.length ? `generators: ${unit.ui.generators.join(", ")}` : null].filter(Boolean).join("; ")],
        ["Enters from", (unit.entries ?? []).map((row) => `${name(row.from)} (${row.likelihood})`).join(", ")],
        ["Exits to", unit.exitsNone ? "ends here" : (unit.exits ?? []).map((row) => `${name(row.to)} (${row.likelihood})`).join(", ")],
        ["Constraints", (unit.constraints ?? []).join("; ")], ["People", (unit.people ?? []).join(", ")]
      ].filter(([label, value]) => value || !["Constraints", "People"].includes(label)).flatMap(([label, value]) => [node("dt", { text: label }), node("dd", { className: value ? "" : "system-gap", text: value || "not filled" })]) }),
      unit.assumed?.length ? node("p", { className: "muted", text: `Assumed: ${unit.assumed.join(", ")}` }) : null,
      unit.explored ? node("details", { className: "unit-exploration", children: [node("summary", { children: [node("span", { text: "Exploration " }), explorationBadge(unit)] }), ...renderExploration(system, unit)] }) : null,
      codeLine(system, `units.${unit.id}`)
    ].filter(Boolean) })
    card.style.setProperty("--unit-hue", unitHue(system, unit.id))
    return card
  }) })]
}

// Unit exploration (method revision 3): each unit's thinking as a story you
// can read and argue with, in the order it is done: why, each person's
// reality, the loop, what breaks it, misuse, consequences, the decisions
// those force (each citing what it rests on), measures and challenge rounds.
const explorationLabel = (unit) => unit.explored?.label ?? "not explored"
const sentence = (value) => value.charAt(0).toUpperCase() + value.slice(1)

function explorationBadge(unit) {
  const row = unit.explored
  if (!row) return null
  return node("span", { className: "small-badge exploration-state", attrs: { dataset: { state: row.state, tone: row.state === "settled" ? null : "warning" } },
    text: `${sentence(explorationLabel(unit))}${row.challenges ? ` · ${row.challenges} challenge round${row.challenges === 1 ? "" : "s"}` : ""}${row.changed ? ` · ${row.changed} change${row.changed === 1 ? "" : "s"} from findings` : ""}` })
}

// The rounds of an exploration or a page's walk: who, as whom, what they
// found and what came of it.
const renderRounds = (rounds, cite) => rounds.map((row) => node("li", { attrs: { dataset: { kind: row.kind } }, children: [
    node("p", { children: [node("strong", { text: `Round ${row.round}: ${{ draft: "draft", correction: "correction" }[row.kind] ?? "challenge"}` }), node("span", { className: "muted", text: ` by ${row.by}${row.at ? `, ${row.at}` : ""}${(row.as ?? []).length ? `, walking it as ${row.as.join(", ")}` : ""}` })] }),
    (row.findings ?? []).length ? node("ul", { children: row.findings.map((finding) => node("li", { attrs: { dataset: { outcome: finding.outcome ?? "open" } }, children: [
      node("span", { className: "exploration-outcome", text: { changed: "Changed", answered: "Answered", open: "Open" }[finding.outcome ?? "open"] }),
      node("span", { text: ` ${finding.as ? `As ${finding.as}: ` : ""}${finding.text}` }),
      finding.answer ? node("span", { className: "muted", text: ` ${finding.answer}` }) : null,
      ...(finding.changes ?? []).map(cite)].filter(Boolean) })) }) : row.kind === "challenge" ? node("p", { className: "muted", text: "Found nothing new." }) : null
  ].filter(Boolean) }))

function renderExploration(system, unit) {
  const x = unit.exploration, explored = unit.explored ?? {}
  const person = (id) => system.people.find((row) => row.id === id)?.name ?? id ?? "A person"
  const unitName = (id) => system.units.find((row) => row.id === id)?.name ?? id
  const gaps = system.gaps.filter((row) => row.step === "explore" && row.about.startsWith(`explore.${unit.id}.`))
  const open = gaps.length ? node("div", { className: "system-step-open exploration-open", children: [node("h4", { text: `Still open (${gaps.length})` }),
    node("ul", { children: gaps.map((row) => node("li", { text: row.text.replace(`${unit.name}: `, "") })) })] }) : null
  if (!x) return [open ?? node("p", { className: "system-gap", text: "Not explored yet." })].filter(Boolean)
  const tag = (id) => node("span", { className: "exploration-id", text: id })
  const anchor = (id) => `explore-${unit.id}-${id}`
  const section = (title, children, extra = "") => children.length ? node("section", { className: `exploration-section ${extra}`.trim(), children: [node("h4", { text: title }), ...children] }) : null
  const facts = (rows) => node("dl", { className: "system-facts", children: rows.filter(([, value]) => value && (!Array.isArray(value) || value.length)).flatMap(([label, value]) => [node("dt", { text: label }), node("dd", { text: Array.isArray(value) ? value.join("; ") : value })]) })
  const ids = new Map([["why", "Why it exists"], ...["realities", "loop", "variants", "misuse", "consequences", "measures"].flatMap((key) => (x[key] ?? []).map((row) => [row.id, row.person ? `${person(row.person)}'s reality` : row.action ?? row.case ?? row.how ?? row.writes ?? row.measure ?? row.id]))])
  const cite = (id) => {
    const chip = button(id, () => { const target = document.getElementById(anchor(id)); if (!target) return; target.scrollIntoView({ block: "center", behavior: "smooth" }); target.classList.remove("exploration-flash"); void target.offsetWidth; target.classList.add("exploration-flash") },
      { className: "exploration-cite", title: ids.get(id) ?? `${id} is not declared` })
    return chip
  }
  const why = x.why ? node("div", { className: "exploration-why", attrs: { id: anchor("why") }, children: [facts([["What triggers it", x.why.trigger], ["Today, without it", x.why.today], ["Success", x.why.success], ["The number", x.why.measure]])] }) : null
  const realities = (x.realities ?? []).map((row) => node("article", { className: "exploration-person", attrs: { id: anchor(row.id) }, children: [
    node("header", { children: [tag(row.id), node("strong", { text: person(row.person) })] }),
    facts([["How often", row.frequency], ["Where", row.place], ["Device", row.device], ["Posture", row.posture], ["State of mind", row.mind], ["Skill", row.skill], ["Wants", row.incentive], ["Interrupted by", row.interruptions], ["Also", row.notes]])
  ] }))
  const taps = explored.taps
  const loop = (x.loop ?? []).length ? [node("ol", { className: "exploration-loop", children: x.loop.map((row) => node("li", { attrs: { id: anchor(row.id) }, children: [
    tag(row.id), node("div", { children: [node("p", { className: "exploration-action", text: row.action }), row.sees ? node("p", { className: "muted", text: `Screen: ${row.sees}` }) : null].filter(Boolean) }),
    Number.isFinite(row.taps) ? node("span", { className: "exploration-taps", text: `${row.taps} tap${row.taps === 1 ? "" : "s"}` }) : null].filter(Boolean) })) }),
    taps !== null && taps !== undefined ? node("p", { className: "muted", text: `One pass: ${taps} taps.` }) : null].filter(Boolean) : []
  const table = (head, rows) => rows.length ? [node("table", { className: "system-table exploration-table", children: [
    node("thead", { children: [node("tr", { children: head.map((label) => node("th", { text: label })) })] }),
    node("tbody", { children: rows.map(({ id, cells }) => node("tr", { attrs: { id: anchor(id) }, children: [node("td", { children: [tag(id)] }), ...cells.map((value) => node("td", { text: value ?? "" }))] })) })] })] : []
  const variants = [...table(["", "Kind", "What happens", "How the unit handles it"], (x.variants ?? []).map((row) => ({ id: row.id, cells: [row.kind, row.case, row.handling] }))),
    ...(x.notApplicable ?? []).length ? [node("p", { className: "muted", text: `Does not apply: ${x.notApplicable.map((row) => `${row.kind} (${row.why})`).join("; ")}` })] : []]
  const misuse = [...table(["", "How", "By", "What it costs", "Caught by", "Seen by"], (x.misuse ?? []).map((row) => ({ id: row.id, cells: [row.how, row.by, row.cost, row.caughtBy, (row.seenBy ?? []).join(", ")] }))),
    ...(x.misuseNone ? [node("p", { className: "muted", text: `No misuse: ${x.misuseNone}` })] : [])]
  const consequences = [...(x.consequences ?? []).map((row) => node("div", { className: "exploration-consequence", attrs: { id: anchor(row.id) }, children: [
    tag(row.id), node("div", { children: [node("p", { text: row.writes ?? "" }), (row.readBy ?? []).length ? node("p", { className: "exploration-readers", children: ["Read by ", ...row.readBy.map((id) => unitChip(system, id))] }) : null,
      row.ifWrong ? node("p", { className: "muted", text: `If wrong or skipped: ${row.ifWrong}` }) : null].filter(Boolean) })] })),
    ...(explored.upstream ?? []).length ? [node("p", { className: "exploration-readers", children: ["Fed by ", ...explored.upstream.map((row) => unitChip(system, row.from, { title: `${unitName(row.from)} writes: ${row.writes ?? "?"}${row.ifWrong ? `. If wrong: ${row.ifWrong}` : ""}` }))] })] : []]
  const decisions = (x.decisions ?? []).map((row) => node("article", { className: "exploration-decision", attrs: { dataset: { new: row.new ? "true" : "false" } }, children: [
    node("p", { className: "exploration-decision-text", children: [row.new ? node("span", { className: "small-badge", text: "Found by exploring" }) : null, node("strong", { text: row.decision })].filter(Boolean) }),
    (row.because ?? []).length ? node("p", { className: "exploration-because", children: ["Because ", ...row.because.map(cite)] }) : null,
    (row.beat ?? []).length ? node("ul", { className: "exploration-beat", children: row.beat.map((alt) => node("li", { children: [node("span", { text: `Not ${alt.option}: ` }), node("span", { className: "muted", text: alt.why })] })) }) : null
  ].filter(Boolean) }))
  const measures = table(["", "Measure", "Target"], (x.measures ?? []).map((row) => ({ id: row.id, cells: [row.measure, row.target] })))
  const rounds = renderRounds(x.rounds ?? [], cite)
  return [open,
    section("Why it exists", [why].filter(Boolean)),
    section("Each person's reality", realities.length ? [node("div", { className: "exploration-people", children: realities })] : []),
    section("The loop, step by step", loop),
    section("What breaks the loop", variants),
    section("Misuse and failure", misuse),
    section("Consequences", consequences),
    section("Decisions, and what forced them", decisions),
    section("Measures", measures),
    section("Challenge rounds", rounds.length ? [node("ol", { className: "exploration-rounds", children: rounds })] : [])
  ].filter(Boolean)
}

function renderSystemExplore(system) {
  if (!system.units.length) return [node("p", { className: "system-gap", text: "No functional units to explore yet." })]
  const counts = [...system.units.reduce((map, unit) => map.set(explorationLabel(unit), (map.get(explorationLabel(unit)) ?? 0) + 1), new Map())]
  const page = (id) => system.pages.pages.find((row) => row.id === id)?.name ?? null
  const picker = node("nav", { className: "exploration-picker", attrs: { "aria-label": "Units" }, children: system.units.map((unit) => button(unit.name, () => {
    document.getElementById(`explore-${unit.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }) }, { className: "exploration-pick", dataset: { state: unit.explored?.state ?? "unexplored" } })) })
  return [
    node("p", { className: "exploration-summary", text: counts.map(([label, count]) => `${count} ${label}`).join(" · ") }),
    system.method?.exploration?.settles ? node("p", { className: "muted", text: system.method.exploration.settles }) : null,
    picker,
    ...system.units.map((unit) => {
      const card = node("article", { className: "system-card exploration-card", attrs: { id: `explore-${unit.id}`, dataset: { state: unit.explored?.state ?? "unexplored" } }, children: [
        node("header", { children: [unitChip(system, unit.id), unit.page ? node("small", { className: "muted", text: `on ${page(unit.page) ?? unit.page}` }) : null, explorationBadge(unit)].filter(Boolean) }),
        node("p", { className: "unit-value", text: unit.value ?? "" }),
        ...renderExploration(system, unit)
      ] })
      card.style.setProperty("--unit-hue", unitHue(system, unit.id))
      return card
    })
  ].filter(Boolean)
}

function renderSystemMatrix(system) {
  const units = system.matrix.units
  if (units.length < 2) return [node("p", { className: "muted", text: "The matrix needs two or more functional units." })]
  const detail = node("p", { className: "matrix-detail muted", text: "Select a cell to see why two units are related." })
  const table = node("table", { className: "relatedness-matrix", children: [
    node("thead", { children: [node("tr", { children: [node("th", { text: "" }), ...units.map((unit) => node("th", { attrs: { scope: "col" }, children: [unitChip(system, unit.id)] }))] })] }),
    node("tbody", { children: units.map((row) => node("tr", { children: [
      node("th", { attrs: { scope: "row" }, children: [unitChip(system, row.id)] }),
      ...units.map((col) => {
        if (col.id === row.id) return node("td", { className: "matrix-self", text: "" })
        const cell = system.matrix.cells[[row.id, col.id].sort().join("|")]
        const why = cell.override ? `Override: ${cell.override.because}` : cell.reasons.join("; ") || "Nothing shared"
        const td = node("td", { className: "matrix-cell", attrs: { tabIndex: 0, title: `${row.name} + ${col.name}: ${cell.score.toFixed(2)}. ${why}`, dataset: { override: cell.override ? "true" : "false" } },
          children: [node("span", { text: cell.score ? cell.score.toFixed(2).replace(/^0/, "") : "" })] })
        td.style.setProperty("--score", cell.score)
        const show = () => { detail.textContent = `${row.name} + ${col.name}: ${cell.score.toFixed(2)}. ${why}` }
        td.addEventListener("click", show); td.addEventListener("focus", show)
        return td
      })
    ] })) })
  ] })
  return [node("div", { className: "matrix-wrap", children: [table] }), detail]
}

function renderSystemPages(system) {
  const { categories } = system.categories
  const walk = (parentId) => categories.filter((row) => (row.parentId ?? null) === parentId).map((row) => node("li", { children: [
    node("strong", { text: row.name }), node("span", { className: "category-units", children: row.units.map((id) => unitChip(system, id)) }),
    categories.some((child) => child.parentId === row.id) ? node("ul", { children: walk(row.id) }) : null
  ].filter(Boolean) }))
  const tree = node("div", { className: "system-split", children: [
    node("div", { children: [node("h3", { text: system.categories.derived ? "Categories (derived from the matrix, a proposal)" : "Categories" }), node("ul", { className: "category-tree", children: walk(null) })] }),
    node("div", { children: [node("h3", { text: system.pages.derived ? "Pages (derived, a proposal)" : "Pages" }),
      ...system.pages.modules.map((module) => node("p", { className: "muted", text: `Module ${module.name}: ${system.pages.pages.filter((row) => row.module === module.id).map((row) => row.name).join(", ")}` }))] })
  ] })
  const cards = node("div", { className: "system-cards page-cards", children: system.pages.pages.map((page) => node("article", { className: "system-card page-card", children: [
    node("header", { children: [node("h3", { text: page.name }), page.module ? node("small", { className: "muted", text: `in ${system.pages.modules.find((row) => row.id === page.module)?.name ?? page.module}` }) : null].filter(Boolean) }),
    page.home?.length ? node("p", { className: "page-home", text: `Home of ${page.home.map((id) => system.doctypes.find((row) => row.id === id)?.name ?? id).join(", ")}` }) : null,
    node("dl", { className: "system-facts", children: [["Purpose", page.purpose], ["Scope", page.scope], ["Layout", page.layout]].flatMap(([label, value]) => [node("dt", { text: label }), node("dd", { className: value ? "" : "system-gap", text: value || "not decided" })]) }),
    node("div", { className: "page-units", children: page.units.map((id) => unitChip(system, id)) }),
    ...(page.moved ?? []).map((move) => node("p", { className: "muted", text: `Moved here: ${system.units.find((row) => row.id === move.unit)?.name ?? move.unit}, ${move.because}` })),
    codeLine(system, `pages.${page.id}`)
  ].filter(Boolean) })) })
  const findings = system.pages.findings.map((row) => node("p", { className: "system-gap", text: row.text }))
  const unplaced = system.units.filter((unit) => !unit.page)
  return [tree, cards, ...findings, unplaced.length ? node("p", { className: "system-gap", text: `Not yet on a page: ${unplaced.map((row) => row.name).join(", ")}` }) : null].filter(Boolean)
}

function renderSystemNavigation(system) {
  if (!system.navigation.length) return [node("p", { className: "muted", text: "No exits are planned yet." })]
  return [node("table", { className: "system-table", children: [
    node("thead", { children: [node("tr", { children: ["From", "To", "Likelihood", "Route", "Clicks"].map((label) => node("th", { text: label })) })] }),
    node("tbody", { children: system.navigation.map((row) => node("tr", { attrs: { dataset: { advice: row.advice ? "true" : "false" } }, children: [
      node("td", { children: [unitChip(system, row.from)] }), node("td", { children: [unitChip(system, row.to)] }),
      node("td", { text: row.likelihood }), node("td", { text: row.route }), node("td", { children: [node("strong", { text: String(row.clicks) }), row.advice ? node("small", { className: "system-gap", text: ` ${row.advice}` }) : null].filter(Boolean) })
    ] })) })
  ] })]
}

function renderSystemGaps(system) {
  const groups = [["ask", "Only the user can answer"], ["asked", "Asked, waiting for the answer"], ["assume-or-ask", "Dysium assumes it unless the user knows better"], ["assume", "Dysium assumes it"], ["decide", "Dysium decides it"], ["explore", "Owed: someone walks or explores it"]]
  const blocks = groups.map(([resolve, title]) => {
    const rows = system.gaps.filter((row) => row.resolve === resolve)
    if (!rows.length) return null
    return node("div", { className: "gap-group", attrs: { dataset: { resolve } }, children: [node("h3", { text: `${title} (${rows.length})` }), node("ul", { children: rows.map((row) => node("li", { children: [
      node("span", { text: row.text }), row.suggestion ? node("small", { className: "muted", text: ` Would assume: ${row.suggestion}` }) : null
    ].filter(Boolean) })) })] })
  }).filter(Boolean)
  const assumed = system.assumptions.length ? node("details", { className: "gap-group", children: [
    node("summary", { text: `Assumptions owed review (${system.assumptions.length})` }),
    node("ul", { children: system.assumptions.map((row) => node("li", { children: [node("code", { text: row.about }), node("span", { text: ` ${row.answer}` })] })) })
  ] }) : null
  return blocks.length || assumed ? [...blocks, assumed].filter(Boolean) : [node("p", { text: "No gaps: every station is answered and owned, every unit filled." })]
}

// Changes and the work they leave: the last change to the tree, what it
// added, changed or retired, and the code each element owes: built, rework
// at its new contract, or removal of the code of what was taken out.
function renderSystemChanges(system) {
  const change = system.lastChange
  const verbs = { add: "Added", amend: "Changed", retire: "Retired", move: "Moved" }
  const KIND = { doctype: "doctype", unit: "functional unit", page: "page", "web.page": "website page", "web.block": "block", "web.join": "join", "web.thread": "running thread" }
  const kindOf = (nodeId) => KIND[String(nodeId ?? "").startsWith("web.") ? String(nodeId).split(".").slice(0, 2).join(".") : String(nodeId ?? "").split(".")[0]] ?? null
  const named = (title, nodeId) => kindOf(nodeId) ? `${title} (${kindOf(nodeId)})` : title
  const work = system.work ?? { build: [], remove: [] }
  const rows = [...(work.remove ?? []), ...(work.build ?? [])]
  return [
    change ? node("div", { className: "change-card", children: [
      node("h3", { text: `Revision ${change.revision}: ${change.reason}` }),
      change.operations.length ? node("ul", { children: change.operations.map((row) => node("li", { attrs: { dataset: { kind: row.kind } }, text: `${verbs[row.kind] ?? row.kind} ${named(row.title ?? row.nodeId, row.nodeId)}` })) }) : node("p", { className: "muted", text: "No element of the tree changed." })
    ] }) : null,
    rows.length ? node("table", { className: "system-table", children: [
      node("thead", { children: [node("tr", { children: ["Work", "Element", "Why", "Files", "Ready"].map((label) => node("th", { text: label })) })] }),
      node("tbody", { children: rows.map((row) => node("tr", { attrs: { dataset: { kind: row.kind } }, children: [
        node("td", { children: [node("strong", { text: row.kind })] }), node("td", { text: named(row.title, row.nodeId) }), node("td", { text: row.reason }),
        node("td", { text: (row.files ?? []).join(", ") || "-" }), node("td", { text: row.ready ? "now" : `waits: ${(row.waitsOn ?? []).join("; ")}` })
      ] })) })
    ] }) : node("p", { text: "Nothing to build, rework or remove." })
  ].filter(Boolean)
}

// =============================================================================
// THE WEBSITE BUILDER PAGE
// =============================================================================
//
// A website is planned from its message (catalogue/website-method), on the
// same page as the project's systems and under the same people and global
// parts. Its steps sit in the same rail. What is seen here is meaning first:
// the message large, the readers and what changes in them, each claim with
// its proof, the story as questions and answers, then each page read top to
// bottom: how far every block takes the reader, what a skimmer reads, what
// each block means, and what is handed from one block to the next.

const SITE_HUES = [212, 28, 152, 340, 262, 48, 190, 8, 120, 300, 88, 232]
const siteBlock = (site, id) => site.blocks.find((row) => row.id === id)
const sitePageName = (site, id) => site.pages.find((row) => row.id === id)?.name ?? id
const siteReader = (site, id) => site.readers.find((row) => row.id === id)?.name ?? id
const siteStage = (site, id) => site.method.stages.find((row) => row.id === id)?.title ?? "Not said"
const siteTitle = (rows, id) => rows.find((row) => row.id === id)?.title ?? id ?? "Not decided"
const siteHue = (site, id) => SITE_HUES[Math.max(0, site.blocks.findIndex((row) => row.id === id)) % SITE_HUES.length]
const siteMissing = (textValue) => node("span", { className: "site-missing", text: textValue })
const siteFacts = (rows) => node("dl", { className: "system-facts", children: rows.filter(([, value]) => value && (!Array.isArray(value) || value.length)).flatMap(([label, value]) => [node("dt", { text: label }), node("dd", Array.isArray(value) && value.some((row) => row instanceof Node) ? { children: value } : { text: Array.isArray(value) ? value.join("; ") : value })]) })
const siteBeat = (beat) => (beat ?? []).length ? node("ul", { className: "exploration-beat", children: beat.map((row) => node("li", { children: [node("span", { text: `Not ${row.option}: ` }), node("span", { className: "muted", text: row.why })] })) }) : null

function siteGo(step, id, label, className = "site-link") {
  return button(label, () => {
    const page = id && state.project.blueprint.system.website.pages.find((row) => row.flow.includes(id) || row.frame.includes(id))
    if (page) state.sitePage = page.id
    state.systemStep = step; render()
    requestAnimationFrame(() => (id ? document.getElementById(`site-${id}`) : app.querySelector(".system-stage"))?.scrollIntoView({ block: "start" }))
  }, { className })
}
function siteChip(site, id) {
  const chip = siteGo("blocks", id, siteBlock(site, id)?.name ?? id, "unit-chip site-chip")
  chip.style.setProperty("--unit-hue", siteHue(site, id))
  return chip
}

// What a choice rests on, in words a person can read.
function siteBecause(site, refs) {
  const name = (ref) => {
    const claim = site.claims.find((row) => row.id === ref); if (claim) return claim.claim
    const [reader, doubt] = ref.split("."), who = site.readers.find((row) => row.id === reader)
    if (doubt && who) return `${who.name} doubts: ${(who.doubts ?? []).find((row) => row.id === doubt)?.doubt ?? doubt}`
    return who?.name ?? site.threads.find((row) => row.id === ref)?.name ?? site.story.moments.find((row) => row.id === ref)?.question ?? ref
  }
  return (refs ?? []).length ? node("p", { className: "site-because", text: `Because ${refs.map(name).join(" · ")}` }) : null
}

function renderSiteMessage(system) {
  const site = system.website, row = site.message, mode = site.method.modes.find((entry) => entry.id === row.mode)
  return [
    node("blockquote", { className: "site-message", children: [node("p", { text: row.statement ?? "The message is not written yet." })] }),
    siteFacts([["What they do about it", row.action], ["Kind of site", mode ? `${mode.title}${row.modeWhy ? `: ${row.modeWhy}` : ""}` : null], ["Never said", row.never]]), siteBeat(row.beat)
  ].filter(Boolean)
}

function renderSiteReaders(system) {
  const site = system.website
  return [node("div", { className: "site-stack", children: site.readers.map((reader) => node("article", { className: "system-card site-reader", attrs: { id: `site-${reader.id}` }, children: [
    node("header", { children: [node("h3", { text: reader.name }), reader.primary ? node("span", { className: "small-badge", text: "The site is for them first" }) : null].filter(Boolean) }),
    node("div", { className: "site-change", children: [
      node("div", { children: [node("small", { text: "Believes before" }), node("p", { text: reader.before ?? "Not said" })] }), node("span", { className: "site-arrow", attrs: { "aria-hidden": "true" }, text: "→" }),
      node("div", { children: [node("small", { text: "Believes after" }), node("p", { text: reader.after ?? "Not said" })] })] }),
    siteFacts([["Comes from", reader.arrivesFrom], ["Reads it on", reader.device], ["Gives it", reader.time], ["Already knows", reader.knows], ["Came for", reader.wants], ["Moved by", reader.movedBy]]),
    (reader.doubts ?? []).length ? node("div", { children: [node("h4", { text: "Doubts, and what answers them" }), node("ul", { className: "site-doubts", children: reader.doubts.map((doubt) => {
      const answers = site.blocks.filter((block) => (block.doubts ?? []).includes(`${reader.id}.${doubt.id}`))
      return node("li", { children: [node("span", { text: doubt.doubt }), node("span", { className: "site-chips", children: answers.length ? answers.map((block) => siteChip(site, block.id)) : [doubt.letStand ? node("span", { className: "muted", text: `Left standing: ${doubt.letStand}` }) : siteMissing("No block answers it")] })] }) }) })] }) : null
  ].filter(Boolean) })) })]
}

const PROOF_STATUS = { ready: "Ready", "to-make": "To be made", needed: "Needed from you" }
function renderSiteClaims(system) {
  const site = system.website
  return [node("div", { className: "site-stack", children: site.claims.map((claim) => node("article", { className: "system-card site-claim", attrs: { id: `site-${claim.id}`, dataset: { main: claim.main ? "true" : "false" } }, children: [
    node("header", { children: [node("h3", { text: claim.claim }), node("span", { className: "small-badge", text: claim.main ? "The message stands on it" : "Supporting" })] }),
    (claim.needs ?? []).length ? node("p", { className: "site-because", text: `Only after: ${claim.needs.map((id) => site.claims.find((row) => row.id === id)?.claim ?? id).join(" · ")}` }) : null,
    node("dl", { className: "site-questions", children: site.method.questions.map((question) => {
      const value = question.id === "readers" ? (claim.readers ?? []).map((id) => siteReader(site, id)).join(", ") : question.id === "conveyed" ? [siteTitle(site.method.conveyances, claim.conveyed), claim.conveyedWhy].filter(Boolean).join(": ") : question.id === "proof"
        ? (claim.proof ?? []).length ? node("ul", { className: "site-proof", children: claim.proof.map((row) => node("li", { children: [node("span", { className: "small-badge", attrs: { dataset: { tone: row.status === "ready" ? null : "warning" } }, text: PROOF_STATUS[row.status] ?? "Not said" }), node("span", { text: ` ${row.what}${row.owedBy ? ` (owed by ${row.owedBy})` : ""}` })] })) }) : "" : claim[question.id]
      return node("div", { attrs: { dataset: { question: question.id } }, children: [node("dt", { text: question.title }), node("dd", { children: [value instanceof Node ? value : value && !(question.id === "conveyed" && !claim.conveyed) ? node("span", { text: value }) : siteMissing("Not answered")] })] }) }) }),
    (claim.held ?? []).length ? node("p", { className: "site-held", text: `Held back: ${claim.held.map((row) => `${row.what}${row.why ? ` (${row.why})` : ""}`).join("; ")}` }) : null,
    node("div", { className: "site-chips", children: [node("span", { className: "muted", text: "Told by" }), ...(claim.deliveredBy.length ? claim.deliveredBy.map((id) => siteChip(site, id)) : [siteMissing("no block")]), claim.home.length ? node("span", { className: "muted", text: `argued in full on ${claim.home.map((id) => sitePageName(site, id)).join(", ")}` }) : null].filter(Boolean) })
  ].filter(Boolean) })) })]
}

function renderSiteStory(system) {
  const site = system.website, story = site.story
  return [
    story.model ? node("p", { children: [node("strong", { text: `${sentence(story.model)}. ` }), node("span", { className: "muted", text: story.why ?? "" })] }) : null, siteBeat(story.beat),
    node("ol", { className: "site-story", children: story.moments.map((moment) => {
      const pages = site.pages.filter((page) => (page.moments ?? []).includes(moment.id))
      return node("li", { children: [
        node("p", { className: "site-question", text: moment.question ?? "No question yet" }), node("p", { className: "site-answer", text: moment.answer ?? "No answer yet" }),
        node("p", { className: "muted", text: [moment.feeling ? `Feels: ${moment.feeling}` : null, (moment.claims ?? []).map((id) => site.claims.find((row) => row.id === id)?.claim ?? id).join(" · "), pages.length ? `on ${pages.map((page) => page.name).join(", ")}` : "on no page yet"].filter(Boolean).join("  |  ") })] }) }) })
  ].filter(Boolean)
}

function renderSitePages(system) {
  const site = system.website
  return [node("div", { className: "site-stack", children: site.pages.map((page) => node("article", { className: "system-card page-card", attrs: { id: `site-${page.id}` }, children: [
    node("header", { children: [node("h3", { text: page.name }), node("code", { text: page.path ?? "no address" })] }),
    node("p", { className: "unit-value", text: page.job ?? "Its job is not said" }),
    node("div", { className: "site-change", children: [node("div", { children: [node("small", { text: `Arrives ${siteStage(site, page.arrives).toLowerCase()}` }), node("p", { text: page.arrivesWith ?? "" })] }), node("span", { className: "site-arrow", attrs: { "aria-hidden": "true" }, text: "→" }),
      node("div", { children: [node("small", { text: `Leaves ${siteStage(site, page.leaves).toLowerCase()}` }), node("p", { text: page.leavesWith ?? "" })] })] }),
    siteFacts([["Experience", page.experience?.feeling], ["Conveyed by", page.experience?.how], ["Same as another page", page.experience?.sameWhy], ["Held back because", page.restraint], ["Remembered", page.remembered], ["For", (page.readers ?? []).map((id) => siteReader(site, id))], ["Action", page.action ? `${page.action.label}${page.action.to ? ` (${sitePageName(site, page.action.to)})` : ""}` : page.actionNone],
      ["Leads to", (page.exits ?? []).map((row) => `${sitePageName(site, row.to)}${row.why ? `, ${row.why.charAt(0).toLowerCase()}${row.why.slice(1)}` : ""}`).join("; ") || page.exitsNone], ["Argues in full", (page.home ?? []).map((id) => site.claims.find((row) => row.id === id)?.claim ?? id)],
      ["Atmosphere", page.atmosphere ? [page.atmosphere.name, page.atmosphere.changes && `changes ${page.atmosphere.changes}`, page.atmosphere.keeps && `keeps ${page.atmosphere.keeps}`].filter(Boolean).join("; ") : null], ["From the first page", page.clicks === null ? "not reachable" : page.clicks === 0 ? "it is the first page" : `${page.clicks} click${page.clicks === 1 ? "" : "s"}`]]),
    siteBeat(page.experience?.beat), codeLine(system, `website.pages.${page.id}`), node("footer", { className: "site-card-foot", children: [siteGo("flow", page.flow[0] ?? page.id, "Read its flow")] })
  ].filter(Boolean) })) })]
}

// One page at a time for the steps that read a page top to bottom.
function siteAt(system) {
  const site = system.website, page = site.pages.find((row) => row.id === state.sitePage) ?? site.pages[0] ?? null
  const picker = site.pages.length > 1 ? node("nav", { className: "exploration-picker", attrs: { "aria-label": "Website pages" }, children: site.pages.map((row) => button(row.name, () => { state.sitePage = row.id; render() }, { className: "exploration-pick", "aria-pressed": String(row.id === page?.id), dataset: { state: row.walk.state } })) }) : null
  return { site, page, picker }
}

// The flow: every block is a row on a track of the reader's states, so the
// column of bars is the page's belief curve.
function renderSiteFlow(system) {
  const { site, page, picker } = siteAt(system)
  if (!page) return [node("p", { className: "system-gap", text: "No page yet." })]
  const stages = site.method.stages
  const track = (row) => { const from = row?.from ?? null, to = row?.to ?? null
    const bar = node("div", { className: "site-track", attrs: { role: "img", "aria-label": from === null ? "State not said" : `${stages[from].title} to ${to === null ? "not said" : stages[to].title}` }, children: stages.map((_, index) => node("i", { attrs: { dataset: { on: from !== null && to !== null && index >= Math.min(from, to) && index <= Math.max(from, to) ? "true" : "false", end: index === to ? "true" : "false" } } })) })
    if (row?.jump) bar.dataset.jump = "true"
    return bar }
  const rows = page.flow.map((id, index) => { const block = siteBlock(site, id), join = page.neighbours[index]
    const item = node("li", { attrs: { id: `site-${id}`, dataset: { energy: block.energy ?? "none" } }, children: [
      node("span", { className: "site-n", text: String(index + 1) }),
      node("div", { className: "site-flow-what", children: [node("strong", { children: [siteGo("blocks", id, block.name)] }), node("p", { className: "site-question", text: block.answers ?? "Its question is not said" }), node("small", { className: "muted", text: `${block.type ?? "type not chosen"} · ${siteTitle(site.method.energies, block.energy).toLowerCase()} · ${siteTitle(site.method.motionLevels, block.motion?.level).toLowerCase()}${block.motion?.signature ? ", signature moment" : ""}` })] }),
      track(page.curve[index]),
      join ? node("p", { className: "site-flow-join", children: [node("span", { attrs: { "aria-hidden": "true" }, text: "↓ " }), join.join ? node("span", { text: join.join.hands ?? "What it hands down is not said" }) : siteMissing("Not joined yet")] }) : null] })
    item.style.setProperty("--unit-hue", siteHue(site, id)); return item })
  const skim = page.skim.filter((row) => row.says)
  return [picker, node("p", { className: "unit-value", text: page.job ?? "" }),
    page.frame.length ? node("p", { className: "site-chips", children: [node("span", { className: "muted", text: "Framed on every screen by" }), ...page.frame.map((id) => siteChip(site, id))] }) : null,
    node("div", { className: "site-flow-wrap", children: [node("div", { className: "site-flow-head", attrs: { "aria-hidden": "true" }, children: [node("span", { text: "" }), node("span", { text: "Block, and the question it answers" }), node("div", { className: "site-track-head", children: stages.map((row) => node("span", { text: row.title })) })] }), node("ol", { className: "site-flow", children: rows })] }),
    page.findings.length ? node("ul", { className: "site-findings", children: page.findings.map((row) => node("li", { text: row.text.replace(`${page.name}: `, "") })) }) : null,
    node("section", { className: "site-skim", children: [node("h3", { text: "What someone skimming reads" }), skim.length ? node("ol", { children: skim.map((row) => node("li", { text: row.says })) }) : node("p", { className: "system-gap", text: "No headline is written yet." })] })
  ].filter(Boolean)
}

function siteEdge(site, page, join, side) {
  const other = join ? siteBlock(site, side === "up" ? join.from : join.to) : null
  const label = side === "up" ? "From above" : "Hands down", value = side === "up" ? join?.join?.picksUp : join?.join?.hands
  return node("div", { className: `site-edge site-edge--${side}`, children: join ? [node("small", { text: label }), node("span", { children: [value ? node("span", { text: value }) : siteMissing("Not joined yet"), node("span", { className: "muted", text: ` ${side === "up" ? "from" : "to"} ` }), siteGo("blocks", other.id, other.name)] })]
    : [node("small", { text: label }), node("span", { className: "muted", text: side === "up" ? `The reader arrives ${siteStage(site, page.arrives).toLowerCase()}` : page.action ? `The page ends on its action: ${page.action.label}` : page.actionNone ?? "The page ends here" })] })
}

function renderSiteBlock(system, site, page, id, index) {
  const block = siteBlock(site, id), how = block.conveyed, look = block.design, motion = block.motion
  const part = (title, children) => node("section", { className: "site-part", children: [node("h4", { text: title }), ...children.filter(Boolean)] })
  const card = node("article", { className: "system-card site-block", attrs: { id: `site-${id}` }, children: [
    block.frame ? null : siteEdge(site, page, page.neighbours[index - 1] ?? null, "up"),
    node("header", { children: [node("div", { children: [node("p", { className: "eyebrow", text: block.frame ? `Frame · on ${block.pages.length} page${block.pages.length === 1 ? "" : "s"}` : `Block ${index + 1} of ${page.flow.length} · ${block.type ?? "type not chosen"}` }), node("h3", { text: block.name })] }), block.frame ? null : node("span", { className: "small-badge", text: `${siteStage(site, block.arrives)} → ${siteStage(site, block.leaves)}` })].filter(Boolean) }),
    block.says ? node("p", { className: "site-says", text: block.says }) : null,
    node("div", { className: "site-parts", children: [
      part("What it means", [siteFacts([["Message", block.message], ["Answers", block.answers], ["Without it", block.removed], ["Claims", (block.claims ?? []).map((ref) => site.claims.find((row) => row.id === ref)?.claim ?? ref)], ["Doubts", (block.doubts ?? []).map((ref) => { const [reader, doubt] = ref.split("."); return site.readers.find((row) => row.id === reader)?.doubts?.find((row) => row.id === doubt)?.doubt ?? ref })], ["Energy", siteTitle(site.method.energies, block.energy)], ["Action", block.action ? `${block.action.label}${block.action.to ? ` (${sitePageName(site, block.action.to)})` : ""}` : block.actionNone]])]),
      block.frame ? null : part("How it conveys it", how?.how ? [node("p", { children: [node("strong", { text: `${siteTitle(site.method.conveyances, how.how)}. ` }), node("span", { text: how.detail ? sentence(how.detail) : "" })] }), how.why ? node("p", { className: "muted", text: how.why }) : null, siteBecause(site, how.because), siteBeat(how.beat)] : [siteMissing("Not decided")]),
      part("What is in it, in reading order", [(block.content ?? []).length ? node("ol", { className: "site-content", children: block.content.map((row) => node("li", { children: [node("strong", { text: row.part }), row.says ? node("q", { text: row.says }) : null, node("small", { className: "muted", text: [row.limit, row.proof ? "proof" : null, row.status && row.status !== "ready" ? PROOF_STATUS[row.status].toLowerCase() : null].filter(Boolean).join(" · ") })].filter(Boolean) })) }) : siteMissing("Not listed")]),
      part("How it looks", look?.composition ? [node("p", { text: look.composition }), siteFacts([["Seen, not read", look.seen ?? (look.seenNone ? `Words alone: ${look.seenNone}` : null)], ["First seen", look.first], ["Grid", look.grid], ["Ground", look.ground], ["Between", look.intermediate], ["Components", look.components], ["Primitives", look.primitives]]), look.why ? node("p", { className: "muted", text: look.why }) : null, siteBecause(site, look.because), siteBeat(look.beat)] : [siteMissing("Not designed")]),
      part("How it moves", motion?.level ? [node("p", { children: [node("strong", { text: `${siteTitle(site.method.motionLevels, motion.level)}${motion.signature ? ", a signature moment" : ""}. ` }), node("span", { text: motion.tells ? `It tells ${motion.tells}.` : motion.why ?? "" })] }), siteFacts([["Experience", motion.experienceId], ["How", motion.detail], ["Without motion", motion.reduced], ["Runs through it", block.threads.map((row) => `${row.name}${row.does ? `: ${row.does}` : ""}`)]]), siteBecause(site, motion.because), siteBeat(motion.beat)] : [siteMissing("Not decided")]),
      part("How it holds", [node("dl", { className: "system-facts", children: site.method.reads.flatMap((read) => { const row = (block.reads ?? []).find((entry) => entry.kind === read.id); return [node("dt", { text: read.title }), node("dd", { children: [row?.handling ? node("span", { text: row.handling }) : row?.none ? node("span", { className: "muted", text: `Does not apply: ${row.none}` }) : siteMissing("Not thought through")] })] }) })])
    ].filter(Boolean) }),
    codeLine(system, `website.blocks.${id}`),
    block.frame ? null : siteEdge(site, page, page.neighbours[index] ?? null, "down")
  ].filter(Boolean) })
  card.style.setProperty("--unit-hue", siteHue(site, id))
  return card
}

function renderSiteBlocks(system) {
  const { site, page, picker } = siteAt(system)
  if (!page) return [node("p", { className: "system-gap", text: "No page yet." })]
  return [picker, node("nav", { className: "site-chips", attrs: { "aria-label": `Blocks of ${page.name}` }, children: [...page.flow, ...page.frame].map((id) => siteChip(site, id)) }),
    node("div", { className: "site-blocks", children: page.flow.map((id, index) => renderSiteBlock(system, site, page, id, index)) }),
    page.frame.length ? node("h3", { text: "Around every screen" }) : null, ...page.frame.map((id, index) => renderSiteBlock(system, site, page, id, index))].filter(Boolean)
}

function renderSiteJoins(system) {
  const { site, page, picker } = siteAt(system)
  if (!page) return [node("p", { className: "system-gap", text: "No page yet." })]
  return [picker, page.neighbours.length ? node("ol", { className: "site-joins", children: page.neighbours.map(({ from, to, join }) => {
    const item = node("li", { attrs: { dataset: { joined: join ? "true" : "false" } }, children: [
      node("div", { className: "site-join-side", children: [siteChip(site, from), node("p", { text: join?.hands ?? "" })] }),
      node("div", { className: "site-join-how", children: join ? [node("strong", { text: (join.connection ?? "not chosen").replaceAll("-", " ") }), node("p", { text: join.detail ?? site.catalogue.connections[join.connection] ?? "" }), join.why ? node("p", { className: "muted", text: join.why }) : null, siteBeat(join.beat), siteFacts([["On a phone", join.phone], ["Without motion", join.still]]), codeLine(system, `website.joins.${join.id}`)].filter(Boolean) : [siteMissing("Not joined yet: what is handed down, what is picked up, and how")] }),
      node("div", { className: "site-join-side", children: [siteChip(site, to), node("p", { text: join?.picksUp ?? "" })] })] })
    item.style.setProperty("--from-hue", siteHue(site, from)); item.style.setProperty("--to-hue", siteHue(site, to)); return item }) }) : node("p", { className: "muted", text: "One block fills this page, so there is nothing to join." })].filter(Boolean)
}

function renderSiteMotion(system) {
  const { site, page, picker } = siteAt(system)
  const threads = site.threads.map((thread) => node("article", { className: "system-card site-motion", attrs: { id: `site-${thread.id}` }, children: [node("header", { children: [node("h3", { text: thread.name }), node("span", { className: "small-badge", text: "Runs through" })] }), node("p", { text: thread.carries ?? "What it carries is not said" }),
    siteFacts([["Driven by", thread.driver], ["On a phone", thread.phone], ["Without motion", thread.still], ["Why", thread.why]]), siteBeat(thread.beat),
    node("ol", { className: "site-touches", children: (thread.touches ?? []).map((row) => node("li", { children: [siteChip(site, row.block), node("span", { text: row.does ?? "" })] })) }), codeLine(system, `website.threads.${thread.id}`)].filter(Boolean) }))
  const levels = site.method.motionLevels
  return [threads.length ? node("h3", { text: "What runs through the site" }) : node("p", { className: "muted", text: "Nothing runs through several blocks." }), ...threads, node("h3", { text: "What each block does" }), picker,
    page ? node("table", { className: "system-table", children: [node("thead", { children: [node("tr", { children: ["Block", "Motion", "What it tells", "Without motion"].map((label) => node("th", { text: label })) })] }), node("tbody", { children: [...page.flow, ...page.frame].map((id) => { const block = siteBlock(site, id), level = levels.findIndex((row) => row.id === block.motion?.level)
      return node("tr", { children: [node("td", { children: [siteChip(site, id)] }), node("td", { children: [node("span", { className: "site-level", attrs: { "aria-hidden": "true" }, children: levels.map((_, index) => node("i", { attrs: { dataset: { on: index <= level && level >= 0 ? "true" : "false" } } })) }), node("span", { text: level < 0 ? "Not decided" : `${levels[level].title}${block.motion.signature ? ", signature" : ""}` })] }), node("td", { text: block.motion?.tells ?? block.motion?.why ?? "" }), node("td", { text: block.motion?.level === "still" ? "the same" : block.motion?.reduced ?? "" })] }) }) })] }) : null].filter(Boolean)
}

function renderSiteWalk(system) {
  const { site, page, picker } = siteAt(system)
  if (!page) return [node("p", { className: "system-gap", text: "No page yet." })]
  return [node("p", { className: "exploration-summary", text: [...site.pages.reduce((map, row) => map.set(row.walk.label, (map.get(row.walk.label) ?? 0) + 1), new Map())].map(([label, count]) => `${count} ${label}`).join(" · ") }), node("p", { className: "muted", text: site.method.settles }), picker,
    node("article", { className: "system-card", children: [node("header", { children: [node("h3", { text: page.name }), node("span", { className: "small-badge", attrs: { dataset: { tone: page.walk.state === "settled" ? null : "warning" } }, text: sentence(page.walk.label) })] }),
      (page.rounds ?? []).length ? node("ol", { className: "exploration-rounds", children: renderRounds(page.rounds, (id) => siteBlock(site, id) ? siteChip(site, id) : node("code", { text: id })) }) : node("p", { className: "system-gap", text: "Nobody has walked this page yet." })] })].filter(Boolean)
}

function renderSiteDesign(system) {
  const site = system.website
  return node("div", { className: "system-cards page-cards", children: site.pages.map((page) => node("article", { className: "system-card page-card", attrs: { dataset: { designed: page.design ? "true" : "false" } }, children: [
    node("header", { children: [node("h3", { text: page.name }), node("span", { className: "small-badge", attrs: { dataset: { tone: page.design ? null : "warning" } }, text: page.design ? "Designed" : "Not designed" })] }),
    node("p", page.design ? { text: page.design } : { className: "system-gap", text: "Design it as one composition from its blocks and joins." }),
    siteFacts([["Blocks, in order", page.flow.map((id) => siteBlock(site, id).name).join(" → ")], ["Grounds", page.flow.map((id) => siteBlock(site, id).design?.ground).filter(Boolean).join(" → ")], ["Atmosphere", page.atmosphere?.name]])
  ] })) })
}

const SITE_CONTENT = {
  message: renderSiteMessage, readers: renderSiteReaders, claims: renderSiteClaims, story: renderSiteStory, "site-pages": renderSitePages,
  flow: renderSiteFlow, blocks: renderSiteBlocks, joins: renderSiteJoins, motion: renderSiteMotion, walk: renderSiteWalk
}

// =============================================================================
// THE SYSTEM BUILDER PAGE
// =============================================================================
//
// A system planned with the system builder has one page, built from the
// method itself: a rail of its steps in the order of the owner's notes, the
// System tree first, and the selected step beside it with what the step
// decides, what is still open in it, and its content. Nothing from the views
// that came before the method (capabilities, the 13-stage blueprint, the
// node page tree) is shown for a system.

const STEP_CONTENT = {
  ...SITE_CONTENT,
  description: (system) => [renderSystemSentences(system), ...(system.tracks?.system === false && !system.people.length ? [] : [node("h3", { text: "People" }), renderSystemPeople(system)])],
  global: (system) => [renderSystemGlobals(system)],
  data: (system) => renderSystemDoctypes(system),
  stations: (system) => renderSystemStations(system),
  units: (system) => renderSystemUnits(system),
  explore: (system) => renderSystemExplore(system),
  gaps: (system) => renderSystemGaps(system),
  relatedness: (system) => renderSystemMatrix(system),
  categories: (system) => renderSystemCategories(system),
  pages: (system) => renderSystemPageCards(system),
  navigation: (system) => renderSystemNavigation(system),
  design: (system) => [...(system.tracks?.system === false ? [] : renderSystemDesign(system)), ...(system.website ? [system.tracks.system ? node("h3", { text: "Website pages" }) : null, renderSiteDesign(system)] : [])].filter(Boolean),
  build: (system) => [...renderSystemChanges(system), node("h3", { text: "Every element and its code" }), renderSystemElements(system), renderSystemLedgers()].filter(Boolean)
}

function renderSystemHeader(project) {
  const system = project.blueprint.system
  const site = system.website, kind = !site ? "System builder" : system.tracks.system ? "System and website builder" : "Website builder"
  const counts = [...(system.people.length || !site ? [["people", system.people.length]] : []), ...(system.tracks?.system === false ? [] : [["doctypes", system.doctypes.length], ["stations", system.stations.length], ["functional units", system.units.length], [site ? "system pages" : "pages", system.pages.pages.length]]),
    ...(site ? [["readers", site.readers.length], ["claims", site.claims.length], [system.tracks.system ? "website pages" : "pages", site.pages.length], ["blocks", site.blocks.length], ["joins", site.joins.length]] : []), ["gaps", system.gaps.length], ["assumed, owed review", system.assumptions.length]]
  const extra = [project.issues?.length ? surfaceButton(`Problems (${project.issues.length})`, "problems") : null,
    ...(snapshot ? [] : [surfaceButton("Catalogue", "catalogue"), surfaceButton("Principles", "principles")])].filter(Boolean)
  return node("header", { className: "system-page-head", children: [
    node("div", { children: [
      node("p", { className: "eyebrow", text: `${kind} · method revision ${system.tracks?.system === false ? site.method.revision : system.method?.revision ?? 2}` }),
      node("h1", { text: project.project.label }),
      node("p", { className: "subheading", text: project.map?.purpose ?? "" }),
      node("ul", { className: "system-counts", attrs: { "aria-label": "What the system holds" }, children: counts.map(([label, value]) => node("li", { children: [node("strong", { text: String(value) }), node("span", { text: label })] })) })
    ] }),
    extra.length || state.surface !== "plan" ? node("nav", { className: "surface-nav", attrs: { "aria-label": "Other views" }, children: [state.surface !== "plan" ? surfaceButton(system.tracks?.system === false ? "Website" : "System", "plan") : null, ...extra].filter(Boolean) }) : null
  ].filter(Boolean) })
}

const TREE_TITLE = "Project tree"

function renderSystemPage(project) {
  const system = project.blueprint.system
  if (!state.systemStep) state.systemStep = "tree"
  const step = system.steps.find((row) => row.id === state.systemStep) ?? null
  const rail = node("nav", { className: "system-rail", attrs: { "aria-label": "System builder steps" }, children: [node("ol", { children: [
    { id: "tree", order: "", title: TREE_TITLE, state: "tree", summary: "everything at once" },
    ...system.steps.map((row) => ({ ...row, summary: `${STEP_STATE[row.state] ?? row.state}${row.total ? ` · ${row.done}/${row.total}` : ""}${row.outstanding ? ` · ${row.outstanding} open` : ""}` }))
  ].map((row, index, rows) => {
    const group = system.website && system.tracks.system && row.track && row.track !== rows[index - 1]?.track ? { shared: "Shared by both", system: "System", website: "Website" }[row.track] : null
    const link = button("", () => { state.systemStep = row.id; render(); app.querySelector(".system-stage")?.focus() }, {
      className: "system-rail-step", "aria-current": state.systemStep === row.id ? "step" : null, dataset: { state: row.state } })
    link.append(node("span", { className: "system-rail-number", text: row.order === "" ? "◆" : String(row.order) }),
      node("span", { className: "system-rail-text", children: [node("strong", { text: row.title }), node("small", { text: row.summary })] }))
    return node("li", { children: [group ? node("p", { className: "system-rail-group", text: group }) : null, link].filter(Boolean) })
  }) })] })
  const stage = node("section", { className: "system-stage", attrs: { tabIndex: -1, "aria-label": step ? `Step ${step.order}: ${step.title}` : TREE_TITLE },
    children: step ? renderSystemStep(system, step) : renderSystemTree(system) })
  const next = system.next
  return node("div", { className: "system-page", children: [
    renderSystemHeader(project),
    node("p", { className: "system-next", children: next
      ? [node("strong", { text: `Next: step ${next.order}, ${next.title}. ` }), node("span", { text: next.does }), " ", button("Open it", () => { state.systemStep = next.id; render() }, { className: "link-button" })]
      : (() => {
        // Planning is done: what is left is design and code, read off the tree.
        const elements = system.elements ?? [], count = (state) => elements.filter((row) => row.lifecycle === "active" && row.state === state).length
        const undesigned = (system.pages?.pages ?? []).filter((page) => !page.design).length
        const owed = [undesigned ? `design ${undesigned} page${undesigned === 1 ? "" : "s"}` : null, count("unbuilt") ? `build ${count("unbuilt")}` : null,
          count("partial") + count("stale") ? `rework ${count("partial") + count("stale")} (existing code)` : null,
          elements.filter((row) => row.state === "remove").length ? `remove the code of ${elements.filter((row) => row.state === "remove").length}` : null].filter(Boolean)
        return [node("strong", { text: "Planning is complete. " }), node("span", { text: owed.length ? `Left: ${owed.join(", ")}. ${system.tracks?.system === false ? "Threads first, then blocks, joins and pages" : "Data first, then units, then pages"}; desyium product blueprint work lists each. ` : "Every element is built at its current plan. " }),
          owed.length ? button("Open Build", () => { state.systemStep = "build"; render() }, { className: "link-button" }) : null].filter(Boolean)
      })() }),
    system.tracks?.owesWebsite ? notice("This website is planned as a system", "Its message, readers, claims, story, blocks and joins are not planned yet.") : null,
    node("div", { className: "system-layout", children: [rail, stage] })
  ] })
}

function renderSystemStep(system, step) {
  const index = system.steps.indexOf(step)
  const open = system.gaps.filter((row) => row.step === step.id && step.id !== "gaps")
  const go = (row) => button(row ? `${row.order}. ${row.title}` : TREE_TITLE, () => { state.systemStep = row?.id ?? "tree"; render(); app.querySelector(".system-stage")?.focus() })
  return [
    node("header", { className: "system-step-head", children: [
      node("p", { className: "eyebrow", text: `Step ${step.order} of ${system.steps.length} · ${step.track === "website" ? "" : "notes "}${step.source}` }),
      node("div", { className: "system-step-title", children: [node("h2", { text: step.title }), node("span", { className: "small-badge", attrs: { dataset: { tone: step.state === "done" ? null : step.state === "execution" ? null : "warning" } }, text: STEP_STATE[step.state] ?? step.state })] }),
      node("p", { className: "system-step-does", text: step.does })
    ] }),
    open.length ? node("div", { className: "system-step-open", children: [node("h3", { text: `Open in this step (${open.length})` }), node("ul", { children: open.map((row) => node("li", { children: [
      node("span", { text: row.text }), row.suggestion ? node("small", { className: "muted", text: ` Would assume: ${row.suggestion}` }) : null].filter(Boolean) })) })] }) : null,
    node("div", { className: "system-step-body", children: STEP_CONTENT[step.id]?.(system) ?? [] }),
    node("footer", { className: "system-step-foot", children: [index > 0 ? go(system.steps[index - 1]) : go(null), index < system.steps.length - 1 ? go(system.steps[index + 1]) : null].filter(Boolean) })
  ].filter(Boolean)
}

function renderSystemSentences(system) {
  const rows = system.description ?? []
  if (!rows.length) return node("p", { className: "system-gap", text: "The user's words are not retained on this map yet." })
  return node("ol", { className: "system-sentences", children: rows.map((row) => node("li", { attrs: { dataset: { disposition: row.disposition ?? "" } }, children: [
    node("span", { className: "system-sentence-n", text: String(row.n) }),
    node("div", { children: [node("p", { className: "system-sentence", text: row.text }),
      node("p", { className: "muted", text: row.lands ? `Lands on ${row.lands}` : row.disposition === "context" ? `Context: ${row.why ?? "no reason given"}` : row.why ?? row.disposition ?? "" })] })
  ] })) })
}

function renderSystemCategories(system) {
  const { categories } = system.categories
  const walk = (parentId) => categories.filter((row) => (row.parentId ?? null) === parentId).map((row) => node("li", { children: [
    node("strong", { text: row.name }), node("span", { className: "category-units", children: row.units.map((id) => unitChip(system, id)) }),
    categories.some((child) => child.parentId === row.id) ? node("ul", { children: walk(row.id) }) : null
  ].filter(Boolean) }))
  return [node("p", { className: "muted", text: system.categories.derived ? "Derived from the relatedness matrix: a proposal until it is accepted." : "Accepted." }), node("ul", { className: "category-tree", children: walk(null) })]
}

function renderSystemPageCards(system) {
  return renderSystemPages(system).slice(1)
}

function renderSystemDesign(system) {
  const name = (id) => system.units.find((row) => row.id === id)?.name ?? id
  return [node("div", { className: "system-cards page-cards", children: system.pages.pages.map((page) => {
    const units = page.units.map((id) => system.units.find((row) => row.id === id)).filter(Boolean)
    const generators = [...new Set(units.flatMap((unit) => unit.ui?.generators ?? []))]
    return node("article", { className: "system-card page-card", attrs: { dataset: { designed: page.design ? "true" : "false" } }, children: [
      node("header", { children: [node("h3", { text: page.name }), node("span", { className: "small-badge", attrs: { dataset: { tone: page.design ? null : "warning" } }, text: page.design ? "Designed" : "Not designed" })] }),
      page.design ? node("p", { text: typeof page.design === "string" ? page.design : page.design.summary ?? JSON.stringify(page.design) }) : node("p", { className: "system-gap", text: "Design it from its units before anything is built." }),
      node("dl", { className: "system-facts", children: [["Layout", page.layout ?? "not decided"], ["Units, in order", units.map((unit) => unit.name).join(" → ") || "none"],
        ["Generators", generators.join(", ") || "none named"], ["Exits", units.flatMap((unit) => (unit.exits ?? []).map((row) => `${name(row.to)} (${row.likelihood})`)).join(", ") || "none"]]
        .flatMap(([label, value]) => [node("dt", { text: label }), node("dd", { text: value })]) })
    ] })
  }) })]
}

function renderSystemElements(system) {
  const rows = system.elements ?? []
  return node("table", { className: "system-table", children: [
    node("thead", { children: [node("tr", { children: ["Element", "Kind", "Code", "Files"].map((label) => node("th", { text: label })) })] }),
    node("tbody", { children: rows.map((row) => node("tr", { attrs: { dataset: { state: row.state } }, children: [
      node("td", { text: row.title }), node("td", { className: "muted", text: row.stage }),
      node("td", { children: [node("strong", { className: "element-state", attrs: { dataset: { state: row.state } }, text: CODE_STATE[row.state] ?? row.state })] }),
      node("td", { text: row.files.join(", ") || "-" })
    ] })) })
  ] })
}

function renderSystemLedgers() {
  const ledgers = state.project.stages?.ledgers ?? []
  if (!ledgers.length) return null
  return node("div", { children: [node("h3", { text: "Stations in flight" }), renderWorkStages(ledgers, state.project.entry?.next, state.project.delivery ?? [])] })
}

// One tree per project, with two sides under one shared layer. The system side
// hangs from its data: pages, the functional units on each, the station
// answers each unit owns. The website side hangs from its message, and is
// drawn as what it is: each page a sheet of blocks read from top to bottom,
// with the seams and the threads between them. A block is never a card in the
// shape of a functional unit. A side nobody planned yet is shown as that, with
// what it starts from, because every project has both.
const TREE_SIDES = { website: { title: "Website", from: "its message" }, system: { title: "System", from: "its data" } }
const plannedSides = (system) => ({ website: Boolean(system.website), system: system.doctypes.length + system.units.length > 0 })
const treeSide = (system) => { const planned = plannedSides(system)
  return TREE_SIDES[state.treeSide] ? state.treeSide : planned.website && !planned.system ? "website" : "system" }
const openAt = (step, target = null, before = null) => () => { state.systemStep = step; before?.(); render()
  requestAnimationFrame(() => (target ? document.getElementById(target) : app.querySelector(".system-stage"))?.scrollIntoView({ block: "start" })) }

function renderTreeShared(system) {
  const globals = new Map(system.globals.map((row) => [row.part, row])), parts = ["brand", "ui", "components", "forms", "routing", "layout", "typography", "seo", "mobile"]
  return node("section", { className: "tree-shared", attrs: { "aria-label": "Shared by both sides" }, children: [
    node("h3", { text: "Shared by both sides" }),
    node("ul", { children: parts.map((part) => { const row = globals.get(part), control = button("", openAt("global"), { className: "tree-shared-part", dataset: { state: row ? "decided" : "open" }, title: row?.answer ?? "Not decided yet" })
      control.append(node("strong", { text: part === "ui" ? "UI" : part === "seo" ? "SEO" : sentence(part) }), node("span", { text: row?.answer ?? "Not decided yet" }))
      return node("li", { children: [control] }) }) })
  ] })
}

function renderTreeSides(system, side) {
  const planned = plannedSides(system), count = (value, word) => `${value} ${word}${value === 1 ? "" : "s"}`
  const holds = { website: planned.website ? `${count(system.website.pages.length, "page")}, ${count(system.website.blocks.length, "block")}` : "Not planned yet",
    system: planned.system ? `${count(system.pages.pages.length, "page")}, ${count(system.units.length, "functional unit")}` : "Not planned yet" }
  return node("div", { className: "tree-sides", attrs: { role: "group", "aria-label": "Sides of the project" }, children: Object.entries(TREE_SIDES).map(([id, row]) => {
    const control = button("", () => { state.treeSide = id; render() }, { className: "tree-side", "aria-pressed": side === id ? "true" : "false", dataset: { side: id, planned: String(planned[id]) } })
    control.append(node("strong", { text: row.title }), node("span", { text: holds[id] })); return control }) })
}

function renderUnplannedSide(system, side) {
  const steps = system.sides?.find((row) => row.id === side)?.steps ?? []
  return node("div", { className: "tree-unplanned", attrs: { dataset: { side } }, children: [
    node("h3", { text: side === "website" ? "No website side yet" : "No system side yet" }),
    node("p", { text: side === "website" ? "It starts from its message: what should someone believe after a visit that they did not believe before? Its pages and blocks follow from that, under the brand, components and forms above."
      : "It starts from its data: what must be stored, and who enters, changes and reads it? Its functional units and pages follow from that, under the brand, components and forms above." }),
    steps.length ? node("ol", { children: steps.map((title) => node("li", { text: title })) }) : null
  ].filter(Boolean) })
}

// What a block shows, sketched by how it conveys its message.
const SKETCHES = {
  say: "M8 14h84M8 26h60M8 38h72", show: "M4 4h92v40H4zM4 36l26-18 18 12 14-9 34 20M72 14a4 4 0 1 0 .1 0", demonstrate: "M4 24h18M28 24h18M52 24h18M76 24h18M22 18l6 6-6 6M46 18l6 6-6 6M70 18l6 6-6 6",
  try: "M6 10h88v12H6zM6 32h50M44 26l14 18 3-9 9-2z", count: "M6 42V28h14v14M30 42V18h14v24M54 42V10h14v32M78 42V4h14v38", compare: "M4 4h42v40H4zM54 4h42v40H54zM12 14h26M12 24h20M62 14h26M62 24h26M62 34h16",
  witness: "M6 6h70v26H30l-10 10V32H6zM16 14h48M16 23h34", tell: "M4 40C20 40 20 10 36 10s14 24 30 24S80 8 96 8M4 40h.1M36 10h.1M66 34h.1M96 8h.1", feel: "M2 24c8-16 16-16 24 0s16 16 24 0 16-16 24 0 16 16 24 0"
}
function siteSketch(how) {
  if (!SKETCHES[how]) return null
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path")
  svg.setAttribute("viewBox", "0 0 100 48"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "site-section-sketch"); path.setAttribute("d", SKETCHES[how]); svg.append(path)
  return svg
}

// The threads that run past a row of a sheet, each a line in the margin with
// a knot where it touches the block.
function siteThreadLines(site, page, index, block) {
  return (site.threads ?? []).flatMap((thread, lane) => {
    const at = (thread.touches ?? []).map((row) => page.flow.indexOf(row.block)).filter((value) => value >= 0)
    if (at.length < 2 || index < Math.min(...at) || index > Math.max(...at) || (block === null && index === Math.max(...at))) return []
    const line = node("i", { className: "site-thread", attrs: { title: thread.name, dataset: { knot: String(Boolean(block && at.includes(index))) } } })
    line.style.setProperty("--lane", lane); line.style.setProperty("--thread-hue", SITE_HUES[(lane * 5 + 3) % SITE_HUES.length]); return [line] })
}

function renderSiteSheet(site, page) {
  const at = () => { state.sitePage = page.id }
  const open = (step, target) => openAt(step, target, at)
  const bar = (id) => { const block = siteBlock(site, id), control = button("", open("blocks", `site-${id}`), { className: "site-frame-bar system-tree-node--block", title: block.message ?? "" })
    control.append(node("strong", { text: block.name }), node("span", { text: "on every screen" })); return node("li", { children: [control] }) }
  const foot = (id) => /foot|clos/.test(`${siteBlock(site, id).type} ${siteBlock(site, id).name}`.toLowerCase())
  const section = (id, index) => {
    const block = siteBlock(site, id), motion = block.motion ?? {}, shows = !["say", undefined].includes(block.conveyed?.how)
    const control = button("", open("blocks", `site-${id}`), { className: "site-section system-tree-node--block", title: block.message ?? "", dataset: { energy: block.energy ?? "steady", how: block.conveyed?.how ?? "", flip: String(index % 2 === 1) } })
    control.append(...[
      node("span", { className: "site-section-words", children: [node("small", { text: block.name }), node("strong", { text: block.says ?? block.message ?? "Its headline is not written" }),
        block.action?.label ? node("span", { className: "site-section-action", text: block.action.label }) : null] }),
      shows ? node("span", { className: "site-section-seen", children: [siteSketch(block.conveyed.how), node("span", { text: block.design?.seen ?? block.conveyed.detail ?? siteTitle(site.method.conveyances, block.conveyed.how) })] }) : null,
      node("span", { className: "site-section-foot", children: [node("em", { text: `${siteStage(site, block.arrives)} → ${siteStage(site, block.leaves)}` }),
        motion.level && motion.level !== "still" ? node("em", { className: "site-section-motion", text: `${{ micro: "small movement", scroll: "moves with the scroll", spatial: "has depth" }[motion.level] ?? motion.level}${motion.signature ? " ★" : ""}`, attrs: { title: motion.tells ?? "" } }) : node("em", { text: motion.level ? "still" : "motion not decided" })] })
    ].filter(Boolean))
    return node("li", { className: "site-row", children: [control, ...siteThreadLines(site, page, index, id)] })
  }
  const seam = (index) => { const pair = page.neighbours[index]; if (!pair) return null
    const control = button("", open("joins"), { className: "site-seam", dataset: { joined: String(Boolean(pair.join)) }, title: pair.join ? `${(pair.join.connection ?? "").replaceAll("-", " ")}: picks up "${pair.join.picksUp ?? ""}"` : "Not joined yet" })
    control.append(node("span", { text: pair.join ? pair.join.hands ?? "What it hands down is not said" : "Not joined yet" }))
    return node("li", { className: "site-row site-row--seam", children: [control, ...siteThreadLines(site, page, index, null)] }) }
  const head = button("", open("site-pages", `site-${page.id}`), { className: "site-sheet-head system-tree-node--page", title: page.experience?.feeling ?? page.job ?? "" })
  head.append(node("small", { text: page.path ?? "page" }), node("strong", { text: page.name }), node("span", { text: page.job ?? "What this page is for is not said" }))
  return node("li", { className: "site-sheet", attrs: { dataset: { page: page.id } }, children: [head,
    node("ol", { className: "site-sheet-body", children: [...page.frame.filter((id) => !foot(id)).map(bar), ...page.flow.flatMap((id, index) => [section(id, index), seam(index)]), ...page.frame.filter(foot).map(bar)].filter(Boolean) })] })
}

function renderWebsiteSide(site) {
  const loose = site.blocks.filter((block) => !block.pages.length)
  const threads = (site.threads ?? []).map((thread, lane) => { const row = button(thread.name, openAt("motion", `site-${thread.id}`), { className: "site-thread-name", title: thread.carries ?? "" }); row.style.setProperty("--thread-hue", SITE_HUES[(lane * 5 + 3) % SITE_HUES.length]); return row })
  const message = button("", openAt("message"), { className: "site-root map-project-root" })
  message.append(node("small", { text: "The message everything follows from" }), node("strong", { text: site.message.statement ?? "The message is not written yet" }))
  return [message, threads.length ? node("div", { className: "site-thread-names", children: [node("span", { text: "Running through it" }), ...threads] }) : null,
    node("ul", { className: "site-sheets", children: site.pages.map((page) => renderSiteSheet(site, page)) }),
    loose.length ? node("p", { className: "system-gap", text: `Blocks on no page: ${loose.map((row) => row.name).join(", ")}` }) : null].filter(Boolean)
}

function renderSystemSide(system) {
  const doctype = (id) => system.doctypes.find((row) => row.id === id)?.name ?? id
  const stationName = (id) => id.replace(/^([^.]+)\./, (_, d) => `${doctype(d)} `)
  const unitNode = (unit) => ({ kind: "unit", id: unit.id, title: unit.name, note: unit.value, step: "units", unit: unit.id,
    owns: (unit.stations ?? []).map(stationName) })
  const pages = system.pages.pages.map((page) => ({ kind: "page", id: page.id, step: "pages", title: page.name,
    note: page.home?.length ? `Home of ${page.home.map(doctype).join(", ")}` : page.purpose ?? "", children: page.units.map((id) => system.units.find((row) => row.id === id)).filter(Boolean).map(unitNode) }))
  const unplaced = system.units.filter((unit) => !unit.page)
  const unowned = system.stations.filter((row) => row.answered && row.needsOwner && !row.owners.length)
  const rows = [...pages,
    unplaced.length ? { kind: "gap", id: "unplaced", title: "Not yet on a page", step: "pages", note: `${unplaced.length} unit(s)`, children: unplaced.map(unitNode) } : null,
    unowned.length ? { kind: "gap", id: "unowned", title: "No unit owns it", step: "units", note: `${unowned.length} station answer(s)`, owns: unowned.map((row) => `${doctype(row.doctype)} ${row.dimension}`) } : null].filter(Boolean)
  const card = (item) => {
    const control = button("", openAt(item.step ?? "tree", item.unit ? `unit-${item.unit}` : null), { className: `map-node system-tree-node--${item.kind}`, title: item.note ?? "" })
    if (item.kind === "unit") control.style.setProperty("--unit-hue", unitHue(system, item.id))
    control.append(...[node("small", { className: "map-kind", text: { page: "page", unit: "functional unit", gap: "gap" }[item.kind] }),
      node("strong", { text: item.title }), item.note ? node("span", { text: item.note }) : null,
      item.owns?.length ? node("span", { className: "system-tree-owns", children: item.owns.map((text) => node("em", { text })) }) : null].filter(Boolean))
    return control
  }
  const branch = (items) => items.length ? node("ul", { className: "map-branches", children: items.map((item) => node("li", { children: [card(item), branch(item.children ?? [])].filter(Boolean) })) }) : null
  return [node("div", { className: "map-node map-root map-project-root", children: [node("strong", { text: state.project.project.label }), node("span", { text: `${system.pages.pages.length} pages · ${system.units.length} units` })] }), branch(rows)].filter(Boolean)
}

function renderSystemTree(system) {
  const side = treeSide(system), planned = plannedSides(system)[side], site = side === "website"
  const chart = planned ? node("div", { className: `map-chart map-chart--${side === "website" ? "site" : "system"}`, children: site ? renderWebsiteSide(system.website) : renderSystemSide(system) }) : null
  const viewport = chart ? node("div", { className: "map-scroll system-tree-scroll", attrs: { tabIndex: 0, role: "region", "aria-label": `${TREE_SIDES[side].title} side`, dataset: { mode: "whole", side } },
    children: [node("div", { className: "map-stage", children: [chart] })] }) : null
  const label = node("output", { className: "map-scale", text: "100%", attrs: { "aria-label": "Tree zoom" } })
  const camera = chart ? attachMapNavigation(viewport, chart, chart.firstElementChild, label, JSON.stringify([state.projectKey, "system-tree", side]), true) : null
  return [
    node("header", { className: "system-step-head", children: [
      node("div", { className: "system-step-title", children: [node("h2", { text: TREE_TITLE }), camera ? node("div", { className: "map-tools", attrs: { role: "group", "aria-label": "Tree navigation" }, children: [
        button("−", () => camera.zoom(1 / 1.2), { "aria-label": "Zoom out" }), label, button("+", () => camera.zoom(1.2), { "aria-label": "Zoom in" }), button("Fit", camera.fit, { "aria-label": "Fit tree to view" })] }) : null].filter(Boolean) })
    ] }),
    renderTreeShared(system), renderTreeSides(system, side),
    viewport ?? renderUnplannedSide(system, side),
    viewport ? node("p", { className: "map-help", text: site ? "Each sheet is a page, read from top to bottom. Between two blocks is what one hands to the next. Click anything to open it." : "Each page holds its functional units, and each unit the answers it owns. Click anything to open it." }) : null
  ].filter(Boolean)
}

const tabs = ["Overview", "Structure", "Contracts", "Dependencies", "Pages", "Build & evidence", "Sources"]
function renderFeature(feature) {
  const selected = feature.lifecycle === "active" && feature.status === "accepted"
  const badge = node("span", { className: "small-badge", text: state.project.exploration ? "Exploration" : state.project.project.status === "draft" ? "Draft contract" : `${feature.lifecycle} · ${feature.status}`, attrs: { "data-tone": selected ? null : "warning" } })
  const availableTabs = state.project.exploration ? ["Overview", "Dependencies", "Sources"] : tabs
  const nav = node("div", { className: "tab-nav", attrs: { role: "group", "aria-label": `${feature.title} details` }, children: availableTabs.map(tab => button(tab, () => { state.tab = tab; render() }, {
    "aria-pressed": state.tab === tab
  })) })
  return node("section", { className: "feature-card", children: [
    node("div", { className: "feature-head", children: [node("div", { children: [node("p", { className: "eyebrow", text: `Capability · revision ${feature.contractRevision}` }), node("h2", { text: feature.title }), node("p", { className: "subheading", text: feature.purpose })] }), badge] }),
    nav, node("div", { className: "tab-panel", children: [renderFeatureTab(feature),
      state.tab === "Sources" && feature.requirements?.length ? node("details", { children: [
        node("summary", { text: "Original requirements" }),
        node("ul", { children: feature.requirements.map(row => node("li", { text: row.description })) })
      ] }) : null] })
  ] })
}

function area(feature, id) { return feature.contract.find(row => row.id === id) }
function renderContractValue(value) {
  if (Array.isArray(value)) return value.length
    ? node("ul", { className: "plain-list", children: value.map(item => node("li", { children: [renderContractValue(item)] })) })
    : node("p", { className: "muted", text: "None recorded" })
  if (value && typeof value === "object") return node("dl", { className: "contract-fields", children:
    Object.entries(value).flatMap(([key, item]) => [
      node("dt", { text: key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ") }),
      node("dd", { children: [renderContractValue(item)] })
    ]) })
  return node("span", { text: value == null ? "Not specified" : typeof value === "boolean" ? (value ? "Yes" : "No") : String(value) })
}

function recordDisclosure(label, value) {
  return node("details", { className: "record-disclosure", children: [node("summary", { text: label }), renderContractValue(value)] })
}

function contractCard(item) {
  const absent = item.applicability === "unspecified" || item.applicability === "not-applicable" || item.value === null
  const owner = item.ownerRef ? node("div", { className: "owner-reference", children: [
    node("strong", { text: "Inherited owner" }),
    node("p", { text: `${item.ownerRef.sourceId ?? "Source"} · ${item.ownerRef.locator ?? "locator unavailable"}${item.ownerRef.section ? ` · ${item.ownerRef.section}` : ""}` }),
    node("p", { className: "hash-value", text: `Resolved hash: ${item.resolvedHash ?? item.ownerRef.hash ?? "unavailable"}` })
  ] }) : null
  return node("article", { className: "contract-item", children: [node("h3", { children: [node("span", { text: item.id }), node("span", { className: "small-badge", text: item.applicability, attrs: { "data-tone": absent ? "warning" : null } })] }),
    item.reason ? node("p", { text: item.reason }) : null,
    owner,
    item.value === null ? node("p", { text: "No contract value recorded." })
      : typeof item.value === "object" ? recordDisclosure("Details", item.value) : renderContractValue(item.value)] })
}

function questionStatus(question) {
  if (!question.outcome) return "Unanswered"
  if (question.exploration) return question.outcome === "accept" ? "Exploration answer" : "Rejected exploration answer"
  if (!question.observed) return "Answer recorded without linked observation"
  if (!question.fromCurrentMap) return "Earlier map or work revision"
  if (question.outcome === "reject") return "Rejected"
  return question.followupCount ? "Answered with follow-ups" : "Accepted answer"
}

function renderQuestion(question) {
  return node("details", { className: "aspect-question", children: [
    node("summary", { children: [node("span", { text: question.question ?? question.questionId }),
      node("span", { className: "muted", text: questionStatus(question) })] }),
    question.summary ? node("p", { text: question.summary }) : null,
    question.followupCount ? node("p", { text: String(question.followupCount) + " follow-up question(s)" }) : null,
    question.followups?.length ? node("ul", { className: "plain-list", children: question.followups.map(text => node("li", { text })) }) : null,
    node("p", { className: "muted", text: [question.workId, question.questionId, question.stationId, question.invocation].filter(Boolean).join(" · ") })
  ] })
}

function renderAspectOverview(feature) {
  const decisions = (state.project.decisions ?? []).filter(decision => feature.openDecisionIds.includes(decision.id) ||
    decision.affectedObjects?.some(ref => ref.id === feature.id && ref.kind === "node-contract"))
  const questions = (state.project.stages?.mappedQuestions ?? []).filter(row => row.nodeIds.includes(feature.id))
  const progress = state.project.progress?.nodes?.find(row => row.nodeId === feature.id)
  const draft = state.project.status === "draft" || Boolean(state.project.exploration)
  const build = area(feature, "buildRealization")?.value
  const verification = area(feature, "verification")?.value ?? []
  const criteriaMet = progress?.criteria.filter(criterion => criterion.covered).length ?? 0
  const summary = (title, phase, description, content = []) => {
    const rows = phase ? questions.filter(question => question.phase === phase) : []
    return node("li", { className: "aspect-step", children: [
      node("div", { className: "aspect-step-heading", children: [node("h3", { text: title }), node("span", { className: "muted", text: description })] }),
      ...content, ...rows.map(renderQuestion)
    ] })
  }
  const requirementList = feature.requirements.length ? node("details", { className: "aspect-question", children: [
    node("summary", { text: "Requirements and acceptance" }),
    node("ul", { className: "plain-list", children: feature.requirements.map(row => node("li", { children: [
      node("strong", { text: row.description }),
      node("p", { className: "muted", text: [row.id, draft ? "Draft requirement" : row.acceptanceStatus].filter(Boolean).join(" · ") }),
      row.acceptance?.length ? node("ul", { children: row.acceptance.map(text => node("li", { text })) }) : null
    ] })) })
  ] }) : null
  return node("div", { className: "aspect-overview", children: [
    node("section", { className: "aspect-outcome", children: [node("h3", { text: "Intended outcome" }), node("p", { text: feature.outcome }), node("p", { className: "muted", text: feature.scope })] }),
    node("ol", { className: "aspect-steps", children: [
      summary("Idea and requirements", null, feature.requirements.length ? String(feature.requirements.length) + " linked" : "No requirements linked", [requirementList]),
      summary("Analysis", "analysis", questions.some(row => row.phase === "analysis") ? "Station questions" : "No linked analysis"),
      summary("Solution and decisions", "solution", decisions.length ? String(decisions.length) + " linked decision(s)" : "No decisions linked", decisions.map(decision => node("details", { className: "aspect-question", children: [
        node("summary", { text: decision.question }),
        node("p", { text: decision.resultingMeaning ?? "Resolution is open." }),
        node("p", { className: "muted", text: draft ? "Draft decision" : decision.status })
      ] }))),
      summary("Implementation", "build", progress?.built ? (progress.realizationStatus ?? "Implementation recorded") : build ? "Plan recorded" : "No build record",
        build?.implementationStage ? [node("p", { text: build.implementationStage })] : []),
      summary("Verification", "review", progress?.verified ? "Verified" : draft && verification.length ? "Draft criteria" : progress?.criteria.length
        ? String(criteriaMet) + " of " + String(progress.criteria.length) + " criteria covered" : "No observed proof", [
        verification.length ? node("details", { className: "aspect-question", children: [
          node("summary", { text: "What must be proved" }),
          node("ul", { className: "plain-list", children: verification.map(row => node("li", { text: row.observableCondition })) })
        ] }) : null,
        ...(progress?.remainingDifference ?? []).map(text => node("p", { text }))
      ])
    ] })
  ] })
}

const structureGroups = [
  ["Data and application logic", ["data", "businessLogic", "services", "integrations"]],
  ["Pages, layout and interactions", ["pageNavigation", "layout", "components", "controls", "states"]],
  ["Roles and operations", ["actorsAccess", "workflow", "datesSchedules", "outputChannels", "nonfunctional", "exceptions"]]
]

function renderStructure(feature) {
  const groups = structureGroups.flatMap(([name, ids]) => {
    const contracts = ids.map(id => area(feature, id)).filter(item => item?.applicability === "required" || item?.applicability === "inherited")
    return contracts.length ? [node("section", { className: "aspect-structure", children: [
      node("h3", { text: name }), node("div", { className: "contract-grid", children: contracts.map(contractCard) })
    ] })] : []
  })
  return node("div", { children: groups.length ? groups : [node("p", { className: "muted", text: "No architecture, experience, or operations contracts are recorded for this aspect." })] })
}

function renderFeatureTab(feature) {
  if (state.tab === "Structure") return renderStructure(feature)
  if (state.tab === "Contracts") return node("div", { className: "contract-grid", children: feature.contract.map(contractCard) })
  if (state.tab === "Dependencies") return node("div", { children: [node("h3", { text: "Declared relationships" }),
    feature.dependencies.length ? node("ul", { className: "plain-list", children: feature.dependencies.map(edge => node("li", { children: [button(findFeature(edge.from === feature.id ? edge.to : edge.from)?.title ?? (edge.from === feature.id ? edge.to : edge.from), () => {
      const target = findFeature(edge.from === feature.id ? edge.to : edge.from)
      if (target) { state.featureId = target.id; render() }
    }, { disabled: !findFeature(edge.from === feature.id ? edge.to : edge.from) }), node("p", { text: `${edge.kind}: ${edge.rationale ?? edge.interfaceId ?? "No rationale recorded"}` })] })) })
      : node("p", { className: "muted", text: "No dependency edges are recorded for this capability." })] })
  if (state.tab === "Pages") return node("div", { className: "contract-grid", children: ["pageNavigation", "controls", "layout", "components", "states"].map(id => contractCard(area(feature, id))) })
  if (state.tab === "Build & evidence") {
    const progress = state.project.progress?.nodes?.find(row => row.nodeId === feature.id)
    return node("div", { className: "two-column", children: [
      node("article", { className: "contract-item", children: [node("h3", { text: "Build boundary" }), renderContractValue(area(feature, "buildRealization")?.value)] }),
      node("article", { className: "contract-item", children: [node("h3", { text: "Current proof" }),
        node("p", { text: `Configured target: ${state.project.progress?.targetId ?? "not uniquely selected"}` }),
        state.project.progress?.targetOptions?.length > 1 ? node("p", { className: "muted", text: `Other declared targets: ${state.project.progress.targetOptions.filter(row => row.id !== state.project.progress.targetId).map(row => `${row.id} (${row.appId}/${row.environmentId})`).join(" · ")}` }) : null,
        node("p", { text: progress ? `Realization: ${progress.realizationStatus ?? "none"}; verified: ${progress.verified ? "yes" : "no"}.` : "No current realization record." }),
        progress?.proofState ? node("p", { className: "muted", text: `Proof state: ${progress.proofState}` }) : null,
        ...(progress?.criteria ?? []).map(row => node("p", { className: "stage-row", text: `Criterion ${row.id}: ${row.covered ? "observed" : "not covered"}` })),
        ...(progress?.codeChecks ?? []).map(row => node("p", { className: "stage-row", text: `Source ${row.sourceId}: ${row.current ? "current" : "missing or changed"} · ${row.currentHash ?? "not read"}` })),
        node("p", { text: progress?.remainingDifference?.join("\n") || "No remaining difference is recorded." }),
        renderContractValue(area(feature, "verification")?.value)] })] })
  }
  if (state.tab === "Sources") {
    const sources = state.project.sources?.filter(source => feature.sourceIds.includes(source.id)) ?? []
    return node("div", { children: sources.length ? sources.map(source => node("article", { className: "source-row", children: [node("strong", { text: `${source.id} · ${source.kind}` }),
      node("p", { text: `${source.locator}${source.section ? ` · ${source.section}` : ""}` }),
      node("p", { text: `Revision ${source.revision ?? "unversioned"} · ${source.status ?? "status unavailable"} · ${source.hash ?? "no hash"}` }),
      source.exactText ? node("details", { className: "record-disclosure", children: [node("summary", { text: "Read original source" }), node("pre", { text: source.exactText })] }) : null] })) : [node("p", { className: "muted", text: "No source links are attached to this capability." })] })
  }
  return renderAspectOverview(feature)
}

function readableLabel(value) {
  const text = value.replace(/[-_]+/g, " ").trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function workDisclosure(title, status, content) {
  return node("details", { className: "follow-disclosure", children: [
    node("summary", { children: [
      node("strong", { text: title }),
      status ? node("span", { className: "follow-status", text: status }) : null
    ] }),
    node("div", { className: "follow-detail", children: content })
  ] })
}

function renderDecisions(decisions) {
  const draft = state.project.status === "draft"
  const settled = row => ["accepted", "rejected", "superseded"].includes(row.status)
  const ordered = [...decisions].sort((a, b) => Number(settled(a)) - Number(settled(b)))
  return node("section", { className: "panel follow-panel", children: [
    node("div", { className: "follow-heading", children: [node("h2", { text: "Decisions" }),
      decisions.length ? node("span", { className: "muted", text: decisions.filter(row => !settled(row)).length + " open · " + decisions.length + " recorded" }) : null] }),
    ...(ordered.length ? ordered.map(row => {
      const affected = [...new Set((row.affectedObjects ?? []).map(ref => ref.id))].map(findFeature).filter(Boolean)
      const resolution = row.resultingMeaning
      const rationale = row.reason ?? row.rationale
      return workDisclosure(row.question ?? row.title ?? readableLabel(row.id), draft ? "Draft · " + readableLabel(row.status ?? "recorded") : readableLabel(row.status ?? "recorded"), [
        node("h3", { text: settled(row) ? "Recorded outcome" : "Proposed direction" }),
        node("p", { text: resolution ?? "No resolution has been recorded." }),
        rationale && rationale !== resolution ? node("p", { text: rationale }) : null,
        row.rejectedAlternatives?.length ? node("div", { children: [
          node("h3", { text: "Alternatives considered" }),
          node("ul", { children: row.rejectedAlternatives.map(text => node("li", { text })) })
        ] }) : null,
        affected.length ? node("div", { className: "follow-links", children: affected.map(feature => button(feature.title, () => selectCapability(feature.id))) }) : null
      ])
    }) : [node("p", { className: "muted", text: "No product decisions have been recorded yet." })])
  ] })
}

function renderDeliveryRequirements(rows) {
  return node("ul", { className: "plain-list", children: rows.map(item => node("li", { children: [
    node("strong", { text: item.title }),
    node("p", { text: item.outcome }),
    item.children?.length ? renderDeliveryRequirements(item.children) : null
  ] })) })
}

function renderWorkStages(ledgers, next, delivery) {
  const actionLabels = { "map-review": "Independently review the project map", exploration: "Explore the original brief",
    "revise-map": "Revise the plan", blocked: "Resolve the blockers", complete: "Question work complete", "choose-work": "Choose work to continue" }
  const stageLabels = { "problem-list": "Identify the problems", "problem-extent": "Measure the impact",
    "solution-options": "Compare solution options", "problem-route": "Choose the route" }
  const actionId = next?.questionId ?? next?.type ?? next?.kind
  const action = actionId ? actionLabels[actionId] ?? readableLabel(actionId) : null
  return node("section", { className: "panel follow-panel", children: [
    node("div", { className: "follow-heading", children: [node("h2", { text: "Work stages" })] }),
    action ? node("div", { className: "follow-next", children: [
      node("span", { className: "muted", text: "Up next" }), node("strong", { text: action }),
      next.reason && actionId !== "map-review" ? node("p", { text: next.reason }) : null
    ] }) : null,
    ...ledgers.map(ledger => {
      const stages = ledger.stations ?? []
      const completed = stages.filter(stage => stage.status === "complete").length
      return workDisclosure(ledger.goal ?? ledger.title ?? readableLabel(ledger.id),
        stages.length ? completed + " of " + stages.length + " complete" : null, [
        stages.length ? node("ol", { className: "follow-stages", children: stages.map(stage => {
          const active = stage.id === ledger.currentStationId
          const title = stage.title ?? stageLabels[stage.id] ?? readableLabel(stage.id)
          return node("li", { children: [workDisclosure(title, active ? "Current stage" : readableLabel(stage.status ?? "pending"), [
            node("p", { text: stage.responsibility ?? "No stage responsibility is recorded." })
          ])] })
        }) }) : node("p", { className: "muted", text: "No stages are recorded for this work." }),
        ledger.succeedsWhen?.length ? node("div", { children: [node("h3", { text: "Completion criteria" }),
          node("ul", { children: ledger.succeedsWhen.map(text => node("li", { text })) })] }) : null
      ])
    }),
    delivery.length ? workDisclosure("Delivery requirements", null, [renderDeliveryRequirements(delivery)]) : null,
    ledgers.length || action ? null : node("p", { className: "muted", text: "No saved work is available for this project." })
  ] })
}

function renderProblems(project) {
  const filters = [["Open", "active"], ["Verified fixed", "fixed"], ["All", "all"]]
  const issues = (project.issues ?? []).filter(issue => state.issueFilter === "all" ||
    (state.issueFilter === "fixed") === (issue.status === "Verified fixed"))
  const list = issues.map(issue => node("details", { className: "aspect-question issue-row", children: [
    node("summary", { children: [node("strong", { text: issue.id + " · " + issue.summary }),
      node("span", { className: "small-badge", text: issue.status })] }),
    issue.legacy ? node("p", { text: "Expected and proof: " + issue.legacy.expected }) : null,
    issue.legacy ? node("p", { className: "muted", text: issue.legacy.register }) : null,
    issue.events.length ? node("ol", { className: "plain-list issue-events", children: issue.events.map(event => node("li", { children: [
      node("strong", { text: event.type + " · " + event.actor }),
      node("p", { className: "muted", text: [event.at, event.projectId, event.target].filter(Boolean).join(" · ") }),
      ...(event.observed ? [node("p", { text: "Observed: " + event.observed })] : []),
      ...(event.expected ? [node("p", { text: "Expected: " + event.expected })] : []),
      ...[event.action, event.next, event.change, event.check, event.closingCheck, event.evidence, event.result]
        .filter(Boolean).map(text => node("p", { text })),
      event.nodeId && findFeature(event.nodeId) ? button("Open affected aspect", () => { state.surface = "plan"; selectCapability(event.nodeId) }) : null
    ] })) }) : null
  ] }))
  return node("section", { className: "panel problems-panel", children: [
    node("h2", { text: "Problems" }),
    node("div", { className: "tab-nav", children: filters.map(([label, value]) => button(label, () => {
      state.issueFilter = value; render()
    }, { "aria-pressed": state.issueFilter === value })) }),
    project.issueError ? notice("Issue history could not be read", project.issueError, "danger") : null,
    ...list,
    list.length ? null : node("p", { className: "empty-state", text: "No problems match this view." })
  ] })
}

async function loadCatalogue() {
  if (!state.projectKey) return
  const params = new URLSearchParams({ project: state.projectKey, kind: state.catalogueKind, q: state.catalogueQuery })
  try { state.catalogue = await request(`/api/catalogue?${params}`); state.catalogueId = state.catalogue.records[0]?.id ?? "" }
  catch (error) { state.catalogue = { error: error.message, records: [] } }
}

function renderCatalogue() {
  const kinds = ["components", "primitives", "recipes", "layouts", "form-layouts", "page-sets", "work-plans", "connections", "blocks", "themes", "features", "architectures", "experiences"]
  const select = node("select", { attrs: { "aria-label": "Catalogue kind" }, children: kinds.map(kind => node("option", { text: kind, attrs: { value: kind } })) })
  select.value = state.catalogueKind
  select.addEventListener("change", async () => { state.catalogueKind = select.value; await loadCatalogue(); render() })
  const search = node("input", { attrs: { type: "search", placeholder: "Search records", "aria-label": "Search catalogue records", value: state.catalogueQuery } })
  let timer
  search.addEventListener("input", () => { clearTimeout(timer); state.catalogueQuery = search.value; timer = setTimeout(async () => { await loadCatalogue(); render() }, 180) })
  const records = state.catalogue?.records ?? []
  const selected = records.find(record => record.id === state.catalogueId) ?? records[0]
  const list = node("ul", { className: "record-list", children: records.map(record => {
    const item = node("li")
    const inspect = button("", () => { state.catalogueId = record.id; render() }, {
      className: "record-button", "aria-pressed": record.id === selected?.id, "aria-label": `Inspect ${record.name ?? record.id}`
    })
    inspect.replaceChildren(node("strong", { text: record.name ?? record.id }), node("span", { text: `${record.scope ?? record.status ?? "record"} · ${record.purpose ?? record.job ?? record.category ?? "No summary recorded"}` }))
    item.append(inspect)
    return item
  }) })
  return node("section", { className: "panel", children: [node("h2", { text: "Dysium catalogue" }),
    node("p", { className: "muted", text: "Browse the existing shared and project records. This view does not edit or promote catalogue items." }),
    node("div", { className: "search-bar", children: [select, search] }),
    state.catalogue?.error ? notice("Catalogue could not be read", state.catalogue.error, "danger") : null,
    state.catalogue && !records.length ? node("p", { className: "empty-state", text: "No matching records." }) : null,
    list,
    selected ? node("section", { className: "record-detail", children: [node("h3", { text: selected.name ?? selected.id }),
      node("p", { className: "muted", text: `${selected.scope ?? "scope not declared"} · ${selected.status ?? selected.readiness ?? "readiness not declared"}` }),
      recordDisclosure("Record details", selected)] }) : null
  ] })
}

async function loadPrinciples() {
  try { state.principles = await request(`/api/principles?project=${encodeURIComponent(state.projectKey)}`); state.principleId = state.principles.routes[0]?.id ?? "" }
  catch (error) { state.principles = { error: error.message, routes: [] } }
}

function renderPrinciples() {
  const routes = state.principles?.routes ?? []
  const chosen = routes.find(route => route.id === state.principleId) ?? routes[0]
  const list = node("ul", { className: "record-list", children: routes.map(route => {
    const item = node("li")
    const inspect = button("", () => { state.principleId = route.id; render() }, {
      "aria-pressed": route.id === chosen?.id, "aria-label": `Inspect principle ${route.id}`
    })
    inspect.replaceChildren(node("strong", { text: route.id }), node("span", { text: [...(route.sections ?? [])].join(" · ") }))
    item.append(inspect)
    return item
  }) })
  return node("section", { className: "panel", children: [node("h2", { text: "Principles" }),
    node("p", { className: "muted", text: "Project-specific routes are layered over Dysium defaults by the existing principle owner." }),
    state.principles?.error ? notice("Principles could not be read", state.principles.error, "danger") : null,
    routes.length ? list : node("p", { className: "empty-state", text: "No principle routes are available." }),
    chosen ? node("section", { className: "record-detail", children: [node("h3", { text: chosen.id }), recordDisclosure("Principle details", chosen)] }) : null] })
}

async function loadProject(key) {
  state.projectKey = key
  state.treeMode = "branch"
  state.mapCamera = null
  state.featureId = ""
  state.tab = "Overview"
  state.surface = "plan"
  state.catalogue = null
  state.principles = null
  const data = await request(`/api/projects/${encodeURIComponent(key)}`)
  if (state.projectKey !== key) return
  state.project = { ...data.project, ...data }
  lastProjectKey = key
  try { localStorage.setItem(lastProjectStorageKey, key) } catch {}
  fillProjectPicker()
  renderProjectState(state.project)
}

async function boot() {
  try {
    const data = await request("/api/projects")
    state.projects = data.projects
    fillProjectPicker()
    if (!state.projects.length) {
      setStatus("unmapped")
      app.replaceChildren(renderHeading("No configured projects", "Start the local service with an explicit project registry to inspect project maps."))
      return
    }
    state.projectKey = state.projects.find(project => project.key === lastProjectKey)?.key ?? recentlyWorkedProjects()[0]?.key ?? state.projects[0].key
    await loadProject(state.projectKey)
  } catch (error) {
    setStatus("conflict")
    app.replaceChildren(renderHeading("Workspace unavailable", "The local service could not load its configured projects."), notice("Unable to load project data", error.message, "danger"))
  }
}

projectSearch.addEventListener("input", fillProjectPicker)
projectPicker.addEventListener("toggle", () => { if (projectPicker.open) projectSearch.focus() })
projectPicker.addEventListener("keydown", event => {
  if (event.key === "Escape") { projectPicker.open = false; projectTrigger.focus() }
})
document.addEventListener("pointerdown", event => { if (!projectPicker.contains(event.target)) projectPicker.open = false })
boot()
