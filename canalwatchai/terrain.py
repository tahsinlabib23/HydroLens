from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

from . import settings


SOURCE = "Copernicus DEM GLO-30 via Microsoft Planetary Computer"
COLLECTION_ID = "cop-dem-glo-30"
RESOLUTION_M = 30
ATTRIBUTION = (
    "Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH "
    "2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved."
)
LIABILITY_NOTICE = (
    "The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability "
    "for any use of the Copernicus WorldDEM-30."
)
SCOPE = (
    "This is a 30 m digital surface model (DSM): elevations can include buildings, vegetation, and other surface objects. "
    "It summarizes broad surface relief over an approximate pilot AOI. It is not hydrologically conditioned "
    "and cannot resolve narrow canals or provide drainage direction, flood depth, bank-retreat rates, char age, or a forecast."
)


def file_for(region_id: str) -> Path:
    return settings.DATA_DIR / "reference" / "copernicus_dem" / region_id / "copdem_glo30_aoi_30m.tif"


def _metadata_for(path: Path) -> dict[str, Any]:
    sidecar = path.with_suffix(".json")
    if not path.is_file() or path.stat().st_size == 0 or not sidecar.is_file():
        return {}
    try:
        metadata = json.loads(sidecar.read_text(encoding="utf-8"))
        with rasterio.open(path) as dataset:
            valid = dataset.count == 1 and dataset.crs is not None and dataset.width > 0 and dataset.height > 0
        return metadata if valid else {}
    except (OSError, ValueError, TypeError, rasterio.errors.RasterioError):
        return {}


def status() -> dict[str, Any]:
    paths = [file_for(region_id) for region_id in settings.REGIONS]
    present = [path for path in paths if _metadata_for(path)]
    return {
        "configured": len(present) == len(paths),
        "available_aoi_subsets": len(present),
        "required_aoi_subsets": len(paths),
        "bytes_on_disk": sum(path.stat().st_size for path in present),
        "directory": str(settings.DATA_DIR / "reference" / "copernicus_dem"),
        "source": SOURCE,
        "collection_id": COLLECTION_ID,
        "resolution_m": RESOLUTION_M,
        "license": "Copernicus WorldDEM-30 free license; preserve source attribution and liability notice.",
    }


def summarize_region(region: dict[str, Any]) -> dict[str, Any]:
    region_id = region.get("id")
    path = file_for(region_id) if region_id in settings.REGIONS else None
    metadata = _metadata_for(path) if path else {}
    output: dict[str, Any] = {
        "source": SOURCE,
        "collection_id": COLLECTION_ID,
        "region_id": region_id,
        "dataset_type": "digital_surface_model",
        "resolution_m": RESOLUTION_M,
        "vertical_units": "metres",
        "status": "needs_download",
        "elevation": None,
        "aoi_coverage_percent": None,
        "valid_cell_count": 0,
        "source_items": [],
        "attribution": ATTRIBUTION,
        "liability_notice": LIABILITY_NOTICE,
        "scope": SCOPE,
        "download_command": (f"python scripts/download_copdem.py --region-id {region_id}"
                             if region_id in settings.REGIONS else "python scripts/download_copdem.py"),
    }
    if not metadata or not path:
        return output
    try:
        with rasterio.open(path) as dataset:
            values = np.ma.asarray(dataset.read(1, masked=True)).compressed().astype(np.float64, copy=False)
        values = values[np.isfinite(values) & (values >= -500) & (values <= 9000)]
    except (OSError, rasterio.errors.RasterioError):
        return output
    if not values.size:
        return output
    p10, median, p90 = np.percentile(values, (10, 50, 90))
    output.update({
        "status": "available",
        "elevation": {
            "minimum_m": round(float(values.min()), 2),
            "p10_m": round(float(p10), 2),
            "median_m": round(float(median), 2),
            "p90_m": round(float(p90), 2),
            "maximum_m": round(float(values.max()), 2),
            "p90_minus_p10_relief_m": round(float(p90 - p10), 2),
        },
        "aoi_coverage_percent": metadata.get("aoi_coverage_percent"),
        "valid_cell_count": int(values.size),
        "source_items": metadata.get("source_items", []),
        "retrieved_at_utc": metadata.get("retrieved_at_utc"),
        "output_crs": metadata.get("output_crs"),
        "processing_resolution_m": metadata.get("processing_resolution_m", RESOLUTION_M),
        "download_url": f"/api/v1/reference/terrain/{region_id}/raster",
    })
    return output


def compute_hand(
    dem_m: np.ndarray,
    drainage_mask: np.ndarray,
    *,
    valid_mask: np.ndarray | None = None,
    bare_earth_window_px: int = 5,
) -> tuple[np.ndarray, np.ndarray]:
    """Compute Height Above Nearest Drainage (HAND) and a bare-earth-filtered DEM in pure NumPy/SciPy.

    Copernicus GLO-30 is a DSM (trees and buildings elevate village footprints). Applying a
    morphological grey opening (`bare_earth_window_px`, ~150 m at 30 m) suppresses narrow canopy
    and rooftop spikes before referencing each valid pixel to the elevation of its nearest
    Euclidean drainage pixel. Returns `(hand_m, dem_bare_m)`.
    """
    from scipy.ndimage import distance_transform_edt, grey_opening, median_filter

    dem = np.asarray(dem_m, dtype=np.float32)
    drain = np.asarray(drainage_mask, dtype=bool)
    valid = (np.isfinite(dem) & (dem > -500) & (dem < 9000)) if valid_mask is None else (
        np.asarray(valid_mask, dtype=bool) & np.isfinite(dem) & (dem > -500) & (dem < 9000)
    )
    drain = drain & valid
    if not np.any(valid) or not np.any(drain):
        nan_arr = np.full(dem.shape, np.nan, dtype=np.float32)
        return nan_arr, nan_arr

    # Fill non-valid holes temporarily with local median / global median so morphological opening
    # does not pull boundary cells toward nodata sentinels.
    fill_val = float(np.median(dem[valid]))
    dem_filled = np.where(valid, dem, fill_val).astype(np.float32)
    if bare_earth_window_px and bare_earth_window_px > 1:
        dem_bare = grey_opening(dem_filled, size=(bare_earth_window_px, bare_earth_window_px)).astype(np.float32)
    else:
        dem_bare = dem_filled

    # Lightly smooth drainage reference elevations to avoid single-pixel radar noise on water surfaces.
    drain_ref = median_filter(dem_bare, size=3).astype(np.float32)
    _, nearest_idx = distance_transform_edt(~drain, return_indices=True)
    nearest_drain_elev = drain_ref[nearest_idx[0], nearest_idx[1]]

    hand = np.full(dem.shape, np.nan, dtype=np.float32)
    hand[valid] = np.maximum(0.0, dem_bare[valid] - nearest_drain_elev[valid])
    dem_bare_out = np.where(valid, dem_bare, np.nan).astype(np.float32)
    return hand, dem_bare_out
