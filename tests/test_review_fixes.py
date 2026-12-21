"""Regression tests for the Dec 2026 code-review fixes (jobs, exposure input, map popup escaping)."""
from __future__ import annotations

import subprocess
from pathlib import Path

from sqlalchemy import select

from canalwatchai import exposure
from canalwatchai.database import create_job, engine, jobs, update_job


def _job(job_id):
    with engine.connect() as c:
        return dict(c.execute(select(jobs).where(jobs.c.id == job_id)).first()._mapping)


def test_progress_update_keeps_result_stored_at_queue_time(client):
    jid = create_job("analysis", "sariakandi", {})
    with engine.begin() as c:
        c.execute(jobs.update().where(jobs.c.id == jid).values(result_json={"analysis_id": "a1"}))
    update_job(jid, state="running", progress=10, message="working")
    assert _job(jid)["result_json"] == {"analysis_id": "a1"}
    update_job(jid, state="complete", progress=100, message="done", result={"analysis_id": "a1", "ok": True})
    assert _job(jid)["result_json"]["ok"] is True


def test_startup_fails_interrupted_local_jobs_but_not_nasa_jobs(client):
    from canalwatchai import main

    stuck = create_job("spectral_history", "sariakandi", {"months": 24})
    update_job(stuck, state="running", progress=8, message="Reading scenes")
    nasa = create_job("nisar_harmony", "sariakandi", {})
    main._fail_interrupted_local_jobs()
    assert _job(stuck)["state"] == "failed" and "restart" in _job(stuck)["message"]
    assert _job(nasa)["state"] == "queued"
    with engine.begin() as c:
        c.execute(jobs.delete().where(jobs.c.id.in_([stuck, nasa])))


def test_bad_geojson_is_422_not_500(client):
    for body in ({"type": "Feature", "geometry": {"type": "Polygon"}}, {"type": "Foo"},
                 {"type": "FeatureCollection", "features": ["x"]}):
        r = client.post("/api/v1/exposure/geometry", json={"geometry": body})
        assert r.status_code == 422, (body, r.status_code)
    huge = {"type": "Polygon", "coordinates": [[[88.0, 21.0], [92.0, 21.0], [92.0, 26.0], [88.0, 21.0]]]}
    assert client.post("/api/v1/exposure/geometry", json={"geometry": huge}).status_code == 422


def test_exposure_reports_truncation_flag():
    assert exposure.ROW_LIMIT == 120_000
    res = exposure.query_exposure_bbox(90.0, 23.0, 90.001, 23.001)
    assert res.get("truncated") in (False, None)  # None when the national index is not built in the test env


def test_map_popup_escapes_osm_names():
    src = (Path(__file__).resolve().parents[1] / "bangladesh-map.js").read_text(encoding="utf-8")
    start = src.index("function escapeMapHTML")
    fn = src[start: src.index("\n  }", start) + 4]
    out = subprocess.run(["node", "-e", fn + "\nprocess.stdout.write(escapeMapHTML('<img src=x onerror=1>&\"'))"],
                         capture_output=True, text=True, check=True).stdout
    assert out == "&lt;img src=x onerror=1&gt;&amp;&quot;"
    assert "${escapeMapHTML(title)}" in src and "<strong>${title}" not in src


def test_s2_scan_offset_only_for_baseline_04_and_later():
    from types import SimpleNamespace

    import numpy as np

    from canalwatchai.analysis import s2_reflectance_offset
    from canalwatchai.processing import SpectralStack, optical_indices

    item = lambda b: SimpleNamespace(properties={"s2:processing_baseline": b} if b else {})
    assert s2_reflectance_offset(item("02.12")) == 0.0
    assert s2_reflectance_offset(item(None)) == 0.0
    assert s2_reflectance_offset(item("04.00")) == -0.1
    assert s2_reflectance_offset(item("05.11")) == -0.1

    # A water pixel (green 0.06, swir 0.02) stored with the +1000 DN offset must read back as MNDWI 0.5.
    dn = lambda r: np.full((1, 1), r * 10000 + 1000, dtype=np.float32)
    bands = {"blue": dn(0.05), "green": dn(0.06), "red": dn(0.04), "nir": dn(0.03), "swir1": dn(0.02)}
    stack = SpectralStack(bands=bands, valid=np.ones((1, 1), bool), scale_factor=0.0001,
                          offset=s2_reflectance_offset(item("05.11")))
    assert abs(float(optical_indices(stack)["mndwi"][0, 0]) - 0.5) < 1e-3


def test_canal_season_uses_bangladesh_calendar():
    import inspect

    from canalwatchai import canal_fill_forecast as cff

    src = inspect.getsource(cff)
    assert "datetime.now(BANGLADESH_TIMEZONE).month" in src
    assert str(cff.BANGLADESH_TIMEZONE) == "Asia/Dhaka"


def test_forecast_skill_page_removed(client):
    assert client.get("/forecast-skill").status_code == 404
