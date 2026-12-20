import { gsap } from "gsap"
import { MotionPathPlugin } from "gsap/MotionPathPlugin"
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin"
import { ScrollTrigger } from "gsap/ScrollTrigger"

gsap.registerPlugin(MotionPathPlugin, DrawSVGPlugin, ScrollTrigger)

// =============================================================================
// region SVG MOTION PATH EXPERIENCE
// =============================================================================

export const mountSvgMotionPath = (root, options = {}) => {
  const path = root.querySelector(options.path ?? "[data-experience-path]")
  const traveller = root.querySelector(options.traveller ?? "[data-experience-traveller]")
  if (!path || !traveller) throw new Error("SVG motion path requires a path and traveller.")
  const media = gsap.matchMedia(root)
  media.add({ reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    if (conditions.reduceMotion) return gsap.set([path, traveller], { clearProps: "all" })
    return gsap.timeline({ scrollTrigger: { trigger: root, start: "clamp(top 82%)", once: true } })
      .from(path, { drawSVG: "0%", duration: options.duration ?? 1.6, ease: "power2.inOut" })
      .to(traveller, { motionPath: { path, align: path, alignOrigin: [0.5, 0.5], autoRotate: options.autoRotate ?? true }, duration: options.duration ?? 1.6, ease: "power2.inOut" }, 0)
  })
  return () => media.revert()
}

// endregion SVG MOTION PATH EXPERIENCE
