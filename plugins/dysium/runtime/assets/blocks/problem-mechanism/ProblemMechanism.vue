<script setup>
import { computed } from "vue"
import { SystemLink, SystemStat } from "@/desyium/components.generated.js"

const props = defineProps({
  eyebrow: { type: String, default: "The problem" },
  title: { type: String, required: true },
  summary: { type: String, default: "" },
  mechanismTitle: { type: String, required: true },
  mechanism: { type: String, required: true },
  consequenceTitle: { type: String, default: "Why it matters" },
  consequence: { type: String, required: true },
  evidence: { type: Array, default: () => [] },
  bridgeLabel: { type: String, default: "" },
  bridgeHref: { type: String, default: "" },
  /* A page whose lead block carries the page's own promise passes "h1", so the
   * route still has exactly one top-level heading. Defaults to h2 because a
   * block is normally a section beneath a hero. */
  headingLevel: { type: String, default: "h2" },
})

/* Step headings sit one level below whatever the block heading is, so a block
 * leading a page (h1 + h2 steps) and a block nested under a hero (h2 + h3
 * steps) both produce an outline with no skipped level. */
const stepHeadingLevel = computed(() => (props.headingLevel === "h1" ? "h2" : "h3"))
</script>

<template>
  <section data-block="problem-mechanism" class="desyium-block desyium-problem-mechanism">
    <header class="desyium-problem-mechanism__heading">
      <p v-if="eyebrow" class="desyium-block__eyebrow">{{ eyebrow }}</p>
      <component :is="headingLevel">{{ title }}</component>
      <p v-if="summary" class="desyium-block__summary">{{ summary }}</p>
    </header>

    <div class="desyium-problem-mechanism__sequence">
      <article class="desyium-problem-mechanism__step">
        <p class="desyium-block__index" aria-hidden="true">01</p>
        <component :is="stepHeadingLevel">{{ mechanismTitle }}</component>
        <p>{{ mechanism }}</p>
      </article>
      <article class="desyium-problem-mechanism__step">
        <p class="desyium-block__index" aria-hidden="true">02</p>
        <component :is="stepHeadingLevel">{{ consequenceTitle }}</component>
        <p>{{ consequence }}</p>
      </article>
    </div>

    <div v-if="evidence.length" class="desyium-problem-mechanism__evidence" aria-label="Supporting evidence">
      <SystemStat v-for="item in (evidence ?? []).slice(0, 4)" data-desyium-max="4" :key="item.label" v-bind="item" />
    </div>

    <div v-if="$slots.media" class="desyium-problem-mechanism__media">
      <slot name="media" />
    </div>

    <SystemLink v-if="bridgeLabel && bridgeHref" class="desyium-problem-mechanism__bridge" :href="bridgeHref">
      {{ bridgeLabel }}
    </SystemLink>
    <slot />
  </section>
</template>
