"""Prospective forecast log: recording, flood/erosion scoring and the scorecard."""
from __future__ import annotations

from datetime import date

import pytest

from canalwatchai import forecast_log as fl
from canalwatchai.database import engine, forecast_log, init_db


@pytest.fixture(autouse=True)
def clean_table():
    init_db()
    with engine.begin() as c:
        c.execute(forecast_log.delete())
    yield


def _flood_fc(days=("2026-07-01", "2026-07-02", "2026-07-03"), p=(0.1, 0.6, 0.9)):
    return {"status": "available", "model_mode": "glofas_rp2_exceedance_v4",
            "historical_thresholds": {"rp2_m3s": 1000.0, "rp5_m3s": 2000.0},
            "snapped_channel_coordinate": {"snapped_lat": 24.9, "snapped_lon": 89.5},
            "daily_series": [{"date": d, "discharge_median_m3s": 900.0 + 100 * i, "rp2_exceedance_probability": p[i],
                              "statistical_exceedance_probability": None, "risk_tier": "warning" if p[i] >= 0.5 else "normal"}
                             for i, d in enumerate(days)]}


def test_record_flood_sets_leads_from_issue_date_and_drops_past_days():
    assert fl.record("flood", "r1", _flood_fc(), issued_on="2026-07-02")
    (row,) = fl.rows("flood")
    leads = row["payload_json"]["leads"]
    assert [l["date"] for l in leads] == ["2026-07-02", "2026-07-03"]
    assert [l["lead_day"] for l in leads] == [0, 1]
    assert row["status"] == "pending"


def test_record_replaces_same_day_and_skips_unavailable():
    fl.record("flood", "r1", _flood_fc(), issued_on="2026-07-01")
    fl.record("flood", "r1", _flood_fc(p=(0.2, 0.2, 0.2)), issued_on="2026-07-01")
    assert len(fl.rows("flood")) == 1
    assert fl.rows("flood")[0]["payload_json"]["leads"][0]["p_rp2"] == 0.2
    assert not fl.record("flood", "r1", {"status": "unavailable"})
    assert not fl.record("nonsense_model", "r1", {"status": "available"})  # never raises


def test_record_erosion_keyed_by_transect():
    fc = {"status": "available", "coordinates_wgs84": [[89.6, 24.9], [89.7, 24.9]], "last_observed_period": "2026-11",
          "last_observed_position_m": 100.0,
          "horizons": [{"horizon": "1_year", "horizon_years": 1.0, "predicted_position_m": 130.0, "band_50_m": [120, 140],
                        "band_90_m": [90, 170], "prob_retreat_gt_50m_pct": 20.0}]}
    k1 = fl.transect_key(fc["coordinates_wgs84"])
    fl.record("erosion", "sariakandi", fc, subject=k1, issued_on="2026-12-01")
    fl.record("erosion", "sariakandi", fc, subject=fl.transect_key([[89.0, 24.0], [89.1, 24.0]]), issued_on="2026-12-01")
    assert len(fl.rows("erosion")) == 2


def test_score_flood_and_scorecard(monkeypatch):
    import score_forecast_log as sfl

    fl.record("flood", "r1", _flood_fc(), issued_on="2026-07-01")
    monkeypatch.setattr(sfl, "_observed_discharge",
                        lambda lat, lon, s, e: {"2026-07-01": 800.0, "2026-07-02": 1200.0, "2026-07-03": 2500.0})
    (row,) = fl.rows("flood")
    # too early: nothing settled yet
    assert sfl.score_flood(row, date(2026, 7, 2)) is None
    # partly settled
    status, out = sfl.score_flood(row, date(2026, 7, 5))
    assert status == "partial" and [l["date"] for l in out["leads"]] == ["2026-07-01", "2026-07-02"]
    status, out = sfl.score_flood(row, date(2026, 7, 10))
    assert status == "scored"
    by_day = {l["date"]: l for l in out["leads"]}
    assert by_day["2026-07-01"]["event_rp2"] is False and by_day["2026-07-01"]["brier"] == pytest.approx(0.01)
    assert by_day["2026-07-02"]["event_rp2"] is True and by_day["2026-07-02"]["brier"] == pytest.approx(0.16)
    assert by_day["2026-07-03"]["observed_tier"] == "severe"
    fl.set_outcome(row["id"], status, out)
    card = sfl.scorecard(fl.rows())
    assert card["rows"]["flood"]["scored"] == 1
    lead1 = card["flood_by_lead"][1]
    assert lead1["events"] == 1 and lead1["warning_hits"] == 1 and lead1["warning_false_alarms"] == 0


def test_score_erosion(monkeypatch):
    import score_forecast_log as sfl
    from canalwatchai import bank_forecast

    fc = {"status": "available", "coordinates_wgs84": [[89.6, 24.9], [89.7, 24.9]], "last_observed_period": "2025-12",
          "last_observed_position_m": 100.0,
          "horizons": [{"horizon": "90_days", "horizon_years": 0.25, "predicted_position_m": 105.0, "band_50_m": [100, 110],
                        "band_90_m": [95, 115], "prob_retreat_gt_50m_pct": 1.0},
                       {"horizon": "1_year", "horizon_years": 1.0, "predicted_position_m": 130.0, "band_50_m": [120, 140],
                        "band_90_m": [90, 170], "prob_retreat_gt_50m_pct": 20.0}]}
    fl.record("erosion", "sariakandi", fc, subject="t1", issued_on="2025-12-20")
    monkeypatch.setattr(sfl, "_region", lambda rid: {"id": rid})
    # an edge measured 2026-12-10 at 160 m: inside the 1-year band, nothing near the 90-day target
    monkeypatch.setattr(bank_forecast, "_sample_multiyr_sentinel2_masks",
                        lambda rid, reg, coords: [{"year_float": 2026 + 343 / 365.25, "shoreline_position_m": 160.0}])
    monkeypatch.setattr(bank_forecast, "_sample_recent_analyses_along_transect", lambda rid, reg, coords: [])
    (row,) = fl.rows("erosion")
    status, out = sfl.score_erosion(row, date(2027, 1, 30))
    assert status == "scored"
    one = [h for h in out["horizons"] if h["horizon"] == "1_year"][0]
    assert one["abs_err_m"] == 30.0 and one["no_change_abs_err_m"] == 60.0 and one["inside_90_band"] is True
    ninety = [h for h in out["horizons"] if h["horizon"] == "90_days"][0]
    assert ninety["observed"] is None


def test_warning_scored_using_issued_threshold(monkeypatch):
    import score_forecast_log as sfl

    fc = dict(_flood_fc(), warning_threshold_m3s=760, warning_trigger="danger_level_equivalent")
    fl.record("flood", "r1", fc, issued_on="2026-07-01")
    monkeypatch.setattr(sfl, "_observed_discharge", lambda *a: {"2026-07-01": 800})
    _, out = sfl.score_flood(fl.rows("flood")[0], date(2026, 7, 10))
    assert out["leads"][0]["observed_tier"] == "warning"
    assert not out["leads"][0]["event_rp2"]
