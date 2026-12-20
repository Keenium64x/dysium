<script setup>
import { computed, useId } from "vue"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Exactly one of a few options, all of them in view. Three or fewer short ones
// sit side by side as one control; longer ones stack, so no label is cut.
// Native radios carry the arrow keys, the group name and the reading order.
const props = defineProps({
  modelValue: { type: [String, Number], default: "" },
  label: { type: String, required: true },
  // [{ value, label, disabled? }]
  options: { type: Array, default: () => [] },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  required: { type: Boolean, default: false },
  // Whether a second press takes the answer back. Follows `required` unless a
  // form that marks its optional fields instead says so itself.
  clearable: { type: Boolean, default: null },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const name = useId()
const beside = computed(() => props.options.map((option) => option.label).join("").length <= 30)
const isChosen = (option) => String(option.value) === String(props.modelValue ?? "")
// An optional answer can be taken back; native radios cannot do that.
const take = (option) => { if ((props.clearable ?? !props.required) && isChosen(option)) emit("update:modelValue", "") }
</script>

<template>
  <SystemFormControl :label="label" :for-id="name" :description="description" :invalid="invalid" :required="required" :disabled="disabled">
    <div :id="name" class="system-radio-group" data-system-component="radio-group" role="radiogroup" :aria-label="label" :aria-invalid="invalid ? 'true' : undefined" :aria-describedby="invalid ? `${name}-invalid` : description ? `${name}-description` : undefined" :data-beside="beside ? '' : undefined" :data-invalid="invalid ? '' : undefined">
      <label v-for="option in options" :key="option.value" data-desyium-max="12" class="system-radio-group__option" :data-chosen="isChosen(option) ? '' : undefined">
        <input class="system-radio-group__input" type="radio" :name="name" :value="option.value" :checked="isChosen(option)" :disabled="disabled || option.disabled" @change="emit('update:modelValue', option.value)" @click="take(option)" />
        <span>{{ option.label }}</span>
      </label>
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-radio-group { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-radio-group[data-beside] { grid-auto-flow: column; grid-auto-columns: 1fr; gap: 0; overflow: hidden; border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); background: var(--theme-field); }
.system-radio-group[data-invalid] { border-color: var(--theme-error); }
.system-radio-group__option { position: relative; display: flex; gap: var(--spacing-2xs); align-items: center; min-height: var(--control-height-lg); padding-inline: var(--spacing-xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); cursor: pointer; }
.system-radio-group[data-beside] .system-radio-group__option { justify-content: center; border: 0; border-radius: 0; text-align: center; }
.system-radio-group[data-beside] .system-radio-group__option + .system-radio-group__option { border-inline-start: var(--border-width-1) solid var(--theme-border); }
.system-radio-group[data-beside] .system-radio-group__input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.system-radio-group__input { accent-color: var(--theme-primary); }
.system-radio-group__option[data-chosen] { color: var(--theme-primary-foreground); background: var(--theme-primary); }
.system-radio-group__option:focus-within { outline: var(--border-width-2) solid var(--theme-primary); outline-offset: calc(var(--border-width-2) * -1); box-shadow: inset 0 0 0 var(--border-width-3) var(--theme-field); }
.system-radio-group__option:has(:disabled) { opacity: .6; cursor: default; }
</style>
