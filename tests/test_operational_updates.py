from datetime import datetime, timezone

import pytest

from canalwatchai import refresh_status as runs, settings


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


def test_interrupted_run_is_reconciled(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    path = tmp_path / "refresh/runs/daily-20000101.json"
    path.parent.mkdir(parents=True)
    runs.write(path, {"state": "running", "started": "2000-01-01T00:00:00+00:00"})
    assert runs.snapshot()["jobs"]["daily"] == "interrupted"
    with runs.track_run("daily"):
        assert runs.read_run(path, "daily")["state"] == "failed"
    assert runs.snapshot()["jobs"]["daily"] == "finished"


def test_model_manifest_entries_say_what_they_are():
    import json
    from pathlib import Path

    path = Path(__file__).resolve().parents[1] / "model_manifest.json"
    if not path.is_file():
        return
    entries = json.loads(path.read_text(encoding="utf-8"))
    assert all(e.get("role") and e["role"] != "unknown" for e in entries)
    in_use = [e for e in entries if e["role"].startswith("in use")]
    assert in_use and all(e.get("tested_against") for e in in_use)
    assert not any(e["file"].endswith("canal_fill_gbdt_v2.joblib") for e in entries)
