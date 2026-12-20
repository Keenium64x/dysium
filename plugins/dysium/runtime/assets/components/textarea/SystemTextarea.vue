<script setup>
import { computed, useId } from "vue"
import { Textarea } from "@/components/ui/textarea"
import SystemFormControl from "../form-control/SystemFormControl.vue"

const props = defineProps({
  modelValue: { type: String, default: "" },
  label: { type: String, required: true },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  placeholder: { type: String, default: "" },
  rows: { type: Number, default: 4 },
  // A limit nobody can see is a limit someone hits mid-sentence.
  maxLength: { type: Number, default: null },
  required: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()
const used = computed(() => (props.modelValue ?? "").length)
const remaining = computed(() => (props.maxLength === null ? null : props.maxLength - used.value))
const describedBy = computed(() => [props.description ? `${fieldId}-description` : null, props.maxLength !== null ? `${fieldId}-remaining` : null, props.invalid ? `${fieldId}-invalid` : null].filter(Boolean).join(" ") || undefined)
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :required="required" :readonly="readonly" :disabled="disabled">
    <Textarea
      :id="fieldId"
      class="system-textarea"
      :model-value="modelValue"
      :rows="rows"
      :placeholder="placeholder"
      :maxlength="maxLength ?? undefined"
      :required="required || undefined"
      :readonly="readonly"
      :disabled="disabled"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedBy"
      @update:model-value="emit('update:modelValue', String($event ?? ''))"
    />
    <p v-if="remaining !== null" :id="`${fieldId}-remaining`" class="system-textarea__remaining" :data-low="remaining <= 20 || undefined" role="status" aria-live="polite">{{ remaining }} characters left</p>
  </SystemFormControl>
</template>

<style scoped>
.system-textarea { width: 100%; min-width: 0; color: var(--theme-text); background: var(--theme-field); border-color: var(--theme-border-control); border-radius: var(--component-radius-field); }
.system-textarea[aria-invalid="true"] { border-color: var(--theme-error); }
.system-textarea__remaining { margin: var(--spacing-3xs) 0 0; color: var(--theme-text-muted); font-size: var(--font-size--2); }
.system-textarea__remaining[data-low] { color: var(--theme-error); font-weight: var(--font-weight-700); }
</style>
