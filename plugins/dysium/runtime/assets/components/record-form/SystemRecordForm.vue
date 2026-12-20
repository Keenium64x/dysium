<script setup>
import { computed, nextTick, ref, useId, watch } from "vue"
import { useForm } from "vee-validate"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import SystemRecordField from "./SystemRecordField.vue"
import SystemRecordRows from "./SystemRecordRows.vue"
import { answeredValues, formProblems, isRequired, isShown, resolveForm, startingValues } from "./form-standard.js"

// A whole form from its fields. The form standard decides the container, the
// columns, the headings and the controls; VeeValidate holds the answers and
// their problems. A project writes the fields and says how to save.
const props = defineProps({
  // { id, title, fields: [...] }: see form-standard.js
  form: { type: Object, required: true },
  // An existing record turns the form into its edit.
  record: { type: Object, default: null },
  open: { type: Boolean, default: true },
  // save(values, record) and remove(record): throw to say what went wrong.
  // An error with `fields: { name: "words" }` puts each beside its field.
  save: { type: Function, required: true },
  remove: { type: Function, default: null },
  loadOptions: { type: Function, default: null },
  upload: { type: Function, default: null },
  createLinked: { type: Function, default: null },
  // Answers to begin a new record with, and what a person should know about
  // each one: { "<path>": { state, say, quote, label } }. A read document gives both.
  starting: { type: Object, default: null },
  notes: { type: Object, default: () => ({}) },
})
const emit = defineEmits(["update:open", "saved", "removed", "cancel"])

const plan = computed(() => resolveForm(props.form))
const formId = useId()
const services = computed(() => ({ loadOptions: props.loadOptions, upload: props.upload, createLinked: props.createLinked, notes: props.notes }))
const editing = computed(() => Boolean(props.record?.name))
const asPage = computed(() => plan.value.container === "page")

// What the form opens with: the record, or the answers it was given to begin from.
const given = computed(() => props.record ?? props.starting ?? {})

const standard = {
  __type: "VVTypedSchema",
  async parse(answers) {
    const problems = Object.entries(formProblems(plan.value, answers)).map(([path, text]) => ({ path, errors: [text] }))
    return problems.length ? { errors: problems } : { value: answers, errors: [] }
  },
}
const { values, errors, meta, isSubmitting, handleSubmit, resetForm, setErrors } = useForm({ validationSchema: standard, initialValues: startingValues(plan.value, given.value), keepValuesOnUnmount: true })

const failure = ref("")
const asking = ref("")
const removing = ref(false)
const start = () => { failure.value = ""; asking.value = ""; resetForm({ values: startingValues(plan.value, given.value), errors: {} }, { force: true }) }
watch(() => [props.open, props.record, props.form, props.starting], ([open]) => { if (open) start() })

const shown = (section) => section.fields.filter((field) => isShown(field, values))
const sections = computed(() => plan.value.sections.map((section) => ({ ...section, shown: shown(section) })).filter((section) => section.shown.length))
const holds = (section) => section.shown.some((field) => Object.keys(errors.value).some((path) => path === field.name || path.startsWith(`${field.name}[`)) || ![null, undefined, ""].includes(given.value[field.name]))

// Not awaited by the submit it follows: the fields are switched off until that
// submit is over, and a field that is off cannot take the focus.
const toFirstProblem = async () => {
  if (isSubmitting.value) await new Promise((done) => { const stop = watch(isSubmitting, (busy) => { if (!busy) { stop(); done() } }) })
  await nextTick()
  const first = document.getElementById(formId)?.querySelector("[data-form-field][data-invalid]")
  first?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
  first?.querySelector("input, textarea, button, [tabindex]")?.focus({ preventScroll: true })
}
const submit = handleSubmit(async (answers) => {
  failure.value = ""
  try {
    const result = await props.save(answeredValues(plan.value, answers), props.record)
    emit("saved", result)
    resetForm({ values: answers })
    if (!asPage.value) emit("update:open", false)
  } catch (error) {
    if (error?.fields && Object.keys(error.fields).length) { setErrors(error.fields); toFirstProblem() }
    failure.value = error?.message || "That did not save. Try again."
  }
}, () => { toFirstProblem() })

const close = () => { asking.value = ""; emit("cancel"); emit("update:open", false) }
const askToClose = () => { if ((meta.value.dirty || props.starting) && !isSubmitting.value) asking.value = "leave"; else close() }
const confirmRemove = async () => {
  removing.value = true; failure.value = ""
  try { await props.remove(props.record); emit("removed", props.record); close() } catch (error) { asking.value = ""; failure.value = error?.message || "That was not removed. Try again." } finally { removing.value = false }
}
const saveLabel = computed(() => isSubmitting.value ? "Saving…" : editing.value ? "Save changes" : props.form.submitLabel ?? `Add ${plan.value.noun}`)
const title = computed(() => editing.value ? `Edit ${plan.value.noun}` : plan.value.title)
const shell = computed(() => asPage.value ? "section" : DialogContent)
</script>

<template>
  <component :is="asPage ? 'div' : Dialog" :open="asPage ? undefined : open" @update:open="(next) => { if (!asPage && !next) askToClose() }">
    <component :is="shell" :class="['system-record-form', `system-record-form--${plan.container}`, `system-record-form--columns-${plan.columns}`]" v-bind="asPage ? {} : { onInteractOutside: (event) => event.preventDefault() }">
      <header class="system-record-form__head">
        <component :is="asPage ? 'h2' : DialogTitle" class="system-record-form__title">{{ title }}</component>
        <component :is="asPage ? 'p' : DialogDescription" v-if="form.description" class="system-record-form__lede">{{ form.description }}</component>
      </header>
      <form :id="formId" class="system-record-form__body" data-system-component="record-form" :data-container="plan.container" :data-columns="plan.columns" novalidate @submit="submit">
        <p v-if="failure" class="system-record-form__failure" role="alert">{{ failure }}</p>
        <component :is="section.folded ? 'details' : 'section'" v-for="section in sections" :key="section.id" data-desyium-max="12" class="system-record-form__section" :open="section.folded ? holds(section) || undefined : undefined" :data-section="section.id">
          <component :is="section.folded ? 'summary' : 'h3'" v-if="section.title" class="system-record-form__heading">{{ section.title }}<span v-if="section.folded"> (optional)</span></component>
          <div class="system-record-form__fields">
            <template v-for="field in section.shown" :key="field.name" data-desyium-max="60">
              <SystemRecordRows v-if="field.type === 'rows'" :field="field" :path="field.name" :services="services" :disabled="isSubmitting" />
              <SystemRecordField v-else :field="field" :path="field.name" :needed="isRequired(field, values)" :mark-optional="!section.folded" :services="services" :disabled="isSubmitting" />
            </template>
          </div>
        </component>
      </form>
      <footer class="system-record-form__foot" :data-asking="asking || undefined">
        <template v-if="asking">
          <p role="alert">{{ asking === "leave" ? starting && !meta.dirty ? "What was read is not saved." : "What you typed is not saved." : `Remove this ${plan.noun}?` }}</p>
          <Button type="button" variant="outline" @click="asking = ''">{{ asking === "leave" ? "Keep editing" : "Keep it" }}</Button>
          <Button type="button" variant="destructive" :disabled="removing" @click="asking === 'leave' ? close() : confirmRemove()">{{ asking === "leave" ? "Leave without saving" : removing ? "Removing…" : "Remove" }}</Button>
        </template>
        <template v-else>
          <Button v-if="editing && remove" type="button" variant="ghost" class="system-record-form__remove" :disabled="isSubmitting" @click="asking = 'remove'">Remove</Button>
          <Button type="button" variant="outline" :disabled="isSubmitting" @click="askToClose">Cancel</Button>
          <Button type="submit" :form="formId" :disabled="isSubmitting">{{ saveLabel }}</Button>
        </template>
      </footer>
    </component>
  </component>
</template>

<style>
/* Unscoped: the dialog is drawn outside this component's own root. */
.system-record-form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: 0; padding: 0; color: var(--theme-text); background: var(--theme-surface-raised); }
.system-record-form.system-record-form--dialog { width: calc(100vw - var(--spacing-s) * 2); max-width: 30rem; max-height: calc(100dvh - var(--spacing-s) * 2); }
.system-record-form.system-record-form--dialog.system-record-form--columns-2 { max-width: 42rem; }
.system-record-form.system-record-form--sheet { position: fixed; inset: 0 0 0 auto; left: auto; top: 0; width: min(44rem, 100vw); max-width: none; height: 100dvh; max-height: none; transform: none; translate: none; border-radius: 0; animation: none; }
.system-record-form.system-record-form--page { max-width: 60rem; border: var(--border-width-1) solid var(--theme-border); border-radius: var(--component-radius-card); }
.system-record-form__head { display: grid; gap: var(--spacing-3xs); padding: var(--spacing-s) var(--spacing-l) var(--spacing-xs) var(--spacing-s); }
.system-record-form__title { margin: 0; font-size: var(--font-size-2); font-weight: var(--font-weight-700); line-height: 1.2; }
.system-record-form__lede { margin: 0; color: var(--theme-text-muted); font-size: var(--font-size--1); }
.system-record-form__body { display: grid; align-content: start; gap: var(--spacing-m); padding: var(--spacing-2xs) var(--spacing-s) var(--spacing-s); overflow-y: auto; container-type: inline-size; }
.system-record-form.system-record-form--page .system-record-form__body { overflow: visible; }
.system-record-form__section { display: grid; gap: var(--spacing-xs); min-width: 0; }
.system-record-form__heading { margin: 0; font-size: var(--font-size-0); font-weight: var(--font-weight-700); }
summary.system-record-form__heading { min-height: var(--control-tap-min); padding-block: var(--spacing-2xs); border-top: var(--border-width-1) solid var(--theme-border); cursor: pointer; }
summary.system-record-form__heading span { color: var(--theme-text-muted); font-weight: 400; }
.system-record-form__fields { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--spacing-xs) var(--spacing-s); }
@container (min-width: 34rem) { .system-record-form.system-record-form--columns-2 .system-record-form__fields { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.system-record-form__failure { margin: 0; padding: var(--spacing-2xs) var(--spacing-xs); border: var(--border-width-1) solid var(--theme-error); border-radius: var(--component-radius-field); color: var(--theme-error); }
.system-record-form--page .system-record-form__foot { position: sticky; bottom: 0; }
.system-record-form__foot { display: flex; flex-wrap: wrap; gap: var(--spacing-2xs); align-items: center; justify-content: flex-end; padding: var(--spacing-xs) var(--spacing-s); border-top: var(--border-width-1) solid var(--theme-border); background: var(--theme-surface-raised); }
.system-record-form__foot p { margin: 0 auto 0 0; }
.system-record-form__foot button { min-height: var(--control-tap-min); }
.system-record-form__remove { margin-inline-end: auto; color: var(--theme-error); }
</style>
