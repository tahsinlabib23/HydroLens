"""What an operator needs to know at a glance: did the weekly refresh work, are the map files there, are the
installed models the ones in the manifest, and how old is the last database backup. Served at /api/v1/health/ops."""
from __future__ import annotations

import gzip
import hashlib
import json
import struct
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

from . import refresh_status, settings

MANIFEST = settings.ROOT_DIR / "model_manifest.json"
BACKUP_NAME = "canalwatch-????????T??????Z.*.gz"  # written by scripts/backup_db.py
BACKUP_MAX_DAYS = 8                                # it runs weekly
REFRESH_MAX_DAYS = 8


def map_file(name: str) -> Path:
    return settings.DATA_DIR / "reference" / "basemap" / name


def pmtiles_metadata(path: Path) -> dict[str, Any] | None:
    """The file's own description, or None if it is missing or not a whole PMTiles file."""
    try:
        with path.open("rb") as fh:
            head = fh.read(127)
            if head[:7] != b"PMTiles" or len(head) < 127:
                return None
            meta_at, meta_len = struct.unpack_from("<QQ", head, 24)
            data_at, data_len = struct.unpack_from("<QQ", head, 56)
            if path.stat().st_size < data_at + data_len:
                return None
            fh.seek(meta_at)
            raw = fh.read(meta_len)
        return json.loads(gzip.decompress(raw) if head[97] == 2 else raw or b"{}")
    except (OSError, ValueError, struct.error, EOFError):
        return None


def river_map_year() -> int | None:
    """Dry season the installed river map shows."""
    try:
        return date.fromisoformat((pmtiles_metadata(map_file("rivers.pmtiles")) or {})["around"]).year
    except (KeyError, TypeError, ValueError):
        return None


def backup_dir() -> Path:
    return settings.DATA_DIR / "backups" / "auto"


def last_backup() -> dict[str, Any] | None:
    newest = max(backup_dir().glob(BACKUP_NAME), default=None, key=lambda p: p.name)
    if newest is None:
        return None
    at = datetime.strptime(newest.name.split("-", 1)[1][:16], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    return {"file": newest.name, "at": at.isoformat(), "size_mb": round(newest.stat().st_size / 1e6, 1)}


@lru_cache(maxsize=64)
def _sha256(path: str, _mtime_ns: int, _size: int) -> str:
    with open(path, "rb") as fh:
        return hashlib.file_digest(fh, "sha256").hexdigest()


def models() -> dict[str, Any]:
    try:
        entries = json.loads(MANIFEST.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"manifest": False, "files": []}
    files = []
    for e in entries:
        path = settings.DATA_DIR / e["file"]
        try:
            st = path.stat()
            state = "match" if _sha256(str(path), st.st_mtime_ns, st.st_size) == e["sha256"] else "changed"
        except OSError:
            state = "missing"
        files.append({"file": e["file"], "version": e.get("version"), "sha256": e["sha256"], "state": state})
    return {"manifest": True, "files": files}


def refresh() -> dict[str, Any]:
    """Last weekly run and each step's last result. Error text stays in the log; it can hold local paths."""
    latest = max((settings.DATA_DIR / "refresh" / "runs").glob("weekly-*.json"), default=None)
    run = refresh_status.read_run(latest, "weekly") if latest else {"state": "never_run"}
    try:
        saved = json.loads((settings.DATA_DIR / "refresh" / "status.json").read_text(encoding="utf-8"))
        steps = {name: {"status": s.get("status"), "at": s.get("at") or saved.get("run_at")} for name, s in saved["steps"].items()}
    except (OSError, ValueError, KeyError, AttributeError):
        steps = {}
    return {"state": run["state"], "started": run.get("started"), "ended": run.get("ended"), "steps": steps}


def _older_than(at: str | None, days: int) -> bool:
    try:
        return refresh_status.now() - datetime.fromisoformat(at) > timedelta(days=days)
    except (TypeError, ValueError):
        return False


def report() -> dict[str, Any]:
    ref, mods, backup = refresh(), models(), last_backup()
    maps = {}
    for name in ("bangladesh.pmtiles", "rivers.pmtiles"):
        path = map_file(name)
        ok = pmtiles_metadata(path) is not None
        maps[name] = {"state": "ok" if ok else ("damaged" if path.is_file() else "missing"),
                      "size_mb": round(path.stat().st_size / 1e6, 1) if path.is_file() else None}
    maps["rivers.pmtiles"]["season"] = river_map_year()

    problems = []
    if ref["state"] not in ("finished", "running"):
        problems.append(f"Weekly refresh: {ref['state'].replace('_', ' ')}")
    elif _older_than(ref["started"], REFRESH_MAX_DAYS):
        problems.append(f"Weekly refresh has not run for more than {REFRESH_MAX_DAYS} days")
    problems += [f"Refresh step '{n}' failed" for n, s in ref["steps"].items() if s["status"] == "failed"]
    problems += [f"Map file {n} is {m['state']}" for n, m in maps.items() if m["state"] != "ok"]
    if not mods["manifest"]:
        problems.append("Model list (model_manifest.json) is missing")
    problems += [f"Model {m['file']} is {m['state']}" for m in mods["files"] if m["state"] != "match"]
    if backup is None:
        problems.append("No database backup yet")
    elif _older_than(backup["at"], BACKUP_MAX_DAYS):
        problems.append(f"Last database backup is more than {BACKUP_MAX_DAYS} days old")
    return {"status": "attention" if problems else "ok", "problems": problems, "refresh": ref, "maps": maps,
            "models": mods, "backup": backup, "time": refresh_status.now().isoformat()}
