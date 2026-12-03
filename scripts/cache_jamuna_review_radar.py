"""Cache local Sentinel-1 water screens for the Jamuna erosion review."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
import json
from pathlib import Path

import numpy as np
import rasterio
from shapely.geometry import box, shape

from backtest_jamuna_banklines import PILOTS, settings
from canalwatchai import analysis, processing
from canalwatchai.catalog import catalog

ORBIT = 114
MAX_WORKERS = 4


def select_scenes(region: dict, available_through: date) -> list:
    aoi = box(*region["bbox"])
    picked = {}
    for year in range(2022, available_through.year + 1):
        for center, half_window, count in (
            (date(year, 12, 15), 43, 3),
            (date(year, 3, 26), 26, 2),
        ):
            if center < date(2022, 11, 1) or center - timedelta(days=half_window) > available_through:
                continue
            start = center - timedelta(days=half_window)
            end = min(available_through, center + timedelta(days=half_window))
            candidates = catalog().search(
                collections=["sentinel-1-rtc"],
                bbox=region["bbox"],
                datetime=f"{start.isoformat()}T00:00:00Z/{end.isoformat()}T23:59:59Z",
                query={"sat:relative_orbit": {"eq": ORBIT}},
                max_items=70,
            ).items()
            best_by_day = {}
            for item in candidates:
                pols = item.properties.get("sar:polarizations", [])
                if item.datetime is None or not {"VV", "VH"}.issubset(pols):
                    continue
                if item.properties.get("sat:relative_orbit") != ORBIT:
                    continue
                coverage = shape(item.geometry).intersection(aoi).area / aoi.area
                if coverage < 0.85:
                    continue
                observed = item.datetime.date()
                if observed not in best_by_day or coverage > best_by_day[observed][0]:
                    best_by_day[observed] = (coverage, item)
            closest = sorted(best_by_day, key=lambda observed: (abs((observed - center).days), observed))
            for observed in closest[:count]:
                item = best_by_day[observed][1]
                picked[item.id] = item
    return list(picked.values())


def cache_scene(item, grid: dict, destination: Path) -> dict:
    filename = f"{item.id}.tif"
    target = destination / filename
    sidecar = target.with_suffix(".json")
    config = {
        "vv_threshold_db": settings.SAR_VV_WATER_THRESHOLD_DB,
        "vh_threshold_db": settings.SAR_VH_WATER_THRESHOLD_DB,
        "speckle_filter": settings.SAR_SPECKLE_FILTER,
        "lee_sigma_window_size": settings.SAR_LEE_SIGMA_WINDOW_SIZE,
        "lee_sigma_equivalent_looks": settings.SAR_LEE_SIGMA_EQUIVALENT_LOOKS,
        "lee_sigma_multiplier": settings.SAR_LEE_SIGMA_MULTIPLIER,
    }
    if target.is_file() and sidecar.is_file():
        prior = json.loads(sidecar.read_text(encoding="utf-8"))
        with rasterio.open(target) as source:
            if prior.get("screen_parameters") == config and (
                source.transform, source.crs, source.width, source.height
            ) == (grid["transform"], grid["crs"], grid["width"], grid["height"]):
                return prior
    with rasterio.Env(GDAL_HTTP_CONNECTTIMEOUT="10", GDAL_HTTP_TIMEOUT="35", GDAL_HTTP_MAX_RETRY="1"):
        vv, vh, valid = analysis._read_sar(item, grid)
    mask = np.zeros(valid.shape, dtype=np.uint8)
    mask[valid] = 1
    mask[valid & processing.sar_water_mask(vv, vh)] = 2
    temp = target.with_suffix(".partial.tif")
    with rasterio.open(
        temp, "w", driver="GTiff", count=1, dtype="uint8", compress="deflate", nodata=0,
        **{key: grid[key] for key in ("width", "height", "crs", "transform")},
    ) as raster:
        raster.write(mask, 1)
    temp.replace(target)
    record = {
        "scene_id": item.id, "date": item.datetime.date().isoformat(), "filename": filename,
        "orbit": ORBIT, "orbit_state": item.properties.get("sat:orbit_state"),
        "valid_fraction": round(float(valid.mean()), 4), "screen_parameters": config,
    }
    sidecar.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    return record


def run(region_id: str, available_through: date, output_root: Path) -> None:
    region = settings.REGIONS[region_id]
    optical_root = settings.DATA_DIR / "reference" / "sentinel2_multiyr"
    with rasterio.open(optical_root / region_id / "2022-12-05_water.tif") as reference:
        grid = {name: getattr(reference, name) for name in ("width", "height", "crs", "transform")}
    items = select_scenes(region, available_through)
    if not items:
        raise ValueError(f"No single-orbit radar scenes were found for {region_id}.")
    destination = output_root / region_id
    destination.mkdir(parents=True, exist_ok=True)
    scenes, failures = [], []
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        jobs = {pool.submit(cache_scene, item, grid, destination): item for item in items}
        for job in as_completed(jobs):
            item = jobs[job]
            try:
                scenes.append(job.result())
                print(region_id, item.datetime.date(), "cached", flush=True)
            except Exception as exc:
                # Raster errors can contain signed asset URLs. Report the exception class only.
                failures.append({"scene_id": item.id, "error": type(exc).__name__})
                print(region_id, item.datetime.date(), type(exc).__name__, flush=True)
    records = {"scenes": sorted(scenes, key=lambda scene: scene["date"]), "failures": failures}
    pending = destination / "manifest.tmp"
    pending.write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")
    pending.replace(destination / "manifest.json")
    if not scenes:
        raise RuntimeError(f"No radar masks could be cached for {region_id}.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--available-through", type=date.fromisoformat, default=date.today())
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "reference" / "jamuna_review_radar")
    args = parser.parse_args()
    for region in args.region_id:
        run(region, args.available_through, args.output_dir)


if __name__ == "__main__":
    main()
