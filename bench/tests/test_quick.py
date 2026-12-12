import json

from benchlib import quick, recovery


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


def test_headline_takes_best_passing_hold():
    phases = [
        {"phase": "probe", "ok_rps": 10_000.0, "p99_ms": 50.0, "pass": None},
        {"phase": "sustained", "target_rps": 8_000, "p99_ms": 150.0, "pass": False},
        {"phase": "fallback", "target_rps": 5_000, "p99_ms": 9.0, "pass": True},
        {"phase": "burst", "target_rps": 20_000, "achieved_rps": 11_000.0, "error_rate": 0.2,
         "p99_ms": 900.0, "recovery_s": 6.0, "pass": False},
    ]
    h = quick.headline(phases)
    assert h["peak_rps"] == 10_000.0
    assert h["sustained_rps"] == 5_000
    assert h["sustained_share"] == 0.5
    assert h["burst_error_rate"] == 0.2
    assert h["recovery_s"] == 6.0
    assert not h["restarted"]


class FakeSampler:
    samples = []

    def window(self, start, end):
        return {}


class FakeStack:
    """Answers every phase with a summary: capacity 10k/s, p99 over the SLO
    above 9k/s (so 80% = 8k passes)."""

    def __init__(self, rep_dir, capacity=10_000, limit=9_000, closed_capacity=None):
        self.env = {}
        self.closed_capacity = closed_capacity or capacity
        self.rep_dir = rep_dir
        self.capacity = capacity
        self.limit = limit
        self.calls = []
        self.item = None

    def write_targets(self, scenario):
        pass

    def load(self, scenario, rate, duration_s, out_name=None, workers=None):
        self.calls.append((rate, duration_s, workers))
        cap = self.capacity if rate else self.closed_capacity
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


def test_run_scenario_phases(tmp_path, monkeypatch):
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, 1.0))
    stack = FakeStack(tmp_path)
    result = quick.run_scenario(stack, "no_db", tmp_path, "sha256:x", 4, FakeSampler(), 20)
    assert result["status"] == "ok"
    assert [c[0] for c in stack.calls] == [0, 0, 8_000, 20_000]
    assert result["quick"]["peak_rps"] == 10_000
    assert result["quick"]["sustained_rps"] == 8_000
    assert (tmp_path / "phases.csv").exists()
    steps = (tmp_path / "steps.csv").read_text().splitlines()
    assert len(steps) == 2  # header + the sustained phase


def test_run_scenario_falls_back(tmp_path, monkeypatch):
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, 1.0))
    stack = FakeStack(tmp_path, limit=6_000)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert [c[0] for c in stack.calls] == [0, 0, 8_000, 6_500, 5_000, 20_000]
    assert result["quick"]["sustained_rps"] == 5_000


def test_run_scenario_stops_at_first_passing_fallback(tmp_path, monkeypatch):
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, 6.0))
    stack = FakeStack(tmp_path, limit=7_000)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert [c[0] for c in stack.calls] == [0, 0, 8_000, 6_500, 20_000]
    assert result["quick"]["sustained_rps"] == 6_500
    assert result["quick"]["recovery_s"] == 6.0 - recovery.SETTLE_S


def test_burst_that_keeps_up_holds_again_at_its_rate(tmp_path, monkeypatch):
    # 256 workers get only 10k/s through, but fixed rates up to 30k/s pass.
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, 1.0))
    stack = FakeStack(tmp_path, capacity=40_000, limit=30_000, closed_capacity=10_000)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert [c[0] for c in stack.calls] == [0, 0, 8_000, 20_000, 16_000]
    assert result["quick"]["sustained_rps"] == 16_000
    assert result["quick"]["peak_rps"] == 20_000
    assert result["quick"]["sustained_share"] == 0.8


def test_burst_over_p99_that_kept_up_still_holds_again(tmp_path, monkeypatch):
    # The burst gets all 20k/s through but over the p99 limit; the recheck
    # at 16k/s runs and, over the limit too, leaves the headline alone.
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, 1.0))
    stack = FakeStack(tmp_path, capacity=40_000, limit=15_000, closed_capacity=10_000)
    result = quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert [c[0] for c in stack.calls] == [0, 0, 8_000, 20_000, 16_000]
    assert result["quick"]["sustained_rps"] == 8_000
    assert result["quick"]["peak_rps"] == 10_000


def test_failing_burst_does_not_hold_again(tmp_path, monkeypatch):
    monkeypatch.setattr(quick, "health_probe", lambda stack: (True, 0.001))
    monkeypatch.setattr(recovery, "wait_recovered", lambda probe: (True, 1.0))
    stack = FakeStack(tmp_path)
    quick.run_scenario(stack, "db_read", tmp_path, "sha256:x", 4, FakeSampler(), 10)
    assert len(stack.calls) == 4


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
