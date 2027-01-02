"""Faults found in the January 2027 review of the whole project."""
from __future__ import annotations

import threading

import pytest
from sqlalchemy import select

from canalwatchai import anywhere_scan, chirps_rainfall, database, gov_feeds, main, security, views, wms


@pytest.mark.parametrize("path", ["..%2f..%2f..%2fREADME.md", "..%2f..%2f..%2f.env.example", "..%5c..%5c..%5cREADME.md", "%2e%2e/%2e%2e/%2e%2e/README.md"])
def test_assets_address_gives_no_other_file(client, path):
    assert client.get(f"/assets/{path}").status_code == 404


def test_page_files_stay_inside_the_project():
    with pytest.raises(Exception) as e:
        views.render_file_view("../" + views.ROOT.name + "x/file")
    assert e.value.status_code == 404


LOC = {"primary_waterway": "Own River", "upazila": "Pirganj", "inferred_module": "charlife", "suggested_label": "Own River · Pirganj"}


@pytest.fixture
def no_lookup(client, monkeypatch):
    monkeypatch.setattr(anywhere_scan, "resolve_bangladesh_location",
                        lambda lat, lon, r: {**LOC, "bbox": anywhere_scan.make_bbox_from_radius(lat, lon, r)})


def row(region_id):
    with database.engine.connect() as c:
        return tuple(c.execute(select(database.regions).where(database.regions.c.id == region_id)).first())


def test_visitor_scan_cannot_change_a_saved_place(no_lookup):
    place = anywhere_scan.register_dynamic_region(25.31, 89.41)[0]
    before = row(place["id"])
    wide = anywhere_scan.register_dynamic_region(25.31, 89.41, radius_km=6, module_override="canalwatch", listed=False)[0]
    assert wide["id"] != place["id"] and wide["module"] == "canalwatch" and row(place["id"]) == before
    assert anywhere_scan.register_dynamic_region(25.31, 89.41, radius_km=6, module_override="canalwatch", listed=False)[0]["id"] == wide["id"]
    assert anywhere_scan.register_dynamic_region(25.31, 89.41, listed=False)[0]["id"] == place["id"]
    assert wide["id"] not in database.watched_places() and row(place["id"]) == before


def test_pictures_are_chosen_for_the_new_box(no_lookup):
    anywhere_scan.register_dynamic_region(25.33, 89.43)
    bigger = anywhere_scan.register_dynamic_region(25.33, 89.43, radius_km=6, save=False)[0]
    assert bigger["bbox"] == anywhere_scan.make_bbox_from_radius(25.33, 89.43, 6)


def test_waiting_scans_are_not_in_the_open_list_of_checks(client, no_lookup):
    place = anywhere_scan.register_dynamic_region(25.35, 89.45, listed=False)[0]
    with database.engine.begin() as c:
        c.execute(database.analyses.insert().values(id="waiting-check", region_id=place["id"], module="charlife", mode="x", result_json={},
            geojson={}, before_collection="a", before_item="a", after_collection="a", after_item="b", created_at=database.now_iso()))
    ids = lambda **q: [a["id"] for a in client.get("/api/v1/analyses", params={"limit": 200, **q}).json()]  # noqa: E731
    assert "waiting-check" not in ids() and "waiting-check" in ids(region_id=place["id"])


def test_rain_import_reports_progress(client, monkeypatch):
    from datetime import date

    def cache(start, end, report):
        report(1, 1, "2026-06-01")
        return {}
    monkeypatch.setattr(chirps_rainfall, "cache_interval", cache)
    monkeypatch.setattr(chirps_rainfall, "summarize_region", lambda *a: {"available_days": 1, "requested_days": 1, "coverage_percent": 100, "latest_date_utc": "2026-12-01", "center_mean_mm_day": 1.0})
    job = main.create_job("chirps_cache", "sariakandi", {})
    main._run_chirps_cache_job(job, "sariakandi", date(2026, 6, 1), date(2026, 6, 1))
    done = client.get(f"/api/v1/jobs/{job}").json()
    assert done["state"] == "complete", done["error"]


def test_report_with_a_huge_shape_or_odd_date_is_refused(client):
    url = "/api/v1/observations?region_id=chaktai"
    ring = [[91.84 + i / 1e6, 22.33 + (i % 2) / 1e6] for i in range(5000)]
    body = {"category": "other", "note": "test"}
    assert client.post(url, json={**body, "geometry": {"type": "Polygon", "coordinates": [ring]}}).status_code == 422
    assert client.post(url, json={**body, "observed_at": "0001-01-01T00:00:00+06:00"}).status_code == 422


def test_feed_pages_link_to_the_next(client, monkeypatch):
    spots = [{"type": "Feature", "properties": {}, "geometry": {"type": "Point", "coordinates": [90, 24]}} for _ in range(5)]
    monkeypatch.setattr(gov_feeds, "load_ogc_collection_features", lambda _: spots)
    url, seen = "/api/v1/feeds/ogc/collections/bank-risk/items?limit=2&bbox=89,23,91,25", 0
    while url:
        page = client.get(url).json()
        seen += page["numberReturned"]
        url = next((link["href"] for link in page["links"] if link["rel"] == "next"), None)
        assert url is None or "bbox=89" in url
    assert seen == 5


def test_map_service_draws_each_layer_once():
    assert wms._layers({"layers": "bank-risk,bank-risk,pond-loss,bank-risk"}, "layers") == ["bank-risk", "pond-loss"]


def test_scans_that_start_together_respect_the_limit(client, monkeypatch):
    monkeypatch.setattr(security.limits, "take", lambda *a: None)

    class Ask:
        def __init__(self):
            self.state = type("S", (), {"scan_slots": []})()
    got = []

    def start():
        try:
            security.scan_limit(Ask(), {"role": "public_viewer"})
            got.append(1)
        except Exception as e:
            got.append(e.status_code)
    try:
        ts = [threading.Thread(target=start) for _ in range(10)]
        [t.start() for t in ts], [t.join() for t in ts]
        assert got.count(429) >= 10 - security.MAX_JOBS and got.count(1) <= security.MAX_JOBS
    finally:
        security._starting.clear()
