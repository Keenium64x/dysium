// An app page built from its plan: the system side of desyium page make and
// page brief, beside lib/site-build.mjs for the website side.
//
// The page's layout comes from the application templates (catalogue/layouts.json,
// chosen by what the page shows first). Those templates and the code that picks
// one existed and only tests called them; measured 2026-12-20, they fit 19 of
// A live project's 20 planned pages. Each functional unit on the page gets a view
// started with the catalogue components its representation was chosen for and
// the rules it is held to. A person finishes the units; the page and its layout
// are made again whenever the plan changes.

import { existsSync, readFileSync } from "node:fs"
import { resolveInside } from "./paths.mjs"
import { governing, readPrinciples } from "./principles.mjs"
import { buildLayoutScaffold, buildPageLayoutScaffold } from "./layout-scaffold.mjs"
import { pageLayout, pageNodes } from "./page-responsibility.mjs"

const CATALOGUE = new URL("../catalogue/", import.meta.url)
const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, CATALOGUE), "utf8"))
const list = (value) => Array.isArray(value) ? value : []
const slug = (value) => `${value ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const pascal = (value) => slug(value).split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join("")
const value = (node, part) => node?.contract?.[part]?.applicability === "required" ? node.contract[part].value : null
export const UNBUILT = "data-to-build"

const nodeOf = (map, id) => pageNodes(map).find((node) => node.id === id || node.id === `page.${id}` || node.id === `page-${id}`) ?? null
export const isAppPage = (map, id) => Boolean(map && nodeOf(map, id))
export const appPageIds = (map) => pageNodes(map).filter((node) => list(value(node, "pageNavigation")?.orderedBlocks).length).map((node) => node.id)

function unitsOf(map, node) {
  const byId = new Map(map.nodes.map((row) => [row.id, row])), plans = new Map(list(map.system?.units).map((row) => [row.id, row]))
  const shapes = new Map(read("representations").representations.map((row) => [row.id, row])), components = new Map(read("components").components.map((row) => [row.id, row]))
  return list(value(node, "pageNavigation")?.orderedBlocks).map((block) => {
    const owner = byId.get(block.ownerId) ?? node, chosen = list(value(owner, "components")).find((row) => list(row.dataFlow).includes(`block:${block.id}`)) ?? list(value(node, "components")).find((row) => list(row.dataFlow).includes(`block:${block.id}`)) ?? null
    const shape = shapes.get(chosen?.representation) ?? null, plan = plans.get(`${block.ownerId}`.replace(/^unit\./, "")) ?? null
    const ready = list(shape?.components).map((id) => components.get(id)).filter((row) => row && row.status !== "planned")
    return { id: slug(block.id.replace(/^block\./, "")), area: block.id.replace(/[^a-z0-9-]/gi, "-").toLowerCase(), owner: owner.id, name: plan?.name ?? owner.title ?? block.id, purpose: block.purpose, priority: block.priority ?? null, flow: plan?.flow ?? null, facts: list(plan?.facts), ui: plan?.ui?.layout ?? null, people: list(plan?.people),
      shownAs: shape?.id ?? null, shows: chosen?.shows ?? null, beat: list(chosen?.rejectedAlternatives).map((row) => typeof row === "string" ? { id: row } : row), components: ready.map((row) => ({ id: row.id, use: list(row.exports).map((entry) => entry.public) })),
      collection: shape?.cardinality === "collection", figures: shape?.cardinality === "summary", generators: list(plan?.ui?.generators), works: list(plan?.calculations).filter((row) => row.method).map((row) => ({ id: row.id, need: row.need, method: row.method, use: `${pascal(row.id)}Calculation` })) }
  })
}
const factsOf = (unit) => [...(unit.collection ? ["collection"] : []), ...(unit.figures ? ["figures"] : [])]

function layoutOf(map, node) {
  try { const made = buildPageLayoutScaffold(map, node.id); return { vue: made.vue, template: made.template, why: made.templateWhy, beat: made.rejectedTemplates } }
  catch (error) { return { vue: buildLayoutScaffold(pageLayout(map, node.id)).vue, template: null, why: `The units in their planned order. ${error.message}`, beat: [] } }
}

export function appPageBrief(map, pageId, { brand = null, principles = readPrinciples(), only = null } = {}) {
  const node = nodeOf(map, pageId)
  if (!node) throw new Error(`The plan has no page "${pageId}". It has: ${appPageIds(map).join(", ")}.`)
  const nav = value(node, "pageNavigation"), plan = list(map.system?.pages).find((row) => `page.${row.id}` === node.id), layout = layoutOf(map, node), units = unitsOf(map, node)
  return { page: { id: node.id, name: node.title ?? node.id, path: nav.location, purpose: nav.purpose ?? node.purpose, scope: plan?.scope ?? null, homeOf: list(plan?.home), exits: list(nav.exits), contentPriority: value(node, "layout")?.contentPriority ?? null },
    brand, layout: { template: layout.template, why: layout.why, beat: layout.beat }, rules: { page: governing("page", principles, { when: ["system"] }), everyUnit: governing("unit", principles) },
    units: units.filter((unit) => !only || unit.id === only || unit.owner === only).map((unit) => { const own = governing("unit", principles, { when: factsOf(unit), only: true }); return { ...unit, file: `src/units/${pascal(unit.id)}.vue`, ...(own.follow.length ? { rules: own } : {}) } }),
    commands: ["A record's form: desyium form make <doctype> --plan", "Anything with several causes: desyium trace make <id> --doctype \"<Name>\"", "What a unit works out: desyium calculation make --plan --unit <unit>", "A component: desyium add component <id>, imported from @/desyium"],
    change: "Change the plan, then run desyium page make again. The page and its layout are never edited by hand; the units in src/units are yours." }
}

// What the unit works out is shown by the part desyium calculation make wrote;
// until that has run the file says so, and the page still builds.
const unitStart = (unit, rules, made = []) => `<script setup>
// ${unit.name}: ${unit.purpose.replace(/\s+/g, " ")}
${unit.flow ? `// How it is used: ${unit.flow.replace(/\s+/g, " ")}\n` : ""}${unit.shownAs ? `// Shown as ${unit.shownAs}${unit.beat.length ? `, chosen over ${unit.beat.map((row) => row.id).join(", ")}` : ""}.\n` : "// How it is shown is not chosen in the plan yet.\n"}${unit.facts.length ? `// What is known of its use:\n${unit.facts.map((row) => `//   ${row.replace(/\s+/g, " ")}`).join("\n")}\n` : ""}// Held to:
${rules.follow.map((row) => `//   ${row.rule}`).join("\n")}
${rules.refuse.map((row) => `//   Refuse: ${row.rule}`).join("\n")}
// Its catalogue components${unit.components.length ? `: import { ${unit.components.flatMap((row) => row.use.slice(0, 1)).join(", ")} } from "@/desyium"` : " are found with desyium list components <job>"}
${unit.works.map((row) => made.includes(row.use) ? `import ${row.use} from "@/calculations/${row.use}.vue"` : `// Works out: ${row.need.replace(/\s+/g, " ")} (${row.method}). Run desyium calculation make --plan --unit ${unit.owner.replace(/^unit\./, "")}, then show <${row.use} /> from "@/calculations/${row.use}.vue"`).map((line) => `${line}\n`).join("")}// Remove ${UNBUILT} once it works. Until then the page check lists it.
</script>

<template>
  <section class="unit" ${UNBUILT} aria-label="${unit.name.replace(/"/g, "'")}">
    <h2>${unit.name.replace(/[<>{}]/g, "")}</h2>
    <p>${unit.purpose.replace(/[<>{}]/g, "")}</p>
${unit.works.filter((row) => made.includes(row.use)).map((row) => `    <${row.use} />\n`).join("")}  </section>
</template>

<style scoped>
.unit { display: grid; gap: var(--spacing-2xs); align-content: start; min-width: 0; padding: var(--spacing-m); border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-card); }
h2 { margin: 0; font-size: var(--font-size-1); }
p { margin: 0; color: var(--theme-text-muted); }
</style>
`

export function buildAppPage({ projectRoot, config, map, pageId, principles = readPrinciples(projectRoot) }) {
  const node = nodeOf(map, pageId)
  if (!node) throw new Error(`The plan has no page "${pageId}". It has: ${appPageIds(map).join(", ")}.`)
  const id = slug(node.id.replace(/^page[.-]/, "")), name = pascal(id), file = (path) => resolveInside(projectRoot, `${config.paths.source}/${path}`), layout = layoutOf(map, node), units = unitsOf(map, node), header = `<!-- @generated by desyium from the plan. Change the plan, then run: desyium page make ${id} -->\n`
  // The same unit placed twice on a page is one view.
  const views = [...new Map(units.map((unit) => [pascal(unit.id), unit])).entries()]
  const vue = `${header}<script setup>
import ${name}Layout from "./${name}Layout.vue"
${views.map(([view]) => `import ${view} from "@/units/${view}.vue"`).join("\n")}
</script>

<template>
  <${name}Layout data-page="${node.id}">
${units.map((unit) => `    <template #${unit.area}><${pascal(unit.id)} /></template>`).join("\n")}
  </${name}Layout>
</template>
`
  return { kind: "app", page: { id: node.id, name: node.title ?? node.id, path: value(node, "pageNavigation").location, blocks: units, joins: [] }, layout, rules: governing("page", principles, { when: ["system"] }), against: [], blocks: [], primitives: [], experiences: [], components: [...new Set(units.flatMap((unit) => unit.components.map((row) => row.id)))],
    drawn: views.map(([view, unit]) => ({ id: unit.id, path: file(`units/${view}.vue`), seen: unit.purpose, text: unitStart(unit, governing("unit", principles, { when: factsOf(unit) }), unit.works.map((row) => row.use).filter((use) => existsSync(file(`calculations/${use}.vue`)))) })),
    files: [[file(`pages/${id}/${name}Layout.vue`), header + layout.vue], [file(`pages/${id}/${name}Page.vue`), vue]] }
}

// The same record shape the website side gives (pageRecordFromPlan).
export function pageRecordFromMap(map, pageId, { revision = null } = {}) {
  const node = nodeOf(map, pageId), nav = value(node, "pageNavigation"), units = unitsOf(map, node)
  return { source: "system-plan", revision, id: slug(node.id.replace(/^page[.-]/, "")), purpose: nav.purpose ?? node.purpose, audience: [...new Set(units.flatMap((unit) => unit.people))].join(", "), primaryAction: units.find((unit) => unit.priority === "critical")?.name ?? units[0]?.name ?? null, route: { path: nav.location }, connections: [], gaps: units.filter((unit) => !unit.shownAs).map((unit) => ({ kind: "representation", id: unit.id })), errors: [],
    blocks: units.map((unit, index) => ({ order: index + 1, id: unit.id, type: unit.shownAs ?? "unit", builtAs: unit.shownAs, job: unit.purpose, componentJobs: unit.components.map((row) => row.id), primitiveRoles: [], primitives: [], motionContract: { mode: "still", experienceId: null }, handoffTo: units[index + 1]?.id ?? null })),
    selections: { components: [...new Set(units.flatMap((unit) => unit.components.map((row) => row.id)))].sort(), primitives: [], experiences: [] } }
}
