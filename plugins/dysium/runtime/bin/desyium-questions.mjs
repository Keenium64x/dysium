#!/usr/bin/env node
import { runQuestionCli } from "../lib/question-workflow-cli.mjs"

// =============================================================================
// region CLI ENTRY
// =============================================================================
try { await runQuestionCli(process.argv.slice(2)) }
catch (error) { console.error(JSON.stringify({ error: error.message })); process.exitCode = 1 }
// endregion CLI ENTRY
