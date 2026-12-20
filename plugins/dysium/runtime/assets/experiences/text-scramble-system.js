import { gsap } from "gsap"

// =============================================================================
// region TEXT SCRAMBLE EXPERIENCE
// =============================================================================

export const mountTextScrambleSystem = (root, options = {}) => {
  const targets = gsap.utils.toArray(options.targets ?? "[data-feature-scramble]", root)
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
  const alphabet = options.alphabet ?? "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
  const timelines = targets.map((target) => {
    const finalText = target.dataset.featureScramble ?? target.textContent
    const proxy = { progress: 0 }
    target.setAttribute("aria-label", finalText)
    return gsap.to(proxy, { progress: 1, duration: options.duration ?? 0.75, delay: Number(target.dataset.featureDelay ?? 0), ease: "none", onUpdate: () => { const fixed = Math.floor(finalText.length * proxy.progress); target.textContent = [...finalText].map((character, index) => index < fixed || /\s/.test(character) ? character : alphabet[Math.floor(Math.random() * alphabet.length)]).join("") }, onComplete: () => { target.textContent = finalText } })
  })
  return () => { timelines.forEach((timeline) => timeline.kill()); targets.forEach((target) => { target.textContent = target.dataset.featureScramble ?? target.getAttribute("aria-label") ?? target.textContent; target.removeAttribute("aria-label") }) }
}

// endregion TEXT SCRAMBLE EXPERIENCE
