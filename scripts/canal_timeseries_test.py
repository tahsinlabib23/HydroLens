"""Test full-year time-series features against the visual canal labels (docs/guides/canal-change-detection.md).

Reads .data/research/canal_labels/timeseries/*.json (from canal_timeseries_extract.py) and the labels.
Target: real = filled/choked vs water/field ('notwater', 'unclear' dropped).
Reports per-feature AUC, a leave-one-site-out logistic model, and the simple rule used by the app layer
(canalwatchai/canal_change_detect.py), split into wide water (>= ~30 m) and narrow channels.
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.canal_change_detect import point_features, rule_flag, FEATURES  # noqa: E402

LAB = settings.DATA_DIR / "research" / "canal_labels"
OLD = settings.DATA_DIR / "research" / "canal_strict"
REAL, NOT = ("filled", "choked"), ("water", "field")


def labels():
    lab = {l.split()[0]: l.split()[1] for l in open(LAB / "claude_labels.txt") if l.strip()}
    for f in ("visual_sheet_labelled.csv", "visual_sheet_r2_labelled.csv", "detect_sheet_labelled.csv"):
        for p in csv.DictReader(open(OLD / f, encoding="utf-8")):
            lab[p["vid"]] = p["label"]
    # the user's own check of the review page (review.html) wins; "agree" keeps Claude's label
    uc = LAB / "user_checks.csv"
    if uc.exists():
        for p in csv.DictReader(open(uc, encoding="utf-8")):
            if p["verdict"] not in ("agree", "unclear", ""):
                lab[p["vid"]] = p["verdict"]
    return lab


def main() -> None:
    lab = labels()
    wide = json.loads((LAB / "wide_water.json").read_text())
    rows = []
    for f in sorted((LAB / "timeseries").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in d["points"].items():
            if lab.get(vid) in REAL + NOT:
                ts["wide"] = 1.0 if wide.get(vid, 0) >= 0.6 else 0.0
                feats = point_features(ts, d["meta"])
                if feats is not None:
                    rows.append((d["meta"]["site"], vid, lab[vid], feats))
    y = np.array([r[2] in REAL for r in rows]).astype(int)
    X = np.array([[r[3][k] for k in FEATURES] for r in rows], dtype=float)
    X = np.where(np.isfinite(X), X, np.nanmedian(X, axis=0))
    site = np.array([r[0] for r in rows])
    wide = np.array([r[3]["wide_water"] >= 0.5 for r in rows])
    print(f"{len(y)} points with time series, {y.sum()} real; wide water {wide.sum()} ({y[wide].sum()} real)")
    for i, k in enumerate(FEATURES):
        auc = roc_auc_score(y, X[:, i])
        print(f"  {k:28s} AUC {max(auc, 1 - auc):.3f}{' (low = real)' if auc < 0.5 else ''}")
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        if len(set(y[~te])) < 2:
            p[te] = y[~te].mean()
            continue
        m = make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=3000, class_weight="balanced"))
        p[te] = m.fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    for name, mask in (("all", np.ones(len(y), bool)), ("wide water", wide), ("narrow", ~wide)):
        if y[mask].sum() and (1 - y[mask]).sum():
            k = max(1, int(0.2 * mask.sum()))
            top = np.argsort(-p[mask])[:k]
            print(f"logistic held-out-site [{name:10s}] AUC {roc_auc_score(y[mask], p[mask]):.3f}  top-20% precision "
                  f"{y[mask][top].mean():.2f} (base {y[mask].mean():.2f})")
    flag = np.array([rule_flag(r[3]) for r in rows])
    for name, mask in (("all", np.ones(len(y), bool)), ("wide water", wide), ("narrow", ~wide)):
        f, t = flag & mask, y.astype(bool) & mask
        print(f"rule [{name:10s}] flagged {f.sum():3d}: real {int((f & t).sum())} ({100 * (f & t).sum() / max(f.sum(), 1):.0f}%), "
              f"caught {int((f & t).sum())}/{t.sum()}")
    for r, fl in zip(rows, flag):
        if fl:
            print("   flagged", r[1], r[2], r[0][:24])


if __name__ == "__main__":
    main()
