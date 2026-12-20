#!/usr/bin/env python3
import os
import argparse
import hashlib
import json
import re
import shlex
import subprocess
import sys
from pathlib import Path

from resolve_reuse import KINDS, resolve


# =============================================================================
# region WEBSITE OPERATION COMPILER
# =============================================================================

MUTATING_VERBS = {"create", "update", "remove", "migrate", "sync", "recover"}

VERB_SIGNALS = {
    "remove": {"delete", "remove", "drop", "deselect"},
    "create": {"add", "build", "create", "make", "new", "scaffold"},
    "migrate": {"migrate", "migration", "upgrade"},
    "sync": {"regenerate", "sync"},
    "validate": {"audit", "check", "prove", "test", "validate", "verify"},
    "recover": {"recover", "restore", "revert", "rollback", "undo"},
    "read": {"find", "inspect", "list", "read", "show"},
    "update": {"adjust", "change", "correct", "edit", "fix", "redesign", "replace", "update"},
}

FAMILY_SIGNALS = {
    "typography": {"font", "fonts", "type", "typeface", "typography"},
    "connection": {"adjacent", "between", "connection", "connector", "continuity", "flush", "handoff", "overlap", "seam", "transition"},
    "motion-experience": {"animate", "animation", "gsap", "interaction", "microinteraction", "motion", "parallax", "scroll", "scrolltrigger", "three", "threejs", "webgl"},
    "component": {"accordion", "button", "card", "checkbox", "combobox", "control", "dialog", "drawer", "field", "form", "input", "link", "menu", "navigation", "price", "select", "stat", "switch", "tab", "textarea"},
    "primitive-surface": {"atmosphere", "field", "glow", "gradient", "grid", "illumination", "light", "lighting", "material", "pattern", "primitive", "surface", "texture", "wash"},
    "block": {"band", "block", "callout", "cta", "feature", "footer", "hero", "section", "testimonial"},
    "page-route": {"page", "route", "screen", "site", "website"},
    "brand-theme": {"brand", "moodboard", "palette", "theme", "voice"},
    "desyium-operation": {"desyium", "registry", "doctor", "catalogue"},
}

REUSE_KINDS = {
    "component": ["component", "component-job"],
    "primitive-surface": ["primitive", "recipe"],
    "block": ["block", "block-type"],
    "connection": ["primitive", "recipe", "block-type"],
    "motion-experience": ["experience", "feature"],
    "brand-theme": ["theme"],
    "typography": ["theme"],
    "page-route": ["block-type", "block"],
}

PRINCIPLE_ROUTES = {
    "brand-theme": ("complete-theme", "theme"),
    "typography": ("complete-theme", "tokens"),
    "component": ("component-primitive-selection", "component"),
    "primitive-surface": ("foundation-proof", "primitive"),
    "block": ("block-production", "block"),
    "connection": ("cross-block-composition", "transition"),
    "page-route": ("page-block-architecture", "page"),
    "motion-experience": ("experience-production", "experience"),
    "desyium-operation": ("product-validation", "validation"),
}

GENERATED_MARKERS = (
    "/src/desyium/",
    "/src/styles/desyium/",
    "/dist/",
    "/build/",
    "/public/assets/",
)

PROJECT_OWNED_SYSTEM_FILES = {
    "index.custom.js",
    "index.custom.jsx",
    "index.custom.ts",
    "index.custom.tsx",
    "index.custom.d.ts",
}

UNSUPPORTED_REMOVALS = {"brand-theme", "typography", "connection", "motion-experience", "page-route"}
CONNECTION_RUNTIME_CONTRACT = "flush-primitive-termination-v2"
DESYIUM_DISTRIBUTION_PACKAGE = "@keenium86x/desyium"
DESYIUM_DISTRIBUTION_BIN = "bin/desyium.mjs"


def words(value):
    return set(re.findall(r"[a-z0-9]+", value.lower().replace("three.js", "threejs")))


def classify_request(request, explicit_verb=None, explicit_family=None):
    terms = words(request)
    verb = explicit_verb
    if not verb:
        verb = next((candidate for candidate, signals in VERB_SIGNALS.items() if terms & signals), "update")

    family_scores = {
        family: len(terms & signals)
        for family, signals in FAMILY_SIGNALS.items()
    }
    family = explicit_family or max(family_scores, key=family_scores.get)
    if not explicit_family and family_scores[family] == 0:
        family = "page-route"

    correction = verb == "update" and bool(terms & {"align", "broken", "correct", "fix", "inconsistent", "match", "wrong"})
    operation = "exact-correction" if correction else family
    return {
        "verb": verb,
        "operation": operation,
        "artifactFamily": family,
        "exactCorrection": correction,
        "matchedTerms": sorted(terms & FAMILY_SIGNALS.get(family, set())),
    }


def run_json(cli, project, *args):
    command = [*cli, *args, "--cwd", str(project)]
    completed = subprocess.run(command, text=True, capture_output=True)
    result = {
        "command": command,
        "exitCode": completed.returncode,
        "stderr": completed.stderr.strip(),
    }
    if completed.returncode == 0:
        try:
            result["data"] = json.loads(completed.stdout)
        except json.JSONDecodeError:
            output = completed.stdout.strip()
            start = min((position for position in [output.find("{"), output.find("[")] if position >= 0), default=-1)
            if start >= 0:
                try:
                    result["data"] = json.loads(output[start:])
                except json.JSONDecodeError:
                    result["stdout"] = output
                    result["error"] = "Command did not return parseable JSON."
            else:
                result["stdout"] = output
                result["error"] = "Command did not return JSON."
    else:
        result["stdout"] = completed.stdout.strip()
    return result


def load_approved_brand(project):
    brand_path = project / ".desyium" / "brand.json"
    if not brand_path.exists():
        return None
    try:
        brand = json.loads(brand_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    return brand if brand.get("status") == "approved" and brand.get("id") else None


def is_desyium_distribution(project):
    package_path = project / "package.json"
    if not package_path.exists():
        return False
    try:
        package = json.loads(package_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return False
    bins = package.get("bin", {})
    return package.get("name") == DESYIUM_DISTRIBUTION_PACKAGE and DESYIUM_DISTRIBUTION_BIN in bins.values()


def command_text(command):
    return shlex.join(str(item) for item in command)


# region AUTHORITATIVE CONTEXT OWNERSHIP AND PRODUCT DISCOVERY
def context_owner():
    """The folder above this computer's operating method, where it has one."""
    method = os.environ.get("DESYIUM_METHOD_ROOT")
    if not method:
        try:
            method = json.loads((Path.home() / ".desyium/config.json").read_text(encoding="utf-8")).get("methodRoot")
        except (OSError, json.JSONDecodeError):
            return None
    return Path(method).resolve().parent if method else None


def is_context_operation(project, args):
    owner = context_owner()
    return (owner is not None and args.family == "desyium-operation" and bool(args.target) and bool(args.file)
            and project.resolve() == owner
            and Path(__file__).resolve().is_relative_to(owner)
            and (owner / "working_method/CONTEXT_INDEX.md").is_file())


def context_files(project, paths):
    files, errors = [], []
    for value in paths:
        requested = Path(value)
        target = (requested if requested.is_absolute() else project / requested).resolve()
        try:
            bounded = target.relative_to(project.resolve())
            if not bounded.parts or target.exists() and not target.is_file():
                raise ValueError("A directory is not an exact file")
            files.append(bounded.as_posix())
        except ValueError:
            errors.append(f"Context file is not confined to its exact authoritative owner: {value}")
    return sorted(set(files)), errors


def context_recovery_plan(project, files, operation_id):
    originals = []
    for name in files:
        path = project / name
        backup = project / ".desyium/context-recovery" / operation_id / name
        try:
            backup.resolve().relative_to(project.resolve())
        except ValueError:
            return {"safe": False, "reason": "Context backup escapes the authoritative owner"}
        raw = path.read_bytes() if path.exists() else None
        originals.append({"file": name, "existed": raw is not None,
                          "expectedHash": hashlib.sha256(raw).hexdigest() if raw is not None else None,
                          "backupPath": str(backup),
                          "backupHash": hashlib.sha256(backup.read_bytes()).hexdigest() if backup.is_file() else None})
    return {"safe": True, "kind": "authoritative-context", "operationId": operation_id,
            "root": str(project), "originals": originals,
            "snapshotRequired": True,
            "action": "snapshot exact original bytes or absence, then compare current hashes before mutation; mismatches require conflict recovery",
            "restorePolicy": "Restore only this operation's files after checking the current result; never overwrite a concurrent writer"}


def normalized_files(project, paths):
    files = []
    errors = []
    for value in paths:
        path = Path(value)
        if path.is_absolute():
            try:
                path = path.resolve().relative_to(project.resolve())
            except ValueError:
                errors.append(f"Allowed file is outside the frontend root: {value}")
                continue
        normalized = path.as_posix()
        while normalized.startswith("./"):
            normalized = normalized[2:]
        if not normalized or normalized == "." or normalized.startswith("../"):
            errors.append(f"Allowed file is not a bounded project path: {value}")
            continue
        files.append(normalized)
    return sorted(set(files)), errors


def has_product_authority(project):
    if any((project / path).exists() for path in [".desyium/project-authority.json", ".desyium/product-map/manifest.json"]):
        return True
    for path in (project / ".desyium/question-workflow").glob("*.json"):
        if path.name == "active.json":
            continue
        try:
            work = json.loads(path.read_text(encoding="utf-8"))
            if work.get("productBindingRequirement", {}).get("required") or work.get("productBinding"):
                return True
        except (OSError, ValueError):
            return True
    return False

# endregion AUTHORITATIVE CONTEXT OWNERSHIP AND PRODUCT DISCOVERY


def generated_files(config):
    system = config.get("paths", {}).get("system", "src/desyium").strip("/")
    styles = config.get("paths", {}).get("styles", "src/styles/desyium").strip("/")
    return [
        f"{system}/**",
        f"!{system}/index.custom.*",
        f"{styles}/canonical.generated.css",
        f"{styles}/theme.generated.css",
        "public/assets/**",
        "dist/**",
        "build/**",
    ]


def is_generated(path, config):
    normalized = f"/{path.strip('/')}"
    system = f"/{config.get('paths', {}).get('system', 'src/desyium').strip('/')}"
    styles = f"/{config.get('paths', {}).get('styles', 'src/styles/desyium').strip('/')}"
    if normalized.startswith(system + "/") and normalized.rsplit("/", 1)[-1] in PROJECT_OWNED_SYSTEM_FILES:
        return False
    return normalized == system or normalized.startswith(system + "/") or normalized.startswith(styles + "/") or any(marker in normalized + "/" for marker in GENERATED_MARKERS)


def connection_runtime_capability(project, config):
    system = config.get("paths", {}).get("system", "src/desyium").strip("/")
    runtime = project / system / "block-connection-runtime.js"
    if not runtime.exists():
        return {"valid": False, "path": runtime.as_posix(), "contract": None}
    source = runtime.read_text(encoding="utf-8")
    match = re.search(r'BLOCK_CONNECTION_RUNTIME_CONTRACT\s*=\s*["\']([^"\']+)["\']', source)
    contract = match.group(1) if match else None
    return {"valid": contract == CONNECTION_RUNTIME_CONTRACT, "path": runtime.as_posix(), "contract": contract}


def theme_authority(theme):
    tokens = theme.get("tokens", {}) if theme else {}
    fonts = {key: tokens.get(key) for key in ["--font-family-a", "--font-family-b", "--font-family-c"]}
    semantic_names = [
        "--theme-canvas",
        "--theme-surface",
        "--theme-surface-raised",
        "--theme-text",
        "--theme-text-muted",
        "--theme-primary",
        "--theme-primary-foreground",
        "--theme-border",
    ]
    semantics = {key: tokens.get(key) for key in semantic_names}
    return {
        "id": theme.get("id") if theme else None,
        "status": theme.get("status") if theme else None,
        "purpose": theme.get("purpose") if theme else None,
        "fontRoles": fonts,
        "semanticTokens": semantics,
        "componentPresets": theme.get("componentTreatment", {}).get("presets", {}) if theme else {},
        "primitivePolicy": theme.get("primitiveTreatment") if theme else None,
        "blockPolicy": theme.get("blockTreatment") if theme else None,
        "motionPolicy": theme.get("motion") if theme else None,
        "responsivePolicy": theme.get("responsive") if theme else None,
        "prohibitions": theme.get("prohibitions", []) if theme else [],
    }


def owner_export_exists(project, owner):
    if not owner or owner.get("kind") not in {"component", "block"} or not owner.get("selected"):
        return None
    expected = owner.get("publicExport")
    if not expected:
        expected = "System" + "".join(part.title() for part in owner["id"].split("-"))
    route = project / "src/desyium" / ("components.generated.js" if owner.get("kind") == "component" else "blocks.generated.js")
    if not route.exists():
        return False
    return expected in route.read_text(encoding="utf-8", errors="ignore")


def compact_reuse(result):
    if not result:
        return None
    keep = []
    for record in result.get("catalogueMatches", []):
        keep.append({
            key: record.get(key)
            for key in ["kind", "id", "name", "job", "purpose", "semanticJob", "status", "selected", "score", "matchedEvidence", "publicExport", "publicExportVerified"]
            if record.get(key) is not None
        })
        if len(keep) == 5:
            break
    owner = result.get("selectedOwner")
    compact_owner = None
    if owner:
        compact_owner = {
            key: owner.get(key)
            for key in ["kind", "id", "name", "job", "purpose", "semanticJob", "status", "selected", "matchedEvidence", "publicExport", "publicExportVerified"]
            if owner.get(key) is not None
        }
    return {
        "job": result.get("job"),
        "preferredKinds": result.get("preferredKinds", []),
        "selectedOwner": compact_owner,
        "requiredOwners": [
            {
                key: owner.get(key)
                for key in ["kind", "id", "name", "job", "purpose", "semanticJob", "status", "selected", "matchedEvidence", "publicExport", "publicExportVerified"]
                if owner.get(key) is not None
            }
            for owner in result.get("requiredOwners", [])
        ],
        "catalogueMatches": keep,
        "gap": result.get("gap"),
    }


def resolve_owners(cli, project, request, family, explicit_owner_ids=None):
    kinds = REUSE_KINDS.get(family, [])
    if not kinds:
        return None
    result = resolve(cli, project, request, kinds)
    if not explicit_owner_ids:
        return result

    candidates = result.get("catalogueMatches", [])
    explicit = []
    missing = []
    for owner_id in explicit_owner_ids:
        matches = [item for item in candidates if item.get("id") == owner_id and item.get("kind") in {"component", "primitive", "recipe", "block", "theme", "experience", "feature"}]
        if not matches:
            direct = resolve(cli, project, owner_id, kinds)
            matches = [item for item in direct.get("catalogueMatches", []) if item.get("id") == owner_id and item.get("kind") in {"component", "primitive", "recipe", "block", "theme", "experience", "feature"}]
        if not matches:
            missing.append(owner_id)
            continue
        chosen = sorted(matches, key=lambda item: (not item.get("selected"), -item.get("score", 0), item.get("kind", "")))[0]
        chosen["matchedEvidence"] = ["explicit-owner"]
        explicit.append(chosen)

    result["explicitOwnerIds"] = list(explicit_owner_ids)
    result["explicitOwnerErrors"] = [f"Explicit owner {owner_id!r} does not exist as an executable {family} owner." for owner_id in missing]
    result["requiredOwners"] = explicit
    result["selectedOwner"] = explicit[0] if explicit else None
    result["publicExport"] = explicit[0].get("publicExport") if explicit else None
    result["gap"] = None if explicit and not missing else "Explicit owner selection failed validation."
    return result


def resolve_page_contract_owners(cli, project, block_ids):
    required = []
    missing = []
    for block_id in block_ids:
        direct = resolve(cli, project, block_id, ["block-type"])
        matches = [
            item
            for item in direct.get("catalogueMatches", [])
            if item.get("kind") == "block-type" and item.get("id") == block_id
        ]
        if not matches:
            missing.append(block_id)
            continue
        owner = sorted(matches, key=lambda item: (-item.get("score", 0), item.get("id", "")))[0]
        owner["matchedEvidence"] = ["page-contract"]
        required.append(owner)

    return {
        "job": "Resolve the ordered page block contract.",
        "preferredKinds": ["block-type"],
        "catalogueMatches": required,
        "projectMatches": [],
        "selectedOwner": required[0] if required else None,
        "requiredOwners": required,
        "publicExport": None,
        "explicitOwnerErrors": [
            f"Page contract block type {block_id!r} does not exist in the Desyium catalogue."
            for block_id in missing
        ],
        "gap": None if required and not missing else "Page contract owner resolution failed validation.",
    }


def mutation_commands(classification, owner, target, request, selector=None, page=None):
    verb = classification["verb"]
    family = classification["artifactFamily"]
    entity = {
        "component": "component",
        "primitive-surface": "primitive",
        "block": "block",
        "brand-theme": "theme",
    }.get(family)
    entity_id = target or (owner or {}).get("id")
    commands = []

    if verb in {"read", "validate", "recover"}:
        return commands
    if verb == "sync":
        return ["desyium sync"]
    if verb == "migrate":
        return ["desyium migrate"]
    if family == "motion-experience" and verb in {"create", "update"} and owner and selector:
        if owner.get("kind") == "experience":
            return [f"desyium experience apply {shlex.quote(owner['id'])} --target {shlex.quote(selector)} --install", "desyium experience check", "desyium doctor --json"]
        if owner.get("kind") == "feature":
            plan_id = target or f"{owner['id']}-operation"
            return [
                f"desyium feature plan --need {shlex.quote(request)} --save {shlex.quote(plan_id)} --json",
                f"desyium feature compose {shlex.quote(plan_id)} --target {shlex.quote(selector)} --install --json",
                "desyium feature check",
                "desyium doctor --json",
            ]
    if family == "page-route" and verb == "create" and target and page:
        command = f"desyium page plan {shlex.quote(target)} --purpose {shlex.quote(request)} --audience {shlex.quote(page['audience'])} --primary-action {shlex.quote(page['primaryAction'])} --blocks {shlex.quote(page['blocks'])}"
        command += f" --experience-profile {shlex.quote(page['experienceProfile'])}"
        if page.get("recipe"):
            command += f" --recipe {shlex.quote(page['recipe'])}"
        # Page planning owns only the project blueprint. Component selection,
        # generated routes, provider integration, and package installation are
        # separate transactions with wider file boundaries.
        return [command, f"desyium page show {shlex.quote(target)}", f"desyium page check {shlex.quote(target)}", "desyium doctor --json"]
    if family == "brand-theme" and verb in {"create", "update"} and owner and owner.get("kind") == "theme" and not owner.get("selected"):
        reference_flag = " --reference-ok" if owner.get("status") == "reference" else ""
        return [f"desyium theme {shlex.quote(owner['id'])}{reference_flag}", "desyium doctor --json"]
    if verb == "remove" and entity and entity_id:
        return [f"desyium remove {entity} {shlex.quote(entity_id)}", "desyium sync", "desyium doctor --json"]
    if verb in {"create", "update"} and owner and not owner.get("selected") and owner.get("kind") in {"component", "primitive", "block"}:
        return [f"desyium add {owner['kind']} {shlex.quote(owner['id'])}", "desyium sync", "desyium doctor --json"]
    if verb == "create" and entity and target:
        if entity == "component":
            commands.append(f"desyium create component {shlex.quote(target)} --job {shlex.quote(request)} --provider project")
        elif entity == "primitive":
            commands.append(f"desyium create primitive {shlex.quote(target)} --purpose {shlex.quote(request)} --renderer <css|svg|canvas|webgl|three> --scope project")
        elif entity == "block":
            commands.append(f"desyium create block {shlex.quote(target)} --job {shlex.quote(request)} --scope project")
        elif entity == "theme":
            commands.append(f"desyium create theme {shlex.quote(target)} --purpose {shlex.quote(request)} --scope project")
        return commands
    return commands


# A request about who may act, or about what happens when two people act at once,
# cannot be proved by looking at the rendered page. "Two managers importing the
# same arrivals file at once must not duplicate guests" is settled by a re-import
# producing the same record count, and "the importer must not half-apply a file"
# by a bad row leaving the good rows written and the bad one visible. Neither is a
# DOM check. --backend-required existed but was an undocumented flag the operator
# had to know to pass, which means it only fired for someone who already knew the
# proof was wrong.
BEHAVIOUR_PROOF_SIGNALS = (
    "permission", "permissions", "only managers", "only admins", "should be able to",
    "should not be able", "cannot see", "can see other",
    "from editing", "from deleting", "from seeing", "from accessing", "from adding",
    "other organisation", "other organisations", "other tenant", "tenant",
    "at once", "same time", "concurrently", "duplicate", "duplicates",
    "half-apply", "half applied", "partially", "rollback", "roll back",
    "undo", "idempotent", "overwrite each other", "race",
    "log in", "login", "password", "credential", "authorise", "authorize",
)


def behaviour_proof_required(request):
    """True when the request is about authorization or concurrent behaviour."""
    lowered = f" {request.lower()} "
    return any(token in lowered for token in BEHAVIOUR_PROOF_SIGNALS)

def proof_plan(classification, allowed_files, config, risk, subjective, backend_required, experience_profile="standard", request=""):
    family = classification["artifactFamily"]
    checks = []
    if family in {"component", "typography"} or classification["exactCorrection"]:
        checks.append("focused DOM, accessibility, computed-style, or geometry proof for the named owner")
    if family == "connection":
        checks.append("prove the semantic seam plus every connection-owned paint edge: host top equals outgoing top, host bottom equals incoming bottom, and left/right equal the exact owner union")
        checks.append("audit block-root pseudo paint plus every painted descendant, mask, overflow clip, line, rail, guide, path, grid, and full-width decoration that approaches the join; require continue, handoff, fade, or converge for flush terminals")
        checks.append("run desyium doctor --json and require connection runtime freshness")
    if family == "motion-experience":
        checks.append("prove activation, reduced motion, fallback, resize, route teardown, and performance budget")
    if family == "primitive-surface":
        checks.append("prove semantic surface owner, protected content, renderer state, responsive form, fallback, and teardown")
    if family in {"block", "page-route", "brand-theme"}:
        checks.append("focused route DOM, accessibility, overflow, block order, and theme owner audit")
    if family == "page-route" and experience_profile == "showcase":
        checks.extend([
            "prove the first large-screen view contains one complete claim, its evidence mechanism, and the primary action after persistent navigation, with no clipped half-block or decorative empty height",
            "audit every visible label, date, location, counter, badge, rail, caption, and explanatory line; remove it unless it clarifies identity, evidence, navigation, state, or action",
            "prove claims through inspectable artifacts, diagrams, interactions, project states, qualified evidence, or concrete process relationships instead of repeated explanatory copy",
            "prove at least two registered signature experiences produce observable state changes; entrance-hierarchy alone cannot satisfy showcase intent",
            "prove registered primitive surfaces and neighboring-block connection owners render through their declared semantic owners",
            "prove reduced motion preserves the complete message, evidence, action, and normal-flow reading order without pinning, travel, pointer dependency, or decoding",
        ])
    if backend_required:
        checks.append("real backend or contract-faithful fixture proof")
    if behaviour_proof_required(request):
        checks.append(
            "prove the rule by execution, not by rendering: assert the denied case is actually denied, "
            "and for a concurrency or partial-application rule assert the invariant directly "
            "(a repeated operation leaves the record count unchanged; a failing row leaves the good rows written and the bad one visible)"
        )
    if classification["verb"] in MUTATING_VERBS:
        checks.append("desyium doctor --json when selection, registration, generated routes, or integration changes")
    compiled = any(Path(item).suffix in {".js", ".jsx", ".ts", ".tsx", ".vue", ".css", ".json"} for item in allowed_files)
    if compiled and risk in {"medium", "high"}:
        checks.append("project production build")
    if risk == "high":
        checks.append("relevant shared regression suite, limited to the declared shared boundary")
    exclusions = ["Do not run the full repository suite for a low or medium risk bounded change."]
    if subjective:
        exclusions.extend([
            "Do not turn subjective appearance into a permanent test before user acceptance.",
            "Objective proof cannot claim that the composition looks good or is accepted.",
        ])
    exclusions.append("A screenshot is not proof of behaviour that a DOM, accessibility or computed-style check can prove.")
    return {"risk": risk, "checks": checks, "exclusions": exclusions, "acceptanceRequired": subjective}


def operation_id(request, classification, target, allowed_files, selector, from_block, to_block, owners=None, baseline=None, page=None):
    contract = {
        "request": " ".join(request.lower().split()),
        "verb": classification["verb"],
        "family": classification["artifactFamily"],
        "target": target,
        "files": allowed_files,
        "selector": selector,
        "fromBlock": from_block,
        "toBlock": to_block,
        "owners": sorted(set(owners or [])),
        "baseline": baseline,
        "page": page,
    }
    digest = hashlib.sha256(json.dumps(contract, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    return f"desyium-op-{digest}"


def recovery_plan(project, task, allowed_files, subjective, mutating=True, compiled_operation_id=None, continuation=None):
    completed = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=project, text=True, capture_output=True)
    branch = subprocess.run(["git", "branch", "--show-current"], cwd=project, text=True, capture_output=True)
    if completed.returncode or branch.returncode:
        return {"safe": False, "reason": "Frontend root is not an inspectable Git worktree."}
    top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=project, text=True, capture_output=True)
    if top.returncode:
        return {"safe": False, "reason": "Git worktree root cannot be resolved."}
    git_root = Path(top.stdout.strip()).resolve()
    project_prefix = project.resolve().relative_to(git_root).as_posix()
    status_rows = [(row[:2], row[3:].split(" -> ")[-1]) for row in completed.stdout.splitlines()]
    dirty = [path for _, path in status_rows]
    git_paths = [f"{project_prefix}/{path}" if project_prefix != "." else path for path in allowed_files]
    overlaps = sorted(path for path in git_paths if any(path == item or path.startswith(item.rstrip("/") + "/") or item.startswith(path.rstrip("/") + "/") for item in dirty))
    overlap_rows = [
        (status, path)
        for status, path in status_rows
        if any(target == path or target.startswith(path.rstrip("/") + "/") or path.startswith(target.rstrip("/") + "/") for target in git_paths)
    ]
    staged_snapshot = bool(overlap_rows) and all(status[0] not in {" ", "?"} and status[1] == " " for status, _ in overlap_rows)
    slug = "-".join(re.findall(r"[a-z0-9]+", task.lower()))[:48] or "website-operation"
    has_head = subprocess.run(["git", "rev-parse", "--verify", "HEAD"], cwd=project, text=True, capture_output=True).returncode == 0
    new_project_bootstrap = (
        not has_head
        and branch.stdout.strip() == f"codex/{slug}"
        and bool(status_rows)
        and all(status == "??" for status, _ in status_rows)
    )
    if not mutating:
        return {
            "safe": True,
            "currentBranch": branch.stdout.strip(),
            "gitRoot": str(git_root),
            "dirtyPathCount": len(dirty),
            "dirtyPathSample": dirty[:20],
            "dirtyPathsTruncated": len(dirty) > 20,
            "expectedTaskPaths": [],
            "overlaps": [],
            "continuationAuthorized": False,
            "action": "read-only inspection; no branch, staging, or commit required",
            "stageCommand": None,
            "commitPolicy": "no repository mutation",
        }
    continuing = bool(overlaps) and bool(compiled_operation_id) and continuation == compiled_operation_id
    recoverable_overlap = continuing or staged_snapshot or new_project_bootstrap
    return {
        "safe": not overlaps or recoverable_overlap,
        "currentBranch": branch.stdout.strip(),
        "gitRoot": str(git_root),
        "proposedBranch": f"codex/{slug}",
        "dirtyPathCount": len(dirty),
        "dirtyPathSample": dirty[:20],
        "dirtyPathsTruncated": len(dirty) > 20,
        "expectedTaskPaths": git_paths,
        "overlaps": overlaps,
        "continuationAuthorized": continuing,
        "stagedSnapshot": staged_snapshot,
        "newProjectBootstrap": new_project_bootstrap,
        "action": "continue the exact previously authorized operation" if continuing else ("use the exact staged snapshot as the local recovery point" if staged_snapshot else ("continue on the scoped unborn branch; all current paths are untracked bootstrap output" if new_project_bootstrap else ("create a scoped branch before mutation" if not overlaps else "stop before mutation and isolate or resolve overlapping user changes"))),
        "stageCommand": ["git", "add", "--", *git_paths] if git_paths else None,
        "commitPolicy": "keep subjective work committed but unmerged until accepted" if subjective else "make one scoped recovery commit after focused proof when authorized",
    }


def bootstrap_recovery_plan(target, task, subjective):
    if target.exists() and any(target.iterdir()):
        return {
            "safe": False,
            "reason": f"New website target is not empty: {target}",
        }
    slug = "-".join(re.findall(r"[a-z0-9]+", task.lower()))[:48] or "website-bootstrap"
    return {
        "safe": True,
        "currentBranch": None,
        "gitRoot": None,
        "proposedBranch": f"codex/{slug}",
        "dirtyPathCount": 0,
        "dirtyPathSample": [],
        "dirtyPathsTruncated": False,
        "expectedTaskPaths": [str(target)],
        "overlaps": [],
        "continuationAuthorized": False,
        "action": "create the empty target, initialize its Git repository, and create the scoped task branch before source mutation",
        "stageCommand": None,
        "commitPolicy": "keep subjective work committed but unmerged until accepted" if subjective else "make one scoped recovery commit after focused proof when authorized",
    }


def compile_operation(args):
    requested_root = args.project.resolve()
    project = requested_root
    cli = shlex.split(args.cli)
    if not cli or any(token in {"create", "add", "remove", "sync", "migrate", "recover"} for token in cli[1:]):
        raise ValueError("--cli accepts only the Desyium executable command, not a planned mutation command.")
    classification = classify_request(args.request, args.verb, args.family)
    distribution_operation = is_desyium_distribution(project) and classification["artifactFamily"] == "desyium-operation"
    context_operation = is_context_operation(project, args)
    bootstrap = not (project / "desyium.config.json").exists() and not (project / "package.json").exists() and classification["verb"] == "create" and classification["artifactFamily"] == "page-route"
    blockers = []
    traces = []
    product_entry = None
    product_guard = None

    resume = {"command": [*cli, "resume", "--json", "--no-write", "--cwd", str(project)], "exitCode": 0, "data": {"mode": "new", "currentStation": {"id": "project-orientation"}, "preservedBoundaries": []}}
    architecture = {"command": [*cli, "architecture", "show", "--json", "--cwd", str(project)], "exitCode": 0, "data": {"id": "new-website", "status": "pending-detection"}}
    if not bootstrap and not distribution_operation and not context_operation:
        resume = run_json(cli, requested_root, "resume", "--json", "--no-write")
        traces.append(resume)
        if resume["exitCode"] != 0 or "data" not in resume:
            blockers.append("Desyium project resume failed. Initialize or repair the integration before website mutation.")
        else:
            project = Path(resume["data"].get("projectRoot", requested_root)).resolve()
        architecture = run_json(cli, requested_root, "architecture", "show", "--json")
        traces.append(architecture)
        if architecture["exitCode"] != 0 or "data" not in architecture:
            blockers.append("Desyium architecture resolution failed. Host boundaries are unknown.")
        if classification["verb"] in MUTATING_VERBS and not resume.get("data", {}).get("desyium", {}).get("initialized"):
            blockers.append("Desyium is not initialized in this existing project. Run an explicit setup or init transaction before website mutation.")
    elif distribution_operation:
        resume["data"] = {
            "mode": "package-development",
            "projectRoot": str(project),
            "currentStation": {"id": "desyium-distribution"},
            "preservedBoundaries": ["CLI commands", "catalogue schemas", "generated ownership", "consumer compatibility"],
            "desyium": {"initialized": True},
        }
        architecture["data"] = {
            "id": "desyium-cli-distribution",
            "name": "Desyium CLI distribution",
            "status": "ready",
            "framework": "node",
            "profile": "package-development",
            "preserve": resume["data"]["preservedBoundaries"],
        }

    elif context_operation:
        resume["data"] = {"mode": "context-system-development", "projectRoot": str(project),
                          "currentStation": {"id": "context-system"}, "desyium": {"initialized": True},
                          "preservedBoundaries": ["operating memory authority", "existing context IDs", "project routing", "cache provenance"]}
        architecture["data"] = {"id": "authoritative-context-system", "name": "Authoritative operating context",
                                "status": "ready", "profile": "context-system-development",
                                "preserve": resume["data"]["preservedBoundaries"]}

    allowed_files, file_errors = context_files(project, args.file) if context_operation else normalized_files(project, args.file)
    blockers.extend(file_errors)
    page_fingerprint = {
        "blocks": args.blocks,
        "audience": args.audience,
        "primaryAction": args.primary_action,
        "recipe": args.recipe,
        "experienceProfile": args.experience_profile,
        "signatureExperiences": sorted(set(args.signature_experience)),
        "primitives": sorted(set(args.primitive)),
    } if classification["artifactFamily"] == "page-route" else None
    compiled_operation_id = operation_id(args.request, classification, args.target, allowed_files, args.selector, args.from_block, args.to_block, args.owner, args.baseline, page_fingerprint)

    if not bootstrap and has_product_authority(project):
        entry_args = ["product", "entry"]
        if args.assessment:
            entry_args.extend(["--request", args.request, "--assessment", str(args.assessment)])
        observed_entry = run_json(cli, project, *entry_args)
        traces.append(observed_entry)
        product_entry = observed_entry.get("data")
        if observed_entry["exitCode"] != 0 or not product_entry:
            blockers.append("Declared product authority cannot be inspected; restore its canonical owner before source work.")
        elif product_entry.get("route") == "recover" or product_entry.get("blockers") or product_entry.get("next", {}).get("blockers"):
            reasons = [str(item.get("message", item)) if isinstance(item, dict) else str(item)
                       for item in product_entry.get("blockers", [])]
            blockers.append("Product entry requires recovery before source work: "
                            + ("; ".join(reasons) or "restore current canonical and operational state"))
        if classification["verb"] in MUTATING_VERBS:
            if product_entry and product_entry.get("next", {}).get("kind") == "bind-station":
                blockers.append("Mapped source work must bind its actual operational station before mutation.")
            if args.assessment and product_entry and product_entry.get("route") != "local-defect":
                blockers.append("Focused assessment requires product meaning or owner resolution before source work: "
                                + str(product_entry.get("route")))
            guard_args = ["product", "check", "--mutation", "--request", args.request]
            if allowed_files:
                guard_args.extend(["--files", ",".join(allowed_files)])
            if args.question_work:
                guard_args.extend(["--work", args.question_work])
            if args.packet:
                guard_args.extend(["--packet", args.packet])
            observed_guard = run_json(cli, project, *guard_args)
            traces.append(observed_guard)
            product_guard = observed_guard.get("data")
            if observed_guard["exitCode"] != 0 or (product_guard or {}).get("status") != "ready":
                blockers.append("Mapped source work needs its current focused build packet and exact file boundary: "
                                + str(observed_guard.get("stderr") or observed_guard.get("stdout") or (product_guard or {}).get("error") or "bind and dispatch the canonical product question first"))

    config_path = project / "desyium.config.json"
    config = json.loads(config_path.read_text(encoding="utf-8")) if config_path.exists() else {}
    if not bootstrap and classification["artifactFamily"] == "connection" and classification["verb"] in MUTATING_VERBS | {"validate"}:
        runtime_capability = connection_runtime_capability(project, config)
        if not runtime_capability["valid"]:
            blockers.append(f"Connection runtime is missing {CONNECTION_RUNTIME_CONTRACT!r} at {runtime_capability['path']}. Upgrade the active Desyium distribution and run desyium sync, then desyium doctor --json before changing the connection.")
    active_theme = config.get("theme")
    requested_theme_target = args.target if classification["artifactFamily"] == "brand-theme" and classification["verb"] in MUTATING_VERBS else None
    initial_theme_target = requested_theme_target if not active_theme else None
    requested_theme_result = run_json(cli, project, "info", "theme", requested_theme_target) if requested_theme_target else None
    if requested_theme_result:
        traces.append(requested_theme_result)
    requested_theme = requested_theme_result.get("data") if requested_theme_result and requested_theme_result.get("exitCode") == 0 else None
    active_theme_result = None
    if active_theme and (not requested_theme or requested_theme.get("id") != active_theme):
        active_theme_result = run_json(cli, project, "info", "theme", active_theme)
        traces.append(active_theme_result)
    active_theme_owner = active_theme_result.get("data") if active_theme_result and active_theme_result.get("exitCode") == 0 else None
    theme = requested_theme or active_theme_owner
    theme_result = requested_theme_result or active_theme_result
    authority = theme_authority(theme)
    approved_brand = load_approved_brand(project)

    if not bootstrap and classification["artifactFamily"] == "page-route" and classification["verb"] in {"create", "update"} and args.recipe:
        recipe_result = run_json(cli, project, "recipe", "show", args.recipe, "--json")
        traces.append(recipe_result)
        recipe = recipe_result.get("data") if recipe_result.get("exitCode") == 0 else None
        if not recipe:
            blockers.append(f"Page recipe {args.recipe!r} could not be resolved. Use a ready ambient background recipe or omit --recipe.")
        elif recipe.get("status") != "ready":
            blockers.append(f"Page recipe {args.recipe!r} is {recipe.get('status')!r}; only ready recipes can be planned.")
        elif recipe.get("recipe", {}).get("scope") == "bounded-object":
            blockers.append(f"Page recipe {args.recipe!r} has bounded-object scope and cannot own a page-block background. Apply it later to its bounded proof object or omit --recipe.")
        elif recipe.get("recipe", {}).get("placement") != "background":
            blockers.append(f"Page recipe {args.recipe!r} is not an ambient background recipe. Choose a background recipe or omit --recipe.")

    selecting_initial_theme = bool(initial_theme_target and requested_theme and requested_theme.get("id") == initial_theme_target)
    selecting_replacement_theme = bool(requested_theme_target and requested_theme and requested_theme.get("id") == requested_theme_target)
    creating_project_theme = bool(
        classification["artifactFamily"] == "brand-theme"
        and classification["verb"] == "create"
        and requested_theme_target
        and not requested_theme
        and args.gap
        and approved_brand
    )
    if classification["verb"] in MUTATING_VERBS and not bootstrap and not distribution_operation and not context_operation:
        if not active_theme or not theme:
            if not selecting_initial_theme and not creating_project_theme:
                blockers.append("A design mutation requires a resolvable active Desyium theme.")
        elif theme.get("status") not in {"approved", "reference"}:
            blockers.append(f"Active theme {active_theme} is not approved or deliberately acknowledged as reference authority.")
        if not (creating_project_theme and not active_theme):
            if any(not value for value in authority["fontRoles"].values()):
                blockers.append("Active theme does not own all three font roles.")
            if any(not value for value in authority["semanticTokens"].values()):
                blockers.append("Active theme does not own the required semantic color roles.")
            if not authority["componentPresets"]:
                blockers.append("Active theme does not define component presets.")

    reuse = None if bootstrap or distribution_operation or context_operation else resolve_owners(cli, project, args.request, classification["artifactFamily"], args.owner)
    creating_project_owner = bool(
        classification["verb"] == "create"
        and args.target
        and args.gap
        and classification["artifactFamily"] in {"component", "primitive-surface", "block"}
        and not args.owner
    )
    if creating_project_owner:
        reuse = {
            "job": args.request,
            "preferredKinds": REUSE_KINDS[classification["artifactFamily"]],
            "catalogueMatches": reuse.get("catalogueMatches", []) if reuse else [],
            "projectMatches": [],
            "selectedOwner": None,
            "requiredOwners": [],
            "publicExport": None,
            "gap": args.gap,
        }
    if creating_project_theme:
        reuse = {
            "job": args.request,
            "preferredKinds": ["theme"],
            "catalogueMatches": reuse.get("catalogueMatches", []) if reuse else [],
            "projectMatches": [],
            "selectedOwner": None,
            "requiredOwners": [],
            "publicExport": None,
            "gap": args.gap,
        }
    if not bootstrap and classification["artifactFamily"] == "page-route" and classification["verb"] in {"create", "update"} and args.blocks:
        block_ids = [block_id.strip() for block_id in args.blocks.split(",") if block_id.strip()]
        reuse = resolve_page_contract_owners(cli, project, block_ids)
    if not bootstrap and theme and classification["artifactFamily"] in {"brand-theme", "typography"} and not creating_project_theme:
        active_owner = {
            "kind": "theme",
            "id": theme["id"],
            "name": theme.get("name"),
            "purpose": theme.get("purpose"),
            "status": theme.get("status"),
            "selected": active_theme == theme["id"],
            "score": 100,
            "matchedEvidence": ["active-theme" if active_theme == theme["id"] else ("initial-theme-candidate" if selecting_initial_theme else ("replacement-theme-candidate" if selecting_replacement_theme else "theme-candidate"))],
        }
        reuse = {
            "job": args.request,
            "preferredKinds": ["theme"],
            "catalogueMatches": [active_owner],
            "projectMatches": [active_owner],
            "selectedOwner": active_owner,
            "requiredOwners": [active_owner],
            "publicExport": None,
            "gap": None,
        }
    owner = reuse.get("selectedOwner") if reuse else None
    required_owners = reuse.get("requiredOwners", []) if reuse else []
    blockers.extend(reuse.get("explicitOwnerErrors", []) if reuse else [])
    if reuse and owner and not required_owners:
        required_owners = [owner]
        reuse["requiredOwners"] = required_owners
    for required_owner in required_owners:
        required_owner["publicExportVerified"] = owner_export_exists(project, required_owner)
    if owner:
        owner["publicExportVerified"] = owner_export_exists(project, owner)
    needs_reuse = not bootstrap and classification["artifactFamily"] in REUSE_KINDS and classification["verb"] in MUTATING_VERBS and classification["verb"] != "recover"
    if needs_reuse and not owner and classification["verb"] != "read":
        if not args.gap:
            blockers.append("No Desyium owner matched the requested job. Pass --gap with the exact reviewed registry gap before project-owned source is created or changed.")
        elif classification["verb"] != "create":
            blockers.append("The recorded owner gap requires a deliberate create or contribution transaction, not an update that hides new ownership in page source.")
    for required_owner in required_owners:
        selecting_existing_owner = (
            classification["verb"] in {"create", "update"}
            and required_owner.get("kind") in {"component", "primitive", "block"}
        )
        if args.owner and required_owner.get("kind") in {"component", "primitive", "block", "theme"} and not required_owner.get("selected") and not selecting_existing_owner:
            blockers.append(f"Explicit {required_owner['kind']} owner {required_owner['id']} is not selected in this project.")
        if required_owner.get("kind") in {"component", "block"} and required_owner.get("selected") and required_owner.get("publicExportVerified") is False:
            blockers.append(f"Selected {required_owner['kind']} {required_owner['id']} has no verified System* public export.")

    if classification["verb"] in MUTATING_VERBS and classification["operation"] == "exact-correction" and not allowed_files:
        blockers.append("An exact correction requires at least one allowed project-owned file.")
    if classification["verb"] == "recover":
        if not args.baseline:
            blockers.append("A recovery mutation requires --baseline with the exact accepted Git commit or ref.")
        else:
            baseline_check = subprocess.run(["git", "rev-parse", "--verify", f"{args.baseline}^{{commit}}"], cwd=project, text=True, capture_output=True)
            if baseline_check.returncode:
                blockers.append(f"Recovery baseline {args.baseline!r} is not a resolvable Git commit in this worktree.")
            else:
                traces.append({"command": ["git", "rev-parse", "--verify", f"{args.baseline}^{{commit}}"], "exitCode": 0, "stderr": ""})
    if classification["verb"] in MUTATING_VERBS and not bootstrap and not allowed_files and classification["verb"] not in {"sync", "migrate"} and not (classification["verb"] == "create" and args.target):
        blockers.append("Mutation scope is missing. Inspect the repository owner and pass each allowed project-owned file explicitly.")

    for path in allowed_files:
        if is_generated(path, config):
            blockers.append(f"Generated file cannot be listed as editable: {path}")

    if classification["verb"] == "remove" and classification["artifactFamily"] in UNSUPPORTED_REMOVALS:
        blockers.append(f"Destructive removal is unsupported for {classification['artifactFamily']}. Resolve exact project-owned references and obtain explicit destructive scope.")
    if classification["verb"] in MUTATING_VERBS and classification["artifactFamily"] == "motion-experience" and not args.selector:
        blockers.append("A motion or spatial mutation requires --selector for the exact lifecycle target anatomy.")
    if classification["verb"] in MUTATING_VERBS and classification["artifactFamily"] == "connection" and (not args.from_block or not args.to_block):
        blockers.append("A connection mutation requires --from-block and --to-block so both neighboring descriptions own the contract.")
    if classification["verb"] == "create" and classification["artifactFamily"] == "page-route" and not bootstrap:
        if not args.target:
            blockers.append("Page creation requires --target with the page blueprint ID.")
        for option, value in [("--blocks", args.blocks), ("--audience", args.audience), ("--primary-action", args.primary_action)]:
            if not value:
                blockers.append(f"Page creation requires {option} before Desyium can plan the communication contract.")
    if classification["verb"] in {"create", "update"} and classification["artifactFamily"] == "page-route" and args.experience_profile == "showcase":
        if not args.recipe:
            blockers.append("A showcase page requires --recipe with a ready ambient background owner.")
        if len(set(args.signature_experience)) < 2:
            blockers.append("A showcase page requires at least two explicit --signature-experience owners; entrance-hierarchy alone is insufficient.")
        for experience_id in sorted(set(args.signature_experience)):
            result = run_json(cli, project, "experience", "show", experience_id)
            traces.append(result)
            experience = result.get("data") if result.get("exitCode") == 0 else None
            if not experience or experience.get("status") != "ready":
                blockers.append(f"Showcase signature experience {experience_id!r} is not a ready executable owner.")
            elif experience_id == "entrance-hierarchy":
                blockers.append("entrance-hierarchy may support a showcase but cannot be declared as a signature experience owner.")
        if not args.primitive:
            blockers.append("A showcase page requires explicit --primitive coverage through ready executable owners.")
        for primitive_id in sorted(set(args.primitive)):
            result = run_json(cli, project, "info", "primitive", primitive_id)
            traces.append(result)
            primitive = result.get("data") if result.get("exitCode") == 0 else None
            if not primitive or primitive.get("status") != "ready":
                blockers.append(f"Showcase primitive {primitive_id!r} is not a ready executable owner.")

    recovery = bootstrap_recovery_plan(project, args.task or args.request, args.subjective) if bootstrap else recovery_plan(
        project,
        args.task or args.request,
        allowed_files,
        args.subjective,
        classification["verb"] in MUTATING_VERBS,
        compiled_operation_id,
        args.continuation,
    )
    if context_operation:
        recovery = context_recovery_plan(project, allowed_files, compiled_operation_id)
    if classification["verb"] in MUTATING_VERBS and not recovery.get("safe"):
        reason = recovery.get("reason") or f"Dirty work overlaps allowed files: {', '.join(recovery.get('overlaps', []))}"
        blockers.append(reason)

    # A request that opens more than one station may not be executed as a single
    # edit. The routed work plan names the stations and their order; the ledger
    # records which are finished. Until the named station is authorized, this is
    # a blocked packet, and the station itself supplies the principle route so
    # each step is built under its own invariants rather than the family's.
    work_plan = None
    station_authorization = None
    principle_station, principle_artifact = PRINCIPLE_ROUTES[classification["artifactFamily"]]
    plan_scope = project if project.exists() else project.parent
    # Bootstrap has no project to hold a ledger yet; its mutation list already
    # forces a recompile against the initialized frontend, where the gate applies.
    if not bootstrap:
        route = run_json(cli, plan_scope, "plan", "route", "--request", args.request, "--family", classification["artifactFamily"], "--verb", classification["verb"])
        traces.append(route)
        routed = (route.get("data") or {}).get("selected")
        ambiguous = (route.get("data") or {}).get("ambiguous") or []
        # A product request needs more legs than the winning plan holds. Naming
        # that plan alone is how "redo the entire website" came to be answered
        # by thirteen redesign stations while the brand foundation and the data
        # model behind them went unmentioned, so the campaign is carried into
        # the blocker rather than left for the operator to discover.
        campaign = (route.get("data") or {}).get("campaign")
        # One rule decides whether a request still needs its scope determined: a
        # request that names its owner (a target, an explicit owner, or a
        # recovery baseline) together with an exact file boundary has had its
        # scope declared already. Everything else is a scope the operator has
        # not yet fixed, whether a plan matched it or not.
        scope_declared = bool((args.target or args.owner or args.baseline) and args.file) or bool(args.single_station)
        if routed:
            work_plan = {
                "planId": routed["planId"],
                "stations": routed["stations"],
                "matchedSignals": routed.get("matchedSignals", []),
                "ambiguous": ambiguous,
                "work": args.work,
                "station": args.station,
                "authorized": False,
                "campaign": campaign,
            }
            if classification["verb"] in MUTATING_VERBS:
                # Two plans that both genuinely read the request must not be
                # resolved by score. Executing the winner drops half the request.
                if ambiguous and not args.plan_choice:
                    blockers.append(
                        f"This request reads as more than one work plan ({', '.join(ambiguous)}). "
                        "Ask the user which they mean, or whether both are owed and in which order, "
                        "then open the ledger with desyium plan work <work-id> --plan <chosen-plan> and pass --plan-choice <chosen-plan> here."
                    )
                elif not args.work and not scope_declared and campaign:
                    legs = "; ".join(
                        f"{leg['order']}. {leg['planId']} ({leg['becauseOf']})" for leg in campaign.get("legs", [])
                    )
                    blockers.append(
                        f"This request needs the product built or rebuilt, so work plan {routed['planId']} is one leg of it, "
                        f"not the whole job: the route is {len(campaign.get('legs', []))} legs across "
                        f"{campaign.get('totalStations')} stations [{legs}]. "
                        f"Running {routed['planId']} alone would answer part of the request and report it done. "
                        f"Open the campaign with: desyium campaign route --request {shlex.quote(args.request)}, "
                        "then desyium campaign create <id> --request ... --goal ... --succeeds-when ..., record each leg's "
                        "method with desyium campaign intent, and run the first leg's ledger before recompiling with "
                        "--work <work-id> --station <station-id>."
                    )
                elif not args.work and not scope_declared:
                    blockers.append(
                        f"This request opens work plan {routed['planId']} across {len(routed['stations'])} stations "
                        f"({', '.join(routed['stations'])}), so it cannot be executed as one edit. "
                        f"Open the ledger with: desyium plan work <work-id> --request {shlex.quote(args.request)}, "
                        "then recompile with --work <work-id> --station <station-id>."
                    )
                elif not args.work:
                    # Scope was declared, so the plan is recorded as the fuller
                    # reading of the request rather than executed. It stays in
                    # the packet so a narrowed scope is a visible choice.
                    work_plan["scopeDeclaredAsSingleStation"] = True
                elif not args.station:
                    blockers.append(f"Work plan {routed['planId']} is active. Pass --station with the station this transaction executes, from desyium plan show {shlex.quote(args.work)}.")
                else:
                    authorization = run_json(cli, plan_scope, "plan", "station", args.work, "--station", args.station)
                    traces.append(authorization)
                    if authorization["exitCode"] != 0:
                        blockers.append(authorization.get("stderr") or authorization.get("stdout") or f"Station {args.station} is not authorized in work plan ledger {args.work}.")
                    else:
                        data = authorization.get("data") or {}
                        station = data.get("station") or {}
                        station_authorization = {
                            "workId": args.work,
                            "planId": data.get("planId"),
                            "station": station.get("id"),
                            "responsibility": station.get("responsibility"),
                            "exit": station.get("exit"),
                            "gate": station.get("gate"),
                            "nextStation": data.get("nextStation"),
                        }
                        work_plan["authorized"] = True
                        work_plan["planId"] = data.get("planId") or work_plan["planId"]

                        # A station whose artifact is a primitive, experience or
                        # transition exists to put that thing on the page. The
                        # compiler never checked, so the strict path only ever ran
                        # for --experience-profile showcase, an opt-in flag. A
                        # A live project's block ledger closed primitive-intent, motion-plan
                        # and connection-plan having produced no primitive, no
                        # motion and no authored seam, and the packet asked for
                        # none of them. Declining can be right; deciding it
                        # silently, inside a station built to produce the thing,
                        # cannot. --declined records the decision so the user sees
                        # it at the station's gate instead of discovering a plain
                        # page later.
                        station_artifact = station.get("artifact")
                        if station_artifact in {"primitive", "experience", "transition"} and not args.declined:
                            named = {
                                "primitive": bool(args.primitive),
                                "experience": bool(args.signature_experience),
                                "transition": bool(args.from_block and args.to_block),
                            }[station_artifact]
                            if not named:
                                option = {"primitive": "--primitive", "experience": "--signature-experience", "transition": "--from-block with --to-block"}[station_artifact]
                                blockers.append(
                                    f"Station {station.get('id')} exists to produce a {station_artifact} and the packet names none. "
                                    f"Pass {option} with a ready executable owner, or declare the decision with "
                                    f"--declined \"<why nothing is needed here>\" so it reaches the user at this station's gate "
                                    f"instead of becoming a page with nothing on it."
                                )
                        if station.get("principleStation"):
                            principle_station = station["principleStation"]
                            principle_artifact = station.get("artifact") or principle_artifact
        elif args.work:
            blockers.append(f"--work {args.work} was passed but no multi-station work plan matches this request. Either this is a single-station correction, or the request text understates it.")
        # A request that names its owner (a target, an explicit owner, or a
        # recovery baseline) together with an exact file boundary is bounded by
        # its own evidence, not by whether the user happened to type a
        # correction word. Only requests bounded by neither need the operator
        # to say the scope is one station.
        elif (
            classification["verb"] in MUTATING_VERBS
            and not classification["exactCorrection"]
            and not args.single_station
            and not scope_declared
        ):
            # Silence used to mean both "no plan needed" and "no plan written".
            # A request with no matching plan and no bounded scope is now a
            # visible gap, not an implicit permission to edit one file.
            blockers.append(
                "No work plan covers this request, and it is not an exact correction. "
                "Either add a plan to the Desyium work-plan registry (catalogue/work-plans.json) "
                "with a focused regression, or, if this genuinely is one bounded edit, say so explicitly with --single-station "
                "and name the exact file and owner. Do not proceed by treating an unplanned request as a one-line change."
            )

    principles = run_json(cli, plan_scope, "principles", "resolve", "--station", principle_station, "--artifact", principle_artifact)
    traces.append(principles)
    if principles["exitCode"] != 0:
        blockers.append(f"Principle injection failed for {principle_station}/{principle_artifact}: {principles.get('stderr') or principles.get('stdout')}")

    selected_id = args.target or (owner or {}).get("id")
    reads = [
        command_text(resume["command"]),
        command_text(architecture["command"]),
        command_text(theme_result["command"]) if theme_result else "resolve and inspect the active Desyium theme",
        command_text(principles["command"]),
    ]
    if context_operation:
        reads = [str(project / "working_method/CONTEXT_INDEX.md"),
                 "inspect exact authoritative owner files and compare their recorded original hashes",
                 command_text(principles["command"])]
    if owner and owner.get("kind") in KINDS:
        reads.append(f"desyium info {KINDS[owner['kind']][1]} {shlex.quote(owner['id'])}")

    page_contract = {
        "blocks": args.blocks,
        "audience": args.audience,
        "primaryAction": args.primary_action,
        "recipe": args.recipe,
        "experienceProfile": args.experience_profile,
        "signatureExperiences": sorted(set(args.signature_experience)),
        "primitives": sorted(set(args.primitive)),
    } if args.blocks and args.audience and args.primary_action else None
    mutations = mutation_commands(classification, owner, args.target, args.request, args.selector, page_contract)
    if bootstrap:
        project_id = args.target or project.name
        if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", project_id):
            blockers.append("A new website requires a lowercase kebab-case project ID through --target or the target directory name.")
        mutations = [
            f"desyium new {shlex.quote(project_id)} website --no-install",
            "desyium brief create <project evidence fields>",
            "desyium moodboard create <structured reference evidence>",
            "desyium brand create <approved interpretation fields>",
            "desyium theme <approved project theme>",
            "re-run compile_operation.py against the initialized frontend before component, block, page, or source mutation",
        ]

    proof = proof_plan(classification, allowed_files, config, args.risk, args.subjective, args.backend_required, args.experience_profile, args.request)
    if context_operation:
        proof = {"risk": args.risk, "checks": ["Verify confined owner paths, recorded original hashes and bounded router/guard behavior",
                                               "Compare original and cache hashes and separately prove actual client entry"],
                 "exclusions": ["Consumer theme and mounted UI proof do not apply to operating context"], "acceptanceRequired": False}
    packet = {
        "schemaVersion": 1,
        "operationId": compiled_operation_id,
        "status": "blocked" if blockers else "ready",
        "request": {"text": args.request, **classification, "target": args.target},
        "project": {
            "requestedRoot": str(requested_root),
            "frontendRoot": str(project),
            "architecture": architecture.get("data"),
            "currentStation": resume.get("data", {}).get("currentStation"),
            "preservedBoundaries": resume.get("data", {}).get("preservedBoundaries", []),
        },
        "authority": ({
            "id": DESYIUM_DISTRIBUTION_PACKAGE,
            "status": "package-development",
            "purpose": "Authoritative Desyium CLI distribution and reusable application capability catalogue.",
            "packageBin": DESYIUM_DISTRIBUTION_BIN,
        } if distribution_operation else ({"id": "authoritative-context-system", "status": "context-system-development",
                                            "root": str(project), "purpose": "Durable router and operating-method owners; caches are projections"} if context_operation else authority)),
        "workPlan": work_plan,
        "station": station_authorization,
        "reuse": compact_reuse(reuse),
        "productEntry": product_entry,
        "productGuard": product_guard,
        "transaction": {
            "reads": reads,
            "mutations": mutations,
            "selectedOwner": selected_id,
            "selectedOwners": [item.get("id") for item in required_owners],
            "recordedGap": args.gap,
            "recoveryBaseline": args.baseline,
            "targetSelector": args.selector,
            "connectionPair": {"from": args.from_block, "to": args.to_block} if args.from_block or args.to_block else None,
            "pageContract": page_contract,
            "allowedProjectFiles": allowed_files,
            "generatedFilesNeverEdit": generated_files(config),
            "laws": ([
                "Preserve the Desyium package architecture and existing command-family semantics.",
                "Keep application capabilities opt-in so ordinary websites do not receive unrelated dependencies.",
                "Keep secrets out of generated frontend files and Desyium project configuration.",
                "Edit only allowedProjectFiles and validate the package distribution before release.",
            ] if distribution_operation else ([
                "Edit only the exact confined authoritative owner files.",
                "Snapshot originals and compare recorded hashes before mutation; preserve concurrent work.",
                "Preserve context IDs and project routes; sync caches only after the original is correct.",
                "Copy parity is separate from actual client and launcher activation proof.",
            ] if context_operation else [
                "Use active theme font roles. Do not declare a block-local font family.",
                "Use semantic theme tokens. Do not introduce raw brand colors or parallel token names.",
                "Import selected components and blocks through public System* exports.",
                "Use registered primitives, recipes, connections, and experiences before project-local effects.",
                "Showcase pages compile as complete views, show claims through evidence mechanisms, reject filler content, and cannot use entrance hierarchy as their only signature motion.",
                "Preserve host architecture and edit only allowedProjectFiles.",
                "A new website may bootstrap the Desyium project, but no UI source is authored until brand and theme authority exist and the request is recompiled.",
            ])),
        },
        "proof": proof,
        "recovery": recovery,
        "blockers": sorted(set(blockers)),
        "trace": [{"command": command_text(item["command"]), "exitCode": item["exitCode"], "error": item.get("stderr") or item.get("error") or item.get("stdout", "")} for item in traces],
    }
    packet["executionCapsule"] = {
        "status": packet["status"],
        "operationId": compiled_operation_id,
        "operation": classification["operation"],
        "artifact": classification["artifactFamily"],
        "owners": [
            {
                "id": item.get("id"),
                "kind": item.get("kind"),
                "publicExport": item.get("publicExport"),
                "evidence": item.get("matchedEvidence", []),
            }
            for item in required_owners
        ],
        "workPlan": (f"{work_plan['planId']}: {station_authorization['station']} ({', '.join(work_plan['stations'])})" if work_plan and station_authorization else (f"{work_plan['planId']} requires {len(work_plan['stations'])} stations: {', '.join(work_plan['stations'])}" if work_plan else None)),
        "planAmbiguity": (work_plan or {}).get("ambiguous") or None,
        "stationExit": (station_authorization or {}).get("exit"),
        "nextStation": (station_authorization or {}).get("nextStation"),
        "allowedFiles": allowed_files,
        "cliMutations": mutations,
        "sourceMutation": (f"restore only allowedFiles from accepted baseline {args.baseline}" if classification["verb"] == "recover" and allowed_files else (("edit only snapshotted authoritative context files after hash comparison" if context_operation else "edit only allowedFiles within the Desyium package architecture" if distribution_operation else "edit only allowedFiles through required owners") if classification["verb"] in MUTATING_VERBS and allowed_files else None)),
        "proof": proof["checks"],
        "recovery": recovery.get("action"),
        "blockers": packet["blockers"],
    }
    return packet


def main():
    parser = argparse.ArgumentParser(description="Compile a website request into a bounded, read-only Desyium transaction packet.")
    parser.add_argument("--project", required=True, type=Path)
    parser.add_argument("--request", required=True)
    parser.add_argument("--verb", choices=sorted(VERB_SIGNALS))
    parser.add_argument("--family", choices=sorted(FAMILY_SIGNALS))
    parser.add_argument("--target")
    parser.add_argument("--owner", action="append", default=[], help="Verified executable owner ID. Repeat for multi-owner compositions.")
    parser.add_argument("--gap")
    parser.add_argument("--baseline", help="Exact accepted Git commit or ref for a recovery mutation.")
    parser.add_argument("--selector")
    parser.add_argument("--from-block")
    parser.add_argument("--to-block")
    parser.add_argument("--blocks")
    parser.add_argument("--audience")
    parser.add_argument("--primary-action")
    parser.add_argument("--recipe")
    parser.add_argument("--experience-profile", choices=["standard", "showcase"], default="standard")
    parser.add_argument("--signature-experience", action="append", default=[], help="Ready non-entrance experience owner. Repeat for showcase pages.")
    parser.add_argument("--primitive", action="append", default=[], help="Ready executable primitive owner. Repeat for showcase pages.")
    parser.add_argument("--file", action="append", default=[])
    parser.add_argument("--task")
    parser.add_argument("--risk", choices=["low", "medium", "high"], default="low")
    parser.add_argument("--subjective", action="store_true")
    parser.add_argument("--backend-required", action="store_true")
    parser.add_argument("--declined", help="Declare that a producing station deliberately produces nothing, with the reason. Recorded on the station so the decline is visible rather than argued into the evidence prose.")
    parser.add_argument("--single-station", action="store_true", help="Declare explicitly that an unplanned request is one bounded edit. Requires an exact file and owner.")
    parser.add_argument("--plan-choice", help="The work plan chosen by the user when the request read as more than one.")
    parser.add_argument("--work", help="Work plan ledger ID opened with desyium plan work, required when the request opens more than one station.")
    parser.add_argument("--station", help="Station ID this transaction executes, from the active work plan ledger.")
    parser.add_argument("--continuation", help="Operation ID from an earlier ready packet for this exact transaction.")
    parser.add_argument("--assessment", type=Path, help="Actual stored focused product assessment for the common entry resolver.")
    parser.add_argument("--question-work", help="Product-bound focused question work owning this source transaction.")
    parser.add_argument("--packet", help="Immutable issued build packet whose live product inputs and exact files must pass.")
    parser.add_argument("--cli", default=os.environ.get("DESYIUM_CLI", "desyium"), help="Desyium executable command only. Planned mutations belong in the compiled transaction and must never be passed here.")
    args = parser.parse_args()
    packet = compile_operation(args)
    print(json.dumps(packet, indent=2))
    if packet["status"] != "ready":
        raise SystemExit(2)


if __name__ == "__main__":
    main()

# endregion WEBSITE OPERATION COMPILER
