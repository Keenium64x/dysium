import { gsap } from "gsap"
import { Observer } from "gsap/Observer"

gsap.registerPlugin(Observer)

// =============================================================================
// region POINTER PARALLAX EXPERIENCE
// =============================================================================

// Pointer fineness and reduced motion are answered through gsap.matchMedia,
// so either changing mid-session stops or starts the parallax instead of
// keeping what was true at mount.
export const mountPointerParallaxField = (root, options = {}) => {
  const media = gsap.matchMedia(root)
  media.add({ finePointer: "(hover: hover) and (pointer: fine)", reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    if (!conditions.finePointer || conditions.reduceMotion) return
    const layers = gsap.utils.toArray(options.layers ?? "[data-experience-depth]", root).slice(0, options.layerLimit ?? 6)
    const setters = layers.map((layer, index) => {
      const depth = Number(layer.dataset.experienceDepth ?? index + 1)
      return { x: gsap.quickTo(layer, "x", { duration: 0.6, ease: "power3.out" }), y: gsap.quickTo(layer, "y", { duration: 0.6, ease: "power3.out" }), depth }
    })
    const observer = Observer.create({ target: root, type: "pointer", onMove: ({ event }) => { const bounds = root.getBoundingClientRect(); const x = (event.clientX - bounds.left) / bounds.width - 0.5; const y = (event.clientY - bounds.top) / bounds.height - 0.5; setters.forEach((setter) => { setter.x(x * setter.depth * (options.strength ?? 8)); setter.y(y * setter.depth * (options.strength ?? 8)) }) }, onHoverEnd: () => setters.forEach((setter) => { setter.x(0); setter.y(0) }) })
    return () => { observer.kill(); gsap.killTweensOf(layers); gsap.set(layers, { clearProps: "transform" }) }
  })
  return () => media.revert()
}

// endregion POINTER PARALLAX EXPERIENCE
