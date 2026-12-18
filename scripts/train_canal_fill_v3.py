"""Canal Filling v3: Expand to 30+ Bangladesh cities/towns + test multi-year NDBI/NDVI trends.

Reuses the exact persistent dataset rules (>=270d + 270-500d post-monsoon confirmation)
across all registered canal sites (pilot + training sites), compares:
  - v2_22f: BASE_8 + MULTISCALE_11 + ITEM4 (mndwi_slope_yr, hist_mndwi_min, has_hist)
  - v3_24f: v2_22f + ITEM4B (ndbi_slope_yr, ndvi_slope_yr)
across N-fold LOPO and LOYO on the exact same pixels (reusing LOPO OOF predictions without
re-running CV), promotes winning configuration into .data/models/canal_fill_gbdt_v3.joblib,
and writes docs/guides/canal-fill-v3-30sites.md.
"""
from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

THREADS = 6
os.environ["OMP_NUM_THREADS"] = str(THREADS)
os.environ["MKL_NUM_THREADS"] = str(THREADS)
os.environ["OPENBLAS_NUM_THREADS"] = str(THREADS)
os.environ["NUMEXPR_NUM_THREADS"] = str(THREADS)

ROOT = Path(__file__).resolve().parents[1]
for _p in (ROOT, ROOT / "scripts"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

import joblib  # noqa: E402
import numpy as np  # noqa: E402
import rasterio  # noqa: E402
from sklearn.ensemble import HistGradientBoostingClassifier  # noqa: E402
from sqlalchemy import select  # noqa: E402

from canalwatchai import canal_fill_features as cff  # noqa: E402
from canalwatchai import exposure, ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import (  # noqa: E402
    MAX_PER_RASTER,
    WATER_THRESHOLD,
    _auc,
    _nodata_to_nan,
    _p_at_10,
    _platt_oof,
    _scene_date,
    canal_regions,
)
from train_canal_fill_ml import CLASS_NAMES, _confirm_mndwi, _corridor_mask_for_raster  # noqa: E402
from train_canal_fill_v2 import _fit_platt_params  # noqa: E402

GBDT_PATH = ml_classifier.MODELS_DIR / "canal_fill_gbdt_v3.joblib"
GBDT_METRICS_PATH = GBDT_PATH.with_suffix(".metrics.json")
REPORT_MD = ROOT / "docs" / "guides" / "canal-fill-v3-30sites.md"


# Strict labels (docs/guides/canal-label-audit-khulna.md): muddy / shallow water has MNDWI near zero and slips just
# under the 0.05 water threshold, and looks "bare" (NDBI >= 0), so the persistent rule labelled it filled. A loss
# counts only when the pixel is clearly dry in both the after and the confirming scene and the sub-pixel unmixing
# also says it is mostly not water; borderline losses are left out (-1), not counted as positives.
STRICT_DRY_MNDWI = -0.10
STRICT_MAX_WATER_FRACTION = 0.5
# optional: {after_raster file name: [(row, col, point_id), ...]} -> feature rows collected in FORCED_OUT, so named
# pixels (e.g. visually labelled points) can be scored with exactly the training features
FORCE_PIXELS: dict[str, list[tuple[int, int, str]]] = {}
# candidate pixels: "corridor" = 80 m around mapped waterways (deployed), "core" = 20 m around them. The 80 m
# corridor takes in floodplain paddies that were flooded one December and dry the next (canal-label-audit-khulna.md)
CANDIDATES = "corridor"
FORCED_OUT: list[tuple[str, str, np.ndarray]] = []


def _extract_persistent_all_sites(return_strict: bool = False):
    region_bbox = canal_regions()
    regions = list(region_bbox)
    with engine.connect() as conn:
        rows = [
            row_dict(r)
            for r in conn.execute(
                select(analyses).where(analyses.c.region_id.in_(regions)).order_by(analyses.c.created_at.asc())
            ).all()
        ]

    # Map (region_id, after_item) -> after_raster so b_date can fetch clean same-date NDVI if available
    after_lookup: dict[tuple[str, str], str] = {}
    for rec in rows:
        if rec.get("after_item") and rec.get("after_raster"):
            after_lookup[(rec["region_id"], rec["after_item"])] = str(rec["after_raster"])

    density: dict[str, float] = {}
    for rid in regions:
        bbox = region_bbox[rid]
        area_km2 = max(0.1, abs(bbox[2] - bbox[0]) * 102.0 * abs(bbox[3] - bbox[1]) * 110.6)
        try:
            density[rid] = min(2.0, (float(exposure.query_exposure_bbox(*bbox).get("buildings") or 0) / area_km2) / 1000.0)
        except Exception:
            density[rid] = 0.5

    all_names = cff.BASE_8_FEATURES + cff.MULTISCALE_11_FEATURES + cff.ITEM4_FEATURES + cff.ITEM4B_FEATURES
    corr_cache: dict[tuple[str, int, int], tuple[np.ndarray, np.ndarray]] = {}

    rng = np.random.default_rng(42)
    seen: set[tuple[str, str, str]] = set()
    X_chunks: list[np.ndarray] = []
    y_chunks: list[np.ndarray] = []
    ys_chunks: list[np.ndarray] = []
    reg_chunks: list[np.ndarray] = []
    yr_chunks: list[np.ndarray] = []
    used_sites: set[str] = set()
    n_rasters = 0

    for rec in rows:
        rid = rec["region_id"]
        key = (rid, rec.get("before_item") or "", rec.get("after_item") or "")
        if key in seen or not rec.get("after_raster"):
            continue
        b_date, a_date = _scene_date(key[1]), _scene_date(key[2])
        interval = (a_date - b_date).days if b_date and a_date else None
        if interval is not None and interval < 270:
            continue
        if a_date is None:
            continue

        path = settings.RESULTS_DIR / rec["after_raster"]
        if not path.is_file():
            continue

        with rasterio.open(path) as src:
            bidx = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
            need = (
                "before_mndwi", "after_mndwi", "after_ndbi", "after_bsi", "after_ndvi",
                "before_subpixel_water_fraction", "subpixel_ndbi_change",
                "before_subpixel_unmixing_residual_rmse", "valid_pair_mask", "water_loss",
                "after_subpixel_water_fraction",
            )
            if not all(k in bidx for k in need):
                continue
            rd = lambda n: _nodata_to_nan(src.read(bidx[n], masked=False).astype(np.float32))  # noqa: E731
            bm, am, andbi, absi, andvi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("after_bsi"), rd("after_ndvi")
            bsp, dndbi, brmse = rd("before_subpixel_water_fraction"), rd("subpixel_ndbi_change"), rd("before_subpixel_unmixing_residual_rmse")
            vmask, wloss = rd("valid_pair_mask") > 0.5, rd("water_loss") > 0.5
            afw = rd("after_subpixel_water_fraction")
            h, w = src.height, src.width
            jrc = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
            ckey = (rid, h, w)
            if ckey not in corr_cache:
                corr_cache[ckey] = _corridor_mask_for_raster(region_bbox[rid], (h, w), src.crs, src.transform)
            corr, core = corr_cache[ckey]

        bndbi = np.where(np.isfinite(andbi) & np.isfinite(dndbi), andbi - dndbi, np.nan)
        cand = core if CANDIDATES == "core" else corr
        valid = (
            vmask & cand & np.isfinite(bm) & np.isfinite(am) & np.isfinite(bndbi)
            & np.isfinite(bsp) & np.isfinite(brmse) & (bm >= WATER_THRESHOLD)
        )
        if int(valid.sum()) < 30:
            continue

        is_bare = wloss & ((andbi >= 0.0) | (absi >= 0.05))
        is_veg = wloss & ~is_bare & (andvi >= 0.25)
        label = np.full((h, w), -1, dtype=np.int64)
        label[valid & ~wloss & (am >= 0.02)] = 0
        label[valid & is_bare] = 1
        label[valid & is_veg] = 2

        conf = _confirm_mndwi(rows, rid, a_date, (h, w))
        if conf is None:
            continue
        known = np.isfinite(conf)
        still_dry = known & (conf < WATER_THRESHOLD)
        lab_p = np.full((h, w), -1, dtype=np.int64)
        lab_p[(label == 0) & known] = 0
        lab_p[(label == 1) & still_dry] = 1
        lab_p[(label == 2) & still_dry] = 2
        lab_p[(label > 0) & known & ~still_dry] = 0
        clearly_dry = (np.isfinite(am) & (am <= STRICT_DRY_MNDWI) & known & (conf <= STRICT_DRY_MNDWI)
                       & np.isfinite(afw) & (afw < STRICT_MAX_WATER_FRACTION))
        lab_s = lab_p.copy()
        lab_s[(lab_p > 0) & ~clearly_dry] = -1
        label = lab_p
        if int((label >= 0).sum()) < 30:
            continue

        rr, cc = np.where(label >= 0)
        if rr.size > MAX_PER_RASTER:
            pick = rng.choice(rr.size, size=MAX_PER_RASTER, replace=False)
            rr, cc = rr[pick], cc[pick]
        seen.add(key)
        used_sites.add(rid)
        n_rasters += 1

        # Clean same-date NDVI at before_item if an earlier analysis ended at key[1]
        cur_ndvi = None
        if key[1] and (rid, key[1]) in after_lookup:
            p_prev = settings.RESULTS_DIR / after_lookup[(rid, key[1])]
            if p_prev.is_file():
                try:
                    with rasterio.open(p_prev) as s_prev:
                        if (s_prev.height, s_prev.width) == (h, w):
                            pb = {n: i + 1 for i, n in enumerate(s_prev.descriptions or []) if n}
                            if "after_ndvi" in pb:
                                cur_ndvi = _nodata_to_nan(s_prev.read(pb["after_ndvi"], masked=False).astype(np.float32))
                except Exception:
                    cur_ndvi = None

        dry_flag = 1.0 if a_date.month in (11, 12, 1, 2, 3, 4) else 0.0
        ref_d = b_date or a_date
        trends = cff.historical_spectral_trends(rows, rid, ref_d, bm, bndbi, cur_ndvi, (h, w), include_ndbi_ndvi=True)
        ms = cff.compute_multiscale_grids(bm, bndbi, bsp, jrc, core, water_threshold=WATER_THRESHOLD)

        clean = lambda a: np.where(np.isfinite(a), a, 0.0).astype(np.float32)
        grid_map: dict[str, np.ndarray] = {
            "t_mndwi": clean(bm),
            "t_ndbi": clean(bndbi),
            "t_subpixel_water_fraction": clean(bsp),
            "t_unmixing_rmse": clean(brmse),
            "jrc_water_occurrence": clean(jrc),
            "in_core_channel": core.astype(np.float32),
            "osm_bldg_density_norm": np.full((h, w), density[rid], dtype=np.float32),
            "dry_season_flag": np.full((h, w), dry_flag, dtype=np.float32),
            **ms,
            **trends,
        }

        for fr, fc, pid in FORCE_PIXELS.get(str(rec["after_raster"]), []):
            if 0 <= fr < h and 0 <= fc < w:
                FORCED_OUT.append((pid, rid, np.array([grid_map[n][fr, fc] for n in all_names], dtype=np.float32)))
        X_r = np.stack([grid_map[name][rr, cc] for name in all_names], axis=1).astype(np.float32)
        y_r = label[rr, cc].astype(np.int64)
        X_chunks.append(X_r)
        y_chunks.append(y_r)
        ys_chunks.append(lab_s[rr, cc].astype(np.int64))
        reg_chunks.append(np.full(len(y_r), rid, dtype=object))
        yr_chunks.append(np.full(len(y_r), a_date.year, dtype=np.int64))

    out = (
        np.concatenate(X_chunks, axis=0),
        np.concatenate(y_chunks, axis=0),
        np.concatenate(reg_chunks, axis=0),
        np.concatenate(yr_chunks, axis=0),
        all_names,
        n_rasters,
        sorted(used_sites),
    )
    return out + (np.concatenate(ys_chunks, axis=0),) if return_strict else out


def _score_cv(X: np.ndarray, y: np.ndarray, groups: np.ndarray) -> tuple[dict[str, Any], np.ndarray]:
    oof = np.zeros((len(y), 3), dtype=np.float32)
    for g in np.unique(groups):
        tr = groups != g
        te = ~tr
        counts = np.maximum(np.bincount(y[tr], minlength=3).astype(np.float64), 1.0)
        cls_w = np.clip(counts.sum() / (3.0 * counts), 0.4, 6.0)
        clf = HistGradientBoostingClassifier(
            max_iter=200, max_depth=6, learning_rate=0.06, min_samples_leaf=50, l2_regularization=1.0, random_state=42
        )
        clf.fit(X[tr], y[tr], sample_weight=cls_w[y[tr]])
        oof[te] = clf.predict_proba(X[te]).astype(np.float32)
    yb = (y > 0).astype(np.int64)
    score = oof[:, 1] + oof[:, 2]
    cal = _platt_oof(score, yb, groups)
    brier = round(float(np.mean((cal[np.isfinite(cal)] - yb[np.isfinite(cal)]) ** 2)), 4)
    return {"auc": _auc(score, yb), "precision_at_top10_pct": _p_at_10(score, yb), "platt_brier": brier}, oof


def main() -> None:
    t0 = time.perf_counter()
    X_all, y_all, reg_all, yr_all, all_names, n_rasters, used_sites = _extract_persistent_all_sites()
    n_sites = len(used_sites)
    print(f"[canal_v3] Extracted {n_rasters} rasters across {n_sites} sites ({len(y_all):,} pixels, {100*np.mean(y_all>0):.2f}% loss)", flush=True)

    n_v2 = len(cff.BASE_8_FEATURES) + len(cff.MULTISCALE_11_FEATURES) + len(cff.ITEM4_FEATURES)
    names_22 = all_names[:n_v2]
    names_24 = all_names

    t_s = time.perf_counter()
    m22_lopo, oof22_lopo = _score_cv(X_all[:, :n_v2], y_all, reg_all)
    m22_loyo, _ = _score_cv(X_all[:, :n_v2], y_all, yr_all)
    mean_22 = round(0.5 * (m22_lopo["auc"] + m22_loyo["auc"]), 4)
    print(f"  v2_22f ({len(names_22)}f, {time.perf_counter()-t_s:.1f}s): LOPO={m22_lopo['auc']:.4f} (P@10={m22_lopo['precision_at_top10_pct']:.1f}%) | LOYO={m22_loyo['auc']:.4f} (P@10={m22_loyo['precision_at_top10_pct']:.1f}%) | mean={mean_22:.4f}", flush=True)

    t_s = time.perf_counter()
    m24_lopo, oof24_lopo = _score_cv(X_all, y_all, reg_all)
    m24_loyo, _ = _score_cv(X_all, y_all, yr_all)
    mean_24 = round(0.5 * (m24_lopo["auc"] + m24_loyo["auc"]), 4)
    print(f"  v3_24f ({len(names_24)}f, {time.perf_counter()-t_s:.1f}s): LOPO={m24_lopo['auc']:.4f} (P@10={m24_lopo['precision_at_top10_pct']:.1f}%) | LOYO={m24_loyo['auc']:.4f} (P@10={m24_loyo['precision_at_top10_pct']:.1f}%) | mean={mean_24:.4f}", flush=True)

    use_item4b = (
        mean_24 > mean_22
        and m24_lopo["precision_at_top10_pct"] >= m22_lopo["precision_at_top10_pct"] - 0.5
    )
    if use_item4b:
        win_X, win_names, win_lopo, win_loyo, win_oof, win_mean = X_all, names_24, m24_lopo, m24_loyo, oof24_lopo, mean_24
    else:
        win_X, win_names, win_lopo, win_loyo, win_oof, win_mean = X_all[:, :n_v2], names_22, m22_lopo, m22_loyo, oof22_lopo, mean_22

    print(f"[canal_v3] Winning config: use_item4b={use_item4b} ({len(win_names)} features, {n_sites} sites)", flush=True)

    counts_all = np.maximum(np.bincount(y_all, minlength=3).astype(np.float64), 1.0)
    cls_w_all = np.clip(counts_all.sum() / (3.0 * counts_all), 0.4, 6.0)
    clf_final = HistGradientBoostingClassifier(
        max_iter=200, max_depth=6, learning_rate=0.06, min_samples_leaf=50, l2_regularization=1.0, random_state=42
    )
    clf_final.fit(win_X, y_all, sample_weight=cls_w_all[y_all])
    platt = {
        "fill": _fit_platt_params(win_oof[:, 1], (y_all == 1).astype(np.int64)),
        "choke": _fit_platt_params(win_oof[:, 2], (y_all == 2).astype(np.int64)),
    }

    now_iso = datetime.now(timezone.utc).isoformat()
    base_fill = round(float(np.mean(y_all == 1)) * 100.0, 2)
    base_choke = round(float(np.mean(y_all == 2)) * 100.0, 2)

    prev_path = GBDT_PATH.with_name("canal_fill_gbdt_v2.metrics.json")
    prev_metrics = json.loads(prev_path.read_text(encoding="utf-8")) if prev_path.is_file() else {}
    ml_classifier.MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_g = GBDT_PATH.with_suffix(".joblib.tmp")
    joblib.dump({
        "arch": "canal_fill_gbdt_v3",
        "trained_at": now_iso,
        "feature_names": win_names,
        "use_item3": False,
        "use_item4": True,
        "use_item4b": use_item4b,
        "classes": CLASS_NAMES,
        "platt": platt,
        "model": clf_final,
    }, tmp_g, compress=3)
    os.replace(tmp_g, GBDT_PATH)

    GBDT_METRICS_PATH.write_text(json.dumps({
        "checkpoint": ".data\\models\\canal_fill_gbdt_v3.joblib",
        "arch": "canal_fill_gbdt_v3",
        "trained_at": now_iso,
        "sites_count": n_sites,
        "training_regions": used_sites,
        "rasters_used": n_rasters,
        "samples": int(len(y_all)),
        "feature_names": win_names,
        "use_item3": False,
        "use_item4": True,
        "use_item4b": use_item4b,
        "encroachment_roc_auc": win_lopo["auc"],
        "precision_at_top10_pct": win_lopo["precision_at_top10_pct"],
        "train_base_rate_fill_pct": base_fill,
        "train_base_rate_choke_pct": base_choke,
        "platt": platt,
        "winner_for_production": True,
        "honest_evaluation": {
            "leave_one_pilot_out": {"gbdt_v2": win_lopo, "sites": n_sites, "labels": "persistent"},
            "leave_one_year_out": {"gbdt_v2": win_loyo, "sites": n_sites, "labels": "persistent"},
        },
    }, indent=2), encoding="utf-8")

    prev_lopo = ((prev_metrics.get("honest_evaluation") or {}).get("leave_one_pilot_out") or {}).get("gbdt_v2") or {}
    prev_loyo = ((prev_metrics.get("honest_evaluation") or {}).get("leave_one_year_out") or {}).get("gbdt_v2") or {}
    prev_mean = round(0.5 * (float(prev_lopo.get("auc") or 0.0) + float(prev_loyo.get("auc") or 0.0)), 4)

    lines = [
        f"# Canal Filling v3 ({n_sites} Urban Canal Sites + Multi-Year NDBI/NDVI Trends)",
        "",
        f"Evaluated on **{n_rasters} confirmed persistent rasters** across **{n_sites} Bangladesh sites** (`{len(y_all):,}` sampled pixels, `{100*np.mean(y_all>0):.2f}%` persistent loss rate).",
        "",
        "| Run | Sites | Features | LOPO AUC | LOPO Prec@10% | LOPO Brier | LOYO AUC | LOYO Prec@10% | LOYO Brier | Mean AUC |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
        f"| Previous v2 GBDT | {prev_metrics.get('sites_count', 19)} | 22f | {prev_lopo.get('auc', 0):.4f} | {prev_lopo.get('precision_at_top10_pct', 0):.1f}% | {prev_lopo.get('platt_brier', 0):.4f} | {prev_loyo.get('auc', 0):.4f} | {prev_loyo.get('precision_at_top10_pct', 0):.1f}% | {prev_loyo.get('platt_brier', 0):.4f} | {prev_mean:.4f} |",
        f"| Expanded (`v2_22f`) | {n_sites} | 22f | {m22_lopo['auc']:.4f} | {m22_lopo['precision_at_top10_pct']:.1f}% | {m22_lopo['platt_brier']:.4f} | {m22_loyo['auc']:.4f} | {m22_loyo['precision_at_top10_pct']:.1f}% | {m22_loyo['platt_brier']:.4f} | **{mean_22:.4f}** |",
        f"| Expanded (`v3_24f`, +NDBI/NDVI slopes) | {n_sites} | 24f | {m24_lopo['auc']:.4f} | {m24_lopo['precision_at_top10_pct']:.1f}% | {m24_lopo['platt_brier']:.4f} | {m24_loyo['auc']:.4f} | {m24_loyo['precision_at_top10_pct']:.1f}% | {m24_loyo['platt_brier']:.4f} | **{mean_24:.4f}** |",
        "",
        f"**Decision:** `use_item4b={use_item4b}` (`{len(win_names)}` features, mean AUC **{win_mean:.4f}**). Saved into `canal_fill_gbdt_v3.joblib`.",
    ]
    REPORT_MD.parent.mkdir(parents=True, exist_ok=True)
    REPORT_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[canal_v3] DONE in {time.perf_counter()-t0:.1f}s -> sites={n_sites}, rasters={n_rasters}, use_item4b={use_item4b}", flush=True)


if __name__ == "__main__":
    main()

