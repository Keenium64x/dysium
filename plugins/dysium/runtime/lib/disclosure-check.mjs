import { readdir, readFile } from "node:fs/promises"
import { extname, isAbsolute, relative, resolve } from "node:path"
import { exists } from "./io.mjs"

// =============================================================================
// region DISCLOSURE TOKEN CHECK
// =============================================================================

// Reads the built output a visitor is actually sent and fails when any of the
// project's prohibited tokens (client names, hostnames, internal codenames)
// appears in it. Source is not read: a name can reach a page through data, a
// bundled fixture or a source map without ever being typed into a template.
//
// The list is declared in desyium.config.json `disclosure`:
//   { "output": "dist", "tokensFile": "<path>", "tokens": [] }
// tokensFile may sit outside the repository and should, because a committed
// list of client names is itself the disclosure. Reports never repeat a
// token; they name the file, the line and the list entry's number.

const TEXT = new Set([".html", ".htm", ".js", ".mjs", ".cjs", ".css", ".json", ".xml", ".txt", ".map", ".svg", ".webmanifest", ".md"])

const walk = async (dir) => {
  const out = []
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const path = resolve(dir, entry.name)
    if (entry.isDirectory()) out.push(...await walk(path))
    else if (TEXT.has(extname(entry.name).toLowerCase())) out.push(path)
  }
  return out
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

// A token that starts or ends with a word character only matches at a word
// boundary there, so "Acme" does not fire inside "Acmeology". Whitespace in a
// token matches any run of whitespace, because HTML reflows it.
const tokenPattern = (token) => {
  const body = token.trim().split(/\s+/).map(escapeRegex).join("\\s+")
  return new RegExp(`${/^\w/.test(token.trim()) ? "\\b" : ""}${body}${/\w$/.test(token.trim()) ? "\\b" : ""}`, "i")
}

const readTokens = async (projectRoot, declared) => {
  const tokens = [...(declared.tokens ?? [])]
  if (declared.tokensFile) {
    const path = isAbsolute(declared.tokensFile) ? declared.tokensFile : resolve(projectRoot, declared.tokensFile)
    const text = await readFile(path, "utf8").catch(() => null)
    if (text === null) return { error: `cannot read disclosure.tokensFile ${path}` }
    tokens.push(...text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#")))
  }
  return { tokens: tokens.map((token) => `${token}`.trim()).filter(Boolean) }
}

export const checkDisclosure = async ({ projectRoot, config = {} }) => {
  const declared = config.disclosure
  if (!declared) return { declared: false, ok: true, reason: "no disclosure list declared in desyium.config.json" }
  const root = resolve(projectRoot)
  const { tokens, error } = await readTokens(root, declared)
  if (error) return { declared: true, ok: false, reason: error, violations: [] }
  if (!tokens.length) return { declared: true, ok: false, reason: "the disclosure list is empty, so nothing was checked", violations: [] }
  const output = resolve(root, declared.output ?? "dist")
  if (!await exists(output)) return { declared: true, ok: false, tokens: tokens.length, reason: `no built output at ${relative(root, output) || "."}; build first, the check reads what is shipped`, violations: [] }
  const patterns = tokens.map(tokenPattern)
  const files = await walk(output)
  const violations = []
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split(/\r?\n/)
    lines.forEach((line, index) => {
      patterns.forEach((pattern, tokenIndex) => {
        if (pattern.test(line)) violations.push({ file: relative(root, file).split("\\").join("/"), line: index + 1, token: tokenIndex + 1 })
      })
    })
  }
  return { declared: true, ok: violations.length === 0, tokens: tokens.length, output: relative(root, output) || ".", filesChecked: files.length, violations }
}

// One doctor row. An undeclared list is reported rather than failed, because
// not every project has anything to withhold; production acceptance asks for
// the list to be declared or its absence stated.
export const disclosureDoctorCheck = async ({ projectRoot, config }) => {
  const report = await checkDisclosure({ projectRoot, config })
  if (!report.declared) return { name: "disclosure tokens", valid: true, reported: true, detail: `${report.reason}; declare disclosure.tokensFile to check built output for client names and internals` }
  const detail = report.reason
    ?? (report.violations.length
      ? `${report.violations.length} prohibited token hit(s) in ${report.output}: ${report.violations.slice(0, 6).map((row) => `${row.file}:${row.line} (list entry ${row.token})`).join(", ")}`
      : `${report.tokens} token(s) absent from ${report.filesChecked} built file(s) in ${report.output}`)
  return { name: "disclosure tokens", valid: report.ok, detail }
}

// endregion DISCLOSURE TOKEN CHECK
