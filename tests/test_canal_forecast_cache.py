"""A repeat view reuses the canal forecast; a new check, or a removed one, makes a new forecast."""
from canalwatchai import canal_fill_forecast as cff, database


def test_forecast_is_reused_until_the_checks_change(monkeypatch):
    database.init_db()
    calls = []
    monkeypatch.setattr(cff, "_recent_forecasts", {})
    monkeypatch.setattr(cff, "forecast_region", lambda region: calls.append(region["id"]) or {"n": len(calls)})
    a, place = database.analyses, {"id": "teesta_dalia", "bbox": [89.0, 26.0, 89.1, 26.1]}
    assert cff.cached_forecast(place) == cff.cached_forecast(place) == {"n": 1}
    with database.engine.begin() as conn:
        conn.execute(a.insert().values(id="cache-test", region_id="teesta_dalia", module="charlife", mode="x", before_collection="c", before_item="b",
                                       after_collection="c", after_item="a", result_json={}, created_at="2026-12-01T00:00:00+00:00"))
    try:
        assert cff.cached_forecast(place) == cff.cached_forecast(place) == {"n": 2}
    finally:
        with database.engine.begin() as conn:
            conn.execute(a.delete().where(a.c.id == "cache-test"))
    assert cff.cached_forecast(place) == {"n": 3}
    assert cff.cached_forecast({**place, "id": "kazipur"}) == {"n": 4}


def test_canal_places_are_made_ready_and_one_failure_does_not_stop_it(monkeypatch):
    import pytest
    from canalwatchai import canal_fill_forecast as f
    made, rounds = [], []

    def make(region):
        made.append(region["id"])
        if len(made) == 1:
            raise RuntimeError("disk busy")

    def rest(seconds):
        rounds.append(seconds)
        if len(rounds) == 2:
            raise KeyboardInterrupt

    monkeypatch.setattr(f, "cached_forecast", make)
    monkeypatch.setattr(f.time, "sleep", rest)
    with pytest.raises(KeyboardInterrupt):
        f.keep_ready(lambda: [{"id": "khal", "module": "canalwatch"}, {"id": "river", "module": "charlife"}])
    assert made == ["khal", "khal"]
