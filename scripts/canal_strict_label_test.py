"""Fair test of strict canal-fill labels (docs/guides/canal-label-audit-khulna.md).

Same sampled pixels as scripts/train_canal_fill_v3.py, two training targets:
  loose   the deployed persistent labels (rule loss + still below MNDWI 0.05 a year later)
  strict  a loss counts only if clearly dry (after and confirming MNDWI <= -0.10, after sub-pixel water < 0.5);
          borderline losses are excluded
Both models (same GBDT, 24 features, class weights) are trained held-out by site and by year and scored on the
same test pixels: the strict-label rows (clear outcomes). Scores are made comparable by Platt calibration fitted
out of fold. Also reported on the loose labels for reference, and the share of loose positives the strict rule drops.

Writes .data/research/canal_strict/summary.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import train_canal_fill_v3 as v3  # noqa: E402
from evaluate_canal_fill import _auc, _p_at_10, _platt_oof  # noqa: E402

OUT = settings.DATA_DIR / "research" / "canal_strict"


def oof_scores(X, y_train, groups):
    """Out-of-fold P(loss) for every row; folds train only on rows with y_train >= 0."""
    score = np.full(len(X), np.nan, dtype=np.float64)
    for g in np.unique(groups):
        te = groups == g
        tr = ~te & (y_train >= 0)
        yt = y_train[tr]
        counts = np.maximum(np.bincount(yt, minlength=3).astype(np.float64), 1.0)
        w = np.clip(counts.sum() / (3.0 * counts), 0.4, 6.0)
        clf = HistGradientBoostingClassifier(max_iter=200, max_depth=6, learning_rate=0.06, min_samples_leaf=50,
                                             l2_regularization=1.0, random_state=42)
        clf.fit(X[tr], yt, sample_weight=w[yt])
        pr = clf.predict_proba(X[te])
        cls = list(clf.classes_)
        score[te] = sum(pr[:, cls.index(k)] for k in (1, 2) if k in cls)
    return score


def metrics(score, yb, groups):
    ok = np.isfinite(score)
    cal = _platt_oof(score[ok], yb[ok], groups[ok])
    m = np.isfinite(cal)
    return {"auc": _auc(score[ok], yb[ok]), "precision_at_top10_pct": _p_at_10(score[ok], yb[ok]),
            "platt_brier": round(float(np.mean((cal[m] - yb[ok][m]) ** 2)), 4),
            "positives_pct": round(100 * float(yb[ok].mean()), 2), "n": int(ok.sum())}


def main() -> None:
    X, y, reg, yr, names, n_rasters, sites, ys = v3._extract_persistent_all_sites(return_strict=True)
    pos = y > 0
    res = {"rasters": n_rasters, "sites": len(sites), "pixels": int(len(y)),
           "loose_positive_pct": round(100 * float(pos.mean()), 2),
           "strict_positive_pct": round(100 * float((ys > 0).mean()), 2),
           "loose_positives_dropped_pct": round(100 * float((pos & (ys < 0)).sum() / max(pos.sum(), 1)), 1),
           "dropped_by_class_pct": {c: round(100 * float(((y == k) & (ys < 0)).sum() / max((y == k).sum(), 1)), 1)
                                    for c, k in (("filled", 1), ("choked", 2))}}
    print(json.dumps(res), flush=True)
    strict_rows = ys >= 0
    for split, groups in (("site_held_out", reg), ("year_held_out", yr)):
        s_loose = oof_scores(X, y, groups)
        s_strict = oof_scores(X, ys, groups)
        r = {}
        for name, s in (("trained_loose", s_loose), ("trained_strict", s_strict)):
            r[name] = {"on_strict_outcomes": metrics(s[strict_rows], (ys[strict_rows] > 0).astype(int), groups[strict_rows]),
                       "on_loose_labels": metrics(s, (y > 0).astype(int), groups)}
        # per site, strict outcomes, site-held-out only
        if split == "site_held_out":
            per = {}
            for site in np.unique(reg):
                m = strict_rows & (reg == site)
                yb = (ys[m] > 0).astype(int)
                if 0 < yb.sum() < len(yb):
                    per[str(site)] = {"loose": _auc(s_loose[m], yb), "strict": _auc(s_strict[m], yb), "pos": int(yb.sum())}
            r["auc_by_site_strict_outcomes"] = per
            # where do the dropped (borderline) loose positives sit in each model's ranking?
            dropped = pos & (ys < 0)
            for name, s in (("trained_loose", s_loose), ("trained_strict", s_strict)):
                neg = strict_rows & (ys == 0)
                r[name]["dropped_rows_mean_percentile_vs_clear_negatives"] = round(
                    100 * float(np.mean([(s[neg] < v).mean() for v in s[dropped][:4000]])), 1)
        res[split] = r
        print(split, json.dumps({k: v for k, v in r.items() if k != "auc_by_site_strict_outcomes"}), flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
