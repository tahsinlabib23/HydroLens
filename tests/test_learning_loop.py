import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))


def test_review_queue_allocation_rolls_unfilled_shares_into_random():
    from build_review_queue import allocate

    got = allocate(40, {"disagreement": 100, "low_confidence": 100, "citizen": 0, "random": 100, "under_covered": 100})
    assert sum(got.values()) == 40
    assert got["citizen"] == 0 and got["disagreement"] == 12 and got["low_confidence"] == 10
    assert got["random"] == 14  # 6 own + 8 from the empty citizen share
    small = allocate(40, {"disagreement": 2, "random": 5})
    assert small["disagreement"] == 2 and sum(small.values()) == 7


def test_ground_truth_field_reports_need_verified_accurate_points():
    from canalwatchai.ground_truth import field_rows

    base = {"id": "abcdef123456", "region_id": "chaktai", "observed_at": "2026-12-10T10:00:00+06:00",
            "geometry_json": {"type": "Point", "coordinates": [91.84, 22.33]}}
    ok = field_rows([{**base, "status": "field_verified", "category": "bare_fill", "accuracy_m": 8}])
    assert ok and ok[0]["label"] == "filled" and ok[0]["decided_by"] == "field"
    assert not field_rows([{**base, "status": "pending_review", "category": "bare_fill", "accuracy_m": 8}])
    assert not field_rows([{**base, "status": "field_verified", "category": "bare_fill", "accuracy_m": 80}])
    assert not field_rows([{**base, "status": "field_verified", "category": "bare_fill", "accuracy_m": None}])


def test_pond_compare_flags_same_share():
    from pond_retrain_compare import at_share, summarize

    y = np.array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0])
    s = np.linspace(1, 0, 10)
    assert at_share(y, s).sum() == 2
    out = summarize(y, s)
    assert out["precision"] == 0.5 and out["recall"] == 0.5


def test_flagged_queue_matches_nearest_wayback_pair_and_spreads_sites(tmp_path, monkeypatch):
    import json
    import build_review_queue as q

    pairs = [{"site": "a", "year": 2023, "r1": "1", "r2": "2", "d1": "20240101", "d2": "20250101"},
             {"site": "a", "year": 2024, "r1": "3", "r2": "4", "d1": "20250110", "d2": "20260101"},
             {"site": "b", "year": 2024, "r1": "5", "r2": "6", "d1": "20250110", "d2": "20260101"}]
    assert q.wayback_for(pairs, "a", "2024-12-16", "2025-12-18")["r1"] == "3"
    assert q.wayback_for(pairs, "c", "2024-12-16", "2025-12-18") is None
    assert q.wayback_for(pairs, "a", "2022-01-01", "2023-01-01") is None  # nearest pair is years off: not shown

    def spot(lon, score, px):
        return {"type": "Feature", "properties": {"score_pct": score, "pixels": px, "before": "2024-12-16", "after": "2025-12-18"},
                "geometry": {"type": "Polygon", "coordinates": [[[lon, 23], [lon + 1e-4, 23], [lon + 1e-4, 23.0001], [lon, 23.0001], [lon, 23]]]}}
    (tmp_path / "a.geojson").write_text(json.dumps({"meta": {"site": "a"}, "features": [spot(90.0, 50, 2), spot(90.1, 90, 10), spot(90.2, 60, 3)]}))
    (tmp_path / "b.geojson").write_text(json.dumps({"meta": {"site": "b"}, "features": [spot(91.0, 70, 5)]}))
    monkeypatch.setattr(q, "POND_LOSS", tmp_path)
    rows = [{"id": f"id-{s}", "region_id": s, "after_raster": "x.tif", "before_item": "S2A_MSIL2A_20241216T000000",
             "after_item": "S2A_MSIL2A_20251218T000000"} for s in ("a", "b")]
    got = q.flagged_candidates(rows, pairs)
    assert [g["site"] for g in got] == ["a", "b", "a", "a"]  # round-robin across sites
    assert got[0]["_score"] == 90 and got[0]["year"] == "2024f" and got[0]["analysis_id"] == "id-a"


def test_next_vid_number_skips_past_highest_id():
    from build_review_queue import next_vid_number

    assert next_vid_number([{"vid": "c0003"}, {"vid": "c0010"}, {"vid": "c0004"}]) == 11
    assert next_vid_number([]) == 0


def test_paddy_features_see_flood_then_green_cycle():
    from pond_paddy_test import paddy_features

    meta = {"before": "2024-01-01", "after": "2025-01-01"}
    # year before: flooded in July (water), green by September (paddy); year after: dry bare ground
    s2 = [["2023-07-10", 0.3, 0.05], ["2023-09-15", -0.4, 0.75], ["2023-12-01", -0.3, 0.2], ["2024-02-01", -0.2, 0.15],
          ["2025-03-01", -0.5, 0.1], ["2025-07-01", -0.5, 0.12], ["2025-09-01", -0.5, 0.1]]
    s2 = [r + [0.0] for r in s2]
    f = paddy_features({"s2": s2, "s1": []}, meta)
    assert f["green_after_water_before"] > 0.6 and f["green_after_water_after"] == 0.0
    assert f["s2_wet_water_freq_before"] == 0.5 and f["s2_dry_water_freq_before"] == 0.0
    assert f["ndvi_p90_before"] > 0.5


def test_s2_offset_only_for_baseline_04_and_later():
    import canal_timeseries_extract as tse

    class It:
        def __init__(self, b):
            self.properties = {"s2:processing_baseline": b} if b else {}

    assert tse.s2_offset(It("02.12")) == 0.0
    assert tse.s2_offset(It("04.00")) == 1000.0 and tse.s2_offset(It("05.11")) == 1000.0
    assert tse.s2_offset(It(None)) == 0.0
