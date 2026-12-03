"""Extract the Bangladesh portion of ICIMOD's regional July 2020 raster."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

import rasterio
from rasterio.mask import mask
from rasterio.warp import transform_geom

from backtest_jamuna_banklines import settings

MEMBER = "data/FloodExtentJuly2020.tif"
CATALOG = "https://rds.icimod.org/metadata/957ad7d2-22a5-4ca2-ae18-c2d949ab1c5f"


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def clip(archive: Path, destination: Path) -> Path:
    admin_dir = settings.DATA_DIR / "reference" / "admin_boundaries"
    boundary = admin_dir / "bangladesh_adm3_simplified.geojson"
    provenance = json.loads((admin_dir / "source.json").read_text(encoding="utf-8"))
    features = json.loads(boundary.read_text(encoding="utf-8"))["features"]
    if not features or any(feature["properties"]["shapeGroup"] != "BGD" for feature in features):
        raise ValueError("Expected the local Bangladesh ADM3 geometry.")
    with ZipFile(archive) as package:
        package.getinfo(MEMBER)
    destination.mkdir(parents=True, exist_ok=True)
    target = destination / "icimod_july_2020_bangladesh.tif"
    partial = target.with_suffix(".tmp.tif")
    with rasterio.open(f"/vsizip/{archive.resolve().as_posix()}/{MEMBER}") as source:
        if source.count != 1 or source.crs is None or source.nodata != 0:
            raise ValueError("Unexpected format for the ICIMOD flood raster.")
        polygons = [transform_geom("EPSG:4326", source.crs, f["geometry"]) for f in features]
        pixels, transform = mask(source, polygons, crop=True, nodata=0)
        profile = {
            "driver": "GTiff", "count": 1, "width": pixels.shape[2], "height": pixels.shape[1],
            "dtype": pixels.dtype, "crs": source.crs, "nodata": 0, "transform": transform,
            "compress": "deflate", "tiled": True,
        }
        with rasterio.open(partial, "w", **profile) as output:
            output.write(pixels)
            output.update_tags(
                source=CATALOG, citation_doi="10.26066/RDS.36038", source_license="CC BY 4.0",
                boundary_attribution=provenance["attribution"],
                modification="Clipped to simplified Bangladesh ADM3 geometry, source pixels and classes preserved.",
            )
    partial.replace(target)
    record = {
        "source": CATALOG, "doi": "10.26066/RDS.36038", "license": "CC BY 4.0",
        "archive_sha256": sha256(archive), "archive_member": MEMBER,
        "boundary_id": provenance["boundary_id"], "boundary_sha256": sha256(boundary),
        "boundary_attribution": provenance["attribution"], "bangladesh_clip_sha256": sha256(target),
        "class_note": "Source codes 1, 2 and 3 are preserved; the supplied raster table does not name the classes.",
    }
    (destination / "source.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "reference" / "icimod_july_2020")
    args = parser.parse_args()
    print(clip(args.archive, args.output_dir))
