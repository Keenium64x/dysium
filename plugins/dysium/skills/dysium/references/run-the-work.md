# Running the work

## Stations

A work plan is a row of stations, each planning, building or checking. Every station runs in four steps, and a station that skipped one does not close:

- `desyium plan intent`: what this station will do here, written before doing it
- `desyium plan approach`: how, what it touches, and checks a later reader can really run
- `desyium plan evaluate`, then `desyium plan review`: argue against it, then say what was seen against each check
- `desyium plan complete`: evidence that names the station's exit condition, the rules it kept (`--applied-invariant`, `--rejection-check`) and the four answers (`--answer-satisfies`, `--answer-shortfall`, `--answer-fails-against`, `--answer-next-worth`)

A station that needs the person's eye is decided for now with `plan provisional` while the work carries on, and those decisions are shown together at the end.

A failed proof is not argued away: `--evidence-override` quotes the failure and names the open issue that holds it (`--waive-issue`). A blocker is an order: run the station it names, or put it off with `--defer-blocker <station>=<leg>` to a later leg that runs it.

## Everything that is ready, at once

`desyium plan ready` lists every station that can run now in every ledger, every leg that may open for planning, and every question that can be sent out. Planning comes first. Checks run beside the work and hold only the final judgement. When a check finds something planning should have settled, record it with `desyium plan miss` and settle it back there, rather than redesigning inside the check.

A campaign is several legs. Every leg may plan at once; a leg builds after the legs it stands on. A missing foundation is an earlier leg, never a smaller request.

## Questions in their own session

Large planning questions can each run as their own session: `desyium question ask` writes the packet, `desyium question dispatch <work> --execute` starts every ready one in the background, `desyium question ready <work>` shows what came back. The session that sends a question does not answer it. Ask the person before starting sessions they did not ask for.

## Problems and improvements

- Something went wrong: `desyium issue list`, then `desyium issue report`. Add evidence to an existing one rather than filing it twice. `--shared` is for a defect in Dysium itself.
- Dysium could have saved time, planned better or been used more fully: `desyium improve propose`. The final judgement of a work plan asks for `--improvement <id>`, or `--improvement-scan` saying what was compared and why nothing would have helped.

The Dysium Projects tools (`desyium project mcp`) hold the same records for an agent: start, open and list projects, read a brief, report and settle problems and improvements.

## Where things are kept

Each project has `.desyium` beside its code: the work, the proofs and a pointer to its plan. The published plan is in the project's own planning folder, by default under `~/.desyium/projects/<id>`. `DYSIUM.md` and `DYSIUM-tree.html` are pages drawn from them; a command rewrites them, nobody edits them. The tree is drawn page first: the project, each page, what is on it in order of what matters most, then the part chosen for each.

Work is named `<project prefix>-<subject>-<yyyymmdd>`. Declare the prefix once in `.desyium/naming.json`, or leave the name out and Dysium gives one.

## Is this installation sound

`desyium doctor --system` checks that what is installed is one system: one program, project hooks that start it, one copy of each skill. `desyium version` says which one is running.

## Changing Dysium itself

Open `desyium overview whole --open` first: every command, catalogue and rule, and what each is joined to. Then `desyium find "<the need>"` names what already owns it; extend that, never build a second one beside it. `npm run check` fails when a part stops being joined or goes missing, so a part is retired by name, never dropped.
