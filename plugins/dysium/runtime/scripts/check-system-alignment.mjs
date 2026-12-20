#!/usr/bin/env node
// npm run check:alignment — plans, principle route, spine and every
// description of planning against the system builder (lib/system-alignment.mjs).
import { checkSystemAlignment } from "../lib/system-alignment.mjs"
import { PRODUCTION_STATIONS } from "../lib/work-plan.mjs"
import { recordWholeSystem } from "../lib/whole-system.mjs"

if (process.argv.includes("--record")) { const { path, count, added } = recordWholeSystem(); console.log(`${path}: ${count} things Dysium can do, ${added} of them new`) }
const result = checkSystemAlignment({ productionStations: PRODUCTION_STATIONS })
for (const line of result.checked) console.log(`ok   ${line}`)
for (const line of result.errors) console.log(`FAIL ${line}`)
process.exit(result.valid ? 0 : 1)
