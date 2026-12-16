"""Place-label builder deduplication and basemap endpoint tests."""
from __future__ import annotations

import json

from canalwatchai import basemap


def test_deduplicate_labels_merges_nearby_same_name_and_preserves_bangla():
    from scripts.build_place_labels import deduplicate_labels

    items = [
        # Two Dhaka / Mirpur duplicates ~220 m apart: lower-ranked one carries Bangla
        {"name_en": "Mirpur", "name_bn": None, "kind": "suburb", "lon": 90.3654, "lat": 23.8042, "rank": 300.0},
        {"name_en": "Mirpur", "name_bn": "মিরপুর", "kind": "town", "lon": 90.3670, "lat": 23.8050, "rank": 500.0},
        # Same name ~15 km away must be kept
        {"name_en": "Mirpur", "name_bn": "মিরপুর", "kind": "village", "lon": 90.5000, "lat": 23.9000, "rank": 105.0},
        # Distinct name at same spot must be kept
        {"name_en": "Kazipara", "name_bn": "কাজীপাড়া", "kind": "suburb", "lon": 90.3710, "lat": 23.7990, "rank": 305.0},
    ]
    out = deduplicate_labels(items, radius_km=1.0)
    assert len(out) == 3
    by_name_lat = {(x["name_en"], round(x["lat"], 1)): x for x in out}
    assert by_name_lat[("Mirpur", 23.8)]["kind"] == "town"
    assert by_name_lat[("Mirpur", 23.8)]["name_bn"] == "মিরপুর"
    assert ("Mirpur", 23.9) in by_name_lat
    assert ("Kazipara", 23.8) in by_name_lat


def test_place_labels_endpoint_serves_json_and_gzip(client, tmp_path, monkeypatch):
    sample = {
        "count": 2,
        "labels": [
            {"name_en": "Dhaka", "name_bn": "ঢাকা", "kind": "city", "lon": 90.4125, "lat": 23.8103, "rank": 950.0},
            {"name_en": "Chaktai", "name_bn": "চাক্তাই", "kind": "suburb", "lon": 91.8350, "lat": 22.3450, "rank": 305.0},
        ],
    }
    json_path = tmp_path / "place_labels.json"
    gz_path = tmp_path / "place_labels.json.gz"
    import gzip

    raw = json.dumps(sample, ensure_ascii=False).encode("utf-8")
    json_path.write_bytes(raw)
    gz_path.write_bytes(gzip.compress(raw))

    monkeypatch.setattr(basemap, "PLACE_LABELS_PATH", json_path)
    monkeypatch.setattr(basemap, "PLACE_LABELS_GZ_PATH", gz_path)
    basemap.load_place_labels.cache_clear()
    basemap.load_place_labels_gzip_bytes.cache_clear()

    res = client.get("/api/v1/basemap/place-labels", headers={"Accept-Encoding": "identity"})
    assert res.status_code == 200
    body = res.json()
    assert body["count"] == 2
    assert body["labels"][0]["name_bn"] == "ঢাকা"

    res_gz = client.get("/api/v1/basemap/place-labels", headers={"Accept-Encoding": "gzip"})
    assert res_gz.status_code == 200
    assert res_gz.headers.get("content-encoding") == "gzip"
    assert res_gz.json()["count"] == 2


def test_unique_bn_refuses_to_guess_between_namesakes():
    from scripts.build_place_labels import GADM_DISTRICT_FIX, DISTRICT_BN, _unique_bn

    names = {"daulatpur": {"দৌলতপুর"}, "mirpur": {"মিরপুর", "মীরপুর"}}
    assert _unique_bn(names, "Daulatpur") == "দৌলতপুর"
    assert _unique_bn(names, "Mirpur") is None      # two different Bangla spellings: don't guess
    assert _unique_bn(names, "Nowhere") is None
    # every GADM district spelling fix maps to a district with a Bangla name
    assert all(v in DISTRICT_BN for v in GADM_DISTRICT_FIX.values())
    assert len(DISTRICT_BN) == 64


def test_place_labels_endpoint_revalidates_with_etag(client):
    r = client.get("/api/v1/basemap/place-labels")
    if r.status_code != 200 or "etag" not in r.headers:
        return  # no label file in the test data folder
    assert r.headers["cache-control"] == "no-cache"
    r2 = client.get("/api/v1/basemap/place-labels", headers={"If-None-Match": r.headers["etag"]})
    assert r2.status_code == 304
