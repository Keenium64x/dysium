<script setup>
import { computed } from "vue"

// Five different facts wore one message. "No results" shown for a list that
// has never had anything in it, for a filter that excluded everything, and for
// a request that failed are three different situations with three different
// next actions, and showing one for another sends someone looking for a record
// that was never there.
const props = defineProps({
  // never-populated | filtered-to-nothing | search-found-nothing |
  // permission-denied | failed-to-load
  reason: { type: String, required: true },
  subject: { type: String, required: true },
  query: { type: String, default: "" },
  actionLabel: { type: String, default: "" },
})

const emit = defineEmits(["act"])

const copy = computed(() => {
  const subject = props.subject
  switch (props.reason) {
    case "never-populated":
      return { heading: `No ${subject} yet`, body: `Nothing has been added. The first one you add will appear here.` }
    case "filtered-to-nothing":
      return { heading: `No ${subject} match these filters`, body: `There are ${subject} here, but none match what is currently filtered. Clearing a filter will bring them back.` }
    case "search-found-nothing":
      return { heading: `Nothing matches ${props.query || "that search"}`, body: `There are ${subject} here, but none match what you typed.` }
    case "permission-denied":
      return { heading: `You cannot see these ${subject}`, body: `They exist, but your role does not include them. Someone who manages this can give you access.` }
    case "failed-to-load":
      return { heading: `Could not load ${subject}`, body: `The request did not complete, so this is not a claim that there are none.` }
    default:
      return { heading: `No ${subject}`, body: "" }
  }
})
</script>

<template>
  <div class="system-empty-state" data-system-component="empty-state" :data-reason="reason" role="status" aria-live="polite">
    <p class="system-empty-state__heading">{{ copy.heading }}</p>
    <p v-if="copy.body" class="system-empty-state__body">{{ copy.body }}</p>
    <button v-if="actionLabel" type="button" class="system-empty-state__action" @click="emit('act')">{{ actionLabel }}</button>
  </div>
</template>

<style scoped>
.system-empty-state { display: grid; justify-items: start; gap: var(--spacing-2xs); padding: var(--spacing-m); border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-block); background: var(--theme-surface); }
.system-empty-state p { margin: 0; }
.system-empty-state__heading { color: var(--theme-text); font-weight: var(--font-weight-700); }
.system-empty-state__body { max-width: 48ch; color: var(--theme-text-muted); line-height: var(--font-line-height-4); }
.system-empty-state__action { min-height: max(var(--control-height-lg), var(--control-tap-min)); padding-inline: var(--spacing-s); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); cursor: pointer; font-weight: var(--font-weight-600); }
.system-empty-state__action:hover { background: var(--theme-popup); }
.system-empty-state[data-reason="failed-to-load"], .system-empty-state[data-reason="permission-denied"] { border-style: solid; }
</style>
