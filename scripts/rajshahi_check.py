"""Padma (Ganges) at Rajshahi: a reach none of the erosion models were fitted on.

1. Year-ahead backtest, half-trend vs no change (same windows / rules as the other rivers), with a paired
   bootstrap over transects.
2. Band coverage with the Padma multipliers (fitted on the four lower-Padma reaches).
3. Risk score: the combined logistic (risk_model.json, fitted without Rajshahi) with U-Net inputs from the
   model trained on targets <= 2014, scored on 2015-2026 targets, against the Padma base rate (other Padma
   reaches) and the app's normal-band probability.
Last window seeded on 2013 (the 2012 scene is SLC-off striped).

Writes .data/research/rajshahi/summary.json and docs/guides/padma-rajshahi.md.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import bank_forecast as bf, settings  # noqa: E402
import backtest_erosion_pooling as bep  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import bank_risk_score as brs  # noqa: E402

SITE = "padma_rajshahi"
OUT = settings.DATA_DIR / "research" / "rajshahi" / "summary.json"
RL = settings.DATA_DIR / "reference" / "river_long_masks"


def backtest() -> dict:
    cases = bep.collect(SITE, RL, bjl.WINDOWS, transpose=True)
    for c in cases:
        c["pred"] = bep.predictions(c)
    if not cases:
        return {"cases": 0}
    res = {"cases": len(cases), "transects": len({(c["window"], c["transect"]) for c in cases}),
           "mae_no_change_m": round(bep.mae(cases, "no_change"), 1),
           "mae_half_trend_m": round(bep.mae(cases, "half_trend"), 1),
           "median_abs_year_move_m": round(float(np.median([abs(c["observed_m"] - c["last_m"]) for c in cases])), 1),
           "per_window": {str(bjl.WINDOWS[w]): {"cases": len(cw), "no_change": round(bep.mae(cw, "no_change"), 1),
                                                "half_trend": round(bep.mae(cw, "half_trend"), 1)}
                          for w in sorted({c["window"] for c in cases})
                          for cw in [[c for c in cases if c["window"] == w]]}}
    rng = np.random.default_rng(0)
    keys = sorted({(c["window"], c["transect"]) for c in cases})
    by = {k: [c for c in cases if (c["window"], c["transect"]) == k] for k in keys}
    diffs = []
    for _ in range(2000):
        cs = [c for i in rng.integers(0, len(keys), len(keys)) for c in by[keys[i]]]
        diffs.append(bep.mae(cs, "half_trend") - bep.mae(cs, "no_change"))
    res["half_minus_no_change_ci95_m"] = [round(float(np.percentile(diffs, 2.5)), 1), round(float(np.percentile(diffs, 97.5)), 1)]
    return res


def bands_and_risk(method: str) -> dict:
    rows = bbc.collect(SITE, RL, "padma", method)
    out = {"band_cases": len(rows)}
    if rows:
        z90, z50 = settings.BANK_BAND_Z["padma"]
        zz = np.array([abs(r["obs_m"] - r["central_m"]) / r["sigma_m"] for r in rows])
        out["cover90_old_pct"] = round(100 * float(np.mean([r["in90"] for r in rows])), 1)
        out["cover90_padma_z_pct"] = round(100 * float(np.mean(zz <= z90)), 1)
        out["cover50_padma_z_pct"] = round(100 * float(np.mean(zz <= z50)), 1)
    cases = [r for r in rows if r["target"] >= brs.FIRST_TARGET]
    if not cases:
        return out
    bbc.REACHES.append((SITE, RL, "padma", method)) if SITE not in {r[0] for r in bbc.REACHES} else None
    brs.unet_features(cases)
    cases = [c for c in cases if c["unet_p"] is not None]
    y = np.array([c["retreat_gt50"] for c in cases], float)
    model = json.loads((brs.OUT / "risk_model.json").read_text(encoding="utf-8"))
    X = brs.design(cases, "combined")
    p = 1 / (1 + np.exp(-(X @ np.array(model["coef"]) + model["intercept"])))
    allc = json.loads((bbc.OUT / "cases.json").read_text(encoding="utf-8"))
    base = float(np.mean([r["retreat_gt50"] for r in allc if r["group"] == "padma" and r["target"] >= brs.FIRST_TARGET]))
    app = np.array([c["p_gt50"] for c in cases])
    out.update({"risk_cases": len(cases), "retreat_gt50_pct": round(100 * y.mean(), 1),
                "padma_base_rate_pct": round(100 * base, 1),
                "brier_combined": round(float(np.mean((p - y) ** 2)), 4),
                "brier_base_rate": round(float(np.mean((base - y) ** 2)), 4),
                "brier_app_normal": round(float(np.mean((app - y) ** 2)), 4),
                "mean_predicted_pct": round(100 * float(p.mean()), 1)})
    if len(set(y)) > 1:
        out["auc_combined"] = round(float(roc_auc_score(y, p)), 3)
        out["auc_app_normal"] = round(float(roc_auc_score(y, app)), 3)
    return out


# The standard last window seeds on the 2012 scene, which at Rajshahi is Landsat 7 SLC-off (striped, 73 % cover):
# only 5 cases formed. Seed that window on the clean 2013 Landsat 8 scene instead (targets 2014-2026).
WINDOWS = ((1992, 1993, 2002), (2002, 2003, 2012), (2013, 2014, 2026))


def main() -> None:
    bjl.WINDOWS = WINDOWS
    bt = backtest()
    print("backtest", json.dumps(bt), flush=True)
    worse = bt.get("half_minus_no_change_ci95_m", [0, 0])
    method = "half_trend" if worse[1] < 0 else "no_change"   # half-trend only if it is reliably better
    res = {"backtest": bt, "chosen_method": method, **bands_and_risk(method)}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
