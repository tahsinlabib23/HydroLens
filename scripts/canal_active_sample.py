"""Active-learning sample of pond / wetland points for more real-change labels (docs/guides/canal-change-detection.md).

Candidates: channel-core pixels that were water in the before scene and lie in a connected water body of 0.3-100 ha
(ponds, wetlands, khal reaches; big rivers and beels are left out, where change is natural).
Each candidate is scored by a logistic model on the 32 pair-raster features (scripts/canal_label_classifier_test.py),
trained on all labelled points; the 3 top-scored candidates per site-year (>= 60 m apart) are drawn.
Appends to .data/research/canal_labels/sample_points.csv with stratum = "active".
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform
from scipy import ndimage
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import WATER_THRESHOLD, canal_regions  # noqa: E402
from train_canal_fill_ml import _corridor_mask_for_raster  # noqa: E402
import canal_label_classifier_test as clf_test  # noqa: E402
from canal_label_sample import pair_for_year  # noqa: E402

LAB = settings.DATA_DIR / "research" / "canal_labels"
PER_SITE_YEAR = 3
MIN_HA, MAX_HA = 0.3, 100.0


def main() -> None:
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    pts = clf_test.load_points(rows)
    X, names = clf_test.features(pts)
    keep = np.isfinite(X).mean(axis=0) > 0.9
    names = [n for n, k in zip(names, keep) if k]
    X = X[:, keep]
    med = np.nanmedian(X, axis=0)
    X = np.where(np.isfinite(X), X, med)
    y = np.array([p[4] in clf_test.REAL for p in pts]).astype(int)
    model = make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=3000, class_weight="balanced")).fit(X, y)

    bbox = canal_regions()
    pairs = json.loads((LAB / "wayback_pairs.json").read_text(encoding="utf-8"))
    have = list(csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")))
    n0 = len(have)
    new = []
    for pr in pairs:
        rid, year = pr["site"], int(pr["year"])
        rec = pair_for_year(rows, rid, year)
        if rec is None or rid not in bbox:
            continue
        with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
            desc = [d or f"b{i}" for i, d in enumerate(s.descriptions)]
            arr = s.read().astype(np.float64)
            h, w, tf, crs = s.height, s.width, s.transform, s.crs
        arr[arr <= -9000] = np.nan
        bi = {d: i for i, d in enumerate(desc)}
        water = np.nan_to_num(arr[bi["before_mndwi"]], nan=-1) >= WATER_THRESHOLD
        lab_, n = ndimage.label(water)
        ha = ndimage.sum(water, lab_, range(n + 1)) * 0.01
        body = (ha[lab_] >= MIN_HA) & (ha[lab_] <= MAX_HA) & water
        _, core = _corridor_mask_for_raster(bbox[rid], (h, w), crs, tf)
        valid = arr[bi["valid_pair_mask"]] > 0.5 if "valid_pair_mask" in bi else np.ones((h, w), bool)
        cand = core & body & valid
        if cand.sum() == 0:
            continue
        mean3 = np.stack([ndimage.uniform_filter(np.nan_to_num(a, nan=np.nanmedian(a)), 3) for a in arr])
        feats_all = np.concatenate([arr, mean3])
        fname = desc + [d + "_3x3" for d in desc]
        idx = [fname.index(nm) for nm in names]
        rr, cc = np.where(cand)
        F = feats_all[idx][:, rr, cc].T
        F = np.where(np.isfinite(F), F, med)
        score = model.predict_proba(F)[:, 1]
        order = np.argsort(-score)
        chosen = []
        for k in order:
            if all((rr[k] - rr[j]) ** 2 + (cc[k] - cc[j]) ** 2 >= 36 for j in chosen):
                chosen.append(k)
            if len(chosen) == PER_SITE_YEAR:
                break
        for k in chosen:
            x, yy = rasterio.transform.xy(tf, int(rr[k]), int(cc[k]))
            lo, la = warp_transform(crs, "EPSG:4326", [x], [yy])
            new.append({"site": rid, "year": year, "analysis_id": rec["id"], "stratum": "active", "stratum_pixels": int(cand.sum()),
                        "row": int(rr[k]), "col": int(cc[k]), "lon": round(lo[0], 6), "lat": round(la[0], 6),
                        "r1": pr["r1"], "r2": pr["r2"], "d1": pr["d1"], "d2": pr["d2"]})
        print(rid[:24], year, "candidates", int(cand.sum()), "top score", round(float(score[order[0]]), 2), flush=True)
    for j, p in enumerate(new):
        p["vid"] = f"c{n0 + j:04d}"
    keys = ["vid", "site", "year", "analysis_id", "stratum", "stratum_pixels", "row", "col", "lon", "lat", "r1", "r2", "d1", "d2"]
    with open(LAB / "sample_points.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=keys)
        wr.writeheader()
        wr.writerows({k: p[k] for k in keys} for p in have + new)
    print(len(new), "active points added", flush=True)


if __name__ == "__main__":
    main()
