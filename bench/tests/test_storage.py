"""Storage variants: pgrust, an app with its store inside, the storage group."""
from pathlib import Path

import yaml

from benchlib import manifest, quick, stats
from benchlib.stack import app_resources

CPUS = {"app": "0-1", "db": "2-4", "k6": "5-8", "k6_cores": 4}


def item(**variant):
    return manifest.Item(key="x", path="x/y", app_dir=Path("."), manifest={},
                         variant=manifest.Variant(id="v", **variant))


def test_pgrust_runs_its_own_service_reached_as_db():
    i = item(db="pgrust")
    assert i.profiles == ["pgrust"]
    assert i.db_service == "pgrust"
    assert i.database_host == "db"
    assert i.variant.has_app_data


def test_postgres_and_no_store():
    assert item().db_service == "db"
    assert item(db="none").db_service is None
    assert item(db="none").database_host == ""


def test_an_app_with_its_store_inside_gets_the_database_cores_and_memory():
    assert app_resources(CPUS) == ("0-1", 2, "2g")
    assert app_resources(CPUS, embedded_store=True) == ("0-4", 5, "4g")


def test_the_load_tool_stays_off_an_embedded_store_cores_even_with_no_database():
    assert quick.loadgen_cores(CPUS, "no_db") == ("2-8", 7)
    assert quick.loadgen_cores(CPUS, "no_db", embedded_store=True) == ("5-8", 4)


def test_pgrust_counts_as_the_database_in_stats():
    assert stats.role_of("bench-pgrust-1") == "db"


def test_pgrust_service_matches_db_settings():
    services = yaml.safe_load((Path(__file__).parents[1] / "compose.yaml").read_text())["services"]
    db, pg = services["db"], services["pgrust"]
    for key in ("cpuset", "mem_limit", "environment", "command", "volumes"):
        assert pg[key] == db[key], key
    assert pg["networks"]["default"]["aliases"] == ["db"]


def test_storage_variants_name_their_save_safety():
    root = Path(__file__).parents[2]
    for i in manifest.load_items(root):
        if i.variant.group == "storage":
            assert i.variant.durability in ("synced", "written"), i.key
