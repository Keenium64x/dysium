<script setup>
import { computed } from "vue"
import { ArrowDown, ArrowUp, Minus } from "lucide-vue-next"

// The output of a business rule, displayed so its direction cannot be read
// backwards. `stat` shows a figure; this shows a figure whose movement means
// something, which is a different job and the one every dashboard card does.
//
// The rule that makes it necessary: for a cost, down is good. A component that
// colours negative red gets that exactly backwards on half the metrics in a
// yard — feed spend falling is the good news, and red says it is not. So the
// metric states which direction is good, and the sentiment is derived rather
// than assumed from the sign.
const props = defineProps({
  value: { type: [String, Number], required: true },
  label: { type: String, required: true },
  // "up" when more is better (revenue, horses sound), "down" when less is
  // better (cost, days lame), "neutral" when movement is information only.
  goodDirection: { type: String, default: "neutral" },
  // The movement itself, signed. Null when there is nothing to compare against,
  // which is a real state: a first reading has no trend and must not pretend to.
  change: { type: Number, default: null },
  changeLabel: { type: String, default: "" },
  unit: { type: String, default: "" },
  prefix: { type: String, default: "" },
  // What the figure is measured against, because a number with no basis is a
  // number a reader cannot check.
  basis: { type: String, default: "" },
})

const direction = computed(() => {
  if (props.change === null || props.change === 0) return "flat"
  return props.change > 0 ? "up" : "down"
})

// Derived, never assumed. This is the whole component.
const sentiment = computed(() => {
  if (props.goodDirection === "neutral" || direction.value === "flat") return "neutral"
  return direction.value === props.goodDirection ? "good" : "bad"
})

// In words, because colour alone is a state some readers never receive.
const movement = computed(() => {
  if (props.change === null) return ""
  if (direction.value === "flat") return "no change"
  const size = `${Math.abs(props.change)}${props.unit && props.unit !== "%" ? ` ${props.unit}` : props.unit}`
  const word = direction.value === "up" ? "up" : "down"
  const judgement = sentiment.value === "neutral" ? "" : sentiment.value === "good" ? ", better" : ", worse"
  return `${word} ${size}${judgement}`
})

const Icon = computed(() => (direction.value === "up" ? ArrowUp : direction.value === "down" ? ArrowDown : Minus))
</script>

<template>
  <div class="system-metric" data-system-component="metric" :data-sentiment="sentiment" :data-direction="direction">
    <p class="system-metric__value">
      <span v-if="prefix" class="system-metric__affix">{{ prefix }}</span>{{ value }}<span v-if="unit" class="system-metric__affix">{{ unit }}</span>
    </p>
    <p class="system-metric__label">{{ label }}</p>
    <p v-if="change !== null" class="system-metric__change">
      <!-- Shape, text and colour. Any one of the three carries it alone. -->
      <component :is="Icon" class="system-metric__arrow" aria-hidden="true" />
      <span>{{ movement }}</span>
      <span v-if="changeLabel" class="system-metric__change-label">&nbsp;{{ changeLabel }}</span>
    </p>
    <p v-if="basis" class="system-metric__basis">{{ basis }}</p>
  </div>
</template>

<style scoped>
.system-metric { display: grid; align-content: start; gap: var(--spacing-3xs); min-width: 0; }
.system-metric p { margin: 0; }
/* Tabular, because a column of these is compared by glyph position. */
.system-metric__value { color: var(--theme-text); font: var(--font-weight-700) var(--font-size-3)/1 var(--font-family-a); font-variant-numeric: tabular-nums; }
.system-metric__affix { font-size: 55%; }
.system-metric__label { color: var(--theme-text); font-weight: var(--font-weight-600); }
.system-metric__change { display: flex; gap: var(--spacing-3xs); align-items: center; font-size: var(--font-size--1); font-variant-numeric: tabular-nums; }
.system-metric__arrow { width: var(--control-icon-size); height: var(--control-icon-size); flex: 0 0 auto; }
/* Colour is the third signal, after the arrow and the word. */
.system-metric[data-sentiment="good"] .system-metric__change { color: var(--theme-success); }
.system-metric[data-sentiment="bad"] .system-metric__change { color: var(--theme-error); }
.system-metric[data-sentiment="neutral"] .system-metric__change { color: var(--theme-text-muted); }
.system-metric__change-label, .system-metric__basis { color: var(--theme-text-muted); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
</style>
