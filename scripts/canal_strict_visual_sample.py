"""Blind visual-check sample for the strict canal labels.

For sites where Esri Wayback has sub-metre images bracketing the Dec 2024 -> Dec 2025 pair, take that pair's
persistent labels exactly as scripts/train_canal_fill_v3.py builds them and sample two groups:
  strict     losses that pass the strict rule (clearly dry, unmixing agrees)
  dropped    losses the old rule counted but the strict rule drops as borderline
Points are shuffled into a sheet (no group shown) and a separate key. Label the sheet from the imagery before
opening the key. Writes .data/research/canal_strict/visual_sheet.csv and visual_key.csv.
"""
from __future__ import annotations

import csv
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
from evaluate_canal_fill import WATER_THRESHOLD, _nodata_to_nan, _scene_date, canal_regions  # noqa: E402
from train_canal_fill_ml import _confirm_mndwi, _corridor_mask_for_raster  # noqa: E402
import train_canal_fill_v3 as v3  # noqa: E402

OUT = settings.DATA_DIR / "research" / "canal_strict"
SITES = ("bd_barishal", "bd_cumilla", "bd_purbachal", "bd_north_munshiganj", "bd_keraniganj", "bd_mirpur",
         "bd_savar", "ramchandrapur", "bd_khulna")
PER_GROUP = 3
# round 2 (--round 2): channel-only candidates (20 m core), adds pixels the rule says stayed water, new seed
ROUND = 1


def main() -> None:
    bbox = canal_regions()
    regions = [r for r in bbox if r.startswith(SITES)]
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses).where(analyses.c.region_id.in_(list(bbox)))
                                                .order_by(analyses.c.created_at.asc())).all()]
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--round", type=int, default=1)
    args = ap.parse_args()
    rnd = random.Random(11 if args.round == 1 else 23)
    per = {"strict": PER_GROUP, "dropped": PER_GROUP} if args.round == 1 else {"strict": 3, "dropped": 2, "stayed": 3}
    picked = []
    for rid in regions:
        cands = [r for r in rows if r["region_id"] == rid and r.get("after_raster")]
        pair = None
        for r in cands:
            b, a = _scene_date(r.get("before_item") or ""), _scene_date(r.get("after_item") or "")
            if b and a and date(2024, 11, 1) <= b <= date(2025, 1, 31) and date(2025, 11, 1) <= a <= date(2026, 1, 31):
                pair = (r, b, a)
        if pair is None:
            print(rid, "no Dec 2024 -> Dec 2025 pair", flush=True)
            continue
        r, b, a = pair
        with rasterio.open(settings.RESULTS_DIR / r["after_raster"]) as s:
            ix = {n: i + 1 for i, n in enumerate(s.descriptions or []) if n}
            rd = lambda n: _nodata_to_nan(s.read(ix[n], masked=False).astype(np.float32))  # noqa: E731
            bm, am, andbi, absi, andvi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("after_bsi"), rd("after_ndvi")
            afw, vm, wl = rd("after_subpixel_water_fraction"), rd("valid_pair_mask") > .5, rd("water_loss") > .5
            h, w, tf, crs = s.height, s.width, s.transform, s.crs
            corr, core = _corridor_mask_for_raster(bbox[rid], (h, w), crs, tf)
            if args.round > 1:
                corr = core
        conf = _confirm_mndwi(rows, rid, a, (h, w))
        if conf is None:
            print(rid, "no confirming scene", flush=True)
            continue
        valid = vm & corr & np.isfinite(bm) & np.isfinite(am) & (bm >= WATER_THRESHOLD)
        bare = wl & ((andbi >= 0) | (absi >= .05))
        veg = wl & ~bare & (andvi >= .25)
        known = np.isfinite(conf)
        loose = valid & (bare | veg) & known & (conf < WATER_THRESHOLD)
        dry = (np.isfinite(am) & (am <= v3.STRICT_DRY_MNDWI) & known & (conf <= v3.STRICT_DRY_MNDWI)
               & np.isfinite(afw) & (afw < v3.STRICT_MAX_WATER_FRACTION))
        groups = {"strict": loose & dry, "dropped": loose & ~dry}
        if args.round > 1:
            groups["stayed"] = valid & ~wl & (am >= .02) & known & (conf >= WATER_THRESHOLD)
        for g, m in groups.items():
            rr, cc = np.where(m)
            idx = rnd.sample(range(rr.size), min(per[g], rr.size))
            for i in idx:
                x, y = rasterio.transform.xy(tf, int(rr[i]), int(cc[i]))
                lo, la = warp_transform(crs, "EPSG:4326", [x], [y])
                picked.append({"site": rid, "group": g, "lon": round(lo[0], 6), "lat": round(la[0], 6),
                               "before": b.isoformat(), "after": a.isoformat(),
                               "kind": ("stayed" if g == "stayed" else "filled" if bare[rr[i], cc[i]] else "choked"),
                               "after_mndwi": round(float(am[rr[i], cc[i]]), 3),
                               "after_water_fraction": round(float(afw[rr[i], cc[i]]), 3)})
        print(rid, {g: int(m.sum()) for g, m in groups.items()}, flush=True)
    rnd.shuffle(picked)
    OUT.mkdir(parents=True, exist_ok=True)
    suffix = "" if args.round == 1 else f"_r{args.round}"
    with open(OUT / f"visual_sheet{suffix}.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["vid", "site", "lon", "lat", "before", "after", "label", "confidence", "notes"])
        for i, p in enumerate(picked):
            wr.writerow([f"{'v' if args.round == 1 else 'w'}{i:03d}", p["site"], p["lon"], p["lat"], p["before"], p["after"], "", "", ""])
    with open(OUT / f"visual_key{suffix}.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.writer(f)
        wr.writerow(["vid", "group", "kind", "after_mndwi", "after_water_fraction"])
        for i, p in enumerate(picked):
            wr.writerow([f"{'v' if args.round == 1 else 'w'}{i:03d}", p["group"], p["kind"], p["after_mndwi"], p["after_water_fraction"]])
    print(len(picked), "points ->", OUT / f"visual_sheet{suffix}.csv", flush=True)


if __name__ == "__main__":
    main()
