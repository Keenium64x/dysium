<script setup>
import { computed } from "vue"
import { AlertTriangle, Check, Circle } from "lucide-vue-next"

// The list a worker follows, as distinct from a table for comparing records.
// Ordered semantics rather than visual order alone, each state in text, and a
// print form, because the realistic reader is a printed sheet on a wall.
const props = defineProps({
  title: { type: String, required: true },
  // [{ id, label, detail, status: pending|in-progress|blocked|complete, blockedBecause }]
  items: { type: Array, default: () => [] },
  printable: { type: Boolean, default: true },
})

const emit = defineEmits(["advance", "report-problem"])

const remaining = computed(() => props.items.filter((item) => item.status !== "complete").length)
const STATUS_ICON = { complete: Check, blocked: AlertTriangle, pending: Circle, "in-progress": Circle }
</script>

<template>
  <section class="system-assignment-list" data-system-component="assignment-list" :data-printable="printable || undefined">
    <header class="system-assignment-list__header">
      <h2 class="system-assignment-list__title">{{ title }}</h2>
      <p class="system-assignment-list__remaining">{{ remaining }} of {{ items.length }} still to do</p>
    </header>
    <ol class="system-assignment-list__items">
      <li v-for="item in items" :key="item.id" class="system-assignment-list__item" :data-status="item.status">
        <component :is="STATUS_ICON[item.status] ?? Circle" class="system-assignment-list__icon" aria-hidden="true" />
        <div class="system-assignment-list__body">
          <p class="system-assignment-list__label">{{ item.label }}</p>
          <p v-if="item.detail" class="system-assignment-list__detail">{{ item.detail }}</p>
          <p v-if="item.status === 'blocked' && item.blockedBecause" class="system-assignment-list__blocked">Blocked: {{ item.blockedBecause }}</p>
          <p class="system-assignment-list__status">{{ item.status.replace("-", " ") }}</p>
        </div>
        <div class="system-assignment-list__actions">
          <button v-if="item.status !== 'complete'" type="button" class="system-assignment-list__action" @click="emit('advance', item.id)">Done</button>
          <button type="button" class="system-assignment-list__action system-assignment-list__action--problem" @click="emit('report-problem', item.id)">Problem</button>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.system-assignment-list { display: grid; gap: var(--spacing-xs); }
.system-assignment-list__header { display: grid; gap: var(--spacing-3xs); }
.system-assignment-list__title { margin: 0; color: var(--theme-text); font-size: var(--font-size-2); }
.system-assignment-list__remaining { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-assignment-list__items { display: grid; gap: var(--spacing-2xs); margin: 0; padding: 0; list-style: none; counter-reset: assignment; }
.system-assignment-list__item { display: grid; gap: var(--spacing-2xs); grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; padding: var(--spacing-xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-block); background: var(--theme-surface); }
.system-assignment-list__item[data-status="complete"] { opacity: .65; }
.system-assignment-list__item[data-status="blocked"] { border-color: var(--theme-error); }
.system-assignment-list__icon { width: var(--control-icon-size); height: var(--control-icon-size); margin-top: var(--spacing-3xs); color: var(--theme-text-muted); }
.system-assignment-list__item[data-status="blocked"] .system-assignment-list__icon { color: var(--theme-error); }
.system-assignment-list__body p { margin: 0; }
.system-assignment-list__label { color: var(--theme-text); font-weight: var(--font-weight-600); }
.system-assignment-list__detail { color: var(--theme-text-muted); line-height: var(--font-line-height-4); }
.system-assignment-list__blocked { color: var(--theme-error); font-size: var(--font-size--1); }
.system-assignment-list__status { color: var(--theme-text-muted); font-size: var(--font-size--2); text-transform: uppercase; letter-spacing: .05em; }
.system-assignment-list__actions { display: grid; gap: var(--spacing-3xs); }
.system-assignment-list__action { min-height: var(--control-tap-min); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); cursor: pointer; font-size: var(--font-size--1); }
.system-assignment-list__action--problem { color: var(--theme-error); }
@media print {
  .system-assignment-list[data-printable] .system-assignment-list__actions { display: none; }
  .system-assignment-list[data-printable] .system-assignment-list__item { break-inside: avoid; border-color: currentColor; background: none; opacity: 1; }
}
@media (width < 30rem) { .system-assignment-list__item { grid-template-columns: auto minmax(0, 1fr); } .system-assignment-list__actions { grid-column: 1 / -1; grid-auto-flow: column; } }
</style>
