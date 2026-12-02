"""Read cached, AOI-clipped OpenStreetMap waterway context."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .settings import DATA_DIR, REGIONS


OSM_DIR = DATA_DIR / "reference" / "osm_waterways"


def geojson_path(region_id: str) -> Path:
    return OSM_DIR / f"{region_id}.geojson"


def summary_path(region_id: str) -> Path:
    return OSM_DIR / f"{region_id}.summary.json"


def network_path(region_id: str) -> Path:
    return OSM_DIR / f"{region_id}.network.json"


def summarize_region(region_id: str) -> dict[str, Any]:
    if region_id not in REGIONS:
        return {"region_id": region_id, "status": "unknown_region"}
    path = summary_path(region_id)
    if not path.is_file() or not geojson_path(region_id).is_file():
        return {
            "region_id": region_id,
            "status": "not_downloaded",
            "feature_count": 0,
            "notice": "No local OSM waterway extract is installed. Run scripts/build_osm_waterway_context.py after downloading the Geofabrik Bangladesh PBF extract.",
        }
    try:
        summary = json.loads(path.read_text(encoding="utf-8"))
        collection = load_geojson(region_id)
        named: dict[tuple[str, str], int] = {}
        if collection is not None:
            for feature in collection.get("features", []):
                properties = feature.get("properties") or {}
                name = properties.get("name") or properties.get("name_en")
                if not isinstance(name, str) or not name.strip():
                    continue
                waterway_type = str(properties.get("waterway") or "unknown")
                key = (name.strip(), waterway_type)
                named[key] = named.get(key, 0) + 1
        summary["named_waterways"] = [
            {"name": name, "waterway": waterway_type, "feature_count": count}
            for (name, waterway_type), count in sorted(named.items(), key=lambda item: (-item[1], item[0][0].casefold()))
        ]
        network = load_network(region_id)
        if network is None:
            summary["topology_network"] = {"status": "not_built", "node_count": 0, "edge_count": 0}
        else:
            summary["topology_network"] = {
                "status": "available" if network["edges"] else "no_mapped_edges",
                "node_count": len(network["nodes"]),
                "edge_count": len(network["edges"]),
            }
        return summary
    except (OSError, json.JSONDecodeError):
        return {
            "region_id": region_id,
            "status": "invalid_local_data",
            "feature_count": 0,
            "notice": "The local OSM waterway summary is unreadable. Rebuild it from the source PBF.",
        }


def load_geojson(region_id: str) -> dict[str, Any] | None:
    path = geojson_path(region_id)
    if not path.is_file():
        return None
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if value.get("type") != "FeatureCollection" or not isinstance(value.get("features"), list):
        return None
    return value


def load_network(region_id: str) -> dict[str, Any] | None:
    if region_id not in REGIONS:
        return None
    path = network_path(region_id)
    if not path.is_file():
        return None
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if value.get("type") != "OSMTopologyNetwork":
        return None
    nodes = value.get("nodes")
    edges = value.get("edges")
    if not isinstance(nodes, list) or not isinstance(edges, list):
        return None
    return value


def provider_status() -> dict[str, Any]:
    summaries = [summarize_region(region_id) for region_id in REGIONS]
    available = sum(item.get("status") in {"available", "no_mapped_waterways"} for item in summaries)
    network_regions = sum(item.get("topology_network", {}).get("status") in {"available", "no_mapped_edges"} for item in summaries)
    return {
        "name": "OpenStreetMap mapped waterways",
        "status": "available" if available == len(REGIONS) else "partial" if available else "needs_download",
        "configured": available == len(REGIONS),
        "available_regions": available,
        "required_regions": len(REGIONS),
        "feature_count": sum(int(item.get("feature_count", 0) or 0) for item in summaries),
        "topology_network_regions": network_regions,
        "notice": (
            f"Contributor-mapped waterway lines are cached for {available}/{len(REGIONS)} Bangladesh pilot AOIs; topology networks are built for {network_regions}/{len(REGIONS)}. OSM is incomplete reference context; it is not an official canal baseline or a flow/catchment model."
            if available == len(REGIONS)
            else f"Contributor-mapped waterway extract installed for {available}/{len(REGIONS)} Bangladesh pilot AOIs. Prepare it with scripts/build_osm_waterway_context.py; it does not replace official canal or hydrology data."
        ),
    }
