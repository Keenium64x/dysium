<script setup>
import { computed, ref, useId } from "vue"
import { Upload, X } from "lucide-vue-next"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Native file input with a drop zone over it. From frappe-ui: the accepted
// types and the size cap are stated before a file is chosen rather than after
// it is rejected, and progress is per file rather than one bar for the batch —
// a failed third upload in a batch of five is invisible under a single bar.
const props = defineProps({
  // [{ id, name, size, progress, failed }]
  modelValue: { type: Array, default: () => [] },
  label: { type: String, required: true },
  accept: { type: String, default: "" },
  maxBytes: { type: Number, default: null },
  multiple: { type: Boolean, default: false },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue", "add", "remove"])
const fieldId = useId()
const dragging = ref(false)

const readable = (bytes) => {
  if (!bytes) return ""
  const units = ["B", "kB", "MB", "GB"]
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1000)))
  return `${(bytes / 1000 ** index).toFixed(index ? 1 : 0)} ${units[index]}`
}

// Stated up front. A cap discovered by having an upload rejected is a cap
// nobody was told about.
const limits = computed(() => {
  const parts = []
  if (props.accept) parts.push(props.accept.split(",").map((type) => type.trim()).join(", "))
  if (props.maxBytes) parts.push(`up to ${readable(props.maxBytes)} each`)
  return parts.join(" · ")
})

const accept = (fileList) => {
  const files = [...fileList]
  const tooBig = props.maxBytes ? files.filter((file) => file.size > props.maxBytes) : []
  emit("add", { accepted: files.filter((file) => !tooBig.includes(file)), rejected: tooBig.map((file) => ({ name: file.name, because: `larger than ${readable(props.maxBytes)}` })) })
}
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :disabled="disabled">
    <div class="system-file-uploader" data-system-component="file-uploader" :data-dragging="dragging || undefined">
      <label class="system-file-uploader__zone" :for="fieldId" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="dragging = false; accept($event.dataTransfer.files)">
        <Upload class="system-file-uploader__icon" aria-hidden="true" />
        <span class="system-file-uploader__prompt">Choose {{ multiple ? "files" : "a file" }}, or drop {{ multiple ? "them" : "it" }} here</span>
        <span v-if="limits" class="system-file-uploader__limits">{{ limits }}</span>
        <input
          :id="fieldId"
          class="system-file-uploader__input"
          type="file"
          :accept="accept || undefined"
          :multiple="multiple"
          :disabled="disabled"
          :aria-invalid="invalid ? 'true' : undefined"
          @change="accept($event.target.files)"
        >
      </label>
      <ul v-if="modelValue.length" class="system-file-uploader__files">
        <li v-for="file in modelValue" :key="file.id" class="system-file-uploader__file" :data-failed="file.failed || undefined">
          <span class="system-file-uploader__name">{{ file.name }}</span>
          <span class="system-file-uploader__size">{{ readable(file.size) }}</span>
          <!-- Per file, so a failure inside a batch is visible. -->
          <progress v-if="file.progress != null && file.progress < 100 && !file.failed" class="system-file-uploader__progress" :value="file.progress" max="100">{{ file.progress }}%</progress>
          <span v-else-if="file.failed" class="system-file-uploader__failed">{{ file.failed }}</span>
          <button type="button" class="system-file-uploader__remove" :aria-label="`Remove ${file.name}`" :disabled="disabled" @click="emit('remove', file.id)"><X aria-hidden="true" /></button>
        </li>
      </ul>
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-file-uploader { display: grid; gap: var(--spacing-2xs); min-width: 0; }
.system-file-uploader__zone { display: grid; justify-items: center; gap: var(--spacing-3xs); padding: var(--spacing-m); border: var(--border-width-1) dashed var(--theme-border); border-radius: var(--component-radius-block); background: var(--theme-surface); cursor: pointer; text-align: center; }
.system-file-uploader[data-dragging] .system-file-uploader__zone { border-color: var(--theme-primary); background: var(--theme-accent-soft); }
.system-file-uploader__zone:focus-within { outline: var(--border-width-2, 2px) solid var(--theme-primary); outline-offset: var(--spacing-3xs); }
.system-file-uploader__icon { width: var(--control-icon-size); height: var(--control-icon-size); color: var(--theme-text-muted); }
.system-file-uploader__prompt { color: var(--theme-text); font-weight: var(--font-weight-600); }
.system-file-uploader__limits { color: var(--theme-text-muted); font-size: var(--font-size--2); }
.system-file-uploader__input { position: absolute; width: var(--border-width-hairline); height: var(--border-width-hairline); opacity: 0; }
.system-file-uploader__files { display: grid; gap: var(--spacing-3xs); margin: 0; padding: 0; list-style: none; }
.system-file-uploader__file { display: grid; gap: var(--spacing-2xs); min-height: var(--control-tap-min); grid-template-columns: minmax(0, 1fr) auto auto auto; align-items: center; padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); }
.system-file-uploader__file[data-failed] { border-color: var(--theme-error); }
.system-file-uploader__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.system-file-uploader__size { color: var(--theme-text-muted); font-size: var(--font-size--2); font-variant-numeric: tabular-nums; }
.system-file-uploader__failed { color: var(--theme-error); font-size: var(--font-size--1); }
.system-file-uploader__progress { width: calc(var(--control-height-lg) * 2); height: var(--border-width-2, 2px); }
.system-file-uploader__remove { display: grid; min-width: var(--control-tap-min); min-height: var(--control-tap-min); place-items: center; border: 0; color: var(--theme-text-muted); background: transparent; cursor: pointer; }
.system-file-uploader__remove svg { width: var(--control-icon-size); height: var(--control-icon-size); }
</style>
