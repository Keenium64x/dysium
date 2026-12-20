<script setup>
// The field shell every control sits in, and the one place the field
// conventions live. Before this each control invented its own: some took
// `label`, some `title`; some reported an error as a boolean and a separate
// string, some as one. A form built from controls that disagree about their own
// props is a form whose every field has to be read before it can be used.
//
// The convention, used by every System* control in this system:
//   modelValue   the value, always v-model
//   label        required, visible, and the accessible name
//   description  help shown before the control, not a tooltip
//   invalid      a message, not a boolean — an invalid state with no reason
//                is a field that says no and will not say why
//   disabled / readonly  distinct: cannot act, versus can read but not change
const props = defineProps({
  label: { type: String, required: true },
  forId: { type: String, default: "" },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  required: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
</script>

<template>
  <div class="system-form-control" data-system-component="form-control" :data-invalid="invalid ? '' : undefined" :data-disabled="disabled ? '' : undefined">
    <label class="system-form-control__label" :for="forId || undefined">
      {{ label }}
      <span v-if="required" class="system-form-control__required" aria-hidden="true">required</span>
    </label>
    <p v-if="description" :id="forId ? `${forId}-description` : undefined" class="system-form-control__description">{{ description }}</p>
    <div class="system-form-control__field"><slot /></div>
    <p v-if="invalid" :id="forId ? `${forId}-invalid` : undefined" class="system-form-control__invalid" role="alert">{{ invalid }}</p>
    <p v-else-if="readonly" class="system-form-control__readonly">Read only</p>
  </div>
</template>

<style scoped>
.system-form-control { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-form-control p { margin: 0; }
.system-form-control__label { display: flex; gap: var(--spacing-2xs); align-items: baseline; color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-form-control__required { color: var(--theme-primary); font-size: var(--font-size--2); font-weight: var(--font-weight-600); text-transform: uppercase; letter-spacing: .05em; }
.system-form-control__description, .system-form-control__readonly { color: var(--theme-text-muted); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
.system-form-control__invalid { color: var(--theme-error); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
.system-form-control[data-disabled] { opacity: .6; }
.system-form-control__field { min-width: 0; }
</style>
