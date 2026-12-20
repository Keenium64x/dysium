import { gsap } from "gsap"
import { Observer } from "gsap/Observer"

gsap.registerPlugin(Observer)

// =============================================================================
// region MAGNETIC ACTION EXPERIENCE
// =============================================================================

export const mountMagneticActionCluster = (root, options = {}) => {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
  const actions = gsap.utils.toArray(options.actions ?? "[data-feature-magnetic-action]", root).slice(0, options.limit ?? 3)
  const observers = actions.map((action) => {
    const xTo = gsap.quickTo(action, "x", { duration: 0.35, ease: "power3.out" })
    const yTo = gsap.quickTo(action, "y", { duration: 0.35, ease: "power3.out" })
    return Observer.create({ target: action, type: "pointer", onMove: ({ event }) => { const box = action.getBoundingClientRect(); const strength = options.strength ?? 0.16; xTo((event.clientX - box.left - box.width / 2) * strength); yTo((event.clientY - box.top - box.height / 2) * strength) }, onHoverEnd: () => { xTo(0); yTo(0) } })
  })
  return () => { observers.forEach((observer) => observer.kill()); gsap.killTweensOf(actions); gsap.set(actions, { clearProps: "transform" }) }
}

// endregion MAGNETIC ACTION EXPERIENCE
