"""Fresh blind sample to validate the canal change detector (docs/guides/canal-change-detection.md).

Detector: on the 20 m channel around mapped waterways, a pixel that was water in the before scene is flagged when
its sub-pixel water-fraction loss is >= 0.4. The cut-off was chosen on 81 labelled points; this sample is new.
Per site (the 8 sites whose Esri sub-metre images bracket the Dec 2024 -> Dec 2025 pair):
  flagged     4 pixels with loss >= 0.4      -> precision of the flag
  near_miss   2 pixels with 0.2 <= loss < 0.4 -> how much real change the cut-off leaves out
Writes .data/research/canal_strict/detect_sheet.csv (blind) and detect_key.csv.
"""
from __future__ import annotations

import csv
import random
import sys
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
import canal_visual_point_test as vpt  # noqa: E402

OUT = settings.DATA_DIR / "research" / "canal_strict"
SITES = ("bd_barishal", "bd_cumilla", "bd_purbachal", "bd_north_munshiganj", "bd_keraniganj", "bd_mirpur",
         "bd_savar", "ramchandrapur")
CUT = 0.4


def main() -> None:
    bbox = canal_regions()
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    rnd = random.Random(47)
    picked = []
    for rid in (r for r in bbox if r.startswith(SITES)):
        rec = vpt.pair_raster(rows, rid)
        if rec is None:
            continue
        with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
            ix = {n: i + 1 for i, n in enumerate(s.descriptions or []) if n}
            rd = lambda n: _nodata_to_nan(s.read(ix[n], masked=False).astype(np.float32))  # noqa: E731
            loss, bm, vm = rd("subpixel_water_fraction_loss"), rd("before_mndwi"), rd("valid_pair_mask") > .5
            h, w, tf, crs = s.height, s.width, s.transform, s.crs
        _, core = _corridor_mask_for_raster(bbox[rid], (h, w), crs, tf)
        cand = core & vm & np.isfinite(bm) & (bm >= WATER_THRESHOLD) & np.isfinite(loss)
        groups = {"flagged": cand & (loss >= CUT), "near_miss": cand & (loss >= 0.2) & (loss < CUT)}
        for g, n in (("flagged", 4), ("near_miss", 2)):
            rr, cc = np.where(groups[g])
            for i in rnd.sample(range(rr.size), min(n, rr.size)):
                x, y = rasterio.transform.xy(tf, int(rr[i]), int(cc[i]))
                lo, la = warp_transform(crs, "EPSG:4326", [x], [y])
                picked.append({"site": rid, "group": g, "lon": round(lo[0], 6), "lat": round(la[0], 6),
                               "loss": round(float(loss[rr[i], cc[i]]), 3)})
        print(rid, {g: int(m.sum()) for g, m in groups.items()}, flush=True)
    rnd.shuffle(picked)
    with open(OUT / "detect_sheet.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["vid", "site", "lon", "lat", "label", "confidence"])
        for i, p in enumerate(picked):
            wr.writerow([f"d{i:03d}", p["site"], p["lon"], p["lat"], "", ""])
    with open(OUT / "detect_key.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["vid", "group", "loss"])
        for i, p in enumerate(picked):
            wr.writerow([f"d{i:03d}", p["group"], p["loss"]])
    print(len(picked), "points", flush=True)


if __name__ == "__main__":
    main()
