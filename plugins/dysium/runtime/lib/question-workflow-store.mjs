import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync, existsSync } from "node:fs"
import { resolve, dirname } from "node:path"
import { randomUUID } from "node:crypto"
import { inspectProductBindingRequirement, assertRequiredProductBinding, resolveCurrentProductGuard, resolveProductCandidateGuard } from "./product-map-store.mjs"
import { readProductSource } from "./product-map-context.mjs"

// =============================================================================
// region WORKFLOW PERSISTENCE
// =============================================================================

export function questionWorkPath(root, workId) {
  if (!/^[a-z][a-z0-9-]{0,79}$/.test(workId) || workId === "active") throw new Error("Invalid or reserved work id")
  return resolve(root, ".desyium", "question-workflow", `${workId}.json`)
}

export function readQuestionWork(root, workId) {
  const work = JSON.parse(readFileSync(questionWorkPath(root, workId), "utf8"))
  if (work.schemaVersion !== 1 || work.id !== workId || resolve(work.projectRoot) !== resolve(root)) throw new Error("Work identity or project root mismatch")
  const actual = inspectProductBindingRequirement(root)
  return { ...work, ...(actual.required ? { productBindingRequirement: actual } : {}) }
}

export function resolveQuestionProductGuard(root, work, { binding = work.productBinding, readSource = readProductSource, historical = false } = {}) {
  if (!binding) throw new Error("INCOMPLETE_CONTRACT: adopted project needs deliberate product rebinding")
  const locatorPath = resolve(root, ".desyium", "project-authority.json")
  const manifestPath = resolve(root, ".desyium", "product-map", "manifest.json")
  if (!existsSync(locatorPath) && !existsSync(manifestPath)) throw new Error("MISSING_SOURCE: mapped authority locator needs deliberate restoration")
  const locator = existsSync(locatorPath) ? JSON.parse(readFileSync(locatorPath, "utf8")) : JSON.parse(readFileSync(manifestPath, "utf8")).authority
  const candidate = Object.values(work.packets ?? {}).find(packet => packet.productBinding?.id === binding.id)?.productCandidate
  const options = { readSource, ownedEffects: Object.values(work.ownedCodeEffects ?? {}).filter(row => row.bindingId === binding.id),
    carryForward: Object.values(work.productCarryForwards ?? {}).find(row => row.bindingId === binding.id && row.toMapRevision !== row.fromMapRevision) ?? null }
  const observedBinding = historical ? { ...binding, reads: binding.reads.filter(ref => !["code", "evidence"].includes(ref.kind)) } : binding
  return candidate ? resolveProductCandidateGuard(locator, { mapId: candidate.mapId, revision: candidate.revision, semanticHash: candidate.semanticHash, changeId: candidate.changeId }, observedBinding, options)
    : resolveCurrentProductGuard(locator, observedBinding, options)
}

// The first refusal a dispatch meets, without resolving any product guard, so
// `plan ready` can hold a work that dispatch would refuse instead of listing it
// as runnable (DYI-a4253ad4235a). questionProductBoundary throws the same text.
const UNBOUND_ADOPTED = "INCOMPLETE_CONTRACT: adopted project needs deliberate product rebinding"
export function dispatchHold(root, work, binding = work.productBinding) {
  const actual = inspectProductBindingRequirement(root)
  const requirement = actual.required ? actual : work.productBindingRequirement ?? actual
  return requirement.required && !binding ? UNBOUND_ADOPTED : null
}

export function questionProductBoundary(root, work, { boundary = "dispatch", binding = work.productBinding, productGuard = null, readSource = readProductSource } = {}) {
  const actual = inspectProductBindingRequirement(root)
  const requirement = actual.required ? actual : work.productBindingRequirement ?? actual
  if (requirement.required || binding) {
    if (!binding) throw new Error(UNBOUND_ADOPTED)
    if (!productGuard) productGuard = resolveQuestionProductGuard(root, work, { binding, readSource })
    assertRequiredProductBinding(requirement, { ...work, productBinding: binding }, { boundary, productGuard })
  }
  return { bindingRequirement: requirement, productGuard }
}

// A synced folder (a cloud drive under WSL) briefly holds a file it is uploading,
// and a rename onto it fails with EACCES or EPERM, sometimes EBUSY. Measured
// 2026-12-09 on a portfolio project: the PostToolUse hook's rename of the work
// record failed that way after the edit had applied, so the edit's effect was
// never recorded. The hold clears within a second or so, so the rename is
// retried a few times with a growing pause; any other failure, or a hold that
// outlasts the retries, still throws and leaves the previous file whole. The
// pause blocks the thread, which is what a synchronous writer needs; nothing
// waits on this process's event loop during it.
const TRANSIENT_RENAME = new Set(["EACCES", "EPERM", "EBUSY"])
const RENAME_RETRY_MS = [50, 100, 200, 400, 800]
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
export function writeAtomicJson(path, value, { rename = renameSync, retryMs = RENAME_RETRY_MS } = {}) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 })
    for (let attempt = 0; ; attempt += 1) {
      try { rename(temporary, path); break }
      catch (error) {
        if (!TRANSIENT_RENAME.has(error.code) || attempt >= retryMs.length) throw error
        pause(retryMs[attempt])
      }
    }
  } finally { if (existsSync(temporary)) unlinkSync(temporary) }
}

// A live lock is never guessed stale or removed by a competing writer.
// The wait is synchronous because updateQuestionWork is, and every caller
// relies on the read-transform-write happening in one exclusive step. The
// sleep is a child process, not Atomics.wait, so the event loop of the same
// process can still release a lock it holds (the test does exactly that).
const LOCK_WAIT_MS = 15000, LOCK_POLL_MS = 50
function acquireLock(lockPath) {
  const deadline = Date.now() + LOCK_WAIT_MS
  for (;;) {
    try { return openSync(lockPath, "wx", 0o600) }
    catch (error) {
      if (error.code !== "EEXIST" || Date.now() >= deadline) {
        if (error.code === "EEXIST") throw new Error(`Question work is locked by another writer for over ${LOCK_WAIT_MS / 1000}s (${lockPath}); a live lock is never removed by a competitor, so wait for it or inspect the holder`)
        throw error
      }
      execFileSync(process.execPath, ["-e", `setTimeout(() => {}, ${LOCK_POLL_MS})`], { stdio: "ignore" })
    }
  }
}

export function updateQuestionWork(root, workId, transform, { create = false } = {}) {
  const path = questionWorkPath(root, workId)
  mkdirSync(dirname(path), { recursive: true })
  const lockPath = `${path}.lock`
  // Workers run in parallel now, so two answers can land in the same second
  // and two dispatches can issue packets together. The lock used to throw
  // EEXIST on the first collision; the second of five concurrent dispatches
  // lost its packet to that on 2026-10-28. A live lock is still never guessed
  // stale or removed; the loser waits for it, briefly, then gives up by name.
  const descriptor = acquireLock(lockPath)
  try {
    if (create && existsSync(path)) throw new Error("Work already exists")
    const previous = create ? null : readQuestionWork(root, workId)
    // Keep the before-image outside a callback that may mutate its argument.
    const result = transform(previous === null ? null : structuredClone(previous))
    const next = result.work ?? result
    const actual = inspectProductBindingRequirement(root)
    const requirement = actual.required ? actual : previous?.productBindingRequirement
    if (requirement?.required) {
      next.productBindingRequirement = structuredClone(requirement)
      if (previous?.productBinding && !next.productBinding) throw new Error("INCOMPLETE_CONTRACT: a mapped work binding cannot be removed")
      for (const [id, packet] of Object.entries(previous?.packets ?? {})) if (packet.productBinding && JSON.stringify(next.packets?.[id]) !== JSON.stringify(packet)) throw new Error("STALE_INPUT: issued product packets are immutable; reissue with a new binding")
      for (const [id, answer] of Object.entries(previous?.answers ?? {})) if (answer.productBindingId && next.answers?.[id] && JSON.stringify(answer) !== JSON.stringify(next.answers[id])) throw new Error("STALE_INPUT: carried answers retain their original inputs and provenance")
      for (const [id, packet] of Object.entries(next.packets ?? {})) if (!previous?.packets?.[id] && ["build", "review"].includes(packet.question?.phase)) questionProductBoundary(root, next, { boundary: "dispatch", binding: packet.productBinding })
      for (const [id, answer] of Object.entries(next.answers ?? {})) if (!previous?.answers?.[id] && ["build", "review"].includes(next.packets?.[answer.packetId]?.question?.phase)) questionProductBoundary(root, next, { boundary: "answer", binding: next.packets[answer.packetId].productBinding })
    }
    writeAtomicJson(path, next)
    return result
  } finally { closeSync(descriptor); unlinkSync(lockPath) }
}

// endregion WORKFLOW PERSISTENCE
