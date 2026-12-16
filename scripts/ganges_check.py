"""Ganges between Kushtia and Pabna: two new reaches none of the erosion models were fitted on.

Added for the CEGIS 2026 forecast sites (docs/guides/cegis-2026-check.md). Same checks as padma_rajshahi
(scripts/rajshahi_check.py), but the risk score tested is the deployed Bank-Risk v3
(.data/research/bank_protection/risk_model_v3.json), applied unchanged:

1. Year-ahead backtest per reach: no change vs half-trend, paired bootstrap over transects.
2. Bank-Risk v3 on cases built the way the map draws its transects (bank_risk_extend.collect), targets 2015-2026,
   with U-Net inputs from the model trained on targets <= 2014 (time-held-out), against the Padma base rate.

Writes .data/research/ganges/summary.json
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_erosion_pooling as bep  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import bank_protection_check as bpc  # noqa: E402
import bank_risk_extend as bre  # noqa: E402
import bank_risk_score as brs  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402

SITES = ("ganges_hardinge", "ganges_pabna")
RL = settings.DATA_DIR / "reference" / "river_long_masks"
OUT = settings.DATA_DIR / "research" / "ganges" / "summary.json"
V3 = json.loads((settings.DATA_DIR / "research" / "bank_protection" / "risk_model_v3.json").read_text(encoding="utf-8"))["main"]


def backtest(site: str) -> dict:
    cases = bep.collect(site, RL, bjl.WINDOWS, transpose=True)
    for c in cases:
        c["pred"] = bep.predictions(c)
    if not cases:
        return {"cases": 0}
    res = {"cases": len(cases), "transects": len({(c["window"], c["transect"]) for c in cases}),
           "mae_no_change_m": round(bep.mae(cases, "no_change"), 1),
           "mae_half_trend_m": round(bep.mae(cases, "half_trend"), 1)}
    rng = np.random.default_rng(0)
    keys = sorted({(c["window"], c["transect"]) for c in cases})
    by = {k: [c for c in cases if (c["window"], c["transect"]) == k] for k in keys}
    diffs = []
    for _ in range(2000):
        cs = [c for i in rng.integers(0, len(keys), len(keys)) for c in by[keys[i]]]
        diffs.append(bep.mae(cs, "half_trend") - bep.mae(cs, "no_change"))
    res["half_minus_no_change_ci95_m"] = [round(float(np.percentile(diffs, 2.5)), 1), round(float(np.percentile(diffs, 97.5)), 1)]
    return res


def v3_prob(cases: list[dict]) -> np.ndarray:
    X = bpc.X_v3(cases, dummies=True)
    return 1 / (1 + np.exp(-(X @ np.array(V3["coef"]) + V3["intercept"])))


def main() -> None:
    roots = {s: (RL, bool(brm.SITES.get(s, {}).get("transpose"))) for s in SITES}
    allc = json.loads((bbc.OUT / "extend_cases.json").read_text(encoding="utf-8"))
    base = float(np.mean([c["retreat_gt50"] for c in allc if c["group"] == "padma"]))
    out: dict = {"padma_base_rate_pct": round(100 * base, 1), "sites": {}}
    pooled_y, pooled_p = [], []
    for site in SITES:
        rec: dict = {"backtest": backtest(site)}
        cases = [c for c in bre.collect(site, RL, "padma") if c["target"] >= brs.FIRST_TARGET]
        if cases:
            bre.unet_features(cases, roots)
            cases = [c for c in cases if c.get("unet_p") is not None]
        if cases:
            y = np.array([c["retreat_gt50"] for c in cases], float)
            p = v3_prob(cases)
            rec.update({"risk_cases": len(cases), "retreat_gt50_pct": round(100 * float(y.mean()), 1),
                        "mean_predicted_pct": round(100 * float(p.mean()), 1),
                        "brier_v3": round(float(np.mean((p - y) ** 2)), 4),
                        "brier_padma_base_rate": round(float(np.mean((base - y) ** 2)), 4),
                        "kinds": {k: sum(1 for c in cases if (c["kind"] == "char" and k == "char") or
                                         (c["kind"] != "char" and k == ("braided" if c["braided"] else "bank")))
                                  for k in ("bank", "braided", "char")}})
            if len(set(y.tolist())) > 1:
                rec["auc_v3"] = round(float(roc_auc_score(y, p)), 3)
                m3 = np.array([c["max3_m"] or 0.0 for c in cases])
                rec["auc_max3_only"] = round(float(roc_auc_score(y, m3)), 3)
            pooled_y += y.tolist()
            pooled_p += p.tolist()
        out["sites"][site] = rec
        print(site, json.dumps(rec), flush=True)
    if pooled_y and len(set(pooled_y)) > 1:
        y, p = np.array(pooled_y), np.array(pooled_p)
        out["pooled"] = {"cases": len(y), "retreat_gt50_pct": round(100 * float(y.mean()), 1),
                         "mean_predicted_pct": round(100 * float(p.mean()), 1),
                         "auc_v3": round(float(roc_auc_score(y, p)), 3),
                         "brier_v3": round(float(np.mean((p - y) ** 2)), 4),
                         "brier_padma_base_rate": round(float(np.mean((base - y) ** 2)), 4)}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps(out.get("pooled"), indent=1))


if __name__ == "__main__":
    main()
