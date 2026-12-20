<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue"
import { useField } from "vee-validate"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import SystemCheckbox from "../checkbox/SystemCheckbox.vue"
import SystemCombobox from "../combobox/SystemCombobox.vue"
import SystemDatePicker from "../date-picker/SystemDatePicker.vue"
import SystemDateTimePicker from "../date-time-picker/SystemDateTimePicker.vue"
import SystemFileUploader from "../file-uploader/SystemFileUploader.vue"
import SystemFormControl from "../form-control/SystemFormControl.vue"
import SystemMultiSelect from "../multi-select/SystemMultiSelect.vue"
import SystemNumberField from "../number-field/SystemNumberField.vue"
import SystemRadioGroup from "../radio-group/SystemRadioGroup.vue"
import SystemRating from "../rating/SystemRating.vue"
import SystemInput from "../text-input/SystemTextInput.vue"
import SystemTextarea from "../textarea/SystemTextarea.vue"
import SystemTimePicker from "../time-picker/SystemTimePicker.vue"

// One field of a generated form: the control the form standard chose, bound to
// its path in the form. The control's own component carries the label, the
// help and the problem, so no form lays those out again.
const props = defineProps({
  field: { type: Object, required: true },
  path: { type: String, required: true },
  // Whether an answer here is needed right now; a condition can change that.
  needed: { type: Boolean, default: false },
  // In a folded, optional group the group says it once for all its fields.
  markOptional: { type: Boolean, default: true },
  services: { type: Object, default: () => ({}) },
  disabled: { type: Boolean, default: false },
})

const { value, errorMessage, handleChange, validate, meta } = useField(() => props.path, undefined, { validateOnValueUpdate: false, keepValueOnUnmount: true })
const root = ref(null)
const invalid = computed(() => errorMessage.value ?? "")
const label = computed(() => {
  const unit = props.field.prefix ?? props.field.unit ?? (props.field.type === "percent" ? "%" : "")
  return `${props.field.label}${unit ? ` (${unit})` : ""}${!props.needed && props.markOptional && props.field.type !== "check" && !props.field.readOnly ? " (optional)" : ""}`
})
const locked = computed(() => props.disabled || Boolean(props.field.readOnly))
const common = computed(() => ({ label: label.value, invalid: invalid.value, description: props.field.help ?? "", disabled: locked.value }))

// What a read document says about this answer. Once a person changes it, the
// answer is theirs and the note is gone.
const readAs = ref(undefined)
const note = computed(() => { const row = props.services.notes?.[props.path]; return row && JSON.stringify(value.value ?? null) === readAs.value ? row : null })
watch(() => props.services.notes, () => { readAs.value = JSON.stringify(value.value ?? null) }, { immediate: true, flush: "post" })
const noteText = computed(() => note.value ? note.value.say || (note.value.quote ? `Read from "${note.value.quote}"` : "") : "")
const take = (option) => { found.value = [option, ...found.value.filter((row) => row.value !== option.value)]; set(option.value) }

// Checked once it has been answered and left, then on every correction.
const set = (next) => handleChange(next, Boolean(errorMessage.value))
const left = async () => {
  await nextTick()
  requestAnimationFrame(() => {
    const now = document.activeElement
    if (!root.value || root.value.contains(now) || now?.closest("[data-reka-popper-content-wrapper], [data-radix-popper-content-wrapper]")) return
    if (meta.dirty) validate()
  })
}

// ---- choices and linked records --------------------------------------------
const found = ref([])
const loading = ref(false)
const choices = computed(() => {
  const rows = props.field.type === "link" ? found.value : props.field.options ?? []
  const current = `${value.value ?? ""}`
  return (!current || Array.isArray(value.value) || rows.some((row) => `${row.value}` === current) ? rows : [{ value: current, label: props.services.notes?.[props.path]?.label ?? current }, ...rows]).map((row) => ({ ...row, value: `${row.value}` }))
})
let asked = 0, waiting
const search = async (query = "") => {
  if (props.field.type !== "link" || !props.services.loadOptions) return
  const turn = ++asked; loading.value = true
  try { const rows = await props.services.loadOptions(props.field, query); if (turn === asked) found.value = rows ?? [] } catch { if (turn === asked) found.value = [] } finally { if (turn === asked) loading.value = false }
}
const searching = (query) => { clearTimeout(waiting); waiting = setTimeout(() => search(query), 200) }
const addLinked = async () => { const made = await props.services.createLinked?.(props.field); if (made) { await search(); set(made) } }
onMounted(() => search())

// ---- files -----------------------------------------------------------------
const files = ref([])
// What is attached already is shown by its name, like one just added.
const attached = computed(() => files.value.length || props.field.type !== "file" || !value.value || Array.isArray(value.value) ? files.value : [{ id: value.value, name: `${value.value}`.split("/").pop(), progress: 100 }])
const uploadProblem = ref("")
const maxBytes = computed(() => props.field.maxBytes ?? 10_000_000)
const addFiles = async ({ accepted = [], rejected = [] } = {}) => {
  uploadProblem.value = rejected.length ? `${rejected[0].name} is ${rejected[0].because}.` : ""
  for (const file of accepted.slice(0, props.field.multiple ? 10 : 1)) {
    const entry = { id: `${file.name}-${file.size}`, name: file.name, size: file.size, progress: 0 }
    files.value = props.field.multiple ? [...files.value, entry] : [entry]
    try {
      const url = await props.services.upload(file, props.field)
      files.value = files.value.map((row) => row.id === entry.id ? { ...row, progress: 100, url } : row)
      set(url)
    } catch (error) {
      files.value = files.value.map((row) => row.id === entry.id ? { ...row, failed: true } : row)
      uploadProblem.value = error?.message || "That file did not go up. Try again."
    }
  }
}
const dropFile = () => { files.value = []; set("") }
</script>

<template>
  <div ref="root" class="system-record-field" :data-form-field="path" :data-control="field.control" :data-span="field.span" :data-invalid="invalid || uploadProblem ? '' : undefined" :data-read="note?.state" @focusout="left">
    <SystemRadioGroup v-if="field.control === 'SystemRadioGroup'" v-bind="common" :model-value="value ?? ''" :options="field.options" :clearable="!needed" @update:model-value="set" />
    <SystemFormControl v-else-if="field.control === 'SystemSelect'" v-bind="common" :for-id="`${path}-select`">
      <Select :model-value="value ? `${value}` : undefined" :disabled="locked" @update:model-value="set">
        <SelectTrigger :id="`${path}-select`" class="system-record-field__select" :aria-invalid="invalid ? 'true' : undefined" :aria-label="label"><SelectValue :placeholder="field.placeholder ?? 'Choose one'" /></SelectTrigger>
        <SelectContent>
          <SelectItem v-for="option in choices" :key="option.value" data-desyium-max="12" :value="option.value" :disabled="option.disabled">{{ option.label }}</SelectItem>
        </SelectContent>
      </Select>
    </SystemFormControl>
    <SystemCombobox v-else-if="field.control === 'SystemCombobox'" :label="label" :invalid="invalid" :disabled="locked" :model-value="`${value ?? ''}`" :options="choices" :loading="loading" :placeholder="field.placeholder ?? 'Search and choose'" :create-label="field.creatable !== false && field.type === 'link' && services.createLinked ? `Add a new ${field.label.toLowerCase()}` : ''" @search="searching" @create="addLinked" @update:model-value="set" />
    <SystemMultiSelect v-else-if="field.control === 'SystemMultiSelect'" v-bind="common" :model-value="value ?? []" :options="choices" @update:model-value="set" />
    <SystemNumberField v-else-if="field.control === 'SystemNumberField'" v-bind="common" :model-value="value" :decimals="field.decimals ?? 0" :steppers="field.type === 'number' && !field.decimals && !/amount|price|cost|cents|total|salary|budget/i.test(field.name + field.label)" :step="field.step ?? (field.decimals ? 1 : null)" @update:model-value="set" />
    <SystemDatePicker v-else-if="field.control === 'SystemDatePicker'" v-bind="common" :model-value="value ?? ''" :placeholder="field.placeholder ?? 'Choose a day'" :clearable="!needed" @update:model-value="set" />
    <SystemDateTimePicker v-else-if="field.control === 'SystemDateTimePicker'" v-bind="common" :model-value="value ?? ''" @update:model-value="set" />
    <SystemTimePicker v-else-if="field.control === 'SystemTimePicker'" v-bind="common" :model-value="value ?? ''" @update:model-value="set" />
    <SystemRating v-else-if="field.control === 'SystemRating'" v-bind="common" :model-value="value" @update:model-value="set" />
    <SystemCheckbox v-else-if="field.control === 'SystemCheckbox'" v-bind="common" :model-value="Boolean(value)" @update:model-value="set($event === true)" />
    <SystemTextarea v-else-if="field.control === 'SystemTextarea'" v-bind="common" :model-value="value ?? ''" :rows="3" :max-length="field.maxLength ?? null" :placeholder="field.placeholder ?? ''" @update:model-value="set" />
    <template v-else-if="field.control === 'SystemFileUploader'">
      <img v-if="field.type === 'image' && value" class="system-record-field__picture" :src="value" :alt="field.label" />
      <SystemFileUploader v-bind="common" :invalid="uploadProblem || invalid" :description="field.help ?? (value ? 'Choosing another replaces it.' : '')" :model-value="attached" :accept="field.accept ?? (field.type === 'image' ? 'image/*' : '')" :max-bytes="maxBytes" :multiple="Boolean(field.multiple)" @add="addFiles" @remove="dropFile" />
    </template>
    <SystemInput v-else v-bind="common" :model-value="`${value ?? ''}`" :type="{ email: 'email', phone: 'tel', url: 'url', password: 'password' }[field.type] ?? 'text'" :autocomplete="{ email: 'email', phone: 'tel', password: 'new-password' }[field.type] ?? 'off'" :placeholder="field.placeholder ?? ''" @update:model-value="set" />
    <div v-if="note && noteText" class="system-record-field__note" :data-state="note.state">
      <p>{{ noteText }}</p>
      <Button v-for="option in note.near ?? []" :key="option.value" data-desyium-max="4" type="button" variant="outline" size="sm" :disabled="locked" @click="take(option)">{{ option.label }}</Button>
    </div>
  </div>
</template>

<style scoped>
.system-record-field { display: grid; gap: var(--spacing-2xs); align-content: start; min-width: 0; }
.system-record-field[data-span="full"] { grid-column: 1 / -1; }
.system-record-field[data-span="short"] { max-inline-size: 18rem; }
.system-record-field__select { width: 100%; min-height: var(--control-height-lg); color: var(--theme-text); background: var(--theme-field); border-color: var(--theme-border-control); }
.system-record-field[data-invalid] .system-record-field__select { border-color: var(--theme-error); }
.system-record-field__note { display: flex; flex-wrap: wrap; gap: var(--spacing-3xs) var(--spacing-2xs); align-items: center; color: var(--theme-text-muted); font-size: var(--font-size--2); }
.system-record-field__note p { margin: 0; overflow-wrap: anywhere; }
.system-record-field__note:is([data-state="check"], [data-state="new"], [data-state="missing"]) { padding-inline-start: var(--spacing-2xs); border-inline-start: var(--border-width-2, 2px) solid var(--theme-warning); color: var(--theme-text); }
.system-record-field__picture { inline-size: 100%; max-inline-size: 14rem; aspect-ratio: 4 / 3; object-fit: cover; border-radius: var(--component-radius-card); background: var(--theme-surface); }
</style>
