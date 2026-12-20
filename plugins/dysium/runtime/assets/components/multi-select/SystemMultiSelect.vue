<script setup>
import { computed, ref, useId } from "vue"
import { Check, ChevronsUpDown, X } from "lucide-vue-next"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// The user's dropdown case for several values: search, filtering, and clarity
// when the list is long. Built on the same shadcn Command the single-value
// combobox uses, so the filtering is the vendor's and behaves identically.
//
// Three principles kept from frappe-ui, which did these better than shadcn's
// defaults: the count of what is chosen is always stated, every selection is
// visible and removable without reopening the list, and a cap is announced
// rather than silently rejecting the next choice.
const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  label: { type: String, required: true },
  // [{ value, label, group?, disabled? }] — the one option shape the system uses.
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: "Search and choose" },
  searchPlaceholder: { type: String, default: "Search…" },
  emptyText: { type: String, default: "No matches found." },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  max: { type: Number, default: null },
  loading: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue", "search"])
const fieldId = useId()
const open = ref(false)

const chosen = computed(() => props.modelValue.map((value) => props.options.find((option) => option.value === value) ?? { value, label: String(value) }))
const atMax = computed(() => props.max !== null && props.modelValue.length >= props.max)
const summary = computed(() => {
  if (props.loading) return "Searching"
  if (!props.modelValue.length) return "None chosen"
  const base = `${props.modelValue.length} chosen`
  return props.max === null ? base : `${base} of ${props.max}`
})

const toggle = (value) => {
  if (props.modelValue.includes(value)) return emit("update:modelValue", props.modelValue.filter((entry) => entry !== value))
  if (atMax.value) return
  emit("update:modelValue", [...props.modelValue, value])
}
const remove = (value) => emit("update:modelValue", props.modelValue.filter((entry) => entry !== value))
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :disabled="disabled">
    <div class="system-multi-select" data-system-component="multi-select" :data-invalid="invalid ? '' : undefined">
      <Popover v-model:open="open">
        <PopoverTrigger as-child>
          <Button
            :id="fieldId"
            type="button"
            variant="outline"
            role="combobox"
            :aria-expanded="open"
            :aria-invalid="invalid ? 'true' : undefined"
            :disabled="disabled"
            class="system-multi-select__trigger"
          >
            <span>{{ chosen.length ? chosen.map((option) => option.label).join(", ") : placeholder }}</span>
            <ChevronsUpDown aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" :side-offset="6" :collision-padding="12" class="system-multi-select__content">
          <div class="system-multi-select__command">
          <Command>
            <CommandInput :placeholder="searchPlaceholder" class="system-multi-select__search" @update:model-value="emit('search', $event)" />
            <CommandList class="system-multi-select__list">
              <CommandEmpty>{{ loading ? "Searching…" : emptyText }}</CommandEmpty>
              <CommandGroup>
                <CommandItem
                  v-for="option in options"
                  :key="option.value"
                  :value="option.label"
                  :disabled="option.disabled || (atMax && !modelValue.includes(option.value))"
                  class="system-multi-select__option"
                  @select="toggle(option.value)"
                >
                  <Check :data-visible="modelValue.includes(option.value) || undefined" aria-hidden="true" />
                  {{ option.label }}
                </CommandItem>
              </CommandGroup>
            </CommandList>
            <p v-if="atMax" class="system-multi-select__cap">Limit of {{ max }} reached. Remove one to choose another.</p>
          </Command>
          </div>
        </PopoverContent>
      </Popover>
      <p class="system-multi-select__summary" role="status" aria-live="polite">{{ summary }}</p>
      <ul v-if="chosen.length" class="system-multi-select__chosen">
        <li v-for="option in chosen" :key="option.value" class="system-multi-select__chip">
          <span>{{ option.label }}</span>
          <button type="button" :aria-label="`Remove ${option.label}`" :disabled="disabled" @click="remove(option.value)"><X aria-hidden="true" /></button>
        </li>
      </ul>
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-multi-select { display: grid; gap: var(--spacing-2xs); min-width: 0; }
.system-multi-select p { margin: 0; }
.system-multi-select__trigger { width: 100%; min-height: var(--control-height-lg); min-width: 0; justify-content: space-between; background: var(--theme-field); }
.system-multi-select__trigger span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.system-multi-select__trigger svg { width: var(--control-icon-size); height: var(--control-icon-size); flex: 0 0 auto; }
.system-multi-select[data-invalid] .system-multi-select__trigger { border-color: var(--theme-error); }
:global(.system-multi-select__content) { z-index: 120; width: min(var(--reka-popover-trigger-width), calc(100vw - var(--spacing-s))); padding: 0; overflow: hidden; border-color: var(--theme-border); border-radius: var(--component-radius-block); background: var(--theme-popup); box-shadow: var(--shadow-4); }
.system-multi-select__command { width: 100%; background: var(--theme-popup); }
/* The class was on the input with no rule behind it, so the vendor's own 40px
   stood. :global because CommandInput renders the input in its own subtree. */
:global(.system-multi-select__search) { min-height: max(var(--control-height-lg), var(--control-tap-min)); color: var(--theme-text); background: transparent; border: 0; }
.system-multi-select__list { max-height: clamp(calc(var(--control-height-md) * 3), calc(var(--reka-popover-content-available-height) - (var(--control-height-md) * 2)), calc(var(--control-height-md) * 6)); overflow-y: auto; }
/* Each option is a full tap target: the row is what a finger lands on. */
.system-multi-select__command :deep([role="option"]) { min-height: var(--control-tap-min); padding: var(--spacing-xs); cursor: pointer; }
:global(.system-multi-select__option[aria-selected="true"]) { color: var(--theme-primary); background: var(--theme-accent-soft); }
.system-multi-select__command [data-visible] { opacity: 1; }
.system-multi-select__command svg:not([data-visible]) { opacity: 0; }
.system-multi-select__cap { padding: var(--spacing-2xs) var(--spacing-xs); border-top: var(--border-width-1) solid var(--theme-border); color: var(--theme-error); font-size: var(--font-size--1); }
.system-multi-select__summary { color: var(--theme-text-muted); font-size: var(--font-size--2); }
.system-multi-select__chosen { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); margin: 0; padding: 0; list-style: none; }
.system-multi-select__chip { display: flex; gap: var(--spacing-3xs); align-items: center; padding: var(--spacing-3xs) var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); background: var(--theme-accent-soft); font-size: var(--font-size--1); }
.system-multi-select__chip button { display: grid; min-width: var(--control-tap-min); min-height: var(--control-tap-min); place-items: center; border: 0; color: var(--theme-text-muted); background: transparent; cursor: pointer; }
.system-multi-select__chip button svg { width: var(--control-icon-size); height: var(--control-icon-size); }
</style>
