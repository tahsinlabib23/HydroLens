"""Would forecast rainfall improve northeast (haor) flash-flood outlooks? Upper-bound test.

Northeast rivers (Surma, Kushiyara) rise within 1-3 days of heavy rain on the Meghalaya and
Barak hills, faster than upstream-discharge signals arrive. This adds *future* rain to the
LOYO logistic outlook and asks how much skill it adds, for:

  all days, and the pre-monsoon flash-flood season (issue days 15 Mar - 31 May)

Events: discharge >= 2-year flood (median annual maximum, LOYO) within the lead, and, for the
pre-monsoon season, >= the pre-monsoon 2-year flood (median of annual Mar-May maxima, LOYO).

Feature sets (all LOYO, same logistic fit as scripts/evaluate_flood_daily.py):
  base         the production v2 state features (river, upstream, far-upstream, rain so far)
  +rain_ideal  + ERA5 rain that actually fell over the next L days (local, Cherrapunji hills,
               Barak): a perfect rain forecast, so this is an UPPER BOUND on what forecast rain can add
  +rain_noisy  same but with multiplicative forecast error (lognormal sigma 0.7, ~ day 3-5 skill)

If even the upper bound adds little, forecast rain is not worth wiring in.
Outputs .data/research/flash_flood_rain/summary.json and docs/guides/flash-flood-rain.md.
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import evaluate_flood_daily as efd  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "flash_flood_rain"
REPORT_MD = ROOT / "docs" / "guides" / "flash-flood-rain.md"
LEADS = (1, 3, 7)
SITES = {
    "sunamganj_surma": efd.SITES["sunamganj_surma"],
    "sherpur_kushiyara": {"label": "Sherpur · Kushiyara", "lat": 24.63, "lon": 91.68,
                          "up_id": "silchar_barak", "up_lat": 24.82, "up_lon": 92.80,
                          "up2_id": "silchar_barak", "up2_lat": 24.82, "up2_lon": 92.80},
    "sylhet_surma": {"label": "Sylhet · Surma", "lat": 24.90, "lon": 91.87,
                     "up_id": "silchar_barak", "up_lat": 24.82, "up_lon": 92.80,
                     "up2_id": "silchar_barak", "up2_lat": 24.82, "up2_lon": 92.80},
}
HILL_POINTS = {"cherrapunji": (25.27, 91.73), "barak_hills": (24.80, 92.80)}
BASE = [f for f in efd.FEATURES_V2 if f != "monsoon"] + ["premonsoon"]


def _is_premonsoon(d: str) -> bool:
    m, day = int(d[5:7]), int(d[8:10])
    return (m == 3 and day >= 15) or m in (4, 5)


def _premonsoon_rp2(q: dict[str, float]) -> dict[int, float]:
    am: dict[int, float] = {}
    for d, v in q.items():
        if int(d[5:7]) in (3, 4, 5):
            y = int(d[:4])
            am[y] = max(am.get(y, 0.0), v)
    return {y: float(np.median([v for yy, v in am.items() if yy != y])) for y in am}


def build() -> list[dict[str, Any]]:
    rows, _ = efd.build_rows(SITES)
    rain = {name: efd._era5_series(name, *ll) for name, ll in HILL_POINTS.items()}
    days = efd._days(efd.START, efd.END)
    idx = {d: i for i, d in enumerate(days)}
    local = {s: efd._era5_series(s, SITES[s]["lat"], SITES[s]["lon"]) for s in SITES}
    pm_rp2 = {}
    for s, cfg in SITES.items():
        q, _ = efd._glofas_series(s, cfg["lat"], cfg["lon"])
        pm_rp2[s] = (q, _premonsoon_rp2(q))
    rng = np.random.default_rng(0)
    rng_pm = np.random.default_rng(1)
    out = []
    for r in rows:
        i = idx[r["date"]]
        r["premonsoon"] = 1.0 if _is_premonsoon(r["date"]) else 0.0
        q, thr = pm_rp2[r["site"]]
        for lead in LEADS:
            nxt = days[i + 1: i + 1 + lead]
            vals = {"local": sum(local[r["site"]].get(d, 0.0) for d in nxt),
                    **{k: sum(rain[k].get(d, 0.0) for d in nxt) for k in HILL_POINTS}}
            for k, v in vals.items():
                r[f"fut_{k}_{lead}d"] = math.log1p(v)
                r[f"noisy_{k}_{lead}d"] = math.log1p(v * float(rng.lognormal(-0.245, 0.7)))  # mean-preserving noise
                r[f"noisy90_{k}_{lead}d"] = math.log1p(v * float(rng_pm.lognormal(-0.405, 0.9)))  # empirical Open-Meteo sigma~0.9
            pm = thr.get(r["year"])
            fut_q = [q.get(d) for d in nxt]
            r[f"ypm_{lead}d"] = bool(pm and all(v is not None for v in fut_q) and max(fut_q) >= pm)
        out.append(r)
    return out


def loyo(rows, feats, target):
    years = np.asarray([r["year"] for r in rows])
    X = np.asarray([[r[f] for f in feats] for r in rows], dtype=np.float64)
    y = np.asarray([r[target] for r in rows], dtype=np.float64)
    p = np.zeros(len(rows))
    for yr in np.unique(years):
        tr, te = years != yr, years == yr
        if y[tr].sum() == 0:
            p[te] = 0.0
            continue
        mu, sd = X[tr].mean(0), X[tr].std(0)
        sd[sd == 0] = 1
        w, b = efd._fit_logistic((X[tr] - mu) / sd, y[tr])
        p[te] = efd._predict((X[te] - mu) / sd, w, b)
    return p, y


def score(p, y, mask):
    clim = y[mask].mean()
    bs, bc = efd._brier(p[mask], y[mask]), efd._brier(np.full(mask.sum(), clim), y[mask])
    return {"days": int(mask.sum()), "events": int(y[mask].sum()), "auc": efd._r(efd._auc(p[mask], y[mask])),
            "brier_skill": round(1 - bs / bc, 3) if bc else None}


RAIN_GENERIC = ["rain_next_local_log1p", "rain_next_cherrapunji_log1p", "rain_next_barak_hills_log1p"]
MODEL_PATH = settings.DATA_DIR / "models" / "flood_exceedance_ne_rain_v1.json"


def _fit_premonsoon_head(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Fit a dedicated calibrated head for 15 Mar - 31 May pre-monsoon RP2 events using empirical sigma=0.90 rain noise."""
    import evaluate_flood_outlook_v2 as v2

    pm_rows = [r for r in rows if r["premonsoon"] == 1.0]
    years = np.asarray([r["year"] for r in pm_rows])
    feats_all = BASE + RAIN_GENERIC
    site_pm_rp2: dict[str, float] = {}
    for s, cfg in SITES.items():
        q, _ = efd._glofas_series(s, cfg["lat"], cfg["lon"])
        am = {}
        for d, v in q.items():
            if int(d[5:7]) in (3, 4, 5):
                yy = int(d[:4])
                am[yy] = max(am.get(yy, 0.0), v)
        site_pm_rp2[s] = round(float(np.median(list(am.values()))), 2)

    below_pm = np.asarray([r["q"] < site_pm_rp2[r["site"]] for r in pm_rows], dtype=bool)
    leads, platt, thr, skill = {}, {}, {}, {}
    for lead in LEADS:
        cols = BASE + [f"noisy90_{k}_{lead}d" for k in ("local", *HILL_POINTS)]
        X = np.asarray([[r[c] for c in cols] for r in pm_rows], dtype=np.float64)
        y = np.asarray([r[f"ypm_{lead}d"] for r in pm_rows], dtype=np.float64)
        mu, sd = X.mean(0), X.std(0)
        sd[sd == 0] = 1.0
        w, b = efd._fit_logistic((X - mu) / sd, y)
        leads[f"{lead}d"] = {
            "intercept": round(b, 5),
            "weights": {f: round(float(v), 5) for f, v in zip(feats_all, w)},
            "feature_mean": {f: round(float(v), 6) for f, v in zip(feats_all, mu)},
            "feature_std": {f: round(float(v), 6) for f, v in zip(feats_all, sd)},
        }
        oof = v2._oof(X, y, years)
        a, c = v2._fit_platt(oof, y)
        platt[f"{lead}d"] = {"a": round(a, 5), "b": round(c, 5)}
        pc = v2._apply_platt(oof, a, c)
        best_thr, best_cont = max(
            ((t, efd._contingency(pc >= t, y.astype(bool))) for t in v2.THRESHOLDS),
            key=lambda z: z[1]["csi"] or 0.0,
        )
        thr[f"{lead}d"] = best_thr
        clim = float(y.mean())
        bs, bc = efd._brier(pc, y), efd._brier(np.full(len(y), clim), y)
        skill[f"{lead}d"] = {
            "days": int(len(y)),
            "events": int(y.sum()),
            "auc_premonsoon": efd._r(efd._auc(pc, y)),
            "auc_premonsoon_onset": efd._r(efd._auc(pc[below_pm], y[below_pm])),
            "brier_skill_premonsoon": round(float(1.0 - bs / bc), 3) if bc else None,
            "csi_premonsoon": best_cont["csi"],
        }
    return {
        "target": "GloFAS v4 discharge >= site Mar-May 2-year flood (premonsoon RP2) within the next L days",
        "active_window": "03-15..05-31",
        "rain_noise_sigma": 0.90,
        "site_premonsoon_rp2_m3s": site_pm_rp2,
        "leads": leads,
        "platt": platt,
        "decision_threshold": thr,
        "loyo_skill": skill,
    }


def write_model(rows: list[dict[str, Any]], res: dict[str, Any]) -> None:
    """Production NE model: base state + forecast rain over the lead, trained on the *noisy* rain
    (so it does not over-trust a forecast), with out-of-fold Platt and a CSI-best alert threshold."""
    import evaluate_flood_outlook_v2 as v2
    years = np.asarray([r["year"] for r in rows])
    feats_all = BASE + RAIN_GENERIC
    leads, platt, thr, skill = {}, {}, {}, {}
    for lead in LEADS:
        cols = BASE + [f"noisy_{k}_{lead}d" for k in ("local", *HILL_POINTS)]
        X = np.asarray([[r[c] for c in cols] for r in rows], dtype=np.float64)
        y = np.asarray([r[f"y_{lead}d"] for r in rows], dtype=np.float64)
        mu, sd = X.mean(0), X.std(0); sd[sd == 0] = 1
        w, b = efd._fit_logistic((X - mu) / sd, y)
        leads[f"{lead}d"] = {"intercept": round(b, 5),
                             "weights": {f: round(float(v), 5) for f, v in zip(feats_all, w)},
                             "feature_mean": {f: round(float(v), 6) for f, v in zip(feats_all, mu)},
                             "feature_std": {f: round(float(v), 6) for f, v in zip(feats_all, sd)}}
        oof = v2._oof(X, y, years)
        a, c = v2._fit_platt(oof, y)
        platt[f"{lead}d"] = {"a": round(a, 5), "b": round(c, 5)}
        pc = v2._apply_platt(oof, a, c)
        thr[f"{lead}d"] = max(((t, efd._contingency(pc >= t, y.astype(bool))["csi"] or 0) for t in v2.THRESHOLDS),
                              key=lambda z: z[1])[0]
        blk = res["results"][f"{lead}d_annual_rp2"]
        skill[f"{lead}d"] = {"auc_all_days": blk["+rain_noisy"]["all_days"]["auc"],
                             "auc_premonsoon_onset": blk["+rain_noisy"]["premonsoon_onset"]["auc"],
                             "auc_premonsoon_onset_without_rain": blk["base"]["premonsoon_onset"]["auc"]}
    sites = {sid: {"lat": s["lat"], "lon": s["lon"], "label": s["label"], "upstream_id": s["up_id"],
                   "upstream_lat": s["up_lat"], "upstream_lon": s["up_lon"], "upstream2_id": s["up2_id"],
                   "upstream2_lat": s["up2_lat"], "upstream2_lon": s["up2_lon"]} for sid, s in SITES.items()}
    from datetime import datetime, timezone
    model = {"model": "flood_exceedance_ne_rain_v1", "trained_at_utc": datetime.now(timezone.utc).isoformat(),
             "target": "GloFAS v4 discharge >= site 2-year flood on any day in the next L days",
             "training_data": f"GloFAS v4 reanalysis + ERA5 {efd.START}..{efd.END}; future-rain features are ERA5 "
                              "rain over the lead with lognormal(0.7) forecast-like error",
             "features": feats_all, "per_lead_features": True, "sites": sites,
             "rain_points": {"local": "site", **{k: {"lat": v[0], "lon": v[1]} for k, v in HILL_POINTS.items()}},
             "leads": leads, "platt": platt, "decision_threshold": thr, "loyo_skill": skill,
             "premonsoon_head": _fit_premonsoon_head(rows),
             "evaluation_reference": "docs/guides/flash-flood-rain.md",
             "caveat": "Reanalysis-trained; live use feeds Open-Meteo forecast rain. Not gauge-verified, not an official warning."}
    MODEL_PATH.write_text(json.dumps(model, indent=1), encoding="utf-8")
    print(f"model -> {MODEL_PATH}")


def main() -> None:
    rows = build()
    pre = np.asarray([r["premonsoon"] == 1.0 for r in rows])
    below = np.asarray([not r["exceed_now"] for r in rows])  # onset: river below RP2 at issue
    res: dict[str, Any] = {"rows": len(rows), "sites": list(SITES), "results": {}}
    for lead in LEADS:
        fut = [f"fut_{k}_{lead}d" for k in ("local", *HILL_POINTS)]
        noisy = [f"noisy_{k}_{lead}d" for k in ("local", *HILL_POINTS)]
        for target, label in ((f"y_{lead}d", "annual_rp2"), (f"ypm_{lead}d", "premonsoon_rp2")):
            block = {}
            for name, feats in (("base", BASE), ("+rain_ideal", BASE + fut), ("+rain_noisy", BASE + noisy)):
                p, y = loyo(rows, feats, target)
                block[name] = {"all_days": score(p, y, np.ones(len(rows), bool)),
                               "premonsoon": score(p, y, pre),
                               "premonsoon_onset": score(p, y, pre & below)}
            res["results"][f"{lead}d_{label}"] = block
            b, n = block["base"]["premonsoon"], block["+rain_noisy"]["premonsoon"]
            print(f"{lead}d {label}: premonsoon AUC base {b['auc']} -> ideal {block['+rain_ideal']['premonsoon']['auc']}"
                  f" -> noisy {n['auc']}; BSS {b['brier_skill']} -> {block['+rain_ideal']['premonsoon']['brier_skill']}"
                  f" -> {n['brier_skill']} (events {b['events']})", flush=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    if "--write-model" in sys.argv:
        write_model(rows, res)


if __name__ == "__main__":
    main()
