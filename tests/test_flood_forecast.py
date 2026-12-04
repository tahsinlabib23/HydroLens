"""Flood forecast v4: calibrated tiers, ensemble exceedance, return periods, model file."""
from __future__ import annotations

import json
import math

import pytest

from canalwatchai import flood_forecast as ff
from conftest import REAL_MODELS_DIR

ROW = {"discharge_min_m3s": 10_000, "discharge_p25_m3s": 20_000, "discharge_median_m3s": 30_000,
       "discharge_p75_m3s": 40_000, "discharge_max_m3s": 50_000}


@pytest.mark.parametrize("threshold, expected", [
    (5_000, 1.0),      # below every member
    (30_000, 0.5),     # at the median
    (25_000, 0.625),   # halfway p25 -> median
    (50_000, 0.0),     # at the max
    (60_000, 0.0),     # above every member
])
def test_ensemble_exceedance_probability(threshold, expected):
    assert ff._ensemble_exceedance_probability(ROW, threshold) == pytest.approx(expected)


def test_ensemble_exceedance_probability_handles_missing():
    assert ff._ensemble_exceedance_probability(ROW, None) is None
    assert ff._ensemble_exceedance_probability(ROW, 0) is None
    assert ff._ensemble_exceedance_probability({}, 1000) is None
    assert ff._ensemble_exceedance_probability({"discharge_median_m3s": 500}, 400) == 1.0


def test_ensemble_exceedance_is_monotonic():
    probs = [ff._ensemble_exceedance_probability(ROW, q) for q in range(5_000, 60_000, 2_500)]
    assert all(a >= b for a, b in zip(probs, probs[1:]))


@pytest.mark.parametrize("args, tier", [
    ((70_000, 0.9, 40_000, 60_000, None, None), "severe"),   # median above 5-year flood
    ((45_000, 0.6, 40_000, 60_000, None, None), "warning"),  # median above 2-year flood
    ((30_000, 0.55, 40_000, 60_000, None, None), "warning"), # >= 50% chance of 2-year flood
    ((30_000, 0.25, 40_000, 60_000, None, None), "watch"),   # >= 20% chance
    ((30_000, 0.05, 40_000, 60_000, 0.4, 0.3), "watch"),     # statistical outlook above its threshold
    ((30_000, 0.05, 40_000, 60_000, 0.1, 0.3), "normal"),
    ((None, None, None, None, None, None), "normal"),
])
def test_calibrated_tier(args, tier):
    assert ff._calibrated_tier(*args) == tier


@pytest.mark.parametrize("peak, cat", [
    (None, "unknown"), (10, "normal"), (40_000, "bankfull"), (61_000, "major"), (75_000, "severe"), (90_000, "extreme"),
])
def test_assess_return_period(peak, cat):
    th = {"rp2_m3s": 40_000, "rp5_m3s": 60_000, "rp10_m3s": 70_000, "rp20_m3s": 85_000}
    assert ff._assess_return_period(peak, th)["category"] == cat


def test_assess_return_period_without_baseline():
    assert ff._assess_return_period(50_000, {})["category"] == "unknown"


def test_api_series_decays():
    assert ff._compute_api_series([10, 0, 0]) == pytest.approx(10 * 0.85 ** 2)
    assert ff._compute_api_series([-5, 2]) == pytest.approx(2.0)  # negatives clipped


def test_series_by_day_drops_missing_values():
    payload = {"daily": {"time": ["2026-07-01", "2026-07-02", "2026-07-03"], "river_discharge": [1.0, None, math.nan]}}
    assert ff._series_by_day(payload) == {"2026-07-01": 1.0}
    assert ff._series_by_day(None) == {}


@pytest.mark.parametrize("name", ["flood_exceedance_v2.json", "flood_exceedance_v1.json"])
def test_production_exceedance_model_file_is_valid(name):
    path = REAL_MODELS_DIR / name
    if not path.exists():
        pytest.skip(f"{name} not present in this checkout")
    model = json.loads(path.read_text(encoding="utf-8"))
    assert model.get("features"), "model has no feature list"
    assert isinstance(model.get("leads"), dict) and model["leads"], "model has no leads"
    for lead, spec in model["leads"].items():
        assert isinstance(spec, dict), f"lead {lead} is not a dict"


def test_load_exceedance_model_falls_back_when_absent(tmp_path, monkeypatch):
    monkeypatch.setattr(ff, "EXCEEDANCE_MODEL_V2_PATH", tmp_path / "missing_v2.json")
    monkeypatch.setattr(ff, "EXCEEDANCE_MODEL_PATH", tmp_path / "missing_v1.json")
    assert ff._load_exceedance_model() is None
    (tmp_path / "missing_v1.json").write_text(json.dumps({"leads": {"7": {}}, "features": ["q"]}), encoding="utf-8")
    assert ff._load_exceedance_model()["features"] == ["q"]
