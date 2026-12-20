// How a generated form reads and writes a Frappe doctype over its own REST
// API. Permissions, uniqueness and business rules stay on the server; what it
// refuses comes back as words beside the field, or at the top of the form.
const headers = (more = {}) => ({ Accept: "application/json", "X-Frappe-CSRF-Token": globalThis.csrf_token ?? "None", ...more })
const plain = (html) => `${html ?? ""}`.replace(/<[^>]*>/g, "").trim()

export async function ask(path, init = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...init, headers: headers(init.headers) })
  const body = await response.json().catch(() => ({}))
  if (response.ok) return body
  let message = ""
  try { message = JSON.parse(body._server_messages ?? "[]").map((row) => plain(JSON.parse(row).message)).filter(Boolean).join(" ") } catch { message = "" }
  const error = new Error(body.exc_type === "TimestampMismatchError" ? "Someone else changed this while you had it open. Close it and open it again to see theirs." : message || (response.status === 403 ? "You are not allowed to do this." : "That did not save. Try again."))
  const missing = /MandatoryError.*?:\s*([a-z0-9_]+(?:,\s*[a-z0-9_]+)*)/.exec(`${body.exception ?? ""}`)
  if (missing) error.fields = Object.fromEntries(missing[1].split(/,\s*/).map((name) => [name, "This is needed."]))
  throw error
}

export function frappeRecords(doctype) {
  const at = (name) => `/api/resource/${encodeURIComponent(doctype)}${name ? `/${encodeURIComponent(name)}` : ""}`
  const json = { "Content-Type": "application/json" }
  return {
    load: async (name) => (await ask(at(name))).data,
    save: async (values, record) => (await ask(at(record?.name), { method: record?.name ? "PUT" : "POST", headers: json, body: JSON.stringify({ ...values, ...(record?.modified ? { modified: record.modified } : {}) }) })).data,
    remove: async (record) => { await ask(at(record.name), { method: "DELETE" }) },
    loadOptions: async (field, query) => (await ask(`/api/method/frappe.desk.search.search_link?${new URLSearchParams({ doctype: field.link, txt: query ?? "", page_length: "50" })}`)).message?.map((row) => ({ value: row.value, label: row.label ?? row.value })) ?? [],
    upload: async (file, field) => { const body = new FormData(); body.append("file", file); body.append("is_private", field.private === false ? "0" : "1"); return (await ask("/api/method/upload_file", { method: "POST", body })).message.file_url },
  }
}
