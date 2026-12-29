"""Backup script, river map step and the operator health report."""
import gzip
import hashlib
import json
import sqlite3
from contextlib import closing
from datetime import date, datetime, timedelta, timezone

import pytest

import backup_db
import build_river_map as rm
import yearly_refresh as yr
from canalwatchai import ops_health, settings


@pytest.fixture
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    monkeypatch.setattr(ops_health, "MANIFEST", tmp_path / "manifest.json")
    monkeypatch.setattr(yr, "STATUS", tmp_path / "refresh" / "status.json")
    (tmp_path / "refresh" / "runs").mkdir(parents=True)
    ops_health.map_file("x").parent.mkdir(parents=True)
    return tmp_path


def make_map(name, **meta):
    rm.write_pmtiles(ops_health.map_file(name), {(9, 383, 219): b"tile"}, meta)


def test_backup_can_be_restored_and_only_its_own_old_files_go(data, monkeypatch):
    db = data / "app db.sqlite"  # a space in the path, as Windows user folders often have
    with closing(sqlite3.connect(db)) as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.execute("CREATE TABLE t (v)")
        c.execute("INSERT INTO t VALUES (42)")
        c.commit()
        monkeypatch.setattr(settings, "DATABASE_URL", f"sqlite:///{db.as_posix()}")
        folder = ops_health.backup_dir()
        folder.mkdir(parents=True)
        for day in (1, 2, 3):
            (folder / f"canalwatch-2026010{day}T000000Z.db.gz").write_bytes(b"old")
        (folder / "canalwatch-before-migration.sqlite").write_bytes(b"by hand")
        made = backup_db.backup(folder, keep=2)  # the app still has the database open
    names = {p.name for p in folder.iterdir()}
    assert names == {made.name, "canalwatch-20260103T000000Z.db.gz", "canalwatch-before-migration.sqlite"}
    (data / "back.db").write_bytes(gzip.decompress(made.read_bytes()))
    with closing(sqlite3.connect(data / "back.db")) as c:
        assert c.execute("SELECT v FROM t").fetchone() == (42,)
    assert ops_health.last_backup()["file"] == made.name


def test_failed_backup_leaves_nothing_behind(data, monkeypatch):
    monkeypatch.setattr(settings, "DATABASE_URL", f"sqlite:///{(data / 'none.db').as_posix()}")
    with pytest.raises(RuntimeError, match="not found"):
        backup_db.backup(ops_health.backup_dir())
    assert list(ops_health.backup_dir().iterdir()) == []


def test_postgres_password_stays_off_the_command_line(data, monkeypatch):
    seen = {}

    def fake(cmd, env, **_):
        seen.update(cmd=cmd, env=env)
        open(cmd[cmd.index("--file") + 1], "wb").write(b"dump")
        return type("Done", (), {"returncode": 0})()
    monkeypatch.setattr(settings, "DATABASE_URL", "postgresql+psycopg://me:pa55@db:5432/water")
    monkeypatch.setattr(backup_db.shutil, "which", lambda _: "pg_dump")
    monkeypatch.setattr(backup_db.subprocess, "run", fake)
    assert backup_db.backup(ops_health.backup_dir()).name.endswith(".dump.gz")
    assert "pa55" not in " ".join(seen["cmd"]) and seen["env"]["PGPASSWORD"] == "pa55"
    assert ops_health.last_backup()


def test_river_map_step_runs_once_a_season(data, monkeypatch):
    calls = []
    monkeypatch.setattr(yr, "run", lambda cmd, _: calls.append(cmd) or (True, ""))
    assert yr.step_river_map(date(2027, 12, 25), False, False)["status"] == "not_due"  # no street map yet
    make_map("bangladesh.pmtiles")
    make_map("rivers.pmtiles", around="2026-11-29")
    assert yr.step_river_map(date(2027, 12, 23), False, False)["status"] == "up_to_date"
    assert yr.step_river_map(date(2027, 12, 25), False, True)["status"] == "would_run"
    assert calls == []
    assert yr.step_river_map(date(2028, 1, 5), False, False) == {"status": "ok", "season": 2027, "detail": ""}
    assert calls[0][-2:] == ["--around", "2027-11-29"]


def test_one_step_run_keeps_the_other_results(data):
    yr.save_status({"run_at": "A", "steps": {"radar": {"status": "failed"}, "ponds": {"status": "ok"}}})
    yr.save_status({"run_at": "B", "steps": {"radar": {"status": "ok"}}})
    steps = json.loads(yr.STATUS.read_text())["steps"]
    assert steps == {"radar": {"status": "ok", "at": "B"}, "ponds": {"status": "ok", "at": "A"}}


def test_health_report(client, data, login_as):
    me = login_as("upazila_reviewer")
    r = client.get("/api/v1/health/ops", headers=me).json()
    assert r["status"] == "attention" and "No database backup yet" in r["problems"]

    now = datetime.now(timezone.utc)
    make_map("bangladesh.pmtiles")
    make_map("rivers.pmtiles", around="2026-11-29")
    model = data / "models" / "m.pt"
    model.parent.mkdir()
    model.write_bytes(b"weights")
    ops_health.MANIFEST.write_text(json.dumps([{"file": "models/m.pt", "version": "v1", "sha256": hashlib.sha256(b"weights").hexdigest()}]))
    ops_health.backup_dir().mkdir(parents=True)
    (ops_health.backup_dir() / f"canalwatch-{now:%Y%m%dT%H%M%SZ}.db.gz").write_bytes(b"x")
    run = data / "refresh" / "runs" / "weekly-1.json"
    run.write_text(json.dumps({"state": "finished", "started": now.isoformat(), "ended": now.isoformat()}))
    yr.save_status({"run_at": now.isoformat(), "steps": {"radar": {"status": "ok", "detail": "C:/Users/me/secret"}}})
    r = client.get("/api/v1/health/ops", headers=me)
    assert r.json()["status"] == "ok" and r.json()["problems"] == []
    assert r.json()["maps"]["rivers.pmtiles"]["season"] == 2026 and "secret" not in r.text

    model.write_bytes(b"other weights")
    rivers = ops_health.map_file("rivers.pmtiles")
    rivers.write_bytes(rivers.read_bytes()[:-2])
    run.write_text(json.dumps({"state": "finished", "started": (now - timedelta(days=9)).isoformat()}))
    problems = client.get("/api/v1/health/ops", headers=me).json()["problems"]
    assert problems == ["Weekly refresh has not run for more than 8 days", "Map file rivers.pmtiles is damaged", "Model models/m.pt is changed"]
