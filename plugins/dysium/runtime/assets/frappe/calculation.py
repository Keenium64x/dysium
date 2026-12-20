"""What a screen works out: a forecast, an order size, a roster, a price, a risk.

A calculation is described, not programmed. `desyium calculation make <id>`
writes `calculations/<id>.calculation.json`, and this reads the records it
names, runs the method it chose and hands back an answer in words, figures,
tables and charts for SystemCalculation to show. The methods are in `quant/`,
and each has to reproduce its published answers on this very site before its
first answer here is given.

  method         the method's key, one of those in quant/carried.json
  data           {"history": {"doctype", "fields": {"day": "posting_date",
                 "value": "items.qty"}, "filters", "order"}} where each table
                 the method takes is kept. A filter of "$item" is filled from
                 what the screen passes.
  settings       what the method is told
  settings_from  {"doctype", "name": "$item", "fields": {"order_cost":
                 "ordering_cost"}} for settings kept on a record
  ask            the settings a person may change on the screen

Only records the person asking may read are used, and the answer says how many.
"""

import hashlib
import json
import re
from datetime import date, datetime, timedelta
from decimal import Decimal
from importlib import metadata
from pathlib import Path

import frappe
from frappe import _

HERE = Path(__file__).parent
MOST = 100_000
KEPT_FOR = 24 * 60 * 60


def _spec(calculation_id):
	path = HERE / "calculations" / f"{calculation_id}.calculation.json"
	if not re.fullmatch(r"[a-z][a-z0-9-]{0,80}", str(calculation_id)) or not path.exists():
		frappe.throw(_("There is no such calculation."))
	return json.loads(path.read_text(encoding="utf-8"))


def _engine():
	from .quant import methods, registry  # noqa: F401  importing the methods registers them

	return registry


def _version():
	"""What an answer depends on besides the figures: the method files and the libraries here."""
	carried = json.loads((HERE / "quant" / "carried.json").read_text(encoding="utf-8"))
	libraries = []
	for wanted in carried["libraries"]:
		name = re.split(r"[<>=!~\[ ]", wanted)[0]
		try:
			libraries.append(f"{name} {metadata.version(name)}")
		except metadata.PackageNotFoundError as error:
			raise ImportError(name=name) from error
	return _digest([carried["files"], libraries])


def _digest(value):
	return hashlib.sha256(json.dumps(value, sort_keys=True, default=str).encode()).hexdigest()[:24]


def _plain(value):
	if isinstance(value, Decimal):
		return float(value)
	if isinstance(value, timedelta):
		return value.total_seconds()
	return value.isoformat() if isinstance(value, (date, datetime)) else value


def _fill(value, given):
	if isinstance(value, str) and value.startswith("$"):
		if given.get(value[1:]) in (None, ""):
			raise ValueError(_("Say which {0} this is for.").format(value[1:].replace("_", " ")))
		return given[value[1:]]
	if isinstance(value, dict):
		return {key: _fill(one, given) for key, one in value.items()}
	return [_fill(one, given) for one in value] if isinstance(value, list) else value


def _rows(source, given):
	columns = list(source["fields"])
	found = frappe.get_list(
		source["doctype"],
		fields=[f"{source['fields'][name]} as c{number}" for number, name in enumerate(columns)],
		filters=_fill(source.get("filters") or {}, given),
		order_by=source.get("order") or "creation asc",
		limit=MOST + 1,
	)
	if len(found) > MOST:
		raise ValueError(_("There are more than {0} {1} records. Narrow it down first.").format(f"{MOST:,}", source["doctype"]))
	return [{name: _plain(row[f"c{number}"]) for number, name in enumerate(columns)} for row in found]


def _kept_settings(spec, given):
	source = spec.get("settings_from")
	if not source:
		return {}
	doc = frappe.get_doc(source["doctype"], _fill(source["name"], given))
	doc.check_permission("read")
	return {name: _plain(doc.get(field)) for name, field in source["fields"].items()}


def prove(method):
	"""The method's published cases, run here. Once per set of files and libraries."""
	key = f"dysium_calculation_proof:{method}:{_version()}"
	proof = frappe.cache.get_value(key)
	if not proof:
		proof = _engine().prove(method)
		if proof["passed"]:
			frappe.cache.set_value(key, proof)
	return proof


def work_out(calculation_id, given=None, settings=None):
	"""The answer, or {"refused": why}. Server code and scheduled jobs call this; a screen calls `calculate`."""
	spec, given = _spec(calculation_id), given or {}
	about = {"id": spec["id"], "need": spec["need"], "method": spec["name"], "because": spec.get("because")}
	try:
		told = {**(spec.get("settings") or {}), **_kept_settings(spec, given), **{name: value for name, value in (settings or {}).items() if name in (spec.get("ask") or [])}}
		tables = {name: _rows(source, given) for name, source in (spec.get("data") or {}).items()}
		about["read"] = [{"doctype": spec["data"][name]["doctype"], "records": len(rows)} for name, rows in tables.items()]
		about["asked"] = [{**row, "value": told.get(row["name"], row.get("value"))} for row in spec.get("asks") or []]
		key = f"dysium_calculation:{_version()}:{_digest([spec['method'], tables, told])}"
		answer = frappe.cache.get_value(key)
		if not answer:
			proof = prove(spec["method"])
			if not proof["passed"]:
				frappe.log_error(title=f"{spec['method']} does not reproduce its published answers", message=json.dumps(proof["cases"], indent=1, default=str))
				return {**about, "refused": _("This method did not reproduce its published answers on this site, so its answer is not shown.")}
			answer = _engine().execute(spec["method"], tables, told).model_dump(mode="json")
			answer["proved"] = [case["source"] for case in proof["cases"]]
			frappe.cache.set_value(key, answer, expires_in_sec=KEPT_FOR)
		return {**about, **answer}
	except ImportError as error:
		return {**about, "refused": _("{0} is not installed on this site yet. Install the app's requirements: bench setup requirements --python").format(error.name)}
	except ValueError as error:
		# The method's own words for figures it cannot use: too few, a gap, a wrong kind.
		return {**about, "refused": str(error)}
	except ArithmeticError:
		frappe.log_error(title=f"{calculation_id} could not be worked out")
		return {**about, "refused": _("These figures have no answer with this method.")}


@frappe.whitelist()
def calculate(id, given=None, settings=None):
	return work_out(id, frappe.parse_json(given) or {}, frappe.parse_json(settings) or {})
