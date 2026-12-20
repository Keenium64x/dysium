import { gsap } from "gsap"

// =============================================================================
// region CONTINUOUS MARQUEE EXPERIENCE
// =============================================================================

// Reduced motion is answered through gsap.matchMedia rather than read once,
// so turning it on mid-session stops the marquee and turning it off restarts
// it; the context kills the tween, and the returned cleanup drops listeners.
export const mountContinuousMarqueeField = (root, options = {}) => {
  const media = gsap.matchMedia(root)
  media.add({ reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    const track = root.querySelector(options.track ?? "[data-feature-marquee-track]")
    if (!track || conditions.reduceMotion) return
    const distance = track.scrollWidth / 2
    if (!distance) return
    const tween = gsap.to(track, { x: -distance, duration: options.duration ?? Math.max(12, distance / 45), ease: "none", repeat: -1, modifiers: { x: (value) => `${Number.parseFloat(value) % distance}px` } })
    const pause = () => tween.pause()
    const play = () => tween.play()
    root.addEventListener("pointerenter", pause); root.addEventListener("pointerleave", play); root.addEventListener("focusin", pause); root.addEventListener("focusout", play)
    return () => { tween.kill(); root.removeEventListener("pointerenter", pause); root.removeEventListener("pointerleave", play); root.removeEventListener("focusin", pause); root.removeEventListener("focusout", play); gsap.set(track, { clearProps: "transform" }) }
  })
  return () => media.revert()
}

// endregion CONTINUOUS MARQUEE EXPERIENCE
