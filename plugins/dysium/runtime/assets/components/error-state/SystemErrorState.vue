<script setup>
import { computed } from "vue"

// Nothing-here and it-broke are different facts. An error that does not say
// whether retrying is sensible leaves someone pressing a button that cannot
// work, or giving up on one that would.
const props = defineProps({
  // transient | permanent | permission | offline | partial-success
  kind: { type: String, required: true },
  action: { type: String, required: true },
  detail: { type: String, default: "" },
  succeeded: { type: Number, default: 0 },
  failed: { type: Number, default: 0 },
})

const emit = defineEmits(["retry"])

const copy = computed(() => {
  switch (props.kind) {
    case "transient":
      return { heading: `${props.action} did not complete`, body: "Nothing was changed. This usually works on a second attempt.", retry: true }
    case "permanent":
      return { heading: `${props.action} cannot be done`, body: "Retrying will fail the same way. The detail below says why.", retry: false }
    case "permission":
      return { heading: `You are not allowed to ${props.action.toLowerCase()}`, body: "Nothing was changed. Someone who manages this can grant it.", retry: false }
    case "offline":
      return { heading: `${props.action} is waiting for a connection`, body: "What you entered is kept and will be sent when the connection returns.", retry: true }
    case "partial-success":
      return { heading: `${props.action} finished incompletely`, body: `${props.succeeded} succeeded and ${props.failed} did not. Retrying affects only the ones that failed.`, retry: true }
    default:
      return { heading: `${props.action} failed`, body: "", retry: true }
  }
})
</script>

<template>
  <div class="system-error-state" data-system-component="error-state" :data-kind="kind" role="alert">
    <p class="system-error-state__heading">{{ copy.heading }}</p>
    <p v-if="copy.body" class="system-error-state__body">{{ copy.body }}</p>
    <p v-if="detail" class="system-error-state__detail">{{ detail }}</p>
    <button v-if="copy.retry" type="button" class="system-error-state__retry" @click="emit('retry')">Try again</button>
  </div>
</template>

<style scoped>
.system-error-state { display: grid; justify-items: start; gap: var(--spacing-2xs); padding: var(--spacing-s); border: var(--border-width-1) solid var(--theme-error); border-radius: var(--component-radius-block); background: var(--theme-surface); }
.system-error-state p { margin: 0; }
.system-error-state__heading { color: var(--theme-error); font-weight: var(--font-weight-700); }
.system-error-state__body { max-width: 48ch; color: var(--theme-text); line-height: var(--font-line-height-4); }
.system-error-state__detail { max-width: 48ch; color: var(--theme-text-muted); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
.system-error-state__retry { min-height: max(var(--control-height-lg), var(--control-tap-min)); padding-inline: var(--spacing-s); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); cursor: pointer; font-weight: var(--font-weight-600); }
</style>
