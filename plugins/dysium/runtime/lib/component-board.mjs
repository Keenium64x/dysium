import { mkdir, rm, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { exists } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// region COMPONENT BOARD
//
// Every plan that builds pages carries a gated component-board station saying
// "render every selected component in its real states for the user to inspect and
// fix before any page exists". The command it named, `desyium design --json`,
// returned a list of component names: no board, no route, no states, nothing to
// look at. So an agent reaching that gate had to hand-build a page, which is the
// improvisation the station exists to prevent, and a broken component was found
// after the pages were built rather than before.
//
// The board is deliberately temporary. It is generated, inspected, and removed,
// so it never becomes a surface anyone maintains.

const BOARD_PATH = "src/pages/DesyiumComponentBoard.vue"

// A component is worth seeing in the states where it actually breaks, not just
// at rest. The board used to render three fixed rows for every component while
// the registry declared 112 distinct states across them, so a combobox was
// inspected without its empty-results row and a list without its error row —
// the two states that fail in production and never in a demo. The states now
// come from each component's own record, which is where they were declared and
// never read.
//
// A state is rendered by binding whatever expresses it. Most are a boolean
// prop; some are a value a component cannot be put into from the outside, and
// those are labelled as needing a real interaction rather than silently
// skipped, because a row that cannot be shown is a row somebody must still go
// and check.
// Props a component cannot render without. The default row used to omit them,
// so the board's first row for every required-prop component rendered blank or
// threw — the row a reader looks at first.
const REQUIRED_DEFAULTS = {
  "empty-state": ' reason="never-populated" subject="horses"',
  "error-state": ' kind="transient" action="Saving the record"',
  "sort-control": ' :fields="[{ id: \'name\', label: \'Name\' }]"',
  "assignment-list": ' title="Morning round" :items="[{ id: \'a\', label: \'Feed Bira first\', status: \'pending\' }]"',
  scheduler: ' :lanes="[{ id: \'bira\', label: \'Bira\' }]" :items="[]"',
  "list-view": ' subject="horses" :columns="[{ label: \'Name\', key: \'name\' }]" :rows="[]"',
  "confirm-destructive": ' action="Delete" subject="Bira"',
  "quantity-field": ' label="Feed" canonical-unit="g" :units="{ g: 1, kg: 1000 }"',
  "filter-bar": ' :active="[]"',
  calendar: ' label="Yard calendar" :events="[]"',
  pagination: ' :total-items="120" :page-size="20" :page="3"',
  timeline: ' :items="[{ id: \'a\', label: \'Arrived\', complete: true }, { id: \'b\', label: \'In training\', active: true }, { id: \'c\', label: \'Ready\' }]"',
  logo: ' name="Brand"',
  link: ' href="/horses"',
}

const LABELLED = new Set(["number-field", "quantity-field", "search-field", "text-input", "textarea", "checkbox", "switch", "slider", "rating", "multi-select", "combobox", "form-control", "tree", "file-uploader", "date-time-picker", "month-picker", "time-picker", "calendar"])

const STATE_BINDINGS = {
  default: "",
  disabled: " disabled",
  readonly: " readonly",
  required: " required",
  loading: " loading",
  invalid: ' invalid="This value is not accepted."',
  empty: ' :options="[]" :rows="[]" :items="[]"',
  "empty-results": ' :options="[]" query="nothing matches this"',
  "no-results": ' :options="[]" query="nothing matches this"',
  error: ' failed="The request did not complete."',
  open: " open",
  selected: ' selected',
  current: ' current',
  complete: ' status="complete"',
  blocked: ' status="blocked"',
  "at-minimum": ' :min="0" :model-value="0"',
  "at-maximum": ' :max="10" :model-value="10"',
  printable: " printable",
  // Components whose state IS a prop value rather than a boolean: the state
  // name is the value. Binding by name renders them all, which is why
  // empty-state rendered one of six before this.
  "never-populated": ' reason="never-populated" subject="horses"',
  "filtered-to-nothing": ' reason="filtered-to-nothing" subject="horses"',
  "search-found-nothing": ' reason="search-found-nothing" subject="horses" query="bramble"',
  "permission-denied": ' reason="permission-denied" subject="horses"',
  "failed-to-load": ' reason="failed-to-load" subject="horses"',
  transient: ' kind="transient" action="Saving the record"',
  permanent: ' kind="permanent" action="Saving the record"',
  permission: ' kind="permission" action="Saving the record"',
  offline: ' kind="offline" action="Saving the record"',
  "partial-success": ' kind="partial-success" action="Saving the records" :succeeded="7" :failed="2"',
  ordered: ' :items="[{ id: \'a\', label: \'Feed Bira first\', status: \'pending\' }, { id: \'b\', label: \'Then water the mares\', status: \'pending\' }]"',
  blocked: ' :items="[{ id: \'a\', label: \'Feed Bira first\', status: \'blocked\', blockedBecause: \'The feed room is locked\' }]"',
  complete: ' :items="[{ id: \'a\', label: \'Feed Bira first\', status: \'complete\' }]"',
  unsorted: ' :fields="[{ id: \'name\', label: \'Name\' }]"',
  ascending: ' :fields="[{ id: \'name\', label: \'Name\' }]" field="name" direction="ascending"',
  descending: ' :fields="[{ id: \'name\', label: \'Name\' }]" field="name" direction="descending"',
  idle: ' :open="false"',
  "awaiting-confirmation": ' :open="true"',
  "naming-consequence": ' :open="true" :consequences="[\'Every medical record for this horse\', \'Six scheduled sessions\']"',
  "in-flight": ' :open="true" :in-flight="true"',
  failed: ' :open="true" failed="The record is referenced by a finished invoice."',
  succeeded: ' :open="false"',
  "none-active": ' :active="[]" :result-count="12" :total-count="12"',
  "one-active": ' :active="[{ id: \'healthy\', label: \'Health\', value: \'Healthy\' }]"',
  "many-active": ' :active="[{ id: \'healthy\', label: \'Health\', value: \'Healthy\' }, { id: \'yard\', label: \'Yard\', value: \'Home\' }]"',
  cleared: ' :active="[]" :result-count="12" :total-count="12"',
  populated: ' :rows="[{ name: \'Bira\' }]" :items="[{ id: \'a\', label: \'Bira\' }]"',
  minimum: ' :min="0" :max="10" :model-value="0"',
  maximum: ' :min="0" :max="10" :model-value="10"',
  intermediate: ' :min="0" :max="10" :model-value="5"',
  first: ' :total-items="120" :page-size="20" :page="1"',
  last: ' :total-items="120" :page-size="20" :page="6"',
  middle: ' :total-items="120" :page-size="20" :page="3"',
  single: ' :total-items="12" :page-size="20" :page="1"',
  active: ' :items="[{ id: \'b\', label: \'In training\', active: true }]"',
  scheduled: ' :lanes="[{ id: \'bira\', label: \'Bira\' }]" :items="[{ id: \'s\', label: \'Morning feed\', lane: \'bira\', start: \'2026-10-07T07:00\', end: \'2026-10-07T08:00\' }]"',
}

// States that only exist while a person is doing something: hovering, dragging,
// typing. They are named on the board so the reader knows to go and try them.
// States in which a component correctly renders nothing: a closed dialog, a
// toast with nothing to say. Without this the board shows a blank row that
// reads exactly like a broken component, which is the one thing a reader
// cannot interpret.
const INVISIBLE_BY_DESIGN = {
  "confirm-destructive": ["idle", "succeeded"],
  dialog: ["closed"],
  drawer: ["closed"],
  popover: ["closed"],
  tooltip: ["closed", "hidden"],
  toast: ["empty"],
  "dropdown-menu": ["closed"],
}

// An overlay teleports its content to the end of the document, so its row on
// the board is empty while the component itself is working. Verified in a
// browser: three confirm-destructive dialogs rendered with their full content,
// every one of them outside its own row. A reader counting blank rows would
// have reported a defect that is not there.
const TELEPORTS = new Set(["dialog", "drawer", "popover", "tooltip", "dropdown-menu", "confirm-destructive", "command-palette", "toast", "select"])

// States expressed through a component's own flow rather than a prop: a
// combobox is "selected" because a value was chosen, "empty" because its list
// is, "open" because the popover is. The board cannot bind these and should
// not claim to; it points the reader at the flow instead.
// Attributes the platform honours on the underlying element whether or not a
// wrapper declares them. `disabled` on a shadcn Button reaches the real
// <button>; `loading` does not exist anywhere and must still report.
const NATIVE_PASSTHROUGH = new Set(["disabled", "readonly", "required"])

const FLOW_EXPRESSED = new Set(["selected", "empty", "empty-results", "no-results", "results", "open", "closed", "populated", "cleared", "sorted", "filtered", "current", "visited", "unselected", "intermediate"])

const INTERACTION_ONLY = new Set(["hover", "focus", "focus-visible", "active", "pressed", "dragging", "typing", "debouncing", "searching", "visited", "in-flight", "converted", "in-progress"])

// Attribute strings merged by name, so a state binding replaces the default
// for the props it names and leaves the rest. Vue keeps the first of a
// duplicated attribute, which silently renders the wrong state.
// A valueless attribute is a prop too: `disabled` and `loading` are how most
// of these states are expressed, and a pattern that only matched name="value"
// dropped them — so the disabled row rendered identically to the default one,
// which is the exact defect the board exists to catch.
const PROP = /\s(:?[a-z][a-z0-9-]*)(?:=("(?:[^"]*)"))?/g

const mergeBindings = (base, override) => {
  const props = new Map()
  for (const source of [base, override]) {
    for (const [, name, value] of `${source}`.matchAll(PROP)) {
      // `:x` and `x` are the same prop expressed two ways, so one must not
      // sit beside the other.
      props.delete(name.startsWith(":") ? name.slice(1) : `:${name}`)
      props.set(name, value ?? null)
    }
  }
  return [...props].map(([name, value]) => (value === null ? ` ${name}` : ` ${name}=${value}`)).join("")
}

// The props a component actually declares, read out of its own source. Without
// this the board bound whatever STATE_BINDINGS named and counted the row as
// rendered: a combobox was reported as showing its invalid, selected and
// no-results states while all three landed as inert DOM attributes on a
// wrapper div and rendered identically to the default. A board that reports a
// state as proved when the component cannot express it is worse than no board,
// because the station then passes on its own false evidence.
//
// Both prop syntaxes, because the bundled sources use both: the TypeScript
// `defineProps<{ a?: string }>()` generic and the runtime
// `defineProps({ a: { type: String } })` object.
export const declaredProps = (source) => {
  const text = `${source ?? ""}`
  const names = new Set()

  const generic = text.match(/defineProps<\{([\s\S]*?)\}>\(/)
  if (generic) {
    for (const [, name] of generic[1].matchAll(/([a-zA-Z][a-zA-Z0-9]*)\??\s*:/g)) names.add(name)
  }

  const runtime = text.match(/defineProps\(\{([\s\S]*?)\n\}\)/)
  if (runtime) {
    for (const [, name] of runtime[1].matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*)\s*:/gm)) names.add(name)
  }

  // Vue accepts either spelling, so a declared `modelValue` answers a
  // `model-value` binding and the reverse.
  for (const name of [...names]) {
    names.add(name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`))
  }
  return names
}

// A binding only counts if every prop it names is declared. One undeclared
// prop makes the row a duplicate of the default, which is the defect.
const bindingIsReachable = (bind, props) => {
  if (!props.size) return true
  // Values are removed before names are read. Matching tokens against the raw
  // string made every word inside a value look like a prop, so
  // `label="number field"` invented a `field` prop and `action="Saving the
  // record"` invented `the` — and a perfectly expressible state was reported
  // as unreachable. A checker that cries wolf teaches people to ignore it.
  const stripped = `${bind}`.replace(/=("[^"]*"|'[^']*')/g, "=")
  const named = [...stripped.matchAll(/(?:^|\s):?([a-z][a-z0-9-]*)=/g)].map(([, name]) => name)
  const flags = [...stripped.matchAll(/(?:^|\s)([a-z][a-z0-9-]*)(?!=)(?=\s|$)/g)].map(([, name]) => name)
  return [...named, ...flags].every((name) => props.has(name) || NATIVE_PASSTHROUGH.has(name))
}

const stateRows = (record, source = "") => {
  const props = declaredProps(source)
  const declared = record?.states?.length ? record.states : ["default"]
  const ordered = ["default", ...declared.filter((state) => state !== "default")]
  // Every row carries the component's required props and a label where the
  // component needs one, with the state's own binding replacing any it names.
  // Appending instead produced `reason="never-populated" reason="filtered-to-
  // nothing"`, where Vue keeps the first and the row renders the wrong state.
  const base = (REQUIRED_DEFAULTS[record?.id] ?? "") + (LABELLED.has(record?.id) && !(REQUIRED_DEFAULTS[record?.id] ?? "").includes("label=") ? ` label="${record.id.replace(/-/g, " ")}"` : "")
  return ordered.map((state) => ({
    id: state,
    label: state === "default" ? "Default" : state.replace(/-/g, " "),
    bind: mergeBindings(base, STATE_BINDINGS[state] ?? ""),
    // A binding naming a prop the component does not declare renders the
    // default row again under a different label.
    expressible: state === "default" || bindingIsReachable(STATE_BINDINGS[state] ?? "", props),
    // Rendered as a note rather than a control, so the row is visible as owed.
    interactionOnly: INTERACTION_ONLY.has(state),
    bindable: state === "default" || (Object.prototype.hasOwnProperty.call(STATE_BINDINGS, state) && !(FLOW_EXPRESSED.has(state) && !props.has(state))),
  }))
}

export const boardPath = (projectRoot) => resolveInside(projectRoot, BOARD_PATH)

export const planComponentBoard = ({ components, theme, records = [], sources = {}, systemImport = "@/desyium" }) => {
  const ready = [...new Set(components ?? [])].sort()
  if (!ready.length) throw new Error("No components are selected, so there is nothing to inspect. Run desyium add <component> first.")

  // The public name is declared on the record, never derived from the id: the
  // component `text-input` exports `SystemInput`, so a board built on a naming
  // rule imports a name that does not exist and the page fails to compile, which
  // is a worse outcome than no board at all.
  const declared = new Map((records ?? []).map((record) => [record.id, record.exports?.[0]?.public]).filter(([, name]) => name))
  const missing = ready.filter((id) => !declared.has(id))
  if (missing.length) throw new Error(`No declared public export for: ${missing.join(", ")}. The board imports the name the registry declares, so run desyium sync first.`)
  const names = ready.map((id) => declared.get(id))

  const sections = ready.map((id, index) => {
    const name = names[index]
    const record = (records ?? []).find((entry) => entry.id === id)
    const states = stateRows(record, sources[id] ?? "")
    const rows = states.map((state) => {
      if (state.interactionOnly) {
        return `        <div class="board-state" data-state="${state.id}" data-interaction-only>
          <span class="board-state__label">${state.label}</span>
          <p class="board-state__note">Only appears while interacting. Try it on the default above.</p>
        </div>`
      }
      if (INVISIBLE_BY_DESIGN[record?.id]?.includes(state.id)) {
        return `        <div class="board-state" data-state="${state.id}" data-invisible-by-design>
          <span class="board-state__label">${state.label}</span>
          <p class="board-state__note">Renders nothing in this state, by design. A blank row here is correct.</p>
        </div>`
      }
      if (state.bindable && !state.expressible) {
        return `        <div class="board-state" data-state="${state.id}" data-not-expressible>
          <span class="board-state__label">${state.label}</span>
          <p class="board-state__note">The component declares this state but has no prop for it, so nothing here can show it. Either add the prop, or drop the state from the record.</p>
        </div>`
      }
      if (!state.bindable) {
        return `        <div class="board-state" data-state="${state.id}" data-unbindable>
          <span class="board-state__label">${state.label}</span>
          <p class="board-state__note">Declared but not reachable from a prop. Reach it through the component's own flow and check it there.</p>
        </div>`
      }
      return `        <div class="board-state" data-state="${state.id}">
          <span class="board-state__label">${state.label}</span>
          <${name}${state.bind}>${id}</${name}>
        </div>`
    }).join("\n")
    const teleports = TELEPORTS.has(id)
    return `      <section class="board-item" data-component="${id}" data-states="${states.length}"${teleports ? " data-teleports" : ""}>
        <h2 class="board-item__name">${id}</h2>
        <p class="board-item__states">${states.length} declared states</p>${teleports ? `
        <p class="board-item__teleports">This component renders into an overlay at the end of the page, so these rows look empty while it is working. Open each state and inspect the overlay itself.</p>` : ""}
${rows}
      </section>`
  }).join("\n")

  const vue = `<script setup>
// @generated by desyium component board. Temporary: inspect, then run
// 'desyium design --board-remove'. Do not build on this file.
import { ${names.join(", ")} } from ${JSON.stringify(systemImport)}
</script>

<template>
  <main class="board">
    <header class="board__head">
      <h1>Component board</h1>
      <p>Theme: ${theme ?? "canonical defaults"} — ${ready.length} selected components, each in its real states.</p>
    </header>
    <div class="board__grid">
${sections}
    </div>
  </main>
</template>

<style scoped>
/* Token-only: the board must not introduce a value the theme does not own, or it
   proves the component against styling that exists nowhere else. */
.board { padding: var(--spacing-l); display: grid; gap: var(--spacing-l); }
.board__grid { display: grid; grid-template-columns: var(--grid-4); gap: var(--spacing-m); }
.board-item { display: grid; gap: var(--spacing-s); padding: var(--spacing-s); border: var(--border-width-hairline) solid var(--theme-border, currentColor); }
.board-item__name { font-size: var(--font-size-1); font-weight: var(--font-weight-700); }
.board-state { display: grid; gap: var(--spacing-3xs); }
.board-state__label { font-size: var(--font-size--2); font-weight: var(--font-weight-700); opacity: 0.7; text-transform: uppercase; letter-spacing: 0.05em; }
.board-item__states { margin: 0; font-size: var(--font-size--2); opacity: 0.6; }
/* A row that cannot be rendered from a prop is still a row somebody has to go
   and check, so it is visible as owed rather than quietly absent. */
.board-state[data-interaction-only], .board-state[data-unbindable] { padding: var(--spacing-2xs); border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-control); }
.board-item__teleports { margin: 0; padding: var(--spacing-2xs); border-left: var(--border-width-2) solid var(--theme-primary); font-size: var(--font-size--1); line-height: var(--font-line-height-4); opacity: 0.8; }
.board-state__note { margin: 0; font-size: var(--font-size--1); line-height: var(--font-line-height-4); opacity: 0.7; }
.board-state[data-unbindable] { border-style: solid; border-color: var(--theme-danger); }
@media (max-width: 60rem) { .board__grid { grid-template-columns: var(--grid-1); } }
</style>
`
  // Reported per component, so a board claiming to show "every component in
  // its real states" can be held to the count.
  const coverage = ready.map((id, index) => {
    const states = stateRows((records ?? []).find((entry) => entry.id === id), sources[id] ?? "")
    return { component: id, export: names[index], states: states.length, rendered: states.filter((state) => state.bindable && state.expressible && !state.interactionOnly).length, notExpressible: states.filter((state) => state.bindable && !state.expressible && !state.interactionOnly).map((state) => state.id), needsInteraction: states.filter((state) => state.interactionOnly).map((state) => state.id), unreachable: states.filter((state) => !state.bindable && !state.interactionOnly).map((state) => state.id) }
  })
  return { path: BOARD_PATH, components: ready, exports: names, coverage, states: [...new Set(coverage.flatMap((entry) => stateRows((records ?? []).find((record) => record.id === entry.component)).map((state) => state.id)))], vue }
}

export const writeComponentBoard = async (projectRoot, plan) => {
  const path = boardPath(projectRoot)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, plan.vue, "utf8")
  return path
}

export const removeComponentBoard = async (projectRoot) => {
  const path = boardPath(projectRoot)
  if (!await exists(path)) return null
  await rm(path)
  return path
}

// endregion COMPONENT BOARD
