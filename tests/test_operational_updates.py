from datetime import datetime, timezone

import pytest

from canalwatchai import flood_forecast as ff, refresh_status as runs, settings


def test_public_list_omits_reporter(client):
    url = "/api/v1/observations?region_id=sariakandi"
    saved = client.post(url, json={"reporter": "Private name", "category": "erosion", "note": "Bank moved"})
    assert saved.status_code == 201
    rows = client.get(url).json()
    assert any(r["id"] == saved.json()["id"] for r in rows)
    assert all("reporter" not in r for r in rows)


def test_refresh_status(client, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    with runs.track_run("daily"):
        assert runs.snapshot()["jobs"]["daily"] == "running"
    with pytest.raises(SystemExit), runs.track_run("weekly"):
        raise SystemExit(1)
    data = client.get("/api/v1/refresh-status").json()
    assert data["jobs"] == {"daily": "finished", "weekly": "failed"}
    assert data["age_seconds"]["scorecard"] is None
    path = tmp_path / "research/forecast_log/scorecard.json"
    path.parent.mkdir(parents=True)
    path.write_text("{}")
    assert runs.snapshot()["age_seconds"]["scorecard"] < 5


def test_river_routing():
    for site in settings.REGIONS.values():
        if site.get("river") == "jamuna":
            assert site["bank_forecast_method"] == "no_change"
    assert settings.REGIONS["chandpur_meghna"]["bank_forecast_method"] == "half_trend"


@pytest.mark.parametrize("center,expected", [([25.18, 89.70], "warning"), ([22.0, 90.0], "normal")])
def test_trigger_with_and_without_station(monkeypatch, center, expected):
    today = datetime.now(timezone.utc).date().isoformat()
    monkeypatch.setattr(ff, "_snap_glofas_main_channel", lambda rid, lat, lon: (lat, lon, {}))
    monkeypatch.setattr(ff, "_fetch_glofas_climatology", lambda *a: {"rp2_m3s": 80000, "rp5_m3s": 95000})
    daily = {"time": [today], "river_discharge_median": [65000], "river_discharge_min": [62000],
             "river_discharge_max": [70000], "river_discharge_p25": [64000], "river_discharge_p75": [66000]}
    monkeypatch.setattr(ff, "_fetch_glofas_forecast", lambda *a: {"daily": daily})
    for name in ("_fetch_rain_window", "_fetch_upstream_rain", "_state_outlook"):
        monkeypatch.setattr(ff, name, lambda *a: {})
    fc = ff.forecast_region({"id": "test", "center": center})
    assert fc["peak_risk_tier"] == expected
    assert fc["warning_threshold_m3s"] == (60800 if expected == "warning" else 80000)
    assert fc["daily_series"][0]["rp2_exceedance_probability"] == 0


def test_interrupted_run_is_reconciled(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    path = tmp_path / "refresh/runs/daily-20000101.json"
    path.parent.mkdir(parents=True)
    runs.write(path, {"state": "running", "started": "2000-01-01T00:00:00+00:00"})
    assert runs.snapshot()["jobs"]["daily"] == "interrupted"
    with runs.track_run("daily"):
        assert runs.read_run(path, "daily")["state"] == "failed"
    assert runs.snapshot()["jobs"]["daily"] == "finished"
