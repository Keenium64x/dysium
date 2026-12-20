import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { methodRoot } from "./machine.mjs"

// The context a routed request should receive, read off the operating-method
// owners rather than chosen from prose (executable-routing build f5e0f09b,
// row 3 of plan.routing_mechanisms): the recipe the verdict names, the block
// ids that recipe's `###` section lists, each block's File#Section from the
// index table, and whether an application named in the request is evidence
// only. Read Strategy step 3 says to inject only these blocks.

const tableRows = text => [...text.matchAll(/^\| `([a-z]+\.[a-z_.]+)` \| ([^|]+?) \|/gm)].map(m => [m[1], m[2].trim().replace(/^`|`$/g, "")])

// Shared Dysium blocks (project.desyium.*, project.dysium_frappe_standard, the
// builder backlog) belong to every project; any other project.<name> block is
// one product's memory.
const SHARED_PROJECT_BLOCK = /^project\.(?:desyium|dysium)/
const squash = (value) => `${value ?? ""}`.toLowerCase().replace(/[^a-z0-9]/g, "")

export function routeContext(recipe, { root = methodRoot(), request = "", projectName = null } = {}) {
  if (!recipe) return { recipe: null, blocks: [], sections: {}, applicationAsEvidence: false, because: "no recipe: the route named no plan" }
  // A computer with Dysium alone has no operating memory of its own: the plan and
  // the shipped router carry the route.
  if (!existsSync(resolve(root, "CONTEXT_INDEX.md"))) return { recipe, blocks: [], sections: {}, applicationAsEvidence: false, because: "no operating memory on this computer: the plan's stations and the dysium skill carry the route" }
  const index = readFileSync(resolve(root, "CONTEXT_INDEX.md"), "utf8")
  const recipes = readFileSync(resolve(root, "TASK_RECIPES.md"), "utf8")
  const heading = tableRows(index).find(([id]) => id === recipe)?.[1]
  if (!heading) throw new Error(`${recipe} is not in the Task Recipe Index of ${resolve(root, "CONTEXT_INDEX.md")}`)
  const lines = recipes.split(/\r?\n/)
  const start = lines.findIndex(line => line.trimEnd() === "### " + heading)
  if (start < 0) throw new Error("TASK_RECIPES.md has no section " + heading + " for " + recipe)
  const end = lines.findIndex((line, index) => index > start && /^#{1,3}\s/.test(line))
  const body = lines.slice(start + 1, end < 0 ? undefined : end).join("\n")
  const recipeBlocks = [...new Set([...body.matchAll(/`([a-z]+\.[a-z_.]+)`/g)].map(m => m[1]).filter(id => !id.startsWith("task.")))]
  // A recipe lists the project memory it was written for, and a route from
  // another project inherited it: a desktop-automation request was handed
  // project.<other> (DYI-a2a5547081d4). With the routing project known, another
  // product's block is withheld unless the request names that product.
  const ownProject = (id) => {
    if (!projectName || !id.startsWith("project.") || SHARED_PROJECT_BLOCK.test(id)) return true
    const name = squash(id.split(".")[1])
    return squash(projectName).startsWith(name) || `${request}`.toLowerCase().split(/[^a-z0-9]+/).some((word) => word.startsWith(name))
  }
  const blocks = recipeBlocks.filter(ownProject)
  const withheldProjectBlocks = recipeBlocks.filter((id) => !ownProject(id))
  const sections = Object.fromEntries(tableRows(index).filter(([id]) => blocks.includes(id) && !id.startsWith("task.")))
  const sharedSystem = /\b(router|recipe|desyium|dysium|principle|station|project memory|context index)\b/i.test(request)
  return { recipe, heading, blocks, sections, applicationAsEvidence: recipe === "task.problem_intake" && sharedSystem, ...(projectName ? { withheldProjectBlocks } : {}) }
}
