<script setup>
import { SystemLink, SystemQuote, SystemStat } from "@/desyium/components.generated.js"

defineProps({
  eyebrow: { type: String, default: "Case study" },
  title: { type: String, required: true },
  context: { type: String, required: true },
  intervention: { type: String, required: true },
  results: { type: Array, default: () => [] },
  quote: { type: Object, default: null },
  linkLabel: { type: String, default: "" },
  linkHref: { type: String, default: "" },
  reversed: { type: Boolean, default: false },
})
</script>

<template>
  <section data-block="case-study" class="desyium-block desyium-case-study" :class="{ 'is-reversed': reversed }">
    <div class="desyium-case-study__story">
      <p v-if="eyebrow" class="desyium-block__eyebrow">{{ eyebrow }}</p>
      <h2>{{ title }}</h2>
      <dl class="desyium-case-study__narrative">
        <div><dt>Starting condition</dt><dd>{{ context }}</dd></div>
        <div><dt>Intervention</dt><dd>{{ intervention }}</dd></div>
      </dl>
      <SystemLink v-if="linkLabel && linkHref" :href="linkHref">{{ linkLabel }}</SystemLink>
    </div>

    <div class="desyium-case-study__proof">
      <div v-if="results.length" class="desyium-case-study__results" aria-label="Case study results">
        <SystemStat v-for="item in (results ?? []).slice(0, 4)" data-desyium-max="4" :key="item.label" v-bind="item" />
      </div>
      <SystemQuote v-if="quote" v-bind="quote" featured />
      <slot name="proof" />
    </div>

    <div v-if="$slots.media" class="desyium-case-study__media">
      <slot name="media" />
    </div>
    <slot />
  </section>
</template>
