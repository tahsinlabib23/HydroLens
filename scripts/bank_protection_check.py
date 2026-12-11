"""Protected banks: does the bank-risk score raise false alarms where a bank has been stopped, and can it be fixed?

A bank that BWDB has protected (revetment, groynes, hard points, geo-bags) stops moving, but the v2 risk score
leans on how much the bank moved over 15 years (mean yearly move), so it keeps flagging the bank. OSM maps almost
none of these works and BWDB publishes no GIS layer, so the signal used is the satellite one: how still the last
four yearly edges are (their range, "recent span"). OSM structures are used only as an independent check.

Cases: .data/research/bank_bands/extend_cases.json (scripts/bank_risk_extend.py; targets 2015-2026, outer banks,
braided banks and chars, 17 reaches; Teesta separately). Every probability below is held out by reach (Teesta:
by 2 km block), fitted exactly like v2.

  1. v2 on still banks: predicted vs observed share of > 50 m retreats, by span threshold.
  2. v3 = v2 + log1p(recent span) (continuous, no threshold to tune): held-out Brier / AUC overall, on still
     banks and on active banks, and reliability.
  3. OSM check: cases within 300 m of an OSM bank-protection structure / flood embankment: how often they are
     still, and v2 vs v3 against what happened.

v3 is adopted only if it beats v2 held-out overall AND on still banks, without getting worse on active banks.
Writes .data/research/bank_protection/summary.json and risk_model_v3.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from pyproj import Transformer
from shapely.geometry import Point, shape
from shapely.ops import transform as shp_transform
from shapely.strtree import STRtree
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import bank_risk_extend as bre  # noqa: E402

CASES = bre.OUT / "extend_cases.json"
OSM = settings.DATA_DIR / "reference" / "bank_protection" / "osm_bank_protection.geojson"
OUT = settings.DATA_DIR / "research" / "bank_protection"
SPANS = (15.0, 20.0, 30.0, 45.0)
NEAR_M = 300.0
C = 1.0


def X_v3(cases, dummies=True) -> np.ndarray:
    span = np.log1p(np.array([c["recent_span_m"] for c in cases]))
    return np.column_stack([bre.X_of(cases, extra=True, dummies=dummies), span])


def held_out(cases, X, groups) -> np.ndarray:
    y = np.array([c["retreat_gt50"] for c in cases], float)
    p = np.zeros(len(y))
    for g in sorted(set(groups)):
        te = groups == g
        tr = ~te
        if len(set(y[tr])) < 2:
            p[te] = y[tr].mean()
            continue
        p[te] = LogisticRegression(C=C, max_iter=3000).fit(X[tr], y[tr]).predict_proba(X[te])[:, 1]
    return p


def sc(p, y) -> dict:
    out = {"n": int(len(y))}
    if len(y) == 0:
        return out
    out.update({"obs_pct": round(100 * float(y.mean()), 1), "pred_pct": round(100 * float(p.mean()), 1),
                "brier": round(float(np.mean((p - y) ** 2)), 4)})
    if len(set(y.tolist())) > 1:
        out["auc"] = round(float(roc_auc_score(y, p)), 3)
    return out


def paired_brier_ci(pa, pb, y, groups, n=2000, seed=0) -> list[float]:
    """95 % CI of Brier(b) - Brier(a), resampling whole reaches / blocks."""
    rng = np.random.default_rng(seed)
    ug = np.array(sorted(set(groups)))
    idx = {g: np.flatnonzero(groups == g) for g in ug}
    d = []
    for _ in range(n):
        ii = np.concatenate([idx[g] for g in rng.choice(ug, ug.size)])
        d.append(np.mean((pb[ii] - y[ii]) ** 2) - np.mean((pa[ii] - y[ii]) ** 2))
    return [round(float(np.percentile(d, 2.5)), 4), round(float(np.percentile(d, 97.5)), 4)]


def osm_distances(cases) -> None:
    fc = json.loads(OSM.read_text(encoding="utf-8"))
    to_m = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True).transform
    for cat in ("bank_protection", "flood_embankment"):
        geoms = [shp_transform(to_m, shape(f["geometry"])) for f in fc["features"] if f["properties"]["category"] == cat]
        tree = STRtree(geoms) if geoms else None
        for c in cases:
            if tree is None:
                c[f"d_{cat}"] = None
                continue
            pt = Point(*to_m(*c["bank_lonlat"]))
            i = tree.nearest(pt)
            c[f"d_{cat}"] = float(geoms[int(i)].distance(pt))


def main() -> None:
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    if OSM.is_file():
        osm_distances(cases)
    res: dict = {}
    models: dict = {}
    for name, sel, dummies, grp_key in (("main", lambda c: c["group"] in bre.RIVERS, True, "reach"),
                                        ("teesta", lambda c: c["group"] == "teesta", False, "block")):
        cs = [c for c in cases if sel(c)]
        y = np.array([c["retreat_gt50"] for c in cs], float)
        groups = np.array([c[grp_key] for c in cs])
        p2 = held_out(cs, bre.X_of(cs, extra=True, dummies=dummies), groups)
        X3 = X_v3(cs, dummies)
        p3 = held_out(cs, X3, groups)
        span = np.array([c["recent_span_m"] for c in cs])
        r = {"all": {"v2": sc(p2, y), "v3": sc(p3, y), "v3_minus_v2_brier_ci95": paired_brier_ci(p2, p3, y, groups)},
             "by_span": {}}
        for s in SPANS:
            m = span <= s
            r["by_span"][f"<= {s:g} m"] = {"share_pct": round(100 * float(m.mean()), 1), "v2": sc(p2[m], y[m]),
                                         "v3": sc(p3[m], y[m])}
        still, active = span <= 30.0, span > 30.0
        r["still_30m"] = {"v2": sc(p2[still], y[still]), "v3": sc(p3[still], y[still])}
        r["active"] = {"v2": sc(p2[active], y[active]), "v3": sc(p3[active], y[active])}
        q = np.quantile(p3, np.linspace(0, 1, 6))
        r["v3_reliability"] = [{"pred_pct": round(100 * float(p3[(p3 >= a) & (p3 <= b)].mean()), 1),
                                "obs_pct": round(100 * float(y[(p3 >= a) & (p3 <= b)].mean()), 1)}
                               for a, b in zip(q[:-1], q[1:])]
        if OSM.is_file():
            for cat in ("bank_protection", "flood_embankment"):
                m = np.array([(c.get(f"d_{cat}") is not None and c[f"d_{cat}"] <= NEAR_M) for c in cs])
                r[f"near_osm_{cat}"] = {"cases": int(m.sum()),
                                        "reaches": sorted({c["reach"] for c, k in zip(cs, m) if k}),
                                        "still_30m_share_pct": round(100 * float(still[m].mean()), 1) if m.any() else None,
                                        "v2": sc(p2[m], y[m]), "v3": sc(p3[m], y[m])}
        b2, b3 = r["all"]["v2"]["brier"], r["all"]["v3"]["brier"]
        r["adopt_v3"] = bool(b3 < b2 and r["all"]["v3_minus_v2_brier_ci95"][1] < 0
                             and r["still_30m"]["v3"]["brier"] < r["still_30m"]["v2"]["brier"]
                             and r["active"]["v3"]["brier"] <= r["active"]["v2"]["brier"] + 1e-4)
        res[name] = r
        fit = LogisticRegression(C=C, max_iter=3000).fit(X3, y)
        models[name] = {"coef": [round(float(v), 5) for v in fit.coef_[0]], "intercept": round(float(fit.intercept_[0]), 5),
                        "trained_cases": int(len(y))}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    (OUT / "risk_model_v3.json").write_text(json.dumps({
        "features": ["log1p(max3_m)", "logit(unet_p)", "signed log1p(own_rate)", "log1p(mean_abs_move_m)",
                     "is_meghna", "is_padma", "is_braided", "is_char", "log1p(recent_span_m)"],
        "teesta_features": ["log1p(max3_m)", "logit(unet_p)", "signed log1p(own_rate)", "log1p(mean_abs_move_m)",
                            "is_braided", "is_char", "log1p(recent_span_m)"],
        **models}, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))
    print(json.dumps(models, indent=1))


if __name__ == "__main__":
    main()
