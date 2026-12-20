<script setup>
import { useFieldArray, useFieldError } from "vee-validate"
import { Plus, Trash2 } from "lucide-vue-next"
import { Button } from "@/components/ui/button"
import SystemRecordField from "./SystemRecordField.vue"
import { emptyRow, isRequired, isShown } from "./form-standard.js"

// Several rows of the same few answers: the lines of an order, the horses of a
// booking. Each row is a small form of its own, so it reads on a phone too.
const props = defineProps({
  field: { type: Object, required: true },
  path: { type: String, required: true },
  services: { type: Object, default: () => ({}) },
  disabled: { type: Boolean, default: false },
})

const { fields: rows, push, remove } = useFieldArray(() => props.path)
const problem = useFieldError(() => props.path)
const one = props.field.label.replace(/s$/i, "").toLowerCase()
const columns = props.field.columns.map((column) => ({ ...column, span: "half" }))
</script>

<template>
  <fieldset class="system-record-rows" data-system-component="record-rows" :data-form-field="path" :data-invalid="problem ? '' : undefined">
    <legend class="system-record-rows__legend">{{ field.label }}</legend>
    <p v-if="field.help" class="system-record-rows__help">{{ field.help }}</p>
    <ol v-if="rows.length" class="system-record-rows__list">
      <li v-for="(row, index) in rows" :key="row.key" data-desyium-max="200" class="system-record-rows__row">
        <div class="system-record-rows__fields">
          <template v-for="column in columns" :key="column.name" data-desyium-max="12">
            <SystemRecordField v-if="isShown(column, row.value)" :field="column" :path="`${path}[${index}].${column.name}`" :needed="isRequired(column, row.value)" :services="services" :disabled="disabled" />
          </template>
        </div>
        <Button type="button" variant="ghost" :disabled="disabled" class="system-record-rows__remove" :aria-label="`Remove ${one} ${index + 1}`" @click="remove(index)"><Trash2 aria-hidden="true" /></Button>
      </li>
    </ol>
    <p v-if="problem" class="system-record-rows__problem" role="alert">{{ problem }}</p>
    <Button type="button" variant="outline" :disabled="disabled" class="system-record-rows__add" @click="push(emptyRow(field))"><Plus aria-hidden="true" />{{ field.addLabel ?? `Add ${/^[aeiou]/.test(one) ? "an" : "a"} ${one}` }}</Button>
  </fieldset>
</template>

<style scoped>
.system-record-rows { display: grid; grid-column: 1 / -1; gap: var(--spacing-2xs); min-width: 0; margin: 0; padding: 0; border: 0; container-type: inline-size; }
.system-record-rows__legend { padding: 0; color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-record-rows__help { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-record-rows__list { display: grid; gap: var(--spacing-2xs); margin: 0; padding: 0; list-style: none; }
.system-record-rows__row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--spacing-2xs); align-items: start; padding: var(--spacing-xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); }
.system-record-rows__fields { display: grid; gap: var(--spacing-xs); min-width: 0; }
.system-record-rows__remove { min-width: var(--control-tap-min); min-height: var(--control-tap-min); padding: 0; }
.system-record-rows__remove svg, .system-record-rows__add svg { width: var(--control-icon-size); height: var(--control-icon-size); }
.system-record-rows__add { justify-self: start; min-height: var(--control-tap-min); gap: var(--spacing-3xs); }
.system-record-rows__problem { margin: 0; color: var(--theme-error); font-size: var(--font-size--1); }
@container (min-width: 32rem) { .system-record-rows__fields { grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--control-height-md) * 4)), 1fr)); } }
</style>
