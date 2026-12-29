"""Regression tests confirming HydroSHEDS (HydroRIVERS / HydroBASINS) is not publicly served."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FORBIDDEN = ("hydrosheds", "hydrorivers", "hydrobasins")


def _assert_clean_text(text: str, label: str) -> None:
    low = text.lower()
    found = [term for term in FORBIDDEN if term in low]
    assert not found, f"{label} still mentions {found}"


def test_hydrosheds_api_routes_removed(client):
    for path in (
        "/api/v1/reference/hydrorivers/sariakandi",
        "/api/v1/reference/hydrorivers/sariakandi/geojson",
        "/api/v1/reference/hydrobasins/sariakandi",
        "/api/v1/reference/hydrobasins/sariakandi/geojson",
    ):
        assert client.get(path).status_code == 404, path


def test_providers_omit_hydrosheds(client):
    r = client.get("/api/v1/providers")
    assert r.status_code == 200
    data = r.json()
    assert "hydrorivers" not in data
    assert "hydrobasins" not in data


def test_basemap_has_no_hydrosheds_rivers(client):
    r = client.get("/api/v1/reference/bangladesh-basemap")
    assert r.status_code == 200
    payload = r.json()
    assert payload["rivers"]["features"] == []
    _assert_clean_text(r.text, "GET /api/v1/reference/bangladesh-basemap")


def test_legacy_assets_have_no_hydrosheds(client):
    for path in ("/legacy", "/app.js", "/bangladesh-map.js"):
        r = client.get(path)
        assert r.status_code == 200, path
        _assert_clean_text(r.text, f"GET {path}")


def test_rebuilt_cegis_2026_file_has_no_hydrosheds():
    path = ROOT / ".data" / "reference" / "cegis_2026" / "cegis_2026_sites.geojson"
    if not path.is_file():
        return
    raw = path.read_text(encoding="utf-8")
    _assert_clean_text(raw, str(path))
    data = json.loads(raw)
    assert len(data["features"]) == 12
    assert "OpenStreetMap" in data["metadata"]["geometry_attribution"]
    # Sundarganj: the river is so wide that its line alone missed the bank CEGIS warns about
    area = next(f["properties"] for f in data["features"] if f["properties"]["upazila"] == "Sundarganj")
    assert area["hydrolens_strips"] >= 5
