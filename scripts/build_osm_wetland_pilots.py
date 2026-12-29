"""Build AOI-clipped OSM wetland context for the configured pilot regions.

The output is contributor-mapped reference context, not an official wetland,
cadastral, habitat, or legal boundary. Only closed OSM ways tagged as wetland
are included; relation-only multipolygons are not reconstructed by this script.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import Geod
from shapely.geometry import Polygon, box, mapping

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))
LOCAL_OSM_PACKAGES = PROJECT_ROOT / ".data" / "python"
if LOCAL_OSM_PACKAGES.is_dir() and str(LOCAL_OSM_PACKAGES) not in sys.path:
    sys.path.insert(0, str(LOCAL_OSM_PACKAGES))

try:
    import osmium
except ImportError as exc:
    raise SystemExit("Install the optional parser with: python -m pip install -r requirements-osm.txt --target .data/python") from exc

from canalwatchai.database import watched_places  # noqa: E402
from canalwatchai.settings import DATA_DIR  # noqa: E402


SOURCE_NAME = "OpenStreetMap contributors via Geofabrik Bangladesh extract"
SOURCE_PAGE = "https://download.geofabrik.de/asia/bangladesh.html"
SOURCE_URL = "https://download.geofabrik.de/asia/bangladesh-latest.osm.pbf"
LICENSE = "Open Database License (ODbL) 1.0"
OUTPUT_DIR = DATA_DIR / "reference" / "osm_wetlands"
GEOD = Geod(ellps="WGS84")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def replication_timestamp(path: Path) -> str | None:
    reader = osmium.io.Reader(str(path))
    try:
        return reader.header().get("osmosis_replication_timestamp")
    finally:
        reader.close()


def make_valid_polygon(polygon: Polygon):
    if polygon.is_valid:
        return polygon
    try:
        from shapely.validation import make_valid

        return make_valid(polygon)
    except (ImportError, AttributeError):
        return polygon.buffer(0)


class PilotWetlandHandler(osmium.SimpleHandler):
    def __init__(self, selected_regions: dict[str, dict[str, Any]]) -> None:
        super().__init__()
        self.regions = {
            region_id: (box(*region["bbox"]), [])
            for region_id, region in selected_regions.items()
        }
        self.candidate_ways = 0
        self.invalid_ways = 0

    def way(self, way: osmium.osm.Way) -> None:
        tags = way.tags
        if tags.get("natural") != "wetland" and tags.get("landuse") != "wetland":
            return
        if not way.nodes or way.nodes[0].ref != way.nodes[-1].ref:
            return
        self.candidate_ways += 1
        coordinates = []
        for node in way.nodes:
            if not node.location.valid():
                self.invalid_ways += 1
                return
            coordinates.append((float(node.lon), float(node.lat)))
        try:
            polygon = make_valid_polygon(Polygon(coordinates))
        except Exception:
            self.invalid_ways += 1
            return
        if polygon.is_empty or polygon.area <= 0:
            self.invalid_ways += 1
            return

        for region_id, (aoi, features) in self.regions.items():
            if not polygon.intersects(aoi):
                continue
            clipped = polygon.intersection(aoi)
            if clipped.is_empty or clipped.area <= 0 or clipped.geom_type not in {"Polygon", "MultiPolygon"}:
                continue
            area_m2, _perimeter_m = GEOD.geometry_area_perimeter(clipped)
            properties = {
                "name": tags.get("name"),
                "name_en": tags.get("name:en"),
                "osm_type": "way",
                "osm_id": int(way.id),
                "natural": tags.get("natural"),
                "landuse": tags.get("landuse"),
                "wetland": tags.get("wetland"),
                "area_km2": round(abs(area_m2) / 1_000_000, 4),
                "clipped_to_pilot_aoi": True,
                "context_role": "contributor_mapped_wetland_reference",
                "reference_url": f"https://www.openstreetmap.org/way/{way.id}",
            }
            features.append({
                "type": "Feature",
                "id": f"way/{way.id}",
                "geometry": mapping(clipped),
                "properties": properties,
            })


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", type=Path, default=DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf")
    parser.add_argument("--output-dir", type=Path, default=OUTPUT_DIR)
    parser.add_argument("--regions", help="Comma-separated pilot ids; defaults to every watched place.")
    parser.add_argument("--preserve-existing", action="store_true", help="Do not replace GeoJSON files already present.")
    args = parser.parse_args()
    pbf = args.pbf.expanduser().resolve()
    output_dir = args.output_dir.expanduser().resolve()
    if not pbf.is_file():
        parser.error(f"OSM PBF not found: {pbf}")

    places = watched_places()
    requested = [part.strip() for part in args.regions.split(",") if part.strip()] if args.regions else list(places)
    unknown = sorted(set(requested) - set(places))
    if unknown:
        parser.error(f"Unknown pilot region(s): {', '.join(unknown)}")
    selected_regions = {region_id: places[region_id] for region_id in requested}
    handler = PilotWetlandHandler(selected_regions)
    print(f"Scanning closed OSM wetland ways in {pbf.name} for {len(selected_regions)} pilot AOIs…", flush=True)
    handler.apply_file(str(pbf), locations=True, idx="flex_mem")

    source_digest = sha256_file(pbf)
    timestamp = replication_timestamp(pbf)
    extracted_at = datetime.now(timezone.utc).isoformat()
    output_dir.mkdir(parents=True, exist_ok=True)
    for region_id, region in selected_regions.items():
        output = output_dir / f"{region_id}.geojson"
        if args.preserve_existing and output.exists():
            print(f"Preserved existing {output.name}.")
            continue
        features = handler.regions[region_id][1]
        features.sort(key=lambda feature: (feature["properties"].get("name") or "", feature["properties"]["osm_id"]))
        metadata = {
            "source_name": SOURCE_NAME,
            "source_page": SOURCE_PAGE,
            "source_url": SOURCE_URL,
            "source_attribution": "© OpenStreetMap contributors",
            "source_license": LICENSE,
            "source_replication_timestamp": timestamp,
            "source_pbf_sha256": source_digest,
            "extracted_at_utc": extracted_at,
            "selection_rule": "Closed OSM way tagged natural=wetland or landuse=wetland, intersecting the configured pilot bounding box; geometry clipped to that box. Relation-only multipolygons are not included.",
            "pilot_region_id": region_id,
            "pilot_bbox_wgs84": region["bbox"],
            "feature_count": len(features),
            "coverage_status": ("mapped_features_present" if features
                                else "no_qualifying_closed_wetland_ways_in_extract"),
            "limitations": "OSM contributor-mapped context only. Missing polygons mean no qualifying closed wetland way was mapped in this extract and pilot window; this does not prove wetlands are absent. Geometry is clipped to an approximate operator-seeded pilot window and is not an official wetland, cadastral, habitat, or legal boundary.",
        }
        collection = {
            "type": "FeatureCollection",
            "name": f"{region.get('label', region_id)} mapped wetland context",
            "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
            "metadata": metadata,
            "features": features,
        }
        pending = output.with_suffix(output.suffix + ".pending")
        pending.write_text(json.dumps(collection, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        pending.replace(output)
        print(f"{region_id}: wrote {len(features)} mapped wetland feature(s) to {output}")
    print(f"Scanned {handler.candidate_ways} closed tagged wetland ways; skipped {handler.invalid_ways} invalid ways.")
    print("OpenStreetMap contributors ©. ODbL 1.0 attribution/share-alike terms apply.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
