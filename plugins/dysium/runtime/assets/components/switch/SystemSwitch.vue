<script setup>
import { computed, useId } from "vue"
import { Switch } from "@/components/ui/switch"

// A switch takes effect immediately, which is the thing that distinguishes it
// from a checkbox and the thing nobody tells the reader. The state is named in
// text beside it, because a toggle's position alone is not a label.
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  label: { type: String, required: true },
  description: { type: String, default: "" },
  onLabel: { type: String, default: "On" },
  offLabel: { type: String, default: "Off" },
  // While a change is being saved, so an optimistic toggle does not read as
  // a change that has landed.
  pending: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()
const stateLabel = computed(() => (props.pending ? "Saving" : props.modelValue ? props.onLabel : props.offLabel))
</script>

<template>
  <div class="system-switch" data-system-component="switch" :data-pending="pending || undefined">
    <div class="system-switch__row">
      <Switch :id="fieldId" class="system-switch__control" :model-value="modelValue" :disabled="disabled || pending" :aria-describedby="description ? `${fieldId}-description` : undefined" @update:model-value="emit('update:modelValue', $event)" />
      <label class="system-switch__label" :for="fieldId">{{ label }}</label>
      <span class="system-switch__state" role="status" aria-live="polite">{{ stateLabel }}</span>
    </div>
    <p v-if="description" :id="`${fieldId}-description`" class="system-switch__description">{{ description }}</p>
  </div>
</template>

<style scoped>
.system-switch { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-switch p { margin: 0; }
/* Same as the checkbox: the vendor track renders 18px, correct for the glyph
   and short of the 44px reach floor, so the row carries the target. */
.system-switch__row { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); align-items: center; min-height: var(--control-tap-min); }
.system-switch__label { display: flex; min-height: var(--control-tap-min); align-items: center; color: var(--theme-text); cursor: pointer; }
.system-switch__state { color: var(--theme-text-muted); font-size: var(--font-size--2); text-transform: uppercase; letter-spacing: .05em; }
.system-switch[data-pending] .system-switch__state { color: var(--theme-primary); }
.system-switch__description { color: var(--theme-text-muted); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
</style>
