from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from threading import Lock
from typing import Any

import httpx

from . import settings

BANGLADESH_TIMEZONE = timezone(timedelta(hours=6))

_CACHE_TTL = timedelta(minutes=15)
_STALE_IF_ERROR = timedelta(hours=3)
_CACHE: dict[tuple[float, float], tuple[datetime, dict[str, Any]]] = {}
_KEY_LOCKS: dict[tuple[float, float], Lock] = {}
_PROVIDER_STATUS: dict[tuple[float, float], dict[str, str]] = {}
_CACHE_LOCK = Lock()


def _cache_path(key: tuple[float, float]) -> Path:
    latitude, longitude = key
    return settings.DATA_DIR / "cache" / "weather" / f"{latitude:.4f}_{longitude:.4f}.json"


def _load_persistent_cache(key: tuple[float, float]) -> tuple[datetime, dict[str, Any]] | None:
    path = _cache_path(key)
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
        retrieved_at = datetime.fromisoformat(record["retrieved_at"])
        data = record["data"]
        if retrieved_at.tzinfo is None or not isinstance(data, dict):
            return None
        return retrieved_at, data
    except (OSError, ValueError, TypeError, KeyError, json.JSONDecodeError):
        return None


def _save_persistent_cache(key: tuple[float, float], retrieved_at: datetime, data: dict[str, Any]) -> None:
    path = _cache_path(key)
    temporary = path.with_suffix(".json.part")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary.write_text(json.dumps({"retrieved_at": retrieved_at.isoformat(), "data": data}), encoding="utf-8")
        temporary.replace(path)
    except OSError:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:
            pass


def _set_provider_status(key: tuple[float, float], status: str, notice: str) -> None:
    with _CACHE_LOCK:
        _PROVIDER_STATUS[key] = {"status": status, "notice": notice}


def _with_cache_metadata(data: dict[str, Any], retrieved_at: datetime, state: str, now: datetime) -> dict[str, Any]:
    age_minutes = max(0, int((now - retrieved_at).total_seconds() // 60))
    result = {key: value for key, value in data.items() if not key.startswith("_")}
    result.update({"cache_state": state, "cache_age_minutes": age_minutes})
    if state == "stale":
        result["notice"] = "Weather-model guidance only; not an official flood or safety warning. Provider is unavailable; this cached forecast may be stale."
    return result


def _cache_ttl(data: dict[str, Any]) -> timedelta:
    if data.get("provider") == "MET Norway Locationforecast (ECMWF global model)":
        try:
            return timedelta(seconds=max(1, int(data.get("_cache_ttl_seconds", 3600))))
        except (TypeError, ValueError):
            return timedelta(hours=1)
    return _CACHE_TTL


def _met_cache_ttl_seconds(response: httpx.Response, now: datetime) -> int:
    """Honor MET Norway cache headers; their terms ask clients to wait through Expires."""
    candidates: list[int] = []
    max_age = re.search(r"(?:^|,)\s*max-age\s*=\s*(\d+)", response.headers.get("Cache-Control", ""), re.I)
    if max_age:
        candidates.append(int(max_age.group(1)))
    expires = response.headers.get("Expires")
    if expires:
        try:
            expiration = parsedate_to_datetime(expires)
            if expiration.tzinfo is None:
                expiration = expiration.replace(tzinfo=timezone.utc)
            candidates.append(int((expiration - now).total_seconds()))
        except (TypeError, ValueError, OverflowError):
            pass
    return max(1, min(candidates)) if candidates else 3600


def _not_past(entry: dict[str, Any], now: datetime) -> bool:
    """Keep the hour we are in and everything after it; an entry covers up to 12 hours."""
    try:
        return datetime.fromisoformat(str(entry["time"]).replace("Z", "+00:00")) > now - timedelta(hours=1)
    except (KeyError, TypeError, ValueError):
        return False


def _met_norway_forecast(region: dict[str, Any], now: datetime,
                         cached_data: dict[str, Any] | None) -> dict[str, Any]:
    if not settings.MET_WEATHER_USER_AGENT:
        raise RuntimeError("MET Norway fallback is disabled until an identifying User-Agent is configured.")
    latitude, longitude = region["center"]
    headers = {"User-Agent": settings.MET_WEATHER_USER_AGENT}
    if cached_data and cached_data.get("provider") == "MET Norway Locationforecast (ECMWF global model)":
        last_modified = cached_data.get("_last_modified")
        if last_modified and cached_data.get("_forecast"):
            headers["If-Modified-Since"] = str(last_modified)
    response = httpx.get(settings.MET_WEATHER_URL,
                         params={"lat": f"{float(latitude):.4f}", "lon": f"{float(longitude):.4f}"},
                         headers=headers, timeout=25)
    last_modified = response.headers.get("Last-Modified")
    if response.status_code == 304 and cached_data:  # same forecast, but "the next 24 hours" have moved on
        properties = cached_data["_forecast"]
        last_modified = last_modified or cached_data.get("_last_modified")
    else:
        response.raise_for_status()
        properties = response.json().get("properties") or {}
    series = [e for e in properties.get("timeseries") or [] if _not_past(e, now)]
    if not series:
        raise ValueError("MET Norway returned no forecast time series.")

    first_data = series[0].get("data") or {}
    instant = ((first_data.get("instant") or {}).get("details") or {})
    current = {
        "temperature_2m": instant.get("air_temperature"),
        "relative_humidity_2m": instant.get("relative_humidity"),
        "cloud_cover": instant.get("cloud_area_fraction"),
    }
    window_end = now + timedelta(hours=24)
    covered_until = now - timedelta(hours=1)
    precipitation_mm = 0.0
    precipitation_available = False
    max_probability: float | None = None
    periods: list[dict[str, Any]] = []
    for entry in series:
        try:
            timestamp = datetime.fromisoformat(str(entry["time"]).replace("Z", "+00:00"))
        except (KeyError, TypeError, ValueError):
            continue
        if timestamp >= window_end:
            break
        data = entry.get("data") or {}
        for key, duration_hours in (("next_1_hours", 1), ("next_6_hours", 6), ("next_12_hours", 12)):
            details = ((data.get(key) or {}).get("details") or {})
            amount = details.get("precipitation_amount")
            if amount is None:
                continue
            interval_end = timestamp + timedelta(hours=duration_hours)
            overlap_start = max(timestamp, now, covered_until)
            overlap_end = min(interval_end, window_end)
            overlap_hours = (overlap_end - overlap_start).total_seconds() / 3600
            if overlap_hours <= 0:
                continue
            amount_value = max(0.0, float(amount))
            precipitation_mm += amount_value * min(1.0, overlap_hours / duration_hours)
            precipitation_available = True
            probability = details.get("probability_of_precipitation")
            if probability is not None:
                probability_value = max(0.0, min(100.0, float(probability)))
                max_probability = max(max_probability or 0.0, probability_value)
            periods.append({"time": timestamp.isoformat(), "duration_hours": duration_hours,
                            "precipitation_mm": amount_value, "probability_percent": probability})
            covered_until = max(covered_until, interval_end)
            break

    model_updated_at = ((properties.get("meta") or {}).get("updated_at"))
    data = {
        "provider": "MET Norway Locationforecast (ECMWF global model)",
        "attribution": "Forecast data from MET Norway, using the ECMWF global model. CC BY 4.0; dashboard summary and 24-hour aggregation by CanalWatchAI.",
        "model_updated_at": model_updated_at,
        "retrieved_at": now.isoformat(),
        "timezone": "UTC",
        "current": current,
        "next_24h_precipitation_mm": round(precipitation_mm, 1) if precipitation_available else None,
        "next_24h_max_precipitation_probability_percent": max_probability,
        "precipitation_periods": periods,
        "notice": "Backup global model guidance from MET Norway (ECMWF, about 9 km; updated four times daily). Rainfall is a model-derived 24-hour aggregation, not an official FFWC/BMD warning.",
        "_cache_ttl_seconds": _met_cache_ttl_seconds(response, now),
        "_last_modified": last_modified,
        "_forecast": {"meta": properties.get("meta"), "timeseries": series[:60]},
    }
    return data


def forecast_for_region(region: dict[str, Any]) -> dict[str, Any]:
    latitude, longitude = region["center"]
    key = (float(latitude), float(longitude))
    with _CACHE_LOCK:
        key_lock = _KEY_LOCKS.setdefault(key, Lock())
    with key_lock:
        now = datetime.now(timezone.utc)
        with _CACHE_LOCK:
            cached = _CACHE.get(key)
        if cached is None:
            cached = _load_persistent_cache(key)
            if cached is not None:
                with _CACHE_LOCK:
                    _CACHE[key] = cached
        cached_at, cached_data = cached if cached else (None, None)
        if cached_data is not None and cached_at is not None and now - cached_at <= _cache_ttl(cached_data):
            if cached_data.get("provider") != "MET Norway Locationforecast (ECMWF global model)":
                return _with_cache_metadata(cached_data, cached_at, "cached", now)
            retry_at = cached_data.get("_primary_retry_at")
            try:
                if retry_at and now < datetime.fromisoformat(str(retry_at)):
                    _set_provider_status(key, "fallback_available", "Open-Meteo is unavailable; the MET Norway forecast is being served from its provider-compliant cache.")
                    return _with_cache_metadata(cached_data, cached_at, "cached", now)
            except ValueError:
                pass

        params = {
            "latitude": latitude, "longitude": longitude,
            "current": "temperature_2m,relative_humidity_2m,precipitation,cloud_cover",
            "hourly": "precipitation,precipitation_probability,cloud_cover",
            "forecast_days": 7, "timezone": "Asia/Dhaka",
        }
        try:
            response = httpx.get(settings.OPEN_METEO_URL, params=params, timeout=25)
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError) as primary_error:
            _set_provider_status(key, "temporarily_unavailable", "Open-Meteo did not return a current forecast for the latest request.")
            try:
                met_cache_is_fresh = (cached_data is not None and cached_at is not None
                                      and cached_data.get("provider") == "MET Norway Locationforecast (ECMWF global model)"
                                      and now - cached_at <= _cache_ttl(cached_data))
                fallback_data = (dict(cached_data) if met_cache_is_fresh
                                 else _met_norway_forecast(region, now, cached_data))
            except (httpx.HTTPError, ValueError, TypeError, KeyError, RuntimeError):
                fallback_data = None
            if fallback_data is not None:
                fallback_data["_primary_retry_at"] = (now + _CACHE_TTL).isoformat()
                with _CACHE_LOCK:
                    _CACHE[key] = ((cached_at if met_cache_is_fresh else now), fallback_data)
                _set_provider_status(key, "fallback_available", "Open-Meteo is unavailable; MET Norway's ECMWF global forecast is supplying backup weather-model guidance.")
                fallback_retrieved_at = cached_at if met_cache_is_fresh else now
                _save_persistent_cache(key, fallback_retrieved_at, fallback_data)
                return _with_cache_metadata(fallback_data, fallback_retrieved_at,
                                            "cached" if met_cache_is_fresh else "live", now)
            if cached_data is not None and cached_at is not None and now - cached_at <= _STALE_IF_ERROR:
                _set_provider_status(key, "stale_fallback", "The upstream forecast is unavailable; a recent cached model forecast is being used.")
                return _with_cache_metadata(cached_data, cached_at, "stale", now)
            raise primary_error
        hourly = payload.get("hourly", {})
        # the list starts at midnight, and each value is the rain of the hour that ends at its time
        now_local = now.astimezone(BANGLADESH_TIMEZONE).strftime("%Y-%m-%dT%H:%M")
        ahead = [i for i, hour in enumerate(hourly.get("time", [])) if hour > now_local][:24]

        def next_day(name: str) -> list[float]:
            values = hourly.get(name, [])
            return [values[i] for i in ahead if i < len(values) and values[i] is not None]

        next_24_hours = next_day("precipitation")
        max_probability = max(next_day("precipitation_probability"), default=None)
        data = {
            "provider": "Open-Meteo",
            "retrieved_at": now.isoformat(),
            "timezone": payload.get("timezone", "Asia/Dhaka"),
            "current": payload.get("current", {}),
            "next_24h_precipitation_mm": round(sum(next_24_hours), 1) if next_24_hours else None,
            "next_24h_max_precipitation_probability_percent": max_probability,
            "hourly": hourly,
            "notice": "Weather-model guidance only; not an official flood or safety warning.",
        }
        with _CACHE_LOCK:
            _CACHE[key] = (now, data)
        _set_provider_status(key, "available", "Current Open-Meteo guidance was retrieved successfully.")
        _save_persistent_cache(key, now, data)
        return _with_cache_metadata(data, now, "live", now)


def provider_status() -> dict[str, Any]:
    with _CACHE_LOCK:
        statuses = list(_PROVIDER_STATUS.values())
    primary_available = any(item["status"] == "available" for item in statuses)
    backup_available = any(item["status"] == "fallback_available" for item in statuses)
    stale_available = any(item["status"] == "stale_fallback" for item in statuses)
    unavailable = any(item["status"] == "temporarily_unavailable" for item in statuses)
    if primary_available and (backup_available or stale_available or unavailable):
        status = "partial"
        notice = "Weather coverage varies by pilot location; check each card's provider and freshness label."
    elif primary_available:
        status = "available"
        notice = "Open-Meteo model guidance is available; it is not an official flood warning."
    elif backup_available:
        status = "fallback_available"
        notice = "Open-Meteo is unavailable; MET Norway's ECMWF global model is supplying backup guidance. It is not an official flood warning."
    elif stale_available:
        status = "stale_fallback"
        notice = "Forecast providers are unavailable; a recent cached model forecast is being used with its age shown."
    elif unavailable:
        status = "temporarily_unavailable"
        notice = "Open-Meteo is configured, but its latest forecast request failed. The weather panel shows the request error or a recent stale-cache fallback."
    else:
        status = "available"
        notice = "Weather-model guidance only; not an official flood warning."
    return {"name": "Open-Meteo", "configured": True, "api_key_required": False,
            "fallback": "MET Norway Locationforecast (ECMWF global model)",
            "fallback_configured": bool(settings.MET_WEATHER_USER_AGENT),
            "status": status, "notice": notice}
