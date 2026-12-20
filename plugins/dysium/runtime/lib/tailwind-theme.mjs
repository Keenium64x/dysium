// =============================================================================
// region TAILWIND THEME BRIDGE
// =============================================================================

// Tailwind is the usage layer, and it only generates a utility for a value
// registered in its theme. So a project whose tokens never reach Tailwind has
// a token scale nobody can use from a template: `bg-background` resolves to
// nothing, and a block author reaches for `gap-4` or `text-lg` — raw numbers
// off the scale, at which point the single source of truth has two.
//
// What existed before this was a repair: `repairTailwindConfig` merges a
// duplicated `colors:` key that `shadcn-vue add` appends. That keeps an
// existing bridge from breaking; it does not build one. The usable bridge was
// hand-written per project and mapped colours only, so `bg-card` worked and
// `gap-s`, `text-1` and `rounded-block` did not.
//
// This generates the whole bridge from tokens.css, so the Tailwind utility
// names ARE the token names. One generator, every project, nothing to keep in
// step by hand.

const compact = (value) => `${value ?? ""}`.replace(/\s+/g, " ").trim()

// Every custom property declared in the token sheet, in source order.
export const readTokens = (css) => {
  const found = new Map()
  // Anchored to a line start at first, which made every token written inline
  // invisible to the bridge — a sheet with `:root { --spacing-x: 1rem; }` on
  // one line produced no utilities at all. A declaration is preceded by a
  // brace, a semicolon or whitespace, not necessarily a newline.
  //
  // Values are stripped first, or a var() inside one is read as a declaration:
  // `--a: var(--b)` would register --b as declared here.
  // Only a var() reference is removed, not the whole value: stripping
  // everything after a colon also removed the next declaration on the same
  // line, so `--spacing-3xs` and `--control-tap-min` disappeared.
  const declarations = `${css}`.replace(/var\(\s*--[a-z0-9-]+/g, "var(")
  for (const [, name] of declarations.matchAll(/(?:^|[{;\s])(--[a-z0-9-]+)\s*:/gm)) found.set(name, true)
  return [...found.keys()]
}

// Tailwind v4 registers a theme value by naming it `--<namespace>-<name>`
// inside `@theme`. The namespace decides which utilities appear: --color-x
// gives bg-x/text-x/border-x, --spacing-x gives gap-x/p-x/m-x, --text-x gives
// text-x, --radius-x gives rounded-x, --font-x gives font-x.
//
// Each entry below is a token family mapped to the namespace that makes it
// usable, with the token's own name kept as the utility name. `s`, `m`, `l`
// and the pair steps come straight through, so `gap-s` and `px-m-l` exist and
// mean exactly what the scale says.
const NAMESPACES = [
  // Semantic colour first: these are what a theme actually changes, and what
  // shadcn's own classes reach for.
  { from: /^--theme-([a-z0-9-]+)$/, to: (name) => `--color-${name}` },
  // The raw ramp, so a one-off can still name a step rather than a hex.
  { from: /^--color-([a-z0-9-]+)$/, to: (name) => `--color-${name}` },
  { from: /^--spacing-([a-z0-9-]+)$/, to: (name) => `--spacing-${name}` },
  // Tailwind's type namespace is --text-*, not --font-size-*.
  { from: /^--font-size-(-?[a-z0-9-]+)$/, to: (name) => `--text-${name.replace(/^-/, "minus-")}` },
  { from: /^--font-weight-([a-z0-9-]+)$/, to: (name) => `--font-weight-${name}` },
  { from: /^--font-family-([a-z0-9-]+)$/, to: (name) => `--font-${name}` },
  { from: /^--font-line-height-([a-z0-9-]+)$/, to: (name) => `--leading-${name}` },
  { from: /^--component-radius-([a-z0-9-]+)$/, to: (name) => `--radius-${name}` },
  { from: /^--radius-([a-z0-9-]+)$/, to: (name) => `--radius-${name}` },
  { from: /^--shadow-([a-z0-9-]+)$/, to: (name) => `--shadow-${name}` },
  { from: /^--border-width-([a-z0-9-]+)$/, to: (name) => `--border-width-${name}` },
  // Control geometry as spacing, because that is how it is used: a min-height,
  // a padding, a tap floor. `min-h-control-tap-min` is the floor by name.
  { from: /^--control-([a-z0-9-]+)$/, to: (name) => `--spacing-control-${name}` },
  // The grid tracks, so a layout can say grid-cols-12 against the token
  // rather than restating the repeat().
  { from: /^--grid-(\d+)$/, to: (name) => `--grid-template-columns-${name}` },
  // The container bounds are a width and a spacing step, not tracks: mapping
  // them as tracks produced `grid-cols-max-width`.
  { from: /^--grid-max-width$/, to: () => "--spacing-page" },
  { from: /^--grid-gutter$/, to: () => "--spacing-gutter" },
]

// shadcn styles itself with these names and nothing else. Mapped onto the
// theme's own semantic roles rather than left to shadcn's defaults, or 25
// correct components render on browser greys — which is what made them look
// half-built the first time.
const SHADCN_ALIASES = [
  ["--color-background", "--theme-canvas"],
  ["--color-foreground", "--theme-text"],
  ["--color-card", "--theme-surface"],
  ["--color-card-foreground", "--theme-text"],
  ["--color-popover", "--theme-popup"],
  ["--color-popover-foreground", "--theme-text"],
  ["--color-primary", "--theme-primary"],
  ["--color-primary-foreground", "--theme-primary-foreground"],
  ["--color-secondary", "--theme-secondary"],
  ["--color-secondary-foreground", "--theme-secondary-foreground"],
  ["--color-muted", "--theme-accent-soft"],
  ["--color-muted-foreground", "--theme-text-muted"],
  ["--color-accent", "--theme-accent"],
  ["--color-accent-foreground", "--theme-text"],
  ["--color-destructive", "--theme-error"],
  ["--color-destructive-foreground", "--theme-error-foreground"],
  ["--color-border", "--theme-border"],
  ["--color-input", "--theme-border"],
  ["--color-ring", "--theme-primary"],
]

export const planTailwindTheme = (tokensCss) => {
  const tokens = readTokens(tokensCss)
  const declared = new Set(tokens)
  const entries = new Map()
  const native = []
  const skipped = []

  for (const token of tokens) {
    const rule = NAMESPACES.find((candidate) => candidate.from.test(token))
    if (!rule) { skipped.push(token); continue }
    const [, name] = token.match(rule.from)
    const alias = rule.to(name)
    // A token already in a Tailwind namespace still has to appear in @theme,
    // or no utility is generated for it. The entry is self-referential, which
    // is the documented way to register a name whose value lives in the
    // cascade; they are tracked separately only so the report can say how many
    // names the bridge adds versus registers.
    if (alias === token) { native.push(token); continue }
    // First mapping wins: --theme-* is listed before --color-*, so a semantic
    // role is never shadowed by a raw ramp step of the same name.
    if (!entries.has(alias)) entries.set(alias, token)
  }

  // The shadcn names, only where the theme role they point at exists. An alias
  // onto a missing token would resolve to nothing, which is the failure this
  // whole file is about.
  const aliases = SHADCN_ALIASES.filter(([, token]) => declared.has(token))
  const missingAliases = SHADCN_ALIASES.filter(([, token]) => !declared.has(token)).map(([alias, token]) => `${alias} → ${token}`)

  return { entries: [...entries].map(([alias, token]) => ({ alias, token })), native, aliases: aliases.map(([alias, token]) => ({ alias, token })), skipped, missingAliases }
}

const GROUPS = [
  { title: "Semantic colour — what a theme changes", match: /^--color-/ },
  { title: "Spacing, including control geometry", match: /^--spacing-/ },
  { title: "Type", match: /^--(text|font|leading)-/ },
  { title: "Radius, shadow, border", match: /^--(radius|shadow|border-width)-/ },
  { title: "Grid tracks", match: /^--grid-template-columns-/ },
]

// Tailwind v3 has no @theme and no CSS `@import "tailwindcss"`; that import
// resolves to v3's JavaScript entry and fails the build (measured 2026-11-12 on
// a portfolio project and william-university, both Tailwind 3.4, whose builds broke
// on the first sync against this generator; lib/project.mjs still scaffolds v3).
// For v3 the same plan becomes a preset the project's tailwind.config.js loads.
const V3_KEYS = [
  [/^--color-(.+)$/, "colors"], [/^--spacing-(.+)$/, "spacing"], [/^--text-(.+)$/, "fontSize"],
  [/^--font-(.+)$/, "fontFamily"], [/^--leading-(.+)$/, "lineHeight"], [/^--radius-(.+)$/, "borderRadius"],
  [/^--shadow-(.+)$/, "boxShadow"], [/^--border-width-(.+)$/, "borderWidth"], [/^--grid-template-columns-(.+)$/, "gridTemplateColumns"],
]

export const renderTailwindPreset = (tokensCss) => {
  const plan = planTailwindTheme(tokensCss)
  const extend = {}
  for (const { alias, token } of [...plan.entries, ...plan.native.map((token) => ({ alias: token, token })), ...plan.aliases]) {
    const match = V3_KEYS.find(([pattern]) => pattern.test(alias))
    if (!match) continue
    const [pattern, key] = match
    extend[key] ??= {}
    extend[key][alias.match(pattern)[1]] ??= `var(${token})`
  }
  return `// @generated by desyium — run \`desyium sync\`; do not edit.\n// Tailwind v3 preset with the same token names the v4 @theme bridge registers.\n// Load it from tailwind.config.js: presets: [desyiumPreset] (import desyiumPreset from "./src/desyium/tailwind.preset.generated.js").\nexport default ${JSON.stringify({ theme: { extend } }, null, 2)}\n`
}

export const renderTailwindTheme = (tokensCss, { major = 4 } = {}) => {
  if (major < 4) return `/* @generated by desyium — run \`desyium sync\`; do not edit. */\n/* Tailwind v${major} project: the v4 theme-block syntax is not used here. The token\n   names are registered by src/desyium/tailwind.preset.generated.js, which\n   tailwind.config.js loads as a preset; @tailwind directives stay in the\n   project's own stylesheet. */\n`
  const plan = planTailwindTheme(tokensCss)
  const lines = []
  lines.push("/* @generated by desyium — run `desyium sync`; do not edit. */")
  lines.push("/*")
  lines.push(" * Every token in tokens.css, registered as a Tailwind theme value so the")
  lines.push(" * utility name IS the token name: gap-s, text-1, rounded-block,")
  lines.push(" * min-h-control-tap-min. Tailwind only generates a utility for a value")
  lines.push(" * registered here, so without this file the scale cannot be used from a")
  lines.push(" * template and a block author reaches for a raw number instead.")
  lines.push(" *")
  lines.push(" * `inline` because the values are already custom properties: the theme")
  lines.push(" * stays the authority and these are names onto it, so switching theme")
  lines.push(" * changes every utility without regenerating anything.")
  lines.push(" */")
  lines.push('@import "tailwindcss";')
  lines.push("")
  lines.push("@theme inline {")

  // Both the aliases and the tokens already in a Tailwind namespace. The
  // latter are restated rather than redefined: @theme is what registers the
  // utility, and the value still resolves through the cascade, so switching
  // theme changes every utility without regenerating this file.
  const all = [...plan.entries, ...plan.native.map((token) => ({ alias: token, token, native: true }))]
    .sort((left, right) => left.alias.localeCompare(right.alias))

  for (const group of GROUPS) {
    const members = all.filter((entry) => group.match.test(entry.alias))
    if (!members.length) continue
    lines.push(`  /* ${group.title} */`)
    // A self-referential entry is how `@theme inline` registers a name whose
    // value already lives in the cascade: Tailwind emits
    // `gap: var(--spacing-s)` and the token sheet supplies the value, so a
    // theme change flows through without regenerating this file. Verified by
    // compiling it: `--spacing-s: var(--spacing-s)` produces a working
    // `.gap-s`. I wrote `initial` here first, which clears the value instead.
    for (const { alias, token } of members) lines.push(`  ${alias}: var(${token});`)
    lines.push("")
  }

  if (plan.aliases.length) {
    lines.push("  /* The names shadcn styles itself with, mapped onto this theme's own")
    lines.push("     semantic roles. Without these, every shadcn component renders on")
    lines.push("     browser defaults while looking correctly written. */")
    for (const { alias, token } of plan.aliases) lines.push(`  ${alias}: var(${token});`)
    lines.push("")
  }

  lines.push("}")
  lines.push("")
  return `${lines.join("\n")}`
}

// A utility a template may use, derived from the same plan, so a check can ask
// whether a class exists rather than guessing.
export const tailwindUtilities = (tokensCss) => {
  const plan = planTailwindTheme(tokensCss)
  const utilities = new Set()
  for (const { alias } of [...plan.entries, ...plan.aliases, ...plan.native.map((token) => ({ alias: token }))]) {
    // Longest namespace first, or `--grid-template-columns-12` splits as
    // namespace "grid" and the grid utilities are never emitted.
    const NAMESPACE_NAMES = ["grid-template-columns", "border-width", "font-weight", "spacing", "radius", "shadow", "leading", "color", "text", "font"]
    const namespace = NAMESPACE_NAMES.find((candidate) => alias.startsWith(`--${candidate}-`))
    if (!namespace) continue
    const name = alias.slice(namespace.length + 3)
    if (namespace === "color") for (const prefix of ["bg", "text", "border", "ring", "fill", "stroke"]) utilities.add(`${prefix}-${name}`)
    else if (namespace === "spacing") for (const prefix of ["gap", "gap-x", "gap-y", "p", "px", "py", "pt", "pr", "pb", "pl", "m", "mx", "my", "min-h", "min-w", "max-w", "max-h", "h", "w", "size", "inset", "top", "right", "bottom", "left", "translate-x", "translate-y"]) utilities.add(`${prefix}-${name}`)
    else if (namespace === "text") utilities.add(`text-${name}`)
    else if (namespace === "font-weight") utilities.add(`font-${name}`)
    else if (namespace === "font") utilities.add(`font-${name}`)
    else if (namespace === "leading") utilities.add(`leading-${name}`)
    else if (namespace === "radius") utilities.add(`rounded-${name}`)
    else if (namespace === "shadow") utilities.add(`shadow-${name}`)
    else if (namespace === "border-width") utilities.add(`border-${name}`)
    else if (namespace === "grid-template-columns") utilities.add(`grid-cols-${name}`)

  }
  return utilities
}

// endregion TAILWIND THEME BRIDGE
