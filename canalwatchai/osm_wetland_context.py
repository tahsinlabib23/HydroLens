"""Read contributor-mapped OSM wetland polygons cached for pilot areas."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .settings import DATA_DIR, REGIONS


WETLANDS_DIR = DATA_DIR / "reference" / "osm_wetlands"
SOURCE_NAME = "OpenStreetMap contributors via Geofabrik Bangladesh extract"
SOURCE_LICENSE = "Open Database License (ODbL) 1.0"


def geojson_path(region_id: str) -> Path:
    return WETLANDS_DIR / f"{region_id}.geojson"


def load_geojson(region_id: str) -> dict[str, Any] | None:
    if region_id not in REGIONS:
        return None
    path = geojson_path(region_id)
    if not path.is_file():
        return None
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(value, dict):
        return None
    metadata = value.get("metadata")
    if (value.get("type") != "FeatureCollection" or not isinstance(value.get("features"), list)
            or not isinstance(metadata, dict) or metadata.get("source_name") != SOURCE_NAME
            or metadata.get("source_license") != SOURCE_LICENSE
            or not metadata.get("source_pbf_sha256")):
        return None
    return value


def summarize_region(region_id: str) -> dict[str, Any]:
    if region_id not in REGIONS:
        return {"region_id": region_id, "status": "unknown_region"}
    collection = load_geojson(region_id)
    expected = bool(REGIONS[region_id].get("wetland_context_expected"))
    if collection is None:
        return {
            "region_id": region_id,
            "status": "not_mapped" if expected else "not_configured",
            "feature_count": 0,
            "features": [],
            "source_attribution": "© OpenStreetMap contributors",
            "source_license": SOURCE_LICENSE,
            "notice": ("The named wetland source feature is expected here, but no validated local OSM polygon is installed."
                       if expected else "No named OSM wetland polygon is configured for this pilot area."),
        }
    features = collection["features"]
    rows = []
    for feature in features:
        properties = feature.get("properties") or {}
        rows.append({key: properties.get(key) for key in ("name", "name_en", "osm_type", "osm_id", "area_km2", "official_stated_area_km2", "official_context_url", "natural", "wetland")})
    metadata = collection["metadata"]
    has_features = bool(features)
    return {
        "region_id": region_id,
        "status": "available" if has_features else "no_mapped_wetland_polygons",
        "feature_count": len(features),
        "features": rows,
        "source_name": SOURCE_NAME,
        "source_url": metadata.get("source_url"),
        "source_attribution": metadata.get("source_attribution", "© OpenStreetMap contributors"),
        "source_license": SOURCE_LICENSE,
        "source_replication_timestamp": metadata.get("source_replication_timestamp"),
        "source_pbf_sha256": metadata.get("source_pbf_sha256"),
        "coverage_status": metadata.get("coverage_status"),
        "limitations": metadata.get("limitations"),
        "notice": (
            "No qualifying closed wetland way was mapped in this pilot window in the recorded OSM extract. This does not prove that wetlands are absent."
            if not has_features else
            "Contributor-mapped wetland polygon context only. It is not an official wetland boundary, cadastral map, habitat survey, or legal finding."
        ),
    }


def provider_status() -> dict[str, Any]:
    pilot_ids = list(REGIONS)
    summaries = [summarize_region(region_id) for region_id in pilot_ids]
    available = sum(item.get("status") in {"available", "no_mapped_wetland_polygons"} for item in summaries)
    fully_loaded = bool(pilot_ids) and available == len(pilot_ids)
    return {
        "name": "OpenStreetMap mapped wetland polygons",
        "status": "available" if fully_loaded else "partial" if available else "needs_download",
        "configured": fully_loaded,
        "available_regions": available,
        "required_regions": len(pilot_ids),
        "feature_count": sum(int(item.get("feature_count", 0) or 0) for item in summaries),
        "regions": summaries,
        "source_url": "https://download.geofabrik.de/asia/bangladesh.html",
        "source_license": SOURCE_LICENSE,
        "attribution": "© OpenStreetMap contributors",
        "notice": (
            "OSM wetland context was checked for all five approximate Bangladesh pilot windows. Empty windows have no qualifying mapped wetland ways in this extract; this is not evidence that wetlands are absent. All geometry is contributor-mapped reference, not an official wetland or cadastral boundary."
            if fully_loaded else
            "Mapped wetland outlines are optional, contributor-maintained context; official wetland boundaries are not connected."
        ),
    }
