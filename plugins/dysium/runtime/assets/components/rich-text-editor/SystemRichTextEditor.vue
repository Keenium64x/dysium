<script setup>
import { onBeforeUnmount, useId, watch } from "vue"
import { EditorContent, useEditor } from "@tiptap/vue-3"
import StarterKit from "@tiptap/starter-kit"
import SystemFormControl from "../form-control/SystemFormControl.vue"

// Tiptap rather than frappe-ui's TextEditor, which is abandoned with the rest
// of that dependency. A rich text editor is a specialist capability with a real
// library behind it, not something to improvise from a contenteditable div.
//
// From frappe-ui's editor: the toolbar states what each control does in words
// rather than only an icon, and the editable region is a labelled form field
// like any other, so it participates in a form rather than sitting beside one.
const props = defineProps({
  modelValue: { type: String, default: "" },
  label: { type: String, required: true },
  description: { type: String, default: "" },
  invalid: { type: String, default: "" },
  placeholder: { type: String, default: "" },
  readonly: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(["update:modelValue"])
const fieldId = useId()

const editor = useEditor({
  content: props.modelValue,
  extensions: [StarterKit],
  editable: !props.readonly && !props.disabled,
  editorProps: { attributes: { id: fieldId, class: "system-rich-text-editor__surface", "aria-label": props.label, role: "textbox", "aria-multiline": "true" } },
  onUpdate: ({ editor: instance }) => emit("update:modelValue", instance.getHTML()),
})

watch(() => props.modelValue, (value) => {
  if (editor.value && value !== editor.value.getHTML()) editor.value.commands.setContent(value, false)
})
watch(() => props.readonly || props.disabled, (locked) => editor.value?.setEditable(!locked))
onBeforeUnmount(() => editor.value?.destroy())

// Named in words, not left to an icon: a B is only bold to someone who already
// knows the convention.
const CONTROLS = [
  { id: "bold", label: "Bold", run: (instance) => instance.chain().focus().toggleBold().run() },
  { id: "italic", label: "Italic", run: (instance) => instance.chain().focus().toggleItalic().run() },
  { id: "bulletList", label: "Bulleted list", run: (instance) => instance.chain().focus().toggleBulletList().run() },
  { id: "orderedList", label: "Numbered list", run: (instance) => instance.chain().focus().toggleOrderedList().run() },
  { id: "blockquote", label: "Quote", run: (instance) => instance.chain().focus().toggleBlockquote().run() },
]
</script>

<template>
  <SystemFormControl :label="label" :for-id="fieldId" :description="description" :invalid="invalid" :readonly="readonly" :disabled="disabled">
    <div class="system-rich-text-editor" data-system-component="rich-text-editor" :data-invalid="invalid ? '' : undefined">
      <div v-if="!readonly && !disabled" class="system-rich-text-editor__toolbar" role="toolbar" :aria-label="`${label} formatting`">
        <button
          v-for="control in CONTROLS"
          :key="control.id"
          type="button"
          class="system-rich-text-editor__control"
          :aria-pressed="editor?.isActive(control.id) ? 'true' : 'false'"
          @click="editor && control.run(editor)"
        >{{ control.label }}</button>
      </div>
      <div class="system-rich-text-editor__content" :data-placeholder="placeholder || undefined">
        <EditorContent :editor="editor" />
      </div>
    </div>
  </SystemFormControl>
</template>

<style scoped>
.system-rich-text-editor { display: grid; min-width: 0; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-field); background: var(--theme-field); overflow: hidden; }
.system-rich-text-editor[data-invalid] { border-color: var(--theme-error); }
.system-rich-text-editor:focus-within { outline: var(--border-width-2, 2px) solid var(--theme-primary); outline-offset: calc(var(--border-width-1) * -1); }
.system-rich-text-editor__toolbar { display: flex; flex-wrap: wrap; gap: var(--spacing-3xs); padding: var(--spacing-3xs); border-bottom: var(--border-width-1) solid var(--theme-border); background: var(--theme-surface); }
/* A toolbar button is a tap target, which a 24px icon button is not. */
.system-rich-text-editor__control { min-height: var(--control-tap-min); padding-inline: var(--spacing-2xs); border: var(--border-width-1) solid transparent; border-radius: var(--component-radius-field); color: var(--theme-text-muted); background: transparent; cursor: pointer; font-size: var(--font-size--1); }
.system-rich-text-editor__control:hover { background: var(--theme-popup); }
.system-rich-text-editor__control[aria-pressed="true"] { border-color: var(--theme-border); color: var(--theme-primary); background: var(--theme-accent-soft); font-weight: var(--font-weight-700); }
.system-rich-text-editor__content :deep(.system-rich-text-editor__surface) { min-height: calc(var(--control-height-lg) * 3); padding: var(--spacing-xs); color: var(--theme-text); line-height: var(--font-line-height-4); }
.system-rich-text-editor__content :deep(.system-rich-text-editor__surface:focus-visible) { outline: none; }
.system-rich-text-editor__content :deep(p) { margin: 0 0 var(--spacing-2xs); }
.system-rich-text-editor__content :deep(blockquote) { margin: 0 0 var(--spacing-2xs); padding-left: var(--spacing-xs); border-left: var(--border-width-2, 2px) solid var(--theme-border); color: var(--theme-text-muted); }
</style>
