<script setup>
import { SystemButton, SystemLink } from "@/desyium/components.generated.js"

defineProps({ title: { type: String, required: true }, summary: { type: String, default: "" }, actionLabel: { type: String, required: true }, actionHref: { type: String, default: "" } })
defineEmits(["action"])
</script>

<template>
  <section data-block="action-band" data-experience-root class="desyium-block desyium-action-band">
    <div data-experience-item><h2>{{ title }}</h2><p v-if="summary" class="desyium-block__summary">{{ summary }}</p></div>
    <SystemButton v-if="actionHref" as-child data-experience-item treatment="primary" effect="lift" class="desyium-block__action desyium-block__action--primary"><SystemLink :href="actionHref">{{ actionLabel }}</SystemLink></SystemButton>
    <SystemButton v-else data-experience-item treatment="primary" effect="lift" class="desyium-block__action desyium-block__action--primary" @click="$emit('action')">{{ actionLabel }}</SystemButton>
  </section>
</template>
