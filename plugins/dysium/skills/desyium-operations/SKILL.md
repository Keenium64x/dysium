---
name: desyium-operations
description: Inspect, create, select, update, remove, migrate, sync, validate, and recover Desyium design-system entities and project integrations. Use for Desyium setup and resume, brands, moodboards, themes, components, component jobs, primitives, recipes, blocks, block types, pages, surfaces, experiences, feature compositions, principle routes, business-logic contracts, context packets, page sets, registries, generated routes, doctor checks, and release checks. Also use when a website change must discover or reuse a Desyium owner before custom code, and whenever the user states a new durable design, SEO, dashboard, or build rule that should apply to future work rather than only the current task.
---

# Desyium Operations

One entity at a time: a component, theme, block, primitive, page set, registry entry or project setting. Planning and building a product is the `dysium` skill; come here when a command there needs one part looked up, changed or added.

Planning is filling one plan (`desyium product blueprint fill`), with the system builder for what people keep records in and the website builder, from its message, for what has to convince a reader. A change to something planned goes through the plan first (`system-change`), and the code of each element is stored on it (`desyium product blueprint realize`). Building is done by command: `desyium build`, `desyium page make`, `desyium form make` (`desyium form make <id> --reads "<which papers>"` for what is printed on a paper), `desyium trace make`, `desyium calculation make`, each handing over the rules `desyium principles for <kind>` prints again. Before changing Dysium itself, open `desyium overview whole --open`.

Read when needed:

- [commands.md](references/commands.md): every command there is
- [entity-routes.md](references/entity-routes.md): only the part for the entity being worked on
- [mutation-safety.md](references/mutation-safety.md): before update, remove, migrate, sync, promote or release work
- [operation-packet.md](references/operation-packet.md): when the compiler blocks, a new owner is needed, or the packet itself is in question
- [work-plans-and-campaigns.md](references/work-plans-and-campaigns.md): when the request is more than one edit
- [product-planning.md](references/product-planning.md): when a product map has to be adopted, recovered, bound to work or replanned

If a consumer operation reveals a reusable CLI, owner-resolution, generated-boundary, packet, validation, or recovery defect, repair the consumer safely and update this authoritative skill or Desyium itself with a focused regression. Do not leave the lesson only in project history.

Tests do not run continuously. After the owning logic works, add the focused regression, run it once only when it answers the active implementation question, then leave it dormant until the planned integration or release validation pass. Do not use broad suites as routine progress checks.

## Page selection

Before ordering blocks for a new site or app, resolve the page set: `desyium list page-sets`, then `desyium info page-set <id>`. This answers which pages the product type needs, which is a decision that compounds through every later block, layout, and design choice. `desyium page plan` does not read it, so carry the chosen set's pages into the plan yourself.

Each set names `revisitWhen` conditions. When one of them is observed in real use, re-select the set rather than patching around it at the page level. `operational-system` also names `backendOwned` work that stays in the Frappe admin panel; do not scaffold pages for it.

## Durable principles

When the user states a rule meant to outlive the current task (a hero-section rule, an SEO rule, a dashboard card-density rule, a spacing or font-pairing rule), promote it into the shared principle registry instead of applying it once and losing it: `desyium principles promote <id> --station <id> --artifact <id> --section "..." --invariant "..." --rejection "..." --prompt "..."`. See [entity-routes.md](references/entity-routes.md) for the station list and the exact intake/resolve commands.

Promotion alone does not change generated output. Only `desyium logic contract` resolves principles automatically and hard-fails on violation. For every other station, run `desyium principles resolve --station <id> --artifact <id>` before building that artifact and carry the returned invariants and rejection conditions into the work. Treat a promoted-but-unresolved principle as unapplied.

For component work, enforce the adaptor chain: provider CLI/source install first, generated raw provider route second, generated `System*` adaptor route third, public `@/desyium` index last. Keep `index.custom.js` as the project-owned override point for broken or specialized components. Pages and blocks do not import raw provider files.

Keep the provider's complete default composition unless the user explicitly requests a custom component or measured interaction evidence proves the default unusable. Brand provider components primarily through semantic tokens and thin adapter treatments. Do not replace standard search, filtering, popup, option, selection, calendar, or form anatomy as a styling shortcut. Add only the responsive bounds, collision behavior, and accessibility needed by the host application.

## Mandatory website operation packet

Before creating, updating, removing, correcting, migrating, synchronizing, or recovering website source in a Desyium project, compile the current request:

```bash
python3 scripts/compile_operation.py \
  --project <frontend-root> \
  --request "<current user request>" \
  --file <allowed-project-owned-file> \
  [--file <another-allowed-file>] \
  [--work <work-ledger-id> --station <station-id>] \
  [--target <entity-or-project-id>] \
  [--owner <verified-owner-id> --owner <another-owner-id>] \
  [--baseline <accepted-git-commit-or-ref>] \
  [--gap "<exact reviewed registry gap>"] \
  [--selector "<exact lifecycle target>"] \
  [--from-block <id> --to-block <id>] \
  [--blocks "<ordered-block-types>" --audience "..." --primary-action "..."] \
  [--risk low|medium|high] \
  [--subjective]
```

The compiler is read-only. A packet with `status: blocked` forbids source mutation. A request that routes to a multi-station work plan is blocked until `--work` and `--station` name an authorized station, and the packet's `workPlan` field states the full station sequence that is still owed. Resolve its blockers and compile again. Do not reinterpret a blocker as permission to write custom code.

Before mutation, show the packet's `executionCapsule` in concise commentary under the label `DESYIUM OPERATION`. This is mandatory evidence that the skill controlled the change. Include status, operation ID, artifact, the active work plan and station with its exit condition and next station, every required owner and public export, allowed files, CLI mutation, focused proof, recovery action, and blockers. Do not replace this with a generic statement that Desyium was used.

Use the packet as the mutation boundary:

- `authority` supplies the active fonts, semantic tokens, component presets, primitive policy, block policy, motion policy, responsive behavior, and prohibitions.
- `reuse.requiredOwners` is the complete minimal owner set. Components and blocks enter through each verified public `System*` export. `reuse.selectedOwner` is only the first owner for backward compatibility and must not hide additional required owners.
- `transaction.allowedProjectFiles` is the complete source edit boundary.
- `transaction.generatedFilesNeverEdit` remains generator-owned.
- `transaction.mutations` gives the supported CLI transaction. Inspect current entity source before executing it.
- `proof` selects focused evidence and states what broader testing is excluded.
- `recovery` must be safe before mutation.

If the exact authorized operation must be recompiled after Codex has edited its allowed files, pass `--continuation <operationId>` from the earlier ready packet. Use continuation only inside the same active operation. Any request, verb, family, target, selector, connection pair, or allowed-file change produces a different operation ID and requires ordinary recovery review.

A `recover` operation is a repository mutation. Pass `--baseline` with the exact accepted Git commit or ref. The compiler verifies that commit, includes it in the operation fingerprint, requires bounded files and Git recovery, and does not mistake restoration of accepted source for new owner invention.

After repository inspection identifies exact existing owners, pass each ID with repeated `--owner`. Explicit owners override ambiguous prose inference, but the compiler must still prove that every owner exists in the routed family, is selected when required, and has a generated public export. Owner IDs are part of the operation fingerprint, so they cannot change inside a continuation.

For a genuinely missing owner, the compiler accepts `--gap` only with an explicit `create` transaction and target. This records why a project owner is being created. It never authorizes page-local reconstruction.

Motion and spatial operations require `--selector`. Connection operations require both neighboring block IDs. Page creation requires its blueprint ID, ordered block types, audience, and primary action. A packet cannot be ready while these execution inputs are absent.

A connection operation also requires a fresh generated runtime with the `flush-primitive-termination-v2` capability. Upgrade the active Desyium distribution, run `desyium sync`, then run `desyium doctor --json` if the compiler reports a stale runtime. Never patch generated runtime files by hand. Every line, rail, guide, path, grid, or patterned primitive that approaches a connection declares whether it continues, hands off, fades, converges, or intentionally stops. A flush connection rejects an intentional stop at the boundary. Mounted proof audits masks and overflow on painted descendants, not only the background owner.

For a new website, compile against the intended empty target. The first packet permits only Desyium bootstrap, brief, moodboard, brand, and theme authority. Compile again after initialization before authoring UI source.

Do not manually substitute a shorter workflow. Ordinary prompts such as "fix this button," "change the hero," "remove this block," "add a pricing page," "connect these sections," or "add GSAP motion" all require the packet.

## Standard operation

1. Locate the frontend root containing `desyium.config.json`.
2. Inspect branch/status and create a scoped branch before repository edits when safe.
3. Run `desyium resume --json --no-write` for read-only inspection. Use ordinary `resume` only when refreshing `.desyium/resume.json` is an intended mutation.
4. Run `desyium architecture show --json` when host boundaries are unclear.
5. Inspect the entity through `list`, `info`, `show`, or the entity-specific show command.
6. Inspect project selection and generated public exports.
7. Perform one entity-scoped mutation.
8. Run the entity check, `desyium doctor` when integration changed, and a build only when generated or compiled source changed.
9. Report authored files, generated files, command, proof, and recovery point.

## Visible execution contract

For every mutating Desyium or website operation, expose this compact record before writing:

```yaml
DESYIUM OPERATION:
  status:
  operation_id:
  artifact:
  owners: [{id, public_export, evidence}]
  allowed_files: []
  cli_mutations: []
  source_mutation:
  proof: []
  recovery:
  blockers: []
```

For read-only work, show the owner, authority, and read command when they materially answer the request. Do not dump the full packet unless the user asks.

Use the project package command (`npx desyium`, `yarn desyium`, or the installed binary) rather than a source checkout unless developing Desyium itself.

## Ownership laws

- Canonical CSS is generator-owned. Do not edit it in a consumer.
- Generated `src/desyium` files are generator-owned. Change selection, registry, config, or project-owned extensions, then sync.
- Page and block code imports public `System*` exports, never provider internals.
- Flush proof covers the semantic seam and every connection-owned paint edge or primitive terminal. The shared host must equal the exact union of both owners. Audit root pseudo paint, painted descendants, masks, overflow clipping, lines, rails, paths, grids, and full-width decorative paint that approaches the join. A seam-only pass cannot establish continuity.
- Search by job before creating a record.
- A reference catalogue record is not installed execution truth.
- Project records remain project-owned until deliberately promoted.
- `remove` deselects a project dependency. It does not delete the global registry record.
- There is no generic destructive delete. If an entity lacks an explicit remove command, inspect ownership and use the documented project-owned lifecycle. Never delete generated or registry data by guesswork.

## CRUD vocabulary

- Create: scaffold or create a project artifact through the entity command.
- Read: list, info, show, resume, architecture, context, audit, or check.
- Update: edit the project-owned source record or rerun the owning planner, then validate and sync. Do not patch generated output.
- Remove: use an explicit Desyium remove/deselect command when available. For unsupported destructive deletion, stop and report the gap.

## Reuse result

Before custom implementation, return:

```yaml
job:
catalogue_matches:
project_matches:
selected_owner:
public_export:
gap: null
```

Failed lookup means extend the correct registry scope, not reconstruct the behavior in a page.

Use `scripts/resolve_reuse.py` before custom UI, primitive, block, or motion source. It searches the actual CLI catalogue by the complete need and normalized semantic terms, prioritizes the entity family named by the request, ranks only returned records, reports project selection and public export, and returns an explicit gap when nothing matches. Pass `--kind` when the caller has already classified the entity family; that explicit route is stronger than inferred intent.
