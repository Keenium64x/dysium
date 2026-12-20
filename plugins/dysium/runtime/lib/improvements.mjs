import { createRegister } from "./registers.mjs"

// =============================================================================
// region IMPROVEMENT REGISTER
// =============================================================================

// The improvement bin: what Dysium could do better, noticed while building, so
// it survives the session that saw it and gets built later. Ideas, not defects:
// a defect goes to the issue register (lib/project-issues.mjs). Both run on the
// same engine (lib/registers.mjs), so locks, scopes and storage are shared.
//
// Scope decides the owner. "project": a better way to use Dysium in this
// project (an unused capability, a plan worth opening). "shared" (DYI- ids,
// stored with the Dysium platform project): a better Dysium, so the next
// project gets it.
//
//   Proposed -> Accepted -> Built -> Confirmed
//            \-> Declined (reason kept; a new sighting reopens it as Proposed)

export const IMPROVEMENT_KINDS = ["time", "planning", "quality", "reuse", "coverage", "correctness"]

const fields = {
  // what: the improvement; saves: what it would save or prevent; where: the
  // command, station or file where it was noticed; evidence: what was observed.
  propose: ["summary", "kind", "saves", "where", "evidence"],
  accept: ["owner", "plan"],
  decline: ["reason"],
  build: ["change", "check"],
  confirm: ["change", "check", "result", "evidence"],
}
const optional = { propose: ["proposal", "nodeId", "workId"], accept: [], decline: [], build: [], confirm: [] }

function improvementTransition(record, type, details) {
  if (type === "propose" && !IMPROVEMENT_KINDS.includes(details.kind)) throw new Error(`Improvement kind must be one of ${IMPROVEMENT_KINDS.join(", ")}`)
  let status = record.status, eventType = type
  if (type === "propose" && record.events.length) {
    // A second sighting of a known improvement: evidence that it matters, not a new record.
    eventType = "sighting"
    if (status === "Declined") status = "Proposed"
    if (status === "Confirmed") throw new Error("This improvement is confirmed built; report a new one if the gap came back")
  }
  if (type === "accept") {
    if (!["Proposed"].includes(status)) throw new Error("Accept a proposed improvement")
    status = "Accepted"
  }
  if (type === "decline") {
    if (!["Proposed", "Accepted"].includes(status)) throw new Error("Decline a proposed or accepted improvement")
    status = "Declined"
  }
  if (type === "build") {
    if (!["Proposed", "Accepted", "Built"].includes(status)) throw new Error("Build an open improvement")
    status = "Built"
  }
  if (type === "confirm") {
    if (!["pass", "fail"].includes(details.result)) throw new Error("Confirmation result must be pass or fail")
    const built = record.events.findLast((event) => event.type === "build")
    if (status !== "Built" || !built || built.change !== details.change || built.check !== details.check) throw new Error("Confirmation must name the recorded build change and its check")
    status = details.result === "pass" ? "Confirmed" : "Accepted"
  }
  return { status, eventType }
}

export const improvementRegister = createRegister({ noun: "Improvement", folder: "improvements", sharedPrefix: "DYI", projectPrefix: "IMP",
  fields, optional, opening: "propose", initialStatus: "Proposed", transition: improvementTransition })

export const readImprovements = (root, options = {}) => improvementRegister.read(root, options)
export const recordImprovement = (root, type, input, options = {}) => improvementRegister.record(root, type, input, options)

// Duplicate detection: the issue rule "find an existing one before reporting"
// made executable. Word overlap on the summary and saves, ignoring stop words.
const STOP = new Set(["the", "and", "for", "that", "with", "this", "from", "into", "when", "what", "dysium", "desyium", "should", "would", "could", "every", "each", "they", "them", "than", "then", "there", "their", "have", "been", "does", "doesn", "only", "also"])
const words = (text) => new Set(`${text ?? ""}`.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g)?.filter((word) => !STOP.has(word)) ?? [])
export const similarImprovements = (rows, { summary, saves = "" }, { threshold = 0.5 } = {}) => {
  const probe = words(`${summary} ${saves}`)
  if (!probe.size) return []
  return rows.filter((row) => row.status !== "Confirmed").map((row) => {
    const other = words(`${row.summary} ${row.events?.[0]?.saves ?? ""}`)
    const shared = [...probe].filter((word) => other.has(word)).length
    return { id: row.id, status: row.status, summary: row.summary, overlap: shared / Math.min(probe.size, other.size || 1) }
  }).filter((row) => row.overlap >= threshold).sort((a, b) => b.overlap - a.overlap)
}

// endregion IMPROVEMENT REGISTER
