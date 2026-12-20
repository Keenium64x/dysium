// =============================================================================
// region COMMAND SCOPES
// =============================================================================

// Desyium is four tools in one package, and until this file nothing said which
// one a command belonged to. Fifty-two commands across fifty-one modules, with
// a help listing grouped by how explicit a command is rather than by what it
// is for — so a router asking "what do I need right now" had a flat list to
// choose from, and every instruction competed with every other.
//
// The four, in the user's own words:
//
//   frontend   the tools to build frontends
//   project    the tool to set up and initialise projects
//   library    the tool that saves you writing code, by having the solutions
//              pre-templated so you can call on them
//   planning   the tool for planning and backend development
//
// A command belongs to exactly one. Where a command plausibly serves two, it
// is filed under the one whose absence would break it: `sync` writes frontend
// files but exists because a project has to be kept in step, so it is project.
// Guessing both ways is what produced the flat list.

// When a command is used, across the four: start a project, plan it, choose
// what it is made from, make it, check it, keep it. `holds` names the kinds of
// thing a command makes whose rules it hands over (atBuild in the principles
// catalogue), `hands` everything else it brings to the making, and `proof` the
// test that fails when it stops. lib/whole-system.mjs checks all of it.
export const STAGES = Object.freeze([
  { id: "start", title: "Start", says: "A project is registered and set up." },
  { id: "plan", title: "Plan", says: "Everything is decided in one place: the plan." },
  { id: "choose", title: "Choose", says: "What it is made from is picked from the catalogues." },
  { id: "build", title: "Make", says: "Commands write it from the plan and hand over the rules." },
  { id: "check", title: "Check", says: "What was made is measured." },
  { id: "keep", title: "Keep", says: "What was learnt goes back in." },
])

export const SCOPES = Object.freeze({
  frontend: {
    id: "frontend",
    title: "Build a frontend",
    purpose: "Describe a surface and have the system generate it: components, blocks, pages, themes, motion.",
  },
  project: {
    id: "project",
    title: "Set up and keep a project",
    purpose: "Create, initialise, migrate and verify a project, and keep its generated files in step with the registry.",
  },
  library: {
    id: "library",
    title: "Call on a pre-templated solution",
    purpose: "Find, read and select what already exists, so a solved problem is never solved twice.",
  },
  planning: {
    id: "planning",
    title: "Plan the work and the backend",
    purpose: "Turn a raw idea into a brief, a route of stations, a data model and a business-logic contract before anything is built.",
  },
})

// Every command verb, with the scope it belongs to and what it is for. The
// `for` text is written to answer "is this the one I need", because that is
// the only question a reader has at this point.
export const COMMANDS = Object.freeze([
  // ---- project -------------------------------------------------------------
  { id: "new", scope: "project", stage: "start", for: "Create a project and install it in one step." },
  { id: "create", scope: "project", stage: "start", for: "Start a project with explicit options, or scaffold a new registry record." },
  { id: "init", scope: "project", stage: "start", for: "Initialise Desyium inside a project that already exists." },
  { id: "setup", scope: "project", stage: "start", for: "Apply a preset to the current project." },
  { id: "use", scope: "project", stage: "start", for: "Switch the project to a different preset." },
  { id: "migrate", scope: "project", stage: "start", for: "Move a project onto the current canonical assets." },
  { id: "sync", scope: "project", stage: "build", for: "Regenerate every file the registry owns from the current selection." },
  { id: "doctor", scope: "project", stage: "check", for: "Check that this project's generated state matches its selection." },
  { id: "features", scope: "project", stage: "check", for: "Measure list scale, document CRUD and generated forms in this project, and record the debt it held when the rule arrived." },
  { id: "check", scope: "project", stage: "check", for: "Run the registry and release checks together." },
  { id: "registry", scope: "project", stage: "check", for: "Read, extend, promote and verify the registries themselves." },
  { id: "release", scope: "project", stage: "check", for: "Verify the package is releasable and holds nothing private, and pack it as the Claude and ChatGPT plugin." },
  { id: "version", scope: "project", stage: "start", for: "Print the installed version." },
  { id: "install", scope: "project", stage: "start", for: "Put the whole system on this machine: skills for Claude Code and Codex, the portable router, and the shared-bin config. Dry run unless --apply." },
  { id: "skills", scope: "project", stage: "start", for: "Refresh the package's skills from the authoritative copy, so the package ships one copy rather than a fourth original." },
  { id: "build", scope: "project", stage: "build", for: "Compile the project's frontend into its shipped bundle." },
  { id: "project", scope: "project", stage: "start", for: "Register a new Dysium product from its verbatim request, reopen it by ID, or list every registered product." },
  { id: "target", scope: "project", stage: "build", for: "Route the stack-free design and data contracts to a ui, data and server target (Vue, plain web, Flutter; Frappe JWT or local database) and generate them." },

  // ---- library -------------------------------------------------------------
  { id: "scope", scope: "library", stage: "choose", for: "Answer which of the four Desyiums a command belongs to, so only the part in use has to be loaded." },
  { id: "help", scope: "library", stage: "choose", for: "Print the whole command surface, grouped by how explicit each form is." },
  { id: "find", scope: "library", stage: "choose", for: "Search every registry at once for something that already solves this." },
  { id: "show", scope: "library", stage: "choose", for: "Read one record in full, whatever kind it is." },
  { id: "list", scope: "library", stage: "choose", for: "Enumerate the records of one kind, to see what the registry already holds." },
  { id: "info", scope: "library", stage: "choose", for: "Read one record of a named kind." },
  { id: "preset", scope: "library", stage: "choose", for: "Read and apply a bundled selection of records." },
  { id: "select", scope: "library", stage: "choose", for: "Record the comparison behind a decision: candidates, what lost, what it taught." },
  { id: "make", scope: "library", stage: "choose", for: "Scaffold a new record of a given kind into the project." },

  // ---- frontend ------------------------------------------------------------
  { id: "add", scope: "frontend", stage: "choose", for: "Select a component, primitive or block, and install what it needs." },
  { id: "remove", scope: "frontend", stage: "choose", for: "Deselect a record and stop generating it." },
  { id: "theme", scope: "frontend", stage: "choose", holds: ["theme"], hands: ["brand and voice", "rules"], proof: "test/one-system.test.mjs", for: "Select the active theme, or clear it." },
  { id: "brand", scope: "frontend", stage: "plan", for: "Author the approved brand authority the theme is translated from." },
  { id: "moodboard", scope: "frontend", stage: "plan", for: "Hold the reference territories a brand direction is chosen against." },
  { id: "design", scope: "frontend", stage: "choose", for: "Render every selected component in every state, for inspection before any page exists." },
  { id: "surface", scope: "frontend", stage: "choose", for: "Register a visual recipe against a selector." },
  { id: "recipe", scope: "frontend", stage: "choose", for: "Author a visual recipe in code." },
  { id: "layout", scope: "frontend", stage: "choose", for: "Read and apply a layout from the registry." },
  { id: "page", scope: "frontend", stage: "build", holds: ["page", "block", "drawing", "unit"], hands: ["the plan", "brand and voice", "theme", "blocks", "block connectors", "primitives", "experiences", "components", "features", "page patterns", "search and sharing", "rules"], proof: "test/one-system.test.mjs", for: "Make a website or app page from the plan, and hand over what it is built from." },
  { id: "form", scope: "frontend", stage: "build", holds: ["form"], hands: ["the plan", "form standard", "layouts", "components", "paper reading", "rules"], proof: "test/record-form.test.mjs", for: "Author a form from a schema and a registered layout, and read papers into it." },
  { id: "calculation", scope: "frontend", stage: "build", holds: ["calculation"], hands: ["the plan", "the doctype", "tested methods", "components", "rules"], proof: "test/calculation.test.mjs", for: "Work something out with an established method: choose it, bring it into the app with its data, and show its answer." },
  { id: "trace", scope: "frontend", stage: "build", holds: ["trace"], hands: ["the doctype", "components", "rules"], proof: "test/trace-and-reading.test.mjs", for: "Show why one thing is so: its causes, its steps, where it stands and what it touches." },
  { id: "experience", scope: "frontend", stage: "build", for: "Select motion and spatial experiences with their reduced-motion forms." },
  { id: "feature", scope: "frontend", stage: "build", for: "Compose an advanced visual feature into a surface." },
  { id: "system", scope: "frontend", stage: "build", for: "Compile and audit the generated system surface." },
  { id: "app", scope: "frontend", stage: "build", for: "Compose the application shell and its surfaces." },
  { id: "application", scope: "frontend", stage: "build", for: "Add or check an application-level capability such as the native runtime." },
  { id: "review", scope: "frontend", stage: "check", for: "Record the design acceptance evidence and the user's visual verdict." },
  { id: "audit", scope: "frontend", stage: "check", for: "Measure the built result against the acceptance checks." },

  // ---- planning ------------------------------------------------------------
  { id: "question", scope: "planning", stage: "plan", for: "Explore requirements, issue focused invocations and hold completion to independently reviewed outcomes." },
  { id: "product", scope: "planning", stage: "plan", for: "Maintain the canonical desired product map, realize evidence, compile focused contracts and recover its memory projections." },
  { id: "product-map", scope: "planning", stage: "plan", for: "Read the persistent product map through the product map command alias." },
  { id: "planning", scope: "planning", stage: "plan", for: "Classify a raw idea and surface the questions nobody has answered yet." },
  { id: "brief", scope: "planning", stage: "plan", for: "Record confirmed project truth: company, audience, purpose, dominant action." },
  { id: "plan", scope: "planning", stage: "plan", for: "Open a work plan and run its stations, one decision at a time." },
  { id: "campaign", scope: "planning", stage: "plan", for: "Route a whole-product request into legs, so a foundation gap becomes an earlier leg rather than a smaller request." },
  { id: "principles", scope: "planning", stage: "plan", for: "Resolve the invariants that apply at a station, and add new ones." },
  { id: "context", scope: "planning", stage: "plan", for: "Compile the current station into a portable context packet." },
  { id: "intent", scope: "planning", stage: "plan", for: "Author the intent contract a backend is generated from." },
  { id: "page-map", scope: "planning", stage: "plan", for: "Read the page rules over the published product map: one home page per data object, entry and use on each home, exits to the home of what a page shows from elsewhere, and a layout generated from a page node's ordered blocks" },
  { id: "architecture", scope: "planning", stage: "plan", for: "Select the architecture a feature set requires." },
  { id: "logic", scope: "planning", stage: "plan", holds: ["calculation"], hands: ["proof workbook", "rules"], proof: "test/one-system.test.mjs", for: "Author a business-logic contract: inputs, outputs, decisions, proof." },
  { id: "proof", scope: "planning", stage: "plan", for: "Record the workbook proving a rule behaves as stated." },
  { id: "frappe", scope: "planning", stage: "build", holds: ["doctype"], hands: ["the plan", "form standard", "rules"], proof: "test/one-system.test.mjs", for: "Plan and apply the Frappe app, site and doctype work." },
  { id: "integration", scope: "planning", stage: "build", for: "Plan and scaffold an external integration." },
  { id: "workflow", scope: "planning", stage: "check", for: "Report which principle stations the project currently proves." },
  { id: "resume", scope: "planning", stage: "keep", for: "Work out which station this project is actually at." },
  { id: "learn", scope: "planning", stage: "keep", for: "Record what a decision cost and what it taught." },
  { id: "issue", scope: "planning", stage: "keep", for: "Record a Dysium defect seen during project work so another agent can reproduce, claim, fix and verify it." },
  { id: "improve", scope: "planning", stage: "keep", for: "File a way Dysium could have saved time, planned better or been used more fully, while the work is under way, and carry it to built and confirmed." },
  { id: "improvement", scope: "planning", stage: "keep", for: "The same bin as improve, under its longer name, for agents that type the noun." },
  { id: "overview", scope: "planning", stage: "keep", for: "Write DYSIUM.md: the project's tree of product map, campaigns, work plans and stations, what needs the user, and which Dysium capabilities it is not using yet." },
])

const byId = new Map(COMMANDS.map((command) => [command.id, command]))

export const commandScope = (id) => byId.get(id)?.scope ?? null

export const commandsInScope = (scope) => COMMANDS.filter((command) => command.scope === scope)

// Every command classified exactly once, checked against the verbs the CLI
// actually dispatches. A command with no scope is invisible to the router; a
// scope naming a command that does not exist sends a reader to nothing.
export const validateScopes = (dispatchedVerbs) => {
  const errors = []
  const classified = new Set()
  for (const command of COMMANDS) {
    if (!SCOPES[command.scope]) errors.push(`${command.id}: unknown scope ${command.scope}`)
    if (classified.has(command.id)) errors.push(`${command.id}: classified more than once`)
    classified.add(command.id)
    if (!`${command.for ?? ""}`.trim()) errors.push(`${command.id}: no statement of what it is for, so a reader cannot tell whether it is the one they need`)
  }
  const verbs = new Set(dispatchedVerbs ?? [])
  if (verbs.size) {
    for (const verb of verbs) {
      if (!classified.has(verb)) errors.push(`${verb}: the CLI dispatches it and no scope claims it, so the router cannot route to it`)
    }
    for (const command of COMMANDS) {
      if (!verbs.has(command.id)) errors.push(`${command.id}: classified but the CLI does not dispatch it`)
    }
  }
  return errors
}

export const renderScopeReport = (scope = null) => {
  const scopes = scope ? [SCOPES[scope]].filter(Boolean) : Object.values(SCOPES)
  if (scope && !scopes.length) throw new Error(`Unknown scope: ${scope}. One of ${Object.keys(SCOPES).join(", ")}.`)
  return {
    scopes: scopes.map((entry) => ({
      ...entry,
      commands: commandsInScope(entry.id).map((command) => ({ command: `desyium ${command.id}`, for: command.for })),
    })),
    // A reader asking for one scope is told the others exist, so a wrong guess
    // is one command away from being corrected rather than a dead end.
    otherScopes: scope ? Object.values(SCOPES).filter((entry) => entry.id !== scope).map((entry) => ({ id: entry.id, title: entry.title })) : [],
  }
}

// endregion COMMAND SCOPES
