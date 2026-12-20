// One calculation's answer, from the runner this app holds
// (<app>.dysium.calculation, written by `desyium calculation make <id>`).
const plain = (html) => `${html ?? ""}`.replace(/<[^>]*>/g, "").trim()

export const frappeCalculation = (method, id) => async (given = {}, settings = {}) => {
  const response = await fetch(`/api/method/${method}?${new URLSearchParams({ id, given: JSON.stringify(given), settings: JSON.stringify(settings) })}`, { credentials: "same-origin", headers: { Accept: "application/json" } })
  const body = await response.json().catch(() => ({}))
  if (response.ok) return body.message
  let message = ""
  try { message = JSON.parse(body._server_messages ?? "[]").map((row) => plain(JSON.parse(row).message)).filter(Boolean).join(" ") } catch { message = "" }
  throw new Error(message || (response.status === 403 ? "You are not allowed to see the records this is worked out from." : "It could not be worked out just now. Try again."))
}
