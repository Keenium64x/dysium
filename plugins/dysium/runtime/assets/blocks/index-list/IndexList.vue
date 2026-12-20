<script setup>
// Several things of one kind, each read at a glance and opened by name.
defineProps({ title: { type: String, required: true }, summary: { type: String, default: "" }, items: { type: Array, default: () => [] }, headingLevel: { type: String, default: "h2" } })
</script>

<template>
  <section data-block="index-list" data-experience-root class="desyium-block desyium-index-list">
    <header data-experience-item><component :is="headingLevel">{{ title }}</component><p v-if="summary" class="desyium-block__summary">{{ summary }}</p></header>
    <ul class="desyium-index-list__rows" role="list">
      <li v-for="item in items.slice(0, 12)" :key="item.title" data-desyium-max="12" class="desyium-index-list__row" data-experience-item>
        <a v-if="item.href" :href="item.href"><strong>{{ item.title }}</strong><span>{{ item.text }}</span></a>
        <div v-else><strong>{{ item.title }}</strong><span>{{ item.text }}</span></div>
      </li>
    </ul>
    <slot name="media" /><slot />
  </section>
</template>
