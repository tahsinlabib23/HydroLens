import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]

import build_bank_risk_strips as brs  # noqa: E402
from canalwatchai import bank_forecast as bf  # noqa: E402


def test_corridor_ignores_chars_and_keeps_outer_banks():
    m = np.ones((60, 200), dtype=np.uint8)
    m[:, 60:140] = 2          # river
    m[20:40, 90:110] = 1      # char inside it
    m[5:10, 5:10] = 2         # pond away from the river
    c = brs.corridor(m, 10.0)
    assert c[30, 100]                          # char counted as river corridor
    assert not c[7, 7]                         # pond dropped
    cols = np.flatnonzero(c[30])
    assert cols[0] == 60 and cols[-1] == 139   # outer banks


def test_track_counts_only_single_clear_edges():
    d = np.arange(10, dtype=float) * 10
    one = (2000.5, np.array([2, 2, 2, 1, 1, 1, 1, 1, 1, 1], np.uint8))
    two = (2001.5, np.array([2, 2, 1, 1, 2, 2, 1, 1, 1, 1], np.uint8))   # side channel: ambiguous
    t, y = brs.track([one, two], d)
    assert t == [2000.5] and y == [25.0]


def test_risk_levels_match_shared_thresholds():
    assert bf.risk_level(0.05) == "low" and bf.risk_level(0.15) == "moderate"
    assert bf.risk_level(0.3) == "high" and bf.risk_level(0.5) == "very_high"


def test_built_layer_has_expected_properties_if_present():
    path = brs.OUT
    if not path.is_file():
        return
    fc = json.loads(path.read_text(encoding="utf-8"))
    assert fc["features"], "empty bank-risk layer"
    p = fc["features"][0]["properties"]
    for k in ("p_retreat_gt50m_pct", "level", "band90_half_m", "buildings_in_band", "reach", "bank"):
        assert k in p
    assert fc["features"][0]["geometry"]["type"] == "LineString"


def test_scorer_measures_same_cells_with_strict_rule():
    import score_bank_forecasts as sbf
    mask = np.ones((3, 40), dtype=np.uint8)
    mask[1, 25:] = 2                      # water on the east; west bank at col 25
    row = {"row": 1, "water_col": 30, "direction": -1, "n": 20}
    # direction -1: idx = 30 + k -> runs east, away from the bank, so no edge
    assert sbf.outcome(row, mask, 10.0) is None
    row = {"row": 1, "water_col": 30, "direction": 1, "n": 20}   # idx = 30 - k: water -> land across col 25
    assert sbf.outcome(row, mask, 10.0) == 55.0   # cols 30..25 water, edge between steps 5 and 6
