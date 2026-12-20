"""Pluggable BWDB / FFWC live water-level gauge adapter.

Reuses existing `.env` settings (`FFWC_API_BASE_URL`, `FFWC_API_TOKEN`,
`FFWC_STATIONS_PATH`, `FFWC_LEVELS_PATH`). When unconfigured or unreachable,
callers transparently fall back to HydroLens's verified static BWDB station
benchmarks (`is_live_reading: False`) without failing forecasts.
"""
from __future__ import annotations

import json
import math
import time
from pathlib import Path
from typing import Any

import httpx

from . import settings

CACHE_DIR = settings.DATA_DIR / "cache" / "ffwc_feed"
CACHE_FILE = CACHE_DIR / "latest_levels.json"
CACHE_TTL_SECONDS = 15 * 60
MAX_MATCH_DISTANCE_KM = 50.0


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r_km = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r_km * math.asin(min(1.0, math.sqrt(max(0.0, a))))


def is_configured() -> bool:
    return bool(settings.FFWC_API_BASE_URL and (settings.FFWC_LEVELS_PATH or settings.FFWC_STATIONS_PATH))


def _extract_rows(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return [r for r in payload if isinstance(r, dict)]
    if isinstance(payload, dict):
        for key in ("data", "results", "stations", "items", "records"):
            val = payload.get(key)
            if isinstance(val, list):
                return [r for r in val if isinstance(r, dict)]
    return []


def _to_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        num = float(val)
        return num if math.isfinite(num) else None
    except (TypeError, ValueError):
        return None


def normalize_stations(
    stations_payload: Any,
    levels_payload: Any = None,
) -> list[dict[str, Any]]:
    """Normalize heterogeneous BWDB/FFWC JSON schemas into a uniform station list."""
    station_rows = _extract_rows(stations_payload)
    level_rows = _extract_rows(levels_payload) if levels_payload is not None else []

    by_id: dict[str, dict[str, Any]] = {}
    for row in station_rows:
        sid = str(row.get("station_id") or row.get("id") or row.get("code") or "").strip()
        lat = _to_float(row.get("lat") if row.get("lat") is not None else row.get("latitude"))
        lon = _to_float(row.get("lon") if row.get("lon") is not None else row.get("longitude") if row.get("longitude") is not None else row.get("lng"))
        if lat is None or lon is None:
            continue
        name = str(row.get("station_name") or row.get("name") or sid or "FFWC Station").strip()
        wl = _to_float(
            row.get("water_level_m_pwd")
            if row.get("water_level_m_pwd") is not None
            else row.get("water_level")
            if row.get("water_level") is not None
            else row.get("level")
            if row.get("level") is not None
            else row.get("waterlevel")
        )
        dl = _to_float(
            row.get("danger_level_m_pwd")
            if row.get("danger_level_m_pwd") is not None
            else row.get("danger_level")
            if row.get("danger_level") is not None
            else row.get("dangerlevel")
        )
        rec = {
            "station_id": sid or name,
            "station_name": name,
            "river_name": str(row.get("river_name") or row.get("river") or "").strip() or None,
            "district": str(row.get("district") or "").strip() or None,
            "basin": str(row.get("basin") or "").strip() or None,
            "lat": lat,
            "lon": lon,
            "water_level_m_pwd": wl,
            "danger_level_m_pwd": dl,
            "recorded_highest_level_m_pwd": _to_float(
                row.get("recorded_highest_level_m_pwd") or row.get("rhwl")
            ),
            "observed_at": row.get("observed_at") or row.get("wl_date") or row.get("timestamp"),
            "trend": row.get("trend"),
            "is_live_reading": wl is not None,
            "source": "BWDB/FFWC Live API",
        }
        if sid:
            by_id[sid] = rec
        by_id[f"name:{name.lower()}"] = rec

    # Merge separate levels endpoint payload if provided
    for lrow in level_rows:
        sid = str(lrow.get("station_id") or lrow.get("id") or lrow.get("code") or "").strip()
        lname = str(lrow.get("station_name") or lrow.get("name") or "").strip().lower()
        target = by_id.get(sid) or (by_id.get(f"name:{lname}") if lname else None)
        wl = _to_float(
            lrow.get("water_level_m_pwd")
            if lrow.get("water_level_m_pwd") is not None
            else lrow.get("water_level")
            if lrow.get("water_level") is not None
            else lrow.get("level")
            if lrow.get("level") is not None
            else lrow.get("waterlevel")
        )
        dl = _to_float(
            lrow.get("danger_level_m_pwd")
            if lrow.get("danger_level_m_pwd") is not None
            else lrow.get("danger_level")
            if lrow.get("danger_level") is not None
            else lrow.get("dangerlevel")
        )
        if target is None:
            lat = _to_float(lrow.get("lat") if lrow.get("lat") is not None else lrow.get("latitude"))
            lon = _to_float(lrow.get("lon") if lrow.get("lon") is not None else lrow.get("longitude") if lrow.get("longitude") is not None else lrow.get("lng"))
            if lat is None or lon is None:
                continue
            target = {
                "station_id": sid or lname or "FFWC",
                "station_name": str(lrow.get("station_name") or lrow.get("name") or sid or "FFWC Station").strip(),
                "river_name": str(lrow.get("river_name") or lrow.get("river") or "").strip() or None,
                "district": str(lrow.get("district") or "").strip() or None,
                "basin": str(lrow.get("basin") or "").strip() or None,
                "lat": lat,
                "lon": lon,
                "water_level_m_pwd": wl,
                "danger_level_m_pwd": dl,
                "recorded_highest_level_m_pwd": _to_float(lrow.get("recorded_highest_level_m_pwd") or lrow.get("rhwl")),
                "observed_at": lrow.get("observed_at") or lrow.get("wl_date") or lrow.get("timestamp"),
                "trend": lrow.get("trend"),
                "is_live_reading": wl is not None,
                "source": "BWDB/FFWC Live API",
            }
            by_id[sid or f"anon:{lat:.4f},{lon:.4f}"] = target
        else:
            if wl is not None:
                target["water_level_m_pwd"] = wl
                target["is_live_reading"] = True
            if dl is not None:
                target["danger_level_m_pwd"] = dl
            if lrow.get("observed_at") or lrow.get("wl_date") or lrow.get("timestamp"):
                target["observed_at"] = lrow.get("observed_at") or lrow.get("wl_date") or lrow.get("timestamp")
            if lrow.get("trend"):
                target["trend"] = lrow.get("trend")

    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for rec in by_id.values():
        uniq = f"{rec['station_id']}|{rec['lat']:.4f}|{rec['lon']:.4f}"
        if uniq in seen:
            continue
        seen.add(uniq)
        wl = rec.get("water_level_m_pwd")
        dl = rec.get("danger_level_m_pwd")
        rec["above_danger_m"] = round(wl - dl, 2) if (wl is not None and dl is not None) else None
        out.append(rec)
    return out


def _read_cache(ttl_seconds: int | None = CACHE_TTL_SECONDS) -> dict[str, Any] | None:
    if not CACHE_FILE.is_file():
        return None
    if ttl_seconds is not None and (time.time() - CACHE_FILE.stat().st_mtime) > ttl_seconds:
        return None
    try:
        data = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _write_cache(stations: list[dict[str, Any]]) -> None:
    try:
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        tmp = CACHE_FILE.with_suffix(".json.tmp")
        tmp.write_text(
            json.dumps({"fetched_at_epoch": time.time(), "stations": stations}, separators=(",", ":")),
            encoding="utf-8",
        )
        tmp.replace(CACHE_FILE)
    except OSError:
        pass


def fetch_live_stations(*, force_refresh: bool = False) -> list[dict[str, Any]]:
    """Fetch live stations from the configured FFWC API (with 15-minute disk cache)."""
    if not is_configured():
        return []
    if not force_refresh:
        cached = _read_cache()
        if cached is not None:
            return list(cached.get("stations") or [])

    base = settings.FFWC_API_BASE_URL.rstrip("/")
    headers: dict[str, str] = {"Accept": "application/json"}
    if settings.FFWC_API_TOKEN:
        headers["Authorization"] = f"Bearer {settings.FFWC_API_TOKEN}"

    stations_payload: Any = []
    levels_payload: Any = None
    try:
        with httpx.Client(timeout=15.0, follow_redirects=True, headers=headers) as client:
            if settings.FFWC_STATIONS_PATH:
                sp = "/" + settings.FFWC_STATIONS_PATH.lstrip("/")
                r = client.get(f"{base}{sp}")
                r.raise_for_status()
                stations_payload = r.json()
            if settings.FFWC_LEVELS_PATH:
                lp = "/" + settings.FFWC_LEVELS_PATH.lstrip("/")
                r = client.get(f"{base}{lp}")
                r.raise_for_status()
                levels_payload = r.json()
                if not stations_payload:
                    stations_payload = levels_payload
                    levels_payload = None
    except Exception:
        # Stale cache fallback if API temporarily flakes
        stale = _read_cache(ttl_seconds=None)
        return list((stale or {}).get("stations") or [])

    normalized = normalize_stations(stations_payload, levels_payload)
    if normalized:
        _write_cache(normalized)
    return normalized


def status() -> dict[str, Any]:
    """Report configuration and cache status for the FFWC live-gauge adapter."""
    cached = _read_cache(ttl_seconds=None)
    stations = list((cached or {}).get("stations") or [])
    configured = is_configured()
    return {
        "configured": configured,
        "mode": "live" if (configured and stations) else ("live_pending_fetch" if configured else "static_benchmark_fallback"),
        "base_url_set": bool(settings.FFWC_API_BASE_URL),
        "token_set": bool(settings.FFWC_API_TOKEN),
        "cached_stations": len(stations),
        "support_contact": "api.support@bwdb.gov.bd",
    }


def nearest_gauge_reading(
    lat: float,
    lon: float,
    fallback_stations: list[dict[str, Any]],
    *,
    max_distance_km: float = MAX_MATCH_DISTANCE_KM,
) -> dict[str, Any]:
    """Return nearest live FFWC station reading when configured, else static benchmark."""
    live = fetch_live_stations() if is_configured() else []
    if live:
        best_live = None
        best_dist = float("inf")
        for st in live:
            d = _haversine_km(lat, lon, float(st["lat"]), float(st["lon"]))
            if d < best_dist:
                best_live, best_dist = st, d
        if best_live is not None and best_dist <= max_distance_km:
            return {
                "station_name": best_live["station_name"],
                "station_id": best_live["station_id"],
                "river_name": best_live.get("river_name"),
                "district": best_live.get("district"),
                "basin": best_live.get("basin"),
                "danger_level_m_pwd": best_live.get("danger_level_m_pwd"),
                "water_level_m_pwd": best_live.get("water_level_m_pwd"),
                "above_danger_m": best_live.get("above_danger_m"),
                "recorded_highest_level_m_pwd": best_live.get("recorded_highest_level_m_pwd"),
                "observed_at": best_live.get("observed_at"),
                "trend": best_live.get("trend"),
                "station_lat": best_live["lat"],
                "station_lon": best_live["lon"],
                "distance_km": round(best_dist, 1),
                "is_live_reading": bool(best_live.get("is_live_reading")),
                "source": best_live.get("source", "BWDB/FFWC Live API"),
            }

    best = fallback_stations[0]
    best_dist = float("inf")
    for st in fallback_stations:
        d_km = _haversine_km(lat, lon, float(st["lat"]), float(st["lon"]))
        if d_km < best_dist:
            best_dist = d_km
            best = st
    return {
        "station_name": best["station_name"],
        "station_id": best["station_id"],
        "river_name": best["river_name"],
        "district": best["district"],
        "basin": best["basin"],
        "danger_level_m_pwd": best["danger_level_m_pwd"],
        "recorded_highest_level_m_pwd": best["recorded_highest_level_m_pwd"],
        "station_lat": best["lat"],
        "station_lon": best["lon"],
        "distance_km": round(best_dist, 1),
        "is_live_reading": False,
    }
