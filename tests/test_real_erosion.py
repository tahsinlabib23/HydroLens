from __future__ import annotations

import json

import pytest

from canalwatchai import real_erosion as re_


@pytest.mark.parametrize("rate,cls", [(None, "unknown"), (0.0, "low"), (4.9, "low"), (5.0, "moderate"),
                                      (15.0, "high"), (29.9, "high"), (30.0, "very high"), (120.0, "very high")])
def test_erosion_class(rate, cls):
    assert re_.erosion_class(rate) == cls


def test_layer_loads_and_is_sorted(tmp_path, monkeypatch):
    p = tmp_path / "r.geojson"
    feat = lambda rate: {"type": "Feature", "properties": {"river": "Jamuna", "erosion_m_per_yr": rate},
                         "geometry": {"type": "LineString", "coordinates": [[89.6, 24.8], [89.61, 24.81], [89.62, 24.82]]}}
    p.write_text(json.dumps({"type": "FeatureCollection", "features": [feat(40.0), feat(2.0)]}), encoding="utf-8")
    monkeypatch.setattr(re_, "PATH", p)
    re_._load.cache_clear()
    out = re_.load_geojson()
    assert [f["properties"]["erosion_class"] for f in out["features"]] == ["low", "very high"]
    assert out["metadata"]["reaches"] == 2 and "CC BY 4.0" in out["metadata"]["source"]


def test_missing_layer_returns_none(tmp_path, monkeypatch):
    monkeypatch.setattr(re_, "PATH", tmp_path / "absent.geojson")
    assert re_.load_geojson() is None


def test_hotspots_layer_labels(tmp_path, monkeypatch):
    p = tmp_path / "h.geojson"
    p.write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"id": "JL04", "bank": "left"},
         "geometry": {"type": "Polygon", "coordinates": [[[89.6, 24.9], [89.7, 24.9], [89.7, 25.0], [89.6, 25.0], [89.6, 24.9]]]}}]}),
        encoding="utf-8")
    monkeypatch.setattr(re_, "HOTSPOTS_PATH", p)
    out = re_.load_hotspots()
    assert out["features"][0]["properties"]["label"] == "CEGIS hotspot JL04 (left bank)"
    assert out["metadata"]["hotspots"] == 1
    monkeypatch.setattr(re_, "HOTSPOTS_PATH", tmp_path / "none.geojson")
    assert re_.load_hotspots() is None


def test_erosion_probability_polygons_by_class():
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
    import numpy as np
    from affine import Affine
    import build_erosion_probability as bep
    prob = np.zeros((40, 40), np.float32)
    prob[:, :10] = 0.7; prob[:, 10:20] = 0.5; prob[:, 20:30] = 0.3
    land = np.ones((40, 40), bool)
    tf = Affine(30, 0, 500000, 0, -30, 2700000)
    feats = bep.class_polygons(prob, land, tf, "EPSG:32646", simplify_m=0)
    assert sorted({f["properties"]["class"] for f in feats}) == ["high", "moderate", "very high"]
    assert all(-180 <= f["geometry"]["coordinates"][0][0][0] <= 180 for f in feats)
    land[:, :10] = False  # water now: not shown
    assert "very high" not in {f["properties"]["class"] for f in bep.class_polygons(prob, land, tf, "EPSG:32646", simplify_m=0)}
