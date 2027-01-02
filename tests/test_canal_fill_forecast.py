"""Canal fill/choke forecast helpers and the trained MLP's metrics file."""
from __future__ import annotations

import json

import pytest

from canalwatchai import canal_fill_forecast as cf
from conftest import REAL_MODELS_DIR


def _obs(years, water, season="dry", bare=None):
    return [{"season": season, "year_float": y, "water_area_ha": w, "bare_built_area_ha": (bare or [0] * len(years))[i]}
            for i, (y, w) in enumerate(zip(years, water))]


def test_season_matched_stats_detects_narrowing():
    out = cf._season_matched_multiyr_stats(_obs([2020.1, 2021.1, 2022.1, 2023.1, 2024.1], [10, 9, 8, 7, 6],
                                                bare=[0, 1, 2, 3, 4]))
    assert out["available"]
    assert out["narrowing_ha_yr"] == pytest.approx(1.0, abs=1e-6)
    assert out["bare_fill_slope_ha_yr"] == pytest.approx(1.0, abs=1e-6)
    assert out["backtest_mae_ha"] == pytest.approx(0.0, abs=1e-6)


def test_season_matched_stats_never_reports_negative_narrowing():
    out = cf._season_matched_multiyr_stats(_obs([2020.1, 2021.1, 2022.1], [5, 6, 7]))
    assert out["narrowing_ha_yr"] == 0.0


def test_season_matched_stats_ignores_mixed_seasons_and_short_spans():
    # 3 dry points within 1 year (too short) + post-monsoon points that alone are too few
    obs = _obs([2024.0, 2024.4, 2024.8], [10, 5, 1]) + _obs([2023.9, 2024.9], [10, 1], season="post_monsoon")
    assert cf._season_matched_multiyr_stats(obs) == {"available": False}


def test_min_rate_span_rejects_seasonal_pairs():
    assert 0.5 < cf.MIN_RATE_SPAN_YEARS < 1.0


@pytest.mark.parametrize("score, tier", [(90, "critical"), (75, "critical"), (60, "high"), (30, "moderate"), (10, "low")])
def test_risk_tier(score, tier):
    assert cf._risk_tier(score) == tier


def test_parse_iso():
    assert cf._parse_iso("2026-01-02T03:04:05Z").tzinfo is not None
    assert cf._parse_iso("2026-01-02").year == 2026
    assert cf._parse_iso("not a date") is None
    assert cf._parse_iso(None) is None


def test_metric_ha():
    assert cf._metric_ha({"water_loss": {"area_hectares": 1.5}}, "water_loss") == 1.5
    assert cf._metric_ha({"water_loss": {"area_hectares": -2}}, "water_loss") == 0.0
    assert cf._metric_ha({}, "water_loss") is None  # not measured is not the same as none


def _feature(cls, area_ha, lon=90.0, lat=23.0, prob=0.8):
    d = 0.0005
    return {"type": "Feature", "properties": {"predicted_class": cls, "area_hectares": area_ha, "probability": prob},
            "geometry": {"type": "Polygon", "coordinates": [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]]}}


def test_rank_hotspots_classifies_orders_and_limits():
    gj = {"type": "FeatureCollection", "features": [
        _feature("vegetation_gain", 0.5, lon=90.01), _feature("bare_fill", 0.5), _feature("permanent_water", 5.0, lon=90.02),
        _feature("water_to_land", 0.01, lon=90.03), _feature("bare_fill", 0.0, lon=90.04),
        _feature("water_to_land", 0.5),  # the same spot again under its parent class: listed once
    ]}
    ranked = cf._rank_hotspots(gj, max_items=2)
    assert len(ranked) == 2
    assert ranked[0]["threat_type"] == "earth_or_built_fill"   # fill weighs more than vegetation at equal area
    assert ranked[1]["threat_type"] == "vegetation_choking"
    assert [r["rank"] for r in ranked] == [1, 2]
    assert ranked[0]["lat"] is not None and ranked[0]["area_katha"] > 0
    assert len(cf._rank_hotspots(gj, max_items=9)) == 3


def test_rank_hotspots_handles_bad_input():
    assert cf._rank_hotspots(None) == []
    assert cf._rank_hotspots({"features": [{"properties": {"class": "bare"}}]}) == []


def test_canal_mlp_metrics_record_honest_evaluation():
    candidates = sorted(REAL_MODELS_DIR.glob("canal_fill_mlp_v1*.json"))
    if not candidates:
        pytest.skip("canal MLP metrics not present in this checkout")
    metrics = json.loads(candidates[0].read_text(encoding="utf-8"))
    flat = json.dumps(metrics)
    assert "honest_evaluation" in flat, "retrained model should carry the held-out evaluation"
    assert "platt" in flat, "retrained model should carry Platt calibration"


def test_canal_mlp_normalisation_has_no_nodata_leak():
    """Analysis rasters store nodata as -9999; if it leaks into training the feature mean/std blow up."""
    ckpt = REAL_MODELS_DIR / "canal_fill_mlp_v1.pt"
    if not ckpt.exists():
        pytest.skip("canal MLP checkpoint not present in this checkout")
    torch = pytest.importorskip("torch")
    state = torch.load(ckpt, map_location="cpu", weights_only=False)
    for key in ("mean", "std"):
        vals = [float(v) for v in state[key]]
        assert all(abs(v) < 10 for v in vals), f"{key} looks contaminated by nodata: {vals}"


def test_canal_forecast_marks_outlook_experimental_and_projections_as_scenarios():
    from canalwatchai import canal_fill_forecast as c

    assert c.FORECAST_VALIDATION["auc_real_vs_water_and_fields"] < 0.6
    assert c.DETECTION_VALIDATION["flagged_real"] <= c.DETECTION_VALIDATION["flagged"]
    assert 0.0 < c.DETECT_SUBPIXEL_LOSS < 1.0
