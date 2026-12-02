from __future__ import annotations

import calendar
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timezone
from typing import Any, Callable
from zoneinfo import ZoneInfo

import numpy as np
from pyproj import Transformer
from rasterio.features import geometry_mask
from shapely.geometry import shape
from shapely.ops import transform as transform_geometry

from .analysis import _read_optical, make_grid
from .catalog import get_item, search_scenes
from .processing import finite_mean, optical_indices, subpixel_water_fraction_unmixing
from . import settings


BANGLADESH_TIMEZONE = ZoneInfo("Asia/Dhaka")
HISTORY_MONTHS = 24
HISTORY_PIXEL_SIZE_M = 30.0


def _month_window(year: int, month: int, today: date) -> tuple[date, date]:
    first = date(year, month, 1)
    last = date(year, month, calendar.monthrange(year, month)[1])
    return first, min(last, today)


def _month_sequence(today: date) -> list[tuple[int, int]]:
    end_index = today.year * 12 + today.month - 1
    start_index = end_index - HISTORY_MONTHS + 1
    return [((index // 12), (index % 12) + 1) for index in range(start_index, end_index + 1)]


def _discover_month(region: dict[str, Any], year: int, month: int, today: date) -> dict[str, Any]:
    start, end = _month_window(year, month, today)
    scenes = search_scenes(region, "sentinel-2", start, end, limit=100, max_cloud=100)
    if not scenes:
        return {"year": year, "month": month, "scenes": [], "error": None}

    def scene_rank(scene: dict[str, Any]) -> tuple[float, str]:
        cloud = scene.get("cloud_cover")
        try:
            cloud_score = float(cloud) if cloud is not None else 101.0
        except (TypeError, ValueError):
            cloud_score = 101.0
        return cloud_score, str(scene.get("datetime") or "")

    # Prefer the clearest item intersecting the pilot bounding window. When cloud
    # scores tie, prefer the later acquisition in the month.
    candidates = sorted(scenes, key=lambda scene: (scene_rank(scene)[0],
                                                    -_datetime_sort_key(scene.get("datetime"))))
    return {"year": year, "month": month, "scenes": candidates, "error": None}


def _datetime_sort_key(value: Any) -> float:
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return parsed.timestamp()
    except (TypeError, ValueError, OverflowError):
        return 0.0


def _aoi_mask(region: dict[str, Any], grid: dict[str, Any]) -> np.ndarray:
    geometry = shape(region["geometry_json"])
    transformer = Transformer.from_crs("EPSG:4326", grid["crs"], always_xy=True).transform
    projected_geometry = transform_geometry(transformer, geometry)
    return geometry_mask([projected_geometry], out_shape=(grid["height"], grid["width"]),
                         transform=grid["transform"], invert=True, all_touched=True)


def build_spectral_history(region_id: str, region: dict[str, Any],
                           progress: Callable[[int, str], None] | None = None) -> dict[str, Any]:
    """Build a 24-month AOI spectral summary from public Sentinel-2 scenes."""
    today = datetime.now(BANGLADESH_TIMEZONE).date()
    months = _month_sequence(today)
    grid = make_grid(region, pixel_size_m=HISTORY_PIXEL_SIZE_M)
    aoi = _aoi_mask(region, grid)
    aoi_cell_count = int(np.count_nonzero(aoi))
    if aoi_cell_count == 0:
        raise ValueError("No AOI cells fall inside the configured pilot region.")

    discoveries: dict[tuple[int, int], dict[str, Any]] = {}
    discovery_failures: list[tuple[int, int, str]] = []
    if progress:
        progress(4, "Searching the public Sentinel-2 catalog for 24 monthly candidates")
    with ThreadPoolExecutor(max_workers=4, thread_name_prefix="spectral-catalog") as pool:
        pending = {pool.submit(_discover_month, region, year, month, today): (year, month)
                   for year, month in months}
        completed = 0
        for future in as_completed(pending):
            year, month = pending[future]
            try:
                discoveries[(year, month)] = future.result()
            except Exception as exc:
                discovery_failures.append((year, month, type(exc).__name__))
                discoveries[(year, month)] = {"year": year, "month": month,
                                              "scenes": [], "error": type(exc).__name__}
            completed += 1
            if progress and completed % 4 == 0:
                progress(4 + int(completed / HISTORY_MONTHS * 8),
                         f"Catalog search complete for {completed} of {HISTORY_MONTHS} months")

    water_threshold = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))
    points: list[dict[str, Any]] = []
    for index, (year, month) in enumerate(months):
        discovery = discoveries[(year, month)]
        candidates = discovery["scenes"]
        point: dict[str, Any] = {"period": f"{year:04d}-{month:02d}", "status": "no_scene",
                                 "valid_coverage_percent": 0.0, "valid_pixel_count": 0,
                                 "scene_id": None, "acquisition_datetime": None,
                                 "cloud_cover_percent": None, "mndwi_mean": None,
                                 "ndvi_mean": None, "ndbi_mean": None, "bsi_mean": None,
                                 "water_share_percent": None, "water_fraction_mean": None,
                                 "candidate_scene_count": len(candidates), "processing_attempts": 0}
        if discovery["error"]:
            point["status"] = "catalog_unavailable"
            point["notice"] = "This month's catalog query could not be completed."
        elif candidates:
            best_scene_summary: dict[str, Any] | None = None
            processing_errors: list[str] = []
            attempted = 0
            # Public COG reads can fail transiently. Try a few clear candidates
            # and retain the one with the best valid-AOI coverage; stop once a
            # scene covers at least half the AOI.
            for scene in candidates[:3]:
                attempted += 1
                try:
                    item = get_item("sentinel-2", scene["id"])
                    stack, _ = _read_optical(item, grid)
                    indices = optical_indices(stack)
                    valid = indices["valid"] & aoi
                    valid_count = int(np.count_nonzero(valid))
                    coverage = 100.0 * valid_count / aoi_cell_count
                    water_fraction, residual = subpixel_water_fraction_unmixing(stack)
                    summary = {
                        "status": "available" if valid_count else "no_valid_pixels",
                        "valid_coverage_percent": round(coverage, 2),
                        "valid_pixel_count": valid_count,
                        "mndwi_mean": finite_mean(indices["mndwi"], valid),
                        "ndvi_mean": finite_mean(indices["ndvi"], valid),
                        "ndbi_mean": finite_mean(indices["ndbi"], valid),
                        "bsi_mean": finite_mean(indices["bsi"], valid),
                        "water_share_percent": round(100.0 * np.count_nonzero(
                            (indices["mndwi"] >= water_threshold) & valid) / valid_count, 2)
                            if valid_count else None,
                        "water_fraction_mean": finite_mean(water_fraction, valid),
                        "unmixing_residual_rmse_mean": finite_mean(residual, valid),
                        "scene_id": scene["id"],
                        "acquisition_datetime": scene.get("datetime"),
                        "cloud_cover_percent": scene.get("cloud_cover"),
                    }
                    if valid_count and summary["water_fraction_mean"] is None:
                        summary["status"] = "unmixing_unavailable"
                    if best_scene_summary is None or coverage > best_scene_summary["valid_coverage_percent"]:
                        best_scene_summary = summary
                    if coverage >= 50:
                        best_scene_summary = summary
                        break
                except Exception as exc:
                    processing_errors.append(type(exc).__name__)
            point["processing_attempts"] = attempted
            if best_scene_summary:
                point.update(best_scene_summary)
                if attempted > 1:
                    point["notice"] = f"Tried {attempted} catalog candidates to improve valid AOI coverage or recover from a scene read error."
            elif processing_errors:
                point["status"] = "processing_unavailable"
                point["notice"] = f"Could not process the first {attempted} catalog candidates ({', '.join(sorted(set(processing_errors)))})."
            else:
                point["status"] = "no_valid_pixels"
                point["notice"] = f"The first {attempted} catalog candidates had no valid pixels after cloud and shadow masking."
        points.append(point)
        if progress:
            progress(12 + int((index + 1) / HISTORY_MONTHS * 84),
                     f"Processed monthly scene {index + 1} of {HISTORY_MONTHS} ({point['period']})")

    available_count = sum(point["status"] == "available" for point in points)
    well_covered_count = sum(point["status"] == "available"
                             and point["valid_coverage_percent"] >= 50 for point in points)
    no_scene_count = sum(point["status"] == "no_scene" for point in points)
    if available_count == HISTORY_MONTHS:
        status = "available"
    elif available_count:
        status = "partial_coverage"
    else:
        status = "no_valid_months"

    current_month = f"{today.year:04d}-{today.month:02d}"
    return {
        "status": status,
        "region_id": region_id,
        "region_label": region.get("label", region_id),
        "period_start": points[0]["period"],
        "period_end": points[-1]["period"],
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "current_month": current_month,
        "months_requested": HISTORY_MONTHS,
        "months_with_valid_data": available_count,
        "months_with_50_percent_coverage": well_covered_count,
        "months_without_catalog_scene": no_scene_count,
        "aoi_source": region.get("aoi_source", "unspecified"),
        "grid_resolution_m": HISTORY_PIXEL_SIZE_M,
        "aoi_grid_cell_count": aoi_cell_count,
        "water_index_threshold": water_threshold,
        "source": "Microsoft Planetary Computer Sentinel-2 L2A STAC and cloud-optimized assets",
        "metrics": ["MNDWI", "NDVI", "NDBI", "BSI", "MNDWI-threshold water-pixel share",
                    "generic two-endmember NIR/SWIR water-equivalent fraction"],
        "notice": ("Exploratory AOI-average optical history from one clearest available Sentinel-2 scene per calendar month. "
                   "Cloud/shadow QA and valid AOI coverage are applied. Coverage gaps remain visible. "
                   "The 30 m grid and generic water-fraction endmembers are not locally calibrated; this is not a canal-width, "
                   "bankline, parcel, legal, forecast, or field-verified product."),
        "points": points,
        "catalog_query_failures": len(discovery_failures),
    }
