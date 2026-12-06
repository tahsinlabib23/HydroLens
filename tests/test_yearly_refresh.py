from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import yearly_refresh as yr  # noqa: E402


def test_mask_season_window():
    assert yr.mask_season(date(2027, 1, 5)) is None          # too early: December scenes still arriving
    assert yr.mask_season(date(2027, 1, 20)) == 2026
    assert yr.mask_season(date(2027, 9, 30)) == 2026
    assert yr.mask_season(date(2027, 10, 1)) is None         # new monsoon season under way


def test_dry_run_never_runs_anything(monkeypatch):
    calls = []
    monkeypatch.setattr(yr, "run", lambda *a, **k: calls.append(a) or (True, ""))
    for name, fn in yr.STEPS.items():
        res = fn(date(2027, 1, 20), False, True)
        assert res["status"] in ("would_run", "up_to_date", "not_due")
    assert calls == []
