"""Places added with "Scan Anywhere" must work like the built-in ones."""
from __future__ import annotations

import pytest

from canalwatchai import anywhere_scan, database, sar_fusion

LOC = {"primary_waterway": "Scan River", "upazila": "Pirganj", "inferred_module": "charlife", "suggested_label": "Scan River · Pirganj"}


@pytest.fixture
def no_lookup(monkeypatch):
    monkeypatch.setattr(anywhere_scan, "resolve_bangladesh_location",
                        lambda lat, lon, r: {**LOC, "bbox": anywhere_scan.make_bbox_from_radius(lat, lon, r)})


@pytest.fixture
def scanned(client, no_lookup):
    return anywhere_scan.register_dynamic_region(25.2, 89.7)[0]


def test_officials_can_save_zones_and_boundaries_there(client, scanned, login_as):
    x, y = scanned["center"][1], scanned["center"][0]

    def square(x):
        ring = [[x - .002, y - .002], [x + .002, y - .002], [x + .002, y + .002], [x - .002, y + .002], [x - .002, y - .002]]
        return {"type": "FeatureCollection", "properties": {"source_name": "test", "source_license": "own"},
                "features": [{"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"zone_code": "Z1", "label": "Zone"}}]}
    url = f"/api/v1/regions/{scanned['id']}"
    for path, role in (("microzones", "upazila_reviewer"), ("legal-baselines", "agency_admin")):
        who = login_as(role)
        assert client.post(f"{url}/{path}", json=square(x + 1), headers=who).status_code == 422  # far outside
        assert client.post(f"{url}/{path}", json=square(x), headers=who).status_code == 201


def test_map_feed_lists_it_and_the_bank_tool_is_off(client, scanned):
    feed = client.get("/api/v1/feeds/ogc/collections/monitoring-regions/items").json()["features"]
    assert {f["id"] for f in feed} == set(database.watched_places()) and scanned["id"] in {f["id"] for f in feed}
    places = {p["id"]: p for p in client.get("/api/v1/regions").json()}
    assert places[scanned["id"]]["has_bank_history"] is False and places["sariakandi"]["has_bank_history"] is True
    r = client.post(f"/api/v1/reference/bank-shift/{scanned['id']}/forecast", json={"coordinates": [[89.69, 25.2], [89.71, 25.2]]})
    assert r.status_code == 422 and "no stored riverbank history" in r.json()["detail"]


def test_scan_without_pictures_leaves_no_empty_place(client, no_lookup, monkeypatch):
    def none_found(*args, **kwargs):
        raise ValueError("No pictures found.")
    monkeypatch.setattr(sar_fusion, "find_auto_fusion_scenes", none_found)
    before = set(database.watched_places())
    assert client.post("/api/v1/anywhere/scan", json={"lat": 24.9, "lon": 91.87}).status_code == 422
    assert set(database.watched_places()) == before


def _done(job_id, *rest):
    database.update_job(job_id, state="complete", progress=100, message="done")


def test_scan_with_pictures_saves_the_place(client, no_lookup, monkeypatch, login_as):
    from canalwatchai.controllers import intelligence_controller as ic
    monkeypatch.setattr(sar_fusion, "find_auto_fusion_scenes", lambda region, **k: {"request_data": {}, "resolved_mode": "optical", "scenes_summary": {}})
    monkeypatch.setattr(ic, "_run_intelligent_scan_job", _done)
    r = client.post("/api/v1/anywhere/scan", json={"lat": 24.7, "lon": 91.5}, headers=login_as("upazila_reviewer"))
    assert r.status_code == 202 and r.json()["region"]["id"] in database.watched_places()


def _public(client):
    return {p["id"] for p in client.get("/api/v1/regions").json()}


def test_visitor_scan_is_private_until_approved_and_can_be_removed(client, no_lookup, monkeypatch, login_as):
    from canalwatchai.controllers import intelligence_controller as ic
    monkeypatch.setattr(sar_fusion, "find_auto_fusion_scenes", lambda region, **k: {"request_data": {}, "resolved_mode": "optical", "scenes_summary": {}})
    monkeypatch.setattr(ic, "_run_intelligent_scan_job", _done)
    spot = {"lat": 24.5, "lon": 91.2, "name": "ANY TEXT"}
    region = client.post("/api/v1/anywhere/scan", json=spot).json()["region"]
    pid, url = region["id"], f"/api/v1/ops/scanned-places/{region['id']}"
    assert region["label"] == LOC["suggested_label"]  # a stranger's own text is not used
    assert pid not in _public(client) and pid not in database.watched_places()
    assert client.get(f"/api/v1/regions/{pid}").json()["aoi_source"] == database.SCAN_WAITING  # the sender still opens it

    assert client.get("/api/v1/ops/scanned-places").status_code == 401
    assert client.patch(url, json={"listed": True}, headers=login_as("field_inspector")).status_code == 403
    boss = login_as("upazila_reviewer")
    assert client.get("/api/v1/ops/scanned-places", headers=boss).json()[0]["state"] == "waiting"
    assert client.patch(url, json={"listed": True}, headers=boss).status_code == 200 and pid in _public(client)
    client.post("/api/v1/anywhere/scan", json=spot)
    assert pid in _public(client)  # a visitor scanning it again does not take it off the list
    assert client.patch(url, json={"listed": False}, headers=boss).status_code == 200 and pid not in _public(client)
    client.post("/api/v1/anywhere/scan", json=spot)
    assert pid not in _public(client)
    client.post("/api/v1/anywhere/scan", json={"lat": 24.5, "lon": 91.2}, headers=boss)
    assert pid in _public(client)
    assert client.patch("/api/v1/ops/scanned-places/sariakandi", json={"listed": False}, headers=boss).status_code == 404


def test_only_spots_in_bangladesh(monkeypatch, tmp_path):
    import json
    bounds = tmp_path / "unions.json"
    ring = [[89.0, 22.0], [91.0, 22.0], [91.0, 25.0], [89.0, 25.0], [89.0, 22.0]]
    bounds.write_text(json.dumps({"features": [{"geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {"NAME_2": "Bogra"}}]}))
    monkeypatch.setattr(anywhere_scan, "UNION_BOUNDS", bounds)
    assert anywhere_scan.district_at(24, 90) == "Bogura" and anywhere_scan.district_at(24, 88.5) is None
    for lat, lon in ((24, 90), (24, 88.99), (21.9, 90)):  # inside, on the border, a new island
        anywhere_scan.validate_bangladesh_coord(lat, lon)
    for lat, lon in ((22.57, 88.36), (24, 88.95), (20.9, 90.5)):  # Kolkata, over the border, open sea
        with pytest.raises(ValueError, match="outside Bangladesh"):
            anywhere_scan.validate_bangladesh_coord(lat, lon)


def test_river_named_only_in_bangla_gets_its_english_name():
    from canalwatchai.bangla_names import to_bangla, to_english
    assert to_english("শীতলক্ষ্যা নদী") == "Shitalakshya River" and to_bangla("Shitalakshya River") == "শীতলক্ষ্যা নদী"
    assert to_english("Ghaghot River") == "Ghaghot River" and to_english("অজানা নদী") is None


def test_spaces_are_not_a_report(client):
    for bad in ({"category": "  ", "note": "real"}, {"category": "filling", "note": "    "}):
        assert client.post("/api/v1/observations?region_id=chaktai", json=bad).status_code == 422
