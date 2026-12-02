from __future__ import annotations

import copy
import math
import time
from datetime import datetime, timezone
from threading import Lock
from typing import Any

import httpx

from . import settings


API_BASE = "https://api1.cropzoning.gov.bd/api"
PORTAL_URL = "https://portal.cropzoning.gov.bd/cropSuitability"
TERMS_URL = "https://portal.cropzoning.gov.bd/termsOfUse"
SOURCE_NAME = "Bangladesh Agricultural Research Council (BARC) Crop Zoning System"
SOURCE_CLASSES = (
    ("very_suitable", "vs"),
    ("suitable", "s"),
    ("moderately_suitable", "ms"),
    ("marginally_suitable", "ls"),
    ("not_suitable", "ns"),
)

# Exact public upazila-registry matches. Urban khal AOIs are not substituted
# with a nearby district or rural upazila.
PILOT_UPAZILAS: dict[str, dict[str, Any]] = {
    "sariakandi": {
        "district": "Bogura", "district_code": 5010,
        "upazila": "Sariakandi", "upazila_code": 501081,
    },
    "kazipur": {
        "district": "Sirajganj", "district_code": 5088,
        "upazila": "Kazipur", "upazila_code": 508850,
    },
    "arial_beel": {
        "district": "Munshiganj", "district_code": 3059,
        "upazila": "Sreenagar", "upazila_code": 305984,
        "scope_note": "This is an upazila-wide reference; the pilot is a compact sample window near Shyamsiddhi, not the whole beel.",
    },
}

_CACHE_TTL_SECONDS = 6 * 60 * 60
_ERROR_CACHE_TTL_SECONDS = 60
_cache: dict[str, tuple[float, float, dict[str, Any]]] = {}
_cache_lock = Lock()


def _text(value: Any, limit: int = 160) -> str:
    if not isinstance(value, str):
        return ""
    return value.strip()[:limit]


def _source_value(value: Any) -> str | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if not math.isfinite(float(value)):
            return None
        return str(value)
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned[:40] if cleaned else None
    return None


def _portal_url(area: dict[str, Any] | None) -> str:
    if not area:
        return PORTAL_URL
    return (f"{PORTAL_URL}?distcode={area['district_code']}"
            f"&upcode={area['upazila_code']}")


def _base_result(region_id: str, area: dict[str, Any] | None) -> dict[str, Any]:
    region = settings.REGIONS.get(region_id, {})
    return {
        "region_id": region_id,
        "status": "reference_only",
        "source": SOURCE_NAME,
        "source_url": _portal_url(area),
        "api_url": (f"{API_BASE}/crop-suitability/{area['upazila_code']}"
                    if area else None),
        "terms_url": TERMS_URL,
        "district": area["district"] if area else region.get("district"),
        "upazila": area["upazila"] if area else region.get("upazila"),
        "district_code": area["district_code"] if area else None,
        "upazila_code": area["upazila_code"] if area else None,
        "retrieved_at": None,
        "records": [],
        "notice": (
            "BARC publishes upazila-level crop-suitability classes based on land, soil, climate, and inundation context. "
            "This is not a char/field assessment, current planting calendar, erosion-safe window, crop recommendation, "
            "or model-validation label. The API does not state the numeric values' unit or data vintage; values are "
            "shown exactly as returned, without unit conversion."
        ),
        "reuse_terms_notice": (
            "BARC's portal terms disclaim accuracy and liability but do not state an explicit data/API reuse license. "
            "Treat this as a local internal reference; obtain written terms before public hosting, redistribution, or "
            "using the values in crop decisions."
        ),
        "scope_note": (area or {}).get("scope_note", ""),
        "attribution": "Source: Bangladesh Agricultural Research Council (BARC), Crop Zoning System.",
    }


def _normalize_records(payload: Any) -> list[dict[str, Any]]:
    if not isinstance(payload, list):
        raise ValueError("BARC returned an unexpected response shape.")
    records: list[dict[str, Any]] = []
    for item in payload[:300]:
        if not isinstance(item, dict):
            continue
        season = _text(item.get("crop_season"), 60)
        crop = _text(item.get("crop_name"), 120)
        if not season or not crop:
            continue
        values = {name: _source_value(item.get(code)) for name, code in SOURCE_CLASSES}
        records.append({
            "crop_season": season,
            "crop_season_bn": _text(item.get("crop_season_bn"), 80),
            "crop_name": crop,
            "crop_name_bn": _text(item.get("crop_name_bn"), 120),
            "crop_var": _text(item.get("crop_var"), 120),
            "crop_var_bn": _text(item.get("crop_var_bn"), 120),
            "values": values,
        })
    return records


def _fetch(region_id: str, area: dict[str, Any]) -> dict[str, Any]:
    result = _base_result(region_id, area)
    try:
        response = httpx.get(
            result["api_url"],
            timeout=httpx.Timeout(20.0, connect=8.0),
            headers={"User-Agent": "CanalWatchAI local reference dashboard/0.3"},
        )
        response.raise_for_status()
        records = _normalize_records(response.json())
    except (httpx.HTTPError, ValueError):
        result.update({
            "status": "temporarily_unavailable",
            "notice": "The public BARC suitability service did not return usable data. Try again later; no result was stored as a crop recommendation.",
        })
        result["retrieved_at"] = datetime.now(timezone.utc).isoformat()
        return result

    result["status"] = "available" if records else "no_records"
    result["records"] = records
    result["record_count"] = len(records)
    result["seasons"] = sorted({row["crop_season"] for row in records})
    result["retrieved_at"] = datetime.now(timezone.utc).isoformat()
    return result


def reference_for_region(region_id: str) -> dict[str, Any]:
    area = PILOT_UPAZILAS.get(region_id)
    if area is None:
        result = _base_result(region_id, None)
        result.update({
            "status": "no_exact_upazila_mapping",
            "notice": (
                "No exact BARC upazila mapping is configured for this pilot AOI. "
                "CanalWatchAI does not substitute a nearby district or rural upazila. "
                "The public BARC portal can be opened for manual lookup."
            ),
        })
        return result

    now = time.monotonic()
    with _cache_lock:
        cached = _cache.get(region_id)
        if cached and now - cached[0] < cached[1]:
            return copy.deepcopy(cached[2])

    result = _fetch(region_id, area)
    ttl = (_CACHE_TTL_SECONDS if result["status"] in {"available", "no_records"}
           else _ERROR_CACHE_TTL_SECONDS)
    result["cache_ttl_seconds"] = ttl
    with _cache_lock:
        _cache[region_id] = (time.monotonic(), ttl, copy.deepcopy(result))
    return result
