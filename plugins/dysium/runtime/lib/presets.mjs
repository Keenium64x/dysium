// =============================================================================
// region PRESET SELECTION BUNDLES
// =============================================================================

export const presets = Object.freeze([
  {
    id: "minimal",
    name: "Minimal",
    job: "Install the canonical styling and public routes without choosing provider components or visual effects.",
    components: [],
    primitives: [],
  },
  {
    id: "website",
    name: "Website",
    job: "Prepare common website controls and neutral construction primitives; brand planning must select the visual grammar and motion experiences.",
    components: ["button", "badge", "card", "accordion", "dialog", "tabs", "progress", "link", "logo", "responsive-media", "stat", "quote"],
    primitives: ["solid-field", "surface-frame", "grain"],
    experiencePolicy: { default: "entrance-hierarchy", installByDefault: true, dependency: "gsap" },
    // A public site is read by crawlers and link previews that do not run
    // JavaScript, so each route is prerendered to HTML at build time.
    rendering: "ssg",
  },
  {
    id: "app",
    name: "Application",
    job: "Prepare general UI plus Frappe-owned forms and operational surfaces.",
    components: [
      "button", "badge", "card", "dialog", "tabs", "progress",
      "form-control", "text-input", "textarea", "select", "combobox", "multi-select", "checkbox", "switch", "slider", "rating",
      "date-picker", "date-range-picker", "date-time-picker", "month-picker", "time-picker", "file-uploader",
      "list-view", "tree", "calendar",
    ],
    primitives: ["tonal-radial", "cartesian-grid", "focal-glow", "grain"],
  },
])

export const resolvePreset = (id = "minimal") => {
  const preset = presets.find((item) => item.id === id)
  if (!preset) throw new Error(`Unknown preset: ${id}. Run desyium preset list.`)
  return preset
}

export const applyPreset = (config, preset) => ({
  ...config,
  preset: preset.id,
  components: [...preset.components],
  primitives: [...preset.primitives],
  experiencePolicy: preset.experiencePolicy ?? null,
})

// endregion PRESET SELECTION BUNDLES
