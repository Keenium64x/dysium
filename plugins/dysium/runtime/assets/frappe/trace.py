"""A trace of one record: what led to it, what was done, where it stands, what
would move it on and everything it touches, for SystemTrace to draw.

A trace is described, not programmed. `desyium trace make <id> --doctype "X"`
writes `traces/<id>.trace.json` from the doctype's own links, and this walks
it. Anyone asking only ever sees the records they may open themselves.

  doctype    the record the trace is about, with `title`, `sub`, `when`
             naming its fields, and `stands` the field that says where it is
  came_from  the links that are causes: {"field"} or, for a pair that names
             any doctype, {"doctype_field", "field"}. A cause with a trace of
             its own is followed further back.
  touches    the other links: {"field"}
  joined     records that point here: {"doctype", "field"}
  steps      the fields whose changes are the trail, or {"table", "title",
             "sub", "when"} where the record keeps its own
  next       what would move it on: {"label", "action" or "to", "when"}
  tones      {"bad": [...], "warn": [...], "good": [...]} values of `stands`
  routes     {"Supplier": "/suppliers/{name}"} where each record opens
  build      "app.module.function" for a trace no description can hold: it is
             given the record's name and returns the same shape
"""

import json
import re
from pathlib import Path

import frappe
from frappe import _
from frappe.utils import format_date

HERE = Path(__file__).parent
GROUPS = ("before", "origin", "subject", "step", "now", "next", "linked")
FARTHEST = 4
MOST = 12


def _spec(trace_id=None, doctype=None):
	if trace_id:
		if not re.fullmatch(r"[a-z][a-z0-9-]{0,80}", str(trace_id)):
			frappe.throw(_("There is no such trace."))
		path = HERE / "traces" / f"{trace_id}.trace.json"
		return json.loads(path.read_text(encoding="utf-8")) if path.exists() else frappe.throw(_("There is no such trace."))
	for path in sorted((HERE / "traces").glob("*.trace.json")):
		spec = json.loads(path.read_text(encoding="utf-8"))
		if spec["doctype"] == doctype:
			return spec
	return None


def _open(doctype, name):
	"""The record, or nothing when it is gone or this person may not see it."""
	if not doctype or not name or not frappe.db.exists("DocType", doctype) or not frappe.db.exists(doctype, name):
		return None
	doc = frappe.get_doc(doctype, name)
	return doc if doc.has_permission("read") else None


def _called(doctype):
	"""A doctype by the name people use: without the app's own name in front."""
	app = HERE.parent.name.replace("_", " ")
	return doctype[len(app) + 1:].capitalize() if doctype.lower().startswith(f"{app.lower()} ") else doctype


def _title(doc, spec):
	"""What a person calls this record. A code for a name says nothing, so the
	first words of what it is about stand in for it."""
	if doc.doctype == "User":
		return frappe.utils.get_fullname(doc.name)
	if spec.get("title") and doc.get(spec["title"]):
		return _say(doc.get(spec["title"]), doc.meta.get_field(spec["title"]))
	title = doc.get_title() or doc.name
	if title != doc.name or not re.fullmatch(r"[a-z0-9]{10}", str(doc.name)):
		return str(title)
	told = next((doc.get(name) for name in (spec.get("summary"), "title", "subject", "description", "detail") if name and doc.get(name)), None)
	words = frappe.utils.strip_html(str(told or "")).strip().split("\n")[0]
	return (words[:77].rsplit(" ", 1)[0] + "...") if len(words) > 80 else words or f"{_called(doc.doctype)} {doc.name}"


def _say(value, field=None):
	if value in (None, ""):
		return None
	kind = getattr(field, "fieldtype", None)
	if kind == "Date" or kind == "Datetime" or hasattr(value, "strftime"):
		return format_date(value, "d MMM yyyy")
	if kind == "Link" and field.options == "User":
		return frappe.utils.get_fullname(value)
	said = str(value)[:140]
	return said[:1].upper() + said[1:] if kind == "Select" else said


def _node(doc, group, label, routes, **more):
	"""One record as a box, described by its own trace when it has one."""
	spec = _spec(doctype=doc.doctype) or {}
	meta = frappe.get_meta(doc.doctype)
	field = lambda name: meta.get_field(name) if name else None
	value = lambda name: _say(doc.get(name), field(name)) if name else None
	stands = spec.get("stands") or ("status" if meta.has_field("status") else None)
	tone = next((tone for tone, values in (spec.get("tones") or {}).items() if stands and str(doc.get(stands)) in map(str, values)), None)
	route = (routes or {}).get(doc.doctype) or (spec.get("routes") or {}).get(doc.doctype)
	# What something touches is dated only when its own trace says which day matters.
	day = spec.get("when") or (None if group == "linked" else "creation")
	return {"id": f"{doc.doctype}:{doc.name}", "group": group, "kind": frappe.scrub(doc.doctype), "label": label, "title": str(_title(doc, spec)),
		"sub": value(spec.get("sub")) or (value(stands) if stands else None), "when": _say(doc.get(day)) if day else None,
		**({"tone": tone} if tone else {}), **({"to": route.replace("{name}", frappe.utils.quoted(doc.name))} if route else {}), **more}


def _link(doc, row):
	"""Where one link leads, with its own words for how it is joined."""
	field = doc.meta.get_field(row["field"])
	doctype = doc.get(row["doctype_field"]) if row.get("doctype_field") else getattr(field, "options", None)
	return doctype, doc.get(row["field"]), row.get("label") or (getattr(field, "label", None) if not row.get("doctype_field") else _called(doctype or "")) or _("Joined to")


def _steps(doc, spec):
	said = spec.get("steps") or []
	if isinstance(said, dict):
		tell = lambda row, name: _say(row.get(name), row.meta.get_field(name)) if name else None
		return [{"id": f"step:{row.name}", "group": "step", "label": _("Step"), "title": str(tell(row, said["title"]) or _("Step")), "sub": tell(row, said.get("sub")), "when": tell(row, said.get("when") or "creation")} for row in (doc.get(said["table"]) or [])[-MOST:]]
	out = []
	if not said:
		return out
	for version in frappe.get_all("Version", filters={"ref_doctype": doc.doctype, "docname": doc.name}, fields=["name", "data", "owner", "creation"], order_by="creation desc", limit=60):
		for name, was, now in (json.loads(version.data or "{}").get("changed") or []):
			field = doc.meta.get_field(name)
			if name in said and field:
				out.append({"id": f"step:{version.name}:{name}", "group": "step", "label": field.label or name, "title": f"{_say(was, field) or _('Empty')} → {_say(now, field) or _('Empty')}", "sub": frappe.utils.get_fullname(version.owner), "when": _say(version.creation)})
	return out[:MOST][::-1]


def _holds(rule, doc):
	if not rule:
		return True
	value = str(doc.get(rule["field"]) or "")
	wanted = lambda want: value in map(str, want if isinstance(want, list) else [want])
	return wanted(rule["is"]) if "is" in rule else not wanted(rule["not"]) if "not" in rule else bool(value)


def walk(spec, name):
	subject = _open(spec["doctype"], name)
	if not subject:
		frappe.throw(_("That is not here, or you may not see it."), frappe.PermissionError)
	routes = spec.get("routes")
	nodes, edges = {}, []

	def add(node, source=None, target=None, **more):
		nodes.setdefault(node["id"], node)
		edge = {"source": source or node["id"], "target": target or node["id"], **more}
		if edge["source"] != edge["target"] and edge not in edges:
			edges.append(edge)

	about = _node(subject, "subject", _(spec.get("label") or _called(spec["doctype"])), routes)
	nodes[about["id"]] = about

	def causes(doc, rows, led_to, depth):
		for index, row in enumerate(rows or []):
			doctype, linked, label = _link(doc, row)
			found = _open(doctype, linked)
			if not found or f"{found.doctype}:{found.name}" in nodes:
				continue
			first = depth == 0 and not any(node["group"] == "origin" for node in nodes.values())
			node = _node(found, "origin" if first else "before", _(label), routes, **({} if first else {"parent": led_to}))
			add(node, node["id"], led_to)
			if depth + 1 < FARTHEST:
				causes(found, (_spec(doctype=found.doctype) or {}).get("came_from"), node["id"], depth + 1)

	causes(subject, spec.get("came_from"), about["id"], 0)

	last = about["id"]
	for step in _steps(subject, spec):
		add(step, last, step["id"])
		last = step["id"]
	stands = spec.get("stands")
	if stands and subject.get(stands):
		now = {"id": "now", "group": "now", "label": _("Now"), "title": str(_say(subject.get(stands), subject.meta.get_field(stands))), "when": _say(subject.modified), **({"tone": about["tone"]} if about.get("tone") else {})}
		add(now, last, "now")
		last = "now"
	for index, row in enumerate(spec.get("next") or []):
		if _holds(row.get("when"), subject):
			go = {"to": row["to"].replace("{name}", frappe.utils.quoted(subject.name))} if row.get("to") else {"action": row.get("action") or frappe.scrub(row["label"])}
			add({"id": f"next:{index}", "group": "next", "label": _("Next"), "title": _(row["label"]), **go}, last, f"next:{index}", dashed=True)

	for row in spec.get("touches") or []:
		doctype, linked, label = _link(subject, row)
		found = _open(doctype, linked)
		if found:
			add(_node(found, "linked", _(label), routes, parent=about["id"]), about["id"], f"{found.doctype}:{found.name}")
	for row in spec.get("joined") or []:
		if not frappe.db.exists("DocType", row["doctype"]):
			continue
		for other in frappe.get_list(row["doctype"], filters={row["field"]: subject.name, **({row["doctype_field"]: subject.doctype} if row.get("doctype_field") else {})}, pluck="name", limit=MOST, order_by="creation desc"):
			found = _open(row["doctype"], other)
			if found:
				add(_node(found, "linked", _(row.get("label") or _called(row["doctype"])), routes, parent=about["id"]), about["id"], f"{found.doctype}:{found.name}")
	return {"title": about["title"], "summary": _say(subject.get(spec.get("summary"))) if spec.get("summary") else None, "nodes": list(nodes.values()), "edges": edges}


@frappe.whitelist()
def trace(id, name):
	"""One record's trace. `id` is the trace, `name` the record."""
	spec = _spec(id)
	if not spec.get("build"):
		return walk(spec, name)
	if not _open(spec["doctype"], name):
		frappe.throw(_("That is not here, or you may not see it."), frappe.PermissionError)
	built = frappe.get_attr(spec["build"])(name)
	wrong = [node.get("id") for node in built.get("nodes") or [] if node.get("group") not in GROUPS]
	if wrong or not built.get("nodes"):
		frappe.throw(_("The trace {0} built something that cannot be drawn.").format(id))
	return built
