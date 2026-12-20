<script setup>
import { SystemButton } from "@/desyium/components.generated.js"
import VisualSurface from "@/desyium/VisualSurface.vue"

defineProps({ eyebrow: { type: String, default: "" }, title: { type: String, required: true }, summary: { type: String, default: "" }, primaryLabel: { type: String, default: "" }, secondaryLabel: { type: String, default: "" }, surfaceRecipe: { type: Object, default: null } })
defineEmits(["primary", "secondary"])
</script>

<template>
  <section data-block="hero-split" data-experience-root class="desyium-block desyium-hero-split">
    <VisualSurface v-if="surfaceRecipe" class="desyium-block__surface" :recipe="surfaceRecipe" />
    <div class="desyium-hero-split__content">
      <p v-if="eyebrow" data-experience-item class="desyium-block__eyebrow">{{ eyebrow }}</p>
      <h1 data-experience-item class="desyium-hero-split__title">{{ title }}</h1>
      <p v-if="summary" data-experience-item class="desyium-block__summary">{{ summary }}</p>
      <div v-if="primaryLabel || secondaryLabel" data-experience-item class="desyium-block__actions">
        <SystemButton v-if="primaryLabel" treatment="primary" effect="lift" class="desyium-block__action desyium-block__action--primary" @click="$emit('primary')">{{ primaryLabel }}</SystemButton>
        <SystemButton v-if="secondaryLabel" treatment="secondary" effect="icon-shift" class="desyium-block__action" @click="$emit('secondary')">{{ secondaryLabel }}</SystemButton>
      </div>
    </div>
    <div v-if="$slots.media" data-experience-item class="desyium-hero-split__media"><slot name="media" /></div>
    <slot />
  </section>
</template>
