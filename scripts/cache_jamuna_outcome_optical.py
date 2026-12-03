"""Cache independent, cloud-screened optical images around Jamuna forecast targets."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, timedelta
import json
from pathlib import Path

import rasterio

from backtest_jamuna_banklines import PILOTS, settings
from cache_jamuna_stage_optical import cache_scene
from canalwatchai.catalog import catalog


def run(region: str, through: date) -> None:
    root = settings.DATA_DIR / "reference"
    output = root / "jamuna_outcome_optical" / region
    output.mkdir(parents=True, exist_ok=True)
    with rasterio.open(root / "sentinel2_multiyr" / region / "2022-12-05_water.tif") as source:
        grid = {name: getattr(source, name) for name in ("crs", "transform", "width", "height")}
    taken = set()
    manifest = json.loads((root / "sentinel2_multiyr" / f"{region}.json").read_text(encoding="utf-8"))
    taken.update(date.fromisoformat(rec["date"]) for rec in manifest["observations"])
    for name in ("jamuna_stage_optical", "jamuna_issue_optical"):
        for path in (root / name / region).glob("*.json"):
            rec = json.loads(path.read_text(encoding="utf-8"))
            taken.add(date.fromisoformat(rec["date"]))
    items = []
    for year in range(2023, min(2026, through.year) + 1):
        target = date(year, 12, 15)
        start = target - timedelta(days=21)
        end = min(through, target + timedelta(days=21))
        if end < start:
            continue
        candidates = catalog().search(
            collections=["sentinel-2-l2a"], bbox=settings.REGIONS[region]["bbox"],
            datetime=f"{start}T00:00:00Z/{end}T23:59:59Z",
            query={"eo:cloud_cover": {"lt": 18}}, max_items=80,
        ).items()
        chosen = set()
        for item in sorted(candidates, key=lambda item: (
            abs((item.datetime.date() - target).days), item.properties["eo:cloud_cover"], item.id,
        )):
            day = item.datetime.date()
            product_day = date.fromisoformat(item.id.rsplit("_", 1)[-1][:8])
            if day in taken or day in chosen or product_day > through:
                continue
            # Prefer distinct overpasses over repeated versions of the same pass.
            if any(abs((other - day).days) < 4 for other in chosen):
                continue
            chosen.add(day)
            items.append(item)
            if len(chosen) == 3:
                break
    failures = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {}
        for item in items:
            key = f"outcome-{item.datetime.date()}"
            sidecar = output / f"{key}.json"
            if sidecar.is_file():
                record = json.loads(sidecar.read_text(encoding="utf-8"))
                if record["scene_id"] == item.id and (output / record["filename"]).is_file() and (
                    record["mndwi_threshold"] == settings.MNDWI_WATER_THRESHOLD
                ):
                    continue
            jobs[pool.submit(cache_scene, item, grid, output, key)] = (item, sidecar)
        for job in as_completed(jobs):
            item, sidecar = jobs[job]
            try:
                record = job.result()
                sidecar.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
                print(region, record["date"], "cached", round(record["valid_fraction"], 3), flush=True)
            except Exception as exc:
                failures.append(item.id)
                print(region, item.datetime.date(), type(exc).__name__, flush=True)
    if failures:
        raise RuntimeError(f"{len(failures)} outcome scenes failed for {region}.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--available-through", type=date.fromisoformat, required=True)
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(run, region, args.available_through) for region in args.region_id]
        for future in futures:
            future.result()


if __name__ == "__main__":
    main()
