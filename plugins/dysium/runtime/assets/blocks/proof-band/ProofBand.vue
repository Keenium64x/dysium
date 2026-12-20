<script setup>
defineProps({ eyebrow: { type: String, default: "Evidence" }, title: { type: String, default: "" }, items: { type: Array, default: () => [] } })
</script>

<template>
  <section data-block="proof-band" data-experience-root class="desyium-block desyium-proof-band">
    <header v-if="eyebrow || title" data-experience-item class="desyium-proof-band__header">
      <p v-if="eyebrow" class="desyium-block__eyebrow">{{ eyebrow }}</p>
      <h2 v-if="title">{{ title }}</h2>
    </header>
    <ul class="desyium-proof-band__items" role="list">
      <li v-for="item in (items ?? []).slice(0, 6)" data-desyium-max="6" :key="item.label" data-experience-item class="desyium-proof-band__item"><strong>{{ item.value }}</strong><span>{{ item.label }}</span></li>
    </ul>
    <slot />
  </section>
</template>
