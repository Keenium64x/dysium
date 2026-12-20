// What the older system commands read once a project has a published plan.
//
// `system compile`, `build`, `intent plan` and `target emit` each inferred a
// whole system from one sentence: doctypes, pages, blocks and forms. On a
// project that had already planned all of that they wrote a second, invented
// system beside the real one (measured 2026-12-20 on a live project: "Horse Care
// Lead" and "Horse Care Submission" next to its 35 planned doctypes). Here the
// plan is the source, so those commands keep what only they did (the shell, the
// routes, search metadata, motion) and infer nothing the plan decides.

import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { appPageIds, pageRecordFromMap } from "./app-page-build.mjs"
import { backendFromPlan } from "./frappe.mjs"
import { GENERATED_LIST_BOUNDS } from "./list-bounds.mjs"
import { buildIntentContract } from "./intent.mjs"
import { loadPublishedProductMap } from "./page-responsibility.mjs"
import { publicWordsOf } from "./site-build.mjs"

const list = (value) => Array.isArray(value) ? value : []
const slug = (value) => `${value ?? ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
const titled = (value) => `${value ?? ""}`.split(/[-_\s]+/).filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(" ")
const pascal = (value) => slug(value).split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join("")
const same = (a, b) => slug(a) === slug(b)
const clean = (text) => `${text ?? ""}`.replace(/\s+/g, " ").trim()

// A plan counts once it says what the system is made of. A product map from
// before the builders has nodes and no system, and is left to the old route.
export const publishedSystem = (projectRoot) => {
  const published = loadPublishedProductMap(projectRoot), system = published?.map?.system
  return system && (list(system.units).length || list(system.doctypes).length || list(system.website?.pages).length) ? published : null
}

const nameOf = (published, projectRoot) => {
  const said = published.map.system.name ?? published.map.system.website?.name
  if (said) return said
  try { const id = JSON.parse(readFileSync(resolve(projectRoot, ".desyium/project-authority.json"), "utf8")).projectId; if (id) return titled(id) } catch {}
  return titled(published.map.projectId ?? published.map.id ?? "system")
}

// The intent contract, read off the plan. Everything that would have been
// guessed from a prompt is stated; what the plan does not hold stays empty.
export function contractFromPlan(published, { id, name, projectRoot = published.root, mode, priority } = {}) {
  const { map, revision } = published, { system } = map, web = list(system.website?.pages), kind = web.length && !list(system.units).length ? "website" : list(system.doctypes).length ? "operations" : "application"
  const people = new Map(list(system.people).map((row) => [row.id, row.name])), units = new Map(list(system.units).map((row) => [row.id, row.name]))
  const called = name ?? nameOf(published, projectRoot), backend = list(system.doctypes).length ? backendFromPlan(system, { id }) : null
  const useCases = list(system.units).map((unit) => ({ id: slug(unit.id), actor: list(unit.people).map((person) => people.get(person) ?? person).join(", ") || "Anyone", job: clean(unit.value ?? unit.name), controls: list(unit.entries).map((row) => units.get(row.from) ?? row.from), outputs: list(unit.exits).map((row) => units.get(row.to) ?? row.to), decisions: [], hiddenAdmin: false }))
  const surfaces = [...(web.length ? ["website"] : []), ...(list(system.units).length ? ["dashboard", "mobile"] : [])]
  return buildIntentContract({ id, name: called, mode, priority, planned: {
    source: { from: "the published plan", revision }, goal: clean(map.purpose?.statement ?? map.purpose?.text ?? (typeof map.purpose === "string" ? map.purpose : "")) || called,
    kind, surfaces, useCases, features: [...(web.length ? ["seo", "ssr"] : []), ...(surfaces.includes("mobile") ? ["mobile-shell", "pull-to-refresh"] : [])],
    docTypeContracts: backend?.domain.docTypes ?? [], invariants: backend?.domain.invariants ?? [],
    seo: web.map((page) => ({ path: page.path ?? `/${slug(page.name)}`, ...publicWordsOf(system.website, page.id, called) })),
  } })
}

// ---------------------------------------------------------------------------
// The app around the pages: where each is, and how a person moves between them
// ---------------------------------------------------------------------------

// The pages a person is planned to go to come first; a page nobody was sent to
// is still listed, after the rest. Nothing is dropped, so a phone's bar can hold
// the few most used and open the whole list for the others.
function navigationOf(system, pages) {
  const weight = (page) => list(system.people).filter((person) => list(person.goesTo).some((to) => same(to, page.label) || same(to, page.id))).length
  const groups = list(system.categories).filter((row) => list(row.units).length)
  const homeOf = new Map(list(system.pages).map((page) => [slug(page.id), list(page.units)]))
  const groupOf = (page) => groups.map((row) => [row.name, list(row.units).filter((unit) => list(homeOf.get(page.id)).includes(unit)).length]).sort((a, b) => b[1] - a[1]).find(([, hits]) => hits)?.[0] ?? null
  const rows = pages.map((page, order) => ({ ...page, order, weight: weight(page), group: groupOf(page) })).sort((a, b) => b.weight - a.weight || a.order - b.order)
  const first = rows.filter((row) => row.weight), rest = rows.filter((row) => !row.weight)
  const named = [...new Set(rest.map((row) => row.group).filter(Boolean))].map((name) => [name, rest.filter((row) => row.group === name)]).filter(([, held]) => held.length > 1)
  const left = rest.filter((row) => !named.some(([, held]) => held.includes(row)))
  const item = ({ id, label, path }) => ({ id, label, path }), bound = GENERATED_LIST_BOUNDS.navigation
  // A group longer than the standard allows is shown in parts, not cut.
  const parts = (label, held) => held.length <= bound ? [{ label, items: held.map(item) }] : Array.from({ length: Math.ceil(held.length / bound) }, (_, at) => ({ label: at ? null : label, items: held.slice(at * bound, (at + 1) * bound).map(item) }))
  return { groups: [...(first.length ? parts(null, first) : []), ...named.flatMap(([name, held]) => parts(name, held)), ...(left.length ? parts(first.length || named.length ? "More" : null, left) : [])], phone: rows.slice(0, rows.length > 5 ? 4 : 5).map(item), all: rows.length }
}

export function plannedApp(projectRoot, published, { id, name, source = "src" } = {}) {
  const { map, revision } = published, { system } = map, called = name ?? nameOf(published, projectRoot), web = list(system.website?.pages)
  const made = (path) => existsSync(resolve(projectRoot, source, path))
  const pages = [
    ...web.map((page) => ({ id: slug(page.id), label: page.name, path: page.path ?? `/${slug(page.name)}`, visibility: "public", shell: null })),
    ...(list(system.pages).length ? appPageIds(map) : []).map((pageId) => { const record = pageRecordFromMap(map, pageId), plan = list(system.pages).find((row) => `page.${row.id}` === pageId); return { id: record.id, label: plan?.name ?? map.nodes.find((node) => node.id === pageId)?.title ?? titled(record.id), path: record.route?.path ?? `/${record.id}`, visibility: "authenticated", shell: "app-shell", purpose: record.purpose } }),
  ].map((page) => ({ ...page, component: `pages/${page.id}/${pascal(page.id)}Page.vue` })).map((page) => ({ ...page, made: made(page.component) }))
  const held = new Map(), clashes = []
  for (const page of pages) { if (held.has(page.path)) clashes.push(`${page.id} and ${held.get(page.path)} are both at ${page.path}`); else held.set(page.path, page.id) }
  if (clashes.length) throw new Error(`Two planned pages share one address, so one of them could never be opened: ${clashes.join("; ")}. Give each its own in the plan.`)
  const inApp = pages.filter((page) => page.shell), navigation = navigationOf(system, inApp.filter((page) => page.made))
  return { schemaVersion: 1, source: "plan", revision, id, name: called, home: web.length ? "/" : inApp[0]?.path ?? "/",
    responsibility: "Where each planned page is, and how a person moves between them.", backend: "the published plan", routes: pages.map(({ id: page, ...row }) => ({ id: page, page, surface: row.shell ? "dashboard" : "website", ...row })),
    shells: inApp.length ? [{ id: "app-shell", surface: "dashboard", navigation }] : [{ id: "site", surface: "website", navigation: { groups: [], phone: [], all: 0 } }], owed: pages.filter((page) => !page.made).map((page) => page.id),
    seo: { required: web.length > 0, routes: web.map((page) => ({ path: page.path ?? `/${slug(page.name)}`, ...publicWordsOf(system.website, page.id, called) })), metadata: { titleSource: "the page's own words", descriptionSource: "the page's own words", canonicalSource: "route path" }, validationPrompts: ["Every public page has its own title and description."], outputPlan: { ssr: web.length ? "required for public website routes" : "not-requested" } },
    mobile: { required: inApp.length > 0, pullToRefresh: "standardized-shell-behavior" } }
}

// ---------------------------------------------------------------------------
// The files
// ---------------------------------------------------------------------------
const MADE = "// @generated by desyium from the plan - run `desyium app emit`; do not edit.\n"
const MADE_VUE = "<!-- @generated by desyium from the plan - run `desyium app emit`; do not edit. -->\n"

const routesSource = (app) => {
  const made = app.routes.filter((route) => route.made), row = (route, pad) => `${pad}{ path: ${JSON.stringify(route.path)}, name: ${JSON.stringify(route.id)}, component: () => import(${JSON.stringify(`@/${route.component}`)}), meta: ${JSON.stringify({ title: route.label, requiresAuth: route.visibility !== "public" })} },`
  const site = made.filter((route) => !route.shell), inApp = made.filter((route) => route.shell)
  const home = JSON.stringify(app.home !== "/" ? app.home : (inApp[0] ?? site[0])?.path ?? "/"), atHome = made.some((route) => route.path === "/")
  return `${MADE}${app.owed.length ? `// Planned and not made yet, so not routed: ${app.owed.join(", ")}. Run desyium page make, then desyium app emit.\n` : ""}
export const routes = [
${[...site.map((route) => row(route, "  ")), ...(inApp.length ? [`  {\n    path: "/",\n    component: () => import("./AppShell.vue"),\n    children: [\n${[...(atHome ? [] : [`      { path: "", redirect: ${home} },`]), ...inApp.map((route) => row(route, "      "))].join("\n")}\n    ],\n  },`] : atHome ? [] : [`  { path: "/", redirect: ${home} },`])].join("\n")}
]
`
}

// Apart from the routes, so a site can be written to plain pages at build time,
// where there is no browser history to open.
const routerSource = (app) => `${MADE}import { createRouter, createWebHistory } from "vue-router"
import { routes } from "./routes.js"

export { routes }
export const router = createRouter({
  history: createWebHistory(import.meta.env?.BASE_URL),
  // An address nobody planned opens the first page rather than an empty one.
  routes: [...routes, { path: "/:pathMatch(.*)*", redirect: "/" }],
  // A page is opened at its top; going back returns to where the person was.
  scrollBehavior: (to, from, saved) => saved ?? (to.hash ? { el: to.hash } : { top: 0 }),
})
${app.seo.required ? "" : `
router.afterEach((to) => { if (to.meta.title) document.title = \`\${to.meta.title} | ${app.name.replace(/[`$\\]/g, "")}\` })
`}`

const shellSource = (app) => `${MADE_VUE}<script setup>
// One shell for every screen: grouped navigation beside the page on a desktop,
// the pages used most along the bottom on a phone, and the rest one tap away.
import { inject } from "vue"
import { RouterLink, RouterView } from "vue-router"
import { SystemSidebar, SystemSidebarContent, SystemSidebarFooter, SystemSidebarGroup, SystemSidebarGroupContent, SystemSidebarGroupLabel, SystemSidebarHeader, SystemSidebarInset, SystemSidebarMenu, SystemSidebarMenuButton, SystemSidebarMenuItem, SystemSidebarProvider, SystemSidebarTrigger, SystemButton } from "@/desyium/components.generated.js"

const groups = ${JSON.stringify(app.shells[0].navigation.groups, null, 2)}
const phone = ${JSON.stringify(app.shells[0].navigation.phone, null, 2)}
// app.provide("appUser", { name, signOut }) puts who is signed in, and the way out, in the sidebar.
const user = inject("appUser", null)
</script>

<template>
  <SystemSidebarProvider class="app-shell">
    <SystemSidebar>
      <SystemSidebarHeader><RouterLink class="app-shell__name" to="${app.home}">${app.name.replace(/[<>{}]/g, "")}</RouterLink></SystemSidebarHeader>
      <SystemSidebarContent>
        <SystemSidebarGroup v-for="(group, at) in groups" :key="at">
          <SystemSidebarGroupLabel v-if="group.label">{{ group.label }}</SystemSidebarGroupLabel>
          <SystemSidebarGroupContent>
            <SystemSidebarMenu>
              <SystemSidebarMenuItem v-for="item in group.items" data-desyium-max="${GENERATED_LIST_BOUNDS.navigation}" :key="item.id">
                <RouterLink v-slot="{ href, navigate, isActive }" :to="item.path" custom>
                  <SystemSidebarMenuButton as-child :is-active="isActive"><a :href="href" :aria-current="isActive ? 'page' : undefined" @click="navigate">{{ item.label }}</a></SystemSidebarMenuButton>
                </RouterLink>
              </SystemSidebarMenuItem>
            </SystemSidebarMenu>
          </SystemSidebarGroupContent>
        </SystemSidebarGroup>
      </SystemSidebarContent>
      <SystemSidebarFooter v-if="user"><span>{{ user.name }}</span><SystemButton variant="ghost" @click="user.signOut?.()">Log out</SystemButton></SystemSidebarFooter>
    </SystemSidebar>
    <SystemSidebarInset>
      <div class="app-shell__page" data-pull-to-refresh="standard"><RouterView /></div>
      <nav class="app-shell__phone" aria-label="Most used">
        <RouterLink v-for="item in phone" data-desyium-max="5" :key="item.id" :to="item.path">{{ item.label }}</RouterLink>
${app.shells[0].navigation.all > app.shells[0].navigation.phone.length ? `        <span class="app-shell__all"><SystemSidebarTrigger aria-label="All pages" />All</span>\n` : ""}      </nav>
    </SystemSidebarInset>
  </SystemSidebarProvider>
</template>

<style scoped>
.app-shell__name { display: block; padding: var(--spacing-xs) var(--spacing-s); font-weight: 600; color: inherit; text-decoration: none; }
.app-shell__page { min-width: 0; padding: var(--spacing-m); }
.app-shell__phone { display: none; }
@media (max-width: 767px) {
  .app-shell__page { padding-bottom: calc(5rem + env(safe-area-inset-bottom)); }
  .app-shell__phone { position: fixed; inset: auto 0 0; z-index: 20; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); padding-bottom: env(safe-area-inset-bottom); border-top: var(--border-width-1) solid var(--theme-border); background: var(--theme-surface-raised); }
  .app-shell__phone > * { display: grid; place-items: center; min-height: 3.5rem; padding: 0 var(--spacing-2xs); overflow: hidden; color: var(--theme-text-muted); font-size: .8125rem; text-align: center; text-decoration: none; }
  .app-shell__phone > .router-link-active { color: var(--theme-primary); font-weight: 600; }
}
</style>
`

const seoSource = (app) => `${MADE}export const seoRoutes = ${JSON.stringify(app.seo.routes, null, 2)}\n\nexport const resolveSeo = (path) => seoRoutes.find((route) => route.path === path) ?? null\n`

export const plannedAppFiles = (app) => [["routes.js", routesSource(app)], ["router.js", routerSource(app)], ...(app.seo.required ? [["seo.js", seoSource(app)]] : []), ...(app.routes.some((route) => route.shell) ? [["AppShell.vue", shellSource(app)]] : [])]
