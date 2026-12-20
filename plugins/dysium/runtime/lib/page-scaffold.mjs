import { mkdir, writeFile } from "node:fs/promises"
import { dirname, relative } from "node:path"
import { exists } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region PAGE SCAFFOLDING
// =============================================================================

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const executableTypeAliases = {
  "action-band": "final-cta",
  "hero-split": "thesis-hero",
  "proof-band": "immediate-proof",
  "site-footer": "footer",
}
const typeExecutableAliases = Object.fromEntries(Object.entries(executableTypeAliases).map(([executable, type]) => [type, executable]))

const toPascalCase = (value) => value.split("-").filter(Boolean).map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join("")

const defaultRoutePath = (id) => id === "home" ? "/" : `/${id}`

const pageSourcePath = (projectRoot, config, id, target = null) => resolveInside(projectRoot, target ?? `${config.paths.source}/pages/${toPascalCase(id)}.vue`)

const systemImportSpecifier = (projectRoot, config, targetPath) => {
  const systemIndex = resolveInside(projectRoot, `${config.paths.system}/blocks.generated.js`)
  const specifier = relative(dirname(targetPath), systemIndex).split("\\").join("/")
  return specifier.startsWith(".") ? specifier : `./${specifier}`
}

// A title, a description and a canonical path were the whole of it, which is
// the floor rather than the practice. What a crawler and a share card actually
// read is wider, and the parts that were missing are the ones that decide how
// a route appears when someone finds it: Open Graph for the card, structured
// data for the attribution, and a stated heading contract so the outline is
// the argument.
//
// Every value is derived from the blueprint. A field the blueprint cannot
// answer is named as owed rather than invented, because a generated
// description that describes nothing is worse than an absent one — it passes
// the check and tells the reader nothing.
const OWED = (field) => `TODO: ${field} — the blueprint does not carry this, and a generated value here would read as filler`

const seoTitle = (blueprint) => {
  const purpose = `${blueprint.purpose ?? ""}`.trim()
  if (!purpose) return OWED("title")
  // A title is read in a tab and a result list, both of which truncate. The
  // first sixty characters have to carry it, so a purpose written as a
  // sentence is cut at its first clause rather than mid-word.
  if (purpose.length <= 60) return purpose
  const clause = purpose.slice(0, 60)
  const cut = Math.max(clause.lastIndexOf(", "), clause.lastIndexOf(" — "), clause.lastIndexOf(": "))
  return (cut > 24 ? clause.slice(0, cut) : clause.slice(0, clause.lastIndexOf(" "))).trim()
}

const seoDescription = (blueprint) => {
  const audience = `${blueprint.audience ?? ""}`.trim()
  const action = `${blueprint.primaryAction ?? ""}`.trim()
  if (!audience || !action) return OWED("description")
  // Audience then action, because that is the order a reader scanning results
  // needs them: who this is for, then what they can do.
  return `${audience[0].toUpperCase()}${audience.slice(1)} — ${action}.`
}

// What a crawler and a share card read, the same for a page made from the plan
// and one scaffolded from a blueprint. A page's own image is a decision, so it
// is left out when nobody made it; a logo would make every card identical.
export const seoRecord = ({ title, description, routePath, image = null, type = "WebPage", site = null }) => ({
  title, description, canonicalPath: routePath, visibility: "public",
  openGraph: { title, description, type: "website", url: routePath, ...(site ? { siteName: site } : {}), ...(image ? { image: image.src, imageAlt: image.alt } : {}) },
  structuredData: { "@context": "https://schema.org", "@type": type, name: title, description, url: routePath, ...(site ? { isPartOf: { "@type": "WebSite", name: site } } : {}) },
})

const renderSeoMetadata = (blueprint, routePath) => {
  const seo = seoRecord({ title: seoTitle(blueprint), description: seoDescription(blueprint), routePath })
  return {
    ...seo, openGraph: { ...seo.openGraph, image: OWED("openGraph.image"), imageAlt: OWED("openGraph.imageAlt") },

    // The outline contract. Exactly one h1, levels descending without a skip,
    // and the primary action first in source order within its block — a
    // crawler reads source order, so a price placed after three paragraphs of
    // context is read as less important than the context.
    headingContract: {
      h1: seo.title,
      oneH1: true,
      noSkippedLevels: true,
      primaryActionFirstInSource: `${blueprint.primaryAction ?? ""}`.trim() || OWED("primaryAction"),
    },

    validation: [
      "title",
      "description",
      "canonicalPath",
      "visiblePurpose",
      "openGraphTitle",
      "openGraphDescription",
      "structuredDataType",
      "oneH1",
      "noSkippedHeadingLevels",
      "primaryActionFirstInSource",
    ],
  }
}

const renderPageSource = ({ blueprint, executableBlocks, routePath, importSpecifier }) => {
  const missingExports = executableBlocks.filter((block) => !block.public).map((block) => block.id)
  if (missingExports.length) throw new Error(`Page scaffold requires public block exports: ${missingExports.join(", ")}`)
  const imports = executableBlocks.map((block) => block.public).join(", ")
  const blockComponents = blueprint.blocks.map((block, index) => {
    const executable = executableBlocks[index]
    const component = executable?.public ?? "MissingSystemBlock"
    return `    <${component}
      data-page-block-order="${block.order}"
      data-block="${block.type}"
    />`
  }).join("\n")
  return `<script setup>
import { ${imports} } from ${JSON.stringify(importSpecifier)}

const seo = ${JSON.stringify(renderSeoMetadata(blueprint, routePath), null, 2)}
</script>

<template>
  <main class="desyium-page-scaffold" :aria-label="seo.title" data-page="${blueprint.id}" data-route="${routePath}">
${blockComponents}
  </main>
</template>

<style scoped>
.desyium-page-scaffold {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--spacing-l-xl);
}
</style>
`
}

export const buildPageScaffoldPlan = ({ projectRoot, config, blueprint, blockRecords, target = null, route = null }) => {
  if (!idPattern.test(blueprint?.id ?? "")) throw new Error("Page scaffold requires a valid page blueprint id.")
  const routePath = route ?? defaultRoutePath(blueprint.id)
  if (!routePath.startsWith("/")) throw new Error("Page scaffold route must start with /.")
  const executableBlocks = blockRecords.filter(Boolean)
  if (executableBlocks.length !== blueprint.blocks.length) throw new Error("Page scaffold requires one executable block record for each ordered block.")
  const sourcePath = pageSourcePath(projectRoot, config, blueprint.id, target)
  const importSpecifier = systemImportSpecifier(projectRoot, config, sourcePath)
  const scaffoldBlueprint = {
    ...blueprint,
    route: { path: routePath, source: relative(projectRoot, sourcePath).split("\\").join("/") },
    seoMetadata: renderSeoMetadata(blueprint, routePath),
  }
  return {
    pageId: blueprint.id,
    routePath,
    sourcePath,
    sourceRelativePath: relative(projectRoot, sourcePath).split("\\").join("/"),
    blueprint: scaffoldBlueprint,
    executableBlocks: executableBlocks.map((block) => ({ id: block.id, public: block.public })),
    vue: renderPageSource({ blueprint: scaffoldBlueprint, executableBlocks, routePath, importSpecifier }),
  }
}

export const resolvePageScaffoldBlockPlan = ({ requestedIds, blockTypes, executableBlocks }) => {
  const typeIds = new Set(blockTypes.map((block) => block.id))
  const executableById = new Map(executableBlocks.map((block) => [block.id, block]))
  const pairs = requestedIds.map((id) => {
    const executable = executableById.get(id)
    const typeId = typeIds.has(id) ? id : executableTypeAliases[id] ?? id
    const executableId = executable ? id : typeExecutableAliases[typeId] ?? typeId
    return { typeId, executable: executable ?? executableById.get(executableId) ?? null }
  })
  return { blockIds: pairs.map((pair) => pair.typeId), executableRecords: pairs.map((pair) => pair.executable).filter(Boolean) }
}

export const writePageScaffold = async (plan, { force = false } = {}) => {
  if (await exists(plan.sourcePath) && !force) throw new Error(`Refusing to overwrite existing page source: ${plan.sourceRelativePath}`)
  await mkdir(dirname(plan.sourcePath), { recursive: true })
  await writeFile(plan.sourcePath, plan.vue, "utf8")
  return plan.sourcePath
}

// endregion PAGE SCAFFOLDING
