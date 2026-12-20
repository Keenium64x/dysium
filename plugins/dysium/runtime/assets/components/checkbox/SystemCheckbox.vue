<script setup>
import { computed, useId } from "vue"
import { Checkbox } from "@/components/ui/checkbox"

// A checkbox's label is its hit target, which the vendor component does not
// arrange on its own. Placed here rather than per page, where it was being
// forgotten and producing a 16px target.
const props = defineProps({
  modelValue: { type: [Boolean, String], default: false },
  label: { type: String, required: true },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()
const describedBy = computed(() => [props.description ? `${fieldId}-description` : null, props.invalid ? `${fieldId}-invalid` : null].filter(Boolean).join(" ") || undefined)
</script>

<template>
  <div class="system-checkbox" data-system-component="checkbox" :data-invalid="invalid ? '' : undefined">
    <div class="system-checkbox__row">
      <Checkbox :id="fieldId" class="system-checkbox__box" :model-value="modelValue" :disabled="disabled" :aria-invalid="invalid ? 'true' : undefined" :aria-describedby="describedBy" @update:model-value="emit('update:modelValue', $event)" />
      <label class="system-checkbox__label" :for="fieldId">{{ label }}</label>
    </div>
    <p v-if="description" :id="`${fieldId}-description`" class="system-checkbox__description">{{ description }}</p>
    <p v-if="invalid" :id="`${fieldId}-invalid`" class="system-checkbox__invalid" role="alert">{{ invalid }}</p>
  </div>
</template>

<style scoped>
.system-checkbox { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-checkbox p { margin: 0; }
/* The row is the tap target, not the 16px box: a label exists so the whole
   line is clickable, and the row is what a thumb actually lands on. */
.system-checkbox__row { display: flex; gap: var(--spacing-2xs); align-items: center; min-height: var(--control-tap-min); }
.system-checkbox__label { display: flex; flex: 1; min-height: var(--control-tap-min); align-items: center; color: var(--theme-text); cursor: pointer; line-height: var(--font-line-height-4); }
.system-checkbox__description { padding-left: calc(var(--control-icon-size) + var(--spacing-2xs)); color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-checkbox__invalid { color: var(--theme-error); font-size: var(--font-size--1); }
.system-checkbox[data-invalid] .system-checkbox__box { border-color: var(--theme-error); }
</style>
