<script setup>
import { computed, onMounted, reactive } from "vue"
import { checkNativeProductionAvailability, nativeAvailability } from "../../native/availability"
import { loginNative, nativeSession, restoreNativeSession } from "../../native/auth"
import { nativeRuntimeConfig } from "../../native/config"

// =============================================================================
// region NATIVE SESSION GATE
// =============================================================================

const credentials = reactive({ email: "", password: "" })
const state = reactive({ submitting: false, error: "" })
const showGate = computed(() => nativeRuntimeConfig.isNative && !nativeSession.authenticated)
const serverMessage = computed(() => nativeAvailability.status === "offline"
  ? "This device is offline. Reconnect and try again."
  : `The ${nativeRuntimeConfig.appName} server is temporarily unavailable. Your saved sign-in is still safe.`)

onMounted(async () => {
  if (!nativeRuntimeConfig.isNative) return
  const available = await checkNativeProductionAvailability()
  if (available) await restoreNativeSession().catch(() => {})
  else nativeSession.ready = true
})

async function submitLogin() {
  state.submitting = true
  state.error = ""
  try {
    await loginNative(credentials.email, credentials.password)
    credentials.password = ""
  } catch (error) {
    state.error = error?.message || "Sign in failed."
  } finally {
    state.submitting = false
  }
}

// endregion NATIVE SESSION GATE
</script>

<template>
  <main v-if="nativeRuntimeConfig.isNative && !nativeSession.ready" class="desyium-native-session-gate" aria-busy="true">
    <section class="desyium-native-session-gate__card" role="status">Restoring your secure session</section>
  </main>
  <slot v-else-if="!showGate" />
  <main v-else class="desyium-native-session-gate">
    <section class="desyium-native-session-gate__card">
      <header>
        <p>Secure mobile access</p>
        <h1>{{ nativeRuntimeConfig.appName }}</h1>
      </header>
      <p v-if="nativeAvailability.status !== 'available'" class="desyium-native-session-gate__notice" role="status">{{ serverMessage }}</p>
      <form v-else @submit.prevent="submitLogin">
        <label>Email<input v-model.trim="credentials.email" type="email" autocomplete="username" required /></label>
        <label>Password<input v-model="credentials.password" type="password" autocomplete="current-password" required /></label>
        <p v-if="state.error" class="desyium-native-session-gate__error" role="alert">{{ state.error }}</p>
        <button type="submit" :disabled="state.submitting">{{ state.submitting ? "Signing in" : "Sign in" }}</button>
      </form>
    </section>
  </main>
</template>

<style scoped>
.desyium-native-session-gate{display:grid;min-height:100dvh;place-items:center;padding:max(1.25rem,env(safe-area-inset-top)) 1rem max(1.25rem,env(safe-area-inset-bottom));background:var(--theme-canvas);color:var(--theme-text)}
.desyium-native-session-gate__card{width:min(100%,28rem);padding:clamp(1.25rem,5vw,2rem);border:1px solid var(--theme-border);border-radius:var(--component-radius-card,1rem);background:var(--theme-surface-raised);box-shadow:0 1rem 3rem color-mix(in oklch,var(--theme-text) 10%,transparent)}
header p{margin:0 0 .25rem;color:var(--theme-text-muted);font-size:.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em}h1{margin:0 0 1.5rem;font-size:clamp(1.75rem,8vw,2.5rem)}form{display:grid;gap:1rem}label{display:grid;gap:.4rem;font-weight:650}input{width:100%;min-height:3rem;padding:.7rem .85rem;border:1px solid var(--theme-border);border-radius:var(--component-radius-field,.75rem);background:var(--theme-field,var(--theme-surface));color:var(--theme-text);font:inherit}input:focus{outline:2px solid var(--theme-primary);outline-offset:2px}button{min-height:3rem;border:0;border-radius:var(--component-radius-button,.75rem);background:var(--theme-primary);color:var(--theme-primary-foreground);font:inherit;font-weight:750}button:disabled{opacity:.65}.desyium-native-session-gate__notice,.desyium-native-session-gate__error{padding:.8rem;border-radius:.75rem}.desyium-native-session-gate__notice{background:color-mix(in oklch,var(--theme-warning) 14%,var(--theme-surface));color:var(--theme-text)}.desyium-native-session-gate__error{margin:0;background:color-mix(in oklch,var(--theme-error) 12%,var(--theme-surface));color:var(--theme-error)}
</style>
