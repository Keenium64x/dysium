<script setup>
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue"
import { Background, Controls, Handle, Position, setupVueFlow, VueFlow } from "@xyflow/vue"
import "@xyflow/vue/style.css"
import { ArrowRight, ArrowUpRight, CircleDot, Flag, GitCommitVertical, Link2, Plus, Target, Waypoints } from "lucide-vue-next"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { TRACE_SIZES, canOpen, layoutTrace, traceInWords, traceProblems, traceWords } from "./trace-layout.js"

// Where something came from and what it touches, as a web that is read from
// left to right, with the same things in words under it. Give it a trace, or a
// function that fetches one. Choosing a box opens what it stands for.
const props = defineProps({
  // See trace-layout.js for the shape.
  trace: { type: Object, default: null },
  load: { type: Function, default: null },
  // A sheet over the page, or drawn in place.
  as: { type: String, default: "sheet", validator: (value) => ["sheet", "inline"].includes(value) },
  open: { type: Boolean, default: true },
  eyebrow: { type: String, default: "Where it came from" },
  // { kind: Component }: the project's own icon for a kind of record.
  icons: { type: Object, default: () => ({}) },
})
const emit = defineEmits(["update:open", "go", "act"])

const found = ref(null), failure = ref(""), busy = ref(false), unfolded = ref(new Set()), box = ref(null), narrow = ref(false)
const shown = computed(() => props.trace ?? found.value)
const problems = computed(() => shown.value ? traceProblems(shown.value) : [])
let turn = 0
const fetchTrace = async () => {
  if (props.trace || !props.load) return
  const mine = ++turn; busy.value = true; failure.value = ""; found.value = null
  try { const next = await props.load(); if (mine === turn) found.value = next } catch (error) { if (mine === turn) failure.value = error?.message || "Its trail did not load." } finally { if (mine === turn) busy.value = false }
}
watch(() => [props.open, props.load], ([open]) => { if (open) { unfolded.value = new Set(); fetchTrace() } }, { immediate: true })
defineExpose({ reload: fetchTrace })

const ICONS = { before: GitCommitVertical, origin: Flag, subject: Target, step: GitCommitVertical, now: CircleDot, next: ArrowRight, linked: Link2 }
const iconOf = (node) => node.unfold ? Plus : props.icons[node.kind] ?? ICONS[node.group] ?? Waypoints
const SIDES = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom }

const { fitView, getViewport } = setupVueFlow()
const laid = computed(() => {
  if (!shown.value || problems.value.length) return { nodes: [], edges: [] }
  const { nodes, edges } = layoutTrace(shown.value, { narrow: narrow.value, unfolded: unfolded.value })
  return {
    nodes: nodes.map((node) => ({ id: node.id, type: "trace", position: { x: node.x, y: node.y }, data: node, draggable: false, connectable: false, selectable: canOpen(node), focusable: canOpen(node), ariaLabel: [node.label, node.title, traceWords(node)].filter(Boolean).join(", ") })),
    edges: edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, sourceHandle: `s-${edge.out}`, targetHandle: `t-${edge.into}`, type: "default", label: edge.label || undefined, class: edge.dashed ? "system-trace-edge--next" : edge.linked ? "system-trace-edge--linked" : "", labelBgPadding: [6, 3], labelBgBorderRadius: 3, markerEnd: edge.linked ? undefined : "arrowclosed", focusable: false })),
  }
})

// Everything in view, unless that makes the words too small to read: then it
// starts on the thing and what it came from, and the rest is moved to.
let waiting
const fit = () => {
  clearTimeout(waiting)
  waiting = setTimeout(async () => {
    await fitView({ padding: "10%", maxZoom: 1 })
    if (getViewport().zoom >= 0.55) return
    const start = laid.value.nodes.filter((node) => ["origin", "subject"].includes(node.data.group)).map(({ id }) => ({ id }))
    if (start.length) await fitView({ nodes: start, padding: "16%", minZoom: 0.62, maxZoom: 0.9 })
  }, 40)
}
// The graph keeps what it measures on these, so they are its own copies.
const nodes = shallowRef([]), edges = shallowRef([])
watch(laid, (next) => { nodes.value = next.nodes; edges.value = next.edges; nextTick(fit) }, { immediate: true })
let sizer
watch(box, (element) => {
  sizer?.disconnect()
  if (!element) return
  sizer = new ResizeObserver(([entry]) => { narrow.value = entry.contentRect.width < 640 })
  sizer.observe(element)
})
onBeforeUnmount(() => { sizer?.disconnect(); clearTimeout(waiting) })

const choose = (node) => {
  if (node.unfold) { unfolded.value = new Set([...unfolded.value, node.unfold]); return }
  if (node.action) { emit("act", node.action, node); return }
  if (node.href) { window.open(node.href, "_blank", "noopener"); return }
  if (node.to) { emit("go", node.to, node); if (props.as === "sheet") emit("update:open", false) }
}
const words = computed(() => shown.value && !problems.value.length ? traceInWords(shown.value) : { trail: [], next: [], joined: [] })
const heading = computed(() => shown.value?.title ?? (busy.value ? "Following it back" : "Trace"))
const sheet = computed(() => props.as === "sheet")
</script>

<template>
  <component :is="sheet ? Dialog : 'section'" :open="sheet ? open : undefined" @update:open="(next) => sheet && emit('update:open', next)">
    <component :is="sheet ? DialogContent : 'div'" :class="['system-trace', `system-trace--${as}`]" data-system-component="trace">
      <header class="system-trace__head">
        <p class="system-trace__eyebrow">{{ eyebrow }}</p>
        <component :is="sheet ? DialogTitle : 'h2'" class="system-trace__title">{{ heading }}</component>
        <component :is="sheet ? DialogDescription : 'p'" class="system-trace__summary">{{ shown?.summary ?? (busy ? "Reading what it is joined to." : "") }}</component>
      </header>
      <div class="system-trace__body">
        <div v-if="failure || problems.length" class="system-trace__failure" role="alert">
          <p>{{ failure || `This cannot be drawn: ${problems[0]}` }}</p>
          <Button v-if="load" type="button" variant="outline" @click="fetchTrace">Try again</Button>
        </div>
        <div v-else-if="!shown" class="system-trace__waiting" aria-busy="true" />
        <template v-else>
          <div v-if="words.next.length" class="system-trace__next">
            <Button v-for="(node, index) in words.next" :key="node.id" data-desyium-max="8" type="button" :variant="index ? 'outline' : 'default'" @click="choose(node)">{{ node.title }}<component :is="node.href ? ArrowUpRight : ArrowRight" aria-hidden="true" /></Button>
          </div>
          <div ref="box" class="system-trace__graph">
            <VueFlow v-model:nodes="nodes" v-model:edges="edges" :nodes-draggable="false" :nodes-connectable="false" :edges-reconnectable="false" :zoom-on-double-click="false" :zoom-on-scroll="false" :prevent-scrolling="false" :min-zoom="0.25" :max-zoom="1.6" @node-click="({ node }) => choose(node.data)" @nodes-initialized="fit">
              <template #node-trace="{ data }">
                <div class="system-trace-node" :style="{ width: `${TRACE_SIZES.width}px` }" :data-group="data.group" :data-tone="data.tone || undefined" :data-opens="canOpen(data) || undefined" @keydown.enter="choose(data)">
                  <template v-for="(place, name) in SIDES" :key="name" data-desyium-max="4"><Handle :id="`t-${name}`" type="target" :position="place" /><Handle :id="`s-${name}`" type="source" :position="place" /></template>
                  <p><component :is="iconOf(data)" aria-hidden="true" />{{ data.label }}</p>
                  <strong>{{ data.title }}</strong>
                  <small v-if="traceWords(data)">{{ traceWords(data) }}</small>
                </div>
              </template>
              <Background :gap="22" :size="1" color="var(--theme-border)" />
              <Controls :show-interactive="false" position="bottom-right" />
            </VueFlow>
          </div>
          <div class="system-trace__words">
            <section>
              <h3>What happened</h3>
              <ol>
                <li v-for="node in words.trail" :key="node.id" data-desyium-max="60" :data-tone="node.tone || undefined">
                  <component :is="iconOf(node)" aria-hidden="true" />
                  <component :is="canOpen(node) ? Button : 'div'" :type="canOpen(node) ? 'button' : undefined" :variant="canOpen(node) ? 'link' : undefined" class="system-trace__line" @click="canOpen(node) && choose(node)"><strong>{{ node.title }}</strong><small>{{ [node.label, traceWords(node)].filter(Boolean).join(" · ") }}</small></component>
                </li>
              </ol>
            </section>
            <section v-if="words.joined.length">
              <h3>Who and what it touches</h3>
              <ul>
                <li v-for="node in words.joined" :key="node.id" data-desyium-max="60">
                  <component :is="iconOf(node)" aria-hidden="true" />
                  <component :is="canOpen(node) ? Button : 'div'" :type="canOpen(node) ? 'button' : undefined" :variant="canOpen(node) ? 'link' : undefined" class="system-trace__line" @click="canOpen(node) && choose(node)"><strong>{{ node.title }}</strong><small>{{ [node.label, traceWords(node)].filter(Boolean).join(" · ") }}</small></component>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </div>
    </component>
  </component>
</template>

<style>
/* Unscoped: the sheet is drawn outside this component's own root. */
.system-trace { display: grid; grid-template-rows: auto minmax(0, 1fr); gap: 0; padding: 0; color: var(--theme-text); background: var(--theme-surface-raised); }
.system-trace.system-trace--sheet { position: fixed; inset: 0 0 0 auto; width: min(76rem, 100vw); max-width: none; height: 100dvh; max-height: none; transform: none; translate: none; border-radius: 0; animation: none; }
.system-trace.system-trace--inline { border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); }
.system-trace__head { display: grid; gap: var(--spacing-3xs); padding: var(--spacing-s) var(--spacing-l) var(--spacing-xs) var(--spacing-s); border-bottom: var(--border-width-1) solid var(--theme-border); }
.system-trace__eyebrow { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-trace__title { margin: 0; font-size: var(--font-size-2); font-weight: var(--font-weight-700); line-height: 1.2; overflow-wrap: anywhere; }
.system-trace__summary { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-trace__body { display: grid; align-content: start; gap: var(--spacing-s); min-width: 0; padding: var(--spacing-s); overflow-y: auto; container-type: inline-size; }
.system-trace__failure { display: grid; gap: var(--spacing-2xs); justify-items: start; padding: var(--spacing-s); border: var(--border-width-1) solid var(--theme-error); border-radius: var(--component-radius-card); }
.system-trace__failure p { margin: 0; }
.system-trace__waiting, .system-trace__graph { height: 58vh; min-height: calc(var(--control-height-lg) * 7.5); max-height: 36rem; overflow: hidden; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); background: var(--theme-surface); }
.system-trace__next { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); }
.system-trace__next button { min-height: var(--control-tap-min); gap: var(--spacing-3xs); }
.system-trace__words { display: grid; gap: var(--spacing-s) var(--spacing-l); }
@container (min-width: 44rem) { .system-trace__words { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.system-trace__words h3 { margin: 0 0 var(--spacing-2xs); font-size: var(--font-size-0); font-weight: var(--font-weight-700); }
.system-trace__words ol, .system-trace__words ul { display: grid; gap: var(--spacing-2xs); margin: 0; padding: 0; list-style: none; }
.system-trace__words li { display: grid; grid-template-columns: var(--control-icon-size) minmax(0, 1fr); gap: var(--spacing-2xs); }
.system-trace__words li > svg { width: var(--control-icon-size); height: var(--control-icon-size); color: var(--theme-text-muted); }
.system-trace__words li[data-tone="bad"] > svg { color: var(--theme-error); }
.system-trace__words small { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: 400; }
.system-trace .system-trace__line { display: grid; justify-content: start; justify-items: start; height: auto; min-height: 0; padding: 0; color: inherit; text-align: start; white-space: normal; }
.system-trace .system-trace__line strong { overflow-wrap: anywhere; }

.system-trace-node { position: relative; display: grid; gap: var(--border-width-3); padding: var(--spacing-2xs) var(--spacing-xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); color: var(--theme-text); background: var(--theme-surface-raised); text-align: start; }
.system-trace-node::before { position: absolute; inset: 0 auto 0 0; width: var(--border-width-4); border-radius: var(--component-radius-card) 0 0 var(--component-radius-card); background: var(--theme-text-muted); content: ""; }
.system-trace-node[data-tone="bad"]::before { background: var(--theme-error); }
.system-trace-node[data-tone="warn"]::before { background: var(--theme-warning); }
.system-trace-node[data-tone="good"]::before { background: var(--theme-success); }
.system-trace-node[data-tone="quiet"]::before { background: var(--theme-border); }
.system-trace-node p { display: flex; gap: var(--spacing-3xs); align-items: center; margin: 0; color: var(--theme-text-muted); font-size: calc(var(--font-size--2) * .88); font-weight: var(--font-weight-700); }
.system-trace-node p svg { width: calc(var(--control-icon-size) * .8); height: calc(var(--control-icon-size) * .8); flex: none; }
.system-trace-node strong { display: -webkit-box; overflow: hidden; font-size: calc(var(--font-size--2) * 1.08); line-height: 1.3; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.system-trace-node small { overflow: hidden; color: var(--theme-text-muted); font-size: calc(var(--font-size--2) * .88); text-overflow: ellipsis; white-space: nowrap; }
.system-trace-node[data-group="subject"] { border-color: var(--theme-primary); background: color-mix(in oklch, var(--theme-primary) 8%, var(--theme-surface-raised)); }
.system-trace-node[data-group="subject"][data-tone="bad"] { border-color: var(--theme-error); background: color-mix(in oklch, var(--theme-error) 7%, var(--theme-surface-raised)); }
.system-trace-node[data-group="next"] { border-style: dashed; border-color: var(--theme-primary); background: var(--theme-canvas); }
.system-trace-node[data-opens] { cursor: pointer; }
.system-trace-node[data-opens]:hover { border-color: var(--theme-primary); }
.system-trace .vue-flow__node:focus-visible { outline: none; }
.system-trace .vue-flow__node:focus-visible .system-trace-node { outline: var(--outline-width-2) solid var(--theme-primary); outline-offset: var(--outline-offset-1); }
.system-trace .vue-flow__edge-path { stroke: var(--theme-text-muted); stroke-width: 1.5; }
.system-trace .system-trace-edge--linked .vue-flow__edge-path { stroke: var(--theme-border); stroke-width: 1.25; }
.system-trace .system-trace-edge--next .vue-flow__edge-path { stroke: var(--theme-primary); stroke-dasharray: 5 5; }
.system-trace .vue-flow__edge-text { fill: var(--theme-text-muted); font-size: calc(var(--font-size--2) * .88); }
.system-trace .vue-flow__edge-textbg { fill: var(--theme-surface); }
.system-trace .vue-flow__handle { width: var(--spacing-3xs); min-width: 0; height: var(--spacing-3xs); min-height: 0; border: 0; background: transparent; pointer-events: none; }
.system-trace .vue-flow__arrowhead polyline { stroke: var(--theme-text-muted); fill: var(--theme-text-muted); }
.system-trace .vue-flow__controls { overflow: hidden; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); box-shadow: none; }
.system-trace .vue-flow__controls-button { width: var(--control-height-sm); height: var(--control-height-sm); border-bottom: var(--border-width-1) solid var(--theme-border); color: var(--theme-text); background: var(--theme-surface-raised); fill: currentColor; }
</style>
