<script setup>
// What is seen carries the block: the drawing takes the field, the words stand
// clear of it on their own side, and on a phone they come first.
defineProps({ title: { type: String, required: true }, summary: { type: String, default: "" }, chapters: { type: Array, default: () => [] }, side: { type: String, default: "start", validator: (value) => ["start", "end"].includes(value) }, headingLevel: { type: String, default: "h2" } })
</script>

<template>
  <section data-block="stage" data-experience-root class="desyium-block desyium-stage" :data-side="side" :data-chapters="chapters.length > 1 ? '' : undefined">
    <div class="desyium-stage__scene" data-experience-stage><slot name="media" /></div>
    <div class="desyium-stage__words">
      <div data-experience-item><component :is="headingLevel" class="desyium-stage__title" data-experience-heading>{{ title }}</component><p v-if="summary" class="desyium-block__summary">{{ summary }}</p></div>
      <div v-for="chapter in chapters.slice(0, 6)" :key="chapter.title" data-desyium-max="6" class="desyium-stage__chapter" data-experience-chapter data-experience-item>
        <component :is="headingLevel === 'h1' ? 'h2' : 'h3'">{{ chapter.title }}</component><p>{{ chapter.text }}</p>
      </div>
      <slot />
    </div>
  </section>
</template>
