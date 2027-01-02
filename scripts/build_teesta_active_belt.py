"""Build Teesta active-belt masks (water + bare sand connected to the river) for the bank backtests.

The dry-season Teesta is a narrow channel in a wide sand bed, so the open-water edge gives too few
transects (7). Here the "bank" is the edge of the active belt: open water plus unvegetated sand that
touches it, against vegetated or cropped land.

Uses the same 37 post-monsoon scenes as river_long_masks/teesta_26p05_89p11.json (Landsat 1988-2017,
Sentinel-2 2018-2026) on the same 10 m grid. Index layers are cached once per scene, so thresholds can be
changed with --rebuild-masks without re-reading imagery.

Output (same format as the water masks, code 2 = active belt, 1 = other valid land, 0 = no data):
  .data/reference/river_long_masks/teesta_dalia/<date>_water.tif and teesta_dalia.json
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402

SITE = "teesta_26p05_89p11"
OUT_NAME = "teesta_dalia"  # app region id = mask folder name
LONG_DIR = settings.DATA_DIR / "reference" / "river_long_masks"
S2_DIR = settings.DATA_DIR / "reference" / "river_erosion_s2"
CACHE = settings.DATA_DIR / "cache" / "teesta_belt"

NDVI_BARE_MAX = 0.20      # sand / bare bar: little vegetation
MNDWI_THRESH = float(settings.MNDWI_WATER_THRESHOLD)
MIN_COMPONENT_PX = 2000   # 0.2 km2: drop isolated bare fields not linked to the river
MAX_HISTORY_WATER_PCT = 15.0  # typical dry-season water is 1-8% of the box
HISTORY_YEARS = 10        # bare land must have been water at least once in this many earlier years


def _item(stac, rec: dict):
    coll = "landsat-c2-l2" if rec.get("source") == "landsat" else "sentinel-2-l2a"
    items = list(stac.search(collections=[coll], ids=[rec["scene_id"]], max_items=1).items())
    return items[0] if items else None


def cache_indices(rec: dict, grid: dict, stac) -> Path | None:
    out = CACHE / f"{rec['date']}.npz"
    if out.is_file():
        return out
    it = _item(stac, rec)
    if it is None:
        print(f"  {rec['date']}: scene {rec['scene_id']} not found", flush=True)
        return None
    stack, _ = analysis._read_optical(it, grid)
    idx = processing.optical_indices(stack)
    CACHE.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, **{k: idx[k].astype(np.float16) for k in ("mndwi", "ndvi", "bsi")},
                        valid=idx["valid"].astype(np.uint8))
    return out


def water_of(npz: Path) -> np.ndarray:
    d = np.load(npz)
    return d["valid"].astype(bool) & (d["mndwi"].astype(np.float32) >= MNDWI_THRESH)


def belt_mask(npz: Path, ever_water: np.ndarray | None = None) -> tuple[np.ndarray, dict]:
    """ever_water: pixels that were water in any earlier scene of the last HISTORY_YEARS (no look-ahead).
    Bare land counts as belt only there, so harvested December fields away from the river are excluded."""
    d = np.load(npz)
    valid = d["valid"].astype(bool)
    mndwi, ndvi = d["mndwi"].astype(np.float32), d["ndvi"].astype(np.float32)
    water = valid & (mndwi >= MNDWI_THRESH)
    bare = valid & ~water & (ndvi < NDVI_BARE_MAX)
    if ever_water is not None:
        bare &= ndimage.binary_dilation(ever_water, iterations=3)
    # closing only bridges small gaps; OR with the raw mask so it never removes pixels at the image border
    cand = (ndimage.binary_closing(water | bare, structure=np.ones((3, 3)), iterations=2) | water | bare) & valid
    lab, n = ndimage.label(cand)
    keep = np.zeros(n + 1, dtype=bool)
    if n:
        sizes = ndimage.sum(np.ones_like(lab), lab, index=np.arange(n + 1))
        has_water = ndimage.maximum(water, lab, index=np.arange(n + 1)) > 0
        keep = (sizes >= MIN_COMPONENT_PX) & has_water
        keep[0] = False
    belt = keep[lab]
    belt = ndimage.binary_fill_holes(belt) & valid  # vegetated chars inside the belt count as belt
    codes = np.zeros(valid.shape, dtype=np.uint8)
    codes[valid] = 1
    codes[belt] = 2
    stats = {"water_pct": round(float(water[valid].mean() * 100), 1),
             "belt_pct": round(float(belt[valid].mean() * 100), 1)}
    return codes, stats


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--rebuild-masks", action="store_true", help="Only rebuild masks from cached indices.")
    args = ap.parse_args()
    manifest = json.loads((LONG_DIR / f"{SITE}.json").read_text(encoding="utf-8"))
    bl.S2_DIR = S2_DIR
    grid = bl.reference_grid(SITE)
    stac = None if args.rebuild_masks else catalog.catalog()
    records, failed = [], []
    water_hist: list[tuple[int, np.ndarray]] = []
    for rec in sorted(manifest["observations"], key=lambda r: r["date"]):
        npz = CACHE / f"{rec['date']}.npz"
        if not args.rebuild_masks:
            try:
                npz = cache_indices(rec, grid, stac)
            except Exception as exc:  # network / read errors: skip the scene
                print(f"  {rec['date']}: read failed ({type(exc).__name__}: {exc})", flush=True)
                failed.append(rec["date"])
                continue
        if npz is None or not npz.is_file():
            failed.append(rec["date"])
            continue
        y = int(rec["year"])
        prior = [w for yy, w in water_hist if y - HISTORY_YEARS <= yy < y]
        ever = np.logical_or.reduce(prior) if prior else None
        codes, stats = belt_mask(npz, ever)
        stats["history_scenes"] = len(prior)
        if stats["water_pct"] <= MAX_HISTORY_WATER_PCT:  # flood / haze scenes would widen every later belt
            water_hist.append((y, water_of(npz)))
        bl.write_mask(LONG_DIR / OUT_NAME / f"{rec['date']}_water.tif", codes, grid["profile"])
        records.append({**rec, **stats, "mask": "active_belt"})
        print(f"  {rec['date']} {rec.get('source')}: water {stats['water_pct']}% belt {stats['belt_pct']}%", flush=True)
    if failed:  # keep the old list: a series with holes would look finished and not be tried again
        raise SystemExit(f"{len(failed)} scene(s) could not be read ({', '.join(failed)}); run again to retry")
    (LONG_DIR / f"{OUT_NAME}.json").write_text(json.dumps({
        "region_id": OUT_NAME, "source_site": SITE, "updated_at_utc": datetime.now(timezone.utc).isoformat(),
        "definition": f"water (MNDWI>={MNDWI_THRESH}) + bare (NDVI<{NDVI_BARE_MAX}) that was water in an earlier scene "
                      f"of the last {HISTORY_YEARS} years (30 m buffer), connected to water, "
                      f"components >= {MIN_COMPONENT_PX} px, holes filled",
        "observation_count": len(records), "observations": records}, indent=1), encoding="utf-8")
    print(f"{len(records)} belt masks -> {LONG_DIR / OUT_NAME}", flush=True)


if __name__ == "__main__":
    main()
