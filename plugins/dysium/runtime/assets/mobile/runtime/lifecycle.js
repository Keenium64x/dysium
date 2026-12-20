import { App as CapacitorApp } from "@capacitor/app"
import { Network } from "@capacitor/network"
import { reactive } from "vue"
import { checkNativeProductionAvailability, markNativeOffline } from "./availability"
import { nativeSession, restoreNativeSession } from "./auth"
import { nativeRuntimeConfig } from "./config"

// =============================================================================
// region NATIVE LIFECYCLE AND NAVIGATION STATION
// =============================================================================

export const nativeState = reactive({ connected: true, connectionType: "unknown" })
let nativeBackConsumer = null
let cleanupListeners = []

export function registerNativeBackConsumer(consumer) {
  nativeBackConsumer = typeof consumer === "function" ? consumer : null
  return () => {
    if (nativeBackConsumer === consumer) nativeBackConsumer = null
  }
}

export function routeFromAppUrl(value) {
  try {
    const url = new URL(value)
    if (url.protocol === "https:" && url.hostname === "__PRODUCTION_HOST__") return `${url.pathname}${url.search}${url.hash}`
    if (url.protocol === `${nativeRuntimeConfig.appScheme}:`) {
      if (url.hostname === "open") return url.searchParams.get("path") || nativeRuntimeConfig.rootRoute
      const path = `/${url.hostname}${url.pathname}`.replace(/\/{2,}/g, "/")
      return `${path}${url.search}${url.hash}`
    }
  } catch {}
  return null
}

async function handleAppUrl(value, router) {
  const route = routeFromAppUrl(value)
  if (route?.startsWith(nativeRuntimeConfig.rootRoute)) await router.replace(route)
}

export async function handleNativeBack(router, exitApp = () => CapacitorApp.exitApp()) {
  if (nativeBackConsumer && await nativeBackConsumer()) return "consumed"
  const currentPath = router.currentRoute?.value?.path || nativeRuntimeConfig.rootRoute
  if (nativeSession.authenticated && currentPath !== nativeRuntimeConfig.rootRoute) {
    await router.replace(nativeRuntimeConfig.rootRoute)
    return "root"
  }
  await exitApp()
  return "exit"
}

async function restoreSessionAfterResume() {
  if (!nativeState.connected) return
  if (!await checkNativeProductionAvailability({ force: true })) return
  await restoreNativeSession().catch(() => {})
}

export async function initialiseNativeLifecycle(router) {
  if (!nativeRuntimeConfig.isNative) return () => {}
  const network = await Network.getStatus()
  Object.assign(nativeState, network)
  cleanupListeners = await Promise.all([
    Network.addListener("networkStatusChange", (status) => {
      Object.assign(nativeState, status)
      if (!status.connected) markNativeOffline()
      else checkNativeProductionAvailability({ force: true })
    }),
    CapacitorApp.addListener("appUrlOpen", ({ url }) => handleAppUrl(url, router)),
    CapacitorApp.addListener("appStateChange", ({ isActive }) => { if (isActive) restoreSessionAfterResume() }),
    CapacitorApp.addListener("backButton", () => handleNativeBack(router)),
  ])
  const launch = await CapacitorApp.getLaunchUrl()
  if (launch?.url) await handleAppUrl(launch.url, router)
  return disposeNativeLifecycle
}

export async function disposeNativeLifecycle() {
  await Promise.all(cleanupListeners.map((listener) => listener.remove()))
  cleanupListeners = []
  nativeBackConsumer = null
}

// endregion NATIVE LIFECYCLE AND NAVIGATION STATION
