<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from "vue"
import BlockConnectionEdge from "./BlockConnectionEdge.vue"
import BlockConnectionField from "./BlockConnectionField.vue"
import VisualSurface from "./VisualSurface.vue"
import { mountBlockConnection } from "./block-connection-runtime.js"
import { mountPageHead } from "./page-head-runtime.js"

// =============================================================================
// region WEBSITE PAGE FROM ITS PLAN
// =============================================================================
//
// A page written by `desyium page make` is data: its blocks in order, the
// ground and primitives each stands on, the connector between neighbours and
// the motion each is told with. What only this project can draw comes in
// through the slot that carries the block's id.

const props = defineProps({
  page: { type: Object, required: true },
  // block id -> the component that renders it
  blocks: { type: Object, required: true },
  // experience id -> its mount function
  motions: { type: Object, default: () => ({}) },
})

const root = ref(null)
const owners = {}
const own = (id) => (element) => { if (element) owners[id] = element; else delete owners[id] }
const plans = reactive({})
const stops = []
const flush = (join) => plans[join.id]?.boundary.kind === "flush"
const edge = (id, side) => props.page.joins.filter((join) => join[side === "outgoing" ? "from" : "to"] === id && plans[join.id] && !flush(join)).map((join) => plans[join.id])

onMounted(() => {
  mountPageHead(props.page.seo)
  for (const join of props.page.joins) if (owners[join.from] && owners[join.to]) {
    const connection = mountBlockConnection(join.contract, { root: document, outgoing: owners[join.from], incoming: owners[join.to], onCompile: (plan) => { plans[join.id] = Object.freeze(plan) } })
    stops.push(() => connection.destroy())
  }
  for (const block of props.page.blocks) {
    const mount = props.motions[block.motion?.experience], target = owners[block.id]?.querySelector("[data-experience-root]")
    if (!mount || !target) continue
    const stop = mount(target, block.motion.options ?? {})
    if (typeof stop === "function") stops.push(stop); else if (stop?.destroy) stops.push(() => stop.destroy())
  }
})
onBeforeUnmount(() => { while (stops.length) stops.pop()() })

// endregion WEBSITE PAGE FROM ITS PLAN
</script>

<template>
  <div ref="root" class="system-site-page" :data-site-page="page.id">
    <template v-if="root"><BlockConnectionField v-for="join in page.joins.filter(flush)" :key="join.id" data-desyium-max="24" class="system-site-page__join" :plan="plans[join.id]" :anchor="root" /></template>
    <component :is="block.as" v-for="block in page.blocks" :id="block.id" :key="block.id" :ref="own(block.id)" data-desyium-max="24" class="system-site-page__block" :data-site-block="block.id" :data-ground="block.ground" :data-energy="block.energy">
      <VisualSurface v-if="block.surface" class="system-site-page__surface" :recipe="block.surface" :strict="false" />
      <BlockConnectionEdge v-for="plan in edge(block.id, 'outgoing')" :key="`out-${plan.id}`" data-desyium-max="2" :plan="plan" edge="outgoing" />
      <BlockConnectionEdge v-for="plan in edge(block.id, 'incoming')" :key="`in-${plan.id}`" data-desyium-max="2" :plan="plan" edge="incoming" />
      <component :is="blocks[block.id]" class="system-site-page__content" v-bind="block.props">
        <template v-if="$slots[block.id]" #media><slot :name="block.id" /></template>
        <p v-if="block.facts?.length" class="system-site-page__facts" data-experience-item><span v-for="fact in block.facts" :key="fact" data-desyium-max="6">{{ fact }}</span></p>
        <p v-if="block.action" class="system-site-page__action" data-experience-item><a :href="block.action.href">{{ block.action.label }}</a></p>
      </component>
    </component>
  </div>
</template>

<style>
/* The two grounds a page can stand on, whichever way round its theme is. */
.system-site-page { --site-dark: oklch(from var(--theme-text) min(l, calc(1 - l)) c h); --site-light: oklch(from var(--theme-canvas) max(l, calc(1 - l)) c h); position: relative; background: var(--theme-canvas); color: var(--theme-text); }
.system-site-page__block { position: relative; color: var(--theme-text); }
.system-site-page__block[data-ground="dark"] { --theme-canvas: var(--site-dark); --theme-text: var(--site-light); --theme-surface: color-mix(in oklch, var(--site-light) 8%, var(--site-dark)); --theme-surface-raised: color-mix(in oklch, var(--site-light) 12%, var(--site-dark)); --theme-border: color-mix(in oklch, var(--site-light) 22%, var(--site-dark)); --theme-text-muted: color-mix(in oklch, var(--site-light) 72%, var(--site-dark)); background: var(--site-dark); }
.system-site-page__block[data-ground="light"] { --theme-canvas: var(--site-light); --theme-text: var(--site-dark); --theme-surface: color-mix(in oklch, var(--site-dark) 4%, var(--site-light)); --theme-surface-raised: var(--site-light); --theme-border: color-mix(in oklch, var(--site-dark) 16%, var(--site-light)); --theme-text-muted: color-mix(in oklch, var(--site-dark) 68%, var(--site-light)); background: var(--site-light); }
.system-site-page__surface { z-index: 1; }
.system-site-page__block > .desyium-block-connection-edge { z-index: 1; }
.system-site-page__join.desyium-block-connection-field { z-index: 1 !important; }
.system-site-page__content { z-index: 2; background: transparent; }
.system-site-page__facts { display: flex; flex-wrap: wrap; gap: var(--spacing-3xs) var(--spacing-m); margin-top: var(--spacing-m) !important; color: var(--theme-text-muted); }
.system-site-page__action { margin-top: var(--spacing-m) !important; }
.system-site-page__action a { display: inline-flex; align-items: center; min-height: var(--control-tap-min); padding-inline: var(--control-padding-x-md); border-radius: var(--component-radius-button); color: var(--theme-canvas); background: var(--theme-text); font-weight: var(--font-weight-600); text-decoration: none; }
.system-site-page__action a:focus-visible { outline: var(--outline-width-2) solid var(--theme-primary); outline-offset: var(--outline-offset-2); }
</style>
