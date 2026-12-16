"""Verify flood_exceedance_ne_rain_v1 on real archived Open-Meteo forecasts (2024-2026).

Compares deployed models (NO retraining, frozen 1997-2024 RP2 and model weights):
  1. flood_exceedance_v2.json         (no forecast rain baseline)
  2. flood_exceedance_ne_rain_v1.json (with REAL archived Open-Meteo rain forecasts)
  3. flood_exceedance_ne_rain_v1.json (with ERA5 actual future rain: perfect-rain upper bound)

Also measures Open-Meteo's actual forecast rain error vs ERA5 across 1d, 3d, 7d leads and
compares against the simulated lognormal(sigma=0.7) assumption used during training.

Outputs:
  .data/research/flash_flood_rain/archived_forecasts_2024_2026/summary.json
  docs/guides/flash-flood-rain-archived-check.md
"""
from __future__ import annotations

import json
import math
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import httpx
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import flood_forecast as ff, settings  # noqa: E402
import evaluate_flood_daily as efd  # noqa: E402
import evaluate_flash_flood_rain as effr  # noqa: E402

PREV_RUNS_URL = "https://previous-runs-api.open-meteo.com/v1/forecast"
OUT_DIR = effr.OUT_DIR / "archived_forecasts_2024_2026"
CACHE_DIR = OUT_DIR / "cache"
REPORT_MD = ROOT / "docs" / "guides" / "flash-flood-rain-archived-check.md"

START_EXT = "2024-01-01"
END_EXT = date.today().isoformat()
CHUNK_RANGES = [
    ("2024-01-01", "2024-12-31"),
    ("2025-01-01", "2025-12-31"),
    ("2026-01-01", END_EXT),
]

SITES = effr.SITES
HILL_POINTS = effr.HILL_POINTS
LEADS = (1, 3, 7)


def _get_json(url: str, params: dict[str, Any], attempts: int = 5) -> dict[str, Any]:
    last: Exception | None = None
    for attempt in range(attempts):
        try:
            with httpx.Client(timeout=30.0) as client:
                r = client.get(url, params=params)
                r.raise_for_status()
                return r.json()
        except Exception as exc:
            last = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Request failed for {url}: {last}")


def _cached_json(name: str, fetcher) -> Any:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = CACHE_DIR / f"{name}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    data = fetcher()
    path.write_text(json.dumps(data), encoding="utf-8")
    time.sleep(0.3)
    return data


def fetch_glofas_extended(cell_id: str, lat: float, lon: float) -> tuple[dict[str, float], float, float]:
    """Load 1997-2024 reanalysis from raw cache + extend through 2026 via Open-Meteo Flood API.

    Returns (merged_series, rp2_1997_2024, premonsoon_rp2_1997_2024).
    RP2 thresholds are strictly frozen to 1997-2024 (zero future leakage).
    """
    raw_series, meta = efd._glofas_series(cell_id, lat, lon)
    am = efd._annual_max(raw_series)
    rp2 = float(np.percentile(list(am.values()), 50))
    pm_am: dict[int, float] = {}
    for d, v in raw_series.items():
        if int(d[5:7]) in (3, 4, 5):
            y = int(d[:4])
            pm_am[y] = max(pm_am.get(y, 0.0), v)
    pm_rp2 = float(np.median(list(pm_am.values())))

    s_lat = float(meta["snapped_lat"])
    s_lon = float(meta["snapped_lon"])

    def _fetch() -> dict[str, float]:
        merged: dict[str, float] = {}
        for s_dt, e_dt in CHUNK_RANGES:
            d = _get_json(
                ff.FLOOD_API_URL,
                {
                    "latitude": round(s_lat, 4),
                    "longitude": round(s_lon, 4),
                    "daily": "river_discharge",
                    "start_date": s_dt,
                    "end_date": e_dt,
                },
            )
            daily = d.get("daily") or {}
            for t, v in zip(daily.get("time") or [], daily.get("river_discharge") or []):
                if v is not None and math.isfinite(float(v)):
                    merged[str(t)] = float(v)
        return merged

    ext = _cached_json(f"glofas_ext_{cell_id}", _fetch)
    merged = dict(raw_series)
    for d, v in ext.items():
        if d > "2024-12-31":
            merged[d] = v
    return merged, rp2, pm_rp2


def fetch_era5_extended(name: str, lat: float, lon: float) -> dict[str, float]:
    """Load 1997-2024 ERA5 from raw cache + extend through 2026."""
    raw = efd._era5_series(name, lat, lon)

    def _fetch() -> dict[str, float]:
        merged: dict[str, float] = {}
        for s_dt, e_dt in CHUNK_RANGES:
            d = _get_json(
                efd.ERA5_ARCHIVE_URL,
                {
                    "latitude": round(lat, 4),
                    "longitude": round(lon, 4),
                    "daily": "precipitation_sum",
                    "start_date": s_dt,
                    "end_date": e_dt,
                    "timezone": "UTC",
                },
            )
            daily = d.get("daily") or {}
            for t, v in zip(daily.get("time") or [], daily.get("precipitation_sum") or []):
                if v is not None and math.isfinite(float(v)):
                    merged[str(t)] = max(0.0, float(v))
        return merged

    ext = _cached_json(f"era5_ext_{name}", _fetch)
    merged = dict(raw)
    for d, v in ext.items():
        if d > "2024-12-31":
            merged[d] = v
    return merged


def _date_chunks(start_iso: str, end_iso: str, step_days: int = 90) -> list[tuple[str, str]]:
    chunks: list[tuple[str, str]] = []
    cur = date.fromisoformat(start_iso)
    end_d = date.fromisoformat(end_iso)
    while cur <= end_d:
        nxt = min(end_d, cur + timedelta(days=step_days - 1))
        chunks.append((cur.isoformat(), nxt.isoformat()))
        cur = nxt + timedelta(days=1)
    return chunks


def fetch_prev_runs_daily(name: str, lat: float, lon: float) -> dict[str, dict[int, float]]:
    """Fetch Open-Meteo Previous Runs hourly precipitation and aggregate to UTC daily totals per lead offset k (0..7).

    Returns {date_iso: {k: rain_mm}} where k=1 means precipitation_previous_day1 on that target date
    (i.e. 1-day-ahead forecast issued on date - 1). Requires >= 20 valid hours to treat a day as complete.
    """
    hourly_vars = ["precipitation"] + [f"precipitation_previous_day{k}" for k in range(1, 8)]

    def _fetch() -> dict[str, dict[str, float]]:
        by_day: dict[str, dict[str, list[float]]] = {}
        chunks = _date_chunks("2024-01-18", END_EXT, step_days=60)
        chunk_dir = CACHE_DIR / "chunks"
        chunk_dir.mkdir(parents=True, exist_ok=True)
        for idx_c, (s_dt, e_dt) in enumerate(chunks, 1):
            cpath = chunk_dir / f"prev_{name}_{s_dt}_{e_dt}.json"
            if cpath.exists():
                payload = json.loads(cpath.read_text(encoding="utf-8"))
            else:
                print(f"  [prev_runs] {name} chunk {idx_c}/{len(chunks)} ({s_dt}..{e_dt})", flush=True)
                payload = _get_json(
                    PREV_RUNS_URL,
                    {
                        "latitude": round(lat, 4),
                        "longitude": round(lon, 4),
                        "hourly": ",".join(hourly_vars),
                        "start_date": s_dt,
                        "end_date": e_dt,
                        "timezone": "UTC",
                    },
                )
                cpath.write_text(json.dumps(payload), encoding="utf-8")
                time.sleep(0.1)
            hourly = payload.get("hourly") or {}
            times = hourly.get("time") or []
            for k_idx, var in enumerate(hourly_vars):
                vals = hourly.get(var) or []
                for ts, val in zip(times, vals):
                    if val is None or not math.isfinite(float(val)):
                        continue
                    day_iso = str(ts)[:10]
                    by_day.setdefault(day_iso, {}).setdefault(str(k_idx), []).append(max(0.0, float(val)))
        out: dict[str, dict[str, float]] = {}
        for day_iso, dmap in sorted(by_day.items()):
            day_res: dict[str, float] = {}
            for k_str, arr in dmap.items():
                if len(arr) >= 20:
                    day_res[k_str] = round(float(sum(arr)), 3)
            if day_res:
                out[day_iso] = day_res
        return out

    raw = _cached_json(f"prev_runs_daily_{name}", _fetch)
    return {d: {int(k): float(v) for k, v in kmap.items()} for d, kmap in raw.items()}


def _score_model_weights(
    model: dict[str, Any],
    feats: dict[str, float],
    lead: int,
    head_override: dict[str, Any] | None = None,
) -> float:
    """Exact inference match with canalwatchai/flood_forecast.py (_state_outlook)."""
    src = head_override or model
    lead_key = f"{lead}d"
    coef = src["leads"][lead_key]
    mean = coef.get("feature_mean") or model.get("feature_mean")
    std = coef.get("feature_std") or model.get("feature_std")
    z = float(coef["intercept"])
    for f in model["features"]:
        z += float(coef["weights"][f]) * (feats[f] - float(mean[f])) / (float(std[f]) or 1.0)
    platt = (src.get("platt") or {}).get(lead_key)
    if platt:
        p_raw = 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))
        p_raw = min(max(p_raw, 1e-6), 1.0 - 1e-6)
        z = float(platt["a"]) * math.log(p_raw / (1.0 - p_raw)) + float(platt["b"])
    return 1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, z))))


def _roc_auc_ci(p: np.ndarray, y: np.ndarray) -> dict[str, Any]:
    auc = efd._auc(p, y)
    return {
        "n": int(len(y)),
        "events": int(y.sum()),
        "auc": round(float(auc), 4) if auc is not None else None,
    }


def _eval_subset(
    rows: list[dict[str, Any]],
    mask: np.ndarray,
    lead: int,
    p_v2: np.ndarray,
    p_fc: np.ndarray,
    p_act: np.ndarray,
    y: np.ndarray,
    thr_v2: float,
    thr_ne: float,
) -> dict[str, Any]:
    if not mask.any():
        return {"n": 0, "events": 0}
    ym = y[mask]
    clim = float(ym.mean())
    bc = efd._brier(np.full(int(mask.sum()), clim), ym)

    def _blk(pm: np.ndarray, thr: float) -> dict[str, Any]:
        bs = efd._brier(pm, ym)
        cont = efd._contingency(pm >= thr, ym.astype(bool))
        auc = efd._auc(pm, ym)
        return {
            "auc": round(float(auc), 4) if auc is not None else None,
            "brier_skill": round(float(1.0 - bs / bc), 4) if bc > 0 else None,
            "csi": cont["csi"],
            "hit_rate": cont["hit_rate"],
            "false_alarm_ratio": cont["false_alarm_ratio"],
            "hits": cont["hits"],
            "misses": cont["misses"],
            "false_alarms": cont["false_alarms"],
        }

    return {
        "n": int(mask.sum()),
        "events": int(ym.sum()),
        "v2_norain": _blk(p_v2[mask], thr_v2),
        "ne_rain_real_forecast": _blk(p_fc[mask], thr_ne),
        "ne_rain_actual_era5": _blk(p_act[mask], thr_ne),
    }


def main() -> None:
    v2_model = json.loads((settings.DATA_DIR / "models" / "flood_exceedance_v2.json").read_text(encoding="utf-8"))
    ne_model = json.loads((settings.DATA_DIR / "models" / "flood_exceedance_ne_rain_v1.json").read_text(encoding="utf-8"))

    # Fetch extended GloFAS and ERA5 + Previous Runs forecasts
    glofas: dict[str, tuple[dict[str, float], float, float]] = {}
    for sid, cfg in SITES.items():
        glofas[sid] = fetch_glofas_extended(sid, cfg["lat"], cfg["lon"])
        up_id = cfg["up_id"]
        if up_id not in glofas:
            glofas[up_id] = fetch_glofas_extended(up_id, cfg["up_lat"], cfg["up_lon"])
        up2_id = cfg["up2_id"]
        if up2_id not in glofas:
            glofas[up2_id] = fetch_glofas_extended(up2_id, cfg["up2_lat"], cfg["up2_lon"])

    era5: dict[str, dict[str, float]] = {}
    prev_runs: dict[str, dict[str, dict[int, float]]] = {}
    for sid, cfg in SITES.items():
        era5[sid] = fetch_era5_extended(sid, cfg["lat"], cfg["lon"])
        prev_runs[sid] = fetch_prev_runs_daily(sid, cfg["lat"], cfg["lon"])
    for hname, (hlat, hlon) in HILL_POINTS.items():
        era5[hname] = fetch_era5_extended(hname, hlat, hlon)
        prev_runs[hname] = fetch_prev_runs_daily(hname, hlat, hlon)

    u_name, u_lat, u_lon = ff._select_upstream_station(SITES["sunamganj_surma"]["lat"], SITES["sunamganj_surma"]["lon"])
    up_rain_key = f"up_{u_name.split('/')[0].strip().lower()}"
    up_rain_era5 = fetch_era5_extended(up_rain_key, u_lat, u_lon)

    all_days = efd._days("1997-01-01", END_EXT)
    day_idx = {d: i for i, d in enumerate(all_days)}

    # Build causal API series from 1997 so 2024-01-01 starts with exact soil wetness history
    api_series: dict[str, dict[str, float]] = {}
    for sid in SITES:
        r_map = era5[sid]
        api = 0.0
        s_map: dict[str, float] = {}
        for d in all_days:
            api = 0.85 * api + r_map.get(d, 0.0)
            s_map[d] = api
        api_series[sid] = s_map

    # 1. Measure empirical rain forecast error (2024-01-25..END_EXT)
    rain_error_stats: dict[str, Any] = {}
    for pt_key in (*SITES.keys(), *HILL_POINTS.keys()):
        rain_error_stats[pt_key] = {}
        pr = prev_runs[pt_key]
        er = era5[pt_key]
        for lead in LEADS:
            fc_vals, act_vals, log_ratios = [], [], []
            for d in all_days:
                if d < "2024-01-25":
                    continue
                i = day_idx[d]
                if i + lead >= len(all_days):
                    continue
                nxt = all_days[i + 1 : i + 1 + lead]
                if any(k_idx not in pr.get(nxt[k_idx - 1], {}) or nxt[k_idx - 1] not in er for k_idx in range(1, lead + 1)):
                    continue
                fc_sum = sum(pr[nxt[k_idx - 1]][k_idx] for k_idx in range(1, lead + 1))
                act_sum = sum(er[nxt[k_idx - 1]] for k_idx in range(1, lead + 1))
                fc_vals.append(fc_sum)
                act_vals.append(act_sum)
                if act_sum >= 5.0 or fc_sum >= 5.0:
                    log_ratios.append(math.log((fc_sum + 1.0) / (act_sum + 1.0)))
            fc_arr = np.asarray(fc_vals, dtype=np.float64)
            act_arr = np.asarray(act_vals, dtype=np.float64)
            lr_arr = np.asarray(log_ratios, dtype=np.float64)
            rain_error_stats[pt_key][f"{lead}d"] = {
                "n_days": int(len(fc_arr)),
                "mean_actual_mm": round(float(act_arr.mean()), 2) if len(act_arr) else None,
                "mean_forecast_mm": round(float(fc_arr.mean()), 2) if len(fc_arr) else None,
                "bias_ratio": round(float(fc_arr.sum() / max(act_arr.sum(), 1e-6)), 3) if len(act_arr) else None,
                "mae_mm": round(float(np.abs(fc_arr - act_arr).mean()), 2) if len(act_arr) else None,
                "pearson_r": round(float(np.corrcoef(fc_arr, act_arr)[0, 1]), 3) if len(fc_arr) > 2 else None,
                "pearson_log1p_r": round(float(np.corrcoef(np.log1p(fc_arr), np.log1p(act_arr))[0, 1]), 3) if len(fc_arr) > 2 else None,
                "wet_days_n": int(len(lr_arr)),
                "log_ratio_mean": round(float(lr_arr.mean()), 3) if len(lr_arr) else None,
                "log_ratio_std_vs_0p70": round(float(lr_arr.std()), 3) if len(lr_arr) else None,
            }

    # 2. Build daily evaluation rows for 2024-01-25 .. END_EXT - 7
    rows: list[dict[str, Any]] = []
    for sid, cfg in SITES.items():
        q, rp2, pm_rp2 = glofas[sid]
        up_q, up_rp2, _ = glofas[cfg["up_id"]]
        up2_q, up2_rp2, _ = glofas[cfg["up2_id"]]
        for d in all_days:
            if d < "2024-01-25":
                continue
            i = day_idx[d]
            if i + max(LEADS) >= len(all_days):
                continue
            qt = q.get(d)
            q3 = q.get(all_days[i - 3])
            q7 = q.get(all_days[i - 7])
            up_t = up_q.get(d)
            up_3 = up_q.get(all_days[i - 3])
            up2_t = up2_q.get(d)
            up2_3 = up2_q.get(all_days[i - 3])
            up2_7 = up2_q.get(all_days[i - 7])
            if any(v is None for v in (qt, q3, q7, up_t, up_3, up2_t, up2_3, up2_7)):
                continue
            fut_q = [q.get(all_days[i + k]) for k in range(1, max(LEADS) + 1)]
            if any(v is None for v in fut_q):
                continue

            # Ensure complete archived forecasts & ERA5 for all 3 rain points over 1..7d
            nxt7 = all_days[i + 1 : i + 8]
            missing_rain = False
            for pt_key in (sid, *HILL_POINTS.keys()):
                pr = prev_runs[pt_key]
                er = era5[pt_key]
                if any(k_idx not in pr.get(nxt7[k_idx - 1], {}) or nxt7[k_idx - 1] not in er for k_idx in range(1, 8)):
                    missing_rain = True
                    break
            if missing_rain:
                continue

            rain7_up = sum(up_rain_era5.get(all_days[j], 0.0) for j in range(i - 6, i + 1))
            base_feats = {
                "log_q_over_rp2": math.log(max(float(qt), 1e-3) / rp2),
                "dlog_q_3d": math.log(max(float(qt), 1e-3) / max(float(q3), 1e-3)),
                "dlog_q_7d": math.log(max(float(qt), 1e-3) / max(float(q7), 1e-3)),
                "log_up_q_over_rp2": math.log(max(float(up_t), 1e-3) / up_rp2),
                "dlog_up_q_3d": math.log(max(float(up_t), 1e-3) / max(float(up_3), 1e-3)),
                "api_local_100mm": api_series[sid][d] / 100.0,
                "rain7_up_100mm": rain7_up / 100.0,
                "monsoon": 1.0 if int(d[5:7]) in efd.MONSOON_MONTHS else 0.0,
                "premonsoon": 1.0 if effr._is_premonsoon(d) else 0.0,
                "log_up2_q_over_rp2": math.log(max(float(up2_t), 1e-3) / up2_rp2),
                "dlog_up2_q_3d": math.log(max(float(up2_t), 1e-3) / max(float(up2_3), 1e-3)),
                "dlog_up2_q_7d": math.log(max(float(up2_t), 1e-3) / max(float(up2_7), 1e-3)),
            }

            row: dict[str, Any] = {
                "site": sid,
                "date": d,
                "year": int(d[:4]),
                "premonsoon": effr._is_premonsoon(d),
                "exceed_now": float(qt) >= rp2,
                "exceed_pm_now": float(qt) >= pm_rp2,
            }
            for lead in LEADS:
                fc_feats = dict(base_feats)
                act_feats = dict(base_feats)
                for feat_suffix, pt_key in (("local", sid), ("cherrapunji", "cherrapunji"), ("barak_hills", "barak_hills")):
                    fc_sum = sum(prev_runs[pt_key][all_days[i + k]][k] for k in range(1, lead + 1))
                    act_sum = sum(era5[pt_key][all_days[i + k]] for k in range(1, lead + 1))
                    fc_feats[f"rain_next_{feat_suffix}_log1p"] = math.log1p(fc_sum)
                    act_feats[f"rain_next_{feat_suffix}_log1p"] = math.log1p(act_sum)

                row[f"y_{lead}d"] = max(float(v) for v in fut_q[:lead]) >= rp2
                row[f"ypm_{lead}d"] = max(float(v) for v in fut_q[:lead]) >= pm_rp2
                row[f"p_v2_{lead}d"] = _score_model_weights(v2_model, base_feats, lead)
                row[f"p_fc_{lead}d"] = _score_model_weights(ne_model, fc_feats, lead)
                row[f"p_act_{lead}d"] = _score_model_weights(ne_model, act_feats, lead)
                pm_head = ne_model.get("premonsoon_head")
                if pm_head:
                    row[f"p_pm_fc_{lead}d"] = _score_model_weights(ne_model, fc_feats, lead, head_override=pm_head)
                    row[f"p_pm_act_{lead}d"] = _score_model_weights(ne_model, act_feats, lead, head_override=pm_head)
            rows.append(row)

    years = np.asarray([r["year"] for r in rows])
    pre = np.asarray([r["premonsoon"] for r in rows], dtype=bool)
    below = ~np.asarray([r["exceed_now"] for r in rows], dtype=bool)
    below_pm = ~np.asarray([r["exceed_pm_now"] for r in rows], dtype=bool)
    sites_arr = np.asarray([r["site"] for r in rows])

    windows = {
        "strict_oos_2025_2026": years >= 2025,
        "full_archived_2024_2026": np.ones(len(rows), dtype=bool),
        "year_2024": years == 2024,
        "year_2025": years == 2025,
        "year_2026": years == 2026,
    }
    regimes = {
        "all_days": np.ones(len(rows), dtype=bool),
        "onset_all_days": below,
        "premonsoon": pre,
        "premonsoon_onset": pre & below,
    }

    scoring: dict[str, Any] = {}
    for wname, wmask in windows.items():
        scoring[wname] = {}
        for lead in LEADS:
            y = np.asarray([r[f"y_{lead}d"] for r in rows], dtype=np.float64)
            ypm = np.asarray([r[f"ypm_{lead}d"] for r in rows], dtype=np.float64)
            p_v2 = np.asarray([r[f"p_v2_{lead}d"] for r in rows], dtype=np.float64)
            p_fc = np.asarray([r[f"p_fc_{lead}d"] for r in rows], dtype=np.float64)
            p_act = np.asarray([r[f"p_act_{lead}d"] for r in rows], dtype=np.float64)
            thr_v2 = float((v2_model.get("decision_threshold") or {}).get(f"{lead}d", 0.3))
            thr_ne = float((ne_model.get("decision_threshold") or {}).get(f"{lead}d", 0.3))
            pm_head = ne_model.get("premonsoon_head")
            thr_pm = float((pm_head or {}).get("decision_threshold", {}).get(f"{lead}d", 0.3))
            blk = {
                **{rname: _eval_subset(rows, wmask & rmask, lead, p_v2, p_fc, p_act, y, thr_v2, thr_ne)
                   for rname, rmask in regimes.items()},
                "premonsoon_rp2": _eval_subset(rows, wmask & pre, lead, p_v2, p_fc, p_act, ypm, thr_v2, thr_ne),
                "premonsoon_rp2_onset": _eval_subset(rows, wmask & pre & below_pm, lead, p_v2, p_fc, p_act, ypm, thr_v2, thr_ne),
            }
            if pm_head:
                p_pm_fc = np.asarray([r[f"p_pm_fc_{lead}d"] for r in rows], dtype=np.float64)
                p_pm_act = np.asarray([r[f"p_pm_act_{lead}d"] for r in rows], dtype=np.float64)
                blk["premonsoon_rp2_calibrated_head"] = _eval_subset(rows, wmask & pre, lead, p_v2, p_pm_fc, p_pm_act, ypm, thr_v2, thr_pm)
                blk["premonsoon_rp2_onset_calibrated_head"] = _eval_subset(rows, wmask & pre & below_pm, lead, p_v2, p_pm_fc, p_pm_act, ypm, thr_v2, thr_pm)
            scoring[wname][f"{lead}d"] = blk

    by_site_2025_2026: dict[str, Any] = {}
    for sid in SITES:
        smask = (sites_arr == sid) & (years >= 2025)
        by_site_2025_2026[sid] = {}
        for lead in LEADS:
            y = np.asarray([r[f"y_{lead}d"] for r in rows], dtype=np.float64)
            p_v2 = np.asarray([r[f"p_v2_{lead}d"] for r in rows], dtype=np.float64)
            p_fc = np.asarray([r[f"p_fc_{lead}d"] for r in rows], dtype=np.float64)
            p_act = np.asarray([r[f"p_act_{lead}d"] for r in rows], dtype=np.float64)
            thr_v2 = float((v2_model.get("decision_threshold") or {}).get(f"{lead}d", 0.3))
            thr_ne = float((ne_model.get("decision_threshold") or {}).get(f"{lead}d", 0.3))
            by_site_2025_2026[sid][f"{lead}d"] = {
                "all_days": _eval_subset(rows, smask, lead, p_v2, p_fc, p_act, y, thr_v2, thr_ne),
                "onset_all_days": _eval_subset(rows, smask & below, lead, p_v2, p_fc, p_act, y, thr_v2, thr_ne),
            }

    summary = {
        "date_range": {"start": rows[0]["date"], "end": rows[-1]["date"], "total_issue_days": len(rows)},
        "sites": list(SITES.keys()),
        "rp2_1997_2024_frozen": {sid: round(glofas[sid][1], 2) for sid in glofas},
        "empirical_rain_forecast_error_2024_2026": rain_error_stats,
        "scoring": scoring,
        "by_site_strict_oos_2025_2026": by_site_2025_2026,
    }
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    # Print concise summary to stdout
    print(f"Evaluated {len(rows)} site-days ({rows[0]['date']} .. {rows[-1]['date']})")
    for pt in ("sunamganj_surma", "cherrapunji", "barak_hills"):
        st3 = rain_error_stats[pt]["3d"]
        st7 = rain_error_stats[pt]["7d"]
        print(f"  Rain {pt:16s} | 3d r={st3['pearson_log1p_r']} bias={st3['bias_ratio']} std_log={st3['log_ratio_std_vs_0p70']} | "
              f"7d r={st7['pearson_log1p_r']} bias={st7['bias_ratio']} std_log={st7['log_ratio_std_vs_0p70']}")
    for wname in ("strict_oos_2025_2026", "full_archived_2024_2026"):
        print(f"\n[{wname}]")
        for lead in LEADS:
            for rname in ("all_days", "onset_all_days", "premonsoon_rp2", "premonsoon_rp2_onset",
                          "premonsoon_rp2_calibrated_head", "premonsoon_rp2_onset_calibrated_head"):
                blk = scoring[wname][f"{lead}d"].get(rname)
                if not blk or blk["events"] == 0 or blk["n"] == blk["events"]:
                    if blk:
                        print(f"  {lead}d {rname:34s}: n={blk['n']} events={blk['events']} (insufficient contrast)")
                    continue
                print(
                    f"  {lead}d {rname:34s} (n={blk['n']}, ev={blk['events']}): "
                    f"AUC v2={blk['v2_norain']['auc']} -> real_fc={blk['ne_rain_real_forecast']['auc']} -> era5={blk['ne_rain_actual_era5']['auc']} | "
                    f"BSS v2={blk['v2_norain']['brier_skill']} -> real_fc={blk['ne_rain_real_forecast']['brier_skill']} | "
                    f"CSI={blk['ne_rain_real_forecast']['csi']} (hits={blk['ne_rain_real_forecast']['hits']}, fa={blk['ne_rain_real_forecast']['false_alarms']})"
                )


if __name__ == "__main__":
    main()
