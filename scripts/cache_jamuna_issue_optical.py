"""Cache extra clear Sentinel-2 scenes for historical Jamuna issue dates."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path

import rasterio

from backtest_jamuna_banklines import PILOTS, settings
from cache_jamuna_stage_optical import cache_scene
from canalwatchai.catalog import catalog


def planned_scenes(region: str, year: int, existing_dates: set[date]) -> list:
    issue = date(year, 12, 31)
    center = date(year, 12, 15)
    items = catalog().search(
        collections=["sentinel-2-l2a"], bbox=settings.REGIONS[region]["bbox"],
        datetime=f"{year}-11-15T00:00:00Z/{issue}T23:59:59Z",
        query={"eo:cloud_cover": {"lt": 8}}, max_items=90,
    ).items()
    candidates = []
    for item in items:
        if item.datetime is None or item.datetime.date() in existing_dates:
            continue
        # Use the original L2A product where reprocessed products appeared later.
        product_stamp = datetime.strptime(item.id.rsplit("_", 1)[-1], "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc)
        if product_stamp.date() > issue or item.datetime.date() > issue:
            continue
        candidates.append(item)
    candidates.sort(key=lambda item: (
        abs((item.datetime.date() - center).days), item.properties["eo:cloud_cover"], item.id,
    ))
    selected = []
    for item in candidates:
        if all(abs(item.datetime.date() - other.datetime.date()) >= timedelta(days=5) for other in selected):
            selected.append(item)
        if len(selected) == 2:
            break
    return selected


def run(region: str, years: list[int], output_root: Path) -> None:
    data = settings.DATA_DIR / "reference"
    destination = output_root / region
    destination.mkdir(parents=True, exist_ok=True)
    optical_root = data / "sentinel2_multiyr"
    with rasterio.open(optical_root / region / "2022-12-05_water.tif") as raster:
        grid = {name: getattr(raster, name) for name in ("width", "height", "crs", "transform")}
    manifest = json.loads((optical_root / f"{region}.json").read_text(encoding="utf-8"))
    existing_dates = {date.fromisoformat(row["date"]) for row in manifest["observations"]}
    for path in (data / "jamuna_stage_optical" / region).glob("stage-*.json"):
        record = json.loads(path.read_text(encoding="utf-8"))
        if (path.parent / record["filename"]).is_file():
            existing_dates.add(date.fromisoformat(record["date"]))
    items = [item for year in sorted(set(years)) for item in planned_scenes(region, year, existing_dates)]
    # These cached seasonal scenes were reprocessed after their intended issue.
    # Retrieve the exact original acquisitions that were processed that year.
    original_ids = {
        "sariakandi": ["S2A_MSIL2A_20211227T043211_R133_T45RYH_20211227T174959"],
        "kazipur": ["S2A_MSIL2A_20211217T043211_R133_T45RYH_20211217T161727"],
    }[region]
    original_ids.append("S2A_MSIL2A_20231130T044131_R033_T45RYH_20231130T093428")
    collection = catalog().get_collection("sentinel-2-l2a")
    for scene_id in original_ids:
        item = collection.get_item(scene_id)
        if item is None:
            raise LookupError(f"Original optical scene is unavailable: {scene_id}")
        items.append(item)
    failures = []
    with ThreadPoolExecutor(max_workers=4) as executor:
        jobs = {}
        for item in items:
            original = item.id in original_ids
            prefix = "original" if original else "issue"
            sidecar = destination / f"{prefix}-{item.datetime.date()}.json"
            if sidecar.is_file():
                cached = json.loads(sidecar.read_text(encoding="utf-8"))
                if (destination / cached["filename"]).is_file() and cached["scene_id"] == item.id and (
                    cached["mndwi_threshold"] == settings.MNDWI_WATER_THRESHOLD
                ):
                    print(region, item.datetime.date(), "reused", flush=True)
                    continue
            jobs[executor.submit(cache_scene, item, grid, destination, sidecar.stem)] = (item, sidecar)
        for job in as_completed(jobs):
            item, sidecar = jobs[job]
            try:
                record = job.result()
                record["product_date"] = datetime.strptime(item.id.rsplit("_", 1)[-1], "%Y%m%dT%H%M%S").date().isoformat()
                record["original_acquisition_product"] = item.id in original_ids
                sidecar.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
                print(region, record["date"], "cached", round(record["valid_fraction"], 3), flush=True)
            except Exception as exc:
                # Avoid exposing signed URLs from raster exceptions.
                failures.append(item.id)
                print(region, item.datetime.date(), type(exc).__name__, flush=True)
    if failures:
        raise RuntimeError(f"{len(failures)} optical assets could not be cached for {region}.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--issue-year", type=int, choices=range(2022, 2026), action="append", required=True)
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "reference" / "jamuna_issue_optical")
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=2) as executor:
        jobs = [executor.submit(run, region, args.issue_year, args.output_dir) for region in args.region_id]
        for job in jobs:
            job.result()


if __name__ == "__main__":
    main()
