<script setup>
import { computed } from "vue"
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-vue-next"

// Which field and which direction, in text rather than only in an arrow. An
// arrow alone is unreadable to a screen reader and ambiguous to everyone else.
const props = defineProps({
  // [{ id, label }]
  fields: { type: Array, required: true },
  field: { type: String, default: "" },
  // ascending | descending
  direction: { type: String, default: "ascending" },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:field", "update:direction"])

const activeLabel = computed(() => props.fields.find((entry) => entry.id === props.field)?.label ?? "")
const Icon = computed(() => (!props.field ? ArrowUpDown : props.direction === "ascending" ? ArrowUp : ArrowDown))

const flip = () => emit("update:direction", props.direction === "ascending" ? "descending" : "ascending")
</script>

<template>
  <div class="system-sort-control" data-system-component="sort-control">
    <label class="system-sort-control__label" for="system-sort-field">Sort by</label>
    <select id="system-sort-field" class="system-sort-control__select" :value="field" :disabled="disabled" @change="emit('update:field', $event.target.value)">
      <option value="">Unsorted</option>
      <option v-for="entry in fields" :key="entry.id" :value="entry.id">{{ entry.label }}</option>
    </select>
    <button type="button" class="system-sort-control__direction" :disabled="disabled || !field" :aria-label="field ? `${activeLabel}, ${direction}. Press to reverse.` : 'Unsorted'" @click="flip">
      <component :is="Icon" aria-hidden="true" />
      <span>{{ field ? direction : "unsorted" }}</span>
    </button>
  </div>
</template>

<style scoped>
.system-sort-control { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); align-items: center; min-width: 0; }
.system-sort-control__label { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-sort-control__select { min-height: var(--control-height-lg); min-width: 0; padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); }
.system-sort-control__direction { display: flex; gap: var(--spacing-3xs); align-items: center; min-height: var(--control-height-lg); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); cursor: pointer; font-size: var(--font-size--1); }
.system-sort-control__direction:disabled { color: var(--theme-text-muted); cursor: not-allowed; }
.system-sort-control__direction svg { width: var(--control-icon-size); height: var(--control-icon-size); }
</style>
