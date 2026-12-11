"""Can a combined score say how likely a bank is to retreat more than 50 m next year?

Cases come from scripts/bank_band_calibration.py (all Jamuna / Meghna / Padma reaches, app-style history,
no look-ahead). Only targets 2015-2026 are used, so the 2D U-Net (`unet_deep_scaled.pt`, trained on targets
<= 2014) is time-held-out on every reach and fully unseen on four.

Scores compared on the same cases, each fitted leave-one-reach-out (fit on the other reaches, test on the
held reach; the river's base rate is also taken from the other reaches):
  base_rate     the river's share of >50 m retreats (climatology)
  app_normal    the app's current P(retreat > 50 m) from its normal band
  max3          logistic on the largest yearly retreat in the last 3 years
  unet          logistic on the U-Net's probability that land just behind the bank becomes water
  combined      logistic on max3 + U-Net + own rate + mean yearly move + river

Writes .data/research/bank_bands/risk_summary.json, risk_model.json and docs/guides/bank-risk-score.md.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import torch
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from backtest_jamuna_banklines import seed_transects  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402
import jamunet_deep_test as jdt  # noqa: E402
import jamunet_pilot as jp  # noqa: E402
import jamunet_stage2 as js  # noqa: E402

OUT = bbc.OUT
MODEL = settings.DATA_DIR / "research" / "jamunet_scaleup" / "unet_deep_scaled.pt"
REPORT = ROOT / "docs" / "guides" / "bank-risk-score.md"
FIRST_TARGET = 2015
STRIP_M = 100.0   # land strip behind the last bank in which the U-Net's erosion probability is read
GROUPS = ("jamuna", "meghna", "padma")


def unet_features(cases: list[dict]) -> None:
    model = jdt.DeepUNet()
    model.load_state_dict(torch.load(MODEL, map_location="cpu", weights_only=True))
    model.eval()
    roots = {r: (root, bool(brm.SITES.get(r, {}).get("transpose"))) for r, root, _, _ in bbc.REACHES}
    for reach in sorted({c["reach"] for c in cases}):
        root, tr = roots[reach]
        scenes, full, coarse, px, agg = js.load(reach, root, tr)
        geo = {}
        for w, (seed, _, _) in enumerate(bjl.WINDOWS):
            if seed in full:
                geo[w] = {t.id: t for t in seed_transects(full[seed], px, px)}
        probs: dict[int, np.ndarray] = {}
        for c in (c for c in cases if c["reach"] == reach):
            t = c["target"]
            if t not in probs:
                yrs = [t - jp.HIST + i for i in range(jp.HIST)]
                if not all(y in coarse for y in yrs):
                    probs[t] = None
                else:
                    x = np.stack([coarse[y] for y in yrs])
                    for i in range(1, jp.HIST):
                        x[i] = np.where(np.isfinite(x[i]), x[i], x[i - 1])
                    probs[t] = (jdt.predict16(model, x), x[-1])
            tri = geo.get(c["window"], {}).get(c["transect"])
            if probs[t] is None or tri is None:
                c["unet_p"] = None
                continue
            prob, last = probs[t]
            edge_col = tri.water_col - int(round(c["last_m"] / px))
            cols = np.arange(edge_col - int(STRIP_M / px), edge_col + 1) // agg
            row = tri.row // agg
            cols = cols[(cols >= 0) & (cols < prob.shape[1])]
            if row >= prob.shape[0] or cols.size == 0:
                c["unet_p"] = None
                continue
            land = np.isfinite(last[row, cols]) & (last[row, cols] < 0.5)
            c["unet_p"] = float(prob[row, cols][land].max()) if land.any() else float(prob[row, cols].max())
        print(f"{reach}: U-Net features done", flush=True)


def design(cases: list[dict], which: str) -> np.ndarray:
    m3 = np.array([max(0.0, c["max3_m"] or 0.0) for c in cases])
    up = np.array([c["unet_p"] for c in cases])
    if which == "max3":
        return np.log1p(m3)[:, None]
    if which == "unet":
        return np.log(np.clip(up, 1e-3, 1 - 1e-3) / (1 - np.clip(up, 1e-3, 1 - 1e-3)))[:, None]
    rate = np.array([c["own_rate"] for c in cases])
    mv = np.array([c["mean_abs_move_m"] for c in cases])
    grp = np.array([[c["group"] == g for g in GROUPS[1:]] for c in cases], float)
    return np.column_stack([design(cases, "max3"), design(cases, "unet"), np.sign(rate) * np.log1p(np.abs(rate)),
                            np.log1p(mv), grp])


def brier(p, o) -> float:
    return float(np.mean((np.asarray(p) - np.asarray(o)) ** 2))


def main() -> None:
    rows = json.loads((OUT / "cases.json").read_text(encoding="utf-8"))
    cases = [r for r in rows if r["group"] in GROUPS and r["target"] >= FIRST_TARGET]
    unet_features(cases)
    cases = [c for c in cases if c["unet_p"] is not None]
    y = np.array([c["retreat_gt50"] for c in cases], float)
    reaches = sorted({c["reach"] for c in cases})
    preds = {k: np.zeros(len(cases)) for k in ("base_rate", "app_normal", "max3", "unet", "combined")}
    for re in reaches:
        te = np.array([c["reach"] == re for c in cases])
        tr = ~te
        g = cases[int(np.flatnonzero(te)[0])]["group"]
        same = tr & np.array([c["group"] == g for c in cases])
        preds["base_rate"][te] = y[same].mean() if same.any() else y[tr].mean()
        preds["app_normal"][te] = [c["p_gt50"] for c, k in zip(cases, te) if k]
        for k in ("max3", "unet", "combined"):
            X = design(cases, k)
            lr = LogisticRegression(C=1.0, max_iter=1000).fit(X[tr], y[tr])
            preds[k][te] = lr.predict_proba(X[te])[:, 1]
    res = {"cases": len(cases), "reaches": len(reaches), "retreat_gt50_pct": round(100 * y.mean(), 1), "scores": {}}
    top = max(1, int(round(0.2 * len(y))))
    for k, p in preds.items():
        order = np.argsort(-p)[:top]
        res["scores"][k] = {"auc": round(float(roc_auc_score(y, p)), 3) if k != "base_rate" or len(set(p)) > 1 else 0.5,
                            "brier": round(brier(p, y), 4), "top20pct_hit_rate_pct": round(100 * y[order].mean(), 1),
                            "mean_prob_pct": round(100 * float(np.mean(p)), 1)}
    # reliability of the combined score in 5 bins
    p = preds["combined"]
    bins = np.quantile(p, np.linspace(0, 1, 6))
    res["combined_reliability"] = [
        {"pred_pct": round(100 * float(p[(p >= a) & (p <= b)].mean()), 1),
         "obs_pct": round(100 * float(y[(p >= a) & (p <= b)].mean()), 1), "n": int(((p >= a) & (p <= b)).sum())}
        for a, b in zip(bins[:-1], bins[1:])]
    per = {}
    for re in reaches:
        m = np.array([c["reach"] == re for c in cases])
        if len(set(y[m])) > 1:
            per[re] = {k: round(float(roc_auc_score(y[m], preds[k][m])), 3) for k in ("app_normal", "max3", "unet", "combined")}
    res["auc_by_reach"] = per
    # final model on all cases, for the app
    X = design(cases, "combined")
    lr = LogisticRegression(C=1.0, max_iter=1000).fit(X, y)
    model = {"features": ["log1p(max3_m)", "logit(unet_p)", "signed log1p(own_rate)", "log1p(mean_abs_move_m)",
                          "is_meghna", "is_padma"],
             "coef": [round(float(v), 5) for v in lr.coef_[0]], "intercept": round(float(lr.intercept_[0]), 5),
             "strip_m": STRIP_M, "trained_cases": len(cases), "target_years": f"{FIRST_TARGET}-2026"}
    (OUT / "risk_model.json").write_text(json.dumps(model, indent=1), encoding="utf-8")
    (OUT / "risk_summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
