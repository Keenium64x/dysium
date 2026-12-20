import { calibratedTokenCounter } from "./token-calibration.mjs"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { resolve, isAbsolute } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs, splitIds } from "./args.mjs"
import { applyConceptualChange, createProductMap, validateProductMap, validateProductAuthority, hashProductValue, productSemanticPayload } from "./product-map.mjs"
import { readProductMap, saveProductDraft, saveProductCandidate, readProductCandidate, publishProductMap,
  retainProductInputSource, recordIndependentProductReview, recordProductRealization,
  bindProductCandidateAuthor, resolveProductCandidateGuard, resolveCurrentProductGuard, reconcileProductPublication, readRetainedProductSource } from "./product-map-store.mjs"
import { assessProductImpact, checkProductBinding } from "./product-map-impact.mjs"
import { resolveProjectAuthority, planProductMemoryAdoption, refreshProductProjections, inspectProductProjections } from "./product-map-memory.mjs"
import { inspectProductEntry, restoreProductEntry } from "./product-map-entry.mjs"
import { compileProductContext, expandProductContext, bindQuestionWorkToProduct, freezeProductCandidate,
  deriveIndependentProductReview, recordProductCarryForward, readProductSource } from "./product-map-context.mjs"
import { readQuestionWork, updateQuestionWork, writeAtomicJson } from "./question-workflow-store.mjs"
import { assertQuestionPacketCurrent } from "./question-workflow.mjs"
import { validatePlanningAnswer } from "./question-planning-output.mjs"
import { runFocusedQuestion } from "./question-workflow-runner.mjs"
import { readActiveProductWork, resolveWorkProductBoundary } from "./product-map-adapter.mjs"

// =============================================================================
// region PRODUCT COMMAND INPUT AND OWNERSHIP
// =============================================================================

const jsonFile = path => JSON.parse(readFileSync(resolve(path), "utf8"))
const required = (options, key) => {
  if (typeof options[key] !== "string" || !options[key].trim()) throw new Error(`product command requires --${key}`)
  return options[key]
}
const emit = value => { console.log(JSON.stringify(value, null, 2)); return value }
const checked = (value, issues) => {
  if (issues.length) throw new Error(JSON.stringify(issues))
  return value
}
const expected = (options, fallback) => {
  const number = options["expected-revision"] === undefined ? fallback : Number(options["expected-revision"])
  if (!Number.isInteger(number) || number < 0) throw new Error("Expected revision must be a nonnegative integer")
  return number
}

// Before first publication there is no manifest to read targets from, so the
// owner's adoption authority (.desyium/product-map-adoption/authority.json)
// stands in, through the same validation as --authority (DYS-ed598b1f6193).
// A published manifest always wins; the default never replaces it.
const ADOPTION_AUTHORITY = ".desyium/product-map-adoption/authority.json"
function declaredAuthority(root, path) {
  const declared = checked(jsonFile(path), validateProductAuthority(jsonFile(path)))
  resolveProjectAuthority(root, { locator: declared })
  return declared
}
export function commandAuthority(root, options) {
  if (options.authority) return declaredAuthority(root, required(options, "authority"))
  const resolved = resolveProjectAuthority(root)
  if (resolved.mapId) return resolved
  const adoption = resolve(resolved.authorityRoot, ADOPTION_AUTHORITY)
  if (existsSync(adoption)) return declaredAuthority(root, adoption)
  // A project started through `project start` (or the MCP start_project)
  // declares its repositories and targets in its registration; its first
  // system fill publishes against them.
  const initial = resolve(resolved.authorityRoot, ".desyium/initial-authority.json")
  return existsSync(initial) ? declaredAuthority(root, initial) : resolved
}

function registerLocator(root, options) {
  const supplied = jsonFile(required(options, "locator"))
  const authority = resolveProjectAuthority(root, { locator: supplied })
  const locator = { schemaVersion: 1, projectId: authority.projectId, authorityRoot: authority.authorityRoot, memoryPath: authority.memoryPath }
  const path = resolve(root, ".desyium/project-authority.json")
  if (options.write && !existsSync(path)) writeAtomicJson(path, locator)
  return { path, locator, written: Boolean(options.write), entry: inspectProductEntry(root, { locator, readSource: readProductSource }) }
}

function currentSnapshot(authority) { return readProductMap(authority) }

function storedCandidate(authority, options) {
  return readProductCandidate(authority, { changeId: required(options, "change") })
}

// Authorship comes from an actual registered successful focused answer. A caller
// cannot make an imported JSON identity "observed" merely by setting a flag.
function observedPlanningAnswer(authority, ownerRoot, workId, questionId) {
  const root = resolve(ownerRoot)
  if (![authority.authorityRoot, ...authority.repositories.map(repo => repo.root)].some(path => resolve(path) === root)) throw new Error("Planning answer must come from a declared project owner")
  const work = readQuestionWork(root, workId)
  const answer = work.answers[questionId], packet = work.packets[answer?.packetId]
  if (answer?.outcome !== "accept" || answer.followups?.length || answer.provenance?.verification !== "observed"
    || answer.revision !== work.revision || packet?.revision !== work.revision
    || !["analysis", "solution"].includes(packet?.question.phase) || packet.dispatch?.actor !== answer.actor
    || packet.dispatch?.invocationId !== answer.invocation || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(answer.invocation)) throw new Error("Candidate author requires a current successful adapter-observed planning answer")
  const metadata = jsonFile(resolve(root, ".desyium/question-workflow/invocations", answer.invocation + ".json"))
  if (metadata.actor !== answer.actor || metadata.packetId !== packet.id || metadata.sessionId !== answer.invocation
    || metadata.outcome !== "recorded" || metadata.code !== 0) throw new Error("Candidate author transport does not match its registered answer")
  return { ownerRoot: root, workId, questionId, answer, packet }
}

// A declared source is the retained record itself, not the worker's restatement
// of it. A solution worker has no shell, so it cannot copy a retention block or
// a source's exact text byte for byte, and the store refuses a candidate source
// without retention while publication refuses one without exact text. Measured
// on a portfolio project 2026-12-08: an accepted map (fb8430bf) carried 55 sources,
// none with retention and 52 with exactText null, and product draft refused it.
// Each declared source is therefore filled from its retained record, and a
// record whose hash is not the declared one is refused rather than substituted.
const RETAINED_SOURCE_FIELDS = ["kind", "locator", "section", "revision", "hash", "exactText", "status", "retention"]
function hydrateDeclaredSources(authority, declaration, map) {
  if (!declaration?.sourceHashes || !Array.isArray(map?.sources)) return map
  return { ...map, sources: map.sources.map(row => {
    if (!Object.hasOwn(declaration.sourceHashes, row.id)) return row
    const retained = readRetainedProductSource(authority, row.id)
    if (retained.hash !== declaration.sourceHashes[row.id]) throw new Error(`MISSING_SOURCE: retained source ${row.id} is not the version the question declared`)
    return { ...row, ...Object.fromEntries(RETAINED_SOURCE_FIELDS.filter(key => Object.hasOwn(retained, key)).map(key => [key, retained[key]])) }
  }) }
}

function candidateAuthor(root, options, candidate) {
  const authority = commandAuthority(root, options)
  const { ownerRoot, workId, questionId, answer, packet } = observedPlanningAnswer(authority, resolve(options["author-root"] ?? root),
    required(options, "author-work"), required(options, "author-question"))
  const hash = hashProductValue(productSemanticPayload(candidate))
  const typed = answer.planningOutput
  const matches = typed?.kind === "product-map" ? hashProductValue(hydrateDeclaredSources(authority, packet?.question?.planningOutput, typed.map)) === hashProductValue(candidate)
    : typed?.kind === "conceptual-change" ? hashProductValue(typed.change) === hashProductValue(candidate.change)
    : JSON.stringify(answer.evidence ?? []).includes(hash)
  if (!matches) throw new Error("The author answer must name the exact proposed candidate semantic hash or contain its exact typed proposal")
  return bindProductCandidateAuthor(authority, { changeId: candidate.change.id, ownerRoot, workId, questionId }).provenance
}

function draftFromPlanningAnswer(root, authority, options) {
  if (options.input) throw new Error("Choose either --input or --from-work")
  const { ownerRoot, workId, questionId, answer, packet } = observedPlanningAnswer(authority, resolve(options["author-root"] ?? root),
    required(options, "from-work"), required(options, "question"))
  const output = answer.planningOutput, declaration = packet.question.planningOutput
  if (!["product-map", "conceptual-change"].includes(output?.kind) || declaration?.projectId !== authority.projectId) throw new Error("Draft needs a declared product-map or conceptual-change answer for this project")
  const hasCanonicalMap = existsSync(resolve(authority.authorityRoot, ".desyium/product-map/manifest.json"))
  const base = hasCanonicalMap ? readProductMap(authority).map : null
  const revision = base?.revision ?? 0
  if (declaration.baseRevision !== revision || expected(options, revision) !== revision) throw new Error("Planning answer is stale for the current map revision")
  if (base) {
    if (output.kind !== "conceptual-change") throw new Error("Use a conceptual change to revise an adopted product map")
    if (!packet.productBinding) throw new Error("Draft for an adopted project needs a mapped planning answer")
    const work = readQuestionWork(ownerRoot, workId)
    const productGuard = resolveCurrentProductGuard(authority, packet.productBinding, { readSource: readProductSource })
    assertQuestionPacketCurrent(work, packet, { productGuard, boundary: "answer" })
  }
  validatePlanningAnswer(declaration, answer, base)
  if (output.kind === "conceptual-change" && !base) throw new Error("A conceptual change requires an existing canonical product map")
  const candidate = output.kind === "product-map" ? hydrateDeclaredSources(authority, declaration, output.map) : applyConceptualChange(base, output.change)
  if (!Object.entries(declaration.sourceHashes).every(([id, hash]) => candidate.sources.some(row => row.id === id && row.hash === hash))) throw new Error("Draft needs all of the declared retained source hashes")
  const result = saveProductCandidate(authority, candidate, { expectedRevision: revision })
  const author = bindProductCandidateAuthor(authority, { changeId: candidate.change.id, ownerRoot, workId, questionId })
  return { ...result, author: author.provenance }
}

const sourceReader = ({ sourceRef, source, authority }) => readProductSource({ source, authority, locator: sourceRef.locator })

// endregion PRODUCT COMMAND INPUT AND OWNERSHIP

// =============================================================================
// region FOCUSED PRODUCT EXECUTION
// =============================================================================

function bindProductWork(root, authority, options) {
  const snapshot = currentSnapshot(authority), targets = jsonFile(required(options, "input")), targetId = required(options, "target")
  if (!snapshot.authority.targets.some(row => row.id === targetId)) throw new Error("Unknown declared product target")
  return updateQuestionWork(root, required(options, "work"), work => ({ ...bindQuestionWorkToProduct(work, snapshot, targets), productTargetId: targetId }))
}

async function runCandidateReview(root, authority, options) {
  const { candidate, candidateRef } = storedCandidate(authority, options)
  const workId = required(options, "work"), work = readQuestionWork(root, workId), questionId = "map-review"
  const realization = candidate.baseRevision ? readProductMap(authority).realization
    : { schemaVersion: 1, projectId: candidate.projectId, revision: 0, records: [], evidence: [] }
  const snapshot = { authority, map: candidate, realization, publication: null, manifest: null, reviewReceipts: [] }
  // Sized from this project's own recorded map reviews when there are enough of
  // them; `--token-measure bytes` keeps the one-token-per-byte ceiling.
  const measureTokens = options["token-measure"] === "bytes" ? null : calibratedTokenCounter(root, { phase: "map-review" })
  const compiled = compileProductContext(snapshot, { workId, questionId, phase: "map-review", deliverable: "Independently review complete original-source coverage, authority, consistency and candidate product meaning",
    nodeIds: options.nodes ? options.nodes.split(",").map(id => id.trim()) : candidate.nodes.map(node => node.id), requirementIds: [],
    candidateReview: true, inventorySourceIds: options["inventory-sources"] ? splitIds([required(options, "inventory-sources")]) : [],
    station: work.stationBinding ?? { ledgerId: null, stationId: null }, allowedFiles: [], targetId: required(options, "target") },
  { budget: options.budget ? jsonFile(options.budget) : undefined, readFragment: sourceReader, candidateReview: true, includeDescendants: !options.nodes, includePrerequisites: !options.nodes, measureTokens })
  const context = freezeProductCandidate(compiled, candidate, candidateAuthor(root, options, candidate), { scoped: Boolean(options.nodes), candidatePath: candidateRef.path, measureTokens })
  if (context.status !== "ready") return context
  return runFocusedQuestion(root, workId, { questionId, binary: options.binary ?? "claude", execute: Boolean(options.execute), productContext: context,
    readSource: readProductSource, measureTokens,
    guardResolver: ({ binding }) => resolveProductCandidateGuard(authority, candidateRef, binding, { readSource: readProductSource }) })
}

function checkMappedWork(root, options) {
  let active, work, packet
  if (options.work) {
    work = readQuestionWork(root, options.work)
    packet = options.packet ? work.packets[options.packet] : null
  } else ({ active, work, packet } = readActiveProductWork(root, readQuestionWork))
  if (options.mutation && (!packet || packet.question.phase !== "build")) throw new Error("Mapped mutation requires its actual focused build packet")
  let requestMatch = null
  if (options.mutation && options.request !== undefined) {
    const requests = [{ origin: "original-work", text: work.request },
      { origin: "focused-question", text: packet.question.question },
      { origin: "desired-deliverable", text: packet.productContext?.task?.deliverable }]
    requestMatch = requests.find(row => typeof row.text === "string" && row.text === options.request)?.origin ?? null
    if (!requestMatch) throw new Error("Current request differs from the accepted focused work; diagnose and update its product meaning before source mutation")
  }
  if (options.files) for (const file of splitIds([options.files])) {
    const actual = resolve(root, file)
    if (!packet?.question.allowedFiles.some(allowed => resolve(root, allowed) === actual)) throw new Error(`Operation file ${file} is outside the focused packet`)
  }
  const guard = resolveWorkProductBoundary(root, work, { packet, boundary: options.mutation ? "edit" : "dispatch" })
  if (packet) assertQuestionPacketCurrent(work, packet, { ...guard, boundary: options.mutation ? "edit" : "dispatch" })
  return { status: "ready", workId: work.id, packetId: packet?.id ?? null, activeSessionId: active?.sessionId ?? null, requestMatch,
    binding: packet?.productBinding ?? work.productBinding, canonical: guard.productGuard && {
      mapRevision: guard.productGuard.snapshot.map.revision, realizationRevision: guard.productGuard.snapshot.realization.revision },
    observationCount: guard.productGuard?.observations.length ?? 0 }
}

// endregion FOCUSED PRODUCT EXECUTION

// =============================================================================
// region PRODUCT COMMAND DISPATCH
// =============================================================================

const help = `Desyium product planning (the normal router and resume use this owner automatically)
  product entry [--request text] [--assessment file]
  product workspace [--cwd path] [--draft file] [--port number]\n  product workspace --catalogue file [--port number]\n  product workspace --catalogue file --export workspace.html
  product locate --locator file [--write]
  product schema
  product map [show] | map create --input file --authority file
  product source --input metadata-file [--file original-file]
  product draft --input change-file [--expected-revision n]
  product draft --from-work id --question id [--author-root path] [--expected-revision n]
  product review --change id --work id --target id --author-work id --author-question id [--nodes id,id] [--inventory-sources id,id] [--execute]
  product review --record --work id --question id [--purpose understanding|consistency]
  product publish --change id --review-ids id,id [--expected-revision n]
  product impact --change id   (nodes, blueprint decisions and realised files a draft change moves)
  product blueprint [--stage id] [--open] [--assumed] [--json]   every decision the product needs: decided, assumed or open
  product blueprint method [--website] [--revision n] [--json] | blueprint history | blueprint upgrade
  product blueprint work   what the blueprint asks for next: decide each open stage, build each decided node, review the defaults
  product blueprint fill --plan plan.json --request words.txt [--source-id id] [--from-draft change-id] [--author name] [--dry-run]   a system plan (doctypes, units, people...) fills the system blueprint; on a map planned before the system builder the plan's replaces says which elements carry each old node (a replan); --from-draft replans an intake draft never published
                           planning: one plan from the user's words fills the map and publishes it, its review owed
  product blueprint ask    the open decisions only the user can settle, as one batch
  product blueprint matrix   a system blueprint's flow relatedness, each cell with why
  product blueprint pages    a system blueprint's categories, pages and navigation in clicks
  product blueprint website  the website plan: message, claims, each page's flow of blocks, and what does not hold
  product blueprint elements every element of the system with its compiled node and the code realising it
  product blueprint realize --element units.<id>|doctypes.<id>|pages.<id>|website.blocks.<id> --files a,b [--status candidate|partial] | --removed   the code that realises an element, stored on the tree
  product blueprint realize --plan built.json   the same for many at once, one write: [{ element, files, status?, remaining?, removed? }]; nothing is recorded when one entry is wrong or names a file that is not there
  product blueprint review --revision n --reviewer name --outcome accept|amend [--finding "..."]   the owed review of a filled map
  product bind --work id --input target-mappings-file --target id
  product diagnose --work id --question id [--execute]
  product context --input task-file [--budget file]
  product context --expand packet-file --input source-ref-file --because text
  product check [--work id --packet id] [--mutation]
  product carry-forward --work id --packet id --actor id --because text
  product memory --adopt --input inventory-file   (targets from --authority, the published manifest, or .desyium/product-map-adoption/authority.json)
  product memory --refresh [--placement file] | memory --inspect
  product realization --input observed-update-file [--expected-revision n]
  product recover [--repair] [--placement file]
All commands accept --cwd root. Initial commands may use an explicit full --authority file.
Publication requires actual stored independent review; imported identity claims cannot replace it.`

export async function runProductCli(argv) {
  const { positionals, options } = parseArgs(argv), [action = "entry", subject] = positionals, root = resolve(options.cwd ?? ".")
  if (action === "help") return console.log(help)
  if (action === "schema") return emit(jsonFile(fileURLToPath(new URL("../schema/product-map.schema.json", import.meta.url))))
  if (action === "locate") return emit(registerLocator(root, options))
  if (action === "blueprint") return runBlueprintCommand(root, subject, options)
  const entryOptions = { request: options.request ?? null, assessment: options.assessment ? jsonFile(options.assessment) : null, readSource: readProductSource }
  if (action === "entry" || action === "diagnose" && !options.work) return emit(inspectProductEntry(root, entryOptions))
  const authority = commandAuthority(root, options)
  if (action === "map") {
    if (subject === "create") {
      const candidate = createProductMap(jsonFile(required(options, "input")))
      return emit(saveProductCandidate(authority, candidate, { expectedRevision: expected(options, candidate.baseRevision ?? 0) }))
    }
    if (subject && !["show", "map"].includes(subject)) throw new Error("product map requires show or create")
    return emit(readProductMap(authority))
  }
  if (action === "source") {
    const input = jsonFile(required(options, "input"))
    if (options.file) { const file = realpathSync(resolve(options.file)); input.bytes = readFileSync(file); input.locator ??= file }
    return emit(retainProductInputSource(authority, input))
  }
  if (action === "draft") {
    if (options["from-work"]) return emit(draftFromPlanningAnswer(root, authority, options))
    const snapshot = currentSnapshot(authority), change = jsonFile(required(options, "input"))
    saveProductDraft(authority, change, { expectedRevision: expected(options, snapshot.map.revision) })
    return emit(readProductCandidate(authority, { changeId: change.id }))
  }
  if (action === "review") {
    if (!options.record) {
      const result = await runCandidateReview(root, authority, options)
      if (result.status && result.status !== "ready") process.exitCode = 1
      return emit(result)
    }
    const work = readQuestionWork(root, required(options, "work"))
    const receipt = deriveIndependentProductReview(work, options.question ?? "map-review", { ownerRoot: root, purpose: options.purpose ?? "consistency" })
    return emit(recordIndependentProductReview(authority, receipt, { expectedCandidateHash: receipt.candidate.semanticHash }))
  }
  if (action === "publish") {
    const { candidate } = storedCandidate(authority, options), reviewIds = splitIds([required(options, "review-ids")])
    return emit(publishProductMap(authority, candidate, { expectedRevision: expected(options, candidate.baseRevision ?? 0), change: candidate.change, independentReviewIds: reviewIds }))
  }
  if (action === "impact") return emit(assessProductImpact(currentSnapshot(authority), storedCandidate(authority, options).candidate))
  if (action === "bind") return emit(bindProductWork(root, authority, options))
  if (action === "diagnose") {
    const workId = required(options, "work"), questionId = required(options, "question")
    if (readQuestionWork(root, workId).graph?.questions.find(row => row.id === questionId)?.phase !== "analysis") throw new Error("Diagnosis needs its focused analysis question")
    return emit(await runFocusedQuestion(root, workId, { questionId, binary: options.binary ?? "claude", execute: Boolean(options.execute),
      budget: options.budget ? jsonFile(options.budget) : undefined, readSource: readProductSource }))
  }
  if (action === "check") {
    if (options.mutation || options.work) return emit(checkMappedWork(root, options))
    const snapshot = currentSnapshot(authority), issues = validateProductMap(snapshot.map, { forPublication: true })
    return emit({ status: issues.length ? "blocked" : "ready", issues, projections: inspectProductProjections(snapshot) })
  }
  if (action === "context") {
    const snapshot = currentSnapshot(authority)
    const result = options.expand ? expandProductContext(snapshot, jsonFile(options.expand), { sourceRef: jsonFile(required(options, "input")), reason: required(options, "because"), readFragment: sourceReader })
      : compileProductContext(snapshot, jsonFile(required(options, "input")), { budget: options.budget ? jsonFile(options.budget) : undefined, readFragment: sourceReader })
    if (result.status !== "ready") process.exitCode = 1
    return emit(result)
  }
  if (action === "carry-forward") return emit(updateQuestionWork(root, required(options, "work"), work => {
    const packet = work.packets[required(options, "packet")]
    if (!packet?.productBinding) throw new Error("Carry-forward needs the original mapped packet")
    const guard = resolveCurrentProductGuard(authority, packet.productBinding, { readSource: readProductSource,
      ownedEffects: Object.values(work.ownedCodeEffects ?? {}).filter(row => row.bindingId === packet.productBinding.id) })
    const check = checkProductBinding(guard.snapshot, packet.productBinding, { ...guard, carryForward: null })
    return recordProductCarryForward(work, packet.id, check, { actor: required(options, "actor"), because: required(options, "because") })
  }))
  if (action === "memory") {
    if (options.adopt) return emit(planProductMemoryAdoption(authority, jsonFile(required(options, "input"))))
    const snapshot = currentSnapshot(authority)
    if (!options.refresh) return emit(inspectProductProjections(snapshot))
    const result = refreshProductProjections(authority, { expectedMapRevision: snapshot.map.revision, memoryPlacement: options.placement ? jsonFile(options.placement) : null })
    if (result.status !== "current") process.exitCode = 1
    return emit(result)
  }
  if (action === "realization") {
    const snapshot = currentSnapshot(authority)
    return emit(recordProductRealization(authority, jsonFile(required(options, "input")), { expectedRevision: expected(options, snapshot.realization.revision) }))
  }
  if (action === "recover") {
    if (options.repair) reconcileProductPublication(authority)
    return emit(options.repair ? restoreProductEntry(root, { ...entryOptions, memoryPlacement: options.placement ? jsonFile(options.placement) : null }) : inspectProductEntry(root, entryOptions))
  }
  throw new Error(`Unknown product command ${action}; run product help`)
}

// The blueprint of the product read out of its published map: every decision
// of the pinned method, decided, proposed, assumed or open, with the built
// parts the map does not place. Exit 2 while it is not complete.
async function runBlueprintCommand(root, subject, options) {
  const { blueprintMethod, readProductBlueprint } = await import("./product-map-blueprint.mjs")
  // A whole plan to copy the shape of, with the words it was planned from.
  if (subject === "method" && options.example) {
    const at = (name) => new URL(`../catalogue/plan-examples/${options.website ? "website" : "system"}.${name}`, import.meta.url)
    if (options.json) return emit({ words: readFileSync(at("words.txt"), "utf8"), plan: jsonFile(fileURLToPath(at("json"))) })
    console.log(`The words:\n${readFileSync(at("words.txt"), "utf8").trim().split("\n").map((line, index) => `${index + 1}. ${line}`).join("\n")}\n\nThe plan ("from" counts the sentences above):\n${readFileSync(at("json"), "utf8")}`)
    return
  }
  if (subject === "method" && options.website) {
    const { websiteMethod } = await import("./website-blueprint.mjs")
    const method = websiteMethod(options.revision ? Number(options.revision) : null)
    if (options.json) return emit(method)
    console.log(`Website method ${method.id} revision ${method.revision}: ${method.is}`)
    for (const step of method.steps) console.log(`${step.order}. ${step.title}${step.track === "shared" ? " (shared with systems)" : ""}: ${step.does}`)
    console.log("\nEvery main claim answers:"); for (const row of method.questions) console.log(`   ${row.id}: ${row.title}`)
    console.log(`\nWays to convey it: ${method.conveyances.map((row) => `${row.id} (${row.when})`).join(" ")}`)
    console.log(`A reader moves through: ${method.stages.map((row) => row.id).join(" > ")}`)
    console.log(`A page answers: ${method.page.parts.map((row) => row.title.toLowerCase()).join(", ")}`)
    console.log(`A block answers: ${method.block.parts.map((row) => row.title.toLowerCase()).join(", ")}`)
    console.log(`A block holds when read: ${method.reads.map((row) => row.title.toLowerCase()).join(", ")}`)
    for (const rule of method.rules) console.log(`Rule ${rule.id}: ${rule.text}`)
    return
  }
  if (subject === "method") {
    const method = blueprintMethod(options.revision ? Number(options.revision) : null)
    if (options.json) return emit(method)
    if (method.kind === "system-builder") {
      console.log(`Blueprint method ${method.id} revision ${method.revision}: the system builder`)
      for (const step of method.steps) console.log(`${step.order}. ${step.title}: ${step.does}`)
      console.log("\nData stations, for each main doctype:")
      for (const row of method.dimensions) console.log(`   ${row.id}: ${row.title} ${row.responses.map(entry => entry.id).join(" | ")} | custom`)
      console.log(`\nA functional unit has: ${method.unit.parts.map(row => row.title.toLowerCase()).join(", ")}`)
      console.log(`A page answers: ${method.page.parts.map(row => row.title.toLowerCase()).join(", ")}`)
      for (const rule of method.rules) console.log(`Rule ${rule.id}: ${rule.text}`)
      return
    }
    console.log(`Blueprint method ${method.id} revision ${method.revision}: ${method.decisions.length} decisions in ${method.stages.length} stages`)
    for (const stage of method.stages) {
      console.log(`${stage.order}. ${stage.title}: ${stage.purpose}`)
      for (const row of method.decisions.filter(entry => entry.stage === stage.id)) console.log(`   [${row.scope}] ${row.question}${row.default ? "" : "  (must be answered)"}`)
    }
    return
  }
  if (subject === "fill") return runBlueprintFill(root, options)
  if (subject === "realize" || subject === "realise") return runSystemRealize(root, options)
  if (subject === "review") {
    const { recordPublishedProductReview } = await import("./product-map-store.mjs")
    const findings = [options.finding ?? []].flat().filter(Boolean)
    return emit(recordPublishedProductReview(commandAuthority(root, options), { id: options.id ?? `review-r${required(options, "revision")}-${Date.now()}`, mapRevision: Number(required(options, "revision")),
      reviewer: required(options, "reviewer"), outcome: required(options, "outcome"), findings }))
  }
  const read = readProductBlueprint(root)
  if (read.system) return runSystemBlueprintCommand(read, subject, options)
  if (subject === "ask") {
    const { blueprintQuestions } = await import("./product-map-blueprint.mjs")
    if (!read.report) { process.exitCode = 1; return emit({ root: read.root, map: null }) }
    const stages = blueprintQuestions(read.report)
    return emit({ projectId: read.projectId, mapRevision: read.mapRevision, count: stages.reduce((sum, stage) => sum + stage.questions.length, 0), stages,
      then: "Ask these together. Decisions the user's words or the code already settle are not questions: fill them in the plan." })
  }
  if (subject === "history") return emit({ authorityRoot: read.authorityRoot ?? null, history: read.history })
  if (subject === "work") { if (!read.report) { process.exitCode = 1; return emit({ root: read.root, map: null, next: "No published product map: desyium product entry --cwd <project>." }) } return emit({ projectId: read.projectId, mapRevision: read.mapRevision, ...read.work }) }
  if (subject === "upgrade") return emit({ mapRevision: read.mapRevision, ...read.methodChange,
    next: read.methodChange?.changes.length ? "Adopt it with a product draft whose change carries blueprint: the current method ref; each moved default is listed here." : "The map is on the current method." })
  if (subject && subject !== "show") throw new Error("product blueprint takes show, work, fill, ask, review, method, history or upgrade")
  if (!read.report) { process.exitCode = 1; return emit({ root: read.root, route: read.route, map: null, next: "This project has no published product map, so it has no blueprint yet: desyium product entry --cwd <project> gives its next step." }) }
  if (options.json) return emit({ ...read, map: undefined, realization: undefined })
  const { report } = read, stageFilter = typeof options.stage === "string" ? options.stage : null
  console.log(`${read.projectId} blueprint, map revision ${read.mapRevision}, method ${report.method.id} revision ${report.method.revision}${report.method.pinned ? "" : " (implicit: the map predates pinning)"} (${read.authorityRoot})`)
  console.log(`  ${report.totals.decided} decided, ${report.totals.proposed} proposed, ${report.totals.assumed} assumed by default, ${report.totals.open} open, ${report.totals.waiting} waiting, ${report.totals["not-applicable"]} not applicable${report.complete ? "; complete" : "; not complete"}`)
  console.log(`  Mapped: ${Object.entries(report.instances).map(([scope, count]) => `${count} ${scope}`).join(", ")}${read.built.length ? `; built in the repository: ${read.built.length} parts, ${read.built.filter(unit => unit.mapped).length} placed (${read.built.filter(unit => unit.realized).length} through realization records)` : ""}`)
  if (read.methodChange?.changes.length) console.log(`  A newer blueprint method (revision ${read.methodChange.current.revision}) would move ${read.methodChange.changes.length} decisions: desyium product blueprint upgrade`)
  for (const stage of report.stages.filter(row => !stageFilter || row.id === stageFilter)) {
    console.log(`\n${stage.order}. ${stage.title}: ${stage.counts.decided} decided, ${stage.counts.assumed} assumed, ${stage.counts.open} open${stage.counts.waiting ? `, ${stage.counts.waiting} waiting` : ""}`)
    for (const group of stage.groups) for (const row of group.decisions) {
      if (options.open && !["open", "waiting"].includes(row.state)) continue
      if (options.assumed && row.state !== "assumed") continue
      if (!options.open && !options.assumed && !stageFilter && !["open", "waiting", "proposed"].includes(row.state)) continue
      const where = group.instance?.id ? ` [${group.instance.title}]` : group.scope !== "product" ? ` [no ${group.scope}s mapped yet]` : ""
      console.log(`   ${row.state.padEnd(14)} ${row.question}${where}${row.answer && row.state !== "decided" ? `\n                  ${row.state === "assumed" ? "default" : "answer"}: ${row.answer}` : ""}`)
    }
  }
  if (!stageFilter && !options.open && !options.assumed) console.log("\nShown: what is open, waiting or proposed. --assumed lists the defaults standing in for answers; --stage <id> shows one stage in full.")
  if (!report.complete) process.exitCode = 2
}

// Planning by filling the blueprint (DYI-e89b34a4f30a). The user's words are
// retained exactly; the plan is the planner's reading of them; the fill makes
// every record and the acceptance; publication follows with the review owed.
async function runBlueprintFill(root, options) {
  const { fillBlueprint, emptyProductMap, isSystemPlan } = await import("./product-map-blueprint.mjs")
  const { isSystemMap } = await import("./system-blueprint.mjs")
  const authority = commandAuthority(root, options)
  const plan = jsonFile(required(options, "plan"))
  const unpublished = !existsSync(resolve(authority.authorityRoot, ".desyium", "product-map", "manifest.json"))
  // A system plan (the system builder, method revision 2 or later) fills the map's
  // system section; a map already planned that way takes only system plans.
  const existingMap = unpublished ? null : readProductMap(authority).map
  if (isSystemPlan(plan) || isSystemMap(existingMap)) return runSystemFill(root, options, authority, plan, existingMap)
  const base = unpublished ? emptyProductMap(authority, plan.purpose, { methodRevision: 1 }) : existingMap
  const requestPath = required(options, "request"), text = readFileSync(resolve(requestPath), "utf8")
  const sourceId = options["source-id"] ?? `request-${hashProductValue(text).slice(0, 12)}`
  const existing = base.sources.find((row) => row.id === sourceId)
  const source = existing ?? (options["dry-run"] ? { id: sourceId, kind: "user", locator: `user:${sourceId}`, section: null, revision: "1", hash: hashProductValue(text), exactText: text, status: "current" }
    : retainProductInputSource(authority, { id: sourceId, kind: "user", locator: `user:${sourceId}`, content: text }))
  const author = options.author ?? process.env.DESYIUM_ORCHESTRATOR_SESSION ?? "planning session"
  const filled = fillBlueprint(base, source, plan, { actor: author })
  const summary = { baseRevision: base.revision, revision: filled.candidate.revision, sentences: filled.items.length, requirements: filled.change.requirements.length,
    operations: filled.change.operations.map((row) => `${row.kind} ${row.node?.id ?? row.nodeId}`), defaulted: filled.defaulted, provisional: filled.provisional,
    blueprint: filled.report.totals, issues: filled.issues }
  if (filled.issues.length) { process.exitCode = 1; return emit({ ...summary, published: false, next: "Each issue names the record to fix in the plan; fix them and fill again." }) }
  if (options["dry-run"]) return emit({ ...summary, changes: { nodes: filled.nodes, followed: filled.followed, requirements: filled.requirementsFollowed }, published: false, next: "Publishable. Run again without --dry-run to publish." })
  const published = publishProductMap(authority, filled.candidate, { expectedRevision: base.revision, change: filled.change,
    reviewOwed: { because: `Filled directly from the user's words (${sourceId}); the review runs beside the build`, author } })
  return emit({ ...summary, published: true, status: published.status, projections: published.projections?.length ?? 0,
    next: [`Owed: one independent review in the background: desyium product blueprint review --revision ${filled.candidate.revision} --reviewer <not ${author}> --outcome accept|amend`,
      filled.provisional.length ? `Owed to the user: ${filled.provisional.length} provisional choice(s), listed under provisional, in one review at the end.` : null,
      "Then build: desyium product blueprint work"].filter(Boolean) })
}

// The system blueprint (blueprint method revision 2 and later, the system builder
// notes). A fill retains the user's words, merges the plan into the system
// section, and publishes with its one review owed; the gaps, relatedness,
// categories, pages and navigation follow from what it holds.
async function runSystemFill(root, options, authority, plan, existingMap) {
  const { fillSystem, emptyProductMap } = await import("./product-map-blueprint.mjs")
  // A product whose intake drafted a candidate before the system builder and
  // never published it is replanned from that draft, so every node, decision,
  // constraint and planning record it holds is carried (lib/system-replan-draft.mjs).
  if (options["from-draft"] && existingMap) throw new Error("--from-draft replans an unpublished draft; this project has a published map, and a fill against it replans every node it holds")
  const draft = options["from-draft"] ? readProductCandidate(authority, { changeId: options["from-draft"] }).candidate : null
  const base = existingMap ?? draft ?? emptyProductMap(authority, plan.purpose ?? (() => { throw new Error("A new product's first plan states its purpose (plan.purpose)") })())
  const baseRevision = draft ? 0 : base.revision
  let source
  if (options.request) {
    const text = readFileSync(resolve(options.request), "utf8")
    const sourceId = options["source-id"] ?? `request-${hashProductValue(text).slice(0, 12)}`
    source = base.sources.find((row) => row.id === sourceId) ?? (options["dry-run"] ? { id: sourceId, kind: "user", locator: `user:${sourceId}`, section: null, revision: "1", hash: hashProductValue(text), exactText: text, status: "current" }
      : retainProductInputSource(authority, { id: sourceId, kind: "user", locator: `user:${sourceId}`, content: text }))
  } else {
    // No new words: the fill works against the user's words the map holds
    // (answering gaps, accepting the organisation), adding no sentences.
    const id = options["source-id"] ?? [...(base.sources ?? [])].reverse().find((row) => row.kind === "user" && row.exactText)?.id
    source = base.sources.find((row) => row.id === id)
    if (!source) throw new Error("A first fill retains the user's words: --request <file with their words>")
  }
  const author = options.author ?? process.env.DESYIUM_ORCHESTRATOR_SESSION ?? "planning session"
  // Each element's acceptance is proved at the project's declared target: the
  // active source target, else the first declared one.
  const targets = authority.targets ?? []
  const targetId = plan.targetId ?? (targets.find((row) => row.kind === "source" && authority.repositories?.some((repo) => repo.id === row.repositoryId && repo.role === "active")) ?? targets[0])?.id
  if (!targetId && (plan.units?.length || plan.doctypes?.length || plan.website || base.system)) throw new Error("The project declares no target to prove its elements at. Declare the app's source target in the project authority (targets) before planning the system.")
  const filled = draft ? (await import("./system-replan-draft.mjs")).fillSystemFromDraft(draft, source, { ...plan, targetId }, { actor: author, targets: targets.map((row) => row.id) }) : fillSystem(base, source, { ...plan, targetId }, { actor: author })
  const report = filled.report
  const summary = { baseRevision, revision: filled.candidate.revision, method: { id: report.method.id, revision: report.method.revision }, ...(filled.carried ? { carried: filled.carried } : {}), sentences: filled.items.length, landed: filled.landed, context: filled.context,
    steps: report.steps.map((row) => `${row.order}. ${row.title}: ${row.state}${row.outstanding ? ` (${row.outstanding} open)` : ""}`),
    gaps: report.gaps.length, ask: report.questions.length, assumptions: filled.provisional.length, issues: filled.issues }
  if (filled.issues.length) { process.exitCode = 1; return emit({ ...summary, published: false, next: "Each issue names the record to fix in the plan; fix them and fill again." }) }
  // What the fill moves in the tree and in the code: the elements added,
  // changed and retired, what followed each removal inside the system, and
  // the files their realization records name.
  const { systemRealization } = await import("./product-map-blueprint.mjs")
  const before = existingMap ? systemRealization(existingMap, readProductMap(authority).realization) : []
  summary.changes = { nodes: filled.nodes, followed: filled.followed, requirements: filled.requirementsFollowed, ...(filled.replaced.length ? { replaced: filled.replaced } : {}),
    code: filled.nodes.filter((row) => row.kind !== "added").map((row) => ({ ...row, files: before.find((entry) => entry.nodeId === row.nodeId)?.files ?? [] })).filter((row) => row.files.length) }
  // A dry run shows the same consequences before anything is published.
  if (options["dry-run"]) return emit({ ...summary, published: false, next: "Publishable. Run again without --dry-run to publish." })
  const published = publishProductMap(authority, filled.candidate, { expectedRevision: baseRevision, change: filled.change,
    reviewOwed: { because: `Filled directly from the user's words (${source.id})${draft ? `, replanning the intake draft ${draft.change.id}` : ""}; the review runs beside the work`, author } })
  return emit({ ...summary, published: true, status: published.status,
    next: [report.gaps.length ? `${report.gaps.length} gap(s): desyium product blueprint --open. Fill what you can reason out (mark it basis assumed); ask the user the ${report.questions.length} that only they can answer (product blueprint ask), all at once.` : null,
      report.proposed.categories || report.proposed.pages ? "The categories and pages are derived proposals: look at them (product blueprint pages), then accept them with a fill of {\"reason\": \"...\", \"organise\": true} or write your own." : null,
      `Owed: one independent review in the background: desyium product blueprint review --revision ${filled.candidate.revision} --reviewer <not ${author}> --outcome accept|amend`].filter(Boolean) })
}

// The code that realises one element of the system, stored on the tree: the
// element's compiled node gets a realization record naming its files at its
// current contract revision. Records left at an older revision by a change
// are kept as superseded with their files, which is what rework reads; an
// element removed from the system records its code as removed with --removed.
async function runSystemRealize(root, options) {
  const batch = options.plan ? JSON.parse(readFileSync(resolve(root, String(options.plan)), "utf8")) : null
  if (batch && (!Array.isArray(batch) || !batch.length)) throw new Error("--plan is a JSON list of { element, files, status?, remaining?, removed? }")
  return emit(await realizeElements(root, options, batch))
}

// What a command has just written from the plan is recorded by that command:
// the page, its blocks or units and its joins, each partial while something in
// it is still to draw or finish. Files a person added stay with the element,
// and a record that already says this is left as it is.
export async function recordMade(root, made) {
  const { systemRealization } = await import("./product-map-blueprint.mjs"), snapshot = readProductMap(commandAuthority(root, {})), state = systemRealization(snapshot.map, snapshot.realization)
  const owed = made.flatMap((row) => { const now = state.find((entry) => [entry.path, entry.nodeId].includes(row.element) && entry.lifecycle === "active"); if (!now) return []
    const files = [...new Set([...row.files, ...now.files.filter((file) => existsSync(resolve(root, file)))])], status = row.remaining ? "partial" : "candidate"
    const said = now.state === "built" ? "candidate" : now.state, same = files.length === now.files.length && files.every((file) => now.files.includes(file))
    return same && (said === status && (status === "candidate" || now.remaining[0] === row.remaining)) ? [] : [{ ...row, element: now.path, files, status }] })
  return owed.length ? (await realizeElements(root, {}, owed)).recorded : 0
}

async function realizeElements(root, options, batch) {
  const { systemRealization } = await import("./product-map-blueprint.mjs")
  const authority = commandAuthority(root, options)
  const snapshot = readProductMap(authority)
  const asked = batch ?? [{ element: required(options, "element"), files: options.removed ? [] : String(required(options, "files")).split(","), status: options.status, remaining: options.remaining, removed: options.removed }]
  const state = systemRealization(snapshot.map, snapshot.realization)
  const targets = authority.targets ?? snapshot.authority?.targets ?? []
  const targetId = options.target ?? (targets.find((row) => row.kind === "source") ?? targets[0])?.id
  if (!targetId) throw new Error("The project declares no target to record the code at (authority targets)")
  const repositories = authority.repositories ?? snapshot.authority?.repositories ?? []
  const source = repositories.find((row) => row.id === targets.find((target) => target.id === targetId)?.repositoryId)?.root ?? null
  const records = [], done = [], wrong = []
  // A record bound to an older contract revision is superseded by the change.
  for (const row of snapshot.realization.records) {
    const owner = snapshot.map.nodes.find((entry) => entry.id === row.nodeId)
    if (row.status !== "superseded" && owner && owner.contractRevision !== row.contractRevision) records.push({ ...row, status: "superseded", remainingDifference: [...row.remainingDifference, `contract moved to revision ${owner.contractRevision}`] })
  }
  for (const entry of asked) {
    const path = entry.element, matches = state.filter((row) => row.path === path)
    const element = matches.find((row) => row.lifecycle === "active") ?? matches.at(-1)
    if (!element) { wrong.push(`${path} is not an element of the system (doctypes.<id>, units.<id>, pages.<id>, or website.blocks.<id>, website.joins.<id>, website.threads.<id>, website.pages.<id>; product blueprint elements lists them)`); continue }
    const node = snapshot.map.nodes.find((row) => row.id === element.nodeId)
    const files = entry.removed ? [] : (entry.files ?? []).map((row) => row.trim()).filter(Boolean)
    const status = entry.removed ? "superseded" : entry.status ?? "candidate"
    if (!["candidate", "partial", "superseded"].includes(status)) { wrong.push(`${path}: status is candidate or partial; verified realization comes from an observed review (product realization)`); continue }
    if (batch && !entry.removed && !files.length) { wrong.push(`${path} names no files`); continue }
    if (batch && done.some((row) => row.element === path)) { wrong.push(`${path} is listed twice`); continue }
    // A long list is written from memory more easily than one file is: a file
    // that is not there would show the element as built by nothing.
    const missing = batch && source ? files.filter((file) => !existsSync(resolve(source, file))) : []
    if (missing.length) { wrong.push(`${path}: no such file in ${source}: ${missing.join(", ")}`); continue }
    const id = `real.${node.id}`
    const previous = snapshot.realization.records.find((row) => row.id === id)
    records.push({ id, nodeId: node.id, contractRevision: node.contractRevision, targetId, implementationOwners: files, status,
      evidenceIds: [], remainingDifference: entry.removed ? [`code removed: ${(element.files ?? []).join(", ") || "none recorded"}`] : entry.remaining ? [String(entry.remaining)] : [],
      workRefs: options.work ? [{ workId: String(options.work), stationId: options.station ? String(options.station) : null, questionId: null }] : previous?.workRefs ?? [] })
    done.push({ element: path, nodeId: node.id, contractRevision: node.contractRevision, files, status })
  }
  if (wrong.length) throw new Error(`${batch ? `Nothing was recorded; ${wrong.length} of ${asked.length} entries are wrong:\n` : ""}${wrong.join("\n")}`)
  // The new record of an element replaces the superseded copy of the old one.
  const kept = [...new Map(records.map((row) => [row.id, row])).values()]
  const realization = recordProductRealization(authority, { records: kept }, { expectedRevision: snapshot.realization.revision })
  const next = "desyium product blueprint work lists what is still to build, rework or remove"
  return batch ? { recorded: done.length, realizationRevision: realization.revision, elements: done, next } : { ...done[0], realizationRevision: realization.revision, next }
}

function runSystemBlueprintCommand(read, subject, options) {
  const report = read.system
  const unit = (id) => report.units.find((row) => row.id === id)?.name ?? id
  if (subject === "ask") return emit({ projectId: read.projectId, mapRevision: read.mapRevision, count: report.questions.length,
    questions: report.questions.map((row) => ({ about: row.about, question: row.text, step: row.step })),
    then: "Ask these together, once. Everything else is filled by the planner: assumed where it can be reasoned out (each listed as an assumption owed review)." })
  if (subject === "work") return emit({ projectId: read.projectId, mapRevision: read.mapRevision, ...read.work })
  if (subject === "history") return emit({ authorityRoot: read.authorityRoot ?? null, history: read.history })
  if (subject === "upgrade") return emit({ mapRevision: read.mapRevision, method: report.method, next: "The map is planned under the system builder." })
  if (subject === "review") throw new Error("unreachable")
  if (options.json) return emit({ projectId: read.projectId, mapRevision: read.mapRevision, ...report })
  if (subject === "matrix") {
    console.log(`${read.projectId} flow relatedness, map revision ${read.mapRevision} (0 unrelated, 1 always together; * an override)`)
    const ids = report.matrix.units.map((row) => row.id)
    const width = Math.max(...report.matrix.units.map((row) => row.name.length), 4)
    console.log(`${"".padEnd(width)}  ${ids.map((id, index) => String(index + 1).padStart(4)).join("")}`)
    report.matrix.units.forEach((row, i) => console.log(`${String(i + 1).padStart(2)} ${row.name.padEnd(width - 3)}  ${ids.map((other) => {
      if (other === row.id) return "   -"
      const cell = report.matrix.cells[[row.id, other].sort().join("|")]
      return `${cell.override ? "*" : " "}${cell.score.toFixed(2).slice(1)}`.padStart(4)
    }).join("")}`))
    const strongest = Object.values(report.matrix.cells).sort((a, b) => b.score - a.score).slice(0, 12)
    console.log("\nStrongest pairs and why:")
    for (const cell of strongest) console.log(`  ${cell.score.toFixed(2)} ${unit(cell.a)} + ${unit(cell.b)}: ${cell.override ? `override: ${cell.override.because}` : cell.reasons.join("; ") || "nothing shared"}`)
    return
  }
  if (subject === "pages") {
    const { categories } = report.categories
    console.log(`${read.projectId} categories ${report.categories.derived ? "(derived from relatedness, a proposal)" : "(decided)"}`)
    const walk = (parentId, depth) => { for (const row of categories.filter((entry) => (entry.parentId ?? null) === parentId)) { console.log(`${"  ".repeat(depth + 1)}${row.name}: ${row.units.map(unit).join(", ")}`); walk(row.id, depth + 1) } }
    walk(null, 0)
    console.log(`\nPages ${report.pages.derived ? "(derived, a proposal)" : "(decided)"}`)
    for (const module of report.pages.modules) console.log(`  Module ${module.name}${module.purpose ? `: ${module.purpose}` : ""}`)
    for (const page of report.pages.pages) {
      console.log(`  ${page.module ? "  " : ""}${page.name}${page.home?.length ? ` (home of ${page.home.join(", ")})` : ""}`)
      console.log(`  ${page.module ? "  " : ""}   purpose: ${page.purpose ?? "-"}\n  ${page.module ? "  " : ""}   scope: ${page.scope ?? "-"}\n  ${page.module ? "  " : ""}   units: ${page.units.map(unit).join(", ")}`)
      for (const move of page.moved ?? []) console.log(`  ${page.module ? "  " : ""}   moved here: ${unit(move.unit)} (${move.because})`)
    }
    for (const finding of report.pages.findings) console.log(`  ! ${finding.text}`)
    console.log("\nNavigation (clicks for each exit):")
    for (const row of report.navigation) console.log(`  ${row.fromName} -> ${row.toName} (${row.likelihood}): ${row.route}, ${row.clicks} click(s)${row.advice ? `  ! ${row.advice}` : ""}`)
    return
  }
  if (subject === "website") {
    const site = report.website
    if (!site) throw new Error("This blueprint plans no website. Fill one with a plan holding website: {...} (product blueprint method --website)")
    const block = (id) => site.blocks.find((row) => row.id === id), stage = (index) => index === null || index === undefined ? "?" : site.method.stages[index].id
    console.log(`${read.projectId} website, map revision ${read.mapRevision}\nMessage: ${site.message.statement ?? "not written"}`)
    for (const page of site.pages) {
      console.log(`\n${page.name} ${page.path ?? ""}: ${page.job ?? "no job yet"}\n  ${page.arrives ?? "?"} -> ${page.leaves ?? "?"}; experience: ${page.experience?.feeling ?? "-"}; ${page.walk.label}`)
      page.curve.forEach((row, index) => { const at = block(row.block), join = page.neighbours[index]
        console.log(`  ${String(index + 1).padStart(2)}. ${at.name} [${at.type ?? "?"}] ${stage(row.from)} -> ${stage(row.to)} (${at.energy ?? "?"}, ${at.motion?.level ?? "motion?"})${row.jump ? "  ! jump" : ""}${at.says ? `\n      "${at.says}"` : ""}`)
        if (join) console.log(`      | ${join.join ? `${join.join.hands ?? "?"} [${join.join.connection ?? "?"}]` : "! not joined"}`) })
      for (const finding of page.findings) console.log(`  ! ${finding.text}`)
    }
    console.log(`\nReach from ${site.reach.start ?? "-"}: ${site.reach.links.map((row) => `${row.page} ${row.clicks === null ? "unreached" : `${row.clicks} click(s)`}`).join(", ")}`)
    return
  }
  if (subject === "elements") return emit({ projectId: read.projectId, mapRevision: read.mapRevision, elements: read.elements })
  if (subject && subject !== "show") throw new Error("product blueprint takes show, matrix, pages, website, elements, work, fill, realize, ask, review, method or history")
  const stageFilter = typeof options.stage === "string" ? options.stage : null
  console.log(`${read.projectId} ${report.website ? (report.tracks.system ? "system and website" : "website") : "system"} blueprint, map revision ${read.mapRevision}, method ${report.method.id} revision ${report.method.revision} (${read.authorityRoot})`)
  console.log(`  ${report.people.length} people, ${report.doctypes.length} doctypes, ${report.stations.length} stations, ${report.units.length} functional units, ${report.pages.pages.length} pages; ${report.gaps.length} gaps (${report.questions.length} for the user), ${report.assumptions.length} assumptions owed review`)
  if (report.website) console.log(`  Website: ${report.website.readers.length} readers, ${report.website.claims.length} claims, ${report.website.pages.length} pages, ${report.website.blocks.length} blocks, ${report.website.joins.length} joins, ${report.website.threads.length} running threads`)
  if (report.tracks.owesWebsite) console.log("  This is a website planned as a system: its message, readers, claims, story, blocks and joins are not planned. Move it with a fill holding website: {...} (product blueprint method --website).")
  for (const step of report.steps.filter((row) => !stageFilter || row.id === stageFilter)) {
    console.log(`\n${step.order}. ${step.title}: ${step.state}${step.total ? ` (${step.done}/${step.total})` : ""}`)
    const gaps = report.gaps.filter((row) => (step.id === "gaps" ? true : row.step === step.id) && (step.id !== "gaps" || row.resolve === "asked"))
    for (const gap of gaps) if (options.open || stageFilter || !options.assumed) console.log(`   ${gap.resolve.padEnd(14)} ${gap.text}${gap.suggestion ? `\n                  would assume: ${gap.suggestion}` : ""}`)
    if (options.assumed || stageFilter) for (const row of report.assumptions.filter((entry) => entry.about.split(".")[0] === { global: "globals", description: "people", data: "doctypes", stations: "doctypes", units: "units", pages: "pages" }[step.id] || (step.track === "website" && entry.about.startsWith(`website.${{ "site-pages": "pages", motion: "threads" }[step.id] ?? step.id}`)))) console.log(`   assumed        ${row.about}: ${row.answer}`)
  }
  console.log("\nAlso: product blueprint matrix (relatedness), product blueprint pages (categories, pages, navigation), product blueprint ask (the user's questions).")
  if (report.gaps.length) process.exitCode = 2
}

// endregion PRODUCT COMMAND DISPATCH
