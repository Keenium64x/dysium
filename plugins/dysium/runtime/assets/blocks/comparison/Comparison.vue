<script setup>
// Two ways side by side, read across, so the reader sees the difference
// instead of being told there is one.
defineProps({ title: { type: String, required: true }, summary: { type: String, default: "" }, before: { type: Object, required: true }, after: { type: Object, required: true }, headingLevel: { type: String, default: "h2" } })
</script>

<template>
  <section data-block="comparison" data-experience-root class="desyium-block desyium-comparison">
    <header data-experience-item><component :is="headingLevel">{{ title }}</component><p v-if="summary" class="desyium-block__summary">{{ summary }}</p></header>
    <div class="desyium-comparison__pair">
      <div v-for="(half, index) in [before, after]" :key="half.title" data-desyium-max="2" class="desyium-comparison__half" :data-after="index ? '' : undefined" data-experience-item><h3>{{ half.title }}</h3><p>{{ half.text }}</p></div>
    </div>
    <slot name="media" /><slot />
  </section>
</template>
