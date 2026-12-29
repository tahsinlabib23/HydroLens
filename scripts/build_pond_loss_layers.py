"""Pond / wetland water-loss candidates per canal site (docs/guides/canal-change-detection.md).

1. Trains the full-year model (logistic, canal_change_detect.FEATURES) on every visually labelled pond/wetland point
   (water body 0.3-100 ha) and picks the score threshold that flags the top 20 % of labelled points.
   Saved to .data/models/pond_loss_logistic.joblib with its held-out-site metrics.
2. For every canal site, takes the latest year-scale scan pair that has a full year of images after it, finds channel-core pixels that were water in the
   before scene and belong to a 0.3-100 ha water body, reads a full year of Sentinel-2 + Sentinel-1 before and after
   at each (Planetary Computer), scores them, and writes flagged pixels as polygons to
   .data/research/pond_loss/<site>.geojson.

These are candidates to check, not confirmed filling: on held-out sites about 4 in 10 flagged spots were real
filling/choking in sub-metre images (about 4 to 5 in 10 since the Dec 2026 seasonal-field signals). Usage: python scripts/build_pond_loss_layers.py [--sites a,b] [--retrain | --train-only]. Without --retrain the installed
model is used as is
"""
from __future__ import annotations

import argparse
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import rasterio
from rasterio import features as rfeatures
from scipy import ndimage
from shapely.geometry import mapping, shape
from shapely.ops import transform as shp_transform, unary_union
from pyproj import Transformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import pond_spots, settings  # noqa: E402
from canalwatchai.canal_change_detect import FEATURES, point_features  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import WATER_THRESHOLD, canal_regions  # noqa: E402
from train_canal_fill_ml import _corridor_mask_for_raster  # noqa: E402
import canal_timeseries_extract as tse  # noqa: E402
import canal_timeseries_test as tst  # noqa: E402
import canal_visual_point_test as vpt  # noqa: E402

MODEL = settings.DATA_DIR / "models" / "pond_loss_logistic.joblib"
TIERS = MODEL.with_name("pond_loss_tiers.json")
OUT = settings.DATA_DIR / "research" / "pond_loss"
MIN_HA, MAX_HA = 0.3, 100.0
MAX_PIXELS = 6000
GROUP_M = 25.0      # flagged pixels closer than this are one spot
MIN_SPOT_PIXELS = 2  # a lone flagged pixel is too likely to be noise (mixed edge pixel, one cloudy season)
MAX_SPOTS = 40       # a short list people can actually check


def _model():
    return make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=3000, class_weight="balanced"))


def tier_evidence(y, held_out, scored, final_scores, trained: str) -> dict:
    """Precision of the top 5 % of scores ("strong") and of the rest of the flags ("possible"), on hand-checked points
    with their site held out. Counts include the checked map spots; the cut-offs come from ordinary points only."""
    hi, lo = np.quantile(held_out[scored], 0.95), np.quantile(held_out[scored], 0.8)
    strong, possible = held_out >= hi, (held_out >= lo) & (held_out < hi)
    count = lambda m: {"right": int(y[m].sum()), "checked": int(m.sum())}  # noqa: E731
    return {"model_trained": trained, "strong_min_score_pct": int(np.ceil(100 * np.quantile(final_scores[scored], 0.95))),
            "strong": count(strong), "possible": count(possible),
            "ordinary_points_only": {"strong": count(strong & scored), "possible": count(possible & scored)}}


def train(tiers_only: bool = False) -> dict:
    """tiers_only: measure the tiers for the installed model without changing it."""
    # labels from the ground-truth table, so the user's verdict wins exactly as in pond_retrain_compare.py
    from canalwatchai import ground_truth
    lab = {r["vid"]: r["label"] for r in ground_truth.build(write=False)["rows"]}
    size = json.loads((tst.LAB / "water_body_size.json").read_text())
    # points sampled from this model's own flagged spots: train on them, but keep them out of the scores and the
    # threshold, which must describe ordinary points (scripts/build_review_queue.py --flagged)
    import csv
    train_only = {p["vid"] for p in csv.DictReader(open(tst.LAB / "sample_points.csv", encoding="utf-8"))
                  if p["stratum"] in ground_truth.TRAIN_ONLY_STRATA}
    rows = []
    for f in sorted((tst.LAB / "timeseries").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        for vid, ts in d["points"].items():
            sz = size.get(vid)
            if lab.get(vid) in tst.REAL + tst.NOT and sz and MIN_HA <= sz["body_ha"] <= MAX_HA:
                ft = point_features(ts, d["meta"])
                if ft:
                    rows.append((d["meta"]["site"], lab[vid] in tst.REAL, [ft[k] for k in FEATURES], vid))
    # record which labelled points this model saw, so later candidates can be compared on points it never saw
    if not tiers_only:
        (tst.LAB / "pond_loss_used_vids.json").write_text(json.dumps(sorted(r[3] for r in rows)), encoding="utf-8")
    X = np.array([r[2] for r in rows], float)
    med = np.nanmedian(X, axis=0)
    X = np.where(np.isfinite(X), X, med)
    y = np.array([r[1] for r in rows]).astype(int)
    site = np.array([r[0] for r in rows])
    sc = np.array([r[3] not in train_only for r in rows], bool)
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        if len(set(y[~te])) < 2:
            p[te] = y[~te].mean()
            continue
        p[te] = _model().fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    if tiers_only:
        bundle = joblib.load(MODEL)
        if list(bundle.get("features") or []) != list(FEATURES) or bundle["metrics"]["points"] != int(sc.sum()):
            raise SystemExit("The installed model was trained on other points or inputs; retrain before measuring tiers.")
        pond_spots.write_json(TIERS, tier_evidence(y, p, sc, bundle["model"].predict_proba(X)[:, 1], bundle["trained"]))
        return bundle
    ys, ps = y[sc], p[sc]
    thr = float(np.quantile(ps, 0.8))
    flag = ps >= thr
    metrics = {"points": int(len(ys)), "real": int(ys.sum()), "sites": int(len(set(site[sc]))),
               "held_out_site_auc": round(float(roc_auc_score(ys, ps)), 3),
               "flagged_share": round(float(flag.mean()), 3),
               "precision_at_threshold": round(float(ys[flag].mean()), 3),
               "recall_at_threshold": round(float(ys[flag].sum() / max(ys.sum(), 1)), 3),
               "base_rate": round(float(ys.mean()), 3),
               "train_only_flagged_points": int((~sc).sum())}
    final = _model().fit(X, y)
    # threshold on the final model's scale: same flagged share of the labelled points
    thr_final = float(np.quantile(final.predict_proba(X[sc])[:, 1], 0.8))
    bundle = {"model": final, "features": list(FEATURES), "fill": med.tolist(), "threshold": thr_final,
              "metrics": metrics, "trained": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "water_body_ha": [MIN_HA, MAX_HA]}
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, MODEL)
    pond_spots.write_json(TIERS, tier_evidence(y, p, sc, final.predict_proba(X)[:, 1], bundle["trained"]))
    print("model", metrics, flush=True)
    return bundle


def latest_pair(rows, rid):
    """Latest year-scale pair whose after scene has (nearly) a full year of images after it, incl. a monsoon,
    as in training (after window = after scene -30 d .. +330 d)."""
    from datetime import date as _date, timedelta as _td
    best = None
    latest_ok = _date.today() - _td(days=300)
    for r in rows:
        if r["region_id"] != rid or not r.get("after_raster"):
            continue
        b, a = vpt._scene_date(r.get("before_item") or ""), vpt._scene_date(r.get("after_item") or "")
        if b and a and 300 <= (a - b).days <= 430 and a <= latest_ok and (best is None or a > best[2]):
            best = (r, b, a)
    return best


def build_site(rid, bbox, rows, bundle, cat, pool) -> dict | None:
    lp = latest_pair(rows, rid)
    if lp is None:
        return None
    rec, b, a = lp
    with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
        desc = list(s.descriptions)
        bm = s.read(desc.index("before_mndwi") + 1).astype(np.float64)
        valid = s.read(desc.index("valid_pair_mask") + 1) > 0.5 if "valid_pair_mask" in desc else np.ones(bm.shape, bool)
        h, w, tf, crs = s.height, s.width, s.transform, s.crs
    water = (bm > -9000) & (bm >= WATER_THRESHOLD)
    lab_, n = ndimage.label(water)
    ha = ndimage.sum(water, lab_, range(n + 1)) * abs(tf.a * tf.e) / 10_000.0
    body = water & (ha[lab_] >= MIN_HA) & (ha[lab_] <= MAX_HA)
    _, core = _corridor_mask_for_raster(bbox, (h, w), crs, tf)
    cand = body & core & valid
    rr, cc = np.where(cand)
    if rr.size == 0:
        return {"type": "FeatureCollection", "features": [], "meta": {"site": rid, "candidates": 0}}
    if rr.size > MAX_PIXELS:
        k = np.random.default_rng(0).choice(rr.size, MAX_PIXELS, replace=False)
        rr, cc = rr[k], cc[k]
    xs, ys = rasterio.transform.xy(tf, rr, cc)
    lons, lats = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform(xs, ys)
    pts = [(rid, "app", b, a, str(i), float(lo), float(la)) for i, (lo, la) in enumerate(zip(lons, lats))]
    ts = tse.site_year(cat, pool, pts)
    meta = {"before": b.isoformat(), "after": a.isoformat()}
    fill = np.array(bundle["fill"])
    names = bundle.get("features") or list(FEATURES)  # the installed model's own inputs (v1 had 18, v2 has 21)
    F = np.full((len(pts), len(names)), np.nan)
    for i in range(len(pts)):
        ft = point_features(ts[str(i)], meta)
        if ft:
            F[i] = [ft.get(k, np.nan) for k in names]
    ok = np.isfinite(F).any(axis=1)
    F = np.where(np.isfinite(F), F, fill)
    score = np.where(ok, bundle["model"].predict_proba(F)[:, 1], 0.0)
    flag = ok & (score >= bundle["threshold"])
    grid = np.zeros((h, w), np.float32)
    grid[rr[flag], cc[flag]] = score[flag]
    to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
    feats = []
    for geom, val in rfeatures.shapes((grid > 0).astype(np.uint8), mask=grid > 0, transform=tf):
        poly = shape(geom)
        m = rfeatures.geometry_mask([geom], (h, w), tf, invert=True)
        sc = float(grid[m].mean())
        feats.append({"type": "Feature", "geometry": mapping(shp_transform(to_ll, poly)),
                      "properties": {"score_pct": round(100 * sc), "pixels": int(m.sum()), "area_m2": round(float(m.sum()) * abs(tf.a * tf.e)),
                                     "before": meta["before"], "after": meta["after"]}})
    feats.sort(key=lambda f: -f["properties"]["score_pct"])
    return {"type": "FeatureCollection", "features": feats,
            "meta": {"site": rid, "before_scene": meta["before"], "after_scene": meta["after"], "candidates": int(rr.size),
                     "flagged_pixels": int(flag.sum()), "model_metrics": bundle["metrics"],
                     "built": datetime.now(timezone.utc).isoformat(timespec="seconds")}}


def group_spots(fc: dict) -> dict:
    """Merge nearby flagged pixel polygons into spots, drop lone pixels, keep the strongest MAX_SPOTS."""
    feats = fc.get("features", [])
    if not feats:
        return fc
    to_m = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True).transform
    to_ll = Transformer.from_crs("EPSG:32646", "EPSG:4326", always_xy=True).transform
    polys = [shp_transform(to_m, shape(f["geometry"])) for f in feats]
    zones = unary_union([p.buffer(GROUP_M / 2) for p in polys])
    zones = list(getattr(zones, "geoms", [zones]))
    spots = []
    for z in zones:
        idx = [i for i, p in enumerate(polys) if z.intersects(p)]
        px = sum(feats[i]["properties"]["pixels"] for i in idx)
        if px < MIN_SPOT_PIXELS:
            continue
        sc = sum(feats[i]["properties"]["score_pct"] * feats[i]["properties"]["pixels"] for i in idx) / px
        geom = unary_union([polys[i] for i in idx])
        p0 = feats[idx[0]]["properties"]
        props = {"score_pct": round(sc), "pixels": px,
                 "area_m2": sum(feats[i]["properties"]["area_m2"] for i in idx),
                 "before": p0["before"], "after": p0["after"]}
        choked_vals = [(feats[i]["properties"].get("sar_choked_prob_pct"), feats[i]["properties"]["pixels"])
                       for i in idx if feats[i]["properties"].get("sar_choked_prob_pct") is not None]
        if choked_vals:
            c_w = sum(v * w for v, w in choked_vals) / sum(w for _, w in choked_vals)
            from tag_pond_loss_causes import classify_cause
            tag, label = classify_cause(c_w / 100.0)
            props.update({"cause_tag": tag, "cause_label": label, "sar_choked_prob_pct": round(c_w)})
        spots.append({"type": "Feature", "geometry": mapping(shp_transform(to_ll, geom)), "properties": props})
    spots.sort(key=lambda f: -(f["properties"]["pixels"] * f["properties"]["score_pct"]))
    meta = dict(fc.get("meta", {}))
    meta.update({"spots_found": len(spots), "spots_shown": min(len(spots), MAX_SPOTS),
                 "lone_pixels_dropped": sum(1 for z in zones if sum(feats[i]["properties"]["pixels"]
                                            for i, p in enumerate(polys) if z.intersects(p)) < MIN_SPOT_PIXELS),
                 "grouping": {"merge_m": GROUP_M, "min_pixels": MIN_SPOT_PIXELS, "max_spots": MAX_SPOTS}})
    return {"type": "FeatureCollection", "features": spots[:MAX_SPOTS], "meta": meta}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sites", default="")
    ap.add_argument("--train-only", action="store_true", help="retrain and install the model, build no layers")
    ap.add_argument("--retrain", action="store_true",
                    help="retrain the model before building (default: use the installed model; promote and roll back "
                         "with scripts/pond_retrain_compare.py)")
    ap.add_argument("--regroup", action="store_true", help="re-group existing per-pixel layers without new reads")
    ap.add_argument("--tag-causes", action="store_true", help="run Sentinel-1 radar cause tagging on built spots")
    ap.add_argument("--tiers", action="store_true",
                    help="measure strong/possible tiers for the installed model and mark the existing spots; no new reads")
    args = ap.parse_args()
    if args.tiers:
        bundle = train(tiers_only=True)
        tiers = pond_spots.load_tiers(TIERS, bundle["trained"])
        print(json.dumps(tiers, indent=1))
        for f in sorted(OUT.glob("*.geojson")):
            raw = OUT / "raw" / f.name
            if raw.is_file():
                fc = pond_spots.assign_tiers(json.loads(f.read_text(encoding="utf-8")),
                                             json.loads(raw.read_text(encoding="utf-8")), tiers)
                pond_spots.write_json(f, fc)
                print(f.stem[:36], fc["meta"]["tiers"]["spots"], flush=True)
        return
    if args.regroup:
        for f in sorted(OUT.glob("*.geojson")):
            fc = json.loads(f.read_text(encoding="utf-8"))
            if "pixel_polygons" not in fc.get("meta", {}):
                fc["meta"]["pixel_polygons"] = len(fc["features"])
            raw = OUT / "raw" / f.name
            if raw.exists():
                fc = json.loads(raw.read_text(encoding="utf-8"))
            else:
                raw.parent.mkdir(parents=True, exist_ok=True)
                raw.write_text(json.dumps(fc), encoding="utf-8")
            trained = joblib.load(MODEL).get("trained") if MODEL.is_file() else None
            g = pond_spots.assign_tiers(group_spots(fc), fc, pond_spots.load_tiers(TIERS, trained))
            pond_spots.write_json(f, g)
            print(f.stem[:30], len(fc["features"]), "->", len(g["features"]), "spots", flush=True)
        return
    if args.train_only or args.retrain or not MODEL.is_file():
        bundle = train()
    else:
        bundle = joblib.load(MODEL)
        print("model (installed)", bundle.get("metrics"), flush=True)
    if args.train_only:
        return
    OUT.mkdir(parents=True, exist_ok=True)
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    regions = canal_regions()
    want = [s for s in args.sites.split(",") if s] or sorted(regions)
    cat = tse.Client.open(tse.STAC)
    with ThreadPoolExecutor(max_workers=48) as pool:
        for rid in want:
            try:
                fc = build_site(rid, regions[rid], rows, bundle, cat, pool)
            except Exception as e:  # network drop etc.: keep the old layer, carry on, re-run with --sites later
                print(rid, "FAILED", type(e).__name__, str(e)[:200], flush=True)
                continue
            if fc is None:
                print(rid, "no year-scale pair", flush=True)
                continue
            (OUT / "raw").mkdir(parents=True, exist_ok=True)
            (OUT / "raw" / f"{rid}.geojson").write_text(json.dumps(fc), encoding="utf-8")
            fc = pond_spots.assign_tiers(group_spots(fc), fc, pond_spots.load_tiers(TIERS, bundle.get("trained")))
            pond_spots.write_json(OUT / f"{rid}.geojson", fc)
            print(rid[:30], "candidates", fc["meta"].get("candidates"), "flagged areas", len(fc["features"]), flush=True)
    if args.tag_causes:
        import tag_pond_loss_causes as tplc
        tplc.main(["--sites", args.sites] if args.sites else [])


if __name__ == "__main__":
    main()
