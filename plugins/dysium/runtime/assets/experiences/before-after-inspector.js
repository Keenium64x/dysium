import { gsap } from "gsap"

// =============================================================================
// region BEFORE AFTER INSPECTOR EXPERIENCE
// =============================================================================

export const mountBeforeAfterInspector = (root, options = {}) => {
  const control = root.querySelector(options.control ?? "[data-feature-compare-control]")
  const after = root.querySelector(options.after ?? "[data-feature-compare-after]")
  if (!control || !after) return () => {}
  const setPosition = gsap.quickSetter(root, "--feature-compare-position", "%")
  const render = () => { const value = Number(control.value); setPosition(value); control.setAttribute("aria-valuetext", `${value}% after`) }
  control.addEventListener("input", render)
  render()
  return () => { control.removeEventListener("input", render); gsap.killTweensOf(root); gsap.set(root, { clearProps: "--feature-compare-position" }) }
}

// endregion BEFORE AFTER INSPECTOR EXPERIENCE
