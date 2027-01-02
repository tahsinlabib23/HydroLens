"""Backfill 2018–2026 seasonal 10 m Sentinel-2 L2A time series across all 5 pilots.

Saves:
  - Per-pilot JSON summaries in .data/reference/sentinel2_multiyr/{region_id}.json
  - Compact uint8 water-mask GeoTIFFs (0=unobserved, 1=land, 2=water) for CharLife pilots
    in .data/reference/sentinel2_multiyr/{region_id}/{date}_water.tif

Resumable: existing (year, season) slots in JSON are skipped unless --overwrite is passed.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402

OUT_DIR = settings.DATA_DIR / "reference" / "sentinel2_multiyr"
YEARS = list(range(2018, 2027))
SEASONS = (
    ("dry", "01-01", "04-30"),
    ("post_monsoon", "10-01", "12-31"),
)


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def _write_water_mask_tif(path: Path, mask_codes: np.ndarray, grid: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tif.tmp")
    profile = {
        "driver": "GTiff",
        "height": grid["height"],
        "width": grid["width"],
        "count": 1,
        "dtype": "uint8",
        "crs": grid["crs"],
        "transform": grid["transform"],
        "nodata": 0,
        "compress": "DEFLATE",
    }
    with rasterio.open(tmp, "w", **profile) as dst:
        dst.write(mask_codes.astype(np.uint8), 1)
    os.replace(tmp, path)


def _finite_mean(arr: np.ndarray, mask: np.ndarray) -> float | None:
    sel = mask & np.isfinite(arr)
    if not np.any(sel):
        return None
    return round(float(np.mean(arr[sel])), 4)


def backfill_pilot(region_id: str, region: dict[str, Any], *, overwrite: bool = False) -> dict[str, Any]:
    json_path = OUT_DIR / f"{region_id}.json"
    existing_records: list[dict[str, Any]] = []
    seen_slots: set[tuple[int, str]] = set()
    if json_path.is_file() and not overwrite:
        try:
            old = json.loads(json_path.read_text(encoding="utf-8"))
            existing_records = list(old.get("observations") or [])
            seen_slots = {(int(r["year"]), str(r["season"])) for r in existing_records if "year" in r and "season" in r}
        except (OSError, json.JSONDecodeError):
            existing_records = []
            seen_slots = set()

    reg_full = {"id": region_id, **region}
    grid = analysis.make_grid(reg_full, pixel_size_m=10.0)
    pixel_area_ha = float(grid["pixel_area_m2"]) / 10_000.0
    is_charlife = region.get("module") == "charlife"
    stac = catalog.catalog()
    mndwi_thresh = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))
    ndvi_thresh = float(getattr(settings, "NDVI_VEGETATION_THRESHOLD", 0.25))
    ndbi_thresh = float(getattr(settings, "NDBI_BUILT_THRESHOLD", 0.0))
    bsi_thresh = float(getattr(settings, "BSI_BARE_THRESHOLD", 0.05))

    records_by_slot: dict[tuple[int, str], dict[str, Any]] = {
        (int(r["year"]), str(r["season"])): r for r in existing_records
    }
    today_str = datetime.now(timezone.utc).date().isoformat()
    added = 0
    unread: list[str] = []

    print(f"[{region_id}] grid={grid['width']}x{grid['height']} | existing={len(records_by_slot)} slots", flush=True)
    for year in YEARS:
        for season, start_mmdd, end_mmdd in SEASONS:
            slot = (year, season)
            start_dt = f"{year}-{start_mmdd}"
            end_dt = min(f"{year}-{end_mmdd}", today_str)
            if start_dt > end_dt:
                continue
            if slot in seen_slots:
                continue

            try:
                items = list(
                    stac.search(
                        collections=["sentinel-2-l2a"],
                        bbox=region["bbox"],
                        datetime=f"{start_dt}/{end_dt}",
                        query={"eo:cloud_cover": {"lt": 25}},
                        max_items=8,
                    ).items()
                )
            except Exception as exc:
                print(f"  {year} {season}: STAC search failed ({exc})", flush=True)
                unread.append(f"{year} {season}")
                continue

            if not items:
                print(f"  {year} {season}: no scenes <25% cloud", flush=True)
                continue

            items.sort(key=lambda it: float(it.properties.get("eo:cloud_cover", 100.0)))
            chosen: dict[str, Any] | None = None
            errors = 0
            for item in items[:3]:
                try:
                    stack, _ = analysis._read_optical(item, grid)
                    idx = processing.optical_indices(stack)
                    valid = idx["valid"]
                    cov = float(np.mean(valid))
                    if cov < 0.55:
                        continue
                    sp_water, _ = processing.subpixel_water_fraction_unmixing(stack)
                except Exception as exc:
                    print(f"  {year} {season} ({item.id}): read err ({exc})", flush=True)
                    errors += 1
                    continue

                water = valid & (idx["mndwi"] >= mndwi_thresh)
                bare_built = valid & (~water) & ((idx["ndbi"] >= ndbi_thresh) | (idx["bsi"] >= bsi_thresh))
                veg = valid & (~water) & (idx["ndvi"] >= ndvi_thresh)

                dt = item.datetime or datetime.fromisoformat(str(item.properties.get("datetime")).replace("Z", "+00:00"))
                date_str = dt.date().isoformat()
                year_float = dt.year + (dt.timetuple().tm_yday - 0.5) / 365.25

                if is_charlife:
                    codes = np.zeros((grid["height"], grid["width"]), dtype=np.uint8)
                    codes[valid & (~water)] = 1
                    codes[water] = 2
                    _write_water_mask_tif(OUT_DIR / region_id / f"{date_str}_water.tif", codes, grid)

                sp_valid = valid & np.isfinite(sp_water)
                sp_water_ha = float(np.sum(np.where(sp_valid, sp_water, 0.0))) * pixel_area_ha

                chosen = {
                    "year": year,
                    "season": season,
                    "date": date_str,
                    "year_float": round(year_float, 4),
                    "scene_id": item.id,
                    "cloud_cover_pct": round(float(item.properties.get("eo:cloud_cover", 0.0)), 1),
                    "valid_coverage_pct": round(cov * 100.0, 1),
                    "water_area_ha": round(int(np.count_nonzero(water)) * pixel_area_ha, 3),
                    "bare_built_area_ha": round(int(np.count_nonzero(bare_built)) * pixel_area_ha, 3),
                    "veg_area_ha": round(int(np.count_nonzero(veg)) * pixel_area_ha, 3),
                    "subpixel_water_ha": round(sp_water_ha, 3),
                    "mndwi_mean": _finite_mean(idx["mndwi"], valid),
                    "ndbi_mean": _finite_mean(idx["ndbi"], valid),
                    "ndvi_mean": _finite_mean(idx["ndvi"], valid),
                    "bsi_mean": _finite_mean(idx["bsi"], valid),
                }
                break

            if chosen:
                records_by_slot[slot] = chosen
                added += 1
                print(
                    f"  {year} {season}: {chosen['date']} | cov={chosen['valid_coverage_pct']}% "
                    f"| water={chosen['water_area_ha']} ha | bare/built={chosen['bare_built_area_ha']} ha",
                    flush=True,
                )
            elif errors:
                unread.append(f"{year} {season}")
            else:
                print(f"  {year} {season}: skipped (cloud mask cov < 55%)", flush=True)

    ordered = sorted(records_by_slot.values(), key=lambda r: float(r["year_float"]))
    payload = {
        "region_id": region_id,
        "module": region.get("module"),
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
        "observation_count": len(ordered),
        "observations": ordered,
    }
    _atomic_write_json(json_path, payload)
    print(f"[{region_id}] saved {len(ordered)} observations (+{added} new) -> {json_path}", flush=True)
    if unread:  # what was read is saved; a failed read must not pass for "no clear picture"
        raise RuntimeError(f"{region_id}: could not read {', '.join(unread)}; run again to retry")
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill 2018-2026 seasonal Sentinel-2 L2A time series.")
    parser.add_argument("--overwrite", action="store_true", help="Re-fetch already saved slots.")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    failed: list[str] = []
    for region_id, region in settings.REGIONS.items():
        try:
            backfill_pilot(region_id, region, overwrite=args.overwrite)
        except Exception as exc:  # noqa: BLE001 - carry on with the other places
            failed.append(region_id)
            print(f"[{region_id}] FAILED: {exc}", flush=True)
    if failed:
        raise SystemExit(f"{len(failed)} place(s) incomplete: {', '.join(failed)}")


if __name__ == "__main__":
    main()
