import { computed, onBeforeUnmount, onMounted, reactive } from "vue"
import { nativeRuntimeConfig } from "./config"

// =============================================================================
// region NATIVE PULL TO REFRESH STATION
// =============================================================================

const refreshThreshold = 80
const revealThreshold = 24
const maxPullDistance = 116
const outcomeHoldMs = 800
export const nativeRefreshReplayEvent = "__REFRESH_EVENT__"

export const pullToRefreshState = reactive({ distance: 0, pulling: false, refreshing: false, outcome: "" })
export const pullToRefreshArmed = computed(() => pullToRefreshState.distance >= refreshThreshold)
export const pullToRefreshProgress = computed(() => Math.min(pullToRefreshState.distance / refreshThreshold, 1))

let activeRefresh = null
let outcomeTimer = null

export function createNativePullController(refresh) {
  let touchStartX = null
  let touchStartY = null
  let tracking = false
  let scrollSurface = null

  function handleTouchStart(event) {
    if (!nativeRuntimeConfig.isNative || pullToRefreshState.refreshing || event.touches.length !== 1 || shouldIgnoreTarget(event.target)) return
    scrollSurface = resolveScrollSurface(event.target)
    if (!isScrollSurfaceAtTop(scrollSurface)) return
    clearOutcome()
    touchStartX = event.touches[0].clientX
    touchStartY = event.touches[0].clientY
    tracking = true
  }

  function handleTouchMove(event) {
    if (!tracking || touchStartY === null || event.touches.length !== 1) return
    const horizontalDistance = Math.abs(event.touches[0].clientX - touchStartX)
    const verticalDistance = event.touches[0].clientY - touchStartY
    if (horizontalDistance > Math.max(12, Math.abs(verticalDistance) * 0.8) || verticalDistance <= 0 || !isScrollSurfaceAtTop(scrollSurface)) {
      resetPull()
      return
    }
    event.preventDefault()
    pullToRefreshState.distance = Math.min(maxPullDistance, Math.round(verticalDistance * 0.5))
    pullToRefreshState.pulling = pullToRefreshState.distance >= revealThreshold
  }

  async function handleTouchEnd() {
    if (!tracking) return false
    const shouldRefresh = pullToRefreshArmed.value
    stopTracking()
    if (!shouldRefresh) {
      resetPull()
      return false
    }
    Object.assign(pullToRefreshState, { refreshing: true, pulling: false, distance: refreshThreshold })
    let outcome = "success"
    try {
      activeRefresh ||= Promise.resolve().then(refresh).finally(() => { activeRefresh = null })
      if ((await activeRefresh) === false) outcome = "error"
    } catch {
      outcome = "error"
    } finally {
      pullToRefreshState.refreshing = false
      showOutcome(outcome)
    }
    return true
  }

  function stopTracking() {
    tracking = false
    touchStartX = null
    touchStartY = null
    scrollSurface = null
  }

  function resetPull() {
    stopTracking()
    pullToRefreshState.pulling = false
    if (!pullToRefreshState.refreshing && !pullToRefreshState.outcome) pullToRefreshState.distance = 0
  }

  return { handleTouchStart, handleTouchMove, handleTouchEnd, resetPull }
}

export function useNativePullToRefresh(refresh) {
  const controller = createNativePullController(refresh)
  onMounted(() => {
    if (!nativeRuntimeConfig.isNative) return
    window.addEventListener("touchstart", controller.handleTouchStart, { passive: true })
    window.addEventListener("touchmove", controller.handleTouchMove, { passive: false })
    window.addEventListener("touchend", controller.handleTouchEnd, { passive: true })
    window.addEventListener("touchcancel", controller.resetPull, { passive: true })
  })
  onBeforeUnmount(() => {
    window.removeEventListener("touchstart", controller.handleTouchStart)
    window.removeEventListener("touchmove", controller.handleTouchMove)
    window.removeEventListener("touchend", controller.handleTouchEnd)
    window.removeEventListener("touchcancel", controller.resetPull)
    controller.resetPull()
    clearOutcome()
  })
}

function resolveScrollSurface(target) {
  let element = target instanceof Element ? target : null
  while (element && element !== document.body && element !== document.documentElement) {
    const { overflowY } = window.getComputedStyle(element)
    if (/(auto|scroll|overlay)/.test(overflowY) && element.scrollHeight > element.clientHeight + 1) return element
    element = element.parentElement
  }
  return document.scrollingElement || document.documentElement
}

function isScrollSurfaceAtTop(scrollSurface) {
  if (!scrollSurface) return window.scrollY <= 1
  const isRoot = scrollSurface === document.documentElement || scrollSurface === document.body
  return (isRoot ? window.scrollY : scrollSurface.scrollTop) <= 1
}

function shouldIgnoreTarget(target) {
  return target instanceof Element && Boolean(target.closest("[data-native-pull-ignore]"))
}

function showOutcome(outcome) {
  Object.assign(pullToRefreshState, { pulling: false, outcome, distance: refreshThreshold })
  if (outcome === "success") window.dispatchEvent(new CustomEvent(nativeRefreshReplayEvent))
  window.clearTimeout(outcomeTimer)
  outcomeTimer = window.setTimeout(clearOutcome, outcomeHoldMs)
}

function clearOutcome() {
  window.clearTimeout(outcomeTimer)
  outcomeTimer = null
  pullToRefreshState.outcome = ""
  if (!pullToRefreshState.refreshing && !pullToRefreshState.pulling) pullToRefreshState.distance = 0
}

// endregion NATIVE PULL TO REFRESH STATION
