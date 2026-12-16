"""Draw canal-channel points for visual labelling across many sites and years (docs/guides/canal-label-audit-khulna.md).

Input: .data/research/canal_labels/wayback_pairs.json, a list of
  {"site": region_id, "year": y, "r1": release, "r2": release, "d1": image date, "d2": image date}
meaning Esri Wayback release r1 shows the canal near the Sentinel-2 "before" scene of the dry-season pair y -> y+1,
and r2 shows it near the "after" scene.

Per site-year, points on the 20 m channel that were water in the before scene, drawn in 3 strata of
sub-pixel water-fraction loss so real change is not too rare, while plain water and every loss level stay in:
  low   loss < 0.1          2 points
  mid   0.1 <= loss < 0.3   2 points
  high  loss >= 0.3         2 points
The stratum sizes are stored, so rates can be re-weighted back to all channel pixels.
Output: .data/research/canal_labels/sample_points.csv (adds to it; ids already drawn are kept).
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import sys
from datetime import date
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import WATER_THRESHOLD, _nodata_to_nan, canal_regions  # noqa: E402
from train_canal_fill_ml import _corridor_mask_for_raster  # noqa: E402
from canal_visual_point_test import _scene_date  # noqa: E402

OUT = settings.DATA_DIR / "research" / "canal_labels"
STRATA = (("low", 0.0, 0.1, 2), ("mid", 0.1, 0.3, 2), ("high", 0.3, 9.0, 2))


def pair_for_year(rows, rid, year):
    """Latest analysis whose before scene is in the dry season Nov(year)-Mar(year+1) and after scene one year later."""
    best = None
    for r in rows:
        if r["region_id"] != rid or not r.get("after_raster"):
            continue
        b, a = _scene_date(r.get("before_item") or ""), _scene_date(r.get("after_item") or "")
        if b and a and date(year, 10, 1) <= b <= date(year + 1, 4, 30) and 300 <= (a - b).days <= 430:
            best = r
    return best


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=101)
    args = ap.parse_args()
    pairs = json.loads((OUT / "wayback_pairs.json").read_text(encoding="utf-8"))
    bbox = canal_regions()
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    out_path = OUT / "sample_points.csv"
    have = list(csv.DictReader(open(out_path, encoding="utf-8"))) if out_path.is_file() else []
    done = {(h["site"], int(h["year"])) for h in have}
    rnd = random.Random(args.seed)
    new = []
    for pr in pairs:
        rid, year = pr["site"], int(pr["year"])
        if (rid, year) in done or rid not in bbox:
            continue
        rec = pair_for_year(rows, rid, year)
        if rec is None:
            print("no pair", rid, year, flush=True)
            continue
        with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
            ix = {n: i + 1 for i, n in enumerate(s.descriptions or []) if n}
            if "subpixel_water_fraction_loss" not in ix:
                continue
            rd = lambda n: _nodata_to_nan(s.read(ix[n], masked=False).astype(np.float32))  # noqa: E731
            loss, bm, vm = rd("subpixel_water_fraction_loss"), rd("before_mndwi"), rd("valid_pair_mask") > .5
            h, w, tf, crs = s.height, s.width, s.transform, s.crs
        _, core = _corridor_mask_for_raster(bbox[rid], (h, w), crs, tf)
        cand = core & vm & np.isfinite(bm) & (bm >= WATER_THRESHOLD) & np.isfinite(loss)
        for name, lo_, hi_, n in STRATA:
            m = cand & (loss >= lo_) & (loss < hi_)
            rr, cc = np.where(m)
            for k in rnd.sample(range(rr.size), min(n, rr.size)):
                x, y = rasterio.transform.xy(tf, int(rr[k]), int(cc[k]))
                lo, la = warp_transform(crs, "EPSG:4326", [x], [y])
                new.append({"site": rid, "year": year, "analysis_id": rec["id"], "stratum": name, "stratum_pixels": int(m.sum()),
                            "row": int(rr[k]), "col": int(cc[k]), "lon": round(lo[0], 6), "lat": round(la[0], 6),
                            "r1": pr["r1"], "r2": pr["r2"], "d1": pr["d1"], "d2": pr["d2"]})
        print(rid[:24], year, "channel water px", int(cand.sum()), flush=True)
    rnd.shuffle(new)
    start = len(have)
    for j, p in enumerate(new):
        p["vid"] = f"c{start + j:04d}"
    allp = have + new
    if allp:
        keys = ["vid", "site", "year", "analysis_id", "stratum", "stratum_pixels", "row", "col", "lon", "lat", "r1", "r2", "d1", "d2"]
        with open(out_path, "w", newline="", encoding="utf-8") as f:
            wr = csv.DictWriter(f, fieldnames=keys)
            wr.writeheader()
            wr.writerows({k: p[k] for k in keys} for p in allp)
    print(len(new), "new points;", len(allp), "in total", flush=True)


if __name__ == "__main__":
    main()
