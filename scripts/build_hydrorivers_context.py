"""Clip HydroRIVERS v1 major-river context to the Bangladesh pilot review areas.

HydroRIVERS is a coarse global network. These clips are map context only and
must not be treated as urban canals, engineered drainage, or flow validation.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import CRS, Geod
from shapely.geometry import GeometryCollection, LineString, MultiLineString, box, mapping, shape

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

try:
    import shapefile
except ImportError as exc:
    raise SystemExit("Install the project requirements first: python -m pip install -r requirements.txt") from exc

from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


SOURCE_NAME = "HydroRIVERS v1, HydroSHEDS"
SOURCE_PAGE = "https://www.hydrosheds.org/products/hydrorivers"
SOURCE_URL = "https://data.hydrosheds.org/file/HydroRIVERS/HydroRIVERS_v10_as_shp.zip"
LICENSE_URL = "https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf"
LICENSE = "HydroSHEDS v1 License Agreement (Appendix A); owner confirmed acceptance"
ATTRIBUTION = (
    "This product CanalWatchAI incorporates data from the HydroSHEDS version 1 database which is "
    "© World Wildlife Fund, Inc. (2006-2022) and has been used herein under license. WWF has not "
    "evaluated the data as altered and incorporated within CanalWatchAI, and therefore gives no "
    "warranty regarding its accuracy, completeness, currency or suitability for any particular purpose.\n\n"
    "Portions of the HydroSHEDS v1 database incorporate data which are the intellectual property rights of "
    "© USGS (2006-2008), NASA (2000-2005), ESRI (1992-1998), CIAT (2004-2006), UNEP-WCMC (1993), "
    "WWF (2004), Commonwealth of Australia (2007), and Her Royal Majesty and the British Crown and are "
    "used under license. The HydroSHEDS v1 database and more information are available at "
    "https://www.hydrosheds.org."
)
FIELDS = (
    "HYRIV_ID",
    "NEXT_DOWN",
    "MAIN_RIV",
    "LENGTH_KM",
    "CATCH_SKM",
    "UPLAND_SKM",
    "DIS_AV_CMS",
    "ORD_STRA",
    "ORD_CLAS",
    "ORD_FLOW",
    "HYBAS_L12",
)
GEOD = Geod(ellps="WGS84")


def line_parts(geometry: Any) -> list[LineString]:
    if geometry.is_empty:
        return []
    if isinstance(geometry, LineString):
        return [geometry] if len(geometry.coords) >= 2 else []
    if isinstance(geometry, MultiLineString):
        return [part for part in geometry.geoms if len(part.coords) >= 2]
    if isinstance(geometry, GeometryCollection):
        return [part for member in geometry.geoms for part in line_parts(member)]
    return []


def write_json_atomic(path: Path, value: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pending = path.with_name(path.name + ".pending")
    pending.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pending.replace(path)


def build_context(archive: Path, output_dir: Path) -> dict[str, Any]:
    if not archive.is_file():
        raise FileNotFoundError(f"HydroRIVERS archive not found: {archive}")
    digest = hashlib.sha256()
    with archive.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    archive_sha256 = digest.hexdigest()
    with zipfile.ZipFile(archive) as source_zip:
        prj_names = [name for name in source_zip.namelist()
                     if name.replace("\\", "/").rsplit("/", 1)[-1].lower() == "hydrorivers_v10_as.prj"]
        if len(prj_names) != 1:
            raise ValueError("Expected exactly one HydroRIVERS_v10_as.prj in the source archive.")
        source_crs = CRS.from_wkt(source_zip.read(prj_names[0]).decode("utf-8-sig"))
        if not source_crs.is_geographic or not source_crs.equals(CRS.from_epsg(4326), ignore_axis_order=True):
            raise ValueError(f"Expected WGS 84 geographic source coordinates, got {source_crs.to_string()}.")
    reader = shapefile.Reader(str(archive), encoding="utf-8", encodingErrors="replace")
    available_fields = {field[0] for field in reader.fields[1:]}
    missing_fields = sorted(set(FIELDS) - available_fields)
    if missing_fields:
        raise ValueError(f"HydroRIVERS shapefile is missing expected fields: {missing_fields}")

    summaries: dict[str, dict[str, Any]] = {}
    for region_id, region in REGIONS.items():
        bounds = [float(value) for value in region["bbox"]]
        clip_area = box(*bounds)
        features: list[dict[str, Any]] = []
        total_length_km = 0.0
        for item in reader.iterShapeRecords(fields=list(FIELDS), bbox=bounds):
            geometry = shape(item.shape.__geo_interface__)
            clipped = geometry.intersection(clip_area)
            parts = line_parts(clipped)
            if not parts:
                continue
            if len(parts) == 1:
                output_geometry = parts[0]
            else:
                output_geometry = MultiLineString(parts)
            record = dict(zip(FIELDS, item.record))
            properties = {key: value for key, value in record.items()}
            properties["source_dataset"] = SOURCE_NAME
            properties["source_resolution_arcseconds"] = 15
            properties["context_role"] = "major_river_reference"
            total_length_km += GEOD.geometry_length(output_geometry) / 1000
            features.append({
                "type": "Feature",
                "id": str(record["HYRIV_ID"]),
                "geometry": mapping(output_geometry),
                "properties": properties,
            })

        collection = {
            "type": "FeatureCollection",
            "name": f"HydroRIVERS v1 context · {region_id}",
            "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
            "metadata": {
                "source_name": SOURCE_NAME,
                "source_page": SOURCE_PAGE,
                "source_url": SOURCE_URL,
                "license": LICENSE,
                "license_url": LICENSE_URL,
                "attribution": ATTRIBUTION,
                "source_archive_sha256": archive_sha256,
                "source_resolution_arcseconds": 15,
                "selection_rule": "HydroRIVERS includes rivers with catchment area >=10 km² or average flow >=0.1 m³/s.",
                "clip_bbox_wgs84": bounds,
                "region_id": region_id,
                "limitations": (
                    "Coarse major-river context only. Not an urban-canal or engineered-drain network, "
                    "cadastral baseline, validated flow graph, local flood model, or evidence of encroachment."
                ),
            },
            "features": features,
        }
        write_json_atomic(output_dir / f"{region_id}.geojson", collection)
        summary = {
            "region_id": region_id,
            "region_label": region["label"],
            "status": "available" if features else "no_hydrorivers_reach_in_clip",
            "feature_count": len(features),
            "clipped_length_km": round(total_length_km, 3),
            "source_archive_sha256": archive_sha256,
            "source_resolution_arcseconds": 15,
            "selection_rule": "catchment >=10 km² or average flow >=0.1 m³/s",
            "clip_bbox_wgs84": bounds,
            "source_name": SOURCE_NAME,
            "source_page": SOURCE_PAGE,
            "source_url": SOURCE_URL,
            "license": LICENSE,
            "license_url": LICENSE_URL,
            "attribution": ATTRIBUTION,
            "limitations": collection["metadata"]["limitations"],
        }
        summaries[region_id] = summary
        write_json_atomic(output_dir / f"{region_id}.summary.json", summary)
        print(f"{region_id}: {len(features)} reaches, {total_length_km:.3f} clipped km")

    processed_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    download_metadata_path = archive.parent / "download_metadata.json"
    try:
        download_metadata = json.loads(download_metadata_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        download_metadata = {}
    downloaded_at = (download_metadata.get("downloaded_at")
                     if download_metadata.get("sha256") == archive_sha256 else None)
    source = {
        "source_name": SOURCE_NAME,
        "source_page": SOURCE_PAGE,
        "source_url": SOURCE_URL,
        "processed_at": processed_at,
        "downloaded_at": downloaded_at,
        "source_archive": str(archive),
        "source_archive_bytes": archive.stat().st_size,
        "source_archive_sha256": archive_sha256,
        "source_version": "HydroRIVERS v1.0 Asia shapefile",
        "source_crs": "EPSG:4326 / CRS84 geographic coordinates",
        "source_resolution_arcseconds": 15,
        "selection_rule": "catchment >=10 km² or average flow >=0.1 m³/s",
        "license": LICENSE,
        "license_url": LICENSE_URL,
        "license_acceptance_confirmation_date": "2026-11-05",
        "attribution": ATTRIBUTION,
        "citation": "Lehner, B., Grill G. (2013). Global river hydrography and network routing: baseline data and new approaches to study the world’s large river systems. Hydrological Processes, 27(15): 2171–2186.",
        "usage_scope": "Local CanalWatchAI map context for the Bangladesh pilot AOIs. Do not redistribute the standalone data or deploy integrated data to other end users without meeting the HydroSHEDS v1 license requirements, including the required end-user terms.",
        "limitations": "Major rivers only; not a canal, engineered-drain, cadastral, flood, or validated hydrological network.",
        "regions": summaries,
    }
    write_json_atomic(output_dir / "source.json", source)
    return source


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, default=DATA_DIR / "reference" / "hydrorivers" / "HydroRIVERS_v10_as_shp.zip")
    parser.add_argument("--output-dir", type=Path, default=DATA_DIR / "reference" / "hydrorivers" / "pilots")
    args = parser.parse_args()
    try:
        result = build_context(args.archive.expanduser().resolve(), args.output_dir.expanduser().resolve())
    except (OSError, ValueError, shapefile.ShapefileException) as exc:
        print(f"Could not build HydroRIVERS context: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    print(f"Saved HydroRIVERS pilot context for {len(result['regions'])} Bangladesh AOIs to {args.output_dir.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
