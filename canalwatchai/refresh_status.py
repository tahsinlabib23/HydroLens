"""Small per-run journals shared by scheduled commands and the dashboard."""
import json
from contextlib import contextmanager
from datetime import datetime, timezone
from uuid import uuid4

from . import settings


LIMIT_HOURS = {"weekly": 8, "daily": 1}


def read_run(path, job):
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
        if record["state"] == "running":
            elapsed = now() - datetime.fromisoformat(record["started"])
            if elapsed.total_seconds() > LIMIT_HOURS.get(job, 8) * 3600:
                record["state"] = "interrupted"
        return record
    except (OSError, ValueError, KeyError, TypeError):
        return {"state": "unknown"}


def now():
    return datetime.now(timezone.utc)


def write(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    tmp.replace(path)


@contextmanager
def track_run(job):
    root = settings.DATA_DIR / "refresh" / "runs"
    root.mkdir(parents=True, exist_ok=True)
    # A terminated process cannot run finally. Reconcile its journal on the next start.
    previous = max(root.glob(f"{job}-*.json"), default=None)
    if previous:
        prior = read_run(previous, job)
        if prior["state"] == "interrupted":
            prior.update(state="failed", error="interrupted", detected=now().isoformat())
            write(previous, prior)
            print(f"{prior['detected']} {job} failed {previous.stem} (interrupted)", flush=True)
    started = now()
    path = root / f"{job}-{started:%Y%m%dT%H%M%S%f}-{uuid4().hex}.json"
    record = {"started": started.isoformat(), "state": "running"}
    write(path, record)
    print(f"{record['started']} {job} started {path.stem}", flush=True)
    try:
        yield
    except BaseException as exc:
        record.update(state="failed", error=type(exc).__name__)
        raise
    else:
        record["state"] = "finished"
    finally:
        record["ended"] = now().isoformat()
        write(path, record)
        print(f"{record['ended']} {job} {record['state']} {path.stem}", flush=True)


def snapshot():
    root = settings.DATA_DIR
    jobs = {}
    for job in LIMIT_HOURS:
        latest = max((root / "refresh/runs").glob(f"{job}-*.json"), default=None)
        jobs[job] = read_run(latest, job)["state"] if latest else "unknown"
    ages = {}
    for key, name in (("scorecard", "research/forecast_log/scorecard.json"),
                      ("banks", "reference/bank_risk/bank_risk_strips.geojson"),
                      ("erosion", "reference/erosion_probability/erosion_probability.geojson")):
        try:
            ages[key] = max(0, int(now().timestamp() - (root / name).stat().st_mtime))
        except OSError:
            ages[key] = None
    return {"jobs": jobs, "age_seconds": ages}
