"""Prospective forecast log: recording, erosion scoring and the scorecard (flood forecasts were removed)."""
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


def _canal_fc(score=40):
    return {"status": "available", "overall_risk_score": score, "overall_risk_tier": "watch", "ml_fill_prob_pct": 30,
            "ml_choke_prob_pct": 10, "latest_scan_date": "2026-11-01", "current_water_area_ha": 5.0,
            "estimated_annual_narrowing_ha_yr": 0.2, "projections": [{"horizon": "1_year", "projected_loss_ha": 0.3}]}


def test_record_replaces_same_day_and_skips_unavailable_and_retired_models():
    fl.record("canal_fill", "r1", _canal_fc(), issued_on="2026-07-01")
    fl.record("canal_fill", "r1", _canal_fc(score=55), issued_on="2026-07-01")
    assert len(fl.rows("canal_fill")) == 1
    assert fl.rows("canal_fill")[0]["payload_json"]["overall_risk_score"] == 55
    assert not fl.record("canal_fill", "r1", {"status": "unavailable"})
    assert not fl.record("flood", "r1", {"status": "available"})           # flood logging was removed
    assert not fl.record("nonsense_model", "r1", {"status": "available"})  # never raises


def test_old_flood_rows_are_left_unscored(monkeypatch):
    import score_forecast_log as sfl
    from canalwatchai.database import forecast_log as table

    with engine.begin() as c:
        c.execute(table.insert().values(id="old-flood", model="flood", region_id="r1", subject="", issued_on="2026-07-01",
                                        model_mode="", issued_at="2026-07-01T00:00:00+00:00", payload_json={"leads": []},
                                        outcome_json=None, status="pending", scored_at=None))
    monkeypatch.setattr(sfl, "issue_all", lambda: 0)
    monkeypatch.setattr(sfl, "OUT", sfl.settings.DATA_DIR / "research" / "forecast_log_test")
    monkeypatch.setattr(sfl, "REPORT_MD", sfl.settings.DATA_DIR / "forecast-log-scorecard-test.md")
    monkeypatch.setattr("sys.argv", ["score_forecast_log.py"])
    sfl.main()
    assert fl.rows("flood")[0]["status"] == "pending"
    card = sfl.scorecard(fl.rows())
    assert "flood" not in card["rows"] and "flood_by_lead" not in card


def test_record_erosion_keyed_by_transect():
    fc = {"status": "available", "coordinates_wgs84": [[89.6, 24.9], [89.7, 24.9]], "last_observed_period": "2026-11",
          "last_observed_position_m": 100.0,
          "horizons": [{"horizon": "1_year", "horizon_years": 1.0, "predicted_position_m": 130.0, "band_50_m": [120, 140],
                        "band_90_m": [90, 170], "prob_retreat_gt_50m_pct": 20.0}]}
    k1 = fl.transect_key(fc["coordinates_wgs84"])
    fl.record("erosion", "sariakandi", fc, subject=k1, issued_on="2026-12-01")
    fl.record("erosion", "sariakandi", fc, subject=fl.transect_key([[89.0, 24.0], [89.1, 24.0]]), issued_on="2026-12-01")
    assert len(fl.rows("erosion")) == 2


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
                        lambda rid, reg, coords, **kw: [{"year_float": 2026 + 343 / 365.25, "shoreline_position_m": 160.0}])
    monkeypatch.setattr(bank_forecast, "_sample_recent_analyses_along_transect", lambda rid, reg, coords: [])
    (row,) = fl.rows("erosion")
    status, out = sfl.score_erosion(row, date(2027, 1, 30))
    assert status == "scored"
    one = [h for h in out["horizons"] if h["horizon"] == "1_year"][0]
    assert one["abs_err_m"] == 30.0 and one["no_change_abs_err_m"] == 60.0 and one["inside_90_band"] is True
    ninety = [h for h in out["horizons"] if h["horizon"] == "90_days"][0]
    assert ninety["observed"] is None
    # once measured, an outcome stays even when the check it came from is gone
    monkeypatch.setattr(bank_forecast, "_sample_multiyr_sentinel2_masks", lambda rid, reg, coords, **kw: [])
    _, again = sfl.score_erosion({**row, "outcome_json": out}, date(2027, 2, 28))
    assert one in again["horizons"]
    # never measured: not "scored"; and days before the forecast was made are not forecasts
    assert sfl.score_erosion(row, date(2027, 2, 28))[0] == "unscorable"
    assert sfl.score_erosion({**row, "issued_on": "2027-01-01"}, date(2027, 1, 30))[0] == "unscorable"


def test_sand_belt_rivers_are_not_scored_on_the_water_edge(monkeypatch):
    import score_forecast_log as sfl
    from canalwatchai import bank_forecast as bf
    monkeypatch.setattr(bf, "_long_mask_dir", lambda region: None)
    monkeypatch.setattr(bf, "_sample_multiyr_sentinel2_masks", lambda *a, **k: [{"year_float": 2026.9, "shoreline_position_m": 1.0}])
    monkeypatch.setattr(bf, "_sample_recent_analyses_along_transect", lambda *a: [])
    assert sfl._bank_positions({"id": "t", "bank_edge": "active_belt"}, []) == []
    assert len(sfl._bank_positions({"id": "s"}, [])) == 1
