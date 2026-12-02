"""Undirected, topology-only scenarios over cached OSM waterway segments."""

from __future__ import annotations

from math import isfinite
from typing import Any

from pyproj import Transformer
from shapely.geometry import LineString, Point, box
from shapely.ops import transform

from . import osm_context
from .geo import local_utm_epsg
from .settings import REGIONS


def _components(nodes: dict[str, list[float]], edges: list[dict[str, Any]], excluded_edge_id: str | None = None) -> list[set[str]]:
    adjacency: dict[str, list[str]] = {node_id: [] for node_id in nodes}
    for edge in edges:
        if edge.get("edge_id") == excluded_edge_id:
            continue
        first, second = edge["from_node_id"], edge["to_node_id"]
        adjacency[first].append(second)
        adjacency[second].append(first)

    result: list[set[str]] = []
    unseen = set(adjacency)
    while unseen:
        seed = unseen.pop()
        component = {seed}
        stack = [seed]
        while stack:
            current = stack.pop()
            for neighbour in adjacency[current]:
                if neighbour in unseen:
                    unseen.remove(neighbour)
                    component.add(neighbour)
                    stack.append(neighbour)
        result.append(component)
    return result


def _validate_network(raw: dict[str, Any]) -> tuple[dict[str, list[float]], list[dict[str, Any]]]:
    nodes: dict[str, list[float]] = {}
    for item in raw.get("nodes", []):
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            continue
        coordinates = item.get("coordinates_wgs84")
        if not isinstance(coordinates, list) or len(coordinates) != 2:
            continue
        try:
            lon, lat = float(coordinates[0]), float(coordinates[1])
        except (TypeError, ValueError):
            continue
        if isfinite(lon) and isfinite(lat) and -180 <= lon <= 180 and -90 <= lat <= 90:
            nodes[item["id"]] = [lon, lat]

    edges: list[dict[str, Any]] = []
    for item in raw.get("edges", []):
        if not isinstance(item, dict):
            continue
        first, second = item.get("from_node_id"), item.get("to_node_id")
        edge_id = item.get("edge_id")
        if not isinstance(first, str) or not isinstance(second, str) or first == second:
            continue
        if first not in nodes or second not in nodes or not isinstance(edge_id, str):
            continue
        edges.append(item)
    return nodes, edges


def analyze_blockage_scenario(
    region_id: str,
    longitude: float,
    latitude: float,
    max_snap_distance_m: float = 100,
) -> dict[str, Any]:
    """Remove the closest mapped OSM segment and compare undirected connectivity."""
    if region_id not in REGIONS:
        raise ValueError("Unknown pilot region.")
    approximate_aoi = box(*REGIONS[region_id]["bbox"])
    requested_point = Point(longitude, latitude)
    if not approximate_aoi.covers(requested_point):
        raise ValueError("Choose a point inside the pilot's approximate review area.")

    raw = osm_context.load_network(region_id)
    if raw is None:
        raise FileNotFoundError("The local OSM topology network is not built. Run scripts/build_osm_waterway_context.py using the installed Bangladesh extract.")
    nodes, edges = _validate_network(raw)
    if not edges:
        raise FileNotFoundError("No usable mapped OSM waterway segments are available in this pilot area.")

    target_epsg = local_utm_epsg(latitude, longitude)
    forward_transformer = Transformer.from_crs("EPSG:4326", f"EPSG:{target_epsg}", always_xy=True)
    reverse_transformer = Transformer.from_crs(f"EPSG:{target_epsg}", "EPSG:4326", always_xy=True)
    forward = forward_transformer.transform
    reverse = reverse_transformer.transform
    projected_point = transform(forward, requested_point)

    nearest: dict[str, Any] | None = None
    nearest_distance = float("inf")
    nearest_point = None
    for edge in edges:
        first, second = edge["from_node_id"], edge["to_node_id"]
        line = LineString([nodes[first], nodes[second]])
        projected_line = transform(forward, line)
        distance = float(projected_line.distance(projected_point))
        if distance < nearest_distance:
            nearest = edge
            nearest_distance = distance
            nearest_point = projected_line.interpolate(projected_line.project(projected_point))

    if nearest is None:
        raise FileNotFoundError("No usable mapped OSM waterway segments are available in this pilot area.")

    network_components = _components(nodes, edges)
    projected_snap = reverse(nearest_point.x, nearest_point.y)
    nearest_edge = {
        "edge_id": nearest["edge_id"],
        "way_id": nearest.get("way_id"),
        "waterway": nearest.get("waterway"),
        "name": nearest.get("name"),
        "length_m": nearest.get("length_m"),
        "from_node_id": nearest["from_node_id"],
        "to_node_id": nearest["to_node_id"],
        "coordinates_wgs84": [nodes[nearest["from_node_id"]], nodes[nearest["to_node_id"]]],
        "snap_coordinate_wgs84": [float(projected_snap[0]), float(projected_snap[1])],
        "snap_distance_m": round(nearest_distance, 2),
    }

    common = {
        "region_id": region_id,
        "requested_coordinate_wgs84": [longitude, latitude],
        "max_snap_distance_m": max_snap_distance_m,
        "nearest_mapped_segment": nearest_edge,
        "source_name": raw.get("metadata", {}).get("source_name", "OpenStreetMap contributors via Geofabrik Bangladesh extract"),
        "source_url": raw.get("metadata", {}).get("source_url"),
        "source_license": raw.get("metadata", {}).get("source_license", "Open Database License (ODbL) 1.0"),
        "source_attribution": raw.get("metadata", {}).get("source_attribution", "© OpenStreetMap contributors"),
        "method": "Undirected OSM node/segment connectivity; remove only the single closest mapped segment.",
        "limitations": [
            "This is a hypothetical topology scenario, not a detected blockage or a verified canal model.",
            "OSM waterway mapping can be incomplete, outdated, or misaligned; the pilot area is approximate.",
            "Connectivity is undirected and does not represent flow direction, discharge, water levels, capacity, flood extent, or affected land.",
            "A single mapped segment removal is a simplified sensitivity check and has not been validated against field observations.",
        ],
    }
    if nearest_distance > max_snap_distance_m:
        return {
            **common,
            "status": "no_edge_within_tolerance",
            "network": {
                "node_count": len(nodes),
                "edge_count": len(edges),
                "connected_components": len(network_components),
            },
        }

    after_components = _components(nodes, edges, excluded_edge_id=nearest["edge_id"])
    component_by_node: dict[str, int] = {}
    for index, component in enumerate(after_components):
        for node_id in component:
            component_by_node[node_id] = index
    first_component = component_by_node[nearest["from_node_id"]]
    second_component = component_by_node[nearest["to_node_id"]]
    endpoints_remain_connected = first_component == second_component
    first_side_size = len(after_components[first_component])
    second_side_size = len(after_components[second_component])
    split_sizes = [] if endpoints_remain_connected else sorted((first_side_size, second_side_size))

    return {
        **common,
        "status": "available",
        "network_before": {
            "node_count": len(nodes),
            "edge_count": len(edges),
            "connected_components": len(network_components),
        },
        "network_after": {
            "node_count": len(nodes),
            "edge_count": len(edges) - 1,
            "connected_components": len(after_components),
        },
        "connectivity_change": {
            "components_added": len(after_components) - len(network_components),
            "segment_endpoints_connected_before": True,
            "segment_endpoints_connected_after": endpoints_remain_connected,
            "network_split": not endpoints_remain_connected,
            "resulting_endpoint_side_node_counts": split_sizes,
            "smaller_side_node_count": 0 if endpoints_remain_connected else min(first_side_size, second_side_size),
        },
    }
