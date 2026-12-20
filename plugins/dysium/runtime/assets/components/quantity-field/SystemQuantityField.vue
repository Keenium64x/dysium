<script setup>
import { computed } from "vue"
import SystemNumberField from "../number-field/SystemNumberField.vue"

// A number without its unit is how someone types 600 meaning 0.6kg. The unit
// travels with the value rather than sitting in a label beside it, and the
// canonical unit is what leaves the component, so a record never stores a
// number whose scale depends on what the form happened to be showing.
const props = defineProps({
  modelValue: { type: [Number, String], default: null },
  label: { type: String, required: true },
  // The unit the stored value is in. Every entry converts to this.
  canonicalUnit: { type: String, required: true },
  // { g: 1, kg: 1000 } — each unit expressed in canonical units.
  units: { type: Object, required: true },
  unit: { type: String, default: "" },
  min: { type: Number, default: null },
  max: { type: Number, default: null },
  decimals: { type: Number, default: 0 },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue", "update:unit"])

const activeUnit = computed(() => props.unit || props.canonicalUnit)
const factor = computed(() => props.units[activeUnit.value] ?? 1)
const shown = computed(() => (props.modelValue === null || props.modelValue === "" ? null : Number(props.modelValue) / factor.value))

const entered = (value) => emit("update:modelValue", value === null ? null : Number((value * factor.value).toFixed(6)))

// Changing the unit converts rather than reinterpreting: 600 g becomes 0.6 kg,
// never 600 kg. Reinterpreting is the defect; the stored value does not move.
const changeUnit = (next) => emit("update:unit", next)

const scaled = (bound) => (bound === null ? null : bound / factor.value)
</script>

<template>
  <div class="system-quantity-field" data-system-component="quantity-field">
    <SystemNumberField
      :model-value="shown"
      :label="`${label} (${activeUnit})`"
      :min="scaled(min)"
      :max="scaled(max)"
      :decimals="decimals"
      :description="description"
      :invalid="invalid"
      :disabled="disabled"
      @update:model-value="entered"
    />
    <label v-if="Object.keys(units).length > 1" class="system-quantity-field__unit">
      <span class="system-quantity-field__unit-label">Unit</span>
      <select class="system-quantity-field__select" :value="activeUnit" :disabled="disabled" @change="changeUnit($event.target.value)">
        <option v-for="(_, name) in units" :key="name" :value="name">{{ name }}</option>
      </select>
    </label>
  </div>
</template>

<style scoped>
.system-quantity-field { display: grid; gap: var(--spacing-2xs); min-width: 0; grid-template-columns: minmax(0, 1fr) auto; align-items: end; }
.system-quantity-field__unit { display: grid; gap: var(--spacing-3xs); }
.system-quantity-field__unit-label { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-quantity-field { font-variant-numeric: tabular-nums; }
.system-quantity-field__select { min-height: var(--control-height-lg); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); }
@media (width < 30rem) { .system-quantity-field { grid-template-columns: minmax(0, 1fr); } }
</style>
