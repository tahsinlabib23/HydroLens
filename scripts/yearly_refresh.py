"""HydroLens scheduled refresh: every step checks whether it is due, skips work already done, and never stops the
others. Safe to run as often as weekly (scripts/register_refresh_task.ps1 sets that up).

Steps
  backup     when the last database backup is over 6 days old (scripts/backup_db.py)
  radar      after 15 Nov: Sentinel-1 mid-Oct to mid-Nov radar bankline composites for every river region
             (canalwatchai/radar_bankline.py; skipped when this season's composites exist)
  masks      from 10 Jan: last season's post-monsoon water masks for every erosion reach - Sentinel-2 seasonal masks
             for the Jamuna pilots (+ copy into the long series) and the river reaches (build_river_erosion_masks
             logic); skipped per reach once that season is in its manifest
  erosion    when any reach has a newer mask than the erosion-probability map used: retrain the production U-Net on
             all masks and rebuild the map (scripts/build_erosion_probability.py; falls back to --reuse if training fails)
  ponds      from 1 Dec: look again at every flagged pond spot in September-November images
             (scripts/recheck_pond_spots.py; skipped once every spot has this season's check)
  river_map  from 24 Dec: redraw the map background's rivers from November-December images
             (scripts/build_river_map.py; skipped once the installed file shows this season)
  compare    November to May: a new satellite comparison for each watched place that has a newer clear picture
             (scripts/refresh_comparisons.py; also removes its own old comparisons, never ones people ran)
  scoring    always: issue today's forecasts and score past ones (scripts/score_forecast_log.py --issue)

  python scripts/yearly_refresh.py              run what's due
  python scripts/yearly_refresh.py --dry-run    only report what would run
  python scripts/yearly_refresh.py --only masks --force

Log: .data/refresh/refresh.log   status: .data/refresh/status.json
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings  # noqa: E402

PY = sys.executable
OUT = settings.DATA_DIR / "refresh"
LOG = OUT / "refresh.log"
STATUS = OUT / "status.json"
JAMUNA_PILOTS = ("sariakandi", "kazipur")
RIVER_SITES = (
    "jamuna_sirajganj_hotspots", "chandpur_meghna", "padma_23p62_90p04", "haimchar_meghna", "teesta_26p05_89p11", "padma_rajshahi",
    "jamuna_chilmari", "jamuna_gaibandha", "jamuna_bahadurabad", "jamuna_chouhali", "jamuna_bera",
    "padma_rajbari", "padma_munshiganj", "padma_shariatpur", "meghna_char_bhairabi", "meghna_bhola_east",
    "ganges_hardinge", "ganges_pabna",
)
TIMEOUTS = {"backup": 3600, "river_map": 3 * 3600, "radar": 3600, "masks": 4 * 3600, "erosion": 2 * 3600, "ponds": 3600, "compare": 2 * 3600,
            "scoring": 3600}


def log(msg: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    line = f"{datetime.now().isoformat(timespec='seconds')} {msg}"
    print(line, flush=True)
    with LOG.open("a", encoding="utf-8") as fh:
        fh.write(line + "\n")


def run(cmd: list[str], timeout: int) -> tuple[bool, str]:
    """Run a step in its own process; never raises."""
    try:
        p = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=timeout, encoding="utf-8", errors="replace")
        tail = "\n".join((p.stdout + p.stderr).strip().splitlines()[-8:])
        return p.returncode == 0, tail
    except subprocess.TimeoutExpired:
        return False, f"timed out after {timeout // 60} min"
    except Exception as exc:  # noqa: BLE001
        return False, f"{type(exc).__name__}: {exc}"


def mask_season(today: date) -> int | None:
    """Season whose post-monsoon masks should exist now: last year's, from 10 January to 30 September."""
    if (today.month == 1 and today.day < 10) or today.month >= 10:
        return None
    return today.year - 1


def manifest_years(path: Path) -> set[int]:
    try:
        return {int(o["year"]) for o in json.loads(path.read_text(encoding="utf-8"))["observations"]
                if o.get("season", "post_monsoon") == "post_monsoon"}
    except Exception:
        return set()


def latest_mask_years() -> dict[str, int]:
    out = {}
    for s in JAMUNA_PILOTS:
        out[s] = max(manifest_years(settings.DATA_DIR / "reference" / "jamuna_long_masks" / f"{s}.json") or {0})
    for s in RIVER_SITES:
        out[s] = max(manifest_years(settings.DATA_DIR / "reference" / "river_long_masks" / f"{s}.json") or {0})
    return out


def step_backup(today: date, force: bool, dry: bool) -> dict:
    from canalwatchai import ops_health
    last = ops_health.last_backup()
    if last and not force and datetime.now(timezone.utc) - datetime.fromisoformat(last["at"]) < timedelta(days=6):
        return {"status": "up_to_date", "last": last["at"]}
    if dry:
        return {"status": "would_run", "last": last and last["at"]}
    ok, tail = run([PY, "-u", "scripts/backup_db.py"], TIMEOUTS["backup"])
    return {"status": "ok" if ok else "failed", "detail": tail}


def step_radar(today: date, force: bool, dry: bool) -> dict:
    from canalwatchai import radar_bankline
    year = radar_bankline.season_year(today)
    regions = [
        r for r, v in settings.REGIONS.items()
        if v.get("module") == "charlife" and v.get("aoi_source") != "northeast_flash_flood_pilot"
        and v.get("bank_edge") != "active_belt"
    ]
    missing = [r for r in regions if radar_bankline.load_composite(r, year) is None]
    if not missing and not force:
        return {"status": "up_to_date", "season": year}
    if dry:
        return {"status": "would_run", "season": year, "regions": missing}
    ok, tail = run([PY, "-u", "scripts/build_radar_banklines.py", "--year", str(year)], TIMEOUTS["radar"])
    return {"status": "ok" if ok else "failed", "season": year, "regions": missing, "detail": tail}


MASKS_CODE = r"""
import sys
sys.path[:0] = ['.', 'scripts']
from canalwatchai import settings
import backfill_sentinel2_multiyr as bs2, backfill_landsat_jamuna as bl, build_river_erosion_masks as brm
season, kind, site = int(sys.argv[1]), sys.argv[2], sys.argv[3]
bs2.YEARS = list(range(2018, season + 1))
if kind == 'pilot':
    bs2.backfill_pilot(site, settings.REGIONS[site])
    bl.backfill(site, range(0))                       # copies the new Sentinel-2 post-monsoon masks into the long series
else:
    bs2.OUT_DIR = brm.S2_DIR
    bs2.SEASONS = (("post_monsoon", "10-01", "12-31"),)
    bl.S2_DIR, bl.OUT_DIR = brm.S2_DIR, brm.LONG_DIR
    cfg = {k: v for k, v in brm.SITES[site].items() if k != 'transpose'}
    settings.REGIONS[site] = cfg
    bs2.backfill_pilot(site, cfg)
    bl.backfill(site, range(0))
print('done', site, season)
"""


def step_masks(today: date, force: bool, dry: bool) -> dict:
    season = mask_season(today)
    if season is None and not force:
        return {"status": "not_due", "note": "post-monsoon masks are built from 10 January to 30 September"}
    season = season or today.year - 1
    have = latest_mask_years()
    todo = [s for s, y in have.items() if y < season] if not force else list(have)
    if not todo:
        return {"status": "up_to_date", "season": season}
    if dry:
        return {"status": "would_run", "season": season, "sites": todo}
    results = {}
    for site in todo:
        kind = "pilot" if site in JAMUNA_PILOTS else "reach"
        ok, tail = run([PY, "-u", "-c", MASKS_CODE, str(season), kind, site], TIMEOUTS["masks"])
        got = latest_mask_years().get(site, 0) >= season
        results[site] = "added" if got else ("no_clear_scene_yet" if ok else f"failed: {tail[-300:]}")
    if results.get("teesta_26p05_89p11") == "added":  # the Teesta app region uses active-belt masks built from these scenes
        ok, tail = run([PY, "-u", "scripts/build_teesta_active_belt.py"], TIMEOUTS["masks"])
        results["teesta_dalia (active belt)"] = "rebuilt" if ok else f"failed: {tail[-300:]}"
    failed = [s for s, r in results.items() if r.startswith("failed")]
    return {"status": "failed" if failed else "ok", "season": season, "sites": results}


def step_erosion(today: date, force: bool, dry: bool) -> dict:
    path = settings.DATA_DIR / "reference" / "erosion_probability" / "erosion_probability.geojson"
    try:
        sites = json.loads(path.read_text(encoding="utf-8"))["metadata"]["sites"]
        used = {s: max(v["based_on"]) for s, v in sites.items()}
    except Exception:
        used = {}
    have = latest_mask_years()
    newer = [s for s in used if have.get(s, 0) > used[s]] if used else ["(no map yet)"]
    if not newer and not force:
        return {"status": "up_to_date"}
    if dry:
        return {"status": "would_run", "newer_masks": newer}
    # new masks arrive once a year, so retrain the production U-Net on them (about 25 min) instead of reusing it
    ok, tail = run([PY, "-u", "scripts/build_erosion_probability.py"], TIMEOUTS["erosion"])
    if not ok:  # fall back to the saved model so the map still updates
        ok, tail = run([PY, "-u", "scripts/build_erosion_probability.py", "--reuse"], TIMEOUTS["erosion"])
    if ok:  # the bank-risk strips read the new probability rasters and masks
        # score last season's frozen strip forecasts on the new masks first, then freeze this season's
        ok_s, tail_s = run([PY, "-u", "scripts/score_bank_forecasts.py"], TIMEOUTS["erosion"])
        tail = f"{tail}\nbank-forecast scoring: {'ok' if ok_s else 'failed'} {tail_s[-300:]}"
        # OSM protection structures shown on the strips (about 30 s; the strips still build if it fails)
        ok_p, tail_p = run([PY, "-u", "scripts/build_bank_protection.py"], TIMEOUTS["erosion"])
        tail = f"{tail}\nOSM bank protection: {'ok' if ok_p else 'failed'} {tail_p[-200:]}"
        ok_r, tail_r = run([PY, "-u", "scripts/build_bank_risk_strips.py"], TIMEOUTS["erosion"])
        tail = f"{tail}\nbank-risk strips: {'ok' if ok_r else 'failed'} {tail_r[-300:]}"
        ok = ok and ok_s and ok_r
    return {"status": "ok" if ok else "failed", "newer_masks": newer, "detail": tail}


def step_ponds(today: date, force: bool, dry: bool) -> dict:
    from canalwatchai import pond_spots
    season = pond_spots.due_season(today)
    due = [f.stem for f in sorted((settings.DATA_DIR / "research" / "pond_loss").glob("*.geojson"))
           if pond_spots.needs_recheck(json.loads(f.read_text(encoding="utf-8")), season)]
    if not due:
        return {"status": "up_to_date", "season": season}
    if dry:
        return {"status": "would_run", "season": season, "sites": due}
    ok, tail = run([PY, "-u", "scripts/recheck_pond_spots.py", "--season", str(season)], TIMEOUTS["ponds"])
    return {"status": "ok" if ok else "failed", "season": season, "sites": due, "detail": tail}


def river_map_season(today: date) -> int:
    """Latest year whose river images (14 November to 23 December) have all been taken."""
    return today.year if (today.month, today.day) >= (12, 24) else today.year - 1


def step_river_map(today: date, force: bool, dry: bool) -> dict:
    from canalwatchai import ops_health
    season = river_map_season(today)
    if (ops_health.river_map_year() or 0) >= season and not force:
        return {"status": "up_to_date", "season": season}
    if not ops_health.map_file("bangladesh.pmtiles").is_file():
        return {"status": "not_due", "season": season, "note": "needs the street map first (scripts/build_bd_basemap.py)"}
    if dry:
        return {"status": "would_run", "season": season}
    # images already read are kept, so a run that was cut short carries on next time
    ok, tail = run([PY, "-u", "scripts/build_river_map.py", "--around", f"{season}-11-29"], TIMEOUTS["river_map"])
    return {"status": "ok" if ok else "failed", "season": season, "detail": tail}


def step_compare(today: date, force: bool, dry: bool) -> dict:
    if 6 <= today.month <= 10 and not force:
        return {"status": "not_due", "note": "comparisons are made from November to May; flood levels hide the changes in between"}
    if dry:
        return {"status": "would_run"}
    ok, tail = run([PY, "-u", "scripts/refresh_comparisons.py"], TIMEOUTS["compare"])
    return {"status": "ok" if ok else "failed", "detail": tail}


def step_scoring(today: date, force: bool, dry: bool) -> dict:
    if dry:
        return {"status": "would_run"}
    ok, tail = run([PY, "-u", "scripts/score_forecast_log.py", "--issue"], TIMEOUTS["scoring"])
    return {"status": "ok" if ok else "failed", "detail": tail}


STEPS = {"backup": step_backup, "radar": step_radar, "masks": step_masks, "erosion": step_erosion, "ponds": step_ponds,
         "river_map": step_river_map, "compare": step_compare, "scoring": step_scoring}


def save_status(status: dict) -> None:
    """Keep the last result of steps this run did not touch (--only)."""
    try:
        old = json.loads(STATUS.read_text(encoding="utf-8"))
        kept = {n: {"at": old["run_at"], **s} for n, s in old["steps"].items() if n in STEPS}
    except (OSError, ValueError, KeyError, AttributeError, TypeError):
        kept = {}
    steps = {**kept, **{n: {**s, "at": status["run_at"]} for n, s in status["steps"].items()}}
    STATUS.write_text(json.dumps({**status, "steps": steps}, indent=1), encoding="utf-8")


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", choices=list(STEPS), action="append")
    ap.add_argument("--force", action="store_true", help="Run the chosen steps even if they look up to date.")
    ap.add_argument("--today", help="Pretend today is YYYY-MM-DD (testing).")
    return ap.parse_args()


def main(args: argparse.Namespace | None = None) -> None:
    args = args or parse_args()
    today = date.fromisoformat(args.today) if args.today else date.today()
    status = {"run_at": datetime.now(timezone.utc).isoformat(), "today": today.isoformat(), "dry_run": args.dry_run, "steps": {}}
    log(f"refresh start (today={today}, dry_run={args.dry_run})")
    for name in args.only or list(STEPS):  # masks before erosion, so a new mask is used the same run
        t0 = time.time()
        try:
            res = STEPS[name](today, args.force, args.dry_run)
        except Exception as exc:  # noqa: BLE001 - one broken step must not stop the rest
            res = {"status": "failed", "detail": f"{type(exc).__name__}: {exc}"}
        res["minutes"] = round((time.time() - t0) / 60, 1)
        status["steps"][name] = res
        log(f"  {name}: {res['status']} {json.dumps({k: v for k, v in res.items() if k not in ('status', 'detail')})}")
        if res.get("status") == "failed" and res.get("detail"):
            log(f"    detail: {str(res['detail'])[-500:]}")
    if not args.dry_run:
        save_status(status)
    failed = any(step["status"] == "failed" for step in status["steps"].values())
    log("refresh failed" if failed else "refresh finished")
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    from canalwatchai.refresh_status import track_run
    args = parse_args()  # before the run is recorded, so --help or a typing mistake is not saved as a failed run
    # a hand-run single step must not look like the weekly run
    with track_run("preview" if args.dry_run else "manual" if args.only or args.today else "weekly"):
        main(args)
