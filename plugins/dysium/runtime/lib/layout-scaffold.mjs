import { readFileSync } from "node:fs"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { exists } from "./io.mjs"
import { LAYOUT_BREAKPOINTS, LAYOUT_COLUMNS, desktopGridTemplate } from "./layout-css.mjs"
import { pageLayout, pageNodes, pageResponsibility } from "./page-responsibility.mjs"

// =============================================================================
// region LAYOUT SCAFFOLDING
// =============================================================================

const areaClass = (id) => `layout-area-${id}`
// The layout decision is owned by lib/layout-css.mjs; every target reads it there.
const DEFAULT_DESKTOP_COLUMNS = LAYOUT_COLUMNS.desktop
const INTERMEDIATE_COLUMNS = LAYOUT_COLUMNS.intermediate

/* Breakpoints are emitted as literals, not as var(). A media query feature
 * value is resolved by the CSS parser before any custom property exists, so
 * `@media (max-width: var(--x))` is invalid and the whole at-rule is dropped:
 * the scaffold silently kept its 12-column desktop grid at every width. These
 * two values pair with the column counts above, so they belong beside them. */
const INTERMEDIATE_BREAKPOINT = LAYOUT_BREAKPOINTS.intermediate
const COMPACT_BREAKPOINT = LAYOUT_BREAKPOINTS.compact

const renderLayoutAreas = (layout) => (layout.areas ?? []).map((area) => `    <section class="${areaClass(area.id)}" data-layout-area="${area.id}"${area.primitive ? ` data-layout-primitive="${area.primitive}"` : ""}>
      <slot name="${area.id}">
        <div class="layout-area-placeholder">${area.job}</div>
      </slot>
    </section>`).join("\n")

const renderGridAreas = (layout) => (layout.areas ?? []).map((area) => `  .${areaClass(area.id)} { grid-area: ${area.id}; }`).join("\n")

// A template-composed page carries its desktop rows; anything else shares one row.
const renderDesktopGridTemplate = (layout) => layout.composition?.desktopRows
  ? layout.composition.desktopRows.map((row) => `"${row.join(" ")}"`).join(" ")
  : desktopGridTemplate(layout.composition?.defaultAreas ?? (layout.areas ?? []).map((area) => area.id), DEFAULT_DESKTOP_COLUMNS)

export const buildLayoutScaffold = (layout) => {
  const rootClass = `desyium-layout-${layout.id}`
  const vue = `<template>
  <div class="${rootClass}" data-layout="${layout.id}">
${renderLayoutAreas(layout)}
  </div>
</template>

<style scoped>
.${rootClass} {
  display: ${layout.composition?.strategy === "flex" || layout.composition?.strategy === "stack" ? "flex" : "grid"};${layout.composition?.strategy === "stack" ? "\n  flex-direction: column;" : ""}
  gap: var(${layout.tokens?.gap ?? "--grid-gutter"});
  min-width: 0;
}

${layout.composition?.strategy === "stack" ? `.${rootClass} {
  max-inline-size: var(${layout.tokens?.measure ?? "--grid-max-width"});
  margin-inline: auto;
}

` : ""}${layout.composition?.strategy === "grid" ? `.${rootClass} {
  grid-template-columns: repeat(${DEFAULT_DESKTOP_COLUMNS}, minmax(0, 1fr));
  grid-template-areas: ${renderDesktopGridTemplate(layout)};
}

${renderGridAreas(layout)}

@media (max-width: ${INTERMEDIATE_BREAKPOINT}) {
  .${rootClass} {
    grid-template-columns: repeat(${INTERMEDIATE_COLUMNS}, minmax(0, 1fr));
    grid-template-areas: none;
  }

  /* The named areas are gone here, so each one is let go of its name too;
     kept, every area lands on the same cell. */
  .${rootClass} > * {
    grid-area: auto;
    grid-column: 1 / -1;
  }
}

@media (max-width: ${COMPACT_BREAKPOINT}) {
  .${rootClass} {
    grid-template-columns: minmax(0, 1fr);
  }
}` : layout.composition?.strategy === "stack" ? "" : `.${rootClass} {
  flex-wrap: wrap;
}`}

.layout-area-placeholder {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
`
  return {
    layoutId: layout.id,
    template: layout.template ?? null,
    templateWhy: layout.templateWhy ?? null,
    strategy: layout.composition?.strategy ?? null,
    areas: (layout.areas ?? []).map((area) => area.id),
    vue,
  }
}

export const writeLayoutScaffold = async (target, scaffold, { force = false } = {}) => {
  const destination = resolve(target)
  if (!force && await exists(destination)) throw new Error(`Refusing to overwrite existing layout scaffold: ${destination}. Pass --force to replace it.`)
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, scaffold.vue, "utf8")
  return destination
}

// endregion LAYOUT SCAFFOLDING

// =============================================================================
// region APPLICATION TEMPLATES
// =============================================================================

// A page's grid comes from one application template in catalogue/layouts.json,
// chosen by the template's fits predicate over the page's role and its blocks'
// selections; each area's inner primitive comes from its representation's
// layout. Zero or several fits is a template owed, never a silent pick.

const catalogueRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../catalogue")
const readCatalogue = (name) => JSON.parse(readFileSync(resolve(catalogueRoot, name), "utf8"))
export const applicationTemplates = (layouts = readCatalogue("layouts.json").layouts) => layouts.filter((layout) => layout.fits)

const contractValue = (node, name) => node?.contract?.[name]?.applicability === "required" ? node.contract[name].value : null
const SCOPE_OF = { record: "one-subject", collection: "collection", summary: "summary" }
const boundOf = (max) => max === 1 ? "one" : Number.isInteger(max) && max <= 12 ? "bounded" : "growable"

// A block's selection: the page's with dataFlow block:<id>, then the owner
// node's with that flow, then the owner node's only selection (design 9f01fc2f).
const blockSelection = (byId, page, block) => {
  const flows = (node) => (contractValue(node, "components") ?? []).find((row) => (row.dataFlow ?? []).includes(`block:${block.id}`))
  const owner = byId.get(block.ownerId)
  const only = contractValue(owner, "components") ?? []
  return flows(page) ?? flows(owner) ?? (owner && owner.id !== page.id && only.length === 1 ? only[0] : null)
}

// The facts a fits predicate reads, for one page node of the map.
export function pageTemplateFacts(map, nodeId, { representations = readCatalogue("representations.json").representations, formLayouts = readCatalogue("form-layouts.json").layouts } = {}) {
  const nodes = map?.nodes ?? []
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const page = pageNodes(map).find((node) => node.id === nodeId)
  if (!page) throw new Error(`No page node ${nodeId} in the product map.`)
  const role = pageResponsibility(map).pages.find((row) => row.id === nodeId)?.role ?? "source"
  const maxOf = new Map(nodes.flatMap((node) => (contractValue(node, "data") ?? []).map((record) => [record.object, record.maxRecords])))
  const controls = contractValue(page, "controls") ?? []
  const blocks = (contractValue(page, "pageNavigation")?.orderedBlocks ?? []).map((block) => {
    const chosen = blockSelection(byId, page, block)
    const representation = representations.find((row) => row.id === chosen?.representation) ?? null
    const object = chosen?.shows?.object ?? null
    const form = formLayouts.find((row) => row.id === controls.find((control) => control.formLayout && (!object || control.enters === object))?.formLayout)
    return { id: block.id, representation: representation?.id ?? null, cardinality: representation?.cardinality ?? null, primitive: representation?.layout ?? null,
      scope: chosen?.shows?.scope ?? SCOPE_OF[representation?.cardinality] ?? null, entryMode: form?.entryMode ?? null, bound: boundOf(object ? maxOf.get(object) : undefined) }
  })
  return { role, first: blocks[0] ?? null, every: blocks }
}

const holds = (test, value) => test.in ? test.in.includes(value) : test.notIn ? !test.notIn.includes(value) : true
const failing = (fits, facts) => Object.entries(fits).filter(([path, test]) => {
  const [head, key] = path.split(".")
  if (head === "every") return !facts.every.every((block) => holds(test, block[key]))
  return !holds(test, key ? facts[head]?.[key] : facts[head])
}).map(([path, test]) => `${path} ${facts[path.split(".")[0]]?.[path.split(".")[1]] ?? (path.startsWith("every") ? "of some block" : facts[path] ?? "unset")} is not ${test.in ? `one of ${test.in.join(", ")}` : `outside ${test.notIn.join(", ")}`}`)
const fitsReason = (template, facts) => `${template.id}: role ${facts.role}, first block ${facts.first.representation} (${facts.first.cardinality}, ${facts.first.scope}${facts.first.entryMode ? `, ${facts.first.entryMode}` : ""}); ${template.useWhen}`

export function selectLayoutTemplate(facts, templates = applicationTemplates()) {
  if (!facts.first?.representation) throw new Error("template owed: the first block has no representation chosen in the product map (a components selection naming it with dataFlow block:<id>).")
  const scored = templates.map((template) => ({ template, misses: failing(template.fits, facts) }))
  const fit = scored.filter((row) => !row.misses.length)
  if (fit.length !== 1) throw new Error(`template owed: ${fit.length ? `${fit.map((row) => row.template.id).join(", ")} all fit` : "no template fits"}; candidates ${scored.map((row) => `${row.template.id} (${row.misses.join("; ") || "fits"})`).join(" | ")}`)
  return { template: fit[0].template, why: fitsReason(fit[0].template, facts), rejected: scored.filter((row) => row.misses.length).map((row) => ({ id: row.template.id, why: row.misses.join("; ") })) }
}

// Blocks fill the template's spans in order, then repeat its "then" pattern;
// a row left short is closed by widening its last area.
const desktopRows = (areaIds, { spans = [12], then = [12] } = {}, columns = LAYOUT_COLUMNS.desktop) => {
  const rows = []
  let row = []
  let used = 0
  areaIds.forEach((id, index) => {
    const span = Math.min(columns, index < spans.length ? spans[index] : then[(index - spans.length) % then.length])
    if (used + span > columns) { rows.push(row); row = []; used = 0 }
    row.push(...Array(span).fill(id))
    used += span
  })
  if (row.length) rows.push(row)
  return rows.map((cells) => cells.length < columns ? [...cells, ...Array(columns - cells.length).fill(cells.at(-1))] : cells)
}

// The page layout the generator makes from the map, composed by its template.
export function buildPageLayoutScaffold(map, nodeId, { layouts = readCatalogue("layouts.json").layouts, ...catalogues } = {}) {
  const generated = pageLayout(map, nodeId)
  const templates = applicationTemplates(layouts)
  const facts = pageTemplateFacts(map, nodeId, catalogues)
  const named = contractValue(pageNodes(map).find((node) => node.id === nodeId), "layout")?.template
  let choice
  if (named) {
    const template = templates.find((row) => row.id === named)
    if (!template) throw new Error(`${named} is not an application template in catalogue/layouts.json (${templates.map((row) => row.id).join(", ")}).`)
    choice = { template, why: `${named}: named by the page's layout contract.`, rejected: [] }
  } else choice = selectLayoutTemplate(facts, templates)
  const { template } = choice
  const areas = generated.areas.map((row, index) => ({ ...row, primitive: facts.every[index]?.primitive ?? null }))
  const ids = areas.map((row) => row.id)
  const layout = {
    ...generated, template: template.id, templateWhy: choice.why, rejectedTemplates: choice.rejected, areas,
    composition: { strategy: template.composition.strategy, columns: template.composition.columns, defaultAreas: ids,
      ...(template.composition.strategy === "grid" ? { desktopRows: desktopRows(ids, template.composition) } : {}) },
    tokens: { ...generated.tokens, ...template.tokens },
  }
  return { ...buildLayoutScaffold(layout), rejectedTemplates: choice.rejected }
}

// endregion APPLICATION TEMPLATES
