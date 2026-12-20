<script setup lang="ts">
import type { DateValue } from "reka-ui"
import { parseDate } from "@internationalized/date"
import { CalendarDays, X } from "lucide-vue-next"
import { computed, ref, shallowRef, watch } from "vue"
import SystemFormControl from "../form-control/SystemFormControl.vue"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  modelValue?: string
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  label: string
  description?: string
  invalid?: string
  readonly?: boolean
}>(), {
  modelValue: "",
  placeholder: "Choose date",
  disabled: false,
  clearable: true,
  description: "",
  invalid: "",
  readonly: false,
})

const emit = defineEmits<{
  "update:modelValue": [value: string]
  change: [value: string]
}>()

const open = ref(false)
const selectedDate = shallowRef<DateValue | undefined>(parseIsoDate(props.modelValue))

const displayDate = computed(() => {
  if (!selectedDate.value) return props.placeholder
  const { year, month, day } = selectedDate.value
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)))
})

watch(() => props.modelValue, (value) => {
  const next = parseIsoDate(value)
  if (next?.toString() !== selectedDate.value?.toString()) selectedDate.value = next
})

function parseIsoDate(value: string): DateValue | undefined {
  if (!value) return undefined
  try {
    return parseDate(value)
  } catch {
    return undefined
  }
}

function chooseDate(value: DateValue | undefined) {
  selectedDate.value = value
  const next = value?.toString() ?? ""
  emit("update:modelValue", next)
  emit("change", next)
  if (next) open.value = false
}

function receiveCalendarValue(value: DateValue | DateValue[] | null | undefined) {
  chooseDate(Array.isArray(value) ? value[0] : value ?? undefined)
}

function clearDate() {
  chooseDate(undefined)
}
</script>

<template>
  <SystemFormControl :label="label" :description="description" :invalid="invalid" :readonly="readonly" :disabled="disabled">
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        v-bind="$attrs"
        type="button"
        variant="outline"
        class="system-date-picker__trigger"
        :aria-invalid="invalid ? 'true' : undefined"
        :disabled="disabled || readonly"
      >
        <CalendarDays aria-hidden="true" />
        <span :data-placeholder="selectedDate ? undefined : ''">{{ displayDate }}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent class="system-date-picker__content" align="start">
      <Calendar
        :model-value="selectedDate"
        initial-focus
        @update:model-value="receiveCalendarValue"
      />
      <div v-if="clearable && selectedDate" class="system-date-picker__footer">
        <Button type="button" variant="ghost" size="sm" @click="clearDate">
          <X aria-hidden="true" />
          Clear date
        </Button>
      </div>
    </PopoverContent>
  </Popover>
  </SystemFormControl>
</template>

<style scoped>
.system-date-picker__trigger {
  width: 100%;
  min-height: var(--control-height-lg);
  justify-content: flex-start;
  gap: var(--spacing-xs);
  color: var(--theme-text);
  background: var(--theme-field);
  border-color: var(--theme-border-control);
  font-weight: var(--font-weight-500);
}

.system-date-picker__trigger svg {
  width: var(--control-icon-size);
  height: var(--control-icon-size);
  flex: 0 0 auto;
}

.system-date-picker__trigger [data-placeholder] {
  color: var(--theme-text-muted);
}

.system-date-picker__content {
  width: auto;
  padding: 0;
}

.system-date-picker__footer {
  display: flex;
  justify-content: flex-end;
  padding: 0 var(--spacing-s) var(--spacing-s);
}

.system-date-picker__footer svg {
  width: var(--control-icon-size);
  height: var(--control-icon-size);
}
</style>
