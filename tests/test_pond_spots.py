import json
from datetime import date

from canalwatchai import pond_spots as ps


def _sq(lon, lat, d=0.0003):
    return {"type": "Polygon", "coordinates": [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]]}


def _f(geom, **props):
    return {"type": "Feature", "geometry": geom, "properties": props}


TIERS = {"model_trained": "m1", "strong_min_score_pct": 89, "strong": {"right": 26, "checked": 36},
         "possible": {"right": 50, "checked": 130}}


def test_tiers_need_two_strong_pixels_and_sort_strong_first():
    a, b = _sq(90.0, 23.0), _sq(90.1, 23.1)
    fc = {"features": [_f(a, pixels=9), _f(b, pixels=9)], "meta": {}}
    raw = {"features": [_f(a, score_pct=95, pixels=1), _f(b, score_pct=89, pixels=2)]}
    out = ps.assign_tiers(fc, raw, TIERS)
    assert [f["properties"]["tier"] for f in out["features"]] == ["strong", "possible"]
    assert out["features"][0]["geometry"] == b and out["meta"]["tiers"]["spots"] == {"strong": 1, "possible": 1}
    out = ps.assign_tiers(out, raw, None)  # evidence no longer matches the model: no stale tier is left behind
    assert "tier" not in out["features"][0]["properties"] and "tiers" not in out["meta"]


def test_tier_evidence_must_match_the_installed_model(tmp_path):
    p = tmp_path / "t.json"
    assert ps.load_tiers(p, "m1") is None
    ps.write_json(p, TIERS)
    assert ps.load_tiers(p, "m1") == TIERS and ps.load_tiers(p, "m2") is None and ps.load_tiers(p, None) is None


def _series(mndwi, vv, n=4):
    return {"s2": [[f"2027-10-0{i + 1}", mndwi, 0, 0] for i in range(n)], "s1": [[f"2027-10-0{i + 1}", vv, -20] for i in range(n)]}


def test_recheck_status():
    assert ps.recheck_status([_series(0.3, -20)])["status"] == "water_back"
    assert ps.recheck_status([_series(-0.3, -8)])["status"] == "still_dry"
    assert ps.recheck_status([_series(0.3, -8)])["status"] == "mixed"
    assert ps.recheck_status([_series(0.3, -20, n=1)])["status"] == "not_enough_images"
    assert ps.recheck_status([]) == {"status": "not_enough_images", "optical_water_pct": None, "radar_water_pct": None}


def test_season_and_new_evidence():
    assert ps.due_season(date(2026, 11, 30)) == 2025 and ps.due_season(date(2026, 12, 1)) == 2026
    assert ps.due_season(date(2027, 5, 1)) == 2026
    assert not ps.is_new_evidence("2025-12-18", 2026) and ps.is_new_evidence("2025-12-18", 2027)
    fc = {"features": [_f(_sq(90, 23), after="2025-12-18")]}
    assert ps.needs_recheck(fc, 2026) and not ps.needs_recheck(fc, 2025)
    fc["features"][0]["properties"]["recheck_season"] = 2026
    assert not ps.needs_recheck(fc, 2026) and ps.needs_recheck(fc, 2027)


def test_sample_points_stay_inside():
    from shapely.geometry import Point, shape
    for d in (0.0003, 0.00001):
        g = _sq(90.0, 23.0, d)
        pts = ps.sample_points(g)
        assert 1 <= len(pts) <= ps.SAMPLE_POINTS and all(shape(g).contains(Point(p)) for p in pts)


def test_site_recheck_keeps_history_and_spots_that_left_the_map(tmp_path, monkeypatch):
    import scripts.recheck_pond_spots as rp
    import canal_timeseries_extract as tse
    monkeypatch.setattr(rp, "HISTORY", tmp_path / "rechecks")
    monkeypatch.setattr(rp, "EVIDENCE", tmp_path / "rechecks" / "evidence.json")
    monkeypatch.setattr(tse, "read_window", lambda c, p, pts, s, e: {q[4]: _series(0.3, -20) for q in pts})
    path = tmp_path / "s1.geojson"
    old, new = (_f(_sq(x, 23.0), before="2024-12-16", after="2025-12-18") for x in (90.0, 90.1))
    path.write_text(json.dumps({"features": [old], "meta": {}}), encoding="utf-8")
    assert rp.check_site(path, 2026, None, None) == {"water_back": 1}
    path.write_text(json.dumps({"features": [new], "meta": {}}), encoding="utf-8")
    rp.check_site(path, 2027, None, None)
    p = json.loads(path.read_text(encoding="utf-8"))["features"][0]["properties"]
    assert p["recheck_status"] == "water_back" and p["recheck_season"] == 2027 and p["recheck_new_evidence"]
    spots = json.loads((tmp_path / "rechecks" / "s1.json").read_text(encoding="utf-8"))["spots"]
    assert sorted(len(s["checks"]) for s in spots.values()) == [1, 2]

    monkeypatch.setattr(tse, "read_window", lambda c, p, pts, s, e: {q[4]: {"s2": [], "s1": []} for q in pts})
    import pytest
    with pytest.raises(RuntimeError):  # a failed read is retried next time, not stored as a result
        rp.check_site(path, 2028, None, None)
