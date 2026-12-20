"""Flood statistical outlook v2: far-upstream inputs, probability recalibration, more rivers.

Builds on scripts/evaluate_flood_daily.py (same data, targets and leave-one-year-out
protocol) and answers three questions:

1. Does adding the far-upstream river in India (Brahmaputra at Pandu, Barak at
   Silchar, ...) improve 1/3/7-day exceedance forecasts over v1?
2. Does a Platt recalibration (fitted out-of-fold) fix the v1 underconfidence?
3. With --extra-sites, does the model work on rivers it was not trained on
   (leave-one-site-out), and can one model serve Ganges, Teesta, Padma and Meghna too?

Writes .data/models/flood_exceedance_v2.json, .data/research/flood_daily/outlook_v2.json
and docs/guides/flood-outlook-v2.md. Reanalysis-vs-reanalysis: not gauge verification.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import evaluate_flood_daily as efd  # noqa: E402

REPORT_MD = ROOT / "docs" / "guides" / "flood-outlook-v2.md"
OUT_JSON = efd.OUT_DIR / "outlook_v2.json"
THRESHOLDS = (0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6)


def _logit(p: np.ndarray) -> np.ndarray:
    p = np.clip(p, 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def _fit_platt(p: np.ndarray, y: np.ndarray) -> tuple[float, float]:
    w, b = efd._fit_logistic(_logit(p)[:, None], y, l2=1e-3)
    return float(w[0]), float(b)


def _apply_platt(p: np.ndarray, a: float, b: float) -> np.ndarray:
    return 1 / (1 + np.exp(-np.clip(a * _logit(p) + b, -30, 30)))


def _oof(X: np.ndarray, y: np.ndarray, groups: np.ndarray) -> np.ndarray:
    """Out-of-fold logistic predictions, standardizing within each training fold."""
    out = np.full(len(y), np.nan)
    for g in np.unique(groups):
        tr, te = groups != g, groups == g
        if y[tr].min() == y[tr].max():
            continue
        mu, sd = X[tr].mean(0), X[tr].std(0); sd[sd == 0] = 1
        w, b = efd._fit_logistic((X[tr] - mu) / sd, y[tr])
        out[te] = efd._predict((X[te] - mu) / sd, w, b)
    return out


def _calibrated_oof(p: np.ndarray, y: np.ndarray, years: np.ndarray) -> np.ndarray:
    """Platt calibration fitted only on other years' out-of-fold predictions."""
    out = np.full(len(y), np.nan)
    for yr in np.unique(years):
        tr, te = (years != yr) & ~np.isnan(p), years == yr
        a, b = _fit_platt(p[tr], y[tr])
        out[te] = _apply_platt(p[te], a, b)
    return out


def _score(p: np.ndarray, y: np.ndarray, clim: np.ndarray, onset: np.ndarray) -> dict[str, Any]:
    ok = ~np.isnan(p)
    p, y, clim, onset = p[ok], y[ok], clim[ok], onset[ok]
    yb = y.astype(bool)
    bs, bc = efd._brier(p, y), efd._brier(clim, y)
    best = max(({"p_threshold": t, **efd._contingency(p >= t, yb)} for t in THRESHOLDS), key=lambda c: c["csi"] or 0)
    return {"n": int(len(y)), "event_rate": round(float(y.mean()), 4), "auc": efd._r(efd._auc(p, y)),
            "brier_skill": round(1 - bs / bc, 3) if bc else None,
            "onset_auc": efd._r(efd._auc(p[onset], y[onset])), "best_csi": best,
            "reliability": efd._reliability(p, y)}


def _clim(y: np.ndarray, years: np.ndarray) -> np.ndarray:
    c = np.zeros(len(y))
    for yr in np.unique(years):
        c[years == yr] = y[years != yr].mean()
    return c


def evaluate(rows: list[dict[str, Any]], core_sites: set[str]) -> dict[str, Any]:
    site = np.asarray([r["site"] for r in rows])
    years = np.asarray([r["year"] for r in rows])
    monsoon = np.asarray([r["month"] in efd.MONSOON_MONTHS for r in rows])
    onset_all = ~np.asarray([r["exceed_now"] for r in rows], dtype=bool)
    X1 = np.asarray([[r[f] for f in efd.FEATURES] for r in rows], dtype=np.float64)
    X2 = np.asarray([[r[f] for f in efd.FEATURES_V2] for r in rows], dtype=np.float64)
    core = np.isin(site, list(core_sites))
    res: dict[str, Any] = {"leads": {}}
    for lead in efd.LEADS:
        y = np.asarray([r[f"y_{lead}d"] for r in rows], dtype=np.float64)
        out: dict[str, Any] = {}
        # 1-2: core sites, v1 vs v2, raw vs calibrated (monsoon)
        yc, yrc, mc = y[core], years[core], monsoon[core]
        clim = _clim(yc, yrc)
        p1 = _oof(X1[core], yc, yrc)
        p2 = _oof(X2[core], yc, yrc)
        p2c = _calibrated_oof(p2, yc, yrc)
        on = onset_all[core]
        out["core_v1"] = _score(p1[mc], yc[mc], clim[mc], on[mc])
        out["core_v2"] = _score(p2[mc], yc[mc], clim[mc], on[mc])
        out["core_v2_calibrated"] = _score(p2c[mc], yc[mc], clim[mc], on[mc])
        # 3: all sites (if extra), LOYO pooled and leave-one-site-out
        if (~core).any():
            clim_all = _clim(y, years)
            pa = _calibrated_oof(_oof(X2, y, years), y, years)
            out["all_sites_v2_calibrated_loyo"] = _score(pa[monsoon], y[monsoon], clim_all[monsoon], onset_all[monsoon])
            p_loso = _oof(X2, y, site)
            per_site = {}
            for s_id in np.unique(site):
                m = (site == s_id) & monsoon
                per_site[str(s_id)] = {k: v for k, v in _score(p_loso[m], y[m], clim_all[m], onset_all[m]).items()
                                       if k in ("n", "event_rate", "auc", "brier_skill", "onset_auc")}
            out["leave_one_site_out_v2_raw"] = per_site
        res["leads"][f"{lead}d"] = out
    return res


def fit_production(rows: list[dict[str, Any]]) -> dict[str, Any]:
    X = np.asarray([[r[f] for f in efd.FEATURES_V2] for r in rows], dtype=np.float64)
    years = np.asarray([r["year"] for r in rows])
    monsoon = np.asarray([r["month"] in efd.MONSOON_MONTHS for r in rows])
    mu, sd = X.mean(0), X.std(0); sd[sd == 0] = 1
    leads, platt, thr = {}, {}, {}
    for lead in efd.LEADS:
        y = np.asarray([r[f"y_{lead}d"] for r in rows], dtype=np.float64)
        w, b = efd._fit_logistic((X - mu) / sd, y)
        leads[f"{lead}d"] = {"intercept": round(b, 5), "weights": {f: round(float(v), 5) for f, v in zip(efd.FEATURES_V2, w)}}
        oof = _oof(X, y, years)
        a, c = _fit_platt(oof, y)
        platt[f"{lead}d"] = {"a": round(a, 5), "b": round(c, 5)}
        pc = _apply_platt(oof, a, c)
        best = max(((t, efd._contingency(pc[monsoon] >= t, y[monsoon].astype(bool))["csi"] or 0) for t in THRESHOLDS),
                   key=lambda z: z[1])
        thr[f"{lead}d"] = best[0]
    return {"feature_mean": {f: round(float(v), 6) for f, v in zip(efd.FEATURES_V2, mu)},
            "feature_std": {f: round(float(v), 6) for f, v in zip(efd.FEATURES_V2, sd)},
            "leads": leads, "platt": platt, "decision_threshold": thr}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--extra-sites", action="store_true", help="Add Ganges, Teesta, Padma and Meghna sites.")
    args = ap.parse_args()
    sites = {**efd.SITES, **(efd.EXTRA_SITES if args.extra_sites else {})}
    rows, meta = efd.build_rows(sites)
    res = evaluate(rows, set(efd.SITES))
    prod = fit_production(rows)
    stamp = datetime.now(timezone.utc).isoformat()
    model = {
        "model": "flood_exceedance_v2",
        "trained_at_utc": stamp,
        "target": "GloFAS v4 discharge >= site 2-year flood (percentile-of-annual-max RP2) on any day in the next L days",
        "training_data": f"GloFAS v4 reanalysis + ERA5, {efd.START}..{efd.END}, sites: {', '.join(sites)}",
        "features": efd.FEATURES_V2,
        "sites": {k: {"lat": v["lat"], "lon": v["lon"], "upstream_id": v["up_id"], "upstream_lat": v["up_lat"],
                      "upstream_lon": v["up_lon"], "upstream2_id": v["up2_id"], "upstream2_lat": v["up2_lat"],
                      "upstream2_lon": v["up2_lon"], "label": v["label"]} for k, v in sites.items()},
        **prod,
        "loyo_skill": {k: {"monsoon_auc": v["core_v2_calibrated"]["auc"],
                           "monsoon_brier_skill": v["core_v2_calibrated"]["brier_skill"]} for k, v in res["leads"].items()},
        "caveat": "Reanalysis-trained statistical guidance; not gauge-verified and not an official warning.",
    }
    efd.MODEL_V2_PATH.write_text(json.dumps(model, indent=1), encoding="utf-8")
    OUT_JSON.write_text(json.dumps({"generated_at_utc": stamp, "sites": meta, "rows": len(rows), **res}, indent=1,
                                   default=str), encoding="utf-8")
    write_report(res, meta, stamp, len(rows), args.extra_sites)
    for lead, v in res["leads"].items():
        print(lead, {k: (v[k]["auc"], v[k]["brier_skill"], v[k]["onset_auc"], v[k]["best_csi"]["csi"])
                     for k in v if isinstance(v[k], dict) and "auc" in v[k]})
        if "leave_one_site_out_v2_raw" in v:
            print("   LOSO", {s: (m["auc"], m["brier_skill"]) for s, m in v["leave_one_site_out_v2_raw"].items()})


def write_report(res: dict[str, Any], meta: dict[str, Any], stamp: str, n: int, extra: bool) -> None:
    L = ["# Flood statistical outlook v2", "",
         f"*Generated {stamp} by `scripts/evaluate_flood_outlook_v2.py`.*", "",
         f"{n:,} issue days, 1997–2024, sites: " + ", ".join(m["label"] for m in meta.values()) + ". "
         "Event: GloFAS discharge reaches the site's 2-year flood within L days. Leave-one-year-out throughout; "
         "monsoon (Jun–Oct) scores. Reanalysis-vs-reanalysis, not gauge verification.", "",
         "## Core sites (Jamuna, Surma): v1 vs v2 (far-upstream India inputs) vs v2 calibrated", "",
         "| Lead | Model | AUC | Brier skill | Onset AUC | Best CSI (p) |", "|---|---|---:|---:|---:|---:|"]
    for lead, v in res["leads"].items():
        for k, name in (("core_v1", "v1"), ("core_v2", "v2"), ("core_v2_calibrated", "v2 calibrated")):
            m = v[k]
            L.append(f"| {lead} | {name} | {m['auc']} | {m['brier_skill']} | {m['onset_auc']} | "
                     f"{m['best_csi']['csi']} ({m['best_csi']['p_threshold']}) |")
    L += ["", "Reliability of v2 calibrated (monsoon, 7-day):", "", "| Forecast bin | n | Mean forecast | Observed |",
          "|---|---:|---:|---:|"]
    for b in res["leads"]["7d"]["core_v2_calibrated"]["reliability"]:
        L.append(f"| {b['bin']} | {b['n']} | {b['mean_forecast']} | {b['observed_rate']} |")
    if extra:
        L += ["", "## All seven sites", "", "| Lead | AUC (pooled LOYO, calibrated) | Brier skill | Onset AUC |",
              "|---|---:|---:|---:|"]
        for lead, v in res["leads"].items():
            m = v["all_sites_v2_calibrated_loyo"]
            L.append(f"| {lead} | {m['auc']} | {m['brier_skill']} | {m['onset_auc']} |")
        L += ["", "### Unseen river test (leave one site out, raw v2)", "",
              "| Site | Lead | AUC | Brier skill | Onset AUC | Event rate |", "|---|---|---:|---:|---:|---:|"]
        for lead, v in res["leads"].items():
            for s, m in v["leave_one_site_out_v2_raw"].items():
                L.append(f"| {meta[s]['label']} | {lead} | {m['auc']} | {m['brier_skill']} | {m['onset_auc']} | {m['event_rate']} |")
    L += ["", f"Production coefficients: `.data/models/flood_exceedance_v2.json`.", ""]
    REPORT_MD.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
