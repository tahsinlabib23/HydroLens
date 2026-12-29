"""Weekly satellite comparison for every watched place, so the map does not wait for someone to press a button.

For each place: find the newest clear Sentinel-2 picture that is newer than the last saved check, compare it with a
clear picture from about the same day a year earlier, and save the result like any other check. No newer clear picture:
the old check stays. Pictures from June to October are left out, because then the river's flood level changes the
water area far more than filling or erosion does.

Clean-up touches only checks this script made (result_json.made_by). Per place it keeps the newest two and the first of
each dry season, and always keeps one that a case or a calibration uses. Checks run by people are never deleted.

  python scripts/refresh_comparisons.py                 every place (scripts/yearly_refresh.py runs this on Sundays)
  python scripts/refresh_comparisons.py --region kazipur
  python scripts/refresh_comparisons.py --dry-run       only say which pictures would be used
"""
from __future__ import annotations

import argparse
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import select  # noqa: E402

from canalwatchai import analysis, catalog, database, ml_classifier, settings  # noqa: E402
from canalwatchai.main import analysis_recency_key  # noqa: E402

MADE_BY = "weekly_refresh"
S2 = "sentinel-2-l2a"
MIN_CLEAR = 0.95        # share of the place, not of the whole satellite picture
LOOK_BACK_DAYS = 45     # for the new picture
YEAR_WINDOW_DAYS = 25   # how far from the same day last year the older picture may be
MAX_LOOKS = 6           # pictures opened per search
KEEP_NEWEST = 2


def in_season(day: date) -> bool:
    return not 6 <= day.month <= 10


def season(day: date) -> int:
    """November 2026 to May 2027 is season 2026."""
    return day.year if day.month >= 6 else day.year - 1


def picture_day(scene: dict[str, Any]) -> date:
    return date.fromisoformat(str(scene["datetime"])[:10])


def year_before(day: date) -> date:
    return day - timedelta(days=365)


def clear_share(region: dict[str, Any], scene_id: str) -> float:
    return analysis.clear_share(catalog.get_item(S2, scene_id), analysis.make_grid(region))


def first_clear(region: dict[str, Any], scenes: list[dict[str, Any]]) -> dict[str, Any] | None:
    return next((s for s in scenes[:MAX_LOOKS] if clear_share(region, s["id"]) >= MIN_CLEAR), None)


def pick_pair(region: dict[str, Any], today: date, last: date | None) -> tuple[dict[str, Any], dict[str, Any]] | str:
    """The two pictures to compare, or why there is nothing to do."""
    start = max(today - timedelta(days=LOOK_BACK_DAYS), last + timedelta(days=1) if last else date.min)
    if start > today:
        return "already has today's picture"
    new = [s for s in catalog.search_scenes(region, S2, start, today, limit=60, max_cloud=80)
           if in_season(picture_day(s)) and (last is None or picture_day(s) > last)]
    after = first_clear(region, new)
    if after is None:
        return "no newer clear picture"
    target = year_before(picture_day(after))
    old = catalog.search_scenes(region, S2, target - timedelta(days=YEAR_WINDOW_DAYS), target + timedelta(days=YEAR_WINDOW_DAYS),
                                limit=60, max_cloud=80)
    old = [s for s in old if in_season(picture_day(s))]
    before = first_clear(region, sorted(old, key=lambda s: abs((picture_day(s) - target).days)))
    return (before, after) if before else "no clear picture from a year earlier"


def saved_checks(region_id: str) -> list[Any]:
    a = database.analyses.c
    with database.engine.connect() as conn:
        rows = conn.execute(select(a.id, a.result_json, a.after_raster, a.created_at).where(a.region_id == region_id)).all()
    return sorted(rows, key=analysis_recency_key, reverse=True)


def check_day(row: Any) -> date | None:
    try:
        return date.fromisoformat(str(row.result_json["after"]["datetime"])[:10])
    except (KeyError, TypeError, ValueError):
        return None


def old_automatic(rows: list[Any], in_use: set[str]) -> list[Any]:
    """Automatic checks that may go. Rows are newest first."""
    mine = [r for r in rows if (r.result_json or {}).get("made_by") == MADE_BY and check_day(r)]
    first_of_season = {season(check_day(r)): r.id for r in mine}  # the last one written per season is its earliest
    return [r for r in mine[KEEP_NEWEST:] if r.id not in in_use and r.id not in first_of_season.values()]


def clean_up(region_id: str) -> int:
    cases = database.encroachment_cases.c
    with database.engine.connect() as conn:
        in_use = {i for (i,) in conn.execute(select(cases.analysis_id).where(cases.analysis_id.is_not(None)))}
    in_use |= {p.name.removesuffix("-mndwi-calibration.json") for p in settings.RESULTS_DIR.glob("*-mndwi-calibration.json")}
    old = old_automatic(saved_checks(region_id), in_use)
    for r in old:
        with database.engine.begin() as conn:
            conn.execute(database.analyses.delete().where(database.analyses.c.id == r.id))
        for path in (settings.RESULTS_DIR / f"{r.id}.tif", *ml_classifier.ML_CACHE_DIR.glob(f"{r.id}_*.json")):
            path.unlink(missing_ok=True)
    return len(old)


def refresh_place(region: dict[str, Any], today: date, dry: bool = False) -> str:
    days = [d for d in map(check_day, saved_checks(region["id"])) if d]
    pair = pick_pair(region, today, max(days, default=None))
    if isinstance(pair, str):
        return pair
    before, after = pair
    text = f"{picture_day(before)} -> {picture_day(after)}"
    if dry:
        return f"would compare {text}"
    analysis_id = str(uuid4())
    request = {"before": {"collection": S2, "id": before["id"]}, "after": {"collection": S2, "id": after["id"]}}
    try:
        analysis.run_analysis_and_persist(analysis_id, region["id"], region, request, made_by=MADE_BY)
    except Exception:
        (settings.RESULTS_DIR / f"{analysis_id}.tif").unlink(missing_ok=True)  # no half-saved picture left behind
        raise
    try:  # the AI land map, as after a check run by hand; the check is still good without it
        ml_classifier.predict_analysis(analysis_id=analysis_id, region_id=region["id"],
                                       raster_path=settings.RESULTS_DIR / f"{analysis_id}.tif", min_probability=0.55, engine="auto")
    except Exception as exc:  # noqa: BLE001
        print(f"  {region['id']}: AI land map skipped ({type(exc).__name__})", flush=True)
    removed = clean_up(region["id"])
    return f"compared {text}" + (f", removed {removed} old automatic" if removed else "")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", action="append", help="Only this place id (can be given more than once).")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    places = [p for p in database.watched_places().values() if not args.region or p["id"] in args.region]
    if not places:
        print("No such place")
        return 1
    failed = []
    for place in places:
        t0 = time.time()
        for attempt in (1, 2):  # the free picture service drops a connection now and then
            try:
                note = refresh_place(place, date.today(), args.dry_run)
                break
            except Exception as exc:  # noqa: BLE001 - one place must not stop the rest
                note = f"FAILED {type(exc).__name__}: {str(exc)[:200]}"
                if attempt == 2:
                    failed.append(place["id"])
        print(f"{place['id']}: {note} ({time.time() - t0:.0f} s)", flush=True)
    print(f"{len(places)} places, {len(failed)} failed", flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
