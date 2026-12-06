"""Dry-season majority-vote water masks for any erosion site, readable by the erosion backtests.

For each season year Y: every usable Landsat scene from 1 Nov Y to the end of February Y+1 (Landsat 7 after its
2003 scan-line failure only if nothing else exists), water = MNDWI >= the app's threshold, and a pixel is water if
it is water in more than half of its valid looks (>= 2 looks, else nodata). Written on the site's existing mask grid.

Output (same layout as the single-image masks, so scripts/backtest_jamuna_long.read_scenes can read it):
  <mask-root>/<site>_seasonal/<Y>-12-15_water.tif   and   <mask-root>/<site>_seasonal.json

  python scripts/build_seasonal_composites.py --site sariakandi --years 2012-2025
  python scripts/build_seasonal_composites.py --site chandpur_meghna --grid-root .data/reference/river_erosion_s2 --mask-root .data/reference/river_long_masks
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402

MIN_COVERAGE = 0.5


WINDOW = ("11-01", "02-28")  # (start in year Y, end in Y+1)
SUFFIX = "_seasonal"


def season_items(stac, bbox, year: int) -> list:
    items = list(stac.search(collections=["landsat-c2-l2"], bbox=bbox, datetime=f"{year}-{WINDOW[0]}/{year + 1}-{WINDOW[1]}",
                             query={"eo:cloud_cover": {"lt": 40}}, max_items=60).items())
    slc = lambda it: it.properties.get("platform") == "landsat-7" and it.datetime.date() >= date(2003, 5, 31)
    good = [it for it in items if not slc(it)]
    return sorted(good if len(good) >= 2 else items, key=lambda it: it.datetime)


def build(site: str, bbox: list[float], years: list[int], grid: dict, out_root: Path) -> dict:
    stac = catalog.catalog()
    thr = float(settings.MNDWI_WATER_THRESHOLD)
    folder = out_root / f"{site}{SUFFIX}"
    manifest_path = out_root / f"{site}{SUFFIX}.json"
    records = {}
    if manifest_path.is_file():
        records = {int(r["year"]): r for r in json.loads(manifest_path.read_text(encoding="utf-8"))["observations"]}
    for year in years:
        if year in records:
            continue
        water_n = np.zeros((grid["height"], grid["width"]), np.uint16)
        valid_n = np.zeros_like(water_n)
        used = []
        for it in season_items(stac, bbox, year):
            try:
                stack, _ = analysis._read_optical(it, grid)
                idx = processing.optical_indices(stack)
            except Exception as exc:
                print(f"  {site} {year} {it.id}: read failed ({type(exc).__name__})", flush=True)
                continue
            valid = idx["valid"]
            if float(valid.mean()) < MIN_COVERAGE:
                continue
            water_n += valid & (idx["mndwi"] >= thr)
            valid_n += valid
            used.append(it.datetime.date().isoformat())
        if not used:
            print(f"  {site} {year}: no usable scenes", flush=True)
            continue
        codes = np.zeros(water_n.shape, np.uint8)
        ok = valid_n >= 2
        codes[ok & (water_n * 2 <= valid_n)] = 1
        codes[ok & (water_n * 2 > valid_n)] = 2
        d = f"{year}-12-15"
        bl.write_mask(folder / f"{d}_water.tif", codes, grid["profile"])
        records[year] = {"year": year, "season": "post_monsoon", "date": d, "scene_id": f"composite of {len(used)}",
                         "source": "landsat-composite", "scenes": used, "valid_coverage_pct": round(float(ok.mean()) * 100, 1)}
        print(f"  {site} {year}: composite of {len(used)} scenes, coverage {records[year]['valid_coverage_pct']}%", flush=True)
        obs = sorted(records.values(), key=lambda r: r["year"])
        manifest_path.write_text(json.dumps({"region_id": f"{site}{SUFFIX}", "updated_at_utc": datetime.now(timezone.utc).isoformat(),
                                             "observation_count": len(obs), "observations": obs}, indent=1), encoding="utf-8")
    return records


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", required=True)
    ap.add_argument("--years", default="2012-2025", help="Range like 2012-2025 or a comma list.")
    ap.add_argument("--grid-root", type=Path, default=settings.DATA_DIR / "reference" / "sentinel2_multiyr",
                    help="Folder with the site's Sentinel-2 manifest (defines the grid).")
    ap.add_argument("--mask-root", type=Path, default=settings.DATA_DIR / "reference" / "jamuna_long_masks")
    ap.add_argument("--window", default="11-01,02-28", help="Scene window MM-DD (year Y),MM-DD (year Y+1).")
    ap.add_argument("--suffix", default="_seasonal", help="Output name suffix, e.g. _decjan.")
    args = ap.parse_args()
    global WINDOW, SUFFIX
    WINDOW, SUFFIX = tuple(args.window.split(",")), args.suffix
    years = (list(range(int(args.years.split("-")[0]), int(args.years.split("-")[1]) + 1)) if "-" in args.years
             else [int(y) for y in args.years.split(",")])
    bl.S2_DIR = args.grid_root
    grid = bl.reference_grid(args.site)
    if args.site in settings.REGIONS:
        bbox = list(settings.REGIONS[args.site]["bbox"])
    else:
        import build_river_erosion_masks as brm
        bbox = list(brm.SITES[args.site]["bbox"])
    build(args.site, bbox, years, grid, args.mask_root)


if __name__ == "__main__":
    main()
