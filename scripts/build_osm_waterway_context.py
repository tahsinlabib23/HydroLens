"""Clip OpenStreetMap waterway ways to the configured Bangladesh pilot AOIs.

The result is contextual contributor-mapped geometry, not an authoritative or
hydrologically validated drainage network.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, MultiLineString, Point, box, mapping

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

from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


SOURCE_NAME = "OpenStreetMap contributors via Geofabrik Bangladesh extract"
SOURCE_URL = "https://download.geofabrik.de/asia/bangladesh-latest.osm.pbf"
SOURCE_PAGE = "https://download.geofabrik.de/asia/bangladesh.html"
LICENSE = "Open Database License (ODbL) 1.0"
WATERWAY_TYPES = {
    "canal",
    "ditch",
    "drain",
    "fairway",
    "river",
    "stream",
    "tidal_channel",
    "derelict_canal",
}


def haversine_length_m(geometry: LineString | MultiLineString) -> float:
    lines = [geometry] if isinstance(geometry, LineString) else list(geometry.geoms)
    total = 0.0
    earth_radius_m = 6_371_008.8
    for line in lines:
        coordinates = list(line.coords)
        for (lon1, lat1), (lon2, lat2) in zip(coordinates, coordinates[1:]):
            phi1, phi2 = math.radians(lat1), math.radians(lat2)
            dphi = phi2 - phi1
            dlambda = math.radians(lon2 - lon1)
            a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
            total += 2 * earth_radius_m * math.asin(min(1.0, math.sqrt(a)))
    return total


def line_parts(geometry: Any) -> list[LineString]:
    if geometry.is_empty:
        return []
    if isinstance(geometry, LineString):
        return [geometry] if len(geometry.coords) >= 2 else []
    if isinstance(geometry, MultiLineString):
        return [part for part in geometry.geoms if len(part.coords) >= 2]
    if geometry.geom_type == "GeometryCollection":
        return [part for member in geometry.geoms for part in line_parts(member)]
    return []


def graph_summary(edges: set[tuple[int, int]]) -> dict[str, int]:
    parent: dict[int, int] = {}
    degree: Counter[int] = Counter()

    def find(node: int) -> int:
        parent.setdefault(node, node)
        if parent[node] != node:
            parent[node] = find(parent[node])
        return parent[node]

    for first, second in edges:
        degree[first] += 1
        degree[second] += 1
        root_first, root_second = find(first), find(second)
        if root_first != root_second:
            parent[root_second] = root_first

    return {
        "edge_count": len(edges),
        "connected_components": len({find(node) for node in parent}),
        "mapped_endpoints": sum(value == 1 for value in degree.values()),
        "mapped_branch_nodes": sum(value >= 3 for value in degree.values()),
    }


class WaterwayClipper(osmium.SimpleHandler):
    def __init__(self, region_ids: list[str]) -> None:
        super().__init__()
        self.region_ids = region_ids
        self.polygons = {
            region_id: box(*REGIONS[region_id]["bbox"])
            for region_id in region_ids
        }
        self.features: dict[str, list[dict[str, Any]]] = {region_id: [] for region_id in region_ids}
        self.edges: dict[str, set[tuple[int, int]]] = {region_id: set() for region_id in region_ids}
        self.network_nodes: dict[str, dict[str, list[float]]] = {region_id: {} for region_id in region_ids}
        self.network_edges: dict[str, list[dict[str, Any]]] = {region_id: [] for region_id in region_ids}
        self.lengths_m: Counter[str] = Counter()
        self.missing_location_ways = 0

    def way(self, way: osmium.osm.Way) -> None:
        tags = way.tags
        waterway = tags.get("waterway")
        if waterway not in WATERWAY_TYPES:
            return

        node_ids: list[int] = []
        coordinates: list[tuple[float, float]] = []
        for node in way.nodes:
            if not node.location.valid():
                self.missing_location_ways += 1
                return
            node_ids.append(node.ref)
            coordinates.append((node.lon, node.lat))
        if len(coordinates) < 2:
            return

        try:
            source_line = LineString(coordinates)
        except Exception:
            return
        if source_line.is_empty or not source_line.is_valid:
            return

        properties: dict[str, Any] = {
            "osm_type": "way",
            "osm_id": int(way.id),
            "waterway": waterway,
        }
        for key in ("name", "name:en", "intermittent", "seasonal", "width", "covered", "tunnel", "bridge", "lock", "disused"):
            value = tags.get(key)
            if value:
                properties[key.replace(":", "_")] = value

            node_points = [(node_id, Point(coord)) for node_id, coord in zip(node_ids, coordinates)]
        for region_id, polygon in self.polygons.items():
            if not source_line.intersects(polygon):
                continue
            parts = line_parts(source_line.intersection(polygon))
            if not parts:
                continue
            clipped = parts[0] if len(parts) == 1 else MultiLineString(parts)
            feature = {
                "type": "Feature",
                "id": f"way/{way.id}",
                "geometry": mapping(clipped),
                "properties": dict(properties),
            }
            self.features[region_id].append(feature)
            self.lengths_m[region_id] += haversine_length_m(clipped)

            # A simple topological summary over mapped OSM nodes inside the AOI.
            # It does not infer direction, flow capacity, outlets, or flood impact.
            inside = [polygon.covers(point) for _, point in node_points]
            for index, (first, second) in enumerate(zip(node_ids, node_ids[1:])):
                if inside[index] and inside[index + 1] and first != second:
                    self.edges[region_id].add((min(first, second), max(first, second)))
                    first_id, second_id = str(first), str(second)
                    first_coordinate, second_coordinate = coordinates[index], coordinates[index + 1]
                    self.network_nodes[region_id][first_id] = [first_coordinate[0], first_coordinate[1]]
                    self.network_nodes[region_id][second_id] = [second_coordinate[0], second_coordinate[1]]
                    segment = LineString([first_coordinate, second_coordinate])
                    self.network_edges[region_id].append({
                        "edge_id": f"{way.id}:{index}",
                        "way_id": str(way.id),
                        "from_node_id": first_id,
                        "to_node_id": second_id,
                        "waterway": waterway,
                        "name": properties.get("name"),
                        "length_m": round(haversine_length_m(segment), 2),
                    })


def pbf_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def source_timestamp(path: Path) -> str | None:
    try:
        reader = osmium.io.Reader(str(path))
        timestamp = reader.header().get("osmosis_replication_timestamp")
        reader.close()
        return timestamp
    except Exception:
        return None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", type=Path, default=DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf")
    parser.add_argument("--output-dir", type=Path, default=DATA_DIR / "reference" / "osm_waterways")
    parser.add_argument("--region", action="append", choices=sorted(REGIONS), help="Pilot to process; defaults to all configured areas.")
    args = parser.parse_args()
    pbf = args.pbf.expanduser().resolve()
    if not pbf.is_file():
        parser.error(f"PBF not found: {pbf}")
    region_ids = args.region or sorted(REGIONS)
    output_dir = args.output_dir.expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    clipper = WaterwayClipper(region_ids)
    print(f"Scanning {pbf.name} for OSM waterway ways in {len(region_ids)} pilot AOIs…", flush=True)
    clipper.apply_file(str(pbf), locations=True, idx="flex_mem")

    extracted_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    replication_timestamp = source_timestamp(pbf)
    source_digest = pbf_sha256(pbf)
    for region_id in region_ids:
        features = clipper.features[region_id]
        counts = Counter(feature["properties"]["waterway"] for feature in features)
        length_m = clipper.lengths_m[region_id]
        summary = {
            "region_id": region_id,
            "feature_count": len(features),
            "mapped_length_km": round(length_m / 1000, 3),
            "waterway_type_counts": dict(sorted(counts.items())),
            "topology": graph_summary(clipper.edges[region_id]),
            "topology_network": {
                "status": "available" if clipper.network_edges[region_id] else "no_mapped_edges",
                "node_count": len(clipper.network_nodes[region_id]),
                "edge_count": len(clipper.network_edges[region_id]),
            },
            "aoi_source": REGIONS[region_id].get("aoi_source", "unknown"),
            "aoi_bbox_wgs84": REGIONS[region_id]["bbox"],
            "coverage": "clipped to approximate pilot review rectangle",
            "status": "available" if features else "no_mapped_waterways",
        }
        collection = {
            "type": "FeatureCollection",
            "name": f"OpenStreetMap waterways for {REGIONS[region_id]['label']}",
            "features": features,
            "metadata": {
                **summary,
                "source_name": SOURCE_NAME,
                "source_url": SOURCE_URL,
                "source_page": SOURCE_PAGE,
                "source_license": LICENSE,
                "source_attribution": "© OpenStreetMap contributors",
                "source_replication_timestamp": replication_timestamp,
                "source_pbf_sha256": source_digest,
                "extracted_at_utc": extracted_at,
                "coordinate_reference_system": "EPSG:4326",
                "filter": {"waterway": sorted(WATERWAY_TYPES)},
                "limits": [
                    "OpenStreetMap is contributor-mapped and may be incomplete or outdated.",
                    "These lines are not an authoritative canal, parcel, or drainage baseline.",
                    "Node topology is descriptive only; no flow direction, capacity, catchment, or flood impact is modeled.",
                    "The pilot rectangle is approximate and must be replaced with a verified AOI for operational decisions.",
                ],
            },
        }
        (output_dir / f"{region_id}.geojson").write_text(json.dumps(collection, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        (output_dir / f"{region_id}.summary.json").write_text(json.dumps(collection["metadata"], ensure_ascii=False, indent=2), encoding="utf-8")
        network = {
            "type": "OSMTopologyNetwork",
            "metadata": collection["metadata"],
            "nodes": [
                {"id": node_id, "coordinates_wgs84": coordinates}
                for node_id, coordinates in sorted(clipper.network_nodes[region_id].items())
            ],
            "edges": clipper.network_edges[region_id],
        }
        (output_dir / f"{region_id}.network.json").write_text(
            json.dumps(network, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        print(f"{region_id}: {len(features)} ways, {length_m / 1000:.3f} mapped km, {summary['topology']['connected_components']} OSM components")

    print(f"Source PBF SHA-256: {source_digest}")
    print(f"Missing-location waterway ways skipped: {clipper.missing_location_ways}")
    print(f"Wrote {len(region_ids)} pilot clip(s) to {output_dir}")


if __name__ == "__main__":
    main()
