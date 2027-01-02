from canalwatchai import place_summary as ps


def strip(site, pct, level, low=0, high=0, lon=89.0):
    return {"geometry": {"type": "LineString", "coordinates": [[lon, 24.0], [lon + 0.002, 24.002]]},
            "properties": {"site": site, "p_retreat_gt50m_pct": pct, "level": level, "people_low": low,
                           "people_high": high, "last_year": 2026, "river": "jamuna"}}


def test_worst_stretch_and_people_of_high_risk_stretches_only():
    got = ps.bank_facts([strip("a", 20, "moderate", 500, 900), strip("a", 72.7, "very_high", 10, 40, 89.5),
                         strip("a", 40, "high", 5, 20), strip("b", 90, "very_high", 7000, 9000)], "a")
    assert (got["level"], got["chance_pct"], got["stretches"], got["high_stretches"]) == ("very_high", 72.7, 3, 2)
    assert (got["people_low"], got["people_high"]) == (15, 60)
    assert got["worst"] == {"lat": 24.001, "lon": 89.501}


def test_people_are_unknown_when_one_stretch_was_not_counted():
    got = ps.bank_facts([strip("a", 50, "high", 10, 40), strip("a", 40, "high", None, None)], "a")
    assert got["people_low"] is None and got["people_high"] is None
    assert ps.bank_facts([strip("b", 50, "high")], "a") is None


def test_ponds_with_water_back_are_not_counted():
    spots = [{"properties": {"tier": t, "recheck_status": r}} for t, r in
             [("strong", "still_dry"), ("strong", "water_back"), ("possible", "mixed"), ("possible", None)]]
    got = ps.pond_facts({"features": spots, "meta": {"spots_found": 9, "spots_shown": 4,
                         "tiers": {"strong": {"right": 26, "checked": 36}, "possible": {"right": 50, "checked": 130}}}})
    assert (got["strong"], got["weaker"], got["more_not_shown"]) == (1, 2, True)
    assert (got["strong_right_in_10"], got["weaker_right_in_10"]) == (7, 4)
    assert ps.pond_facts({"features": [], "meta": {}})["strong_right_in_10"] is None


def test_endpoint(monkeypatch):
    from fastapi.testclient import TestClient
    from canalwatchai.main import app
    monkeypatch.setattr(ps.real_erosion, "load_bank_risk", lambda: {"features": [strip("sariakandi", 72.7, "very_high", 20, 120)]})
    with TestClient(app) as client:
        got = client.get("/api/v1/places/sariakandi/summary").json()
        assert got["banks"]["level"] == "very_high" and got["ponds"] is None
        assert client.get("/api/v1/places/no_such_place/summary").status_code == 404
