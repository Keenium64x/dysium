# Dysium

Dysium turns what somebody says they need into a plan, and the plan into code. It works beside an AI assistant (Claude or ChatGPT): the assistant thinks the plan through with the person, and Dysium's commands write the app or the website from it.

- **One plan for a product.** A system is planned from its data with the system builder: what is kept, what each person does with it, the pages they work on. A website is planned from its message with the website builder: the readers, the claims and their proof, the blocks and how each hands over to the next. A product that has both has one plan, one brand and one set of shared rules.
- **Built by command.** Pages, forms, records, document reading, traces and calculations are each made from the plan by a command. What is written by hand is the drawings and the inside of a functional unit.
- **Checked as one thing.** Everything made is held to the same rules, and the checks fail when an app goes around them.

It writes Vue, and Frappe for the records. `desyium target help` lists the other interfaces and servers it can make the same plan for. Node 20 or newer is all it needs. The command is `desyium`; `dysium` is the same program.

## Install it for an assistant

One plugin works in both. Pack it from this source:

```bash
npm run plugins
```

That writes `dist/`, with its own README for whoever you give it to:

| What | For |
|---|---|
| `dysium-plugins/` (also as a zip) | Claude Code, the Claude desktop app, ChatGPT desktop and Codex |
| `dysium-claude-web.zip` | claude.ai, as a skill |
| `dysium-chatgpt-web.zip` | ChatGPT on the web, as a plugin |

```bash
claude plugin marketplace add ./dist/dysium-plugins && claude plugin install dysium@dysium
```

```bash
codex plugin marketplace add ./dist/dysium-plugins && codex plugin add dysium@dysium
```

Nothing is published by any of this.

## Install it on its own

```bash
npm install --global @keenium86x/desyium && desyium install --apply
```

`install` puts the skills where Claude Code and Codex read them and the command where a shell finds it. Without `--apply` it only says what it would do.

## Use it

Say what you want, in your own words. The assistant follows the `dysium` skill: it saves your words, plans the product, asks only what you alone can answer, shows you the plan and builds it. By hand, the same path is:

```bash
desyium project start bakery --title "Bakery" --request-file words.txt --source-root .
desyium product blueprint method --example
desyium product blueprint fill --plan plan.json --request words.txt --dry-run
desyium product blueprint fill --plan plan.json --request words.txt
desyium build bakery
desyium overview tree --open
```

A change goes into the plan first (the `system-change` route): another `desyium product blueprint fill` with only what changes, then `desyium product blueprint work` lists the code to make, rework or remove, and `desyium product blueprint realize` records it.

## The commands that matter most

| | |
|---|---|
| `desyium plan route --request "..."` | What kind of work this is, and where it starts |
| `desyium product blueprint fill`, `ask`, `work` | Plan it, what only the person can answer, what is left |
| `desyium build <id>` | Make everything planned |
| `desyium page brief`, `desyium page make` | One page |
| `desyium form make <id>`, `desyium form make <id> --reads "<which papers>"` | A form, and one that reads papers |
| `desyium trace make`, `desyium calculation make` | What led to something, and what is worked out |
| `desyium principles for <kind>` | The rules a thing is held to |
| `desyium find "<need>"` | What already does this |
| `desyium overview tree --open`, `desyium overview whole --open` | The plan, and all of Dysium, on one page |
| `desyium check`, `desyium doctor` | Whether an app, or this installation, is sound |

`desyium help` lists every command.

## What belongs to one computer

Nothing in the package names a person, a folder or a server. What is true of one computer is in `~/.desyium/config.json`, and every entry is optional:

| Entry | What it is | Without it |
|---|---|---|
| `projectRegistry` | Where plans are kept | `~/.desyium/projects` |
| `sharedRoot` | Where problems and improvements of Dysium itself are kept | `~/.desyium/shared` |
| `methodRoot`, `methodCopies` | A person's own operating memory, read before the `dysium` skill | The skill is the route |
| `knowledgeLibrary`, `quant` | A library of books and the quantitative methods, for planning sessions | Planning goes on without them |
| `projectNames` | Product names that must never get into shared rules or a release | Nothing extra is guarded |

## Working on Dysium

`catalogue/` holds what can be picked, `lib/` the program, `assets/` what is copied into a project, `skills/` what an assistant reads. `desyium overview whole --open` shows what each part is joined to.

```bash
npm test
```

```bash
npm run check
```

`npm run check` fails when a part is joined to nothing, when a description falls behind the method, or when something private would ship. Earlier descriptions and the long vision documents are in `docs/history`.

MIT licensed.
