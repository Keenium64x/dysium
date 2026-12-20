<script setup>
import { computed } from "vue"
import { AlertCircle, Check, RefreshCw } from "lucide-vue-next"
import { nativeRuntimeConfig } from "../../native/config"
import { pullToRefreshArmed as armed, pullToRefreshProgress as progress, pullToRefreshState as state } from "../../native/pullToRefresh"

// =============================================================================
// region NATIVE REFRESH INDICATOR
// =============================================================================

const label = computed(() => {
  if (state.refreshing) return `Refreshing ${nativeRuntimeConfig.appName}`
  if (state.outcome === "success") return `${nativeRuntimeConfig.appName} is up to date`
  if (state.outcome === "error") return "Refresh failed"
  return armed.value ? "Release to refresh" : "Pull to refresh"
})

const icon = computed(() => state.outcome === "success" ? Check : state.outcome === "error" ? AlertCircle : RefreshCw)

// endregion NATIVE REFRESH INDICATOR
</script>

<template>
  <div
    v-if="nativeRuntimeConfig.isNative"
    class="desyium-native-refresh"
    :class="{
      'is-visible': state.pulling || state.refreshing || state.outcome,
      'is-armed': armed,
      'is-refreshing': state.refreshing,
      'is-success': state.outcome === 'success',
      'is-error': state.outcome === 'error',
    }"
    :style="{ '--pull-distance': `${state.distance}px`, '--pull-progress': progress }"
    role="status"
    aria-live="polite"
  >
    <span class="desyium-native-refresh__icon"><component :is="icon" aria-hidden="true" /></span>
    <strong>{{ label }}</strong>
  </div>
</template>

<style scoped>
.desyium-native-refresh{position:fixed;z-index:60;top:env(safe-area-inset-top,0);left:50%;display:flex;min-height:2.75rem;align-items:center;gap:var(--spacing-2xs,.5rem);padding:var(--spacing-3xs,.375rem) var(--spacing-xs,.75rem);border:var(--border-width-1,1px) solid var(--theme-border);border-radius:999px;background:color-mix(in oklch,var(--theme-surface-raised) 94%,transparent);box-shadow:0 .5rem 1.5rem color-mix(in oklch,var(--theme-text) 12%,transparent);color:var(--theme-text-muted);font-size:var(--font-size--2,.75rem);opacity:0;pointer-events:none;transform:translate(-50%,calc(min(var(--pull-distance),5.5rem) - 4rem)) scale(calc(.84 + var(--pull-progress) * .16));transition:opacity 120ms ease,transform 120ms ease,border-color 120ms ease,color 120ms ease;backdrop-filter:blur(14px)}
.desyium-native-refresh.is-visible{opacity:1}.desyium-native-refresh.is-armed,.desyium-native-refresh.is-success{border-color:var(--theme-success);color:var(--theme-success)}.desyium-native-refresh.is-error{border-color:var(--theme-error);color:var(--theme-error)}
.desyium-native-refresh__icon{display:grid;width:1.75rem;height:1.75rem;place-items:center;border-radius:50%;background:var(--theme-surface)}.desyium-native-refresh svg{width:1rem;height:1rem;transform:rotate(calc(var(--pull-progress) * 220deg));transition:transform 80ms linear}.desyium-native-refresh.is-success svg,.desyium-native-refresh.is-error svg{transform:none}.desyium-native-refresh.is-refreshing svg{animation:desyium-native-refresh-spin .75s linear infinite}.desyium-native-refresh strong{white-space:nowrap}@keyframes desyium-native-refresh-spin{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){.desyium-native-refresh,.desyium-native-refresh svg{transition:none}.desyium-native-refresh.is-refreshing svg{animation-duration:1.2s}}
</style>
