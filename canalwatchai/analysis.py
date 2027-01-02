from __future__ import annotations

import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import rasterio
import rasterio.errors
from rasterio.features import shapes
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds
from shapely.geometry import shape as shape_geometry, mapping
from shapely.ops import transform as transform_geometry
from pyproj import Transformer

from . import settings
from . import nisar_context, soilgrids, surface_water, terrain, water_persistence
from .catalog import COLLECTIONS, get_item
from .geo import local_utm_epsg, polygon_area_properties
from .processing import (
    SpectralStack, area_summary, finite_mean, optical_indices, lee_sigma_filter, sar_high_vv_structure_proxy,
    sar_to_db, sar_water_mask, sentinel_dual_water_index, fractional_area_summary,
    subpixel_water_fraction_unmixing, water_fusion,
)


OPTICAL_ASSETS = {
    "sentinel-2-l2a": {"blue": "B02", "green": "B03", "red": "B04", "nir": "B08", "swir1": "B11", "qa": "SCL"},
    # Planetary Computer keys Landsat C2 L2 assets by common name for Landsat 5/7/8/9 alike
    # (the USGS SR_B* names do not exist there, so the old mapping made every Landsat read fail).
    "landsat-c2-l2": {"blue": "blue", "green": "green", "red": "red", "nir": "nir08", "swir1": "swir16", "qa": "qa_pixel"},
}



def make_grid(region: dict[str, Any], pixel_size_m: float = 10.0) -> dict[str, Any]:
    latitude, longitude = region["center"]
    epsg = local_utm_epsg(latitude, longitude)
    left, bottom, right, top = transform_bounds("EPSG:4326", f"EPSG:{epsg}", *region["bbox"], densify_pts=21)
    pixel_size = float(pixel_size_m)
    if not math.isfinite(pixel_size) or pixel_size <= 0:
        raise ValueError("Analysis grid pixel size must be a positive number of metres.")
    width = max(1, math.ceil((right - left) / pixel_size))
    height = max(1, math.ceil((top - bottom) / pixel_size))
    pixels = width * height
    if pixels > settings.MAX_AOI_PIXELS:
        pixel_size *= math.sqrt(pixels / settings.MAX_AOI_PIXELS)
        width = max(1, math.ceil((right - left) / pixel_size))
        height = max(1, math.ceil((top - bottom) / pixel_size))
    transform = from_bounds(left, bottom, right, top, width, height)
    return {"crs": f"EPSG:{epsg}", "transform": transform, "width": width, "height": height,
            "bounds": [left, bottom, right, top], "pixel_area_m2": abs(transform.a * transform.e)}


def _read_asset(item, asset_key: str, grid: dict[str, Any], *, categorical: bool = False,
                dtype: Any = None) -> np.ndarray:
    asset = item.assets.get(asset_key)
    if asset is None:
        raise ValueError(f"Scene {item.id} does not include required asset {asset_key}.")
    fill_value = 0 if categorical else np.nan
    dtype = dtype or (np.uint8 if categorical else np.float32)
    destination = np.full((grid["height"], grid["width"]), fill_value, dtype=dtype)
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff"):
        with rasterio.open(asset.href) as src:
            reproject(
                source=rasterio.band(src, 1), destination=destination,
                src_transform=src.transform, src_crs=src.crs,
                dst_transform=grid["transform"], dst_crs=grid["crs"],
                src_nodata=src.nodata if src.nodata is not None else (0 if categorical else None),
                dst_nodata=0 if categorical else np.nan,
                resampling=Resampling.nearest if categorical else Resampling.bilinear,
                num_threads=2,
            )
    return destination


S2_OFFSET_FROM_BASELINE = "04.00"


def s2_reflectance_offset(item) -> float:
    """Sentinel-2 L2A from processing baseline 04.00 (Jan 2022) stores DN = reflectance*10000 + 1000.

    Returns the additive offset (in reflectance units) to apply after scaling by 1e-4.
    L2A is already surface reflectance, so s2:reflectance_conversion_factor (a TOA sun-distance term) is not applied.
    """
    base = str((item.properties or {}).get("s2:processing_baseline") or "")
    return -0.1 if base and base >= S2_OFFSET_FROM_BASELINE else 0.0


S2_UNUSABLE_CLASSES = [0, 1, 3, 7, 8, 9, 10, 11]  # Sentinel-2 scene classes: no data, cloud, cloud shadow, snow


def job_error(exc: Exception) -> str:
    """What to tell the person when a check fails. Errors from reading pictures hold long web addresses, so not those."""
    if isinstance(exc, rasterio.errors.RasterioError):
        return "The satellite picture server did not answer properly. Please try again in a few minutes."
    return f"{type(exc).__name__}: {str(exc)[:1000]}"


def clear_share(item, grid: dict[str, Any]) -> float:
    """Share of a place that one Sentinel-2 picture shows without cloud (0 to 1), from its small class band alone."""
    classes = _read_asset(planetary_computer.sign(item), "SCL", grid, categorical=True)
    return float(np.mean(~np.isin(classes, S2_UNUSABLE_CLASSES)))


def _read_optical(item, grid: dict[str, Any]) -> tuple[SpectralStack, str]:
    collection_id = item.collection_id or ""
    keys = OPTICAL_ASSETS.get(collection_id)
    if keys is None:
        raise ValueError(f"Unsupported optical collection {collection_id}.")
    signed = planetary_computer.sign(item)
    bands = {name: _read_asset(signed, asset, grid) for name, asset in keys.items() if name != "qa"}
    # Landsat QA_PIXEL is a 16-bit bit field; reading it as uint8 would corrupt the cloud bits.
    qa = _read_asset(signed, keys["qa"], grid, categorical=True,
                     dtype=np.uint16 if collection_id == "landsat-c2-l2" else None)
    if collection_id == "sentinel-2-l2a":
        cloud_classes = np.isin(qa, S2_UNUSABLE_CLASSES)
        valid = ~cloud_classes
        scale = 0.0001
        offset = s2_reflectance_offset(item)
    else:
        # Landsat Collection 2 Level-2 surface reflectance scale and offset.
        qa_cloud_bits = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5)
        valid = (qa & qa_cloud_bits) == 0
        scale, offset = 0.0000275, -0.2
    for band in bands.values():
        valid &= np.isfinite(band)
    return SpectralStack(bands=bands, valid=valid, scale_factor=scale, offset=offset), collection_id


def _read_sar(item, grid: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    if (item.collection_id or "") != "sentinel-1-rtc":
        raise ValueError("The SAR pair must use the Planetary Computer sentinel-1-rtc collection.")
    signed = planetary_computer.sign(item)
    vv = _read_asset(signed, "vv", grid)
    vh = _read_asset(signed, "vh", grid)
    valid = np.isfinite(vv) & np.isfinite(vh) & (vv > 0) & (vh > 0)
    if settings.SAR_SPECKLE_FILTER == "lee_sigma":
        vv = lee_sigma_filter(vv, valid, window_size=settings.SAR_LEE_SIGMA_WINDOW_SIZE,
                              equivalent_looks=settings.SAR_LEE_SIGMA_EQUIVALENT_LOOKS,
                              sigma_multiplier=settings.SAR_LEE_SIGMA_MULTIPLIER)
        vh = lee_sigma_filter(vh, valid, window_size=settings.SAR_LEE_SIGMA_WINDOW_SIZE,
                              equivalent_looks=settings.SAR_LEE_SIGMA_EQUIVALENT_LOOKS,
                              sigma_multiplier=settings.SAR_LEE_SIGMA_MULTIPLIER)
    elif settings.SAR_SPECKLE_FILTER != "none":
        raise ValueError("SAR_SPECKLE_FILTER must be 'lee_sigma' or 'none'.")
    return sar_to_db(vv), sar_to_db(vh), valid


def _write_stack(path: Path, bands: list[np.ndarray], band_names: list[str], grid: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    profile = {"driver": "GTiff", "height": grid["height"], "width": grid["width"],
               "count": len(bands), "dtype": "float32", "crs": grid["crs"],
               "transform": grid["transform"], "nodata": -9999.0,
               "compress": "DEFLATE", "predictor": 3, "tiled": True, "blockxsize": 256, "blockysize": 256}
    with rasterio.open(path, "w", **profile) as dst:
        for index, band in enumerate(bands, start=1):
            output = np.where(np.isfinite(band), band, -9999.0).astype(np.float32)
            dst.write(output, index)
            dst.set_band_description(index, band_names[index - 1])


def _features_for_mask(mask: np.ndarray, grid: dict[str, Any], class_name: str,
                       region_id: str, feature_role: str, min_pixels: int = 2) -> list[dict[str, Any]]:
    features: list[dict[str, Any]] = []
    if not np.any(mask):
        return features
    transformer = Transformer.from_crs(grid["crs"], "EPSG:4326", always_xy=True).transform
    # Four-pixel connectivity keeps diagonal neighbors as separate valid polygons.
    # Eight-pixel connectivity can create self-touching rings that Shapely rejects,
    # silently dropping candidate pixels from the downloadable vector layer.
    for geometry_json, value in shapes(mask.astype(np.uint8), mask=mask, transform=grid["transform"], connectivity=4):
        if int(value) != 1:
            continue
        geom = shape_geometry(geometry_json)
        component_pixels = int(round(geom.area / grid["pixel_area_m2"]))
        if geom.is_empty or not geom.is_valid or component_pixels < min_pixels:
            continue
        geographic = transform_geometry(transformer, geom)
        area = polygon_area_properties(mapping(geographic))
        features.append({"type": "Feature", "geometry": mapping(geographic),
                         "properties": {"class": class_name, "feature_role": feature_role,
                                        "review_status": "pending_field_verification", "region_id": region_id,
                                        "source_pixel_count": component_pixels,
                                        "minimum_component_pixels": min_pixels, **area}})
    return features


def analyze_pair(region_id: str, region: dict[str, Any], request: dict[str, Any], analysis_id: str) -> dict[str, Any]:
    before_collection = request["before"]["collection"]
    after_collection = request["after"]["collection"]
    before_config = next((cfg for cfg in COLLECTIONS.values() if cfg["id"] == before_collection), None)
    after_config = next((cfg for cfg in COLLECTIONS.values() if cfg["id"] == after_collection), None)
    if before_config is None or after_config is None:
        raise ValueError("Choose Sentinel-2, Sentinel-1 RTC, or Landsat Collection 2 scenes.")
    if before_config["kind"] != after_config["kind"] or before_collection != after_collection:
        raise ValueError("Choose before and after scenes from the same sensor collection for comparable analysis.")
    before = get_item(before_collection, request["before"]["id"], sign_assets=False)
    after = get_item(after_collection, request["after"]["id"], sign_assets=False)
    before_dt = before.datetime or datetime.fromisoformat(before.properties["start_datetime"].replace("Z", "+00:00"))
    after_dt = after.datetime or datetime.fromisoformat(after.properties["start_datetime"].replace("Z", "+00:00"))
    if before_dt >= after_dt:
        raise ValueError("The reference scene must be earlier than the comparison scene.")
    grid = make_grid(region)
    valid_sar_fraction = None
    sar_available = bool(request.get("sar_before") and request.get("sar_after"))
    mndwi_water_threshold = float(
        request.get("mndwi_water_threshold")
        if request.get("mndwi_water_threshold") is not None
        else getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05)
    )

    if before_config["kind"] == "optical":
        before_stack, _ = _read_optical(before, grid)
        after_stack, _ = _read_optical(after, grid)
        before_indices = optical_indices(before_stack)
        after_indices = optical_indices(after_stack)
        optical_valid = before_indices["valid"] & after_indices["valid"]
        if np.count_nonzero(optical_valid) < max(50, int(grid["width"] * grid["height"] * 0.025)):
            raise ValueError("Too little valid optical overlap remains. Choose clearer same-season scenes or use a paired radar analysis.")
        before_optical_water = before_indices["mndwi"] >= mndwi_water_threshold
        after_optical_water = after_indices["mndwi"] >= mndwi_water_threshold
        subpixel_before, subpixel_before_residual = subpixel_water_fraction_unmixing(before_stack)
        subpixel_after, subpixel_after_residual = subpixel_water_fraction_unmixing(after_stack)
        subpixel_water_loss = np.maximum(subpixel_before - subpixel_after, 0.0)
        subpixel_ndbi_change = after_indices["ndbi"] - before_indices["ndbi"]
        fraction_loss_threshold = float(getattr(settings, "SUBPIXEL_WATER_FRACTION_LOSS_THRESHOLD", 0.25))
        ndbi_change_threshold = float(getattr(settings, "SUBPIXEL_NDBI_CHANGE_THRESHOLD", 0.05))
        subpixel_loss_mask = ((subpixel_water_loss >= fraction_loss_threshold)
                              & (subpixel_before >= fraction_loss_threshold) & optical_valid)
        subpixel_ndbi_supported_mask = (subpixel_loss_mask & np.isfinite(subpixel_ndbi_change)
                                        & (subpixel_ndbi_change >= ndbi_change_threshold))
        optical_mean = finite_mean(after_indices["mndwi"], after_indices["valid"])
    else:
        before_indices = after_indices = None
        before_stack = after_stack = None
        before_optical_water = after_optical_water = None
        optical_valid = np.zeros((grid["height"], grid["width"]), dtype=bool)
        subpixel_before = subpixel_after = np.full((grid["height"], grid["width"]), np.nan, dtype=np.float32)
        subpixel_before_residual = subpixel_after_residual = np.full_like(subpixel_after, np.nan)
        subpixel_water_loss = np.full_like(subpixel_after, np.nan)
        subpixel_ndbi_change = np.full_like(subpixel_after, np.nan)
        subpixel_loss_mask = np.zeros((grid["height"], grid["width"]), dtype=bool)
        subpixel_ndbi_supported_mask = np.zeros_like(subpixel_loss_mask)
        fraction_loss_threshold = float(getattr(settings, "SUBPIXEL_WATER_FRACTION_LOSS_THRESHOLD", 0.25))
        ndbi_change_threshold = float(getattr(settings, "SUBPIXEL_NDBI_CHANGE_THRESHOLD", 0.05))
        optical_mean = None

    before_sar_water = after_sar_water = None
    sar_valid = None
    vv_before_db = vh_before_db = vv_after_db = vh_after_db = None
    sar_structure_before = sar_structure_after = sar_structure_change = None
    sar_mean_vv = sar_mean_vh = None
    sdwi_before = sdwi_after = sdwi_change = None
    sdwi_before_mean = sdwi_after_mean = sdwi_change_mean = None
    sar_before = sar_after = None
    if before_config["kind"] == "sar" or sar_available:
        sar_before_req = request.get("sar_before") or request["before"]
        sar_after_req = request.get("sar_after") or request["after"]
        if sar_before_req["collection"] != "sentinel-1-rtc" or sar_after_req["collection"] != "sentinel-1-rtc":
            raise ValueError("Optional radar inputs must be Sentinel-1 RTC scenes.")
        sar_before = get_item(sar_before_req["collection"], sar_before_req["id"], sign_assets=False)
        sar_after = get_item(sar_after_req["collection"], sar_after_req["id"], sign_assets=False)
        vv_before_db, vh_before_db, valid_before_sar = _read_sar(sar_before, grid)
        vv_after_db, vh_after_db, valid_after_sar = _read_sar(sar_after, grid)
        before_sar_water = sar_water_mask(vv_before_db, vh_before_db)
        after_sar_water = sar_water_mask(vv_after_db, vh_after_db)
        sar_valid = valid_before_sar & valid_after_sar
        sar_structure_before = sar_high_vv_structure_proxy(vv_before_db, vh_before_db)
        sar_structure_after = sar_high_vv_structure_proxy(vv_after_db, vh_after_db)
        sar_structure_change = sar_structure_after & ~sar_structure_before & sar_valid
        valid_sar_fraction = round(float(np.count_nonzero(sar_valid)) / sar_valid.size * 100, 2)
        sar_mean_vv = finite_mean(vv_after_db, valid_after_sar)
        sar_mean_vh = finite_mean(vh_after_db, valid_after_sar)
        sdwi_before = sentinel_dual_water_index(vv_before_db, vh_before_db)
        sdwi_after = sentinel_dual_water_index(vv_after_db, vh_after_db)
        sdwi_change = sdwi_after - sdwi_before
        sdwi_before_mean = finite_mean(sdwi_before, valid_before_sar)
        sdwi_after_mean = finite_mean(sdwi_after, valid_after_sar)
        sdwi_change_mean = finite_mean(sdwi_change, sar_valid)

    subpixel_sar_supported_mask = (
        subpixel_ndbi_supported_mask & sar_structure_change & sar_valid
        if before_config["kind"] == "optical" and sar_structure_change is not None and sar_valid is not None
        else None
    )

    def scene_record(item) -> dict[str, Any] | None:
        if item is None:
            return None
        acquired = item.datetime or item.properties.get("start_datetime")
        return {"collection": item.collection_id, "id": item.id,
                "datetime": acquired.isoformat() if hasattr(acquired, "isoformat") else acquired,
                "platform": item.properties.get("platform")}

    if before_config["kind"] == "optical":
        # where a cloud hides either photo, radar is used for both dates: a photo against a radar picture is no comparison
        before_water = water_fusion(before_optical_water, optical_valid, before_sar_water, sar_valid)
        after_water = water_fusion(after_optical_water, optical_valid, after_sar_water, sar_valid)
        valid_pair = optical_valid | (sar_valid if sar_valid is not None else False)
    else:
        before_water, after_water = before_sar_water, after_sar_water
        valid_pair = sar_valid

    water_loss = before_water & ~after_water & valid_pair
    water_gain = ~before_water & after_water & valid_pair
    if before_config["kind"] == "optical":
        vegetation_loss = water_loss & (after_indices["ndvi"] >= float(getattr(settings, "NDVI_VEGETATION_THRESHOLD", 0.25))) & after_indices["valid"]
        optical_bare_or_built_loss = (water_loss & ((after_indices["bsi"] >= float(getattr(settings, "BSI_BARE_THRESHOLD", 0.05)))
                                                    | (after_indices["ndbi"] >= float(getattr(settings, "NDBI_BUILT_THRESHOLD", 0.0))))
                                      & ~vegetation_loss & after_indices["valid"])
        radar_supported_fill = (water_loss & sar_structure_change
                                if sar_structure_change is not None else np.zeros_like(water_loss))
        bare_or_built_loss = optical_bare_or_built_loss | radar_supported_fill
        index_metrics = {
            "mndwi_after_mean": optical_mean,
            "ndvi_after_mean": finite_mean(after_indices["ndvi"], after_indices["valid"]),
            "bsi_after_mean": finite_mean(after_indices["bsi"], after_indices["valid"]),
            "ndbi_after_mean": finite_mean(after_indices["ndbi"], after_indices["valid"]),
            "water_fraction_after_percent": round(float(np.count_nonzero(after_optical_water & after_indices["valid"])) / max(1, np.count_nonzero(after_indices["valid"])) * 100, 2),
            "subpixel_water_fraction_before_mean": finite_mean(subpixel_before, optical_valid),
            "subpixel_water_fraction_after_mean": finite_mean(subpixel_after, optical_valid),
            "subpixel_water_fraction_proxy_mean": finite_mean(subpixel_after, optical_valid),
            "subpixel_water_fraction_loss_mean": finite_mean(subpixel_water_loss, optical_valid),
            "subpixel_unmixing_residual_rmse_before_mean": finite_mean(subpixel_before_residual, optical_valid),
            "subpixel_unmixing_residual_rmse_after_mean": finite_mean(subpixel_after_residual, optical_valid),
            "subpixel_ndbi_change_mean": finite_mean(subpixel_ndbi_change, optical_valid),
            "subpixel_endmembers_configured": False,
            "subpixel_endmembers_locally_calibrated": False,
        }
        cloud_free_fraction = round(float(np.count_nonzero(optical_valid)) / optical_valid.size * 100, 2)
    else:
        vegetation_loss = None  # radar alone cannot tell plants
        bare_or_built_loss = (water_loss & sar_structure_change
                              if sar_structure_change is not None else np.zeros_like(water_loss))
        index_metrics = {}
        cloud_free_fraction = None

    pixel_area = grid["pixel_area_m2"]
    loss_area = area_summary(water_loss, pixel_area)
    gain_area = area_summary(water_gain, pixel_area)
    before_water_area = area_summary(before_water & valid_pair, pixel_area)
    after_water_area = area_summary(after_water & valid_pair, pixel_area)
    vegetation_area = area_summary(vegetation_loss, pixel_area) if vegetation_loss is not None else None
    bare_built_area = area_summary(bare_or_built_loss, pixel_area)
    structure_change_area = (area_summary(sar_structure_change, pixel_area)
                             if sar_structure_change is not None else None)
    subpixel_metrics: dict[str, Any] = {}
    if before_config["kind"] == "optical":
        ndbi_support_valid = optical_valid & subpixel_ndbi_supported_mask
        subpixel_metrics = {
            "subpixel_water_equivalent_area_before": fractional_area_summary(subpixel_before, pixel_area, optical_valid),
            "subpixel_water_equivalent_area_after": fractional_area_summary(subpixel_after, pixel_area, optical_valid),
            "subpixel_water_equivalent_area_loss": fractional_area_summary(subpixel_water_loss, pixel_area, optical_valid),
            "subpixel_ndbi_supported_water_equivalent_area_loss": fractional_area_summary(
                subpixel_water_loss, pixel_area, ndbi_support_valid),
            "subpixel_water_fraction_loss_pixel_support": area_summary(subpixel_loss_mask, pixel_area),
            "subpixel_ndbi_supported_pixel_support": area_summary(subpixel_ndbi_supported_mask, pixel_area),
        }
        if subpixel_sar_supported_mask is not None:
            sar_support_valid = optical_valid & sar_valid & subpixel_sar_supported_mask
            subpixel_metrics["subpixel_sar_structure_supported_water_equivalent_area_loss"] = fractional_area_summary(
                subpixel_water_loss, pixel_area, sar_support_valid)
            subpixel_metrics["subpixel_sar_structure_supported_pixel_support"] = area_summary(
                subpixel_sar_supported_mask, pixel_area)
        else:
            subpixel_metrics["subpixel_sar_structure_supported_water_equivalent_area_loss"] = None
            subpixel_metrics["subpixel_sar_structure_supported_pixel_support"] = None
    quality_coverage = cloud_free_fraction if cloud_free_fraction is not None else valid_sar_fraction

    features: list[dict[str, Any]] = []
    if before_config["kind"] == "optical":
        features.extend(_features_for_mask(water_loss, grid, "possible_water_to_land_change", region_id,
                                           "candidate_parent"))
        features.extend(_features_for_mask(bare_or_built_loss, grid, "possible_bare_or_built_fill", region_id,
                                           "candidate_subclass"))
        features.extend(_features_for_mask(vegetation_loss, grid, "possible_vegetation_or_sediment_blockage", region_id,
                                           "candidate_subclass"))
    else:
        features.extend(_features_for_mask(water_loss, grid, "possible_water_to_land_change", region_id,
                                           "candidate_parent"))
    if before_config["kind"] == "optical" and region.get("module") == "canalwatch":
        features.extend(_features_for_mask(subpixel_ndbi_supported_mask, grid,
                                           "possible_subpixel_water_fraction_decline_with_ndbi_support",
                                           region_id, "candidate_subclass"))
        if subpixel_sar_supported_mask is not None:
            features.extend(_features_for_mask(subpixel_sar_supported_mask, grid,
                                               "possible_subpixel_fill_with_sar_structure_support",
                                               region_id, "proxy_overlay"))
    if sar_structure_change is not None:
        features.extend(_features_for_mask(sar_structure_change, grid,
                                           "possible_high_vv_structure_backscatter_change", region_id,
                                           "proxy_overlay"))
    features.extend(_features_for_mask(water_gain, grid, "possible_new_water_extent", region_id,
                                       "candidate_parent"))
    geojson = {"type": "FeatureCollection", "features": features,
               "metadata": {"analysis_id": analysis_id, "status": "screening_only", "crs": "EPSG:4326",
                            "polygonization_connectivity": 4, "minimum_component_pixels": 2,
                            "area_metrics_scope": "Full threshold-positive raster masks; one-pixel components are omitted from GeoJSON.",
                            "feature_roles": {"candidate_parent": "Complete candidate mask after the two-pixel component filter.",
                                              "candidate_subclass": "Contextual spectral or subpixel support; it may overlap a water-to-land parent mask.",
                                              "proxy_overlay": "Independent or multi-sensor backscatter proxy that may overlap candidate masks."},
                            "subpixel_geometry_notice": (f"Any subpixel-derived polygon is a full analysis-grid support cell of approximately {math.sqrt(pixel_area):.1f} m per side; it is not a sub-pixel canal boundary or measured fill footprint."),
                            "feature_class_areas_are_additive": False}}

    if before_config["kind"] == "optical":
        raster_bands = [before_indices["mndwi"], after_indices["mndwi"], after_indices["bsi"],
                        after_indices["ndbi"], after_indices["ndvi"], subpixel_before, subpixel_after,
                        subpixel_water_loss, subpixel_before_residual, subpixel_after_residual,
                        subpixel_ndbi_change, subpixel_ndbi_supported_mask.astype(np.float32),
                        np.where(valid_pair, after_water.astype(np.float32), np.nan),
                        valid_pair.astype(np.float32),
                        water_loss.astype(np.float32), water_gain.astype(np.float32)]
        band_names = ["before_mndwi", "after_mndwi", "after_bsi", "after_ndbi", "after_ndvi",
                      "before_subpixel_water_fraction", "after_subpixel_water_fraction",
                      "subpixel_water_fraction_loss", "before_subpixel_unmixing_residual_rmse",
                      "after_subpixel_unmixing_residual_rmse", "subpixel_ndbi_change",
                      "subpixel_ndbi_supported_mask", "after_water_screen", "valid_pair_mask",
                      "water_loss", "water_gain"]
    else:
        raster_bands = [before_water.astype(np.float32), after_water.astype(np.float32),
                        valid_pair.astype(np.float32),
                        water_loss.astype(np.float32), water_gain.astype(np.float32)]
        band_names = ["before_sar_water_screen", "after_sar_water_screen", "valid_pair_mask",
                      "water_loss", "water_gain"]
    if vv_after_db is not None:
        raster_bands.extend([vv_after_db, vh_after_db,
                             sar_structure_after.astype(np.float32),
                             sar_structure_change.astype(np.float32)])
        band_names.extend(["after_vv_db", "after_vh_db",
                           "after_high_vv_structure_proxy", "high_vv_structure_change"])
        if vv_before_db is not None and vh_before_db is not None:
            raster_bands.extend([vv_before_db, vh_before_db])
            band_names.extend(["before_vv_db", "before_vh_db"])
        if subpixel_sar_supported_mask is not None:
            raster_bands.append(subpixel_sar_supported_mask.astype(np.float32))
            band_names.append("subpixel_sar_structure_supported_mask")
    if sdwi_after is not None:
        raster_bands.extend([sdwi_before, sdwi_after, sdwi_change])
        band_names.extend(["before_sdwi", "after_sdwi", "sdwi_change"])

    result = {
        "id": analysis_id,
        "region_id": region_id,
        "aoi_source": region.get("aoi_source", "unknown"),
        "aoi_scope": region.get("aoi_scope", "Approximate operator-seeded pilot review area; not an official boundary."),
        "mode": "paired_scene_screening",
        "status": "preliminary_screening_pending_field_verification",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "before": {"collection": before_collection, "id": before.id, "datetime": before_dt.isoformat(), "platform": before.properties.get("platform")},
        "after": {"collection": after_collection, "id": after.id, "datetime": after_dt.isoformat(), "platform": after.properties.get("platform")},
        "radar_scenes": ({"reference": scene_record(sar_before), "comparison": scene_record(sar_after)}
                         if sar_before is not None and sar_after is not None else None),
        "radar_preprocessing": ({"speckle_filter": settings.SAR_SPECKLE_FILTER,
                                 "window_size_pixels": settings.SAR_LEE_SIGMA_WINDOW_SIZE if settings.SAR_SPECKLE_FILTER == "lee_sigma" else None,
                                 "equivalent_looks_assumption": settings.SAR_LEE_SIGMA_EQUIVALENT_LOOKS if settings.SAR_SPECKLE_FILTER == "lee_sigma" else None,
                                 "sigma_multiplier": settings.SAR_LEE_SIGMA_MULTIPLIER if settings.SAR_SPECKLE_FILTER == "lee_sigma" else None,
                                 "notice": ("Lee Sigma is a configurable screening prefilter; its parameters are not locally calibrated."
                                            if settings.SAR_SPECKLE_FILTER == "lee_sigma" else "No SAR speckle filter was applied.")}
                                if sar_before is not None and sar_after is not None else None),
        "analysis_grid": {"crs": grid["crs"], "width": grid["width"], "height": grid["height"],
                          "pixel_area_m2": round(pixel_area, 3), "pixel_size_m": round(math.sqrt(pixel_area), 3)},
        "data_quality": {"cloud_free_overlap_percent": cloud_free_fraction,
                         "radar_valid_overlap_percent": valid_sar_fraction,
                         "area_coverage_percent": quality_coverage,
                         "status": "review_quality_before_decision"},
        "metrics": {
            "water_area_before": before_water_area,
            "water_area_after": after_water_area,
            "water_to_land_change": loss_area,
            "new_water_extent": gain_area,
            "possible_vegetation_blockage": vegetation_area,
            "possible_bare_or_built_fill": bare_built_area,
            "possible_high_vv_structure_backscatter_change": structure_change_area,
            **index_metrics,
            **subpixel_metrics,
            "sar_after_mean_vv_db": sar_mean_vv,
            "sar_after_mean_vh_db": sar_mean_vh,
            "sar_before_sdwi_mean": sdwi_before_mean,
            "sar_after_sdwi_mean": sdwi_after_mean,
            "sar_sdwi_change_mean": sdwi_change_mean,
        },
        "historical_surface_water_context": surface_water.summarize_region(region),
        "soilgrids_context": soilgrids.summarize_region(region),
        "terrain_context": terrain.summarize_region(region),
        "water_persistence_context": water_persistence.summarize_region(region["id"]),
        "nisar_context": nisar_context.summarize_region(region, after_dt.isoformat() if after_dt else None),
        "fusion": {"used_sar": sar_available or before_config["kind"] == "sar",
                   "method": (("NIR/SWIR two-endmember linear water-fraction unmixing plus optical thresholds and Lee Sigma filtered Sentinel-1 screening proxies; uncalibrated"
                               if before_config["kind"] == "optical" and settings.SAR_SPECKLE_FILTER == "lee_sigma" else
                               "NIR/SWIR two-endmember linear water-fraction unmixing plus optical thresholds and unfiltered Sentinel-1 screening proxies; uncalibrated")
                              if before_config["kind"] == "optical" else
                              "Sentinel-1 RTC threshold screening with optional Lee Sigma prefilter; uncalibrated"),
                   "subpixel_water_fraction": ("two-endmember constrained least-squares unmixing of NIR/SWIR reflectance using configured generic endmembers; not locally calibrated" if before_config["kind"] == "optical" else None),
                   "subpixel_sar_support": ("candidate support requires a water-fraction decline, NDBI increase, and new high-VV/VH-contrast return; this is not a measured double-bounce signature" if subpixel_sar_supported_mask is not None else None),
                   "sar_backscatter_interpretation": "linear RTC power receives the configured speckle filter before conversion to dB; water and high-VV thresholds are configurable and uncalibrated" if (sar_available or before_config["kind"] == "sar") else None,
                   "sar_structure_proxy": "New high-VV return with VV/VH contrast; a candidate backscatter change, not proof of double-bounce scattering or construction." if (sar_available or before_config["kind"] == "sar") else None},
        "prediction": {"available": False, "reason": "A calibrated, field-validated time series is not configured; a two-scene comparison is not a forecast."},
        "crop_advisory": {"available": False, "reason": "BARI calendars and a validated local safety forecast are not connected."},
        "legal_evidence": {"available": False, "reason": "No authoritative cadastral baseline or human verification is attached."},
        "thresholds": {"mndwi_water": mndwi_water_threshold,
                       "mndwi_water_source": "per-analysis operator override" if request.get("mndwi_water_threshold") is not None else "workspace default",
                       "ndvi_vegetation": float(getattr(settings, "NDVI_VEGETATION_THRESHOLD", 0.25)),
                       "bsi_bare": float(getattr(settings, "BSI_BARE_THRESHOLD", 0.05)),
                       "ndbi_built": float(getattr(settings, "NDBI_BUILT_THRESHOLD", 0.0)),
                       "sar_vv_db": settings.SAR_VV_WATER_THRESHOLD_DB,
                       "sar_vh_db": settings.SAR_VH_WATER_THRESHOLD_DB,
                       "sar_sdwi_formula": "ln(10 * VV * VH) - 8; diagnostic only, no locally calibrated classification threshold",
                       "sar_high_vv_structure_db": settings.SAR_VV_STRUCTURE_THRESHOLD_DB,
                       "sar_vv_vh_structure_contrast_db": settings.SAR_VV_VH_STRUCTURE_CONTRAST_DB,
                       "subpixel_water_fraction_loss": fraction_loss_threshold if before_config["kind"] == "optical" else None,
                       "subpixel_ndbi_change": ndbi_change_threshold if before_config["kind"] == "optical" else None,
                       "water_endmember_nir": settings.WATER_ENDMEMBER_NIR if before_config["kind"] == "optical" else None,
                       "water_endmember_swir": settings.WATER_ENDMEMBER_SWIR if before_config["kind"] == "optical" else None,
                       "land_endmember_nir": settings.LAND_ENDMEMBER_NIR if before_config["kind"] == "optical" else None,
                       "land_endmember_swir": settings.LAND_ENDMEMBER_SWIR if before_config["kind"] == "optical" else None},
        "outputs": {"geojson": f"/api/v1/analyses/{analysis_id}/geojson",
                    "raster": f"/api/v1/analyses/{analysis_id}/raster",
                    "report": f"/api/v1/analyses/{analysis_id}/report.pdf"},
        "limitations": [
            "This is an uncalibrated two-scene screening result, not a probability, forecast, official survey, or legal finding.",
            f"AOI scope: {region.get('aoi_scope', 'Approximate pilot review area; not an official boundary.')}",
            "Water thresholds, spectral endmembers, and SAR rules require local calibration with verified ground observations.",
            ((f"The Lee Sigma filter uses a {settings.SAR_LEE_SIGMA_WINDOW_SIZE}x{settings.SAR_LEE_SIGMA_WINDOW_SIZE} window, "
              f"{settings.SAR_LEE_SIGMA_MULTIPLIER}-sigma range, and assumed equivalent number of looks "
              f"{settings.SAR_LEE_SIGMA_EQUIVALENT_LOOKS}; these parameters are not locally calibrated. ")
             if settings.SAR_SPECKLE_FILTER == "lee_sigma" else "SAR speckle filtering is disabled. ")
            + "SDWI is reported as a continuous diagnostic and is not a water-class threshold.",
            "The high-VV/VH-contrast feature is a structural-backscatter proxy, not proof of double-bounce scattering, construction, or encroachment.",
            "GeoJSON exports omit one-pixel components and may include overlapping parent, subclass, and radar-proxy features; do not sum areas across feature classes.",
            (f"Two-endmember NIR/SWIR fraction estimates use generic, locally uncalibrated reflectance values. Sentinel-2 SWIR is natively 20 m and resampled to the analysis grid (approximately {math.sqrt(pixel_area):.1f} m cells here); fractional area is an estimate, and any subpixel-derived GeoJSON polygons show full analysis-grid support cells, not sub-pixel canal boundaries." if before_config["kind"] == "optical" else "No optical subpixel-water estimate is available for this SAR-only pair."),
            ("A combined subpixel/NDBI/SAR feature is a screening proxy only; Sentinel-1 VV/VH contrast does not establish double-bounce scattering or a structure." if subpixel_sar_supported_mask is not None else "No combined optical/SAR subpixel support layer is available for this pair."),
            "Clouds, tides, river stage, vegetation, sediment, buildings, and sensor geometry can cause false detections.",
        ],
        "band_names": band_names,
        "raster_bands": raster_bands,
        "grid_transform": grid["transform"],
        "grid_crs": grid["crs"],
        "grid_width": grid["width"],
        "grid_height": grid["height"],
    }
    return {"result": result, "geojson": geojson}


def run_analysis_and_persist(analysis_id: str, region_id: str, region: dict[str, Any], request: dict[str, Any],
                             made_by: str | None = None) -> dict[str, Any]:
    from .database import analyses, engine, now_iso

    output = analyze_pair(region_id, region, request, analysis_id)
    result = output["result"]
    if made_by:
        result["made_by"] = made_by  # an automatic check; only these are ever cleaned up
    raster_path = settings.RESULTS_DIR / f"{analysis_id}.tif"
    _write_stack(raster_path, result.pop("raster_bands"), result.pop("band_names"),
                 {"height": result.pop("grid_height"), "width": result.pop("grid_width"),
                  "crs": result.pop("grid_crs"), "transform": result.pop("grid_transform")})
    result["outputs"]["raster_bytes"] = raster_path.stat().st_size
    values = {"id": analysis_id, "region_id": region_id, "module": region["module"], "mode": result["mode"],
              "before_collection": request["before"]["collection"], "before_item": request["before"]["id"],
              "after_collection": request["after"]["collection"], "after_item": request["after"]["id"],
              "result_json": result, "geojson": output["geojson"], "before_raster": None,
              "after_raster": raster_path.name, "created_at": now_iso()}
    with engine.begin() as connection:
        connection.execute(analyses.insert().values(**values))
    return {"result": result, "geojson": output["geojson"], "after_raster": raster_path.name}
