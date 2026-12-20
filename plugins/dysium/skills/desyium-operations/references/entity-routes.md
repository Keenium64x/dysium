# Entity Routes

Read only the matching section.

Compile the website operation packet before following a mutation route. These commands implement the packet, they do not replace request classification, owner resolution, proof planning, or recovery checks.

For every route, use this station sequence: show current owner, execute one scoped mutation, run its entity check, sync only when selection or generation changed, run doctor only when integration changed, and run the focused consumer proof named by the packet. Unsupported deletion stops at read and reference resolution.

## Project and architecture

```bash
desyium resume --json --no-write
desyium architecture show --json
desyium workflow --json
desyium audit --json
desyium design --json
desyium new <project> <minimal|website|app> [--no-install]
desyium setup <minimal|website|app> [--no-install]
desyium init --profile <auto|vue|doppio> [--frontend <path>] [--preset <id>] [--apply]
```

Use `desyium migrate` only after inspecting architecture and making a recovery point.

## Brief, moodboard, and brand

```bash
desyium brief create|show|check
desyium moodboard create|show|check
desyium brand create|show|check
```

Show the current project-owned artifact before update. Preserve confirmed evidence and unresolved fields. Re-run the matching check. There is no generic delete command.

`brief create` seeds `secondaryAudiences: []` — there is no CLI flag for it. When a project has genuinely distinct user types with different needs (e.g. a student vs. their parent), hand-edit `.desyium/brief.json` to add `{ audience, needs, desiredPerception }` entries before `brief check`, the same draft-then-hand-edit-then-validate pattern used for `brand.json`'s `interpretations`/`proofPlan` arrays. Leave it empty when there is one audience — it is not required.

## Themes

```bash
desyium list themes [query]
desyium info theme <id>
desyium create theme <id> --purpose "..." --scope project
desyium theme <id>
desyium theme <reference-id> --reference-ok
desyium theme none
```

Update project theme source, validate its complete authority, then reselect it to regenerate theme output. A `reference` theme refuses selection unless `--reference-ok` records the deliberate adaptation boundary. `theme none` deselects; it does not delete the record.

## Components and component jobs

```bash
desyium list component-jobs <job>
desyium info component-job <id>
desyium list components <job>
desyium info component <id>
desyium add component <id...> [--install]
desyium remove component <id...>
desyium create component <id> --job "..." --provider project
```

Create only after a job gap. Complete the project registry record and public `System*` implementation, run registry check, select it, sync, doctor, and build its consumer. A treatment or effect does not require a component fork.

## Primitives and recipes

```bash
desyium list primitives <need>
desyium info primitive <id>
desyium add primitive <id...>
desyium remove primitive <id...>
desyium create primitive <id> --purpose "..." --renderer <css|svg|canvas|webgl|three> --scope project
desyium recipe list <need>
desyium recipe show <id>
desyium create recipe <id> --purpose "..." --scope project
desyium recipe apply <id> --surface <surface-id> --target <selector> [--source <file>]
```

Prove runtime, responsive behavior, fallback, reduced motion, performance, and teardown. Do not imitate a registry primitive with page-local CSS.

## Blocks and block types

```bash
desyium list block-types <job>
desyium info block-type <id>
desyium list blocks <job>
desyium info block <id>
desyium add block <id...>
desyium remove block <id...>
desyium create block <id> --job "..." --scope project
```

A block type owns a communication job and audience-state handoff. An executable block is an optional proven implementation. Update project-owned source and registry record, then check, select, sync, and mount a real proof.

## Page sets

```bash
desyium list page-sets [query]
desyium info page-set <id>
```

A page set answers *which pages* a product needs, before any block is ordered. It is not `architectures.json`, which answers which stack the project runs on, and not a page blueprint, which answers what one page says. Resolve the page set first, then run `page plan` per page.

Built-in sets: `marketing-site`, `saas-product-site`, `content-publication`, `operational-system`. Each record carries `useWhen` and `avoidWhen` for selection, `pages[]` with `route`, `job`, `required`, and suggested `blocks[]`, and `revisitWhen[]` — the named conditions that should force reconsidering the set rather than patching around it. Treat a matched `revisitWhen` condition as a reason to re-select, not as a page-level fix.

`operational-system` also carries `backendOwned[]`: work that stays in the Frappe admin panel even though it is technically renderable. Do not scaffold a page for anything it names.

`pages[].blocks` are suggestions cross-checked against the block catalogue by `registry check` and `doctor`; they are not applied automatically. Layer a project-specific set under `.desyium/registry/page-sets/` with the collection key `pageSets`.

## Website pages from the plan

```bash
desyium page brief <page> [--block <id>]
desyium page make [page] [--site <name>] [--no-install]
desyium page check [page]
```

The website plan is the source: `page make` chooses a catalogue block, ground, primitives, motion and connector for every block and writes `src/pages/<page>/<page>.page.json`, its view, and one file per drawing in `src/drawings`. Never edit the page file; change the plan (`design.block`, `design.ground`, `design.recipe`, `design.primitives`, `motion.experienceId`, a join's `connection`) and make it again.

## Forms

```bash
desyium form make <id> (--plan | --doctype "<Name>" | --from <file.json> | --fields "name*, kind:a|b, supplier:link Supplier") [--reads ["which papers"]] [--force]
desyium form plan <id>
desyium form standard
desyium form check [id]
```

`src/forms/<id>.form.json` holds the fields and belongs to the project; the layout, controls and VeeValidate rules come from the standard.

### Read a paper into a form

`--reads "a shop receipt or a supplier invoice"` gives the form a `reading` and writes one `src/forms/DocumentReader.vue` for every form that has one, plus `<app>/<app>/dysium/reading.py` and `documents.py`. The answers the model may give are built from the form's own fields, so there is no second schema. Place `<DocumentReader @saved="reload" />`.

- The paper is named and read in one call. Every answer carries the words it was read from; words that are not on the paper, totals that do not add up and near matches are marked for a person. Nothing is saved until a person saves the form, through the same permissions and rules as typing it.
- A link is matched to what is on file. The same paper twice opens the record it became. `reading.unique` names the fields that make a paper the same one.
- Papers leave for a model only when the site config holds `"document_reading": {"approved": true, "models": [...]}`; otherwise the same form is filled in by hand. Models are tried in order.
- A field that must not be read from the paper takes `"read": false`.

## Calculations

```bash
desyium calculation choose "<what has to be worked out>" [--limit <n>]
desyium calculation form <method>
desyium calculation make <id> --method <key> (--doctype "<Name>" | --data "history=Sale(day:sold_on, value:qty)")
desyium calculation make [id] --plan [--unit <unit-id>]
desyium calculation check [id]
desyium calculation standard
```

`src/calculations/<id>.calculation.json` says which records one calculation reads and belongs to the project: `method`, `data` (each table the method takes, its doctype and which field is which column), `settings`, `settings_from`, `ask` and `filters`, where `"$item"` is filled from what the screen passes. The app gets its own copy of the methods it uses in `<app>/<app>/dysium/quant/`, with their published answers; it needs neither the quant app nor this computer. A copy changed by hand fails the check.

- Choose while planning, when a missing field can still be added to a doctype. `choose` is a shortlist to judge; when none fits, say so and build none.
- Place `<WeeklyDemandCalculation :given="{ item: row.name }" />` beside the decision it serves. Too little to go on is said in words.
- Server code and scheduled jobs call `<app>.dysium.calculation.work_out(id, given, settings)`.
- People's answers are worked out from the records they may read, and the answer says how many.

## Traces

```bash
desyium trace make <id> [--doctype "<Name>"] [--force]
desyium trace check [id]
desyium trace standard
```

`src/traces/<id>.trace.json` describes one record's trace and belongs to the project: `came_from` (its causes, followed further back), `touches`, `joined`, `steps`, `next`, `tones` and `routes`. It is derived from the doctype once, then corrected and made again. `build` names a Python function for a trace no description can hold, and `<SystemTrace :trace="{ title, summary, nodes }" />` draws one from any source, such as a calculation or a failed run. People only see records they may open.

## Pages and connections

```bash
desyium page brief <page>      # meaning, choices, brand, rules, what else the catalogue offers, what is left
desyium page make [<page>]     # website or app page, written from the plan
desyium page check [<page>]    # made from the plan as it stands, keeps its rules, nothing left to draw or finish
desyium page import            # pages planned the older way, as a website plan to fill
```

The plan is the one record of a page. `desyium page plan <id> --purpose "..." --blocks "<ordered-ids>"` still plans a page in a project that has no plan; it refuses a page the plan holds, and `page import` brings its pages in.

Pass ordered block-type IDs as one comma-separated `--blocks` value. The planner validates block types, not executable block IDs. It may select component jobs whose providers are not installed yet; `page check` can pass while `doctor` still fails missing component sources, so both checks answer different questions.

Show the blueprint before update. Rerun `page plan` only when the purpose or ordered communication contract changes. For a local correction, edit the project-owned page/block source and keep the blueprint stable.

Connections derive from both adjacent block descriptions. Flush uses one full-pair host with an opaque substrate. A visible boundary requires a named seam. Prove the semantic boundary and every connection-owned paint edge. Host top must equal outgoing top, host bottom must equal incoming bottom, and its horizontal edges must equal the exact owner union. Inventory root pseudo paint, masks, clipping, and full-width decorative paint that reaches the join. A seam-only pass cannot establish continuity. Run `desyium doctor --json` to prove generated runtime freshness.

There is no generic page delete command. Removing a page blueprint is destructive project-file work and requires an exact target plus recovery point.

Every scaffolded page's `<script setup>` computes `seo` (title/description/canonicalPath/visibility) and calls `useDesyiumSeo(seo)` (from `@/desyium`, generated by `assets/runtime/use-desyium-seo.js`) — it sets `document.title`, description/OG meta, canonical link, and robots tag on mount and on reactive change. This is engine-generated per page; do not hand-add a separate SEO composable per page.

## Surfaces

```bash
desyium surface list
desyium surface add <id> --source <file> [--target <selector>]
desyium surface remove <id>
```

Update a surface in its project-owned source, not generated registration output.

## Motion, experiences, and features

```bash
desyium experience list [query]
desyium experience capabilities [query]
desyium experience capability <id>
desyium experience find <need>
desyium experience show <id>
desyium experience apply <id> --target <selector> [--source <file>] [--install]
desyium experience check
desyium feature list [query]
desyium feature show <id>
desyium feature plan --need "..." [--block <type>] [--save <id>] [--json]
desyium feature plan-show <id>
desyium feature compose <plan-id> [--target <selector>] [--targets <feature=selector,...>] [--install] [--force] [--json]
desyium feature check
```

Every experience requires semantic need, exact target anatomy, mobile and reduced-motion forms, fallback, performance bound, resize, teardown, and proof. The current CLI has no explicit experience-remove command. Treat removal as an exact project config/source mutation with recovery, then run experience check and doctor.

## Principles and context packets

```bash
desyium principles intake <id> --station <id> --artifact <id> [--section "..."] [--invariant "..."] [--rejection "..."] [--prompt "..."]
desyium principles promote <id> --station <id> --artifact <id> [--section "..."] [--invariant "..."] [--rejection "..."] [--prompt "..."] [--scope user|project] [--force]

A rule one project owns is promoted with `--scope project` from inside that project and lands in its `.desyium/principles.json`, merged over the shared catalogue only when Desyium runs there. A route id that names a project is refused at user scope: the exact-quantity route of one project sat in the shared catalogue from 2026-09-30 and resolved for a live project's business-logic station until 2026-10-12.
desyium principles resolve --station <id> [--artifact <id>]
desyium context build [id] --station <id> [--page <id>]
desyium context show [id]
desyium context check [id]
```

`principles intake` previews a route (prints JSON, writes nothing). `principles promote` writes it into the shared `catalogue/principles.json` for good — this is how a new durable rule the user states in conversation (a hero-section rule, an SEO rule, a dashboard-card-density rule, anything) gets captured instead of living only in chat history. Station/artifact names are free text, not a fixed enum — reuse an existing station (`project-orientation`, `brand-discovery`, `complete-theme`, `executable-foundation`, `component-primitive-selection`, `block-production`, `page-block-architecture`, `cross-block-composition`, `experience-production`, `product-validation`, `contribution-decision`, `planning-intake`, `business-logic`, `frappe-backend`) when the rule fits one, or give it a new station name when it doesn't (there is no dedicated dashboard/system station yet — a dashboard rule currently attaches to `page-block-architecture`/`block-production`, artifact `block` or `page`, or gets its own new station).

**Where a principle reaches the making.** `atBuild` in `catalogue/principles.json` says which sentences of which routes govern each kind of thing: page, block, drawing, unit, form, trace, doctype, calculation, theme. The command that makes that thing prints them, `page brief` carries them for each block, and a started file has them written in it. `desyium principles for <kind>` reads them alone. A new route must be placed in `atBuild` or named in `decidedBefore` with the decision it governs; `desyium check` is red until it is. Project routes reach the making by their station and artifact.

One exception now exists in the other direction: when a request routes to a multi-station work plan, `desyium plan station <work-id>` resolves that station's principle route for you and the operation compiler takes its principle station from the authorized station rather than from the artifact family. Inside a work plan, principles are resolved per station automatically; outside one, the explicit `principles resolve` step above is still yours to run.

## Business logic and planning intake

```bash
desyium planning intake <id> --prompt "..." [--audience "..."] [--stakeholders "..."] [--features "..."] [--business-logic "..."] [--style "..."] [--surfaces "..."] [--backend "..."]
desyium logic contract <id> --prompt "..." --trigger "..." [--inputs "..."] [--outputs "..."] [--decisions "..."] [--services "..."] [--doctypes "..."] [--proof <workbook-id>] [--visible-outputs "..."] [--hidden-details "..."] [--force]
desyium logic show <id>
desyium logic check [id]
```

`logic contract` is the business-logic question-flow artifact: trigger, inputs (each tagged with a `doctype-field-or-user-action` source), outputs (each tagged `frontend-visible` or `backend-owned`), decisions, backend doctypes/services, and a `frontend.hiddenDetails` list (defaults to calculation internals/permission checks/audit details) enforcing "hide everything the end user doesn't need to touch." It requires a `--proof` workbook id before it will save — the "excel first" math-before-code gate; `--force` only bypasses the separate "contract id already exists" overwrite guard, it does not waive the proof requirement. `logic contract` automatically resolves and validates against the `business-logic`/`planning-intake`/`frappe-backend` principle routes; it is the one build path where principle compliance is a hard gate, not an on-demand lookup.

## Registry and publication

```bash
desyium registry path --scope <user|project|builtin>
desyium registry init
desyium registry check
desyium registry export <directory>
desyium registry import <directory> [--force]
desyium registry promote primitive <id> --runtime --responsive --fresh-consumer --scope <user|project>
desyium registry promote recipe <id> --runtime --responsive --fresh-consumer --scope <user|project>
desyium release check
desyium version
```

Promotion and publication require explicit scope, proof, and authorization. A project fix is not automatically a global contribution.

## Sync and validation

```bash
desyium sync [--install] [--force-canonical]
desyium doctor --json
desyium check
```

Use `--force-canonical` only for an intentional canonical migration. Prefer entity checks and doctor during ordinary work.

## Observed command semantics

- `brief create` writes a draft from command fields; `brief check` validates completeness but does not approve the draft.
- `moodboard create` writes a candidate with TODO fields. Complete its project-owned JSON, select exactly one territory, then run `moodboard check` before `brand create`.
- `brand create` refuses an invalid brief or moodboard and writes a draft with explicit interpretation fields. Complete and approve the project-owned record before `brand check`.
- `add component` without `--install` updates selection and reports the provider install plan. `doctor` then fails missing component sources until the provider source is installed.
- Selecting a block also selects its declared component and primitive dependencies.
- `surface add` registers a source path but does not invent the source file. Quote shell selectors containing brackets or wildcard syntax.
- `create component|primitive|recipe|block|theme` creates a project registry draft and, where applicable, reusable source. A draft is not selected execution truth until completed and selected.
- `remove component|primitive|block` deselects only. `remove recipe`, `page remove`, and `experience remove` are unsupported commands, not delete aliases.
- `doctor` validates executable integration. `workflow` and `audit` additionally require staged design, learning, and acceptance evidence. A passing doctor is not a completed website.
