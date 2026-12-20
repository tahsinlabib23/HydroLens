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


def test_forecast_rain_sums(monkeypatch):
    payload = {"daily": {"time": ["2026-04-01", "2026-04-02", "2026-04-03", "2026-04-04", "2026-04-05", "2026-04-06",
                                  "2026-04-07", "2026-04-08", "2026-04-09"],
                         "precipitation_sum": [99, 99, 1, 2, None, 4, 5, 6, 7]}}
    monkeypatch.setattr(ff, "_fetch_rain_window", lambda *a, **k: payload)
    sums = ff._forecast_rain_sums("x", 25.0, 91.0, "2026-04-02", [1, 3, 7])
    assert sums == {1: 1.0, 3: 3.0, 7: 25.0}  # only days after the issue day; missing counts as 0
    assert ff._forecast_rain_sums("x", 25.0, 91.0, "2026-04-05", [7]) is None  # not enough forecast days


def test_northeast_model_file_and_selection():
    path = REAL_MODELS_DIR / "flood_exceedance_ne_rain_v1.json"
    if not path.exists():
        pytest.skip("northeast model not present in this checkout")
    model = json.loads(path.read_text(encoding="utf-8"))
    assert model["per_lead_features"] is True
    for lead, coef in model["leads"].items():
        rain_w = [v for k, v in coef["weights"].items() if k.startswith("rain_next_")]
        assert len(rain_w) == 3 and all(w > 0 for w in rain_w), f"more forecast rain must raise risk ({lead})"
        assert set(coef["feature_mean"]) == set(model["features"])
    near = ff._nearest_site(model, 25.07, 91.40)
    far = ff._nearest_site(model, 24.86, 89.60)
    assert near[0] <= ff.STATE_MODEL_MAX_DISTANCE_DEG < far[0]


def test_danger_level_equivalent_on_main_channel():
    out = ff._danger_level_equivalent(25.17, 89.69, 80000.0)  # Bahadurabad, Jamuna-scale RP2
    assert out["station_name"].startswith("Bahadurabad")
    assert out["threshold_m3s"] == pytest.approx(0.76 * 80000.0, abs=0.1)


@pytest.mark.parametrize("lat,lon,rp2", [
    (25.17, 89.69, 2000.0),   # right place but a small side channel
    (23.81, 90.41, 80000.0),  # Dhaka: no validated station within range
    (25.17, 89.69, None),     # no RP2 baseline
])
def test_danger_level_equivalent_not_applied(lat, lon, rp2):
    assert ff._danger_level_equivalent(lat, lon, rp2) is None


def test_danger_level_stations_exclude_untrusted_gauges():
    names = " ".join(s["station_name"] for s in ff.DANGER_LEVEL_EQUIVALENTS)
    for bad in ("Dalia", "Sherpur", "Bhairab"):
        assert bad not in names
    assert all(0.5 < s["multiple_of_rp2"] < 1.0 for s in ff.DANGER_LEVEL_EQUIVALENTS)


@pytest.mark.parametrize("lead,conf", [(1, "higher"), (7, "higher"), (8, "moderate"), (11, "moderate"), (12, "low"), (14, "low")])
def test_lead_confidence(lead, conf):
    assert ff._lead_confidence(lead) == conf


def test_sunamganj_surma_seeded_and_matches_ne_rain_model():
    from canalwatchai import settings

    assert "sunamganj_surma" in settings.REGIONS
    cfg = settings.REGIONS["sunamganj_surma"]
    lat, lon = cfg["center"]
    assert ff._nearest_bwdb_station(lat, lon)["station_id"] == "BWDB-SW267"

    path = REAL_MODELS_DIR / "flood_exceedance_ne_rain_v1.json"
    if path.exists():
        ne_model = json.loads(path.read_text(encoding="utf-8"))
        dist, _, _ = ff._nearest_site(ne_model, lat, lon)
        assert dist <= ff.STATE_MODEL_MAX_DISTANCE_DEG


def test_ne_premonsoon_head_structure_and_seasonal_gating(monkeypatch):
    path = REAL_MODELS_DIR / "flood_exceedance_ne_rain_v1.json"
    if not path.exists():
        pytest.skip("northeast model not present in this checkout")
    ne_model = json.loads(path.read_text(encoding="utf-8"))
    pm = ne_model.get("premonsoon_head")
    assert isinstance(pm, dict) and pm.get("active_window") == "03-15..05-31"
    for lead in ("1d", "3d", "7d"):
        w = pm["leads"][lead]["weights"]
        assert all(w[f] > 0 for f in ("rain_next_local_log1p", "rain_next_cherrapunji_log1p", "rain_next_barak_hills_log1p"))
        assert lead in pm["platt"] and lead in pm["decision_threshold"]

    monkeypatch.setattr(ff, "EXCEEDANCE_MODEL_NE_PATH", path)
    monkeypatch.setattr(ff, "_snap_glofas_main_channel", lambda cid, la, lo: (la, lo, {}))
    monkeypatch.setattr(ff, "_fetch_glofas_climatology", lambda *a, **k: {"rp2_m3s": 1700.0})
    monkeypatch.setattr(ff, "_forecast_rain_sums", lambda *a, **k: {1: 40.0, 3: 110.0, 7: 240.0})

    def _run_for(today_iso: str, days: list[str]):
        q_series = {d: 900.0 for d in days[:-1]}
        monkeypatch.setattr(
            ff,
            "_fetch_glofas_forecast",
            lambda *a, **k: {"daily": {"time": list(q_series), "river_discharge_median": list(q_series.values())}},
        )
        monkeypatch.setattr(
            ff,
            "_fetch_rain_window",
            lambda *a, **k: {"daily": {"time": list(q_series), "precipitation_sum": [15.0] * len(q_series)}},
        )
        return ff._state_outlook(25.07, 91.40, today_iso, q_series, 1942.0, 95.0)

    in_win = _run_for("2026-04-20", [f"2026-04-{d:02d}" for d in range(10, 21)])
    assert in_win["status"] == "available"
    assert set(in_win["premonsoon_exceedance_probability"]) == {"1d", "3d", "7d"}
    assert set(in_win["premonsoon_alert"]) == {"1d", "3d", "7d"}

    out_win = _run_for("2026-08-20", [f"2026-08-{d:02d}" for d in range(10, 21)])
    assert out_win["status"] == "available"
    assert out_win["premonsoon_exceedance_probability"] is None
    assert out_win["premonsoon_alert"] is None


def test_build_haor_advisory_tiers_and_seasonality():
    assert ff._build_haor_advisory({"status": "not_applicable"}, "2026-04-20") is None
    assert ff._build_haor_advisory({"status": "available", "model": "flood_exceedance_v2"}, "2026-04-20") is None

    base = {
        "status": "available",
        "model": "flood_exceedance_ne_rain_v1",
        "past_upstream_rain_mm": {"3d": 42.0, "7d": 95.0},
        "forecast_rain_mm": {
            "cherrapunji": {"1d": 25.0, "3d": 110.0, "7d": 210.0},
            "barak_hills": {"1d": 15.0, "3d": 65.0, "7d": 120.0},
        },
        "premonsoon_exceedance_probability": {"1d": 0.15, "3d": 0.34, "7d": 0.62},
    }
    watch = ff._build_haor_advisory(base, "2026-04-20")
    assert watch is not None
    assert watch["active_season"] is True
    assert watch["tier"] == "watch"
    assert watch["lead_hours"] == 72
    assert watch["prob_72h"] == 0.34
    assert watch["meghalaya_rain_3d_mm"] == 110.0
    assert watch["past_upstream_rain_3d_mm"] == 42.0
    assert "Boro" in watch["headline"]

    high_state = {**base, "premonsoon_exceedance_probability": {"1d": 0.4, "3d": 0.58, "7d": 0.8}}
    high = ff._build_haor_advisory(high_state, "2026-04-20")
    assert high["tier"] == "high"

    low_state = {
        **base,
        "forecast_rain_mm": {"cherrapunji": {"1d": 2.0, "3d": 10.0, "7d": 25.0}},
        "premonsoon_exceedance_probability": {"1d": 0.02, "3d": 0.05, "7d": 0.09},
    }
    low = ff._build_haor_advisory(low_state, "2026-04-20")
    assert low["tier"] == "low"

    # heavy hill rain alone no longer raises the tier: only the calibrated model does
    rain_only = {
        **base,
        "forecast_rain_mm": {"cherrapunji": {"1d": 90.0, "3d": 240.0, "7d": 400.0}},
        "premonsoon_exceedance_probability": {"1d": 0.03, "3d": 0.08, "7d": 0.15},
    }
    assert ff._build_haor_advisory(rain_only, "2026-04-20")["tier"] == "low"
    assert "240 mm" in ff._build_haor_advisory(rain_only, "2026-04-20")["farmer_guidance"]

    # model missing in season: say so instead of guessing from rain
    missing = ff._build_haor_advisory({**base, "premonsoon_exceedance_probability": None}, "2026-04-20")
    assert missing["tier"] == "unavailable"

    # 0.40 is the tested cut-off for "high"
    edge = ff._build_haor_advisory({**base, "premonsoon_exceedance_probability": {"1d": 0.2, "3d": 0.40, "7d": 0.6}}, "2026-04-20")
    assert edge["tier"] == "high"

    off = ff._build_haor_advisory({**base, "premonsoon_exceedance_probability": None}, "2026-08-20")
    assert off["active_season"] is False
    assert off["tier"] == "off_season"
    assert off["prob_72h"] is None
