from pathlib import Path

import yaml

BACKENDS = Path(__file__).resolve().parents[2] / "backends"


def test_every_backend_links_its_framework():
    manifests = sorted(BACKENDS.glob("*/*/backend.yaml"))
    assert manifests
    missing = [
        str(m.relative_to(BACKENDS))
        for m in manifests
        if not str(yaml.safe_load(m.read_text()).get("homepage", "")).startswith("https://")
    ]
    assert missing == [], f"add an https homepage: to {missing}"
