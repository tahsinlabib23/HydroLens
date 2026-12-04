"""Backfill one post-monsoon Landsat water mask per year (1988-2017) for the Jamuna pilots.

Each mask is written on exactly the same 10 m grid as the pilot's Sentinel-2 seasonal
masks (.data/reference/sentinel2_multiyr/<pilot>/), so the bankline transects line up.
Landsat 5/7/8 Collection 2 Level-2 from Planetary Computer (no account needed); the scene
closest to December 15 (within 45 days) with enough clear pixels is used, preferring
Landsat 5/8 over Landsat 7 after its 2003 scan-line failure. Water = MNDWI >= the app's
threshold (30 m data resampled to the 10 m grid).

The output folder also gets copies of the 2018-2026 Sentinel-2 post-monsoon masks and one
manifest, so scripts/backtest_jamuna_long.py reads a single 1988-2026 series.

Output: .data/reference/jamuna_long_masks/<pilot>.json and <pilot>/<date>_water.tif
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402

S2_DIR = settings.DATA_DIR / "reference" / "sentinel2_multiyr"
OUT_DIR = settings.DATA_DIR / "reference" / "jamuna_long_masks"
PILOTS = ("sariakandi", "kazipur")
MIN_COVERAGE = 0.6


def reference_grid(pilot: str) -> dict:
    manifest = json.loads((S2_DIR / f"{pilot}.json").read_text(encoding="utf-8"))
    for rec in manifest["observations"]:
        path = S2_DIR / pilot / f"{rec['date']}_water.tif"
        if path.is_file():
            with rasterio.open(path) as src:
                return {"crs": src.crs.to_string(), "transform": src.transform, "width": src.width,
                        "height": src.height, "pixel_area_m2": abs(src.transform.a * src.transform.e),
                        "profile": src.profile}
    raise SystemExit(f"No Sentinel-2 mask found for {pilot} to copy the grid from.")


def write_mask(path: Path, codes: np.ndarray, profile: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    prof = {**profile, "count": 1, "dtype": "uint8", "nodata": 0, "compress": "DEFLATE"}
    tmp = path.with_suffix(".tif.tmp")
    with rasterio.open(tmp, "w", **prof) as dst:
        dst.write(codes.astype(np.uint8), 1)
    tmp.replace(path)


def backfill(pilot: str, years: range) -> list[dict]:
    region = settings.REGIONS[pilot]
    grid = reference_grid(pilot)
    stac = catalog.catalog()
    thresh = float(settings.MNDWI_WATER_THRESHOLD)
    manifest_path = OUT_DIR / f"{pilot}.json"
    records = {}
    if manifest_path.is_file():
        records = {r["date"]: r for r in json.loads(manifest_path.read_text(encoding="utf-8"))["observations"]}
    done_years = {int(r["year"]) for r in records.values() if r.get("source") == "landsat"}
    for year in years:
        if year in done_years:
            continue
        target = date(year, 12, 15)
        window = f"{(target - timedelta(days=45)).isoformat()}/{(target + timedelta(days=45)).isoformat()}"
        try:
            items = list(stac.search(collections=["landsat-c2-l2"], bbox=region["bbox"], datetime=window,
                                     query={"eo:cloud_cover": {"lt": 40}}, max_items=20).items())
        except Exception as exc:
            print(f"  {pilot} {year}: search failed ({type(exc).__name__})", flush=True)
            continue

        def rank(it):
            d = it.datetime.date()
            slc_off = it.properties.get("platform") == "landsat-7" and d >= date(2003, 5, 31)
            return (slc_off, abs((d - target).days) // 8, float(it.properties.get("eo:cloud_cover", 100)))

        chosen = None
        for it in sorted(items, key=rank)[:4]:
            try:
                stack, _ = analysis._read_optical(it, grid)
                idx = processing.optical_indices(stack)
            except Exception as exc:
                print(f"  {pilot} {year} {it.id}: read failed ({type(exc).__name__})", flush=True)
                continue
            valid = idx["valid"]
            cov = float(valid.mean())
            if cov < MIN_COVERAGE:
                continue
            water = valid & (idx["mndwi"] >= thresh)
            codes = np.zeros((grid["height"], grid["width"]), dtype=np.uint8)
            codes[valid & ~water] = 1
            codes[water] = 2
            d = it.datetime.date().isoformat()
            write_mask(OUT_DIR / pilot / f"{d}_water.tif", codes, grid["profile"])
            chosen = {"year": year, "season": "post_monsoon", "date": d, "scene_id": it.id, "source": "landsat",
                      "platform": it.properties.get("platform"), "valid_coverage_pct": round(cov * 100, 1),
                      "cloud_cover_pct": round(float(it.properties.get("eo:cloud_cover", 0)), 1)}
            break
        if chosen:
            records[chosen["date"]] = chosen
            print(f"  {pilot} {year}: {chosen['date']} {chosen['platform']} cov={chosen['valid_coverage_pct']}%", flush=True)
        else:
            print(f"  {pilot} {year}: no usable scene", flush=True)
        _save(manifest_path, pilot, records)

    # add the Sentinel-2 post-monsoon masks (same grid) so the series runs to 2026
    s2 = json.loads((S2_DIR / f"{pilot}.json").read_text(encoding="utf-8"))
    for rec in s2["observations"]:
        src = S2_DIR / pilot / f"{rec['date']}_water.tif"
        if rec.get("season") != "post_monsoon" or not src.is_file():
            continue
        dst = OUT_DIR / pilot / src.name
        if not dst.is_file():
            shutil.copy2(src, dst)
        records[rec["date"]] = {"year": rec["year"], "season": "post_monsoon", "date": rec["date"],
                                "scene_id": rec["scene_id"], "source": "sentinel-2"}
    _save(manifest_path, pilot, records)
    return list(records.values())


def _save(path: Path, pilot: str, records: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    obs = sorted(records.values(), key=lambda r: r["date"])
    path.write_text(json.dumps({"region_id": pilot, "updated_at_utc": datetime.now(timezone.utc).isoformat(),
                                "observation_count": len(obs), "observations": obs}, indent=1), encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region-id", action="append", choices=PILOTS)
    ap.add_argument("--start-year", type=int, default=1988)
    ap.add_argument("--end-year", type=int, default=2017)
    args = ap.parse_args()
    for pilot in args.region_id or PILOTS:
        recs = backfill(pilot, range(args.start_year, args.end_year + 1))
        print(f"{pilot}: {len(recs)} post-monsoon masks -> {OUT_DIR / pilot}", flush=True)


if __name__ == "__main__":
    main()
