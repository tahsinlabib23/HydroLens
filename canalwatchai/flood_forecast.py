"""Nationwide 14-day flood risk forecaster fusing GloFAS v4 ensemble discharge,
antecedent soil saturation (API), 7-day forecast rainfall, JRC flood occurrence,
Copernicus DEM relief, and local OSM human/infrastructure exposure.
"""
from __future__ import annotations

import json
import math
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import numpy as np

from . import chirps_rainfall, exposure, settings, surface_water, terrain

FLOOD_API_URL = "https://flood-api.open-meteo.com/v1/flood"
WEATHER_API_URL = "https://api.open-meteo.com/v1/forecast"
CACHE_DIR = settings.DATA_DIR / "cache" / "flood_forecast"
FORECAST_TTL_SECONDS = 3 * 60 * 60


def _read_cache(path: Path, ttl_seconds: int | None) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    if ttl_seconds is not None and (time.time() - path.stat().st_mtime) > ttl_seconds:
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def _write_cache(path: Path, payload: dict[str, Any]) -> None:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
        tmp.replace(path)
    except OSError:
        pass


UPSTREAM_STATIONS = [
    ("Bahadurabad / Jamuna Entry", 25.85, 89.70),
    ("Teesta / Dalia Inflow", 26.40, 88.85),
    ("Sylhet / Meghalaya Foothills", 25.25, 91.75),
    ("Ganges / Hardinge Entry", 24.10, 88.90),
    ("Kaptai / Karnaphuli Hills", 22.65, 92.20),
]

# Verified static reference gauges from official BWDB / FFWC station metadata
BWDB_REFERENCE_STATIONS: list[dict[str, Any]] = [
    {
        "station_name": "Bahadurabad (Jamuna)",
        "station_id": "BWDB-SW46.9",
        "river_name": "Jamuna",
        "district": "Jamalpur",
        "basin": "Brahmaputra Basin",
        "danger_level_m_pwd": 19.5,
        "recorded_highest_level_m_pwd": 21.16,
        "lat": 25.18,
        "lon": 89.70,
    },
    {
        "station_name": "Hardinge Bridge (Ganges/Padma)",
        "station_id": "BWDB-SW90",
        "river_name": "Ganges",
        "district": "Pabna / Kushtia",
        "basin": "Ganges Basin",
        "danger_level_m_pwd": 14.25,
        "recorded_highest_level_m_pwd": 15.19,
        "lat": 24.07,
        "lon": 89.03,
    },
    {
        "station_name": "Goalundo Transit (Padma)",
        "station_id": "BWDB-SW91.5",
        "river_name": "Padma",
        "district": "Rajbari",
        "basin": "Ganges/Padma Basin",
        "danger_level_m_pwd": 8.65,
        "recorded_highest_level_m_pwd": 10.21,
        "lat": 23.77,
        "lon": 89.78,
    },
    {
        "station_name": "Bhairab Bazar (Meghna)",
        "station_id": "BWDB-SW273",
        "river_name": "Meghna",
        "district": "Kishoreganj",
        "basin": "Meghna Basin",
        "danger_level_m_pwd": 5.8,
        "recorded_highest_level_m_pwd": 7.78,
        "lat": 24.05,
        "lon": 90.99,
    },
    {
        "station_name": "Sunamganj (Surma)",
        "station_id": "BWDB-SW267",
        "river_name": "Surma",
        "district": "Sunamganj",
        "basin": "Meghna Basin",
        "danger_level_m_pwd": 8.25,
        "recorded_highest_level_m_pwd": 9.33,
        "lat": 25.07,
        "lon": 91.40,
    },
    {
        "station_name": "Dalia (Teesta)",
        "station_id": "BWDB-SW290",
        "river_name": "Teesta",
        "district": "Nilphamari",
        "basin": "Brahmaputra/Teesta Basin",
        "danger_level_m_pwd": 52.4,
        "recorded_highest_level_m_pwd": 53.15,
        "lat": 26.18,
        "lon": 89.05,
    },
    {
        "station_name": "Sirajganj (Jamuna)",
        "station_id": "BWDB-SW49",
        "river_name": "Jamuna",
        "district": "Sirajganj",
        "basin": "Brahmaputra Basin",
        "danger_level_m_pwd": 12.9,
        "recorded_highest_level_m_pwd": 15.12,
        "lat": 24.46,
        "lon": 89.72,
    },
    {
        "station_name": "Chandpur (Lower Meghna)",
        "station_id": "BWDB-SW276",
        "river_name": "Lower Meghna",
        "district": "Chandpur",
        "basin": "Meghna/Padma Confluence",
        "danger_level_m_pwd": 3.7,
        "recorded_highest_level_m_pwd": 4.9,
        "lat": 23.23,
        "lon": 90.65,
    },
]

EMERGENCY_HOTLINES = {
    "national_emergency": "999",
    "disaster_early_warning_ivr": "1090",
    "ffwc_portal": "https://ffwc.gov.bd/",
}


# FFWC danger level expressed as discharge: the multiple of the local GloFAS RP2 that best reproduced
# FFWC's days above danger level, 2010-2021 annual reports (scripts/evaluate_ffwc_danger_levels.py,
# docs/guides/ffwc-danger-level-check.md). Only stations where GloFAS tracks the gauge are listed:
# Dalia, Sherpur and Bhairab (barrage / backwater / tide controlled) are deliberately left out, and
# Sylhet is ~1.0 x RP2 so the RP2 line already serves. station_rp2_m3s is the station's own GloFAS
# RP2 (median annual max 1997-2024), used to check that a site sits on the same main channel.
# Sariakandi (5 yr) and Kazipur (4 yr) alone gave unstable fractions (90% bootstrap 0.66-0.82, 0.64-0.82);
# the shared Jamuna fit is stable and scores within noise of per-station fits on held-out years
# (scripts/robust_ffwc_danger_fractions.py, .data/research/ffwc_danger/robustness.json).
_JAMUNA_FIT = {"multiple_of_rp2": 0.76, "fraction_90ci": [0.72, 0.76], "years_tested": 21,
               "fit_basis": "one Jamuna fraction fitted on Bahadurabad + Sariakandi + Kazipur together"}
DANGER_LEVEL_EQUIVALENTS: list[dict[str, Any]] = [
    {"station_name": "Bahadurabad (Jamuna)", "lat": 25.18, "lon": 89.70, "danger_level_m_pwd": 19.5,
     "station_rp2_m3s": 79067.0, **_JAMUNA_FIT},
    {"station_name": "Sariakandi (Jamuna)", "lat": 24.86, "lon": 89.60, "danger_level_m_pwd": 16.7,
     "station_rp2_m3s": 79432.0, **_JAMUNA_FIT},
    {"station_name": "Kazipur (Jamuna)", "lat": 24.65, "lon": 89.70, "danger_level_m_pwd": 15.25,
     "station_rp2_m3s": 79341.0, **_JAMUNA_FIT},
    {"station_name": "Goalundo (Padma)", "lat": 23.78, "lon": 89.78, "danger_level_m_pwd": 8.65,
     "station_rp2_m3s": 119549.0, "multiple_of_rp2": 0.80, "fraction_90ci": [0.78, 0.82], "years_tested": 12,
     "fit_basis": "Goalundo alone"},
]
DANGER_EQUIV_MAX_KM = 40.0


def _danger_level_equivalent(lat: float, lon: float, rp2_local: float | None) -> dict[str, Any] | None:
    """Nearest validated FFWC danger-level-equivalent discharge for this site, if it is on that main channel."""
    if not rp2_local or rp2_local <= 0:
        return None
    best, best_km = None, float("inf")
    for st in DANGER_LEVEL_EQUIVALENTS:
        d = _haversine_km(lat, lon, st["lat"], st["lon"])
        if d < best_km:
            best, best_km = st, d
    if best is None or best_km > DANGER_EQUIV_MAX_KM:
        return None
    ratio = rp2_local / best["station_rp2_m3s"]
    if not 0.5 <= ratio <= 2.0:  # a side channel or tributary: the station's relation doesn't transfer
        return None
    return {
        "station_name": best["station_name"],
        "distance_km": round(best_km, 1),
        "danger_level_m_pwd": best["danger_level_m_pwd"],
        "multiple_of_rp2": best["multiple_of_rp2"],
        "threshold_m3s": round(best["multiple_of_rp2"] * rp2_local, 1),
        "years_tested": best["years_tested"],
        "fraction_90ci": best["fraction_90ci"],
        "fit_basis": best["fit_basis"],
    }


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r_km = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r_km * math.asin(min(1.0, math.sqrt(max(0.0, a))))


def _nearest_bwdb_station(lat: float, lon: float) -> dict[str, Any]:
    """Find the nearest static BWDB/FFWC benchmark station by geodesic distance."""
    best = BWDB_REFERENCE_STATIONS[0]
    best_dist = float("inf")
    for st in BWDB_REFERENCE_STATIONS:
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


def _select_upstream_station(lat: float, lon: float) -> tuple[str, float, float]:
    best = UPSTREAM_STATIONS[0]
    best_dist = float("inf")
    for name, s_lat, s_lon in UPSTREAM_STATIONS:
        # Slightly prefer stations north/upstream of the site
        north_bonus = -0.35 if s_lat >= lat else 0.35
        d = math.hypot(s_lat - lat, s_lon - lon) + north_bonus
        if d < best_dist:
            best_dist = d
            best = (name, s_lat, s_lon)
    return best


def _snap_glofas_main_channel(region_id: str, lat: float, lon: float) -> tuple[float, float, dict[str, Any]]:
    """Snap region center to the highest-flow GloFAS main-channel cell in a 3x3 (+/-0.06 deg) neighborhood."""
    cell_file = CACHE_DIR / f"{region_id}_cell.json"
    cached = _read_cache(cell_file, None)
    if cached is not None and cached.get("snapped_lat") is not None and cached.get("snapped_lon") is not None:
        return float(cached["snapped_lat"]), float(cached["snapped_lon"]), cached

    offsets = (-0.06, 0.0, 0.06)
    pts = [(round(lat + dlat, 4), round(lon + dlon, 4)) for dlat in offsets for dlon in offsets]
    best_lat, best_lon, best_q = lat, lon, -1.0
    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.get(
                FLOOD_API_URL,
                params={
                    "latitude": ",".join(str(p[0]) for p in pts),
                    "longitude": ",".join(str(p[1]) for p in pts),
                    "daily": "river_discharge_median",
                    "forecast_days": 3,
                },
            )
            resp.raise_for_status()
            payload = resp.json()
        items = payload if isinstance(payload, list) else [payload]
        for (req_lat, req_lon), item in zip(pts, items):
            vals = [float(v) for v in ((item.get("daily") or {}).get("river_discharge_median") or []) if v is not None]
            score = max(vals) if vals else -1.0
            if score > best_q:
                best_q = score
                best_lat = float(item.get("latitude") or req_lat)
                best_lon = float(item.get("longitude") or req_lon)
    except Exception:
        # 5-point fallback if 9-point timed out
        cross = [(lat, lon), (lat, round(lon + 0.06, 4)), (lat, round(lon - 0.06, 4)), (round(lat + 0.06, 4), lon), (round(lat - 0.06, 4), lon)]
        for c_lat, c_lon in cross:
            try:
                with httpx.Client(timeout=8.0) as client:
                    r = client.get(FLOOD_API_URL, params={"latitude": c_lat, "longitude": c_lon, "daily": "river_discharge_median", "forecast_days": 2})
                    r.raise_for_status()
                    d = r.json()
                vals = [float(v) for v in ((d.get("daily") or {}).get("river_discharge_median") or []) if v is not None]
                q = max(vals) if vals else -1.0
                if q > best_q:
                    best_q, best_lat, best_lon = q, c_lat, c_lon
            except Exception:
                continue

    meta = {
        "snapped_lat": round(best_lat, 4),
        "snapped_lon": round(best_lon, 4),
        "center_lat": round(lat, 4),
        "center_lon": round(lon, 4),
        "probe_peak_m3s": round(best_q, 2) if best_q >= 0 else None,
        "snapped_from_center": abs(best_lat - lat) > 0.01 or abs(best_lon - lon) > 0.01,
    }
    if best_q >= 0:
        _write_cache(cell_file, meta)
    return best_lat, best_lon, meta


def _fetch_glofas_forecast(region_id: str, lat: float, lon: float) -> dict[str, Any] | None:
    cache_file = CACHE_DIR / f"{region_id}_v2.json"
    cached = _read_cache(cache_file, FORECAST_TTL_SECONDS)
    if cached is not None:
        return cached
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": ",".join([
            "river_discharge",
            "river_discharge_mean",
            "river_discharge_median",
            "river_discharge_min",
            "river_discharge_max",
            "river_discharge_p25",
            "river_discharge_p75",
        ]),
        "past_days": 60,
        "forecast_days": 14,
    }
    try:
        with httpx.Client(timeout=20.0) as client:
            resp = client.get(FLOOD_API_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
        if isinstance(data, dict) and isinstance((data.get("daily") or {}).get("time"), list):
            _write_cache(cache_file, data)
            return data
    except Exception:
        pass
    return _read_cache(cache_file, None)


def _summarize_climatology_series(
    pairs: list[tuple[str, float]],
    period_override: str | None = None,
) -> dict[str, Any]:
    """Compute compact daily flow quantiles, 101-pt CDF, and empirical annual return periods."""
    vals = [v for _, v in pairs]
    arr = np.asarray(vals, dtype=np.float64)
    cdf_quantiles = [round(float(np.percentile(arr, p)), 2) for p in range(101)]

    by_year: dict[str, list[float]] = {}
    for day_str, v in pairs:
        yr = day_str[:4]
        if yr.isdigit():
            by_year.setdefault(yr, []).append(v)

    annual_max = {int(yr): max(vs) for yr, vs in by_year.items() if len(vs) >= 300}
    if len(annual_max) < 5 and by_year:
        fallback_am = {int(yr): max(vs) for yr, vs in by_year.items() if vs}
        if len(fallback_am) >= 5:
            annual_max = fallback_am

    has_rp = len(annual_max) >= 5 and period_override is None
    if has_rp:
        am_arr = np.asarray(list(annual_max.values()), dtype=np.float64)
        rp2_m3s = round(float(np.percentile(am_arr, 50)), 1)
        rp5_m3s = round(float(np.percentile(am_arr, 80)), 1)
        rp10_m3s = round(float(np.percentile(am_arr, 90)), 1)
        rp20_m3s = round(float(np.percentile(am_arr, 95)), 1)
        peak_year, peak_val = max(annual_max.items(), key=lambda kv: kv[1])
        historical_peak_m3s = round(float(peak_val), 1)
        historical_peak_year = int(peak_year)
        years_count: int | None = len(annual_max)
    else:
        rp2_m3s = rp5_m3s = rp10_m3s = rp20_m3s = historical_peak_m3s = None
        historical_peak_year = years_count = None

    first_yr = pairs[0][0][:4] if pairs and len(pairs[0][0]) >= 4 else "1997"
    last_yr = pairs[-1][0][:4] if pairs and len(pairs[-1][0]) >= 4 else "2024"
    period = period_override or f"{first_yr}–{last_yr}"

    return {
        "period": period,
        "years_count": years_count,
        "sample_days": len(pairs),
        "q50_m3s": round(float(np.percentile(arr, 50)), 1),
        "q80_m3s": round(float(np.percentile(arr, 80)), 1),
        "q90_m3s": round(float(np.percentile(arr, 90)), 1),
        "q95_m3s": round(float(np.percentile(arr, 95)), 1),
        "q99_m3s": round(float(np.percentile(arr, 99)), 1),
        "rp2_m3s": rp2_m3s,
        "rp5_m3s": rp5_m3s,
        "rp10_m3s": rp10_m3s,
        "rp20_m3s": rp20_m3s,
        "historical_peak_m3s": historical_peak_m3s,
        "historical_peak_year": historical_peak_year,
        "cdf_quantiles": cdf_quantiles,
    }


def _fetch_glofas_climatology(region_id: str, lat: float, lon: float) -> dict[str, Any] | None:
    cache_file = CACHE_DIR / f"{region_id}_clim_v3.json"
    cached = _read_cache(cache_file, None)
    if (
        cached is not None
        and isinstance(cached.get("cdf_quantiles"), list)
        and len(cached["cdf_quantiles"]) == 101
    ):
        return cached

    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": "river_discharge",
        "start_date": "1997-01-01",
        "end_date": "2024-12-31",
    }
    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.get(FLOOD_API_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
        daily = data.get("daily") or {} if isinstance(data, dict) else {}
        times = daily.get("time") or []
        raw_vals = daily.get("river_discharge") or []
        pairs: list[tuple[str, float]] = []
        for day_str, raw_v in zip(times, raw_vals):
            if raw_v is None:
                continue
            v = float(raw_v)
            if math.isfinite(v):
                pairs.append((str(day_str), v))
        if len(pairs) >= 365:
            summary = _summarize_climatology_series(pairs)
            _write_cache(cache_file, summary)
            return summary
    except Exception:
        pass

    # Fallback to legacy v2 5-year cache if present on disk
    legacy_file = CACHE_DIR / f"{region_id}_clim_v2.json"
    legacy_cached = _read_cache(legacy_file, None)
    if legacy_cached is not None and isinstance(legacy_cached.get("values"), list):
        legacy_vals = [
            float(v) for v in legacy_cached["values"]
            if v is not None and math.isfinite(float(v))
        ]
        if len(legacy_vals) >= 100:
            legacy_pairs = [(f"2020-01-01", v) for v in legacy_vals]
            return _summarize_climatology_series(legacy_pairs, period_override="2020–2024")
    return None


def _percentile_rank_from_clim(
    q_val: float,
    clim: dict[str, Any] | None,
    fallback_arr: np.ndarray,
) -> float | None:
    if clim is not None and isinstance(clim.get("cdf_quantiles"), list) and len(clim["cdf_quantiles"]) == 101:
        cdf_arr = np.asarray(clim["cdf_quantiles"], dtype=np.float64)
        idx = int(np.searchsorted(cdf_arr, q_val, side="right"))
        return max(0.0, min(100.0, (idx / len(cdf_arr)) * 100.0))
    if fallback_arr.size:
        return float(np.mean(fallback_arr <= q_val) * 100.0)
    return None


def _assess_return_period(peak_q: float | None, thresholds: dict[str, Any]) -> dict[str, Any]:
    rp2 = thresholds.get("rp2_m3s")
    rp5 = thresholds.get("rp5_m3s")
    rp10 = thresholds.get("rp10_m3s")
    rp20 = thresholds.get("rp20_m3s")
    if peak_q is None or rp2 is None or rp2 <= 0:
        return {
            "category": "unknown",
            "label": "Multi-decade baseline unavailable",
            "peak_vs_rp2_pct": None,
        }
    if rp20 is not None and peak_q >= rp20:
        cat, label = "extreme", "> 20-yr extreme flood level"
    elif rp10 is not None and peak_q >= rp10:
        cat, label = "severe", "10–20 yr severe flood level"
    elif rp5 is not None and peak_q >= rp5:
        cat, label = "major", "5–10 yr major flood level"
    elif peak_q >= rp2:
        cat, label = "bankfull", "2–5 yr bankfull flood level"
    else:
        cat, label = "normal", "Below 2-yr flood level"
    return {
        "category": cat,
        "label": label,
        "peak_vs_rp2_pct": round((peak_q / rp2) * 100.0, 1),
    }


def _fetch_rain_window(region_id: str, lat: float, lon: float, suffix: str = "rain") -> dict[str, Any] | None:
    cache_file = CACHE_DIR / f"{region_id}_{suffix}.json"
    cached = _read_cache(cache_file, FORECAST_TTL_SECONDS)
    if cached is not None:
        return cached
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": "precipitation_sum",
        "past_days": 14,
        "forecast_days": 7,
        "timezone": "UTC",
    }
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.get(WEATHER_API_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
        if isinstance(data, dict) and isinstance((data.get("daily") or {}).get("time"), list):
            _write_cache(cache_file, data)
            return data
    except Exception:
        pass
    return _read_cache(cache_file, None)


def _fetch_upstream_rain(region_id: str, lat: float, lon: float, today_iso: str) -> dict[str, Any]:
    name, u_lat, u_lon = _select_upstream_station(lat, lon)
    payload = _fetch_rain_window(region_id, u_lat, u_lon, suffix="upstream_rain")
    if not payload:
        return {"station_name": name, "station_lat": u_lat, "station_lon": u_lon, "upstream_7d_rain_mm": None, "upstream_api_mm": None}
    daily = payload.get("daily") or {}
    times = list(daily.get("time") or [])
    vals = list(daily.get("precipitation_sum") or [])
    past: list[float] = []
    fut: list[float] = []
    for idx, day_str in enumerate(times):
        v = vals[idx] if idx < len(vals) else None
        p = max(0.0, float(v)) if v is not None and math.isfinite(float(v)) else 0.0
        if day_str < today_iso:
            past.append(p)
        else:
            fut.append(p)
    return {
        "station_name": name,
        "station_lat": u_lat,
        "station_lon": u_lon,
        "upstream_7d_rain_mm": round(sum(fut[:7]), 1),
        "upstream_api_mm": round(_compute_api_series(past), 1),
    }


def _risk_tier(score: float) -> str:
    if score >= 80.0:
        return "severe"
    if score >= 60.0:
        return "warning"
    if score >= 35.0:
        return "watch"
    return "normal"


def _compute_api_series(past_rain: list[float], decay: float = 0.85) -> float:
    api = 0.0
    for p in past_rain:
        api = decay * api + max(0.0, p)
    return api


# --------------------------------------------------------------------------
# v4 calibrated tiers (see docs/guides/flood-daily-evaluation.md)
#
# A 1997-2024 daily evaluation showed the v3 composite score put 9,000 of
# 9,354 "warning or above" monsoon days below the 2-year flood (false-alarm
# ratio 0.96): the 0.5/0.3/0.2 weights push ordinary monsoon flows over 60.
# v4 ties tiers to the 2-year/5-year return periods of the forecast discharge,
# expresses risk as a probability, and adds a statistical exceedance outlook
# trained (LOYO-validated) on GloFAS reanalysis + ERA5.
# --------------------------------------------------------------------------
EXCEEDANCE_MODEL_PATH = settings.DATA_DIR / "models" / "flood_exceedance_v1.json"
# v2: trained on 7 rivers (Jamuna x2, Surma, Ganges, Teesta, Padma, Meghna) with far-upstream inputs and
# Platt recalibration; works on held-out rivers (docs/guides/flood-outlook-v2.md). Preferred when present.
EXCEEDANCE_MODEL_V2_PATH = settings.DATA_DIR / "models" / "flood_exceedance_v2.json"
STATE_MODEL_MAX_DISTANCE_DEG = 0.5
_TIER_RANK = {"normal": 0, "watch": 1, "warning": 2, "severe": 3}


# Northeast (Surma/Kushiyara) flash-flood model: v2 state features + forecast rain over the lead
# (local, Meghalaya hills, Barak). Used instead of v2 within STATE_MODEL_MAX_DISTANCE_DEG of its sites
# (docs/guides/flash-flood-rain.md).
EXCEEDANCE_MODEL_NE_PATH = settings.DATA_DIR / "models" / "flood_exceedance_ne_rain_v1.json"


def _load_ne_rain_model() -> dict[str, Any] | None:
    try:
        model = json.loads(EXCEEDANCE_MODEL_NE_PATH.read_text(encoding="utf-8"))
        return model if isinstance(model.get("leads"), dict) and model.get("per_lead_features") else None
    except Exception:
        return None


def _nearest_site(model: dict[str, Any], lat: float, lon: float) -> tuple[float, str, dict[str, Any]] | None:
    best: tuple[float, str, dict[str, Any]] | None = None
    for sid, s in (model.get("sites") or {}).items():
        d = math.hypot(float(s["lat"]) - lat, float(s["lon"]) - lon)
        if best is None or d < best[0]:
            best = (d, sid, s)
    return best


def _forecast_rain_sums(name: str, lat: float, lon: float, after_day: str, leads: list[int]) -> dict[int, float] | None:
    """Forecast rain (mm) summed over the first L days after `after_day`, from Open-Meteo."""
    payload = _fetch_rain_window(name, lat, lon, suffix="ne_rain")
    daily = (payload or {}).get("daily") or {}
    future = [max(0.0, float(v)) if v is not None and math.isfinite(float(v)) else 0.0
              for d, v in zip(daily.get("time") or [], daily.get("precipitation_sum") or []) if str(d) > after_day]
    if len(future) < max(leads):
        return None
    return {lead: sum(future[:lead]) for lead in leads}


def _load_exceedance_model() -> dict[str, Any] | None:
    for path in (EXCEEDANCE_MODEL_V2_PATH, EXCEEDANCE_MODEL_PATH):
        try:
            model = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(model.get("leads"), dict) and model.get("features"):
                return model
        except Exception:
            continue
    return None


def _upstream_state(site_id: str, prefix: str, site: dict[str, Any], today_iso: str) -> tuple[dict[str, float], float, list[str]] | None:
    key = site.get(f"{prefix}_id")
    if not key:
        return None
    s_lat, s_lon, _ = _snap_glofas_main_channel(str(key), float(site[f"{prefix}_lat"]), float(site[f"{prefix}_lon"]))
    q = _series_by_day(_fetch_glofas_forecast(str(key), s_lat, s_lon))
    clim = _fetch_glofas_climatology(str(key), s_lat, s_lon)
    rp2 = (clim or {}).get("rp2_m3s")
    past = sorted(d for d in q if d < today_iso)
    if not rp2 or len(past) < 8:
        return None
    return q, float(rp2), past


def _ensemble_exceedance_probability(row: dict[str, Any], threshold: float | None) -> float | None:
    """P(Q >= threshold) from the GloFAS ensemble summary (min, p25, median, p75, max),
    using a piecewise-linear CDF between those quantiles."""
    if threshold is None or threshold <= 0:
        return None
    pts = [
        (row.get("discharge_min_m3s"), 0.0),
        (row.get("discharge_p25_m3s"), 0.25),
        (row.get("discharge_median_m3s"), 0.5),
        (row.get("discharge_p75_m3s"), 0.75),
        (row.get("discharge_max_m3s"), 1.0),
    ]
    pts = [(float(q), c) for q, c in pts if q is not None]
    if not pts:
        return None
    if len(pts) == 1:
        return 1.0 if pts[0][0] >= threshold else 0.0
    pts.sort()
    if threshold <= pts[0][0]:
        return 1.0 - pts[0][1] if pts[0][1] > 0 else 1.0
    if threshold > pts[-1][0]:
        return 0.0
    for (q0, c0), (q1, c1) in zip(pts, pts[1:]):
        if q0 <= threshold <= q1:
            cdf = c0 if q1 == q0 else c0 + (c1 - c0) * (threshold - q0) / (q1 - q0)
            return max(0.0, min(1.0, 1.0 - cdf))
    return 0.0


def _series_by_day(payload: dict[str, Any] | None) -> dict[str, float]:
    daily = (payload or {}).get("daily") or {}
    vals = daily.get("river_discharge") or daily.get("river_discharge_median") or []
    out: dict[str, float] = {}
    for day, v in zip(daily.get("time") or [], vals):
        if v is not None and math.isfinite(float(v)):
            out[str(day)] = float(v)
    return out


def _score_exceedance_leads(
    leads_cfg: dict[str, Any],
    platt_cfg: dict[str, Any],
    features: list[str],
    base_feats: dict[str, float],
    rain_sums: dict[str, dict[int, float]],
    default_mean: dict[str, float] | None = None,
    default_std: dict[str, float] | None = None,
) -> dict[str, float]:
    """Evaluate standardized logistic weights + Platt calibration across model leads."""
    probs: dict[str, float] = {}
    for lead, coef in leads_cfg.items():
        mean = coef.get("feature_mean") or default_mean or {}
        std = coef.get("feature_std") or default_std or {}
        lead_feats = dict(base_feats)
        for name, sums in rain_sums.items():
            lead_feats[f"rain_next_{name}_log1p"] = math.log1p(sums[int(lead.rstrip("d"))])
        z = float(coef["intercept"])
        for f in features:
            z += float(coef["weights"][f]) * (lead_feats[f] - float(mean[f])) / (float(std[f]) or 1.0)
        if lead in platt_cfg:  # out-of-fold Platt recalibration
            p_raw = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))
            p_raw = min(max(p_raw, 1e-6), 1 - 1e-6)
            z = float(platt_cfg[lead]["a"]) * math.log(p_raw / (1 - p_raw)) + float(platt_cfg[lead]["b"])
        probs[lead] = round(1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z)))), 3)
    return probs


def _state_outlook(
    lat: float,
    lon: float,
    today_iso: str,
    local_q: dict[str, float],
    rp2_local: float | None,
    api_local_mm: float,
) -> dict[str, Any]:
    """Statistical P(discharge >= 2-yr flood within 1/3/7 days) from today's observed state.

    Only applied near a site the model was trained on (Jamuna, Surma); elsewhere it
    returns status not_applicable instead of extrapolating."""
    model = None
    best: tuple[float, str, dict[str, Any]] | None = None
    ne_model = _load_ne_rain_model()
    if ne_model is not None:
        ne_best = _nearest_site(ne_model, lat, lon)
        if ne_best is not None and ne_best[0] <= STATE_MODEL_MAX_DISTANCE_DEG:
            model, best = ne_model, ne_best
    if model is None:
        model = _load_exceedance_model()
        if model is None:
            return {"status": "model_not_installed"}
        best = _nearest_site(model, lat, lon)
    if rp2_local is None or rp2_local <= 0:
        return {"status": "no_return_period_baseline"}
    sites = model.get("sites") or {}
    if best is None or best[0] > STATE_MODEL_MAX_DISTANCE_DEG:
        return {"status": "not_applicable",
                "notice": ("Statistical outlook is trained only near its river sites ("
                           + ", ".join(str(v.get("label", k)) for k, v in sites.items()) + "); not extrapolated here.")}
    _, site_id, site = best

    past_days = sorted(d for d in local_q if d < today_iso)
    if len(past_days) < 8:
        return {"status": "insufficient_recent_discharge"}
    t, t3, t7 = past_days[-1], past_days[-4], past_days[-8]

    up_id = str(site.get("upstream_id") or f"{site_id}_upstream")
    up_lat, up_lon, _ = _snap_glofas_main_channel(up_id, float(site["upstream_lat"]), float(site["upstream_lon"]))
    up_q = _series_by_day(_fetch_glofas_forecast(up_id, up_lat, up_lon))
    up_clim = _fetch_glofas_climatology(up_id, up_lat, up_lon)
    up_rp2 = (up_clim or {}).get("rp2_m3s")
    up_past = sorted(d for d in up_q if d < today_iso)
    if not up_rp2 or len(up_past) < 4:
        return {"status": "upstream_discharge_unavailable"}

    up_name, u_lat, u_lon = _select_upstream_station(lat, lon)
    up_rain_payload = _fetch_rain_window(site_id, u_lat, u_lon, suffix="upstream_rain")
    up_daily = (up_rain_payload or {}).get("daily") or {}
    up_past_rain = [
        max(0.0, float(v)) if v is not None and math.isfinite(float(v)) else 0.0
        for d, v in zip(up_daily.get("time") or [], up_daily.get("precipitation_sum") or [])
        if str(d) < today_iso
    ]

    feats = {
        "log_q_over_rp2": math.log(max(local_q[t], 1e-3) / rp2_local),
        "dlog_q_3d": math.log(max(local_q[t], 1e-3) / max(local_q[t3], 1e-3)),
        "dlog_q_7d": math.log(max(local_q[t], 1e-3) / max(local_q[t7], 1e-3)),
        "log_up_q_over_rp2": math.log(max(up_q[up_past[-1]], 1e-3) / float(up_rp2)),
        "dlog_up_q_3d": math.log(max(up_q[up_past[-1]], 1e-3) / max(up_q[up_past[-4]], 1e-3)),
        "api_local_100mm": api_local_mm / 100.0,
        "rain7_up_100mm": sum(up_past_rain[-7:]) / 100.0,
        "monsoon": 1.0 if int(today_iso[5:7]) in {6, 7, 8, 9, 10} else 0.0,
        "premonsoon": 1.0 if (int(t[5:7]) == 3 and int(t[8:10]) >= 15) or int(t[5:7]) in (4, 5) else 0.0,
    }
    if any(f.startswith(("log_up2", "dlog_up2")) for f in model["features"]):
        far = _upstream_state(site_id, "upstream2", site, today_iso)
        if far is None:
            return {"status": "far_upstream_discharge_unavailable"}
        q2, rp2_2, p2 = far
        feats.update({
            "log_up2_q_over_rp2": math.log(max(q2[p2[-1]], 1e-3) / rp2_2),
            "dlog_up2_q_3d": math.log(max(q2[p2[-1]], 1e-3) / max(q2[p2[-4]], 1e-3)),
            "dlog_up2_q_7d": math.log(max(q2[p2[-1]], 1e-3) / max(q2[p2[-8]], 1e-3)),
        })
    rain_sums: dict[str, dict[int, float]] = {}
    if model.get("per_lead_features"):
        lead_days = [int(k.rstrip("d")) for k in model["leads"]]
        for name, pt in (model.get("rain_points") or {}).items():
            p_lat, p_lon = (float(site["lat"]), float(site["lon"])) if pt == "site" else (float(pt["lat"]), float(pt["lon"]))
            sums = _forecast_rain_sums(f"{site_id}_{name}" if pt == "site" else f"ne_{name}", p_lat, p_lon, t, lead_days)
            if sums is None:
                return {"status": "rain_forecast_unavailable"}
            rain_sums[name] = sums
    platt = model.get("platt") or {}
    probs = _score_exceedance_leads(
        model["leads"], platt, model["features"], feats, rain_sums,
        model.get("feature_mean"), model.get("feature_std"),
    )
    thresholds = model.get("decision_threshold") or {}

    pm_head = model.get("premonsoon_head")
    pm_probs: dict[str, float] | None = None
    pm_thr: dict[str, float] | None = None
    pm_alert: dict[str, bool] | None = None
    if isinstance(pm_head, dict) and feats.get("premonsoon") == 1.0 and isinstance(pm_head.get("leads"), dict):
        pm_probs = _score_exceedance_leads(
            pm_head["leads"], pm_head.get("platt") or {}, model["features"], feats, rain_sums,
        )
        pm_thr = pm_head.get("decision_threshold") or {}
        pm_alert = {lead: pm_probs[lead] >= float(pm_thr.get(lead, 0.5)) for lead in pm_probs}

    return {
        "status": "available",
        "model": model.get("model"),
        "trained_site": site_id,
        "issue_date": t,
        "exceedance_probability": probs,
        "decision_threshold": thresholds,
        "alert": {lead: probs[lead] >= float(thresholds.get(lead, 0.5)) for lead in probs},
        "premonsoon_exceedance_probability": pm_probs,
        "premonsoon_decision_threshold": pm_thr,
        "premonsoon_alert": pm_alert,
        "loyo_skill": model.get("loyo_skill"),
        "upstream_discharge_m3s": round(up_q[up_past[-1]], 1),
        "upstream_vs_rp2_pct": round(up_q[up_past[-1]] / float(up_rp2) * 100.0, 1),
        "past_upstream_rain_mm": {
            "3d": round(sum(up_past_rain[-3:]), 1),
            "7d": round(sum(up_past_rain[-7:]), 1),
        },
        "forecast_rain_mm": {name: {f"{k}d": round(v, 1) for k, v in sums.items()} for name, sums in rain_sums.items()} or None,
        "notice": ("Calibrated on 1997–2024 GloFAS reanalysis + ERA5 (leave-one-year-out). "
                   + ("Northeast flash-flood model: also uses forecast rain over the hills. " if rain_sums else "")
                   + "Probability that GloFAS discharge reaches the local 2-year flood; not gauge-verified."),
    }


HAOR_HIGH_PROB = 0.40   # the pre-monsoon head's tested decision threshold (3-day lead)
HAOR_WATCH_PROB = 0.20


def _build_haor_advisory(state_outlook: dict[str, Any], today_iso: str) -> dict[str, Any] | None:
    """Build a 72-hour Boro-harvest Haor flash-flood advisory for NE flood-model regions."""
    if state_outlook.get("status") != "available":
        return None
    model_name = str(state_outlook.get("model") or "")
    if not model_name.startswith("flood_exceedance_ne"):
        return None

    m, d = int(today_iso[5:7]), int(today_iso[8:10])
    active_season = (m == 3 and d >= 15) or m in (4, 5)
    fc_rain = state_outlook.get("forecast_rain_mm") or {}
    cher = fc_rain.get("cherrapunji") or {}
    barak = fc_rain.get("barak_hills") or {}
    past_up = state_outlook.get("past_upstream_rain_mm") or {}

    cher_3d = float(cher["3d"]) if cher.get("3d") is not None else None
    cher_7d = float(cher["7d"]) if cher.get("7d") is not None else None
    past_3d = float(past_up["3d"]) if past_up.get("3d") is not None else None
    past_7d = float(past_up["7d"]) if past_up.get("7d") is not None else None

    pm_probs = state_outlook.get("premonsoon_exceedance_probability") or {}
    p1 = float(pm_probs["1d"]) if active_season and pm_probs.get("1d") is not None else None
    p3 = float(pm_probs["3d"]) if active_season and pm_probs.get("3d") is not None else None
    p7 = float(pm_probs["7d"]) if active_season and pm_probs.get("7d") is not None else None

    # Tiers come from the calibrated pre-monsoon model only. Hill rain is shown as context, never as a trigger:
    # on 1997-2024 Mar 15-May 31 at Sunamganj, a "3-day Cherrapunji rain >= 150 mm" rule (with realistic forecast
    # error) was right only 37% of the times it fired and caught 55 of 330 flood days, while the model at its
    # tested 0.40 cut-off was right ~64% of the time on 2025-2026 (18 of 39 flood days caught, never trained on).
    # See docs/guides/flash-flood-rain.md.
    rain_ctx = (
        f"{cher_3d:.0f} mm of rain forecast over the Meghalaya hills in the next 3 days"
        + (f" ({past_3d:.0f} mm in the past 3 days)" if past_3d is not None else "")
        if cher_3d is not None
        else None
    )
    if not active_season:
        tier = "off_season"
        headline = "Haor Boro flash-flood watch is seasonal (Mar 15 – May 31)"
        guidance = (
            "Outside the Mar 15 – May 31 Boro rice harvest window. "
            "72-hour flash-flood alerts driven by upstream Meghalaya hill rainfall reactivate in March."
        )
    elif p3 is None:
        tier = "unavailable"
        headline = "72-hr Haor flash-flood chance unavailable today"
        guidance = (
            "The flash-flood model could not run today"
            + (f" ({rain_ctx})" if rain_ctx else "")
            + ". Follow FFWC and BWDB bulletins for the Surma and Kushiyara."
        )
    else:
        pct_str = f"{round(100 * p3)}% chance the river passes its usual pre-monsoon flood level within 72 hours"
        ctx = f"; {rain_ctx}" if rain_ctx else ""
        if p3 >= HAOR_HIGH_PROB:
            tier = "high"
            headline = "72-hr Haor flash-flood warning (Boro harvest window)"
            guidance = (
                f"The Surma–Kushiyara is likely to rise above its usual pre-monsoon flood level within 72 hours "
                f"({pct_str}{ctx}); haor embankments may be overtopped. "
                "Harvest ripe Boro paddy now where you can, and follow FFWC / BWDB bulletins. "
                "In past tests about 6 in 10 such warnings were followed by high water."
            )
        elif p3 >= HAOR_WATCH_PROB:
            tier = "watch"
            headline = "72-hr Haor flash-flood watch (Boro harvest window)"
            guidance = (
                f"The rivers feeding the haors may rise towards their usual pre-monsoon flood level ({pct_str}{ctx}). "
                "Plan to harvest ripe fields over the next 2–3 days and check daily updates."
            )
        else:
            tier = "low"
            headline = "Low 72-hr Haor flash-flood risk (Boro harvest window)"
            guidance = (
                f"The rivers are unlikely to reach their usual pre-monsoon flood level in the next 72 hours ({pct_str}{ctx}). "
                "Continue normal Boro harvest while checking daily forecasts."
            )

    return {
        "active_season": active_season,
        "season_window": "Mar 15 – May 31 (Boro harvest window)",
        "lead_hours": 72,
        "tier": tier,
        "prob_24h": p1,
        "prob_72h": p3,
        "prob_168h": p7,
        "meghalaya_rain_3d_mm": cher_3d,
        "meghalaya_rain_7d_mm": cher_7d,
        "barak_rain_3d_mm": float(barak["3d"]) if barak.get("3d") is not None else None,
        "barak_rain_7d_mm": float(barak["7d"]) if barak.get("7d") is not None else None,
        "past_upstream_rain_3d_mm": past_3d,
        "past_upstream_rain_7d_mm": past_7d,
        "headline": headline,
        "farmer_guidance": guidance,
        "tier_rule": f"model 72-h chance: >= {HAOR_HIGH_PROB:.0%} high, >= {HAOR_WATCH_PROB:.0%} watch; hill rain is context only",
    }


def _lead_confidence(lead_days: int) -> str:
    """GloFAS reforecast check at the Jamuna pilots (docs/guides/glofas-forecast-skill-preliminary.md):
    AUC 0.8-0.9 to day 11, near chance (0.51-0.68) on days 12-14."""
    return "higher" if lead_days <= 7 else ("moderate" if lead_days <= 11 else "low")


def _calibrated_tier(q_med: float | None, p_rp2: float | None, rp2: float | None, rp5: float | None,
                     p_state: float | None, state_threshold: float | None) -> str:
    if q_med is not None and rp5 and q_med >= rp5:
        return "severe"
    if (q_med is not None and rp2 and q_med >= rp2) or (p_rp2 is not None and p_rp2 >= 0.5):
        return "warning"
    if (p_rp2 is not None and p_rp2 >= 0.2) or (
        p_state is not None and state_threshold is not None and p_state >= state_threshold
    ):
        return "watch"
    return "normal"


def forecast_region(region: dict[str, Any]) -> dict[str, Any]:
    """Compute a 14-day multi-driver flood risk forecast for any Bangladesh region."""
    region_id = str(region["id"])
    lat, lon = float(region["center"][0]), float(region["center"][1])

    snap_lat, snap_lon, snap_meta = _snap_glofas_main_channel(region_id, lat, lon)
    glofas_payload = _fetch_glofas_forecast(region_id, snap_lat, snap_lon)
    rain_payload = _fetch_rain_window(region_id, lat, lon)

    if not glofas_payload and not rain_payload:
        return {
            "status": "unavailable",
            "region_id": region_id,
            "notice": "Live GloFAS and rainfall feeds are temporarily unreachable.",
        }

    # Parse GloFAS daily past (60d) + forecast (14d)
    g_daily = (glofas_payload or {}).get("daily") or {}
    g_times: list[str] = list(g_daily.get("time") or [])
    g_median_raw = g_daily.get("river_discharge_median") or g_daily.get("river_discharge") or []
    g_p25_raw = g_daily.get("river_discharge_p25") or []
    g_p75_raw = g_daily.get("river_discharge_p75") or []
    g_min_raw = g_daily.get("river_discharge_min") or []
    g_max_raw = g_daily.get("river_discharge_max") or []

    today_iso = datetime.now(timezone.utc).date().isoformat()
    all_q: list[float] = []
    past_q: list[float] = []
    forecast_rows: list[dict[str, Any]] = []
    for idx, day_str in enumerate(g_times):
        med = g_median_raw[idx] if idx < len(g_median_raw) else None
        q_med = float(med) if med is not None and math.isfinite(float(med)) else None
        if q_med is not None:
            all_q.append(q_med)
            if day_str < today_iso:
                past_q.append(q_med)
        if day_str >= today_iso and len(forecast_rows) < 14:
            def _opt(arr: list[Any]) -> float | None:
                v = arr[idx] if idx < len(arr) else None
                return round(float(v), 2) if v is not None and math.isfinite(float(v)) else None

            forecast_rows.append({
                "date": day_str,
                "discharge_median_m3s": round(q_med, 2) if q_med is not None else None,
                "discharge_p25_m3s": _opt(g_p25_raw),
                "discharge_p75_m3s": _opt(g_p75_raw),
                "discharge_min_m3s": _opt(g_min_raw),
                "discharge_max_m3s": _opt(g_max_raw),
            })

    # Post-peak drawdown rate (dQ/dt over 5 days) across recent + forecast discharge
    max_5d_drawdown_pct = 0.0
    for i in range(max(0, len(all_q) - 5)):
        q0, q5 = all_q[i], all_q[i + 5]
        if q0 > 250.0 and q5 < q0:
            drop_pct = ((q0 - q5) / q0) * 100.0
            if drop_pct > max_5d_drawdown_pct:
                max_5d_drawdown_pct = drop_pct

    # Historical discharge baseline (28-year 1997-2024 reanalysis preferred, else 60d observed fallback)
    clim_stats = _fetch_glofas_climatology(region_id, snap_lat, snap_lon)
    if clim_stats is not None:
        years_count = clim_stats.get("years_count")
        period = clim_stats.get("period", "1997–2024")
        baseline_src = (
            f"{period} GloFAS v4 reanalysis ({years_count} yrs)"
            if years_count
            else f"{period} GloFAS historical baseline"
        )
        fallback_arr = np.array([], dtype=np.float64)
        thresholds: dict[str, Any] = {
            "q50_m3s": clim_stats.get("q50_m3s"),
            "q80_m3s": clim_stats.get("q80_m3s"),
            "q90_m3s": clim_stats.get("q90_m3s"),
            "q95_m3s": clim_stats.get("q95_m3s"),
            "q99_m3s": clim_stats.get("q99_m3s"),
            "rp2_m3s": clim_stats.get("rp2_m3s"),
            "rp5_m3s": clim_stats.get("rp5_m3s"),
            "rp10_m3s": clim_stats.get("rp10_m3s"),
            "rp20_m3s": clim_stats.get("rp20_m3s"),
            "historical_peak_m3s": clim_stats.get("historical_peak_m3s"),
            "historical_peak_year": clim_stats.get("historical_peak_year"),
            "years_count": years_count,
            "source": baseline_src,
        }
    else:
        fallback_vals = past_q if len(past_q) >= 14 else all_q
        fallback_arr = np.asarray(fallback_vals, dtype=np.float64) if fallback_vals else np.array([], dtype=np.float64)
        baseline_src = "Recent 60-day GloFAS baseline"
        thresholds = {
            "q50_m3s": round(float(np.percentile(fallback_arr, 50)), 1) if fallback_arr.size else None,
            "q80_m3s": round(float(np.percentile(fallback_arr, 80)), 1) if fallback_arr.size else None,
            "q90_m3s": round(float(np.percentile(fallback_arr, 90)), 1) if fallback_arr.size else None,
            "q95_m3s": round(float(np.percentile(fallback_arr, 95)), 1) if fallback_arr.size else None,
            "q99_m3s": round(float(np.percentile(fallback_arr, 99)), 1) if fallback_arr.size else None,
            "rp2_m3s": None,
            "rp5_m3s": None,
            "rp10_m3s": None,
            "rp20_m3s": None,
            "historical_peak_m3s": None,
            "historical_peak_year": None,
            "years_count": None,
            "source": baseline_src,
        }

    # Antecedent Precipitation Index (API) + 7-day forecast rain + optional CHIRPS
    r_daily = (rain_payload or {}).get("daily") or {}
    r_times: list[str] = list(r_daily.get("time") or [])
    r_vals_raw = list(r_daily.get("precipitation_sum") or [])
    past_rain: list[float] = []
    forecast_rain_by_day: dict[str, float] = {}
    for idx, day_str in enumerate(r_times):
        v = r_vals_raw[idx] if idx < len(r_vals_raw) else None
        p = max(0.0, float(v)) if v is not None and math.isfinite(float(v)) else 0.0
        if day_str < today_iso:
            past_rain.append(p)
        else:
            forecast_rain_by_day[day_str] = round(p, 1)

    chirps_mean_30d: float | None = None
    try:
        csum = chirps_rainfall.summarize_region(region_id, region)
        if csum.get("status") == "available" and csum.get("center_mean_mm_day") is not None:
            chirps_mean_30d = round(float(csum["center_mean_mm_day"]), 2)
    except Exception:
        pass

    api_current = _compute_api_series(past_rain)
    rain_7d_forecast = sum(list(forecast_rain_by_day.values())[:7])
    upstream_info = _fetch_upstream_rain(region_id, lat, lon, today_iso)
    upstream_rain_7d = upstream_info.get("upstream_7d_rain_mm")
    upstream_api = upstream_info.get("upstream_api_mm")

    # Static spatial flood susceptibility: JRC occurrence + Copernicus DEM relief
    jrc_occ_mean = 0.0
    try:
        sw = surface_water.summarize_region(region)
        occ = sw.get("occurrence") or {}
        if occ.get("mean") is not None:
            jrc_occ_mean = float(occ["mean"])
    except Exception:
        pass

    dem_relief_m: float | None = None
    try:
        terr = terrain.summarize_region(region)
        elev = terr.get("elevation") or {}
        if elev.get("p90_minus_p10_relief_m") is not None:
            dem_relief_m = float(elev["p90_minus_p10_relief_m"])
    except Exception:
        pass

    jrc_score = min(100.0, (jrc_occ_mean / 45.0) * 100.0)
    relief_score = min(100.0, max(0.0, (12.0 - (dem_relief_m if dem_relief_m is not None else 6.0)) / 10.0) * 100.0)
    terrain_jrc_score = 0.65 * jrc_score + 0.35 * relief_score

    # Local OSM exposure for flood zone context
    exp_summary: dict[str, Any] | None = None
    try:
        w, s, e, n = [float(x) for x in region["bbox"]]
        exp_summary = exposure.query_exposure_bbox(w, s, e, n)
    except Exception:
        exp_summary = None

    # Statistical exceedance outlook from today's observed river/rain state
    rp2_val = thresholds.get("rp2_m3s")
    rp5_val = thresholds.get("rp5_m3s")
    try:
        state_outlook = _state_outlook(lat, lon, today_iso, _series_by_day(glofas_payload), rp2_val, api_current)
    except Exception as exc:  # never let the optional outlook break the forecast
        state_outlook = {"status": "error", "notice": type(exc).__name__}
    state_probs = state_outlook.get("exceedance_probability") or {}
    state_thr = state_outlook.get("decision_threshold") or {}
    pm_alert = state_outlook.get("premonsoon_alert") or {}

    def _state_for_lead(lead_days: int) -> tuple[float | None, float | None, bool]:
        for key, n in (("1d", 1), ("3d", 3), ("7d", 7)):
            if lead_days <= n and key in state_probs:
                return float(state_probs[key]), float(state_thr.get(key, 0.5)), bool(pm_alert.get(key))
        return None, None, False

    calibrated = rp2_val is not None
    danger_equiv = _danger_level_equivalent(lat, lon, rp2_val) if calibrated else None
    dl_q = danger_equiv["threshold_m3s"] if danger_equiv else None
    trigger = dl_q or rp2_val
    target_label = "estimated danger level" if dl_q else "2-year flood level"
    # Build 14-day daily risk series
    daily_series: list[dict[str, Any]] = []
    running_api = api_current
    for lead_idx, row in enumerate(forecast_rows, start=1):
        day_str = row["date"]
        q_med = row["discharge_median_m3s"]
        rain_mm = forecast_rain_by_day.get(day_str, 0.0)
        running_api = 0.85 * running_api + rain_mm

        pct_rank = _percentile_rank_from_clim(q_med, clim_stats, fallback_arr) if q_med is not None else None
        if pct_rank is not None and q_med is not None:
            q95 = thresholds["q95_m3s"] or max(q_med, 1.0)
            # Blend percentile rank with surge ratio above q95
            surge = max(0.0, (q_med - q95) / max(q95, 1.0)) * 40.0
            discharge_score = min(100.0, pct_rank * 0.90 + surge)
        else:
            discharge_score = 0.0

        local_rain_api_score = min(100.0, (running_api / 95.0) * 55.0 + (rain_7d_forecast / 120.0) * 45.0)
        if upstream_api is not None and upstream_rain_7d is not None:
            upstream_score = min(100.0, (float(upstream_api) / 95.0) * 55.0 + (float(upstream_rain_7d) / 140.0) * 45.0)
            rain_api_score = 0.60 * local_rain_api_score + 0.40 * upstream_score
        else:
            rain_api_score = local_rain_api_score
        composite = 0.50 * discharge_score + 0.30 * rain_api_score + 0.20 * terrain_jrc_score
        legacy_score = round(max(0.0, min(100.0, composite)), 1)

        p_rp2 = _ensemble_exceedance_probability(row, rp2_val)
        p_dl = _ensemble_exceedance_probability(row, dl_q)
        p_trigger = p_dl if dl_q else p_rp2
        p_state, state_cut, pm_watch = _state_for_lead(lead_idx)
        if calibrated:
            # Statistical head targets RP2 only. Keep it separate on calibrated station reaches.
            probs = [p for p in (p_trigger, None if dl_q else p_state) if p is not None]
            score = round(100.0 * max(probs), 1) if probs else 0.0
            tier = _calibrated_tier(q_med, p_trigger, trigger, rp5_val, None if dl_q else p_state, state_cut)
            if pm_watch and tier == "normal":
                tier = "watch"  # pre-monsoon Mar-May Haor flash-flood alert
        else:
            score, tier = legacy_score, _risk_tier(legacy_score)

        daily_series.append({
            **row,
            "rain_forecast_mm": rain_mm,
            "soil_saturation_api_mm": round(running_api, 1),
            "discharge_percentile": round(pct_rank, 1) if pct_rank is not None else None,
            "rp2_exceedance_probability": round(p_rp2, 3) if p_rp2 is not None else None,
            "statistical_exceedance_probability": p_state,
            "danger_level_exceedance_probability": (
                round(p_dl, 3) if p_dl is not None else None
            ) if dl_q is not None else None,
            "likely_above_danger_level": (q_med >= dl_q) if (dl_q is not None and q_med is not None) else None,
            "legacy_composite_score": legacy_score,
            "risk_score": score,
            "risk_tier": tier,
            "forecast_confidence": _lead_confidence(lead_idx),
        })

    if not daily_series:
        return {
            "status": "unavailable",
            "region_id": region_id,
            "notice": "No forecast horizon points returned by GloFAS.",
        }

    peak_day = max(daily_series, key=lambda r: (_TIER_RANK[r["risk_tier"]], r["risk_score"]))
    first_q = daily_series[0]["discharge_median_m3s"]
    last_q = daily_series[-1]["discharge_median_m3s"]
    if first_q is not None and last_q is not None and first_q > 1.0:
        change_pct = ((last_q - first_q) / first_q) * 100.0
        trend = "rising" if change_pct >= 8.0 else ("receding" if change_pct <= -8.0 else "steady")
    else:
        trend = "steady"

    peak_q_rows = [r for r in daily_series if r["discharge_median_m3s"] is not None]
    peak_q_row = max(peak_q_rows, key=lambda r: float(r["discharge_median_m3s"])) if peak_q_rows else daily_series[0]

    tier_text = {
        "normal": f"River unlikely to reach its {target_label}",
        "watch": f"River may rise to its {target_label} (watch)",
        "warning": f"River likely to reach its {target_label}",
        "severe": "River likely to rise above its 5-year flood level",
    }[peak_day["risk_tier"]] if calibrated else {
        "normal": "Low experimental river-level score",
        "watch": "Moderate experimental river-level score",
        "warning": "High experimental river-level score",
        "severe": "Very high experimental river-level score",
    }[peak_day["risk_tier"]]

    rp_assessment = _assess_return_period(peak_q_row["discharge_median_m3s"], thresholds)
    danger_outlook: dict[str, Any] | None = None
    if danger_equiv:
        above = [r["date"] for r in daily_series if r.get("likely_above_danger_level")]
        probs = [r["danger_level_exceedance_probability"] for r in daily_series
                 if r.get("danger_level_exceedance_probability") is not None]
        danger_outlook = {
            **danger_equiv,
            "days_likely_above": len(above),
            "first_day_likely_above": above[0] if above else None,
            "peak_exceedance_probability": max(probs) if probs else None,
            "evaluation": "Held-out years 2010-2021: hit rate 58% -> 75%, days-above error 13.4 -> 7.8 d vs the RP2 rule",
            "evaluation_reference": "docs/guides/ffwc-danger-level-check.md",
        }
    nearest_bwdb = _nearest_bwdb_station(lat, lon)

    buildings_n = (exp_summary or {}).get("buildings", 0)
    residents_n = (exp_summary or {}).get("estimated_residents", 0)
    schools_n = (exp_summary or {}).get("schools", 0)
    upstream_note = (
        f" Upstream {upstream_info['station_name']}: {upstream_rain_7d:.1f} mm 7d rain."
        if upstream_rain_7d is not None
        else ""
    )
    rp_note = (
        f" Return-period check: {rp_assessment['label']} ({rp_assessment['peak_vs_rp2_pct']:.0f}% of 2-yr flood)."
        if rp_assessment.get("peak_vs_rp2_pct") is not None
        else ""
    )
    low_conf_note = (
        f" The peak falls on day {daily_series.index(peak_day) + 1}, where GloFAS forecasts are low-confidence; recheck nearer the date."
        if peak_day.get("forecast_confidence") == "low" and peak_day["risk_tier"] != "normal" else ""
    )
    danger_note = ""
    if danger_outlook:
        danger_note = (
            f" Likely above {danger_outlook['station_name']} danger level on {danger_outlook['days_likely_above']} of 14 days"
            f" (from {danger_outlook['first_day_likely_above']})."
            if danger_outlook["days_likely_above"] else
            f" Not expected to reach {danger_outlook['station_name']} danger level."
        )
    score_phrase = (
        f"peak {peak_day['risk_score']:.0f}% chance the river reaches its {target_label}, on {peak_day['date']}"
        if calibrated else f"peak score {peak_day['risk_score']:.0f}/100 on {peak_day['date']}"
    )
    plain_summary = (
        f"{tier_text} over the next 14 days ({score_phrase}). "
        f"Forecast river flow peaks around {peak_q_row['discharge_median_m3s'] or '—'} m³/s ({trend}), "
        f"with {rain_7d_forecast:.1f} mm rain forecast over 7 days and {api_current:.1f} mm current soil moisture (API).{upstream_note}{rp_note}{danger_note}{low_conf_note} "
        f"Near the river: {buildings_n:,} buildings, {schools_n} schools, ~{residents_n:,} residents. "
        "This forecasts the river level, not which land will go under water: when the river is high, fields and "
        "homes can flood days later or not at all, depending on embankments. Follow FFWC and BWDB warnings."
    )

    return {
        "status": "available",
        "region_id": region_id,
        "region_label": region.get("label", region_id),
        "warning_threshold_m3s": trigger,
        "warning_trigger": "danger_level_equivalent" if dl_q else ("rp2" if calibrated else "uncalibrated"),
        "model_mode": "glofas_danger_equivalent_v5" if dl_q else "glofas_rp2_exceedance_v4" if calibrated else "glofas_composite_v3_uncalibrated_fallback",
        "risk_score_meaning": (
            "GloFAS ensemble chance (%) of reaching the estimated danger-level discharge" if dl_q else
            "Chance (0-100%) that discharge reaches the local 2-year flood (GloFAS ensemble, "
            "plus the statistical outlook for days 1-7 where trained)"
            if calibrated else "Uncalibrated composite index (no multi-decade baseline for this cell)"
        ),
        "statistical_outlook": state_outlook,
        "haor_advisory": _build_haor_advisory(state_outlook, today_iso),
        "evaluation_reference": "docs/guides/flood-daily-evaluation.md",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "peak_risk_score": peak_day["risk_score"],
        "peak_risk_tier": peak_day["risk_tier"],
        "peak_risk_date": peak_day["date"],
        "peak_discharge_m3s": peak_q_row["discharge_median_m3s"],
        "peak_discharge_date": peak_q_row["date"],
        "discharge_trend": trend,
        "max_5d_drawdown_pct": round(max_5d_drawdown_pct, 1),
        "rain_7d_forecast_mm": round(rain_7d_forecast, 1),
        "soil_saturation_api_mm": round(api_current, 1),
        "upstream_station_name": upstream_info.get("station_name"),
        "upstream_7d_rain_mm": upstream_rain_7d,
        "upstream_api_mm": upstream_api,
        "chirps_30d_mean_mm_day": chirps_mean_30d,
        "jrc_water_occurrence_pct": round(jrc_occ_mean, 1),
        "terrain_relief_m": round(dem_relief_m, 1) if dem_relief_m is not None else None,
        "historical_thresholds": thresholds,
        "return_period_assessment": rp_assessment,
        "nearest_bwdb_station": nearest_bwdb,
        "danger_level_outlook": danger_outlook,
        "emergency_hotlines": EMERGENCY_HOTLINES,
        "daily_series": daily_series,
        "exposure": exp_summary,
        "plain_summary": plain_summary,
        "snapped_channel_coordinate": snap_meta,
        "glofas_grid_coordinate": {
            "latitude": glofas_payload.get("latitude") if glofas_payload else snap_lat,
            "longitude": glofas_payload.get("longitude") if glofas_payload else snap_lon,
        },
        "caveat": (
            "14-day screening forecast. Tiers follow Copernicus GloFAS v4 ensemble discharge against a 28-year "
            "(1997–2024) return-period baseline (watch: ≥20% chance of reaching the selected threshold; warning: median at/above "
            "it or ≥50% chance; severe: median at/above the 5-year flood). Rain, soil moisture, JRC occurrence and "
            "terrain are shown as context; a 1997–2024 evaluation found they did not improve discrimination. "
            "On the Jamuna and Padma near Bahadurabad, Sariakandi, Kazipur and Goalundo, a forecast median at the "
            "FFWC danger-level-equivalent discharge (0.76–0.80 × the 2-year flood) triggers a warning instead of waiting for the 2-year flood. "
            "Nearest BWDB danger levels are static benchmarks, not live gauge telemetry — check FFWC for official warnings."
        ),
    }
