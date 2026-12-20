<script setup>
import { computed, ref, watch } from "vue"
import { Search, X } from "lucide-vue-next"

// The query stays visible and reversible. A search that narrows a list and
// then shows no sign of having done so is why someone reports a record as
// missing when it is merely filtered out.
const props = defineProps({
  modelValue: { type: String, default: "" },
  label: { type: String, required: true },
  placeholder: { type: String, default: "Search" },
  // Announced as it changes, so the effect of typing is reported rather than
  // only rendered.
  resultCount: { type: Number, default: null },
  debounce: { type: Number, default: 200 },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue", "search"])
const draft = ref(props.modelValue)
let timer = null

watch(() => props.modelValue, (value) => { if (value !== draft.value) draft.value = value })

const type = (value) => {
  draft.value = value
  emit("update:modelValue", value)
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => emit("search", value), props.debounce)
}

const clear = () => {
  if (timer) clearTimeout(timer)
  draft.value = ""
  emit("update:modelValue", "")
  emit("search", "")
}

const announcement = computed(() => {
  if (props.resultCount === null || !draft.value) return ""
  if (props.resultCount === 0) return `No matches for ${draft.value}`
  return `${props.resultCount} ${props.resultCount === 1 ? "match" : "matches"} for ${draft.value}`
})
</script>

<template>
  <div class="system-search-field" data-system-component="search-field">
    <label class="system-search-field__label" :for="`search-${label}`">{{ label }}</label>
    <div class="system-search-field__control">
      <Search class="system-search-field__icon" aria-hidden="true" />
      <input :id="`search-${label}`" class="system-search-field__input" type="search" role="searchbox" :value="draft" :placeholder="placeholder" :disabled="disabled" @input="type($event.target.value)">
      <button v-if="draft" type="button" class="system-search-field__clear" :aria-label="`Clear ${label}`" @click="clear"><X aria-hidden="true" /></button>
    </div>
    <p class="system-search-field__count" role="status" aria-live="polite">{{ announcement }}</p>
  </div>
</template>

<style scoped>
.system-search-field { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-search-field__label { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-search-field__control { display: grid; min-width: 0; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--spacing-3xs); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); background: var(--theme-field); }
.system-search-field__control:focus-within { outline: var(--border-width-2) solid var(--theme-primary); outline-offset: calc(var(--border-width-1) * -1); }
.system-search-field__icon, .system-search-field__clear svg { width: var(--control-icon-size); height: var(--control-icon-size); color: var(--theme-text-muted); }
.system-search-field__input { min-width: 0; min-height: var(--control-height-lg); border: 0; color: var(--theme-text); background: transparent; }
.system-search-field__input:focus { outline: none; }
.system-search-field__input::-webkit-search-cancel-button { appearance: none; }
.system-search-field__clear { display: grid; min-width: var(--control-tap-min); min-height: var(--control-tap-min); place-items: center; border: 0; background: transparent; cursor: pointer; }
.system-search-field__count { margin: 0; min-height: var(--font-line-height-4); color: var(--theme-text-muted); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
</style>
