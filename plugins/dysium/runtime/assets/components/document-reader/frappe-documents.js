// A document read into a form, over the reader this app holds
// (<app>.dysium.documents, written by `desyium form make <id> --reads`).
import { ask, frappeRecords } from "../record-form/frappe-records.js"

const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const post = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })

export function frappeDocuments(method) {
  const at = (name) => `/api/method/${method}.${name}`
  return {
    upload: frappeRecords("File").upload,
    // Asks until it is done. `said(stage)` hears each stage; the signal stops it.
    read: async ({ forms, file, again = false, said = () => {}, signal }) => {
      const begun = (await ask(at("start"), post({ forms, file_url: file, again: again ? 1 : 0 }))).message
      if (!begun.token) return begun
      const until = Date.now() + 180_000
      for (let wait = 700; Date.now() < until; wait = Math.min(3000, wait * 1.25)) {
        await pause(wait)
        if (signal?.aborted) return { stopped: true }
        const now = (await ask(`${at("status")}?${new URLSearchParams({ token: begun.token })}`)).message
        said(now.stage)
        if (now.stage === "done") return { token: begun.token, ...now.reading, same: now.same }
        if (now.stage === "none") return { none: now.say }
        if (now.stage === "failed") return { by_hand: now.say }
      }
      return { by_hand: "Reading is taking too long. Fill it in by hand, or try again later." }
    },
    settle: async (token, name) => (await ask(at("settle"), post({ token, name }))).message,
  }
}
