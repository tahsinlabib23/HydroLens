"""Seasonal-field (paddy) signature: does it cut the pond-loss model's false alarms?

Seasonal fields are the largest false alarm (26 of 54 false flags in the user's flagged-spot check). Paddy has a yearly
rhythm that a filled pond does not: flooded at transplanting, then green within weeks, then harvested; radar VH rises
as the crop grows. The current features describe the year AFTER in some detail but the year BEFORE only by its water
frequency, so a field that was always seasonal looks like "water before, dry after".

New features from the readings already downloaded (no new data):
  s2_wet_water_freq_before / s2_dry_water_freq_before   water in monsoon vs dry months, year before
  ndvi_p90_before, ndvi_amp_before, ndvi_p90_after       crop greenness and its swing
  green_after_water_before / _after                      largest NDVI rise 20-100 days after a water date (paddy)
  vh_amp_before / _after                                 radar VH swing (p90 - p10)
  vh_rise60_before / _after                              largest VH rise within 60 days (crop growth)

Tested two ways, each site held out, on the scored points (flagged-spot points train only):
  1. as extra model features;
  2. as a separate "seasonal field" filter: a model trained to tell field from everything else, used to drop
     the most field-like flags.
Reported at 5 / 10 / 20 % flagged, for all scored points and for user-checked points only.

    .venv\\Scripts\\python.exe scripts\\pond_paddy_test.py
Writes .data/research/canal_labels/pond_paddy_test.json
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ground_truth  # noqa: E402
from canalwatchai.canal_change_detect import FEATURES, WATER_MNDWI, WET_MONTHS, point_features  # noqa: E402
import canal_timeseries_test as tst  # noqa: E402
from build_pond_loss_layers import MAX_HA, MIN_HA, _model  # noqa: E402
from pond_retrain_compare import TRAIN_ONLY_STRATA, boot, fill  # noqa: E402

PADDY = ("s2_wet_water_freq_before", "s2_dry_water_freq_before", "ndvi_p90_before", "ndvi_amp_before", "ndvi_p90_after",
         "green_after_water_before", "green_after_water_after", "vh_amp_before", "vh_amp_after",
         "vh_rise60_before", "vh_rise60_after")
SHARES = (0.05, 0.10, 0.20)


def _green_after_water(rows) -> float:
    """Largest NDVI gain 20-100 days after a water date (transplanted paddy greens up within weeks)."""
    pts = [(date.fromisoformat(r[0]), r[1], r[2]) for r in rows]
    best = 0.0
    for d0, mndwi, ndvi0 in pts:
        if mndwi <= WATER_MNDWI:
            continue
        later = [n for d, _, n in pts if 20 <= (d - d0).days <= 100]
        if later:
            best = max(best, max(later) - ndvi0)
    return float(best)


def _vh_rise60(rows) -> float:
    pts = sorted((date.fromisoformat(r[0]), r[2]) for r in rows)
    best = float("nan")
    for i, (d0, v0) in enumerate(pts):
        for d, v in pts[i + 1:]:
            if (d - d0).days > 60:
                break
            best = v - v0 if not best == best or v - v0 > best else best
    return float(best)


def paddy_features(ts: dict, meta: dict) -> dict[str, float]:
    b, a = date.fromisoformat(meta["before"]), date.fromisoformat(meta["after"])
    mid = b + (a - b) / 2
    s2b = [r for r in ts.get("s2", []) if date.fromisoformat(r[0]) < mid]
    s2a = [r for r in ts.get("s2", []) if date.fromisoformat(r[0]) >= mid]
    s1b = [r for r in ts.get("s1", []) if date.fromisoformat(r[0]) < mid]
    s1a = [r for r in ts.get("s1", []) if date.fromisoformat(r[0]) >= mid]
    nan = float("nan")
    dry = tuple(m for m in range(1, 13) if m not in WET_MONTHS)

    def wf(rows, months):
        sel = [r for r in rows if date.fromisoformat(r[0]).month in months]
        return float(np.mean([r[1] > WATER_MNDWI for r in sel])) if sel else nan

    def pct(vals, q):
        return float(np.percentile(vals, q)) if len(vals) else nan

    nb, na = [r[2] for r in s2b], [r[2] for r in s2a]
    vb, va = [r[2] for r in s1b], [r[2] for r in s1a]
    return {"s2_wet_water_freq_before": wf(s2b, WET_MONTHS), "s2_dry_water_freq_before": wf(s2b, dry),
            "ndvi_p90_before": pct(nb, 90), "ndvi_amp_before": pct(nb, 90) - pct(nb, 10), "ndvi_p90_after": pct(na, 90),
            "green_after_water_before": _green_after_water(s2b), "green_after_water_after": _green_after_water(s2a),
            "vh_amp_before": pct(vb, 90) - pct(vb, 10), "vh_amp_after": pct(va, 90) - pct(va, 10),
            "vh_rise60_before": _vh_rise60(s1b) if s1b else nan, "vh_rise60_after": _vh_rise60(s1a) if s1a else nan}


def load() -> dict:
    gt = {r["vid"]: r for r in ground_truth.load()}
    X, Z, y, field, site, scored, user = [], [], [], [], [], [], []
    seen = set()
    for f in sorted((tst.LAB / "timeseries").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in d["points"].items():
            r = gt.get(vid)
            if vid in seen or not r or r["label"] not in ground_truth.REAL + ground_truth.NOT or r["water_body_ha"] == "":
                continue
            if not MIN_HA <= float(r["water_body_ha"]) <= MAX_HA:
                continue
            ft = point_features(ts, d["meta"])
            if not ft:
                continue
            seen.add(vid)
            X.append([ft[k] for k in FEATURES])
            pz = paddy_features(ts, d["meta"])
            Z.append([pz[k] for k in PADDY])
            y.append(int(r["label"] in ground_truth.REAL))
            field.append(int(r["label"] == "field"))
            site.append(d["meta"]["site"])
            scored.append(r["stratum"] not in TRAIN_ONLY_STRATA)
            user.append(r["decided_by"] == "user")
    return {k: np.array(v) for k, v in dict(X=X, Z=Z, y=y, field=field, site=site, scored=scored, user=user).items()}


def held_out(X, y, site):
    X = fill(np.asarray(X, float), np.nanmedian(np.asarray(X, float), axis=0))
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        p[te] = y[~te].mean() if len(set(y[~te])) < 2 else _model().fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    return p


def at_shares(y, s, mask):
    yy, ss = y[mask], s[mask]
    order = np.argsort(-ss, kind="stable")
    out = {}
    for share in SHARES:
        k = max(1, int(round(share * len(yy))))
        out[f"top_{int(share * 100)}pct"] = {"flagged": k, "real_share": round(float(yy[order[:k]].mean()), 3),
                                              "caught": int(yy[order[:k]].sum()), "real_total": int(yy.sum())}
    return out


def main() -> None:
    d = load()
    X, Z, y, site, sc, user = d["X"], d["Z"], d["y"], d["site"], d["scored"], d["user"]
    base = held_out(X, y, site)
    both = held_out(np.hstack([X, Z]), y, site)
    # filter: P(field) from a separate model; drop flags that look most like a seasonal field
    pf = held_out(np.hstack([X, Z]), d["field"], site)
    filtered = base * (1 - pf)
    fld = d["field"] == 1
    rep = {"points": int(len(y)), "scored": int(sc.sum()), "real_scored": int(y[sc].sum()),
           "field_points": int(fld.sum()), "sites": int(len(set(site)))}
    for name, s in (("current_features", base), ("plus_paddy_features", both), ("current_times_not_field", filtered)):
        rep[name] = {"all_scored": at_shares(y, s, sc), "user_checked": at_shares(y, s, sc & user)}
    rep["plus_paddy_vs_current_at_20pct"] = boot(y[sc], base[sc], both[sc], site[sc])
    rep["filter_vs_current_at_20pct"] = boot(y[sc], base[sc], filtered[sc], site[sc])
    from sklearn.metrics import roc_auc_score
    rep["field_model_auc_field_vs_rest"] = round(float(roc_auc_score(d["field"][sc], pf[sc])), 3)
    rep["paddy_means"] = {k: {"field": round(float(np.nanmean(Z[fld, i])), 3), "real": round(float(np.nanmean(Z[y == 1, i])), 3),
                              "water": round(float(np.nanmean(Z[(y == 0) & ~fld, i])), 3)} for i, k in enumerate(PADDY)}
    out = tst.LAB / "pond_paddy_test.json"
    out.write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
