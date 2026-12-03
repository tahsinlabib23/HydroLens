"""Cache Sentinel-2 water screens within one day of supplied SWOT dates."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import date, timedelta
import json
from pathlib import Path

import numpy as np
import planetary_computer
import rasterio

from backtest_jamuna_banklines import PILOTS, settings
from canalwatchai import analysis
from canalwatchai.catalog import catalog
from canalwatchai.processing import normalized_difference


def cache_date(region: str, observed: date, grid: dict, destination: Path) -> dict:
    pending = destination / f"stage-{observed}.json"
    if pending.is_file():
        record = json.loads(pending.read_text(encoding="utf-8"))
        if (destination / record["filename"]).is_file() and record["mndwi_threshold"] == settings.MNDWI_WATER_THRESHOLD:
            return record
    start, end = observed - timedelta(days=1), observed + timedelta(days=1)
    items = catalog().search(
        collections=["sentinel-2-l2a"],
        bbox=settings.REGIONS[region]["bbox"],
        datetime=f"{start}T00:00:00Z/{end}T23:59:59Z",
        query={"eo:cloud_cover": {"lt": 55}},
        max_items=12,
    ).items()
    order = sorted(items, key=lambda item: (item.properties["eo:cloud_cover"], item.id))
    if not order:
        return {"swot_date": observed.isoformat(), "status": "no_optical_scene_below_cloud_limit"}
    record = cache_scene(order[0], grid, destination, f"stage-{observed}")
    record["swot_date"] = observed.isoformat()
    pending.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    return record


def cache_scene(item, grid: dict, destination: Path, cache_key: str) -> dict:
    scene = planetary_computer.sign(item)
    with rasterio.Env(GDAL_HTTP_CONNECTTIMEOUT="10", GDAL_HTTP_TIMEOUT="35", GDAL_HTTP_MAX_RETRY="1"):
        green = analysis._read_asset(scene, "B03", grid)
        swir = analysis._read_asset(scene, "B11", grid)
        qa = analysis._read_asset(scene, "SCL", grid, categorical=True)
    mndwi = normalized_difference(green, swir)
    valid = np.isfinite(mndwi) & ~np.isin(qa, [0, 1, 3, 7, 8, 9, 10, 11])
    mask = np.zeros(valid.shape, dtype=np.uint8)
    mask[valid] = 1
    mask[valid & (mndwi >= settings.MNDWI_WATER_THRESHOLD)] = 2
    target = destination / f"{scene.id}.tif"
    temporary = destination / f"{scene.id}-{cache_key}.tmp.tif"
    with rasterio.open(temporary, "w", driver="GTiff", dtype="uint8", count=1, nodata=0,
                       compress="deflate", **grid) as raster:
        raster.write(mask, 1)
    temporary.replace(target)
    record = {
        "scene_id": scene.id, "date": scene.datetime.date().isoformat(), "filename": target.name,
        "status": "cached", "valid_fraction": float(valid.mean()),
        "mndwi_threshold": settings.MNDWI_WATER_THRESHOLD,
    }
    return record


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, required=True)
    parser.add_argument("--height-date", type=date.fromisoformat, action="append", required=True)
    args = parser.parse_args()
    data = settings.DATA_DIR / "reference"
    destination = data / "jamuna_stage_optical" / args.region_id
    destination.mkdir(parents=True, exist_ok=True)
    with (data / "jamuna_swot_heights" / f"{args.region_id}.csv").open(newline="", encoding="utf-8") as stream:
        known_dates = {date.fromisoformat(row["date"]) for row in csv.DictReader(stream)}
    chosen_dates = sorted(set(args.height_date))
    if set(chosen_dates) - known_dates:
        raise ValueError("Every requested date must be present in the cached SWOT height series.")
    with rasterio.open(data / "sentinel2_multiyr" / args.region_id / "2022-12-05_water.tif") as raster:
        grid = {name: getattr(raster, name) for name in ("width", "height", "crs", "transform")}
    with ThreadPoolExecutor(max_workers=3) as executor:
        jobs = {day: executor.submit(cache_date, args.region_id, day, grid, destination) for day in chosen_dates}
        for day, job in jobs.items():
            try:
                record = job.result()
                print(args.region_id, day, record["status"], record.get("valid_fraction"), flush=True)
            except Exception as error:
                print(args.region_id, day, type(error).__name__, flush=True)


if __name__ == "__main__":
    main()
