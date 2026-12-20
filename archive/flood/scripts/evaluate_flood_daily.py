"""Daily 1997-2024 evaluation and calibration of the HydroLens flood model.

Replaces the 10-window hand-picked backtest with every issue day in the record.

Three questions are answered, all leave-one-year-out (LOYO: the test year is
excluded from return-period thresholds, climatology, and model fitting):

1. Tier calibration (same-day, discharge known): how often does each current
   composite-score tier coincide with GloFAS discharge >= the 2-year flood
   (RP2)?  This isolates whether the 0.5/0.3/0.2 weights and 35/60/80 tier
   cut-offs are calibrated, independent of forecast skill.
2. State-based exceedance forecast (no future information): from the river and
   rain state observed up to issue day t, what is P(discharge >= RP2 on any day
   in t+1..t+L)?  A LOYO logistic regression is compared with persistence and
   with the current composite score computed from the same issue-day state.
3. Writes calibrated coefficients to .data/models/flood_exceedance_v1.json for
   flood_forecast.py to use.

Data are GloFAS v4 reanalysis discharge (Open-Meteo Flood API) and ERA5 daily
precipitation (Open-Meteo archive).  This is reanalysis-vs-reanalysis: it is not
gauge verification and not an official FFWC/BWDB warning.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import flood_forecast as ff, settings  # noqa: E402

ERA5_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
START, END = "1997-01-01", "2024-12-31"
OUT_DIR = settings.DATA_DIR / "research" / "flood_daily"
RAW_DIR = OUT_DIR / "raw"
MODEL_PATH = settings.DATA_DIR / "models" / "flood_exceedance_v1.json"
REPORT_MD = ROOT / "docs" / "guides" / "flood-daily-evaluation.md"

# Each site: GloFAS main-channel probe point, upstream discharge probe point,
# local rain point and upstream rain point.  Upstream discharge points sit on
# the same river upstream of the site.
SITES: dict[str, dict[str, Any]] = {
    # up = near upstream (~1 day travel); up2 = far upstream in India (several days travel).
    "sariakandi": {"label": "Sariakandi · Jamuna", "lat": 24.86, "lon": 89.60,
                   "up_id": "bahadurabad_jamuna", "up_lat": 25.18, "up_lon": 89.70,
                   "up2_id": "pandu_brahmaputra", "up2_lat": 26.17, "up2_lon": 91.67},
    "kazipur": {"label": "Kazipur · Jamuna", "lat": 24.65, "lon": 89.70,
                "up_id": "bahadurabad_jamuna", "up_lat": 25.18, "up_lon": 89.70,
                "up2_id": "pandu_brahmaputra", "up2_lat": 26.17, "up2_lon": 91.67},
    "sunamganj_surma": {"label": "Sunamganj · Surma", "lat": 25.07, "lon": 91.40,
                        "up_id": "sylhet_surma", "up_lat": 24.90, "up_lon": 91.87,
                        "up2_id": "silchar_barak", "up2_lat": 24.82, "up2_lon": 92.80},
}
# Extra rivers for the "unseen river" test (--extra-sites).
EXTRA_SITES: dict[str, dict[str, Any]] = {
    "hardinge_ganges": {"label": "Hardinge Bridge · Ganges", "lat": 24.07, "lon": 89.03,
                        "up_id": "farakka_ganges", "up_lat": 24.80, "up_lon": 87.93,
                        "up2_id": "patna_ganges", "up2_lat": 25.62, "up2_lon": 85.15},
    "dalia_teesta": {"label": "Dalia · Teesta", "lat": 26.18, "lon": 89.00,
                     "up_id": "domohani_teesta", "up_lat": 26.56, "up_lon": 88.77,
                     "up2_id": "sevoke_teesta", "up2_lat": 26.89, "up2_lon": 88.47},
    "goalundo_padma": {"label": "Goalundo · Padma", "lat": 23.78, "lon": 89.78,
                       "up_id": "hardinge_ganges_up", "up_lat": 24.07, "up_lon": 89.03,
                       "up2_id": "bahadurabad_jamuna", "up2_lat": 25.18, "up2_lon": 89.70},
    "bhairab_meghna": {"label": "Bhairab · Meghna", "lat": 24.05, "lon": 90.98,
                       "up_id": "sherpur_kushiyara", "up_lat": 24.63, "up_lon": 91.68,
                       "up2_id": "silchar_barak", "up2_lat": 24.82, "up2_lon": 92.80},
}

LEADS = (1, 3, 7)
MONSOON_MONTHS = {6, 7, 8, 9, 10}
FEATURES = [
    "log_q_over_rp2",       # river state relative to the local 2-year flood
    "dlog_q_3d",            # 3-day rise/fall
    "dlog_q_7d",            # 7-day rise/fall
    "log_up_q_over_rp2",    # upstream river state
    "dlog_up_q_3d",         # upstream 3-day rise
    "api_local_100mm",      # antecedent precipitation index, local
    "rain7_up_100mm",       # past 7-day upstream rain
    "monsoon",              # Jun-Oct indicator
]
# v2 adds the far-upstream (India) river state, which arrives several days later.
FEATURES_V2 = FEATURES + [
    "log_up2_q_over_rp2",   # far-upstream river state
    "dlog_up2_q_3d",        # far-upstream 3-day rise
    "dlog_up2_q_7d",        # far-upstream 7-day rise
]
MODEL_V2_PATH = settings.DATA_DIR / "models" / "flood_exceedance_v2.json"


# --------------------------------------------------------------------------- data
def _get_json(url: str, params: dict[str, Any], attempts: int = 4) -> dict[str, Any]:
    last: Exception | None = None
    for attempt in range(attempts):
        try:
            with httpx.Client(timeout=60.0) as client:
                r = client.get(url, params=params)
                r.raise_for_status()
                return r.json()
        except Exception as exc:  # network hiccups / rate limits
            last = exc
            time.sleep(2.0 * (attempt + 1))
    raise RuntimeError(f"request failed for {url}: {type(last).__name__}")


def _cached(name: str, fetch) -> dict[str, float]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    path = RAW_DIR / f"{name}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    data = fetch()
    path.write_text(json.dumps(data), encoding="utf-8")
    time.sleep(0.5)
    return data


def _glofas_series(cell_id: str, lat: float, lon: float) -> tuple[dict[str, float], dict[str, Any]]:
    s_lat, s_lon, meta = ff._snap_glofas_main_channel(cell_id, lat, lon)

    def fetch() -> dict[str, float]:
        d = _get_json(ff.FLOOD_API_URL, {"latitude": round(s_lat, 4), "longitude": round(s_lon, 4),
                                         "daily": "river_discharge", "start_date": START, "end_date": END})
        daily = d.get("daily") or {}
        return {str(t): float(v) for t, v in zip(daily.get("time") or [], daily.get("river_discharge") or [])
                if v is not None and math.isfinite(float(v))}

    return _cached(f"glofas_{cell_id}", fetch), {"snapped_lat": s_lat, "snapped_lon": s_lon, **meta}


def _era5_series(name: str, lat: float, lon: float) -> dict[str, float]:
    def fetch() -> dict[str, float]:
        d = _get_json(ERA5_ARCHIVE_URL, {"latitude": round(lat, 4), "longitude": round(lon, 4),
                                         "daily": "precipitation_sum", "start_date": START, "end_date": END,
                                         "timezone": "UTC"})
        daily = d.get("daily") or {}
        return {str(t): max(0.0, float(v)) if v is not None and math.isfinite(float(v)) else 0.0
                for t, v in zip(daily.get("time") or [], daily.get("precipitation_sum") or [])}

    return _cached(f"era5_{name}", fetch)


# ------------------------------------------------------------------ thresholds
def _annual_max(q: dict[str, float]) -> dict[int, float]:
    by_year: dict[int, list[float]] = {}
    for d, v in q.items():
        by_year.setdefault(int(d[:4]), []).append(v)
    return {y: max(vs) for y, vs in by_year.items() if len(vs) >= 300}


def _loyo_thresholds(q: dict[str, float]) -> dict[int, dict[str, Any]]:
    """Per held-out year: RP2/RP5 (same percentile-of-annual-max method as production),
    q95 and the 101-point CDF, all computed without that year."""
    years = sorted({int(d[:4]) for d in q})
    am = _annual_max(q)
    out: dict[int, dict[str, Any]] = {}
    for y in years:
        other = [v for d, v in q.items() if int(d[:4]) != y]
        other_am = np.asarray([v for yy, v in am.items() if yy != y], dtype=np.float64)
        arr = np.asarray(other, dtype=np.float64)
        out[y] = {
            "rp2": float(np.percentile(other_am, 50)),
            "rp5": float(np.percentile(other_am, 80)),
            "q95": float(np.percentile(arr, 95)),
            "cdf": np.asarray([np.percentile(arr, p) for p in range(101)], dtype=np.float64),
        }
    return out


def _pct_rank(cdf: np.ndarray, v: float) -> float:
    return max(0.0, min(100.0, float(np.searchsorted(cdf, v, side="right")) / len(cdf) * 100.0))


# ------------------------------------------------------------- current formula
def _terrain_jrc_score(site_id: str, lat: float, lon: float) -> float:
    from canalwatchai import surface_water, terrain
    reg = settings.REGIONS.get(site_id) or {"id": site_id, "bbox": [lon - 0.08, lat - 0.08, lon + 0.08, lat + 0.08],
                                            "center": [lat, lon]}
    occ, relief = 0.0, None
    try:
        occ = float((surface_water.summarize_region(reg).get("occurrence") or {}).get("mean") or 0.0)
    except Exception:
        pass
    try:
        relief = (terrain.summarize_region(reg).get("elevation") or {}).get("p90_minus_p10_relief_m")
    except Exception:
        pass
    jrc_score = min(100.0, occ / 45.0 * 100.0)
    relief_score = min(100.0, max(0.0, (12.0 - (float(relief) if relief is not None else 6.0)) / 10.0) * 100.0)
    return 0.65 * jrc_score + 0.35 * relief_score


def _composite(q: float, thr: dict[str, Any], api: float, rain7: float, up_api: float, up_rain7: float,
               terrain_jrc: float) -> float:
    """Exact copy of the production daily score in flood_forecast.forecast_region (v3)."""
    pct = _pct_rank(thr["cdf"], q)
    q95 = thr["q95"]
    surge = max(0.0, (q - q95) / max(q95, 1.0)) * 40.0
    discharge_score = min(100.0, pct * 0.90 + surge)
    local = min(100.0, (api / 95.0) * 55.0 + (rain7 / 120.0) * 45.0)
    upstream = min(100.0, (up_api / 95.0) * 55.0 + (up_rain7 / 140.0) * 45.0)
    rain_api = 0.60 * local + 0.40 * upstream
    return max(0.0, min(100.0, 0.50 * discharge_score + 0.30 * rain_api + 0.20 * terrain_jrc))


# --------------------------------------------------------------------- dataset
def _days(start: str, end: str) -> list[str]:
    d0, d1 = date.fromisoformat(start), date.fromisoformat(end)
    return [(d0 + timedelta(days=i)).isoformat() for i in range((d1 - d0).days + 1)]


def build_rows(sites: dict[str, dict[str, Any]] | None = None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    meta: dict[str, Any] = {}
    for site_id, s in (sites or SITES).items():
        q, q_meta = _glofas_series(site_id, s["lat"], s["lon"])
        up_q, up_meta = _glofas_series(s["up_id"], s["up_lat"], s["up_lon"])
        up2_q, up2_meta = _glofas_series(s["up2_id"], s["up2_lat"], s["up2_lon"])
        up2_thr = _loyo_thresholds(up2_q)
        u_name, u_lat, u_lon = ff._select_upstream_station(s["lat"], s["lon"])
        rain = _era5_series(site_id, s["lat"], s["lon"])
        up_rain = _era5_series(f"up_{u_name.split('/')[0].strip().lower()}", u_lat, u_lon)
        thr = _loyo_thresholds(q)
        up_thr = _loyo_thresholds(up_q)
        terrain_jrc = _terrain_jrc_score(site_id, s["lat"], s["lon"])
        meta[site_id] = {"label": s["label"], "glofas_cell": q_meta, "upstream_cell": up_meta,
                         "far_upstream_cell": up2_meta, "days_up2_q": len(up2_q),
                         "upstream_rain_station": u_name, "terrain_jrc_score": round(terrain_jrc, 1),
                         "days_q": len(q), "days_up_q": len(up_q)}

        days = _days(START, END)
        api = up_api = 0.0
        rain_hist: list[float] = []
        up_rain_hist: list[float] = []
        for i, d in enumerate(days):
            api = 0.85 * api + rain.get(d, 0.0)
            up_api = 0.85 * up_api + up_rain.get(d, 0.0)
            rain_hist.append(rain.get(d, 0.0))
            up_rain_hist.append(up_rain.get(d, 0.0))
            if i < 30 or i + max(LEADS) >= len(days):
                continue
            year = int(d[:4])
            t = thr[year]
            ut = up_thr[year]
            qt = q.get(d)
            needed = [days[i - 3], days[i - 7]]
            if qt is None or any(q.get(x) is None for x in needed):
                continue
            up_t = up_q.get(d)
            if up_t is None or up_q.get(days[i - 3]) is None:
                continue
            up2_t = up2_q.get(d)
            if up2_t is None or up2_q.get(days[i - 3]) is None or up2_q.get(days[i - 7]) is None:
                continue
            u2t = up2_thr[year]
            fut = [q.get(days[i + k]) for k in range(1, max(LEADS) + 1)]
            if any(v is None for v in fut):
                continue
            row = {
                "site": site_id, "date": d, "year": year, "month": int(d[5:7]),
                "q": qt, "rp2": t["rp2"], "rp5": t["rp5"],
                "log_q_over_rp2": math.log(max(qt, 1e-3) / t["rp2"]),
                "dlog_q_3d": math.log(max(qt, 1e-3) / max(q[days[i - 3]], 1e-3)),
                "dlog_q_7d": math.log(max(qt, 1e-3) / max(q[days[i - 7]], 1e-3)),
                "log_up_q_over_rp2": math.log(max(up_t, 1e-3) / ut["rp2"]),
                "dlog_up_q_3d": math.log(max(up_t, 1e-3) / max(up_q[days[i - 3]], 1e-3)),
                "api_local_100mm": api / 100.0,
                "rain7_up_100mm": sum(up_rain_hist[-7:]) / 100.0,
                "monsoon": 1.0 if int(d[5:7]) in MONSOON_MONTHS else 0.0,
                "log_up2_q_over_rp2": math.log(max(up2_t, 1e-3) / u2t["rp2"]),
                "dlog_up2_q_3d": math.log(max(up2_t, 1e-3) / max(up2_q[days[i - 3]], 1e-3)),
                "dlog_up2_q_7d": math.log(max(up2_t, 1e-3) / max(up2_q[days[i - 7]], 1e-3)),
                "exceed_now": qt >= t["rp2"],
                # Same-day composite with discharge known (tier calibration test)
                "score_same_day": _composite(qt, t, api, sum(rain_hist[-7:]), up_api, sum(up_rain_hist[-7:]),
                                             terrain_jrc),
            }
            for lead in LEADS:
                row[f"y_{lead}d"] = max(fut[:lead]) >= t["rp2"]
            rows.append(row)
    return rows, meta


# ----------------------------------------------------------------------- model
def _penalized_loss(X: np.ndarray, y: np.ndarray, w: np.ndarray, b: float, l2: float) -> float:
    z = X @ w + b
    # log(1+exp(z)) - y*z, numerically stable
    return float(np.sum(np.logaddexp(0.0, z) - y * z) + 0.5 * l2 * float(w @ w))


def _fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 1.0, iters: int = 100) -> tuple[np.ndarray, float]:
    """Damped Newton logistic regression with L2 on weights (not intercept).

    Backtracking line search keeps the penalized loss decreasing, so near-separable
    leads (e.g. 1-day persistence) converge to finite coefficients."""
    n, k = X.shape
    w = np.zeros(k)
    b = math.log(max(y.mean(), 1e-4) / max(1 - y.mean(), 1e-4))
    loss = _penalized_loss(X, y, w, b, l2)
    for _ in range(iters):
        p = 1.0 / (1.0 + np.exp(-np.clip(X @ w + b, -30, 30)))
        r = p * (1 - p) + 1e-9
        g = np.concatenate([X.T @ (p - y) + l2 * w, [float(np.sum(p - y))]])
        H = np.zeros((k + 1, k + 1))
        H[:k, :k] = (X * r[:, None]).T @ X + l2 * np.eye(k)
        H[:k, k] = H[k, :k] = X.T @ r
        H[k, k] = r.sum() + 1e-6
        step = np.linalg.solve(H, g)
        t = 1.0
        while t > 1e-6:
            w_new, b_new = w - t * step[:k], b - t * step[k]
            new_loss = _penalized_loss(X, y, w_new, b_new, l2)
            if new_loss <= loss - 1e-4 * t * float(g @ step):
                break
            t *= 0.5
        if t <= 1e-6:
            break
        w, b = w_new, b_new
        if loss - new_loss < 1e-8 * max(1.0, abs(loss)):
            loss = new_loss
            break
        loss = new_loss
    return w, b


def _predict(X: np.ndarray, w: np.ndarray, b: float) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(X @ w + b, -30, 30)))


def _auc(scores: np.ndarray, y: np.ndarray) -> float | None:
    pos, neg = scores[y == 1], scores[y == 0]
    if not len(pos) or not len(neg):
        return None
    order = np.argsort(np.concatenate([pos, neg]), kind="mergesort")
    ranks = np.empty(len(order))
    allv = np.concatenate([pos, neg])[order]
    # average ranks for ties
    i = 0
    while i < len(allv):
        j = i
        while j + 1 < len(allv) and allv[j + 1] == allv[i]:
            j += 1
        ranks[order[i:j + 1]] = (i + j) / 2.0 + 1
        i = j + 1
    return float((ranks[:len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


def _contingency(pred: np.ndarray, y: np.ndarray, mask: np.ndarray | None = None) -> dict[str, Any]:
    if mask is not None:
        pred, y = pred[mask], y[mask]
    tp = int(np.sum(pred & y)); fp = int(np.sum(pred & ~y)); fn = int(np.sum(~pred & y)); tn = int(np.sum(~pred & ~y))
    return {
        "hits": tp, "false_alarms": fp, "misses": fn, "correct_negatives": tn,
        "hit_rate": round(tp / (tp + fn), 3) if tp + fn else None,
        "false_alarm_ratio": round(fp / (tp + fp), 3) if tp + fp else None,
        "csi": round(tp / (tp + fp + fn), 3) if tp + fp + fn else None,
    }


def _brier(p: np.ndarray, y: np.ndarray) -> float:
    return float(np.mean((p - y) ** 2))


def _reliability(p: np.ndarray, y: np.ndarray) -> list[dict[str, Any]]:
    out = []
    for lo, hi in [(0, .05), (.05, .2), (.2, .4), (.4, .6), (.6, .8), (.8, 1.01)]:
        m = (p >= lo) & (p < hi)
        if m.sum():
            out.append({"bin": f"{lo:.2f}-{min(hi, 1):.2f}", "n": int(m.sum()),
                        "mean_forecast": round(float(p[m].mean()), 3), "observed_rate": round(float(y[m].mean()), 3)})
    return out


def evaluate(rows: list[dict[str, Any]]) -> dict[str, Any]:
    years = np.asarray([r["year"] for r in rows])
    month_monsoon = np.asarray([r["month"] in MONSOON_MONTHS for r in rows])
    X = np.asarray([[r[f] for f in FEATURES] for r in rows], dtype=np.float64)
    results: dict[str, Any] = {}

    # ---- 1. Tier calibration: same-day score vs same-day RP2 exceedance (monsoon days)
    score = np.asarray([r["score_same_day"] for r in rows])
    exceed = np.asarray([r["exceed_now"] for r in rows], dtype=bool)
    m = month_monsoon
    tiers = {}
    for name, lo, hi in [("normal", 0, 35), ("watch", 35, 60), ("warning", 60, 80), ("severe", 80, 101)]:
        sel = m & (score >= lo) & (score < hi)
        tiers[name] = {"monsoon_days": int(sel.sum()),
                       "share_with_flow_at_or_above_rp2": round(float(exceed[sel].mean()), 3) if sel.sum() else None}
    results["tier_calibration_same_day"] = {
        "monsoon_days": int(m.sum()),
        "monsoon_days_at_or_above_rp2": int(exceed[m].sum()),
        "tiers": tiers,
        "warning_or_above_vs_rp2": _contingency(score >= 60, exceed, m),
        "rp2_rule_vs_rp2": "identical by construction (discharge known)",
    }

    # ---- 2. State-based exceedance forecast, LOYO
    mu = X.mean(axis=0); sd = X.std(axis=0); sd[sd == 0] = 1.0
    leads_out: dict[str, Any] = {}
    for lead in LEADS:
        y = np.asarray([r[f"y_{lead}d"] for r in rows], dtype=np.float64)
        p_loyo = np.zeros(len(rows))
        for yr in np.unique(years):
            tr, te = years != yr, years == yr
            Xs = (X - X[tr].mean(axis=0)) / np.where(X[tr].std(axis=0) == 0, 1, X[tr].std(axis=0))
            w, b = _fit_logistic(Xs[tr], y[tr])
            p_loyo[te] = _predict(Xs[te], w, b)
        persistence = np.asarray([r["log_q_over_rp2"] for r in rows])  # ranking score: Q_t / RP2
        persist_flag = np.asarray([r["exceed_now"] for r in rows], dtype=bool)
        clim_rate = np.zeros(len(rows))
        for yr in np.unique(years):
            tr, te = years != yr, years == yr
            clim_rate[te] = y[tr].mean()
        yb = y.astype(bool)

        def block(mask: np.ndarray) -> dict[str, Any]:
            bs_model = _brier(p_loyo[mask], y[mask]); bs_clim = _brier(clim_rate[mask], y[mask])
            onset = mask & ~persist_flag  # river still below RP2 on the issue day
            return {
                "days": int(mask.sum()), "event_rate": round(float(y[mask].mean()), 4),
                "auc": {"logistic_v1": _r(_auc(p_loyo[mask], y[mask])),
                        "persistence_q_over_rp2": _r(_auc(persistence[mask], y[mask])),
                        "current_composite_score": _r(_auc(score[mask], y[mask]))},
                "brier": {"logistic_v1": round(bs_model, 4), "climatology": round(bs_clim, 4),
                          "skill_vs_climatology": round(1 - bs_model / bs_clim, 3) if bs_clim else None},
                "at_p_0_5": _contingency((p_loyo >= 0.5), yb, mask),
                "best_csi_threshold": max(
                    ({"p_threshold": th, **_contingency((p_loyo >= th), yb, mask)}
                     for th in (0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5)),
                    key=lambda c: c["csi"] or 0.0),
                "persistence_flag": _contingency(persist_flag, yb, mask),
                "current_score_ge_60": _contingency((score >= 60), yb, mask),
                "onset_cases": {
                    "days": int(onset.sum()), "events": int(y[onset].sum()),
                    "auc_logistic_v1": _r(_auc(p_loyo[onset], y[onset])),
                    "auc_current_score": _r(_auc(score[onset], y[onset])),
                    "auc_persistence": _r(_auc(persistence[onset], y[onset])),
                },
                "reliability": _reliability(p_loyo[mask], y[mask]),
            }

        leads_out[f"{lead}d"] = {"all_days": block(np.ones(len(rows), dtype=bool)), "monsoon": block(month_monsoon)}
        # Final fit on all years for production
        w, b = _fit_logistic((X - mu) / sd, y)
        leads_out[f"{lead}d"]["coefficients"] = {"intercept": round(b, 5),
                                                 "weights": {f: round(float(v), 5) for f, v in zip(FEATURES, w)}}
    results["exceedance_forecast"] = leads_out
    results["feature_mean"] = {f: round(float(v), 6) for f, v in zip(FEATURES, mu)}
    results["feature_std"] = {f: round(float(v), 6) for f, v in zip(FEATURES, sd)}
    return results


def _r(v: float | None) -> float | None:
    return round(v, 3) if v is not None else None


# ---------------------------------------------------------------------- output
def write_outputs(rows: list[dict[str, Any]], meta: dict[str, Any], res: dict[str, Any]) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).isoformat()
    payload = {"generated_at_utc": stamp, "period": f"{START}..{END}", "rows": len(rows), "sites": meta, **res}
    (OUT_DIR / "evaluation.json").write_text(json.dumps(payload, indent=1), encoding="utf-8")

    model = {
        "model": "flood_exceedance_v1",
        "trained_at_utc": stamp,
        "target": "GloFAS v4 discharge >= site 2-year flood (percentile-of-annual-max RP2) on any day in the next L days",
        "training_data": f"GloFAS v4 reanalysis + ERA5, {START}..{END}, sites: {', '.join(SITES)}",
        "features": FEATURES,
        "sites": {k: {"lat": v["lat"], "lon": v["lon"], "upstream_lat": v["up_lat"], "upstream_lon": v["up_lon"],
                      "upstream_id": v["up_id"]} for k, v in SITES.items()},
        "decision_threshold": {k: v["monsoon"]["best_csi_threshold"]["p_threshold"]
                               for k, v in res["exceedance_forecast"].items()},
        "feature_mean": res["feature_mean"],
        "feature_std": res["feature_std"],
        "leads": {k: v["coefficients"] for k, v in res["exceedance_forecast"].items()},
        "loyo_skill": {k: {"monsoon_auc": v["monsoon"]["auc"]["logistic_v1"],
                           "monsoon_brier_skill": v["monsoon"]["brier"]["skill_vs_climatology"]}
                       for k, v in res["exceedance_forecast"].items()},
        "caveat": "Reanalysis-trained statistical guidance; not gauge-verified and not an official warning.",
    }
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    MODEL_PATH.write_text(json.dumps(model, indent=1), encoding="utf-8")

    t = res["tier_calibration_same_day"]
    lines = [
        "# Daily flood-model evaluation (1997–2024, leave-one-year-out)", "",
        f"*Generated {stamp} by `scripts/evaluate_flood_daily.py`.*", "",
        "GloFAS v4 reanalysis discharge and ERA5 rainfall at "
        + ", ".join(m["label"] for m in meta.values())
        + f". {len(rows):,} issue days. The event is discharge ≥ the site's 2-year flood (RP2), with RP2 recomputed without the test year.",
        "This is reanalysis-vs-reanalysis, not BWDB/FFWC gauge verification.", "",
        "## 1. Are the current score tiers calibrated? (same day, discharge known)", "",
        f"Monsoon days (Jun–Oct): {t['monsoon_days']:,}; days at or above RP2: {t['monsoon_days_at_or_above_rp2']:,}.", "",
        "| Tier | Monsoon days | Share with flow ≥ RP2 |", "|---|---:|---:|",
    ]
    for name, v in t["tiers"].items():
        share = f"{v['share_with_flow_at_or_above_rp2']:.1%}" if v["share_with_flow_at_or_above_rp2"] is not None else "—"
        lines.append(f"| {name} | {v['monsoon_days']:,} | {share} |")
    c = t["warning_or_above_vs_rp2"]
    lines += ["", f"Score ≥ 60 vs RP2 exceedance: hit rate {c['hit_rate']}, false-alarm ratio {c['false_alarm_ratio']}, CSI {c['csi']}.", "",
              "## 2. Forecasting exceedance from today's state (no future information)", "",
              "| Lead | Season | Event rate | AUC logistic v1 | AUC persistence | AUC current score | Brier skill v1 | Onset AUC v1 | Onset AUC current |",
              "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for lead, v in res["exceedance_forecast"].items():
        for season in ("monsoon", "all_days"):
            b = v[season]
            lines.append(f"| {lead} | {season} | {b['event_rate']:.3f} | {b['auc']['logistic_v1']} | {b['auc']['persistence_q_over_rp2']} | "
                         f"{b['auc']['current_composite_score']} | {b['brier']['skill_vs_climatology']} | "
                         f"{b['onset_cases']['auc_logistic_v1']} | {b['onset_cases']['auc_current_score']} |")
    lines += ["", "*Onset* = issue days when the river is still below RP2 (the hard, useful cases).", "",
              "Contingency at p ≥ 0.5 vs current score ≥ 60 (monsoon):", "",
              "| Lead | v1 hit rate | v1 FAR | v1 CSI | current hit rate | current FAR | current CSI |", "|---|---:|---:|---:|---:|---:|---:|"]
    for lead, v in res["exceedance_forecast"].items():
        a, cur = v["monsoon"]["at_p_0_5"], v["monsoon"]["current_score_ge_60"]
        lines.append(f"| {lead} | {a['hit_rate']} | {a['false_alarm_ratio']} | {a['csi']} | {cur['hit_rate']} | {cur['false_alarm_ratio']} | {cur['csi']} |")
    lines += ["", f"Coefficients: `{MODEL_PATH.relative_to(settings.DATA_DIR.parent).as_posix()}`.", ""]
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    argparse.ArgumentParser(description=__doc__).parse_args()
    rows, meta = build_rows()
    if not rows:
        raise SystemExit("No usable rows; check network access to the Open-Meteo APIs.")
    res = evaluate(rows)
    write_outputs(rows, meta, res)
    print(json.dumps({"rows": len(rows), "report": str(REPORT_MD), "model": str(MODEL_PATH)}, indent=1))


if __name__ == "__main__":
    main()
