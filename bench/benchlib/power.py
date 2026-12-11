"""Mains power guard. On battery a laptop throttles its cores, so numbers
measured then are not comparable. The runner waits for the charger before
each scenario (quick) or rep (deep), and a PowerWatch thread notes whether
the charger was pulled at any point while it ran, so that result is
measured again."""
import platform
import subprocess
import threading
import time

POLL_S = 2.0


def on_ac():
    """True on mains power. Machines without a battery report True."""
    if platform.system() != "Darwin":
        return True
    try:
        out = subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return True
    return "Battery Power" not in out


def wait_for_ac(log, check=on_ac, sleep=time.sleep, poll_s=POLL_S, settle_s=10.0):
    """Block until on mains power. Returns seconds waited. After the charger
    comes back, waits settle_s more for the cores to leave their low-power
    state."""
    if check():
        return 0.0
    log("    on battery: paused until the charger is back")
    start = time.monotonic()
    while not check():
        sleep(poll_s)
    sleep(settle_s)
    waited = time.monotonic() - start
    log(f"    charger back after {waited:.0f} s, resuming")
    return waited


class PowerWatch:
    """Polls power in the background; `lost` is True when the machine was on
    battery at any poll since the last reset()."""

    def __init__(self, check=on_ac, poll_s=POLL_S):
        self.check = check
        self.poll_s = poll_s
        self.lost = False
        self._stop = threading.Event()
        self._thread = None

    def reset(self):
        self.lost = not self.check()

    def start(self):
        self.reset()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()
        return self

    def _run(self):
        while not self._stop.wait(self.poll_s):
            if not self.check():
                self.lost = True

    def stop(self):
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=self.poll_s * 2)
