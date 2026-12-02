"""Read and cache 30 m Copernicus DEM DSM windows for the Bangladesh pilot AOIs."""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import rasterio
from pystac_client import Client
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from shapely.geometry import box, mapping
from shapely.ops import transform as transform_geometry

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai import terrain  # noqa: E402
from canalwatchai.geo import local_utm_epsg  # noqa: E402
from canalwatchai.settings import DATA_DIR, REGIONS, STAC_TIMEOUT_SECONDS, STAC_URL  # noqa: E402


def _target_grid(region: dict[str, Any]) -> tuple[str, tuple[int, int], rasterio.Affine, Any]:
    west, south, east, north = map(float, region["bbox"])
    latitude, longitude = region["center"]
    crs = f"EPSG:{local_utm_epsg(latitude, longitude)}"
    left, bottom, right, top = transform_bounds("EPSG:4326", crs, west, south, east, north, densify_pts=21)
    pixel_size = terrain.RESOLUTION_M
    left = math.floor(left / pixel_size) * pixel_size
    top = math.ceil(top / pixel_size) * pixel_size
    width = max(1, math.ceil((right - left) / pixel_size))
    height = max(1, math.ceil((top - bottom) / pixel_size))
    transform = from_origin(left, top, pixel_size, pixel_size)
    project = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    geometry = transform_geometry(project, box(west, south, east, north))
    return crs, (height, width), transform, geometry


def _search_items(region: dict[str, Any]) -> list[Any]:
    client = Client.open(STAC_URL, timeout=STAC_TIMEOUT_SECONDS)
    search = client.search(collections=[terrain.COLLECTION_ID], bbox=region["bbox"], max_items=100)
    items = [item for item in search.items() if item.assets.get("data")]
    if not items:
        raise RuntimeError(f"No {terrain.COLLECTION_ID} tiles intersect {region['label']}.")
    return items


def download_one(region_id: str, *, overwrite: bool = False) -> Path:
    region = REGIONS[region_id]
    destination = terrain.file_for(region_id)
    sidecar = destination.with_suffix(".json")
    if destination.is_file() and not overwrite and terrain.summarize_region({**region, "id": region_id})["status"] == "available":
        print(f"Already present: {destination}")
        return destination

    destination.parent.mkdir(parents=True, exist_ok=True)
    crs, shape, affine, geometry = _target_grid(region)
    inside_aoi = geometry_mask([mapping(geometry)], out_shape=shape, transform=affine, invert=True)
    mosaic = np.full(shape, np.nan, dtype=np.float32)
    signed_items = [planetary_computer.sign(item) for item in _search_items(region)]
    item_ids: list[str] = []
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                      CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff",
                      GDAL_HTTP_MAX_RETRY="3", GDAL_HTTP_TIMEOUT="45"):
        for item in signed_items:
            asset = item.assets["data"]
            try:
                with rasterio.open(asset.href) as source:
                    if source.crs is None:
                        raise RuntimeError(f"DEM tile {item.id} has no declared CRS.")
                    destination_values = np.full(shape, np.nan, dtype=np.float32)
                    reproject(
                        source=rasterio.band(source, 1),
                        destination=destination_values,
                        src_transform=source.transform,
                        src_crs=source.crs,
                        src_nodata=source.nodata,
                        dst_transform=affine,
                        dst_crs=crs,
                        dst_nodata=np.nan,
                        resampling=Resampling.bilinear,
                        init_dest_nodata=True,
                    )
            except (OSError, rasterio.errors.RasterioError) as exc:
                raise RuntimeError(f"Could not read public Copernicus DEM tile {item.id}: {exc}") from exc
            values = np.isfinite(destination_values) & (destination_values >= -500) & (destination_values <= 9000)
            fill = inside_aoi & values & ~np.isfinite(mosaic)
            mosaic[fill] = destination_values[fill]
            if np.any(fill):
                item_ids.append(item.id)

    valid = inside_aoi & np.isfinite(mosaic)
    if not valid.any():
        raise RuntimeError(f"Copernicus DEM tiles did not return valid cells for {region_id}.")
    valid_values = mosaic[valid]
    p10, median, p90 = np.percentile(valid_values, (10, 50, 90))
    nodata = -9999.0
    output_array = np.where(valid, mosaic, nodata).astype(np.float32)
    partial = destination.with_suffix(destination.suffix + ".part")
    profile = {
        "driver": "GTiff", "height": shape[0], "width": shape[1], "count": 1,
        "dtype": "float32", "crs": crs, "transform": affine, "nodata": nodata,
        "compress": "deflate", "predictor": 3, "tiled": True,
        "blockxsize": 256, "blockysize": 256, "BIGTIFF": "IF_SAFER",
    }
    with rasterio.open(partial, "w", **profile) as output:
        output.write(output_array, 1)
        output.set_band_description(1, "Copernicus DEM GLO-30 digital surface elevation, metres")
        output.update_tags(
            source=terrain.SOURCE,
            region_id=region_id,
            source_items=",".join(sorted(set(item_ids))),
            adapted_product_notice=terrain.ATTRIBUTION,
            liability_notice=terrain.LIABILITY_NOTICE,
            interpretation=terrain.SCOPE,
        )
    with rasterio.open(partial) as output:
        if output.count != 1 or (output.height, output.width) != shape:
            partial.unlink(missing_ok=True)
            raise RuntimeError(f"Saved DEM subset failed its raster consistency check for {region_id}.")
    partial.replace(destination)
    metadata = {
        "source": terrain.SOURCE,
        "collection_id": terrain.COLLECTION_ID,
        "catalog_url": f"{STAC_URL.rstrip('/')}/collections/{terrain.COLLECTION_ID}",
        "source_items": sorted(set(item_ids)),
        "pilot_region_id": region_id,
        "pilot_aoi_bbox_wgs84": list(map(float, region["bbox"])),
        "pilot_aoi_source": region["aoi_source"],
        "dataset_type": "digital_surface_model",
        "source_resolution_m": terrain.RESOLUTION_M,
        "processing_resolution_m": terrain.RESOLUTION_M,
        "output_crs": crs,
        "vertical_units": "metres",
        "valid_cell_count": int(valid.sum()),
        "aoi_cell_count": int(inside_aoi.sum()),
        "aoi_coverage_percent": round(float(valid.sum() / max(1, inside_aoi.sum()) * 100), 2),
        "elevation_statistics_m": {
            "minimum": round(float(valid_values.min()), 2),
            "p10": round(float(p10), 2),
            "median": round(float(median), 2),
            "p90": round(float(p90), 2),
            "maximum": round(float(valid_values.max()), 2),
            "p90_minus_p10_relief": round(float(p90 - p10), 2),
        },
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "attribution": terrain.ATTRIBUTION,
        "liability_notice": terrain.LIABILITY_NOTICE,
        "license_url": "https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM",
        "interpretation": terrain.SCOPE,
    }
    sidecar.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(f"Downloaded AOI window: {destination} ({shape[1]}x{shape[0]}, "
          f"{valid.sum():,} valid cells, {metadata['aoi_coverage_percent']}% coverage, "
          f"{destination.stat().st_size:,} bytes)")
    return destination


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=sorted(REGIONS), help="Download one Bangladesh pilot area.")
    parser.add_argument("--overwrite", action="store_true", help="Replace valid local DEM windows.")
    args = parser.parse_args()
    region_ids = [args.region_id] if args.region_id else sorted(REGIONS)
    output_root = DATA_DIR / "reference" / "copernicus_dem"
    output_root.mkdir(parents=True, exist_ok=True)
    for index, region_id in enumerate(region_ids):
        if index:
            time.sleep(1)
        download_one(region_id, overwrite=args.overwrite)
    print(f"Terrain context is stored under {output_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
