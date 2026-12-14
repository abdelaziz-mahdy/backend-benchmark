"""Backend discovery from backends/<lang>/<framework>/backend.yaml."""
from dataclasses import dataclass, field
from pathlib import Path

import yaml

ALL_SCENARIOS = ["no_db", "db_read", "db_write", "db_mixed", "app_mix"]
DB_SCENARIOS = {"db_read", "db_write", "db_mixed", "app_mix"}
# Need the backend to implement more than the notes contract, so a backend runs
# them only when its backend.yaml lists them under `extra_scenarios:`, and only
# in variants that have their data: Postgres variants (bench/sql loads it,
# not seed.js) and variants marked `app_data: own`, which load the same rows
# into their own store.
APP_SCENARIOS = {"app_mix"}
# What every backend runs unless its backend.yaml lists `scenarios:`.
BASE_SCENARIOS = [s for s in ALL_SCENARIOS if s not in APP_SCENARIOS]

# What a backend gives you, so readers can weigh its numbers: a framework
# that checks permissions on every request does more work than a bare
# router. Every backend.yaml lists each of these under `features:`.
FEATURES = [
    "routing",
    "validation",
    "serialization",
    "orm",
    "migrations",
    "dependency_injection",
    "authentication",
    "permissions",
    "sessions",
    "admin_ui",
    "api_docs",
    "generated_client",
    "background_jobs",
    "caching",
    "realtime",
]
# used: built in and on the measured request path in this benchmark.
# built_in: the framework has it; this benchmark does not use it.
# none: needs your own code or a third-party library.
FEATURE_STATUSES = ("used", "built_in", "none")


def normalize_features(raw):
    """backend.yaml `features:` to {name: {"status", "note", "source"}}.
    An entry is a status string, or a mapping with status and optional
    note and source (a docs URL)."""
    out = {}
    for name, entry in (raw or {}).items():
        if isinstance(entry, str):
            entry = {"status": entry}
        out[name] = {k: entry.get(k) for k in ("status", "note", "source")}
        # scope: the tests whose requests run it ([app_mix] for the login
        # check that only the real-app routes have); absent means every test.
        scope = entry.get("scope")
        if scope:
            out[name]["scope"] = [scope] if isinstance(scope, str) else list(scope)
    return out


def feature_problems(raw):
    """What is wrong with a `features:` block: missing or unknown names,
    unknown statuses. Empty when it is complete."""
    feats = normalize_features(raw)
    problems = [f"missing feature {f}" for f in FEATURES if f not in feats]
    problems += [f"unknown feature {f}" for f in feats if f not in FEATURES]
    problems += [f"{f}: status {v['status']!r} is not one of {', '.join(FEATURE_STATUSES)}"
                 for f, v in feats.items() if v["status"] not in FEATURE_STATUSES]
    problems += [f"{f}: scope {s!r} is not a test" for f, v in feats.items()
                 for s in v.get("scope") or [] if s not in ALL_SCENARIOS]
    problems += [f"{f}: scope only makes sense with status used" for f, v in feats.items()
                 if v.get("scope") and v["status"] != "used"]
    return problems


# Stores the bench starts as a container, with bench/sql's data loaded.
SQL_DBS = ("postgres", "pgrust")


@dataclass
class Variant:
    id: str
    db: str = "postgres"  # "postgres", "pgrust" (Postgres rewritten in Rust, same protocol) or "none"
    pgbouncer: bool = False
    notes: str | None = None  # this variant's own note, over the shared one
    # Plain name on the dashboard ("relic native"), over the variant id; the
    # id stays the results key, so earlier results stay linked.
    label: str | None = None
    # False when the variant did not exist in the releases under `history:`
    # (Relic's native adapter is new in 2.0), so only the current version runs.
    history: bool = True
    # False keeps the backend's plain key ("dart-server-pod") for this
    # variant when others are added, so its earlier results stay linked.
    suffix: bool = True
    # The testing tool asks for gzip replies (Accept-Encoding: gzip), as a
    # browser does. k6 does not by default, so a server that gzips only when
    # asked (FOAM) sends plain replies otherwise.
    accept_gzip: bool = False
    # "own": a variant without Postgres that loads the Everyday use data
    # (the rows bench/sql/app_schema.sql loads) into its own store, so it
    # runs the APP_SCENARIOS too. FOAM's embedded variants do.
    app_data: str | None = None
    # True when the app keeps its data in its own process (SQLite, FOAM's
    # journal): it then gets the database's cores and memory too, the same
    # total as an app plus its database, and the load tool stays off them.
    embedded_store: bool = False
    # "storage": measured for the Storage tab (the same app on different
    # stores), not for the main ranking, where every app has 2 cores and the
    # same Postgres.
    group: str | None = None
    # How a save reaches disk, shown on the Storage tab: "synced" (on disk
    # before the reply) or "written" (handed to the OS, not synced).
    durability: str | None = None
    # Lines of `implementation:` that differ in this variant (its store, its
    # pool), over the backend's own.
    implementation: dict | None = None
    # How this variant is called, over the backend's api_style: FOAM's
    # direct storage variant serves the plain REST routes, not box RPC.
    api_style: str | None = None

    @property
    def has_app_data(self):
        return self.db in SQL_DBS or self.app_data == "own"


@dataclass
class Item:
    """One thing that gets benchmarked: a backend in one variant."""

    key: str  # results folder name, e.g. "go-mux" or "java-foam3-embedded"
    path: str  # "go/mux"
    app_dir: Path
    manifest: dict
    variant: Variant
    scenarios: list = field(default_factory=lambda: list(BASE_SCENARIOS))
    # Set for an older release listed under `history:` in backend.yaml. The
    # app is built with FRAMEWORK_VERSION=<version>; empty for the current one.
    history_version: str = ""

    @property
    def version(self):
        return self.history_version or self.manifest.get("version")

    @property
    def api_style(self):
        """"rest" (default), "serverpod_rpc" or "foam_rpc"; see bench/scenarios/lib.js."""
        return self.variant.api_style or self.manifest.get("api_style", "rest")

    @property
    def health_path(self):
        return self.manifest.get("health_path", "/health")

    @property
    def profiles(self):
        profiles = []
        if self.variant.db == "postgres":
            profiles.append("postgres")
            if self.variant.pgbouncer:
                profiles.append("pgbouncer")
        elif self.variant.db == "pgrust":
            profiles.append("pgrust")
        return profiles

    @property
    def db_service(self):
        """The compose service that holds the data, or None."""
        return {"postgres": "db", "pgrust": "pgrust"}.get(self.variant.db)

    @property
    def database_host(self):
        if self.variant.db not in SQL_DBS:
            return ""
        return "pgbouncer" if self.variant.pgbouncer else "db"


def load_items(root: Path):
    items = []
    for manifest_path in sorted(root.glob("backends/*/*/backend.yaml")):
        backend_dir = manifest_path.parent
        manifest = yaml.safe_load(manifest_path.read_text()) or {}
        rel = backend_dir.relative_to(root / "backends").as_posix()
        slug = rel.replace("/", "-")
        variants = [Variant(**v) for v in manifest.get("variants") or [{"id": "postgres"}]]
        scenarios = manifest.get("scenarios") or list(BASE_SCENARIOS)
        extra = [s for s in manifest.get("extra_scenarios") or [] if s not in scenarios]
        unknown = [s for s in extra if s not in ALL_SCENARIOS]
        if unknown:
            raise ValueError(f"{manifest_path}: unknown extra_scenarios {unknown}")
        history = [str(h["version"]) for h in manifest.get("history") or []]
        for variant in variants:
            key = slug if len(variants) == 1 or not variant.suffix else f"{slug}-{variant.id}"
            for version in [""] + (history if variant.history else []):
                items.append(
                    Item(
                        # Docker image names can't hold "@", hence "-v".
                        key=f"{key}-v{version}" if version else key,
                        path=rel,
                        app_dir=backend_dir / "app",
                        manifest=manifest,
                        variant=variant,
                        scenarios=list(scenarios) + (extra if variant.has_app_data else []),
                        history_version=version,
                    )
                )
    return items


def filter_items(items, only):
    """Keep items whose path or key contains any comma-separated pattern.
    A pattern ending in $ is a whole key: `java-foam3-embedded$` leaves out
    java-foam3-embedded-gzip."""
    if not only:
        return items
    patterns = [p.strip() for p in only.split(",") if p.strip()]

    def match(p, i):
        return i.key == p[:-1] if p.endswith("$") else p in i.path or p in i.key

    return [i for i in items if any(match(p, i) for p in patterns)]
