// The most items each generated list renders. A generator iterates lists taken
// from a contract at generation time, so it refuses a contract over the bound
// rather than truncating it (a form silently missing its thirteenth field is
// worse than a refusal), and declares the bound on the element so a rendered
// check can assert it (data-desyium-max, read by lib/feature-use.mjs).
// Lists that grow with data, like every form in the all-forms admin, page.
export const GENERATED_LIST_BOUNDS = Object.freeze({
  navigation: 8,
  authActions: 4,
  blocks: 12,
  controls: 12,
  outputs: 12,
  recordForms: 6,
  groups: 12,
  fields: 12,
  permissions: 12,
  actions: 12,
  adminPage: 12,
})

export const assertWithinBound = (where, kind, list) => {
  const bound = GENERATED_LIST_BOUNDS[kind]
  const count = Array.isArray(list) ? list.length : 0
  if (count > bound) throw new Error(`${where} has ${count} ${kind}; a generated ${kind} list renders at most ${bound}. Split it (more groups, another page or block) instead of rendering every one.`)
  return list
}

export const maxAttribute = (kind) => `data-desyium-max="${GENERATED_LIST_BOUNDS[kind]}"`
