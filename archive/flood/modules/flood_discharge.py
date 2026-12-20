"""Optional regional GloFAS discharge context via Open-Meteo.

This source is deliberately separate from official BWDB gauge data. The
operational reference route stays disabled until the owner accepts
Open-Meteo's non-commercial API terms and the selected model cell has been
verified against the river network. After terms acceptance, a separate
manual research preview may show unverified values. Results stay in memory
only and never enter screen classifications, warnings, or reports.
"""

from __future__ import annotations

import math
import threading
import time
from datetime import datetime, timezone
from typing import Any

import httpx

from . import settings


FLOOD_API_URL = "https://flood-api.open-meteo.com/v1/flood"
TERMS_URL = "https://open-meteo.com/en/terms"
LICENSE_URL = "https://open-meteo.com/en/licence"
DOCS_URL = "https://open-meteo.com/en/docs/flood-api"
ATTRIBUTION = "River discharge: Copernicus GloFAS v4 via Open-Meteo. Data under CC BY 4.0; summary by CanalWatchAI."
CACHE_SECONDS = 6 * 60 * 60

# Approximate pilot centers are used only to request a coarse regional model
# cell. The returned model-cell coordinates are always displayed for review.
# This workflow is limited to the two Jamuna pilots: it is unsuitable for the
# urban khals and the compact Arial Beel sample.
_POINTS = {
    "sariakandi": {"latitude": 24.86, "longitude": 89.60},
    "kazipur": {"latitude": 24.65, "longitude": 89.70},
}
_DAILY_FIELDS = (
    "river_discharge",
    "river_discharge_mean",
    "river_discharge_median",
    "river_discharge_min",
    "river_discharge_max",
    "river_discharge_p25",
    "river_discharge_p75",
)
_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_CACHE_LOCK = threading.Lock()


class TermsNotAcceptedError(RuntimeError):
    """Raised when the owner has not enabled the non-commercial service."""


class UnsupportedRegionError(ValueError):
    """Raised for pilot AOIs that this coarse model cannot represent."""


class CellSelectionUnverifiedError(RuntimeError):
    """Raised while the provider's selected model cells are under review."""


def _terms_accepted() -> bool:
    return bool(settings.OPEN_METEO_FLOOD_NONCOMMERCIAL_ACCEPTED)


def _cell_selection_validated() -> bool:
    return bool(settings.OPEN_METEO_FLOOD_CELL_VALIDATED)


def provider_status() -> dict[str, Any]:
    accepted = _terms_accepted()
    cell_validated = _cell_selection_validated()
    enabled = accepted and cell_validated
    return {
        "name": "GloFAS river discharge via Open-Meteo",
        "status": "available" if enabled else "reference_only",
        "configured": enabled,
        "terms_accepted": accepted,
        "cell_mapping_validated": cell_validated,
        "research_preview_available": accepted,
        "supported_regions": list(_POINTS),
        "api_url": FLOOD_API_URL,
        "documentation_url": DOCS_URL,
        "terms_url": TERMS_URL,
        "license_url": LICENSE_URL,
        "attribution": ATTRIBUTION,
        "notice": (
            "Owner accepted Open-Meteo's non-commercial terms and the model cells have been checked against the relevant river network. On-demand daily GloFAS v4 simulated discharge is shown only as broad Jamuna context; it is not a gauge, local water level, flood warning, erosion forecast, or analysis input."
            if enabled else
            "The owner has accepted Open-Meteo's non-commercial terms. Its Flood API documentation identifies GloFAS v4 Seamless as the default, but each response supplies cell coordinates without a grid-cell or river ID, and the provider warns that its approximately 5 km selection can pick the wrong river. Local HydroRIVERS overlap is only broad spatial evidence; the sampled flows remain unexplained for Jamuna main-channel context. A manual review-only preview is available, but values remain excluded from analysis, reports, and warnings until cell selection is independently validated."
            if accepted else
            "Optional no-sign-up source for non-commercial use only. Open-Meteo says API use accepts its terms and CC BY 4.0 attribution conditions. Review the linked terms before enabling. If this project will be used commercially, the free API is not permitted. The 0.05° (~5 km) GloFAS model is offered here only for the two Jamuna pilots after model-cell review; it is not a gauge, official warning, or local forecast. No request is made until the owner enables it."
        ),
    }


def _distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_km = 6371.0088
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    value = (math.sin(delta_phi / 2) ** 2
             + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2) ** 2)
    return radius_km * 2 * math.atan2(math.sqrt(value), math.sqrt(max(0.0, 1 - value)))


def _finite_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _parse_payload(region_id: str, payload: dict[str, Any], retrieved_at: str) -> dict[str, Any]:
    daily = payload.get("daily")
    if not isinstance(daily, dict) or not isinstance(daily.get("time"), list):
        raise ValueError("Open-Meteo returned no daily discharge series.")
    point = _POINTS[region_id]
    latitude = _finite_number(payload.get("latitude"))
    longitude = _finite_number(payload.get("longitude"))
    if latitude is None or longitude is None:
        raise ValueError("Open-Meteo did not return the selected model-cell coordinates.")

    rows: list[dict[str, Any]] = []
    for index, day in enumerate(daily["time"]):
        if not isinstance(day, str):
            continue
        row: dict[str, Any] = {"date_utc": day}
        for field in _DAILY_FIELDS:
            values = daily.get(field)
            row[field] = _finite_number(values[index]) if isinstance(values, list) and index < len(values) else None
        if any(row[field] is not None for field in _DAILY_FIELDS):
            rows.append(row)
    if not rows:
        raise ValueError("Open-Meteo returned an empty discharge series.")

    return {
        "region_id": region_id,
        "source": "Copernicus GloFAS v4 seamless via Open-Meteo Global Flood API",
        "model": "GloFAS v4 seamless",
        "requested_point": point,
        "model_cell": {
            "latitude": latitude,
            "longitude": longitude,
            "distance_from_requested_point_km": round(_distance_km(point["latitude"], point["longitude"], latitude, longitude), 2),
            "nominal_resolution_km": 5,
        },
        "timezone": "UTC",
        "daily_units": daily.get("units") or payload.get("daily_units") or {"river_discharge": "m³/s"},
        "series": rows,
        "period_start_utc": rows[0]["date_utc"],
        "period_end_utc": rows[-1]["date_utc"],
        "retrieved_at": retrieved_at,
        "attribution": ATTRIBUTION,
        "attribution_url": "https://open-meteo.com/",
        "license_url": LICENSE_URL,
        "notice": (
            "Simulated daily discharge at a coarse model cell, not a station observation. Open-Meteo warns that the Flood API may select the wrong river within its approximately 5 km area. Review the displayed cell against the Jamuna and check the GloFAS run in the source viewer. It is not a local water level, calibrated erosion model, official warning, or input to analysis, legal status, crop advice, or calls."
        ),
        "limitations": [
            "The API returns a model cell for the largest river in an approximately 5 km area; it may select the wrong river.",
            "Model output is simulated discharge, not a measured BWDB/FFWC gauge value.",
            "Only Sariakandi and Kazipur are exposed because this coarse model is not suitable for the urban khals or the compact wetland pilot.",
            "No Bangladesh flood-warning threshold or pilot-specific calibration is applied.",
        ],
    }


def _as_review_preview(result: dict[str, Any]) -> dict[str, Any]:
    preview = dict(result)
    preview["series"] = list(result["series"])
    preview["limitations"] = list(result["limitations"])
    preview["research_preview_only"] = True
    preview["cell_mapping_validated"] = _cell_selection_validated()
    preview["notice"] = (
        "REVIEW ONLY: this is an unverified model-cell sample from the Open-Meteo Flood API. "
        "The provider warns that the selected river may be wrong. Do not use it as a gauge, "
        "warning, analysis input, report finding, or operational decision."
    )
    if not preview["cell_mapping_validated"]:
        preview["limitations"].append(
            "This on-demand preview is available for manual inspection only; the selected model cell and river identity are not validated."
        )
    return preview


def discharge_for_region(region_id: str, *, allow_unverified: bool = False) -> dict[str, Any]:
    if region_id not in _POINTS:
        raise UnsupportedRegionError("GloFAS discharge context is limited to the two Jamuna pilots; no cell is requested for this area.")
    if not _terms_accepted():
        raise TermsNotAcceptedError("This optional API is disabled. Review Open-Meteo's non-commercial terms and set OPEN_METEO_FLOOD_NONCOMMERCIAL_ACCEPTED=true locally only after accepting them.")
    if not _cell_selection_validated() and not allow_unverified:
        raise CellSelectionUnverifiedError("The operational GloFAS reference route remains disabled pending model-cell validation. A manually requested research preview is available at /glofas-cell-review; its cell and river identity are unverified and it must not inform warnings or analysis.")

    now = datetime.now(timezone.utc)
    now_monotonic = time.monotonic()
    with _CACHE_LOCK:
        cached = _CACHE.get(region_id)
        if cached and now_monotonic - cached[0] < CACHE_SECONDS:
            result = dict(cached[1])
            result["cache_state"] = "fresh"
            result["cache_age_minutes"] = round((now_monotonic - cached[0]) / 60, 1)
            return _as_review_preview(result) if allow_unverified else result

    point = _POINTS[region_id]
    response = httpx.get(
        FLOOD_API_URL,
        params={
            "latitude": f"{point['latitude']:.5f}",
            "longitude": f"{point['longitude']:.5f}",
            "daily": ",".join(_DAILY_FIELDS),
            "forecast_days": 30,
            "timezone": "GMT",
            "cell_selection": "nearest",
        },
        headers={"User-Agent": "CanalWatchAI/0.1"},
        timeout=30,
        follow_redirects=True,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict) or payload.get("error"):
        reason = payload.get("reason", "invalid response") if isinstance(payload, dict) else "invalid response"
        raise ValueError(f"Open-Meteo returned an error: {reason}")

    result = _parse_payload(region_id, payload, now.isoformat())
    with _CACHE_LOCK:
        _CACHE[region_id] = (now_monotonic, result)
    result["cache_state"] = "fresh"
    result["cache_age_minutes"] = 0
    return _as_review_preview(result) if allow_unverified else result
