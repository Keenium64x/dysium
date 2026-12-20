import { gsap } from "gsap"

// =============================================================================
// region TIMELINE PLAYBACK EXPERIENCE
// Play an ordered process back as a self-running sequence with a transport. One GSAP timeline,
// one label per chapter; each chapter staggers its beats, fades in the stage evidence marked
// for it, wipes in anything marked for a sweep, then holds. The host reads state from
// data-experience-step on the stage, data-experience-playback on the root, and
// "experience:playback" events; the scrub input is written directly, never through framework
// state, so frames stay cheap. Reduced motion builds the same timeline at near-zero duration
// and parks it at the end; the transport still steps between chapters.
// =============================================================================

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

// Reduced motion is answered through gsap.matchMedia, not read once: when it
// changes mid-session the sequence is torn down and rebuilt at the new pace,
// so turning it on parks the sequence at its end state at once.
export const mountTimelinePlayback = (root, options = {}) => {
  const stage = root.querySelector(options.stage ?? "[data-experience-stage]")
  const chapters = gsap.utils.toArray(options.chapters ?? "[data-experience-chapter]", root)
  if (!stage || !chapters.length) throw new Error("Timeline playback requires a stage and chapters.")
  const media = gsap.matchMedia(root)
  media.add({ reduceMotion: "(prefers-reduced-motion: reduce)" }, ({ conditions }) => buildPlayback(root, stage, chapters, options, conditions.reduceMotion))
  return () => media.revert()
}

const buildPlayback = (root, stage, chapters, options, reduceMotion) => {
  const pace = reduceMotion ? 0 : 1
  const beatSelector = options.beats ?? "[data-experience-beat]"
  const revealAttribute = options.revealAttribute ?? "data-experience-reveal"
  const sweepAttribute = options.sweepAttribute ?? "data-experience-sweep"
  const hold = options.hold ?? 1.6
  const revealSpan = options.reveal ?? 1.1
  const sweepDuration = options.sweep ?? 1.2
  const control = (name) => root.querySelector(`[data-experience-${name}]`)
  const playControl = control("play")
  const prevControl = control("prev")
  const nextControl = control("next")
  const scrubControl = control("scrub")
  const speedControls = gsap.utils.toArray("[data-experience-speed]", root)
  const seekControls = gsap.utils.toArray("[data-experience-seek]", root)
  const tweened = new Set()
  const listeners = []
  const listen = (target, type, handler) => { if (!target) return; target.addEventListener(type, handler); listeners.push(() => target.removeEventListener(type, handler)) }

  const timeline = gsap.timeline({ paused: true, defaults: { ease: "power2.out" } })
  const labelTimes = []
  chapters.forEach((chapter, index) => {
    labelTimes.push(timeline.duration())
    timeline.addLabel(`chapter-${index}`)
    const beats = gsap.utils.toArray(beatSelector, chapter)
    const reveals = gsap.utils.toArray(`[${revealAttribute}="${index}"]`, root)
    const sweeps = gsap.utils.toArray(`[${sweepAttribute}="${index}"]`, root)
    beats.forEach((el) => tweened.add(el)); reveals.forEach((el) => tweened.add(el)); sweeps.forEach((el) => tweened.add(el))
    // Every tween of a chapter is positioned from the chapter's own label, never from the
    // previous chapter's hold; the hold starts when the longest of them has finished.
    const at = `chapter-${index}`
    const beatStagger = Math.min(0.12, 1.2 / Math.max(beats.length, 1)) * pace
    const revealEach = Math.min(0.06, revealSpan / Math.max(reveals.length, 1)) * pace
    const beatsSpan = beats.length ? 0.5 * pace + beatStagger * (beats.length - 1) : 0
    const revealsSpan = reveals.length ? (0.15 + 0.35) * pace + revealEach * (reveals.length - 1) : 0
    const content = Math.max(sweeps.length ? sweepDuration * pace : 0, beatsSpan, revealsSpan)
    if (sweeps.length) timeline.fromTo(sweeps, { clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)", duration: sweepDuration * pace, ease: "power2.inOut" }, at)
    if (beats.length) timeline.from(beats, { autoAlpha: 0, y: 14 * pace, duration: 0.5 * pace, stagger: beatStagger }, at)
    if (reveals.length) timeline.from(reveals, { autoAlpha: 0, duration: 0.35 * pace, stagger: { each: revealEach, from: "start" } }, `${at}+=${0.15 * pace}`)
    timeline.to({}, { duration: Math.max(hold * pace, 0.01) }, `${at}+=${content}`)
  })
  timeline.addLabel("end")

  let step = -1
  let playback = "paused"
  const report = () => {
    root.dataset.experiencePlayback = playback
    root.dispatchEvent(new CustomEvent("experience:playback", { detail: { step, steps: chapters.length, progress: timeline.progress(), playback } }))
  }
  const setPlayback = (next) => { if (playback === next) return; playback = next; if (playControl) playControl.dataset.experienceState = next; report() }
  const setStep = (index) => {
    if (index === step) return
    step = index
    stage.dataset.experienceStep = String(index)
    chapters.forEach((chapter, i) => chapter.toggleAttribute("data-experience-active", i === index))
    seekControls.forEach((el) => { const i = Number(el.dataset.experienceSeek); el.toggleAttribute("data-experience-active", i === index); el.toggleAttribute("data-experience-done", i < index); el.setAttribute("aria-current", i === index ? "step" : "false") })
    if (prevControl) prevControl.disabled = index === 0
    if (nextControl) nextControl.disabled = index === chapters.length - 1
    report()
  }
  const stepAt = (time) => { let found = 0; labelTimes.forEach((t, i) => { if (t <= time + 1e-6) found = i }); return found }
  timeline.eventCallback("onUpdate", () => {
    if (scrubControl) { scrubControl.value = String(Math.round(timeline.progress() * 1000)); scrubControl.setAttribute("aria-valuetext", `step ${stepAt(timeline.time()) + 1} of ${chapters.length}`) }
    setStep(stepAt(timeline.time()))
  })
  timeline.eventCallback("onComplete", () => setPlayback("ended"))

  const seekChapter = (index, keepPlaying = timeline.isActive()) => {
    const target = clamp(index, 0, chapters.length - 1)
    timeline.pause().seek(`chapter-${target}`, false)
    setStep(target)
    if (keepPlaying && pace) { timeline.play(); setPlayback("playing") } else setPlayback("paused")
  }
  const play = () => { if (timeline.progress() >= 1) timeline.restart(); else timeline.play(); setPlayback("playing") }
  const pause = () => { timeline.pause(); setPlayback("paused") }
  const toggle = () => (timeline.isActive() ? pause() : play())

  listen(playControl, "click", toggle)
  listen(prevControl, "click", () => seekChapter(stepAt(timeline.time()) - 1))
  listen(nextControl, "click", () => seekChapter(stepAt(timeline.time()) + 1))
  listen(scrubControl, "input", () => { timeline.pause().progress(Number(scrubControl.value) / 1000); setPlayback("paused") })
  seekControls.forEach((el) => listen(el, "click", () => seekChapter(Number(el.dataset.experienceSeek))))
  speedControls.forEach((el) => {
    if (el.tagName === "BUTTON") listen(el, "click", () => { timeline.timeScale(Number(el.dataset.experienceSpeed) || 1); speedControls.forEach((other) => other.setAttribute("aria-pressed", String(other === el))) })
    else listen(el, "change", () => timeline.timeScale(Number(el.value) || 1))
  })
  let hiddenWhilePlaying = false
  listen(document, "visibilitychange", () => { if (document.hidden) { hiddenWhilePlaying = timeline.isActive(); if (hiddenWhilePlaying) pause() } else if (hiddenWhilePlaying) play() })

  if (scrubControl) { scrubControl.min = "0"; scrubControl.max = "1000"; scrubControl.step = "1" }
  if (reduceMotion || options.autoplay === false) { timeline.progress(reduceMotion ? 1 : 0); setStep(stepAt(timeline.time())); setPlayback(reduceMotion ? "ended" : "paused") }
  else { setStep(0); play() }

  root.desyiumPlayback = Object.freeze({ play, pause, toggle, seek: seekChapter, get step() { return step }, get progress() { return timeline.progress() } })
  return () => {
    timeline.kill()
    listeners.forEach((remove) => remove())
    gsap.set([...tweened], { clearProps: "all" })
    chapters.forEach((chapter) => chapter.removeAttribute("data-experience-active"))
    seekControls.forEach((el) => { el.removeAttribute("data-experience-active"); el.removeAttribute("data-experience-done"); el.removeAttribute("aria-current") })
    delete stage.dataset.experienceStep
    delete root.dataset.experiencePlayback
    delete root.desyiumPlayback
    if (playControl) delete playControl.dataset.experienceState
  }
}

// endregion TIMELINE PLAYBACK EXPERIENCE
