"""Dry-season composite water masks for Haimchar, and how much land area varies within one season.

The erosion masks use one Landsat scene per year (closest to 15 Dec). Haimchar is tidal with gently
sloping char edges, so a single image can over- or under-state land by several km2. This script takes
every usable Landsat scene from 1 Nov to the end of February for each epoch year, and:
  1. records land area in the Haimchar study area for each scene (within-season spread);
  2. writes a majority composite: a pixel is water if it is water in more than half of the season's
     valid observations (needs >= 2 valid looks, else nodata).

Landsat only (5/7/8/9) so every epoch uses the same sensor family; Landsat 7 after May 2003 is used only
if nothing else is available that season.

Outputs: .data/reference/river_long_masks/haimchar_meghna_seasonal/<year>_composite_water.tif,
         .data/research/haimchar_check/seasonal.json
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402
import compare_haimchar_erosion as ch  # noqa: E402

SITE = "haimchar_meghna"
OUT_MASKS = brm.LONG_DIR / f"{SITE}_seasonal"
OUT_JSON = settings.DATA_DIR / "research" / "haimchar_check" / "seasonal.json"
MIN_AREA_COVERAGE = 0.9  # share of the study area a scene must see clearly to count


def season_scenes(stac, bbox, year: int) -> list:
    window = f"{year}-11-01/{year + 1}-02-28"
    items = list(stac.search(collections=["landsat-c2-l2"], bbox=bbox, datetime=window,
                             query={"eo:cloud_cover": {"lt": 30}}, max_items=60).items())
    def slc_off(it):
        return it.properties.get("platform") == "landsat-7" and it.datetime.date() >= date(2003, 5, 31)
    good = [it for it in items if not slc_off(it)]
    return sorted(good if len(good) >= 2 else items, key=lambda it: it.datetime)


def run(years: list[int]) -> dict:
    bl.S2_DIR = brm.S2_DIR
    grid = bl.reference_grid(SITE)
    area, _, _ = ch.study_area(grid["crs"], grid["transform"], (grid["height"], grid["width"]))
    px_km2 = grid["pixel_area_m2"] / 1e6
    thresh = float(settings.MNDWI_WATER_THRESHOLD)
    stac = catalog.catalog()
    bbox = brm.SITES[SITE]["bbox"]
    out = json.loads(OUT_JSON.read_text(encoding="utf-8")) if OUT_JSON.is_file() else {}
    for year in years:
        if str(year) in out:
            continue
        water_n = np.zeros((grid["height"], grid["width"]), np.uint16)
        valid_n = np.zeros_like(water_n)
        scenes = []
        for it in season_scenes(stac, bbox, year):
            try:
                stack, _ = analysis._read_optical(it, grid)
                idx = processing.optical_indices(stack)
            except Exception as exc:
                print(f"  {year} {it.id}: read failed ({type(exc).__name__})", flush=True)
                continue
            valid = idx["valid"]
            cov = float((valid & area).sum() / area.sum())
            if cov < MIN_AREA_COVERAGE:
                continue
            water = valid & (idx["mndwi"] >= thresh)
            water_n += water
            valid_n += valid
            land = float((valid & ~water & area).sum() * px_km2 / cov)  # scaled to the full study area
            scenes.append({"date": it.datetime.date().isoformat(), "platform": it.properties.get("platform"),
                           "area_coverage": round(cov, 3), "land_km2": round(land, 1)})
            print(f"  {year} {scenes[-1]}", flush=True)
        codes = np.zeros_like(water_n, dtype=np.uint8)
        ok = valid_n >= 2
        codes[ok & (water_n * 2 <= valid_n)] = 1
        codes[ok & (water_n * 2 > valid_n)] = 2
        if scenes:
            bl.write_mask(OUT_MASKS / f"{year}_composite_water.tif", codes, grid["profile"])
        lands = [s["land_km2"] for s in scenes]
        out[str(year)] = {"scenes": scenes, "n": len(scenes),
                          "land_min_km2": min(lands) if lands else None, "land_max_km2": max(lands) if lands else None,
                          "land_sd_km2": round(float(np.std(lands)), 1) if len(lands) > 1 else None,
                          "composite_land_km2": round(float(((codes == 1) & area).sum() * px_km2), 1) if scenes else None,
                          "composite_coverage": round(float(((codes > 0) & area).sum() / area.sum()), 3) if scenes else None}
        OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
        OUT_JSON.write_text(json.dumps(out, indent=1), encoding="utf-8")
        print(f"== {year}: {json.dumps({k: v for k, v in out[str(year)].items() if k != 'scenes'})}", flush=True)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--years", default="1994,1999,2004,2009,2014,2019,2024")
    args = ap.parse_args()
    run([int(y) for y in args.years.split(",")])


if __name__ == "__main__":
    main()
