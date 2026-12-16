"""Pond / wetland water-loss candidates: endpoint and the full-year feature/rule logic."""
from __future__ import annotations

import json
from datetime import date, timedelta

from canalwatchai import settings
from canalwatchai.canal_change_detect import FEATURES, point_features, rule_flag


def _series(start: date, days: int, step: int, water: bool, ndvi: float = 0.1):
    out = []
    for k in range(0, days, step):
        d = (start + timedelta(days=k)).isoformat()
        out.append([d, 0.3 if water else -0.3, ndvi, -0.1])
    return out


def _radar(start: date, days: int, step: int, water: bool):
    return [[(start + timedelta(days=k)).isoformat(), -20.0 if water else -8.0, -26.0 if water else -14.0]
            for k in range(0, days, step)]


META = {"before": "2024-12-15", "after": "2025-12-15"}


def test_filled_pond_is_flagged_and_permanent_water_is_not():
    b, a = date(2024, 12, 15), date(2025, 12, 15)
    filled = {"s2": _series(b - timedelta(days=330), 360, 10, True) + _series(a - timedelta(days=30), 360, 10, False, 0.2),
              "s1": _radar(b - timedelta(days=330), 360, 12, True) + _radar(a - timedelta(days=30), 360, 12, False)}
    water = {"s2": _series(b - timedelta(days=330), 360, 10, True) + _series(a - timedelta(days=30), 360, 10, True),
             "s1": _radar(b - timedelta(days=330), 360, 12, True) + _radar(a - timedelta(days=30), 360, 12, True)}
    ff, fw = point_features(filled, META), point_features(water, META)
    assert set(FEATURES) <= set(ff)
    assert ff["s2_water_freq_before"] == 1.0 and ff["s2_water_freq_after"] == 0.0
    assert rule_flag(ff) is True
    assert rule_flag(fw) is False


def test_monsoon_flooded_field_is_not_flagged():
    b, a = date(2024, 12, 15), date(2025, 12, 15)
    after = []
    for k in range(0, 360, 10):
        d = a - timedelta(days=30) + timedelta(days=k)
        after.append([d.isoformat(), 0.3 if d.month in (7, 8, 9) else -0.3, 0.5, -0.1])
    paddy = {"s2": _series(b - timedelta(days=330), 360, 10, True) + after, "s1": []}
    assert rule_flag(point_features(paddy, META)) is False


def test_too_few_images_gives_no_features():
    assert point_features({"s2": [["2025-01-01", 0.3, 0.1, -0.1]], "s1": []}, META) is None


def test_pond_loss_endpoint(client):
    r = client.get("/api/v1/canal/pond-loss/no_such_site")
    assert r.status_code == 200 and r.json()["features"] == [] and r.json()["meta"]["status"] == "not_built"
    assert client.get("/api/v1/canal/pond-loss/bad..id").status_code == 400
    out = settings.DATA_DIR / "research" / "pond_loss"
    out.mkdir(parents=True, exist_ok=True)
    fc = {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [90.3, 23.7]},
                                                    "properties": {"score_pct": 80}}], "meta": {"site": "t1"}}
    (out / "t1.geojson").write_text(json.dumps(fc), encoding="utf-8")
    assert client.get("/api/v1/canal/pond-loss/t1").json()["features"][0]["properties"]["score_pct"] == 80


def test_group_spots_merges_neighbours_and_drops_lone_pixels():
    from scripts.build_pond_loss_layers import group_spots

    def px(lon, lat, score):
        d = 0.00009  # ~10 m
        ring = [[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]
        return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {"score_pct": score, "pixels": 1, "area_m2": 100, "before": "b", "after": "a"}}

    # two diagonal neighbours (one spot), one lone pixel ~1 km away
    fc = {"type": "FeatureCollection", "meta": {"site": "x"},
          "features": [px(90.4, 23.8, 80), px(90.40009, 23.80009, 60), px(90.41, 23.8, 99)]}
    out = group_spots(fc)
    assert len(out["features"]) == 1
    p = out["features"][0]["properties"]
    assert p["pixels"] == 2 and p["score_pct"] == 70 and p["area_m2"] == 200
    assert out["meta"]["spots_found"] == 1 and out["meta"]["lone_pixels_dropped"] == 1


def test_classify_cause_thresholds_and_edge_cases():
    from scripts.tag_pond_loss_causes import classify_cause

    assert classify_cause(0.45) == ("likely_plants", "Likely plants")
    assert classify_cause(0.82) == ("likely_plants", "Likely plants")
    assert classify_cause(0.15) == ("likely_fill", "Likely fill")
    assert classify_cause(0.02) == ("likely_fill", "Likely fill")
    assert classify_cause(0.30) == ("unclear", "Unclear / mixed")
    assert classify_cause(None) == ("unclear", "Unclear cause")
    assert classify_cause(float("nan")) == ("unclear", "Unclear cause")


def test_group_spots_preserves_radar_cause_tags():
    from scripts.build_pond_loss_layers import group_spots

    d = 0.00009
    def px(lon, lat, choked_pct):
        ring = [[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]
        return {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {"score_pct": 75, "pixels": 1, "area_m2": 100, "before": "b", "after": "a",
                               "sar_choked_prob_pct": choked_pct}}

    fc = {"type": "FeatureCollection", "meta": {"site": "x"},
          "features": [px(90.4, 23.8, 60), px(90.40009, 23.80009, 50)]}
    out = group_spots(fc)
    p = out["features"][0]["properties"]
    assert p["sar_choked_prob_pct"] == 55
    assert p["cause_tag"] == "likely_plants"
    assert p["cause_label"] == "Likely plants"
