import { readFile, realpath } from "node:fs/promises"
import { resolve, relative, isAbsolute } from "node:path"
import { createHash } from "node:crypto"
import { spawn } from "node:child_process"
import { isDeepStrictEqual } from "node:util"

// =============================================================================
// region COLLECTED BEHAVIOR PROOF
// =============================================================================

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const requireThat = (condition, message) => { if (!condition) throw new Error(message) }
const text = value => typeof value === "string" && value.trim().length > 0
const exactPath = value => text(value) && !isAbsolute(value) && !value.includes("\\") && !value.split("/").includes("..") && !/[\*?]/.test(value) && value !== "."

export function validateOutcomeContract(contract) {
  requireThat(/^[a-z][a-z0-9-]*$/.test(contract?.id ?? ""), "Outcome needs an id")
  requireThat(Array.isArray(contract.requirements) && contract.requirements.length > 0 && contract.requirements.every(text), "Outcome must name requirements")
  requireThat(text(contract.action) && text(contract.expectedBehavior), "Outcome needs the user action and resulting behavior")
  requireThat(contract.probe?.runtime === "node" && exactPath(contract.probe.script), "Use a project-relative registered Node probe")
  requireThat(contract.probe.script.startsWith(".desyium/probes/") && contract.probe.script.endsWith(".mjs"), "Probe belongs in .desyium/probes and must be a Node module")
  requireThat(Array.isArray(contract.watchedFiles) && contract.watchedFiles.length > 0 && contract.watchedFiles.every(exactPath), "Outcome must fingerprint exact implementation files")
  requireThat(Array.isArray(contract.assertions) && contract.assertions.length > 0, "Outcome needs measured assertions")
  const ids = new Set()
  for (const assertion of contract.assertions) {
    requireThat(text(assertion.id) && !ids.has(assertion.id), "Outcome assertion ids must be unique")
    ids.add(assertion.id)
    requireThat(/^\/(?:[^~]|~[01])*$/.test(assertion.pointer), "Assertion needs a JSON pointer into observed output")
    requireThat(Object.hasOwn(assertion, "equals"), "Assertion needs its expected value before execution")
    requireThat(assertion.equals !== undefined, "Undefined is not an observable JSON expectation")
  }
  return true
}

async function inside(root, file) {
  const base = await realpath(root), path = await realpath(resolve(base, file))
  const local = relative(base, path)
  requireThat(!isAbsolute(local) && local !== ".." && !local.startsWith("../"), "Proof path escapes project root")
  return path
}

export async function outcomeSourceFingerprint(root, contract) {
  validateOutcomeContract(contract)
  const entries = []
  for (const file of [...new Set([contract.probe.script, ...contract.watchedFiles])].sort()) {
    entries.push([file, createHash("sha256").update(await readFile(await inside(root, file))).digest("hex")])
  }
  return digest(entries)
}

function observedAt(output, pointer) {
  let current = output
  for (const key of pointer.slice(1).split("/").map(part => part.replaceAll("~1", "/").replaceAll("~0", "~"))) {
    requireThat(current !== null && typeof current === "object" && Object.hasOwn(current, key), `Probe did not observe ${pointer}`)
    current = current[key]
  }
  return current
}

export function evaluateOutcomeObservations(contract, observed) {
  validateOutcomeContract(contract)
  return contract.assertions.map(assertion => {
    const actual = observedAt(observed, assertion.pointer)
    return { id: assertion.id, pointer: assertion.pointer, expected: assertion.equals, actual, passed: isDeepStrictEqual(actual, assertion.equals) }
  })
}

function runNodeProbe(script, root, timeoutMs) {
  return new Promise((resolveResult, reject) => {
    // Inherit no gateway, banking or application secret environment values.
    const environment = Object.fromEntries(["PATH", "LANG", "TZ", "SystemRoot", "WINDIR", "TMP", "TEMP"].filter(key => process.env[key]).map(key => [key, process.env[key]]))
    const child = spawn(process.execPath, [script], { cwd: root, env: environment, shell: false, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = "", oversized = false
    const timeout = setTimeout(() => child.kill("SIGTERM"), timeoutMs)
    child.stdout.on("data", chunk => { stdout += chunk.toString(); if (stdout.length > 1024 * 1024) { oversized = true; child.kill("SIGTERM") } })
    child.stderr.resume()
    child.on("error", error => { clearTimeout(timeout); reject(error) })
    child.on("close", (code, signal) => { clearTimeout(timeout); resolveResult({ code, signal, stdout, oversized }) })
  })
}

export async function collectOutcomeProof(root, contract, { timeoutMs = 30000 } = {}) {
  requireThat(Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60000, "Probe timeout must be 1..60000 ms")
  const before = await outcomeSourceFingerprint(root, contract)
  const script = await inside(root, contract.probe.script)
  const startedAt = new Date().toISOString()
  const result = await runNodeProbe(script, root, timeoutMs)
  requireThat(result.code === 0 && !result.oversized, `Outcome probe failed (${result.code ?? result.signal}); no passing proof recorded`)
  let observed
  try { observed = JSON.parse(result.stdout) } catch { throw new Error("Outcome probe must emit one JSON observation; existence or success text is not behavior proof") }
  if (contract.target) requireThat(observed.target === contract.target, "Probe observed a different target from the user's expected route")
  const after = await outcomeSourceFingerprint(root, contract)
  requireThat(before === after, "Implementation changed during proof; collect again against a stable build")
  const assertions = evaluateOutcomeObservations(contract, observed)
  return { schemaVersion: 1, outcomeId: contract.id, producer: "desyium-outcome-collector", contractFingerprint: digest(contract), sourceFingerprint: after,
    startedAt, finishedAt: new Date().toISOString(), target: contract.target ?? null, assertions, passed: assertions.every(row => row.passed),
    limitation: "The registered probe must be reviewed for correctness and safe isolation. This runs code, not a security sandbox or independent semantic judgement." }
}

export function assertCurrentOutcomeProof(contract, receipt, fingerprint) {
  validateOutcomeContract(contract)
  requireThat(receipt?.schemaVersion === 1 && receipt.outcomeId === contract.id && receipt.producer === "desyium-outcome-collector", "A collected outcome receipt is required")
  requireThat(receipt.contractFingerprint === digest(contract) && receipt.sourceFingerprint === fingerprint, "Outcome proof is stale or belongs to another contract/build")
  requireThat(isDeepStrictEqual(receipt.target, contract.target ?? null), "Outcome proof target differs from the expected user route")
  requireThat(receipt.assertions?.length === contract.assertions.length, "Outcome receipt dropped an assertion")
  for (const assertion of contract.assertions) {
    const result = receipt.assertions.find(row => row.id === assertion.id)
    requireThat(result && result.pointer === assertion.pointer && isDeepStrictEqual(result.expected, assertion.equals) && isDeepStrictEqual(result.actual, assertion.equals), `Outcome assertion ${assertion.id} is unproven`)
  }
  return true
}

// endregion COLLECTED BEHAVIOR PROOF
