<script setup>
defineProps({ eyebrow: { type: String, default: "" }, title: { type: String, required: true }, body: { type: String, default: "" }, reversed: { type: Boolean, default: false } })
</script>

<template>
  <section data-block="editorial-feature" class="desyium-block desyium-editorial-feature" :class="{ 'is-reversed': reversed }">
    <div class="desyium-editorial-feature__media"><slot name="media" /></div>
    <div class="desyium-editorial-feature__content">
      <p v-if="eyebrow" class="desyium-block__eyebrow">{{ eyebrow }}</p><h2>{{ title }}</h2>
      <p v-if="body" class="desyium-block__summary">{{ body }}</p><slot />
    </div>
  </section>
</template>
