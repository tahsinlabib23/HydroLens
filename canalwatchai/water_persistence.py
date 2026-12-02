from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Geod

from . import settings, water_history


SOURCE = "EC JRC Global Surface Water Yearly History and v1.5 Monthly History"
MONTHLY_COUNT = len(water_history.MONTHLY_YEARS) * len(water_history.MONTHS)
ANNUAL_COUNT = len(water_history.ANNUAL_YEARS)
NODATA = 255
_GEOD = Geod(ellps="WGS84")
SCOPE = (
    "This is a per-pixel run length of consecutive JRC non-water classifications ending at the latest map in each source period. "
    "The source periods end in 2021 and 2024 and do not describe current 2026 conditions. "
    "It is observed classification persistence, not char/land/soil age, sediment accretion, soil maturity, farmability, "
    "bank retreat, tenure, or a forecast. Annual and monthly source periods are reported separately."
)
METHOD_CAVEAT = (
    "Only pixels classified in the latest map of a period are included. The streak counts consecutive class 1 (non-water) maps "
    "backwards and stops at the first water or unobserved class. Water pixels have a zero non-water streak; unobserved pixels "
    "in the latest map are excluded. JRC annual classes through 2021 and monthly v1.5 classes for 2022–2024 are separate products "
    "and are not joined across the source transition. No 2025–2026 observations are included."
)


def _output_path(region_id: str, period: str) -> Path:
    filename = "monthly_2022-2024_nonwater_streak.tif" if period == "monthly" else "annual_1984-2021_nonwater_streak.tif"
    return settings.DATA_DIR / "reference" / "gsw1_5" / "persistence" / region_id / filename


def raster_path(region_id: str, period: str) -> Path:
    if period not in {"monthly", "annual"}:
        raise ValueError("Period must be 'monthly' or 'annual'.")
    return _output_path(region_id, period)


def _source_paths(region_id: str, period: str) -> list[Path]:
    if period == "monthly":
        return [water_history.monthly_path(region_id, year, month)
                for year in water_history.MONTHLY_YEARS for month in water_history.MONTHS]
    return [water_history.yearly_path(region_id, year) for year in water_history.ANNUAL_YEARS]


def _read_source_stack(paths: list[Path], *, period: str) -> tuple[np.ndarray, dict[str, Any]]:
    if not paths or any(not path.is_file() or path.stat().st_size == 0 for path in paths):
        raise FileNotFoundError("The complete local JRC source period is required to build persistence rasters.")
    allowed = (0, 1, 2) if period == "monthly" else (0, 1, 2, 3)
    arrays: list[np.ndarray] = []
    profile: dict[str, Any] | None = None
    grid: tuple[Any, ...] | None = None
    for path in paths:
        with rasterio.open(path) as source:
            current_grid = (source.width, source.height, source.crs, tuple(source.transform)[:6])
            if profile is None:
                profile = source.profile.copy()
                grid = current_grid
            elif current_grid != grid:
                raise ValueError(f"JRC history clips do not share one grid: {path}")
            values = source.read(1, masked=False)
            if not np.isin(values, allowed).all():
                raise ValueError(f"JRC history clip contains unknown class values: {path}")
            arrays.append(values)
    assert profile is not None
    return np.stack(arrays, axis=0), profile


def build_region_persistence(region_id: str) -> dict[str, str]:
    if region_id not in settings.REGIONS:
        raise ValueError(f"Unknown Bangladesh pilot area: {region_id}")
    written: dict[str, str] = {}
    for period in ("annual", "monthly"):
        stack, source_profile = _read_source_stack(_source_paths(region_id, period), period=period)
        latest = stack[-1]
        observed = latest != 0
        nonwater_streak = np.zeros(latest.shape, dtype=np.uint8)
        active = observed & (latest == 1)
        for index in range(stack.shape[0] - 1, -1, -1):
            continuing = active & (stack[index] == 1)
            nonwater_streak[continuing] += 1
            active = continuing
        nonwater_streak[~observed] = NODATA

        output = _output_path(region_id, period)
        output.parent.mkdir(parents=True, exist_ok=True)
        temporary = output.with_suffix(output.suffix + ".part")
        profile = {
            "driver": "GTiff", "width": source_profile["width"], "height": source_profile["height"],
            "count": 2, "dtype": "uint8", "crs": source_profile["crs"],
            "transform": source_profile["transform"], "nodata": NODATA,
            "compress": "DEFLATE", "zlevel": 6,
        }
        if period == "monthly":
            period_label = f"{water_history.MONTHLY_YEARS[0]}-01 to {water_history.MONTHLY_YEARS[-1]}-12"
            latest_label = f"{water_history.MONTHLY_YEARS[-1]}-12"
            legend = "0=unobserved;1=non-water;2=water"
        else:
            period_label = f"{water_history.ANNUAL_YEARS[0]} to {water_history.ANNUAL_YEARS[-1]} annual classifications"
            latest_label = str(water_history.ANNUAL_YEARS[-1])
            legend = "0=unobserved;1=non-water;2=seasonal water;3=permanent water"
        try:
            with rasterio.open(temporary, "w", **profile) as destination:
                destination.write(nonwater_streak, 1)
                destination.write(latest.astype(np.uint8, copy=False), 2)
                destination.set_band_description(1, "Consecutive non-water classifications ending at latest source map")
                destination.set_band_description(2, "JRC class in latest source map")
                destination.update_tags(
                    provider="EC JRC Global Surface Water",
                    source_product="Monthly History v1.5" if period == "monthly" else "Yearly Water History",
                    history_period=period_label,
                    latest_source_map=latest_label,
                    class_legend=legend,
                    metric="Run length of consecutive class 1 maps, traversed backwards from the latest source map; water=0, latest-map unobserved=nodata.",
                    method_caveat=METHOD_CAVEAT,
                    scope=SCOPE,
                )
            temporary.replace(output)
        finally:
            if temporary.exists():
                temporary.unlink()
        written[period] = str(output)
    return written


def status() -> dict[str, Any]:
    annual = [path for region_id in settings.REGIONS for path in [_output_path(region_id, "annual")] if path.is_file() and path.stat().st_size > 0]
    monthly = [path for region_id in settings.REGIONS for path in [_output_path(region_id, "monthly")] if path.is_file() and path.stat().st_size > 0]
    required = len(settings.REGIONS)
    available = sum(1 for region_id in settings.REGIONS
                    if _output_path(region_id, "annual").is_file() and _output_path(region_id, "monthly").is_file())
    return {
        "status": "available" if available == required else "partial" if annual or monthly else "needs_build",
        "available_aoi_pairs": available,
        "required_aoi_pairs": required,
        "annual_available_rasters": len(annual),
        "monthly_available_rasters": len(monthly),
        "source": SOURCE,
        "download_command": "python scripts/build_water_persistence.py",
    }


def _row_areas_m2(transform: rasterio.Affine, height: int, width: int) -> np.ndarray:
    west = float(transform.c)
    east = west + float(transform.a)
    row_areas = np.empty(height, dtype=np.float64)
    for row in range(height):
        north = float(transform.f + row * transform.e)
        south = north + float(transform.e)
        area, _ = _GEOD.polygon_area_perimeter(
            [west, east, east, west], [north, north, south, south]
        )
        row_areas[row] = abs(area)
    return np.broadcast_to(row_areas[:, None], (height, width))


def _summarize_period(region_id: str, period: str) -> dict[str, Any] | None:
    path = _output_path(region_id, period)
    if not path.is_file() or path.stat().st_size <= 0:
        return None
    try:
        with rasterio.open(path) as source:
            if source.count != 2 or source.dtypes != ("uint8", "uint8") or source.nodata != NODATA:
                return None
            streak = source.read(1, masked=False)
            latest_class = source.read(2, masked=False)
            transform = source.transform
            height, width = source.height, source.width
    except (OSError, rasterio.errors.RasterioError):
        return None
    observed = (latest_class != 0) & (streak != NODATA)
    values = streak[observed].astype(np.float64)
    if not values.size:
        return {
            "status": "no_latest_map_observations", "latest_period_coverage_percent": 0.0,
            "observed_pixel_count": 0,
        }
    pixel_areas = _row_areas_m2(transform, height, width)
    total_area = float(pixel_areas.sum())
    observed_area = float(pixel_areas[observed].sum())
    nonwater_area = float(pixel_areas[observed & (latest_class == 1)].sum())
    limits = (12, 24, 36) if period == "monthly" else (5, 10, 20, 30)
    shares = {
        str(limit): round(float(pixel_areas[observed & (streak >= limit)].sum() / observed_area * 100), 2)
        for limit in limits
    }
    count = MONTHLY_COUNT if period == "monthly" else ANNUAL_COUNT
    latest_label = f"{water_history.MONTHLY_YEARS[-1]}-12" if period == "monthly" else str(water_history.ANNUAL_YEARS[-1])
    period_label = (f"{water_history.MONTHLY_YEARS[0]}-01–{water_history.MONTHLY_YEARS[-1]}-12"
                    if period == "monthly" else f"{water_history.ANNUAL_YEARS[0]}–{water_history.ANNUAL_YEARS[-1]}")
    unit = "months" if period == "monthly" else "years"
    return {
        "status": "available",
        "period": period_label,
        "latest_source_map": latest_label,
        "latest_period_coverage_percent": round(observed_area / total_area * 100, 2) if total_area else 0.0,
        "latest_period_nonwater_share_percent": round(nonwater_area / observed_area * 100, 2) if observed_area else None,
        "observed_pixel_count": int(values.size),
        "median_streak": round(float(np.percentile(values, 50)), 1),
        "p90_streak": round(float(np.percentile(values, 90)), 1),
        "maximum_streak": int(values.max()),
        "maximum_period_count": count,
        "at_least_maximum_period_share_percent": shares.get(str(count), 0.0),
        "threshold_shares_percent": shares,
        "thresholds_unit": unit,
        "share_denominator": "area classified in the latest source map; water is included with a zero non-water streak",
        "download_url": f"/api/v1/reference/water-persistence/{region_id}/{period}/raster",
        "raster_filename": path.name,
    }


def summarize_region(region_id: str) -> dict[str, Any]:
    if region_id not in settings.REGIONS:
        return {
            "region_id": region_id,
            "status": "not_cached",
            "source": SOURCE,
            "monthly": None,
            "annual": None,
            "scope": (
                "Pre-built JRC non-water persistence rasters are cached for the 5 seeded pilot areas; "
                "nationwide JRC historical water occurrence is still included."
            ),
            "method_caveat": METHOD_CAVEAT,
            "download_command": None,
        }
    monthly = _summarize_period(region_id, "monthly")
    annual = _summarize_period(region_id, "annual")
    overall_status = "available" if monthly and annual else "partial" if monthly or annual else "needs_build"
    return {
        "region_id": region_id,
        "status": overall_status,
        "source": SOURCE,
        "monthly": monthly,
        "annual": annual,
        "scope": SCOPE,
        "method_caveat": METHOD_CAVEAT,
        "download_command": f"python scripts/build_water_persistence.py --region-id {region_id}",
    }
