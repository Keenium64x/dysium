<script setup>
import { computed, ref } from "vue"
import { Minus, Plus } from "lucide-vue-next"

// The step was always passed in, so every caller decided it again and most
// decided it wrong: a field for a count stepped by 0.1, a field for a price
// stepped by 1. The step is a property of the quantity, not of the caller, so
// it is derived here and overridable only deliberately.
//
// Derivation: the step is one unit of the least significant place the field
// accepts. A field with no decimals steps by 1. Two decimals step by 0.01. A
// range wider than a thousand steps by a round number of its own size, because
// stepping a 0-100000 range by one is a control nobody can use.
const props = defineProps({
  modelValue: { type: [Number, String], default: null },
  label: { type: String, required: true },
  min: { type: Number, default: null },
  max: { type: Number, default: null },
  decimals: { type: Number, default: 0 },
  // Only when the quantity genuinely steps by something other than its own
  // precision — a case of eggs by 12, a shift by 15 minutes.
  step: { type: Number, default: null },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  // The two buttons suit a count. An amount or a percentage is typed.
  steppers: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])

const derivedStep = computed(() => {
  if (props.step !== null) return props.step
  const precision = 10 ** -props.decimals
  if (props.min === null || props.max === null) return precision
  const span = Math.abs(props.max - props.min)
  if (span <= 0) return precision
  // A step of roughly one percent of the span, rounded to a power of ten, so
  // the control takes about a hundred presses to cross its own range.
  const rough = 10 ** Math.floor(Math.log10(span / 100))
  return Math.max(precision, rough)
})

const current = computed(() => (props.modelValue === null || props.modelValue === "" ? null : Number(props.modelValue)))
const atMinimum = computed(() => props.min !== null && current.value !== null && current.value <= props.min)
const atMaximum = computed(() => props.max !== null && current.value !== null && current.value >= props.max)
const fieldId = ref(`number-field-${Math.abs(String(props.label).split("").reduce((hash, character) => ((hash << 5) - hash + character.charCodeAt(0)) | 0, 0))}`)

const clamp = (value) => {
  let next = value
  if (props.min !== null) next = Math.max(props.min, next)
  if (props.max !== null) next = Math.min(props.max, next)
  // Re-rounded to the field's own precision, so repeated 0.01 steps do not
  // accumulate a floating-point tail the user then sees in the box.
  return Number(next.toFixed(props.decimals))
}

const nudge = (direction) => {
  if (props.disabled || props.readonly) return
  const from = current.value === null ? (props.min ?? 0) : current.value
  emit("update:modelValue", clamp(from + direction * derivedStep.value))
}

const typed = (event) => {
  const raw = event.target.value
  if (raw === "") return emit("update:modelValue", null)
  const parsed = Number(raw)
  // The typed value stays authoritative while it is being typed; clamping on
  // every keystroke makes a field you cannot type 15 into when the minimum
  // is 10 and you start with a 1.
  if (!Number.isNaN(parsed)) emit("update:modelValue", parsed)
}

const settle = () => {
  if (current.value === null) return
  emit("update:modelValue", clamp(current.value))
}
</script>

<template>
  <div class="system-number-field" data-system-component="number-field" :data-invalid="invalid ? '' : undefined">
    <label class="system-number-field__label" :for="fieldId">{{ label }}</label>
    <p v-if="description" :id="`${fieldId}-description`" class="system-number-field__description">{{ description }}</p>
    <div class="system-number-field__control" :data-typed="steppers ? undefined : ''">
      <button v-if="steppers" type="button" class="system-number-field__nudge" :disabled="disabled || readonly || atMinimum" :aria-label="`Decrease ${label} by ${derivedStep}`" @click="nudge(-1)"><Minus aria-hidden="true" /></button>
      <input
        :id="fieldId"
        class="system-number-field__input"
        type="number"
        inputmode="decimal"
        role="spinbutton"
        :value="modelValue ?? ''"
        :min="min ?? undefined"
        :max="max ?? undefined"
        :step="derivedStep"
        :disabled="disabled"
        :readonly="readonly"
        :aria-valuenow="current ?? undefined"
        :aria-valuemin="min ?? undefined"
        :aria-valuemax="max ?? undefined"
        :aria-invalid="invalid ? 'true' : undefined"
        :aria-describedby="[description ? `${fieldId}-description` : null, invalid ? `${fieldId}-invalid` : null].filter(Boolean).join(' ') || undefined"
        @input="typed"
        @blur="settle"
      >
      <button v-if="steppers" type="button" class="system-number-field__nudge" :disabled="disabled || readonly || atMaximum" :aria-label="`Increase ${label} by ${derivedStep}`" @click="nudge(1)"><Plus aria-hidden="true" /></button>
    </div>
    <p v-if="invalid" :id="`${fieldId}-invalid`" class="system-number-field__invalid" role="alert">{{ invalid }}</p>
  </div>
</template>

<style scoped>
.system-number-field { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-number-field__label { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-number-field__description, .system-number-field__invalid { margin: 0; font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
.system-number-field__description { color: var(--theme-text-muted); }
.system-number-field__invalid { color: var(--theme-error); }
.system-number-field__control { display: grid; min-width: 0; grid-template-columns: auto minmax(0, 1fr) auto; align-items: stretch; border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); background: var(--theme-field); overflow: hidden; }
.system-number-field__control[data-typed] { grid-template-columns: minmax(0, 1fr); }
.system-number-field__control[data-typed] .system-number-field__input { padding-inline: var(--spacing-xs); text-align: start; }
.system-number-field[data-invalid] .system-number-field__control { border-color: var(--theme-error); }
.system-number-field__control:focus-within { outline: var(--border-width-2) solid var(--theme-primary); outline-offset: calc(var(--border-width-1) * -1); }
.system-number-field__nudge { display: grid; min-width: var(--control-height-lg); min-height: var(--control-height-lg); place-items: center; border: 0; color: var(--theme-text); background: transparent; cursor: pointer; }
.system-number-field__nudge svg { width: var(--control-icon-size); height: var(--control-icon-size); }
.system-number-field__nudge:hover:not(:disabled) { background: var(--theme-surface); }
.system-number-field__nudge:disabled { color: var(--theme-text-muted); cursor: not-allowed; }
.system-number-field__input { min-width: 0; min-height: var(--control-height-lg); padding-inline: var(--spacing-2xs); border: 0; color: var(--theme-text); background: transparent; font-variant-numeric: tabular-nums; text-align: center; }
.system-number-field__input:focus { outline: none; }
.system-number-field__input::-webkit-outer-spin-button, .system-number-field__input::-webkit-inner-spin-button { appearance: none; margin: 0; }
.system-number-field__input[type="number"] { -moz-appearance: textfield; }
</style>
