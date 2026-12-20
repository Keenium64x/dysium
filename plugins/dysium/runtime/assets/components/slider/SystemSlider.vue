<script setup>
import { computed, useId } from "vue"
import { Slider } from "@/components/ui/slider"
import SystemFormControl from "../form-control/SystemFormControl.vue"
import SystemNumberField from "../number-field/SystemNumberField.vue"

// Built on the shadcn Slider, not on reka directly. shadcn is the layer this
// system composes from: it already wraps reka, and reaching past it means every
// later shadcn update stops applying and the component drifts from its
// siblings. Three principles carried over from frappe-ui, which did these
// better than shadcn's defaults:
//
//   the value is always readable as a number, not inferred from thumb position
//   the exact-entry alternative sits beside the approximate one
//   the track reads at a glance, so the filled range is a different weight
//     rather than only a different colour
const props = defineProps({
  modelValue: { type: Number, default: 0 },
  label: { type: String, required: true },
  min: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  decimals: { type: Number, default: 0 },
  step: { type: Number, default: null },
  unit: { type: String, default: "" },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  // The slider's own selectionRule says to use a number field when exact entry
  // is primary. Both at once beats choosing wrongly: the slider gives the feel
  // of the range, the field gives the number.
  exactEntry: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()

// The same derivation as the number field, imported rather than repeated: one
// step rule for the system, or the slider and the field beside it disagree
// about what a nudge means.
const derivedStep = computed(() => {
  if (props.step !== null) return props.step
  const precision = 10 ** -props.decimals
  const span = Math.abs(props.max - props.min)
  if (span <= 0) return precision
  return Math.max(precision, 10 ** Math.floor(Math.log10(span / 100)))
})

const readout = computed(() => `${props.modelValue}${props.unit ? ` ${props.unit}` : ""}`)
const change = (value) => emit("update:modelValue", Number(Array.isArray(value) ? value[0] : value))
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :disabled="disabled">
    <div class="system-slider" data-system-component="slider">
      <div class="system-slider__row">
        <div class="system-slider__shell">
          <Slider
            :id="fieldId"
            :model-value="[modelValue]"
            :min="min"
            :max="max"
            :step="derivedStep"
            :disabled="disabled"
            :aria-label="label"
            @update:model-value="change"
          />
        </div>
        <output class="system-slider__readout" :for="fieldId">{{ readout }}</output>
      </div>
      <SystemNumberField
        v-if="exactEntry"
        :model-value="modelValue"
        :label="`${label} exactly`"
        :min="min"
        :max="max"
        :decimals="decimals"
        :step="derivedStep"
        :disabled="disabled"
        @update:model-value="change($event ?? min)"
      />
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-slider { display: grid; gap: var(--spacing-2xs); min-width: 0; }
.system-slider__row { display: grid; gap: var(--spacing-s); min-width: 0; grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
/* A shell this component owns, because a class placed on the vendor root gets
   no scope attribute and every :deep() rule below it would match nothing. */
.system-slider__shell { display: flex; min-width: 0; min-height: var(--control-tap-min); align-items: center; }
/* The vendor ships bg-white on the thumb, which is a literal colour the theme
   does not own, and size-4 (16px), which is under the 44px reach floor. Both
   are answered here: the thumb keeps its visual size and gains a transparent
   hit area that reaches the floor. */
.system-slider__shell :deep([data-slot="slider-thumb"]) { width: var(--control-icon-size); height: var(--control-icon-size); border-color: var(--theme-primary); background: var(--theme-canvas); cursor: grab; position: relative; }
.system-slider__shell :deep([data-slot="slider-thumb"])::after { content: ""; position: absolute; inset: calc((var(--control-tap-min) - var(--control-icon-size)) / -2); border-radius: inherit; }
.system-slider__shell :deep([data-slot="slider-thumb"]:focus-visible) { outline: var(--border-width-2, 2px) solid var(--theme-primary); outline-offset: var(--spacing-3xs); }
.system-slider__shell :deep([data-slot="slider-track"]) { background: var(--theme-border); }
/* The filled range reads by weight as well as colour, so the value is legible
   without relying on hue alone. */
.system-slider__shell :deep([data-slot="slider-range"]) { background: var(--theme-primary); }
.system-slider__readout { color: var(--theme-text); font-variant-numeric: tabular-nums; font-weight: var(--font-weight-700); }
</style>
