<script setup>
import { computed, onBeforeUnmount, ref } from "vue"
import { FileText } from "lucide-vue-next"
import { Button } from "@/components/ui/button"
import SystemFileUploader from "../file-uploader/SystemFileUploader.vue"
import SystemRecordForm from "../record-form/SystemRecordForm.vue"
import { readFields } from "../record-form/form-standard.js"

// Add a paper, and the form it is for comes up filled in beside it, each
// answer saying where it was read and what needs a look. Nothing is saved
// until the person saves the form, the same form they would fill in by hand.
const props = defineProps({
  // [{ form, save, loadOptions, upload, createLinked }]: every form a paper
  // may be for. Given several, the paper itself says which.
  forms: { type: Array, required: true },
  // { upload(file), read({ forms, file, again, said, signal }), settle(token, name) }
  documents: { type: Object, required: true },
  // The record a paper was filed on before: { doctype, name } opens it.
  maxBytes: { type: Number, default: 10_000_000 },
})
const emit = defineEmits(["saved", "cancel", "open"])

const step = ref("choose")
const paper = ref(null), reading = ref(null), chosen = ref(null), say = ref(""), already = ref(null), stage = ref("")
const files = computed(() => paper.value ? [paper.value] : [])
const STAGES = { uploading: "Adding the document", reading: "Reading the document", matching: "Matching it to what is on file" }
let stop = null
onBeforeUnmount(() => { stop?.abort(); if (paper.value?.shown) URL.revokeObjectURL(paper.value.shown) })

const again = () => {
  stop?.abort(); if (paper.value?.shown) URL.revokeObjectURL(paper.value.shown)
  step.value = "choose"; paper.value = null; reading.value = null; chosen.value = null; say.value = ""; already.value = null
}
const add = async ({ accepted = [], rejected = [] }) => {
  if (!accepted.length) { say.value = rejected[0] ? `${rejected[0].name} is ${rejected[0].because}.` : ""; return }
  const file = accepted[0]
  paper.value = { id: file.name, name: file.name, size: file.size, shown: URL.createObjectURL(file), picture: file.type.startsWith("image/") }
  say.value = ""; stage.value = "uploading"; step.value = "reading"
  try { paper.value.url = await props.documents.upload(file, { private: true }) } catch (error) { again(); say.value = error?.message || "That document did not go up. Try again."; return }
  await read()
}
const read = async (anyway = false) => {
  stop = new AbortController(); const mine = stop
  step.value = "reading"; stage.value = "reading"; already.value = null
  let found
  try {
    found = await props.documents.read({ forms: props.forms.map((row) => row.form.id), file: paper.value.url, again: anyway, signal: mine.signal, said: (next) => { if (STAGES[next]) stage.value = next } })
  } catch (error) { found = { by_hand: error?.message || "The document could not be read. Fill it in by hand." } }
  if (mine.signal.aborted || found.stopped) return
  if (found.already) { already.value = found.already; step.value = "already"; return }
  if (found.same) already.value = found.same
  say.value = found.by_hand ?? (found.none ? `This does not look like one of these. ${found.none}` : "")
  reading.value = found.form ? found : null
  open(props.forms.find((row) => row.form.id === found.form) ?? (props.forms.length === 1 ? props.forms[0] : null))
}
const byHand = () => { stop?.abort(); reading.value = null; say.value = ""; open(props.forms.length === 1 ? props.forms[0] : null) }
// The paper stays with a form filled in by hand: it goes in the file field.
const open = (row) => {
  chosen.value = row; step.value = row ? "check" : "which"
}
const starting = computed(() => {
  if (reading.value) return reading.value.values
  const holder = readFields(chosen.value?.form.fields).find((field) => ["file", "image"].includes(field.type))
  return holder && paper.value?.url ? { [holder.name]: paper.value.url } : null
})
const asPage = computed(() => chosen.value ? { ...chosen.value.form, container: "page" } : null)
const toCheck = computed(() => Object.values(reading.value?.notes ?? {}).filter((note) => note.state !== "read").length)
const summary = computed(() => !reading.value ? "" : toCheck.value ? `${toCheck.value} ${toCheck.value === 1 ? "answer needs" : "answers need"} a look. The rest say where they were read.` : "Every answer was found on the paper. Check them, then save.")
const saved = async (record) => {
  const { token } = reading.value ?? {}
  if (token && record?.name) try { await props.documents.settle(token, record.name) } catch (error) { emit("saved", record, { unfiled: error?.message || "It was saved, but the document was not filed on it." }); return }
  emit("saved", record, {})
}
</script>

<template>
  <section class="system-document-reader" data-system-component="document-reader" :data-step="step">
    <template v-if="step === 'choose'">
      <SystemFileUploader label="Document" accept="application/pdf,image/png,image/jpeg,image/webp,text/plain" :max-bytes="maxBytes" :model-value="files" :invalid="say" description="A PDF or a clear photo. It fills in the form, and you check it before it is saved." @add="add" />
      <Button type="button" variant="link" class="system-document-reader__hand" @click="byHand">Fill it in by hand instead</Button>
    </template>
    <div v-else-if="step === 'reading'" class="system-document-reader__wait" role="status" aria-live="polite">
      <progress aria-hidden="true" />
      <p><strong>{{ STAGES[stage] }}</strong> {{ paper?.name }}</p>
      <Button type="button" variant="link" :disabled="stage === 'uploading'" @click="byHand">Fill it in by hand instead</Button>
    </div>
    <div v-else-if="step === 'already'" class="system-document-reader__wait" role="status">
      <FileText aria-hidden="true" />
      <p><strong>This document is already filed.</strong> Nothing was added again.</p>
      <div class="system-document-reader__choices">
        <Button type="button" @click="emit('open', already)">Open {{ already.name }}</Button>
        <Button type="button" variant="outline" @click="read(true)">Read it anyway</Button>
        <Button type="button" variant="ghost" @click="again">Add another</Button>
      </div>
    </div>
    <div v-else-if="step === 'which'" class="system-document-reader__wait">
      <p><strong>What is this?</strong> {{ say }}</p>
      <div class="system-document-reader__choices">
        <Button v-for="row in forms" :key="row.form.id" data-desyium-max="12" type="button" variant="outline" @click="open(row)">{{ row.form.title }}</Button>
      </div>
      <Button type="button" variant="link" @click="again">Add another document</Button>
    </div>
    <div v-else class="system-document-reader__check" :data-paper="paper ? '' : undefined">
      <aside v-if="paper" class="system-document-reader__paper" aria-label="The document">
        <img v-if="paper.picture" :src="paper.shown" :alt="paper.name">
        <iframe v-else :src="paper.shown" :title="paper.name" />
        <Button type="button" variant="link" @click="again">Use another document</Button>
      </aside>
      <div class="system-document-reader__form">
        <p v-if="already" class="system-document-reader__said" data-state="check" role="status">This looks like {{ already.name }}, which is already here. <Button type="button" variant="link" @click="emit('open', already)">Open it</Button></p>
        <p v-if="say || summary" class="system-document-reader__said" :data-state="say || toCheck ? 'check' : 'read'" role="status">{{ say || summary }}</p>
        <p v-if="reading?.unclear" class="system-document-reader__said" data-state="check">{{ reading.unclear }}</p>
        <SystemRecordForm :key="chosen.form.id" :form="asPage" :starting="starting" :notes="reading?.notes ?? {}" :save="chosen.save" :load-options="chosen.loadOptions" :upload="chosen.upload ?? documents.upload" :create-linked="chosen.createLinked" @saved="saved" @cancel="paper ? again() : emit('cancel')" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.system-document-reader { container-type: inline-size; display: grid; gap: var(--spacing-2xs); min-width: 0; color: var(--theme-text); }
.system-document-reader__hand { justify-self: start; min-height: var(--control-tap-min); padding-inline: 0; }
.system-document-reader__wait { display: grid; justify-items: center; gap: var(--spacing-2xs); padding: var(--spacing-l) var(--spacing-s); border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); background: var(--theme-surface); text-align: center; }
.system-document-reader__wait p { margin: 0; overflow-wrap: anywhere; }
.system-document-reader__wait svg { width: var(--control-icon-size); height: var(--control-icon-size); color: var(--theme-text-muted); }
.system-document-reader__wait progress { width: min(18rem, 100%); accent-color: var(--theme-primary); }
.system-document-reader__choices { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--spacing-2xs); }
.system-document-reader__choices button { min-height: var(--control-tap-min); }
.system-document-reader__check { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--spacing-s); align-items: start; }
.system-document-reader__paper { display: grid; gap: var(--spacing-3xs); justify-items: start; min-width: 0; }
.system-document-reader__paper img, .system-document-reader__paper iframe { width: 100%; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); background: var(--theme-surface); }
.system-document-reader__paper img { max-height: calc(50dvh - var(--spacing-l)); object-fit: contain; }
.system-document-reader__paper iframe { height: calc(50dvh - var(--spacing-l)); }
.system-document-reader__form { display: grid; gap: var(--spacing-2xs); min-width: 0; }
.system-document-reader__said { margin: 0; padding: var(--spacing-2xs) var(--spacing-xs); border-inline-start: var(--border-width-2, 2px) solid var(--theme-success); background: var(--theme-surface); }
.system-document-reader__said[data-state="check"] { border-inline-start-color: var(--theme-warning); }
@container (min-width: 60rem) {
  .system-document-reader__check[data-paper] { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  .system-document-reader__paper { position: sticky; top: var(--spacing-s); }
  .system-document-reader__paper img { max-height: calc(100dvh - var(--spacing-2xl) * 2); }
  .system-document-reader__paper iframe { height: calc(100dvh - var(--spacing-2xl) * 2); }
}
</style>
