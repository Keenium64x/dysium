import { Network } from "@capacitor/network"
import { reactive } from "vue"
import { absoluteNativeUrl, nativeRuntimeConfig } from "./config"

// =============================================================================
// region PRODUCTION AVAILABILITY STATION
// =============================================================================

const unavailableStatuses = new Set([408, 429, 502, 503, 504])
let activeHealthCheck = null

export const nativeAvailability = reactive({
  status: nativeRuntimeConfig.isNative ? "checking" : "available",
  checking: nativeRuntimeConfig.isNative,
  lastCheckedAt: null,
})

export const productionHost = new URL(nativeRuntimeConfig.webBaseUrl).host
export const isUnavailableHttpStatus = (status) => unavailableStatuses.has(Number(status))

export function markNativeOffline() {
  if (!nativeRuntimeConfig.isNative) return
  Object.assign(nativeAvailability, { status: "offline", checking: false })
}

export function markNativeServerUnavailable() {
  if (!nativeRuntimeConfig.isNative) return
  Object.assign(nativeAvailability, { status: "server-unavailable", checking: false })
}

export function markNativeServerReachable() {
  if (!nativeRuntimeConfig.isNative) return
  Object.assign(nativeAvailability, { status: "available", checking: false, lastCheckedAt: Date.now() })
}

export function noteNativeResponse(response) {
  if (!nativeRuntimeConfig.isNative) return
  if (isUnavailableHttpStatus(response?.status)) markNativeServerUnavailable()
  else markNativeServerReachable()
}

export async function checkNativeProductionAvailability({ force = false } = {}) {
  if (!nativeRuntimeConfig.isNative) return true
  if (activeHealthCheck && !force) return activeHealthCheck
  Object.assign(nativeAvailability, { checking: true, status: "checking" })
  activeHealthCheck = runHealthCheck().finally(() => { activeHealthCheck = null })
  return activeHealthCheck
}

async function runHealthCheck() {
  const network = await Network.getStatus().catch(() => ({ connected: true }))
  if (!network.connected) {
    markNativeOffline()
    return false
  }
  try {
    const response = await fetch(absoluteNativeUrl("/api/method/ping"), { headers: { Accept: "application/json" }, cache: "no-store" })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok || payload.message !== "pong") {
      markNativeServerUnavailable()
      return false
    }
    markNativeServerReachable()
    return true
  } catch {
    markNativeServerUnavailable()
    return false
  }
}

// endregion PRODUCTION AVAILABILITY STATION
