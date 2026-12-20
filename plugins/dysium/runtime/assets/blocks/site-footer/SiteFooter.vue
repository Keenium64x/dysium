<script setup>
import { SystemLink, SystemLogo } from "@/desyium/components.generated.js"

defineProps({
  brandName: { type: String, required: true },
  brandHref: { type: String, default: "/" },
  logoSrc: { type: String, default: "" },
  summary: { type: String, default: "" },
  groups: { type: Array, default: () => [] },
  legalLinks: { type: Array, default: () => [] },
  copyright: { type: String, default: "" },
})
</script>

<template>
  <footer data-block="site-footer" class="desyium-block desyium-site-footer">
    <div class="desyium-site-footer__identity">
      <SystemLogo :name="brandName" :href="brandHref" :src="logoSrc" />
      <p v-if="summary" class="desyium-block__summary">{{ summary }}</p>
      <slot name="identity" />
    </div>

    <nav class="desyium-site-footer__navigation" aria-label="Footer navigation">
      <section v-for="group in (groups ?? []).slice(0, 5)" data-desyium-max="5" :key="group.label" class="desyium-site-footer__group">
        <h2>{{ group.label }}</h2>
        <ul role="list">
          <li v-for="link in (group.links ?? []).slice(0, 8)" data-desyium-max="8" :key="link.href">
            <SystemLink :href="link.href" :external="link.external ?? false">{{ link.label }}</SystemLink>
          </li>
        </ul>
      </section>
    </nav>

    <div v-if="$slots.action" class="desyium-site-footer__action">
      <slot name="action" />
    </div>

    <div class="desyium-site-footer__base">
      <p v-if="copyright">{{ copyright }}</p>
      <ul v-if="legalLinks.length" role="list">
        <li v-for="link in (legalLinks ?? []).slice(0, 6)" data-desyium-max="6" :key="link.href">
          <SystemLink :href="link.href">{{ link.label }}</SystemLink>
        </li>
      </ul>
    </div>
  </footer>
</template>
