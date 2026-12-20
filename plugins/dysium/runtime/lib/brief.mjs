import { exists, readJson, writeOnce } from "./io.mjs"
import { resolveInside } from "./paths.mjs"

// =============================================================================
// region PROJECT BRIEF
// =============================================================================

const incomplete = (value) => !value || (typeof value === "string" && value.startsWith("TODO"))

export const projectBriefPath = (projectRoot) => resolveInside(projectRoot, ".desyium/brief.json")

export const buildProjectBriefDraft = (input = {}) => ({
  $schema: "../node_modules/@keenium86x/desyium/schema/brief.schema.json",
  schemaVersion: 1,
  status: "draft",
  project: {
    name: input.name ?? "TODO: name the project",
    type: input.type ?? "website",
    purpose: input.purpose ?? "TODO: state what this project must achieve",
    primaryAction: input.primaryAction ?? "TODO: define the dominant user action",
  },
  company: {
    meaning: input.meaning ?? "TODO: explain why the company exists",
    intent: input.intent ?? "TODO: explain what the company is trying to change",
    evidence: input.evidence ? [input.evidence] : ["TODO: list the evidence supporting its claims"],
  },
  // One audience was a single field, so a product with two kinds of buyer could
  // not record the second. A student buys on convenience and price and their
  // parent buys on care and the long term — a finding that only appeared after
  // a customer analysis, and that a single-audience brief cannot hold. The
  // planning contract already takes a list; this is the seam between the plan
  // and the brief the brand station reads.
  audience: {
    primary: input.audience ?? "TODO: identify the primary audience",
    needs: input.need ? [input.need] : ["TODO: state the audience's important need"],
    desiredPerception: input.perception ?? ["TODO: define how the audience should perceive the brand"],
    // Each further audience carries what it needs and what follows for the
    // interface, because the consequence is the point: an app for people who
    // do this all day may be dense, and an app for people who open it twice a
    // season may not, and that decision belongs here rather than being made
    // again at every surface.
    others: (input.audiences ?? []).map((entry) => ({
      who: entry.who ?? "TODO: name this audience",
      needs: entry.needs ?? ["TODO: state what this audience needs that the primary does not"],
      complexityConsequence: entry.complexityConsequence ?? "TODO: state what this audience's presence forbids or requires in the interface",
      mustNeverSee: entry.mustNeverSee ?? [],
    })),
  },
  constraints: input.constraints ?? [],
  openQuestions: [],
})

export const validateProjectBrief = (brief) => {
  const errors = []
  if (brief?.schemaVersion !== 1) errors.push("brief: schemaVersion must be 1")
  if (!new Set(["draft", "approved"]).has(brief?.status)) errors.push("brief: status must be draft or approved")
  for (const [path, value] of [
    ["project.name", brief?.project?.name],
    ["project.type", brief?.project?.type],
    ["project.purpose", brief?.project?.purpose],
    ["project.primaryAction", brief?.project?.primaryAction],
    ["company.meaning", brief?.company?.meaning],
    ["company.intent", brief?.company?.intent],
    ["audience.primary", brief?.audience?.primary],
  ]) if (incomplete(value)) errors.push(`brief: ${path} is incomplete`)
  for (const [path, values] of [
    ["company.evidence", brief?.company?.evidence],
    ["audience.needs", brief?.audience?.needs],
    ["audience.desiredPerception", brief?.audience?.desiredPerception],
  ]) {
    if (!Array.isArray(values) || !values.length || values.some(incomplete)) errors.push(`brief: ${path} requires complete evidence`)
  }

  // A second audience recorded without its consequence is a note, not a
  // finding: the consequence is what a later station reads when it chooses
  // density, copy and visible controls.
  const others = brief?.audience?.others
  if (others !== undefined) {
    if (!Array.isArray(others)) errors.push("brief: audience.others must be a list")
    else for (const [index, entry] of others.entries()) {
      const label = entry?.who && !incomplete(entry.who) ? entry.who : `audience.others[${index}]`
      if (incomplete(entry?.who)) errors.push(`brief: ${label} needs a name`)
      if (!Array.isArray(entry?.needs) || !entry.needs.length || entry.needs.some(incomplete)) errors.push(`brief: ${label} needs what it wants that the primary does not`)
      if (incomplete(entry?.complexityConsequence)) errors.push(`brief: ${label} records no consequence for the interface, so nothing downstream can act on its presence`)
    }
  }
  return errors
}

export const createProjectBrief = async (projectRoot, input) => {
  const brief = buildProjectBriefDraft(input)
  const path = projectBriefPath(projectRoot)
  if (!await writeOnce(path, `${JSON.stringify(brief, null, 2)}\n`)) throw new Error("Refusing to overwrite .desyium/brief.json. Edit the authored brief directly.")
  return brief
}

export const loadProjectBrief = async (projectRoot, { optional = false } = {}) => {
  const path = projectBriefPath(projectRoot)
  if (!await exists(path)) {
    if (optional) return null
    throw new Error("Project brief is missing. Run desyium brief create.")
  }
  return readJson(path)
}

// endregion PROJECT BRIEF
