#!/usr/bin/env python3
import os
import argparse
import json
import re
import subprocess
from pathlib import Path


# =============================================================================
# region DESYIUM REUSE RESOLUTION
# =============================================================================

KINDS = {
    "component": ("components", "component"),
    "component-job": ("component-jobs", "component-job"),
    "primitive": ("primitives", "primitive"),
    "recipe": ("recipes", "recipe"),
    "block": ("blocks", "block"),
    "block-type": ("block-types", "block-type"),
    "theme": ("themes", "theme"),
}

TERM_FORMS = {
    "animations": "animation",
    "buttons": "button",
    "cards": "card",
    "components": "component",
    "fields": "field",
    "gradients": "gradient",
    "motion": "animation",
    "prices": "price",
    "pricing": "price",
    "primitives": "primitive",
    "sections": "block",
    "themes": "theme",
}

STOP_TERMS = {
    "a", "add", "adjust", "an", "and", "as", "build", "change", "correct", "create", "data", "delete", "edit", "existing", "fix", "for", "from", "in", "into", "make", "me", "of", "on", "or", "preserve", "selected", "show", "system", "the", "this", "through", "to", "update", "use", "while", "with",
}

KIND_INTENT = {
    "component": {"button", "card", "component", "control", "dialog", "drawer", "field", "input", "navigation", "price", "stat"},
    "primitive": {"atmosphere", "field", "glow", "gradient", "grid", "lighting", "pattern", "primitive", "surface", "texture"},
    "block": {"block", "hero", "section"},
    "block-type": {"block", "hero", "section"},
    "theme": {"brand", "palette", "theme", "typography"},
    "experience": {"animation", "gsap", "interaction", "motion", "scroll", "three"},
    "feature": {"animation", "composition", "effect", "interaction", "motion"},
}


def run(cli, project, *args):
    command = [*cli, *args, "--cwd", str(project)]
    completed = subprocess.run(command, text=True, capture_output=True)
    return {"command": command, "exitCode": completed.returncode, "stdout": completed.stdout, "stderr": completed.stderr}


def lexical_terms(value):
    """Split prose, kebab case, and public SystemOwner names into comparable terms."""
    expanded = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", value)
    return re.findall(r"[a-z0-9]+", expanded.lower())


def normalized_terms(value):
    return {TERM_FORMS.get(term, term) for term in lexical_terms(value) if term not in STOP_TERMS}


def preferred_kinds(need):
    terms = normalized_terms(need)
    return {kind for kind, signals in KIND_INTENT.items() if terms & {TERM_FORMS.get(term, term) for term in signals}}


def score_record(record, need, preferred):
    terms = normalized_terms(need)
    haystack = " ".join(str(record.get(key, "")) for key in ["id", "name", "job", "purpose", "category", "semanticJob"])
    matched = sorted(terms & normalized_terms(haystack))
    kind_bonus = 8 if record.get("kind") in preferred else 0
    selected_bonus = 4 if record.get("selected") else 0
    ready_bonus = 2 if record.get("status") in {None, "ready", "approved", "reference", "ready-template"} else 0
    return len(matched) * 3 + kind_bonus + selected_bonus + ready_bonus, matched


def owner_matches(record):
    return bool(record.get("matchedEvidence")) and record.get("kind") in {"component", "primitive", "recipe", "block", "theme", "experience", "feature"}


def required_owners(candidates):
    """Return the smallest executable owner set covering distinct request terms."""
    required = []
    covered = set()
    for candidate in candidates:
        evidence = set(candidate.get("matchedEvidence", []))
        if not owner_matches(candidate) or evidence <= covered:
            continue
        required.append(candidate)
        covered.update(evidence)
    return required


def load_config(project):
    path = project / "desyium.config.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def parse_table_ids(output):
    return sorted(set(re.findall(r"│\s*\d+\s*│\s*'([^']+)'", output)))


def search_queries(need):
    terms = [TERM_FORMS.get(term, term) for term in lexical_terms(need) if len(term) > 2 and term not in STOP_TERMS]
    return [need, *terms]


def info_candidates(cli, project, kind, ids):
    records = []
    for record_id in ids:
        result = run(cli, project, "info", KINDS[kind][1], record_id)
        if result["exitCode"] == 0:
            records.append(parse_json_output(result["stdout"]))
    return records


def parse_json_output(output):
    decoder = json.JSONDecoder()
    for index, character in enumerate(output):
        if character not in "[{":
            continue
        try:
            value, _ = decoder.raw_decode(output[index:])
            return value
        except json.JSONDecodeError:
            continue
    raise json.JSONDecodeError("No JSON value found in command output", output, 0)


def declared_public_export(record):
    if record.get("kind") == "component":
        exports = record.get("exports") or []
        declared = next((entry.get("public") for entry in exports if entry.get("public")), None)
        if declared:
            return declared
    if record.get("kind") in {"component", "block"}:
        return f"System{''.join(part.title() for part in record['id'].split('-'))}"
    return None


def resolve(cli, project, need, requested_kinds):
    config = load_config(project)
    intent = preferred_kinds(need) & set(requested_kinds)
    candidates = []
    traces = []
    for kind in requested_kinds:
        if kind in {"experience", "feature"}:
            action = [kind, "find", need] if kind == "experience" else [kind, "plan", "--need", need, "--json"]
            result = run(cli, project, *action)
            traces.append(result)
            if result["exitCode"] == 0 and kind == "experience":
                for record_id in parse_table_ids(result["stdout"]):
                    shown = run(cli, project, "experience", "show", record_id)
                    if shown["exitCode"] == 0:
                        candidates.append({"kind": kind, **json.loads(shown["stdout"])})
            elif result["exitCode"] == 0:
                plan = json.loads(result["stdout"])
                candidates.extend({"kind": kind, **record} for record in plan.get("selected", []))
            continue
        ids = set()
        for query in search_queries(need):
            result = run(cli, project, "list", KINDS[kind][0], query)
            traces.append(result)
            if result["exitCode"] == 0:
                ids.update(parse_table_ids(result["stdout"]))
        candidates.extend({"kind": kind, **record} for record in info_candidates(cli, project, kind, sorted(ids)))

    selection_keys = {"component": "components", "primitive": "primitives", "block": "blocks", "theme": "theme"}
    unique = {(record["kind"], record["id"]): record for record in candidates}
    candidates = list(unique.values())
    for record in candidates:
        key = selection_keys.get(record["kind"])
        selected_value = config.get(key) if key else None
        record["selected"] = record.get("id") == selected_value if key == "theme" else record.get("id") in (selected_value or [])
        record["score"], record["matchedEvidence"] = score_record(record, need, intent)
        record["publicExport"] = declared_public_export(record) if record["selected"] else None
    candidates.sort(key=lambda item: (-item["score"], item["kind"], item["id"]))
    owners = required_owners(candidates)
    selected = owners[0] if owners else None
    return {
        "job": need,
        "preferredKinds": sorted(intent),
        "catalogueMatches": candidates,
        "projectMatches": [item for item in candidates if item["selected"]],
        "selectedOwner": selected,
        "requiredOwners": owners,
        "publicExport": selected.get("publicExport") if selected else None,
        "gap": None if selected else f"No catalogue record matched {need!r}. Record the exact job gap before creating project-owned source.",
        "trace": [{"command": item["command"], "exitCode": item["exitCode"], "stderr": item["stderr"].strip()} for item in traces],
    }


def main():
    parser = argparse.ArgumentParser(description="Resolve ranked Desyium reuse candidates without inventing owners.")
    parser.add_argument("--project", required=True, type=Path)
    parser.add_argument("--need", required=True)
    parser.add_argument("--kind", action="append", choices=[*KINDS, "experience", "feature"])
    parser.add_argument("--cli", default=os.environ.get("DESYIUM_CLI", "desyium"))
    args = parser.parse_args()
    kinds = args.kind or ["component", "component-job", "primitive", "recipe", "block", "block-type", "experience", "feature"]
    result = resolve(args.cli.split(), args.project.resolve(), args.need, kinds)
    print(json.dumps(result, indent=2))
    if result["gap"]:
        raise SystemExit(2)


if __name__ == "__main__":
    main()

# endregion DESYIUM REUSE RESOLUTION
