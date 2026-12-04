"""Run same-season, year-over-year paired screens for the canal pilots.

The canal-fill model needs scene pairs about a year apart in the same season
(few-day pairs mostly capture water recession). This script pairs consecutive
years from the seasonal Sentinel-2 list in
.data/reference/sentinel2_multiyr/<pilot>.json (dry Jan–Apr and post-monsoon
Oct–Dec slots) and runs the normal paired-scene analysis for each pair, saving
results exactly like a dashboard-submitted analysis (jobs + analyses tables).

Idempotent: pairs already saved for a pilot are skipped. Back up the database
before the first run (--backup does this for SQLite).
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import select  # noqa: E402

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, jobs, now_iso  # noqa: E402
from canalwatchai.main import _run_analysis_job, get_region  # noqa: E402

CANAL_PILOTS = [rid for rid, reg in settings.REGIONS.items() if reg.get("module") == "canalwatch"]
COLLECTION = "sentinel-2-l2a"


def planned_pairs(region_id: str, seasons: list[str]) -> list[tuple[str, dict, dict]]:
    path = settings.DATA_DIR / "reference" / "sentinel2_multiyr" / f"{region_id}.json"
    obs = json.loads(path.read_text(encoding="utf-8")).get("observations") or []
    pairs = []
    for season in seasons:
        by_year = {int(o["year"]): o for o in obs if o.get("season") == season and o.get("scene_id")}
        for year in sorted(by_year):
            if year + 1 in by_year:
                pairs.append((season, by_year[year], by_year[year + 1]))
    return pairs


def existing_pairs(region_id: str) -> set[tuple[str, str]]:
    with engine.connect() as conn:
        return {(r.before_item, r.after_item) for r in conn.execute(
            select(analyses.c.before_item, analyses.c.after_item).where(analyses.c.region_id == region_id))}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--region-id", action="append", choices=CANAL_PILOTS)
    ap.add_argument("--season", action="append", choices=["dry", "post_monsoon"])
    ap.add_argument("--backup", action="store_true", help="Copy the SQLite database before writing.")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    regions = args.region_id or CANAL_PILOTS
    seasons = args.season or ["post_monsoon", "dry"]

    if args.backup and settings.DATABASE_URL.startswith("sqlite") and not args.dry_run:
        db = Path(settings.DATABASE_URL.split("sqlite:///", 1)[1])
        dest = settings.DATA_DIR / "backups" / f"canalwatch-before-canal-year-pairs-{datetime.now():%Y%m%d-%H%M%S}.sqlite"
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(db, dest)
        print(f"backup: {dest}", flush=True)

    summary = []
    for region_id in regions:
        region = get_region(region_id)
        done = existing_pairs(region_id)
        for season, before, after in planned_pairs(region_id, seasons):
            label = f"{region_id} {season} {before['date']} -> {after['date']}"
            if (before["scene_id"], after["scene_id"]) in done:
                print(f"skip (exists): {label}", flush=True)
                continue
            if args.dry_run:
                print(f"plan: {label}", flush=True)
                continue
            request = {"before": {"collection": COLLECTION, "id": before["scene_id"]},
                       "after": {"collection": COLLECTION, "id": after["scene_id"]},
                       "sar_before": None, "sar_after": None, "mndwi_water_threshold": None}
            job_id, analysis_id = str(uuid4()), str(uuid4())
            stamp = now_iso()
            with engine.begin() as conn:
                conn.execute(jobs.insert().values(
                    id=job_id, kind="analysis", region_id=region_id, state="queued", progress=0,
                    message="Queued (canal year-over-year batch)", request_json=request,
                    result_json={"analysis_id": analysis_id, "batch": "canal_year_pairs", "season": season},
                    error=None, created_at=stamp, updated_at=stamp))
            t0 = time.time()
            _run_analysis_job(job_id, analysis_id, request, region)
            with engine.connect() as conn:
                state, error = conn.execute(select(jobs.c.state, jobs.c.error).where(jobs.c.id == job_id)).one()
            print(f"{state:8s} {time.time() - t0:6.1f}s  {label}" + (f"  ({error[:160]})" if error else ""), flush=True)
            summary.append({"region": region_id, "season": season, "before": before["date"], "after": after["date"],
                            "analysis_id": analysis_id, "state": state, "error": error})
    out = settings.DATA_DIR / "research" / "canal_fill_eval" / "year_pairs_batch.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"finished_at_utc": datetime.now(timezone.utc).isoformat(), "runs": summary}, indent=1),
                   encoding="utf-8")
    ok = sum(r["state"] == "complete" for r in summary)
    print(f"done: {ok}/{len(summary)} complete -> {out}", flush=True)


if __name__ == "__main__":
    main()
