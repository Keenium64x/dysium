// =============================================================================
// region STACK-FREE LAYOUT SYSTEM
// =============================================================================

// The layout decision, owned once. Every target (the Vue scaffold, static web)
// reads it from here, so a plain-static build gets the same grid, breakpoints
// and spacing as a framework one instead of bespoke values per page
// (DYS-4d1dd4863f65, Wesp 2026-11-12: ~95 custom column sets, 8 breakpoint
// widths and ~390 hard-coded spacing values in one preview stylesheet).

export const LAYOUT_COLUMNS = Object.freeze({ desktop: 12, intermediate: 8, compact: 1 })

/* Breakpoints are literals, not var(): a media query feature value is resolved
 * before any custom property exists, so `@media (max-width: var(--x))` is
 * dropped as invalid and the layout silently keeps its desktop grid. */
export const LAYOUT_BREAKPOINTS = Object.freeze({ intermediate: "64rem", compact: "40rem" })
export const ALLOWED_BREAKPOINTS = Object.freeze(Object.values(LAYOUT_BREAKPOINTS))

const repeatArea = (id, count) => Array.from({ length: count }, () => id)

// Areas share the desktop row in proportion; earlier areas take the remainder.
export const desktopGridTemplate = (areas, columns = LAYOUT_COLUMNS.desktop) => {
  if (!areas.length) return `"${repeatArea("content", columns).join(" ")}"`
  const base = Math.floor(columns / areas.length)
  let remaining = columns % areas.length
  const tracks = areas.flatMap((area) => {
    const span = base + (remaining > 0 ? 1 : 0)
    remaining = Math.max(0, remaining - 1)
    return repeatArea(area, span)
  })
  return `"${tracks.join(" ")}"`
}

const gapOf = (layout) => `var(${layout.tokens?.gap ?? "--grid-gutter"})`

// One catalogue layout as plain CSS under the given selectors. Intrinsic
// layouts (sidebar, switcher, reel, center) need no breakpoint; grid layouts
// recompose 12 -> 8 -> 1 at the shared breakpoints.
export const renderLayoutCss = (layout, { root = `.dy-layout-${layout.id}`, area = (id) => `.dy-area-${id}` } = {}) => {
  const strategy = layout.composition?.strategy
  const areas = layout.composition?.defaultAreas ?? (layout.areas ?? []).map((row) => row.id)
  const gap = gapOf(layout)
  const padding = layout.tokens?.padding ? `\n  padding-block: var(${layout.tokens.padding});` : ""
  if (layout.id === "sidebar-companion") {
    const aside = layout.tokens?.aside ? `var(${layout.tokens.aside})` : "var(--grid-max-width)"
    return `${root} {\n  display: flex;\n  flex-wrap: wrap;\n  gap: ${gap};\n}\n${root} > :first-child {\n  flex-basis: calc(${aside} / 4);\n  flex-grow: 1;\n}\n${root} > :last-child {\n  flex-basis: 0;\n  flex-grow: 999;\n  min-inline-size: 50%;\n}\n`
  }
  if (layout.id === "switcher-threshold") {
    return `${root} {\n  display: flex;\n  flex-wrap: wrap;\n  gap: ${gap};\n}\n${root} > * {\n  flex-grow: 1;\n  flex-basis: calc((${LAYOUT_BREAKPOINTS.compact} - 100%) * 999);\n}\n`
  }
  if (layout.id === "reel-overflow") {
    return `${root} {\n  display: grid;\n  grid-auto-flow: column;\n  grid-auto-columns: minmax(min(100%, calc(var(--grid-max-width) / 4)), 1fr);\n  gap: ${gap};\n  overflow-x: auto;\n  overscroll-behavior-inline: contain;\n  scroll-snap-type: inline mandatory;\n}\n${root} > * {\n  scroll-snap-align: start;\n}\n`
  }
  if (layout.id === "center-measure") {
    return `${root} {\n  box-sizing: content-box;\n  max-inline-size: var(${layout.tokens?.measure ?? "--grid-max-width"});\n  margin-inline: auto;\n  padding-inline: var(--grid-gutter);\n}\n${root} > * + * {\n  margin-block-start: ${gap};\n}\n`
  }
  if (strategy === "stack") return `${root} {\n  display: flex;\n  flex-direction: column;\n  gap: ${gap};\n}\n`
  if (strategy === "flex") return `${root} {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: ${gap};\n}\n`
  if (strategy !== "grid") return `${root} {\n  display: grid;\n  gap: ${gap};\n}\n`
  const areaRules = areas.map((id) => `${area(id)} { grid-area: ${id}; min-inline-size: 0; }`).join("\n")
  return `${root} {
  display: grid;
  grid-template-columns: var(--grid-12);
  grid-template-areas: ${desktopGridTemplate(areas)};
  gap: ${gap};${padding}
}
${areaRules}
@media (max-width: ${LAYOUT_BREAKPOINTS.intermediate}) {
  ${root} {
    grid-template-columns: var(--grid-8);
    grid-template-areas: none;
  }
  ${root} > * { grid-area: auto; grid-column: 1 / -1; }
}
@media (max-width: ${LAYOUT_BREAKPOINTS.compact}) {
  ${root} { grid-template-columns: var(--grid-1); }
}
`
}

// Span utilities keep proportion when the grid drops to 8 columns, and every
// span fills the single compact column.
const intermediateSpan = (span) => Math.max(1, Math.min(LAYOUT_COLUMNS.intermediate, Math.round((span * LAYOUT_COLUMNS.intermediate) / LAYOUT_COLUMNS.desktop)))

export const renderStaticLayoutSystem = ({ layouts = [], spacing = [], fontSizes = [] } = {}) => {
  const spans = Array.from({ length: LAYOUT_COLUMNS.desktop }, (_, index) => index + 1)
  const lines = [
    "/* @generated by desyium target emit. Edit the contract, not this file. */",
    "/* The Desyium layout system for plain HTML: a 12-column grid that",
    `   recomposes to 8 columns below ${LAYOUT_BREAKPOINTS.intermediate} and 1 below ${LAYOUT_BREAKPOINTS.compact},`,
    "   the catalogue layouts, and Utopia space and type utilities. Use these",
    "   classes instead of bespoke grid-template-columns, breakpoints or",
    "   spacing; desyium target check fails on the bespoke forms. */",
    "",
    // The measure is the content width, so the box model is stated rather than inherited:
    // a project's universal border-box reset took the gutters out of it (1160px read
    // where 1240px was meant at 1920px).
    ".dy-container {\n  box-sizing: content-box;\n  max-inline-size: var(--grid-max-width);\n  margin-inline: auto;\n  padding-inline: var(--grid-gutter);\n}",
    ".dy-grid {\n  display: grid;\n  grid-template-columns: var(--grid-12);\n  gap: var(--grid-gutter);\n}",
    ...spans.map((span) => `.dy-span-${span} { grid-column: span ${span}; min-inline-size: 0; }`),
    ".dy-span-full { grid-column: 1 / -1; }",
    `@media (max-width: ${LAYOUT_BREAKPOINTS.intermediate}) {`,
    "  .dy-grid { grid-template-columns: var(--grid-8); }",
    ...spans.map((span) => `  .dy-span-${span} { grid-column: span ${intermediateSpan(span)}; }`),
    "}",
    `@media (max-width: ${LAYOUT_BREAKPOINTS.compact}) {`,
    "  .dy-grid { grid-template-columns: var(--grid-1); }",
    `  ${spans.map((span) => `.dy-span-${span}`).join(", ")} { grid-column: 1 / -1; }`,
    "}",
    "",
    "/* Catalogue layouts (catalogue/layouts.json): .dy-layout-<id>, areas .dy-area-<id>. */",
    ...layouts.map((layout) => renderLayoutCss(layout)),
    "/* Utopia space scale: one class per step and pair. */",
    ...spacing.flatMap((step) => [
      `.dy-gap-${step} { gap: var(--spacing-${step}); }`,
      `.dy-p-${step} { padding: var(--spacing-${step}); }`,
      `.dy-px-${step} { padding-inline: var(--spacing-${step}); }`,
      `.dy-py-${step} { padding-block: var(--spacing-${step}); }`,
      `.dy-mt-${step} { margin-block-start: var(--spacing-${step}); }`,
      `.dy-stack-${step} > * + * { margin-block-start: var(--spacing-${step}); }`,
    ]),
    "/* Utopia type scale. */",
    ...fontSizes.map((step) => `.dy-text-${step} { font-size: var(--font-size-${step}); }`),
    "",
  ]
  return lines.join("\n")
}

// endregion STACK-FREE LAYOUT SYSTEM
