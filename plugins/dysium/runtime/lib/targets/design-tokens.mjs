import { readFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { assetRoot } from "../paths.mjs"

// =============================================================================
// region STACK-FREE DESIGN TOKENS
// =============================================================================

// Every stack target reads the same resolved token set, so the design decided
// in CSS custom properties reaches Dart, plain CSS or anything else without a
// second source of truth. var(), clamp(), oklch() and color-mix() are resolved
// once here. A target never parses CSS. See STACK_TARGETS.md.

const ROOT_FONT_PX = 16

// Custom properties per selector block. The canonical file has :root and
// [data-theme="dark"]; a theme record overlays its own tokens on light.
export const parseCustomProperties = (css) => {
  const blocks = {}
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "")
  for (const [, selector, body] of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const key = selector.trim()
    blocks[key] ??= {}
    for (const [, name, value] of body.matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+);/g)) blocks[key][name] = value.trim()
  }
  return blocks
}

const resolveVars = (value, scope, depth = 0) => {
  if (depth > 20) throw new Error(`Token reference cycle at ${value}`)
  return value.replace(/var\((--[A-Za-z0-9-]+)(?:\s*,\s*([^)]+))?\)/g, (match, name, fallback) => {
    const next = scope[name] ?? fallback
    return next === undefined ? match : resolveVars(next, scope, depth + 1)
  })
}

// ---- lengths ---------------------------------------------------------------

const lengthPx = (token) => {
  const text = `${token}`.trim()
  if (text === "0") return 0
  const match = text.match(/^(-?[\d.]+)(rem|px|em)?$/)
  if (!match) return null
  const number = Number(match[1])
  return match[2] === "px" ? number : match[2] ? number * ROOT_FONT_PX : number
}

// Fluid values become their largest size: a native screen has no viewport
// interpolation, and the largest step is the designed reading size.
export const toPixels = (value) => {
  const text = `${value}`.trim()
  const clamp = text.match(/^clamp\(([^,]+),[^,]+,([^)]+)\)$/)
  if (clamp) return lengthPx(clamp[2])
  return lengthPx(text)
}

// ---- colours ---------------------------------------------------------------

const clamp01 = (value) => Math.min(1, Math.max(0, value))
const channel = (number) => Math.round(clamp01(number) * 255)

const linearToSrgb = (value) => value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055

// OKLCH to sRGB through OKLab and linear sRGB (Björn Ottosson's matrices).
const oklchToRgb = (l, c, h) => {
  const hue = (h * Math.PI) / 180
  const a = c * Math.cos(hue), b = c * Math.sin(hue)
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.2914855480 * b
  const [L, M, S] = [l_ ** 3, m_ ** 3, s_ ** 3]
  return [
    linearToSrgb(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    linearToSrgb(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    linearToSrgb(-0.0041960863 * L - 0.7034186147 * M + 1.7076147010 * S),
  ]
}

const srgbToLinear = (value) => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)

const rgbToOklch = ([r, g, b]) => {
  const [lr, lg, lb] = [r, g, b].map(srgbToLinear)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360]
}

const percentOrNumber = (text, scale = 1) => text.endsWith("%") ? Number(text.slice(0, -1)) / 100 : Number(text) / scale

// Returns { r, g, b, a } with 0-255 channels and 0-1 alpha, or null.
export const parseColor = (value) => {
  const text = `${value}`.trim().toLowerCase()
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 }
  if (text === "white") return { r: 255, g: 255, b: 255, a: 1 }
  if (text === "black") return { r: 0, g: 0, b: 0, a: 1 }
  const hex = text.match(/^#([0-9a-f]{3,8})$/)
  if (hex) {
    const digits = hex[1].length <= 4 ? [...hex[1]].map((d) => d + d).join("") : hex[1]
    const n = (i) => parseInt(digits.slice(i, i + 2), 16)
    return { r: n(0), g: n(2), b: n(4), a: digits.length === 8 ? n(6) / 255 : 1 }
  }
  const fn = text.match(/^(rgba?|oklch|color-mix)\((.*)\)$/)
  if (!fn) return null
  if (fn[1] === "color-mix") return mixColors(fn[2])
  const [main, alphaText] = fn[2].split("/").map((part) => part.trim())
  const parts = main.replace(/,/g, " ").split(/\s+/).filter(Boolean)
  const alpha = alphaText === undefined ? (parts[3] !== undefined ? percentOrNumber(parts[3]) : 1) : percentOrNumber(alphaText)
  if (fn[1] === "oklch") {
    const [r, g, b] = oklchToRgb(percentOrNumber(parts[0]), Number(parts[1]), Number(parts[2] ?? 0))
    return { r: channel(r), g: channel(g), b: channel(b), a: alpha }
  }
  return { r: Math.round(Number(parts[0])), g: Math.round(Number(parts[1])), b: Math.round(Number(parts[2])), a: alpha }
}

// color-mix(in oklch, A p%, B) mixes in OKLCH, as the canonical CSS does.
const mixColors = (body) => {
  const [, ...stops] = body.split(/,(?![^(]*\))/).map((part) => part.trim())
  const parsed = stops.map((stop) => {
    const match = stop.match(/^(.*?)(?:\s+([\d.]+)%)?$/)
    return { color: parseColor(match[1]), weight: match[2] === undefined ? null : Number(match[2]) / 100 }
  })
  if (parsed.length !== 2 || parsed.some((stop) => !stop.color)) return null
  const first = parsed[0].weight ?? (parsed[1].weight === null ? 0.5 : 1 - parsed[1].weight)
  const alpha = parsed[0].color.a * first + parsed[1].color.a * (1 - first)
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 }
  // CSS Color 5 mixes premultiplied by alpha, and a fully transparent colour has no hue
  // or chroma of its own: color-mix(in oklch, X 12%, transparent) is X at 12% opacity.
  const [a, b] = parsed.map((stop) => rgbToOklch([stop.color.r / 255, stop.color.g / 255, stop.color.b / 255]))
  const wa = parsed[0].color.a * first, wb = parsed[1].color.a * (1 - first)
  const lightness = (a[0] * wa + b[0] * wb) / alpha
  const chroma = (a[1] * wa + b[1] * wb) / alpha
  const hue = parsed[0].color.a === 0 ? b[2] : parsed[1].color.a === 0 ? a[2] : a[2] + ((((b[2] - a[2] + 540) % 360) - 180) * (1 - first))
  const [r, g, bl] = oklchToRgb(lightness, chroma, hue)
  return { r: channel(r), g: channel(g), b: channel(bl), a: alpha }
}

// ---- the token set ---------------------------------------------------------

const ROLE_PREFIX = "--theme-"
const pick = (scope, prefix) => Object.keys(scope).filter((name) => name.startsWith(prefix))

const resolveScheme = (scope) => {
  const colors = {}
  for (const name of pick(scope, ROLE_PREFIX)) {
    const color = parseColor(resolveVars(scope[name], scope))
    if (color) colors[name.slice(ROLE_PREFIX.length)] = color
  }
  return colors
}

const resolveScale = (scope, prefix) => Object.fromEntries(pick(scope, prefix)
  .map((name) => [name.slice(prefix.length), toPixels(resolveVars(scope[name], scope))])
  .filter(([, px]) => px !== null))

// A fluid token keeps its interpolation, so a target that knows its window width can
// size it exactly as a browser would: clamp(min, intercept + slope * width, max).
export const fluidOf = (value) => {
  const match = `${value}`.trim().match(/^clamp\(\s*([^,]+),\s*([-\d.]+)(rem|px)\s*\+\s*([-\d.]+)vw\s*,\s*([^)]+)\)$/)
  if (!match) return null
  const min = lengthPx(match[1]), max = lengthPx(match[5])
  const intercept = match[3] === "rem" ? Number(match[2]) * ROOT_FONT_PX : Number(match[2])
  return min === null || max === null ? null : { min, max, intercept, slope: Number(match[4]) / 100 }
}

const resolveFluid = (scope, prefix) => Object.fromEntries(pick(scope, prefix)
  .map((name) => [name.slice(prefix.length), fluidOf(resolveVars(scope[name], scope))])
  .filter(([, fluid]) => fluid !== null))

const firstFamily = (value) => `${value}`.split(",")[0].trim().replace(/^["']|["']$/g, "")

export const resolveDesignTokens = ({ css, theme = null }) => {
  const blocks = parseCustomProperties(css)
  const light = { ...(blocks[":root"] ?? {}), ...(theme?.tokens ?? {}) }
  // A theme that declares darkTokens owns its dark scheme; otherwise the canonical dark
  // defaults apply (they were written for no theme in particular).
  const dark = { ...light, ...(blocks['[data-theme="dark"]'] ?? {}), ...(theme?.darkTokens ?? {}) }
  // An overlay is resolved over the theme it belongs to, so its contrast is measured
  // against what it actually inherits. Its dark scheme exists only if it declares one.
  const overlays = Object.fromEntries((theme?.overlays ?? []).map((overlay) => [overlay.id, {
    light: resolveScheme({ ...light, ...(overlay.tokens ?? {}) }),
    dark: overlay.darkTokens ? resolveScheme({ ...dark, ...overlay.darkTokens }) : null,
  }]))
  const families = Object.fromEntries(pick(light, "--font-family-").map((name) => [name.slice("--font-family-".length), firstFamily(resolveVars(light[name], light))]))
  return {
    schemaVersion: 1,
    source: { canonical: "assets/styles/tokens.css", theme: theme?.id ?? null },
    color: { light: resolveScheme(light), dark: resolveScheme(dark), overlays },
    spacing: resolveScale(light, "--spacing-"),
    radius: { ...resolveScale(light, "--radius-"), ...Object.fromEntries(Object.entries(resolveScale(light, "--component-radius-")).map(([key, px]) => [`component-${key}`, px])) },
    fontSize: resolveScale(light, "--font-size-"),
    lineHeight: resolveScale(light, "--font-line-height-"),
    fontWeight: resolveScale(light, "--font-weight-"),
    fluid: { spacing: resolveFluid(light, "--spacing-"), fontSize: resolveFluid(light, "--font-size-") },
    fontFamily: Object.fromEntries(Object.entries(families).map(([key, family]) => [key, family === "TODO" ? null : family])),
  }
}

// ---- scheme quality ---------------------------------------------------------

const srgbChannel = (value) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
export const luminance = ({ r, g, b }) => 0.2126 * srgbChannel(r) + 0.7152 * srgbChannel(g) + 0.0722 * srgbChannel(b)
export const contrastRatio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }

/**
 * What makes a colour scheme unusable, measured: unreadable text, panels that cannot be
 * told apart from the window behind them, and a pure-black canvas. Found 2026-11-23, when
 * a generated dark scheme (#030201 canvas, panels 1% lighter) passed every other check.
 */
export const SCHEME_RULES = Object.freeze({ text: 7, textMuted: 4.5, onPrimary: 4.5, onError: 4.5, accentText: 4.5, control: 3, layer: 1.12, darkCanvasMinLuminance: 0.006 })
export const schemeViolations = (scheme, mode) => {
  const problems = []
  const need = (role) => { if (!scheme[role]) problems.push(`${mode}: ${role} is not defined`); return scheme[role] }
  const check = (label, a, b, min) => { if (a && b && contrastRatio(a, b) < min) problems.push(`${mode}: ${label} contrast ${contrastRatio(a, b).toFixed(2)} is under ${min}`) }
  const canvas = need("canvas"), raised = need("surface-raised"), text = need("text"), muted = need("text-muted")
  check("text on canvas", text, canvas, SCHEME_RULES.text)
  check("text on raised surface", text, raised, SCHEME_RULES.text)
  check("muted text on canvas", muted, canvas, SCHEME_RULES.textMuted)
  check("primary foreground on primary", scheme["primary-foreground"], need("primary"), SCHEME_RULES.onPrimary)
  check("error foreground on error", scheme["error-foreground"], scheme.error, SCHEME_RULES.onError)
  check("raised surface against canvas (layers must be visible)", raised, canvas, SCHEME_RULES.layer)
  // Accent text is text, and a control edge is a non-text boundary (WCAG 1.4.11).
  check("accent text on canvas", scheme["accent-text"], canvas, SCHEME_RULES.accentText)
  check("control border against the field", scheme["border-control"], scheme.field, SCHEME_RULES.control)
  check("control border against the canvas", scheme["border-control"], canvas, SCHEME_RULES.control)
  if (mode === "dark" && canvas && luminance(canvas) < SCHEME_RULES.darkCanvasMinLuminance) problems.push(`dark: canvas ${luminance(canvas).toFixed(4)} is near pure black; layered panels cannot read against it`)
  return problems
}
export const themeSchemeViolations = (tokens) => [...schemeViolations(tokens.color.light, "light"), ...schemeViolations(tokens.color.dark, "dark"), ...overlaySchemeViolations(tokens)]

/**
 * Each overlay's own schemes, measured separately: an overlay is applied by scope, so a
 * reader sees it whole. A check its theme already fails is the theme's problem and is
 * reported there, not once more for every overlay that inherits it.
 */
const checkOf = (problem) => problem.replace(/ [\d.]+ is under [\d.]+$/, "")
export const overlaySchemeViolations = (tokens) => {
  const inherited = new Set([...schemeViolations(tokens.color.light, "light"), ...schemeViolations(tokens.color.dark, "dark")].map(checkOf))
  return Object.entries(tokens.color.overlays ?? {}).flatMap(([id, schemes]) => [
    ...schemeViolations(schemes.light, "light"),
    ...(schemes.dark ? schemeViolations(schemes.dark, "dark") : []),
  ].filter((problem) => !inherited.has(checkOf(problem))).map((problem) => `overlay ${id} ${problem}`))
}

export const loadDesignTokens = async ({ theme = null } = {}) =>
  resolveDesignTokens({ css: await readFile(resolve(assetRoot, "styles/tokens.css"), "utf8"), theme })

// ---- the theme stylesheet ----------------------------------------------------

// One stylesheet for a theme, written by every CSS target (vue-vite sync and
// static-web emit). Each target used to render its own: vue-vite dropped the
// theme's darkTokens, so a dark mode the theme validated never rendered, and
// the two spelled the scope attribute differently. data-desyium-theme is the
// spelling the rest of the data-desyium-* attributes use; data-dysium-theme,
// which static-web wrote, is still matched so existing markup keeps working.
export const THEME_SCOPE_ATTRIBUTE = "data-desyium-theme"
export const LEGACY_THEME_SCOPE_ATTRIBUTES = Object.freeze(["data-dysium-theme"])
const DARK_SCOPE = '[data-theme="dark"]'

let canonicalBlocks = null
const canonicalScope = (mode) => {
  canonicalBlocks ??= parseCustomProperties(readFileSync(resolve(assetRoot, "styles/tokens.css"), "utf8"))
  return mode === "dark" ? { ...canonicalBlocks[":root"], ...canonicalBlocks[DARK_SCOPE] } : canonicalBlocks[":root"]
}

/** The canonical roles computed from other roles, with the roles each is computed from. */
export const derivedRoles = (mode = "light") => Object.fromEntries(Object.entries(canonicalScope(mode))
  .filter(([name, value]) => name.startsWith(ROLE_PREFIX) && value.includes(`var(${ROLE_PREFIX}`))
  .map(([name, value]) => [name, { value, inputs: [...value.matchAll(/var\((--theme-[a-z0-9-]+)/g)].map((match) => match[1]) }]))

const scopeSelectors = (id) => [THEME_SCOPE_ATTRIBUTE, ...LEGACY_THEME_SCOPE_ATTRIBUTES].map((attribute) => `[${attribute}=${JSON.stringify(id)}]`)
const darkScopeSelectors = (id) => scopeSelectors(id).flatMap((scope) => [`${DARK_SCOPE} ${scope}`, `${scope}${DARK_SCOPE}`])
const rule = (selectors, tokens) => `${selectors.join(", ")} {\n${Object.entries(tokens).map(([key, value]) => `  ${key}: ${value};`).join("\n")}\n}\n`

// A custom property computes where it is declared, so a role mixed from the accent
// at :root keeps the root's accent inside a scope that changes it. A scope restates
// the canonical derived roles it does not set itself; `only` limits that to roles
// built from the given inputs, which is what an overlay changes.
const restatedRoles = (mode, set, only = null) => Object.fromEntries(Object.entries(derivedRoles(mode))
  .filter(([name, { inputs }]) => !(name in set) && (!only || inputs.some((input) => only.has(input))))
  .map(([name, { value }]) => [name, value]))

export const renderThemeStylesheet = (theme, header) => {
  const parts = [header, rule([":root", ...scopeSelectors(theme.id)], theme.tokens ?? {})]
  const light = restatedRoles("light", theme.tokens ?? {})
  if (Object.keys(light).length) parts.push("/* Derived roles, restated so the theme also holds when it is scoped below the root. */\n", rule(scopeSelectors(theme.id), light))
  if (theme.darkTokens) {
    parts.push("/* The theme's own dark scheme, for a dark page and for this theme scoped inside one. */\n", rule([DARK_SCOPE, ...darkScopeSelectors(theme.id)], theme.darkTokens))
    const dark = restatedRoles("dark", theme.darkTokens)
    if (Object.keys(dark).length) parts.push(rule(darkScopeSelectors(theme.id), dark))
  }
  // An overlay is a scope-only theme: a per-section atmosphere that overrides some
  // roles of this theme and never writes :root.
  for (const overlay of theme.overlays ?? []) {
    const tokens = overlay.tokens ?? {}
    parts.push(`/* Overlay ${overlay.id}: ${`${overlay.purpose ?? ""}`.replace(/\*\//g, "")}. Apply with ${THEME_SCOPE_ATTRIBUTE}=${JSON.stringify(overlay.id)}. */\n`)
    parts.push(rule(scopeSelectors(overlay.id), { ...tokens, ...restatedRoles("light", tokens, new Set(Object.keys(tokens))) }))
    if (overlay.darkTokens) parts.push(rule(darkScopeSelectors(overlay.id), { ...overlay.darkTokens, ...restatedRoles("dark", overlay.darkTokens, new Set(Object.keys(overlay.darkTokens))) }))
  }
  return parts.join("")
}

/** The canonical token file, read synchronously for checks that cannot wait on I/O. */
export const canonicalTokensCss = () => readFileSync(resolve(assetRoot, "styles/tokens.css"), "utf8")

// endregion STACK-FREE DESIGN TOKENS
