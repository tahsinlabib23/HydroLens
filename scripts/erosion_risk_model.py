"""Erosion as risk: can we forecast which Jamuna bank stretches will lose more than 50 m next year?

Same independent cases as scripts/backtest_jamuna_long.py (Sariakandi, Kazipur; decade windows, transects
seeded per window, forecast for December of year Y from masks up to Y-1). Event: observed retreat > THRESH_M
(landward move of the bank edge). Scores ranked by AUC, plus hit rate and precision when the top 20% of
transects are flagged.

Candidate predictors, all known at issue time:
  half_trend   0.5 x median recent rate x lead (what the app forecasts now)
  last_move    retreat in the most recent year
  max3         largest single-year retreat in the last 3 years
  rate         median recent rate (m/yr)
  chan_dist    distance from the bank edge to the nearest permanent channel (JRC water occurrence >= 90%):
               a proxy for the deep channel attacking the bank (no bathymetry available)
  near_water   share of water within 600 m of the bank (from the long backtest's shape features)
  logistic     a small logistic model on the above, fitted leave-one-window-out

Writes .data/research/erosion_risk/summary.json and docs/guides/erosion-risk-forecast.md.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ml_classifier, settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

OUT = settings.DATA_DIR / "research" / "erosion_risk" / "summary.json"
REPORT = ROOT / "docs" / "guides" / "erosion-risk-forecast.md"
THRESH_M = 50.0
TOP_SHARE = 0.2
FEATURES = ("half_trend", "last_move", "max3", "rate", "neg_chan_dist", "near_water")


def channel_distance(jrc: np.ndarray, row: int, col_edge: float, water_col: int, pixel_m: float) -> float:
    """Metres from the bank edge (moving into the river, eastward) to the first permanent-water pixel."""
    c0 = int(round(col_edge))
    seg = jrc[row, max(c0, 0): min(water_col + 400, jrc.shape[1])]
    hit = np.flatnonzero(np.nan_to_num(seg) >= 90.0)
    return float(hit[0] * pixel_m) if hit.size else 4000.0


def cases_for(pilot: str) -> list[dict]:
    scenes = dict(bjl.read_scenes(bjl.IN_DIR, pilot))
    masks, pixel_m, tf, crs = {}, None, None, None
    for y, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            masks[y] = src.read(1)
            pixel_m, tf, crs = src.transform.a, src.transform, src.crs
    shp = next(iter(masks.values())).shape
    jrc = ml_classifier._reproject_jrc_occurrence(shp, tf, crs)
    out = []
    for w, (seed, first, last) in enumerate(bjl.WINDOWS):
        if seed not in masks:
            continue
        transects = seed_transects(masks[seed], pixel_m, pixel_m)
        pos = {t.id: {} for t in transects}
        for y in sorted(masks):
            if seed - bjl.TRAIN_YEARS <= y <= last:
                for t in transects:
                    _, p = measure(masks[y], t, pixel_m)
                    if p is not None:
                        pos[t.id][y] = p
        for target in range(first, last + 1):
            issue = target - 1
            if target not in masks or issue not in masks:
                continue
            edge_cols = {t.row: t.water_col + 0.5 - pos[t.id][issue] / pixel_m for t in transects if issue in pos[t.id]}
            for t in transects:
                pi, po = pos[t.id].get(issue), pos[t.id].get(target)
                if pi is None or po is None:
                    continue
                hist = [(scenes[y].observed_on, pos[t.id][y]) for y in sorted(pos[t.id]) if issue - bjl.TRAIN_YEARS < y <= issue]
                rate = bjl._median_rate(hist)
                if rate is None:
                    continue
                lead = (date(target, 12, 15) - scenes[issue].observed_on).days / DAYS_PER_YEAR
                vals = [v for _, v in hist]
                moves = [b - a for a, b in zip(vals, vals[1:])]
                shape_f = bjl.shape_features(masks[issue], t.row, edge_cols[t.row], pixel_m, edge_cols)
                out.append({
                    "pilot": pilot, "window": w, "target": target, "reach": t.reach, "retreat": po - pi,
                    "half_trend": 0.5 * rate * lead, "last_move": moves[-1] if moves else 0.0,
                    "max3": max(moves[-3:]) if moves else 0.0, "rate": rate,
                    "neg_chan_dist": -channel_distance(jrc, t.row, edge_cols[t.row], t.water_col, pixel_m),
                    "near_water": float(np.nan_to_num(shape_f["near_water_frac"], nan=0.5)),
                    "issue_source": "sentinel-2" if issue >= 2018 else "landsat",
                })
    return out


def auc(s: np.ndarray, y: np.ndarray) -> float | None:
    if y.sum() < 3 or (~y).sum() < 3:
        return None
    r = np.argsort(np.argsort(s)) + 1.0
    return round(float((r[y].sum() - y.sum() * (y.sum() + 1) / 2) / (y.sum() * (~y).sum())), 3)


def top_flags(s: np.ndarray, y: np.ndarray) -> dict:
    k = max(1, int(round(TOP_SHARE * len(s))))
    flag = np.zeros(len(s), bool); flag[np.argsort(-s)[:k]] = True
    tp = int((flag & y).sum())
    return {"hit_rate": round(tp / max(int(y.sum()), 1), 3), "precision": round(tp / k, 3)}


def fit_logistic(X: np.ndarray, y: np.ndarray, l2: float = 1.0):
    mu, sd = X.mean(0), np.maximum(X.std(0), 1e-6)
    Z = (X - mu) / sd
    w, b = np.zeros(X.shape[1]), 0.0
    for _ in range(800):
        p = 1 / (1 + np.exp(-np.clip(Z @ w + b, -30, 30)))
        w -= 0.3 * (Z.T @ (p - y) / len(y) + l2 * w / len(y))
        b -= 0.3 * float(np.mean(p - y))
    return lambda Xn: 1 / (1 + np.exp(-np.clip(((Xn - mu) / sd) @ w + b, -30, 30))), dict(zip(FEATURES, np.round(w, 3).tolist()))


def main() -> None:
    cases = [c for p in bjl.PILOTS for c in cases_for(p)]
    y = np.asarray([c["retreat"] > THRESH_M for c in cases])
    X = np.asarray([[c[f] for f in FEATURES] for c in cases], float)
    win = np.asarray([c["window"] for c in cases])
    scores = {f: X[:, i] for i, f in enumerate(FEATURES)}
    logi = np.full(len(cases), np.nan); weights = []
    for w in np.unique(win):
        pred, wt = fit_logistic(X[win != w], y[win != w].astype(float))
        logi[win == w] = pred(X[win == w]); weights.append({"held_out_window": int(w), **wt})
    scores["logistic (held-out windows)"] = logi
    by_window = {}
    for w in np.unique(win):
        m = win == w
        by_window[int(w)] = {k: auc(s[m], y[m]) for k, s in scores.items()}
    res = {"cases": len(cases), "event": f"retreat > {THRESH_M:.0f} m in the next year", "base_rate": round(float(y.mean()), 3),
           "scores": {k: {"auc": auc(s, y), **top_flags(s, y)} for k, s in scores.items()},
           "auc_by_window": by_window, "logistic_weights": weights}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in res.items() if k != "logistic_weights"}, indent=1))
    L = ["# Erosion as risk: which banks will lose more than 50 m next year?", "",
         "*Generated by `scripts/erosion_risk_model.py`.* Same independent cases as the long Jamuna backtest. "
         f"Event: the bank retreats more than {THRESH_M:.0f} m by next December. Base rate {res['base_rate']:.0%} of {res['cases']} cases. "
         f"*Top 20%*: flag the 20% of stretches with the highest score.", "",
         "| Score | AUC | Hit rate (top 20%) | Precision (top 20%) |", "|---|---|---|---|"]
    for k, v in res["scores"].items():
        L.append(f"| {k} | {v['auc']} | {v['hit_rate']:.0%} | {v['precision']:.0%} |")
    L += ["", "AUC by decade window (each window's transects are independent):", "",
          "| Score | " + " | ".join(f"window {w}" for w in by_window) + " |", "|---|" + "---|" * len(by_window)]
    for k in scores:
        L.append(f"| {k} | " + " | ".join(str(by_window[w][k]) for w in by_window) + " |")
    REPORT.write_text("\n".join(L) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
