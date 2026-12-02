"""Download recent NASA GPM IMERG Early daily granules for the Bangladesh pilots."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse

import earthaccess
import netCDF4

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


DATASET_URL = "https://disc.gsfc.nasa.gov/datasets/GPM_3IMERGDE_07/summary"
FILENAME_DATE = re.compile(r"\.(\d{8})-S\d{6}-E\d{6}\.V\d+[A-Z]?\.nc4$", re.IGNORECASE)


def bounds_for(regions: list[str]) -> tuple[float, float, float, float]:
    boxes = [REGIONS[region]["bbox"] for region in regions]
    return (min(box[0] for box in boxes), min(box[1] for box in boxes),
            max(box[2] for box in boxes), max(box[3] for box in boxes))


def granule_filename(granule: object) -> str:
    links = granule.data_links(access="download")
    return Path(urlparse(links[0]).path).name if links else "unknown granule"


def validate_netcdf(path: Path) -> dict[str, object]:
    with path.open("rb") as source:
        if source.read(8) != b"\x89HDF\r\n\x1a\n":
            raise ValueError("not a NetCDF4/HDF5 file")
    with netCDF4.Dataset(path, mode="r") as dataset:
        required = ("lat", "lon", "precipitation")
        missing = [name for name in required if name not in dataset.variables]
        if missing:
            raise ValueError(f"missing NetCDF variables: {', '.join(missing)}")
        latitude = dataset.variables["lat"]
        longitude = dataset.variables["lon"]
        precipitation = dataset.variables["precipitation"]
        if latitude.ndim != 1 or longitude.ndim != 1 or precipitation.ndim < 2:
            raise ValueError("unexpected IMERG variable dimensions")
        if len(latitude) == 0 or len(longitude) == 0:
            raise ValueError("empty IMERG coordinate arrays")
        dimensions = set(precipitation.dimensions)
        if not {latitude.dimensions[0], longitude.dimensions[0]}.issubset(dimensions):
            raise ValueError("precipitation is missing longitude/latitude dimensions")
        units = str(getattr(precipitation, "units", "")).strip()
        if units.lower().replace(" ", "") not in {"mm/day", "mmday-1", "mmd-1"}:
            raise ValueError(f"unexpected daily precipitation units: {units or 'missing'}")
        return {
            "latitude_cells": len(latitude),
            "longitude_cells": len(longitude),
            "precipitation_units": units,
            "variable_dimensions": list(precipitation.dimensions),
        }


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--days", type=int, default=7,
                        help="Number of UTC calendar dates to search, ending today (1–30; default 7)")
    parser.add_argument("--region", choices=("all", *REGIONS.keys()), default="all",
                        help="Search around all Bangladesh pilots or one named pilot")
    parser.add_argument("--list-only", action="store_true", help="List matching catalog granules without downloading")
    args = parser.parse_args()
    if not 1 <= args.days <= 30:
        parser.error("--days must be between 1 and 30")

    selected_regions = list(REGIONS) if args.region == "all" else [args.region]
    end_date = datetime.now(timezone.utc).date()
    start_date = end_date - timedelta(days=args.days - 1)
    output_dir = DATA_DIR / "reference" / "imerg"
    output_dir.mkdir(parents=True, exist_ok=True)

    try:
        earthaccess.login(strategy="netrc", persist=False)
        granules = earthaccess.search_data(
            short_name="GPM_3IMERGDE", version="07", bounding_box=bounds_for(selected_regions),
            temporal=(start_date.isoformat(), end_date.isoformat()), count=100,
        )
    except Exception as exc:
        print(f"NASA IMERG catalog search failed: {type(exc).__name__}.", file=sys.stderr)
        return 1

    unique = {granule_filename(granule): granule for granule in granules}
    ordered = sorted(unique.items(), key=lambda item: item[0])
    print(f"NASA GPM IMERG Early V07: {len(ordered)} catalog day(s) for {start_date} through {end_date} UTC.")
    for filename, _ in ordered:
        print(f"Granule: {filename}")
    if args.list_only or not ordered:
        return 0

    needs_download = []
    for filename, granule in ordered:
        cached_path = output_dir / filename
        if cached_path.is_file() and cached_path.stat().st_size >= 1024:
            try:
                validate_netcdf(cached_path)
                continue
            except Exception:
                print(f"Cached granule needs replacement: {filename}", file=sys.stderr)
        needs_download.append(granule)
    print(f"Verified {len(ordered) - len(needs_download)} cached granule(s); downloading {len(needs_download)} missing or unreadable granule(s).")

    downloaded_paths: dict[str, Path] = {}
    if needs_download:
        try:
            downloaded = earthaccess.download(needs_download, local_path=output_dir,
                                              threads=2, show_progress=False, force=True)
        except Exception as exc:
            from earthaccess.exceptions import EulaNotAccepted
            if isinstance(exc, EulaNotAccepted):
                print(
                    "GES DISC still rejects this Earthdata account. Sign into the same Earthdata account configured "
                    "for CanalWatchAI, accept the GES DISC terms in its EULAs page, then retry. No terms were accepted by this script.",
                    file=sys.stderr,
                )
            else:
                print(f"NASA IMERG download failed: {type(exc).__name__}.", file=sys.stderr)
            return 1
        downloaded_paths = {Path(value).name: Path(value) for value in downloaded}

    valid_files: list[Path] = []
    for filename, _ in ordered:
        path = downloaded_paths.get(filename, output_dir / filename)
        if not path.is_file() or path.stat().st_size < 1024:
            print(f"Skipped incomplete download: {path.name}", file=sys.stderr)
            continue
        try:
            validate_netcdf(path)
        except Exception as exc:
            print(f"Skipped unreadable IMERG NetCDF {path.name}: {type(exc).__name__}: {exc}", file=sys.stderr)
            continue
        valid_files.append(path)

    manifest_path = output_dir / "manifest.json"
    inventory: list[dict[str, object]] = []
    for path in sorted(output_dir.glob("*.nc4")):
        match = FILENAME_DATE.search(path.name)
        if not match or path.stat().st_size < 1024:
            continue
        try:
            metadata = validate_netcdf(path)
        except Exception:
            continue
        inventory.append({
            "name": path.name,
            "date_utc": f"{match.group(1)[:4]}-{match.group(1)[4:6]}-{match.group(1)[6:]}",
            "size_bytes": path.stat().st_size,
            "sha256": sha256_file(path),
            **metadata,
        })
    manifest = {
        "dataset": "GPM_3IMERGDE",
        "version": "07",
        "run": "Early",
        "temporal_resolution": "daily UTC",
        "spatial_resolution_degrees": 0.1,
        "dataset_url": DATASET_URL,
        "refreshed_at_utc": datetime.now(timezone.utc).isoformat(),
        "search_start_utc": start_date.isoformat(),
        "search_end_utc": end_date.isoformat(),
        "regions": selected_regions,
        "files": inventory,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Validated {len(valid_files)} NetCDF granule(s) in {output_dir}")
    print(f"Manifest: {manifest_path}")
    return 0 if valid_files else 1


if __name__ == "__main__":
    raise SystemExit(main())
