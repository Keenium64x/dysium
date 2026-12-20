import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// What already owns each kind of planning meaning, record and view in Dysium.
// the owner, 2026-12-15, after a separate system map and a hand-rendered tree page
// were built beside the product map and the workspace: "Why was this mistake
// allowed to happen in the first place". Both were possible because nothing a
// session read named the owner, and no station had to look for one. This file
// is that list; `desyium find` searches it, and a station marked ownerSearch
// cannot close until it names what it found.
const CATALOGUE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "catalogue", "owners.json")

export const loadOwners = (path = CATALOGUE) => JSON.parse(readFileSync(path, "utf8")).owners ?? []

const words = (text) => String(text ?? "").toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) ?? []

// A phrase from an owner's words found whole in the query counts most: "planning
// tree" must find the workspace even though "planning" alone also names the map.
export const findOwners = (query, owners = loadOwners()) => {
  const text = ` ${words(query).join(" ")} `
  const queryWords = new Set(words(query))
  if (!queryWords.size) return owners.map((owner) => ({ ...owner, score: 0 }))
  return owners
    .map((owner) => {
      let score = 0
      for (const phrase of owner.words ?? []) {
        const phraseWords = words(phrase)
        if (phraseWords.length && text.includes(` ${phraseWords.join(" ")} `)) score += 3 * phraseWords.length
      }
      for (const word of new Set(words(`${owner.id} ${owner.concept}`))) if (word.length > 3 && queryWords.has(word)) score += 1
      return { ...owner, score }
    })
    .filter((owner) => owner.score > 0)
    .sort((a, b) => b.score - a.score)
}

const MINIMUM_NONE_REASON = 40

// A station that decides how a need is met names the owner it extends, or says
// what it searched for and why nothing fitted. Either is checkable later; a
// silence is what let a second viewer be built beside the first.
export const validateOwnerSearch = (stationId, { existing = [], none = null } = {}, owners = loadOwners()) => {
  const known = new Map(owners.map((owner) => [owner.id, owner]))
  const named = [existing].flat().filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim())
  const reason = typeof none === "string" ? none.replace(/\s+/g, " ").trim() : ""
  if (!named.length && !reason) {
    throw new Error(`Station ${stationId} decides how a need is met, so it names what already owns that need before anything new is built.\nRun desyium find <the need in a few words>, then pass --existing-owner <id> (repeatable) for each owner the change extends, or --no-existing-owner "<what you searched for and why no owner fits>".\nOwners: ${[...known.keys()].join(", ")}`)
  }
  const unknown = named.filter((id) => !known.has(id))
  if (unknown.length) throw new Error(`Station ${stationId} names ${unknown.join(", ")}, which catalogue/owners.json does not list. Owners: ${[...known.keys()].join(", ")}`)
  if (!named.length && reason.length < MINIMUM_NONE_REASON) {
    throw new Error(`Station ${stationId} says nothing owns this need but not what was searched. State the desyium find words used and why no listed owner fits (at least ${MINIMUM_NONE_REASON} characters).`)
  }
  return named.length
    ? { existing: named.map((id) => ({ id, owner: known.get(id).owner })), none: null }
    : { existing: [], none: reason }
}
