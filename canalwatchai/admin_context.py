"""Optional geoBoundaries reference polygons for Bangladesh administrative context."""
from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from shapely.geometry import box, shape

from .settings import DATA_DIR as PROJECT_DATA_DIR


REFERENCE_DIR = PROJECT_DATA_DIR / "reference" / "admin_boundaries"
GEOJSON_PATH = REFERENCE_DIR / "bangladesh_adm3_simplified.geojson"
PROVENANCE_PATH = REFERENCE_DIR / "source.json"
ADM4_GEOJSON_PATH = REFERENCE_DIR / "bangladesh_adm4_pilots.geojson"
ADM4_PROVENANCE_PATH = REFERENCE_DIR / "source_adm4.json"


def _provenance() -> dict[str, Any] | None:
    try:
        value = json.loads(PROVENANCE_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) and value.get("provider") == "geoBoundaries" else None


def _adm4_provenance() -> dict[str, Any] | None:
    try:
        value = json.loads(ADM4_PROVENANCE_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return value if isinstance(value, dict) and value.get("provider") == "geoBoundaries" and value.get("boundary_type") == "ADM4" else None


@lru_cache(maxsize=1)
def _collection() -> dict[str, Any] | None:
    try:
        value = json.loads(GEOJSON_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if value.get("type") != "FeatureCollection" or not isinstance(value.get("features"), list):
        return None
    return value


@lru_cache(maxsize=1)
def _adm4_collection() -> dict[str, Any] | None:
    try:
        value = json.loads(ADM4_GEOJSON_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if value.get("type") != "FeatureCollection" or not isinstance(value.get("features"), list):
        return None
    return value


def provider_status() -> dict[str, Any]:
    provenance = _provenance()
    collection = _collection()
    adm4_provenance = _adm4_provenance()
    adm4_collection = _adm4_collection()
    if not provenance or not collection:
        return {
            "name": "geoBoundaries Bangladesh administrative context",
            "status": "needs_free_download",
            "configured": False,
            "portal_url": "https://www.geoboundaries.org/",
            "download_command": "python scripts/download_admin_boundaries.py; python scripts/download_union_boundaries.py",
            "notice": "Optional free ADM3/ADM4 administrative orientation. It is not a mouza, cadastral, parcel, or legal canal-boundary dataset.",
        }
    adm4_count = len(adm4_collection["features"]) if adm4_collection else 0
    adm4_regions = (adm4_provenance or {}).get("pilot_feature_counts", {})
    return {
        "name": "geoBoundaries Bangladesh ADM3/ADM4 administrative context",
        "status": "available",
        "configured": True,
        "boundary_year_represented": provenance.get("boundary_year_represented"),
        "feature_count": len(collection["features"]),
        "license": provenance.get("license"),
        "attribution": provenance.get("attribution"),
        "source": provenance.get("source"),
        "source_url": provenance.get("source_url"),
        "adm4_configured": bool(adm4_provenance and adm4_collection),
        "adm4_boundary_year_represented": (adm4_provenance or {}).get("boundary_year_represented"),
        "adm4_feature_count": adm4_count,
        "adm4_region_count": sum(int(count) > 0 for count in adm4_regions.values()),
        "adm4_pilot_feature_counts": adm4_regions,
        "adm4_license": (adm4_provenance or {}).get("license"),
        "adm4_attribution": (adm4_provenance or {}).get("attribution"),
        "adm4_source": (adm4_provenance or {}).get("source"),
        "adm4_source_url": (adm4_provenance or {}).get("source_url"),
        "adm4_download_command": "python scripts/download_union_boundaries.py" if not adm4_provenance or not adm4_collection else None,
        "notice": (
            f"{len(collection['features'])} simplified ADM3 polygons (vintage {provenance.get('boundary_year_represented')}); "
            + (f"{adm4_count} ADM4 union/city-context polygons across {sum(int(count) > 0 for count in adm4_regions.values())}/{len(adm4_regions)} places "
               f"(vintage {(adm4_provenance or {}).get('boundary_year_represented')}). " if adm4_count else
               "ADM4 union/city context is not installed. ")
            + "Names and simplified boundaries need local confirmation; this context is not mouza, parcel, cadastral, or legally authoritative canal geometry."
        ),
    }


def region_boundaries(region: dict[str, Any]) -> dict[str, Any] | None:
    collection = _collection()
    provenance = _provenance()
    adm4_collection = _adm4_collection()
    adm4_provenance = _adm4_provenance()
    if (collection is None or provenance is None) and (adm4_collection is None or adm4_provenance is None):
        return None
    west, south, east, north = region["bbox"]
    area = box(west, south, east, north)
    features = []
    counts = {"ADM3": 0, "ADM4": 0}
    if collection is not None and provenance is not None:
        for feature in collection["features"]:
            geometry_json = feature.get("geometry")
            if not geometry_json:
                continue
            try:
                if not shape(geometry_json).intersects(area):
                    continue
            except Exception:
                continue
            prepared = dict(feature)
            prepared["properties"] = {**(feature.get("properties") or {}), "canalwatch_boundary_level": "ADM3"}
            features.append(prepared)
            counts["ADM3"] += 1
    if adm4_collection is not None and adm4_provenance is not None:
        region_id = region.get("id")
        for feature in adm4_collection["features"]:
            properties = feature.get("properties") or {}
            pilot_regions = properties.get("_canalwatch_pilot_regions")
            if pilot_regions is not None and region_id and region_id not in pilot_regions:
                continue
            geometry_json = feature.get("geometry")
            if not geometry_json:
                continue
            try:
                if not shape(geometry_json).intersects(area):
                    continue
            except Exception:
                continue
            prepared = dict(feature)
            prepared["properties"] = {**properties, "canalwatch_boundary_level": "ADM4"}
            features.append(prepared)
            counts["ADM4"] += 1
    primary_provenance = provenance or adm4_provenance or {}
    attributions = list(dict.fromkeys(
        item.get("attribution") for item in (provenance, adm4_provenance)
        if item and item.get("attribution")
    ))
    return {
        "type": "FeatureCollection", "name": "Bangladesh geoBoundaries ADM3/ADM4 administrative context",
        "attribution": "\n".join(attributions),
        "source": "geoBoundaries (gbOpen); sources BBS/OCHA ROAP",
        "boundary_year_represented": primary_provenance.get("boundary_year_represented"),
        "license": primary_provenance.get("license"),
        "sources": {
            "ADM3": {"name": "District/Upazila administrative context", "boundary_year_represented": (provenance or {}).get("boundary_year_represented"), "source_url": (provenance or {}).get("source_url"), "license": (provenance or {}).get("license"), "attribution": (provenance or {}).get("attribution")},
            "ADM4": {"name": "Union Councils / Municipal Corporations / City Corporations", "boundary_year_represented": (adm4_provenance or {}).get("boundary_year_represented"), "source_url": (adm4_provenance or {}).get("source_url"), "license": (adm4_provenance or {}).get("license"), "attribution": (adm4_provenance or {}).get("attribution")},
        },
        "feature_counts_by_level": counts,
        "scope": "Simplified administrative orientation only. ADM4 labels and boundaries require local confirmation; not a union-jurisdiction certification, parcel, cadastral, mouza, canal, or legal boundary.",
        "features": features,
    }
