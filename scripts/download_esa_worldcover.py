"""Download clipped 10m ESA WorldCover 2021 (v200, CC BY 4.0) windows for all 5 Bangladesh pilots
via Microsoft Planetary Computer STAC.

Only the required pilot AOI windows are read via COG windowed reprojection.
"""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import pystac_client
import rasterio
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings

OUT_DIR = settings.DATA_DIR / "reference" / "esa_worldcover"
COLLECTION_ID = "esa-worldcover"
VERSION_YEAR = "2021"


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def download_pilot(catalog: pystac_client.Client, region_id: str, region: dict[str, Any]) -> dict[str, Any]:
    west, south, east, north = map(float, region["bbox"])
    pad = 0.005
    bbox = [west - pad, south - pad, east + pad, north + pad]
    search = catalog.search(
        collections=[COLLECTION_ID],
        bbox=bbox,
        query={"esa_worldcover:product_version": {"eq": "2.0.0"}},
    )
    items = list(search.items())
    if not items:
        search = catalog.search(collections=[COLLECTION_ID], bbox=bbox)
        items = sorted(search.items(), key=lambda it: it.datetime or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    if not items:
        raise RuntimeError(f"No ESA WorldCover items found for {region_id}.")

    # Target ~10m grid in EPSG:4326 (approx 0.000083333 deg = 1/12000 deg, native WorldCover resolution)
    res_deg = 1.0 / 12000.0
    width = max(1, int(round((bbox[2] - bbox[0]) / res_deg)))
    height = max(1, int(round((bbox[3] - bbox[1]) / res_deg)))
    dst_transform = from_bounds(bbox[0], bbox[1], bbox[2], bbox[3], width, height)
    dst_array = np.zeros((height, width), dtype=np.uint8)
    item_ids: list[str] = []

    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff"):
        for item in items:
            signed = planetary_computer.sign(item)
            asset = signed.assets.get("map")
            if asset is None:
                continue
            item_ids.append(item.id)
            tmp = np.zeros((height, width), dtype=np.uint8)
            with rasterio.open(asset.href) as src:
                reproject(
                    source=rasterio.band(src, 1),
                    destination=tmp,
                    src_transform=src.transform,
                    src_crs=src.crs,
                    dst_transform=dst_transform,
                    dst_crs="EPSG:4326",
                    src_nodata=0,
                    dst_nodata=0,
                    resampling=Resampling.nearest,
                )
            fill_mask = (dst_array == 0) & (tmp > 0)
            dst_array[fill_mask] = tmp[fill_mask]

    pilot_dir = OUT_DIR / region_id
    pilot_dir.mkdir(parents=True, exist_ok=True)
    out_tif = pilot_dir / "esa_worldcover_2021_10m.tif"
    profile = {
        "driver": "GTiff",
        "height": height,
        "width": width,
        "count": 1,
        "dtype": "uint8",
        "crs": "EPSG:4326",
        "transform": dst_transform,
        "nodata": 0,
        "compress": "deflate",
    }
    with rasterio.open(out_tif, "w", **profile) as dst:
        dst.write(dst_array, 1)
        dst.set_band_description(1, "esa_worldcover_2021_class")

    unique_vals, counts = np.unique(dst_array[dst_array > 0], return_counts=True)
    class_hist = {str(int(k)): int(v) for k, v in zip(unique_vals, counts)}
    return {
        "region_id": region_id,
        "file": str(out_tif.relative_to(settings.DATA_DIR).as_posix()),
        "shape": [height, width],
        "item_ids": item_ids,
        "sha256": _sha256(out_tif),
        "class_histogram": class_hist,
    }


def main() -> None:
    catalog = pystac_client.Client.open(settings.STAC_URL)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    records: dict[str, Any] = {}
    for region_id, region in settings.REGIONS.items():
        info = download_pilot(catalog, region_id, region)
        records[region_id] = info
        print(
            f"Downloaded {region_id}: {info['shape'][1]}x{info['shape'][0]} px, "
            f"items={len(info['item_ids'])}, classes={info['class_histogram']}"
        )

    provenance = {
        "dataset": "ESA WorldCover 10 m 2021 v200",
        "collection": COLLECTION_ID,
        "license": "CC BY 4.0",
        "attribution": "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium",
        "source_url": "https://planetarycomputer.microsoft.com/dataset/esa-worldcover",
        "downloaded_at": datetime.now(timezone.utc).isoformat(),
        "scope": "Global 10 m satellite-derived 2021 land-cover reference for model pre-training only; NOT 2026 field-verified ground truth.",
        "pilots": records,
    }
    (OUT_DIR / "source.json").write_text(json.dumps(provenance, indent=2), encoding="utf-8")
    print(f"Saved provenance to {OUT_DIR / 'source.json'}")


if __name__ == "__main__":
    main()
