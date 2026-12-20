<script setup>
import { computed, useId } from "vue"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Built on the native <input type="datetime-local">, which brings the platform
// picker, the locale and the keyboard with it. frappe-ui is abandoned (it
// peer-requires tailwind 3), and what it did better is kept: the bound range is
// shown rather than only enforced.
const props = defineProps({
  modelValue: { type: String, default: "" },
  label: { type: String, required: true },
  min: { type: String, default: "" },
  max: { type: String, default: "" },
  step: { type: Number, default: null },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  required: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()

// A bound range is stated rather than only enforced. The native control draws
// the date-time in the browser's own 12 or 24 hour clock, so no format is claimed:
// "HH:MM, 24 hour" was wrong beside "06:00 PM", and a line that was always
// there pushed the field out of line with its neighbours in a form row
// (a live project, 8 Dec 2026). With no range there is nothing to say, so no line.
const hint = computed(() => {
  if (props.min && props.max) return `Between ${props.min} and ${props.max}`
  if (props.min) return `From ${props.min}`
  if (props.max) return `Up to ${props.max}`
  return ""
})
const describedBy = computed(() => [hint.value ? `${fieldId}-format` : null, props.description ? `${fieldId}-description` : null, props.invalid ? `${fieldId}-invalid` : null].filter(Boolean).join(" ") || undefined)
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :required="required" :readonly="readonly" :disabled="disabled">
    <input
      :id="fieldId"
      class="system-date-time-picker"
      type="datetime-local"
      :value="modelValue"
      :min="min || undefined"
      :max="max || undefined"
      :step="step ?? undefined"
      :required="required || undefined"
      :readonly="readonly"
      :disabled="disabled"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedBy"
      @input="emit('update:modelValue', $event.target.value)"
    >
    <p v-if="hint" :id="`${fieldId}-format`" class="system-date-time-picker__format">{{ hint }}</p>
  </SystemFormControl>
</template>

<style scoped>
/* The tap floor, not a control height: md is 40px and below the 44px reach
   minimum the token scale itself declares. */
.system-date-time-picker { width: 100%; min-width: 0; min-height: max(var(--control-height-lg), var(--control-tap-min)); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); font: inherit; font-variant-numeric: tabular-nums; }
.system-date-time-picker:focus-visible { outline: var(--border-width-2, 2px) solid var(--theme-primary); outline-offset: calc(var(--border-width-1) * -1); }
.system-date-time-picker[aria-invalid="true"] { border-color: var(--theme-error); }
.system-date-time-picker__format { margin: var(--spacing-3xs) 0 0; color: var(--theme-text-muted); font-size: var(--font-size--2); }
</style>
