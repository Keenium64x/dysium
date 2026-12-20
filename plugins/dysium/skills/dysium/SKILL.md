---
name: dysium
description: Plan and build software with Dysium, from a person's own words to a working app or website. Use when someone wants a new app, system or website, wants to change or fix one that Dysium planned (the folder has .desyium, DYSIUM.md or desyium.config.json), asks for a form, page, block, record, report, trace or calculation in such a project, or asks to set up, resume or check Dysium.
---

# Dysium

Dysium turns what somebody says they need into a plan, and the plan into code. The plan is one map per product: for a system, the things it keeps, what each person does with them and the pages they work on; for a website, the message, the readers, and the blocks that carry it. Commands write the code from that map, so most of the work is thinking the plan through, not typing files.

You do the thinking and run the commands. The person describes what they want and decides what only they can decide.

Where this computer also has its own operating memory (the folder `methodRoot` names in `~/.desyium/config.json`, with a `CONTEXT_INDEX.md`), that memory comes first and this is its summary.

## Running it

Every command below is `desyium ...` (`dysium` is the same program). When the shell does not know it, run the copy that came with this skill: `node <this skill's folder>/scripts/dysium.mjs ...` with the same words after it. Node 20 or newer is all it needs.

- First time on a computer: `desyium install --apply` puts the `desyium` command in place and says if anything else is owed. It never changes a person's own instruction files.
- Where no shell can run (a chat without code), you can still plan: follow [plan-a-system.md](references/plan-a-system.md) or [plan-a-website.md](references/plan-a-website.md), write the `plan.json` they describe, and hand it over with the two commands that turn it into code.

## Start every request the same way

1. Run `desyium plan route --request "<the message, word for word>" --cwd <project folder>`. The `verdict` it prints is the route, not a suggestion.
2. Follow it:

| Verdict | What to do |
|---|---|
| `new product` or `initial product planning` | Nothing is built yet. Plan it: see below. |
| `system-change` is selected | The product is planned. Change the plan first, then build what it lists: [plan-a-system.md](references/plan-a-system.md#changing-something-that-is-planned). |
| `intake required` | The message holds several problems. Split them first with `desyium plan work --plan problem-intake`. |
| `campaign required` | It is a whole product with several legs. `desyium campaign route`, then leg by leg. |
| one plan selected | `desyium plan work --request "..." --goal "..." --succeeds-when "..."`, then its stations: [run-the-work.md](references/run-the-work.md). |
| `unrouted` | No plan fits the words. Read `desyium plan list` and name one with `--plan`. It never means the work is small. |

3. Coming back to a project: `desyium resume` and `desyium plan position` say what is decided, what is owed and what waits on the person.

## From words to a working product

```bash
desyium project start <id> --title "<name>" --request-file words.txt --source-root <folder for the code>
desyium product blueprint method --example            # a whole plan to copy the shape of (--website for a site)
desyium product blueprint fill --plan plan.json --request words.txt --dry-run --cwd <folder>
desyium product blueprint fill --plan plan.json --request words.txt --cwd <folder>
desyium build <id> --cwd <folder>                     # starts the frontend, makes every page, puts the app around them
desyium product blueprint work --cwd <folder>         # what is left, with the command for each
desyium overview tree --open --cwd <folder>           # the plan, for the person to look at
```

1. Save the person's words exactly as they said them, one sentence to a line. Each part of the plan points back at the sentence it came from.
2. Write `plan.json`. For something people keep records in, read [plan-a-system.md](references/plan-a-system.md). For something that has to convince or inform a reader, read [plan-a-website.md](references/plan-a-website.md). A product that is both has one plan with one set of people, one brand and one set of shared rules.
3. Fill in everything you can reason out and mark it `"basis": "assumed"`. Ask the person only what `desyium product blueprint ask` lists, all of it at once. Nothing may stay blank.
4. Run the fill with `--dry-run` until it says it is publishable, then without. Open the tree for the person and say which parts are assumed.
5. Build by command, data first, then the functional units, then the pages: [build-by-command.md](references/build-by-command.md).
6. Look at the result running, on a desktop and on a phone, before calling it done.

## Rules that hold everywhere

- **The plan is the only record.** Never keep planning in a file beside it, and never change code for something the plan does not mark. A change goes into the plan, and the plan says which files to rework or remove.
- **Make it, do not write it.** Pages, forms, document reading, traces, calculations and records each have a command. Hand-written work is limited to what a command says is left: drawings, and the inside of a unit.
- **Use what exists.** Interface parts come from `@/desyium`. Before inventing one, `desyium find "<the need>"`; before any new kind of record or check, the same.
- **Read the rules a command hands you.** Everything that makes something prints the brand and the rules that thing is held to. `desyium principles for <page|block|drawing|unit|form|trace|doctype|calculation|theme>` prints them again.
- **Run every station, or record why not.** A check that fails is a finding, not an obstacle to argue away.
- **An assumption is never reported as the person's decision.**
- **When Dysium itself could have been better**, file it: `desyium improve propose --kind <time|planning|quality|reuse|coverage|correctness> --summary "..." --saves "..." --where "..." --evidence "..."`.

## Before you report back

Lead with what now works that did not work before. Then what is assumed, what is left, and what only the person can answer. After any turn that changed the plan, open the tree with `desyium overview tree --open` and name the part you worked on. A passing check is a passing check; say separately what you think of the result.

## The rest, when you need it

- [plan-a-system.md](references/plan-a-system.md): the system builder, step by step, and changing a planned system
- [plan-a-website.md](references/plan-a-website.md): the website builder, from the message to the blocks
- [build-by-command.md](references/build-by-command.md): pages, forms, reading papers, traces, calculations, records, and the checks on them
- [run-the-work.md](references/run-the-work.md): work plans, campaigns, parallel work, questions, problems and improvements, names
- the `desyium-operations` skill: one component, theme, block, primitive or registry entry at a time, and every command Dysium has
