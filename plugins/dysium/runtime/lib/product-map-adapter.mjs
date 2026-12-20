import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { inspectProductEntry } from "./product-map-entry.mjs"
import { questionProductBoundary, resolveQuestionProductGuard } from "./question-workflow-store.mjs"
import { inspectProductBindingRequirement } from "./product-map-store.mjs"
import { readProductSource } from "./product-map-context.mjs"

// =============================================================================
// region SUPPORTED PRODUCT ENTRY
// =============================================================================

export function inspectCommonProductEntry(consumerRoot, options = {}) {
  const root = resolve(consumerRoot)
  try {
    if (!options.includeUnmapped && !existsSync(resolve(root, ".desyium/project-authority.json"))
      && !existsSync(resolve(root, ".desyium/product-map/manifest.json"))
      && !inspectProductBindingRequirement(root).required) return null
    return inspectProductEntry(root, options)
  }
  catch (error) {
    return { route: "recover", consumerRoot: root, blockers: [{ code: error.code ?? "AUTHORITY_CONFLICT", path: error.path ?? root, message: error.message }],
      nextAction: { type: "recover", command: `desyium product recover --cwd ${JSON.stringify(root)}`, reason: error.message } }
  }
}

export function resolveWorkProductBoundary(root, work, { packet = null, boundary = "dispatch" } = {}) {
  if (["close", "station-close"].includes(boundary)) return {
    bindingRequirement: inspectProductBindingRequirement(root), productGuard: null }
  return questionProductBoundary(root, work, { boundary, binding: packet?.productBinding ?? work.productBinding,
    readSource: readProductSource })
}

export function readActiveProductWork(root, readWork) {
  const marker = resolve(root, ".desyium/question-workflow/active.json")
  if (!existsSync(marker)) throw new Error("Mapped mutation needs the current focused build packet; issue and dispatch its product-bound question first")
  const active = JSON.parse(readFileSync(marker, "utf8"))
  const work = readWork(root, active.workId)
  const packet = work.packets?.[active.packetId]
  if (!packet) throw new Error("Active focused packet is missing")
  return { active, work, packet }
}

// endregion SUPPORTED PRODUCT ENTRY
