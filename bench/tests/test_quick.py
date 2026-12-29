import json

import pytest

from benchlib import slo, quick, recovery


def test_order_puts_writes_last():
    assert quick.ordered(["db_write", "no_db", "db_mixed", "db_read"]) == ["no_db", "db_read", "db_mixed", "db_write"]


def test_round_rate():
    assert quick.round_rate(12_345.6) == 12_350
    assert quick.round_rate(3) == quick.MIN_RATE


def test_closed_loop_row_uses_span_and_success():
    row = quick.phase_row("probe", 0, 20, {"requests": 2000, "success": 1900, "span_s": 19.0,
                                          "latency_ms": {"p99": 40.0}}, workers=256)
    assert row["achieved_rps"] == 2000 / 19.0
    assert row["ok_rps"] == 1900 / 19.0
    assert row["dropped"] == 0
    assert row["workers"] == 256


def test_fixed_rate_row_counts_answers_over_the_load_seconds():
    # 1,300 requests stuck until the 60 s timeout stretch the span to 62 s;
    # the answers still came in over the 30 s of load.
    row = quick.phase_row("confirm", 24_700, 30, {"requests": 595_059, "success": 593_771,
                                                  "span_s": 61.98, "latency_ms": {"p99": 1080.8}})
    assert row["ok_rps"] == 593_771 / 30
    assert row["achieved_rps"] == 595_059 / 30


def test_search_starts_at_80_percent_then_halves_the_gap():
    assert quick.next_search_rate(10_000, None, None, set()) == 8_000
    # Until something fails, each pass grows the rate by 15%.
    assert quick.next_search_rate(10_000, 8_000, None, {8_000}) == 9_200
    assert quick.next_search_rate(10_000, 8_000, 10_000, {8_000, 10_000}) == 9_000
    # Within 4% of peak of each other: done.
    assert quick.next_search_rate(10_000, 9_000, 9_350, {9_000, 9_350}) is None


def test_search_drops_until_something_passes():
    assert quick.next_search_rate(10_000, None, 8_000, {8_000}) == 4_800
    assert quick.next_search_rate(10_000, None, 4_800, {8_000, 4_800}) == 2_900


def test_headline_prefers_confirmed_holds():
    phases = [
        {"phase": "probe-64", "ok_rps": 9_000.0, "p99_ms": 30.0, "pass": None, "workers": 64},
        {"phase": "probe-256", "ok_rps": 10_000.0, "p99_ms": 50.0, "pass": None, "workers": 256},
        {"phase": "search", "target_rps": 8_000, "ok_rps": 8_000.0, "p99_ms": 9.0, "pass": True},
        {"phase": "search", "target_rps": 9_000, "ok_rps": 9_000.0, "p99_ms": 150.0, "pass": False},
        {"phase": "search", "target_rps": 8_500, "ok_rps": 8_500.0, "p99_ms": 20.0, "pass": True},
        {"phase": "confirm", "target_rps": 8_500, "ok_rps": 8_500.0, "p99_ms": 30.0, "pass": True},
        {"phase": "burst", "target_rps": 20_000, "achieved_rps": 11_000.0, "error_rate": 0.2,
         "p99_ms": 900.0, "recovery_s": 6.0, "pass": False},
    ]
    h = quick.headline(phases)
    assert h["peak_rps"] == 10_000.0
    assert h["probe_workers"] == 256
    assert h["sustained_rps"] == 8_500
    assert h["confirmed"]
    assert h["search_steps"] == 3
    assert h["precision_share"] == 0.05
    assert h["recovery_s"] == 6.0
    assert not h["loadgen_bound"]


def test_headline_flags_a_peak_near_the_load_tool_ceiling():
    phases = [{"phase": "probe-256", "ok_rps": 95_000.0, "p99_ms": 5.0, "pass": None}]
    assert quick.headline(phases, ceiling_rps=100_000)["loadgen_bound"]
    assert not quick.headline(phases, ceiling_rps=200_000)["loadgen_bound"]


def test_no_db_gets_the_database_cores_too():
    cpus = {"app": "0-1", "db": "2-4", "k6": "5-8", "k6_cores": 4}
    assert quick.loadgen_cores(cpus, "no_db") == ("2-8", 7)
    assert quick.loadgen_cores(cpus, "db_read") == ("5-8", 4)


class FakeSampler:
    samples = []

    def window(self, start, end):
        return {}


class FakeStack:
    """Answers every phase with a summary: fixed rates get up to `capacity`
    through, p99 goes over the SLO above `limit`; a closed loop gets
    closed[workers] (or capacity) through."""

    def __init__(self, rep_dir, capacity=10_000, limit=9_000, closed=None):
        self.env = {}
        self.rep_dir = rep_dir
        self.capacity = capacity
        self.limit = limit
        self.closed = closed or {}
        self.calls = []
        self.item = None

    def write_targets(self, scenario):
        pass

    def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
        self.calls.append((rate, duration_s, workers))
        cap = self.capacity if rate else self.closed.get(workers, self.capacity)
        sent = (rate or cap) * duration_s
        got = min(sent, cap * duration_s)
        p99 = 20.0 if (rate or 0) <= self.limit else 500.0
        if out_name:
            (self.rep_dir / out_name).write_text(json.dumps({
                "requests": got, "success": got, "span_s": duration_s, "latency_ms": {"p99": p99, "p90": p99}}))

        class R:
            returncode = 0
        return R()

    def run(self, *args, **kw):
        pass


def fake(monkeypatch, wait=1.0):
    monkeypatch.setattr(quick.time, "sleep", lambda s: None)
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, wait))


def rates(stack):
    return [c[0] for c in stack.calls]


def test_run_scenario_searches_then_confirms(tmp_path, monkeypatch):
    fake(monkeypatch)
    stack = FakeStack(tmp_path)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert result["status"] == "ok"
    # warm-up, two probes, search 8k pass / 9.2k fail / 8.6k pass / 8.9k
    # pass (within 4% of peak of the miss: stop), confirm 8.9k, burst 20k.
    assert rates(stack) == [0, 0, 0, 8_000, 9_200, 8_600, 8_900, 8_900, 20_000]
    q = result["quick"]
    assert q["sustained_rps"] == 8_900 and q["confirmed"]
    assert q["peak_rps"] == 10_000
    steps = (tmp_path / "steps.csv").read_text().splitlines()
    assert len(steps) == 1 + 5  # header, four search steps and the confirm


def test_run_scenario_backs_off_when_the_confirm_misses(tmp_path, monkeypatch):
    fake(monkeypatch)

    class Drifting(FakeStack):
        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            # 30 s holds see a lower limit than 15 s steps (a table that grows).
            if duration_s == quick.CONFIRM_S:
                self.limit = 8_200
            r = super().load(scenario, rate, duration_s, out_name, workers, cpuset)
            self.limit = 9_000
            return r

    stack = Drifting(tmp_path)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    # 8.9k misses twice, 95% (8,450) misses twice, 90% (8,000) holds.
    assert rates(stack)[-6:] == [8_900, 8_900, 8_450, 8_450, 8_000, 20_000]
    assert result["quick"]["sustained_rps"] == 8_000 and result["quick"]["confirmed"]


def test_peak_takes_the_better_concurrency(tmp_path, monkeypatch):
    # 256 in flight slows this backend down; 64 does not.
    fake(monkeypatch)
    stack = FakeStack(tmp_path, capacity=20_000, limit=18_000, closed={64: 18_000, 256: 10_000})
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert result["quick"]["probe_workers"] == 64
    assert result["quick"]["sustained_rps"] >= 17_000


def test_burst_that_keeps_up_confirms_at_its_rate(tmp_path, monkeypatch):
    # The closed loops get only 10k/s through, but fixed rates up to 30k/s pass.
    fake(monkeypatch)
    stack = FakeStack(tmp_path, capacity=40_000, limit=30_000, closed={64: 10_000, 256: 10_000})
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    # The search grows past the low peak (8k, 9.2k ... 18.55k, all passing),
    # the burst at twice that keeps up, and the confirm after it holds 29.7k.
    assert rates(stack)[3:10] == [8_000, 9_200, 10_600, 12_200, 14_050, 16_150, 18_550]
    assert rates(stack)[-2:] == [37_100, 29_700]
    assert result["quick"]["sustained_rps"] == 29_700
    assert result["quick"]["peak_rps"] == 29_700


def test_nothing_passes(tmp_path, monkeypatch):
    fake(monkeypatch)
    stack = FakeStack(tmp_path, limit=10)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    q = result["quick"]
    assert q["sustained_rps"] == 0 and not q["confirmed"]
    assert q["search_steps"] == quick.SEARCH_MAX_STEPS + 1  # the first step runs twice, no other


class FakeWatch:
    def __init__(self, lost_on):
        self.lost_on = list(lost_on)
        self.lost = False

    def reset(self):
        self.lost = False


def test_measure_again_when_charger_pulled(tmp_path):
    watch = FakeWatch([True, False])
    calls = []

    rep = tmp_path / "rep-1"

    def measure():
        calls.append(1)
        rep.mkdir(exist_ok=True)
        (rep / "phases.csv").write_text("x")
        watch.lost = watch.lost_on.pop(0)
        return {"status": "ok"}

    result = quick.measured_on_ac(measure, watch, rep, "db_read", wait=lambda: 0.0)
    assert len(calls) == 2
    assert result["power_retries"] == 1


def test_wait_for_ac_blocks_until_mains():
    from benchlib import power
    states = iter([False, False, True])
    slept = []
    waited = power.wait_for_ac(lambda m: None, check=lambda: next(states), sleep=slept.append, settle_s=10)
    assert slept == [power.POLL_S, 10]  # one poll on battery, then the settle
    assert waited >= 0


def test_ceiling_per_layout():
    from benchlib import calibrate
    loadgen = {"default": {"rps": 110_000.0, "workers": 128}, "no_db": {"rps": 150_000.0, "workers": 256}}
    assert calibrate.ceiling(loadgen, "no_db") == 150_000.0
    assert calibrate.ceiling(loadgen, "db_read") == 110_000.0
    assert calibrate.ceiling(None, "db_read") is None


def test_app_mix_ceiling_reads_the_8kb_measurement():
    from benchlib import calibrate
    loadgen = {"default": {"rps": 120_000, "workers": 128}, "no_db": {"rps": 150_000, "workers": 256},
               "app": {"rps": 60_000, "workers": 512}}
    assert calibrate.ceiling(loadgen, "app_mix") == 60_000
    assert calibrate.ceiling(loadgen, "db_mixed") == 120_000
    # A run calibrated before the 8 KB measurement existed, or where it failed.
    del loadgen["app"]
    assert calibrate.ceiling(loadgen, "app_mix") == 120_000
    assert calibrate.ceiling({**loadgen, "app": None}, "app_mix") == 120_000


def test_calibrate_app_targets(tmp_path):
    import json
    from benchlib import targets
    path = tmp_path / "c.jsonl"
    targets.write(path, "calibrate_app", "rest", "http://benchmark:8000", count=100)
    for line in path.read_text().splitlines():
        t = json.loads(line)
        assert (t["method"], t["url"]) == ("GET", "http://benchmark:8000/app_reply/")
        assert t["header"]["Authorization"][0].startswith("Bearer ey")
        assert "body" not in t


def test_next_confirm_steps_down_or_under_what_it_answered():
    # Missed 12,400 answering 10,332: just under what it answered wins.
    assert quick.next_confirm_rate(12_400, {"target_rps": 12_400, "ok_rps": 10_332.0}) == 9_800
    # Missed while answering it all (slow replies): 5% of the best rate lower.
    assert quick.next_confirm_rate(24_350, {"target_rps": 24_350, "ok_rps": 24_350.0}) == 23_150
    # Never under half the best search rate.
    assert quick.next_confirm_rate(10_000, {"target_rps": 5_200, "ok_rps": 5_200.0}) is None
    # Collapsed (answered under 75% of its rate): what it answered says
    # nothing, so only 5% of the best rate lower (Phoenix db_read, 2026-12-14).
    assert quick.next_confirm_rate(20_700, {"target_rps": 20_700, "ok_rps": 11_108.8}) == 19_650
    # Collapsed with every reply slow (Phoenix no_db): not a stop at the floor.
    assert quick.next_confirm_rate(52_500, {"target_rps": 52_500, "ok_rps": 25_485.9}) == 49_900
    # Gave up after a second or two: too short to say what it keeps up.
    assert quick.next_confirm_rate(10_000, {"target_rps": 10_000, "ok_rps": 8_000.0, "stopped_s": 1.4}) == 9_500


def test_a_step_that_gave_up_counts_over_the_time_it_ran():
    summary = {"requests": 2_000, "success": 1_990, "stopped_s": 2.0, "span_s": 2.6,
               "latency_ms": {"p50": 90.0, "p90": 180.0, "p99": 400.0}}
    row = quick.phase_row("search", 1_000, 15, summary)
    assert (row["achieved_rps"], row["ok_rps"], row["dropped"], row["stopped_s"]) == (1_000, 995, 0, 2.0)
    assert not slo.passes(row)
    # The full step: nothing stopped it.
    assert quick.phase_row("search", 1_000, 15, {**summary, "stopped_s": 0, "requests": 15_000})["stopped_s"] == 0


def test_only_steps_with_a_verdict_give_up_early(tmp_path, monkeypatch):
    fake(monkeypatch)
    asked = {}

    class Watching(FakeStack):
        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            asked.setdefault(out_name.split("-")[-1].removesuffix(".json") if rate else "closed", set()).add(give_up)
            return super().load(scenario, rate, duration_s, out_name, workers, cpuset, give_up)

    quick.run_scenario(Watching(tmp_path), "no_db", tmp_path, "sha", 4, FakeSampler(), 10)
    assert asked == {"closed": {False}, "search": {True}, "confirm": {True}, "burst": {False}}


def test_confirm_keeps_stepping_down_until_a_hold_passes(tmp_path, monkeypatch):
    fake(monkeypatch)

    class Tiring(FakeStack):
        # Holds 9,000 for 15 s, but only 7,200 for 30 s, answering 7,500.
        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            if duration_s == quick.CONFIRM_S:
                self.limit, self.capacity = 7_200, 7_500
            r = super().load(scenario, rate, duration_s, out_name, workers, cpuset)
            self.limit, self.capacity = 9_000, 10_000
            return r

    stack = Tiring(tmp_path)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    # 8.9k misses answering 7.5k, so the next hold is 95% of that.
    assert rates(stack)[-3:] == [8_900, 7_100, 20_000]
    assert result["quick"]["sustained_rps"] == 7_100 and result["quick"]["confirmed"]


def test_a_miss_before_anything_passed_is_tried_again(tmp_path, monkeypatch):
    fake(monkeypatch)

    class Cold(FakeStack):
        # The first two fixed-rate steps run cold and miss whatever the rate.
        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            self.cold = getattr(self, "cold", 2)
            if rate and self.cold:
                self.cold -= 1
                self.limit = 0
            r = super().load(scenario, rate, duration_s, out_name, workers, cpuset)
            self.limit = 9_000
            return r

    stack = Cold(tmp_path)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    # 8k misses cold; 6.4k ... 7.85k pass and the search closes in under 8k;
    # 8k is tried again, passes, and the search goes on above it.
    search = [r for r, d, _ in stack.calls if d == quick.SEARCH_STEP_S]
    assert search[0] == 8_000 and search.count(8_000) == 3
    assert result["quick"]["sustained_rps"] > 8_000


def test_a_miss_near_the_peak_is_not_tried_again(tmp_path, monkeypatch):
    fake(monkeypatch)
    stack = FakeStack(tmp_path)
    quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    search = [r for r, d, _ in stack.calls if d == quick.SEARCH_STEP_S]
    assert search == [8_000, 9_200, 8_600, 8_900]


def test_calibration_stops_when_the_load_tool_does_not_run(tmp_path):
    from types import SimpleNamespace
    from benchlib import calibrate
    # What an earlier run left behind must not pass for a measurement.
    (tmp_path / "calibrate-default-128.json").write_text(json.dumps({"success": 10, "span_s": 1}))
    broken = SimpleNamespace(load=lambda *a, **kw: SimpleNamespace(returncode=127, stdout="", stderr="not found"))
    with pytest.raises(SystemExit, match="not found"):
        calibrate._best(broken, tmp_path, "default", None)


def test_one_missed_hold_gets_a_second_try(tmp_path, monkeypatch):
    fake(monkeypatch)

    class Hiccup(FakeStack):
        """The first hold misses at a rate it can keep up."""
        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            first = duration_s == quick.CONFIRM_S and not any(c[1] == quick.CONFIRM_S for c in self.calls)
            limit, self.limit = self.limit, 0 if first else self.limit
            res = super().load(scenario, rate, duration_s, out_name, workers, cpuset, give_up)
            self.limit = limit
            return res

    stack = Hiccup(tmp_path)
    q = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)["quick"]
    assert rates(stack)[-3:] == [8_900, 8_900, 20_000]
    assert q["sustained_rps"] == 8_900 and q["confirmed"]


def test_a_step_that_failed_at_its_start_runs_once_more(tmp_path, monkeypatch):
    fake(monkeypatch)

    class RoughStart(FakeStack):
        """Search steps in rough give up after 0.5 s, the first time."""
        rough = {8_000, 11_500}

        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            res = super().load(scenario, rate, duration_s, out_name, workers, cpuset, give_up)
            if rate in self.rough and duration_s == quick.SEARCH_STEP_S:
                self.rough = self.rough - {rate}
                f = self.rep_dir / out_name
                f.write_text(json.dumps({**json.loads(f.read_text()), "stopped_s": 0.5, "latency_ms": {"p99": 500.0, "p90": 500.0}}))
            return res

    stack = RoughStart(tmp_path, limit=9_900)
    q = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)["quick"]
    # 8,000 runs again and passes. 10,600 (over the peak) would not.
    search = [r for r, s, _ in stack.calls if r and s == quick.SEARCH_STEP_S]
    assert search[:3] == [8_000, 8_000, 9_200]
    assert q["sustained_rps"] >= 9_200


def test_a_miss_well_under_the_peak_runs_once_more(tmp_path, monkeypatch):
    fake(monkeypatch)

    class Pause(FakeStack):
        """A pause of the machine ends the first step after 4 s."""
        paused = False

        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            res = super().load(scenario, rate, duration_s, out_name, workers, cpuset, give_up)
            if rate == 8_000 and not self.paused:
                self.paused = True
                f = self.rep_dir / out_name
                f.write_text(json.dumps({**json.loads(f.read_text()), "stopped_s": 4, "latency_ms": {"p99": 150.0, "p90": 5.0}}))
            return res

    stack = Pause(tmp_path)
    q = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)["quick"]
    search = [r for r, s, _ in stack.calls if r and s == quick.SEARCH_STEP_S]
    assert search == [8_000, 8_000, 9_200, 8_600, 8_900]
    assert q["sustained_rps"] == 8_900


def test_a_hold_that_ended_at_its_start_does_not_count(tmp_path, monkeypatch):
    fake(monkeypatch)

    class Upset(FakeStack):
        """The first hold misses late, the second at once, the third passes."""
        holds = 0

        def load(self, scenario, rate, duration_s, out_name=None, workers=None, cpuset=None, give_up=False):
            res = super().load(scenario, rate, duration_s, out_name, workers, cpuset, give_up)
            if duration_s == quick.CONFIRM_S:
                self.holds += 1
                if self.holds < 3:
                    f = self.rep_dir / out_name
                    f.write_text(json.dumps({**json.loads(f.read_text()), "stopped_s": [20, 0.9][self.holds - 1],
                                             "latency_ms": {"p99": 400.0, "p90": 300.0}}))
            return res

    stack = Upset(tmp_path)
    q = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)["quick"]
    assert rates(stack)[-4:] == [8_900, 8_900, 8_900, 20_000]
    assert q["sustained_rps"] == 8_900 and q["confirmed"]
