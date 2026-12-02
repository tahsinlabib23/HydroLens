from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
import numpy as np
import rasterio
from pyproj import Geod
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from rasterio.windows import from_bounds

from . import settings
from .surface_water import tile_ids_for_bbox


PIXEL_SIZE_DEGREES = 0.00025
ANNUAL_YEARS = tuple(range(1984, 2022))
MONTHLY_YEARS = tuple(range(2022, 2025))
MONTHS = tuple(range(1, 13))
YEARLY_SERVICE = (
    "https://di-jrcglobaldata.img.arcgis.com/arcgis/rest/services/"
    "GSW_Yearly_History_TimeEnabled/ImageServer/exportImage"
)
MONTHLY_BASE = (
    "https://s3.waw4-1.cloudferro.com/swift/v1/global-surface-water/"
    "download2024/monthlyhistory/VER1-5"
)
_GEOD = Geod(ellps="WGS84")


def _history_root() -> Path:
    return settings.DATA_DIR / "reference" / "gsw1_5" / "history"


def _target_grid(bbox: list[float]) -> tuple[int, int, rasterio.Affine]:
    west, south, east, north = map(float, bbox)
    width_f = (east - west) / PIXEL_SIZE_DEGREES
    height_f = (north - south) / PIXEL_SIZE_DEGREES
    width, height = round(width_f), round(height_f)
    if min(width, height) < 1 or abs(width - width_f) > 1e-5 or abs(height - height_f) > 1e-5:
        raise ValueError("The pilot AOI edges must align to the JRC 0.00025-degree grid.")
    return width, height, from_origin(west, north, PIXEL_SIZE_DEGREES, PIXEL_SIZE_DEGREES)


def yearly_path(region_id: str, year: int) -> Path:
    return _history_root() / "yearly" / region_id / f"{year}.tif"


def monthly_path(region_id: str, year: int, month: int) -> Path:
    return _history_root() / "monthly" / region_id / f"{year}-{month:02d}.tif"


def _validate_local(path: Path, bbox: list[float], valid_codes: set[int]) -> bool:
    if not path.is_file() or path.stat().st_size <= 0:
        return False
    expected_width, expected_height, expected_transform = _target_grid(bbox)
    try:
        with rasterio.open(path) as source:
            if (source.width != expected_width or source.height != expected_height
                    or source.crs is None or source.crs.to_epsg() != 4326):
                return False
            if not np.allclose(tuple(source.transform)[:6], tuple(expected_transform)[:6], atol=1e-8):
                return False
            values = source.read(1, window=((0, min(8, source.height)), (0, min(8, source.width))), masked=False)
            return bool(np.isin(values, list(valid_codes)).all())
    except (OSError, rasterio.errors.RasterioError, ValueError):
        return False


def _write_clip(path: Path, values: np.ndarray, bbox: list[float], *, description: str,
                tags: dict[str, str]) -> Path:
    width, height, transform = _target_grid(bbox)
    if values.shape != (height, width):
        raise ValueError(f"Unexpected history clip shape {values.shape}; expected {(height, width)}.")
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".part")
    profile = {
        "driver": "GTiff", "width": width, "height": height, "count": 1,
        "dtype": "uint8", "crs": "EPSG:4326", "transform": transform,
        "compress": "DEFLATE", "zlevel": 6,
    }
    try:
        with rasterio.open(temporary, "w", **profile) as destination:
            destination.write(values.astype(np.uint8, copy=False), 1)
            destination.set_band_description(1, description)
            destination.update_tags(**tags)
        temporary.replace(path)
    finally:
        if temporary.exists():
            temporary.unlink()
    return path


def download_yearly_clip(region_id: str, region: dict[str, Any], year: int) -> Path:
    if year not in ANNUAL_YEARS:
        raise ValueError(f"JRC yearly history is available here for {ANNUAL_YEARS[0]}–{ANNUAL_YEARS[-1]}.")
    bbox = list(map(float, region["bbox"]))
    path = yearly_path(region_id, year)
    if _validate_local(path, bbox, {0, 1, 2, 3}):
        return path
    width, height, _ = _target_grid(bbox)
    acquisition_ms = int(datetime(year, 6, 1, tzinfo=timezone.utc).timestamp() * 1000)
    params = {
        "bbox": ",".join(f"{value:.8f}" for value in bbox),
        "bboxSR": "4326", "imageSR": "4326", "size": f"{width},{height}",
        "format": "tiff", "pixelType": "U8", "interpolation": "RSP_NearestNeighbor",
        "renderingRule": '{"rasterFunction":"None"}',
        "time": str(acquisition_ms), "f": "image",
    }
    response = httpx.get(YEARLY_SERVICE, params=params, timeout=60, follow_redirects=True)
    response.raise_for_status()
    if "image/tiff" not in response.headers.get("content-type", "").lower():
        excerpt = response.text[:240].replace("\n", " ")
        raise RuntimeError(f"JRC yearly-history service returned a non-raster response for {year}: {excerpt}")
    with MemoryFile(response.content) as memory_file:
        with memory_file.open() as source:
            if (source.width != width or source.height != height or source.crs is None
                    or source.crs.to_epsg() != 4326):
                raise RuntimeError(f"JRC yearly-history service returned an unexpected grid for {region_id} {year}.")
            values = source.read(1, masked=False)
            if not np.isin(values, (0, 1, 2, 3)).all():
                raise RuntimeError(f"JRC yearly-history service returned unknown class codes for {year}.")
    return _write_clip(
        path, values, bbox, description="Annual JRC water class: 0 unobserved, 1 non-water, 2 seasonal, 3 permanent",
        tags={"provider": "EC JRC Global Surface Water", "product": "Yearly Water History",
              "period": str(year), "class_legend": "0=unobserved;1=not water;2=seasonal water;3=permanent water",
              "source_url": YEARLY_SERVICE},
    )


def _monthly_tile(region: dict[str, Any]) -> str:
    tiles = tile_ids_for_bbox(list(map(float, region["bbox"])))
    if len(tiles) != 1:
        raise ValueError("Each configured pilot AOI must fit within one JRC 10-degree monthly-history tile.")
    return tiles[0]


def download_monthly_clip(region_id: str, region: dict[str, Any], year: int, month: int) -> Path:
    if year not in MONTHLY_YEARS or month not in MONTHS:
        raise ValueError("JRC v1.5 monthly-history files are available here for January 2022 through December 2024.")
    bbox = list(map(float, region["bbox"]))
    path = monthly_path(region_id, year, month)
    if _validate_local(path, bbox, {0, 1, 2}):
        return path
    tile = _monthly_tile(region)
    filename = f"monthlyhistory_{tile}_v1_5_{year}_{month:02d}.tif"
    url = f"{MONTHLY_BASE}/{year}/{year}_{month:02d}/{filename}"
    west, south, east, north = bbox
    query_window = None
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif",
        GDAL_CACHEMAX=64,
    ):
        with rasterio.open(url) as source:
            if source.crs is None or source.crs.to_epsg() != 4326:
                raise RuntimeError(f"Unexpected CRS for JRC monthly-history tile {tile}.")
            if (west < source.bounds.left - 1e-8 or east > source.bounds.right + 1e-8
                    or south < source.bounds.bottom - 1e-8 or north > source.bounds.top + 1e-8):
                raise RuntimeError(f"Pilot AOI {region_id} is outside JRC tile {tile}.")
            query_window = from_bounds(west, south, east, north, source.transform).round_offsets().round_lengths()
            values = source.read(1, window=query_window, masked=False)
            if not np.isin(values, (0, 1, 2)).all():
                raise RuntimeError(f"JRC monthly-history tile contains unknown class codes for {year}-{month:02d}.")
    return _write_clip(
        path, values, bbox, description="Monthly JRC water class: 0 unobserved, 1 non-water, 2 water",
        tags={"provider": "EC JRC Global Surface Water v1.5", "product": "Monthly History",
              "period": f"{year}-{month:02d}", "class_legend": "0=unobserved;1=not water;2=water",
              "source_url": url, "tile_window": str((query_window.col_off, query_window.row_off,
                                                       query_window.width, query_window.height))},
    )


def cache_region_history(region_id: str, region: dict[str, Any]) -> tuple[int, int]:
    for year in ANNUAL_YEARS:
        download_yearly_clip(region_id, region, year)
    for year in MONTHLY_YEARS:
        for month in MONTHS:
            download_monthly_clip(region_id, region, year, month)
    return (len(ANNUAL_YEARS), len(MONTHLY_YEARS) * len(MONTHS))


def status() -> dict[str, Any]:
    regions = settings.REGIONS
    yearly_required = len(regions) * len(ANNUAL_YEARS)
    monthly_required = len(regions) * len(MONTHLY_YEARS) * len(MONTHS)
    yearly_present = sum(1 for region_id in regions for year in ANNUAL_YEARS
                         if yearly_path(region_id, year).is_file() and yearly_path(region_id, year).stat().st_size > 0)
    monthly_present = sum(1 for region_id in regions for year in MONTHLY_YEARS for month in MONTHS
                          if monthly_path(region_id, year, month).is_file()
                          and monthly_path(region_id, year, month).stat().st_size > 0)
    total_required = yearly_required + monthly_required
    total_present = yearly_present + monthly_present
    state = "available" if total_present == total_required else "partial" if total_present else "needs_download"
    return {
        "status": state,
        "yearly_available_files": yearly_present,
        "yearly_required_files": yearly_required,
        "monthly_available_files": monthly_present,
        "monthly_required_files": monthly_required,
        "available_files": total_present,
        "required_files": total_required,
        "yearly_period": f"{ANNUAL_YEARS[0]}–{ANNUAL_YEARS[-1]} annual classes",
        "monthly_period": f"{MONTHLY_YEARS[0]}-01–{MONTHLY_YEARS[-1]}-12 monthly classes",
        "source": "EC JRC Global Surface Water; AOI-clipped 30 m context",
    }


def _row_areas_m2(transform: rasterio.Affine, height: int) -> np.ndarray:
    west = float(transform.c)
    east = west + float(transform.a)
    areas = np.empty(height, dtype=np.float64)
    for row in range(height):
        north = float(transform.f + row * transform.e)
        south = north + float(transform.e)
        area, _ = _GEOD.polygon_area_perimeter(
            [west, east, east, west], [north, north, south, south]
        )
        areas[row] = abs(area)
    return areas


def _summarize(path: Path, *, annual: bool) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    with rasterio.open(path) as source:
        values = source.read(1, masked=False)
        row_areas = _row_areas_m2(source.transform, source.height)
        pixel_area = row_areas[:, None]
        if annual:
            observed = np.isin(values, (1, 2, 3))
            seasonal = values == 2
            permanent = values == 3
            water = seasonal | permanent
        else:
            observed = np.isin(values, (1, 2))
            seasonal = np.zeros(values.shape, dtype=bool)
            permanent = np.zeros(values.shape, dtype=bool)
            water = values == 2
        observed_area = float(np.sum(observed * pixel_area))
        water_area = float(np.sum(water * pixel_area))
        seasonal_area = float(np.sum(seasonal * pixel_area))
        permanent_area = float(np.sum(permanent * pixel_area))
        total_area = float(np.sum(row_areas) * source.width)
        coverage = observed_area / total_area * 100 if total_area else 0.0
        water_share = water_area / observed_area * 100 if observed_area else None
        record: dict[str, Any] = {
            "water_area_ha": round(water_area / 10000, 3),
            "water_share_of_observed_percent": round(water_share, 2) if water_share is not None else None,
            "observed_coverage_percent": round(coverage, 2),
            "observed_area_ha": round(observed_area / 10000, 3),
        }
        if annual:
            record.update({"seasonal_water_area_ha": round(seasonal_area / 10000, 3),
                           "permanent_water_area_ha": round(permanent_area / 10000, 3)})
        return record


def summarize_region_history(region_id: str) -> dict[str, Any]:
    region = settings.REGIONS.get(region_id)
    if region is None:
        source_status = status()
        return {
            "region_id": region_id,
            "status": "not_cached",
            "source_status": source_status["status"],
            "source": "EC JRC Global Surface Water Yearly History and v1.5 Monthly History",
            "source_resolution_m": 30,
            "annual_period": f"{ANNUAL_YEARS[0]}–{ANNUAL_YEARS[-1]}",
            "monthly_period": f"{MONTHLY_YEARS[0]}-01–{MONTHLY_YEARS[-1]}-12",
            "annual_class_legend": {"0": "unobserved", "1": "not water", "2": "seasonal water", "3": "permanent water"},
            "monthly_class_legend": {"0": "unobserved", "1": "not water", "2": "water"},
            "annual_available_count": 0,
            "annual_expected_count": len(ANNUAL_YEARS),
            "monthly_available_count": 0,
            "monthly_expected_count": len(MONTHLY_YEARS) * len(MONTHS),
            "annual_history": [],
            "monthly_history": [],
            "annual_water_area_trend": None,
            "scope": (
                "Pre-clipped JRC annual/monthly water history rasters are cached for the 5 seeded pilot areas; "
                "nationwide JRC historical water occurrence is still included."
            ),
            "method_caveat": "No pre-clipped annual/monthly JRC history tiles exist on disk for this custom click-anywhere area.",
        }
    annual: list[dict[str, Any]] = []
    monthly: list[dict[str, Any]] = []
    for year in ANNUAL_YEARS:
        record = _summarize(yearly_path(region_id, year), annual=True)
        if record is not None:
            annual.append({"period": str(year), **record})
    for year in MONTHLY_YEARS:
        for month in MONTHS:
            record = _summarize(monthly_path(region_id, year, month), annual=False)
            if record is not None:
                monthly.append({"period": f"{year}-{month:02d}", **record})
    source_status = status()
    annual_coverage_threshold = 50.0
    trend_rows = [row for row in annual if row["observed_coverage_percent"] >= annual_coverage_threshold]
    trend: dict[str, Any] | None = None
    if len(trend_rows) >= 12:
        x = np.array([int(row["period"]) for row in trend_rows], dtype=np.float64)
        y = np.array([row["water_area_ha"] for row in trend_rows], dtype=np.float64)
        slope = float(np.polyfit(x, y, 1)[0])
        trend = {
            "linear_water_area_slope_ha_per_year": round(slope, 3),
            "years_used": len(trend_rows),
            "period": [str(trend_rows[0]["period"]), str(trend_rows[-1]["period"])],
            "coverage_threshold_percent": annual_coverage_threshold,
            "interpretation": "Exploratory AOI water-area trend only; not bank-retreat speed, causal attribution, or a forecast.",
        }
    return {
        "region_id": region_id,
        "status": "available" if annual or monthly else "needs_download",
        "source_status": source_status["status"],
        "source": "EC JRC Global Surface Water Yearly History and v1.5 Monthly History",
        "source_resolution_m": 30,
        "annual_period": f"{ANNUAL_YEARS[0]}–{ANNUAL_YEARS[-1]}",
        "monthly_period": f"{MONTHLY_YEARS[0]}-01–{MONTHLY_YEARS[-1]}-12",
        "annual_class_legend": {"0": "unobserved", "1": "not water", "2": "seasonal water", "3": "permanent water"},
        "monthly_class_legend": {"0": "unobserved", "1": "not water", "2": "water"},
        "annual_available_count": len(annual),
        "annual_expected_count": len(ANNUAL_YEARS),
        "monthly_available_count": len(monthly),
        "monthly_expected_count": len(MONTHLY_YEARS) * len(MONTHS),
        "annual_history": annual,
        "monthly_history": monthly,
        "annual_water_area_trend": trend,
        "scope": (f"Water-class chronology over {settings.REGIONS[region_id].get('aoi_scope', 'the approximate pilot review rectangle')} at JRC 30 m resolution. It describes observed surface-water area only; it is not a bank-retreat vector, soil maturity score, encroachment finding, or forecast."),
        "method_caveat": "Annual history through 2021 is a separate JRC history service; monthly history 2022–2024 is JRC v1.5. The source notes Landsat Collection 1/2 transition offsets in newer aggregate products. The series is not adjusted for that transition and does not include 2025–2026 observations.",
    }
