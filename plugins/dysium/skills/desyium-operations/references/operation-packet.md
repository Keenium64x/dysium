# Website Operation Packet

Read this reference when the compiler blocks, when a new Desyium owner is required, or when reviewing the packet contract.

## Station chain

| Station | Responsibility | Input | Output | Handoff |
|---|---|---|---|---|
| Request compiler | Classify the natural-language operation and artifact family. | Current user request and optional explicit route. | Mutation verb, family, exact-correction boundary. | Work plan router. |
| Work plan router | Decide whether the request is one edit or a station sequence, and authorize exactly one station of it. | Request text, classified family and verb, `--work`, `--station`, `--plan-choice`, `--single-station`, work ledger. | Routed plan, the full station sequence still owed, a second reading of the request when one exists, the authorized station and its principle route, or an ordering blocker. | Project restorer. |
| Project restorer | Restore current integration and host boundaries. | Frontend root. | Resume state, architecture, preserved boundaries. | Owner resolver. |
| Owner resolver | Find the active theme and complete reusable owner set. | Classified need, Desyium config, catalogue, generated exports. | Theme authority, required owners, public exports, or exact gap. | Transaction planner. |
| Transaction planner | Bound the change to supported CLI operations and project files. | Owner result, target, allowed files, generated boundary. | Reads, mutations, laws, blockers. | Proof planner. |
| Proof planner | Choose the smallest evidence that can disprove the changed contract. | Family, risk, files, subjectivity, backend need. | Focused checks and excluded broad suites. | Recovery station. |
| Recovery station | Prevent overlapping edits and provide path-scoped recovery. | Git root, dirty paths, allowed files, optional matching operation ID. | Branch, overlap result, safe exact continuation, stage paths, commit policy. | Mutation executor. |

The compiler performs every station except mutation execution. It is deliberately read-only.

For a recovery mutation, `--baseline` identifies the accepted Git source. The compiler verifies and fingerprints it. Recovery may restore only the declared project files and does not use missing-owner logic to relabel accepted source as new invention.

## Ready packet

A ready packet proves:

- the project can resume or is an explicit new-site bootstrap;
- the architecture boundary is known;
- the active theme owns fonts, semantic colors, component presets, primitive policy, block policy, motion, responsive behavior, and prohibitions;
- every matching Desyium owner exists, or a reviewed gap explicitly authorizes a new owner transaction;
- every explicit `--owner` belongs to the routed family, is selected when required, and has a verified public export;
- selected components and blocks have a real generated `System*` export;
- allowed source files are exact project-owned paths;
- generated paths are excluded;
- proof is proportional to risk;
- dirty work does not overlap the mutation;
- the request is a single-station correction, or an authorized work plan station names it and every earlier station is complete;
- a mutating request either matches a work plan or has its scope declared: an owner (`--target`, `--owner`, or a recovery `--baseline`) with the exact `--file` boundary, or an explicit `--single-station`;
- only one work plan reads the request, or `--plan-choice` records which reading the user chose;
- the current principle station resolves, taken from the authorized station when a work plan is active.

Before mutation, expose `executionCapsule` as the user-visible proof of these facts. An exact continuation may cross dirty overlap only when `--continuation` matches the current packet's boundary-sensitive operation ID. Owner IDs are part of that operation ID, so changing an explicit owner requires ordinary recovery review.

## Blocked packet

Resolve the named blocker. Common responses:

- Missing active theme: complete and select a project theme before design mutation.
- Missing public export: repair selection or sync, then compile again.
- No matching owner: widen the job search. If the gap remains real, record it and compile an explicit create transaction with a target.
- Generated path listed: replace it with the owning registry, config, extension, block, page, surface, or experience source.
- Dirty overlap: isolate or reconcile that exact path before mutation.
- Unsupported removal: inspect downstream references and request exact destructive project-file scope. Do not invent a delete command.
- Principle route missing: repair the Desyium principle catalogue. Do not proceed without injected principles.
- Multi-station work plan required: the request reopens a station sequence. Open the ledger with `desyium plan work <work-id> --request "..."`, then compile each station with `--work` and `--station`. Do not collapse the plan into one edit.
- Station not authorized: earlier stations are unfinished and the blocker names them. Run them in order, closing each with `desyium plan complete` and its evidence.
- More than one work plan reads the request: the request contains two jobs, and score must not choose between them. Ask the user which they mean, or whether both are owed and in which order, then pass `--plan-choice <chosen-plan>`.
- No work plan covers this request: a mutating request matched no plan and named neither an owner nor an exact file. Add the plan to the Desyium work-plan registry with a focused regression, or, if it genuinely is one bounded edit, declare the scope by naming the owner and the exact file, or pass `--single-station`.
- Station evidence unproven: the station claims an exit condition Desyium does not prove. Do the work the station names, or record why the proof does not apply with `desyium plan complete --evidence-override "<reason>"`.
- Goal not judged: the final station will not close until the goal is judged against its `succeedsWhen` criteria with `--goal-met` or `--goal-unmet` and a `--goal-verdict`. An unmet goal closes the ledger and fails `desyium doctor` until it is resolved.
- `--work` passed with no matching plan: either this really is a single-station correction, or the request text understates what the user asked for. Re-read the request before dropping the flag.
- Motion target missing: inspect the block anatomy and pass its exact selector.
- Connection pair missing: pass both neighboring block IDs so the pair contract derives from both descriptions.
- Page contract incomplete: pass page ID, ordered block types, audience, and primary action before planning.

## New website boundary

The first packet for an empty target allows only:

1. Desyium website bootstrap.
2. Project brief.
3. Structured moodboard evidence.
4. Approved brand interpretation.
5. Complete active theme.
6. A second operation compilation.

UI source, custom components, blocks, primitives, and motion remain blocked until the second packet resolves their owners.
