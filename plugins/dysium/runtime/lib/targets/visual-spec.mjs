// =============================================================================
// region STACK-FREE VISUAL SPEC
// =============================================================================

// How the design system looks, written once as token references and rendered by
// every ui target: text roles (what "body" or "title" text is), the page base, and
// each component's parts per variant. The web target renders it as CSS, Flutter as
// Dart. Neither target chooses a padding, size, radius or colour of its own, which
// is what keeps a web app and a Flutter app from the same contract looking alike.
// See Projects/WebsiteDevPipeline/architecture/STACK_TARGETS.md, "Flutter parity".
//
// References are token names: spacing "xs", font size "-1", line height "5",
// weight "600", radius "component-button", colour role "primary", family "a"/"b".

export const TEXT_ROLES = Object.freeze({
  display: { family: "a", size: "4", lineHeight: "2", weight: "700", color: "text" },
  headline: { family: "a", size: "2", lineHeight: "3", weight: "600", color: "text" },
  title: { family: "b", size: "0", lineHeight: "3", weight: "600", color: "text" },
  body: { family: "b", size: "-1", lineHeight: "5", weight: "400", color: "text" },
  label: { family: "b", size: "-1", lineHeight: "4", weight: "600", color: "text" },
  caption: { family: "b", size: "-2", lineHeight: "4", weight: "400", color: "text-muted" },
})

/**
 * Line boxes are whole pixels on every target. Skia, which draws Flutter text on web,
 * desktop and mobile, rounds each line's height to the nearest pixel; CSS keeps the
 * fraction. Rounding in CSS too keeps a column of text the same height in both, where
 * otherwise half a pixel per line adds up down the page (measured by the parity gate,
 * 2026-11-21). Browsers without CSS round() keep the unrounded line height.
 */
export const LINE_BOX = Object.freeze({ rounding: "nearest-pixel" })

/** The page every target starts from: canvas, body text, and how roles map to elements. */
export const PAGE_BASE = Object.freeze({
  background: "canvas",
  role: "body",
  elements: { h1: "display", h2: "headline", h3: "title", label: "label", small: "caption" },
})

/**
 * Inline controls share one block size: one line box at CONTROL.lineHeight, the control
 * padding above and below, and the border. A button beside a text input or a select is
 * then exactly as tall as they are, on every target and in every density. The owner's
 * decision, 21 November 2026 ("Yes, one height"); before it buttons used the label line
 * height and a larger padding and stood about 8px taller than inputs.
 * Controls must also share a text size, or their line boxes differ; see
 * controlHeightViolations.
 */
export const CONTROL = Object.freeze({ lineHeight: "5", paddingBlock: "2xs", borderWidth: 1 })

/**
 * Component parts. Sizes are spacing tokens, radii radius tokens, colours colour roles,
 * text a text role. "transparent" is the only literal.
 */
export const COMPONENTS = Object.freeze({
  button: {
    contract: "button",
    text: "label",
    lineHeight: CONTROL.lineHeight,
    paddingBlock: CONTROL.paddingBlock,
    paddingInline: "s",
    gap: "2xs",
    radius: "component-button",
    borderWidth: CONTROL.borderWidth,
    variants: {
      primary: { background: "primary", foreground: "primary-foreground", border: "transparent" },
      secondary: { background: "secondary", foreground: "secondary-foreground", border: "transparent" },
      ghost: { background: "transparent", foreground: "text", border: "border" },
      danger: { background: "error", foreground: "error-foreground", border: "transparent" },
    },
    disabledOpacity: 0.45,
  },
  card: {
    contract: "card",
    background: "surface-raised",
    foreground: "text",
    border: "border",
    borderWidth: 1,
    radius: "component-card",
    padding: "s",
    headerGap: "xs",
    title: "title",
    text: "body",
  },
  field: {
    contract: "form-control",
    gap: "3xs",
    label: "label",
    // The control fills the field's width; its border sits outside the padding, as in CSS.
    // Its edge is the control border, not the decorative one: a field's boundary is what
    // shows where to type, and WCAG 1.4.11 asks it to reach 3:1 against what surrounds it.
    input: { fill: true, lineHeight: CONTROL.lineHeight, paddingBlock: CONTROL.paddingBlock, paddingInline: "xs", background: "field", foreground: "text", border: "border-control", borderWidth: CONTROL.borderWidth, radius: "component-field", text: "body" },
    focus: { outline: "primary", width: 2, offset: 1 },
    help: { text: "caption", color: "text-muted" },
    error: { text: "caption", color: "error" },
  },
  badge: {
    contract: "badge",
    text: "body",
    size: "-1",
    paddingBlock: "0",
    paddingInline: "2xs",
    gap: "3xs",
    radius: "component-sm",
    borderWidth: 1,
    // tone colour at these strengths for the fill and the border
    fillMix: 0.12,
    borderMix: 0.4,
    tones: { neutral: "text-muted", success: "success", warning: "warning", error: "error", info: "info" },
  },
})

/**
 * Density is a design choice, not a platform: a dense data tool and a reading page can
 * share a theme. "compact" moves every text role and every component-internal space one
 * token step down; page layout spacing (gaps, containers) is not moved. Both targets
 * render it: the web as custom properties under [data-density], Flutter through
 * DysiumMetrics. The Flutter desktop theme is compact; everything else defaults to
 * comfortable (provisional decision 2026-11-21, from the desktop app's original look).
 */
export const DENSITIES = Object.freeze({ comfortable: { step: 0 }, compact: { step: -1 } })
export const SPACE_STEPS = Object.freeze(["3xs", "2xs", "xs", "s", "m", "l", "xl", "2xl", "3xl"])
export const TEXT_STEPS = Object.freeze(["-2", "-1", "0", "1", "2", "3", "4", "5"])

/** A token moved along its scale, held at the ends; pairs ("s-m") and "0" do not move. */
export const shiftToken = (steps, token, step) => {
  const index = steps.indexOf(token)
  if (index < 0 || !step) return token
  return steps[Math.min(steps.length - 1, Math.max(0, index + step))]
}

const kebab = (value) => value.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

/** Every component-internal size, named once: the web's custom property and its token. */
export const componentParts = () => {
  const { button, card, field, badge } = COMPONENTS
  const space = (component, part, token) => ({ property: `--dy-${component}-${kebab(part)}`, kind: "space", token })
  return [
    ...["paddingBlock", "paddingInline", "gap"].map((part) => space("button", part, button[part])),
    ...["padding", "headerGap"].map((part) => space("card", part, card[part])),
    space("field", "gap", field.gap),
    space("field", "inputPaddingBlock", field.input.paddingBlock),
    space("field", "inputPaddingInline", field.input.paddingInline),
    ...["paddingBlock", "paddingInline", "gap"].map((part) => space("badge", part, badge[part])),
    { property: "--dy-badge-size", kind: "text", token: badge.size },
  ]
}

/** Reasons the controls would not share one height; empty when they do. */
export const controlHeightViolations = (components = COMPONENTS, roles = TEXT_ROLES) => {
  const controls = { button: components.button, input: components.field.input }
  const problems = []
  for (const [name, control] of Object.entries(controls)) {
    for (const key of ["lineHeight", "paddingBlock", "borderWidth"]) if (control[key] !== CONTROL[key]) problems.push(`${name}.${key} is ${control[key]}, not the control ${key} ${CONTROL[key]}`)
  }
  const sizes = new Set(Object.values(controls).map((control) => roles[control.text]?.size))
  if (sizes.size !== 1) problems.push(`controls use different text sizes (${[...sizes].join(", ")}), so their line boxes differ`)
  return problems
}

// ---- web rendering -----------------------------------------------------------

const cssFamily = (family) => `var(--font-family-${family})`
const cssSize = (size) => `var(--font-size-${size})`
const roleName = (role) => Object.entries(TEXT_ROLES).find(([, value]) => value === role)?.[0] ?? null
// A role's size goes through --dy-role-<name>-size so density can move it; the fallback
// is the comfortable size, so a component sheet used without base.css still renders.
const roleSize = (name, size) => name ? `var(--dy-role-${name}-size, ${cssSize(size)})` : cssSize(size)
const roleCss = (role, { name = roleName(role), size = null } = {}) => {
  const fontSize = size ? `var(--dy-badge-size, ${cssSize(size)})` : roleSize(name, role.size)
  return [
    `font-family: ${cssFamily(role.family)}`,
    `font-size: ${fontSize}`,
    `line-height: var(--font-line-height-${role.lineHeight})`,
    ...(LINE_BOX.rounding === "nearest-pixel" ? [`line-height: round(calc(${fontSize} * var(--font-line-height-${role.lineHeight})), 1px)`] : []),
    `font-weight: var(--font-weight-${role.weight})`,
    `color: var(--theme-${role.color})`,
  ].join("; ")
}

const densityDeclarations = (step) => [
  ...Object.entries(TEXT_ROLES).map(([name, role]) => `--dy-role-${name}-size: ${cssSize(shiftToken(TEXT_STEPS, role.size, step))};`),
  ...componentParts().map((part) => `${part.property}: ${part.kind === "text" ? cssSize(shiftToken(TEXT_STEPS, part.token, step)) : space(shiftToken(SPACE_STEPS, part.token, step))};`),
].join(" ")

/** base.css for static web: densities, the page base and one .dy-role-<name> class per text role. */
export const renderBaseCss = ({ fontFaces = "" } = {}) => {
  const lines = ["/* @generated by desyium target emit. Edit the visual spec, not this file. */"]
  if (fontFaces) lines.push(fontFaces.trim())
  for (const [name, density] of Object.entries(DENSITIES)) lines.push(`${name === "comfortable" ? ":root, " : ""}[data-density="${name}"] { ${densityDeclarations(density.step)} }`)
  lines.push(`html { background: var(--theme-${PAGE_BASE.background}); }`)
  lines.push(`body { margin: 0; ${roleCss(TEXT_ROLES[PAGE_BASE.role])}; -webkit-font-smoothing: antialiased; }`)
  for (const [element, role] of Object.entries(PAGE_BASE.elements)) lines.push(`${element} { ${roleCss(TEXT_ROLES[role])}; margin: 0; }`)
  for (const [name, role] of Object.entries(TEXT_ROLES)) lines.push(`.dy-role-${name} { ${roleCss(role)}; }`)
  return `${lines.join("\n")}\n`
}

const space = (token) => token === "0" ? "0" : `var(--spacing-${token})`
const part = (component, name, token) => `var(--dy-${component}-${kebab(name)}, ${space(token)})`
const colour = (role) => role === "transparent" ? "transparent" : `var(--theme-${role})`
const radiusVar = (token) => `var(--${token.replace(/^component-/, "component-radius-")})`

/** Shadow-root CSS for the static web components, rendered from COMPONENTS. */
export const renderComponentCss = () => {
  const { button, card, field, badge } = COMPONENTS
  const variant = (v) => `background: ${colour(v.background)}; color: ${colour(v.foreground)}; border-color: ${colour(v.border)};`
  return {
    button: [
      `button { font: inherit; ${roleCss({ ...TEXT_ROLES[button.text], lineHeight: button.lineHeight, color: button.variants.primary.foreground }, { name: button.text })}; cursor: pointer; display: inline-flex; gap: ${part("button", "gap", button.gap)}; align-items: center;`,
      `  padding: ${part("button", "paddingBlock", button.paddingBlock)} ${part("button", "paddingInline", button.paddingInline)}; border-radius: ${radiusVar(button.radius)};`,
      `  border: ${button.borderWidth}px solid transparent; ${variant(button.variants.primary)} }`,
      ...Object.entries(button.variants).filter(([name]) => name !== "primary").map(([name, v]) => `:host([variant="${name}"]) button { ${variant(v)} }`),
      `button:disabled { opacity: ${button.disabledOpacity}; cursor: not-allowed; }`,
    ].join("\n      "),
    card: [
      `:host { display: block; background: ${colour(card.background)}; color: ${colour(card.foreground)}; border: ${card.borderWidth}px solid ${colour(card.border)};`,
      `  border-radius: ${radiusVar(card.radius)}; padding: ${part("card", "padding", card.padding)}; ${roleCss({ ...TEXT_ROLES[card.text], color: card.foreground }, { name: card.text })}; }`,
      `header { display: flex; align-items: center; gap: ${part("card", "headerGap", card.headerGap)}; margin-bottom: ${part("card", "headerGap", card.headerGap)}; }`,
      `h3 { margin: 0; flex: 1; ${roleCss(TEXT_ROLES[card.title])}; }`,
    ].join("\n      "),
    field: [
      `:host { display: grid; gap: ${part("field", "gap", field.gap)}; color: ${colour(field.input.foreground)}; }`,
      `label { ${roleCss(TEXT_ROLES[field.label])}; }`,
      `input, select, textarea { font: inherit; ${roleCss({ ...TEXT_ROLES[field.input.text], lineHeight: field.input.lineHeight, color: field.input.foreground }, { name: field.input.text })}; padding: ${part("field", "inputPaddingBlock", field.input.paddingBlock)} ${part("field", "inputPaddingInline", field.input.paddingInline)}; background: ${colour(field.input.background)};`,
      `  border: ${field.input.borderWidth}px solid ${colour(field.input.border)}; border-radius: ${radiusVar(field.input.radius)};${field.input.fill ? " display: block; inline-size: 100%; box-sizing: border-box; margin: 0;" : ""} }`,
      `input[type="checkbox"] { display: inline-block; inline-size: auto; }`,
      `input:focus-visible, select:focus-visible, textarea:focus-visible { outline: ${field.focus.width}px solid ${colour(field.focus.outline)}; outline-offset: ${field.focus.offset}px; }`,
      `:host([error]) :is(input, select, textarea) { border-color: ${colour(field.error.color)}; }`,
      `small { ${roleCss({ ...TEXT_ROLES[field.help.text], color: field.help.color }, { name: field.help.text })}; } small.error { color: ${colour(field.error.color)}; }`,
    ].join("\n      "),
    badge: [
      `:host { --tone: ${colour(badge.tones.neutral)}; display: inline-flex; align-items: center; gap: ${part("badge", "gap", badge.gap)};`,
      `  padding: ${part("badge", "paddingBlock", badge.paddingBlock)} ${part("badge", "paddingInline", badge.paddingInline)}; border-radius: ${radiusVar(badge.radius)};`,
      `  ${roleCss({ ...TEXT_ROLES[badge.text], color: "text" }, { size: badge.size })}; color: var(--tone);`,
      `  border: ${badge.borderWidth}px solid color-mix(in oklch, var(--tone) ${badge.borderMix * 100}%, transparent); background: color-mix(in oklch, var(--tone) ${badge.fillMix * 100}%, transparent); }`,
      ...Object.entries(badge.tones).filter(([name]) => name !== "neutral").map(([name, role]) => `:host([tone="${name}"]) { --tone: ${colour(role)}; }`),
    ].join("\n      "),
  }
}

// endregion STACK-FREE VISUAL SPEC
