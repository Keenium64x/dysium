<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue"
import { use } from "echarts/core"
import { BarChart, LineChart, ScatterChart } from "echarts/charts"
import { AriaComponent, GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components"
import { SVGRenderer } from "echarts/renderers"
import VChart from "vue-echarts"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import SystemRecordForm from "../record-form/SystemRecordForm.vue"
import { chartOption, chartRows, shortNumber, themeInk } from "./calculation-chart.js"

use([AriaComponent, BarChart, GridComponent, LegendComponent, LineChart, MarkLineComponent, ScatterChart, SVGRenderer, TooltipComponent])

// One thing the system worked out, beside the decision it serves: the answer
// in words, the figures behind it, and what it took for granted. It says in
// words when the records cannot give an answer, and never shows half of one.
const props = defineProps({
  // calculate(given, settings): see frappe-calculations.js for one kept in Frappe.
  calculate: { type: Function, required: true },
  // Which record it is for: { item: row.name }. A new one is worked out again.
  given: { type: Object, default: () => ({}) },
  // Tables past this many rows fold.
  rowsShown: { type: Number, default: 8 },
  heading: { type: String, default: "h3" },
})
const emit = defineEmits(["answered"])

const answer = shallowRef(null), failure = ref(""), busy = ref(false), root = ref(null), ink = shallowRef(null), asking = ref(false), open = ref(new Set())
let turn = 0, settings = {}
const work = async () => {
  const mine = ++turn; busy.value = true; failure.value = ""
  try {
    const next = await props.calculate(props.given, settings)
    if (mine === turn) { answer.value = next; open.value = new Set(); emit("answered", next) }
  } catch (error) { if (mine === turn) { answer.value = null; failure.value = error?.message || "It could not be worked out just now." } } finally { if (mine === turn) busy.value = false }
}
watch(() => [props.calculate, JSON.stringify(props.given)], () => { settings = {}; work() }, { immediate: true })
defineExpose({ reload: work })

// The theme can change under an open page.
let themed
watch(root, (element) => {
  themed?.disconnect()
  if (!element) return
  const read = () => { ink.value = themeInk(element) }
  read(); themed = new MutationObserver(read); themed.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] })
})
onBeforeUnmount(() => { turn += 1; themed?.disconnect() })

const answered = computed(() => answer.value && !answer.value.refused ? answer.value : null)
const charts = computed(() => ink.value && answered.value ? (answered.value.charts ?? []).map((chart) => ({ ...chart, option: chartOption(chart, ink.value), asRows: chartRows(chart) })) : [])
const asks = computed(() => answer.value?.asked ?? [])
const form = computed(() => ({ id: `${answer.value?.id}-settings`, title: "Change what it assumes", container: "dialog", submitLabel: "Work it out again",
  fields: asks.value.map((row) => ({ name: row.name, label: row.label, type: row.kind === "choice" ? "select" : row.kind === "number" ? "number" : "text", ...(row.kind === "choice" ? { options: row.choices } : {}) })) }))
const told = computed(() => Object.fromEntries(asks.value.map((row) => [row.name, row.value ?? null])))
const again = async (values) => { settings = values; asking.value = false; await work(); if (failure.value) throw new Error(failure.value) }
const basis = computed(() => (answer.value?.read ?? []).map((row) => `${row.records.toLocaleString()} ${row.doctype} record${row.records === 1 ? "" : "s"}`).join(" and "))
const unfold = (key) => { const next = new Set(open.value); next.has(key) ? next.delete(key) : next.add(key); open.value = next }
const rowsOf = (table, key) => open.value.has(key) ? table.rows : table.rows.slice(0, props.rowsShown)
const isNumber = (table, column) => table.rows.some((row) => typeof row[column] === "number")
</script>

<template>
  <section ref="root" class="system-calculation" data-system-component="calculation" :aria-busy="busy">
    <div v-if="failure" class="system-calculation__notice" role="alert">
      <p>{{ failure }}</p>
      <Button type="button" variant="outline" @click="work">Try again</Button>
    </div>
    <div v-else-if="!answer" class="system-calculation__waiting"><span class="sr-only">Working it out</span></div>
    <template v-else>
      <div v-if="answer.refused" class="system-calculation__notice" role="status">
        <component :is="heading" class="system-calculation__headline">There is no answer yet</component>
        <p>{{ answer.refused }}</p>
        <p v-if="basis" class="system-calculation__basis">It read {{ basis }}.</p>
      </div>
      <template v-else>
        <header class="system-calculation__head" aria-live="polite">
          <component :is="heading" class="system-calculation__headline">{{ answered.headline }}</component>
          <p>{{ answered.why }}</p>
        </header>
        <dl v-if="answered.figures?.length" class="system-calculation__figures">
          <div v-for="figure in answered.figures" :key="figure.label" data-desyium-max="12"><dt>{{ figure.label }}</dt><dd>{{ figure.value }}</dd></div>
        </dl>
        <figure v-for="(chart, index) in charts" :key="chart.title" data-desyium-max="6" class="system-calculation__chart">
          <figcaption>{{ chart.title }}</figcaption>
          <VChart :option="chart.option" :init-options="{ renderer: 'svg' }" :update-options="{ notMerge: true }" autoresize />
          <Button type="button" variant="link" :aria-expanded="open.has(`c${index}`)" @click="unfold(`c${index}`)">{{ open.has(`c${index}`) ? "Hide the numbers" : "Show the numbers" }}</Button>
          <div v-if="open.has(`c${index}`)" class="system-calculation__rows">
            <Table>
              <TableHeader><TableRow><TableHead v-for="(name, at) in chart.asRows.columns" :key="at" data-desyium-max="8">{{ name }}</TableHead></TableRow></TableHeader>
              <TableBody><TableRow v-for="(row, at) in chart.asRows.rows" :key="at" data-desyium-max="400"><TableCell v-for="(cell, column) in row" :key="column" data-desyium-max="8">{{ shortNumber(cell) }}</TableCell></TableRow></TableBody>
            </Table>
          </div>
        </figure>
        <div v-for="(table, index) in answered.tables" :key="table.title" data-desyium-max="8" class="system-calculation__table">
          <h4>{{ table.title }}</h4>
          <div class="system-calculation__rows">
            <Table>
              <TableHeader><TableRow><TableHead v-for="(name, at) in table.columns" :key="name" data-desyium-max="16" :data-number="isNumber(table, at) || undefined">{{ name }}</TableHead></TableRow></TableHeader>
              <TableBody><TableRow v-for="(row, at) in rowsOf(table, `t${index}`)" :key="at" data-desyium-max="400"><TableCell v-for="(cell, column) in row" :key="column" data-desyium-max="16" :data-number="isNumber(table, column) || undefined">{{ shortNumber(cell) }}</TableCell></TableRow></TableBody>
            </Table>
          </div>
          <Button v-if="table.rows.length > rowsShown" type="button" variant="link" :aria-expanded="open.has(`t${index}`)" @click="unfold(`t${index}`)">{{ open.has(`t${index}`) ? "Show fewer" : `Show all ${table.rows.length}` }}</Button>
        </div>
        <div v-if="answered.assumptions?.length" class="system-calculation__assumptions">
          <h4>What it takes for granted</h4>
          <ul><li v-for="line in answered.assumptions" :key="line" data-desyium-max="12">{{ line }}</li></ul>
        </div>
        <p class="system-calculation__basis">{{ answer.method }}{{ basis ? `, from ${basis}` : "" }}.</p>
      </template>
      <Button v-if="asks.length" type="button" variant="outline" class="system-calculation__change" @click="asking = true">Change what it assumes</Button>
      <SystemRecordForm v-if="asks.length" v-model:open="asking" :form="form" :starting="told" :save="again" />
    </template>
  </section>
</template>

<style scoped>
.system-calculation { display: grid; gap: var(--spacing-s); min-width: 0; color: var(--theme-text); container-type: inline-size; transition: opacity 150ms; }
.system-calculation[aria-busy="true"] { opacity: .6; }
.system-calculation p, .system-calculation h4, .system-calculation ul, .system-calculation dl, .system-calculation dd, .system-calculation figure { margin: 0; }
.system-calculation__waiting { min-height: calc(var(--control-height-lg) * 4); border-radius: var(--component-radius-card); background: var(--theme-surface); }
.system-calculation__notice { display: grid; gap: var(--spacing-2xs); justify-items: start; padding: var(--spacing-s); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); }
.system-calculation__notice[role="alert"] { border-color: var(--theme-error); }
.system-calculation__head { display: grid; gap: var(--spacing-3xs); max-width: 70ch; }
.system-calculation__headline { margin: 0; font-size: var(--font-size-1); font-weight: var(--font-weight-700); line-height: 1.25; overflow-wrap: anywhere; }
.system-calculation__figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: var(--spacing-xs) var(--spacing-s); }
.system-calculation__figures dt, .system-calculation__basis { color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-calculation__figures dd { font-size: var(--font-size-0); font-weight: var(--font-weight-700); overflow-wrap: anywhere; }
.system-calculation__chart { display: grid; gap: var(--spacing-2xs); justify-items: start; min-width: 0; }
.system-calculation__chart > figcaption, .system-calculation h4 { font-size: var(--font-size-0); font-weight: var(--font-weight-700); }
.system-calculation__chart > :deep(.echarts) { width: 100%; height: calc(var(--control-height-lg) * 6); }
.system-calculation__table, .system-calculation__assumptions { display: grid; gap: var(--spacing-2xs); justify-items: start; min-width: 0; }
.system-calculation__rows { width: 100%; max-height: calc(var(--control-height-lg) * 9); overflow: auto; }
.system-calculation__rows :deep([data-number]) { font-variant-numeric: tabular-nums; text-align: end; }
.system-calculation__assumptions ul { padding-inline-start: var(--spacing-s); list-style: disc; }
.system-calculation__chart > button, .system-calculation__table > button { min-height: var(--control-tap-min); padding-inline: 0; }
.system-calculation__change { justify-self: start; min-height: var(--control-tap-min); }
</style>
