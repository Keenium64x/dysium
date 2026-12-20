<script setup>
import { computed } from "vue"
import { Calendar } from "@/components/ui/calendar"
import SystemEmptyState from "../empty-state/SystemEmptyState.vue"

// Reading a schedule, as distinct from changing one. The vendor calendar
// handles the grid and the keyboard; what it has no opinion about is a day
// that carries events, which is the only reason a yard opens a calendar at
// all. Event density per day is owned here.
const props = defineProps({
  modelValue: { type: [String, Object], default: null },
  label: { type: String, required: true },
  // [{ date: "YYYY-MM-DD", label, kind }]
  events: { type: Array, default: () => [] },
  subject: { type: String, default: "events" },
  loading: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue", "open-day"])

const byDay = computed(() => {
  const map = new Map()
  for (const event of props.events) {
    const list = map.get(event.date) ?? []
    list.push(event)
    map.set(event.date, list)
  }
  return map
})

const selectedDay = computed(() => (typeof props.modelValue === "string" ? props.modelValue : props.modelValue?.toString?.() ?? null))
const selectedEvents = computed(() => (selectedDay.value ? byDay.value.get(selectedDay.value) ?? [] : []))
</script>

<template>
  <section class="system-calendar" data-system-component="calendar" :data-disabled="disabled ? '' : undefined">
    <h3 class="system-calendar__label">{{ label }}</h3>
    <p v-if="loading" class="system-calendar__loading" role="status">Loading {{ subject }}</p>
    <div v-else class="system-calendar__grid">
      <Calendar
        :model-value="modelValue"
        :readonly="readonly || disabled"
        @update:model-value="emit('update:modelValue', $event)"
      />
    </div>
    <div class="system-calendar__day">
      <p v-if="!selectedDay" class="system-calendar__hint">Choose a day to see what is on it.</p>
      <SystemEmptyState v-else-if="!selectedEvents.length" reason="never-populated" :subject="`${subject} on ${selectedDay}`" />
      <ul v-else class="system-calendar__events">
        <li v-for="event in selectedEvents" :key="`${event.date}-${event.label}`" class="system-calendar__event" :data-kind="event.kind">
          <button type="button" @click="emit('open-day', event)">{{ event.label }}<span v-if="event.kind" class="system-calendar__event-kind">{{ event.kind }}</span></button>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.system-calendar[data-disabled] { opacity: .6; pointer-events: none; }
.system-calendar { display: grid; gap: var(--spacing-xs); min-width: 0; }
.system-calendar__label { margin: 0; color: var(--theme-text); font-size: var(--font-size-1); }
.system-calendar__loading, .system-calendar__hint { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-calendar__grid { min-width: 0; max-width: 100%; overflow-x: auto; color: var(--theme-text); }
/* Seven 44px cells need 308px before the vendor's padding, which is wider than
   a 390px phone column once the page gutter is taken. The month scrolls inside
   its own region rather than widening everything above it. */
.system-calendar__grid :deep([data-slot="calendar"]) { min-width: min-content; }
.system-calendar__grid :deep([data-selected]) { color: var(--theme-primary); background: var(--theme-accent-soft); }
/* A day cell is the thing a thumb lands on. The vendor sizes it with a utility
   class (size-7, 28px) that wins on specificity, so the override names both
   dimensions and the utility it is answering. */
.system-calendar__grid :deep(button) { min-width: var(--control-tap-min); min-height: var(--control-tap-min); height: auto; width: auto; }
.system-calendar__events { display: grid; gap: var(--spacing-3xs); margin: 0; padding: 0; list-style: none; }
.system-calendar__event button { width: 100%; min-height: var(--control-height-lg); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-surface); cursor: pointer; text-align: left; }
.system-calendar__event[data-kind="urgent"] button { border-color: var(--theme-error); color: var(--theme-error); }
/* The kind in words beside the colour: colour alone is a state some readers
   never receive. */
.system-calendar__event-kind { margin-left: var(--spacing-2xs); font-size: var(--font-size--2); font-weight: var(--font-weight-700); text-transform: uppercase; letter-spacing: .05em; }
</style>
