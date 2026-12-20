# Planning a system: the system builder

A system is the structure around data: anything people keep records in, work on and look things up in. The plan is filled in one go with `desyium product blueprint fill`, kept in the product map, and read by every command that builds.

`desyium product blueprint method` prints the method as Dysium holds it, with every answer a station can have. `desyium product blueprint method --example` prints a whole plan and the words it came from. Start from that shape.

## The steps

1. **Description.** The person's words, one sentence to a line. Every sentence lands somewhere in the plan (`"from": [2, 5]`), or the plan says in `context` why it does not.
2. **Global layer** (`globals`). Brand, interface, components, forms, routing, layout, typography, search and phone use, decided once for the whole product.
3. **Data** (`doctypes`). Each kind of thing that is kept: its fields, its logic, and how it relates to the others.
4. **Data stations** (`stations` on each main doctype). Seven questions, each answered from the standard list: how it is created, viewed, managed, used, how its state and its type are handled, and who may do it.
5. **Functional units** (`units`). Named for the value they add, never for the record they touch. Every station answer belongs to a unit, with its flow, its entries and exits, and the people who use it.
6. **Unit exploration** (`exploration` on each unit). See below. This is where most of the thinking is.
7. **Gaps and assumptions.** Reason a gap out and mark it assumed, or ask. Never leave it blank.
8. **Flow relatedness, categories, pages, navigation.** Worked out from the units. Look at the proposal, then accept it with a fill of `{"reason": "...", "organise": true}`, or write your own.
9. **Page design.** Every page, at every level, before anything is built.
10. **Build.** Data first, then units, then pages.

## Exploring a unit

A unit is not designed until it has been explored and settled, because the facts of its use decide its interface:

- **Why it exists**: what sets it off, what happens today without it, what success looks like and the number that says so.
- **Each person's reality**: how often, where, on what device, in what posture and state of mind, with what skill, wanting what (in bad faith too), interrupted by what.
- **The loop**: each step, what the person does, what they see, how many taps.
- **What breaks it**: interrupted, a mistake, missing data, no connection, two people at once, the first time. Each handled, or said not to apply and why.
- **Misuse**: how, by whom, at what cost, what catches it, and who sees the catch. Never only the person who would do it.
- **Consequences**: what it writes, who reads that, what happens when it is wrong.
- **Decisions**: each naming the facts that force it and the alternatives it beat.

Then somebody other than the planner challenges it: a rushed user, one acting in bad faith, the person who reads the result. Change what they find, and challenge again, until a round finds nothing new. Record each round; the planner's own round does not count.

## Pages

- One home per kind of information. What a page shows from elsewhere is read-only and leads to its home.
- Placed by the thing worked on, not by the act. At most five at the top for anyone; the rest say `"level": "secondary"`.
- An act that changes something kept on another page is a tab there. What the system works out sits beside the decision it serves.
- A likely next step costs as few clicks as possible: the same page first, then a button, then going there by itself.

## What the system works out

Anything worked out rather than looked up (a forecast, how much to order, a roster, a route, a price, a risk) is done by an established method, chosen while the unit is planned: `desyium calculation choose "<the need>"` shortlists them and says which data each takes. Put the method on the unit as `worksOut`, and the fields it reads in the plan's data.

## Publishing

`fill --dry-run` says what is missing, what it assumed and what would change. Without it, the fill publishes the next revision. Review is owed and runs in the background: `desyium product blueprint review`. Do not run rounds of question ledgers beside this.

## Changing something that is planned

Every change and removal goes through the plan first, even a small one:

1. Fill only what changes: an existing id is changed, a new id is added, `"remove": true` takes one out.
2. What depended on it follows by itself. The fill reports `changes.followed` and `changes.code`, the files of everything touched.
3. `desyium product blueprint work` lists what to rework, build and remove, with the command for each.
4. When the code of an element is done, record it: `desyium product blueprint realize --element <units.x> --files a,b`. When a removed element's files are gone: `--removed`.

The `system-change` work plan runs these as stations when the change is more than one step.

## A product that exists and was never planned

Plan it from what it does now and what the person says about it, then record the code it already has with `desyium product blueprint realize --status partial`. `product blueprint work` then lists what differs. A map planned the older way is replanned in one fill whose `replaces` names, for every old node, what now carries it or why it is retired; `desyium product blueprint upgrade` says what is owed.
