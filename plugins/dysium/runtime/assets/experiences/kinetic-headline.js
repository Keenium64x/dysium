import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"
import { SplitText } from "gsap/SplitText"

gsap.registerPlugin(ScrollTrigger, SplitText)

// =============================================================================
// region KINETIC HEADLINE EXPERIENCE
// =============================================================================

export const mountKineticHeadline = (root, options = {}) => {
  const heading = root.matches?.(options.heading ?? "[data-experience-heading]") ? root : root.querySelector(options.heading ?? "[data-experience-heading]")
  if (!heading) throw new Error("Kinetic headline requires one semantic heading.")
  const media = gsap.matchMedia(root)
  media.add({ reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    if (conditions.reduceMotion) return gsap.set(heading, { clearProps: "all" })
    const split = SplitText.create(heading, {
      type: options.type ?? "lines,words",
      linesClass: options.linesClass ?? "desyium-split-line",
      autoSplit: true,
      onSplit(self) {
        return gsap.from(options.unit === "lines" ? self.lines : self.words, { yPercent: 110, rotate: options.rotate ?? 2, autoAlpha: 0, duration: options.duration ?? 0.8, stagger: options.stagger ?? 0.055, ease: options.ease ?? "power4.out", scrollTrigger: { trigger: root, start: "clamp(top 84%)", once: true } })
      },
    })
    return () => split.revert()
  })
  return () => media.revert()
}

// endregion KINETIC HEADLINE EXPERIENCE
