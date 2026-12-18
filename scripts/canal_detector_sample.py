"""Detector-picked label round: candidate filled / choked canal points for hand checking.

Real filling is rare (32 of 509 checked points), so random or model-ranked samples spend most of the
reviewer's time on open water. This picks points where the sub-pixel water-loss detector fired
(water fraction fell by >= 0.4, the cut-off that was right 18 of 21 times in the Khulna audit),
inside the 20 m channel core of mapped canals, in water bodies of 0.3-100 ha (big rivers left out).

Per wayback pair (site, year): up to PER_PAIR points, strongest loss first, >= 60 m apart and >= 40 m
from any point already sampled. A first guess (filled / choked) comes from after-NDVI, for the reviewer
to confirm or change.

Appends rows to .data/research/canal_labels/sample_points.csv (stratum "detector") and to
.data/pilot_viewer/review_points.json, which .data/pilot_viewer/review.html reads.

    python scripts/canal_detector_sample.py            # add the points
    python scripts/canal_detector_sample.py --dry-run  # count only
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform
from scipy import ndimage
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import WATER_THRESHOLD, canal_regions  # noqa: E402
from train_canal_fill_ml import _corridor_mask_for_raster  # noqa: E402
from canal_label_sample import pair_for_year  # noqa: E402

LAB = settings.DATA_DIR / "research" / "canal_labels"
VIEWER = settings.DATA_DIR / "pilot_viewer"
PER_PAIR = 4
LOSS_CUT = 0.4
MIN_HA, MAX_HA = 0.3, 100.0
MIN_SPACING_PX = 6          # 60 m at 10 m pixels
MIN_FROM_EXISTING_M = 40.0
KEYS = ["vid", "site", "year", "analysis_id", "stratum", "stratum_pixels", "row", "col", "lon", "lat", "r1", "r2", "d1", "d2"]


def _metres(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    dx = (lon2 - lon1) * 111_320.0 * math.cos(math.radians((lat1 + lat2) / 2))
    dy = (lat2 - lat1) * 110_570.0
    return math.hypot(dx, dy)


def _iso(d: str) -> str:
    d = str(d)
    return f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 and d.isdigit() else d


def pick_candidates(loss: np.ndarray, cand: np.ndarray, per_pair: int, min_spacing_px: int = MIN_SPACING_PX,
                    blocked: list[tuple[int, int]] | None = None, blocked_px: float = 4.0) -> list[tuple[int, int]]:
    """Strongest-loss candidate pixels, spaced apart and away from blocked pixels."""
    rr, cc = np.where(cand)
    if rr.size == 0:
        return []
    order = np.argsort(-loss[rr, cc], kind="stable")
    chosen: list[tuple[int, int]] = []
    blocked = blocked or []
    for k in order:
        r, c = int(rr[k]), int(cc[k])
        if any((r - br) ** 2 + (c - bc) ** 2 < blocked_px ** 2 for br, bc in blocked):
            continue
        if all((r - a) ** 2 + (c - b) ** 2 >= min_spacing_px ** 2 for a, b in chosen):
            chosen.append((r, c))
        if len(chosen) == per_pair:
            break
    return chosen


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--per-pair", type=int, default=PER_PAIR)
    args = ap.parse_args()

    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    bbox = canal_regions()
    pairs = json.loads((LAB / "wayback_pairs.json").read_text(encoding="utf-8"))
    have = list(csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")))
    have_ll = [(float(h["lon"]), float(h["lat"])) for h in have]
    n0 = len(have)
    new: list[dict] = []
    for pr in pairs:
        rid, year = pr["site"], int(pr["year"])
        rec = pair_for_year(rows, rid, year)
        if rec is None or rid not in bbox:
            continue
        with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
            desc = [d or f"b{i}" for i, d in enumerate(s.descriptions)]
            bi = {d: i + 1 for i, d in enumerate(desc)}
            if "subpixel_water_fraction_loss" not in bi:
                continue
            rd = lambda n: np.where((a := s.read(bi[n]).astype(np.float64)) <= -9000, np.nan, a)  # noqa: E731
            loss = np.nan_to_num(rd("subpixel_water_fraction_loss"), nan=0.0)
            before = np.nan_to_num(rd("before_mndwi"), nan=-1.0)
            ndvi = np.nan_to_num(rd("after_ndvi"), nan=0.0) if "after_ndvi" in bi else np.zeros_like(loss)
            valid = rd("valid_pair_mask") > 0.5 if "valid_pair_mask" in bi else np.ones(loss.shape, bool)
            h, w, tf, crs = s.height, s.width, s.transform, s.crs
        water = before >= WATER_THRESHOLD
        lab_, n = ndimage.label(water)
        ha = ndimage.sum(water, lab_, range(n + 1)) * 0.01
        body = (ha[lab_] >= MIN_HA) & (ha[lab_] <= MAX_HA) & water
        _, core = _corridor_mask_for_raster(bbox[rid], (h, w), crs, tf)
        cand = core & body & valid & (loss >= LOSS_CUT)
        # pixels of points already sampled in this raster's area are blocked by distance below
        picks = pick_candidates(loss, cand, args.per_pair * 3)
        kept = 0
        for r, c in picks:
            x, y = rasterio.transform.xy(tf, r, c)
            lo, la = warp_transform(crs, "EPSG:4326", [x], [y])
            lon, lat = round(lo[0], 6), round(la[0], 6)
            if any(_metres(lon, lat, a, b) < MIN_FROM_EXISTING_M for a, b in have_ll):
                continue
            have_ll.append((lon, lat))
            new.append({"site": rid, "year": year, "analysis_id": rec["id"], "stratum": "detector",
                        "stratum_pixels": int(cand.sum()), "row": r, "col": c, "lon": lon, "lat": lat,
                        "r1": pr["r1"], "r2": pr["r2"], "d1": pr["d1"], "d2": pr["d2"],
                        "_guess": "choked" if ndvi[r, c] >= 0.25 else "filled", "_loss": float(loss[r, c])})
            kept += 1
            if kept == args.per_pair:
                break
        print(f"{rid[:30]:30s} {year} candidates {int(cand.sum()):6d} picked {kept}", flush=True)

    for j, p in enumerate(new):
        p["vid"] = f"c{n0 + j:04d}"
    print(len(new), "detector points", flush=True)
    if args.dry_run or not new:
        return

    with open(LAB / "sample_points.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=KEYS)
        wr.writeheader()
        wr.writerows({k: p[k] for k in KEYS} for p in have + new)

    rp = VIEWER / "review_points.json"
    review = json.loads(rp.read_text(encoding="utf-8")) if rp.is_file() else []
    for p in new:
        review.append({"vid": p["vid"], "site": p["site"], "year": str(p["year"]), "lat": p["lat"], "lon": p["lon"],
                       "r1": p["r1"], "r2": p["r2"], "d1": _iso(p["d1"]), "d2": _iso(p["d2"]),
                       "label": p["_guess"], "conf": "u",
                       "note": f"detector round: water share fell by {p['_loss']:.0%}; guess from plant cover only"})
    rp.write_text(json.dumps(review, ensure_ascii=False, indent=1), encoding="utf-8")
    print("review page now has", len(review), "points", flush=True)


if __name__ == "__main__":
    main()
