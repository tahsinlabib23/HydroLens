from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path
from threading import Lock
from typing import Any

import netCDF4
import numpy as np

from .settings import DATA_DIR


DATASET_URL = "https://disc.gsfc.nasa.gov/datasets/GPM_3IMERGDE_07/summary"
SOURCE_URL = "https://gpm.nasa.gov/data/imerg"
DATA_DIR_IMERG = DATA_DIR / "reference" / "imerg"
GRID_SPACING_DEGREES = 0.1
FILE_DATE_PATTERN = re.compile(r"\.(\d{8})-S\d{6}-E\d{6}\.V\d+[A-Z]?\.nc4$", re.IGNORECASE)

# The netCDF/HDF5 C library is not thread-safe: two requests reading at once crash the whole server.
_READ_LOCK = Lock()


def _manifest_summary() -> dict[str, Any]:
    path = DATA_DIR_IMERG / "manifest.json"
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    if not isinstance(manifest, dict):
        return {}
    summary: dict[str, Any] = {}
    for source_key, output_key in (
        ("refreshed_at_utc", "catalog_refreshed_at_utc"),
        ("search_start_utc", "catalog_search_start_utc"),
        ("search_end_utc", "catalog_search_end_utc"),
    ):
        value = manifest.get(source_key)
        if isinstance(value, str):
            summary[output_key] = value
    return summary


def _granules() -> list[tuple[date, Path]]:
    records: list[tuple[date, Path]] = []
    if not DATA_DIR_IMERG.exists():
        return records
    for path in DATA_DIR_IMERG.glob("*.nc4"):
        match = FILE_DATE_PATTERN.search(path.name)
        if not match or path.stat().st_size < 1024:
            continue
        try:
            records.append((date.fromisoformat(f"{match.group(1)[:4]}-{match.group(1)[4:6]}-{match.group(1)[6:]}"), path))
        except ValueError:
            continue
    return sorted(records, key=lambda item: item[0])


def _all_variables(group: Any, prefix: str = ""):
    for name, variable in group.variables.items():
        yield f"{prefix}{name}", variable
    for name, child in group.groups.items():
        yield from _all_variables(child, f"{prefix}{name}/")


def _coordinate(variables: list[tuple[str, Any]], candidates: tuple[str, ...]) -> tuple[str, Any] | None:
    for full_name, variable in variables:
        name = full_name.rsplit("/", 1)[-1].lower()
        if name in candidates and variable.ndim == 1:
            return full_name, variable
    return None


def _select_variable(variables: list[tuple[str, Any]], name: str) -> tuple[str, Any] | None:
    for full_name, variable in variables:
        if full_name.rsplit("/", 1)[-1].lower() == name and variable.ndim >= 2:
            return full_name, variable
    return None


def _window(variable: Any, latitude: Any, longitude: Any, center_lat: float, center_lon: float) -> tuple[np.ma.MaskedArray, dict[str, Any]]:
    latitudes = np.asarray(latitude[:], dtype=np.float64).reshape(-1)
    longitudes = np.asarray(longitude[:], dtype=np.float64).reshape(-1)
    if not latitudes.size or not longitudes.size:
        raise ValueError("IMERG latitude/longitude coordinates are empty")

    lat_center_index = int(np.nanargmin(np.abs(latitudes - center_lat)))
    # Normalize longitude differences so this stays correct around the antimeridian.
    lon_delta = ((longitudes - center_lon + 180.0) % 360.0) - 180.0
    lon_center_index = int(np.nanargmin(np.abs(lon_delta)))
    lat_start, lat_end = max(0, lat_center_index - 1), min(len(latitudes), lat_center_index + 2)
    lon_start, lon_end = max(0, lon_center_index - 1), min(len(longitudes), lon_center_index + 2)

    lat_dimension = latitude.dimensions[0]
    lon_dimension = longitude.dimensions[0]
    selectors: list[slice | int] = []
    remaining_dimensions: list[str] = []
    for dimension in variable.dimensions:
        if dimension == lat_dimension:
            selectors.append(slice(lat_start, lat_end))
            remaining_dimensions.append(dimension)
        elif dimension == lon_dimension:
            selectors.append(slice(lon_start, lon_end))
            remaining_dimensions.append(dimension)
        else:
            length = len(variable.group().dimensions[dimension])
            if length != 1:
                raise ValueError(f"Unexpected non-singleton IMERG dimension: {dimension}")
            selectors.append(0)
    values = np.ma.asarray(variable[tuple(selectors)], dtype=np.float64)
    if remaining_dimensions != [lat_dimension, lon_dimension]:
        if set(remaining_dimensions) != {lat_dimension, lon_dimension}:
            raise ValueError("IMERG precipitation variable is missing latitude or longitude dimensions")
        values = np.ma.transpose(values, (remaining_dimensions.index(lat_dimension), remaining_dimensions.index(lon_dimension)))

    relative_lat = lat_center_index - lat_start
    relative_lon = lon_center_index - lon_start
    metadata = {
        "grid_cell_center_latitude": round(float(latitudes[lat_center_index]), 4),
        "grid_cell_center_longitude": round(float(longitudes[lon_center_index]), 4),
        "neighborhood_cell_count": int(values.count()),
        "center_row": relative_lat,
        "center_column": relative_lon,
    }
    return values, metadata


def _read_day(path: Path, center: list[float]) -> dict[str, Any]:
    with _READ_LOCK, netCDF4.Dataset(path, mode="r") as dataset:
        variables = list(_all_variables(dataset))
        lat_entry = _coordinate(variables, ("lat", "latitude"))
        lon_entry = _coordinate(variables, ("lon", "longitude"))
        precipitation_entry = _select_variable(variables, "precipitation")
        if lat_entry is None or lon_entry is None or precipitation_entry is None:
            raise ValueError("IMERG file is missing a supported latitude, longitude, or precipitation variable")
        lat_name, latitude = lat_entry
        lon_name, longitude = lon_entry
        precipitation_name, precipitation = precipitation_entry
        values, details = _window(precipitation, latitude, longitude, center[0], center[1])

        counts_entry = _select_variable(variables, "precipitation_cnt")
        count_value = None
        if counts_entry is not None:
            _, counts = counts_entry
            count_window, _ = _window(counts, latitude, longitude, center[0], center[1])
            center_count = np.ma.asarray(count_window[details["center_row"], details["center_column"]])
            if center_count.count():
                count_value = int(round(float(center_count)))

        center_cell = np.ma.asarray(values[details["center_row"], details["center_column"]])
        valid = values.compressed()
        units = str(getattr(precipitation, "units", "mm/day"))
        summary: dict[str, Any] = {
            "precipitation_variable": precipitation_name,
            "latitude_variable": lat_name,
            "longitude_variable": lon_name,
            "units": units,
            "center_cell_mm_day": round(float(center_cell), 2) if center_cell.count() else None,
            "valid_half_hour_samples": count_value,
            **details,
        }
        if valid.size:
            summary["neighborhood_mean_mm_day"] = round(float(valid.mean()), 2)
            summary["neighborhood_min_mm_day"] = round(float(valid.min()), 2)
            summary["neighborhood_max_mm_day"] = round(float(valid.max()), 2)
        else:
            summary["neighborhood_mean_mm_day"] = None
            summary["neighborhood_min_mm_day"] = None
            summary["neighborhood_max_mm_day"] = None
        return summary


def summarize_region(region_id: str, region: dict[str, Any]) -> dict[str, Any]:
    records = _granules()
    notice = (
        "NASA IMERG Early V07 provides a daily satellite precipitation estimate on a 0.1° grid (about 10 km). "
        "The center value is the nearest grid cell to the pilot center; the 3×3 summary is broader regional context. "
        "IMERG is not a local rain gauge, a canal-scale measurement, or an official warning. Days are 00:00–24:00 UTC."
    )
    base: dict[str, Any] = {
        "region_id": region_id,
        "status": "available" if records else "needs_download",
        "source": "NASA GPM IMERG Early V07 daily precipitation",
        "dataset_url": DATASET_URL,
        "source_url": SOURCE_URL,
        "grid_spacing_degrees": GRID_SPACING_DEGREES,
        "grid_spacing_km_approx": round(111.0 * GRID_SPACING_DEGREES, 1),
        "aoi_source": region.get("aoi_source", "unknown"),
        "center": region.get("center"),
        "available_days": len(records),
        "notice": notice,
        **_manifest_summary(),
    }
    if not records:
        base["download_command"] = "python scripts/download_imerg_daily.py --days 7"
        base["download_notice"] = (
            "No local IMERG daily granules are installed. Use the project's configured Earthdata account, "
            "accept any requested GES DISC product terms in that same account, then run the refresh command."
        )
        return base

    days: list[dict[str, Any]] = []
    for observation_date, path in records[-14:]:
        try:
            days.append({"date_utc": observation_date.isoformat(), **_read_day(path, region["center"])})
        except Exception as exc:
            days.append({"date_utc": observation_date.isoformat(), "error": type(exc).__name__})
    usable = [day for day in days if "error" not in day]
    latest_cached_date = records[-1][0]
    recent_start = latest_cached_date - timedelta(days=6)
    day_by_date = {day["date_utc"]: day for day in days}
    recent_window = [recent_start + timedelta(days=offset) for offset in range(7)]
    recent_files = [day_by_date.get(day.isoformat()) for day in recent_window]
    valid_recent_centers = [
        float(day["center_cell_mm_day"])
        for day in recent_files
        if day is not None and "error" not in day and day.get("center_cell_mm_day") is not None
    ]
    complete_recent_centers = [
        float(day["center_cell_mm_day"])
        for day in recent_files
        if (day is not None and "error" not in day
            and day.get("center_cell_mm_day") is not None
            and day.get("valid_half_hour_samples") == 48)
    ]
    recent_seven_day = {
        "start_date_utc": recent_start.isoformat(),
        "end_date_utc": latest_cached_date.isoformat(),
        "expected_days": 7,
        "available_files": sum(day is not None and "error" not in day for day in recent_files),
        "valid_center_estimates": len(valid_recent_centers),
        "complete_sample_days": len(complete_recent_centers),
        "center_cell_total_mm": round(sum(complete_recent_centers), 2) if len(complete_recent_centers) == 7 else None,
    }
    base.update({
        "days": days,
        "latest_date_utc": usable[-1]["date_utc"] if usable else None,
        "latest": usable[-1] if usable else None,
        "recent_seven_day": recent_seven_day,
        "status": "available" if usable else "unreadable_local_files",
    })
    if not usable:
        base["download_notice"] = "Local IMERG files were found, but none could be read; refresh them with the downloader and review the error log."
    return base


def provider_status() -> dict[str, Any]:
    records = _granules()
    return {
        "name": "NASA GPM IMERG Early daily precipitation",
        "status": "available" if records else "needs_account_terms_and_download",
        "configured": bool(records),
        "available_days": len(records),
        "latest_date_utc": records[-1][0].isoformat() if records else None,
        "dataset_url": DATASET_URL,
        **_manifest_summary(),
        "notice": (
            f"{len(records)} daily files are cached through {records[-1][0].isoformat()}; each 0.1° (~11 km) estimate is regional context only."
            if records else
            "Requires the configured Earthdata account to have the GES DISC terms accepted and the latest daily granules downloaded with scripts/download_imerg_daily.py."
        ),
    }
