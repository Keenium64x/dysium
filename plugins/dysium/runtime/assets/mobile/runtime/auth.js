import { reactive } from "vue"
import { absoluteNativeUrl, nativeRuntimeConfig } from "./config"
import { isUnavailableHttpStatus, markNativeServerUnavailable, noteNativeResponse } from "./availability"
import { readSecureValue, removeSecureValue, writeSecureValue } from "./secureStore"

// =============================================================================
// region NATIVE JWT SESSION STATION
// =============================================================================

const tokenKey = "tokens"
const expirySkewMs = 60_000
const invalidSessionStatuses = new Set([401, 403])
let refreshRequest = null
let volatileTokens = null

export const nativeSession = reactive({
  ready: !nativeRuntimeConfig.isNative,
  authenticated: !nativeRuntimeConfig.isNative,
  user: "",
  error: "",
})

export class MobileAuthRequestError extends Error {
  constructor(message, { status = 0, unavailable = false } = {}) {
    super(message)
    this.name = "MobileAuthRequestError"
    this.status = Number(status)
    this.invalidSession = invalidSessionStatuses.has(this.status)
    this.unavailable = unavailable
  }
}

async function postMobileAuth(method, values) {
  let response
  try {
    response = await fetch(absoluteNativeUrl(`/api/method/${nativeRuntimeConfig.apiNamespace}.${method}`), {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(values),
    })
  } catch (error) {
    markNativeServerUnavailable()
    throw new MobileAuthRequestError(error.message || `${nativeRuntimeConfig.appName} could not reach the production server.`, { unavailable: true })
  }
  if (isUnavailableHttpStatus(response.status)) markNativeServerUnavailable()
  else noteNativeResponse(response)
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.exc_type || payload.exception) {
    throw new MobileAuthRequestError(
      payload.message || (method === "login_mobile" ? "Your email or password is incorrect." : "Your mobile session has expired. Sign in again."),
      { status: response.status, unavailable: isUnavailableHttpStatus(response.status) },
    )
  }
  return payload.message || payload
}

async function storeTokenResponse(payload) {
  if (!payload?.access_token || !payload?.refresh_token) throw new Error(`${nativeRuntimeConfig.appName} returned an incomplete mobile session`)
  const tokens = {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    tokenType: payload.token_type || nativeRuntimeConfig.authScheme,
    expiresAt: Date.now() + Number(payload.expires_in || 900) * 1000,
  }
  volatileTokens = tokens
  await writeSecureValue(tokenKey, tokens)
  return tokens
}

async function readTokenPair() {
  if (volatileTokens?.accessToken) return volatileTokens
  try {
    const tokens = await readSecureValue(tokenKey)
    if (tokens?.accessToken) volatileTokens = tokens
    return tokens
  } catch {
    return null
  }
}

function setNativeSession(user) {
  nativeSession.user = String(user || "")
  nativeSession.authenticated = Boolean(nativeSession.user && nativeSession.user !== "Guest")
  nativeSession.error = ""
}

export async function loginNative(email, password) {
  if (!nativeRuntimeConfig.isNative) throw new Error("Native authentication is only available in the installed app")
  const payload = await postMobileAuth("login_mobile", {
    email, password,
    device_name: `${nativeRuntimeConfig.platform} ${nativeRuntimeConfig.appName} app`,
  })
  await storeTokenResponse(payload)
  setNativeSession(payload.user)
  return payload
}

export async function restoreNativeSession() {
  if (!nativeRuntimeConfig.isNative) return { user: window.boot?.user || "" }
  nativeSession.ready = false
  try {
    const accessToken = await getNativeAccessToken()
    if (!accessToken) {
      setNativeSession("")
      return null
    }
    const user = await validateNativeIdentity(accessToken)
    setNativeSession(user)
    return { user }
  } catch (error) {
    if (error?.invalidSession) {
      await clearNativeTokens()
      setNativeSession("")
      return null
    }
    nativeSession.error = error?.message || "The production server is temporarily unavailable. Your saved session is safe."
    throw error
  } finally {
    nativeSession.ready = true
  }
}

export async function getNativeAccessToken({ forceRefresh = false } = {}) {
  if (!nativeRuntimeConfig.isNative) return null
  const tokens = await readTokenPair()
  if (!tokens?.accessToken) return null
  if (!forceRefresh && Number(tokens.expiresAt) > Date.now() + expirySkewMs) return tokens.accessToken
  if (!tokens.refreshToken) {
    await clearNativeTokens()
    return null
  }
  return refreshNativeAccessToken(tokens.refreshToken)
}

async function refreshNativeAccessToken(refreshToken) {
  if (refreshRequest) return refreshRequest
  refreshRequest = postMobileAuth("refresh_mobile_session", { refresh_token: refreshToken })
    .then(storeTokenResponse)
    .then((tokens) => tokens.accessToken)
    .catch(async (error) => {
      if (error?.invalidSession) await clearNativeTokens()
      throw error
    })
    .finally(() => { refreshRequest = null })
  return refreshRequest
}

export async function nativeAuthenticatedFetch(path, options = {}) {
  if (!nativeRuntimeConfig.isNative) return fetch(path, options)
  const accessToken = await getNativeAccessToken()
  if (!accessToken) throw new MobileAuthRequestError("Sign in to continue.", { status: 401 })
  const request = (token) => fetch(absoluteNativeUrl(path), {
    ...options,
    headers: { Accept: "application/json", ...(options.headers || {}), Authorization: `${nativeRuntimeConfig.authScheme} ${token}` },
  })
  let response = await request(accessToken)
  if (response.status === 401) response = await request(await getNativeAccessToken({ forceRefresh: true }))
  if (invalidSessionStatuses.has(response.status)) await clearNativeTokens()
  noteNativeResponse(response)
  return response
}

export async function clearNativeTokens({ revoke = false } = {}) {
  if (!nativeRuntimeConfig.isNative) return
  const tokens = await readTokenPair()
  if (revoke && tokens?.refreshToken) await postMobileAuth("logout_mobile", { refresh_token: tokens.refreshToken }).catch(() => {})
  volatileTokens = null
  await removeSecureValue(tokenKey).catch(() => {})
  setNativeSession("")
}

async function validateNativeIdentity(accessToken) {
  let response
  try {
    response = await fetch(absoluteNativeUrl("/api/method/frappe.auth.get_logged_user"), {
      headers: { Accept: "application/json", Authorization: `${nativeRuntimeConfig.authScheme} ${accessToken}` },
      cache: "no-store",
    })
  } catch (error) {
    markNativeServerUnavailable()
    throw new MobileAuthRequestError(error.message || `${nativeRuntimeConfig.appName} could not validate this device session.`, { unavailable: true })
  }
  if (isUnavailableHttpStatus(response.status)) markNativeServerUnavailable()
  else noteNativeResponse(response)
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.exc_type || payload.exception) {
    throw new MobileAuthRequestError(payload.message || "Your mobile session could not be validated.", { status: response.status, unavailable: isUnavailableHttpStatus(response.status) })
  }
  const user = String(payload.message || "").trim()
  if (!user || user === "Guest") throw new MobileAuthRequestError("Your mobile session has expired. Sign in again.", { status: 401 })
  return user
}

// endregion NATIVE JWT SESSION STATION
