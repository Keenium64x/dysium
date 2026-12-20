<script setup>
// One thought, set large, with nothing beside it. What follows is support.
defineProps({ title: { type: String, required: true }, summary: { type: String, default: "" }, points: { type: Array, default: () => [] }, headingLevel: { type: String, default: "h2" } })
</script>

<template>
  <section data-block="statement" data-experience-root class="desyium-block desyium-statement">
    <component :is="headingLevel" class="desyium-statement__title" data-experience-item data-experience-heading>{{ title }}</component>
    <p v-if="summary" class="desyium-block__summary desyium-statement__summary" data-experience-item>{{ summary }}</p>
    <ul v-if="points.length" class="desyium-statement__points" role="list">
      <li v-for="point in points.slice(0, 6)" :key="point.title" data-desyium-max="6" data-experience-item>{{ point.text }}</li>
    </ul>
    <slot />
  </section>
</template>
