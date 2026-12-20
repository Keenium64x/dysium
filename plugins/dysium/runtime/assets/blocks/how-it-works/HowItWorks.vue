<script setup>
import { computed } from "vue"
import { SystemButton } from "@/desyium/components.generated.js"

const props = defineProps({
  eyebrow: { type: String, default: "How it works" },
  title: { type: String, required: true },
  summary: { type: String, default: "" },
  steps: { type: Array, required: true },
  actionLabel: { type: String, default: "" },
  /* A page whose lead block carries the page's own promise passes "h1", so the
   * route still has exactly one top-level heading. Defaults to h2 because a
   * block is normally a section beneath a hero. */
  headingLevel: { type: String, default: "h2" },
})

/* Step headings sit one level below whatever the block heading is, so a block
 * leading a page (h1 + h2 steps) and a block nested under a hero (h2 + h3
 * steps) both produce an outline with no skipped level. */
const stepHeadingLevel = computed(() => (props.headingLevel === "h1" ? "h2" : "h3"))

defineEmits(["action"])
</script>

<template>
  <section data-block="how-it-works" data-experience-root class="desyium-block desyium-how-it-works">
    <header data-experience-item class="desyium-how-it-works__heading">
      <p v-if="eyebrow" class="desyium-block__eyebrow">{{ eyebrow }}</p>
      <component :is="headingLevel">{{ title }}</component>
      <p v-if="summary" class="desyium-block__summary">{{ summary }}</p>
    </header>

    <ol class="desyium-how-it-works__steps">
      <li v-for="(step, index) in (steps ?? []).slice(0, 6)" data-desyium-max="6" :key="step.id ?? step.title" data-experience-item class="desyium-how-it-works__step">
        <p class="desyium-block__index" aria-hidden="true">{{ String(index + 1).padStart(2, "0") }}</p>
        <component :is="stepHeadingLevel">{{ step.title }}</component>
        <p v-if="step.description">{{ step.description }}</p>
        <p v-if="step.requirement" class="desyium-how-it-works__requirement">{{ step.requirement }}</p>
        <slot name="step" :step="step" :index="index" />
      </li>
    </ol>

    <div v-if="$slots.media" class="desyium-how-it-works__media">
      <slot name="media" />
    </div>

    <SystemButton
      v-if="actionLabel"
      class="desyium-block__action desyium-block__action--primary desyium-how-it-works__action"
      treatment="primary"
      effect="lift"
      data-experience-item
      @click="$emit('action')"
    >
      {{ actionLabel }}
    </SystemButton>
    <slot />
  </section>
</template>
