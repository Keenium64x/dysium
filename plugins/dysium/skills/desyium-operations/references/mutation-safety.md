# Mutation Safety

## Preflight

1. Compile the current request with `scripts/compile_operation.py`.
2. Stop if the packet is blocked.
3. Show the packet's `executionCapsule` as `DESYIUM OPERATION` before writing.
4. Resolve the frontend root.
5. Record branch and short status.
6. Create a scoped task branch before edits when safe.
7. Inspect `desyium.config.json`, `.desyium/resume.json`, entity source, and generated/custom boundaries.
8. List and show every required entity.
   When inspection has resolved exact owners, pass each one with repeated `--owner`; do not rely on ambiguous event or preservation wording.
9. Use only the packet's `allowedProjectFiles` as the edit boundary.

Pass `--continuation <operationId>` only when recompiling the exact same active operation after Codex has edited its authorized files. Changed requests or boundaries must go through ordinary dirty-overlap review.

Stop if the worktree cannot safely isolate the task.

## Generated boundaries

Do not directly edit canonical generated CSS, generated `src/desyium` files, installed provider source owned by its generator, or compiled application assets.

Change the owning config, project registry record, project extension source, page blueprint, theme, recipe, surface, or experience, then regenerate.

## Update sequence

```text
show current entity
→ edit project-owned source
→ entity check
→ registry check when registry changed
→ sync when selections/generated routes changed
→ doctor when integration changed
→ focused mounted proof
→ build when compiled output changed
```

## Remove sequence

1. Confirm whether the command deselects, unregisters, or deletes.
2. Resolve references and downstream consumers.
3. Make a recovery point.
4. Use the explicit remove command if one exists.
5. Regenerate and run focused proof.

Never interpret `remove component|primitive|block` as deletion from the global catalogue. Never manually delete a generated copy as a substitute for deselection.

## Validation policy

- Author regression tests after the owning logic or contract works. Use one focused test while building only to answer a specific question, then leave it dormant until the cohesive validation station.
- Do not rerun passing focused tests, `doctor`, builds, registry checks, release checks, or the full package suite after each small mutation. Accumulate them for one planned integration pass.
- Entity check for one artifact.
- Registry check for registry changes.
- Doctor for project integration or generated-route changes.
- Focused DOM or lifecycle proof for behavior.
- Build for compiled/generated source or dependencies.
- Full package tests and release check only once at the cohesive validation station for Desyium package development or publication, unless a concrete shared-contract risk requires an earlier broad run.

Tests protect accepted behavior or objective contracts. Rewrite stale tests that enforce a rejected design only when the task authorizes that contract change.

## CLI refusal boundaries

- Reference themes require deliberate `--reference-ok` selection.
- Page planning consumes comma-separated block-type IDs, not executable block IDs.
- Provider-backed component selection may be valid before provider files are installed. Treat a later `doctor` missing-source failure as an incomplete install, not a catalogue failure.
- Unsupported `remove` forms do not authorize manual deletion. Resolve project-owned references and use exact file mutation only with a recovery point and explicit destructive scope.
- Project registry drafts can exist beside valid built-ins. Do not report them as executable merely because `registry check` accepts the catalogue shape. Inspect status, TODO markers, implementation source, project selection, and public export.
