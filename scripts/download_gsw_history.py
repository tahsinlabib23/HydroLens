from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai import settings, water_history, water_persistence  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Cache JRC water-history clips for the configured Bangladesh CanalWatchAI pilot AOIs."
    )
    parser.add_argument("--regions", nargs="+", choices=tuple(settings.REGIONS),
                        default=list(settings.REGIONS), help="Pilot area IDs (default: all configured areas).")
    parser.add_argument("--workers", type=int, default=4, help="Concurrent official-source requests (1–8).")
    parser.add_argument("--annual-only", action="store_true", help="Fetch annual history only (1984–2021).")
    parser.add_argument("--monthly-only", action="store_true", help="Fetch monthly history only (2022–2024).")
    args = parser.parse_args()
    if args.annual_only and args.monthly_only:
        parser.error("Choose at most one of --annual-only and --monthly-only.")
    if not 1 <= args.workers <= 8:
        parser.error("--workers must be between 1 and 8.")

    tasks: list[tuple[str, str, int, int | None]] = []
    for region_id in args.regions:
        region = settings.REGIONS[region_id]
        if not args.monthly_only:
            tasks.extend((region_id, "annual", year, None) for year in water_history.ANNUAL_YEARS)
        if not args.annual_only:
            tasks.extend((region_id, "monthly", year, month)
                         for year in water_history.MONTHLY_YEARS for month in water_history.MONTHS)

    errors: list[str] = []

    def fetch(task: tuple[str, str, int, int | None]) -> str:
        region_id, cadence, year, month = task
        region = settings.REGIONS[region_id]
        if cadence == "annual":
            path = water_history.download_yearly_clip(region_id, region, year)
            label = str(year)
        else:
            assert month is not None
            path = water_history.download_monthly_clip(region_id, region, year, month)
            label = f"{year}-{month:02d}"
        return f"{region_id} {label} -> {path.name}"

    with ThreadPoolExecutor(max_workers=args.workers, thread_name_prefix="gsw-history") as executor:
        pending = {executor.submit(fetch, task): task for task in tasks}
        total = len(pending)
        for completed, future in enumerate(as_completed(pending), start=1):
            try:
                message = future.result()
                if completed == 1 or completed % 20 == 0 or completed == total:
                    print(f"[{completed}/{total}] cached {message}", flush=True)
            except Exception as exc:
                region_id, cadence, year, month = pending[future]
                period = str(year) if month is None else f"{year}-{month:02d}"
                error = f"{region_id} {cadence} {period}: {type(exc).__name__}: {exc}"
                errors.append(error)
                print(f"[{completed}/{total}] ERROR {error}", flush=True)

    summary = water_history.status()
    print(
        f"JRC history clips present: {summary['available_files']}/{summary['required_files']} "
        f"(annual {summary['yearly_available_files']}/{summary['yearly_required_files']}; "
        f"monthly {summary['monthly_available_files']}/{summary['monthly_required_files']}).",
        flush=True,
    )
    for region_id in args.regions:
        has_full_history = (
            all(water_history.yearly_path(region_id, year).is_file() for year in water_history.ANNUAL_YEARS)
            and all(water_history.monthly_path(region_id, year, month).is_file()
                    for year in water_history.MONTHLY_YEARS for month in water_history.MONTHS)
        )
        if has_full_history:
            try:
                outputs = water_persistence.build_region_persistence(region_id)
                print(f"{region_id}: built annual and monthly persistence rasters ({', '.join(outputs)}).", flush=True)
            except Exception as exc:
                errors.append(f"{region_id} persistence build: {type(exc).__name__}: {exc}")
                print(f"{region_id}: ERROR building persistence rasters: {type(exc).__name__}: {exc}", flush=True)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
