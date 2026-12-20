import { gsap } from "gsap"
import { Observer } from "gsap/Observer"

gsap.registerPlugin(Observer)

// =============================================================================
// region CURSOR LENS INSPECTOR EXPERIENCE
// =============================================================================

export const mountCursorLensInspector = (root, options = {}) => {
  const lens = root.querySelector(options.lens ?? "[data-feature-lens]")
  if (!lens || !matchMedia("(hover: hover) and (pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
  const xTo = gsap.quickTo(lens, "x", { duration: 0.25, ease: "power3.out" })
  const yTo = gsap.quickTo(lens, "y", { duration: 0.25, ease: "power3.out" })
  const observer = Observer.create({ target: root, type: "pointer", onHover: () => { lens.hidden = false; gsap.to(lens, { autoAlpha: 1, scale: 1, duration: 0.2 }) }, onMove: ({ event }) => { const box = root.getBoundingClientRect(); xTo(event.clientX - box.left); yTo(event.clientY - box.top) }, onHoverEnd: () => gsap.to(lens, { autoAlpha: 0, scale: 0.85, duration: 0.2, onComplete: () => { lens.hidden = true } }) })
  return () => { observer.kill(); gsap.killTweensOf(lens); gsap.set(lens, { clearProps: "all" }); lens.hidden = true }
}

// endregion CURSOR LENS INSPECTOR EXPERIENCE
