"""CEGIS 2026 erosion-forecast reference layer endpoint."""
from __future__ import annotations

import json

from canalwatchai import settings


def test_cegis_2026_endpoint_missing_then_served(client):
    path = settings.DATA_DIR / "reference" / "cegis_2026" / "cegis_2026_sites.geojson"
    if path.exists():
        path.unlink()
    assert client.get("/api/v1/reference/cegis-2026/geojson").status_code == 404

    path.parent.mkdir(parents=True, exist_ok=True)
    fc = {"type": "FeatureCollection", "metadata": {"title": "t"}, "features": [
        {"type": "Feature", "geometry": {"type": "Point", "coordinates": [89.6, 25.2]},
         "properties": {"upazila": "Fulchhari", "river": "Jamuna", "hydrolens_strips": 3}}]}
    path.write_text(json.dumps(fc), encoding="utf-8")
    r = client.get("/api/v1/reference/cegis-2026/geojson")
    assert r.status_code == 200
    assert r.json()["features"][0]["properties"]["upazila"] == "Fulchhari"
