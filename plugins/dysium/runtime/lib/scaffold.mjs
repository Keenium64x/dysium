import { resolve } from "node:path"
import { exists, writeJson, writeOnce } from "./io.mjs"
import { recordPath, sourceRoot } from "./registry.mjs"

const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const title = (id) => id.split("-").map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join(" ")
const pascal = (id) => id.split("-").map((part) => `${part[0].toUpperCase()}${part.slice(1)}`).join("")

const assertId = (id) => {
  if (!idPattern.test(id ?? "")) throw new Error("ID must be lowercase kebab-case.")
}

export const scaffoldComponent = async (projectRoot, id, options) => {
  assertId(id)
  const scope = options.scope ?? "project"
  const path = recordPath(scope, projectRoot, "components", id)
  if (await exists(path)) throw new Error(`Component record already exists: ${id}`)
  const provider = options.provider ?? "project"
  const source = options.source ?? `@/components/${id}/${pascal(id)}.vue`
  if (scope === "user" && provider !== "project") throw new Error("User-scoped provider components must name their official source; only project-owned components carry reusable source templates.")
  const record = {
    id,
    name: title(id),
    job: options.job ?? "TODO: define the one interaction or content job this component owns.",
    category: options.category ?? "Project",
    provider,
    source,
    install: provider === "project" ? { type: "none" } : { type: "npm", packages: [provider] },
    states: ["default", "focus", "disabled"],
    exports: [{ source: options.export ?? "default", public: options.public ?? `System${pascal(id)}`, class: `system-${id}` }],
    ...(scope === "user" && provider === "project" ? {
      registrySource: `sources/components/${id}`,
      projectSource: `src/components/${id}`,
    } : {}),
  }
  await writeJson(path, record)
  let sourcePath = null
  if (provider === "project" && record.exports[0].source === "default") {
    const relativeSource = source.startsWith("@/") ? `src/${source.slice(2)}` : source
    sourcePath = scope === "user" ? resolve(sourceRoot(scope, projectRoot, "components", id), `${pascal(id)}.vue`) : resolve(projectRoot, relativeSource)
    await writeOnce(sourcePath, `<script setup>\n// ${record.job}\ndefineProps({})\n</script>\n\n<template>\n  <div class="system-${id}">\n    <slot />\n  </div>\n</template>\n`)
  }
  return { recordPath: path, sourcePath }
}

export const scaffoldPrimitive = async (projectRoot, id, options) => {
  assertId(id)
  const scope = options.scope ?? "project"
  const path = recordPath(scope, projectRoot, "primitives", id)
  if (await exists(path)) throw new Error(`Primitive record already exists: ${id}`)
  const record = {
    id,
    name: title(id),
    category: options.category ?? "Project",
    status: "candidate",
    purpose: options.purpose ?? "TODO: define the visual communication job this primitive owns.",
    role: options.role ?? "pattern",
    topology: options.topology ?? "organic",
    weight: options.weight ?? "supporting",
    renderer: options.renderer ?? "css",
    operation: id,
    defaults: { opacity: 0.2 },
    parameters: { opacity: { type: "number", min: 0, max: 1, step: 0.05 } },
    responsiveBehaviour: "Recompose around the focal relationship; do not merely shrink coordinates.",
    reducedMotionBehaviour: "The static form preserves the visual relationship.",
    fallback: "Use the same renderer as a static layer; omit the layer if the custom renderer fails.",
    performance: { class: "low", budget: "One isolated layer with no continuous animation." },
    affinities: [],
    conflicts: [],
    failureModes: ["Used decoratively without a compositional job.", "Reduces content readability."],
    sourceIds: ["desyium-contract"],
    proof: { registry: false, runtime: false, responsive: false, freshConsumer: false },
    ...(scope === "user" || options.implementation ? {
      registrySource: `sources/primitives/${id}`,
      projectSource: `src/primitives/${id}`,
      implementation: `@/primitives/${id}/Layer.vue`,
    } : {}),
  }
  await writeJson(path, record)
  let sourcePath = null
  if (record.implementation) {
    sourcePath = scope === "user"
      ? resolve(sourceRoot(scope, projectRoot, "primitives", id), "Layer.vue")
      : resolve(projectRoot, record.projectSource, "Layer.vue")
    await writeOnce(sourcePath, `<script setup>\n// ${record.purpose}\ndefineProps({ primitive: Object, values: Object, showGuides: Boolean })\n</script>\n\n<template>\n  <div class="desyium-primitive-placeholder" :style="{ opacity: values.opacity ?? 0.2 }" />\n</template>\n\n<style scoped>\n.desyium-primitive-placeholder{position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 50%,var(--theme-primary),transparent 65%)}\n</style>\n`)
  }
  return { recordPath: path, sourcePath }
}

export const scaffoldRecipe = async (projectRoot, id, options) => {
  assertId(id)
  const scope = options.scope ?? "project"
  const path = recordPath(scope, projectRoot, "recipes", id)
  if (await exists(path)) throw new Error(`Recipe record already exists: ${id}`)
  const record = {
    id,
    name: title(id),
    status: "candidate",
    category: options.category ?? "Project",
    purpose: options.purpose ?? "TODO: define the visual communication job this recipe owns.",
    useWhen: options["use-when"] ?? "TODO: define the content and brand condition that warrants this composition.",
    avoidWhen: options["avoid-when"] ?? "TODO: define when this composition would weaken hierarchy or meaning.",
    layerBudget: 1,
    requiredPrimitives: ["solid-field"],
    recipe: {
      placement: "background",
      scope: "full-owner-field",
      edgeTreatment: "continuous",
      concept: "TODO: define one coherent composition concept.",
      topology: "field",
      layers: ["solid-field"],
      motion: { preset: "none", reduced: { layers: {} } },
      responsive: {
        intermediate: { maxWidth: 1024, layers: {} },
        mobile: { maxWidth: 640, layers: {} },
      },
    },
    failureModes: ["Used without a communication purpose.", "Competes with content hierarchy."],
    sourceIds: ["desyium-recipe-contract"],
    proof: { registry: false, runtime: false, responsive: false, freshConsumer: false },
  }
  await writeJson(path, record)
  return { recordPath: path, sourcePath: null }
}

export const scaffoldBlock = async (projectRoot, id, options) => {
  assertId(id)
  const scope = options.scope ?? "project"
  const path = recordPath(scope, projectRoot, "blocks", id)
  if (await exists(path)) throw new Error(`Block record already exists: ${id}`)
  const sourcePath = scope === "user"
    ? resolve(sourceRoot(scope, projectRoot, "blocks", id), `${pascal(id)}.vue`)
    : resolve(projectRoot, `src/blocks/${id}/${pascal(id)}.vue`)
  const record = {
    id,
    name: title(id),
    job: options.job ?? "TODO: define what this block must communicate and cause.",
    category: options.category ?? "Project",
    source: `@/blocks/${id}/${pascal(id)}.vue`,
    public: options.public ?? `System${pascal(id)}`,
    registrySource: `sources/blocks/${id}`,
    projectSource: `src/blocks/${id}`,
    components: [],
    primitives: [],
    incomingHandoff: "TODO: define the audience state entering this block.",
    outgoingHandoff: "TODO: define the action or understanding passed to the next block.",
    responsiveBehaviour: "Recompose content hierarchy for intermediate and mobile layouts.",
    layoutContract: { strategy: "flow", pageAlignment: "grid", padding: "var(--spacing-xl-2xl) 0", gap: "var(--spacing-m)", containment: "Content remains in normal flow with explicit internal padding and no overlap." },
    surfaceContract: { placement: "none", semanticOwner: `[data-block='${id}']`, scope: "none", edgeTreatment: "none", boundaryReason: null, contentSeparation: "Content padding does not define primitive bounds.", rule: "No primitive surface is mounted until its semantic owner and edge behavior are chosen." },
    actionContract: { primaryPreset: null, secondaryPreset: null },
    motionContract: { mode: "still", justification: "Choose and document a semantic experience before adding movement." },
    ...(options.systemId ? { generatedBy: "desyium-system-compile", systemId: options.systemId } : {}),
  }
  await writeJson(path, record)
  await writeOnce(sourcePath, `<script setup>\n// ${record.job}\n</script>\n\n<template>\n  <section data-block="${id}">\n    <slot />\n  </section>\n</template>\n`)
  return { recordPath: path, sourcePath }
}

export const scaffoldTheme = async (projectRoot, id, options) => {
  assertId(id)
  const scope = options.scope ?? "project"
  const path = recordPath(scope, projectRoot, "themes", id)
  if (await exists(path)) throw new Error(`Theme record already exists: ${id}`)
  const record = {
    id,
    name: title(id),
    status: "candidate",
    category: options.category ?? "Project",
    purpose: options.purpose ?? "TODO: define what this complete brand theme must convey.",
    keywords: [],
    identity: {
      desiredPerception: [],
      personality: [],
      tensions: [],
      antiValues: [],
    },
    tokens: {
      "--theme-primary": "TODO",
      "--theme-primary-foreground": "TODO",
      "--theme-canvas": "TODO",
      "--theme-surface": "TODO",
      "--theme-text": "TODO",
    },
    composition: {
      hierarchy: "TODO",
      negativeSpace: "TODO",
      geometry: "TODO",
      density: "TODO",
      lighting: "TODO",
    },
    componentTreatment: {},
    primitiveTreatment: { preferred: [], layerBudget: 3, rule: "TODO" },
    blockTreatment: { signature: [], rhythm: "TODO" },
    motion: { character: "TODO", reduced: "TODO" },
    voice: { tone: [], avoid: [] },
    responsive: "TODO",
    prohibitions: [],
    lifecycle: {
      origin: "project",
      promotion: "Complete reference, brand, cross-project, responsive, and fresh-consumer evidence before approval.",
      demotion: "Move back to candidate when evidence is stale, contradicted, or too project-specific to reuse.",
    },
    lifecycleProof: {
      references: [],
      brandMeaning: "",
      crossProjectUse: "",
      responsive: "",
      freshConsumer: "",
    },
  }
  await writeJson(path, record)
  return { recordPath: path, sourcePath: null }
}
