import { existsSync, readFileSync, realpathSync, lstatSync, mkdirSync, openSync, closeSync, writeFileSync, renameSync, unlinkSync } from "node:fs"
import { resolve, dirname, isAbsolute, relative, sep } from "node:path"
import { createHash, randomUUID } from "node:crypto"
import { hashProductValue, productSourceBinding, productObjectRef, validateProductAuthority } from "./product-map.mjs"
import { readProductMap, productProjectionInventory, recordProjectionResult } from "./product-map-store.mjs"
import { systemRealization } from "./system-compile.mjs"
import { systemReport } from "./system-blueprint.mjs"

// =============================================================================
// region AUTHORITY AND ADOPTION
// =============================================================================

const issue = (code, path, message) => ({ code, path, message })
const fail = (code, path, message) => { throw Object.assign(new Error(message), { code, path }) }
const bytesHash = value => createHash("sha256").update(value).digest("hex")
const meaningful = value => typeof value === "string" && Boolean(value.trim())
function canonicalPath(path) {
  const absolute = resolve(path)
  let ancestor = absolute
  while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor)
  return existsSync(ancestor) ? resolve(realpathSync.native(ancestor), relative(ancestor, absolute)) : absolute
}
const samePath = (left, right) => canonicalPath(left) === canonicalPath(right)
const within = (root, target) => { const part = relative(root, target); return part !== ".." && !part.startsWith(`..${sep}`) && !isAbsolute(part) }
const readBytes = path => existsSync(path) ? readFileSync(path) : null
const readJson = path => {
  try { return JSON.parse(readFileSync(path, "utf8")) }
  catch (error) { fail("AUTHORITY_CONFLICT", path, `Cannot read declared product authority: ${error.message}`) }
}

function validateLocator(locator, path) {
  if (locator?.schemaVersion !== 1 || !meaningful(locator.projectId)
    || !meaningful(locator.authorityRoot) || !isAbsolute(locator.authorityRoot)
    || !meaningful(locator.memoryPath) || !isAbsolute(locator.memoryPath)) {
    fail("AUTHORITY_CONFLICT", path, "Project locator requires explicit project identity and absolute authority and memory paths")
  }
}

/** Resolve explicit authority only; an absent canonical map is an adoption boundary. */
export function resolveProjectAuthority(consumerRoot, { locator = null } = {}) {
  const root = canonicalPath(consumerRoot), path = resolve(root, ".desyium/project-authority.json")
  const localManifestPath = resolve(root, ".desyium/product-map/manifest.json")
  const selfManifest = !existsSync(path) && existsSync(localManifestPath) ? readJson(localManifestPath) : null
  const stored = existsSync(path) ? readJson(path) : selfManifest?.authority ?? null
  if (selfManifest && (!stored?.authorityRoot || !samePath(stored.authorityRoot, root))) fail("AUTHORITY_CONFLICT", localManifestPath, "Local manifest does not declare this canonical root; repository snapshots cannot become authority")
  if (!stored && !locator) fail("MISSING_SOURCE", path, "No explicit project-authority locator; choose the declared owner before adoption")
  if (stored) validateLocator(stored, path)
  if (locator) validateLocator(locator, path)
  if (stored && locator && (stored.projectId !== locator.projectId
    || !samePath(stored.authorityRoot, locator.authorityRoot) || !samePath(stored.memoryPath, locator.memoryPath))) {
    fail("AUTHORITY_CONFLICT", path, "Supplied locator conflicts with the consumer's declared authority")
  }
  const selected = stored ?? locator
  const declared = { schemaVersion: 1, projectId: selected.projectId,
    authorityRoot: canonicalPath(selected.authorityRoot), memoryPath: canonicalPath(selected.memoryPath) }
  if (!existsSync(declared.authorityRoot) || !lstatSync(declared.authorityRoot).isDirectory()) fail("MISSING_SOURCE", declared.authorityRoot, "Declared canonical authority root is missing or unreadable; resolve the actual owner before adoption")
  const manifestPath = resolve(declared.authorityRoot, ".desyium/product-map/manifest.json")
  if (!existsSync(manifestPath)) return { ...declared, mapId: null, repositories: [], targets: [] }
  const manifest = readJson(manifestPath), authority = manifest.authority
  const issues = validateProductAuthority(authority)
  if (issues.length) fail("AUTHORITY_CONFLICT", manifestPath, issues.map(row => row.message).join("; "))
  if (manifest.schemaVersion !== 1 || manifest.projectId !== declared.projectId || manifest.mapId !== authority.mapId
    || authority.projectId !== declared.projectId || !samePath(authority.authorityRoot, declared.authorityRoot)
    || !samePath(authority.memoryPath, declared.memoryPath)) {
    fail("AUTHORITY_CONFLICT", manifestPath, "Locator, manifest and canonical authority identities disagree")
  }
  const allowed = [authority.authorityRoot, ...authority.repositories.map(row => row.root)].map(canonicalPath)
  if (!allowed.some(owner => within(owner, root))) fail("AUTHORITY_CONFLICT", path, "Consumer is outside this authority's declared repositories")
  return structuredClone(authority)
}

function inventorySource(row, category) {
  const text = row.exactText ?? row.text ?? null
  const raw = row.bytes === undefined ? (text === null ? null : Buffer.from(text, "utf8")) : Buffer.from(row.bytes)
  const hash = raw === null ? row.hash ?? null : bytesHash(raw)
  const issues = []
  if (!meaningful(row.id) || !meaningful(row.locator ?? row.path)) issues.push(issue("MISSING_SOURCE", row.id ?? category, "Adoption source needs stable ID and exact locator"))
  if (raw === null) issues.push(issue("MISSING_SOURCE", row.id, "Original source content is missing; declared hashes do not establish an adoption inventory"))
  if (row.hash && raw !== null && row.hash !== hash) issues.push(issue("STALE_INPUT", row.id, "Adoption source content disagrees with its declared hash"))
  // A retained snapshot whose locator file has since changed would be adopted as current meaning. Measured
  // 2026-11-12 on a live project: two protected contracts were rewritten with a user re-brief after the inventory
  // was taken, and the planner still returned proposed. The build worker caught it; now the planner does.
  const locator = row.locator ?? row.path
  if (raw !== null && typeof locator === "string" && isAbsolute(locator) && existsSync(locator)) {
    const current = readFileSync(locator)
    if (!current.equals(raw)) issues.push(issue("STALE_INPUT", row.id, `Adoption source changed on disk since it was retained (${raw.length} bytes retained, ${current.length} bytes now at ${locator}); refresh the inventory and re-answer what read it`))
  }
  return { ...structuredClone(row), category, locator, exactText: text,
    hash, byteLength: raw?.length ?? null, protected: category === "manual-contract" && row.protected !== false,
    disposition: category === "rejected-history" ? "retain-rejected" : category === "seed" ? "reconcile-intake" : "retain-current",
    accepted: false, issues }
}

/** Inventory supplied original sources and proposed mappings without accepting meaning. */
export function planProductMemoryAdoption(authority, inputs = {}) {
  validateLocator(authority, "authority")
  const groups = [["manual-contract", inputs.manualContracts ?? []], ["rejected-history", inputs.rejectedHistory ?? []],
    ["seed", inputs.seeds ?? []], ["realization", inputs.realization ?? []]]
  const inventory = groups.flatMap(([kind, rows]) => rows.map(row => inventorySource(row, kind)))
  const blockers = inventory.flatMap(row => row.issues), sourceById = new Map(inventory.map(row => [row.id, row]))
  if (sourceById.size !== inventory.length) blockers.push(issue("AUTHORITY_CONFLICT", "inventory", "Adoption source IDs are duplicated across categories"))
  const mappings = structuredClone(inputs.proposedMappings ?? [])
  for (const mapping of mappings) {
    const source = sourceById.get(mapping.sourceId)
    if (!source) blockers.push(issue("MISSING_SOURCE", mapping.sourceId, "Mapping refers to a source absent from the adoption inventory"))
    if (!meaningful(mapping.nodeId) || !meaningful(mapping.meaning)) blockers.push(issue("INCOMPLETE_CONTRACT", mapping.sourceId, "Mapping needs a proposed persistent node and complete meaning"))
    if (source?.category === "rejected-history" && mapping.disposition !== "retain-rejected") blockers.push(issue("AUTHORITY_CONFLICT", mapping.sourceId, "Rejected history cannot silently become current meaning"))
    if (mapping.targetId) {
      const target = authority.targets?.find(row => row.id === mapping.targetId)
      if (source?.category === "realization" && (![source.appId, source.repositoryId, source.environmentId].every(meaningful))) {
        blockers.push(issue("AUTHORITY_CONFLICT", mapping.sourceId, "Realization adoption needs explicit observed app, repository and environment identities"))
      }
      if (!target || (source?.appId && source.appId !== target.appId) || (source?.repositoryId && source.repositoryId !== target.repositoryId)
        || (source?.environmentId && source.environmentId !== target.environmentId)) {
        blockers.push(issue("AUTHORITY_CONFLICT", mapping.sourceId, "Realization mapping crosses undeclared app, repository or environment identity"))
      }
    }
  }
  for (const manual of inventory.filter(row => row.protected)) {
    const own = mappings.filter(row => row.sourceId === manual.id)
    if (!own.length) blockers.push(issue("INCOMPLETE_CONTRACT", manual.id, "Protected active manual contract has no explicit proposed reconciliation"))
    for (const mapping of own) {
      if (mappings.some(other => other.nodeId === mapping.nodeId && other.sourceId !== mapping.sourceId
        && other.meaning !== mapping.meaning && other.disposition !== "retain-rejected")) {
        blockers.push(issue("AUTHORITY_CONFLICT", mapping.nodeId, "Imported meaning conflicts with a protected active manual contract"))
      }
    }
  }
  for (const conflict of inputs.conflicts ?? []) blockers.push(issue("AUTHORITY_CONFLICT", conflict.path ?? conflict.nodeId ?? "adoption", conflict.message ?? conflict.reason ?? "Unresolved adoption conflict"))
  const memory = inputs.memoryText === undefined ? null : Buffer.from(inputs.memoryText)
  return { status: blockers.length ? "blocked" : "proposed", projectId: authority.projectId, authorityRoot: authority.authorityRoot,
    memoryPath: authority.memoryPath, inventory, proposedMappings: mappings, conflicts: blockers,
    placement: memory === null ? null : { path: authority.memoryPath, expectedFileHash: bytesHash(memory),
      outsideManagedHash: bytesHash(memory), offset: memory.length, status: "proposed" },
    seedDisposition: "retained-intake-until-explicit-reconciliation", accepted: false, blockers }
}

// endregion AUTHORITY AND ADOPTION

// =============================================================================
// region PROJECTION RENDERING
// =============================================================================

const markerPrefix = "<!-- desyium:product-map:start "
const endMarker = "<!-- desyium:product-map:end -->"
const sourceEqual = (left, right) => hashProductValue(left) === hashProductValue(right)
const bindingText = source => `Project ${source.projectId}; map ${source.mapId} revision ${source.mapRevision}; semantic SHA-256 ${source.mapSemanticHash}; realization revision ${source.realizationRevision}, SHA-256 ${source.realizationHash}.`
const escapeCell = value => String(value ?? "").replaceAll("|", "\\|").replaceAll("\n", " ")
const escapeXml = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

function projectionInventory(snapshot) {
  const required = productProjectionInventory(snapshot.authority)
  const configured = snapshot.manifest?.projectionInventory ?? []
  if (new Set(configured.map(row => row.id)).size !== configured.length) fail("AUTHORITY_CONFLICT", "projectionInventory", "Configured projection IDs are duplicated")
  const ids = new Set(), result = []
  for (const baseline of required) {
    const override = configured.find(row => row.id === baseline.id)
    if (override && baseline.required && (!override.required || override.disabledReason
      || override.kind !== baseline.kind || override.managedSectionId !== baseline.managedSectionId || !samePath(override.path, baseline.path))) {
      fail("AUTHORITY_CONFLICT", baseline.id, "Required projection cannot be disabled, relocated or replaced")
    }
    result.push(override ?? baseline); ids.add(baseline.id)
  }
  for (const row of configured.filter(row => !ids.has(row.id))) result.push(row)
  if (new Set(result.map(row => row.id)).size !== result.length) fail("AUTHORITY_CONFLICT", "projectionInventory", "Projection IDs must be unique")
  const enabledPaths = result.filter(row => !row.disabledReason).map(row => canonicalPath(row.path))
  if (new Set(enabledPaths).size !== enabledPaths.length) fail("AUTHORITY_CONFLICT", "projectionInventory", "Enabled projection destinations have overlapping ownership")
  return result
}

function descriptorFor(snapshot, id) {
  const descriptor = projectionInventory(snapshot).find(row => row.id === id)
  if (!descriptor) fail("MISSING_SOURCE", id, "Required projection descriptor is missing")
  return structuredClone(descriptor)
}

function exactUtf8(value, path) {
  if (value === null || value === undefined) return null
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, "utf8")
  const text = bytes.toString("utf8")
  if (!Buffer.from(text, "utf8").equals(bytes)) fail("AUTHORITY_CONFLICT", path, "Memory is not lossless UTF-8; convert through an explicit preservation plan before refresh")
  return { bytes, text }
}

function parseManaged(text, descriptor) {
  const starts = [...text.matchAll(/<!-- desyium:product-map:start /g)]
  const ends = [...text.matchAll(/<!-- desyium:product-map:end -->/g)]
  const markers = [...text.matchAll(/<!--\s*desyium:product-map:/g)]
  if (markers.length !== starts.length + ends.length) fail("AUTHORITY_CONFLICT", descriptor.path, "Malformed managed-memory marker namespace")
  if (!starts.length && !ends.length) return null
  if (starts.length !== 1 || ends.length !== 1) fail("AUTHORITY_CONFLICT", descriptor.path, "Duplicate, overlapping or malformed managed-memory markers")
  const start = starts[0].index, headerEnd = text.indexOf(" -->", start)
  const endStart = ends[0].index
  if (headerEnd < 0 || headerEnd >= endStart) fail("AUTHORITY_CONFLICT", descriptor.path, "Managed-memory marker order is invalid")
  let metadata
  try { metadata = JSON.parse(text.slice(start + markerPrefix.length, headerEnd)) }
  catch { fail("AUTHORITY_CONFLICT", descriptor.path, "Managed-memory marker metadata is invalid") }
  if (metadata.sectionId !== descriptor.managedSectionId || !metadata.source || !meaningful(metadata.managedHash)) fail("AUTHORITY_CONFLICT", descriptor.path, "Managed-memory section identity or source binding is absent")
  const { metadataHash, ...signedMetadata } = metadata
  if (!metadataHash || metadataHash !== hashProductValue(signedMetadata)) fail("AUTHORITY_CONFLICT", descriptor.path, "Managed-memory source metadata was changed outside its supported writer")
  const contentStart = headerEnd + 4
  const body = text.slice(contentStart, endStart)
  if (bytesHash(Buffer.from(body)) !== metadata.managedHash) fail("AUTHORITY_CONFLICT", descriptor.path, "Managed-memory content was changed outside its supported writer")
  return { metadata, start, end: endStart + endMarker.length, body,
    before: text.slice(0, start), after: text.slice(endStart + endMarker.length) }
}

function managedSection(descriptor, source, body) {
  const content = `\n${body.trimEnd()}\n`
  const metadata = { sectionId: descriptor.managedSectionId, source, managedHash: bytesHash(Buffer.from(content)) }
  return `${markerPrefix}${JSON.stringify({ ...metadata, metadataHash: hashProductValue(metadata) })} -->${content}${endMarker}`
}

// The system blueprint in the managed memory region: the builder's steps,
// then each element (doctype, unit, page) with what it owns and the code that
// realises it, so a session resuming from memory sees exactly what a change to
// the tree will rework or remove.
const CODE_WORDS = { built: "built", partial: "partly built (rework owed: the record names what is left)", stale: "rework owed (built at an older contract)", unbuilt: "not built", remove: "code to remove", removed: "removed" }
function systemMemory(map, realization) {
  const report = systemReport(map)
  const site = report.website
  const lines = [`### ${site ? (report.tracks.system ? "System and website blueprint" : "Website blueprint (message first)") : "System blueprint (the system builder)"}`, "",
    report.steps.map((step) => `${step.order}. ${step.title}: ${step.state}`).join("; "), "",
    `People: ${report.people.map((row) => row.name).join(", ") || "none"}. Gaps: ${report.gaps.length}, assumptions owed review: ${report.assumptions.length}.`, "",
    ...(site ? [`Message: ${site.message.statement ?? "not written yet"}`, "", `Readers: ${site.readers.map((row) => row.name).join(", ") || "none"}. Claims: ${site.claims.filter((row) => row.main).map((row) => row.claim).join("; ") || "none marked main"}.`, ""] : []),
    "| Element | What it is | Code | Files |", "| --- | --- | --- | --- |"]
  for (const row of systemRealization(map, realization)) {
    const node = map.nodes.find((entry) => entry.id === row.nodeId)
    lines.push(`| ${escapeCell(`${row.title} (${row.path ?? row.nodeId})`)} | ${escapeCell(node?.purpose ?? "")} | ${escapeCell(`${CODE_WORDS[row.state] ?? row.state}${row.retiredBecause ? `; retired: ${row.retiredBecause}` : ""}`)} | ${escapeCell(row.files.join(", ") || "none")} |`)
  }
  lines.push("", "Change it through the tree, never the code first: `desyium product blueprint fill` (remove: true takes an element out and what depended on it follows), then `desyium product blueprint work` lists the code to build, rework or remove, and `desyium product blueprint realize` records it.")
  return lines
}

function desiredMemory(snapshot) {
  const { map, realization, authority } = snapshot
  const lines = ["## Current product map", "", map.purpose, "", bindingText(productSourceBinding(snapshot)), "",
    `Canonical owner: ${authority.authorityRoot}`, `Project memory: ${authority.memoryPath}`, "",
    "### Capability and realization map", "", "| Capability | Desired contract | Actual target / implementation | Remaining difference |", "| --- | --- | --- | --- |"]
  for (const node of map.nodes) {
    const records = realization.records.filter(row => row.nodeId === node.id)
    const actual = records.length ? records.map(row => `${row.targetId}: ${row.status}; owners ${(row.implementationOwners ?? []).join(", ") || "none"}; evidence ${row.evidenceIds.join(", ") || "none"}`).join("; ") : "missing: no realization record"
    const remaining = records.length ? records.flatMap(row => row.remainingDifference).join("; ") || "no recorded difference" : "Implementation and independent proof are missing"
    lines.push(`| ${escapeCell(`${node.title} (${node.id}), ${node.lifecycle}`)} | ${escapeCell(`revision ${node.contractRevision}, ${node.status}: ${node.outcome}; scope ${node.scope}`)} | ${escapeCell(actual)} | ${escapeCell(remaining)} |`)
  }
  if (map.system) lines.push("", ...systemMemory(map, realization))
  lines.push("", "### Identity and governing owners", "")
  for (const repo of authority.repositories) lines.push(`- Repository ${repo.id}, app ${repo.appId}, ${repo.role}: ${repo.root}`)
  for (const target of authority.targets) lines.push(`- Target ${target.id}, app ${target.appId}, repository ${target.repositoryId}, environment ${target.environmentId}, ${target.kind}: ${target.url ?? "no URL"}`)
  for (const source of map.sources) lines.push(`- Source ${source.id}, ${source.kind}/${source.status}: ${source.locator}${source.section ? `#${source.section}` : ""}; revision ${source.revision ?? "unspecified"}; hash ${source.hash}`)
  lines.push("", "### Current decisions and constraints", "")
  for (const decision of map.decisions) lines.push(`- ${decision.id} (${decision.status}): ${decision.question} → ${decision.resultingMeaning}`)
  for (const constraint of map.globalConstraints) lines.push(`- ${constraint.id}: ${constraint.description ?? JSON.stringify(constraint)}`)
  lines.push("", "### Read next", "", `- Complete desired contracts: ${descriptorFor(snapshot, "master").path}`,
    `- Complete structure and evidence: ${descriptorFor(snapshot, "structure").path}`,
    "- Resume through `desyium product entry --json`; projection freshness never establishes implementation completion.")
  return lines.join("\n")
}

/** Preserve every byte outside the declared managed section. Existing manual files need explicit marker placement. */
export function renderProductMemory(snapshot, existingText) {
  const descriptor = descriptorFor(snapshot, "memory"), source = productSourceBinding(snapshot)
  const existing = exactUtf8(existingText, descriptor.path)
  const managed = existing ? parseManaged(existing.text, descriptor) : null
  const placement = snapshot.memoryPlacement ?? null
  if (existing && !managed) validateMemoryPlacement(snapshot, placement, existing, descriptor)
  if (managed && (managed.metadata.source.projectId !== source.projectId || managed.metadata.source.mapId !== source.mapId)) fail("AUTHORITY_CONFLICT", descriptor.path, "Managed memory belongs to a different canonical map")
  const section = managedSection(descriptor, source, desiredMemory(snapshot))
  const inserted = existing && !managed ? insertManagedSection(existing, placement, section) : `${section}\n`
  return { descriptor, expectedSource: source, content: managed ? managed.before + section + managed.after : inserted,
    expectedFileHash: existing ? bytesHash(existing.bytes) : null,
    expectedManagedHash: managed ? managed.metadata.managedHash : null,
    outsideManagedHash: managed ? bytesHash(Buffer.from(managed.before + managed.after)) : existing ? bytesHash(existing.bytes) : null,
    memoryPlacement: existing && !managed ? structuredClone(placement) : null }
}

function validateMemoryPlacement(snapshot, placement, existing, descriptor) {
  const accepted = snapshot.map.authorities.find(row => row.id === placement?.authorityId && row.status === "accepted")
  const expected = productObjectRef(snapshot.map, "map", snapshot.map.id)
  const exactMap = accepted?.acceptedObjects?.some(ref => sourceEqual(ref, expected))
  if (!placement || placement.status !== "accepted" || !exactMap || !hasAcceptedMapWideUserDerivation(snapshot.map, accepted)
    || !samePath(placement.path, descriptor.path)
    || placement.expectedFileHash !== bytesHash(existing.bytes) || placement.outsideManagedHash !== bytesHash(existing.bytes)
    || !Number.isInteger(placement.offset) || placement.offset < 0 || placement.offset > existing.bytes.length) {
    fail("AUTHORITY_CONFLICT", descriptor.path, "Existing manual memory needs an accepted authority-bound placement for the exact current full map, with applicable user scope and matching complete current bytes")
  }
  exactUtf8(existing.bytes.subarray(0, placement.offset), descriptor.path)
  exactUtf8(existing.bytes.subarray(placement.offset), descriptor.path)
}

function scopeCoversFullMap(map, authority) {
  const scope = authority?.scope
  return Array.isArray(scope?.nodeIds) && Array.isArray(scope?.sections) && scope.sections.includes("*")
    && (!scope.nodeIds.length || map.nodes.every(node => scope.nodeIds.includes(node.id)))
}

function hasAcceptedMapWideUserDerivation(map, authority, seen = new Set()) {
  if (!authority || seen.has(authority.id) || authority.status !== "accepted" || !scopeCoversFullMap(map, authority)
    || !["explicit", "derived", "inherited"].includes(authority.kind)) return false
  if (authority.role === "user-authorization") return true
  if (authority.role !== "derived-decision" || !Array.isArray(authority.derivedFromAuthorityIds) || !authority.derivedFromAuthorityIds.length) return false
  const nextSeen = new Set(seen).add(authority.id)
  return authority.derivedFromAuthorityIds.every(id => hasAcceptedMapWideUserDerivation(map, map.authorities.find(row => row.id === id), nextSeen))
}

function insertManagedSection(existing, placement, section) {
  return existing.bytes.subarray(0, placement.offset).toString("utf8") + section + existing.bytes.subarray(placement.offset).toString("utf8")
}

function generatedPlan(snapshot, descriptor, body) {
  const expectedSource = productSourceBinding(snapshot), existing = readBytes(descriptor.path)
  if (existing) {
    const binding = expectedGeneratedBinding(descriptor, existing)
    if (!binding || binding.projectId !== expectedSource.projectId || binding.mapId !== expectedSource.mapId) fail("AUTHORITY_CONFLICT", descriptor.path, "Existing projection has no intact generated-content and canonical-owner binding")
  }
  return { descriptor, expectedSource, content: body, expectedFileHash: existing ? bytesHash(existing) : null,
    expectedManagedHash: null, outsideManagedHash: null }
}

const sourceComment = source => `<!-- desyium:projection-source ${JSON.stringify(source)} -->`
const boundText = (source, body) => `${sourceComment(source)}\n<!-- desyium:projection-content ${hashProductValue({ source, content: body })} -->\n${body}`

/** Render readable complete desired contracts, boundaries and separately recorded realization. */
export function renderProductMaster(snapshot) {
  const source = productSourceBinding(snapshot), { map, realization } = snapshot
  const lines = ["# Master product specification", "", map.purpose, "", bindingText(source),
    `Base map revision: ${map.baseRevision ?? "initial"}`, "", "## Current change", "", "```json", JSON.stringify(map.change, null, 2), "```", ""]
  for (const node of map.nodes) {
    lines.push(`## ${node.title} (${node.id})`, "", `Desired revision ${node.contractRevision}; ${node.status}; ${node.lifecycle}.`,
      `Parent: ${node.parentId ?? "root"}`, `Purpose: ${node.purpose}`, `Outcome: ${node.outcome}`, `Scope: ${node.scope}`,
      `Sources: ${node.sourceIds.join(", ") || "none"}`, `Authorities: ${node.authorityIds.join(", ") || "none"}`,
      `Inherited constraints: ${node.inheritedConstraintIds.join(", ") || "none"}`, `Open decisions: ${node.openDecisionIds.join(", ") || "none"}`,
      `Retirement and successors: ${node.retirement === null ? "none" : JSON.stringify(node.retirement)}`, "")
    for (const [area, contract] of Object.entries(node.contract)) {
      lines.push(`### ${area}`, "")
      if (contract.applicability === "not-applicable") lines.push(`Not applicable: ${contract.reason}`, "")
      else if (contract.applicability === "inherited") lines.push(`Inherited owner: ${JSON.stringify(contract.ownerRef)}`, `Resolved hash: ${contract.resolvedHash}`, "")
      else lines.push("```json", JSON.stringify(contract.value, null, 2), "```", "")
    }
    lines.push("### Realization and remaining difference", "", "```json", JSON.stringify(realization.records.filter(row => row.nodeId === node.id), null, 2), "```", "")
  }
  for (const [heading, value] of [["Requirements and original-source coverage", { requirements: map.requirements, sourceItems: map.sourceItems, sourceCoverage: map.sourceCoverage }],
    ["Relationships and global constraints", { edges: map.edges, globalConstraints: map.globalConstraints }],
    ["Source and authority provenance", { sources: map.sources, authorities: map.authorities }],
    ["Decisions and rejected alternatives", map.decisions], ["Observed realization evidence", realization.evidence]]) {
    lines.push(`## ${heading}`, "", "```json", JSON.stringify(value, null, 2), "```", "")
  }
  return generatedPlan(snapshot, descriptorFor(snapshot, "master"), boundText(source, lines.join("\n")))
}

function wrapVisual(value, width = 105) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  const words = text.split(/\s+/), lines = [], line = []
  for (const word of words) {
    if (line.join(" ").length + word.length + 1 > width && line.length) { lines.push(line.join(" ")); line.length = 0 }
    if (word.length > width) { if (line.length) { lines.push(line.join(" ")); line.length = 0 }; for (let offset = 0; offset < word.length; offset += width) lines.push(word.slice(offset, offset + width)) }
    else line.push(word)
  }
  if (line.length) lines.push(line.join(" "))
  return lines.length ? lines : ["No recorded facts"]
}

function visualRows(snapshot, kind) {
  const { map } = snapshot
  if (kind === "capabilities") {
    const rows = [], visited = new Set()
    const visit = (node, depth) => {
      if (visited.has(node.id)) return
      visited.add(node.id)
      rows.push({ id: node.id, depth, title: `${node.title} · ${node.id}`,
        details: [`Depth ${depth}; parent ${node.parentId ?? "root"}; desired revision ${node.contractRevision}; ${node.lifecycle}/${node.status}`, node.purpose, `Outcome: ${node.outcome}`] })
      for (const child of map.nodes.filter(row => row.parentId === node.id)) visit(child, depth + 1)
    }
    for (const root of map.nodes.filter(node => node.parentId === null)) visit(root, 0)
    for (const node of map.nodes) if (!visited.has(node.id)) visit(node, 0)
    return rows
  }
  if (kind === "dependencies") return map.edges.map(edge => ({ id: edge.id, title: `${edge.from} → ${edge.to} · ${edge.kind}`,
    details: [`Interface ${edge.interfaceId ?? "none"}; affected sections ${edge.affectedSections.join(", ")}`, edge.rationale] }))
  const areas = kind === "workflows" ? ["workflow", "businessLogic", "states", "datesSchedules"] : ["pageNavigation", "layout", "controls", "components"]
  return map.nodes.map(node => ({ id: node.id, title: `${node.title} · ${node.id}`, details: areas.map(area => {
    const value = node.contract[area]
    return `${area}: ${value?.applicability === "required" ? JSON.stringify(value.value)
      : value?.applicability === "inherited" ? `inherited ${JSON.stringify(value.ownerRef)}; hash ${value.resolvedHash}` : `not applicable: ${value?.reason ?? "undeclared"}`}`
  }) }))
}

function renderVisual(snapshot, descriptor) {
  const source = productSourceBinding(snapshot), rows = visualRows(snapshot, descriptor.id)
  const laidOut = rows.map(row => ({ ...row, lines: row.details.flatMap(value => wrapVisual(value)) }))
  const height = 126 + laidOut.reduce((sum, row) => sum + 65 + row.lines.length * 18, 0)
  const svg = [`<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="${height}" viewBox="0 0 1120 ${height}" role="img">`,
    `<metadata>${escapeXml(JSON.stringify({ sourceBinding: source, projectionId: descriptor.id, readOnly: true }))}</metadata>`,
    `<title>${escapeXml(descriptor.id)}: ${escapeXml(snapshot.map.purpose)}</title>`,
    "<style>text{font-family:Arial,sans-serif;fill:#152333} .title{font-size:22px;font-weight:bold} .row{font-size:16px;font-weight:bold} .detail{font-size:13px}</style>",
    `<rect width="1120" height="${height}" fill="#f5f7fa"/>`, `<text x="24" y="34" class="title">${escapeXml(descriptor.id)} · ${escapeXml(source.mapId)} revision ${source.mapRevision}</text>`,
    `<text x="24" y="57" class="detail">${escapeXml(`Project ${source.projectId}; realization revision ${source.realizationRevision}. Full owned facts: STRUCTURE.json`)}</text>`]
  let top = 82
  if (!rows.length) svg.push(`<text x="24" y="101" class="detail">No applicable ${escapeXml(descriptor.id)} are recorded.</text>`)
  for (const row of laidOut) {
    const rowHeight = 47 + row.lines.length * 18
    const indent = Math.min(row.depth ?? 0, 7) * 18
    svg.push(`<g id="${escapeXml(row.id)}" data-depth="${row.depth ?? 0}"><rect x="${20 + indent}" y="${top}" width="${1080 - indent}" height="${rowHeight}" rx="5" fill="#fff" stroke="#c7d2df"/>`,
      `<text x="${34 + indent}" y="${top + 24}" class="row">${escapeXml(row.title)}</text>`)
    for (let index = 0; index < row.lines.length; index++) svg.push(`<text x="${34 + indent}" y="${top + 46 + index * 18}" class="detail">${escapeXml(row.lines[index])}</text>`)
    svg.push("</g>"); top += rowHeight + 18
  }
  svg.push("</svg>\n")
  const content = svg.join("\n"), metadataFacts = { sourceBinding: source, projectionId: descriptor.id, readOnly: true }
  const contentHash = hashProductValue({ metadata: metadataFacts, content: content.replace(/<metadata>[\s\S]*?<\/metadata>/, "") })
  const metadata = JSON.stringify({ ...metadataFacts, contentHash })
  return generatedPlan(snapshot, descriptor, content.replace(/<metadata>[\s\S]*?<\/metadata>/, `<metadata>${escapeXml(metadata)}</metadata>`))
}

function structuredContent(value) {
  return `${JSON.stringify({ ...value, contentHash: hashProductValue(value) }, null, 2)}\n`
}

function renderStructurePlan(snapshot, descriptor) {
  const structure = { schemaVersion: 1, readOnly: true, sourceBinding: productSourceBinding(snapshot), authority: snapshot.authority,
    map: snapshot.map, realization: snapshot.realization, independentReviewIds: snapshot.publication?.independentReviewIds ?? [],
    projectionInventory: projectionInventory(snapshot) }
  return generatedPlan(snapshot, descriptor, structuredContent(structure))
}

/** Complete machine structure and four static projections are always included. */
export function renderProductStructure(snapshot) {
  return [renderStructurePlan(snapshot, descriptorFor(snapshot, "structure")),
    ...["capabilities", "dependencies", "workflows", "page-anatomy"].map(id => renderVisual(snapshot, descriptorFor(snapshot, id)))]
}

// endregion PROJECTION RENDERING

// =============================================================================
// region PROJECTION COMMIT AND RECOVERY
// =============================================================================

function resultFor(descriptor, expectedSource, status, outputHash = null, issues = []) {
  return { id: descriptor.id, path: descriptor.path, required: descriptor.required, expectedSource, status, outputHash, issues }
}

function expectedGeneratedBinding(descriptor, bytes) {
  const text = exactUtf8(bytes, descriptor.path).text
  if (descriptor.kind === "structure" || descriptor.kind === "snapshot") {
    const { contentHash, ...content } = JSON.parse(text)
    if (!contentHash || hashProductValue(content) !== contentHash) fail("AUTHORITY_CONFLICT", descriptor.path, "Generated structure content was changed outside its supported writer")
    return content.sourceBinding
  }
  if (descriptor.kind === "visual") {
    const matched = text.match(/<metadata>([\s\S]*?)<\/metadata>/)
    if (!matched) return null
    const { contentHash, ...metadata } = JSON.parse(matched[1].replaceAll("&quot;", '"').replaceAll("&gt;", ">").replaceAll("&lt;", "<").replaceAll("&amp;", "&"))
    if (!contentHash || contentHash !== hashProductValue({ metadata, content: text.replace(/<metadata>[\s\S]*?<\/metadata>/, "") })) fail("AUTHORITY_CONFLICT", descriptor.path, "Generated visual content was changed outside its supported writer")
    return metadata.sourceBinding
  }
  if (descriptor.kind === "memory") return parseManaged(text, descriptor)?.metadata.source ?? null
  const matched = text.match(/<!-- desyium:projection-source (.*?) -->/)
  const content = text.match(/^<!-- desyium:projection-source .*? -->\n<!-- desyium:projection-content ([a-f0-9]{64}) -->\n([\s\S]*)$/)
  if (matched && (!content || hashProductValue({ source: JSON.parse(matched[1]), content: content[2] }) !== content[1])) fail("AUTHORITY_CONFLICT", descriptor.path, "Generated document content was changed outside its supported writer")
  return matched ? JSON.parse(matched[1]) : null
}

function recordedProjection(snapshot, id) {
  return snapshot.publication?.projections?.find(row => row.id === id) ?? null
}

export function inspectProductProjections(snapshot) {
  const source = productSourceBinding(snapshot)
  const results = projectionInventory(snapshot).map(descriptor => {
    if (descriptor.disabledReason) return resultFor(descriptor, source, "disabled", null, descriptor.required ? [issue("AUTHORITY_CONFLICT", descriptor.id, "Required projection is disabled")] : [])
    const bytes = readBytes(descriptor.path)
    if (!bytes) return resultFor(descriptor, source, "pending", null, [issue("MISSING_SOURCE", descriptor.path, "Projection file is absent")])
    const observedHash = bytesHash(bytes), recorded = recordedProjection(snapshot, descriptor.id)
    try {
      const binding = expectedGeneratedBinding(descriptor, bytes)
      if (!binding) return resultFor(descriptor, source, "conflict", observedHash, [issue("AUTHORITY_CONFLICT", descriptor.path, "Projection has no readable source binding")])
      if (!sourceEqual(binding, source)) return resultFor(descriptor, source, "pending", observedHash, [issue("STALE_INPUT", descriptor.path, "Projection source binding is older or different from canonical truth")])
      if (!recorded || recorded.status !== "current" || !sourceEqual(recorded.expectedSource, source)) return resultFor(descriptor, source, "pending", observedHash, [issue("STALE_INPUT", descriptor.path, "Projection success has not been recorded against current canonical truth")])
      if (recorded.outputHash !== observedHash) return resultFor(descriptor, source, "conflict", observedHash, [issue("AUTHORITY_CONFLICT", descriptor.path, "Projection bytes changed after the recorded supported write")])
      return resultFor(descriptor, source, "current", observedHash)
    } catch (error) { return resultFor(descriptor, source, "conflict", observedHash, [issue(error.code ?? "AUTHORITY_CONFLICT", descriptor.path, error.message)]) }
  })
  return { source, results, status: results.some(row => row.required && row.status !== "current") ? "incomplete" : "current", blockers: results.flatMap(row => row.issues) }
}

function validateProjectionDestination(authority, snapshot, plan) {
  const declared = projectionInventory(snapshot).find(row => row.id === plan.descriptor?.id)
  if (!declared || declared.disabledReason || !samePath(declared.path, plan.descriptor.path)
    || declared.kind !== plan.descriptor.kind || declared.required !== plan.descriptor.required) fail("AUTHORITY_CONFLICT", plan.descriptor?.path ?? "projection", "Projection destination is not its declared enabled owner")
  if (!isAbsolute(declared.path)) fail("AUTHORITY_CONFLICT", declared.path, "Projection destination must be absolute")
  if (existsSync(declared.path) && lstatSync(declared.path).isSymbolicLink()) fail("AUTHORITY_CONFLICT", declared.path, "Projection destination is a symbolic link")
  if (!["memory", "capsule", "snapshot"].includes(declared.kind)
    && !within(canonicalPath(authority.authorityRoot), canonicalPath(dirname(declared.path)))) fail("AUTHORITY_CONFLICT", declared.path, "Generated projection escapes canonical authority")
  return declared
}

function compareWholeFile(plan, snapshot) {
  const current = readBytes(plan.descriptor.path), hash = current === null ? null : bytesHash(current)
  if (hash !== plan.expectedFileHash) fail("STALE_INPUT", plan.descriptor.path, "Whole-file content changed since rendering; preserve manual edits and render a fresh plan")
  if (plan.descriptor.kind === "memory" && current !== null) {
    const managed = parseManaged(exactUtf8(current, plan.descriptor.path).text, plan.descriptor)
    if (!managed && plan.memoryPlacement) {
      validateMemoryPlacement(snapshot, plan.memoryPlacement, exactUtf8(current, plan.descriptor.path), plan.descriptor)
      const replacement = parseManaged(plan.content, plan.descriptor)
      if (!replacement || bytesHash(Buffer.from(replacement.before + replacement.after)) !== plan.outsideManagedHash
        || replacement.before !== current.subarray(0, plan.memoryPlacement.offset).toString("utf8")
        || replacement.after !== current.subarray(plan.memoryPlacement.offset).toString("utf8")) fail("AUTHORITY_CONFLICT", plan.descriptor.path, "Adoption placement would change manual memory bytes")
      return
    }
    if (!managed || managed.metadata.managedHash !== plan.expectedManagedHash) fail("AUTHORITY_CONFLICT", plan.descriptor.path, "Managed-memory baseline does not match its projection plan")
    if (bytesHash(Buffer.from(managed.before + managed.after)) !== plan.outsideManagedHash) fail("AUTHORITY_CONFLICT", plan.descriptor.path, "Manual bytes outside managed memory do not match the preservation plan")
    const replacement = parseManaged(plan.content, plan.descriptor)
    if (!replacement || replacement.before !== managed.before || replacement.after !== managed.after) fail("AUTHORITY_CONFLICT", plan.descriptor.path, "Projection replacement would change unowned memory bytes")
  }
}

/** Supported writers coordinate by destination lock and whole-file CAS; noncooperating writes remain outside that boundary. */
export function commitProductProjection(authority, plan, { expectedMapRevision } = {}) {
  const source = plan.expectedSource, descriptor = plan.descriptor
  let lock = null, temporary = null
  try {
    const snapshot = readProductMap(authority)
    if (snapshot.map.revision !== expectedMapRevision || !sourceEqual(productSourceBinding(snapshot), source)) fail("STALE_INPUT", descriptor.path, "Canonical projection source changed after rendering")
    validateProjectionDestination(authority, snapshot, plan)
    mkdirSync(dirname(descriptor.path), { recursive: true })
    try { lock = openSync(`${descriptor.path}.lock`, "wx", 0o600) }
    catch (error) { if (error.code === "EEXIST") fail("PUBLICATION_CONFLICT", descriptor.path, "Another supported writer holds this projection lock; its age does not authorize removal"); throw error }
    compareWholeFile(plan, snapshot)
    if (!sourceEqual(expectedGeneratedBinding(descriptor, Buffer.from(plan.content)), source)) fail("AUTHORITY_CONFLICT", descriptor.path, "Rendered projection is not bound to its declared canonical source")
    const rendered = renderConfiguredProjection({ ...snapshot, memoryPlacement: plan.memoryPlacement }, descriptor)
    if (!rendered || rendered.content !== plan.content) fail("AUTHORITY_CONFLICT", descriptor.path, "Projection content differs from its canonical renderer")
    temporary = `${descriptor.path}.${randomUUID()}.tmp`
    writeFileSync(temporary, plan.content, { flag: "wx", mode: 0o600 })
    const current = readProductMap(authority)
    if (current.map.revision !== expectedMapRevision || !sourceEqual(productSourceBinding(current), source)) fail("STALE_INPUT", descriptor.path, "Canonical source changed before atomic projection replacement")
    compareWholeFile(plan, current)
    renameSync(temporary, descriptor.path); temporary = null
    return resultFor(descriptor, source, "current", bytesHash(Buffer.from(plan.content)))
  } catch (error) {
    const status = ["AUTHORITY_CONFLICT", "STALE_INPUT", "PUBLICATION_CONFLICT"].includes(error.code) ? "conflict" : "failed"
    return resultFor(descriptor, source, status, null, [issue(error.code ?? "MISSING_SOURCE", descriptor.path, error.message)])
  } finally {
    if (temporary && existsSync(temporary)) unlinkSync(temporary)
    if (lock !== null) { closeSync(lock); unlinkSync(`${descriptor.path}.lock`) }
  }
}

function renderConfiguredProjection(snapshot, descriptor) {
  if (descriptor.kind === "memory") return renderProductMemory(snapshot, readBytes(descriptor.path))
  if (descriptor.id === "master") return renderProductMaster(snapshot)
  if (descriptor.kind === "snapshot") return generatedPlan(snapshot, descriptor, structuredContent({ readOnly: true,
    sourceBinding: productSourceBinding(snapshot), authority: snapshot.authority, map: snapshot.map, realization: snapshot.realization }))
  if (descriptor.kind === "capsule") return generatedPlan(snapshot, descriptor, boundText(productSourceBinding(snapshot), `# Current product capsule\n\n${desiredMemory(snapshot)}\n`))
  if (descriptor.id === "structure") return renderStructurePlan(snapshot, descriptor)
  if (["capabilities", "dependencies", "workflows", "page-anatomy"].includes(descriptor.id)) return renderVisual(snapshot, descriptor)
  return null
}

/** Refresh all enabled declared projections, recording each success or debt separately. */
export function refreshProductProjections(authority, { expectedMapRevision, memoryPlacement = null } = {}) {
  const snapshot = { ...readProductMap(authority), memoryPlacement }, source = productSourceBinding(snapshot)
  if (snapshot.map.revision !== expectedMapRevision) fail("STALE_INPUT", "expectedMapRevision", "Canonical map changed before projection refresh")
  const results = []
  for (const descriptor of projectionInventory(snapshot)) {
    let result
    if (descriptor.disabledReason) result = resultFor(descriptor, source, "disabled")
    else {
      try {
        const plan = renderConfiguredProjection(snapshot, descriptor)
        if (!plan) fail("MISSING_SOURCE", descriptor.path, "No supported renderer owns this configured projection")
        result = commitProductProjection(authority, plan, { expectedMapRevision })
      } catch (error) { result = resultFor(descriptor, source, error.code === "AUTHORITY_CONFLICT" ? "conflict" : "failed", null, [issue(error.code ?? "MISSING_SOURCE", descriptor.path, error.message)]) }
    }
    if (snapshot.publication?.id) {
      try { recordProjectionResult(authority, snapshot.publication.id, result) }
      catch (error) { result = { ...result, status: "failed", issues: [...result.issues, issue(error.code ?? "PUBLICATION_CONFLICT", descriptor.id, `Projection result was not recorded: ${error.message}`)] } }
    } else result = { ...result, status: "failed", issues: [...result.issues, issue("PUBLICATION_CONFLICT", descriptor.id, "Canonical publication record is missing; projection success cannot be accepted")] }
    results.push(result)
  }
  return { source, results, status: results.some(row => row.required && row.status !== "current") ? "incomplete" : "current", blockers: results.flatMap(row => row.issues) }
}

// endregion PROJECTION COMMIT AND RECOVERY
