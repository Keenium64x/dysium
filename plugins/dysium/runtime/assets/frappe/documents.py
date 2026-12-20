"""Documents read into this app's forms. Each call checks who is asking.

Upload a paper, `start` it, ask `status` until it is done, show the form, save
it the way it is always saved, then `settle` files the paper on the record.
Reading writes nothing to any record.

Site config (common_site_config.json or site_config.json):
  "document_reading": {
    "approved": true,              papers may be sent to the models below
    "models": [{"provider": "google", "model": "gemini-2.5-flash", "key": "gemini_api_key"},
               {"provider": "openai", "model": "...", "base_url": "...", "key": "router_api_key"}]
  }
A model's "key" is the name of the config entry holding it, never the key.
"""

import json
import re
from pathlib import Path

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit

from . import reading

HERE = Path(__file__).parent
KEPT = 6 * 3600
MOST_BYTES = 10_000_000
DEFAULT_MODELS = [{"provider": "google", "model": "gemini-2.5-flash", "key": "gemini_api_key"}, {"provider": "google", "model": "gemini-2.5-flash-lite", "key": "gemini_api_key"}]


def form_named(form_id):
	if not re.fullmatch(r"[a-z][a-z0-9-]{0,80}", str(form_id or "")):
		frappe.throw(_("There is no such form."))
	path = HERE / "forms" / f"{form_id}.form.json"
	if not path.exists():
		frappe.throw(_("There is no such form."))
	return json.loads(path.read_text(encoding="utf-8"))


def settings():
	said = frappe.conf.get("document_reading") or {}
	models = []
	for row in said.get("models") or DEFAULT_MODELS:
		key = frappe.conf.get(row["key"]) if row.get("key") else None
		if key or row.get("base_url"):
			models.append({**row, "key": key})
	return {**said, "models": models, "ready": bool(said.get("approved") and models)}


def _key(token):
	return f"dysium:reading:{token}"


def _state(token):
	state = frappe.cache.get_value(_key(str(token or "")[:40])) if token else None
	if not state or state["user"] != frappe.session.user:
		frappe.throw(_("This reading has run out. Add the document again."))
	return state


def _keep(state):
	frappe.cache.set_value(_key(state["token"]), state, expires_in_sec=KEPT)


def _file(file_url):
	name = frappe.db.get_value("File", {"file_url": file_url, "owner": frappe.session.user}, "name", order_by="creation desc") or frappe.db.get_value("File", {"file_url": file_url}, "name")
	if not name:
		frappe.throw(_("That document is not here. Add it again."))
	file = frappe.get_doc("File", name)
	file.check_permission("read")
	return file


def _already(file, forms):
	"""The same document, filed on a record before: known by what it holds."""
	if not file.content_hash:
		return None
	for row in frappe.get_all("File", filters={"content_hash": file.content_hash, "attached_to_doctype": ["in", [form["doctype"] for form in forms]], "name": ["!=", file.name]}, fields=["attached_to_doctype", "attached_to_name"], limit=5):
		if frappe.db.exists(row.attached_to_doctype, row.attached_to_name) and frappe.has_permission(row.attached_to_doctype, "read", row.attached_to_name):
			return {"doctype": row.attached_to_doctype, "name": row.attached_to_name, "how": "document"}
	return None


def _same_record(form, values):
	"""The same paper in another picture: `reading.unique` names the fields
	that together can only be one record, like supplier and invoice number."""
	names = (form.get("reading") or {}).get("unique") or []
	if not names or any(values.get(name) in (None, "") for name in names):
		return None
	found = frappe.get_list(form["doctype"], filters={name: values[name] for name in names}, pluck="name", limit=1)
	return {"doctype": form["doctype"], "name": found[0], "how": "numbers"} if found else None


def _on_file(form):
	"""What a link field may name, only as far as this person may see it."""
	seen, rules = {}, (form.get("reading") or {}).get("links") or {}

	def look_up(field):
		doctype, rule = field.get("link") or field.get("options"), rules.get(field["name"]) or {}
		if not isinstance(doctype, str):
			return []
		if field["name"] not in seen:
			title = frappe.get_meta(doctype).get_title_field() or "name"
			rows = frappe.get_list(doctype, fields=list({"name", title}), filters=rule.get("filters") or {}, limit=2000, order_by="modified desc")
			known = [(row["name"], row.get(title) or row["name"]) for row in rows]
			# The words a person has matched by hand before, on the same kind of paper.
			learned = rule.get("learned") or {}
			if learned:
				mine = dict(known)
				known += [(row[learned["means"]], row[learned["said"]]) for row in frappe.get_all(learned["doctype"], fields=[learned["means"], learned["said"]], filters={learned["said"]: ["is", "set"]}, limit=5000, order_by="modified desc") if row[learned["means"]] in mine]
			seen[field["name"]] = known
		return seen[field["name"]]

	return look_up


@frappe.whitelist()
def ready():
	"""Whether this site may read documents. The form works either way."""
	return {"ready": settings()["ready"], "most_bytes": MOST_BYTES}


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=60, seconds=3600)
def start(forms, file_url, again=0):
	"""Begin reading an uploaded document into whichever of `forms` it is for."""
	chosen = [form_named(name) for name in frappe.parse_json(forms)][:12]
	chosen = [form for form in chosen if frappe.has_permission(form["doctype"], "create")]
	if not chosen:
		frappe.throw(_("You are not allowed to add this."), frappe.PermissionError)
	file = _file(file_url)
	if (file.file_size or 0) > MOST_BYTES:
		frappe.throw(_("That document is larger than {0} MB.").format(MOST_BYTES // 1_000_000))
	if not frappe.utils.cint(again) and (known := _already(file, chosen)):
		return {"already": known}
	if not settings()["ready"]:
		return {"by_hand": _("Reading is not switched on here, so fill it in by hand. The document stays attached.")}
	state = {"token": frappe.generate_hash(length=24), "user": frappe.session.user, "stage": "reading", "file": file.name, "forms": [form["id"] for form in chosen]}
	_keep(state)
	frappe.enqueue(run, queue="short", timeout=280, token=state["token"], now=bool(frappe.flags.in_test))
	return {"token": state["token"]}


def run(token, model=None):
	"""The reading itself, in the background. `model` is only given by tests."""
	state = frappe.cache.get_value(_key(token))
	if not state:
		return
	said = settings()
	forms = [form_named(name) for name in state["forms"]]
	try:
		data = frappe.get_doc("File", state["file"]).get_content()
		data = data.encode() if isinstance(data, str) else data
		look_up = {form["id"]: _on_file(form) for form in forms}
		known = {}
		for form in forms:
			for field in reading.readable(form):
				if reading._kind(field) == "link":
					labels = [label for _id, label in look_up[form["id"]](field)]
					if len(labels) <= 120:
						known[field.get("label") or field["name"]] = labels
		found = reading.read(data, forms, model or reading.model_from(said["models"]), known=known, words_only=bool(said.get("words_only")), answer_as=said.get("answer_as") or "tool")
		if not found["form"]:
			state.update(stage="none", say=found["because"])
		else:
			form = next(row for row in forms if row["id"] == found["form"])
			state["stage"] = "matching"
			_keep(state)
			reading.match_links(form, found, look_up[form["id"]])
			# The paper goes in the form's own file field, when it has one.
			holder = next((field["name"] for field in form["fields"] if reading._kind(field) in ("file", "image") and field.get("read") is not False), None)
			if holder:
				found["values"][holder] = frappe.db.get_value("File", state["file"], "file_url")
			state.update(stage="done", reading=found, same=_same_record(form, found["values"]))
	except ValueError as problem:
		state.update(stage="failed", say=str(problem) if type(problem) is ValueError else _("The document could not be read. Fill it in by hand."))
	except Exception:
		# The paper itself never goes into the log.
		frappe.log_error(title="Document reading failed", message=frappe.get_traceback(with_context=False))
		state.update(stage="failed", say=_("The document could not be read just now. Fill it in by hand, or try again."))
	_keep(state)


@frappe.whitelist()
def status(token):
	state = _state(token)
	return {key: state.get(key) for key in ("stage", "say", "reading", "same")}


@frappe.whitelist(methods=["POST"])
def settle(token, name):
	"""After the form is saved: the document is filed on the record, with a
	note of what was changed by hand."""
	state = _state(token)
	found = state.get("reading") or {}
	form = form_named(found.get("form") or state["forms"][0])
	doc = frappe.get_doc(form["doctype"], name)
	doc.check_permission("write")
	file = frappe.get_doc("File", state["file"])
	file.check_permission("read")
	if not file.attached_to_name:
		file.db_set({"attached_to_doctype": doc.doctype, "attached_to_name": doc.name})
	fixed = reading.changed(form, found.get("values") or {}, doc.as_dict())
	doc.add_comment("Info", _("Read from {0} and checked.").format(frappe.utils.escape_html(file.file_name)) + (" " + _("Changed by hand: {0}.").format(", ".join(map(frappe.utils.escape_html, fixed))) if fixed else ""))
	return {"changed": fixed}
