"""Read locally clipped HydroRIVERS v1 major-river context."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .settings import DATA_DIR, REGIONS


HYDRORIVERS_DIR = DATA_DIR / "reference" / "hydrorivers" / "pilots"


def geojson_path(region_id: str) -> Path:
    return HYDRORIVERS_DIR / f"{region_id}.geojson"


def summary_path(region_id: str) -> Path:
    return HYDRORIVERS_DIR / f"{region_id}.summary.json"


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
    if not isinstance(metadata, dict) or metadata.get("source_name") != "HydroRIVERS v1, HydroSHEDS":
        return None
    return value


def summarize_region(region_id: str) -> dict[str, Any]:
    if region_id not in REGIONS:
        return {"region_id": region_id, "status": "unknown_region"}
    path = summary_path(region_id)
    collection = load_geojson(region_id)
    if not path.is_file() or collection is None:
        return {
            "region_id": region_id,
            "status": "not_downloaded",
            "feature_count": 0,
            "notice": "No local HydroRIVERS pilot clip is installed. Review the source licence and run scripts/build_hydrorivers_context.py after downloading the official Asia shapefile.",
        }
    try:
        summary = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {
            "region_id": region_id,
            "status": "invalid_local_data",
            "feature_count": 0,
            "notice": "The HydroRIVERS clip summary is unreadable. Rebuild it from the source archive.",
        }
    if summary.get("source_archive_sha256") != collection["metadata"].get("source_archive_sha256"):
        return {
            "region_id": region_id,
            "status": "invalid_local_data",
            "feature_count": 0,
            "notice": "HydroRIVERS clip and summary have different source hashes. Rebuild them from the same source archive.",
        }
    summary["status"] = "available" if collection["features"] else "no_hydrorivers_reach_in_clip"
    summary["feature_count"] = len(collection["features"])
    return summary


def provider_status() -> dict[str, Any]:
    summaries = [summarize_region(region_id) for region_id in REGIONS]
    installed = sum(item.get("status") in {"available", "no_hydrorivers_reach_in_clip"} for item in summaries)
    features = sum(int(item.get("feature_count", 0) or 0) for item in summaries)
    length_km = sum(float(item.get("clipped_length_km", 0) or 0) for item in summaries)
    source = next((item for item in summaries if item.get("license_url")), {})
    return {
        "name": "HydroRIVERS v1 major-river context",
        "status": "available" if installed == len(REGIONS) else "partial" if installed else "needs_download",
        "configured": installed == len(REGIONS),
        "available_regions": installed,
        "required_regions": len(REGIONS),
        "feature_count": features,
        "clipped_length_km": round(length_km, 3),
        "source_resolution_arcseconds": 15,
        "source_url": source.get("source_url", "https://www.hydrosheds.org/products/hydrorivers"),
        "license_url": source.get("license_url", "https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf"),
        "attribution": source.get("attribution", ""),
        "notice": (
            f"15-arc-second (~500 m at the equator) major-river context is clipped for {installed}/{len(REGIONS)} Bangladesh pilot areas ({features} reaches; {length_km:.1f} km within approximate review boxes). HydroRIVERS selects rivers with catchment >=10 km² or average flow >=0.1 m³/s. It cannot represent urban khals or engineered drains, and is not a validated flow/catchment model. Local preview only; do not deploy integrated data to other end users without meeting the HydroSHEDS v1 license requirements."
            if installed == len(REGIONS)
            else f"HydroRIVERS pilot context is installed for {installed}/{len(REGIONS)} Bangladesh areas. Review the HydroSHEDS v1 license before use; the layer only represents broad major rivers."
        ),
        "summaries": summaries,
    }
