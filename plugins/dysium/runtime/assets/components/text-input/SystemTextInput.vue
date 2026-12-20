<script setup>
import { computed, ref, useId } from "vue"
import { Input } from "@/components/ui/input"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Wraps the shadcn input so the field conventions and the theme tokens have
// somewhere to live. Importing @/components/ui/input directly left no file in
// which to associate the label, the description and the error with the control,
// which is why each page did it again and most did it incompletely.
const props = defineProps({
  modelValue: { type: String, default: "" },
  label: { type: String, required: true },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  placeholder: { type: String, default: "" },
  type: { type: String, default: "text" },
  autocomplete: { type: String, default: "" },
  required: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()
// A password can be shown while it is typed, by default: entering a secret
// blind is how a wrong one gets saved (DYI-1ad7bdb44aad, a finance page).
const revealed = ref(false)
const isPassword = computed(() => props.type === "password")
const inputType = computed(() => isPassword.value && revealed.value ? "text" : props.type)
const describedBy = computed(() => [props.description ? `${fieldId}-description` : null, props.invalid ? `${fieldId}-invalid` : null].filter(Boolean).join(" ") || undefined)
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :required="required" :readonly="readonly" :disabled="disabled">
    <div :class="{ 'system-text-input__secret': isPassword }">
    <Input
      :id="fieldId"
      class="system-text-input"
      :model-value="modelValue"
      :type="inputType"
      :placeholder="placeholder"
      :autocomplete="autocomplete || undefined"
      :required="required || undefined"
      :readonly="readonly"
      :disabled="disabled"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedBy"
      @update:model-value="emit('update:modelValue', String($event ?? ''))"
    />
    <button
      v-if="isPassword"
      type="button"
      class="system-text-input__reveal"
      :aria-controls="fieldId"
      :aria-pressed="revealed ? 'true' : 'false'"
      :aria-label="revealed ? `Hide ${label}` : `Show ${label}`"
      :disabled="disabled"
      @click="revealed = !revealed"
    >{{ revealed ? "Hide" : "Show" }}</button>
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-text-input { width: 100%; min-width: 0; min-height: var(--control-height-lg); color: var(--theme-text); background: var(--theme-field); border-color: var(--theme-border-control); border-radius: var(--component-radius-field); }
.system-text-input[aria-invalid="true"] { border-color: var(--theme-error); }
.system-text-input__secret { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--spacing-2xs); align-items: center; }
.system-text-input__reveal { min-height: var(--control-height-lg); padding-inline: var(--spacing-s); color: var(--theme-text); background: transparent; border: var(--border-width-1) solid var(--theme-border-control); border-radius: var(--component-radius-field); cursor: pointer; }
.system-text-input__reveal:focus-visible { outline: var(--border-width-2) solid var(--theme-primary); outline-offset: var(--border-width-2); }
</style>
