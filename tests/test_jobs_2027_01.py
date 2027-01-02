"""Weekly and yearly jobs, and wrong numbers, found in the January 2027 review."""
from __future__ import annotations

import json
import os
import zipfile
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import numpy as np
import pytest

import backfill_sentinel2_multiyr as bs2
import backup_db
import canal_timeseries_extract as tse
import yearly_refresh as yr
from canalwatchai import analysis, bank_forecast, catalog, imerg_rainfall, main, radar_bankline, settings, weather


@pytest.fixture
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    return tmp_path


def put(path, text="x", age=0):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    at = datetime.now().timestamp() - age
    os.utime(path, (at, at))


def test_erosion_step_finishes_what_was_left(data, monkeypatch):
    ref = data / "reference"
    put(ref / "erosion_probability" / "erosion_probability.geojson",
        json.dumps({"metadata": {"sites": {"kazipur": {"based_on": [2025, 2026]}}}}), age=100)
    monkeypatch.setattr(yr, "latest_mask_years", lambda: {"kazipur": 2026})
    ran = []
    monkeypatch.setattr(yr, "run", lambda cmd, t: ran.append(cmd[2]) or (True, ""))
    today = date(2027, 1, 20)
    assert yr.step_erosion(today, False, True)["unfinished"] == ["bank_risk_strips.geojson", "issued_2026.json"]
    assert yr.step_erosion(today, False, False)["status"] == "ok"
    assert "scripts/build_bank_risk_strips.py" in ran and "scripts/build_erosion_probability.py" not in ran
    put(ref / "bank_risk" / "bank_risk_strips.geojson")
    put(data / "research" / "bank_forecast_log" / "issued_2026.json")
    assert yr.step_erosion(today, False, True)["status"] == "up_to_date"
    monkeypatch.setattr(yr, "run", lambda cmd, t: ("protection" not in cmd[2], ""))  # one follow-up step fails
    assert yr.step_erosion(today, True, False)["status"] == "failed"
    assert yr.step_erosion(today, False, True)["status"] == "would_run"  # so the next week tries again
    monkeypatch.setattr(yr, "run", lambda cmd, t: (True, ""))
    assert yr.step_erosion(today, False, False)["status"] == "ok"
    assert yr.step_erosion(today, False, True)["status"] == "up_to_date"
    put(ref / "river_long_masks" / "teesta_dalia.json")  # newer than its probability picture
    assert yr.step_erosion(today, False, True)["newer_masks"] == ["teesta_dalia"]


def test_teesta_belt_is_tried_again(data, monkeypatch):
    sites = dict.fromkeys((*yr.JAMUNA_PILOTS, *yr.RIVER_SITES), 2026)
    monkeypatch.setattr(yr, "latest_mask_years", lambda: sites)
    belt = data / "reference" / "river_long_masks" / "teesta_dalia.json"
    put(belt, json.dumps({"observations": [{"year": 2025}]}))
    assert yr.step_masks(date(2027, 1, 20), False, True)["sites"] == ["teesta_dalia (active belt)"]
    put(belt, json.dumps({"observations": [{"year": 2026}]}))
    assert yr.step_masks(date(2027, 1, 20), False, True)["status"] == "up_to_date"


def test_photos_and_labels_are_backed_up(data, tmp_path):
    folder = tmp_path / "out"
    folder.mkdir()
    assert backup_db.backup_files(folder) is None
    put(data / "uploads" / "observations" / "a.jpg")
    put(data / "research" / "canal_labels" / "strict.csv")
    put(data / "research" / "canal_labels" / "big.tif")
    put(data / "research" / "canal_labels" / "claude_labels.txt")
    put(data / "research" / "canal_strict" / "detect_sheet_labelled.csv")
    with zipfile.ZipFile(backup_db.backup_files(folder)) as z:
        assert sorted(z.namelist()) == ["research/canal_labels/claude_labels.txt", "research/canal_labels/strict.csv",
                                        "research/canal_strict/detect_sheet_labelled.csv", "uploads/observations/a.jpg"]


def test_failed_picture_search_is_not_taken_for_cloud(data, monkeypatch):
    def search(**k):
        raise OSError("offline")
    monkeypatch.setattr(catalog, "catalog", lambda: SimpleNamespace(search=search))
    monkeypatch.setattr(bs2, "OUT_DIR", data)
    monkeypatch.setattr(bs2, "YEARS", [2024])
    with pytest.raises(RuntimeError, match="could not read"):
        bs2.backfill_pilot("kazipur", settings.REGIONS["kazipur"])


def test_half_read_pictures_are_not_saved(monkeypatch):
    jobs = [(SimpleNamespace(assets={"B03": SimpleNamespace(href=str(i))}), "B03") for i in range(20)]
    pool = SimpleNamespace(map=map)
    monkeypatch.setattr(tse, "read_points", lambda href, lons, lats: None if href == "0" else [1.0])
    assert np.isnan(tse.read_all(pool, jobs, [90], [24])[0][0])
    monkeypatch.setattr(tse, "read_points", lambda href, lons, lats: None if int(href) < 3 else [1.0])
    with pytest.raises(RuntimeError):
        tse.read_all(pool, jobs, [90], [24])


def test_poor_radar_composite_is_not_kept(data, monkeypatch):
    items = [SimpleNamespace(n=i, datetime=datetime(2026, 11, 1, tzinfo=timezone.utc)) for i in range(5)]
    monkeypatch.setattr(catalog, "catalog", lambda: SimpleNamespace(search=lambda **k: SimpleNamespace(items=lambda: items)))

    def read(it, grid):
        if it.n > 1:
            raise OSError("offline")
        return np.ones((4, 4)), None, np.ones((4, 4), bool)
    monkeypatch.setattr(analysis, "_read_sar", read)
    region = {"id": "kazipur", **settings.REGIONS["kazipur"]}
    assert radar_bankline.build_composite(region, 2026)["status"] == "too_few_scenes"
    assert radar_bankline.load_composite("kazipur", 2026) is None


def test_old_satellite_rain_is_not_the_last_week(monkeypatch):
    region = {"id": "nowhere", "center": [24.0, 90.0], "bbox": [89.9, 23.9, 90.1, 24.1]}

    def rain(days):
        end = (datetime.now(timezone.utc).date() - timedelta(days=days)).isoformat()
        monkeypatch.setattr(imerg_rainfall, "summarize_region",
                            lambda *a: {"recent_seven_day": {"center_cell_total_mm": 90.0, "end_date_utc": end}})
        return json.dumps(bank_forecast._monsoon_covariate(region), default=str)
    assert "GPM IMERG" in rain(3)
    assert "GPM IMERG" not in rain(40)


def test_unchanged_backup_forecast_still_moves_on(monkeypatch):
    start = datetime(2027, 1, 1, tzinfo=timezone.utc)
    hours = [{"time": (start + timedelta(hours=h)).isoformat(),
              "data": {"instant": {"details": {"air_temperature": h}},
                       "next_1_hours": {"details": {"precipitation_amount": 1.0 if h >= 24 else 0.0}}}} for h in range(60)]
    monkeypatch.setattr(settings, "MET_WEATHER_USER_AGENT", "test")
    replies = [SimpleNamespace(status_code=200, headers={"Last-Modified": "A"}, raise_for_status=lambda: None,
                               json=lambda: {"properties": {"timeseries": hours}}),
               SimpleNamespace(status_code=304, headers={})]
    monkeypatch.setattr(weather.httpx, "get", lambda *a, **k: replies.pop(0))
    first = weather._met_norway_forecast({"center": [24, 90]}, start, None)
    later = weather._met_norway_forecast({"center": [24, 90]}, start + timedelta(hours=12), first)
    assert (first["next_24h_precipitation_mm"], later["next_24h_precipitation_mm"]) == (0.0, 12.0)
    assert later["current"]["temperature_2m"] >= 11 and later["_last_modified"] == "A"


def test_report_spots_lie_inside_the_change():
    ring = [[90, 24], [90.03, 24], [90.03, 24.03], [90, 24.03], [90, 24.02], [90.02, 24.02], [90.02, 24.01], [90, 24.01], [90, 24]]
    gj = {"features": [{"geometry": {"type": "Polygon", "coordinates": [ring]},
                        "properties": {"class": "possible_new_water_extent", "feature_role": "candidate_parent", "area_m2": 900}}]}
    from shapely.geometry import Point, Polygon
    river = main._screened_candidate_locations(gj, module="charlife")["classes"][-1]
    lat, lon = river["features"][0]["point"]
    assert river["label"] == "Land-to-water change" and Polygon(ring).contains(Point(lon, lat))
    assert main._screened_candidate_locations(gj, module="canalwatch")["status"] == "no_candidates"
