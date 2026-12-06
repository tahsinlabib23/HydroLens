"""Pinned banks: should the forecast stop extrapolating where a bank has stopped moving?

BWDB has armoured long stretches of the Jamuna (geo-bags, revetments, hard points). A protected bank stops
moving, but half-trend keeps extrapolating its earlier retreat. Signature in the masks: a transect whose last
K yearly edge positions stay within P metres. Rule tested: if pinned, forecast no change; else half-trend.

Same cases as scripts/backtest_jamuna_long.py (independent decade windows, transects seeded per window).
K and P are chosen leave-one-window-out on the other windows, so the score is honest.

Writes .data/research/pinned_banks/summary.json and docs/guides/pinned-banks-backtest.md.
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

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

OUT = settings.DATA_DIR / "research" / "pinned_banks" / "summary.json"
REPORT = ROOT / "docs" / "guides" / "pinned-banks-backtest.md"
KS, PS = (2, 3, 4), (15.0, 20.0, 30.0, 45.0)


def cases_for(pilot: str) -> list[dict]:
    scenes = dict(bjl.read_scenes(bjl.IN_DIR, pilot))
    masks, pixel_m = {}, None
    for y, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            masks[y] = src.read(1)
            pixel_m = src.transform.a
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
            for t in transects:
                pi, po = pos[t.id].get(issue), pos[t.id].get(target)
                if pi is None or po is None:
                    continue
                hist = [(scenes[y].observed_on, pos[t.id][y]) for y in sorted(pos[t.id]) if issue - bjl.TRAIN_YEARS < y <= issue]
                rate = bjl._median_rate(hist)
                if rate is None:
                    continue
                lead = (date(target, 12, 15) - scenes[issue].observed_on).days / DAYS_PER_YEAR
                recent = [v for _, v in hist]
                out.append({"pilot": pilot, "window": w, "transect": t.id, "target": target, "obs": po, "last": pi,
                            "half": pi + 0.5 * rate * lead, "rate": rate,
                            "range": {k: (max(recent[-k:]) - min(recent[-k:])) if len(recent) >= k else None for k in KS}})
    return out


def pinned(c: dict, k: int, p: float) -> bool:
    r = c["range"].get(k)
    return r is not None and r <= p


def mae(cs: list[dict], k: int | None, p: float | None) -> float:
    return float(np.mean([abs(c["obs"] - (c["last"] if (k and pinned(c, k, p)) else c["half"])) for c in cs]))


def main() -> None:
    cases = [c for pilot in bjl.PILOTS for c in cases_for(pilot)]
    windows = sorted({c["window"] for c in cases})
    err_half, err_rule, picks, n_pinned = [], [], [], 0
    for w in windows:
        train, test = [c for c in cases if c["window"] != w], [c for c in cases if c["window"] == w]
        k, p = min(((k, p) for k in KS for p in PS), key=lambda kp: mae(train, *kp))
        if mae(train, k, p) >= mae(train, None, None):
            k = p = None  # the rule doesn't help on the other windows: keep half-trend
        picks.append({"held_out_window": w, "K": k, "P_m": p})
        for c in test:
            pin = bool(k) and pinned(c, k, p)
            n_pinned += pin
            err_half.append(abs(c["obs"] - c["half"]))
            err_rule.append(abs(c["obs"] - (c["last"] if pin else c["half"])))
    d = np.asarray(err_half) - np.asarray(err_rule)
    rng = np.random.default_rng(0)
    boots = [float(np.mean(rng.choice(d, len(d)))) for _ in range(2000)]
    grid = [{"K": k, "P_m": p, "pinned_share": round(float(np.mean([pinned(c, k, p) for c in cases])), 3),
             "mae_m": round(mae(cases, k, p), 1),
             "mae_pinned_half_m": round(float(np.mean([abs(c["obs"] - c["half"]) for c in cases if pinned(c, k, p)])), 1)
             if any(pinned(c, k, p) for c in cases) else None,
             "mae_pinned_nochange_m": round(float(np.mean([abs(c["obs"] - c["last"]) for c in cases if pinned(c, k, p)])), 1)
             if any(pinned(c, k, p) for c in cases) else None} for k in KS for p in PS]
    res = {"cases": len(cases), "mae_half_trend_m": round(float(np.mean(err_half)), 1),
           "mae_pinned_rule_m": round(float(np.mean(err_rule)), 1), "gain_m": round(float(d.mean()), 2),
           "gain_95ci_m": [round(float(np.percentile(boots, 2.5)), 2), round(float(np.percentile(boots, 97.5)), 2)],
           "pinned_test_cases": int(n_pinned), "loo_window_picks": picks, "all_case_grid": grid}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in res.items() if k != "all_case_grid"}, indent=1))
    for g in grid:
        print(g)
    L = ["# Pinned banks: stop extrapolating where the bank has stopped?", "",
         "*Generated by `scripts/backtest_pinned_banks.py`.* A transect is *pinned* when its last K yearly edge positions "
         "stay within P metres (the signature of bank protection). Rule: forecast no change on pinned transects, half-trend "
         "elsewhere. K and P chosen leave-one-window-out.", "",
         f"| Forecast | MAE ({res['cases']} cases) |", "|---|---|",
         f"| Half-trend (the app today) | {res['mae_half_trend_m']} m |", f"| Pinned rule | {res['mae_pinned_rule_m']} m |", "",
         f"Gain {res['gain_m']} m (95% CI {res['gain_95ci_m'][0]} to {res['gain_95ci_m'][1]}); {res['pinned_test_cases']} held-out "
         "cases were flagged as pinned.", "",
         "All cases, by threshold (how often pinned, and on pinned cases the error of half-trend vs no change):", "",
         "| K years | P | Share pinned | MAE overall | Pinned: half-trend | Pinned: no change |", "|---|---|---|---|---|---|"]
    for g in grid:
        L.append(f"| {g['K']} | {g['P_m']:.0f} m | {g['pinned_share']} | {g['mae_m']} m | {g['mae_pinned_half_m']} m | {g['mae_pinned_nochange_m']} m |")
    REPORT.write_text("\n".join(L) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
