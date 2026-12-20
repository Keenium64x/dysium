<script setup>
// Someone else says it. Their words lead, and who they are sits with them.
defineProps({ title: { type: String, default: "" }, quote: { type: String, required: true }, who: { type: String, required: true }, role: { type: String, default: "" }, headingLevel: { type: String, default: "h2" } })
</script>

<template>
  <section data-block="testimonial" data-experience-root class="desyium-block desyium-testimonial">
    <component :is="headingLevel" v-if="title" class="desyium-testimonial__title" data-experience-item>{{ title }}</component>
    <figure data-experience-item><blockquote>{{ quote }}</blockquote><figcaption><strong>{{ who }}</strong><span v-if="role">{{ role }}</span></figcaption></figure>
    <slot name="media" /><slot />
  </section>
</template>
