import { gsap } from "gsap"

// =============================================================================
// region CONTINUOUS MECHANISM EXPERIENCE
// Turn a gear train, dial or rotor continuously at a declared period. The first
// [data-experience-gear] is the driver and makes one revolution per period;
// each other gear turns at the mesh ratio, driver teeth over its own teeth
// (data-experience-teeth), the other way round, or at data-experience-ratio
// when it is not meshed (a negative ratio reverses it). Angles come from
// elapsed time rather than a repeating tween, so any ratio loops without a
// seam and every gear stays in phase. A loop that never ends owes what a
// finite one does not: a pause control (WCAG 2.2.2, motion over five
// seconds), a pause when off screen or in a hidden tab, and under reduced
// motion a still state at data-experience-still degrees (default 0).
// =============================================================================

const gearRatio = (gear, driverTeeth) => {
  if (gear.dataset.experienceRatio !== undefined) return Number(gear.dataset.experienceRatio)
  const teeth = Number(gear.dataset.experienceTeeth)
  return driverTeeth && teeth ? -driverTeeth / teeth : 1
}

export const mountContinuousMechanism = (root, options = {}) => {
  const gears = gsap.utils.toArray(options.gears ?? "[data-experience-gear]", root)
  const pauseControl = root.querySelector(options.pause ?? "[data-experience-pause]")
  if (!gears.length) throw new Error("Continuous mechanism requires at least one [data-experience-gear].")
  if (!pauseControl) throw new Error("Continuous mechanism requires a pause control ([data-experience-pause]); motion that runs past five seconds must be stoppable.")
  const period = Number(options.period ?? root.dataset?.experiencePeriod ?? 12)
  if (!(period > 0)) throw new Error("Continuous mechanism requires a positive period in seconds.")
  const driverTeeth = Number(gears[0].dataset.experienceTeeth)
  const train = gears.map((gear, index) => ({ still: Number(gear.dataset.experienceStill ?? 0), ratio: index === 0 ? 1 : gearRatio(gear, driverTeeth), set: gsap.quickSetter(gear, "rotation", "deg") }))
  const media = gsap.matchMedia(root)
  media.add({ reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => {
    if (conditions.reduceMotion) { train.forEach((gear) => gear.set(gear.still)); return }
    let elapsed = 0, userPaused = false, offscreen = false
    const draw = () => train.forEach((gear) => gear.set(gear.still + (((elapsed / period) * 360 * gear.ratio) % 360)))
    const frame = (time, deltaTime) => { if (userPaused || offscreen || document.hidden) return; elapsed += deltaTime / 1000; draw() }
    const toggle = () => { userPaused = !userPaused; pauseControl.setAttribute("aria-pressed", String(userPaused)) }
    const visibility = () => { if (!document.hidden) draw() }
    const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => { offscreen = !entries.some((entry) => entry.isIntersecting) }) : null
    observer?.observe(root)
    pauseControl.setAttribute("aria-pressed", "false")
    pauseControl.addEventListener("click", toggle)
    document.addEventListener("visibilitychange", visibility)
    gsap.ticker.add(frame)
    draw()
    return () => {
      gsap.ticker.remove(frame)
      observer?.disconnect()
      pauseControl.removeEventListener("click", toggle)
      pauseControl.removeAttribute("aria-pressed")
      document.removeEventListener("visibilitychange", visibility)
      train.forEach((gear) => gear.set(gear.still))
    }
  })
  return () => media.revert()
}

// endregion CONTINUOUS MECHANISM EXPERIENCE
