import { gsap } from "gsap"
import { ScrollTrigger } from "gsap/ScrollTrigger"

gsap.registerPlugin(ScrollTrigger)

// =============================================================================
// region SPATIAL HERO EXPERIENCE
// =============================================================================

const disposeMaterial = (material) => {
  for (const value of Object.values(material)) if (value?.isTexture) value.dispose()
  material.dispose()
}

export const mountSpatialHero = async (root, options = {}) => {
  const mount = root.querySelector(options.mount ?? "[data-experience-canvas]")
  const fallback = root.querySelector(options.fallback ?? "[data-experience-fallback]")
  if (!mount) throw new Error("Spatial hero requires a canvas mount.")
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {}
  let destroyed = false, started = false, frame = 0, renderer, scene, camera, mesh, timeline
  const start = async () => {
    if (started || destroyed) return
    started = true
    try {
      const THREE = await import("three")
      if (destroyed) return
      scene = new THREE.Scene()
      camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100)
      camera.position.z = 4.4
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.maxDpr ?? 1.75))
      mount.append(renderer.domElement)
      mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, options.detail ?? 3), new THREE.MeshStandardMaterial({ color: options.color ?? 0x7c8cff, roughness: 0.32, metalness: 0.18 }))
      scene.add(mesh)
      scene.add(new THREE.HemisphereLight(0xffffff, 0x182038, 2.2))
      const resize = () => { const width = Math.max(1, mount.clientWidth); const height = Math.max(1, mount.clientHeight); renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix() }
      const render = () => { if (!destroyed) { renderer.render(scene, camera); frame = requestAnimationFrame(render) } }
      resize(); render()
      timeline = gsap.timeline({ scrollTrigger: { trigger: root, start: "top bottom", end: "bottom top", scrub: 0.8 } }).to(mesh.rotation, { y: Math.PI * 1.5, x: Math.PI * 0.28, ease: "none" }, 0).to(camera.position, { z: 3.7, ease: "none" }, 0)
      const resizeObserver = new ResizeObserver(resize)
      resizeObserver.observe(mount)
      const visibility = () => { cancelAnimationFrame(frame); if (!document.hidden) render() }
      document.addEventListener("visibilitychange", visibility)
      renderer.domElement.addEventListener("webglcontextlost", (event) => { event.preventDefault(); fallback?.removeAttribute("hidden") }, { once: true })
      root.__desyiumSpatialCleanup = () => { resizeObserver.disconnect(); document.removeEventListener("visibilitychange", visibility) }
      fallback?.setAttribute("hidden", "")
    } catch (error) {
      started = false
      fallback?.removeAttribute("hidden")
      root.dispatchEvent(new CustomEvent("desyium:experience-error", { detail: { id: "spatial-hero-three", error } }))
    }
  }
  const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); start() } }, { rootMargin: "240px" })
  observer.observe(root)
  return () => {
    destroyed = true; observer.disconnect(); cancelAnimationFrame(frame); timeline?.scrollTrigger?.kill(); timeline?.kill(); root.__desyiumSpatialCleanup?.()
    if (scene) scene.traverse((object) => { object.geometry?.dispose(); if (Array.isArray(object.material)) object.material.forEach(disposeMaterial); else if (object.material) disposeMaterial(object.material) })
    renderer?.dispose(); renderer?.forceContextLoss(); renderer?.domElement.remove()
  }
}

// endregion SPATIAL HERO EXPERIENCE
