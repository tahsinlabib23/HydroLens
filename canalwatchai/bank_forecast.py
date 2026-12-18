"""CharLife statistical & physics-informed bank-shift + erosion forecaster (v2).

Fuses:
  1. 1984–2024 JRC historical water masks (yearly + monthly)
  2. 2025–2026 saved Sentinel-2 / Sentinel-1 analyses (live anchor)
  3. Ensemble Ridge damped-trend/harmonic + Damped Holt filter + regime-shift detection
  4. Walk-forward backtesting (MAE, RMSE, skill vs. persistence, 90% PI coverage)
  5. Live 14-day GloFAS discharge drawdown (dQ/dt), CHIRPS/forecast rain, soil saturation (API),
     SoilGrids clay cohesion, and OSM erosion-corridor exposure.
"""
from __future__ import annotations

import math
from pathlib import Path
from datetime import datetime, timezone
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.transform import rowcol
from sqlalchemy import select

from . import (
    bank_shift,
    chirps_rainfall,
    flood_discharge,
    flood_forecast,
    imerg_rainfall,
    settings,
    soilgrids,
)
from .database import analyses, engine, row_dict


def _norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _sample_recent_analyses_along_transect(
    region_id: str,
    region: dict[str, Any],
    coordinates: list[list[float]],
) -> list[dict[str, Any]]:
    """Sample saved 2025–2026 analysis water screens along the user's transect."""
    longitude, latitude, length, count = bank_shift._projected_line(region, coordinates)
    distances = np.linspace(0.0, length, count, dtype=np.float64)

    with engine.connect() as conn:
        rows = [
            row_dict(r)
            for r in conn.execute(
                select(analyses)
                .where(analyses.c.region_id == region_id)
                .order_by(analyses.c.created_at.asc())
            ).all()
        ]

    by_month: dict[str, dict[str, Any]] = {}
    for rec in rows:
        fname = rec.get("after_raster")
        if not fname:
            continue
        rpath = settings.RESULTS_DIR / fname
        if not rpath.is_file():
            continue
        res_json = rec.get("result_json") or {}
        after_dt_raw = (res_json.get("after") or {}).get("datetime") or rec.get("created_at")
        if not after_dt_raw:
            continue
        try:
            dt = datetime.fromisoformat(str(after_dt_raw).replace("Z", "+00:00"))
        except ValueError:
            continue
        if dt.year < 2025:
            continue

        try:
            with rasterio.open(rpath) as src:
                desc = list(src.descriptions or [])
                band_idx = {name: i + 1 for i, name in enumerate(desc) if name}
                band_name = (
                    "after_water_screen"
                    if "after_water_screen" in band_idx
                    else ("after_sar_water_screen" if "after_sar_water_screen" in band_idx else None)
                )
                if band_name is None:
                    continue
                tx = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
                xs, ys = tx.transform(longitude, latitude)
                r_idx, c_idx = rowcol(src.transform, xs, ys)
                r_arr = np.asarray(r_idx, dtype=np.int64)
                c_arr = np.asarray(c_idx, dtype=np.int64)
                inside = (r_arr >= 0) & (c_arr >= 0) & (r_arr < src.height) & (c_arr < src.width)
                arr = src.read(band_idx[band_name], masked=False).astype(np.float32)
                nodata = src.nodata

                codes = np.zeros(longitude.shape, dtype=np.uint8)
                if np.any(inside):
                    sampled = arr[r_arr[inside], c_arr[inside]]
                    valid = np.isfinite(sampled)
                    if nodata is not None:
                        valid &= sampled != float(nodata)
                    valid &= sampled > -999.0
                    mapped = np.zeros(sampled.shape, dtype=np.uint8)
                    mapped[valid & (sampled >= 0.5)] = 2
                    mapped[valid & (sampled < 0.5)] = 1
                    codes[inside] = mapped

            status, position = bank_shift._edge_position(codes, distances, water_codes=(2,), observed_codes=(1, 2))
            if status == "measured" and position is not None:
                ym = f"{dt.year}-{dt.month:02d}"
                year_float = dt.year + (dt.timetuple().tm_yday - 0.5) / 365.25
                by_month[ym] = {
                    "period": ym,
                    "year": dt.year,
                    "month": dt.month,
                    "year_float": year_float,
                    "shoreline_position_m": round(float(position), 1),
                    "source": "live_sentinel_analysis",
                }
        except Exception:
            continue

    return sorted(by_month.values(), key=lambda x: x["year_float"])


# Dry-season majority-vote composites (scripts/build_seasonal_composites.py). An unpaired test looked better, but the
# paired three-decade backtest (same transects, same years) found composite-based forecasts 5.4 m worse
# (docs/guides/composite-masks-check.md), so they are switched off; the code stays for re-testing.
MAX_TRACK_STEP_M = 300.0  # largest believable one-step bank move when tracking an edge (Jamuna's worst years)
USE_COMPOSITE_BANKLINES = False  # paired backtest: composites made the forecast worse (docs/guides/composite-masks-check.md)


def _sample_multiyr_sentinel2_masks(
    region_id: str,
    region: dict[str, Any],
    coordinates: list[list[float]],
    mask_dir: Path | None = None,
    source: str = "sentinel2_10m_multiyr",
    reference_m: float | None = None,
    midpoint_reference: bool = False,
    min_year: int = 0,
    files: list[Path] | None = None,
) -> list[dict[str, Any]]:
    """Sample precomputed water-mask GeoTIFFs (default: 2018–2026 Sentinel-2 seasonal masks) along the transect.

    Braided channels give several water-to-land edges, which the strict single-edge rule rejects. With a reference
    position (the last known bank), the edge nearest the previously accepted position (within 600 m) is tracked
    instead, as the bankline backtests do."""
    from . import radar_bankline
    mask_dir = mask_dir or settings.DATA_DIR / "reference" / "sentinel2_multiyr" / region_id
    if not mask_dir.is_dir():
        return []
    if files is None:
        files = sorted(f for f in mask_dir.glob("*_water.tif") if f.name[:4].isdigit() and int(f.name[:4]) >= min_year)
    else:
        files = [f for f in files if f.is_file() and int(f.name[:4]) >= min_year]
    if not files:
        return []

    longitude, latitude, length, count = bank_shift._projected_line(region, coordinates)
    distances = np.linspace(0.0, length, count, dtype=np.float64)
    pts: list[dict[str, Any]] = []
    track = reference_m
    first_max = MAX_TRACK_STEP_M
    if track is None and midpoint_reference:
        # no prior bank: users draw the transect across the bank, so start from the edge nearest its middle
        track, first_max = float(length) / 2.0, float(length) / 2.0
    for fpath in sorted(files):
        date_str = fpath.name.replace("_water.tif", "")
        try:
            dt = datetime.fromisoformat(date_str)
        except ValueError:
            continue
        try:
            with rasterio.open(fpath) as src:
                tx = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
                xs, ys = tx.transform(longitude, latitude)
                r_idx, c_idx = rowcol(src.transform, xs, ys)
                r_arr = np.asarray(r_idx, dtype=np.int64)
                c_arr = np.asarray(c_idx, dtype=np.int64)
                inside = (r_arr >= 0) & (c_arr >= 0) & (r_arr < src.height) & (c_arr < src.width)
                arr = src.read(1, masked=False)
                codes = np.zeros(longitude.shape, dtype=np.uint8)
                if np.any(inside):
                    codes[inside] = arr[r_arr[inside], c_arr[inside]]
            status, position = bank_shift._edge_position(codes, distances, water_codes=(2,), observed_codes=(1, 2))
            if (status != "measured" or position is None) and track is not None:
                position = radar_bankline.match_edge(radar_bankline.persistent_edges(codes, distances, run=3), track,
                                                     max_dist=first_max)
                status = "measured" if position is not None else status
                first_max = MAX_TRACK_STEP_M
            if status == "measured" and position is not None:
                track = float(position)
                year_float = dt.year + (dt.timetuple().tm_yday - 0.5) / 365.25
                pts.append({
                    "period": f"{dt.year}-{dt.month:02d}",
                    "year": dt.year,
                    "month": dt.month,
                    "year_float": year_float,
                    "shoreline_position_m": round(float(position), 1),
                    "source": source,
                })
        except Exception:
            continue
    return sorted(pts, key=lambda x: x["year_float"])


def _monsoon_covariate(region: dict[str, Any]) -> dict[str, Any]:
    """Compute a multi-driver hydro-geomorphic covariate fusing:
      1. Bangladesh seasonal monsoon phase
      2. 14-day live forecast rain + antecedent soil saturation (API) + CHIRPS v3 (5.6 km)
      3. 14-day GloFAS v4 post-peak discharge drawdown rate (dQ/dt)
      4. ISRIC SoilGrids (250 m) clay cohesion alluvial bank erodibility
    """
    month = datetime.now(timezone.utc).month
    if month in (6, 7, 8, 9):
        season_factor = 1.20
        season_phase = "peak_monsoon"
    elif month in (5, 10):
        season_factor = 1.08
        season_phase = "monsoon_transition"
    else:
        season_factor = 0.92
        season_phase = "dry_low_flow"

    rainfall_source = "none"
    chirps_mean_mm_day: float | None = None
    chirps_total_mm: float | None = None
    chirps_days = 0
    chirps_latest_date_utc: str | None = None
    chirps_age_days: int | None = None
    chirps_is_stale = True
    rain_7d_mm: float | None = None
    rain_7d_forecast_mm: float | None = None
    soil_api_mm: float | None = None
    rain_boost = 0.0

    # Check CHIRPS v3 cache freshness (> 14 days old is treated as historical reference only)
    try:
        csum = chirps_rainfall.summarize_region(region["id"], region)
        if csum.get("status") == "available" and csum.get("center_mean_mm_day") is not None:
            chirps_latest_date_utc = csum.get("latest_date_utc")
            if chirps_latest_date_utc:
                latest_dt = datetime.fromisoformat(str(chirps_latest_date_utc)[:10]).date()
                chirps_age_days = max(0, (datetime.now(timezone.utc).date() - latest_dt).days)
                chirps_is_stale = chirps_age_days > 14
            chirps_mean_mm_day = round(float(csum["center_mean_mm_day"]), 2)
            chirps_days = int(csum.get("available_days") or 0)
            days_list = csum.get("days") or []
            vals = [float(d["center_cell_mm_day"]) for d in days_list if d.get("center_cell_mm_day") is not None]
            if vals:
                chirps_total_mm = round(sum(vals), 1)
                if not chirps_is_stale:
                    rainfall_source = "CHIRPS v3.0 (0.05° / ~5.6 km)"
                    rain_7d_mm = round(sum(vals[-7:]), 1)
                    peak_day = max(vals)
                    rain_boost = min(
                        0.18,
                        max(0.0, (chirps_mean_mm_day - 3.5) / 65.0) + max(0.0, (peak_day - 35.0) / 400.0),
                    )
    except Exception:
        pass

    # Pull unified 14-day flood forecast (GloFAS ensemble + 7d rain + API)
    glofas_status = "unavailable"
    glofas_peak_m3s: float | None = None
    glofas_drawdown_pct: float | None = None
    flood_risk_tier: str | None = None
    drawdown_boost = 0.0

    try:
        ff = flood_forecast.forecast_region(region)
        if ff.get("status") == "available":
            glofas_status = "available_14d_ensemble"
            glofas_peak_m3s = ff.get("peak_discharge_m3s")
            glofas_drawdown_pct = ff.get("max_5d_drawdown_pct")
            rain_7d_forecast_mm = ff.get("rain_7d_forecast_mm")
            soil_api_mm = ff.get("soil_saturation_api_mm")
            flood_risk_tier = ff.get("peak_risk_tier")

            if glofas_drawdown_pct is not None and float(glofas_drawdown_pct) >= 12.0:
                drawdown_boost = min(0.16, (float(glofas_drawdown_pct) - 10.0) / 180.0)

            forecast_rain_boost = min(
                0.18,
                max(0.0, (float(rain_7d_forecast_mm or 0.0) - 25.0) / 350.0)
                + max(0.0, (float(soil_api_mm or 0.0) - 35.0) / 400.0),
            )
            rain_boost = max(rain_boost, forecast_rain_boost)
            if rainfall_source == "none":
                rainfall_source = "Open-Meteo 7d forecast + API soil moisture"
            elif rain_7d_forecast_mm is not None:
                rainfall_source = f"{rainfall_source} + 7d forecast"
    except Exception:
        pass

    if rainfall_source == "none":
        try:
            summary = imerg_rainfall.summarize_region(region["id"], region)
            recent = summary.get("recent_seven_day") or {}
            val = recent.get("center_cell_total_mm")
            if val is not None and math.isfinite(float(val)):
                rainfall_source = "NASA GPM IMERG (0.1° / ~11 km)"
                rain_7d_mm = round(float(val), 1)
                rain_boost = min(0.15, max(0.0, (rain_7d_mm - 50.0) / 500.0))
        except Exception:
            pass

    if glofas_status == "unavailable":
        try:
            # Only use GloFAS discharge when the licence and cell-validation gates pass;
            # review-only previews must never enter forecast covariates.
            gdata = flood_discharge.discharge_for_region(region["id"])
            series = gdata.get("series") or []
            q_vals = [float(r["river_discharge"]) for r in series if r.get("river_discharge") is not None]
            if len(q_vals) >= 6:
                glofas_status = "available"
                glofas_peak_m3s = round(max(q_vals), 1)
                max_drop_pct = 0.0
                for i in range(len(q_vals) - 5):
                    q0, q5 = q_vals[i], q_vals[i + 5]
                    if q0 > 500.0 and q5 < q0:
                        drop_pct = ((q0 - q5) / q0) * 100.0
                        if drop_pct > max_drop_pct:
                            max_drop_pct = drop_pct
                glofas_drawdown_pct = round(max_drop_pct, 1)
                if max_drop_pct >= 12.0:
                    drawdown_boost = min(0.14, (max_drop_pct - 10.0) / 200.0)
        except Exception:
            pass

    # SoilGrids 250 m clay/sand texture sensitivity (uncalibrated)
    soil_status = "unavailable"
    sand_median: float | None = None
    clay_median: float | None = None
    sand_clay_ratio: float | None = None
    soil_ratio_basis = "unavailable"
    erodibility_class = "moderate"
    soil_erodibility_factor = 1.0
    try:
        sdata = soilgrids.summarize_region(region)
        layers = sdata.get("layers") or {}
        sand_l = layers.get("sand") or {}
        clay_l = layers.get("clay") or {}
        if clay_l.get("spatial_median") is not None:
            soil_status = "available"
            clay_median = round(float(clay_l["spatial_median"]), 1)
            if sand_l.get("spatial_median") is not None:
                sand_median = round(float(sand_l["spatial_median"]), 1)
                ratio_basis = sand_median
                soil_ratio_basis = "sand_to_clay_uncalibrated"
            else:
                ratio_basis = max(0.0, 100.0 - clay_median)
                soil_ratio_basis = "non_clay_texture_proxy_uncalibrated"
            if clay_median > 1.0:
                sand_clay_ratio = round(ratio_basis / clay_median, 2)
                if clay_median < 25.0 or sand_clay_ratio >= 2.5:
                    erodibility_class = "high_low_cohesion_alluvium"
                    soil_erodibility_factor = 1.12
                elif clay_median <= 35.0 or sand_clay_ratio >= 1.5:
                    erodibility_class = "moderate_silty_loam"
                    soil_erodibility_factor = 1.04
                else:
                    erodibility_class = "lower_cohesive_clay"
                    soil_erodibility_factor = 0.94
    except Exception:
        pass

    raw_mult = (season_factor + rain_boost + drawdown_boost) * soil_erodibility_factor
    combined_multiplier = round(max(0.80, min(1.60, raw_mult)), 3)
    return {
        "season_phase": season_phase,
        "season_factor": season_factor,
        "rainfall_source": rainfall_source,
        "chirps_days_used": chirps_days,
        "chirps_latest_date_utc": chirps_latest_date_utc,
        "chirps_age_days": chirps_age_days,
        "chirps_is_stale": chirps_is_stale,
        "chirps_mean_mm_day": chirps_mean_mm_day,
        "chirps_total_mm": chirps_total_mm,
        "imerg_7d_rainfall_mm": rain_7d_mm,
        "rain_7d_forecast_mm": rain_7d_forecast_mm,
        "soil_saturation_api_mm": soil_api_mm,
        "rainfall_sensitivity_boost": round(rain_boost, 3),
        "glofas_status": glofas_status,
        "glofas_peak_discharge_m3s": glofas_peak_m3s,
        "glofas_max_5d_drawdown_pct": glofas_drawdown_pct,
        "flood_risk_tier": flood_risk_tier,
        "drawdown_sensitivity_boost": round(drawdown_boost, 3),
        "soil_status": soil_status,
        "soil_sand_median": sand_median,
        "soil_clay_median": clay_median,
        "soil_sand_clay_ratio": sand_clay_ratio,
        "soil_ratio_basis": soil_ratio_basis,
        "soil_erodibility_class": erodibility_class,
        "soil_erodibility_factor": soil_erodibility_factor,
        "combined_90d_multiplier": combined_multiplier,
        "note": (
            "Experimental uncalibrated heuristic sensitivity adjustment combining monsoon phase, "
            "live 7d forecast rain + API soil moisture (or fresh CHIRPS <=14d old), 14-day GloFAS post-peak "
            "drawdown (dQ/dt), and 250 m SoilGrids texture."
        ),
    }


def _fit_weighted_trend(
    t: np.ndarray,
    y: np.ndarray,
    *,
    seasonal: bool = False,
    half_life: float = 10.0,
) -> tuple[np.ndarray, float, float]:
    t_max = float(np.max(t))
    age = np.maximum(0.0, t_max - t)
    weights = np.power(0.5, age / max(half_life, 1.0))
    t_shifted = t - t_max
    if seasonal:
        X = np.column_stack([
            np.ones_like(t_shifted),
            t_shifted,
            np.sin(2.0 * math.pi * t),
            np.cos(2.0 * math.pi * t),
        ])
    else:
        X = np.column_stack([np.ones_like(t_shifted), t_shifted])

    W = np.sqrt(weights)[:, None]
    Xw = X * W
    yw = y * W[:, 0]
    reg = np.eye(X.shape[1], dtype=np.float64) * 1e-4
    reg[0, 0] = 0.0
    beta = np.linalg.solve(Xw.T @ Xw + reg, Xw.T @ yw)
    preds = X @ beta
    resid = y - preds
    dof = max(1, len(y) - X.shape[1])
    sigma = float(math.sqrt(np.sum(weights * resid * resid) / max(np.sum(weights) * (dof / len(y)), 1e-6)))
    return beta, t_max, max(sigma, 15.0)


def _predict_ridge(
    beta: np.ndarray,
    t_origin: float,
    t_future: np.ndarray,
    *,
    seasonal: bool = False,
    damping: float = 0.85,
) -> np.ndarray:
    dt = t_future - t_origin
    damped_dt = np.where(dt > 0, (1.0 - np.power(damping, dt)) / max(1.0 - damping, 1e-6), dt)
    if seasonal and beta.size == 4:
        return (
            beta[0]
            + beta[1] * damped_dt
            + beta[2] * np.sin(2.0 * math.pi * t_future)
            + beta[3] * np.cos(2.0 * math.pi * t_future)
        )
    return beta[0] + beta[1] * damped_dt


def _fit_damped_holt(
    t: np.ndarray,
    y: np.ndarray,
    *,
    alpha: float = 0.45,
    beta_s: float = 0.25,
    phi: float = 0.85,
) -> tuple[float, float, float]:
    """Time-normalized damped Holt local linear trend (handles uneven time steps)."""
    if len(y) < 3:
        return float(y[-1]), 0.0, 15.0
    level = float(y[0])
    dt0 = max(float(t[1] - t[0]), 1.0 / 12.0)
    slope = float(y[1] - y[0]) / dt0
    residuals: list[float] = []
    for i in range(1, len(y)):
        dt = max(float(t[i] - t[i - 1]), 1.0 / 12.0)
        damped_h = phi ** min(dt, 2.0)
        forecast_i = level + slope * dt * damped_h
        residuals.append(float(y[i]) - forecast_i)
        prev_level = level
        level = alpha * float(y[i]) + (1.0 - alpha) * forecast_i
        inst_slope = (level - prev_level) / dt
        slope = beta_s * inst_slope + (1.0 - beta_s) * slope * damped_h
    sigma = float(np.std(residuals)) if residuals else 15.0
    return level, slope, max(sigma, 15.0)


def _predict_holt(level: float, slope: float, t_origin: float, t_future: np.ndarray, *, phi: float = 0.85) -> np.ndarray:
    dt = np.maximum(0.0, t_future - t_origin)
    damped_dt = (1.0 - np.power(phi, dt)) / max(1.0 - phi, 1e-6)
    return level + slope * damped_dt


def _ensemble_predict(
    t: np.ndarray,
    y: np.ndarray,
    t_future: np.ndarray,
    *,
    seasonal: bool,
    half_life: float,
) -> tuple[np.ndarray, float, float, float]:
    beta, t_origin, sigma_r = _fit_weighted_trend(t, y, seasonal=seasonal, half_life=half_life)
    ridge_p = _predict_ridge(beta, t_origin, t_future, seasonal=seasonal)
    if len(y) >= 6:
        h_level, h_slope, sigma_h = _fit_damped_holt(t, y)
        holt_p = _predict_holt(h_level, h_slope, t_origin, t_future)
        pred = 0.60 * ridge_p + 0.40 * holt_p
        sigma = max(sigma_r, 0.5 * (sigma_r + sigma_h))
        blended_rate = 0.60 * float(beta[1]) + 0.40 * float(h_slope)
    else:
        pred = ridge_p
        sigma = sigma_r
        blended_rate = float(beta[1])
    return pred, t_origin, sigma, blended_rate


HALF_TREND_FACTOR = 0.5
# Band multipliers calibrated on the 1988-2026 Landsat + Sentinel-2 Jamuna backtest (168 outcomes,
# docs/guides/jamuna-long-backtest.md): errors are heavy-tailed, so the normal 1.645 / 0.674 gave
# 87.5% coverage for "90%" and were too wide for "50%".
BAND_Z90 = 1.79
BAND_Z50 = 0.36
RATE_WINDOW_YEARS = 5.0
RATE_MIN_POINTS = 3
RATE_MIN_SPAN_YEARS = 650.0 / 365.25


def _recent_median_rate(t: np.ndarray, y: np.ndarray, *, window_years: float = RATE_WINDOW_YEARS) -> tuple[float, str]:
    """Median of pairwise rates over the last `window_years` (Theil-Sen slope), as in the backtest.

    Falls back to 0 (no-change) when there are too few points or too short a span."""
    mask = t > float(t[-1]) - window_years
    tw, yw = t[mask], y[mask]
    if len(tw) < RATE_MIN_POINTS or float(tw[-1] - tw[0]) < RATE_MIN_SPAN_YEARS:
        return 0.0, "too few recent edges; no-change"
    rates = [
        (yw[j] - yw[i]) / (tw[j] - tw[i])
        for i in range(len(tw)) for j in range(i + 1, len(tw)) if tw[j] - tw[i] > 1e-6
    ]
    if not rates:
        return 0.0, "too few recent edges; no-change"
    return float(np.median(rates)), f"{len(tw)} edges over the last {window_years:.0f} years"


def _half_trend_backtest(t: np.ndarray, y: np.ndarray) -> dict[str, Any]:
    """Walk-forward one-step check of half-trend vs no-change on this transect's own history."""
    err_half: list[float] = []
    err_none: list[float] = []
    covered: list[bool] = []
    for j in range(RATE_MIN_POINTS, len(t)):
        th, yh = t[:j], y[:j]
        rate, _ = _recent_median_rate(th, yh)
        dt = float(t[j] - th[-1])
        if dt <= 0:
            continue
        e = float(yh[-1] + HALF_TREND_FACTOR * rate * dt - y[j])
        if len(err_half) >= 2:  # interval from errors seen *before* this step only
            sigma_prior = max(15.0, float(np.sqrt(np.mean(np.asarray(err_half) ** 2))))
            covered.append(abs(e) <= BAND_Z90 * sigma_prior * math.sqrt(max(dt, 0.25)))
        err_half.append(e)
        err_none.append(float(yh[-1] - y[j]))
    if len(err_half) < 2:
        return {"status": "insufficient_history", "evaluated_points": len(err_half), "mae_m": None, "rmse_m": None}
    eh, en = np.asarray(err_half), np.asarray(err_none)
    mae_h, mae_n = float(np.mean(np.abs(eh))), float(np.mean(np.abs(en)))
    return {
        "status": "available",
        "method": "walk-forward one-step, half-trend vs no-change",
        "evaluated_points": len(err_half),
        "mae_m": round(mae_h, 1),
        "rmse_m": round(float(np.sqrt(np.mean(eh ** 2))), 1),
        "bias_m": round(float(np.mean(eh)), 1),
        "baseline": "no_change",
        "baseline_mae_m": round(mae_n, 1),
        "skill_vs_baseline_pct": round((1.0 - mae_h / mae_n) * 100.0, 1) if mae_n > 0 else None,
        "coverage_90_pct": round(100.0 * float(np.mean(covered)), 1) if covered else None,
    }


def _detect_regime_shift(t: np.ndarray, y: np.ndarray, long_term_rate: float) -> dict[str, Any]:
    recent_mask = t >= (float(t[-1]) - 3.0)
    if np.count_nonzero(recent_mask) < 4:
        recent_mask = np.zeros(len(t), dtype=bool)
        recent_mask[-min(len(t), 5):] = True
    t_rec = t[recent_mask]
    y_rec = y[recent_mask]
    span = float(t_rec[-1] - t_rec[0]) if len(t_rec) >= 2 else 0.0
    if len(t_rec) >= 3 and span >= 0.4:
        rec_slope = float(np.polyfit(t_rec - t_rec[0], y_rec, 1)[0])
    else:
        rec_slope = long_term_rate

    if rec_slope > 15.0 and rec_slope > max(abs(long_term_rate) * 1.4, long_term_rate + 12.0):
        regime = "accelerating_cut"
    elif rec_slope < -15.0:
        regime = "accreting"
    elif abs(rec_slope) < max(8.0, abs(long_term_rate) * 0.6) and abs(long_term_rate) > 15.0:
        regime = "decelerating"
    else:
        regime = "steady"

    return {
        "regime": regime,
        "recent_3y_rate_m_per_year": round(rec_slope, 1),
        "long_term_rate_m_per_year": round(long_term_rate, 1),
    }


def _recent_max_retreat_risk(
    t: np.ndarray,
    y: np.ndarray,
    *,
    window_years: float = 3.5,
) -> dict[str, Any]:
    """Largest single-year retreat in the last 3 years (max3): best 1D active-bank risk indicator."""
    skill_meta = {
        "auc_jamuna_379_cases": 0.642,
        "auc_held_out_reaches_range": "0.66–0.79",
        "top20_precision_pct": 45,
        "base_rate_pct": 34,
        "reference": "docs/guides/erosion-risk-forecast.md",
    }
    by_year: dict[int, float] = {}
    for ti, yi in sorted(zip(t.tolist(), y.tolist()), key=lambda pair: pair[0]):
        if math.isfinite(ti) and math.isfinite(yi):
            by_year[int(math.floor(ti))] = float(yi)

    years = sorted(by_year)
    if not years:
        return {
            "status": "insufficient_history",
            "max_3yr_retreat_m": None,
            "level": "unknown",
            "label": "Insufficient annual history",
            "recently_active": False,
            "year_steps_used": 0,
            "skill": skill_meta,
        }

    last_year = years[-1]
    min_year = last_year - int(max(1, math.floor(window_years) - 1))
    steps = [
        by_year[yr] - by_year[yr - 1]
        for yr in years
        if (yr - 1) in by_year and yr >= min_year
    ][-3:]

    if not steps:
        return {
            "status": "insufficient_history",
            "max_3yr_retreat_m": None,
            "level": "unknown",
            "label": "Insufficient annual history",
            "recently_active": False,
            "year_steps_used": 0,
            "skill": skill_meta,
        }

    max_retreat = round(max(0.0, max(steps)), 1)
    if max_retreat >= 50.0:
        level, recently_active, label = "very_active", True, "Recently very active bank"
    elif max_retreat >= 25.0:
        level, recently_active, label = "active", True, "Moderately active bank"
    else:
        level, recently_active, label = "quiet", False, "Quiet over last 3 years"

    return {
        "status": "available",
        "max_3yr_retreat_m": max_retreat,
        "level": level,
        "label": label,
        "recently_active": recently_active,
        "year_steps_used": len(steps),
        "skill": skill_meta,
        "note": (
            "Largest single-year retreat in the last 3 years (max3). Best available risk indicator "
            "for >50 m retreat next year, though new attack points can still appear on quiet banks."
        ),
    }


def _walk_forward_backtest(
    t: np.ndarray,
    y: np.ndarray,
    *,
    seasonal: bool = False,
    half_life: float = 10.0,
) -> dict[str, Any]:
    min_train = 6 if seasonal else 4
    if len(y) < min_train + 2:
        return {"status": "insufficient_history", "evaluated_points": 0, "mae_m": None, "rmse_m": None}
    split = max(min_train, int(math.floor(len(y) * 0.7)))
    errors: list[float] = []
    base_errors: list[float] = []
    inside_90 = 0
    for i in range(split, len(y)):
        pred_arr, t_orig, sig, _ = _ensemble_predict(t[:i], y[:i], np.array([t[i]]), seasonal=seasonal, half_life=half_life)
        pred = float(pred_arr[0])
        err_i = float(y[i] - pred)
        errors.append(err_i)
        base_errors.append(float(y[i] - y[i - 1]))
        dt_i = max(0.25, float(t[i] - t_orig))
        if abs(err_i) <= 1.645 * sig * math.sqrt(dt_i):
            inside_90 += 1

    err = np.asarray(errors, dtype=np.float64)
    base_err = np.asarray(base_errors, dtype=np.float64)
    mae = float(np.mean(np.abs(err)))
    base_mae = float(np.mean(np.abs(base_err)))
    skill = ((base_mae - mae) / max(base_mae, 1e-6)) * 100.0
    return {
        "status": "available",
        "evaluated_points": int(err.size),
        "mae_m": round(mae, 2),
        "rmse_m": round(float(np.sqrt(np.mean(err * err))), 2),
        "bias_m": round(float(np.mean(err)), 2),
        "baseline_mae_m": round(base_mae, 2),
        "skill_vs_baseline_pct": round(skill, 1),
        "coverage_90_pct": round((inside_90 / max(1, err.size)) * 100.0, 1),
    }


def _long_mask_dir(region: dict[str, Any]) -> Path | None:
    """1988-2026 post-monsoon masks the backtests and calibrations used (Jamuna pilots: jamuna_long_masks)."""
    root = region.get("bank_mask_root") or "jamuna_long_masks"
    d = settings.DATA_DIR / "reference" / str(root) / str(region.get("id"))
    return d if d.is_dir() else None


def _calibrated_scene_files(long_dir: Path) -> list[Path] | None:
    """One post-monsoon scene per season year, closest to 15 December (within 45 days), from the manifest:
    the selection rule of backtest_jamuna_long.read_scenes (its flicker QA rejected no scene after 2008)."""
    manifest = long_dir.parent / f"{long_dir.name}.json"
    if not manifest.is_file():
        return None
    import json
    from datetime import date
    best: dict[int, tuple[int, Path]] = {}
    for rec in json.loads(manifest.read_text(encoding="utf-8")).get("observations", []):
        if rec.get("season") != "post_monsoon":
            continue
        d, year = date.fromisoformat(rec["date"]), int(rec["year"])
        gap = abs((d - date(year, 12, 15)).days)
        path = long_dir / f"{rec['date']}_water.tif"
        if gap <= 45 and path.is_file() and (year not in best or gap < best[year][0]):
            best[year] = (gap, path)
    return [best[y][1] for y in sorted(best)]


def _position_to_wgs84(
    coordinates: list[list[float]],
    distance_m: float,
    transect_length_m: float,
) -> list[float]:
    lon0, lat0 = float(coordinates[0][0]), float(coordinates[0][1])
    lon1, lat1 = float(coordinates[1][0]), float(coordinates[1][1])
    mean_lon = (lon0 + lon1) / 2.0
    mean_lat = (lat0 + lat1) / 2.0
    zone = math.floor((mean_lon + 180.0) / 6.0) + 1
    epsg = (32600 if mean_lat >= 0 else 32700) + zone
    to_local = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    to_wgs84 = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
    x0, y0 = to_local.transform(lon0, lat0)
    x1, y1 = to_local.transform(lon1, lat1)
    frac = max(0.0, min(1.0, distance_m / max(transect_length_m, 1.0)))
    x = x0 + frac * (x1 - x0)
    y = y0 + frac * (y1 - y0)
    lon, lat = to_wgs84.transform(x, y)
    return [round(float(lon), 6), round(float(lat), 6)]



# Combined bank-risk score: P(edge retreats > 50 m by next post-monsoon). Logistic fitted on 1,780 cases
# (15 Jamuna / Meghna / Padma reaches, targets 2015-2026) in scripts/bank_risk_score.py; leave-one-reach-out
# AUC 0.785 and Brier 0.123, against 0.719 / 0.135 for the normal-band probability and 0.141 for the river
# base rate; reliable from 2 % to 44 % (docs/guides/bank-risk-score.md).
# v2 (scripts/bank_risk_extend.py): refitted on outer banks, braided banks and chars of 17 reaches incl. Rajshahi.
# Held-out by reach: AUC 0.814, Brier 0.131 vs base rate 0.157; calibrated per kind (bank / braided / char).
RISK_MODEL_V2 = {
    "coef": (0.00239, 0.67922, -0.08612, 0.76959, -0.50319, -0.50753, 0.10763, 0.43986),
    # log1p(max3), logit(unet_p), signed log1p(rate), log1p(mean yearly move), is_meghna, is_padma, is_braided, is_char
    "intercept": -4.24803,
}
# v3 (scripts/bank_protection_check.py): v2 + log1p(range of the last 4 yearly edges). Banks that have stopped (BWDB
# protection or natural) no longer inherit risk from how much they moved 10 years ago: on banks still within 30 m,
# v2 predicted 6.2 % vs 2.1 % observed and flagged 60 cases high (10 % retreated); v3 predicts 3.6 % and flags 5.
# Held-out by reach overall: Brier 0.1299 vs 0.1314, AUC 0.822 vs 0.814 (docs/guides/bank-protection.md).
RISK_MODEL = {
    "coef": (-0.01829, 0.60049, -0.08732, 0.28402, -0.44265, -0.48798, 0.02893, 0.41579, 0.55415),
    "intercept": -4.80572,
    "strip_m": 100.0,
    # Teesta (active-belt edges): own logistic, leave-one-block-out AUC 0.70, Brier 0.117 vs base rate 0.121 (weak);
    # adding the recent span made it worse there, so the Teesta keeps its v2 features
    "teesta": {"coef": (-0.01571, 0.31152, -0.27928, 0.49358, 0.0317, 1.36302), "intercept": -4.18784},
}
STOPPED_SPAN_M = 30.0   # last 4 yearly edges within this range: shown as "bank has stopped" on the map
RISK_RIVERS = ("jamuna", "meghna", "padma", "teesta")
RISK_DIR = settings.DATA_DIR / "reference" / "erosion_probability"


def recent_span(y: list[float] | np.ndarray) -> float | None:
    """Range of the last 4 yearly edge positions (needs >= 4 edges)."""
    y = list(y)
    return float(max(y[-4:]) - min(y[-4:])) if len(y) >= 4 else None


def combined_risk_probability(max3_m: float | None, unet_p: float, rate: float, mean_move: float, river: str,
                              braided: bool = False, char: bool = False, recent_span_m: float | None = None) -> float:
    """P(retreat > 50 m by next post-monsoon) from the fitted logistic (shared by forecasts and the bank-risk map).
    braided: the latest mask has several water/land edges on this transect; char: the edge of a char (island);
    recent_span_m: range of the last 4 yearly edges (v3; without it the v2 coefficients are used)."""
    up = min(max(unet_p, 1e-3), 1 - 1e-3)
    base = (math.log1p(max(0.0, max3_m or 0.0)), math.log(up / (1 - up)),
            math.copysign(math.log1p(abs(rate)), rate), math.log1p(max(0.0, mean_move)))
    if river == "teesta":
        m = RISK_MODEL["teesta"]
        x = base + (float(braided), float(char))
    else:
        x = base + (float(river == "meghna"), float(river == "padma"), float(braided), float(char))
        if recent_span_m is None:
            m = RISK_MODEL_V2
        else:
            m = RISK_MODEL
            x = x + (math.log1p(max(0.0, recent_span_m)),)
    z = m["intercept"] + sum(c * v for c, v in zip(m["coef"], x))
    return 1.0 / (1.0 + math.exp(-z))


def risk_level(p: float) -> str:
    return "very_high" if p >= 0.40 else "high" if p >= 0.22 else "moderate" if p >= 0.10 else "low"


def _unet_strip_probability(region_id: str, coordinates: list[list[float]], last_m: float, transect_len: float) -> float | None:
    """Max U-Net P(water next season) on land in the 100 m strip behind the last bank (landward = larger position)."""
    path = RISK_DIR / f"prob_{region_id}.tif"
    if not path.is_file():
        return None
    pts = [_position_to_wgs84(coordinates, min(transect_len, last_m + d), transect_len)
           for d in np.arange(0.0, RISK_MODEL["strip_m"] + 1.0, 10.0)]
    with rasterio.open(path) as src:
        tx = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
        xs, ys = tx.transform([p[0] for p in pts], [p[1] for p in pts])
        vals = [v for v in src.sample(list(zip(xs, ys)), indexes=[1, 2])]
    prob = np.array([v[0] for v in vals], dtype=float)
    water = np.array([v[1] for v in vals], dtype=float)
    ok = np.isfinite(prob)
    if not ok.any():
        return None
    land = ok & np.isfinite(water) & (water < 0.5)
    return float(prob[land].max() if land.any() else prob[ok].max())


def _combined_bank_risk(region: dict[str, Any], coordinates: list[list[float]], t: np.ndarray, y: np.ndarray,
                        recent_rate: float, max3_m: float | None, transect_len: float,
                        braided: bool = False) -> dict[str, Any]:
    river = region.get("river")
    if river not in RISK_RIVERS:
        return {"status": "not_available",
                "notice": "The combined risk score is fitted for the Jamuna, Meghna, Padma and Teesta only."}
    unet_p = _unet_strip_probability(str(region["id"]), coordinates, float(y[-1]), transect_len)
    if unet_p is None:
        return {"status": "not_available", "notice": "No 2D erosion-probability raster covers this transect."}
    by_year: dict[int, float] = {}
    for ti, yi in zip(t.tolist(), y.tolist()):
        by_year[int(math.floor(ti))] = float(yi)  # one edge per year, as in the backtest
    yrs = sorted(by_year)[-15:]
    moves = [abs(by_year[b] - by_year[a]) for a, b in zip(yrs, yrs[1:])]
    mean_move = float(np.mean(moves)) if moves else 0.0
    span = recent_span([by_year[k] for k in yrs])
    p = combined_risk_probability(max3_m, unet_p, recent_rate, mean_move, str(river), braided=braided,
                                  recent_span_m=span)
    level = risk_level(p)
    return {
        "status": "available",
        "p_retreat_gt50m_pct": round(100 * p, 1),
        "level": level,
        "inputs": {"max_3yr_retreat_m": max3_m, "unet_strip_probability": round(unet_p, 3),
                   "recent_rate_m_per_year": round(recent_rate, 1), "mean_yearly_move_m": round(mean_move, 1),
                   "recent_span_m": round(span, 1) if span is not None else None},
        "skill": ({"held_out_auc": 0.70, "brier": 0.117, "base_rate_brier": 0.121, "base_rate_pct": 14,
                   "weak": True, "reference": "docs/guides/bank-risk-v2.md"} if river == "teesta" else
                  {"held_out_auc": 0.822, "brier": 0.130, "base_rate_brier": 0.157, "top20_hit_rate_pct": 55,
                   "base_rate_pct": 21, "reference": "docs/guides/bank-protection.md"}),
        "braided": braided,
        "stopped": bool(span is not None and span <= STOPPED_SPAN_M and river != "teesta"),
        "note": ("Chance this bank retreats more than 50 m by next post-monsoon, combining the 2D U-Net, the largest "
                 "recent retreat, the recent rate and how much the bank usually moves. Calibrated on held-out reaches."),
    }


def forecast_transect(
    region: dict[str, Any],
    coordinates: list[list[float]],
    name: str | None = None,
) -> dict[str, Any]:
    """Run JRC + 2025-2026 live-anchored ensemble bank-shift forecast with backtesting."""
    measured = bank_shift.measure_region_transect(region["id"], region, coordinates, name or "Bank transect")
    transect_len = float(measured["transect_length_m"])

    monthly_pts = [
        item for item in (measured.get("monthly_observations") or [])
        if item.get("status") == "measured" and item.get("shoreline_position_m") is not None
    ]
    annual_pts = [
        item for item in (measured.get("observations") or [])
        if item.get("status") == "measured" and item.get("shoreline_position_m") is not None
    ]
    live_pts = _sample_recent_analyses_along_transect(region["id"], region, coordinates)
    ref_series = monthly_pts or annual_pts
    reference_m = float(ref_series[-1]["shoreline_position_m"]) if ref_series else None
    s2_multiyr_pts = _sample_multiyr_sentinel2_masks(region["id"], region, coordinates, reference_m=reference_m)

    # Calibrated series first: the bands, the method choice and the risk score were all fitted on one post-monsoon
    # edge per year from the long masks, counted only when the transect crosses exactly one clear edge. When this
    # transect gives >= 4 such edges in the last 15 years, forecast from that series alone (Sariakandi and Kazipur
    # used to mix in JRC monthly and Sentinel-2 seasonal edges, which the calibration never covered).
    long_dir = _long_mask_dir(region)
    calib_pts: list[dict[str, Any]] = []
    if long_dir is not None:
        calib_pts = _sample_multiyr_sentinel2_masks(region["id"], region, coordinates, mask_dir=long_dir,
                                                    source="post_monsoon_long_mask_strict",
                                                    min_year=datetime.now().year - 15,
                                                    files=_calibrated_scene_files(long_dir))
    # Fallback for transects with too few clear edges: the long masks with edge tracking.
    long_root = region.get("bank_mask_root")
    if (len(calib_pts) < 4 and long_root and len(s2_multiyr_pts) < 4 and not monthly_pts
            and len(annual_pts) < 4):
        long_dir = settings.DATA_DIR / "reference" / str(long_root) / region["id"]
        s2_multiyr_pts = _sample_multiyr_sentinel2_masks(region["id"], region, coordinates, mask_dir=long_dir,
                                                         source="landsat_sentinel2_post_monsoon", reference_m=reference_m,
                                                         midpoint_reference=reference_m is None,
                                                         min_year=datetime.now().year - 15)
    combined_recent: dict[str, dict[str, Any]] = {}
    for pt in s2_multiyr_pts + live_pts:
        combined_recent[pt["period"]] = pt
    all_s2_pts = sorted(combined_recent.values(), key=lambda x: x["year_float"])
    s2_recent_anchors = [p for p in all_s2_pts if p["year"] >= 2025]

    use_calib = len(calib_pts) >= 4
    use_monthly = not use_calib and len(monthly_pts) >= 10
    if use_calib:
        t_list = [float(p["year_float"]) for p in calib_pts]
        y_list = [float(p["shoreline_position_m"]) for p in calib_pts]
        basis = (f"Post-monsoon masks, one clear edge per year ({calib_pts[0]['year']}–{calib_pts[-1]['year']}), "
                 "the series the bands and risk score were calibrated on")
        last_period = str(calib_pts[-1].get("period") or "")
        seasonal = False
        half_life = 4.0
    elif use_monthly:
        t_list = [int(p["year"]) + (int(p["month"]) - 0.5) / 12.0 for p in monthly_pts]
        y_list = [float(p["shoreline_position_m"]) for p in monthly_pts]
        basis = "JRC v1.5 monthly (2022–2024)"
        last_period = str(monthly_pts[-1].get("period") or "")
        seasonal = True
        half_life = 2.0
    elif len(annual_pts) >= 4:
        t_list = [float(p["year"]) for p in annual_pts]
        y_list = [float(p["shoreline_position_m"]) for p in annual_pts]
        basis = "JRC annual (1984–2021)"
        last_period = str(annual_pts[-1].get("year") or "")
        seasonal = False
        half_life = 12.0
    elif len(all_s2_pts) >= 4:
        t_list = [float(p["year_float"]) for p in all_s2_pts]
        y_list = [float(p["shoreline_position_m"]) for p in all_s2_pts]
        src_name = ("Landsat + Sentinel-2 post-monsoon masks" if any(p.get("source") == "landsat_sentinel2_post_monsoon" for p in all_s2_pts)
                    else "Sentinel-2 10m seasonal")
        basis = f"{src_name} ({all_s2_pts[0]['year']}–{all_s2_pts[-1]['year']})"
        last_period = str(all_s2_pts[-1].get("period") or "")
        seasonal = len(all_s2_pts) >= 8
        half_life = 4.0
    else:
        return {
            "status": "insufficient_valid_edges",
            "region_id": region["id"],
            "model_mode": "half_trend_bank_forecast_v3",
            "valid_annual_edges": len(annual_pts),
            "valid_monthly_edges": len(monthly_pts),
            "live_satellite_anchor_count": len(s2_recent_anchors),
            "notice": (
                "At least 4 valid annual JRC edges, 10 valid monthly JRC edges, or 4 Sentinel-2 edges are required "
                "to fit a bank-shift forecast."
            ),
            "measured": measured,
        }

    # Anchor JRC series into 2025-2026 Sentinel-2 / SAR observations when available
    if not use_calib and (use_monthly or len(annual_pts) >= 4) and s2_recent_anchors:
        added_anchors = 0
        for lp in s2_recent_anchors:
            if lp["year_float"] > t_list[-1] + 0.02:
                t_list.append(float(lp["year_float"]))
                y_list.append(float(lp["shoreline_position_m"]))
                last_period = str(lp["period"])
                added_anchors += 1
        if added_anchors:
            basis = f"{basis} + {added_anchors} Sentinel 2025–2026 anchor(s)"
    anchor_count = 0 if use_calib else (len(s2_recent_anchors) if (use_monthly or len(annual_pts) >= 4) else len(all_s2_pts))

    t = np.asarray(t_list, dtype=np.float64)
    y = np.asarray(y_list, dtype=np.float64)

    # v3: the central estimate is the "half-trend" baseline (last edge + half the
    # recent median pairwise rate). In the Jamuna Dec-15 backtest the previous
    # ridge+Holt ensemble scored worse than half-trend at both pilots on the
    # cases where both could run (Sariakandi 55.0 vs 48.0 m MAE, n=3; Kazipur
    # 22.4 vs 8.6 m, n=6), and half-trend was never the worst baseline.
    # The ensemble is still computed and reported for comparison only.
    _, t_origin, sigma_legacy, legacy_rate = _ensemble_predict(
        t, y, np.array([t[-1]], dtype=np.float64), seasonal=seasonal, half_life=half_life
    )
    legacy_backtest = _walk_forward_backtest(t, y, seasonal=seasonal, half_life=half_life)
    # The backtest validated the rate on one-per-season edges; prefer dry-season composites, then Sentinel-2.
    recent_rate, rate_basis = 0.0, "too few recent edges; no-change"
    comp_pts: list[dict[str, Any]] = []
    if use_calib:  # rate from the calibrated series itself, as in the band / risk backtests
        recent_rate, rate_basis = _recent_median_rate(t, y)
        rate_basis = f"post-monsoon masks: {rate_basis}"
    elif USE_COMPOSITE_BANKLINES:
        comp_dir = settings.DATA_DIR / "reference" / "jamuna_long_masks" / f"{region['id']}_seasonal"
        if comp_dir.is_dir():
            comp_pts = _sample_multiyr_sentinel2_masks(region["id"], region, coordinates, mask_dir=comp_dir,
                                                       source="landsat_dry_season_composite", reference_m=reference_m)
    if len(comp_pts) >= RATE_MIN_POINTS:
        t_c = np.asarray([float(p["year_float"]) for p in comp_pts], dtype=np.float64)
        y_c = np.asarray([float(p["shoreline_position_m"]) for p in comp_pts], dtype=np.float64)
        recent_rate, rate_basis = _recent_median_rate(t_c, y_c)
        rate_basis = f"dry-season composites: {rate_basis}"
    if not use_calib and rate_basis.endswith("no-change") and len(all_s2_pts) >= RATE_MIN_POINTS:
        t_s2 = np.asarray([float(p["year_float"]) for p in all_s2_pts], dtype=np.float64)
        y_s2 = np.asarray([float(p["shoreline_position_m"]) for p in all_s2_pts], dtype=np.float64)
        recent_rate, rate_basis = _recent_median_rate(t_s2, y_s2)
        rate_basis = f"Sentinel-2 seasonal: {rate_basis}"
    if rate_basis.endswith("no-change"):
        recent_rate, rate_basis = _recent_median_rate(t, y)
    method = str(region.get("bank_forecast_method", "no_change" if region.get("river") == "jamuna" else "half_trend"))
    central_rate = HALF_TREND_FACTOR * recent_rate if method == "half_trend" else 0.0
    backtest = _half_trend_backtest(t, y)
    sigma_eff = float(backtest["rmse_m"]) if backtest.get("rmse_m") else max(sigma_legacy, 15.0)
    if method == "no_change":
        # band from this transect's own year-to-year moves (what a no-change forecast gets wrong)
        steps = [abs(b - a) for (ta, a), (tb, b) in zip(zip(t, y), zip(t[1:], y[1:])) if 0.6 <= tb - ta <= 1.6]
        if len(steps) >= 3:
            # robust spread: 1.4826 x median absolute move, so one mis-tracked year doesn't blow up the band
            sigma_eff = max(15.0, 1.4826 * float(np.median(steps)))
    sigma_eff = max(sigma_eff, 15.0)
    # per-river floor so the 90% band (1.645 sigma) is never narrower than the backtested minimum half-width
    # long masks exist but this transect rarely has one clear edge (braided bank): tracked series, wider bands
    braided_series = long_dir is not None and not use_calib
    z90, z50 = (settings.BANK_BAND_Z_KIND["braided"] if braided_series
                else region.get("bank_band_z") or (BAND_Z90, BAND_Z50))
    band_floor = region.get("bank_band_floor_m")
    if band_floor:
        sigma_eff = max(sigma_eff, float(band_floor) / float(z90))
    t_origin = float(t[-1])
    last_observed_m = float(y[-1])
    regime_shift = _detect_regime_shift(t, y, recent_rate)
    recent_activity_risk = _recent_max_retreat_risk(t, y)
    try:
        combined_risk = _combined_bank_risk(region, coordinates, t, y, recent_rate,
                                            recent_activity_risk.get("max_3yr_retreat_m"), transect_len,
                                            braided=braided_series)
    except Exception as exc:  # optional layer: never break the forecast
        combined_risk = {"status": "error", "notice": type(exc).__name__}
    # Hydro/soil multiplier is reported as context only: its factors were never fitted or backtested.
    monsoon_cov = _monsoon_covariate(region)

    horizons_spec = [
        ("90_days", "90 days", 0.25),
        ("1_year", "1 year", 1.0),
        ("3_years", "3 years", 3.0),
    ]
    horizons: list[dict[str, Any]] = []
    for key, label, dt_years in horizons_spec:
        pred_raw = last_observed_m + central_rate * dt_years
        pred_clamped = max(0.0, min(transect_len, pred_raw))

        scale = math.sqrt(max(dt_years, 0.25))
        sigma_h = sigma_eff * scale
        half_50 = float(z50) * sigma_h
        half_90 = float(z90) * sigma_h
        low_90 = max(0.0, pred_clamped - half_90)
        high_90 = min(transect_len, pred_clamped + half_90)
        low_50 = max(0.0, pred_clamped - half_50)
        high_50 = min(transect_len, pred_clamped + half_50)
        delta_m = pred_clamped - last_observed_m

        # Collapse exceedance probabilities (positive shift = bank cut toward land)
        p_gt_25 = round((1.0 - _norm_cdf((25.0 - delta_m) / max(sigma_h, 1.0))) * 100.0, 1)
        p_gt_50 = round((1.0 - _norm_cdf((50.0 - delta_m) / max(sigma_h, 1.0))) * 100.0, 1)
        p_gt_100 = round((1.0 - _norm_cdf((100.0 - delta_m) / max(sigma_h, 1.0))) * 100.0, 1)

        pred_point = _position_to_wgs84(coordinates, pred_clamped, transect_len)
        last_point = _position_to_wgs84(coordinates, last_observed_m, transect_len)
        try:
            from . import exposure as _exposure
            horizon_exposure = _exposure.compute_transect_erosion_exposure(
                coordinates, last_point, pred_point, corridor_width_m=220.0
            )
        except Exception:
            horizon_exposure = None

        horizons.append({
            "horizon": key,
            "label": label,
            "horizon_years": dt_years,
            "predicted_position_m": round(pred_clamped, 1),
            "projected_shift_m": round(delta_m, 1),
            "direction": "retreat_toward_land" if delta_m > 5 else ("accretion_toward_water" if delta_m < -5 else "near_stationary"),
            "band_50_m": [round(low_50, 1), round(high_50, 1)],
            "band_90_m": [round(low_90, 1), round(high_90, 1)],
            "prob_retreat_gt_25m_pct": p_gt_25,
            "prob_retreat_gt_50m_pct": p_gt_50,
            "prob_retreat_gt_100m_pct": p_gt_100,
            "predicted_point_wgs84": pred_point,
            "band_90_segment_wgs84": [
                _position_to_wgs84(coordinates, low_90, transect_len),
                _position_to_wgs84(coordinates, high_90, transect_len),
            ],
            "exposure": horizon_exposure,
        })

    try:
        from . import radar_bankline
        if region.get("bank_edge") == "active_belt":  # radar tracks water, not the sand-belt edge
            radar_update = {"status": "not_applicable",
                            "notice": "Radar bankline tracks the water edge; this river's forecast uses the active-belt edge."}
        else:
            radar_update = radar_bankline.update_for_transect(region, coordinates, last_observed_m, t_origin)
    except Exception as exc:  # never let the optional radar update break the forecast
        radar_update = {"status": "error", "notice": type(exc).__name__}
    if radar_update.get("status") == "available":
        radar_update["point_wgs84"] = _position_to_wgs84(coordinates, float(radar_update["position_m"]), transect_len)

    return {
        "status": "available",
        "region_id": region["id"],
        "model_mode": "half_trend_bank_forecast_v3" if method == "half_trend" else "no_change_bank_forecast_v1",
        "forecast_method": method,
        "method_reference": ("docs/guides/erosion-other-rivers.md" if region.get("bank_mask_root")
                             else "docs/guides/jamuna-long-backtest.md"),
        "radar_november_update": radar_update,
        "model_description": (
            ("Half-trend baseline: last observed edge + 0.5 × recent median pairwise rate "
             f"({rate_basis}); selected by the bankline backtests for this river")
            if method == "half_trend" else
            region.get("bank_forecast_note") or
            ("No-change forecast with a band from this transect's own year-to-year moves: on this reach extrapolating "
             f"the recent rate ({round(recent_rate, 1)} m/yr) was 17% worse than no change in the 1988-2026 backtest")
        ),
        "basis_series": basis,
        "live_satellite_anchor_count": anchor_count,
        "last_observed_period": last_period,
        "last_observed_position_m": round(last_observed_m, 1),
        "last_observed_point_wgs84": _position_to_wgs84(coordinates, last_observed_m, transect_len),
        "fitted_trend_m_per_year": round(central_rate, 2),
        "recent_median_rate_m_per_year": round(recent_rate, 2),
        "regime_shift": regime_shift,
        "recent_activity_risk": recent_activity_risk,
        "combined_risk": combined_risk,
        "residual_std_m": round(sigma_eff, 1),
        "backtest": backtest,
        "legacy_ensemble": {
            "note": "Previous ridge + damped-Holt ensemble, kept for comparison; not used for the forecast.",
            "fitted_rate_m_per_year": round(legacy_rate, 2),
            "backtest": legacy_backtest,
        },
        "monsoon_covariate": {**monsoon_cov, "applied_to_forecast": False,
                              "note": "Context only: multiplier factors are unfitted and were removed from the forecast in v3."},
        "evaluation_reference": "docs/guides/jamuna-bankline-backtest.md",
        "horizons": horizons,
        "transect_length_m": round(transect_len, 1),
        "coordinates_wgs84": coordinates,
        "caveat": (
            f"Statistical screening forecast from observed JRC & Sentinel water edges ({method.replace('_', '-')} baseline). "
            "Bands reflect historical bank movement and model uncertainty. Positive shift moves toward the land-side "
            "endpoint. Satellite water edges are not surveyed banklines; not an official BWDB forecast."
        ),
        "measured": measured,
    }
