"""Download small ISRIC SoilGrids WCS subsets for the Bangladesh pilot AOIs."""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
import rasterio
from rasterio.io import MemoryFile
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai import soilgrids  # noqa: E402
from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


WCS_ENDPOINT = "https://maps.isric.org/mapserv"
WCS_CRS = "http://www.opengis.net/def/crs/EPSG/0/152160"
IGH_PROJ4 = "+proj=igh +datum=WGS84 +no_defs +towgs84=0,0,0"
REGION_TO_IGH = Transformer.from_crs("EPSG:4326", IGH_PROJ4, always_xy=True)


def projected_bounds(bbox: list[float]) -> tuple[float, float, float, float]:
    west, south, east, north = bbox
    projected: list[tuple[float, float]] = []
    samples = 32
    for index in range(samples + 1):
        fraction = index / samples
        longitude = west + (east - west) * fraction
        latitude = south + (north - south) * fraction
        projected.extend((REGION_TO_IGH.transform(longitude, south),
                          REGION_TO_IGH.transform(longitude, north),
                          REGION_TO_IGH.transform(west, latitude),
                          REGION_TO_IGH.transform(east, latitude)))
    x_values = [point[0] for point in projected]
    y_values = [point[1] for point in projected]
    if not all(map(lambda value: value == value and abs(value) < 1e20, x_values + y_values)):
        raise ValueError("Could not transform the pilot bounds into the SoilGrids CRS.")
    return min(x_values), min(y_values), max(x_values), max(y_values)


def valid_existing_file(path: Path) -> bool:
    try:
        with rasterio.open(path) as source:
            return source.count == 1 and source.width > 0 and source.height > 0
    except rasterio.errors.RasterioError:
        return False


def download_one(client: httpx.Client, region_id: str, property_code: str, *, overwrite: bool) -> Path:
    description = soilgrids.PROPERTIES[property_code]
    destination = soilgrids.file_for(region_id, property_code)
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.is_file() and not overwrite:
        if valid_existing_file(destination):
            print(f"Already present: {destination}")
            return destination
        raise RuntimeError(f"Existing raster is unreadable: {destination}; rerun with --overwrite to replace it.")

    west, south, east, north = projected_bounds(REGIONS[region_id]["bbox"])
    coverage = f"{property_code}_{soilgrids.DEPTH}_{soilgrids.QUANTILE}"
    params = [
        ("map", f"/map/{property_code}.map"),
        ("SERVICE", "WCS"), ("VERSION", "2.0.1"), ("REQUEST", "GetCoverage"),
        ("COVERAGEID", coverage), ("FORMAT", "GEOTIFF_INT16"),
        ("SUBSET", f"X({west:.3f},{east:.3f})"),
        ("SUBSET", f"Y({south:.3f},{north:.3f})"),
        ("SUBSETTINGCRS", WCS_CRS), ("OUTPUTCRS", WCS_CRS),
        ("RESX", "250"), ("RESY", "250"),
    ]
    response = client.get(WCS_ENDPOINT, params=params)
    response.raise_for_status()
    content = response.content
    if content[:2] not in (b"II", b"MM"):
        raise RuntimeError(f"ISRIC WCS did not return a GeoTIFF for {coverage}: {content[:240]!r}")
    with MemoryFile(content) as memory_file:
        with memory_file.open() as raster:
            if raster.count != 1 or raster.width < 1 or raster.height < 1:
                raise RuntimeError(f"ISRIC WCS returned an unexpected raster for {coverage}.")
            shape = (raster.height, raster.width)
            source_cells = raster.read(1, masked=True).compressed()
            source_cell_count = int(source_cells.size)
            zero_value_cells = int((source_cells == 0).sum())
            positive_prediction_cells = int((source_cells > 0).sum())

    partial = destination.with_suffix(destination.suffix + ".part")
    partial.write_bytes(content)
    with rasterio.open(partial) as raster:
        if raster.count != 1 or (raster.height, raster.width) != shape:
            partial.unlink(missing_ok=True)
            raise RuntimeError(f"Saved SoilGrids raster could not be read consistently: {coverage}.")
    partial.replace(destination)
    metadata = {
        "source": soilgrids.SOURCE,
        "source_url": f"{WCS_ENDPOINT}?map=/map/{property_code}.map",
        "coverage_id": coverage,
        "property": description["label"],
        "depth": "0–5 cm",
        "prediction_quantile": "Q0.5 median prediction per cell",
        "raw_units": description["raw_units"],
        "display_units": description["units"],
        "scale_factor": description["scale_factor"],
        "resolution_m": soilgrids.RESOLUTION_M,
        "source_cell_count": source_cell_count,
        "zero_value_cells_excluded": zero_value_cells,
        "positive_prediction_cell_count": positive_prediction_cells,
        "pilot_region_id": region_id,
        "pilot_aoi_source": REGIONS[region_id]["aoi_source"],
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "license": soilgrids.LICENSE,
        "interpretation": "Modeled regional context only; not field soil data or a soil age/maturity estimate.",
    }
    destination.with_suffix(".json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    print(f"Downloaded {destination.name} for {region_id}: {shape[1]}x{shape[0]} cells, "
          f"{positive_prediction_cells} positive predictions, {zero_value_cells} zero-valued cells excluded, "
          f"{destination.stat().st_size:,} bytes")
    return destination


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=sorted(REGIONS), help="Download only one Bangladesh pilot area.")
    parser.add_argument("--property", choices=("all", *soilgrids.PROPERTIES), default="all")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing local SoilGrids subsets.")
    args = parser.parse_args()
    region_ids = [args.region_id] if args.region_id else sorted(REGIONS)
    properties = list(soilgrids.PROPERTIES) if args.property == "all" else [args.property]
    output_root = DATA_DIR / "reference" / "soilgrids"
    output_root.mkdir(parents=True, exist_ok=True)
    timeout = httpx.Timeout(connect=20, read=120, write=30, pool=20)
    headers = {"User-Agent": "CanalWatchAI/0.4 (ISRIC SoilGrids public WCS regional context)"}
    with httpx.Client(timeout=timeout, follow_redirects=True, headers=headers) as client:
        for region_index, region_id in enumerate(region_ids):
            for property_index, property_code in enumerate(properties):
                if region_index or property_index:
                    time.sleep(1)
                download_one(client, region_id, property_code, overwrite=args.overwrite)
    print(f"SoilGrids context subsets are stored under {output_root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
