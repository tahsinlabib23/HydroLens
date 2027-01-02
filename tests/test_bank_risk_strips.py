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
    import bank_risk_extend as bre
    c = bre.corridor(m, 10.0)
    assert c[30, 100]                          # char counted as river corridor
    assert not c[7, 7]                         # pond dropped
    cols = np.flatnonzero(c[30])
    assert cols[0] == 60 and cols[-1] == 139   # outer banks


def test_track_uses_outer_edge_and_flags_braided_latest_year():
    d = np.arange(40, dtype=float) * 10
    one = np.r_[np.full(3, 2), np.ones(37)].astype(np.uint8)                          # single edge at 25 m
    braided = np.r_[np.full(3, 2), np.ones(5), np.full(6, 2), np.ones(26)].astype(np.uint8)  # bar + side channel
    t, y, br = brs.track([(2000.5, one), (2001.5, braided)], d)
    assert t == [2000.5, 2001.5] and y == [25.0, 135.0]   # landmost edge with >= 150 m of land behind it
    assert br                                              # latest year fails the strict one-edge rule
    _, _, br = brs.track([(2001.5, braided), (2002.5, one)], d)
    assert not br


def test_outer_edge_ignores_ponds_and_reports_gone_banks():
    import bank_risk_extend as bre
    d = np.arange(40, dtype=float) * 10
    pond = np.r_[np.full(3, 2), np.ones(20), np.full(3, 2), np.ones(14)].astype(np.uint8)  # 30 m pond inland
    assert bre.outer_edge(pond, d) == ("measured", 25.0)
    assert bre.outer_edge(np.full(40, 2, np.uint8), d)[0] == "water_spans_transect"


def test_seed_lines_find_outer_banks_and_char_edges():
    import bank_risk_extend as bre
    m = np.ones((60, 300), dtype=np.uint8)
    m[:, 80:220] = 2
    m[:, 130:170] = 1            # 400 m wide char
    lines = bre.seed_lines(m, 10.0)
    kinds = {(ln["kind"], ln["side"]) for ln in lines}
    assert {("bank", "west"), ("bank", "east"), ("char", "char_w"), ("char", "char_e")} <= kinds
    cw = next(ln for ln in lines if ln["side"] == "char_w")
    prof = bre.profile(m, cw)
    assert prof[0] == 2 and prof[-1] == 1                  # water -> into the char
    assert bre.outer_edge(prof, np.arange(prof.size) * 10.0)[0] == "measured"


def test_banks_have_their_real_side():
    assert [brs.real_side(b, True) for b in ("west", "east", "char_w", "char_e")] == ["north", "south", "char_n", "char_s"]
    assert brs.real_side("west", False) == "west"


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
    gone = np.full((3, 40), 2, dtype=np.uint8)
    assert sbf.outcome({**row, "edge_rule": "outer_v2"}, gone, 10.0) == 190.0   # bank gone: transect end
    assert sbf.outcome(row, gone, 10.0) is None                                 # strict rows unchanged


def test_add_risk_reasons_uses_group_median_and_drops_temp_vector():
    def feat(span, mean_move, char=False):
        rx = bf.risk_features(30.0, 0.3, 5.0, mean_move, "jamuna", char=char, recent_span_m=span)
        return {"properties": {"_risk_x": rx}}

    feats = [feat(20, 15), feat(25, 18), feat(22, 16), feat(400, 150, char=True), {"properties": {"_risk_x": None}}]
    brs.add_risk_reasons(feats)
    assert all("_risk_x" not in f["properties"] for f in feats)
    assert feats[-1]["properties"]["risk_reasons"] == []
    keys = [r["key"] for r in feats[3]["properties"]["risk_reasons"]]
    assert keys and set(keys) <= {"span", "mean_move", "char"}
    assert feats[2]["properties"]["risk_reasons"] == []   # the median bank itself
