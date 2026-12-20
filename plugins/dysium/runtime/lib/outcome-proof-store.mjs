import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { outcomeSourceFingerprint } from "./outcome-proof.mjs"

// =============================================================================
// region PROOF REVALIDATION BOUNDARY
// =============================================================================

export async function loadCurrentOutcomeProofs(root, work, { ids = null } = {}) {
  const required = ids ?? [...new Set(work.graph?.requirements.flatMap(row => row.outcomes ?? []) ?? [])]
  const entries = []
  for (const id of required) {
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error("Invalid outcome id")
    const contract = JSON.parse(await readFile(resolve(root, ".desyium/outcomes", `${id}.json`), "utf8"))
    const receipt = JSON.parse(await readFile(resolve(root, ".desyium/outcome-proofs", `${id}.json`), "utf8"))
    entries.push([id, { contract, receipt, currentFingerprint: await outcomeSourceFingerprint(root, contract) }])
  }
  return Object.fromEntries(entries)
}

// endregion PROOF REVALIDATION BOUNDARY
