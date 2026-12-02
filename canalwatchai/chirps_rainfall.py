from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.errors import RasterioIOError
from rasterio.windows import Window

from .settings import DATA_DIR, REGIONS


SOURCE_URL = "https://www.chc.ucsb.edu/data/chirps3"
DATASET_URL = "https://developers.google.com/earth-engine/datasets/catalog/UCSB-CHC_CHIRPS_V3_DAILY_RNL"
DATA_REPOSITORY_URL = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/daily/final/rnl/cogs/"
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
DATA_DIR_CHIRPS = DATA_DIR / "reference" / "chirps_v3_rnl"
DATASET_NAME = "CHIRPS v3 Final daily RNL"
GRID_SPACING_DEGREES = 0.05
HISTORY_START = date(1981, 1, 1)
MAX_DAYS_PER_IMPORT = 366
SCHEMA_VERSION = 1


def _cache_path(region_id: str) -> Path:
    return DATA_DIR_CHIRPS / f"{region_id}.json"


def _load_records(region_id: str) -> dict[str, dict[str, Any]]:
    try:
        cache = json.loads(_cache_path(region_id).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    if not isinstance(cache, dict) or cache.get("schema_version") != SCHEMA_VERSION:
        return {}
    records = cache.get("records")
    if not isinstance(records, dict):
        return {}
    return {
        key: value for key, value in records.items()
        if isinstance(key, str) and isinstance(value, dict)
    }


def _save_records(region_id: str, records: dict[str, dict[str, Any]]) -> None:
    DATA_DIR_CHIRPS.mkdir(parents=True, exist_ok=True)
    region = REGIONS[region_id]
    payload = {
        "schema_version": SCHEMA_VERSION,
        "dataset": DATASET_NAME,
        "dataset_url": DATASET_URL,
        "source_url": SOURCE_URL,
        "repository_url": DATA_REPOSITORY_URL,
        "license_url": LICENSE_URL,
        "attribution": "CHIRPS v3.0, Climate Hazards Center, University of California, Santa Barbara; CC BY 4.0.",
        "daily_method": "Final daily RNL distributes CHIRPS pentad totals with ERA5 daily timing.",
        "region_id": region_id,
        "region_center": region["center"],
        "records": dict(sorted(records.items())),
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    path = _cache_path(region_id)
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8")
    temporary.replace(path)


def _date_url(day: date) -> str:
    filename = f"chirps-v3.0.rnl.{day:%Y.%m.%d}.cog"
    return f"{DATA_REPOSITORY_URL.rstrip('/')}/{day:%Y}/" + filename


def _is_missing_remote_file(exc: Exception) -> bool:
    message = str(exc).lower()
    return "404" in message or "not found" in message or "does not exist" in message


def _read_remote_day(day: date, region_ids: list[str]) -> dict[str, dict[str, Any]]:
    """Read one compact pilot-area window from the public CHIRPS cloud-optimized GeoTIFF."""
    url = _date_url(day)
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".cog",
        CPL_VSIL_CURL_USE_HEAD="NO",
        GDAL_HTTP_MAX_RETRY="2",
        GDAL_HTTP_RETRY_DELAY="1",
        GDAL_HTTP_TIMEOUT="30",
    ):
        with rasterio.open(f"/vsicurl/{url}") as dataset:
            transformer = None
            if dataset.crs and dataset.crs.to_epsg() != 4326:
                transformer = Transformer.from_crs("EPSG:4326", dataset.crs, always_xy=True)

            pixel_indexes: dict[str, tuple[int, int]] = {}
            for region_id in region_ids:
                latitude, longitude = REGIONS[region_id]["center"]
                if transformer:
                    longitude, latitude = transformer.transform(longitude, latitude)
                row, col = dataset.index(longitude, latitude)
                if 0 <= row < dataset.height and 0 <= col < dataset.width:
                    pixel_indexes[region_id] = (row, col)
            if not pixel_indexes:
                return {}

            row0 = max(0, min(row for row, _ in pixel_indexes.values()) - 1)
            col0 = max(0, min(col for _, col in pixel_indexes.values()) - 1)
            row1 = min(dataset.height, max(row for row, _ in pixel_indexes.values()) + 2)
            col1 = min(dataset.width, max(col for _, col in pixel_indexes.values()) + 2)
            window = Window(col0, row0, col1 - col0, row1 - row0)
            raster_values = dataset.read(1, window=window, masked=True).astype(np.float64)
            raw_values = np.asarray(raster_values.filled(np.nan), dtype=np.float64)
            raw_values[~np.isfinite(raw_values) | (raw_values < 0)] = np.nan

            summaries: dict[str, dict[str, Any]] = {}
            for region_id, (row, col) in pixel_indexes.items():
                local_row, local_col = row - row0, col - col0
                r0, r1 = max(0, local_row - 1), min(raw_values.shape[0], local_row + 2)
                c0, c1 = max(0, local_col - 1), min(raw_values.shape[1], local_col + 2)
                neighborhood = raw_values[r0:r1, c0:c1]
                valid = neighborhood[np.isfinite(neighborhood)]
                center = raw_values[local_row, local_col]
                center_lon, center_lat = dataset.xy(row, col)
                summaries[region_id] = {
                    "date_utc": day.isoformat(),
                    "center_cell_mm_day": round(float(center), 2) if np.isfinite(center) else None,
                    "neighborhood_mean_mm_day": round(float(valid.mean()), 2) if valid.size else None,
                    "neighborhood_min_mm_day": round(float(valid.min()), 2) if valid.size else None,
                    "neighborhood_max_mm_day": round(float(valid.max()), 2) if valid.size else None,
                    "neighborhood_cell_count": int(valid.size),
                    "grid_cell_center_latitude": round(float(center_lat), 4),
                    "grid_cell_center_longitude": round(float(center_lon), 4),
                }
            return summaries


def validate_interval(start: date, end: date, *, today: date | None = None) -> int:
    current_day = today or datetime.now(timezone.utc).date()
    if start < HISTORY_START:
        raise ValueError(f"CHIRPS v3 starts on {HISTORY_START.isoformat()}.")
    if end < start:
        raise ValueError("End date must be the same as or later than the start date.")
    if end > current_day:
        raise ValueError("End date cannot be in the future.")
    days = (end - start).days + 1
    if days > MAX_DAYS_PER_IMPORT:
        raise ValueError(f"Choose no more than {MAX_DAYS_PER_IMPORT} days per import.")
    return days


def cache_interval(
    start: date,
    end: date,
    progress: Callable[[int, int, str], None] | None = None,
) -> dict[str, Any]:
    """Cache CHIRPS daily summaries for every configured pilot without saving global rasters."""
    total_days = validate_interval(start, end)
    region_ids = list(REGIONS)
    records_by_region = {region_id: _load_records(region_id) for region_id in region_ids}
    requested_dates = [start + timedelta(days=index) for index in range(total_days)]
    new_days = 0
    unavailable_dates: list[str] = []

    for index, day in enumerate(requested_dates, start=1):
        date_key = day.isoformat()
        missing_regions = [region_id for region_id in region_ids if date_key not in records_by_region[region_id]]
        if missing_regions:
            try:
                summaries = _read_remote_day(day, region_ids)
            except RasterioIOError as exc:
                if not _is_missing_remote_file(exc):
                    raise RuntimeError(
                        f"Could not read the public CHIRPS COG for {date_key} ({type(exc).__name__})."
                    ) from exc
                summaries = {}
                unavailable_dates.append(date_key)
            if summaries:
                new_days += 1
                for region_id, summary in summaries.items():
                    if region_id in missing_regions:
                        records_by_region[region_id][date_key] = summary
            elif date_key not in unavailable_dates:
                unavailable_dates.append(date_key)
            # Persist after every date so a stopped job can resume without repeating earlier reads.
            for region_id in region_ids:
                if region_id in missing_regions and date_key in records_by_region[region_id]:
                    _save_records(region_id, records_by_region[region_id])
        if progress:
            progress(index, total_days, date_key)

    for region_id in region_ids:
        if records_by_region[region_id]:
            _save_records(region_id, records_by_region[region_id])

    available_by_region = {
        region_id: sum(start.isoformat() <= key <= end.isoformat() for key in records_by_region[region_id])
        for region_id in region_ids
    }
    return {
        "start_date_utc": start.isoformat(),
        "end_date_utc": end.isoformat(),
        "requested_days": total_days,
        "new_days_read": new_days,
        "unavailable_dates": unavailable_dates,
        "available_days_by_region": available_by_region,
    }


def summarize_region(
    region_id: str,
    region: dict[str, Any],
    start: date | None = None,
    end: date | None = None,
) -> dict[str, Any]:
    records = _load_records(region_id)
    if (start is None) != (end is None):
        raise ValueError("Provide both start and end dates, or neither.")
    if start is not None and end is not None:
        requested_days = validate_interval(start, end)
        filtered = [record for key, record in sorted(records.items()) if start.isoformat() <= key <= end.isoformat()]
        range_start, range_end = start.isoformat(), end.isoformat()
    else:
        filtered = [records[key] for key in sorted(records)[-31:]]
        requested_days = len(filtered)
        range_start = filtered[0]["date_utc"] if filtered else None
        range_end = filtered[-1]["date_utc"] if filtered else None

    valid_center = [float(item["center_cell_mm_day"]) for item in filtered if item.get("center_cell_mm_day") is not None]
    valid_neighborhood = [float(item["neighborhood_mean_mm_day"]) for item in filtered if item.get("neighborhood_mean_mm_day") is not None]
    expected = requested_days if start is not None else len(filtered)
    return {
        "region_id": region_id,
        "status": "available" if filtered else "not_cached",
        "source": DATASET_NAME,
        "dataset_url": DATASET_URL,
        "source_url": SOURCE_URL,
        "repository_url": DATA_REPOSITORY_URL,
        "license_url": LICENSE_URL,
        "grid_spacing_degrees": GRID_SPACING_DEGREES,
        "grid_spacing_km_approx": 5.6,
        "aoi_source": region.get("aoi_source", "unknown"),
        "center": region.get("center"),
        "available_days": len(filtered),
        "requested_days": expected,
        "missing_days": max(0, expected - len(filtered)),
        "coverage_percent": round(100.0 * len(filtered) / expected, 1) if expected else 0.0,
        "start_date_utc": range_start,
        "end_date_utc": range_end,
        "latest_date_utc": filtered[-1]["date_utc"] if filtered else None,
        "days": filtered,
        "center_total_mm": round(sum(valid_center), 2) if valid_center and len(valid_center) == expected else None,
        "center_mean_mm_day": round(float(np.mean(valid_center)), 2) if valid_center else None,
        "neighborhood_mean_mm_day": round(float(np.mean(valid_neighborhood)), 2) if valid_neighborhood else None,
        "notice": (
            "CHIRPS v3 Final RNL is a gridded rainfall estimate on a nominal 0.05° grid (~5.6 km). "
            "Its daily values distribute five-day CHIRPS totals across days using ERA5 timing; the daily timing is not an independent rain-gauge record. "
            "The nearest cell and 3×3 neighborhood are regional context, not canal-scale rainfall, observed river level, a flood warning, or a forecast. "
            "Final data can lag; an unavailable date may not have been published yet. Values use UTC date labels and mm/day."
        ),
        "attribution": "CHIRPS v3.0, Climate Hazards Center, University of California, Santa Barbara; CC BY 4.0.",
    }


def provider_status() -> dict[str, Any]:
    by_region = {}
    for region_id in REGIONS:
        records = _load_records(region_id)
        by_region[region_id] = {
            "cached_days": len(records),
            "latest_date_utc": max(records) if records else None,
        }
    return {
        "name": DATASET_NAME,
        "status": "available",
        "configured": any(item["cached_days"] for item in by_region.values()),
        "source_url": SOURCE_URL,
        "dataset_url": DATASET_URL,
        "repository_url": DATA_REPOSITORY_URL,
        "license_url": LICENSE_URL,
        "grid_spacing_degrees": GRID_SPACING_DEGREES,
        "max_days_per_import": MAX_DAYS_PER_IMPORT,
        "cached_days_by_region": by_region,
        "notice": (
            "Public CHIRPS v3 Final rainfall COGs are read by compact 3×3 pilot windows and cached locally; "
            "global rasters are not downloaded. Use the dashboard rainfall card to choose a historical date range."
        ),
    }
