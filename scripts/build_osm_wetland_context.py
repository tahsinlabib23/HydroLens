"""Build a local OSM polygon layer for the named Arial Beel feature."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pyproj import Geod
from shapely.geometry import Polygon, mapping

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

from canalwatchai.settings import DATA_DIR  # noqa: E402


SOURCE_NAME = "OpenStreetMap contributors via Geofabrik Bangladesh extract"
SOURCE_PAGE = "https://download.geofabrik.de/asia/bangladesh.html"
SOURCE_URL = "https://download.geofabrik.de/asia/bangladesh-latest.osm.pbf"
FEATURE_URL = "https://www.openstreetmap.org/way/1072043422"
OFFICIAL_CONTEXT_URL = "https://sreenagar.munshiganj.gov.bd/pages/tourist-spot/%E0%A6%86%E0%A7%9C%E0%A6%BF%E0%A7%9F%E0%A6%BE%E0%A6%B2-%E0%A6%AC%E0%A6%BF%E0%A6%B2-87cbcd-699563f935ce18e1c0758c72"
OFFICIAL_STATED_AREA_KM2 = 136
LICENSE = "Open Database License (ODbL) 1.0"
EXPECTED_WIKIDATA = "Q56062152"
EXPECTED_ENGLISH_NAME = "Arial Beel"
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


class WetlandHandler(osmium.SimpleHandler):
    def __init__(self) -> None:
        super().__init__()
        self.matches: list[dict[str, Any]] = []

    def way(self, way: osmium.osm.Way) -> None:
        tags = way.tags
        if tags.get("wikidata") != EXPECTED_WIKIDATA and tags.get("name:en") != EXPECTED_ENGLISH_NAME:
            return
        if tags.get("natural") != "wetland" or not way.nodes or way.nodes[0].ref != way.nodes[-1].ref:
            raise ValueError("The Arial Beel OSM feature is not a closed natural=wetland polygon in the cached extract.")
        coordinates = []
        for node in way.nodes:
            if not node.location.valid():
                raise ValueError("The Arial Beel OSM polygon contains a node without a valid coordinate.")
            coordinates.append((float(node.lon), float(node.lat)))
        polygon = Polygon(coordinates)
        if not polygon.is_valid or polygon.is_empty or polygon.area <= 0:
            raise ValueError("The Arial Beel OSM polygon is empty or invalid.")
        area_m2, _perimeter_m = GEOD.geometry_area_perimeter(polygon)
        self.matches.append({
            "type": "Feature",
            "id": f"way/{way.id}",
            "geometry": mapping(polygon),
            "properties": {
                "name": tags.get("name"),
                "name_en": tags.get("name:en"),
                "osm_type": "way",
                "osm_id": int(way.id),
                "wikidata": tags.get("wikidata"),
                "natural": tags.get("natural"),
                "wetland": tags.get("wetland"),
                "area_km2": round(abs(area_m2) / 1_000_000, 3),
                "official_stated_area_km2": OFFICIAL_STATED_AREA_KM2,
                "official_context_url": OFFICIAL_CONTEXT_URL,
                "reference_url": f"https://www.openstreetmap.org/way/{way.id}",
                "context_role": "contributor_mapped_wetland_reference",
            },
        })


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", type=Path, default=DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf")
    parser.add_argument("--output-dir", type=Path, default=OUTPUT_DIR)
    args = parser.parse_args()
    pbf = args.pbf.expanduser().resolve()
    output_dir = args.output_dir.expanduser().resolve()
    if not pbf.is_file():
        parser.error(f"OSM PBF not found: {pbf}")

    handler = WetlandHandler()
    print(f"Scanning {pbf.name} for the named Arial Beel polygon…", flush=True)
    handler.apply_file(str(pbf), locations=True, idx="flex_mem")
    if len(handler.matches) != 1:
        raise SystemExit(f"Expected exactly one named Arial Beel OSM way; found {len(handler.matches)}.")

    source_digest = sha256_file(pbf)
    timestamp = replication_timestamp(pbf)
    metadata = {
        "source_name": SOURCE_NAME,
        "source_page": SOURCE_PAGE,
        "source_url": SOURCE_URL,
        "feature_url": FEATURE_URL,
        "source_attribution": "© OpenStreetMap contributors",
        "source_license": LICENSE,
        "source_replication_timestamp": timestamp,
        "source_pbf_sha256": source_digest,
        "extracted_at_utc": datetime.now(timezone.utc).isoformat(),
        "selection_rule": "Closed natural=wetland way tagged with Wikidata Q56062152 or English name Arial Beel.",
        "limitations": "Contributor-mapped reference geometry only; not an official wetland, cadastral, habitat, or legal boundary. The satellite-analysis AOI is a separate compact sample window and does not cover the full beel.",
    }
    collection = {
        "type": "FeatureCollection",
        "name": "Arial Beel mapped wetland context",
        "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
        "metadata": metadata,
        "features": handler.matches,
    }
    output_dir.mkdir(parents=True, exist_ok=True)
    output = output_dir / "arial_beel.geojson"
    pending = output.with_suffix(output.suffix + ".pending")
    pending.write_text(json.dumps(collection, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    pending.replace(output)
    print(f"Saved {output} ({handler.matches[0]['properties']['area_km2']:.3f} km² mapped polygon; source {timestamp or 'timestamp unavailable'}).")
    print("OpenStreetMap contributors ©; the polygon is contextual reference, not an official wetland boundary.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
