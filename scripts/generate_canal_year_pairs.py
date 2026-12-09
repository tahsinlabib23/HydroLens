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
# Extra canal sites used only to train/test the canal model (not dashboard pilots).
# Centres are on named OSM khals that do not overlap the five pilots.
TRAINING_SITES = {
    "purbachal_canal": (23.831, 90.450, "Purbachal Expressway Canal · Dhaka (training site)"),
    "dnd_canal": (23.700, 90.480, "DND Canal · Demra (training site)"),
    "dholai_shuvadda": (23.700, 90.413, "Dholai / Shuvadda khals · Old Dhaka (training site)"),
    "madari_khal": (22.463, 91.847, "Madari Khal · Chattogram (training site)"),
    # Added Dec 2026: densest mapped canal clusters (OSM canal >= 5 km within ~2.5 km) near each city,
    # >= 5 km from every other canal site, so unseen-site accuracy is measured on more places.
    "mirpur_turag": (23.872, 90.360, "Mirpur / Turag canals · Dhaka (training site)"),
    "keraniganj": (23.670, 90.360, "Keraniganj canals · Dhaka (training site)"),
    "siddhirganj": (23.648, 90.495, "Siddhirganj canals · Narayanganj (training site)"),
    "munshiganj_north": (23.512, 90.540, "North Munshiganj canals (training site)"),
    "savar_canal": (23.962, 90.248, "Savar canals (training site)"),
    "khulna_city": (22.793, 89.550, "Khulna city canals (training site)"),
    "sylhet_north": (24.953, 91.845, "North Sylhet canals (training site)"),
    "barishal_city": (22.770, 90.427, "Barishal canals (training site)"),
    "cumilla_city": (23.422, 91.170, "Cumilla canals (training site)"),
    "jashore_west": (23.197, 89.100, "West Jashore canals (training site)"),
    "bogura_paschim": (24.817, 89.370, "Bogura Paschim Khal (training site)"),
    "mymensingh_south": (24.682, 90.427, "South Mymensingh canals (training site)"),
    # Added for 30+ city/town generalization (Dec 2026)
    "gazipur_tongi": (23.895, 90.402, "Tongi Khal / Gazipur canals (training site)"),
    "gazipur_joydebpur": (23.998, 90.420, "Joydebpur / Gazipur canals (training site)"),
    "sonargaon_khal": (23.655, 90.605, "Sonargaon canals · Narayanganj (training site)"),
    "rajshahi_city": (24.374, 88.604, "Rajshahi city canals (training site)"),
    "rangpur_shyamasundari": (25.746, 89.250, "Shyamasundari Canal · Rangpur (training site)"),
    "dinajpur_city": (25.627, 88.633, "Dinajpur Ghagra Khal (training site)"),
    "faridpur_kumar": (23.606, 89.840, "Kumar River / Faridpur town canals (training site)"),
    "tangail_louhajang": (24.251, 89.917, "Louhajang Canal · Tangail (training site)"),
    "brahmanbaria_titas": (23.960, 91.112, "Brahmanbaria Titas town khals (training site)"),
    "noakhali_maijdee": (22.870, 91.097, "Noakhali Khal · Maijdee (training site)"),
    "feni_city": (23.015, 91.397, "Feni town khals (training site)"),
    "pabna_ichamati": (24.006, 89.240, "Ichamati Canal · Pabna (training site)"),
}
TRAINING_FILE = settings.DATA_DIR / "research" / "canal_fill_eval" / "training_sites.json"
SCENE_DIR = settings.DATA_DIR / "research" / "canal_fill_eval" / "training_site_scenes"


def register_training_sites(only: list[str] | None = None) -> dict[str, str]:
    """Create (or reuse) a canalwatch region row per training site; returns name -> region id."""
    from canalwatchai.anywhere_scan import register_dynamic_region
    ids = json.loads(TRAINING_FILE.read_text(encoding="utf-8")) if TRAINING_FILE.is_file() else {}
    for name, (lat, lon, label) in TRAINING_SITES.items():
        if name not in ids:
            region, _ = register_dynamic_region(lat, lon, radius_km=2.5, custom_name=label, module_override="canalwatch")
            ids[name] = region["id"]
    mark_training_sites(list(ids.values()))
    TRAINING_FILE.parent.mkdir(parents=True, exist_ok=True)
    TRAINING_FILE.write_text(json.dumps(ids, indent=1), encoding="utf-8")
    return {k: v for k, v in ids.items() if not only or k in only}


def mark_training_sites(region_ids: list[str]) -> None:
    """Tag the rows so the dashboard's region list hides them (they are not monitoring pilots)."""
    from canalwatchai.database import regions
    with engine.begin() as conn:
        conn.execute(regions.update().where(regions.c.id.in_(region_ids)).values(aoi_source="canal_model_training_site"))


def build_scene_list(region_id: str, bbox: list[float]) -> Path:
    """Least-cloudy Sentinel-2 scene per (year, season) for a training site, same slots as the pilots."""
    from canalwatchai import catalog
    path = SCENE_DIR / f"{region_id}.json"
    if path.is_file():
        return path
    stac = catalog.catalog()
    obs = []
    for year in range(2018, 2027):
        for season, start, end in (("dry", "01-01", "04-30"), ("post_monsoon", "10-01", "12-31")):
            try:
                items = list(stac.search(collections=[COLLECTION], bbox=bbox, datetime=f"{year}-{start}/{year}-{end}",
                                         query={"eo:cloud_cover": {"lt": 25}}, max_items=10).items())
            except Exception:
                continue
            items = [i for i in items if i.bbox and i.bbox[0] <= bbox[0] and i.bbox[2] >= bbox[2]
                     and i.bbox[1] <= bbox[1] and i.bbox[3] >= bbox[3]] or items
            if not items:
                continue
            best = min(items, key=lambda i: float(i.properties.get("eo:cloud_cover", 100)))
            obs.append({"season": season, "year": year, "date": best.datetime.date().isoformat(), "scene_id": best.id})
    SCENE_DIR.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"region_id": region_id, "observations": obs}, indent=1), encoding="utf-8")
    return path


def planned_pairs(region_id: str, seasons: list[str], path: Path | None = None) -> list[tuple[str, dict, dict]]:
    path = path or settings.DATA_DIR / "reference" / "sentinel2_multiyr" / f"{region_id}.json"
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
    ap.add_argument("--training-sites", action="store_true",
                    help="Run the extra canal training sites instead of the dashboard pilots.")
    ap.add_argument("--training-site", action="append", choices=list(TRAINING_SITES),
                    help="With --training-sites: only these sites (repeatable), e.g. to run sites in parallel.")
    args = ap.parse_args()
    scene_files: dict[str, Path] = {}
    if args.training_sites:
        ids = register_training_sites(args.training_site)
        regions = list(ids.values())
        for rid in regions:
            scene_files[rid] = build_scene_list(rid, get_region(rid)["bbox"])
            print(f"scenes for {rid}: {scene_files[rid]}", flush=True)
    else:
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
        for season, before, after in planned_pairs(region_id, seasons, scene_files.get(region_id)):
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
    out = settings.DATA_DIR / "research" / "canal_fill_eval" / (("year_pairs_batch_training" + ("_" + "_".join(args.training_site) if args.training_site else "") + ".json")
                                                                   if args.training_sites else "year_pairs_batch.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"finished_at_utc": datetime.now(timezone.utc).isoformat(), "runs": summary}, indent=1),
                   encoding="utf-8")
    ok = sum(r["state"] == "complete" for r in summary)
    print(f"done: {ok}/{len(summary)} complete -> {out}", flush=True)


if __name__ == "__main__":
    main()
