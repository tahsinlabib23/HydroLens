"""Do strict labels make a better canal model on visually checked points?

The 48 blind points of scripts/canal_strict_visual_sample.py were labelled from sub-metre imagery
(.data/research/canal_strict/visual_sheet_labelled.csv: filled / choked / water / field / unclear). Each point's
exact training features are taken from its pair raster (train_canal_fill_v3.FORCE_PIXELS). For every site, a model
on the old (loose) labels and one on strict labels are trained WITHOUT that site, then score its points.
A useful model ranks real fill/choke above points that are still water and above flooded fields.

Writes .data/research/canal_strict/visual_point_test.json.
"""
from __future__ import annotations

import csv
import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from sklearn.ensemble import HistGradientBoostingClassifier
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import _auc, _scene_date, canal_regions  # noqa: E402
from train_canal_fill_ml import _corridor_mask_for_raster  # noqa: E402
import train_canal_fill_v3 as v3  # noqa: E402

DIR = settings.DATA_DIR / "research" / "canal_strict"


def pair_raster(rows, rid):
    best = None
    for r in rows:
        if r["region_id"] != rid or not r.get("after_raster"):
            continue
        b, a = _scene_date(r.get("before_item") or ""), _scene_date(r.get("after_item") or "")
        if b and a and date(2024, 11, 1) <= b <= date(2025, 1, 31) and date(2025, 11, 1) <= a <= date(2026, 1, 31):
            best = r
    return best


def fit(X, y):
    counts = np.maximum(np.bincount(y, minlength=3).astype(np.float64), 1.0)
    w = np.clip(counts.sum() / (3.0 * counts), 0.4, 6.0)
    clf = HistGradientBoostingClassifier(max_iter=200, max_depth=6, learning_rate=0.06, min_samples_leaf=50,
                                         l2_regularization=1.0, random_state=42)
    return clf.fit(X, y, sample_weight=w[y])


def p_loss(clf, X):
    pr = clf.predict_proba(X)
    cls = list(clf.classes_)
    return sum(pr[:, cls.index(k)] for k in (1, 2) if k in cls)


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", choices=("corridor", "core"), default="corridor")
    args = ap.parse_args()
    v3.CANDIDATES = args.candidates
    pts = [r for f in ("visual_sheet_labelled.csv", "visual_sheet_r2_labelled.csv") if (DIR / f).is_file()
           for r in csv.DictReader(open(DIR / f, encoding="utf-8")) if r["label"] != "unclear"]
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    for site in sorted({p["site"] for p in pts}):
        rec = pair_raster(rows, site)
        path = settings.RESULTS_DIR / rec["after_raster"]
        with rasterio.open(path) as s:
            tx = Transformer.from_crs("EPSG:4326", s.crs, always_xy=True)
            _, core = _corridor_mask_for_raster(canal_regions()[site], (s.height, s.width), s.crs, s.transform)
            for p in (q for q in pts if q["site"] == site):
                r, c = s.index(*tx.transform(float(p["lon"]), float(p["lat"])))
                if args.candidates == "core" and not core[r, c]:
                    continue        # never a candidate on the channel-only mask
                v3.FORCE_PIXELS.setdefault(str(rec["after_raster"]), []).append((r, c, p["vid"]))
    X, y, reg, yr, names, n_rasters, sites, ys = v3._extract_persistent_all_sites(return_strict=True)
    feats = {pid: (rid, x) for pid, rid, x in v3.FORCED_OUT}
    print(f"features for {len(feats)} of {len(pts)} points", flush=True)
    scores = {}
    for site in sorted({p["site"] for p in pts}):
        tr = reg != site
        m_loose = fit(X[tr], y[tr])
        keep = tr & (ys >= 0)
        m_strict = fit(X[keep], ys[keep])
        for p in (q for q in pts if q["site"] == site and q["vid"] in feats):
            x = feats[p["vid"]][1][None, :]
            scores[p["vid"]] = {"label": p["label"], "site": site, "round": 1 if p["vid"].startswith("v") else 2,
                                "loose": float(p_loss(m_loose, x)[0]), "strict": float(p_loss(m_strict, x)[0])}
        print(site, "done", flush=True)
    lab = np.array([v["label"] for v in scores.values()])
    out = {"points": scores, "n": len(scores)}
    for name in ("loose", "strict"):
        s = np.array([v[name] for v in scores.values()])
        real = np.isin(lab, ("filled", "choked"))
        out[name] = {
            "mean_by_label": {l: round(float(s[lab == l].mean()), 3) for l in sorted(set(lab))},
            "auc_real_vs_water": _auc(s[real | (lab == "water")], real[real | (lab == "water")].astype(int)),
            "auc_real_vs_water_and_field": _auc(s, real.astype(int)),
        }
    out["candidates"] = args.candidates
    (DIR / f"visual_point_test_{args.candidates}.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in out.items() if k != "points"}, indent=1))


if __name__ == "__main__":
    main()
