from __future__ import annotations

from typing import Any, Callable

import numpy as np
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.transform import from_bounds
from shapely.geometry import shape
from shapely.ops import transform as transform_geometry

from . import settings
from .analysis import _read_optical
from .catalog import get_item
from .geo import local_utm_epsg
from .processing import finite_mean, optical_indices, subpixel_water_fraction_unmixing


FEATURE_PIXEL_SIZE_M = 10.0
MINIMUM_FEATURE_SAMPLES = 3


def _grid_for_feature(region: dict[str, Any], geometry_json: dict[str, Any]) -> tuple[dict[str, Any], np.ndarray]:
    geometry = shape(geometry_json)
    if geometry.is_empty or not geometry.is_valid or geometry.geom_type not in {"Polygon", "MultiPolygon"}:
        raise ValueError("The selected candidate must have a valid polygon geometry.")

    latitude, longitude = region["center"]
    epsg = local_utm_epsg(latitude, longitude)
    crs = f"EPSG:{epsg}"
    to_projected = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    projected = transform_geometry(to_projected, geometry)
    left, bottom, right, top = projected.bounds
    if not np.isfinite([left, bottom, right, top]).all() or right <= left or top <= bottom:
        raise ValueError("The selected candidate has no measurable projected area.")

    pixel_size = FEATURE_PIXEL_SIZE_M
    width = max(1, int(np.ceil((right - left) / pixel_size)))
    height = max(1, int(np.ceil((top - bottom) / pixel_size)))
    pixels = width * height
    max_pixels = min(int(settings.MAX_AOI_PIXELS), 1_000_000)
    if pixels > max_pixels:
        pixel_size *= np.sqrt(pixels / max_pixels)
        width = max(1, int(np.ceil((right - left) / pixel_size)))
        height = max(1, int(np.ceil((top - bottom) / pixel_size)))

    transform = from_bounds(left, bottom, right, top, width, height)
    grid = {"crs": crs, "transform": transform, "width": width, "height": height,
            "bounds": [left, bottom, right, top],
            "pixel_size_m": float(np.sqrt(abs(transform.a * transform.e)))}
    mask = geometry_mask([projected], out_shape=(height, width), transform=transform,
                         invert=True, all_touched=True)
    if not np.any(mask):
        raise ValueError("The selected candidate covers no Sentinel-2 review cells.")
    return grid, mask


def build_feature_spectral_history(region_id: str, region: dict[str, Any],
                                   feature: dict[str, Any], history_points: list[dict[str, Any]],
                                   history_job_id: str | None = None,
                                   progress: Callable[[int, str], None] | None = None) -> dict[str, Any]:
    """Summarize monthly Sentinel-2 spectra within one saved candidate polygon.

    Values are scene-level descriptive samples, not field labels, calibrated
    probabilities, or a sub-pixel measurement. Sentinel-2 SWIR1 is resampled
    to the local 10 m grid by the shared optical reader.
    """
    grid, feature_mask = _grid_for_feature(region, feature.get("geometry") or {})
    feature_cell_count = int(np.count_nonzero(feature_mask))
    points: list[dict[str, Any]] = []
    threshold = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))
    source_points = sorted(history_points, key=lambda point: str(point.get("period") or ""))[-24:]

    for point_index, point in enumerate(source_points):
        period = str(point.get("period") or "unknown")
        if progress is not None:
            percent = 5 + int(85 * point_index / max(1, len(source_points)))
            progress(percent, f"Sampling candidate scene {point_index + 1}/{len(source_points)} · {period}")
        scene_id = point.get("scene_id")
        result: dict[str, Any] = {
            "period": period,
            "status": "no_scene" if not scene_id else "processing_unavailable",
            "scene_id": scene_id,
            "acquisition_datetime": point.get("acquisition_datetime"),
            "cloud_cover_percent": point.get("cloud_cover_percent"),
            "valid_coverage_percent": 0.0,
            "valid_pixel_count": 0,
            "feature_grid_pixel_count": feature_cell_count,
            "mndwi_mean": None,
            "ndvi_mean": None,
            "ndbi_mean": None,
            "bsi_mean": None,
            "water_share_percent": None,
            "water_fraction_mean": None,
            "unmixing_residual_rmse_mean": None,
        }
        if not scene_id:
            result["notice"] = point.get("notice") or "No scene is recorded for this month in the saved AOI history."
            points.append(result)
            continue

        try:
            item = get_item("sentinel-2", str(scene_id))
            stack, _ = _read_optical(item, grid)
            indices = optical_indices(stack)
            valid = indices["valid"] & feature_mask
            valid_count = int(np.count_nonzero(valid))
            coverage = 100.0 * valid_count / feature_cell_count
            fraction, residual = subpixel_water_fraction_unmixing(stack)
            result.update({
                "status": ("low_sample" if valid_count < MINIMUM_FEATURE_SAMPLES else
                           "low_coverage" if coverage < 50.0 else "available"),
                "valid_coverage_percent": round(coverage, 2),
                "valid_pixel_count": valid_count,
                "mndwi_mean": finite_mean(indices["mndwi"], valid),
                "ndvi_mean": finite_mean(indices["ndvi"], valid),
                "ndbi_mean": finite_mean(indices["ndbi"], valid),
                "bsi_mean": finite_mean(indices["bsi"], valid),
                "water_share_percent": round(100.0 * np.count_nonzero(
                    (indices["mndwi"] >= threshold) & valid) / valid_count, 2) if valid_count else None,
                "water_fraction_mean": finite_mean(fraction, valid),
                "unmixing_residual_rmse_mean": finite_mean(residual, valid),
            })
            if valid_count < MINIMUM_FEATURE_SAMPLES:
                result["notice"] = f"Only {valid_count} valid feature pixels; at least {MINIMUM_FEATURE_SAMPLES} are required to draw a monthly point."
            elif coverage < 50.0:
                result["notice"] = "Less than half of the selected feature cells are cloud/shadow-valid this month."
        except Exception as exc:
            result["status"] = "processing_unavailable"
            result["notice"] = f"Could not read or process this month’s saved scene ({type(exc).__name__})."
        points.append(result)

    if progress is not None:
        progress(95, "Summarizing candidate spectral history")
    available_count = sum(point["status"] == "available" for point in points)
    chart_count = sum(point["status"] == "available" and point["valid_coverage_percent"] >= 50
                      for point in points)
    properties = feature.get("properties") or {}
    return {
        "status": "available" if available_count else "partial_coverage" if any(
            point["valid_pixel_count"] for point in points) else "no_valid_months",
        "region_id": region_id,
        "analysis_id": feature.get("analysis_id"),
        "feature_index": feature.get("feature_index"),
        "feature_class": properties.get("class"),
        "feature_role": properties.get("feature_role"),
        "feature_area_m2": properties.get("area_m2"),
        "spatial_scope": "selected saved candidate polygon",
        "period_start": points[0]["period"] if points else None,
        "period_end": points[-1]["period"] if points else None,
        "months_requested": len(points),
        "months_with_valid_data": sum(point["valid_pixel_count"] > 0 for point in points),
        "months_with_50_percent_coverage": chart_count,
        "minimum_pixels_for_chart_point": MINIMUM_FEATURE_SAMPLES,
        "grid_resolution_m": round(grid["pixel_size_m"], 2),
        "feature_grid_cell_count": feature_cell_count,
        "source_history_job_id": history_job_id,
        "source": "Microsoft Planetary Computer Sentinel-2 L2A scenes selected for the saved AOI monthly history",
        "metrics": ["MNDWI", "NDVI", "NDBI", "BSI", "MNDWI-threshold water-pixel share",
                    "generic two-endmember NIR/SWIR water-equivalent fraction"],
        "notice": (
            "Monthly averages are sampled inside one uncalibrated candidate polygon from the AOI history’s selected Sentinel-2 scene. "
            "Months with fewer than three valid feature pixels or less than 50% valid coverage are omitted from the chart. "
            "The polygon itself is a screening geometry pending field review. SWIR1 is natively 20 m and resampled to the local grid; "
            "the generic water fraction is uncalibrated and does not resolve sub-pixel canal width, fill cause, or a legal boundary."
        ),
        "points": points,
    }
