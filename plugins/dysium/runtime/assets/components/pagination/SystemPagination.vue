<script setup lang="ts">
import { ChevronLeft, ChevronRight } from "lucide-vue-next"
import { computed } from "vue"
import { Button } from "@/components/ui/button"

const props = withDefaults(defineProps<{
  page?: number
  pageSize?: number
  totalItems: number
  label?: string
}>(), {
  page: 1,
  pageSize: 20,
  label: "Results",
})

const emit = defineEmits<{ "update:page": [page: number] }>()
const totalPages = computed(() => Math.max(1, Math.ceil(props.totalItems / props.pageSize)))
const currentPage = computed(() => Math.min(Math.max(1, props.page), totalPages.value))
const firstItem = computed(() => props.totalItems ? (currentPage.value - 1) * props.pageSize + 1 : 0)
const lastItem = computed(() => Math.min(props.totalItems, currentPage.value * props.pageSize))
const pages = computed(() => {
  const start = Math.max(1, Math.min(currentPage.value - 2, totalPages.value - 4))
  return Array.from({ length: Math.min(5, totalPages.value) }, (_, index) => start + index)
})

function goTo(page: number) {
  emit("update:page", Math.min(Math.max(1, page), totalPages.value))
}
</script>

<template>
  <nav v-if="totalItems > pageSize" class="system-pagination" data-system-component="pagination" data-system-provider="shadcn-vue" :aria-label="`${label} pages`">
    <p>{{ firstItem }}-{{ lastItem }} of {{ totalItems }}</p>
    <div>
      <Button type="button" variant="outline" size="icon" :disabled="currentPage === 1" aria-label="Previous page" @click="goTo(currentPage - 1)"><ChevronLeft aria-hidden="true" /></Button>
      <Button v-for="pageNumber in pages" :key="pageNumber" type="button" :variant="pageNumber === currentPage ? 'default' : 'outline'" size="icon" :aria-current="pageNumber === currentPage ? 'page' : undefined" :aria-label="`Page ${pageNumber}`" @click="goTo(pageNumber)">{{ pageNumber }}</Button>
      <Button type="button" variant="outline" size="icon" :disabled="currentPage === totalPages" aria-label="Next page" @click="goTo(currentPage + 1)"><ChevronRight aria-hidden="true" /></Button>
    </div>
  </nav>
</template>

<style scoped>
.system-pagination { display: flex; gap: var(--spacing-xs); align-items: center; justify-content: space-between; min-width: 0; padding-top: var(--spacing-2xs); }
.system-pagination p { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--2); }
.system-pagination > div { display: flex; gap: var(--spacing-3xs); }
.system-pagination button { min-width: max(var(--control-height-md), var(--control-tap-min)); min-height: max(var(--control-height-md), var(--control-tap-min)); padding: 0; border-radius: var(--component-radius-button); }
.system-pagination svg { width: var(--control-icon-size); height: var(--control-icon-size); }
@media (max-width: 32rem) { .system-pagination { align-items: flex-start; flex-direction: column; } }
</style>
