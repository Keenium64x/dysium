# Building by command

The plan is the schema and Dysium writes the code. A change is made in the plan and the thing is made again, so hand edits stay in the two places meant for them: `src/drawings` and the inside of a unit in `src/units`.

Every command that makes something prints the brand and the rules that thing is held to. Read them. `desyium principles for <kind>` prints them again before you edit by hand.

| To make | Command |
|---|---|
| Everything planned, in order | `desyium build <id>`. In a folder with no code it starts the frontend first. |
| One page, site or app | `desyium page brief <page>`, then `desyium page make <page>` |
| The app around the pages | `desyium app emit <id>`: router, navigation, search details |
| The records | `desyium frappe scaffold <id> --app-path <app>`: doctypes from the plan |
| A form | `desyium form make <id> --plan`, or `--doctype "<Name>"` |
| A form that reads papers | `desyium form make <id> --reads "<which papers>"` |
| What led to something | `desyium trace make <id> --doctype "<Name>"` |
| Something worked out | `desyium calculation make --plan --unit <unit>` |
| What is still owed | `desyium product blueprint work` |

**App pages.** The layout comes from the application templates. Each functional unit is started in `src/units` with its components and its rules written in the file. Finish it there.

**Forms.** One standard decides the size, columns, groups and controls, and VeeValidate checks each field's own rules. A form is not laid out by hand.

**Reading papers.** What is already printed on a receipt, invoice, delivery note, report or card is read, not typed. The generated reader puts its answers in the same form, shows where on the paper each was read, and a person saves it.

**Traces.** Anything with several causes or parts (an alert, a follow-up, a difference, an odd total, a failed run) is drawn: what led to it, what was done, where it stands, what is next and what it touches. `SystemTrace` draws one from any other source.

**Calculations.** The method comes into the app tested, and reproduces its published answers before its first own answer is shown in `SystemCalculation`.

**Controls.** Buttons, dialogs, tables, inputs and every other part are imported from `@/desyium`. Lists that can pass 12 rows get search or filters and paging. A list that cannot grow says so with `data-desyium-max="<n>"`.

**Other stacks.** The same plan can be made for another interface, data or server target: `desyium target help`.

## What checks it

`desyium check` and `desyium doctor` fail when an app holds raw buttons, dialogs, tables or inputs, a form outside the standard, a model called or a graph drawn by hand, a statistics library loaded by its own code, a list with no way through it, or a record somebody cannot create, read, change and delete. A real exception records its reason where the check says to. Debt a project held when a rule arrived is recorded once with `desyium features baseline --write --because "..."`.

None of them says whether the result is good. Open it, on a desktop and on a phone, and say so separately.
