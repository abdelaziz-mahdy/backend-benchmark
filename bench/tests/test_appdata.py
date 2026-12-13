import base64
import hashlib
import hmac
import json
import random
import re
from pathlib import Path

import yaml

from benchlib import appdata, manifest, stack

BENCH = Path(__file__).resolve().parent.parent
# appdata.token(1), computed once. scenarios/lib.js must build the same bytes.
GOLDEN_TOKEN_USER_1 = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"
    ".eyJzdWIiOiIxIiwiaWF0IjoxNzY3MjI1NjAwLCJleHAiOjQxMDI0NDQ4MDB9"
    ".SzZvN26ueKw21767q_bQQHP1G-k1uoPcYMohAe9uxFA"
)


def unb64(part):
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def test_secret_is_long_enough_for_hs256():
    assert len(appdata.JWT_SECRET.encode()) >= 32


def test_token_golden():
    assert appdata.token(1) == GOLDEN_TOKEN_USER_1
    assert appdata.user_token(1) == GOLDEN_TOKEN_USER_1


def test_token_verifies():
    header, payload, sig = appdata.token(7).split(".")
    want = hmac.new(appdata.JWT_SECRET.encode(), f"{header}.{payload}".encode(), hashlib.sha256).digest()
    assert unb64(sig) == want
    assert json.loads(unb64(header)) == {"alg": "HS256", "typ": "JWT"}
    claims = json.loads(unb64(payload))
    assert claims == {"sub": "7", "iat": appdata.IAT, "exp": appdata.EXP}
    assert "=" not in appdata.token(7)


def test_token_with_other_secret_or_expiry_differs():
    assert appdata.token(7, secret="wrong") != appdata.token(7)
    claims = json.loads(unb64(appdata.token(7, exp=1_000_000_000).split(".")[1]))
    assert claims["exp"] == 1_000_000_000


def test_zipf_is_skewed():
    r = random.Random(0)
    draws = [appdata.zipf_user(r) for _ in range(20000)]
    assert all(1 <= d <= appdata.USERS for d in draws)
    assert draws.count(1) > 10 * draws.count(500)
    assert len(set(draws)) > 500  # still reaches most users


def test_compose_secret_matches():
    compose = yaml.safe_load((BENCH / "compose.yaml").read_text())
    assert compose["services"]["benchmark"]["environment"]["JWT_SECRET"] == appdata.JWT_SECRET
    assert "./sql/app_schema.sql:/docker-entrypoint-initdb.d/10-app.sql:ro" in compose["services"]["db"]["volumes"]


def test_lib_js_matches_appdata():
    """scenarios/lib.js copies appdata's constants; with them its token() was
    checked against GOLDEN_TOKEN_USER_1 by running k6 once."""
    lib = (BENCH / "scenarios" / "lib.js").read_text()
    assert f"const JWT_SECRET = '{appdata.JWT_SECRET}';" in lib
    for name, value in (("APP_IAT", appdata.IAT), ("APP_EXP", appdata.EXP), ("APP_USERS", appdata.USERS),
                        ("APP_POSTS", appdata.POSTS), ("FEED_LIMIT", appdata.FEED_LIMIT)):
        assert f"const {name} = {value};" in lib
    post = lib.split("const POST = {", 1)[1].split("};", 1)[0]
    title, body = post.split("body:", 1)
    assert f"title: '{appdata.POST_TITLE}'" in title
    assert "".join(re.findall(r"'([^']*)'", body)) == appdata.POST_BODY


def test_schema_seeds_what_appdata_says():
    sql = (BENCH / "sql" / "app_schema.sql").read_text()
    assert f"generate_series(1, {appdata.USERS})" in sql
    assert f"generate_series(1, {appdata.POSTS})" in sql
    assert f"setval('post_id_seq', {appdata.POSTS})" in sql


def write_manifest(tmp_path, body):
    d = tmp_path / "backends" / "go" / "x"
    (d / "app").mkdir(parents=True)
    (d / "backend.yaml").write_text(yaml.safe_dump(body))


def test_app_mix_only_for_postgres_opt_in(tmp_path):
    write_manifest(tmp_path, {
        "name": "x",
        "extra_scenarios": ["app_mix"],
        "variants": [{"id": "postgres"}, {"id": "none", "db": "none"}],
    })
    items = {i.variant.id: i for i in manifest.load_items(tmp_path)}
    assert items["postgres"].scenarios == ["no_db", "db_read", "db_write", "db_mixed", "app_mix"]
    assert items["none"].scenarios == ["no_db", "db_read", "db_write", "db_mixed"]


def test_app_mix_for_a_variant_with_its_own_data(tmp_path):
    write_manifest(tmp_path, {
        "name": "x",
        "extra_scenarios": ["app_mix"],
        "variants": [{"id": "none", "db": "none"}, {"id": "own", "db": "none", "app_data": "own"}],
    })
    items = {i.variant.id: i for i in manifest.load_items(tmp_path)}
    assert "app_mix" not in items["none"].scenarios
    assert items["own"].scenarios[-1] == "app_mix"
    assert items["own"].profiles == []


def test_without_extra_scenarios_the_four(tmp_path):
    write_manifest(tmp_path, {"name": "x"})
    (item,) = manifest.load_items(tmp_path)
    assert item.scenarios == ["no_db", "db_read", "db_write", "db_mixed"]
    assert manifest.Item(key="k", path="p", app_dir=tmp_path, manifest={},
                         variant=manifest.Variant(id="postgres")).scenarios == item.scenarios


def test_unknown_extra_scenario_is_an_error(tmp_path):
    write_manifest(tmp_path, {"name": "x", "extra_scenarios": ["app_mox"]})
    try:
        manifest.load_items(tmp_path)
    except ValueError as e:
        assert "app_mox" in str(e)
    else:
        raise AssertionError("expected ValueError")


def test_app_mix_needs_no_note_seed():
    assert not stack.needs_seed(["app_mix"])
    assert not stack.needs_seed(["no_db", "app_mix"])
    assert stack.needs_seed(["app_mix", "db_read"])


def test_quick_order_runs_writes_last():
    from benchlib import quick
    assert quick.ORDER == ["no_db", "db_read", "db_mixed", "app_mix", "db_write"]
    assert quick.ordered(["db_write", "app_mix", "no_db"]) == ["no_db", "app_mix", "db_write"]
