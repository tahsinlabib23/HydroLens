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


def _fetch_glofas_climatology(region_id: str, lat: float, lon: float) -> list[float]:
    cache_file = CACHE_DIR / f"{region_id}_clim_v2.json"
    cached = _read_cache(cache_file, None)
    if cached is not None and isinstance(cached.get("values"), list) and len(cached["values"]) >= 100:
        return [float(v) for v in cached["values"] if v is not None]
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": "river_discharge",
        "start_date": "2020-01-01",
        "end_date": "2024-12-31",
    }
    try:
        with httpx.Client(timeout=25.0) as client:
            resp = client.get(FLOOD_API_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
        raw_vals = ((data.get("daily") or {}).get("river_discharge") or []) if isinstance(data, dict) else []
        vals = [round(float(v), 2) for v in raw_vals if v is not None and math.isfinite(float(v))]
        if len(vals) >= 100:
            _write_cache(cache_file, {"values": vals, "period": "2020-01-01/2024-12-31"})
            return vals
    except Exception:
        pass
    return []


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

    # Historical discharge baseline (5-year climatology preferred, else 60d observed fallback)
    clim_vals = _fetch_glofas_climatology(region_id, snap_lat, snap_lon)
    baseline_src = "2020–2024 GloFAS historical baseline"
    if len(clim_vals) < 100:
        clim_vals = past_q if len(past_q) >= 14 else all_q
        baseline_src = "Recent 60-day GloFAS baseline"
    clim_arr = np.asarray(clim_vals, dtype=np.float64) if clim_vals else np.array([], dtype=np.float64)

    thresholds: dict[str, float | None] = {
        "q50_m3s": round(float(np.percentile(clim_arr, 50)), 1) if clim_arr.size else None,
        "q80_m3s": round(float(np.percentile(clim_arr, 80)), 1) if clim_arr.size else None,
        "q90_m3s": round(float(np.percentile(clim_arr, 90)), 1) if clim_arr.size else None,
        "q95_m3s": round(float(np.percentile(clim_arr, 95)), 1) if clim_arr.size else None,
        "q99_m3s": round(float(np.percentile(clim_arr, 99)), 1) if clim_arr.size else None,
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

    # Build 14-day daily risk series
    daily_series: list[dict[str, Any]] = []
    running_api = api_current
    for row in forecast_rows:
        day_str = row["date"]
        q_med = row["discharge_median_m3s"]
        rain_mm = forecast_rain_by_day.get(day_str, 0.0)
        running_api = 0.85 * running_api + rain_mm

        if q_med is not None and clim_arr.size:
            pct_rank = float(np.mean(clim_arr <= q_med) * 100.0)
            q95 = thresholds["q95_m3s"] or max(q_med, 1.0)
            # Blend percentile rank with surge ratio above q95
            surge = max(0.0, (q_med - q95) / max(q95, 1.0)) * 40.0
            discharge_score = min(100.0, pct_rank * 0.90 + surge)
        else:
            pct_rank = None
            discharge_score = 0.0

        local_rain_api_score = min(100.0, (running_api / 95.0) * 55.0 + (rain_7d_forecast / 120.0) * 45.0)
        if upstream_api is not None and upstream_rain_7d is not None:
            upstream_score = min(100.0, (float(upstream_api) / 95.0) * 55.0 + (float(upstream_rain_7d) / 140.0) * 45.0)
            rain_api_score = 0.60 * local_rain_api_score + 0.40 * upstream_score
        else:
            rain_api_score = local_rain_api_score
        composite = 0.50 * discharge_score + 0.30 * rain_api_score + 0.20 * terrain_jrc_score
        score = round(max(0.0, min(100.0, composite)), 1)

        daily_series.append({
            **row,
            "rain_forecast_mm": rain_mm,
            "soil_saturation_api_mm": round(running_api, 1),
            "discharge_percentile": round(pct_rank, 1) if pct_rank is not None else None,
            "risk_score": score,
            "risk_tier": _risk_tier(score),
        })

    if not daily_series:
        return {
            "status": "unavailable",
            "region_id": region_id,
            "notice": "No forecast horizon points returned by GloFAS.",
        }

    peak_day = max(daily_series, key=lambda r: r["risk_score"])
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
        "normal": "Low / normal flood risk",
        "watch": "Moderate flood watch (monitor water levels)",
        "warning": "High flood warning",
        "severe": "Severe flood alert",
    }[peak_day["risk_tier"]]

    buildings_n = (exp_summary or {}).get("buildings", 0)
    residents_n = (exp_summary or {}).get("estimated_residents", 0)
    schools_n = (exp_summary or {}).get("schools", 0)
    upstream_note = (
        f" Upstream {upstream_info['station_name']}: {upstream_rain_7d:.1f} mm 7d rain."
        if upstream_rain_7d is not None
        else ""
    )
    plain_summary = (
        f"{tier_text} over the next 14 days (peak score {peak_day['risk_score']:.0f}/100 on {peak_day['date']}). "
        f"Forecast river flow peaks around {peak_q_row['discharge_median_m3s'] or '—'} m³/s ({trend}), "
        f"with {rain_7d_forecast:.1f} mm rain forecast over 7 days and {api_current:.1f} mm current soil moisture (API).{upstream_note} "
        f"Zone exposure: {buildings_n:,} buildings, {schools_n} schools, ~{residents_n:,} residents."
    )

    return {
        "status": "available",
        "region_id": region_id,
        "region_label": region.get("label", region_id),
        "model_mode": "glofas_snapped_upstream_api_v2",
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
        "daily_series": daily_series,
        "exposure": exp_summary,
        "plain_summary": plain_summary,
        "snapped_channel_coordinate": snap_meta,
        "glofas_grid_coordinate": {
            "latitude": glofas_payload.get("latitude") if glofas_payload else snap_lat,
            "longitude": glofas_payload.get("longitude") if glofas_payload else snap_lon,
        },
        "caveat": (
            "Multi-driver 14-day screening forecast combining Copernicus GloFAS v4 ensemble discharge (~5 km), "
            "Open-Meteo precipitation & antecedent soil moisture, 1984–2024 JRC water occurrence, and OSM exposure. "
            "Not an official BWDB/FFWC river gauge warning."
        ),
    }
