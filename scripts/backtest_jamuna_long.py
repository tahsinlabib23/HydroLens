"""Long-record (1988-2026) Jamuna bankline backtest, uncertainty calibration and shape predictors.

Uses the combined Landsat + Sentinel-2 post-monsoon masks from
scripts/backfill_landsat_jamuna.py. To avoid look-ahead, the record is split into windows;
each window seeds its own east-west transects from the mask at its start year and only
forecasts later years (Dec 15 of year Y from imagery through year Y-1).

Models (same as the app and the short backtest):
  no_change   last observed edge
  trend       last + median pairwise rate over the last 5 years (>= 3 points, >= 650 days)
  half_trend  last + 0.5 x that rate (the app's current model)
  shape_gbm   half_trend corrected by a small gradient-boosted model on channel-shape
              predictors, trained leave-one-window-out (only if enough cases)

Also measures how often the app's 90% band (1.645 x RMSE from earlier errors, x sqrt(lead))
contains the outcome, and fits the multiplier that would give 90% coverage.

Outputs: .data/research/jamuna_long_backtest/<pilot>/cases.csv, summary.json and
docs/guides/jamuna-long-backtest.md. Satellite water edges, not surveyed banklines.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, Scene, measure, seed_transects, write_csv  # noqa: E402

IN_DIR = settings.DATA_DIR / "reference" / "jamuna_long_masks"
OUT_DIR = settings.DATA_DIR / "research" / "jamuna_long_backtest"
REPORT_MD = ROOT / "docs" / "guides" / "jamuna-long-backtest.md"
PILOTS = ("sariakandi", "kazipur")
WINDOWS = ((1992, 1993, 2002), (2002, 2003, 2012), (2012, 2013, 2026))  # (seed year, first target, last target)
TRAIN_YEARS, MIN_POINTS, MIN_SPAN_DAYS = 5, 3, 650


MAX_FLICKER = 0.08  # share of valid pixels that are water in one year but land in both neighbouring years


def _read_mask(path: Path) -> np.ndarray:
    with rasterio.open(path) as src:
        return src.read(1)


def _flicker(mid: np.ndarray, prev: np.ndarray, nxt: np.ndarray) -> float:
    v = (mid > 0) & (prev > 0) & (nxt > 0)
    return float(((mid == 2) & (prev == 1) & (nxt == 1) & v).sum() / max(int(v.sum()), 1))


def read_scenes(root: Path, region: str, qa: bool = True) -> list:
    """One post-monsoon mask per season year, using the manifest's year (a January scene belongs
    to the previous year's season), closest to December 15 of that season year.

    With qa=True a year's scene is rejected when more than MAX_FLICKER of its pixels are water
    while land in both neighbouring years (haze, cloud shadow, wet fields or SLC-off striping read
    as water); the next-closest scene that season is tried, else the year is dropped. Typical
    flicker is 0.01-0.05; scenes rejected so far: Kazipur and Sariakandi season 2007
    (2008-01-16, 0.29 / 0.09) and Haimchar 1995 (0.15)."""
    manifest = json.loads((root / f"{region}.json").read_text(encoding="utf-8"))
    cands: dict[int, list[Scene]] = {}
    for rec in manifest["observations"]:
        if rec.get("season") != "post_monsoon":
            continue
        d = date.fromisoformat(rec["date"])
        year = int(rec["year"])
        if abs((d - date(year, 12, 15)).days) > 45:
            continue
        path = root / region / f"{rec['date']}_water.tif"
        if not path.is_file():
            continue
        cands.setdefault(year, []).append(Scene(d, str(rec["scene_id"]), path))
    for year in cands:
        cands[year].sort(key=lambda sc: abs((sc.observed_on - date(year, 12, 15)).days))
    best = {y: c[0] for y, c in cands.items()}
    if qa and len(best) >= 3:
        years = sorted(best)
        masks = {y: _read_mask(best[y].path) for y in years}
        for i, y in enumerate(years):
            if i == 0 or i == len(years) - 1:
                continue
            prev, nxt = masks[years[i - 1]], masks[years[i + 1]]
            if _flicker(masks[y], prev, nxt) <= MAX_FLICKER:
                continue
            alt = next((sc for sc in cands[y][1:] if _flicker(_read_mask(sc.path), prev, nxt) <= MAX_FLICKER), None)
            if alt is None:
                del best[y]
            else:
                best[y] = alt
    return [(y, best[y]) for y in sorted(best)]


def _median_rate(hist: list[tuple[date, float]]) -> float | None:
    if len(hist) < MIN_POINTS or (hist[-1][0] - hist[0][0]).days < MIN_SPAN_DAYS:
        return None
    rates = [(b[1] - a[1]) * DAYS_PER_YEAR / (b[0] - a[0]).days for i, a in enumerate(hist) for b in hist[i + 1:]]
    return float(np.median(rates))


def shape_features(mask: np.ndarray, row: int, edge_col: float, pixel_m: float, all_edges: dict[int, float]) -> dict:
    """Channel-shape predictors at the issue image (no future information).

    curvature: second difference of edge column across neighbouring transects (m per km^2)
    orientation: bank slope across neighbours (dx/dy)
    water_width_m: open water width east of the edge on this row
    near_water_frac: water share within 600 m east of the edge (proximity of the main flow)
    land_width_m: contiguous land west of the edge
    """
    rows = sorted(all_edges)
    i = rows.index(row)
    curv = orient = np.nan
    if 0 < i < len(rows) - 1:
        r0, r1 = rows[i - 1], rows[i + 1]
        dy = (r1 - r0) / 2 * pixel_m
        x0, x1, x = all_edges[r0] * pixel_m, all_edges[r1] * pixel_m, edge_col * pixel_m
        orient = (x1 - x0) / (2 * dy) if dy else np.nan
        curv = (x0 - 2 * x + x1) / (dy ** 2) * 1e6 if dy else np.nan
    prof = mask[row]
    c = int(round(edge_col))
    east = prof[c:]
    land_run = 0
    for v in prof[:c][::-1]:
        if v != 1:
            break
        land_run += 1
    water_run = 0
    for v in east:
        if v != 2:
            break
        water_run += 1
    win = east[: int(600 / pixel_m)]
    obs = win[win > 0]
    return {"curvature": float(curv), "orientation": float(orient), "water_width_m": water_run * pixel_m,
            "near_water_frac": float(np.mean(obs == 2)) if obs.size else np.nan, "land_width_m": land_run * pixel_m}


def run_pilot(pilot: str) -> list[dict[str, Any]]:
    by_year = dict(read_scenes(IN_DIR, pilot))
    masks: dict[int, np.ndarray] = {}
    pixel_m = None
    for y, s in by_year.items():
        with rasterio.open(s.path) as src:
            masks[y] = src.read(1)
            pixel_m = src.transform.a
    cases: list[dict[str, Any]] = []
    for w_idx, (seed_year, first, last) in enumerate(WINDOWS):
        if seed_year not in masks:
            print(f"  {pilot}: no {seed_year} mask, window {w_idx} skipped", flush=True)
            continue
        transects = seed_transects(masks[seed_year], pixel_m, pixel_m)
        # edge positions per transect per year (m landward from the transect's water end)
        pos: dict[str, dict[int, float]] = {t.id: {} for t in transects}
        for y in sorted(masks):
            if y < seed_year - TRAIN_YEARS or y > last:
                continue
            for t in transects:
                status, p = measure(masks[y], t, pixel_m)
                if p is not None:
                    pos[t.id][y] = p
        for target in range(first, last + 1):
            issue = target - 1
            if target not in masks or issue not in masks:
                continue
            # edge columns at issue for neighbour-based shape features
            edge_cols = {t.row: t.water_col + 0.5 - pos[t.id][issue] / pixel_m for t in transects if issue in pos[t.id]}
            for t in transects:
                p_issue, p_obs = pos[t.id].get(issue), pos[t.id].get(target)
                if p_issue is None or p_obs is None:
                    continue
                hist = [(by_year[y].observed_on, pos[t.id][y]) for y in sorted(pos[t.id]) if issue - TRAIN_YEARS < y <= issue]
                rate = _median_rate(hist)
                if rate is None:
                    continue
                lead = (date(target, 12, 15) - by_year[issue].observed_on).days / DAYS_PER_YEAR
                cases.append({
                    "pilot": pilot, "window": w_idx, "transect": t.id, "reach": t.reach, "target_year": target,
                    "observed_m": p_obs, "no_change_m": p_issue, "trend_m": p_issue + rate * lead,
                    "half_trend_m": p_issue + 0.5 * rate * lead, "rate_m_yr": rate, "lead_years": lead,
                    "issue_source": "sentinel-2" if issue >= 2018 else "landsat",
                    **shape_features(masks[issue], t.row, edge_cols[t.row], pixel_m, edge_cols),
                })
        print(f"  {pilot} window {seed_year}->{first}-{last}: {len(transects)} transects, "
              f"{sum(c['window'] == w_idx for c in cases)} cases", flush=True)
    return cases


# ------------------------------------------------------------- shape model
def _gbm_fit(X: np.ndarray, y: np.ndarray, n_trees: int = 150, lr: float = 0.05, depth: int = 2, min_leaf: int = 15):
    """Tiny gradient-boosted regression trees (squared error), NaN-aware via median imputation."""
    med = np.nanmedian(X, axis=0)
    X = np.where(np.isnan(X), med, X)
    base = float(np.median(y))
    pred = np.full(len(y), base)
    trees = []

    def build(idx, d):
        if d == 0 or len(idx) < 2 * min_leaf:
            return ("leaf", float(np.mean(res[idx])))
        best = None
        for j in range(X.shape[1]):
            xs = X[idx, j]
            for q in np.unique(np.quantile(xs, [0.2, 0.35, 0.5, 0.65, 0.8])):
                left, right = idx[xs <= q], idx[xs > q]
                if len(left) < min_leaf or len(right) < min_leaf:
                    continue
                sse = ((res[left] - res[left].mean()) ** 2).sum() + ((res[right] - res[right].mean()) ** 2).sum()
                if best is None or sse < best[0]:
                    best = (sse, j, q, left, right)
        if best is None:
            return ("leaf", float(np.mean(res[idx])))
        _, j, q, left, right = best
        return ("split", j, q, build(left, d - 1), build(right, d - 1))

    def apply(node, x):
        while node[0] == "split":
            node = node[3] if x[node[1]] <= node[2] else node[4]
        return node[1]

    for _ in range(n_trees):
        res = y - pred
        tree = build(np.arange(len(y)), depth)
        pred = pred + lr * np.array([apply(tree, x) for x in X])
        trees.append(tree)
    return {"med": med, "base": base, "trees": trees, "lr": lr, "apply": apply}


def _gbm_predict(m, X: np.ndarray) -> np.ndarray:
    X = np.where(np.isnan(X), m["med"], X)
    out = np.full(len(X), m["base"])
    for t in m["trees"]:
        out = out + m["lr"] * np.array([m["apply"](t, x) for x in X])
    return out


SHAPE_COLS = ["rate_m_yr", "curvature", "orientation", "water_width_m", "near_water_frac", "land_width_m"]


def add_shape_model(cases: list[dict[str, Any]]) -> dict[str, Any]:
    """Predict the half-trend residual from shape predictors, leave-one-window-out per pilot."""
    if len(cases) < 60:
        return {"status": "too_few_cases", "cases": len(cases)}
    X = np.asarray([[c[k] for k in SHAPE_COLS] for c in cases], dtype=float)
    resid = np.asarray([c["observed_m"] - c["half_trend_m"] for c in cases])
    groups = np.asarray([f"{c['pilot']}:{c['window']}" for c in cases])
    for g in np.unique(groups):
        tr, te = groups != g, groups == g
        m = _gbm_fit(X[tr], resid[tr])
        corr = _gbm_predict(m, X[te])
        for i, k in zip(np.where(te)[0], corr):
            cases[i]["shape_gbm_m"] = cases[i]["half_trend_m"] + float(k)
    return {"status": "fitted", "cases": len(cases), "folds": int(len(np.unique(groups)))}


# --------------------------------------------------------- band calibration
def band_calibration(cases: list[dict[str, Any]]) -> dict[str, Any]:
    """Coverage of the app's 90% band using each transect's own earlier half-trend errors."""
    by_t: dict[str, list[dict]] = {}
    for c in sorted(cases, key=lambda c: c["target_year"]):
        by_t.setdefault(f"{c['pilot']}:{c['window']}:{c['transect']}", []).append(c)
    z_scores = []
    for seq in by_t.values():
        errs: list[float] = []
        for c in seq:
            e = c["observed_m"] - c["half_trend_m"]
            if len(errs) >= 2:
                sigma = max(15.0, math.sqrt(np.mean(np.square(errs))))
                z_scores.append(abs(e) / (sigma * math.sqrt(max(c["lead_years"], 0.25))))
            errs.append(e)
    if not z_scores:
        return {"status": "insufficient"}
    z = np.asarray(z_scores)
    return {"status": "available", "n": int(z.size),
            "coverage_at_1_645_pct": round(float(np.mean(z <= 1.645)) * 100, 1),
            "multiplier_for_90pct": round(float(np.quantile(z, 0.9)), 3),
            "multiplier_for_50pct": round(float(np.quantile(z, 0.5)), 3)}


def _mae(cases, key):
    v = [abs(c[key] - c["observed_m"]) for c in cases if key in c]
    return round(float(np.mean(v)), 1) if v else None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region-id", action="append", choices=PILOTS)
    args = ap.parse_args()
    all_cases: list[dict[str, Any]] = []
    for pilot in args.region_id or PILOTS:
        all_cases += run_pilot(pilot)
    shape = add_shape_model(all_cases)
    bands = band_calibration(all_cases)
    models = ["no_change_m", "trend_m", "half_trend_m"] + (["shape_gbm_m"] if shape["status"] == "fitted" else [])
    summary: dict[str, Any] = {"cases": len(all_cases), "shape_model": shape, "band_calibration": bands, "groups": {}}

    def grp(name, sel):
        summary["groups"][name] = {"n": len(sel), **{m: _mae(sel, m) for m in models}}

    grp("all", all_cases)
    for pilot in PILOTS:
        grp(pilot, [c for c in all_cases if c["pilot"] == pilot])
    for w, (s, f, l) in enumerate(WINDOWS):
        grp(f"window {f}-{l}", [c for c in all_cases if c["window"] == w])
    grp("issue image Landsat", [c for c in all_cases if c["issue_source"] == "landsat"])
    grp("issue image Sentinel-2", [c for c in all_cases if c["issue_source"] == "sentinel-2"])
    # how often each model is best, per case
    wins = {m: 0 for m in models}
    for c in all_cases:
        best = min(models, key=lambda m: abs(c.get(m, np.inf) - c["observed_m"]))
        wins[best] += 1
    summary["best_model_share"] = {m: round(v / max(1, len(all_cases)), 3) for m, v in wins.items()}

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if all_cases:
        write_csv(OUT_DIR / "cases.csv", all_cases)
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    write_report(summary, models)
    print(json.dumps(summary["groups"], indent=1))
    print(json.dumps({k: summary[k] for k in ("shape_model", "band_calibration", "best_model_share")}, indent=1))


def write_report(s: dict[str, Any], models: list[str]) -> None:
    names = {"no_change_m": "No change", "trend_m": "Trend", "half_trend_m": "Half-trend", "shape_gbm_m": "Half-trend + shape model"}
    L = ["# Jamuna long-record bankline backtest (1988–2026)", "",
         "*Generated by `scripts/backtest_jamuna_long.py`.* Landsat 5/7/8 (1988–2017) and Sentinel-2 (2018–2026) "
         "post-monsoon water masks on one 10 m grid. Each window seeds its own transects from its start year and only "
         "forecasts later Decembers (no look-ahead). Mean absolute error of the predicted water-edge position, metres.", "",
         "| Group | Cases | " + " | ".join(names[m] for m in models) + " |", "|---|---:|" + "---:|" * len(models)]
    for g, v in s["groups"].items():
        L.append(f"| {g} | {v['n']} | " + " | ".join(str(v[m]) for m in models) + " |")
    b = s["band_calibration"]
    if b.get("status") == "available":
        L += ["", f"**Uncertainty bands:** the app's 90% band (1.645 × earlier RMSE × √lead) contained "
                  f"{b['coverage_at_1_645_pct']}% of {b['n']} outcomes. A multiplier of {b['multiplier_for_90pct']} "
                  f"gives 90% coverage ({b['multiplier_for_50pct']} for 50%)."]
    L += ["", f"Shape model: {s['shape_model']}. Best-model share per case: {s['best_model_share']}.", "",
          "Limits: satellite water edges (stage and classification affect them), Landsat 30 m resampled to 10 m, "
          "east-west transects, correlated neighbouring cases.", ""]
    REPORT_MD.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
