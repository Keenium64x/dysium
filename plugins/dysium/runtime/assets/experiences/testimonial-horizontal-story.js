import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

gsap.registerPlugin(ScrollTrigger)

// =============================================================================
// region HORIZONTAL EVIDENCE STORY
// =============================================================================

export const mountTestimonialHorizontalStory = (root, options = {}) => {
  const viewport = root.querySelector(options.viewport ?? "[data-experience-viewport]")
  const track = root.querySelector(options.track ?? "[data-experience-track]")
  if (!viewport || !track) throw new Error("Horizontal story requires viewport and track anatomy.")
  const media = gsap.matchMedia(root)
  media.add({ desktop: "(min-width: 768px)", reduceMotion: "(prefers-reduced-motion: reduce)" }, (context) => {
    const { desktop, reduceMotion } = context.conditions
    const distance = () => Math.max(0, track.scrollWidth - viewport.clientWidth)
    if (!desktop || reduceMotion || distance() === 0) return gsap.set(track, { clearProps: "transform" })
    const tween = gsap.to(track, { x: () => -distance(), ease: "none", scrollTrigger: { trigger: root, start: "top top", end: () => `+=${Math.max(window.innerHeight, distance())}`, scrub: options.scrub ?? 0.6, pin: viewport, invalidateOnRefresh: true, anticipatePin: 1 } })
    return () => tween.kill()
  })
  return () => media.revert()
}

// endregion HORIZONTAL EVIDENCE STORY
