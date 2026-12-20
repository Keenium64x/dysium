import { gsap } from "gsap"

// =============================================================================
// region SECTOR LIGHT SWEEP EXPERIENCE
// Sweep a lit sector round a centre once per declared period, like a lamp or
// radar beam. The template writes two custom properties on
// [data-experience-sweep-light]: --experience-sweep-angle (the beam's
// bearing) and --experience-sweep-width (the arc it lights), and the host's
// CSS draws the sector with them, typically a conic-gradient, so the light
// is styled by tokens and never by this file. Angles come from elapsed time,
// so the loop has no seam. Like any endless loop it owes a pause control
// (WCAG 2.2.2), a pause off screen and in a hidden tab, and under reduced
// motion a still bearing (options.still, default 0) with the sector lit.
// =============================================================================

export const mountSectorLightSweep = (root, options = {}) => {
  const light = root.querySelector(options.light ?? "[data-experience-sweep-light]")
  const pauseControl = root.querySelector(options.pause ?? "[data-experience-pause]")
  if (!light) throw new Error("Sector light sweep requires a [data-experience-sweep-light] element.")
  if (!pauseControl) throw new Error("Sector light sweep requires a pause control ([data-experience-pause]); motion that runs past five seconds must be stoppable.")
  const period = Number(options.period ?? root.dataset?.experiencePeriod ?? 8)
  if (!(period > 0)) throw new Error("Sector light sweep requires a positive period in seconds.")
  const still = Number(options.still ?? 0)
  const setAngle = gsap.quickSetter(light, "--experience-sweep-angle", "deg")
  gsap.quickSetter(light, "--experience-sweep-width", "deg")(Number(options.sector ?? 36))
  const media = gsap.matchMedia(root)
  media.add({ reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    if (conditions.reduceMotion) { setAngle(still); return }
    let elapsed = 0, userPaused = false, offscreen = false
    const draw = () => setAngle((still + (elapsed / period) * 360) % 360)
    const frame = (time, deltaTime) => { if (userPaused || offscreen || document.hidden) return; elapsed += deltaTime / 1000; draw() }
    const toggle = () => { userPaused = !userPaused; pauseControl.setAttribute("aria-pressed", String(userPaused)) }
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => { offscreen = !entries.some((entry) => entry.isIntersecting) }) : null
    observer?.observe(root)
    pauseControl.setAttribute("aria-pressed", "false")
    pauseControl.addEventListener("click", toggle)
    gsap.ticker.add(frame)
    draw()
    return () => {
      gsap.ticker.remove(frame)
      observer?.disconnect()
      pauseControl.removeEventListener("click", toggle)
      pauseControl.removeAttribute("aria-pressed")
      setAngle(still)
    }
  })
  return () => media.revert()
}

// endregion SECTOR LIGHT SWEEP EXPERIENCE
