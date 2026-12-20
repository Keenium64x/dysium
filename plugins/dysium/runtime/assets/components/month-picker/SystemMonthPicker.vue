<script setup>
import { computed, useId } from "vue"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Built on the native <input type="month">, which brings the platform
// picker, the locale and the keyboard with it. frappe-ui is abandoned (it
// peer-requires tailwind 3), and what it did better is kept: the accepted
// format is stated rather than discovered by failing, and a bound range is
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

// Stated, not discovered: a field that rejects what you typed without saying
// what it wanted is the commonest defect in a date control.
const FORMAT = "YYYY-MM"
const hint = computed(() => {
  const parts = [FORMAT]
  if (props.min && props.max) parts.push(`between ${props.min} and ${props.max}`)
  else if (props.min) parts.push(`from ${props.min}`)
  else if (props.max) parts.push(`up to ${props.max}`)
  return parts.join(" · ")
})
const describedBy = computed(() => [`${fieldId}-format`, props.description ? `${fieldId}-description` : null, props.invalid ? `${fieldId}-invalid` : null].filter(Boolean).join(" "))
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :required="required" :readonly="readonly" :disabled="disabled">
    <input
      :id="fieldId"
      class="system-month-picker"
      type="month"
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
    <p :id="`${fieldId}-format`" class="system-month-picker__format">{{ hint }}</p>
  </SystemFormControl>
</template>

<style scoped>
/* The tap floor, not a control height: md is 40px and below the 44px reach
   minimum the token scale itself declares. */
.system-month-picker { width: 100%; min-width: 0; min-height: max(var(--control-height-lg), var(--control-tap-min)); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); font: inherit; font-variant-numeric: tabular-nums; }
.system-month-picker:focus-visible { outline: var(--border-width-2, 2px) solid var(--theme-primary); outline-offset: calc(var(--border-width-1) * -1); }
.system-month-picker[aria-invalid="true"] { border-color: var(--theme-error); }
.system-month-picker__format { margin: var(--spacing-3xs) 0 0; color: var(--theme-text-muted); font-size: var(--font-size--2); }
</style>
