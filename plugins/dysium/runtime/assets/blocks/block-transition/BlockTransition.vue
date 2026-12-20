<script setup>
import VisualSurface from "@/desyium/VisualSurface.vue"

defineProps({
  role: { type: String, default: "continuation" },
  label: { type: String, default: "" },
  recipe: { type: Object, default: null },
})
</script>

<template>
  <div
    data-block="block-transition"
    :data-transition-role="role"
    class="desyium-block-transition"
    :aria-label="label || undefined"
    :aria-hidden="label ? undefined : 'true'"
  >
    <VisualSurface v-if="recipe" :recipe="recipe" />
    <div v-if="label || $slots.default" class="desyium-block-transition__meaning">
      <slot>{{ label }}</slot>
    </div>
  </div>
</template>
