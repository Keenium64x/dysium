import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, writeFileSync } from "node:fs"
import { basename, dirname, isAbsolute, resolve } from "node:path"
import { projectRegistry } from "./machine.mjs"
import { inspectProductEntry } from "./product-map-entry.mjs"
import { retainProductInputSource, readRetainedProductSource } from "./product-map-store.mjs"
import { readProductSource } from "./product-map-context.mjs"
import { hashProductValue, validateProductAuthority } from "./product-map.mjs"
import { createQuestionWork } from "./question-workflow.mjs"
import { readQuestionWork, updateQuestionWork } from "./question-workflow-store.mjs"
import { nextQuestionAction } from "./question-workflow-next.mjs"

export const defaultProjectRegistry = projectRegistry()
const workId = "initial-product-plan"
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const json = path => JSON.parse(readFileSync(path, "utf8"))

function projectPath(registry, id) {
  if (typeof id !== "string" || id.length > 64 || !idPattern.test(id) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(id)) {
    throw new Error("Project ID must be a lowercase name such as stable-inventory")
  }
  const base = realpathSync(registry)
  const root = resolve(base, id)
  if (existsSync(root) && (!lstatSync(root).isDirectory() || realpathSync(root) !== root)) throw new Error("Registered project directory must be inside the project registry")
  return root
}

function readRegistration(root, id) {
  const registration = json(resolve(root, ".desyium/new-project.json"))
  if (registration.schemaVersion !== 1 || registration.id !== id || registration.authority.authorityRoot !== root ||
    registration.authority.projectId !== id || validateProductAuthority(registration.authority).length) throw new Error("Registered project identity is invalid")
  return registration
}

function retainOnce(path, value) {
  if (existsSync(path)) {
    if (!readFileSync(path).equals(Buffer.from(value))) throw new Error("Existing project metadata differs at " + path)
  } else writeFileSync(path, value, { flag: "wx", mode: 0o600 })
}

export function listNewProjects(registry = defaultProjectRegistry) {
  if (!existsSync(registry)) return []
  const rows = []
  for (const dir of readdirSync(registry, { withFileTypes: true })) {
    if (!dir.isDirectory() || !idPattern.test(dir.name)) continue
    const root = projectPath(registry, dir.name)
    if (!existsSync(resolve(root, ".desyium/new-project.json"))) continue
    const registration = readRegistration(root, dir.name)
    rows.push({ id: registration.id, title: registration.title, root, state: existsSync(resolve(root, ".desyium/product-map/manifest.json")) ? "canonical-map-present" : "initial-planning" })
  }
  return rows.sort((a, b) => a.id.localeCompare(b.id))
}

export function openNewProject(id, registry = defaultProjectRegistry) {
  if (!existsSync(registry)) throw new Error("No Dysium projects have been started yet")
  const root = projectPath(registry, id)
  const registration = readRegistration(root, id)
  const { authority, authorRoot } = registration
  if (authorRoot !== resolve(root, ".desyium/intake") || realpathSync(authorRoot) !== authorRoot) throw new Error("Initial planning workspace is outside its project")
  const original = readRetainedProductSource(authority, "initial-request")
  const entry = inspectProductEntry(root, { readSource: readProductSource })
  const useProductEntry = Boolean(entry.canonical) || entry.route === "recover"
  const work = useProductEntry ? null : readQuestionWork(authorRoot, workId)
  // A fresh project starts on the system builder's first fill (the entry
  // decision names it); a ledger already on the question route carries on.
  const next = useProductEntry || entry.next?.kind === "plan" ? entry.next : { ...nextQuestionAction(work), projectRoot: authorRoot, workId }
  // The active repository is where build questions write product files.
  const sourceRoot = authority.repositories.find(row => row.role === "active")?.root ?? root
  return { id, title: registration.title, root, sourceRoot, description: original.exactText, source: { id: original.id, hash: original.hash, path: original.retention.textPath },
    memoryPath: authority.memoryPath, authorityPath: resolve(root, ".desyium/initial-authority.json"), mapRevision: entry.mapRevision,
    status: useProductEntry ? entry.route : "initial-planning", next, blockers: entry.blockers,
    intake: work ? { workId, authorRoot, revision: work.revision, acceptedQuestions: Object.entries(work.answers).filter(([, answer]) => answer.outcome === "accept").map(([question]) => question) } : null }
}

// The registered project a root belongs to: the registration folder itself,
// its intake folder, or a source checkout whose authority locator (written by
// `product locate --write`) names that registration. Routing from a project's
// own checkout found nothing before, so its requests fell back to keyword
// signals and opened shared-system repair (DYS-001).
function registeredRootFor(root) {
  if (basename(root) === "intake" && basename(dirname(root)) === ".desyium") return dirname(dirname(root))
  if (existsSync(resolve(root, ".desyium/new-project.json"))) return root
  const locatorPath = resolve(root, ".desyium/project-authority.json")
  if (!existsSync(locatorPath)) return root
  const locator = json(locatorPath)
  const authorityRoot = typeof locator?.authorityRoot === "string" ? resolve(locator.authorityRoot) : null
  if (!authorityRoot || basename(authorityRoot) !== locator.projectId) return root
  return existsSync(resolve(authorityRoot, ".desyium/new-project.json")) ? authorityRoot : root
}

export function registeredIntake(root) {
  const candidate = registeredRootFor(root)
  if (!existsSync(resolve(candidate, ".desyium/new-project.json"))) return null
  const project = openNewProject(basename(candidate), dirname(candidate))
  if (project.status !== "initial-planning" || !project.intake) return null
  return project
}

export function projectIntakeSources(project, { includeText = false } = {}) {
  const { authority } = readRegistration(project.root, project.id)
  const folder = resolve(project.root, ".desyium/product-map/sources")
  const ids = readdirSync(folder, { withFileTypes: true }).filter(row => row.isDirectory() && idPattern.test(row.name)).map(row => row.name).sort()
  return ids.map(id => {
    const source = readRetainedProductSource(authority, id)
    return { id, kind: source.kind, hash: source.hash, status: source.status, locator: source.locator,
      textPath: source.retention?.textPath ?? null, characters: source.exactText?.length ?? null,
      ...(includeText ? { exactText: source.exactText, revision: source.revision } : {}) }
  })
}

// sourceRoot names the checkout the product is built in, and targetUrl where
// it is served. Without them the registration folder is the active
// repository, which is right only when the product is planned and built in
// one place: a portfolio project's map review was rejected because the product
// lived in the code repository, and a hand-written side file passed with
// --authority was the only correction (DYI-89fc2dfe3f86).
export function startNewProject({ id, title, description, sourceRoot, targetUrl }, registry = defaultProjectRegistry) {
  if (typeof title !== "string" || !title.trim() || title.length > 150 || /[\r\n\0]/.test(title)) throw new Error("Supply a one-line project title")
  if (typeof description !== "string" || !description.trim() || Buffer.byteLength(description) > 100000 || description.includes("\0")) throw new Error("Supply the original project description, up to 100 KB")
  if (sourceRoot !== undefined && (typeof sourceRoot !== "string" || !isAbsolute(sourceRoot) || /[\r\n\0]/.test(sourceRoot))) throw new Error("The source root must be an absolute path to the product's checkout")
  if (targetUrl !== undefined && (typeof targetUrl !== "string" || !/^https?:\/\/[^\s/]+/.test(targetUrl))) throw new Error("The target URL must be an http or https address")
  mkdirSync(registry, { recursive: true, mode: 0o700 })
  const root = projectPath(registry, id)
  try { mkdirSync(root, { mode: 0o700 }) }
  catch (error) {
    if (error.code !== "EEXIST") throw error
    if (!existsSync(resolve(root, ".desyium/new-project.json"))) throw new Error("Project ID already has a folder or its registration is in progress")
  }
  const metadata = resolve(root, ".desyium")
  mkdirSync(metadata, { recursive: true, mode: 0o700 })
  const lock = resolve(metadata, "new-project.lock")
  try { mkdirSync(lock, { mode: 0o700 }) }
  catch (error) { if (error.code === "EEXIST") throw new Error("Project registration is already in progress"); throw error }
  try {
    const authorRoot = resolve(metadata, "intake")
    const memoryPath = resolve(root, "PROJECT_MEMORY.md")
    const authority = { schemaVersion: 1, projectId: id, authorityRoot: root, memoryPath, mapId: id + "-product-map",
      repositories: [{ id: "project-source", appId: id, role: "active", root: sourceRoot ? resolve(sourceRoot) : root },
        { id: "initial-planning", appId: id, role: "reference", root: authorRoot }],
      targets: [{ id: "local-source", appId: id, repositoryId: "project-source", environmentId: "local-development", kind: "source", url: null },
        ...(targetUrl ? [{ id: "public-site", appId: id, repositoryId: "project-source", environmentId: "production", kind: "production", url: targetUrl }] : [])] }
    const issues = validateProductAuthority(authority)
    if (issues.length) throw new Error("New project authority is invalid: " + issues[0].message)
    const registrationPath = resolve(metadata, "new-project.json")
    const registration = { schemaVersion: 1, id, title, descriptionHash: hashProductValue(description), authorRoot, authority }
    const registered = existsSync(registrationPath)
    if (registered) {
      const existing = readRegistration(root, id)
      if (existing.descriptionHash !== registration.descriptionHash || existing.title !== title) throw new Error("This project ID already exists. Open it to continue or use a distinct ID for a separate project.")
      if (existsSync(resolve(root, ".desyium/product-map/manifest.json"))) return openNewProject(id, registry)
    } else retainOnce(registrationPath, JSON.stringify(registration, null, 2) + "\n")
    mkdirSync(authorRoot, { recursive: true, mode: 0o700 })
    if (realpathSync(authorRoot) !== authorRoot) throw new Error("Initial planning workspace escaped the project")
    retainOnce(resolve(metadata, "initial-authority.json"), JSON.stringify(authority, null, 2) + "\n")
    retainOnce(resolve(metadata, "project-authority.json"), JSON.stringify({ schemaVersion: 1, projectId: id, authorityRoot: root, memoryPath }, null, 2) + "\n")
    // The folder the code is written in points at the plan. Without it a session
    // opened there found no plan at all and started over (2026-12-20).
    if (sourceRoot !== undefined && resolve(sourceRoot) !== root) {
      mkdirSync(resolve(sourceRoot, ".desyium"), { recursive: true })
      // A folder already found by another project stays that project's: the
      // first plan made for it keeps it, and this one is opened by its id.
      const pointer = resolve(sourceRoot, ".desyium/project-authority.json")
      if (!existsSync(pointer)) retainOnce(pointer, JSON.stringify({ schemaVersion: 1, projectId: id, authorityRoot: root, memoryPath }, null, 2) + "\n")
    }
    const source = retainProductInputSource(authority, { id: "initial-request", kind: "user", locator: "intake:" + id, content: description })
    const workPath = resolve(authorRoot, ".desyium/question-workflow", workId + ".json")
    if (!existsSync(workPath)) updateQuestionWork(authorRoot, workId, () => ({
      ...createQuestionWork({ id: workId, request: description, projectRoot: authorRoot }),
      productIntake: { projectId: id, mapId: authority.mapId, sourceId: source.id, sourceHash: source.hash }
    }), { create: true })
    return openNewProject(id, registry)
  } finally { rmdirSync(lock) }
}
