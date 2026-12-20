// The issue register: things that went wrong, per project (ISS-) and in Dysium
// itself (DYS-). It runs on the same register engine as the improvement bin,
// so both keep one store layout, one lock, one event shape and one rule for
// which shared rows a project can see. Only the fields and transitions differ.

import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { createRegister, methodRoot } from "./registers.mjs"

// The states in which an issue still stands for a real, unfixed failure. A
// waiver citing an issue outside them is citing something already resolved.
export const OPEN_ISSUE_STATES = new Set(["Open", "Investigating", "Reopened", "Fix awaiting verification"])

const fields = {
  report: ["summary", "action", "expected", "observed", "target", "runtime", "evidence"],
  claim: ["owner", "next", "closingCheck"],
  fix: ["change", "check"],
  verify: ["change", "check", "target", "result", "evidence"],
}
const optional = { report: ["nodeId", "impact", "workaround"], claim: ["attempted", "blockedBy"], fix: ["nodeId"], verify: ["remaining"] }

// The original DYS- entries live as table rows in the Markdown register.
function legacyIssues() {
  const register = resolve(methodRoot(), "DYSIUM_ISSUE_REGISTER.md")
  if (!existsSync(register)) return []
  let projectId = null
  return readFileSync(register, "utf8").split(/\r?\n/).flatMap((line) => {
    if (line.startsWith("## ")) projectId = null
    const owner = line.match(/Product ID `([a-z0-9-]+)`/)
    if (owner) projectId = owner[1]
    const match = line.match(/^\| (DYS-\d+) \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/)
    if (!match) return []
    const [, id, status, observed, expected] = match
    return [{ id, status: status.trim(), summary: observed.trim(), scope: "shared", events: [],
      legacy: { observed: observed.trim(), expected: expected.trim(), register, projectId } }]
  })
}

function issueTransition(issue, type, details, owner) {
  if (type === "verify" && !["pass", "fail"].includes(details.result)) throw new Error("Verification result must be pass or fail")
  const pending = issue.events.findLast((event) => event.type === "fix")
  let status = issue.status, eventType = type
  if (type === "report" && status === "Verified fixed") { status = "Reopened"; eventType = "reopen" }
  if (type === "claim") {
    if (!["Open", "Investigating", "Reopened"].includes(status)) throw new Error("Claim an open or reopened issue")
    status = "Investigating"
  }
  if (type === "fix") {
    if (!["Open", "Investigating", "Reopened", "Fix awaiting verification"].includes(status)) throw new Error("Report a recurrence before proposing another fix")
    status = "Fix awaiting verification"
  }
  if (type === "verify") {
    if (status !== "Fix awaiting verification" || !pending || pending.change !== details.change || pending.check !== details.check) throw new Error("Verification must name the pending fix and exact check")
    const identity = (event) => event.projectRoot + "\0" + event.target
    const affected = new Set(issue.events.filter((event) => ["report", "reopen"].includes(event.type)).map(identity))
    const target = identity({ projectRoot: owner.root, target: details.target })
    if (affected.size && !affected.has(target)) throw new Error("Verification target must match a reported affected project and target")
    const verified = new Set(issue.events.slice(issue.events.indexOf(pending) + 1)
      .filter((event) => event.type === "verify" && event.result === "pass").map(identity))
    verified.add(target)
    status = details.result === "fail" ? "Investigating"
      : [...affected].every((id) => verified.has(id)) ? "Verified fixed" : "Fix awaiting verification"
  }
  return { status, eventType }
}

export const issueRegister = createRegister({ noun: "Issue", folder: "issues", sharedPrefix: "DYS", projectPrefix: "ISS",
  fields, optional, transition: issueTransition, legacy: legacyIssues, opening: "report", initialStatus: "Open" })

export function readProjectIssues(root, options = {}) { return issueRegister.read(root, options) }

export function recordProjectIssue(root, type, input, options = {}) { return issueRegister.record(root, type, input, options) }
