<script setup>
import { computed, ref, watch } from "vue"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

// A dialog with Yes and No does not name what is lost, so the second act is
// reflexive rather than deliberate. This names the consequence, and for the
// heaviest cases makes the confirmation require typing the subject's own name
// — the one gesture that cannot be made by muscle memory.
const props = defineProps({
  open: { type: Boolean, default: false },
  action: { type: String, required: true },
  subject: { type: String, required: true },
  // What will be lost, each item named rather than summarised as "all data".
  consequences: { type: Array, default: () => [] },
  // When true, the confirmation requires typing `subject` exactly.
  requireTypedName: { type: Boolean, default: false },
  inFlight: { type: Boolean, default: false },
  failed: { type: String, default: "" },
})

const emit = defineEmits(["update:open", "confirm"])
const typed = ref("")
watch(() => props.open, (open) => { if (!open) typed.value = "" })

const canConfirm = computed(() => !props.inFlight && (!props.requireTypedName || typed.value.trim() === props.subject))
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="system-confirm-destructive" data-system-component="confirm-destructive">
      <DialogHeader>
        <DialogTitle>{{ action }} {{ subject }}?</DialogTitle>
        <DialogDescription>This cannot be undone.</DialogDescription>
      </DialogHeader>
      <ul v-if="consequences.length" class="system-confirm-destructive__consequences">
        <li v-for="item in consequences" :key="item">{{ item }}</li>
      </ul>
      <label v-if="requireTypedName" class="system-confirm-destructive__typed">
        <span>Type <strong>{{ subject }}</strong> to confirm</span>
        <input v-model="typed" class="system-confirm-destructive__input" type="text" autocomplete="off" :disabled="inFlight">
      </label>
      <p v-if="failed" class="system-confirm-destructive__failed" role="alert">{{ failed }}</p>
      <DialogFooter class="system-confirm-destructive__footer">
        <button type="button" class="system-confirm-destructive__cancel" :disabled="inFlight" @click="emit('update:open', false)">Cancel</button>
        <button type="button" class="system-confirm-destructive__confirm" :disabled="!canConfirm" @click="emit('confirm')">{{ inFlight ? `${action}…` : action }}</button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.system-confirm-destructive__consequences { display: grid; gap: var(--spacing-3xs); margin: 0; padding-left: var(--spacing-s); color: var(--theme-text); line-height: var(--font-line-height-4); }
.system-confirm-destructive__typed { display: grid; gap: var(--spacing-3xs); font-size: var(--font-size--1); }
.system-confirm-destructive__input { min-height: var(--control-height-lg); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); color: var(--theme-text); background: var(--theme-field); }
.system-confirm-destructive__failed { margin: 0; color: var(--theme-error); font-size: var(--font-size--1); }
.system-confirm-destructive__footer { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); justify-content: flex-end; }
.system-confirm-destructive__cancel, .system-confirm-destructive__confirm { min-height: var(--control-height-lg); padding-inline: var(--spacing-s); border-radius: var(--component-radius-field); cursor: pointer; font-weight: var(--font-weight-600); }
.system-confirm-destructive__cancel { border: var(--border-width-1) solid var(--theme-border); color: var(--theme-text); background: var(--theme-field); }
.system-confirm-destructive__confirm { border: var(--border-width-1) solid var(--theme-error); color: var(--theme-error-foreground, var(--theme-canvas)); background: var(--theme-error); }
.system-confirm-destructive__confirm:disabled { opacity: .5; cursor: not-allowed; }
</style>
