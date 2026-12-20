// =============================================================================
// region OBSERVED TOKEN CALIBRATION
// =============================================================================
//
// Context packets are sized before dispatch. Without a tokenizer the sizing
// counts one token per UTF-8 byte, a ceiling that holds for any text but
// overstates English and JSON by roughly three times. A single map node whose
// required sources were about 878 KB was refused as too large for a window it
// would have used about a third of, and a single node cannot be split further.
//
// Every dispatched invocation already records the bytes it sent and the
// tokens the client reported using. Those records give a measured ratio:
//
//   tokens in the first turn's prompt <= (input + cacheCreation + cacheRead) / numTurns
//
// because a print-mode conversation only grows from turn to turn, so its first
// prompt is never larger than the average prompt. That first prompt also holds
// the client's own system prompt and tools, which only makes the ratio larger
// (safer). The counter takes the WORST ratio across qualifying records, adds a
// margin, and never returns more than the byte ceiling. With too few records
// it returns null and sizing keeps the byte ceiling.
//
// What this does not do: it is not a tokenizer, so text unlike the calibrated
// records (dense code, non-Latin script) could tokenize worse than measured.
// The runner's final check measures the actual stdin with the same counter,
// and a packet that still overflows fails visibly at the client.
// =============================================================================

import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

export const CALIBRATION_DEFAULTS = Object.freeze({ client: "claude", transport: "claude-print-json", margin: 1.25, minSamples: 3, minBytes: 100000 })

// Responsibility: one record's upper bound on tokens per byte, or null when it cannot bound anything.
export function observedTokensPerByte(record, { client, transport, minBytes } = CALIBRATION_DEFAULTS) {
  if (!record || record.client !== client || record.transport !== transport || record.code !== 0) return null
  const bytes = record.stdinBytes, turns = record.numTurns, usage = record.usage
  if (!Number.isInteger(bytes) || bytes < minBytes || !Number.isInteger(turns) || turns < 1 || !usage) return null
  const parts = [usage.input, usage.cacheCreation, usage.cacheRead]
  if (!parts.every(value => Number.isFinite(value) && value >= 0)) return null
  const perTurn = (parts[0] + parts[1] + parts[2]) / turns
  return perTurn > 0 ? perTurn / bytes : null
}

// Responsibility: a measureTokens function calibrated from recorded invocations under root, or null.
export function calibratedTokenCounter(root, options = {}) {
  const settings = { ...CALIBRATION_DEFAULTS, ...options }
  if (!(settings.margin >= 1)) throw new Error("CONTEXT_INSUFFICIENT: calibration margin must be at least 1")
  const dir = join(root, ".desyium", "question-workflow", "invocations")
  if (!existsSync(dir)) return null
  const samples = []
  for (const name of readdirSync(dir).filter(file => file.endsWith(".json")).sort()) {
    let record
    try { record = JSON.parse(readFileSync(join(dir, name), "utf8")) } catch { continue }
    if (settings.phase && record.phase !== settings.phase) continue
    const ratio = observedTokensPerByte(record, settings)
    if (ratio !== null) samples.push({ sessionId: record.sessionId ?? name, ratio })
  }
  if (samples.length < settings.minSamples) return null
  const worst = samples.reduce((max, row) => row.ratio > max.ratio ? row : max)
  const factor = Math.min(1, worst.ratio * settings.margin)
  const accuracy = `worst of ${samples.length} recorded ${settings.phase ?? "any-phase"} invocations of at least ${settings.minBytes} bytes: ${worst.ratio.toFixed(4)} tokens per byte (${worst.sessionId}), times ${settings.margin} margin, capped at one per byte`
  const counter = text => ({ tokens: Math.ceil(Buffer.byteLength(text, "utf8") * factor), method: "observed-calibration", accuracy })
  counter.calibration = { samples: samples.length, worstRatio: worst.ratio, worstSession: worst.sessionId, margin: settings.margin, factor }
  return counter
}
