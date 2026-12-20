"""Does a separate pond-loss cut-off per water-body size cut false alarms? (docs/guides/canal-change-detection.md)

Same 0.3-100 ha hand-checked points and leave-one-site-out scores as scripts/build_pond_loss_layers.py.
Compared at the same flagged share (top 20 % of points, as the app uses):
  A  current: one cut-off for all sizes
  B  per-size calibration: each size band gets its own score -> probability mapping, learned only on the
     other sites (nested), then the top 20 % by calibrated probability are flagged
  C  water-body size (log ha) added as a model feature
Writes .data/research/canal_labels/pond_size_threshold_test.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import canal_timeseries_test as tst  # noqa: E402
from build_pond_loss_layers import MIN_HA, MAX_HA, _model  # noqa: E402
from canalwatchai.canal_change_detect import FEATURES, point_features  # noqa: E402

BANDS = [(0.3, 2.0, "small 0.3-2 ha"), (2.0, 10.0, "medium 2-10 ha"), (10.0, 100.0, "large 10-100 ha")]
SHARE = 0.2


def load():
    lab = tst.labels()
    size = json.loads((tst.LAB / "water_body_size.json").read_text())
    rows = []
    for f in sorted((tst.LAB / "timeseries").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in d["points"].items():
            sz = size.get(vid)
            if lab.get(vid) in tst.REAL + tst.NOT and sz and MIN_HA <= sz["body_ha"] <= MAX_HA:
                ft = point_features(ts, d["meta"])
                if ft:
                    rows.append((d["meta"]["site"], lab[vid] in tst.REAL, [ft[k] for k in FEATURES], sz["body_ha"]))
    X = np.array([r[2] for r in rows], float)
    X = np.where(np.isfinite(X), X, np.nanmedian(X, axis=0))
    return (X, np.array([r[1] for r in rows]).astype(int), np.array([r[0] for r in rows]),
            np.array([r[3] for r in rows], float))


def loso(X, y, site):
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        p[te] = y[~te].mean() if len(set(y[~te])) < 2 else _model().fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    return p


def band_of(ha):
    return np.digitize(ha, [b[1] for b in BANDS[:-1]])


def at_share(y, score, share=SHARE):
    k = max(1, int(round(share * len(y))))
    flag = np.zeros(len(y), bool)
    flag[np.argsort(-score, kind="stable")[:k]] = True
    return {"flagged": int(flag.sum()), "real_flagged": int(y[flag].sum()),
            "precision": round(float(y[flag].mean()), 3), "recall": round(float(y[flag].sum() / max(1, y.sum())), 3)}, flag


def per_band_calibrated(p, y, site, band):
    """Nested: each site's points get a per-band logistic calibration fitted on the other sites' held-out scores."""
    out = np.zeros(len(p))
    logit = np.log(np.clip(p, 1e-4, 1 - 1e-4) / (1 - np.clip(p, 1e-4, 1 - 1e-4)))
    for s in sorted(set(site)):
        te, tr = site == s, site != s
        for b in range(len(BANDS)):
            m_tr, m_te = tr & (band == b), te & (band == b)
            if not m_te.any():
                continue
            if m_tr.sum() >= 10 and 0 < y[m_tr].sum() < m_tr.sum():
                cal = LogisticRegression(C=1.0).fit(logit[m_tr, None], y[m_tr])
                out[m_te] = cal.predict_proba(logit[m_te, None])[:, 1]
            else:
                out[m_te] = p[m_te]
    return out


def boot_precision_diff(y, fa, fb, site, n=2000, seed=5):
    rng = np.random.default_rng(seed)
    sites = np.unique(site)
    d = []
    for _ in range(n):
        idx = np.concatenate([np.flatnonzero(site == s) for s in rng.choice(sites, len(sites))])
        if fa[idx].sum() and fb[idx].sum():
            d.append(y[idx][fb[idx]].mean() - y[idx][fa[idx]].mean())
    return [round(float(np.percentile(d, 2.5)), 3), round(float(np.percentile(d, 97.5)), 3)]


def main() -> None:
    X, y, site, ha = load()
    band = band_of(ha)
    p = loso(X, y, site)
    res = {"points": int(len(y)), "real": int(y.sum()), "sites": int(len(set(site))),
           "auc_current": round(float(roc_auc_score(y, p)), 3)}
    a, fa = at_share(y, p)
    res["A_one_cutoff"] = a
    res["A_by_size"] = {BANDS[b][2]: {"points": int((band == b).sum()), "real": int(y[band == b].sum()),
                                      "flagged": int(fa[band == b].sum()),
                                      "precision": round(float(y[(band == b) & fa].mean()), 3) if fa[band == b].any() else None}
                        for b in range(len(BANDS))}
    pb = per_band_calibrated(p, y, site, band)
    b_, fb = at_share(y, pb)
    res["B_per_size_cutoffs"] = b_
    res["B_minus_A_precision_95ci"] = boot_precision_diff(y, fa, fb, site)
    Xc = np.column_stack([X, np.log10(ha)])
    pc = loso(Xc, y, site)
    c_, fc = at_share(y, pc)
    res["C_size_as_feature"] = {**c_, "auc": round(float(roc_auc_score(y, pc)), 3)}
    res["C_minus_A_precision_95ci"] = boot_precision_diff(y, fa, fc, site)
    out = tst.LAB / "pond_size_threshold_test.json"
    out.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
