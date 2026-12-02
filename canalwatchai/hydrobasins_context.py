"""Read locally clipped HydroBASINS level-12 context."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .settings import DATA_DIR, REGIONS


HYDROBASINS_DIR = DATA_DIR / "reference" / "hydrobasins" / "pilots"
SOURCE_NAME = "HydroBASINS v1c Asia level 12, standard format"


def geojson_path(region_id: str) -> Path:
    return HYDROBASINS_DIR / f"{region_id}.geojson"


def summary_path(region_id: str) -> Path:
    return HYDROBASINS_DIR / f"{region_id}.summary.json"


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
    if value.get("type") != "FeatureCollection" or not isinstance(value.get("features"), list):
        return None
    metadata = value.get("metadata")
    if not isinstance(metadata, dict) or metadata.get("source_name") != SOURCE_NAME:
        return None
    return value


def summarize_region(region_id: str) -> dict[str, Any]:
    if region_id not in REGIONS:
        return {"region_id": region_id, "status": "unknown_region"}
    collection = load_geojson(region_id)
    path = summary_path(region_id)
    if collection is None or not path.is_file():
        return {
            "region_id": region_id,
            "status": "not_downloaded",
            "feature_count": 0,
            "subbasins": [],
            "notice": "No local HydroBASINS clip is installed. Download the official Asia level-12 archive under the accepted HydroSHEDS v1 license and run scripts/build_hydrobasins_context.py.",
        }
    try:
        summary = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"region_id": region_id, "status": "invalid_local_data", "feature_count": 0,
                "subbasins": [], "notice": "HydroBASINS clip summary is unreadable. Rebuild from the source archive."}
    if summary.get("source_archive_sha256") != collection["metadata"].get("source_archive_sha256"):
        return {"region_id": region_id, "status": "invalid_local_data", "feature_count": 0,
                "subbasins": [], "notice": "HydroBASINS clip and summary have different source hashes. Rebuild from the same source archive."}
    summary["feature_count"] = len(collection["features"])
    summary["status"] = "available" if collection["features"] else "no_hydrobasins_in_clip"
    return summary


def provider_status() -> dict[str, Any]:
    summaries = [summarize_region(region_id) for region_id in REGIONS]
    installed = sum(item.get("status") in {"available", "no_hydrobasins_in_clip"} for item in summaries)
    features = sum(int(item.get("feature_count", 0) or 0) for item in summaries)
    source = next((item for item in summaries if item.get("license_url")), {})
    return {
        "name": "HydroBASINS level-12 regional subbasin context",
        "status": "available" if installed == len(REGIONS) else "partial" if installed else "needs_download",
        "configured": installed == len(REGIONS),
        "available_regions": installed,
        "required_regions": len(REGIONS),
        "feature_count": features,
        "source_resolution_arcseconds": 15,
        "source_url": source.get("source_url", "https://www.hydrosheds.org/products/hydrobasins"),
        "license_url": source.get("license_url", "https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf"),
        "attribution": source.get("attribution", ""),
        "summaries": summaries,
        "notice": (
            f"Level-12 subbasin context is clipped for {installed}/{len(REGIONS)} Bangladesh pilot boxes "
            f"({features} polygon fragments; 15 arc-seconds, about 500 m at the equator). Source topology "
            "attributes support regional up/downstream reference only. This is not an urban canal graph, "
            "local drainage model, waterlogging or flood-impact estimate, or legal boundary. Local preview only; "
            "do not deploy integrated data to other end users without meeting HydroSHEDS v1 license requirements."
            if installed == len(REGIONS)
            else f"HydroBASINS context is installed for {installed}/{len(REGIONS)} Bangladesh pilot boxes."
        ),
    }
