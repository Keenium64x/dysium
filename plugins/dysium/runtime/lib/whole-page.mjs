// =============================================================================
// region THE WHOLE SYSTEM, SHOWN
// =============================================================================
//
// `desyium overview whole`: one page of Dysium as one system, drawn from the
// records the check reads (lib/whole-system.mjs), so it cannot show a join the
// check does not hold. Pick any part to see what it is joined to.

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { governing } from "./principles.mjs"
import { COMMANDS, STAGES } from "./scopes.mjs"
import { PACKAGE_ROOT, checkWholeSystem } from "./whole-system.mjs"

export const WHOLE_HTML_FILE = "DYSIUM-whole.html"
const esc = (value) => `${value ?? ""}`.replace(/[&<>"]/g, (mark) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[mark])
const read = (name) => JSON.parse(readFileSync(join(PACKAGE_ROOT, "catalogue", name), "utf8"))
const MAKES = { page: "A page", form: "A form", trace: "A trace", frappe: "A doctype", calculation: "A calculation", logic: "A business rule", theme: "The look" }
const MAKE_COMMAND = { page: "page make", form: "form make", trace: "trace make", frappe: "frappe scaffold", calculation: "calculation make", logic: "logic contract", theme: "theme" }
const KIND = { block: "each block", drawing: "each drawing", unit: "each unit", form: "the form", trace: "the trace", doctype: "the doctype", calculation: "the calculation", theme: "the theme" }
const SIDES = [
  { title: "Website", from: "from its message", steps: ["Message", "Readers", "Claims and proof", "Story", "Pages", "Blocks", "Joins", "Motion"] },
  { title: "System", from: "from its data", steps: ["People", "Doctypes", "Data stations", "Functional units", "Categories", "Pages", "Navigation"] },
]

export function renderWholePage({ check = checkWholeSystem(), date = new Date() } = {}) {
  const owners = read("owners.json"), principles = read("principles.json"), makers = COMMANDS.filter((row) => row.holds)
  const size = (file) => { if (!file.endsWith(".json")) return null; const lists = Object.values(read(file)).filter(Array.isArray); return lists.length ? Math.max(...lists.map((rows) => rows.length)) : null }
  const rulesOf = (kind) => kind === "page" ? [{ ...governing("page", principles, { when: ["website"] }), name: "a website page" }, { ...governing("page", principles, { when: ["system"] }), name: "an app page" }] : [{ ...governing(kind, principles), name: KIND[kind] }]
  const shelf = owners.catalogues.filter((row) => row.usedBy.some((command) => Object.values(MAKE_COMMAND).includes(command)))
  const desk = owners.catalogues.filter((row) => !shelf.includes(row))
  const book = (row) => { const uses = Object.keys(MAKE_COMMAND).filter((id) => row.usedBy.includes(MAKE_COMMAND[id])), count = size(row.file)
    return `<button type="button" class="book" data-part="book-${esc(row.file)}" data-joins="${uses.map((id) => `make-${id}`).join(" ")}"><b>${esc(row.file.replace(/\.json$/, "").replaceAll("-", " "))}</b>${count ? `<i>${count}</i>` : ""}<span>${esc(row.holds)}</span><small>picked by ${esc(row.chosenBy)}</small></button>` }
  const maker = (row) => { const sets = row.holds.flatMap(rulesOf), books = shelf.filter((entry) => entry.usedBy.includes(MAKE_COMMAND[row.id]))
    return `<article class="maker" data-part="make-${row.id}" data-joins="${books.map((entry) => `book-${esc(entry.file)}`).join(" ")}" tabindex="0">
      <header><h3>${MAKES[row.id]}</h3><code>desyium ${MAKE_COMMAND[row.id]}</code></header>
      <p class="hands">${row.hands.filter((hand) => hand !== "rules").map((hand) => `<span>${esc(hand)}</span>`).join("")}</p>
      ${sets.map((set) => `<details><summary>${set.follow.length} to follow, ${set.refuse.length} to refuse, for ${set.name}</summary><ul>${set.follow.map((entry) => `<li>${esc(entry.rule)}</li>`).join("")}${set.refuse.map((entry) => `<li class="refuse">${esc(entry.rule)}</li>`).join("")}</ul></details>`).join("")}
    </article>` }
  const stage = (entry) => `<section class="moment"><h3>${entry.title}</h3><p>${entry.says}</p><ul>${COMMANDS.filter((row) => row.stage === entry.id).map((row) => `<li title="${esc(row.for)}"><code>${row.id}</code> ${esc(row.for.split(/[:.;]/)[0])}</li>`).join("")}</ul></section>`
  const bad = check.errors.length
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dysium, the whole system</title><style>
:root{color-scheme:light dark;--ink:light-dark(#1b2320,#e9ede9);--soft:light-dark(#5c6862,#9fada6);--line:light-dark(#d5dcd6,#34403a);--page:light-dark(#f6f7f3,#141a17);--card:light-dark(#fff,#1c2420);--lead:light-dark(#1c5c45,#7fd0ab);--wash:light-dark(#e6f0e9,#20342b);--no:light-dark(#9b3524,#f09c88)}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font:1rem/1.5 ui-sans-serif,system-ui,"Segoe UI",sans-serif}main{max-width:88rem;margin:auto;padding:2rem clamp(1rem,3vw,3rem) 4rem;display:grid;gap:3rem}
h1{font-size:clamp(1.75rem,3vw,2.5rem);line-height:1.15;margin:0;letter-spacing:-.02em}h2{font-size:1.25rem;margin:0 0 .25rem}h3{font-size:1rem;margin:0}p{margin:0;color:var(--soft);max-width:68ch}code{font:.8125rem/1.4 ui-monospace,Consolas,monospace;color:var(--lead)}
.top{display:grid;gap:.75rem}.state{display:inline-flex;gap:.5rem;align-items:center;color:${bad ? "var(--no)" : "var(--lead)"};font-weight:600}.state::before{content:"";width:.75rem;height:.75rem;border-radius:50%;background:currentColor}
.plan{border:2px solid var(--lead);border-radius:1rem;background:var(--card);padding:1.5rem;display:grid;gap:1.25rem}.plan>header{display:grid;gap:.25rem}.shared{display:flex;flex-wrap:wrap;gap:.5rem}.shared span,.hands span{background:var(--wash);border-radius:.5rem;padding:.125rem .5rem;font-size:.875rem;color:var(--ink)}
.sides{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:1rem}.side{border-top:1px solid var(--line);padding-top:1rem}.side h3 small{font-weight:400;color:var(--soft)}.side ol{list-style:none;margin:.75rem 0 0;padding:0;display:flex;flex-wrap:wrap;gap:.25rem .25rem}.side li{font-size:.9375rem}.side li+li::before{content:"→";color:var(--soft);margin-right:.25rem}
.down{justify-self:center;color:var(--lead);font-weight:600;text-align:center}.down::after{content:"↓";display:block;font-size:1.5rem;line-height:1}.flow{display:grid;gap:1.25rem}
.makers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr));gap:1rem;align-items:start}.maker,.book{background:var(--card);border:1px solid var(--line);border-radius:.75rem;padding:1rem}.maker{display:grid;gap:.75rem;cursor:pointer}.maker header{display:flex;justify-content:space-between;gap:.5rem;align-items:baseline;flex-wrap:wrap}.hands{display:flex;flex-wrap:wrap;gap:.25rem}details{font-size:.875rem}summary{cursor:pointer;color:var(--lead)}details ul{margin:.5rem 0 0;padding-left:1rem;display:grid;gap:.375rem}li.refuse{color:var(--no)}li.refuse::before{content:"Refuse: ";font-weight:600}
.books{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,14rem),1fr));gap:.75rem}.book{font:inherit;color:inherit;text-align:left;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:.125rem .5rem;align-content:start}.book b{text-transform:capitalize}.book i{font-style:normal;color:var(--lead);font-weight:600}.book span,.book small{grid-column:1/-1;font-size:.875rem;color:var(--soft)}.book small{font-size:.75rem}
[data-part]{transition:opacity .2s,border-color .2s}.picking [data-part]{opacity:.3}.picking [data-part].on{opacity:1;border-color:var(--lead)}[data-part]:focus-visible,summary:focus-visible{outline:2px solid var(--lead);outline-offset:2px}
.moments{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,24rem),1fr));gap:2rem}.moment ul{list-style:none;margin:.5rem 0 0;padding:0;display:grid;gap:.25rem;font-size:.875rem}.held{margin:.5rem 0 0;padding-left:1.25rem;display:grid;gap:.25rem}.held li.refuse::before{content:""}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}</style></head><body><main>
<header class="top"><h1>Dysium, the whole system</h1><p>One plan for each project. Commands make everything from that plan, take what they need from the catalogues, and bring the rules with them.</p><span class="state">${bad ? `${bad} part${bad === 1 ? " is" : "s are"} not joined up` : "Every part is joined, and nothing has gone missing"}</span></header>
<section class="flow"><div class="plan"><header><h2>The plan</h2><p>The only place a decision is kept. The tree you open is this plan, drawn.</p></header><div class="shared"><span>People</span><span>Brand</span><span>Look and theme</span><span>Type</span><span>Forms</span><span>Navigation</span></div><div class="sides">${SIDES.map((side) => `<div class="side"><h3>${side.title} <small>${side.from}</small></h3><ol>${side.steps.map((step) => `<li>${step}</li>`).join("")}</ol></div>`).join("")}</div></div>
<div class="down">made by command, with the rules in hand</div>
<div><h2>What gets made</h2><p>Each card shows what its command brings to the making. Pick one to see the catalogues it draws on.</p></div><div class="makers">${makers.map(maker).join("")}</div></section>
<section><h2>The catalogues it makes from</h2><p>Pick one to see what it ends up in.</p><div class="books" style="margin-top:1rem">${shelf.map(book).join("")}</div></section>
<section><h2>The catalogues that run the work</h2><div class="books" style="margin-top:1rem">${desk.map((row) => book(row)).join("")}</div></section>
<section><h2>Every command, by when you use it</h2><div class="moments" style="margin-top:1rem">${STAGES.map(stage).join("")}</div></section>
<section><h2>What keeps it whole</h2><p>This runs with every release check and fails when a part stops being joined or goes missing.</p><ul class="held">${[...check.checked.map((line) => `<li>${esc(line)}</li>`), ...check.errors.map((line) => `<li class="refuse">${esc(line)}</li>`)].join("")}</ul><p style="margin-top:1rem;font-size:.875rem">Drawn ${date.toISOString().slice(0, 10)} from the records the check reads.</p></section>
</main><script>
const parts=[...document.querySelectorAll("[data-part]")];let picked=null
const show=(part)=>{picked=picked===part?null:part;document.body.classList.toggle("picking",!!picked);for(const one of parts){const joined=picked&&(one===picked||picked.dataset.joins.split(" ").includes(one.dataset.part));one.classList.toggle("on",!!joined)}}
for(const part of parts){part.addEventListener("click",(event)=>{if(!event.target.closest("details"))show(part)});part.addEventListener("keydown",(event)=>{if(event.key==="Escape"&&picked)show(picked);if(event.target===part&&part.tagName!=="BUTTON"&&(event.key==="Enter"||event.key===" ")){event.preventDefault();show(part)}})}
</script></body></html>\n`
}

// endregion THE WHOLE SYSTEM, SHOWN
