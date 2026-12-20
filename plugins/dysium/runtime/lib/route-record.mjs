import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

// `desyium plan route` is the first act for every routed task (CONTEXT_INDEX.md
// Read Strategy step 2, built 2026-10-31 by 0a3082a7). Two cold sessions must
// reach the same verdict for the same message, and until now nothing held them
// to it: the verdict lived in a terminal. The route is recorded under a hash of
// the compacted request, and a second route whose verdict or first station
// differs is refused by name instead of silently replacing the first.
export const requestHash = request => createHash("sha256").update(String(request).replace(/\s+/g, " ").trim()).digest("hex")

export function routeRecordPath(projectRoot, request) { return resolve(projectRoot, ".desyium", "route", `${requestHash(request)}.json`) }

export function recordRoute(projectRoot, { request, verdict, planId = null, firstStation = null, candidates = [], bin, productIntent = false }) {
  const legacyPath = routeRecordPath(projectRoot, request)
  const path = productIntent ? resolve(dirname(legacyPath), "product-intent", requestHash(request) + ".json") : legacyPath
  const record = { requestHash: requestHash(request), request, verdict, planId, firstStation, candidates: candidates.map(row => row.planId ?? row), bin, at: new Date().toISOString(),
    ...(productIntent && existsSync(legacyPath) ? { previousRoute: legacyPath } : {}) }
  if (existsSync(path)) {
    const prior = JSON.parse(readFileSync(path, "utf8"))
    if (prior.verdict !== verdict || prior.firstStation !== firstStation) {
      throw new Error(`Route diverged for this request: ${path} recorded verdict "${prior.verdict}" with first station ${prior.firstStation ?? "none"} (bin ${prior.bin}, ${prior.at}); this run says "${verdict}" with ${firstStation ?? "none"} (bin ${bin}). Two sessions must not route one message two ways; fix the catalogue or remove the record deliberately.`)
    }
    return { path, record: prior, repeated: true }
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(record, null, 2))
  return { path, record, repeated: false }
}
