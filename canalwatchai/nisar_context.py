from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.mask import mask as mask_raster
from rasterio.warp import Resampling, reproject

from . import settings


TERMS = {
    "HHHH": "HH co-polarized covariance power",
    "HVHV": "HV cross-polarized covariance power",
}
LAYER_LABELS = {**TERMS, "MASK": "GCOV valid-sample subswath mask"}
SOURCE = "NASA-ISRO NISAR L2 GCOV via NASA Harmony"
TIME_MATCH_DAYS = 5


def _output_root(region_id: str) -> Path:
    return settings.DATA_DIR / "nisar" / "harmony" / region_id


def _projected_aoi(region_id: str, destination_crs: Any) -> dict[str, Any]:
    west, south, east, north = settings.REGIONS[region_id]["bbox"]
    transformer = Transformer.from_crs("EPSG:4326", destination_crs, always_xy=True)
    divisions = 64
    ring: list[list[float]] = []
    ring.extend([list(transformer.transform(west + (east - west) * i / divisions, south))
                 for i in range(divisions + 1)])
    ring.extend([list(transformer.transform(east, south + (north - south) * i / divisions))
                 for i in range(1, divisions + 1)])
    ring.extend([list(transformer.transform(east - (east - west) * i / divisions, north))
                 for i in range(1, divisions + 1)])
    ring.extend([list(transformer.transform(west, north - (north - south) * i / divisions))
                 for i in range(1, divisions)])
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def clip_layer(region_id: str, source_path: Path, *, overwrite: bool = False) -> Path:
    if region_id not in settings.REGIONS:
        raise ValueError("Unknown Bangladesh pilot region.")
    root = _output_root(region_id).resolve()
    harmony_root = (_output_root(region_id).parent).resolve()
    source_path = source_path.resolve()
    if not source_path.is_relative_to(harmony_root) or source_path.suffix.lower() not in {".tif", ".tiff"}:
        raise ValueError("NISAR source must be a full-scene GeoTIFF under the project Harmony data tree.")
    match = re.search(r"_(HHHH|HVHV|VVVV|VHVH|RHRH|RVRV|MASK)_reformatted\.tif$", source_path.name, re.IGNORECASE)
    if not match:
        raise ValueError("Unrecognized NISAR GCOV covariance-term filename.")
    term = match.group(1).upper()
    root.mkdir(parents=True, exist_ok=True)
    output_path = root / f"{source_path.stem}_AOI.tif"
    metadata_path = output_path.with_suffix(".json")
    if output_path.is_file() and not overwrite:
        with rasterio.open(output_path) as raster:
            if raster.count == 1 and raster.width > 0 and raster.height > 0 and raster.crs:
                return output_path
        raise RuntimeError(f"Existing AOI NISAR raster is unreadable: {output_path.name}.")
    temporary_path = output_path.with_name(f".{output_path.name}.part")
    with rasterio.open(source_path) as source:
        if source.count != 1 or not source.crs:
            raise ValueError(f"The source NISAR raster is not a single-band georeferenced TIFF: {source_path.name}.")
        data, transform = mask_raster(source, [_projected_aoi(region_id, source.crs)],
                                      crop=True, filled=False, all_touched=False)
        band = np.ma.asarray(data[0])
        if term == "MASK":
            mask_values = np.asarray(band.filled(255), dtype=np.uint8)
            values = mask_values.astype(np.float64, copy=False).reshape(-1)
            positive = values[(values > 0) & (values < 255)]
        else:
            valid = (~np.ma.getmaskarray(band)) & np.isfinite(np.asarray(band.data))
            values = np.asarray(band.data, dtype=np.float64)[valid]
            positive = values[values > 0]
        if term != "MASK" and not positive.size:
            raise RuntimeError(f"The clipped {term} layer contains no positive finite pixels for {region_id}.")
        profile = source.profile.copy()
        profile.update(driver="GTiff", count=1, height=data.shape[1], width=data.shape[2],
                       transform=transform, dtype="uint8" if term == "MASK" else "float32",
                       nodata=255 if term == "MASK" else np.nan,
                       compress="deflate", predictor=2 if term == "MASK" else 3, tiled=True)
        with rasterio.open(temporary_path, "w", **profile) as destination:
            output_values = mask_values if term == "MASK" else np.asarray(band.filled(np.nan), dtype=np.float32)
            destination.write(output_values, 1)
        resolution = [abs(float(source.transform.a)), abs(float(source.transform.e))]
        source_shape = [source.height, source.width]
        source_crs = source.crs.to_string()
        source_bounds = list(source.bounds)
        clipped_shape = [int(data.shape[1]), int(data.shape[2])]
    temporary_path.replace(output_path)
    metadata = {
        "source": SOURCE,
        "source_full_scene_file": source_path.name,
        "term": term,
        "units": "valid subswath code (0=invalid, 255=outside product)" if term == "MASK" else "gamma-zero covariance power; source-reformatted units",
        "region_id": region_id,
        "pilot_aoi_source": settings.REGIONS[region_id]["aoi_source"],
        "aoi_bbox_wgs84": settings.REGIONS[region_id]["bbox"],
        "source_crs": source_crs,
        "source_resolution_m": resolution,
        "source_shape_rows_cols": source_shape,
        "clipped_shape_rows_cols": clipped_shape,
        "valid_pixel_count": int(np.count_nonzero(values != 255)) if term == "MASK" else int(values.size),
        "positive_pixel_count": int(positive.size),
        "zero_value_pixels_excluded": int(np.count_nonzero(values == 0)) if term == "MASK" else int(values.size - positive.size),
        "spatial_mean_power": float(f"{float(positive.mean()):.8g}") if term != "MASK" else None,
        "spatial_median_power": float(f"{float(np.median(positive)):.8g}") if term != "MASK" and positive.size else None,
        "spatial_p10_power": float(f"{float(np.percentile(positive, 10)):.8g}") if term != "MASK" and positive.size else None,
        "spatial_p90_power": float(f"{float(np.percentile(positive, 90)):.8g}") if term != "MASK" and positive.size else None,
        "valid_sample_pixel_count": int(np.count_nonzero((values > 0) & (values < 255))) if term == "MASK" else None,
        "invalid_sample_pixel_count": int(np.count_nonzero(values == 0)) if term == "MASK" else None,
        "outside_product_pixel_count": int(np.count_nonzero(values == 255)) if term == "MASK" else None,
        "source_scene_bounds": source_bounds,
        "clipped_at_utc": datetime.now(timezone.utc).isoformat(),
        "scope": ("Clipped GCOV valid-sample subswath mask. Values 1–254 indicate valid-sample subswath codes; 0 marks invalid averaged samples and 255 is outside the product. "
                  "The published mask can be misaligned at product edges; it is a quality screen, not a guarantee of correctness."
                  if term == "MASK" else
                  "Clipped to the approximate operator-seeded Bangladesh AOI. A single date and power term are context only; "
                  "no water, structure, or change classification is made."),
    }
    metadata_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return output_path


def _available_files(region_id: str) -> list[Path]:
    root = _output_root(region_id)
    return sorted((path for path in root.glob("*_AOI.tif") if path.is_file()), key=lambda path: path.name)


def status() -> dict[str, Any]:
    required = len(settings.REGIONS) * len(TERMS)
    present = [path for region_id in settings.REGIONS for path in _available_files(region_id)
               if any(path.name.endswith(f"_{term}_reformatted_AOI.tif") for term in TERMS)]
    covered_pairs = [(region_id, term) for region_id in settings.REGIONS for term in TERMS
                     if any(path.name.lower().endswith(f"_{term.lower()}_reformatted_aoi.tif")
                            for path in _available_files(region_id))]
    quality_mask_regions = [region_id for region_id in settings.REGIONS
                            if any(path.name.lower().endswith("_mask_reformatted_aoi.tif")
                                   for path in _available_files(region_id))]
    quality_mask_valid_sample_regions: list[str] = []
    for region_id in settings.REGIONS:
        mask_paths = [path for path in _available_files(region_id)
                      if path.name.lower().endswith("_mask_reformatted_aoi.tif")]
        for path in mask_paths:
            metadata_path = path.with_suffix(".json")
            valid_count: int | None = None
            if metadata_path.is_file():
                try:
                    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
                    metadata_count = metadata.get("valid_sample_pixel_count")
                    if isinstance(metadata_count, int):
                        valid_count = metadata_count
                except (OSError, ValueError, TypeError):
                    pass
            if valid_count is None:
                try:
                    with rasterio.open(path) as raster:
                        mask_values = raster.read(1).astype(np.float32, copy=False)
                        if raster.nodata is not None:
                            mask_values = np.where(mask_values == raster.nodata, np.nan, mask_values)
                    valid_count = int(np.count_nonzero(np.isfinite(mask_values)
                                                       & (mask_values > 0) & (mask_values < 255)))
                except (OSError, rasterio.errors.RasterioError):
                    continue
            if valid_count > 0:
                quality_mask_valid_sample_regions.append(region_id)
                break
    return {"available_aoi_layers": len(covered_pairs), "required_aoi_layers": required,
            "bytes_on_disk": sum(path.stat().st_size for path in present),
            "regions_with_aoi_layers": sorted({region_id for region_id, _term in covered_pairs}),
            "quality_mask_regions": quality_mask_regions,
            "quality_mask_region_count": len(quality_mask_regions),
            "quality_mask_valid_sample_regions": quality_mask_valid_sample_regions,
            "source": SOURCE, "context_only": True}


def _read_layer(path: Path, region_id: str) -> dict[str, Any]:
    metadata_path = path.with_suffix(".json")
    metadata: dict[str, Any] = {}
    if metadata_path.is_file():
        try:
            metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, ValueError, TypeError):
            metadata = {}
    term_match = re.search(r"_(HHHH|HVHV|MASK)_reformatted_AOI\.tif$", path.name, re.IGNORECASE)
    term = term_match.group(1).upper() if term_match else "unknown"
    with rasterio.open(path) as raster:
        resolution = [abs(float(raster.transform.a)), abs(float(raster.transform.e))]
        shape = [raster.height, raster.width]
        crs = raster.crs.to_string() if raster.crs else None
    scene_match = re.search(r"_[A-Z]_(\d{8}T\d{6})(?:_|$)",
                            metadata.get("source_full_scene_file", path.name))
    acquisition = None
    if scene_match:
        acquisition = datetime.strptime(scene_match.group(1), "%Y%m%dT%H%M%S").replace(tzinfo=timezone.utc).isoformat()
    return {
        "term": term,
        "label": LAYER_LABELS.get(term, "NISAR covariance power term"),
        "units": metadata.get("units", "gamma-zero covariance power; source-reformatted units"),
        "source": metadata.get("source", SOURCE),
        "acquisition_datetime_utc": acquisition,
        "resolution_m": resolution,
        "width": shape[1], "height": shape[0], "crs": crs,
        "positive_pixel_count": metadata.get("positive_pixel_count"),
        "valid_pixel_count": metadata.get("valid_pixel_count"),
        "spatial_median_power": metadata.get("spatial_median_power"),
        "spatial_p10_power": metadata.get("spatial_p10_power"),
        "spatial_p90_power": metadata.get("spatial_p90_power"),
        "zero_value_pixels_excluded": int(metadata.get("valid_pixel_count", 0) or 0) - int(metadata.get("positive_pixel_count", 0) or 0),
        "valid_sample_pixel_count": metadata.get("valid_sample_pixel_count"),
        "invalid_sample_pixel_count": metadata.get("invalid_sample_pixel_count"),
        "outside_product_pixel_count": metadata.get("outside_product_pixel_count"),
        "download_url": f"/api/v1/nisar/files/{region_id}/{path.name}",
        "scope": metadata.get("scope", "Approximate AOI-clipped single-date covariance power; context only."),
    }


def summarize_region(region: dict[str, Any], reference_datetime: str | None = None) -> dict[str, Any]:
    region_id = region.get("id")
    output: dict[str, Any] = {
        "source": SOURCE,
        "region_id": region_id,
        "status": "needs_extraction",
        "layers": {},
        "acquisition_datetime_utc": None,
        "temporal_alignment": None,
        "scope": ("NISAR L-band Gamma-zero covariance power, clipped to the approximate operator-seeded pilot AOI. "
                  "These single-date layers are for human context only; no NISAR water, structure, or change classifier is applied."),
    }
    if region_id not in settings.REGIONS:
        return output
    scenes: dict[str, dict[str, dict[str, Any]]] = {}
    latest_by_term: dict[str, dict[str, Any]] = {}
    masks_by_acquisition: dict[str, dict[str, Any]] = {}
    for path in _available_files(region_id):
        layer = _read_layer(path, region_id)
        term = layer.get("term")
        acquired = layer.get("acquisition_datetime_utc")
        if term == "MASK":
            if acquired:
                masks_by_acquisition[acquired] = layer
            continue
        if term not in TERMS:
            continue
        if acquired:
            scenes.setdefault(acquired, {})[term] = layer
        current = latest_by_term.get(term)
        if current is None or (layer.get("acquisition_datetime_utc") or "") > (current.get("acquisition_datetime_utc") or ""):
            latest_by_term[term] = layer

    paired_scenes = [(acquired, layers) for acquired, layers in scenes.items()
                     if all(term in layers for term in TERMS)]
    selected_scene: tuple[str, dict[str, dict[str, Any]]] | None = None
    reference: datetime | None = None
    if reference_datetime:
        try:
            reference = datetime.fromisoformat(reference_datetime.replace("Z", "+00:00"))
            if reference.tzinfo is None:
                reference = reference.replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            reference = None
    if paired_scenes:
        if reference:
            selected_scene = min(
                paired_scenes,
                key=lambda item: abs((datetime.fromisoformat(item[0].replace("Z", "+00:00")) - reference).total_seconds()),
            )
        else:
            selected_scene = max(paired_scenes, key=lambda item: item[0])
    if selected_scene:
        for term in TERMS:
            output["layers"][term] = selected_scene[1][term]
    else:
        for term in TERMS:
            output["layers"][term] = latest_by_term.get(term)
    available = [layer for layer in output["layers"].values() if layer]
    if not available:
        return output
    dates = [layer["acquisition_datetime_utc"] for layer in available if layer.get("acquisition_datetime_utc")]
    output["acquisition_datetime_utc"] = selected_scene[0] if selected_scene else (max(dates) if dates else None)
    output["status"] = "available" if len(available) == len(TERMS) else "partial"
    output["quality_mask"] = masks_by_acquisition.get(output["acquisition_datetime_utc"])
    if output["quality_mask"]:
        valid_samples = int(output["quality_mask"].get("valid_sample_pixel_count") or 0)
        invalid_samples = int(output["quality_mask"].get("invalid_sample_pixel_count") or 0)
        outside_samples = int(output["quality_mask"].get("outside_product_pixel_count") or 0)
        output["quality_mask_status"] = "has_valid_samples" if valid_samples else "no_valid_samples"
        output["quality_mask_summary"] = {
            "valid_sample_pixel_count": valid_samples,
            "invalid_sample_pixel_count": invalid_samples,
            "outside_product_pixel_count": outside_samples,
        }
    else:
        output["quality_mask_status"] = "missing"
        output["quality_mask_summary"] = None
    if reference_datetime and output["acquisition_datetime_utc"]:
        try:
            reference = datetime.fromisoformat(reference_datetime.replace("Z", "+00:00"))
            acquisition = datetime.fromisoformat(output["acquisition_datetime_utc"].replace("Z", "+00:00"))
            if reference.tzinfo is None:
                reference = reference.replace(tzinfo=timezone.utc)
            difference = abs((reference - acquisition).total_seconds()) / 86400
            output["temporal_alignment"] = {
                "reference_datetime": reference.isoformat(),
                "absolute_difference_days": round(difference, 2),
                "within_five_days": difference <= TIME_MATCH_DAYS,
                "criterion_days": TIME_MATCH_DAYS,
            }
        except (TypeError, ValueError):
            output["temporal_alignment"] = {"available": False, "reason": "The paired-scene reference time could not be parsed."}
    return output


def compare_screen_to_nisar(region_id: str, comparison_datetime: str | None,
                            grid: dict[str, Any], candidate_mask: np.ndarray,
                            analysis_valid_mask: np.ndarray) -> dict[str, Any]:
    """Summarize NISAR HH/HV over a paired-screen mask without changing the screen.

    The optical/radar masks are projected onto the native NISAR grid so the sample
    counts remain at the NISAR source resolution. This is a descriptive,
    single-date cross-sensor comparison, not a calibrated classifier or confidence
    score.
    """
    base: dict[str, Any] = {
        "source": SOURCE,
        "status": "unavailable",
        "classification_effect": "none",
        "comparison_datetime_utc": comparison_datetime,
        "time_match_limit_days": TIME_MATCH_DAYS,
        "interpretation": (
            "Single-date HH/HV distributions are compared with the preliminary screen mask only. "
            "NISAR does not change candidate classes, areas, thresholds, or confidence; this is not a change detector."
        ),
    }
    if region_id not in settings.REGIONS:
        return {**base, "reason": "Unknown Bangladesh pilot region."}
    if not comparison_datetime:
        return {**base, "reason": "The analysis comparison-scene time is unavailable."}

    try:
        reference = datetime.fromisoformat(comparison_datetime.replace("Z", "+00:00"))
        if reference.tzinfo is None:
            reference = reference.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return {**base, "reason": "The analysis comparison-scene time could not be parsed."}

    expected_shape = (int(grid["height"]), int(grid["width"]))
    candidate = np.asarray(candidate_mask, dtype=bool)
    analysis_valid = np.asarray(analysis_valid_mask, dtype=bool)
    if candidate.shape != expected_shape or analysis_valid.shape != expected_shape:
        return {**base, "reason": "The screen masks do not match the analysis grid."}

    scenes: dict[str, dict[str, Path]] = {}
    for path in _available_files(region_id):
        layer = _read_layer(path, region_id)
        term = layer.get("term")
        acquired = layer.get("acquisition_datetime_utc")
        if (term in TERMS or term == "MASK") and acquired:
            scenes.setdefault(acquired, {})[term] = path
    paired = []
    for acquired, paths in scenes.items():
        if not all(term in paths for term in TERMS):
            continue
        scene_time = datetime.fromisoformat(acquired.replace("Z", "+00:00"))
        difference = abs((scene_time - reference).total_seconds()) / 86400
        paired.append((difference, scene_time, paths))
    if not paired:
        return {**base, "status": "no_matching_terms",
                "reason": "No local NISAR acquisition has both HH and HV AOI layers."}

    difference, scene_time, paths = min(paired, key=lambda item: (item[0], item[1]))
    alignment = {"acquisition_datetime_utc": scene_time.isoformat(),
                 "absolute_difference_days": round(difference, 2),
                 "within_five_days": difference <= TIME_MATCH_DAYS}
    if difference > TIME_MATCH_DAYS:
        return {**base, "status": "outside_time_window", "temporal_alignment": alignment,
                "reason": "The nearest local NISAR HH/HV pair is outside the five-day comparison-scene window."}
    if "MASK" not in paths:
        return {**base, "status": "quality_mask_missing", "temporal_alignment": alignment,
                "reason": "This time-matched NISAR acquisition has no local GCOV valid-sample mask; request it before comparing radar values."}

    try:
        source_arrays: dict[str, np.ndarray] = {}
        source_resolution: list[float] | None = None
        source_shape: tuple[int, int] | None = None
        source_transform = None
        source_crs = None
        for term in (*TERMS.keys(), "MASK"):
            with rasterio.open(paths[term]) as raster:
                if raster.count != 1 or raster.crs is None:
                    raise ValueError("The local NISAR AOI layer is not a single-band georeferenced raster.")
                if source_shape is None:
                    source_shape = (raster.height, raster.width)
                    source_transform = raster.transform
                    source_crs = raster.crs
                    source_resolution = [abs(float(value)) for value in raster.res]
                elif ((raster.height, raster.width) != source_shape
                      or raster.transform != source_transform or raster.crs != source_crs):
                    raise ValueError("The local NISAR HH and HV AOI grids do not match.")
                data = raster.read(1).astype(np.float32, copy=False)
                if raster.nodata is not None:
                    if np.isnan(raster.nodata):
                        data = np.where(np.isfinite(data), data, np.nan)
                    else:
                        data = np.where(data == raster.nodata, np.nan, data)
                source_arrays[term] = data

        assert source_shape is not None and source_transform is not None and source_crs is not None
        assert source_resolution is not None
        mapped_candidate = np.full(source_shape, 255, dtype=np.uint8)
        mapped_valid = np.full(source_shape, 255, dtype=np.uint8)
        for source_mask, destination in ((candidate, mapped_candidate), (analysis_valid, mapped_valid)):
            reproject(
                source=source_mask.astype(np.uint8), destination=destination,
                src_transform=grid["transform"], src_crs=grid["crs"],
                dst_transform=source_transform, dst_crs=source_crs,
                dst_nodata=255, resampling=Resampling.nearest, num_threads=2,
            )

        hh = source_arrays["HHHH"]
        hv = source_arrays["HVHV"]
        mask = source_arrays["MASK"]
        # GCOV mask codes 1..254 identify fully-focused valid subswaths;
        # 0 is invalid and 255 is outside the acquisition footprint.
        mask_valid = np.isfinite(mask) & (mask > 0) & (mask < 255)
        nisar_valid = np.isfinite(hh) & np.isfinite(hv) & (hh > 0) & (hv > 0) & mask_valid
        common = nisar_valid & (mapped_valid == 1)
        candidate_samples = common & (mapped_candidate == 1)
        other_samples = common & (mapped_candidate == 0)
        hh_db = np.full(source_shape, np.nan, dtype=np.float32)
        hv_db = np.full(source_shape, np.nan, dtype=np.float32)
        hh_db[nisar_valid] = 10.0 * np.log10(hh[nisar_valid])
        hv_db[nisar_valid] = 10.0 * np.log10(hv[nisar_valid])
        contrast_db = hh_db - hv_db

        def medians(mask: np.ndarray) -> dict[str, float | None]:
            def median(values: np.ndarray) -> float | None:
                selected = values[mask & np.isfinite(values)]
                return round(float(np.median(selected)), 3) if selected.size else None
            return {"hh_median_db": median(hh_db), "hv_median_db": median(hv_db),
                    "hh_hv_contrast_median_db": median(contrast_db)}

        candidate_stats = medians(candidate_samples)
        other_stats = medians(other_samples)
        contrast_delta = (
            round(candidate_stats["hh_hv_contrast_median_db"] - other_stats["hh_hv_contrast_median_db"], 3)
            if candidate_stats["hh_hv_contrast_median_db"] is not None
            and other_stats["hh_hv_contrast_median_db"] is not None else None
        )
        domain_count = int(np.count_nonzero(mapped_valid != 255))
        common_count = int(np.count_nonzero(common))
        coverage = round(common_count / domain_count * 100, 2) if domain_count else 0.0
        mask_valid_count = int(np.count_nonzero(mask_valid))
        mask_invalid_count = int(np.count_nonzero(np.isfinite(mask) & (mask == 0)))
        mask_fill_count = int(np.count_nonzero(~np.isfinite(mask)))
        if common_count:
            diagnostic_status = "time_matched_context_only"
            diagnostic_reason = None
        elif not mask_valid_count or not np.any(nisar_valid):
            diagnostic_status = "no_valid_nisar_samples"
            diagnostic_reason = (
                f"NASA GCOV's valid-sample mask leaves no usable HH/HV pixels in this approximate AOI "
                f"({mask_valid_count} valid, {mask_invalid_count} invalid, {mask_fill_count} fill pixels). "
                "NISAR was excluded from the comparison."
            )
        else:
            diagnostic_status = "no_common_valid_pixels"
            diagnostic_reason = (
                "No fully-valid NISAR pixels overlap the valid analysis grid after nearest-neighbour alignment. "
                "NISAR was excluded from the comparison."
            )
        return {
            **base,
            "status": diagnostic_status,
            "quality_mask_used": True,
            "reason": diagnostic_reason,
            "temporal_alignment": alignment,
            "source_resolution_m": source_resolution,
            "native_nisar_grid_shape_rows_cols": list(source_shape),
            "mask_alignment": "Preliminary screen masks were nearest-neighbour projected to native NISAR pixels.",
            "mask_valid_sample_pixel_count": mask_valid_count,
            "mask_invalid_sample_pixel_count": mask_invalid_count,
            "mask_fill_pixel_count": mask_fill_count,
            "nisar_valid_pixel_count": int(np.count_nonzero(nisar_valid)),
            "analysis_domain_pixel_count": domain_count,
            "common_valid_pixel_count": common_count,
            "common_valid_coverage_percent": coverage,
            "candidate_pixel_count": int(np.count_nonzero(candidate_samples)),
            "other_valid_pixel_count": int(np.count_nonzero(other_samples)),
            "candidate_medians": candidate_stats,
            "other_valid_medians": other_stats,
            "candidate_minus_other_hh_hv_contrast_db": contrast_delta,
        }
    except (OSError, ValueError, rasterio.errors.RasterioError) as exc:
        return {**base, "status": "diagnostic_unavailable",
                "temporal_alignment": alignment,
                "reason": f"The local NISAR comparison could not be read or aligned ({type(exc).__name__})."}
