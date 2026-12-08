"""Do migrating channel threads predict where the Jamuna bank retreats next year?

Channel threads: Li & Limaye (2025, JGR Earth Surface), Zenodo 15365689 (CC BY 4.0), braided Brahmaputra-Jamuna,
reaches R1-R3, yearly pairs 2001-2021: thread centerline points with old/new positions, width and migration rate
(UTM 45N). Reach R2 (24.36-24.91 N) covers our Sariakandi and Kazipur pilots.

For each long-backtest case (west bank, December forecast for year Y from masks up to Y-1) we use the thread pair
(Y-2 -> Y-1), so nothing after the issue date is used, and compute at the bank point:
  thread_dist   distance to the nearest thread centerline (Y-1 position)
  approach      mean migration toward the bank (westward) of thread points within 2 km, m/yr
  near_width    width of the nearest thread
Event: retreat > 50 m by next December. Compared with the 3-year maximum retreat (docs/guides/erosion-risk-forecast.md).

Writes .data/research/channel_threads/summary.json and docs/guides/channel-thread-risk.md.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

THREADS = settings.DATA_DIR / "reference" / "li_limaye_2025" / "x" / "braided_dataRepo_v2" / "Results" / "R2_utm_coord_data.xlsx"
OUT = settings.DATA_DIR / "research" / "channel_threads" / "summary.json"
REPORT = ROOT / "docs" / "guides" / "channel-thread-risk.md"
NEAR_M = 2000.0


def load_threads() -> dict[int, np.ndarray]:
    """year Y-1 -> array of [x_new, y_new, dx, dy, width] for pair (Y-2 -> Y-1), keyed by the later year."""
    sheets = pd.read_excel(THREADS, sheet_name=None, header=None)
    out = {}
    for name, df in sheets.items():
        later = int(str(name).split("-")[1])
        rows, width = [], np.nan
        for _, r in df.iterrows():
            c0 = str(r[0])
            if c0.startswith("Centerline"):
                try:
                    width = float(str(r[1]).replace("Width:", "").replace("m", "").strip())
                except ValueError:
                    width = np.nan
                continue
            try:
                xo, yo, xn, yn = (float(r[i]) for i in range(4))
            except (TypeError, ValueError):
                continue
            rows.append([xn, yn, xn - xo, yn - yo, width])
        arr = np.asarray(rows, float)
        out[later] = arr[np.isfinite(arr[:, :4]).all(1)] if len(arr) else arr
    return out


def auc(s, y):
    s, y = np.asarray(s, float), np.asarray(y, bool)
    ok = np.isfinite(s)
    s, y = s[ok], y[ok]
    if y.sum() < 3 or (~y).sum() < 3:
        return None
    r = np.argsort(np.argsort(s)) + 1.0
    return round(float((r[y].sum() - y.sum() * (y.sum() + 1) / 2) / (y.sum() * (~y).sum())), 3)


def main() -> None:
    threads = load_threads()
    rows = []
    for pilot in bjl.PILOTS:
        scenes = dict(bjl.read_scenes(bjl.IN_DIR, pilot))
        masks, px, tf, crs = {}, None, None, None
        for y, s in scenes.items():
            with rasterio.open(s.path) as src:
                masks[y] = src.read(1); px, tf, crs = src.transform.a, src.transform, src.crs
        to_utm = Transformer.from_crs(crs, "EPSG:32645", always_xy=True)
        for seed, first, last in bjl.WINDOWS:
            if seed not in masks:
                continue
            transects = seed_transects(masks[seed], px, px)
            pos = {t.id: {} for t in transects}
            for y in sorted(masks):
                if seed - bjl.TRAIN_YEARS <= y <= last:
                    for t in transects:
                        _, p = measure(masks[y], t, px)
                        if p is not None:
                            pos[t.id][y] = p
            for target in range(max(first, 2003), min(last, 2022) + 1):
                issue = target - 1
                th = threads.get(issue)
                if th is None or not len(th) or target not in masks or issue not in masks:
                    continue
                for t in transects:
                    pi, po = pos[t.id].get(issue), pos[t.id].get(target)
                    if pi is None or po is None:
                        continue
                    hist = [(scenes[y].observed_on, pos[t.id][y]) for y in sorted(pos[t.id]) if issue - bjl.TRAIN_YEARS < y <= issue]
                    rate = bjl._median_rate(hist)
                    if rate is None:
                        continue
                    vals = [v for _, v in hist]; moves = [b - a for a, b in zip(vals, vals[1:])]
                    col = t.water_col + 0.5 - pi / px
                    bx, by = to_utm.transform(*(tf * (col, t.row + 0.5)))
                    d = np.hypot(th[:, 0] - bx, th[:, 1] - by)
                    near = d <= NEAR_M
                    lead = (date(target, 12, 15) - scenes[issue].observed_on).days / DAYS_PER_YEAR
                    rows.append({"pilot": pilot, "target": target, "retreat": po - pi, "max3": max(moves[-3:]) if moves else 0.0,
                                 "half_trend": 0.5 * rate * lead, "thread_dist": float(d.min()),
                                 "approach": float(-th[near, 2].mean()) if near.any() else 0.0,  # westward = toward the west bank
                                 "near_width": float(th[int(np.argmin(d)), 4])})
    y = np.asarray([r["retreat"] > 50 for r in rows])
    scores = {"3-year max retreat": [r["max3"] for r in rows], "half-trend": [r["half_trend"] for r in rows],
              "thread nearness (−distance)": [-r["thread_dist"] for r in rows],
              "thread approach toward bank (m/yr)": [r["approach"] for r in rows],
              "nearest thread width": [r["near_width"] for r in rows]}
    rk = lambda v: np.argsort(np.argsort(np.nan_to_num(np.asarray(v, float)))) / max(len(v) - 1, 1)
    scores["3-yr max + thread nearness (rank mean)"] = list((rk(scores["3-year max retreat"]) + rk(scores["thread nearness (−distance)"])) / 2)
    scores["3-yr max + approach (rank mean)"] = list((rk(scores["3-year max retreat"]) + rk(scores["thread approach toward bank (m/yr)"])) / 2)
    res = {"cases": len(rows), "big_retreats": int(y.sum()), "years": "2003-2022",
           "auc": {k: auc(v, y) for k, v in scores.items()},
           "median_thread_distance_m": round(float(np.median([r["thread_dist"] for r in rows])), 0) if rows else None}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))
    L = ["# Channel threads as an erosion risk signal (Jamuna, Sariakandi + Kazipur)", "",
         "*Generated by `scripts/channel_thread_risk.py`.* Thread centerlines and migration from Li & Limaye (2025, Zenodo "
         "15365689, CC BY 4.0), reach R2, using the thread pair ending in the issue year (no look-ahead). Event: the west bank "
         f"retreats more than 50 m by next December. {res['cases']} cases, {res['big_retreats']} big retreats, target years 2003–2022.", "",
         "| Signal | AUC |", "|---|---|"]
    L += [f"| {k} | {v} |" for k, v in res["auc"].items()]
    REPORT.write_text("\n".join(L) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
