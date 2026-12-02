"""Build local HydroBASINS level-12 context clips for the Bangladesh pilots.

These coarse regional basin fragments and source attributes are context only;
they do not provide local canal drainage, flood depth, or waterlogging impact.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import CRS
from shapely.geometry import GeometryCollection, MultiPolygon, Polygon, box, mapping, shape

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

try:
    import shapefile
except ImportError as exc:
    raise SystemExit("Install the project requirements first: python -m pip install -r requirements.txt") from exc

from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


SOURCE_NAME = "HydroBASINS v1c Asia level 12, standard format"
SOURCE_PAGE = "https://www.hydrosheds.org/products/hydrobasins"
SOURCE_URL = "https://data.hydrosheds.org/file/hydrobasins/standard/hybas_as_lev12_v1c.zip"
LICENSE_URL = "https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf"
LICENSE = "HydroSHEDS v1 License Agreement (Appendix A); owner confirmed acceptance"
ATTRIBUTION = (
    "HydroBASINS data are a subset of the HydroSHEDS database derived from WWF data. "
    "© World Wildlife Fund, Inc. (2006-2022), used under the HydroSHEDS v1 license. "
    "Cite: Lehner, B. and Grill, G. (2013), Global river hydrography and network routing: "
    "baseline data and new approaches to study the world’s large river systems, "
    "Hydrological Processes, 27(15): 2171–2186. https://doi.org/10.1002/hyp.9740"
)
FIELDS = (
    "HYBAS_ID", "NEXT_DOWN", "NEXT_SINK", "MAIN_BAS", "DIST_SINK", "DIST_MAIN",
    "SUB_AREA", "UP_AREA", "PFAF_ID", "ENDO", "COAST", "ORDER", "SORT",
)
DATA_DIR_OUT = DATA_DIR / "reference" / "hydrobasins" / "pilots"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json_atomic(path: Path, value: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_name(path.name + ".pending")
    pending.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pending.replace(path)


def polygon_parts(geometry: Any) -> list[Polygon]:
    if geometry.is_empty:
        return []
    if isinstance(geometry, Polygon):
        return [geometry] if geometry.area > 0 else []
    if isinstance(geometry, MultiPolygon):
        return [part for part in geometry.geoms if part.area > 0]
    if isinstance(geometry, GeometryCollection):
        return [part for member in geometry.geoms for part in polygon_parts(member)]
    return []


def build_context(archive: Path, output_dir: Path) -> dict[str, Any]:
    if not archive.is_file():
        raise FileNotFoundError(f"HydroBASINS archive not found: {archive}")
    archive_sha256 = sha256_file(archive)
    with zipfile.ZipFile(archive) as source_zip:
        names = source_zip.namelist()
        components = {Path(name).name.lower(): name for name in names}
        required = {f"hybas_as_lev12_v1c{suffix}" for suffix in (".shp", ".shx", ".dbf", ".prj")}
        missing = sorted(required - set(components))
        if missing:
            raise ValueError(f"HydroBASINS archive is missing expected files: {missing}")
        source_crs = CRS.from_wkt(source_zip.read(components["hybas_as_lev12_v1c.prj"]).decode("utf-8-sig"))
        if not source_crs.is_geographic or not source_crs.equals(CRS.from_epsg(4326), ignore_axis_order=True):
            raise ValueError(f"Expected WGS 84 geographic source coordinates, got {source_crs.to_string()}.")
        reader = shapefile.Reader(
            shp=io.BytesIO(source_zip.read(components["hybas_as_lev12_v1c.shp"])),
            shx=io.BytesIO(source_zip.read(components["hybas_as_lev12_v1c.shx"])),
            dbf=io.BytesIO(source_zip.read(components["hybas_as_lev12_v1c.dbf"])),
            encoding="utf-8",
        )
        available_fields = {field[0] for field in reader.fields[1:]}
        missing_fields = sorted(set(FIELDS) - available_fields)
        if missing_fields:
            raise ValueError(f"HydroBASINS shapefile is missing expected fields: {missing_fields}")

        summaries: dict[str, dict[str, Any]] = {}
        for region_id, region in REGIONS.items():
            bounds = [float(value) for value in region["bbox"]]
            clip_area = box(*bounds)
            features: list[dict[str, Any]] = []
            basins: list[dict[str, Any]] = []
            for item in reader.iterShapeRecords(fields=list(FIELDS), bbox=bounds):
                geometry = shape(item.shape.__geo_interface__)
                if not geometry.intersects(clip_area):
                    continue
                clipped = geometry.intersection(clip_area)
                parts = polygon_parts(clipped)
                if not parts:
                    continue
                output_geometry = parts[0] if len(parts) == 1 else MultiPolygon(parts)
                record = dict(zip(FIELDS, item.record))
                properties = {
                    "HYBAS_ID": int(record["HYBAS_ID"]),
                    "NEXT_DOWN": int(record["NEXT_DOWN"]),
                    "NEXT_SINK": int(record["NEXT_SINK"]),
                    "MAIN_BAS": int(record["MAIN_BAS"]),
                    "DIST_SINK": float(record["DIST_SINK"]),
                    "DIST_MAIN": float(record["DIST_MAIN"]),
                    "SUB_AREA": float(record["SUB_AREA"]),
                    "UP_AREA": float(record["UP_AREA"]),
                    "PFAF_ID": str(record["PFAF_ID"]),
                    "ENDO": int(record["ENDO"]),
                    "COAST": int(record["COAST"]),
                    "ORDER": int(record["ORDER"]),
                    "source_resolution_arcseconds": 15,
                    "context_role": "regional_subbasin_reference",
                }
                feature_id = str(properties["HYBAS_ID"])
                features.append({"type": "Feature", "id": feature_id,
                                 "geometry": mapping(output_geometry), "properties": properties})
                basins.append({
                    "hybas_id": properties["HYBAS_ID"],
                    "pfaf_id": properties["PFAF_ID"],
                    "next_down_id": properties["NEXT_DOWN"],
                    "next_sink_id": properties["NEXT_SINK"],
                    "main_basin_id": properties["MAIN_BAS"],
                    "subbasin_area_km2": round(properties["SUB_AREA"], 3),
                    "source_upstream_area_km2": round(properties["UP_AREA"], 3),
                    "distance_to_sink_km": round(properties["DIST_SINK"], 3),
                    "distance_to_main_sink_km": round(properties["DIST_MAIN"], 3),
                    "pfafstetter_order": properties["ORDER"],
                    "is_endorheic": properties["ENDO"] != 0,
                })

            collection = {
                "type": "FeatureCollection",
                "name": f"HydroBASINS level 12 context · {region_id}",
                "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
                "metadata": {
                    "source_name": SOURCE_NAME,
                    "source_page": SOURCE_PAGE,
                    "source_url": SOURCE_URL,
                    "license": LICENSE,
                    "license_url": LICENSE_URL,
                    "license_acceptance_confirmation_date": "2026-11-05",
                    "attribution": ATTRIBUTION,
                    "source_archive_sha256": archive_sha256,
                    "source_resolution_arcseconds": 15,
                    "region_id": region_id,
                    "clip_bbox_wgs84": bounds,
                    "selection_rule": "Level-12 subbasin polygons intersecting the approximate pilot bbox; geometry is clipped to that bbox for local display.",
                    "limitations": (
                        "Regional basin-routing context derived at 15 arc-seconds (~500 m at the equator). "
                        "It is not a local urban drainage or canal graph, validated field watershed, flood-inundation "
                        "model, waterlogging estimate, cadastral baseline, or evidence of encroachment."
                    ),
                },
                "features": features,
            }
            write_json_atomic(output_dir / f"{region_id}.geojson", collection)
            summary = {
                "region_id": region_id,
                "region_label": region["label"],
                "status": "available" if features else "no_hydrobasins_in_clip",
                "feature_count": len(features),
                "source_resolution_arcseconds": 15,
                "clip_bbox_wgs84": bounds,
                "subbasins": basins,
                "source_name": SOURCE_NAME,
                "source_page": SOURCE_PAGE,
                "source_url": SOURCE_URL,
                "license": LICENSE,
                "license_url": LICENSE_URL,
                "license_acceptance_confirmation_date": "2026-11-05",
                "attribution": ATTRIBUTION,
                "source_archive_sha256": archive_sha256,
                "limitations": collection["metadata"]["limitations"],
            }
            write_json_atomic(output_dir / f"{region_id}.summary.json", summary)
            summaries[region_id] = summary

    source = {
        "source_name": SOURCE_NAME,
        "source_page": SOURCE_PAGE,
        "source_url": SOURCE_URL,
        "processed_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "source_archive": str(archive),
        "source_archive_bytes": archive.stat().st_size,
        "source_archive_sha256": archive_sha256,
        "source_crs": "EPSG:4326 / CRS84 geographic coordinates",
        "source_resolution_arcseconds": 15,
        "license": LICENSE,
        "license_url": LICENSE_URL,
        "license_acceptance_confirmation_date": "2026-11-05",
        "attribution": ATTRIBUTION,
        "usage_scope": "Local CanalWatchAI context. Do not redistribute the standalone data or deploy integrated data to other end users without meeting the HydroSHEDS v1 license requirements, including required end-user terms.",
        "limitations": "Regional basin topology at approximately 500 m source resolution; not local canal hydrology or a flood-impact model.",
        "regions": summaries,
    }
    write_json_atomic(output_dir / "source.json", source)
    return source


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path,
                        default=DATA_DIR / "reference" / "hydrobasins" / "hybas_as_lev12_v1c.zip")
    parser.add_argument("--output-dir", type=Path, default=DATA_DIR_OUT)
    args = parser.parse_args()
    try:
        result = build_context(args.archive.expanduser().resolve(), args.output_dir.expanduser().resolve())
    except (OSError, ValueError, shapefile.ShapefileException, zipfile.BadZipFile) as exc:
        print(f"Could not build HydroBASINS context: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    print(f"Saved HydroBASINS context for {len(result['regions'])} Bangladesh pilots to {args.output_dir.resolve()}")
    for region_id, summary in result["regions"].items():
        print(f"  {region_id}: {summary['feature_count']} subbasin fragment(s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
