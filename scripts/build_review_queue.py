"""Daily review queue: pick the canal / pond points most worth a human check, and add them to the review page.

Mix (starting proportions; unused shares roll over to the random sample):
  30 %  disagreement    the sub-pixel detector and the threshold rule disagree about water loss
  25 %  low confidence  the detector's water-share drop is close to its cut-off (0.4 +/- 0.08)
  20 %  citizen         pending citizen reports with a GPS point (none yet; their share goes to random)
  15 %  random          random channel points: keeps the scoring fair, because a queue of only suspicious spots
                        would make every model look better than it is
  10 %  under-covered   random points at the sites with the fewest checked labels

Candidates are channel-core pixels (within 20 m of mapped waterways) in the latest Esri Wayback image pair of each
canal site, at least 40 m from any point already sampled. New points go to sample_points.csv (stratum
"queue_<type>") and .data/pilot_viewer/review_points.json, where the page hides the computer's guess until you choose.

--flagged: instead of the mix, take points from the pond-loss model's own flagged spots (the purple map layer,
.data/research/pond_loss/*.geojson): one point per spot, strongest spots first, spread across sites. About 6 in 10
of these are false alarms, so each check is a hard example for the next model. Stratum "queue_flagged". Because the
model picked them, pond_retrain_compare.py trains on them but leaves them out of every score.

    .venv\\Scripts\\python.exe scripts\\build_review_queue.py            # 40 points
    .venv\\Scripts\\python.exe scripts\\build_review_queue.py --n 60 --dry-run
    .venv\\Scripts\\python.exe scripts\\build_review_queue.py --flagged --n 90
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import Counter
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
from canalwatchai.database import analyses, engine, observations, row_dict  # noqa: E402
from canal_detector_sample import KEYS, LAB, VIEWER, _iso, _metres  # noqa: E402
from canal_label_sample import pair_for_year  # noqa: E402
from evaluate_canal_fill import WATER_THRESHOLD, canal_regions  # noqa: E402
from train_canal_fill_ml import _corridor_mask_for_raster  # noqa: E402

MIX = [("disagreement", 0.30), ("low_confidence", 0.25), ("citizen", 0.20), ("random", 0.15), ("under_covered", 0.10)]
CUT, NEAR = 0.4, 0.08
MIN_FROM_EXISTING_M = 40.0


def allocate(n: int, available: dict[str, int]) -> dict[str, int]:
    """Split n across the mix; any share that can't be filled goes to random (then to whatever still has room)."""
    want = {k: int(round(n * f)) for k, f in MIX}
    want["random"] += n - sum(want.values())
    got = {k: min(want[k], available.get(k, 0)) for k in want}
    spare = n - sum(got.values())
    for k in ["random"] + [k for k, _ in MIX if k != "random"]:
        add = min(spare, available.get(k, 0) - got[k])
        got[k] += max(0, add)
        spare -= max(0, add)
    return got


def site_candidates(rid, rec, bbox, rng):
    with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
        bi = {d: i + 1 for i, d in enumerate(s.descriptions) if d}
        if "subpixel_water_fraction_loss" not in bi or "water_loss" not in bi:
            return None
        rd = lambda n: np.where((a := s.read(bi[n]).astype(np.float64)) <= -9000, np.nan, a)  # noqa: E731
        loss, rule = rd("subpixel_water_fraction_loss"), rd("water_loss") > 0.5
        before = np.nan_to_num(rd("before_mndwi"), nan=-1.0)
        valid = (rd("valid_pair_mask") > 0.5 if "valid_pair_mask" in bi else np.ones(loss.shape, bool)) & np.isfinite(loss)
        h, w, tf, crs = s.height, s.width, s.transform, s.crs
    _, core = _corridor_mask_for_raster(bbox, (h, w), crs, tf)
    base = core & valid & (before >= WATER_THRESHOLD)
    det = loss >= CUT
    pools = {"disagreement": base & (det != rule), "low_confidence": base & (np.abs(loss - CUT) <= NEAR), "random": base}
    return {k: np.argwhere(v) for k, v in pools.items()}, tf, crs, loss


POND_LOSS = settings.DATA_DIR / "research" / "pond_loss"


def _scene(item: str | None):
    from canal_visual_point_test import _scene_date
    return _scene_date(item or "")


MAX_IMAGE_GAP_DAYS = 120  # each Wayback image within ~4 months of the model's scene, or the check shows another period


def wayback_for(pairs: list[dict], site: str, before: str, after: str) -> dict | None:
    """The site's Esri Wayback pair closest to the model's before/after scenes (sum of day gaps); None when the
    closest pair is more than MAX_IMAGE_GAP_DAYS off at either end."""
    b, a = date.fromisoformat(before), date.fromisoformat(after)
    best, gap = None, None
    for pr in pairs:
        if pr["site"] != site:
            continue
        d1, d2 = date.fromisoformat(_iso(pr["d1"])), date.fromisoformat(_iso(pr["d2"]))
        g1, g2 = abs((d1 - b).days), abs((d2 - a).days)
        if max(g1, g2) <= MAX_IMAGE_GAP_DAYS and (gap is None or g1 + g2 < gap):
            best, gap = pr, g1 + g2
    return best


def flagged_candidates(rows: list[dict], pairs: list[dict]) -> list[dict]:
    """One point per flagged pond-loss spot, ordered strongest first and round-robin across sites."""
    from shapely.geometry import shape
    per_site: dict[str, list[dict]] = {}
    for f in sorted(POND_LOSS.glob("*.geojson")):
        fc = json.loads(f.read_text(encoding="utf-8"))
        site = fc.get("meta", {}).get("site") or f.stem
        for feat in fc.get("features", []):
            pr_ = feat["properties"]
            rec = next((r for r in rows if r["region_id"] == site and r.get("after_raster")
                        and str(_scene(r.get("before_item"))) == pr_["before"] and str(_scene(r.get("after_item"))) == pr_["after"]), None)
            wb = wayback_for(pairs, site, pr_["before"], pr_["after"])
            if rec is None or wb is None:
                continue
            pt = shape(feat["geometry"]).representative_point()
            per_site.setdefault(site, []).append({
                "site": site, "year": f"{pr_['before'][:4]}f", "analysis_id": rec["id"], "row": -1, "col": -1,
                "lon": round(pt.x, 6), "lat": round(pt.y, 6), "r1": wb["r1"], "r2": wb["r2"], "d1": wb["d1"], "d2": wb["d2"],
                "_loss": float("nan"), "_score": pr_["score_pct"], "_strength": pr_["score_pct"] * pr_["pixels"]})
    for v in per_site.values():
        v.sort(key=lambda c: -c["_strength"])
    out, i = [], 0
    while any(i < len(v) for v in per_site.values()):
        out += [v[i] for v in per_site.values() if i < len(v)]
        i += 1
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=40)
    ap.add_argument("--seed", type=int, default=None)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--flagged", action="store_true", help="points from the pond-loss model's flagged spots")
    args = ap.parse_args()
    if args.flagged:
        return main_flagged(args)
    rng = np.random.default_rng(args.seed if args.seed is not None else int(date.today().strftime("%Y%m%d")))

    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
        obs = [row_dict(r) for r in c.execute(select(observations).where(observations.c.status == "pending_review")).all()]
    bbox = canal_regions()
    pairs = json.loads((LAB / "wayback_pairs.json").read_text(encoding="utf-8"))
    latest = {}
    for pr in pairs:
        if pr["site"] not in latest or int(pr["year"]) > int(latest[pr["site"]]["year"]):
            latest[pr["site"]] = pr
    have = list(csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")))
    taken = [(float(h["lon"]), float(h["lat"])) for h in have]
    counts = Counter(h["site"] for h in have)
    sites = sorted(latest, key=lambda s: counts.get(s, 0))
    under = set(sites[: max(1, len(sites) // 4)])

    cand: dict[str, list[dict]] = {k: [] for k, _ in MIX}
    for rid, pr in latest.items():
        rec = pair_for_year(rows, rid, int(pr["year"]))
        if rec is None or rid not in bbox:
            continue
        got = site_candidates(rid, rec, bbox[rid], rng)
        if got is None:
            continue
        pools, tf, crs, loss = got
        for kind, idx in pools.items():
            if not len(idx):
                continue
            pick = idx[rng.choice(len(idx), size=min(len(idx), 6), replace=False)]
            for r, c in pick:
                x, y = rasterio.transform.xy(tf, int(r), int(c))
                lo, la = warp_transform(crs, "EPSG:4326", [x], [y])
                item = {"site": rid, "year": pr["year"], "analysis_id": rec["id"], "row": int(r), "col": int(c),
                        "lon": round(lo[0], 6), "lat": round(la[0], 6), "r1": pr["r1"], "r2": pr["r2"], "d1": pr["d1"],
                        "d2": pr["d2"], "_loss": float(loss[r, c])}
                cand[kind].append(item)
                if kind == "random" and rid in under:
                    cand["under_covered"].append(dict(item))
    for o in obs:  # pending citizen reports with a point (only those at sites with a review image pair)
        g = o.get("geometry_json") or {}
        if g.get("type") == "Point" and o["region_id"] in latest:
            pr = latest[o["region_id"]]
            cand["citizen"].append({"site": o["region_id"], "year": pr["year"], "analysis_id": "", "row": -1, "col": -1,
                                    "lon": round(g["coordinates"][0], 6), "lat": round(g["coordinates"][1], 6),
                                    "r1": pr["r1"], "r2": pr["r2"], "d1": pr["d1"], "d2": pr["d2"], "_loss": float("nan")})
    for k in cand:
        rng.shuffle(cand[k])

    plan = allocate(args.n, {k: len(v) for k, v in cand.items()})
    chosen = []
    for kind, n in plan.items():
        for item in cand[kind]:
            if sum(1 for c in chosen if c["stratum"] == f"queue_{kind}") >= n:
                break
            if any(_metres(item["lon"], item["lat"], a, b) < MIN_FROM_EXISTING_M for a, b in taken):
                continue
            taken.append((item["lon"], item["lat"]))
            chosen.append({**item, "stratum": f"queue_{kind}", "stratum_pixels": 0})
    print("planned", plan, "| chosen", dict(Counter(c["stratum"] for c in chosen)), flush=True)
    if args.dry_run or not chosen:
        return
    append(have, chosen)


def next_vid_number(have: list[dict]) -> int:
    return max((int(h["vid"][1:]) for h in have if h["vid"][1:].isdigit()), default=-1) + 1


def append(have: list[dict], chosen: list[dict]) -> None:
    """Give new points ids and add them to sample_points.csv and the review page."""
    n0 = next_vid_number(have)
    for j, p in enumerate(chosen):
        p["vid"] = f"c{n0 + j:04d}"
    with open(LAB / "sample_points.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=KEYS)
        w.writeheader()
        w.writerows({k: p[k] for k in KEYS} for p in have + chosen)
    rp = VIEWER / "review_points.json"
    review = json.loads(rp.read_text(encoding="utf-8")) if rp.is_file() else []
    for p in chosen:
        if "_score" in p:
            guess, note = "filled", f"review queue: model flag ({p['_score']}% score)"
        else:
            guess = "filled" if (p["_loss"] == p["_loss"] and p["_loss"] >= CUT) else "water"
            note = (f"{p['stratum'].replace('queue_', 'review queue: ')}"
                    + (f"; water share fell by {p['_loss']:.0%}" if p["_loss"] == p["_loss"] else ""))
        review.append({"vid": p["vid"], "site": p["site"], "year": str(p["year"]), "lat": p["lat"], "lon": p["lon"],
                       "r1": p["r1"], "r2": p["r2"], "d1": _iso(p["d1"]), "d2": _iso(p["d2"]), "label": guess, "conf": "u",
                       "note": note})
    rp.write_text(json.dumps(review, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"added {len(chosen)} points; review page now has {len(review)}", flush=True)


def main_flagged(args) -> None:
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    pairs = json.loads((LAB / "wayback_pairs.json").read_text(encoding="utf-8"))
    have = list(csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")))
    taken = [(float(h["lon"]), float(h["lat"])) for h in have]
    chosen = []
    for item in flagged_candidates(rows, pairs):
        if len(chosen) >= args.n:
            break
        if any(_metres(item["lon"], item["lat"], a, b) < MIN_FROM_EXISTING_M for a, b in taken):
            continue
        taken.append((item["lon"], item["lat"]))
        chosen.append({**item, "stratum": "queue_flagged", "stratum_pixels": 0})
    print(f"flagged spots -> {len(chosen)} points at {len({c['site'] for c in chosen})} sites", flush=True)
    if args.dry_run or not chosen:
        return
    append(have, chosen)


if __name__ == "__main__":
    main()
