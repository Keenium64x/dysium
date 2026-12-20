<script setup lang="ts">
import { Check, ChevronsUpDown, Plus } from "lucide-vue-next"
import { computed, ref, useId } from "vue"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

defineOptions({ inheritAttrs: false })
export interface SystemComboboxOption { value: string; label: string; disabled?: boolean }
const props = withDefaults(defineProps<{ modelValue?: string; options: SystemComboboxOption[]; label: string; placeholder?: string; searchPlaceholder?: string; emptyText?: string; createLabel?: string; invalid?: string; loading?: boolean; disabled?: boolean; size?: "default" | "comfortable"; popupSize?: "trigger" | "wide"; popupHeight?: "default" | "viewport" }>(), {
	modelValue: "", placeholder: "Select an option", searchPlaceholder: "Search...", emptyText: "No matches found.", createLabel: "", invalid: "", loading: false, disabled: false, size: "default", popupSize: "trigger", popupHeight: "default",
})
const emit = defineEmits<{ "update:modelValue": [value: string]; create: []; search: [query: string] }>()
const open = ref(false)
const fieldId = useId()
const selectedLabel = computed(() => props.options.find((option) => option.value === props.modelValue)?.label)
function selectOption(value: string) {
  emit("update:modelValue", value)
  open.value = false
}
function requestCreate() {
  open.value = false
  emit("create")
}
</script>

<template>
	<div v-bind="$attrs" class="system-combobox__field" data-system-component="combobox" data-system-provider="shadcn-vue" :data-size="size" :data-popup-size="popupSize" :data-popup-height="popupHeight" :data-invalid="invalid ? '' : undefined">
    <span :id="`${fieldId}-label`" class="system-combobox__label">{{ label }}</span>
    <Popover v-model:open="open">
      <PopoverTrigger as-child><Button :id="fieldId" type="button" variant="outline" role="combobox" :aria-expanded="open" :aria-labelledby="`${fieldId}-label`" :aria-invalid="invalid ? 'true' : undefined" :aria-describedby="invalid ? `${fieldId}-invalid` : undefined" :disabled="disabled" class="system-combobox__trigger"><span>{{ selectedLabel || placeholder }}</span><ChevronsUpDown aria-hidden="true" /></Button></PopoverTrigger>
			<PopoverAnchor v-if="popupHeight === 'viewport'" class="system-combobox__viewport-anchor" />
			<PopoverContent :align="popupHeight === 'viewport' ? 'center' : 'start'" :side-offset="popupHeight === 'viewport' ? 0 : 6" :collision-padding="12" :class="['system-combobox__content', `system-combobox__content--${popupSize}`, `system-combobox__content--${size}`, `system-combobox__content--height-${popupHeight}`]">
        <div class="system-combobox__command">
        <Command>
          <CommandInput :placeholder="searchPlaceholder" class="system-combobox__search" data-slot="input" @update:model-value="emit('search', String($event ?? ''))" />
          <CommandList class="system-combobox__list">
            <CommandEmpty>{{ loading ? "Searching…" : emptyText }}</CommandEmpty>
            <CommandGroup>
					<CommandItem v-for="option in options" :key="option.value" :value="option.label" :disabled="option.disabled" class="system-combobox__option" @select="selectOption(option.value)"><Check :data-visible="modelValue === option.value || undefined" aria-hidden="true" />{{ option.label }}</CommandItem>
            </CommandGroup>
          </CommandList>
          <button v-if="createLabel" type="button" class="system-combobox__create" @click="requestCreate"><Plus aria-hidden="true" /><span>{{ createLabel }}</span></button>
        </Command>
        </div>
      </PopoverContent>
    </Popover>
    <p v-if="invalid" :id="`${fieldId}-invalid`" class="system-combobox__invalid" role="alert">{{ invalid }}</p>
  </div>
</template>

<style scoped>
.system-combobox__field { display: grid; gap: var(--spacing-3xs); width: 100%; min-width: 0; max-width: 100%; }
.system-combobox__invalid { margin: 0; color: var(--theme-error); font-size: var(--font-size--1); line-height: var(--font-line-height-4); }
.system-combobox__field[data-invalid] .system-combobox__trigger { border-color: var(--theme-error); }
.system-combobox__label { color: var(--theme-text-muted); font-size: var(--font-size--2); font-weight: var(--font-weight-700); }
.system-combobox__trigger { width: 100%; min-height: var(--control-height-lg); min-width: 0; justify-content: space-between; background: var(--theme-field); border-color: var(--theme-border-control); }
.system-combobox__trigger span { display: block; padding-block: var(--spacing-3xs); overflow: hidden; line-height: var(--font-line-height-4); text-overflow: ellipsis; white-space: nowrap; }
.system-combobox__trigger svg, .system-combobox__create svg { width: var(--control-icon-size); height: var(--control-icon-size); flex: 0 0 auto; }
.system-combobox__viewport-anchor { position: fixed; top: var(--spacing-xs); left: 50%; width: 1px; height: 1px; pointer-events: none; }
:global(.system-combobox__content) { z-index: 120; width: min(var(--reka-popover-trigger-width), calc(100vw - var(--spacing-s))); min-width: 0; max-width: calc(100vw - var(--spacing-s)); padding: 0; overflow: hidden; border-color: var(--theme-border); border-radius: var(--component-radius-block); color: var(--theme-text); background: var(--theme-popup); box-shadow: var(--shadow-4); }
.system-combobox__command { width: 100%; background: var(--theme-popup); }
:global(.system-combobox__search) { min-height: max(var(--control-height-md), var(--control-tap-min)); padding: 0; border: 0; border-radius: 0; color: var(--theme-text); background: transparent; box-shadow: none; outline: 0; outline-offset: 0; }
:global(.system-combobox__search:focus), :global(.system-combobox__search:focus-visible) { border: 0; border-radius: var(--radius-0); box-shadow: none; outline: 0; outline-offset: 0; }
.system-combobox__list { max-height: clamp(calc(var(--control-height-md) * 3), calc(var(--reka-popover-content-available-height) - (var(--control-height-md) * 2)), calc(var(--control-height-md) * 6)); overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--theme-border) transparent; }
.system-combobox__command :deep([role="group"]) { padding-block: var(--spacing-3xs); }
.system-combobox__command :deep([role="option"]) { min-height: var(--control-height-lg); padding: var(--spacing-xs); border-bottom: var(--border-width-1) solid color-mix(in srgb, var(--theme-border) 55%, transparent); border-radius: 0; cursor: pointer; transition: color 120ms ease, background-color 120ms ease; }
.system-combobox__command :deep([role="option"]:last-child) { border-bottom-color: transparent; }
:global(.system-combobox__option:hover),
:global(.system-combobox__option[data-highlighted]) { color: var(--theme-text); background: var(--theme-surface); }
:global(.system-combobox__option[aria-selected="true"]) { color: var(--theme-primary); background: var(--theme-accent-soft); }
.system-combobox__field[data-size="comfortable"] .system-combobox__trigger { min-height: calc(var(--control-height-lg) * 1.2); padding-inline: var(--spacing-s); font-size: var(--font-size-0); }
:global(.system-combobox__content--comfortable [role="option"]) { min-height: calc(var(--control-height-lg) * 1.2); padding: var(--spacing-xs) var(--spacing-s); font-size: var(--font-size-0); }
:global(.system-combobox__content--wide) { width: min(max(var(--reka-popover-trigger-width), calc(var(--control-height-lg) * 10)), calc(100vw - var(--spacing-s))); }
:global(.system-combobox__content--height-viewport) { width: min(66rem, calc(100vw - var(--spacing-s))); height: calc(var(--reka-popover-content-available-height) - var(--spacing-2xs)); min-height: min(calc(var(--control-height-md) * 7), calc(100vh - var(--spacing-m))); }
:global(.system-combobox__content--height-viewport .system-combobox__command) { display: grid; height: 100%; grid-template-rows: auto minmax(0, 1fr) auto; }
:global(.system-combobox__content--height-viewport .system-combobox__list) { max-height: none; min-height: 0; }
.system-combobox__create { display: flex; width: 100%; min-height: max(var(--control-height-md), var(--control-tap-min)); gap: var(--spacing-2xs); align-items: center; padding: var(--spacing-2xs) var(--spacing-xs); border: 0; border-top: var(--border-width-1) solid var(--theme-border); border-radius: 0; color: var(--theme-primary); background: var(--theme-popup); font-weight: var(--font-weight-700); text-align: left; }
.system-combobox__create:hover, .system-combobox__create:focus-visible { outline: none; background: var(--theme-surface); }
.system-combobox__command [data-visible] { opacity: 1; }
.system-combobox__command svg:not([data-visible]) { opacity: 0; }
</style>
