import { Capacitor } from "@capacitor/core"

// =============================================================================
// region NATIVE RUNTIME CONFIGURATION
// =============================================================================

const platform = Capacitor.getPlatform()
const isNative = Capacitor.isNativePlatform()
export const PRODUCTION_ORIGIN = "__PRODUCTION_ORIGIN__"

export const nativeRuntimeConfig = Object.freeze({
  isNative,
  platform,
  isAndroid: platform === "android",
  isIos: platform === "ios",
  apiBaseUrl: isNative ? PRODUCTION_ORIGIN : "",
  webBaseUrl: isNative ? PRODUCTION_ORIGIN : window.location.origin,
  apiNamespace: "__API_NAMESPACE__",
  rootRoute: "__ROOT_ROUTE__",
  appScheme: "__APP_SLUG__",
  authScheme: "__AUTH_SCHEME__",
  appName: "__APP_NAME__",
})

export function absoluteNativeUrl(path = "") {
  if (/^https?:\/\//i.test(path)) {
    if (!nativeRuntimeConfig.isNative) return path
    const requestedUrl = new URL(path)
    return `${PRODUCTION_ORIGIN}${requestedUrl.pathname}${requestedUrl.search}${requestedUrl.hash}`
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`
  return `${nativeRuntimeConfig.apiBaseUrl}${normalizedPath}`
}

export function requireNativeConfiguration() {
  if (!nativeRuntimeConfig.isNative) return
  if (nativeRuntimeConfig.apiBaseUrl !== PRODUCTION_ORIGIN || nativeRuntimeConfig.webBaseUrl !== PRODUCTION_ORIGIN) {
    throw new Error(`The installed ${nativeRuntimeConfig.appName} app must use ${PRODUCTION_ORIGIN}`)
  }
}

// endregion NATIVE RUNTIME CONFIGURATION
