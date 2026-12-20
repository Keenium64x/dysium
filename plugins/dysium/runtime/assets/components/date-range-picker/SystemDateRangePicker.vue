<script setup lang="ts">
import type { DateRange } from "reka-ui"
import { parseDate } from "@internationalized/date"
import { CalendarDays, X } from "lucide-vue-next"
import { computed, shallowRef, watch } from "vue"
import SystemFormControl from "../form-control/SystemFormControl.vue"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { RangeCalendar } from "@/components/ui/range-calendar"

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ modelValue?: { start?: string; end?: string }; label: string; placeholder?: string; description?: string; invalid?: string; readonly?: boolean; disabled?: boolean }>(), {
  modelValue: () => ({}), placeholder: "Choose date range", description: "", invalid: "", readonly: false, disabled: false,
})
const emit = defineEmits<{ "update:modelValue": [value: { start?: string; end?: string }]; change: [value: { start?: string; end?: string }] }>()
const selectedRange = shallowRef<DateRange>(parseRange(props.modelValue))
const displayRange = computed(() => {
  const start = selectedRange.value.start
  const end = selectedRange.value.end
  if (!start) return props.placeholder
  return end ? `${formatDate(start)} to ${formatDate(end)}` : `${formatDate(start)} to ...`
})
watch(() => props.modelValue, (value) => { selectedRange.value = parseRange(value) }, { deep: true })
function parseRange(value: { start?: string; end?: string }): DateRange {
  return { start: value.start ? parseDate(value.start) : undefined, end: value.end ? parseDate(value.end) : undefined }
}
function formatDate(value: NonNullable<DateRange["start"]>) {
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(value.year, value.month - 1, value.day)))
}
function updateRange(value: DateRange) {
  selectedRange.value = value
  const result = { start: value.start?.toString(), end: value.end?.toString() }
  emit("update:modelValue", result)
  emit("change", result)
}
function clearRange() { updateRange({ start: undefined, end: undefined }) }
</script>

<template>
  <SystemFormControl :label="label" :description="description" :invalid="invalid" :readonly="readonly" :disabled="disabled">
  <Popover>
    <PopoverTrigger as-child><Button v-bind="$attrs" type="button" variant="outline" class="system-date-range-picker__trigger" data-system-component="date-range-picker" data-system-provider="shadcn-vue" :aria-invalid="invalid ? 'true' : undefined" :disabled="disabled || readonly"><CalendarDays aria-hidden="true" /><span :data-placeholder="selectedRange.start ? undefined : ''">{{ displayRange }}</span></Button></PopoverTrigger>
    <PopoverContent align="start" class="system-date-range-picker__content"><RangeCalendar :model-value="selectedRange" initial-focus @update:model-value="updateRange" /><footer v-if="selectedRange.start"><Button type="button" variant="ghost" size="sm" @click="clearRange"><X aria-hidden="true" />Clear dates</Button></footer></PopoverContent>
  </Popover>
  </SystemFormControl>
</template>

<style scoped>
.system-date-range-picker__trigger { width: fit-content; max-width: 100%; min-width: min(calc(var(--control-height-lg) * 5), 100%); min-height: var(--control-height-lg); justify-content: flex-start; gap: var(--spacing-2xs); border-color: var(--theme-border-control); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); }
.system-date-range-picker__trigger span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.system-date-range-picker__trigger svg, .system-date-range-picker__content svg { width: var(--control-icon-size); height: var(--control-icon-size); }
.system-date-range-picker__trigger [data-placeholder] { color: var(--theme-text-muted); }
:global(.system-date-range-picker__content) { width: auto; padding: 0; }
.system-date-range-picker__content footer { display: flex; justify-content: flex-end; padding: 0 var(--spacing-s) var(--spacing-s); }
</style>
