"""Leave-one-year-out (LOYO) historical flood hindcast backtest for flood_forecast.py.

Evaluates HydroLens's 14-day flood risk scoring formula against 10 historical
Bangladesh windows (5 documented major floods + 5 ordinary/dry control windows)
using authentic 1997-2024 GloFAS v4 river discharge and Open-Meteo ERA5 rainfall.
"""
from __future__ import annotations

import json
import math
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import flood_forecast as ff, settings, surface_water, terrain  # noqa: E402

ERA5_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
OUTPUT_JSON = settings.DATA_DIR / "research" / "flood_event_backtest.json"
OUTPUT_MD = ROOT / "docs" / "guides" / "flood-event-backtest.md"

SITES: dict[str, dict[str, Any]] = {
    "kazipur": {
        "label": "Kazipur · Jamuna",
        "lat": 24.65,
        "lon": 89.70,
    },
    "sariakandi": {
        "label": "Sariakandi · Jamuna",
        "lat": 24.86,
        "lon": 89.60,
    },
    "sunamganj_surma": {
        "label": "Sunamganj · Surma Basin",
        "lat": 25.07,
        "lon": 91.40,
    },
}

EVENTS: list[dict[str, Any]] = [
    # Documented major flood events (label = 1)
    {
        "event_id": "jamuna_2004_kazipur",
        "label": 1,
        "site_id": "kazipur",
        "start_date": "2004-07-10",
        "end_date": "2004-07-23",
        "description": "2004 Catastrophic Jamuna Flood",
    },
    {
        "event_id": "jamuna_2017_sariakandi",
        "label": 1,
        "site_id": "sariakandi",
        "start_date": "2017-08-08",
        "end_date": "2017-08-21",
        "description": "2017 Northern Bangladesh Mega-Flood",
    },
    {
        "event_id": "jamuna_2019_kazipur",
        "label": 1,
        "site_id": "kazipur",
        "start_date": "2019-07-10",
        "end_date": "2019-07-23",
        "description": "2019 Jamuna Monsoon Flood",
    },
    {
        "event_id": "jamuna_2020_sariakandi",
        "label": 1,
        "site_id": "sariakandi",
        "start_date": "2020-07-10",
        "end_date": "2020-07-23",
        "description": "2020 Protracted Jamuna Flood",
    },
    {
        "event_id": "surma_2022_sunamganj",
        "label": 1,
        "site_id": "sunamganj_surma",
        "start_date": "2022-06-12",
        "end_date": "2022-06-25",
        "description": "2022 Sylhet / Surma Catastrophic Flood",
    },
    # Dry-season & ordinary monsoon control windows (label = 0)
    {
        "event_id": "dry_2018_kazipur",
        "label": 0,
        "site_id": "kazipur",
        "start_date": "2018-02-05",
        "end_date": "2018-02-18",
        "description": "2018 Dry-Season Baseline (Kazipur)",
    },
    {
        "event_id": "dry_2021_sariakandi",
        "label": 0,
        "site_id": "sariakandi",
        "start_date": "2021-03-01",
        "end_date": "2021-03-14",
        "description": "2021 Pre-Monsoon Dry Baseline (Sariakandi)",
    },
    {
        "event_id": "dry_2023_sunamganj",
        "label": 0,
        "site_id": "sunamganj_surma",
        "start_date": "2023-02-10",
        "end_date": "2023-02-23",
        "description": "2023 Dry-Season Baseline (Sunamganj)",
    },
    {
        "event_id": "ordinary_2023_kazipur",
        "label": 0,
        "site_id": "kazipur",
        "start_date": "2023-07-15",
        "end_date": "2023-07-28",
        "description": "2023 Lower-Monsoon Ordinary Control (Kazipur)",
    },
    {
        "event_id": "ordinary_2018_sariakandi",
        "label": 0,
        "site_id": "sariakandi",
        "start_date": "2018-07-10",
        "end_date": "2018-07-23",
        "description": "2018 Ordinary Monsoon Control (Sariakandi)",
    },
]


def _fetch_glofas_full(lat: float, lon: float) -> list[tuple[str, float]]:
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": "river_discharge",
        "start_date": "1997-01-01",
        "end_date": "2024-12-31",
    }
    with httpx.Client(timeout=35.0) as client:
        resp = client.get(ff.FLOOD_API_URL, params=params)
        resp.raise_for_status()
        data = resp.json()
    daily = data.get("daily") or {}
    pairs: list[tuple[str, float]] = []
    for d, v in zip(daily.get("time") or [], daily.get("river_discharge") or []):
        if v is not None and math.isfinite(float(v)):
            pairs.append((str(d), float(v)))
    return pairs


def _fetch_era5_precip(lat: float, lon: float, start_date: str = "2004-01-01", end_date: str = "2023-12-31") -> dict[str, float]:
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "daily": "precipitation_sum",
        "start_date": start_date,
        "end_date": end_date,
        "timezone": "UTC",
    }
    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            with httpx.Client(timeout=35.0) as client:
                resp = client.get(ERA5_ARCHIVE_URL, params=params)
                resp.raise_for_status()
                data = resp.json()
            daily = data.get("daily") or {}
            out: dict[str, float] = {}
            for d, v in zip(daily.get("time") or [], daily.get("precipitation_sum") or []):
                out[str(d)] = max(0.0, float(v)) if v is not None and math.isfinite(float(v)) else 0.0
            return out
        except Exception as exc:
            last_exc = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"ERA5 archive fetch failed for ({lat}, {lon}): {last_exc}")


def _static_terrain_jrc_score(site_id: str, lat: float, lon: float) -> tuple[float, str]:
    reg = settings.REGIONS.get(site_id)
    if reg is None:
        reg = {
            "id": site_id,
            "bbox": [lon - 0.08, lat - 0.08, lon + 0.08, lat + 0.08],
            "center": [lat, lon],
        }
    jrc_occ_mean: float | None = None
    try:
        sw = surface_water.summarize_region(reg)
        occ = sw.get("occurrence") or {}
        if occ.get("mean") is not None:
            jrc_occ_mean = float(occ["mean"])
    except Exception:
        jrc_occ_mean = None

    dem_relief_m: float | None = None
    try:
        terr = terrain.summarize_region(reg)
        elev = terr.get("elevation") or {}
        if elev.get("p90_minus_p10_relief_m") is not None:
            dem_relief_m = float(elev["p90_minus_p10_relief_m"])
    except Exception:
        dem_relief_m = None

    if jrc_occ_mean is None and dem_relief_m is None:
        return 50.0, "neutral_fallback_50"

    jrc_score = min(100.0, ((jrc_occ_mean or 0.0) / 45.0) * 100.0)
    relief_score = min(100.0, max(0.0, (12.0 - (dem_relief_m if dem_relief_m is not None else 6.0)) / 10.0) * 100.0)
    return round(0.65 * jrc_score + 0.35 * relief_score, 2), "jrc_and_dem"


def _date_range(start_iso: str, end_iso: str) -> list[str]:
    d0 = datetime.fromisoformat(start_iso).date()
    d1 = datetime.fromisoformat(end_iso).date()
    out: list[str] = []
    cur = d0
    while cur <= d1:
        out.append(cur.isoformat())
        cur += timedelta(days=1)
    return out


def _mann_whitney_auc(pos_scores: list[float], neg_scores: list[float]) -> float:
    wins = 0.0
    total = len(pos_scores) * len(neg_scores)
    for p in pos_scores:
        for n in neg_scores:
            if p > n:
                wins += 1.0
            elif p == n:
                wins += 0.5
    return wins / total if total else 0.0


def run_backtest() -> dict[str, Any]:
    site_context: dict[str, dict[str, Any]] = {}
    era5_cache: dict[tuple[float, float], dict[str, float]] = {}

    for site_id, info in SITES.items():
        lat, lon = float(info["lat"]), float(info["lon"])
        snap_lat, snap_lon, snap_meta = ff._snap_glofas_main_channel(site_id, lat, lon)
        glofas_pairs = _fetch_glofas_full(snap_lat, snap_lon)
        glofas_by_day = {d: v for d, v in glofas_pairs}

        u_name, u_lat, u_lon = ff._select_upstream_station(lat, lon)
        site_key = (round(lat, 4), round(lon, 4))
        up_key = (round(u_lat, 4), round(u_lon, 4))
        if site_key not in era5_cache:
            era5_cache[site_key] = _fetch_era5_precip(site_key[0], site_key[1])
            time.sleep(0.2)
        if up_key not in era5_cache:
            era5_cache[up_key] = _fetch_era5_precip(up_key[0], up_key[1])
            time.sleep(0.2)

        t_score, t_src = _static_terrain_jrc_score(site_id, lat, lon)
        site_context[site_id] = {
            "label": info["label"],
            "lat": lat,
            "lon": lon,
            "snap_lat": snap_lat,
            "snap_lon": snap_lon,
            "snap_meta": snap_meta,
            "glofas_pairs": glofas_pairs,
            "glofas_by_day": glofas_by_day,
            "site_rain": era5_cache[site_key],
            "upstream_name": u_name,
            "upstream_rain": era5_cache[up_key],
            "terrain_jrc_score": t_score,
            "terrain_jrc_source": t_src,
        }

    results: list[dict[str, Any]] = []
    empty_fallback = np.array([], dtype=np.float64)

    for ev in EVENTS:
        ctx = site_context[ev["site_id"]]
        event_year = int(ev["start_date"][:4])
        loyo_pairs = [(d, v) for d, v in ctx["glofas_pairs"] if not d.startswith(f"{event_year}-")]
        loyo_clim = ff._summarize_climatology_series(loyo_pairs)

        d0 = datetime.fromisoformat(ev["start_date"]).date()
        pre_days = [(d0 - timedelta(days=k)).isoformat() for k in range(14, 0, -1)]
        win_days = _date_range(ev["start_date"], ev["end_date"])

        past_site_rain = [ctx["site_rain"].get(d, 0.0) for d in pre_days]
        past_up_rain = [ctx["upstream_rain"].get(d, 0.0) for d in pre_days]
        api_current = ff._compute_api_series(past_site_rain)
        upstream_api = ff._compute_api_series(past_up_rain)

        win_site_rain = [ctx["site_rain"].get(d, 0.0) for d in win_days]
        win_up_rain = [ctx["upstream_rain"].get(d, 0.0) for d in win_days]
        rain_7d = sum(win_site_rain[:7])
        upstream_rain_7d = sum(win_up_rain[:7])

        running_api = api_current
        max_api = api_current
        peak_score = -1.0
        peak_q = -1.0
        q95 = loyo_clim.get("q95_m3s") or 1.0

        for d in win_days:
            q_med = ctx["glofas_by_day"].get(d)
            rain_mm = ctx["site_rain"].get(d, 0.0)
            running_api = 0.85 * running_api + rain_mm
            if running_api > max_api:
                max_api = running_api

            pct_rank = ff._percentile_rank_from_clim(q_med, loyo_clim, empty_fallback) if q_med is not None else None
            if pct_rank is not None and q_med is not None:
                surge = max(0.0, (q_med - q95) / max(q95, 1.0)) * 40.0
                discharge_score = min(100.0, pct_rank * 0.90 + surge)
                if q_med > peak_q:
                    peak_q = q_med
            else:
                discharge_score = 0.0

            local_rain_api_score = min(100.0, (running_api / 95.0) * 55.0 + (rain_7d / 120.0) * 45.0)
            upstream_score = min(100.0, (upstream_api / 95.0) * 55.0 + (upstream_rain_7d / 140.0) * 45.0)
            rain_api_score = 0.60 * local_rain_api_score + 0.40 * upstream_score

            composite = 0.50 * discharge_score + 0.30 * rain_api_score + 0.20 * ctx["terrain_jrc_score"]
            score = round(max(0.0, min(100.0, composite)), 1)
            if score > peak_score:
                peak_score = score

        rp_assess = ff._assess_return_period(peak_q if peak_q >= 0 else None, loyo_clim)
        results.append({
            "event_id": ev["event_id"],
            "description": ev["description"],
            "label": ev["label"],
            "site_id": ev["site_id"],
            "site_label": ctx["label"],
            "window": f"{ev['start_date']}..{ev['end_date']}",
            "loyo_years_excluded": event_year,
            "loyo_years_used": loyo_clim.get("years_count"),
            "peak_score": peak_score,
            "peak_tier": ff._risk_tier(peak_score),
            "peak_discharge_m3s": round(peak_q, 1) if peak_q >= 0 else None,
            "loyo_rp2_m3s": loyo_clim.get("rp2_m3s"),
            "return_period_category": rp_assess.get("category"),
            "return_period_label": rp_assess.get("label"),
            "peak_vs_rp2_pct": rp_assess.get("peak_vs_rp2_pct"),
            "max_api_mm": round(max_api, 1),
            "upstream_station": ctx["upstream_name"],
            "upstream_7d_rain_mm": round(upstream_rain_7d, 1),
            "terrain_jrc_score": ctx["terrain_jrc_score"],
            "terrain_jrc_source": ctx["terrain_jrc_source"],
        })

    pos_rows = [r for r in results if r["label"] == 1]
    neg_rows = [r for r in results if r["label"] == 0]
    pos_scores = [r["peak_score"] for r in pos_rows]
    neg_scores = [r["peak_score"] for r in neg_rows]

    recall_warning = sum(1 for s in pos_scores if s >= 60.0) / len(pos_scores)
    recall_watch = sum(1 for s in pos_scores if s >= 35.0) / len(pos_scores)
    far_warning = sum(1 for s in neg_scores if s >= 60.0) / len(neg_scores)
    far_watch = sum(1 for s in neg_scores if s >= 35.0) / len(neg_scores)
    roc_auc = _mann_whitney_auc(pos_scores, neg_scores)
    mean_pos = float(np.mean(pos_scores))
    mean_neg = float(np.mean(neg_scores))

    summary = {
        "n_events": len(results),
        "n_flood_events": len(pos_rows),
        "n_control_events": len(neg_rows),
        "roc_auc": round(roc_auc, 4),
        "recall_at_warning_60": round(recall_warning, 4),
        "recall_at_watch_35": round(recall_watch, 4),
        "false_alarm_rate_at_warning_60": round(far_warning, 4),
        "false_alarm_rate_at_watch_35": round(far_watch, 4),
        "mean_flood_score": round(mean_pos, 1),
        "mean_control_score": round(mean_neg, 1),
        "mean_score_separation": round(mean_pos - mean_neg, 1),
    }

    payload = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "methodology": (
            "Leave-one-year-out (LOYO) GloFAS v4 reanalysis (1997–2024, excluding event year) + "
            "Open-Meteo ERA5 historical precipitation hindcast replay. Not an official BWDB/FFWC gauge verification."
        ),
        "summary": summary,
        "events": results,
    }

    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    _write_markdown_report(payload)
    return payload


def _write_markdown_report(payload: dict[str, Any]) -> None:
    s = payload["summary"]
    lines = [
        "# Multi-Event Historical Flood Hindcast Backtest (1997–2024 LOYO)",
        "",
        f"*Generated: {payload['generated_at_utc']}*",
        "",
        "## Scope & Caveat",
        "",
        "This replay evaluates `canalwatchai/flood_forecast.py`'s exact multi-driver scoring formula "
        "(`0.50 * discharge + 0.30 * rain/API + 0.20 * JRC/DEM`) across **10 historical Bangladesh windows** "
        "(5 documented flood events + 5 dry-season/ordinary monsoon controls) using **Leave-One-Year-Out (LOYO)** "
        "`1997–2024` GloFAS v4 river discharge (excluding each test event's year from the baseline) and causal "
        "Open-Meteo ERA5 precipitation.",
        "",
        "> **Note:** This is a GloFAS v4 + ERA5 reanalysis hindcast replay, not an official BWDB/FFWC observed river-gauge verification.",
        "",
        "## Summary Metrics",
        "",
        "| Metric | Value |",
        "|---|---:|",
        f"| Flood windows / Control windows | {s['n_flood_events']} / {s['n_control_events']} |",
        f"| Empirical ROC-AUC | {s['roc_auc']:.4f} |",
        f"| Recall @ Warning (`>= 60`) | {s['recall_at_warning_60'] * 100:.0f}% |",
        f"| Recall @ Watch (`>= 35`) | {s['recall_at_watch_35'] * 100:.0f}% |",
        f"| False Alarm Rate @ Warning (`>= 60`) | {s['false_alarm_rate_at_warning_60'] * 100:.0f}% |",
        f"| False Alarm Rate @ Watch (`>= 35`) | {s['false_alarm_rate_at_watch_35'] * 100:.0f}% |",
        f"| Mean Flood vs Control Score | {s['mean_flood_score']:.1f} vs {s['mean_control_score']:.1f} (+{s['mean_score_separation']:.1f}) |",
        "",
        "## Per-Window Results",
        "",
        "| Event | Type | Site | Window | Peak Flow (m³/s) | LOYO 2-Yr Flood | Peak Score | Tier | Return Period |",
        "|---|---|---|---|---:|---:|---:|---|---|",
    ]
    for ev in payload["events"]:
        kind = "Flood (1)" if ev["label"] == 1 else "Control (0)"
        q_str = f"{ev['peak_discharge_m3s']:,.0f}" if ev["peak_discharge_m3s"] is not None else "—"
        rp2_str = f"{ev['loyo_rp2_m3s']:,.0f}" if ev["loyo_rp2_m3s"] is not None else "—"
        lines.append(
            f"| {ev['description']} | {kind} | {ev['site_label']} | {ev['window']} | "
            f"{q_str} | {rp2_str} | **{ev['peak_score']:.1f}** | `{ev['peak_tier']}` | {ev['return_period_label']} |"
        )
    lines.append("")
    OUTPUT_MD.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_MD.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    out = run_backtest()
    print("SUMMARY:", json.dumps(out["summary"]))
    for ev in out["events"]:
        print(
            f" - [{ev['label']}] {ev['event_id']}: score={ev['peak_score']} ({ev['peak_tier']}) "
            f"Q={ev['peak_discharge_m3s']} vs RP2={ev['loyo_rp2_m3s']} [{ev['return_period_label']}] "
            f"terrain={ev['terrain_jrc_score']} ({ev['terrain_jrc_source']})"
        )
