"""Compare the ICIMOD July 2020 flood footprint with the HydroLens radar replay."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image
import rasterio
from rasterio.features import rasterize
from rasterio.warp import Resampling, reproject, transform_bounds, transform_geom
import shapefile
from shapely.geometry import box, mapping

from backtest_jamuna_banklines import PILOTS, settings
from cache_jamuna_flood_replay import SCENES

CATALOG = "https://rds.icimod.org/metadata/957ad7d2-22a5-4ca2-ae18-c2d949ab1c5f"
DATES = ("2020-07-13", "2020-07-25")
COLORS = np.array([
    (155, 159, 162),  # Outside comparable pixels.
    (239, 233, 217),  # Neither map marks as wet.
    (0, 120, 128),    # Both maps mark as wet.
    (26, 99, 205),    # ICIMOD only.
    (196, 83, 47),    # HydroLens only.
], dtype=np.uint8)


def river_layer(path: Path, bbox, crs, transform, shape, flood_code: int | None):
    suffix = path.suffix.lower()
    if suffix in (".tif", ".tiff"):
        if flood_code is None:
            raise ValueError("Specify the documented raster flood class with --flood-code.")
        with rasterio.open(path) as source:
            if source.count != 1 or source.crs is None or source.nodata == flood_code:
                raise ValueError("Expected a single-band flood raster with a CRS and distinct flood/nodata values.")
            if not np.issubdtype(np.dtype(source.dtypes[0]), np.integer):
                raise ValueError("Expected a categorical flood raster with integer classes.")
            # Use a separate validity mask so class zero and source nodata stay distinct.
            values = np.full(shape, np.nan, dtype=np.float64)
            reproject(
                rasterio.band(source, 1), values, src_nodata=source.nodata,
                dst_nodata=np.nan, dst_transform=transform, dst_crs=crs, resampling=Resampling.nearest,
            )
            return values == flood_code, np.isfinite(values)

    if flood_code is not None:
        raise ValueError("--flood-code applies to raster inputs only.")
    if suffix == ".shp":
        source_crs = path.with_suffix(".prj").read_text(encoding="utf-8-sig")
        search_bounds = transform_bounds("EPSG:4326", source_crs, *bbox, densify_pts=21)
        with shapefile.Reader(str(path)) as source:
            geometries = [item.__geo_interface__ for item in source.iterShapes(bbox=search_bounds)
                          if item.shapeType != shapefile.NULL]
    elif suffix in (".geojson", ".json"):
        collection = json.loads(path.read_text(encoding="utf-8-sig"))
        if collection.get("type") != "FeatureCollection" or collection.get("crs"):
            raise ValueError("Expected a WGS84 GeoJSON FeatureCollection.")
        source_crs = "EPSG:4326"
        geometries = [feature["geometry"] for feature in collection["features"] if feature.get("geometry")]
    else:
        raise ValueError("Use an extracted .tif, .shp with .prj, or .geojson flood extent layer.")
    if any(geom["type"] not in {"Polygon", "MultiPolygon"} for geom in geometries):
        raise ValueError("Vector input must contain only mapped flood polygons.")
    projected = [transform_geom(source_crs, crs, geom) for geom in geometries]
    flooded = (rasterize(projected, out_shape=shape, transform=transform, dtype="uint8").astype(bool)
               if projected else np.zeros(shape, dtype=bool))
    # Absence of a polygon is not a confirmed dry observation. Outside the source
    # footprint will therefore never be counted as a measured false alarm.
    return flooded, None


def compare(pilot: str, path: Path, flood_code: int | None, directory: Path) -> dict:
    reference = settings.DATA_DIR / "reference" / "jamuna_flood_replay_2020" / pilot
    masks = []
    grid = None
    for scene in SCENES:
        with rasterio.open(reference / f"{scene}.tif") as image:
            current = image.crs, image.transform, image.shape
            if grid is not None and grid != current:
                raise ValueError(f"Replay masks use different grids for {pilot}.")
            grid = current
            masks.append(image.read(1))
    crs, transform, shape = grid
    bbox = settings.REGIONS[pilot]["bbox"]
    region_geom = transform_geom("EPSG:4326", crs, mapping(box(*bbox)))
    region_mask = rasterize([region_geom], out_shape=shape, transform=transform, dtype="uint8").astype(bool)
    comparison_area = region_mask & np.logical_and.reduce([mask > 0 for mask in masks])
    flooded, observed = river_layer(path, bbox, crs, transform, shape, flood_code)
    if observed is not None:
        comparison_area &= observed
    if not comparison_area.any():
        raise ValueError(f"No overlapping observed pixels for {pilot}.")
    area_km2 = abs(transform.a * transform.e - transform.b * transform.d) / 1_000_000
    source_extent = flooded & comparison_area
    radar_extents = [(mask == 2) & (masks[0] == 1) & comparison_area for mask in masks[1:]]
    result = {
        "comparison_grid_km2": round(float(comparison_area.sum()) * area_km2, 3),
        "icimod_mapped_flood_km2": round(float(source_extent.sum()) * area_km2, 3),
        "icimod_has_raster_validity_mask": observed is not None,
        "comparisons": {},
    }
    for label, radar in zip((*DATES, "two_pass_union"), (*radar_extents, radar_extents[0] | radar_extents[1])):
        codes = np.zeros(shape, dtype=np.uint8)
        codes[comparison_area] = 1
        codes[source_extent & radar] = 2
        codes[source_extent & ~radar] = 3
        codes[radar & ~source_extent] = 4
        both, icimod_only, radar_only = (int(np.count_nonzero(codes == code)) for code in (2, 3, 4))
        total = both + icimod_only + radar_only
        result["comparisons"][label] = {
            "both_maps_km2": round(both * area_km2, 3),
            "icimod_only_km2": round(icimod_only * area_km2, 3),
            "hydrolens_only_km2": round(radar_only * area_km2, 3),
            "mapped_footprint_iou": round(both / total, 4) if total and (both or icimod_only) else None,
        }
        Image.fromarray(COLORS[codes]).save(directory / f"{pilot}-{label}.png", optimize=True)
        with rasterio.open(
            directory / f"{pilot}-{label}.tif", "w", driver="GTiff", dtype="uint8", count=1,
            height=shape[0], width=shape[1], crs=crs, transform=transform, nodata=0, compress="deflate",
        ) as output:
            output.write(codes, 1)
            output.write_colormap(1, {i: tuple(int(v) for v in color) for i, color in enumerate(COLORS)})
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("layer", type=Path, help="Extracted, identified ICIMOD flood layer.")
    parser.add_argument("--flood-code", type=int, help="Documented flooded pixel value for raster input.")
    parser.add_argument("--class-note", help="Evidence for the class interpretation, including uncertainty.")
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "research" / "icimod_jamuna_comparison")
    args = parser.parse_args()
    args.output_dir.mkdir(parents=True, exist_ok=True)
    inputs = [args.layer]
    if args.layer.suffix.lower() == ".shp":
        inputs.extend(args.layer.with_suffix(ext) for ext in (".prj", ".dbf", ".shx") if args.layer.with_suffix(ext).exists())
    checksums = {}
    for path in inputs:
        with path.open("rb") as stream:
            checksums[path.name] = hashlib.file_digest(stream, "sha256").hexdigest()
    result = {
        "source": CATALOG,
        "attribution": "ICIMOD (2020), Flood Extent in Nepal, India and Bangladesh for July 2020, CC BY 4.0.",
        "source_sha256": checksums,
        "flood_code": args.flood_code,
        "class_note": args.class_note,
        "radar_baseline_date": "2020-05-26",
        "radar_flood_dates": list(DATES),
        "limits": "Footprint overlap only. ICIMOD's July map and individual radar passes can cover different dates. "
                  "Both use Sentinel-1. Unmapped ground is not confirmed dry, and differences are not forecast errors.",
        "pilots": {pilot: compare(pilot, args.layer, args.flood_code, args.output_dir) for pilot in PILOTS},
    }
    (args.output_dir / "comparison.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
