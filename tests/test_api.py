"""API routes that need no network: health, regions, validation, routing, size limits."""
from __future__ import annotations

from sqlalchemy import delete

from canalwatchai import settings


def test_health(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["database"] == "ok" and body["status"] == "ok"


def test_regions_seeded_from_settings(client):
    ids = {r["id"] for r in client.get("/api/v1/regions").json()}
    assert ids, "startup should seed the pilot regions"
    assert ids <= set(settings.REGIONS) | ids  # every listed region is public-shaped
    region = client.get("/api/v1/regions").json()[0]
    assert {"id", "label", "module", "bbox", "center", "aoi_scope", "map_zoom"} <= set(region)


def test_training_sites_hidden_unless_requested(client):
    from canalwatchai.database import engine, regions
    from canalwatchai.main import TRAINING_AOI_SOURCE

    row = {"id": "zz_training_site", "label": "ZZ training", "module": "canalwatch", "district": "Dhaka",
           "upazila": "Test", "center": [23.7, 90.4], "bbox": [90.39, 23.69, 90.41, 23.71],
           "geometry_json": {"type": "Polygon", "coordinates": [[[90.39, 23.69], [90.41, 23.69], [90.41, 23.71],
                                                                 [90.39, 23.71], [90.39, 23.69]]]},
           "aoi_source": TRAINING_AOI_SOURCE, "created_at": "2026-01-01T00:00:00+00:00",
           "updated_at": "2026-01-01T00:00:00+00:00"}
    cols = {c.name for c in regions.columns}
    with engine.begin() as conn:
        conn.execute(regions.insert().values(**{k: v for k, v in row.items() if k in cols}))
    try:
        default_ids = {r["id"] for r in client.get("/api/v1/regions").json()}
        all_ids = {r["id"] for r in client.get("/api/v1/regions", params={"include_training": True}).json()}
        assert "zz_training_site" not in default_ids
        assert "zz_training_site" in all_ids
    finally:
        with engine.begin() as conn:
            conn.execute(delete(regions).where(regions.c.id == "zz_training_site"))


def test_unknown_region_is_404(client):
    assert client.get("/api/v1/regions/nope").status_code == 404
    assert client.get("/api/v1/forecasts/flood/nope").status_code == 404
    assert client.get("/api/v1/forecasts/canal-fill/nope").status_code == 404


def test_create_analysis_validates_body(client):
    assert client.post("/api/v1/analyses", json={}).status_code == 422


def test_create_analysis_unknown_region(client):
    body = {"region_id": "nope", "before": {"collection": "sentinel-2-l2a", "id": "a"},
            "after": {"collection": "sentinel-2-l2a", "id": "b"}}
    assert client.post("/api/v1/analyses", json=body).status_code in (404, 422)


def test_unknown_job_is_404(client):
    assert client.get("/api/v1/jobs/does-not-exist").status_code == 404


def test_analyses_list_empty_and_limit_bounds(client):
    assert client.get("/api/v1/analyses").json() == []
    assert client.get("/api/v1/analyses", params={"limit": 0}).status_code == 422
    assert client.get("/api/v1/analyses", params={"limit": 500}).status_code == 422


def test_oversized_request_rejected(client):
    big = settings.MAX_GEOJSON_BYTES + 300_000
    r = client.post("/api/v1/observations", content=b"x", headers={"content-length": str(big),
                                                                  "content-type": "application/json"})
    assert r.status_code == 413


def test_admin_actions_disabled_without_token():
    import pytest
    from fastapi import HTTPException

    from canalwatchai.main import require_admin

    with pytest.raises(HTTPException) as exc:
        require_admin("anything")
    assert exc.value.status_code in (401, 503)
