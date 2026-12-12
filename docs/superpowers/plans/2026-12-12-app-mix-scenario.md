# app_mix Scenario Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `app_mix`, a logged-in-user scenario (JWT check, 2-query 8 KB feed, post by id, validated create), to the bench and to every Postgres backend except FOAM.

**Architecture:** The bench owns the data (Postgres init script seeds `app_user` and `post`) and the tokens (HS256 built in Python and k6). Backends opt in per manifest with `extra_scenarios: [app_mix]`, so rollout can be partial. Quick and deep modes run it like any other scenario; calibration gets an 8 KB-reply measurement for its ceiling.

**Tech Stack:** Python 3 (bench, pytest), Go (calibration server), k6 JS, Postgres 18.6, Flutter web (dashboard), each backend's own language.

**Spec:** `docs/superpowers/specs/2026-12-12-app-mix-scenario-design.md`

## Global Constraints

- JWT: HS256, secret env `JWT_SECRET` = `bench-app-mix-secret-not-a-real-secret`, claims `sub` (user id string), `iat` = 1767225600, `exp` = 4102444800.
- Data: 1,000 users (ids 1-1000), 50 posts each (post ids 1-50000), post body ~300 chars, feed of 20 posts > 6 KB.
- Routes (all need `Authorization: Bearer <token>`, else `401`): `GET /feed/?limit=` (1-50, default 20, else `400`), `GET /posts/{id}` (`404` if missing), `POST /posts/` (`title` 1-200, `body` 1-5000; invalid `400`/`422`; valid `201`).
- Feed reply: `{"user":{"id","name","bio"},"posts":[{"id","title","body","created_at"}],"count":n}`, `created_at` ISO 8601 UTC.
- Mix: 60% feed (Zipf s=1.0 over users), 25% post by id (uniform 1-50000), 15% create.
- Quick order: `no_db`, `db_read`, `db_mixed`, `app_mix`, `db_write`.
- No caching of tokens, user rows or replies across requests. Auth middleware only on the `app_mix` routes: existing routes must not pass through it.
- FOAM never gets `app_mix`; `db: none` variants never get it.
- `app_mix` stays out of the overall score (`SCORE_SCENARIOS`) in this plan.
- No load, docker builds or Flutter builds while a benchmark run is going.
- Commits: plain messages, no AI attribution; never amend or force push.

## Review Focus

- A token signed with the wrong secret, an expired token, or `Bearer` with no token: every backend must answer `401`, not `500` or `200`. Pinned in Task 2's smoke checks.
- A backend that puts its auth middleware on all routes would slow `no_db`: Task 4 runs a `hotpath ab` on `no_db` before/after for the reference backends.
- Python and k6 must produce byte-identical tokens, or deep mode fails every request: Task 1 pins a golden token; Task 3's k6 code is checked against it.
- `limit=0`, `limit=51`, `limit=abc` must be `400`, not a crash or a clamp: Task 2's smoke checks.
- The compose secret and the Python constant drifting apart: Task 1 test reads `compose.yaml`.

---

### Task 1: Data, tokens and request lists

**Files:**
- Create: `bench/sql/app_schema.sql`, `bench/benchlib/appdata.py`
- Modify: `bench/compose.yaml` (db volume, `JWT_SECRET` on `benchmark`), `bench/benchlib/targets.py`, `bench/benchlib/manifest.py`, `bench/benchlib/quick.py:38`
- Test: `bench/tests/test_appdata.py`, `bench/tests/test_targets.py`

**Interfaces:**
- Produces: `appdata.JWT_SECRET: str`, `appdata.USERS = 1000`, `appdata.POSTS = 50_000`, `appdata.token(user_id: int) -> str`, `appdata.zipf_user(rand: random.Random) -> int`; `Requests.feed()`, `Requests.post_one()`, `Requests.create_post()`; `pick("app_mix")`; `manifest.APP_SCENARIOS = {"app_mix"}`; `ALL_SCENARIOS` gains `"app_mix"`; default scenarios stay the four; `extra_scenarios` manifest key appended for Postgres variants only.

- [ ] **Step 1: Write failing tests**

```python
def test_token_golden():
    assert appdata.token(1) == GOLDEN_TOKEN_USER_1  # computed once, pasted as a literal

def test_token_verifies():  # decode header/payload, check HMAC with JWT_SECRET, sub == "7"

def test_zipf_is_skewed():
    r = random.Random(0); draws = [appdata.zipf_user(r) for _ in range(20000)]
    assert all(1 <= d <= 1000 for d in draws)
    assert draws.count(1) > 10 * draws.count(500)

def test_compose_secret_matches():
    assert f"JWT_SECRET: {appdata.JWT_SECRET}" in (BENCH / "compose.yaml").read_text()

def test_app_mix_shares():  # 20,000 picks: feed 0.60±0.02, by id 0.25±0.02, create 0.15±0.02; every target has Authorization: Bearer <token of a user 1-1000>

def test_app_mix_only_for_postgres_opt_in():  # manifest with extra_scenarios [app_mix]: postgres variant has it, db none variant does not; manifest without key: four scenarios
```

- [ ] **Step 2: Run** `cd bench && python3 -m pytest tests/test_appdata.py tests/test_targets.py -q`. Expected: FAIL (no module `appdata`).

- [ ] **Step 3: Implement.** `token` builds base64url (no padding) header `{"alg":"HS256","typ":"JWT"}` and payload `{"sub":"<id>","iat":1767225600,"exp":4102444800}` with compact JSON, signs with `hmac`/`hashlib.sha256`. `zipf_user` uses a module-level cumulative weight list `1/k` for k = 1..1000 and `bisect`. `app_schema.sql` creates the tables and index from the spec, seeds with `generate_series` (fixed base time `2026-01-01`, posts spaced 10 minutes apart, user `n`'s posts interleaved), sets the `post` sequence past 50000, then `ANALYZE`. Mount it at `/docker-entrypoint-initdb.d/10-app.sql:ro`. REST paths `/feed/?limit=20`, `/posts/{id}`, `POST /posts/` with body `{"title":"Sample Post","body":"<~300 chars>"}`; Serverpod style `POST /app/feed`, `/app/getPost`, `/app/createPost` with the same header. `quick.ORDER` becomes the spec order. `needs_seed` ignores `app_mix` (it needs no note seed).

- [ ] **Step 4: Run** the tests again plus the whole suite `python3 -m pytest tests -q`. Expected: all pass (107 + new).

- [ ] **Step 5: Commit** `bench: add app_mix data, tokens and request mix`.

### Task 2: Smoke checks for the contract

**Files:**
- Create: `bench/benchlib/appcheck.py`
- Modify: `bench/bench.py` (`smoke()` calls it when `"app_mix" in item.scenarios`)
- Test: `bench/tests/test_appcheck.py`

**Interfaces:**
- Consumes: `appdata.token`, `appdata.JWT_SECRET`.
- Produces: `appcheck.checks(call, api_style) -> list[tuple[str, tuple[int, str], set[int]]]`, where `call(method, path, body=None, headers=None) -> (status, text)`, same shape `smoke()` already prints.

- [ ] **Step 1: Write failing tests** with a fake `call` that returns canned replies:
  - good token feed: want `{200}`; a derived check "feed has 20 posts, user id matches sub, body > 6000 bytes" turns a bad shape into status 0.
  - no header, `Bearer` alone, wrong-secret token, expired token (`exp` 1000000000): each want `{401}`.
  - `limit=0`, `limit=51`, `limit=abc`: want `{400}`.
  - post 1: `{200}`; post 999999: `{404}`.
  - create valid: `{201}`; title `""`: `{400, 422}`; body 5001 chars: `{400, 422}`.
  - Assert the list has these 13 names and that a fake returning 500 everywhere makes every check fail.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_appcheck.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** `checks`. For `serverpod_rpc` use the `/app/<method>` paths with JSON args `{"limit": n}`, `{"id": n}`, `{"post": {...}}`.
- [ ] **Step 4: Run** the full suite. Expected: PASS.
- [ ] **Step 5: Commit** `bench: smoke-check the app_mix contract`.

### Task 3: k6 script and calibration

**Files:**
- Create: `bench/scenarios/app_mix.js`
- Modify: `bench/scenarios/lib.js` (`token(id)`, `zipfUser()`, `feed()`, `postOne()`, `createPost()`), `bench/calibrate/main.go` (route `/app_reply/`: fixed 8,192-byte JSON), `bench/benchlib/calibrate.py` (third layout `"app"`, default cores, targets of `GET /app_reply/`; `ceiling(loadgen, "app_mix")` reads it), `bench/benchlib/targets.py` (`pick("calibrate_app")`)
- Test: `bench/tests/test_quick.py` (ceiling lookup), `bench/tests/test_targets.py`

**Interfaces:**
- Consumes: `appdata` constants (copied into `lib.js` with a comment naming `appdata.py`).
- Produces: `calibrate.measure()` returns `{"default", "no_db", "app"}`.

- [ ] **Step 1: Write failing tests:** `ceiling({"default": {"rps": 120000}, "no_db": {...}, "app": {"rps": 60000}}, "app_mix") == 60000`; old `params.loadgen` without `"app"` falls back to `"default"`.
- [ ] **Step 2: Run**, expect FAIL.
- [ ] **Step 3: Implement.** k6 signs with `k6/crypto` `hmac('sha256', secret, data, 'base64rawurl')`, header/payload strings byte-identical to Python's.
- [ ] **Step 4: Run** the suite. After the current run ends: `docker run` k6 once, `console.log(token(1))`, and compare to the golden token. Expected: identical.
- [ ] **Step 5: Commit** `bench: app_mix for k6 and an 8 KB calibration ceiling`.

### Task 4: Reference backends (Gin, FastAPI, Spring Boot)

**Files:** in each of `backends/go/gin/`, `backends/python/fast-api/`, `backends/java/spring-boot/`: the app source, Dockerfile if a dependency is added, and `backend.yaml` (`extra_scenarios: [app_mix]`; `features.authentication` set to `used` with the library and a source link).

**Interfaces:**
- Consumes: the contract in Global Constraints. `JWT_SECRET` env.

- [ ] **Step 1:** `bench/run.sh --smoke --only go/gin` with `extra_scenarios` set and no code. Expected: FAIL on the 13 app checks.
- [ ] **Step 2:** Implement the three routes per framework, auth scoped to them only:
  - Gin: `golang-jwt/jwt/v5` in a route-group middleware.
  - FastAPI: PyJWT with an `HTTPBearer` dependency, following the FastAPI docs.
  - Spring Boot: `spring-boot-starter-oauth2-resource-server` with an HS256 `NimbusJwtDecoder` and a `securityMatcher` on `/feed/**` and `/posts/**`.
- [ ] **Step 3:** Smoke all three. Expected: PASS, with every check `ok`.
- [ ] **Step 4:** Run `hotpath ab` on `no_db` from the previous commit to this one, for each of the three. Expected: the difference is inside the error bar. If not, auth is leaking onto the old routes; fix it.
- [ ] **Step 5:** Run a quick run of `--only go/gin,python/fast-api,java/spring-boot --scenario app_mix`. Expected: each status is `ok` and `loadgen_bound` is false. Read Gin's per-second p99 to confirm the search behaves.
- [ ] **Step 6: Commit** each backend separately, `<backend>: implement app_mix`. Open a PR together with Tasks 1-3, wait for green CI, and merge.

### Task 5: Dashboard

**Files:**
- Modify: `benchmark-app/lib/models/tests.dart` (`'app_mix'` first in `kTestOrder`; `TestInfo('app_mix', 'Real app: logged-in users', 'Real app', 'Logged-in users load a feed, open posts and write new ones. Every request checks a login token.')`), `benchmark-app/lib/widgets/calm.dart:1177` (icon `Icons.dynamic_feed`), `benchmark-app/lib/screens/method_screen.dart` (a section on the test, at the reading width of the existing ones), `bench/report/report.py` (no score change; make sure `app_mix` flows into the summary and history)
- Test: `benchmark-app/test/app_mix_test.dart`, `bench/tests/test_report.py`

- [ ] **Step 1: Write failing tests.**
  - `testInfo('app_mix').short == 'Real app'`.
  - The ranking for `app_mix` lists only the backends that have it.
  - `notMeasuredIn(run, 'app_mix')` names the rest.
  - The report keeps `app_mix` out of the overall score.
- [ ] **Step 2: Run** `flutter test test/app_mix_test.dart` and `pytest tests/test_report.py`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `dart format --set-exit-if-changed .`, `flutter analyze` and `flutter test` (whole package), plus `pytest`. Expected: all clean. Render the How we test section and the ranking in the browser pane against Task 4's results, and look at them.
- [ ] **Step 5: Commit** `dashboard: show the app_mix test`, then PR and merge on green CI.

### Task 6: Remaining 30 backends, one PR per batch

Each batch repeats Task 4's steps 1-3 and 6 for its backends. Each backend uses its framework's own JWT support, or the language's most-used JWT library, with auth scoped to the three routes. Run `hotpath ab` on `no_db` only for backends whose auth sits in a global middleware chain.

| Batch | Backends |
|---|---|
| A | go/mux, rust/actix-web, rust/axum, rust/loco, zig/http-zig, cpp/drogon |
| B | java/javalin, java/quarkus, kotlin/ktor, c_sharp/aspnet-mvc, c_sharp/dot-net |
| C | javascript/express-node, express-bun, fastify-node, hono-bun, nestjs |
| D | python/django-async, django-sync, litestar; php/laravel, php/slim |
| E | ruby/rails, ruby/roda; elixir/phoenix, elixir/plug-bandit; swift/hummingbird, swift/vapor |
| F | dart/dart-frog, dart/relic, dart/server-pod (RPC form) |

- [ ] **Step 1:** Implement Batch A, smoke it until everything passes, then PR and merge.
- [ ] **Step 2:** Implement Batch B, smoke it until everything passes, then PR and merge.
- [ ] **Step 3:** Implement Batch C, smoke it until everything passes, then PR and merge.
- [ ] **Step 4:** Implement Batch D, smoke it until everything passes, then PR and merge.
- [ ] **Step 5:** Implement Batch E, smoke it until everything passes, then PR and merge.
- [ ] **Step 6:** Implement Batch F, smoke it until everything passes, then PR and merge.

### Task 7: Full run

- [ ] **Step 1:** Before the run:
  - Stop the PriceBuddy containers.
  - Make sure the machine is idle: no agents and no builds running.
  - Use the power guard.
  - Run `bench/run.sh` in the background.
- [ ] **Step 2:** Check the results:
  - every scenario `ok`;
  - `app_mix` present for 33 backends;
  - `loadgen_bound` flags;
  - `power_retries`.
- [ ] **Step 3:** Commit only `results/runs/<run_id>`, then PR and merge on green CI.
