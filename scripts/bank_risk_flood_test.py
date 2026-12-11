"""Does monsoon flood size make the bank-risk score better?

Earlier (erosion_flood_driver.py) flood size did not help the *position* forecast at Sariakandi / Kazipur. This
tests the *risk score* (P(retreat > 50 m)) on all reaches, with the v3 cases (scripts/bank_risk_extend.py +
recent span), targets 2015-2024 (the cached GloFAS v4 daily series end in 2024).

Flood size per reach and monsoon (June-October), from the cached daily GloFAS discharge
(.data/research/flood_daily/raw, no download), each relative to that point's median annual peak 1997-2024:
  peak    log(peak / median annual peak)
  days    log1p(days with flow above the median annual peak)
Reach -> GloFAS point: Jamuna upper reaches Bahadurabad, the pilots their own cells, the lower Jamuna Kazipur,
Padma Goalundo, Rajshahi Hardinge (Ganges), Lower Meghna Goalundo + Bhairab (the two rivers that meet above it),
Teesta Dalia.

Two versions, each against v3 on the same cases:
  this_year   the flood of the target monsoon (not known in December: an upper bound; if even this does not help,
              flood size is a dead end for the score)
  last_year   the flood of the monsoon before the issue date (known when the forecast is issued)
Held out two ways: by reach, and by target year (the flood is shared by every bank in a year, so the year-held-out
test is the one that says whether it generalises to an unseen flood). 95 % intervals resample whole years.

Rule set before running: a version is useful only if it lowers the year-held-out Brier with a 95 % interval below
zero. Writes .data/research/bank_flood/summary.json.
"""
from __future__ import annotations

import json
import math
import sys
from datetime import date
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import bank_protection_check as bpc  # noqa: E402
import bank_risk_extend as bre  # noqa: E402

RAW = settings.DATA_DIR / "research" / "flood_daily" / "raw"
OUT = settings.DATA_DIR / "research" / "bank_flood"
LAST_FLOOD_YEAR = 2024
POINTS = {
    "jamuna_chilmari": ["bahadurabad_jamuna"], "jamuna_gaibandha": ["bahadurabad_jamuna"],
    "jamuna_bahadurabad": ["bahadurabad_jamuna"], "sariakandi": ["sariakandi"], "kazipur": ["kazipur"],
    "jamuna_sirajganj_hotspots": ["kazipur"], "jamuna_chouhali": ["kazipur"], "jamuna_bera": ["kazipur"],
    "padma_rajbari": ["goalundo_padma"], "padma_23p62_90p04": ["goalundo_padma"],
    "padma_munshiganj": ["goalundo_padma"], "padma_shariatpur": ["goalundo_padma"],
    "padma_rajshahi": ["hardinge_ganges"],
    "chandpur_meghna": ["goalundo_padma", "bhairab_meghna"], "haimchar_meghna": ["goalundo_padma", "bhairab_meghna"],
    "meghna_char_bhairabi": ["goalundo_padma", "bhairab_meghna"],
    "meghna_bhola_east": ["goalundo_padma", "bhairab_meghna"],
    "teesta_dalia": ["dalia_teesta"],
}


def daily(points: list[str]) -> dict[date, float]:
    tot: dict[date, float] = {}
    for i, name in enumerate(points):
        d = json.loads((RAW / f"glofas_{name}.json").read_text(encoding="utf-8"))
        for k, v in d.items():
            if v is None:
                continue
            day = date.fromisoformat(k)
            if i == 0:
                tot[day] = float(v)
            elif day in tot:
                tot[day] += float(v)
    return tot


def flood_table(points: list[str]) -> dict[int, dict[str, float]]:
    q = daily(points)
    years = sorted({d.year for d in q})
    peaks = {}
    for y in years:
        vals = [v for d, v in q.items() if d.year == y and 6 <= d.month <= 10]
        if len(vals) >= 140:
            peaks[y] = max(vals)
    ref = float(np.median(list(peaks.values())))
    out = {}
    for y, pk in peaks.items():
        days = sum(1 for d, v in q.items() if d.year == y and 6 <= d.month <= 10 and v > ref)
        out[y] = {"peak": math.log(pk / ref), "days": math.log1p(days), "peak_ratio": pk / ref, "days_above": days}
    return out


def add_floods(cases: list[dict]) -> list[dict]:
    tables = {tuple(v): flood_table(v) for v in {tuple(v) for v in POINTS.values()}}
    keep = []
    for c in cases:
        tab = tables[tuple(POINTS[c["reach"]])]
        now, prev = tab.get(c["target"]), tab.get(c["target"] - 1)
        if now is None or prev is None or c["target"] > LAST_FLOOD_YEAR:
            continue
        c["flood_now"] = (now["peak"], now["days"])
        c["flood_prev"] = (prev["peak"], prev["days"])
        keep.append(c)
    return keep


def design(cs, which: str, dummies: bool) -> np.ndarray:
    X = bpc.X_v3(cs, dummies) if dummies else bre.X_of(cs, extra=True, dummies=False)  # Teesta keeps v2 features
    if which == "base":
        return X
    return np.column_stack([X, np.array([c[f"flood_{which}"] for c in cs])])


def brier_ci_by_year(pa, pb, y, years, n=2000, seed=0) -> list[float]:
    return bpc.paired_brier_ci(pa, pb, y, years, n=n, seed=seed)


def evaluate(cs: list[dict], dummies: bool) -> dict:
    y = np.array([c["retreat_gt50"] for c in cs], float)
    years = np.array([c["target"] for c in cs])
    reach = np.array([c["reach"] if dummies else c["block"] for c in cs])
    res = {"cases": len(cs), "years": sorted(set(years.tolist())), "retreat_gt50_pct": round(100 * float(y.mean()), 1)}
    for split, groups in (("year_held_out", years), ("reach_held_out", reach)):
        p = {k: bpc.held_out(cs, design(cs, k, dummies), groups) for k in ("base", "now", "prev")}
        r = {k: bpc.sc(v, y) for k, v in p.items()}
        r["now_minus_base_brier_ci95"] = brier_ci_by_year(p["base"], p["now"], y, years)
        r["prev_minus_base_brier_ci95"] = brier_ci_by_year(p["base"], p["prev"], y, years)
        res[split] = r
    # year by year: flood size against the share of > 50 m retreats (pooled over the river's reaches)
    by = {}
    for yr in sorted(set(years.tolist())):
        m = years == yr
        by[yr] = {"retreat_gt50_pct": round(100 * float(y[m].mean()), 1), "n": int(m.sum()),
                  "mean_peak_ratio": round(float(np.mean([math.exp(c["flood_now"][0]) for c, k in zip(cs, m) if k])), 2)}
    res["by_year"] = by
    yy = sorted(by)
    if len(yy) >= 5:
        from scipy.stats import spearmanr
        res["spearman_flood_vs_retreat_share"] = round(float(spearmanr([by[k]["mean_peak_ratio"] for k in yy],
                                                                       [by[k]["retreat_gt50_pct"] for k in yy])[0]), 2)
    fit = LogisticRegression(C=bpc.C, max_iter=3000).fit(design(cs, "now", dummies), y)
    res["flood_coef_now_peak_days"] = [round(float(v), 3) for v in fit.coef_[0][-2:]]
    fit = LogisticRegression(C=bpc.C, max_iter=3000).fit(design(cs, "prev", dummies), y)
    res["flood_coef_prev_peak_days"] = [round(float(v), 3) for v in fit.coef_[0][-2:]]
    for k in ("now", "prev"):
        b, f = res["year_held_out"]["base"]["brier"], res["year_held_out"][k]["brier"]
        res[f"useful_{k}"] = bool(f < b and res["year_held_out"][f"{k}_minus_base_brier_ci95"][1] < 0)
    return res


def main() -> None:
    cases = add_floods(json.loads(bpc.CASES.read_text(encoding="utf-8")))
    out = {}
    groups = {"jamuna": ["jamuna"], "meghna": ["meghna"], "padma": ["padma"], "all_main": list(bre.RIVERS)}
    for name, rivers in groups.items():
        cs = [c for c in cases if c["group"] in rivers]
        if cs:
            out[name] = evaluate(cs, dummies=True)
    tc = [c for c in cases if c["group"] == "teesta"]
    if tc:
        out["teesta"] = evaluate(tc, dummies=False)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    for k, v in out.items():
        yh = v["year_held_out"]
        print(f"{k:9s} n={v['cases']:5d} years={len(v['years'])} rho={v.get('spearman_flood_vs_retreat_share')} | "
              f"Brier base {yh['base']['brier']} now {yh['now']['brier']} {yh['now_minus_base_brier_ci95']} "
              f"prev {yh['prev']['brier']} {yh['prev_minus_base_brier_ci95']} | useful now={v['useful_now']} "
              f"prev={v['useful_prev']} | coef now {v['flood_coef_now_peak_days']} prev {v['flood_coef_prev_peak_days']}")


if __name__ == "__main__":
    main()
