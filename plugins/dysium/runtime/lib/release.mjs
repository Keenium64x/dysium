import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { packageRoot } from "./paths.mjs"
import { readJson } from "./io.mjs"
import { machine, projectNames } from "./machine.mjs"
import { shippedFiles } from "./ship.mjs"

// =============================================================================
// region PACKAGE RELEASE VALIDATION
// =============================================================================

const requiredDirectories = ["bin", "lib", "catalogue", "assets", "schema"]
const requiredWorkflowFiles = [
  "assets/blocks/block-transition/BlockTransition.vue",
  "catalogue/principles.json",
  "catalogue/architectures.json",
  "catalogue/experiences.json",
  "catalogue/features.json",
  "catalogue/application-features.json",
  "lib/feature.mjs",
  "lib/application-feature.mjs",
  "assets/mobile/runtime/config.js",
  "assets/mobile/runtime/secureStore.js",
  "assets/mobile/runtime/auth.js",
  "assets/mobile/runtime/availability.js",
  "assets/mobile/runtime/lifecycle.js",
  "assets/mobile/runtime/pullToRefresh.js",
  "assets/mobile/runtime/NativePullToRefresh.vue",
  "assets/mobile/runtime/NativeSessionGate.vue",
  "assets/mobile/runtime/backend/mobile_auth.py",
  "assets/mobile/runtime/backend/mobile_auth_session.py",
  "assets/mobile/runtime/backend/mobile_auth_session.json",
  "assets/mobile/runtime/capacitor.config.ts",
  "assets/runtime/experience-runtime.js",
  "assets/runtime/use-desyium-page-experiences.js",
  "assets/runtime/use-desyium-experience.js",
  "assets/experiences/entrance-hierarchy.js",
  "assets/experiences/testimonial-horizontal-story.js",
  "assets/experiences/pinned-chapter-story.js",
  "assets/experiences/timeline-playback.js",
  "assets/experiences/spatial-hero-three.js",
  "assets/experiences/flip-layout-transition.js",
  "assets/experiences/kinetic-headline.js",
  "assets/experiences/svg-motion-path.js",
  "assets/experiences/pointer-parallax-field.js",
  "lib/architecture.mjs",
  "lib/experience.mjs",
  "lib/resume.mjs",
  "lib/audit.mjs",
  "lib/brief.mjs",
  "lib/brand.mjs",
  "lib/context.mjs",
  "lib/learning.mjs",
  "lib/moodboard.mjs",
  "lib/principles.mjs",
  "lib/workflow.mjs",
  "schema/brief.schema.json",
  "schema/brand.schema.json",
  "schema/context.schema.json",
  "schema/moodboard.schema.json",
]
const prohibited = [
  ["provisional package name", /@keenan\/design-system/],
  ["provisional executable command", /(?<![.-])design-system (?:init|list|info|add|remove|sync|doctor|create|registry)/],
  ["invalid placeholder URL", /example\.invalid/],
  ["showcase dependency", new RegExp(["Design", "System", "Implementation"].join(" "), "i")],
  // Read out of this computer at the moment of the check, so the list of
  // what is private is never itself in what ships.
  ["somebody's own folder", /(?:\/home\/(?!(?:user|you|app|<)\b)[a-z][\w-]*\/|\/Users\/(?!(?:user|you)\b)[A-Za-z][\w-]*\/|\/mnt\/[a-z]\/Users\/|[A-Z]:[\\/]+Users[\\/])/],
]
const privateWords = () => {
  const own = [...projectNames(), machine().knowledgeLibrary?.url ? new URL(machine().knowledgeLibrary.url).hostname : null, machine().methodRoot?.match(/[\\/]([^\\/]*Drive[^\\/]*)[\\/]/)?.[1]].filter((word) => typeof word === "string" && word.length > 3)
  return own.map((word) => ["a private name", new RegExp(`(?<![a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z])`, "i"), word])
}

export const validateRelease = async () => {
  const errors = []
  const packageJson = await readJson(resolve(packageRoot, "package.json"))
  if (packageJson.name !== "@keenium86x/desyium") errors.push("package name must be @keenium86x/desyium")
  if (packageJson.bin?.desyium !== "bin/desyium.mjs") errors.push("bin.desyium must map to bin/desyium.mjs")
  if (packageJson.license !== "MIT") errors.push("package license must match bundled MIT license")
  for (const directory of requiredDirectories) {
    if (!packageJson.files?.includes(directory)) errors.push(`package files must include ${directory}`)
  }
  for (const file of requiredWorkflowFiles) {
    try { await readFile(resolve(packageRoot, file), "utf8") } catch { errors.push(`required workflow file is missing: ${file}`) }
  }
  errors.push(...await unshippable(packageRoot))
  return errors
}

// Read over exactly what is packed, whatever its kind: the first version read
// six kinds of file in the whole checkout, so Python with a person's folder in
// it shipped while a note nobody packs was refused.
export const unshippable = async (root, { words = privateWords() } = {}) => {
  const found = []
  for (const file of shippedFiles(root)) {
    const content = await readFile(resolve(root, file))
    if (content.includes(0)) continue
    const text = content.toString("utf8")
    for (const [name, pattern, word] of [...prohibited, ...words]) { const match = pattern.exec(text); if (match && !(file === "lib/release.mjs" && !word)) found.push(`${name}: ${file}:${text.slice(0, match.index).split("\n").length} (${match[0].trim()})`) }
  }
  return found
}

// endregion PACKAGE RELEASE VALIDATION
