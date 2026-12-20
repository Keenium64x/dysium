<script setup>
import { computed } from "vue"
import { AlertTriangle } from "lucide-vue-next"

// Reading a schedule and changing one are different jobs: calendar reads,
// this one places work and shows what it collides with. A collision announced
// only by colour is a collision a screen reader never hears, so each one is
// named in text on the item it belongs to.
const props = defineProps({
  // [{ id, label, start, end, lane, assignee }] with ISO start/end
  items: { type: Array, default: () => [] },
  // [{ id, label }] — a lane is a horse, a groom, an arena
  lanes: { type: Array, default: () => [] },
  dayStartHour: { type: Number, default: 6 },
  dayEndHour: { type: Number, default: 20 },
  readonly: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(["place", "open"])

const minutes = (iso) => { const date = new Date(iso); return date.getHours() * 60 + date.getMinutes() }
const span = computed(() => (props.dayEndHour - props.dayStartHour) * 60)

// Two items in the same lane whose times overlap. Reported rather than
// silently stacked, because a double-booked groom is the thing the schedule
// exists to prevent.
const collisions = computed(() => {
  const found = new Map()
  for (const lane of props.lanes) {
    const inLane = props.items.filter((item) => item.lane === lane.id).sort((left, right) => minutes(left.start) - minutes(right.start))
    for (let index = 1; index < inLane.length; index += 1) {
      if (minutes(inLane[index].start) < minutes(inLane[index - 1].end)) {
        found.set(inLane[index].id, inLane[index - 1].label)
        found.set(inLane[index - 1].id, inLane[index].label)
      }
    }
  }
  return found
})

const placement = (item) => {
  const from = Math.max(0, minutes(item.start) - props.dayStartHour * 60)
  const to = Math.min(span.value, minutes(item.end) - props.dayStartHour * 60)
  return { "--from": `${(from / span.value) * 100}%`, "--size": `${(Math.max(to - from, 15) / span.value) * 100}%` }
}

const hours = computed(() => Array.from({ length: props.dayEndHour - props.dayStartHour + 1 }, (_, index) => props.dayStartHour + index))
</script>

<template>
  <div class="system-scheduler" data-system-component="scheduler" :data-readonly="readonly || undefined">
    <p v-if="loading" class="system-scheduler__loading" role="status">Loading the schedule</p>
    <p v-else-if="!items.length" class="system-scheduler__empty" role="status">Nothing is scheduled in this range.</p>
    <div v-else class="system-scheduler__grid">
      <ol class="system-scheduler__hours" aria-hidden="true">
        <li v-for="hour in hours" :key="hour">{{ String(hour).padStart(2, "0") }}:00</li>
      </ol>
      <section v-for="lane in lanes" :key="lane.id" class="system-scheduler__lane">
        <h3 class="system-scheduler__lane-label">{{ lane.label }}</h3>
        <ol class="system-scheduler__track">
          <li v-for="item in items.filter((entry) => entry.lane === lane.id)" :key="item.id" class="system-scheduler__item" :style="placement(item)" :data-collision="collisions.has(item.id) || undefined">
            <button type="button" class="system-scheduler__open" @click="emit('open', item.id)">
              <span class="system-scheduler__item-label">{{ item.label }}</span>
              <span class="system-scheduler__item-time">{{ new Date(item.start).toTimeString().slice(0, 5) }}–{{ new Date(item.end).toTimeString().slice(0, 5) }}</span>
              <span v-if="collisions.has(item.id)" class="system-scheduler__collision"><AlertTriangle aria-hidden="true" />Overlaps {{ collisions.get(item.id) }}</span>
            </button>
          </li>
        </ol>
      </section>
    </div>
  </div>
</template>

<style scoped>
.system-scheduler { display: grid; gap: var(--spacing-xs); min-width: 0; }
.system-scheduler__loading, .system-scheduler__empty { margin: 0; padding: var(--spacing-m); border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-block); color: var(--theme-text-muted); }
.system-scheduler__grid { display: grid; gap: var(--spacing-2xs); min-width: 0; }
.system-scheduler__hours { display: flex; justify-content: space-between; margin: 0; padding: 0; list-style: none; color: var(--theme-text-muted); font-size: var(--font-size--2); }
.system-scheduler__lane { display: grid; gap: var(--spacing-3xs); min-width: 0; }
.system-scheduler__lane-label { margin: 0; color: var(--theme-text); font-size: var(--font-size--1); font-weight: var(--font-weight-700); }
/* A border box: the placed item inside is inset by the padding on both sides,
   so the track must exceed the floor by that much for the item to reach it. */
.system-scheduler__track { position: relative; display: block; min-height: calc(var(--control-tap-min) + var(--spacing-3xs) * 2); margin: 0; padding: 0; list-style: none; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); background: var(--theme-surface); }
.system-scheduler__item { position: absolute; top: var(--spacing-3xs); bottom: var(--spacing-3xs); left: var(--from); width: var(--size); min-width: var(--control-tap-min); }
.system-scheduler__open { display: grid; width: 100%; height: 100%; gap: 0; align-content: center; padding-inline: var(--spacing-3xs); border: var(--border-width-1) solid var(--theme-primary); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-accent-soft); cursor: pointer; overflow: hidden; text-align: left; }
.system-scheduler__item[data-collision] .system-scheduler__open { border-color: var(--theme-error); background: var(--theme-surface); }
.system-scheduler__item-label { font-size: var(--font-size--1); font-weight: var(--font-weight-600); white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
.system-scheduler__item-time, .system-scheduler__collision { color: var(--theme-text-muted); font-size: var(--font-size--2); white-space: nowrap; }
.system-scheduler__collision { display: flex; gap: var(--spacing-3xs); align-items: center; color: var(--theme-error); }
.system-scheduler__collision svg { width: var(--control-icon-size); height: var(--control-icon-size); flex: 0 0 auto; }
.system-scheduler[data-readonly] .system-scheduler__open { cursor: default; }
</style>
