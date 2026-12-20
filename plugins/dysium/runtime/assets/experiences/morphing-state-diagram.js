import { gsap } from "gsap"
import { MorphSVGPlugin } from "gsap/MorphSVGPlugin"

gsap.registerPlugin(MorphSVGPlugin)

// =============================================================================
// region MORPHING STATE DIAGRAM EXPERIENCE
// =============================================================================

export const mountMorphingStateDiagram = (root, options = {}) => {
  const subject = root.querySelector(options.subject ?? "[data-feature-morph-subject]")
  const states = gsap.utils.toArray(options.states ?? "[data-feature-morph-state]", root)
  if (!subject || states.length < 2) return () => {}
  const authoredPath = subject.getAttribute("d")
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
  const buttons = gsap.utils.toArray(options.controls ?? "[data-feature-morph-to]", root)
  let active = 0
  const render = (index, animate = true) => {
    active = Math.max(0, Math.min(states.length - 1, index))
    buttons.forEach((button, buttonIndex) => button.setAttribute("aria-pressed", String(buttonIndex === active)))
    const vars = { morphSVG: states[active], duration: reduce || !animate ? 0 : options.duration ?? 0.8, ease: options.ease ?? "power3.inOut", overwrite: true }
    gsap.to(subject, vars)
    root.dataset.featureState = states[active].dataset.featureMorphState ?? String(active)
  }
  const listeners = buttons.map((button, index) => { const listener = () => render(index); button.addEventListener("click", listener); return [button, listener] })
  render(Number(options.initial ?? 0), false)
  return () => { listeners.forEach(([button, listener]) => button.removeEventListener("click", listener)); gsap.killTweensOf(subject); if (authoredPath !== null) subject.setAttribute("d", authoredPath); gsap.set(subject, { clearProps: "all" }); delete root.dataset.featureState }
}

// endregion MORPHING STATE DIAGRAM EXPERIENCE
