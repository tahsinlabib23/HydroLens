"""Canal model experiment: persistence labels, spatial-spread features, and gradient boosting vs the MLP.

Same pairs, corridor, candidates and leave-one-site-out split as scripts/evaluate_canal_fill.py (>= 270-day pairs).
Extracted once (cached in .data/research/canal_feature_experiment/samples.npz), then scored in variants:

Labels
  rule        today's labels: water lost by the after scene (fill = bare/built, choke = vegetation)
  persistent  a loss counts only if a post-monsoon scene 9-16 months after the pair's after date shows the pixel is
              still not water (MNDWI < threshold); losses that are water again become "remained" (seasonal drying);
              pixels with no such confirming scene are left out
Features
  base        the 8 deployed features (before scene)
  +spatial    road point within 50 m / 150 m, buildings within ~110 m (log), share of pixels within 50 m / 150 m
              that the previous year's screening of the site marked as filled
Models
  mlp         the deployed architecture
  gbm         scikit-learn HistGradientBoostingClassifier

Writes .data/research/canal_feature_experiment/summary.json and docs/guides/canal-feature-experiment.md.
"""
from __future__ import annotations

import json
import sqlite3
import sys
from datetime import timedelta
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import exposure, ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
import evaluate_canal_fill as ecf  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "canal_feature_experiment"
REPORT = ROOT / "docs" / "guides" / "canal-feature-experiment.md"
THR = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))
MIN_INTERVAL = 270
SPATIAL_NAMES = ["road_50m", "road_150m", "log_buildings_110m", "prior_fill_50m", "prior_fill_150m"]


def box_mean(a: np.ndarray, size: int) -> np.ndarray:
    pad = size // 2
    c = np.pad(a.astype(np.float64), pad, mode="constant").cumsum(0).cumsum(1)
    c = np.pad(c, ((1, 0), (1, 0)))
    return (c[size:, size:] - c[:-size, size:] - c[size:, :-size] + c[:-size, :-size]) / (size * size)


def point_raster(bbox: list[float], category: str, shape, transform, crs) -> np.ndarray:
    """Count of OSM exposure points of one category per pixel."""
    w, s, e, n = bbox
    con = sqlite3.connect(f"file:{exposure.EXPOSURE_SQLITE}?mode=ro", uri=True)
    try:
        rows = con.execute("SELECT e.lon, e.lat FROM exposure e JOIN exposure_rtree r ON e.id = r.id "
                           "WHERE e.category = ? AND r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ?",
                           (category, w - 0.01, e + 0.01, s - 0.01, n + 0.01)).fetchall()
    finally:
        con.close()
    out = np.zeros(shape, np.float32)
    if not rows:
        return out
    xs, ys = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform([r[0] for r in rows], [r[1] for r in rows])
    inv = ~transform
    cols, rws = inv * (np.asarray(xs), np.asarray(ys))
    rr, cc = np.floor(rws).astype(int), np.floor(cols).astype(int)
    ok = (rr >= 0) & (rr < shape[0]) & (cc >= 0) & (cc < shape[1])
    np.add.at(out, (rr[ok], cc[ok]), 1.0)
    return out


def read_band(path: Path, name: str) -> np.ndarray | None:
    with rasterio.open(path) as src:
        names = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
        if name not in names:
            return None
        return ecf._nodata_to_nan(src.read(names[name]).astype(np.float32))


def extract() -> dict[str, Any]:
    region_bbox = ecf.canal_regions()
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(select(analyses).where(analyses.c.region_id.in_(list(region_bbox)))
                                                  .order_by(analyses.c.created_at.asc())).all()]
    for r in rows:
        r["_b"], r["_a"] = ecf._scene_date(r.get("before_item") or ""), ecf._scene_date(r.get("after_item") or "")
        p = settings.RESULTS_DIR / (r.get("after_raster") or "")
        r["_path"] = p if r.get("after_raster") and p.is_file() else None
    by_region: dict[str, list[dict]] = {}
    for r in rows:
        if r["_path"] is not None and r["_a"]:
            by_region.setdefault(r["region_id"], []).append(r)
    density = {}
    for rid, bbox in region_bbox.items():
        area = max(0.1, abs(bbox[2] - bbox[0]) * 102.0 * abs(bbox[3] - bbox[1]) * 110.6)
        try:
            density[rid] = min(2.0, (float(exposure.query_exposure_bbox(*bbox).get("buildings") or 0) / area) / 1000.0)
        except Exception:
            density[rid] = 0.5
    rng = np.random.default_rng(42)
    seen, X_base, X_sp, y_rule, y_per, site, pair = set(), [], [], [], [], [], []
    stats = {"pairs": 0, "with_confirm": 0, "with_prior": 0}
    point_cache: dict[tuple, tuple[np.ndarray, np.ndarray]] = {}
    for rec in rows:
        rid, b, a, path = rec["region_id"], rec["_b"], rec["_a"], rec["_path"]
        key = (rid, rec.get("before_item"), rec.get("after_item"))
        if path is None or not b or not a or (a - b).days < MIN_INTERVAL or key in seen:
            continue
        with rasterio.open(path) as src:
            bidx = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
            need = ("before_mndwi", "after_mndwi", "after_ndbi", "after_bsi", "after_ndvi", "before_subpixel_water_fraction",
                    "subpixel_ndbi_change", "before_subpixel_unmixing_residual_rmse", "valid_pair_mask", "water_loss")
            if not all(k in bidx for k in need):
                continue
            rd = lambda n: ecf._nodata_to_nan(src.read(bidx[n]).astype(np.float32))  # noqa: E731
            bm, am, andbi, absi, andvi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("after_bsi"), rd("after_ndvi")
            bsp, dndbi, brmse = rd("before_subpixel_water_fraction"), rd("subpixel_ndbi_change"), rd("before_subpixel_unmixing_residual_rmse")
            vmask, wloss = rd("valid_pair_mask") > 0.5, rd("water_loss") > 0.5
            shp, tf, crs = (src.height, src.width), src.transform, src.crs
        jrc = ml_classifier._reproject_jrc_occurrence(shp, tf, crs)
        corr, core = ecf._corridor_mask_for_raster(region_bbox[rid], shp, crs, tf)
        bndbi = np.where(np.isfinite(andbi) & np.isfinite(dndbi), andbi - dndbi, np.nan)
        valid = vmask & corr & np.isfinite(bm) & np.isfinite(am) & np.isfinite(bndbi) & np.isfinite(bsp) & np.isfinite(brmse) & (bm >= THR)
        if int(valid.sum()) < 30:
            continue
        is_bare = wloss & ((andbi >= 0.0) | (absi >= 0.05))
        is_veg = wloss & ~is_bare & (andvi >= 0.25)
        lab = np.full(shp, -1, np.int64)
        lab[valid & ~wloss & (am >= 0.02)] = 0
        lab[valid & is_bare] = 1
        lab[valid & is_veg] = 2
        # persistence: a later post-monsoon scene of the same site on the same grid
        conf = None
        for o in by_region.get(rid, []):
            if a + timedelta(days=270) <= o["_a"] <= a + timedelta(days=500) and o["_a"].month in (10, 11, 12, 1, 2):
                c = read_band(o["_path"], "after_mndwi")
                if c is not None and c.shape == shp:
                    conf = c
                    break
        lab_p = np.full(shp, -1, np.int64)
        if conf is not None:
            known = np.isfinite(conf)
            lab_p[(lab == 0) & known] = 0
            still_dry = known & (conf < THR)
            lab_p[(lab == 1) & still_dry] = 1
            lab_p[(lab == 2) & still_dry] = 2
            lab_p[(lab > 0) & known & ~still_dry] = 0  # water came back: seasonal drying, not encroachment
            stats["with_confirm"] += 1
        # previous year's screening of the site: its fill map
        prior = np.zeros(shp, np.float32)
        for o in by_region.get(rid, []):
            if o is rec or not o["_b"]:
                continue
            if b - timedelta(days=90) <= o["_a"] <= b + timedelta(days=30) and (o["_a"] - o["_b"]).days >= MIN_INTERVAL:
                wl, nd, bs = read_band(o["_path"], "water_loss"), read_band(o["_path"], "after_ndbi"), read_band(o["_path"], "after_bsi")
                if wl is not None and nd is not None and bs is not None and wl.shape == shp:
                    prior = ((wl > 0.5) & ((nd >= 0.0) | (bs >= 0.05))).astype(np.float32)
                    stats["with_prior"] += 1
                    break
        pk = (rid, shp, tuple(tf)[:6])
        if pk not in point_cache:
            roads = point_raster(region_bbox[rid], "road", shp, tf, crs)
            blds = point_raster(region_bbox[rid], "building", shp, tf, crs)
            point_cache[pk] = (roads, blds)
        roads, blds = point_cache[pk]
        f_road50, f_road150 = box_mean(roads, 11) > 0, box_mean(roads, 31) > 0
        f_bld = np.log1p(box_mean(blds, 11) * 121)
        f_pf50, f_pf150 = box_mean(prior, 11), box_mean(prior, 31)
        rr, cc = np.where(lab >= 0)
        if rr.size > ecf.MAX_PER_RASTER:
            pick = rng.choice(rr.size, size=ecf.MAX_PER_RASTER, replace=False)
            rr, cc = rr[pick], cc[pick]
        dry = 1.0 if a.month in (11, 12, 1, 2, 3, 4) else 0.0
        X_base.append(np.stack([bm[rr, cc], bndbi[rr, cc], bsp[rr, cc], brmse[rr, cc], jrc[rr, cc], core[rr, cc].astype(np.float32),
                                np.full(rr.size, density[rid], np.float32), np.full(rr.size, dry, np.float32)], 1))
        X_sp.append(np.stack([f_road50[rr, cc], f_road150[rr, cc], f_bld[rr, cc], f_pf50[rr, cc], f_pf150[rr, cc]], 1).astype(np.float32))
        y_rule.append(lab[rr, cc]); y_per.append(lab_p[rr, cc])
        site += [rid] * rr.size; pair += [f"{rid}|{key[1]}|{key[2]}"] * rr.size
        seen.add(key); stats["pairs"] += 1
        print(f"  {rid} {b}->{a}: {rr.size} px, confirm={'yes' if conf is not None else 'no'}, prior={'yes' if prior.any() else 'no'}", flush=True)
    data = {"X_base": np.concatenate(X_base).astype(np.float32), "X_sp": np.nan_to_num(np.concatenate(X_sp)).astype(np.float32),
            "y_rule": np.concatenate(y_rule), "y_per": np.concatenate(y_per), "site": np.asarray(site), "pair": np.asarray(pair)}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(OUT_DIR / "samples.npz", **data)
    (OUT_DIR / "extract_stats.json").write_text(json.dumps(stats, indent=1), encoding="utf-8")
    return data


def score_variant(X: np.ndarray, y: np.ndarray, groups: np.ndarray, model: str) -> dict:
    from sklearn.ensemble import HistGradientBoostingClassifier
    yb = (y > 0).astype(np.int64)
    s = np.full(len(y), np.nan)
    for g in np.unique(groups):
        te, tr = groups == g, groups != g
        if len(np.unique(y[tr])) < 2 or yb[te].min() == yb[te].max():
            continue
        if model == "mlp":
            m, mu, sd = ecf._train_mlp(X[tr], y[tr])
            s[te] = ecf._mlp_score(m, mu, sd, X[te])
        else:
            clf = HistGradientBoostingClassifier(max_iter=250, learning_rate=0.08, max_leaf_nodes=31, l2_regularization=1.0,
                                                 class_weight="balanced", random_state=0)
            clf.fit(X[tr], y[tr])
            p = clf.predict_proba(X[te])
            s[te] = p[:, 1:].sum(1) if p.shape[1] > 1 else 0.0
    ok = np.isfinite(s)
    base_auc = {"low_before_mndwi": ecf._auc(-X[ok, 0], yb[ok])}
    return {"n": int(ok.sum()), "base_rate_pct": round(float(yb[ok].mean()) * 100, 1), "auc": ecf._auc(s[ok], yb[ok]),
            "precision_at_top10_pct": ecf._p_at_10(s[ok], yb[ok]), "baseline": base_auc}


def main() -> None:
    cache = OUT_DIR / "samples.npz"
    if cache.is_file():
        z = np.load(cache, allow_pickle=False)
        data = {k: z[k] for k in z.files}
    else:
        data = extract()
    res = {"samples": int(len(data["y_rule"])), "persistent_labelled": int((data["y_per"] >= 0).sum()),
           "loss_rate_rule_pct": round(float((data["y_rule"] > 0).mean()) * 100, 1),
           "loss_rate_persistent_pct": round(float((data["y_per"][data["y_per"] >= 0] > 0).mean()) * 100, 1), "variants": {}}
    print(json.dumps(res), flush=True)
    keep_p = data["y_per"] >= 0
    variants = [("rule labels, base features", data["X_base"], data["y_rule"], np.ones(len(data["y_rule"]), bool)),
                ("rule labels, base + spatial", np.hstack([data["X_base"], data["X_sp"]]), data["y_rule"], np.ones(len(data["y_rule"]), bool)),
                ("persistent labels, base features", data["X_base"], data["y_per"], keep_p),
                ("persistent labels, base + spatial", np.hstack([data["X_base"], data["X_sp"]]), data["y_per"], keep_p)]
    for name, X, y, keep in variants:
        for model in ("mlp", "gbm"):
            r = score_variant(X[keep], y[keep], data["site"][keep], model)
            res["variants"][f"{name} | {model}"] = r
            print(f"{name} | {model}: {json.dumps(r)}", flush=True)
            (OUT_DIR / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    L = ["# Canal model experiment: persistence labels, spatial features, gradient boosting", "",
         "*Generated by `scripts/canal_feature_experiment.py`.* Held-out sites (leave one site out), pairs at least 270 days "
         f"apart. {res['samples']:,} samples; {res['persistent_labelled']:,} have a confirming post-monsoon scene. Loss rate: "
         f"{res['loss_rate_rule_pct']}% with rule labels, {res['loss_rate_persistent_pct']}% with persistence labels.", "",
         "| Labels / features | Model | AUC | Precision @ top 10% | Base rate | Low-MNDWI baseline AUC |", "|---|---|---|---|---|---|"]
    for k, v in res["variants"].items():
        n, m = k.split(" | ")
        L.append(f"| {n} | {m} | {v['auc']} | {v['precision_at_top10_pct']}% | {v['base_rate_pct']}% | {v['baseline']['low_before_mndwi']} |")
    L += ["", "AUC is only comparable within the same labels: persistence labels are a different (cleaner) target.", ""]
    REPORT.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
