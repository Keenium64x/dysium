<script setup>
import { computed, ref, useId } from "vue"
import { ChevronRight } from "lucide-vue-next"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Native tree semantics, built from a nested list with the ARIA roles the
// pattern requires. From frappe-ui: a branch states how many children it has
// before you open it, so a deep hierarchy can be navigated without exploring
// every node to find out which ones are empty.
const props = defineProps({
  // [{ id, label, children?, detail? }]
  nodes: { type: Array, default: () => [] },
  label: { type: String, required: true },
  modelValue: { type: String, default: "" },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()
const openIds = ref(new Set())

const toggle = (id) => {
  const next = new Set(openIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  openIds.value = next
}
const count = (node) => (node.children?.length ?? 0)
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :disabled="disabled">
    <ul :id="fieldId" class="system-tree" data-system-component="tree" role="tree" :aria-label="label">
      <li v-for="node in nodes" :key="node.id" class="system-tree__node" role="treeitem" :aria-expanded="count(node) ? openIds.has(node.id) : undefined" :aria-selected="modelValue === node.id">
        <div class="system-tree__row">
          <button v-if="count(node)" type="button" class="system-tree__twist" :aria-label="`${openIds.has(node.id) ? 'Collapse' : 'Expand'} ${node.label}`" :disabled="disabled" @click="toggle(node.id)">
            <ChevronRight class="system-tree__chevron" :data-open="openIds.has(node.id) || undefined" aria-hidden="true" />
          </button>
          <span v-else class="system-tree__twist system-tree__twist--leaf" aria-hidden="true" />
          <button type="button" class="system-tree__label" :data-current="modelValue === node.id || undefined" :disabled="disabled" @click="emit('update:modelValue', node.id)">
            {{ node.label }}
            <!-- Stated before opening, so an empty branch is visible as empty. -->
            <span v-if="count(node)" class="system-tree__count">{{ count(node) }}</span>
            <span v-if="node.detail" class="system-tree__detail">{{ node.detail }}</span>
          </button>
        </div>
        <SystemTree
          v-if="count(node) && openIds.has(node.id)"
          class="system-tree__children"
          :nodes="node.children"
          :label="`${node.label} contents`"
          :model-value="modelValue"
          :disabled="disabled"
          @update:model-value="emit('update:modelValue', $event)"
        />
      </li>
    </ul>
  </SystemFormControl>
</template>

<style scoped>
.system-tree { display: grid; gap: var(--spacing-3xs); margin: 0; padding: 0; list-style: none; min-width: 0; }
.system-tree__row { display: grid; gap: var(--spacing-3xs); grid-template-columns: auto minmax(0, 1fr); align-items: center; }
/* Both the twist and the label are full tap targets: a chevron sized to the
   glyph is reachable with a mouse and not with a thumb. */
.system-tree__twist { display: grid; min-width: var(--control-tap-min); min-height: var(--control-tap-min); place-items: center; border: 0; background: transparent; cursor: pointer; }
.system-tree__twist--leaf { cursor: default; }
.system-tree__chevron { width: var(--control-icon-size); height: var(--control-icon-size); color: var(--theme-text-muted); transition: rotate 120ms ease; }
.system-tree__chevron[data-open] { rotate: 90deg; }
.system-tree__label { display: flex; gap: var(--spacing-2xs); align-items: center; min-height: var(--control-tap-min); padding-inline: var(--spacing-2xs); border: 0; border-radius: var(--component-radius-field); color: var(--theme-text); background: transparent; cursor: pointer; text-align: left; }
.system-tree__label:hover { background: var(--theme-surface); }
.system-tree__label[data-current] { color: var(--theme-primary); background: var(--theme-accent-soft); font-weight: var(--font-weight-700); }
.system-tree__count { padding-inline: var(--spacing-3xs); border-radius: var(--radius-full, 999px); color: var(--theme-text-muted); background: var(--theme-surface); font-size: var(--font-size--2); font-variant-numeric: tabular-nums; }
.system-tree__detail { color: var(--theme-text-muted); font-size: var(--font-size--1); }
/* Indentation is one spacing step, so depth reads without a magic number. */
.system-tree__children { padding-left: var(--spacing-s); }
</style>
