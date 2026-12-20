import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

gsap.registerPlugin(ScrollTrigger)

// =============================================================================
// region PINNED CHAPTER STORY
// =============================================================================

export const mountPinnedChapterStory = (root, options = {}) => {
  const stage = root.querySelector(options.stage ?? "[data-experience-stage]")
  const chapters = gsap.utils.toArray(options.chapters ?? "[data-experience-chapter]", root)
  if (!stage || !chapters.length) throw new Error("Pinned chapter story requires a stage and chapters.")
  const media = gsap.matchMedia(root)
  media.add({ desktop: "(min-width: 900px)", reduceMotion: "(prefers-reduced-motion: reduce)" }, (context) => {
    const { desktop, reduceMotion } = context.conditions
    if (!desktop || reduceMotion) return
    const triggers = chapters.map((chapter, index) => ScrollTrigger.create({ trigger: chapter, start: "top center", end: "bottom center", onToggle: ({ isActive }) => { chapter.toggleAttribute("data-experience-active", isActive); if (isActive) stage.dataset.experienceStep = String(index) } }))
    const pin = ScrollTrigger.create({ trigger: root, start: "top top", end: "bottom bottom", pin: stage })
    return () => { pin.kill(); triggers.forEach((trigger) => trigger.kill()); chapters.forEach((chapter) => chapter.removeAttribute("data-experience-active")); delete stage.dataset.experienceStep }
  })
  return () => media.revert()
}

// endregion PINNED CHAPTER STORY
