# Work plans and campaigns, in detail

The `dysium` skill's `run-the-work.md` is the short form.

## Mandatory goal and work plan for multi-station requests

Most real requests are not one edit. "The theme is bad", "delete this and rebuild it", "build me a site", "add a section", "give me a dashboard", "it's slow on mobile", "nobody can find us on Google" each reopen a sequence of stations: planning first, then building, with checks running beside the work. Route the request before compiling anything:

```bash
desyium plan route --request "<current user request>"
```

The verdict is one of four, and each has a different obligation.

`campaign required` means the request needs the product built or rebuilt, and the plan named under `selected` is one leg of it. The response carries a `campaign` object with every leg, the station each was pulled in for, and the total station count. Running the selected plan alone would answer part of the request and report it done, which is the failure this verdict exists to prevent. Route it with `desyium campaign route` and follow the campaign section below.

`single-station correction` means the request is one exact edit and the operation packet is the only gate.

A non-empty `ambiguous` list means the request reads as more than one plan, and it is not yours to resolve by picking the stronger match. "The theme is bad, delete it and start over" is both a theme correction and a rebuild; executing the higher score drops half of what was asked. Ask the user which they mean, or whether both are owed and in which order, then pass `--plan-choice <chosen-plan>` when compiling.

`multi-station work plan required` means source mutation is forbidden until a work ledger exists. Opening one requires a goal, not just the request:

```bash
desyium plan work [<work-id>] --request "<current user request>" \
  --goal "<what must be true when this is done>" \
  --succeeds-when "<criterion>; <criterion>" \
  [--audience "<who this is for>"] [--fails-if "..."] [--out-of-scope "..."]
desyium plan open                              # every ledger in this project, its next station, its goal
desyium plan station <work-id>                 # authorized station + its resolved principles
desyium plan complete <work-id> --evidence "<how the exit condition was met>" [--gate-confirmed]
```

A request is what the user said; a goal is what must be true afterwards. Write the goal from the need behind the request, and write `--succeeds-when` criteria that can be judged true or false by looking at the result, not by looking at the commands that ran. The final station will not close until you judge the goal against those criteria and pass `--goal-met` or `--goal-unmet` with a `--goal-verdict`. An unmet goal is a legitimate close, and it fails `desyium doctor` until it is resolved: stations that all ran while the goal went unmet is exactly the failure the goal exists to catch.

Plan first, then build, and work everything that is ready at once. Each station is a `plan`, `build` or `check` station. A check waits for what it checks and holds only the final goal station, so run it in the background and keep working. `desyium plan ready` lists every runnable station in every ledger, every campaign leg that may open for planning (every leg plans at once; a leg's build and check stations wait for the legs it builds on), and every question work with a dispatch set; `desyium question dispatch <work> --execute` starts that set in the background. When a check finds something planning should have decided, do not redesign inside the check: record it with `desyium plan miss <work> --station <check> --missed-by <plan station> --finding "..."` and settle it at that planning station; the goal close then cites the improvement that would make planning catch it.

`desyium plan station` refuses a station whose unsettled planning or building predecessors are unfinished and names them, and returns that station's own principle invariants and rejection conditions, so each step is built under its own rules rather than the artifact family's. A station whose `gate` is `user-inspection` cannot be self-certified: show the work, get the user's verdict, then pass `--gate-confirmed`. No station closes without `--evidence` naming how its exit condition was met, and evidence is cross-checked against what Desyium can actually prove: a station whose principle station the project fails will not close on a typed sentence. Where the proof genuinely does not apply, `--evidence-override "<quoting the failure>"` records that as a decision on the station, and it must cite the open issue recording the failure with `--waive-issue <DYS-… or ISS-… id>`, so the waiver lapses when that issue is fixed. A `blocked by` fact is never waived: run the station it names, or defer it with `--defer-blocker <station>=<later leg plan id>` to a later, unfinished leg of the same campaign whose plan runs it.

Compile each station's own operation packet with `--work <work-id> --station <station-id>`. The compiler routes the plan itself, so a mutating request that opens more than one station is `status: blocked` until the named station is authorized. `desyium doctor` and `desyium resume` both report every open ledger, its next station, and any goal judged unmet, so unfinished work stays visible instead of being silently abandoned after the first step. `desyium resume` reports the open ledger's next station as the next valid station, so a resumed session continues the plan rather than re-deriving one from artifacts.

Leave the work id out and Dysium names it `<project prefix>-<subject>-<yyyymmdd>` (pass `--subject`); a typed new id that breaks that scheme is refused with the name to use. Declare the prefix once in `.desyium/naming.json`.

Planning tree shape. The tree is page first: the project, then each page as a branch (what it is the home of, what it takes entry for, what it is used for), then its blocks in the order of what matters most, then the representation or component chosen for each with the alternatives it beat; whatever is stored or done but on no page hangs on a 'Not yet on a page' branch. Pages are nodes directly under the product root, never under delivery splits (public site, reference app); a block's representation is recorded on its owner node, or on the page with data flow block:<block id>. `desyium page-map check` and the workspace Pages view read it; DYSIUM.md opens with it.

Before designing any record, view, command or check, find what already owns it: `desyium find <the need in a few words>` lists Dysium's owners first (catalogue/owners.json: the product map, the workspace and its Project map, the registry, ledgers, page rules, layouts, forms and the rest), and `references/commands.md` lists every command, generated from the CLI's help. Extend the owner it names; never build a second one beside it. A separate system map and a hand-rendered tree page were both built because no guide named the product map's or the workspace's owner. Stations that choose how a need is met (problem-intake solution-options, system-repair authored-contract) close only with `--existing-owner <id>` or `--no-existing-owner "<what was searched, why none fits>"`.

Use the whole of Dysium rather than the part that seems to apply. Run every station the plan names; a station, check or plan judged unnecessary is still run, or its skip is recorded with a reason. While building, whenever Dysium could have saved time, planned better, been reused or been used more fully, file it at once: `desyium improve propose --kind <time|planning|quality|reuse|coverage|correctness> --summary ... --saves ... --where ... --evidence ...` (`--shared` when Dysium itself should change; `desyium improve list` first, since a near-duplicate is refused with its id). The goal verdict will not close without `--improvement <id>` for each filed improvement or `--improvement-scan` naming which Dysium capabilities the work leaned on or skipped and why none would have helped. `desyium overview` writes the planning root's `DYSIUM.md`: what waits on the user, the planning tree (purpose, capabilities, requirements) with every open assumption, then campaigns, ledgers and stations, and which Dysium capabilities the project is not using; state-changing commands keep it current, and `desyium resume` prints its coverage. Planning tree. Every planning root's `DYSIUM.md` opens with the planning tree: what the product is meant to do, from its purpose down to each capability and requirement, built from the published product map (or, until one is published, from the question maps, with the map named as the first leg owed). Every branch says what is decided, what is inherited, what genuinely does not apply, and what is still assumed; a contract area marked not applicable for a deferring reason (later, not restated, reconciled, to be decided) counts as assumed. The section after it, "Assumptions still open", lists every open assumption with where it sits and what decides it: deferred areas, open map decisions, unresolved questions, deferred requirements and provisional stations. Planning first means deciding a branch's open assumptions before building that branch. Whenever a turn changes planning records, end the reply by handing the user the tree: `desyium overview tree --open` refreshes it and opens it in Chrome (a link opens the default browser, so a link alone is never the hand-over), then give its path, quoting the branch worked on, and listing its open assumptions; the Stop hook sends the session back once if the page was not opened during the turn or the reply does not name `DYSIUM-tree.html`, the Dysium workspace's own view of that project (its Project map: capability nodes and connectors to pan, zoom and open, with the Work and Problems views), exported by the workspace and refreshed in the background when the map or ledgers change; it is never rendered separately. Build features by default. Three Dysium build features run in every project unless a reason is recorded, and `desyium check` fails when new work skips them. Lists built for scale: every collection a surface shows is named with its realistic maximum at the planning station (at least 100 rows for anything people add to), and every collection that can pass 12 rows is rendered with the operational-list components (SystemFilterBar or SystemSearchField to find, SystemPagination to page); a list that cannot grow declares `data-desyium-max="<n>"`. Create, read, update and delete on every document: `desyium form admin scaffold` gives full CRUD for every DocType, and a document that must not be deleted or changed records what replaces the operation in `.desyium/crud.json`. Forms from the generator: `desyium form scaffold` builds each form, and a form built by hand records why in `.desyium/forms/exemptions.json`. `desyium features` prints the measurement. Debt a project held when the rule reached it is recorded by name with `desyium features baseline --write --because "..."`; anything not in that record fails, and a rewrite can only retire entries. `DYSIUM.md` shows each feature as not in use until its debt is paid. System planning is the system builder, inside the persistent product map and never beside it. A system (anything with stored records, and a website's pages and global layer too) is planned as a system blueprint in `<authorityRoot>/.desyium/product-map` (blueprint method revision 2, `catalogue/blueprint-method/2.json`, principle route `system-builder`): the description fills the map; the global layer; the data (doctypes, schemas, logic); each main doctype's seven data stations from the standard response lists; functional units named for the value they add, owning every station answer; gaps assumed (owed review, never the user's verdict) or asked; the flow relatedness matrix, computed; categories; pages under the single source of truth rule; navigation in clicks; every page designed; then built with the generators, data first, then units, then pages. The `application-architecture` plan runs exactly those steps as stations (description, global-layer, data-structure, data-stations, functional-units, gaps-and-assumptions, flow-relatedness, category-tree, page-selection, navigation, page-design, data-build, unit-build, page-assembly, system-proof), each naming its `systemStep`, and a station closes only when the published system blueprint shows its step done; a build station only when every element of its stage is realised at its current contract. Every fill compiles the system into the map's nodes (`doctype.<id>`, `unit.<id>`, `page.<id>`, `lib/system-compile.mjs`) with their contracts, components chosen from the station responses against the alternatives they beat, and `sys:` edges, so realization records, `product impact`, `page-map check` (one home per kind of information; what a page only shows is read-only and exits to its home), `DYSIUM.md`, project memory and the workspace all read one tree. The code realising each element is stored on the tree: `desyium product blueprint realize --element <doctypes.x|units.x|pages.x> --files a,b`. A later change is the `system-change` plan: change the tree in one fill (`remove: true` takes an element out), and everything that depended on it follows (its stations leave units, exits and entries go, pages drop it, requirements are re-landed or excluded with the reason, its node retires); the fill reports `changes.nodes`, `changes.followed` and `changes.code` (the files of every changed or retired element); `product blueprint work` then lists rework (an element built at an older contract), build, and removal (a retired element whose files are still recorded), and `realize --removed` closes a removal. Never change code for an element the tree does not mark. A map planned before the system builder (feature nodes, the 13-stage blueprint's answers) is replanned with one system fill against the words it was planned from (`--request words.txt --source-id <its source>`): the plan adds `replaces`, naming for every active old node the system elements that now carry it (`"page-pos": ["pages.pos", "units.sell", "doctypes.sale"]`) or why it is retired (`{"retire": "<reason>"}`); the fill refuses a node left unaccounted for, retires each old node with its successors, lands every sentence again on the system, supersedes the old requirements and the old method's answers (each naming what now carries it), and carries requirements from other words to the successor nodes; `changes.replaced` lists each. Existing code is then recorded on the new elements with `product blueprint realize --status partial` so `product blueprint work` lists what to rework (`test/system-replan.test.mjs`). `DYSIUM.md` is a text projection of the published map and the ledgers; `DYSIUM-tree.html` is the Dysium workspace scoped to the project (`desyium overview tree` writes it now; for a system map it is the system builder page: the step rail with the System tree first, each step on its own panel), and the same workspace across projects is `desyium product workspace`. At the end of any turn that changed planning, hand the user `DYSIUM-tree.html` and quote the branch worked on with its open assumptions.

Do not invent a station order in prose. `desyium plan list` is the registry of plans; a mutating request that matches no plan is `status: blocked` with a named coverage gap, and the gap is a Desyium plan to add with a focused regression, not a reason to improvise. Only two things clear it: naming the owner (`--target`, `--owner`, or a recovery `--baseline`) together with the exact `--file` boundary, which declares the scope as one station on the evidence, or `--single-station` when you are asserting that yourself.

A request to repair the system itself routes like any other. `system-repair` is a plan, not an exemption: reproduce the failure, read the authored contract to decide whether the expectation or the mechanism is wrong, establish every copy that must change before changing one, extend coverage so the defect cannot return silently, prove parity by checksum, and prove a cold start now reaches a correct first station. Fixing the build path is not exempt from the discipline the build path imposes.


## Mandatory campaign for whole-product requests

A work plan is one leg of a route, not the route. "Redo the entire website", "build
out what the project originally needed", "set this up properly" each need more legs
than any single plan holds, and routing them to the best-matching plan is how a
whole-product request came to be answered by a fraction of itself and reported done.

Route the campaign before opening any ledger:

```bash
desyium campaign route --request "<current user request>"      # read-only: the whole route
desyium campaign create <id> --request "..." --goal "..." --succeeds-when "..."
desyium campaign map <id>                                      # the route as a readable document
desyium campaign intent <id> --leg <plan-id> --intent "<exactly how this leg will be carried out>"
desyium campaign start <id> --leg <plan-id> --work <work-id>
desyium campaign complete <id> --leg <plan-id>
```

A campaign is only opened for a product-scoped request. Every work plan declares `scope`: `product` builds or rebuilds the product itself (`new-website`, `full-redesign`, `application-architecture`, `website-architecture`, `operational-surface`), while `bounded` does one job on a product that already exists. A bounded plan is never gap-filled, because expanding it would turn "add a screen reader label to the nav" into a five-leg rebuild and "the theme is bad" into a full redesign. `desyium plan route` reports `campaign required` only when the route pulls in a product leg the selected plan does not itself provide, so a bounded correction stays one plan. An explicit `--plan <id,id>` is always honoured: that caller has already decided.

Five rules make this different from running plans by hand.

**Scope is never reduced to fit the foundation.** A campaign claims every station in
`PRODUCTION_STATIONS`, and `campaign route` reports `uncovered` for any it cannot
reach. A missing foundation makes the foundation an *earlier leg*, never a smaller
request: if the features were asked for but the design system does not exist, the
brand leg is added ahead of them and the features stay owed. An `uncovered` station
is a hole in the route to report, not a step to drop.

**A deferred leg keeps its method in writing.** `campaign start` refuses a leg with
no recorded intent and tells you to write one. The intent is *how* that leg will be
carried out, recorded while the reasoning is fresh, so a leg waiting behind the
foundation is not reinvented when it finally opens. This is the difference between
deferring work and forgetting it.

**Foundation first, enforced.** Legs are ordered by the last production station each
is responsible for, so the data model precedes the pages that read from it and the
theme precedes the blocks that consume it. `campaign start` refuses a leg whose
predecessors are unfinished and names them.

**The request does not have to name what it needs.** Legs are gap-filled by
remaining station coverage, not by keyword match, because a request that says what
an app should *do* still needs a data model and will never use the word
architecture. "Users can track submissions and get notified when a review lands"
pulls in `application-architecture` (the system builder) for `system-builder`, or `website-architecture` (the website builder) when the product is a website,
`business-logic` and `frappe-backend` on coverage alone. Asking the words to carry the architecture is
what routed an application build into a website plan.

`desyium campaign map <id>` renders the whole route as a document: what was asked,
what must be true when it is done, each leg with the stations it owns, why it was
pulled in, its stated method, and where the user's verdict is required. Write it
into project memory so the plan survives the session that made it. `desyium doctor`
fails on a campaign with a hole or a next leg with no method, and `desyium resume`
reports open campaigns ahead of individual ledgers, so the route outranks the leg.

