"""Counts, rain, pictures and messages say what was really measured."""
import json
import sqlite3
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from canalwatchai import anywhere_scan, bangla_names, canal_fill_forecast, exposure, main, sms, weather


def _square(x, y, size=0.0002):
    return {"type": "Polygon", "coordinates": [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]}


def _change(cls, x, y):
    return {"type": "Feature", "properties": {"class": cls}, "geometry": _square(x, y)}


@pytest.fixture
def buildings(tmp_path, monkeypatch):
    """One building every 0.01 degree, far enough apart that each belongs to one changed shape."""
    db = tmp_path / "osm.sqlite"
    con = sqlite3.connect(db)
    con.execute("CREATE VIRTUAL TABLE exposure_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat)")
    con.execute("CREATE TABLE exposure(id, category, subtype, name, name_bn, lon, lat, area_m2, length_m, est_residents)")
    for i in range(80):
        x = 90.0 + 0.01 * i
        con.execute("INSERT INTO exposure_rtree VALUES(?,?,?,?,?)", (i, x, x, 23.0, 23.0))
        con.execute("INSERT INTO exposure VALUES(?,'building','','','',?,23.0,50,0,4.3)", (i, x))
    con.commit()
    con.close()
    monkeypatch.setattr(exposure, "EXPOSURE_SQLITE", db)
    monkeypatch.setattr(exposure, "POPULATION_TIF", tmp_path / "none.tif")


def test_buildings_near_every_change_are_counted(buildings):
    shapes = [_change("possible_water_to_land_change", 90.0 + 0.01 * i, 23.0) for i in range(70)]
    shapes += [_change("possible_new_water_extent", 90.0 + 0.01 * i, 23.0) for i in range(70, 75)]
    shapes.append(_change("something_else", 90.79, 23.0))
    near = exposure.compute_analysis_exposure({"type": "FeatureCollection", "features": shapes}, [90, 22.9, 90.8, 23.1])
    assert near["hotspot_corridor"]["buildings"] == 75


def test_people_come_from_the_population_map_where_no_buildings_are_drawn(buildings, tmp_path, monkeypatch):
    import numpy as np
    import rasterio
    from rasterio.transform import from_origin
    tif = tmp_path / "people.tif"
    with rasterio.open(tif, "w", driver="GTiff", height=100, width=200, count=1, dtype="float32", crs="EPSG:4326",
                       transform=from_origin(90.5, 23.55, 0.001, 0.001), nodata=-99999) as out:
        d = np.full((100, 200), -99999, "float32")
        d[:, :100] = 8  # people only west of 90.6
        out.write(d, 1)
    monkeypatch.setattr(exposure, "POPULATION_TIF", tif)
    box = exposure.query_exposure_bbox(90.55, 23.5, 90.5605, 23.51)  # 10.5 x 10 squares
    assert (box["buildings"], box["estimated_residents"], box["residents_source"]) == (0, 840, "worldpop_2026")
    # a 0.01 degree square whose east half has nobody, then the same square grown by 150 m
    square = {"type": "Polygon", "coordinates": [[[90.595, 23.5], [90.605, 23.5], [90.605, 23.51], [90.595, 23.51], [90.595, 23.5]]]}
    assert exposure.query_exposure_geometry(square, buffer_m=0)["estimated_residents"] == 400
    assert 620 <= exposure.query_exposure_geometry(square)["estimated_residents"] <= 700
    whole = exposure.query_exposure_bbox(90.5, 23.46, 90.6, 23.54, whole_area=True)
    assert whole["estimated_residents"] == 64000 and whole["risk_tier"] == "critical"  # not "low" because nothing is drawn


def test_change_names_are_the_ones_the_analysis_writes():
    import inspect

    from canalwatchai import analysis
    source = inspect.getsource(analysis)
    assert all(f'"{name}"' in source for name in exposure.CHANGE_CLASSES)


def test_without_building_data_there_is_no_count_and_no_priority(tmp_path, monkeypatch):
    monkeypatch.setattr(exposure, "EXPOSURE_SQLITE", tmp_path / "none.sqlite")
    found = exposure.query_exposure_bbox(90, 23, 90.1, 23.1)
    assert found["available"] is False and found["buildings"] is None and found["risk_tier"] is None


def test_missing_area_is_not_zero():
    assert canal_fill_forecast._metric_ha({}, "x") is None
    assert canal_fill_forecast._metric_ha({"x": {"area_hectares": 0}}, "x") == 0.0


def test_rain_counts_from_now_not_midnight(monkeypatch):
    start = datetime.now(timezone(timedelta(hours=6))).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
    hours = [(start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(72)]
    now = datetime.now(timezone(timedelta(hours=6))).strftime("%Y-%m-%dT%H:%M")
    rain = [100.0 if h <= now else 1.0 for h in hours]
    reply = {"hourly": {"time": hours, "precipitation": rain, "precipitation_probability": rain}}
    monkeypatch.setattr(weather.httpx, "get", lambda url, **k: httpx.Response(200, json=reply, request=httpx.Request("GET", url)))
    monkeypatch.setattr(weather, "_save_persistent_cache", lambda *a: None)
    got = weather.forecast_for_region({"id": "rain_test", "center": [23.0, 90.0]})
    assert got["next_24h_precipitation_mm"] == 24.0
    assert got["next_24h_max_precipitation_probability_percent"] == 1.0


@pytest.mark.parametrize("collection, band", [("sentinel-2-l2a", "assets=visual"), ("landsat-c2-l2", "assets=red&assets=green&assets=blue")])
def test_scene_pictures_are_drawn_once_and_retried(client, monkeypatch, collection, band):
    asked = []

    def get(url, **k):
        asked.append(url)
        if len(asked) == 1:
            raise httpx.ReadTimeout("slow")
        return httpx.Response(200, content=b"pic", headers={"content-type": "image/jpg"}, request=httpx.Request("GET", url))

    main._scene_picture.cache_clear()
    monkeypatch.setattr(main.httpx, "get", get)
    for _ in range(2):
        reply = client.get(f"/api/v1/scenes/{collection}/S1/preview")
        assert reply.content == b"pic" and reply.headers["content-type"] == "image/jpeg"
    assert len(asked) == 2 and band in asked[1] and "item=S1" in asked[1]


def test_unknown_scene_is_not_found(client, monkeypatch):
    monkeypatch.setattr(main.httpx, "get", lambda url, **k: httpx.Response(404, request=httpx.Request("GET", url)))
    assert client.get("/api/v1/scenes/landsat-c2-l2/none/preview").status_code == 404


def test_sms_uses_the_site_name_and_the_place_in_its_language():
    label = "Bera · Jamuna"
    bn = sms.render_preview(label, bangla_names.to_bangla(label), language="bn")
    en = sms.render_preview(label, language="en", zone_code="C-04")
    assert bn["body"].startswith("HydroLens") and "যমুনা" in bn["body"] and "Jamuna" not in bn["body"]
    assert "Bera - Jamuna" in en["body"] and en["encoding"].startswith("GSM") and en["estimated_segments"] <= 2


def test_a_new_place_gets_its_district_in_the_modern_spelling(tmp_path, monkeypatch):
    bounds = {"features": [{"properties": {"NAME_2": "Bogra"}, "geometry": _square(89.5, 24.8, 0.2)}]}
    path = tmp_path / "bounds.json"
    path.write_text(json.dumps(bounds), encoding="utf-8")
    monkeypatch.setattr(anywhere_scan, "UNION_BOUNDS", path)
    assert anywhere_scan.district_at(24.9, 89.6) == "Bogura"
    assert anywhere_scan.district_at(22.0, 89.6) is None
    assert bangla_names.to_bangla(anywhere_scan.UNKNOWN_DISTRICT) == "বাংলাদেশ"


def _add(rows):
    con = sqlite3.connect(exposure.EXPOSURE_SQLITE)
    for i, (category, subtype, x, y) in enumerate(rows, start=1000):
        con.execute("INSERT INTO exposure_rtree VALUES(?,?,?,?,?)", (i, x, x, y, y))
        con.execute("INSERT INTO exposure VALUES(?,?,?,?,'',?,?,0,0,0)", (i, category, subtype, f"{subtype} {i}", x, y))
    con.commit()
    con.close()


def test_closest_school_is_measured_from_the_change_and_a_pharmacy_is_no_clinic(buildings):
    # two changes 20 km apart: each place is close to one of them and far from the middle
    _add([("school", "school", 90.0, 23.0009), ("health", "clinic", 90.2, 23.0004), ("health", "pharmacy", 90.2, 23.0003)])
    shapes = [_change("possible_new_water_extent", x, 23.0) for x in (90.0, 90.2)]
    near = exposure.compute_analysis_exposure({"type": "FeatureCollection", "features": shapes}, [89.9, 22.9, 90.3, 23.1])["hotspot_corridor"]
    assert [f["subtype"] for f in near["named_facilities"]] == ["clinic", "school"]
    assert near["named_facilities"][0]["distance_m"] < near["named_facilities"][1]["distance_m"] < 100
    assert (near["schools"], near["hospitals_clinics"], near["pharmacies"]) == (1, 1, 1)
    assert near["risk_tier"] == "moderate"  # one clinic somewhere in a large area is not "critical"


@pytest.mark.parametrize("buildings, places, tier", [(12000, 0, "critical"), (0, 50, "critical"), (1435, 0, "high"), (273, 0, "moderate"), (0, 1, "moderate"), (11, 0, "low")])
def test_area_priority_steps(buildings, places, tier):
    assert exposure._area_tier(buildings, places, 0) == tier


def test_radar_picture_has_its_bangladesh_date():
    from canalwatchai.dates import picture_day
    assert picture_day({"datetime": "2026-10-31T23:55:30.063526+00:00"}) == "2026-11-01"
    assert picture_day({"datetime": "2026-12-24T04:42:11Z"}) == "2026-12-24"
    assert picture_day(None, "?") == "?"
