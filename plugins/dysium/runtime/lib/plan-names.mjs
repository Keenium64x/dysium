// One naming scheme for everything a project plans: work ledgers, campaigns
// and question work. Measured 2026-12-07 across the project roots: four date
// forms (20261012, 2026-10-12, 1012, none), running counters, `lg-` beside
// `acme-` in one project, and `leg1-foundation` under two campaigns, so
// nobody could tell from a name which project, subject or day it belonged to,
// or which of two similar names was current.
//
// The shape is <prefix>-<subject>-<yyyymmdd>, with -2, -3 when the same
// subject is planned twice on one day. The prefix is the project's declared
// prefix in .desyium/naming.json, or the project id when none is declared.
// New ids are held to it; ids that already exist keep working.

import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { projectOwner } from "./registers.mjs"

export const NAMING_FILE = ".desyium/naming.json"

export const slug = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

export const today = (date = new Date()) =>
  `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`

const validDate = (text) => {
  if (!/^\d{8}$/.test(text)) return false
  const [year, month, day] = [Number(text.slice(0, 4)), Number(text.slice(4, 6)), Number(text.slice(6, 8))]
  const date = new Date(Date.UTC(year, month - 1, day))
  return year >= 2020 && year <= 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

// The project's naming declaration, if it has one. `aliases` lists prefixes
// older ledgers used, so a report can group them under the one prefix.
export const readNaming = (root) => {
  const path = resolve(root, NAMING_FILE)
  if (!existsSync(path)) return null
  const naming = JSON.parse(readFileSync(path, "utf8"))
  if (typeof naming.prefix !== "string" || slug(naming.prefix) !== naming.prefix) throw new Error(`${NAMING_FILE} must declare "prefix" as lowercase words joined by hyphens.`)
  return naming
}

// Folder names that say what kind of code sits there, not which project it is.
// Most planning roots are apps/<name>/frontend, and a prefix of "frontend" on
// every ledger in every project would be worse than none.
const GENERIC_FOLDERS = new Set(["frontend", "backend", "app", "apps", "web", "client", "server", "src", "site", "www", "packages", "workspace"])

export const projectPrefix = (root) => {
  const declared = readNaming(root)
  if (declared) return { prefix: declared.prefix, declared: true }
  let owner = { root, id: null }
  try { owner = projectOwner(root) } catch { /* an unreadable authority falls back to the folder path */ }
  const fromPath = String(owner.root ?? root).split("/").filter(Boolean).reverse().find((segment) => !GENERIC_FOLDERS.has(segment.toLowerCase()))
  const id = owner.id && !GENERIC_FOLDERS.has(String(owner.id).toLowerCase()) ? owner.id : fromPath
  return { prefix: slug(id) || "project", declared: false }
}

// Which stores a name must be unique across: a ledger, a campaign and a
// question work sharing an id would make every "show <id>" ambiguous.
export const nameTaken = (root, id) => [".desyium/work", ".desyium/campaign", ".desyium/question-workflow"]
  .some((folder) => existsSync(resolve(root, folder, `${id}.json`)))

// Why a proposed new id breaks the scheme, or null when it conforms.
export const checkPlanName = (id, { prefix = null } = {}) => {
  if (typeof id !== "string" || !id) return "it is empty"
  if (id !== id.toLowerCase() || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return "it must be lowercase words joined by single hyphens"
  const match = id.match(/^(.+)-(\d{8})(?:-(\d+))?$/)
  if (!match) return "it must end in the date it was planned, as -yyyymmdd (then -2, -3 for a second plan of the same subject that day)"
  const [, head, date, counter] = match
  if (!validDate(date)) return `${date} is not a real date in yyyymmdd form`
  if (counter !== undefined && (Number(counter) < 2 || String(Number(counter)) !== counter)) return "a repeat suffix starts at -2"
  if (/(^|-)\d{4}(-|$)|\d{6,}/.test(head)) return "the subject carries a second date or number; the date belongs once, at the end"
  if (/(^|-)(leg|step|part|phase)\d+(-|$)/.test(head)) return "a counter like leg1 says where it sat, not what it is about; name the subject"
  if (prefix && head === prefix) return "it names the project but no subject"
  if (prefix && !head.startsWith(`${prefix}-`)) return `it must start with this project's prefix, ${prefix}-`
  return null
}

// The name Dysium would choose: prefix, subject, today, with the first free
// repeat suffix.
export const suggestPlanName = (root, subject, { date = today() } = {}) => {
  const { prefix } = projectPrefix(root)
  let words = slug(subject).replace(/(^|-)\d{4,}(?=-|$)/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "") || "work"
  if (words === prefix) words = "work"
  else if (words.startsWith(`${prefix}-`)) words = words.slice(prefix.length + 1)
  const base = `${prefix}-${words}-${date}`
  if (!nameTaken(root, base)) return base
  for (let counter = 2; ; counter += 1) if (!nameTaken(root, `${base}-${counter}`)) return `${base}-${counter}`
}

// The one entry point creating commands use. An id that already exists is
// returned untouched (old names keep working). A missing id is generated. A
// new id that breaks the scheme is refused with the name Dysium would use.
export const resolvePlanName = (root, requested, { subject, kind = "plan" } = {}) => {
  if (typeof requested === "string" && requested && nameTaken(root, requested)) return requested
  if (typeof requested !== "string" || !requested) return suggestPlanName(root, subject ?? kind)
  const { prefix, declared } = projectPrefix(root)
  const problem = checkPlanName(requested, { prefix: declared ? prefix : null })
  if (problem) {
    const suggested = suggestPlanName(root, (requested.match(/^(.+?)(?:-\d{8}(?:-\d+)?)?$/)?.[1] ?? requested).replace(/(^|-)(leg|step|part|phase)\d+(?=-|$)/g, ""))
    throw new Error(`The ${kind} name ${requested} breaks the naming scheme: ${problem}.\n  Names are <project prefix>-<subject>-<yyyymmdd>, with -2, -3 for a repeat the same day.\n  Use ${suggested}, or leave the id out and Dysium will name it.`)
  }
  return requested
}
