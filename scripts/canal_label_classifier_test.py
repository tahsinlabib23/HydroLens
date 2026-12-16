"""Can a classifier trained on visual labels detect real canal filling/choking? (docs/guides/canal-label-audit-khulna.md)

Labels: Claude's visual labels from Esri Wayback before/after pairs (to be checked by the user):
  .data/research/canal_labels/claude_labels.txt + sample_points.csv (many sites/years), and the earlier 2024-pair sheets in
  .data/research/canal_strict/ (visual_sheet_labelled, visual_sheet_r2_labelled, detect_sheet_labelled).
Target: real = filled or choked; rest = water or field/char. 'notwater' and 'unclear' are dropped.
Features: every band of the before/after pair raster at the point, plus a 3x3 neighbourhood mean of each.
Test: leave one site out; AUC and precision of the top-scored 20 % of points.
"""
from __future__ import annotations

import csv
import sys
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
import canal_visual_point_test as vpt  # noqa: E402

LAB = settings.DATA_DIR / "research" / "canal_labels"
OLD = settings.DATA_DIR / "research" / "canal_strict"
REAL, NOT = ("filled", "choked"), ("water", "field")


def load_points(rows):
    out = []
    by_id = {r["id"]: r for r in rows}
    lab = {l.split()[0]: l.split()[1] for l in open(LAB / "claude_labels.txt") if l.strip()}
    for p in csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")):
        if lab.get(p["vid"]) in REAL + NOT:
            out.append((p["site"], by_id[p["analysis_id"]], float(p["lon"]), float(p["lat"]), lab[p["vid"]], "new"))
    for f in ("visual_sheet_labelled.csv", "visual_sheet_r2_labelled.csv", "detect_sheet_labelled.csv"):
        for p in csv.DictReader(open(OLD / f, encoding="utf-8")):
            if p["label"] in REAL + NOT:
                rec = vpt.pair_raster(rows, p["site"])
                if rec:
                    out.append((p["site"], rec, float(p["lon"]), float(p["lat"]), p["label"], "2024"))
    return out


def features(pts):
    names, X = None, []
    for site, rec, lon, lat, lab, src in pts:
        with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
            desc = [d or f"b{i}" for i, d in enumerate(s.descriptions)]
            x, y = Transformer.from_crs("EPSG:4326", s.crs, always_xy=True).transform(lon, lat)
            r, c = s.index(x, y)
            win = s.read(window=((max(r - 1, 0), r + 2), (max(c - 1, 0), c + 2))).astype(np.float64)
        win[win <= -9000] = np.nan
        centre = win[:, min(r, 1), min(c, 1)]
        mean = np.nanmean(win.reshape(win.shape[0], -1), axis=1)
        if names is None:
            names = desc + [d + "_3x3" for d in desc]
        X.append(np.concatenate([centre, mean]))
    return np.array(X), names


def main() -> None:
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    pts = load_points(rows)
    X, names = features(pts)
    keep = np.isfinite(X).mean(axis=0) > 0.9
    X, names = X[:, keep], [n for n, k in zip(names, keep) if k]
    X = np.where(np.isfinite(X), X, np.nanmedian(X, axis=0))
    y = np.array([p[4] in REAL for p in pts]).astype(int)
    site = np.array([p[0] for p in pts])
    src = np.array([p[5] for p in pts])
    print(f"{len(y)} points, {y.sum()} real, {len(set(site))} sites, {X.shape[1]} features")
    models = {
        "logistic": lambda: make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=2000, class_weight="balanced")),
        "gbdt": lambda: HistGradientBoostingClassifier(max_depth=3, max_iter=150, learning_rate=0.05, min_samples_leaf=10,
                                                      class_weight="balanced", random_state=0),
    }
    for name, mk in models.items():
        p = np.zeros(len(y))
        for s in sorted(set(site)):
            te = site == s
            if y[~te].sum() < 5:
                continue
            p[te] = mk().fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
        k = max(1, int(0.2 * len(y)))
        top = np.argsort(-p)[:k]
        print(f"{name:9s} held-out-site AUC {roc_auc_score(y, p):.3f}   top-20% precision {y[top].mean():.2f} (base {y.mean():.2f})"
              f"   AUC new-only {roc_auc_score(y[src == 'new'], p[src == 'new']):.3f}")
    i = names.index("subpixel_water_fraction_loss")
    print(f"single band subpixel_water_fraction_loss AUC {roc_auc_score(y, X[:, i]):.3f}")


if __name__ == "__main__":
    main()
