# Component standard

Every component in this system meets all five rules below. Each is checked by
`test/component-standard.test.mjs`, which fails the build rather than leaving the
rule as a preference — a prohibition with no executable check is a preference.

The rules exist because the same components kept being rebuilt. A component that
does not meet them is not "slightly off"; it is a component the next person will
replace locally rather than correct, and then there are two of it.

**Scope.** These rules govern the `vue-vite` ui target, meaning the `.vue` components
under `assets/components/`. They do not require shadcn or any library on other
targets. `static-web` and `flutter` implement the same component contracts
(job, states, variants) as dependency-free custom elements and widgets that read
only the resolved tokens (`catalogue/targets.json`, STACK_TARGETS.md).
Consistency comes from every target using the same contracts and tokens, not
from sharing a library.

---

## 1. Layering — compose from shadcn, never past it

A component composes from `@/components/ui/*`. It does not import values from
`reka-ui` directly, even though shadcn is built on reka.

**Why:** reaching past shadcn means every later shadcn update stops applying,
and the component drifts from its siblings in ways nobody notices until two
things that should look identical do not. shadcn is the layer this system
composes from; reka is an implementation detail of that layer.

Allowed: importing a *type* from `reka-ui` (`import type { DateValue }`), because
shadcn re-exports none and a type has no runtime behaviour to drift.

A component may own its markup when shadcn ships no equivalent — a scheduler, an
assignment list, a filter bar. It may not reimplement one that exists.

**The check:** no `.vue` under `assets/components/` has a value import from
`reka-ui`. Every component whose job shadcn covers names a `@/components/ui`
import.

## 2. Styling — one token scale, and an override needs an element you own

Every length, colour, radius, font size and weight comes from a token in
`assets/styles/tokens.css`. The scale is Utopia: `clamp()`-based, so each step
holds its ratio at every viewport width.

Forbidden in a component's `<style>`:
- a literal `px` above 2 (hairlines and outline offsets have their own tokens)
- a raw `rem` on a rhythm property: `gap`, `padding`, `margin`, `min-height`,
  `height`
- a literal colour: `#hex`, `rgb()`, a named colour
- a `var(--…)` naming a token that does not exist

**Vendor utilities that fight a token.** shadcn ships Tailwind utilities with
literal values: `bg-white` on a slider thumb, `size-4` on the same thumb (16px),
`size-7` on a calendar day (28px). Those are answered in the component's own
file, naming both the property and the dimension the utility set.

**An override needs an element the component itself renders.** A class placed on
an imported component's root gets no scoped `data-v-` attribute, so
`.system-x[data-v-abc] button` compiles into the bundle and matches nothing. Wrap
the vendor in a plain element of your own, then `:deep()` from that. This is not
a style preference; it is the difference between a rule that applies and one that
does not, and reading the bundle will not tell you which you have. Read the
computed value off a rendered element.

## 3. Data contract — one convention for every control

| prop | meaning |
|---|---|
| `modelValue` | the value, always via `v-model` |
| `label` | **required**, visible, and the accessible name |
| `description` | help shown before the control, never a tooltip |
| `invalid` | a **message**, not a boolean |
| `disabled` | cannot be operated |
| `readonly` | can be read, not changed — a distinct state, not a synonym |
| `options` | `[{ value, label, group?, disabled? }]` for every option collection |

**Why `invalid` carries a message:** a boolean produces a field that says no and
will not say why, so every form invents a second prop beside it and no two forms
agree on its name.

**Why `label` is required:** a label passed sometimes is a label forgotten
sometimes, and the forgotten case is invisible until a screen reader reaches it.

A control emits `update:modelValue` for its primary value. Anything else is a
second convention, and a form built from controls that disagree about their own
props is a form whose every field has to be read before it can be used.

## 4. Reach and legibility — measured, not assumed

**The tap floor is `--control-tap-min` (44px).** None of the three control
heights reaches it: `sm` is 32px, `md` is 40px, `lg` is 48px. So sizing a tap
target by picking a control height either falls short or overshoots for reasons
of visual weight rather than reach, and `md` — the comfortable-looking middle —
is four pixels short.

Anything a finger lands on reaches the floor. Where a vendor control is correctly
sized for the glyph and wrong for the finger (a 16px checkbox box, an 18px switch
track), the row carries the target: that is what a `<label>` is for.

**A state is stated in text, never in colour alone.** Colour is unavailable to a
screen reader and unreliable for anyone with a colour vision deficiency, so a
state expressed only as a colour is a state some readers never receive.

**A number compared in a column is tabular.** Proportional digits make a column
of numbers ragged, in the one place a reader is comparing glyph positions rather
than reading words.

**Every state the record declares is reachable.** A state in
`catalogue/components.json` with no prop and no flow to reach it is a claim the
component cannot honour, and the inspection board will report it as proved.

## 5. Distinctness — two components never do the same job

Every job carries a `selectionRule` naming when to use it instead of its
neighbour, and the rule must be true of the implementations. `slider`'s rule says
to use a number field when exact entry is primary, so `number-field` has to
exist — it did not, for as long as the rule did.

---

## How styling reaches a component

```
assets/styles/tokens.css          the single scale: 299 tokens, Utopia clamps
        ↓  copied verbatim by desyium sync, never edited in a project
src/styles/desyium/tokens.css
        ↓
theme.generated.css               the selected theme's values for those tokens
        ↓
provider-adapters.css             a provider control's geometry normalised:
                                  where a shadcn button gets the tap floor
        ↓
assets/components/<id>/System*.vue   the component's own file: the only place a
                                  vendor's styling is answered, and the only
                                  place a project corrects one
        ↓
src/desyium/components.generated.js  the public System* export a block imports
```

A project never styles a component from a page. It corrects it at
`src/components/desyium/<id>/`, which is the file `bundledSource` installs, and
the correction holds everywhere the component is used.
