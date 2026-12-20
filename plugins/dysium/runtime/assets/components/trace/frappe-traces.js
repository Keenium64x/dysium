// One record's trace, from the walker this app holds (<app>.dysium.trace,
// written by `desyium trace make <id>`).
const plain = (html) => `${html ?? ""}`.replace(/<[^>]*>/g, "").trim()

export const frappeTrace = (method, id) => async (name) => {
  const response = await fetch(`/api/method/${method}?${new URLSearchParams({ id, name })}`, { credentials: "same-origin", headers: { Accept: "application/json" } })
  const body = await response.json().catch(() => ({}))
  if (response.ok) return body.message
  let message = ""
  try { message = JSON.parse(body._server_messages ?? "[]").map((row) => plain(JSON.parse(row).message)).filter(Boolean).join(" ") } catch { message = "" }
  throw new Error(message || (response.status === 403 ? "You are not allowed to see this." : "Its trail did not load. Try again."))
}
