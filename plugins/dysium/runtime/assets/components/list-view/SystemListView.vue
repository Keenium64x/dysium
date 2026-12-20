<script setup>
import { computed } from "vue"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import SystemEmptyState from "../empty-state/SystemEmptyState.vue"
import SystemErrorState from "../error-state/SystemErrorState.vue"

// Built on the shadcn table. frappe-ui is abandoned (it peer-requires tailwind
// 3), and what its ListView did better is kept: a records list is never shown
// without saying which of its situations it is in — nothing yet, nothing
// matching, or a request that failed — because one "No data" line for all
// three sends someone looking for a record that was never there.
const props = defineProps({
  // [{ label, key, width, align }]
  columns: { type: Array, required: true },
  rows: { type: Array, default: () => [] },
  subject: { type: String, required: true },
  rowKey: { type: String, default: "name" },
  selectable: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  failed: { type: String, default: "" },
  // Set when a filter or search is narrowing, so empty means filtered-to-
  // nothing rather than never-populated.
  filtered: { type: Boolean, default: false },
  query: { type: String, default: "" },
  createLabel: { type: String, default: "" },
})

const emit = defineEmits(["select", "open", "create", "retry"])

const emptyReason = computed(() => {
  if (props.query) return "search-found-nothing"
  if (props.filtered) return "filtered-to-nothing"
  return "never-populated"
})
</script>

<template>
  <div class="system-list-view" data-system-component="list-view" data-system-provider="frappe-ui">
    <SystemErrorState v-if="failed" kind="transient" :action="`Loading ${subject}`" :detail="failed" @retry="emit('retry')" />
    <p v-else-if="loading" class="system-list-view__loading" role="status">Loading {{ subject }}</p>
    <SystemEmptyState v-else-if="!rows.length" :reason="emptyReason" :subject="subject" :query="query" :action-label="createLabel" @act="emit('create')" />
    <div v-else class="system-list-view__table">
      <Table>
      <TableHeader>
        <TableRow>
          <TableHead v-for="column in columns" :key="column.key" :style="column.width ? { width: column.width } : undefined" :data-align="column.align">{{ column.label }}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="row in rows" :key="row[rowKey]" class="system-list-view__row" tabindex="0" @click="emit('open', row)" @keydown.enter="emit('open', row)">
          <TableCell v-for="column in columns" :key="column.key" :data-align="column.align">{{ row[column.key] }}</TableCell>
        </TableRow>
      </TableBody>
      </Table>
    </div>
  </div>
</template>

<style scoped>
.system-list-view { display: grid; gap: var(--spacing-xs); min-width: 0; }
.system-list-view__loading { margin: 0; padding: var(--spacing-m); border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-block); color: var(--theme-text-muted); }
.system-list-view__table { min-width: 0; }
.system-list-view__table :deep(th) { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); text-transform: uppercase; letter-spacing: .05em; }
/* A row is a tap target, not just a line of text. */
.system-list-view__table :deep(tr) { border-color: var(--theme-border); }
.system-list-view__table :deep(td) { height: var(--control-tap-min); color: var(--theme-text); }
.system-list-view__row { cursor: pointer; }
.system-list-view__row:hover, .system-list-view__row:focus-visible { background: var(--theme-surface); }
/* A number read against a left-aligned column is a number read wrongly. */
.system-list-view__table :deep([data-align="right"]) { text-align: right; font-variant-numeric: tabular-nums; }
</style>
