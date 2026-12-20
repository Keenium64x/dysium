<script setup>
import { computed } from "vue"
import { X } from "lucide-vue-next"

// Every active criterion is visible and removable. A filter nobody can see
// they applied is the defect this exists to prevent: the list looks short, the
// record looks missing, and nothing on screen says why.
const props = defineProps({
  // [{ id, label, value, removable }]
  active: { type: Array, default: () => [] },
  resultCount: { type: Number, default: null },
  totalCount: { type: Number, default: null },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(["remove", "clear"])

// Found on the board, in a browser: with no filters and no counts the whole
// component rendered empty, so a filter bar someone had deliberately placed
// looked like a layout bug. A control that is present says what it is for.
const summary = computed(() => {
  if (props.loading) return "Applying filters"
  if (props.resultCount === null) return props.active.length ? "" : "No filters applied"
  if (props.totalCount === null) return `${props.resultCount} shown`
  if (!props.active.length) return `${props.totalCount} in total, no filters applied`
  return `${props.resultCount} of ${props.totalCount} shown`
})

const hidden = computed(() => (props.resultCount !== null && props.totalCount !== null ? props.totalCount - props.resultCount : 0))
</script>

<template>
  <div class="system-filter-bar" data-system-component="filter-bar" :data-active="active.length || undefined">
    <ul v-if="active.length" class="system-filter-bar__list">
      <li v-for="entry in active" :key="entry.id" class="system-filter-bar__chip">
        <span class="system-filter-bar__name">{{ entry.label }}</span>
        <span class="system-filter-bar__value">{{ entry.value }}</span>
        <button v-if="entry.removable !== false" type="button" class="system-filter-bar__remove" :aria-label="`Remove the ${entry.label} filter`" @click="emit('remove', entry.id)"><X aria-hidden="true" /></button>
      </li>
    </ul>
    <p class="system-filter-bar__summary" role="status" aria-live="polite">
      {{ summary }}
      <span v-if="hidden > 0" class="system-filter-bar__hidden">{{ hidden }} hidden by filters</span>
    </p>
    <button v-if="active.length > 1" type="button" class="system-filter-bar__clear" @click="emit('clear')">Clear all filters</button>
  </div>
</template>

<style scoped>
.system-filter-bar { display: grid; gap: var(--spacing-2xs); min-width: 0; }
.system-filter-bar__list { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); margin: 0; padding: 0; list-style: none; }
.system-filter-bar__chip { display: flex; gap: var(--spacing-3xs); align-items: center; padding: var(--spacing-3xs) var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); background: var(--theme-accent-soft); font-size: var(--font-size--1); }
.system-filter-bar__name { color: var(--theme-text-muted); }
.system-filter-bar__value { color: var(--theme-text); font-weight: var(--font-weight-700); }
.system-filter-bar__remove { display: grid; min-width: var(--control-tap-min); min-height: var(--control-tap-min); place-items: center; border: 0; color: var(--theme-text-muted); background: transparent; cursor: pointer; }
.system-filter-bar__remove svg { width: var(--control-icon-size); height: var(--control-icon-size); }
.system-filter-bar__summary { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-filter-bar__hidden { color: var(--theme-primary); font-weight: var(--font-weight-700); }
.system-filter-bar__clear { justify-self: start; min-height: var(--control-tap-min); padding-inline: var(--spacing-2xs); border: 0; color: var(--theme-primary); background: transparent; cursor: pointer; font-weight: var(--font-weight-600); }
</style>
