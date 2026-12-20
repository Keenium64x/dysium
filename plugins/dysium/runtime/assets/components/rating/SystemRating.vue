<script setup>
import { computed, ref, useId } from "vue"
import { Star } from "lucide-vue-next"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// A radio group wearing stars, which is what a rating is. Built from native
// radio inputs so the keyboard behaviour, the grouping and the announced value
// are the platform's rather than reimplemented.
//
// From frappe-ui: the value is always stated in words beside the shapes. "4"
// means nothing without "out of 5", and a row of icons is unreadable to anyone
// not looking at it.
const props = defineProps({
  modelValue: { type: Number, default: 0 },
  label: { type: String, required: true },
  outOf: { type: Number, default: 5 },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()
const hovered = ref(0)
const marks = computed(() => Array.from({ length: props.outOf }, (_, index) => index + 1))
const shown = computed(() => hovered.value || props.modelValue)
const readout = computed(() => (props.modelValue ? `${props.modelValue} out of ${props.outOf}` : "Not rated"))
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :readonly="readonly" :disabled="disabled">
    <div class="system-rating" data-system-component="rating" :data-readonly="readonly || undefined">
      <fieldset class="system-rating__marks" :disabled="disabled || readonly" @mouseleave="hovered = 0">
        <legend class="system-rating__legend">{{ label }}</legend>
        <label v-for="mark in marks" :key="mark" class="system-rating__mark" :data-filled="mark <= shown || undefined" @mouseenter="hovered = mark">
          <input
            class="system-rating__input"
            type="radio"
            :name="fieldId"
            :value="mark"
            :checked="modelValue === mark"
            :disabled="disabled || readonly"
            @change="emit('update:modelValue', mark)"
          >
          <Star class="system-rating__icon" aria-hidden="true" />
          <span class="system-rating__mark-label">{{ mark }} out of {{ outOf }}</span>
        </label>
      </fieldset>
      <span class="system-rating__readout" role="status" aria-live="polite">{{ readout }}</span>
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-rating { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); align-items: center; min-height: var(--control-tap-min); }
.system-rating__marks { display: flex; gap: var(--spacing-3xs); margin: 0; padding: 0; border: 0; }
.system-rating__legend { position: absolute; width: var(--border-width-hairline); height: var(--border-width-hairline); overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
/* Each mark is a full tap target, not just the glyph: a 16px star is reachable
   with a mouse and not with a thumb. */
.system-rating__mark { display: grid; min-width: var(--control-tap-min); min-height: var(--control-tap-min); place-items: center; cursor: pointer; }
.system-rating[data-readonly] .system-rating__mark { cursor: default; }
.system-rating__input { position: absolute; width: var(--border-width-hairline); height: var(--border-width-hairline); opacity: 0; }
.system-rating__mark-label { position: absolute; width: var(--border-width-hairline); height: var(--border-width-hairline); overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.system-rating__icon { width: var(--control-icon-size); height: var(--control-icon-size); color: var(--theme-border); }
.system-rating__mark[data-filled] .system-rating__icon { color: var(--theme-primary); fill: currentColor; }
.system-rating__input:focus-visible + .system-rating__icon { outline: var(--border-width-2, 2px) solid var(--theme-primary); outline-offset: var(--spacing-3xs); border-radius: var(--radius-0, 2px); }
.system-rating__readout { color: var(--theme-text-muted); font-size: var(--font-size--1); }
</style>
