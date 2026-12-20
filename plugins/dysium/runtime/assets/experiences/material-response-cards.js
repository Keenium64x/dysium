import { gsap } from "gsap"
import { Observer } from "gsap/Observer"

gsap.registerPlugin(Observer)

// =============================================================================
// region MATERIAL RESPONSE CARDS EXPERIENCE
// =============================================================================

// Pointer fineness and reduced motion are answered through gsap.matchMedia,
// so either changing mid-session (a setting, a docked tablet) stops or starts
// the response instead of keeping what was true at mount.
export const mountMaterialResponseCards = (root, options = {}) => {
  const media = gsap.matchMedia(root)
  media.add({ finePointer: "(hover: hover) and (pointer: fine)", reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    if (!conditions.finePointer || conditions.reduceMotion) return
    const cards = gsap.utils.toArray(options.cards ?? "[data-feature-material-card]", root).slice(0, options.limit ?? 12)
    const observers = cards.map((card) => {
      const rotateX = gsap.quickTo(card, "rotateX", { duration: 0.45, ease: "power3.out" })
      const rotateY = gsap.quickTo(card, "rotateY", { duration: 0.45, ease: "power3.out" })
      const sheenX = gsap.quickSetter(card, "--feature-sheen-x", "%")
      return Observer.create({ target: card, type: "pointer", onMove: ({ event }) => { const box = card.getBoundingClientRect(); const x = (event.clientX - box.left) / box.width - 0.5; const y = (event.clientY - box.top) / box.height - 0.5; rotateX(y * -(options.tilt ?? 5)); rotateY(x * (options.tilt ?? 5)); sheenX((x + 0.5) * 100) }, onHoverEnd: () => { rotateX(0); rotateY(0); sheenX(50) } })
    })
    return () => { observers.forEach((observer) => observer.kill()); gsap.killTweensOf(cards); gsap.set(cards, { clearProps: "transform,--feature-sheen-x" }) }
  })
  return () => media.revert()
}

// endregion MATERIAL RESPONSE CARDS EXPERIENCE
