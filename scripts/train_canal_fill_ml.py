"""Train a PyTorch Canal-Corridor Filling & Choking Predictor (CanalFillMLP v1).

Uses saved multi-date GeoTIFFs in .data/results/*.tif masked to mapped OSM
waterway corridors (80 m buffer from bangladesh_osm_waterways.sqlite), with a
leak-free spatial-block 75/25 train/test split and strictly pre-change features
predicting next-date water loss into bare/built fill vs. vegetation choking.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import Affine
from shapely.geometry import shape as shape_geometry
from shapely.ops import transform as transform_geometry
from sqlalchemy import select
import torch
import torch.nn as nn
import torch.nn.functional as F

ROOT = Path(__file__).resolve().parents[1]
for _p in (ROOT, ROOT / "scripts"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

from canalwatchai import exposure, ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402

WATERWAYS_DB = settings.DATA_DIR / "reference" / "bangladesh_osm_waterways.sqlite"
MODELS_DIR = ml_classifier.MODELS_DIR
CKPT_PATH = MODELS_DIR / "canal_fill_mlp_v1.pt"
METRICS_PATH = CKPT_PATH.with_suffix(".metrics.json")

FEATURE_NAMES = [
    "t_mndwi",
    "t_ndbi",
    "t_subpixel_water_fraction",
    "t_unmixing_rmse",
    "jrc_water_occurrence",
    "in_core_channel",
    "osm_bldg_density_norm",
    "dry_season_flag",
]
CLASS_NAMES = ["remained_water", "bare_fill_or_built", "vegetation_choking"]


class CanalFillMLP(nn.Module):
    def __init__(self, in_dim: int = 8, hidden: int = 48, num_classes: int = 3) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(in_dim, hidden),
            nn.BatchNorm1d(hidden),
            nn.ReLU(inplace=True),
            nn.Dropout(0.15),
            nn.Linear(hidden, hidden),
            nn.BatchNorm1d(hidden),
            nn.ReLU(inplace=True),
            nn.Dropout(0.10),
            nn.Linear(hidden, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


def _corridor_mask_for_raster(bbox: list[float], shape_hw: tuple[int, int], crs: Any, transform: Affine, buffer_m: float = 80.0) -> tuple[np.ndarray, np.ndarray]:
    """Return (corridor_mask_80m, core_channel_mask_20m) in raster pixel space."""
    h, w = shape_hw
    if not WATERWAYS_DB.is_file():
        return np.ones((h, w), dtype=bool), np.zeros((h, w), dtype=bool)

    west, south, east, north = [float(x) for x in bbox]
    pad = 0.004
    con = sqlite3.connect(WATERWAYS_DB)
    try:
        sql = (
            "SELECT w.geojson, w.geom_kind FROM waterways w "
            "JOIN waterways_rtree r ON w.id = r.id "
            "WHERE r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ?"
        )
        rows = con.execute(sql, (west - pad, east + pad, south - pad, north + pad)).fetchall()
    finally:
        con.close()

    if not rows:
        return np.ones((h, w), dtype=bool), np.zeros((h, w), dtype=bool)

    to_local = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    geoms_80 = []
    geoms_20 = []
    for gj_raw, _ in rows:
        try:
            g = transform_geometry(to_local, shape_geometry(json.loads(gj_raw)))
            if g.is_empty:
                continue
            geoms_80.append((g.buffer(buffer_m), 1))
            geoms_20.append((g.buffer(20.0), 1))
        except Exception:
            continue

    if not geoms_80:
        return np.ones((h, w), dtype=bool), np.zeros((h, w), dtype=bool)

    corr = rasterize(geoms_80, out_shape=(h, w), transform=transform, fill=0, dtype=np.uint8, all_touched=True) > 0
    core = rasterize(geoms_20, out_shape=(h, w), transform=transform, fill=0, dtype=np.uint8, all_touched=True) > 0
    return corr, core


def _binary_roc_auc(y_true: np.ndarray, y_score: np.ndarray) -> float | None:
    pos = y_true == 1
    neg = y_true == 0
    n_pos = int(np.count_nonzero(pos))
    n_neg = int(np.count_nonzero(neg))
    if n_pos == 0 or n_neg == 0:
        return None
    order = np.argsort(y_score)
    ranks = np.empty_like(order, dtype=np.float64)
    ranks[order] = np.arange(1, len(y_score) + 1, dtype=np.float64)
    auc = (float(np.sum(ranks[pos])) - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)
    return round(float(auc), 4)


MIN_INTERVAL_DAYS_DEFAULT = 270
MIN_RASTERS = 6


def _confirm_mndwi(rows: list[dict], region_id: str, after_day, shape) -> np.ndarray | None:
    """after_mndwi of a post-monsoon scene 270-500 days after `after_day` at the same site, on the same grid."""
    from datetime import timedelta
    for o in rows:
        if o["region_id"] != region_id or not o.get("after_raster"):
            continue
        d = _scene_day(o.get("after_item") or "")
        if not d or not (after_day + timedelta(days=270) <= d <= after_day + timedelta(days=500)) or d.month not in (10, 11, 12, 1, 2):
            continue
        path = settings.RESULTS_DIR / o["after_raster"]
        if not path.is_file():
            continue
        with rasterio.open(path) as src:
            names = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
            if "after_mndwi" not in names or (src.height, src.width) != tuple(shape):
                continue
            x = src.read(names["after_mndwi"]).astype(np.float32)
        return np.where(x <= -9000.0, np.nan, x)
    return None


def _scene_day(item_id: str):
    import re
    m = re.search(r"_(\d{8})T", item_id or "")
    return datetime.strptime(m.group(1), "%Y%m%d").date() if m else None


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--min-interval-days", type=int, default=MIN_INTERVAL_DAYS_DEFAULT,
                    help="Skip scene pairs closer than this; few-day pairs mostly capture water recession, not fill.")
    ap.add_argument("--labels", choices=("rule", "persistent"), default="persistent",
                    help="persistent (default): a loss counts only if a post-monsoon scene 9-16 months later still shows no "
                         "water; losses where water returned become 'remained' (seasonal drying). In the held-out-site test "
                         "43%% of rule losses were seasonal, and the model scored AUC 0.85 on persistent labels "
                         "(docs/guides/canal-feature-experiment.md). rule: the original threshold labels.")
    args = ap.parse_args()
    torch.set_num_threads(4)
    torch.manual_seed(42)
    np.random.seed(42)

    from evaluate_canal_fill import canal_regions  # pilots + extra canal training sites
    region_bbox = canal_regions()
    target_regions = list(region_bbox)
    with engine.connect() as conn:
        rows = [
            row_dict(r)
            for r in conn.execute(
                select(analyses)
                .where(analyses.c.region_id.in_(target_regions))
                .order_by(analyses.c.created_at.asc())
            ).all()
        ]

    # Precompute building density once per pilot
    bldg_density: dict[str, float] = {}
    for rid in target_regions:
        bbox = region_bbox[rid]
        area_km2 = max(0.1, abs(bbox[2] - bbox[0]) * 102.0 * abs(bbox[3] - bbox[1]) * 110.6)
        try:
            exp = exposure.query_exposure_bbox(*bbox)
            bldg_density[rid] = min(2.0, (float(exp.get("buildings") or 0) / area_km2) / 1000.0)
        except Exception:
            bldg_density[rid] = 0.5

    X_train, y_train, X_test, y_test = [], [], [], []
    used_rasters = 0
    used_pairs: set[tuple[str, str, str]] = set()
    skipped_short = skipped_dup = skipped_noconfirm = 0

    for rec in rows:
        rid = rec["region_id"]
        pair = (rid, rec.get("before_item") or "", rec.get("after_item") or "")
        b_day, a_day = _scene_day(pair[1]), _scene_day(pair[2])
        if not b_day or not a_day or (a_day - b_day).days < args.min_interval_days:
            skipped_short += 1
            continue
        if pair in used_pairs:
            skipped_dup += 1
            continue
        fname = rec.get("after_raster")
        if not fname:
            continue
        rpath = settings.RESULTS_DIR / fname
        if not rpath.is_file():
            continue
        res_json = rec.get("result_json") or {}
        after_dt_raw = (res_json.get("after") or {}).get("datetime") or rec.get("created_at")
        dry_flag = 1.0
        try:
            m = datetime.fromisoformat(str(after_dt_raw).replace("Z", "+00:00")).month
            dry_flag = 1.0 if m in (11, 12, 1, 2, 3, 4) else 0.0
        except Exception:
            pass

        with rasterio.open(rpath) as src:
            desc = list(src.descriptions or [])
            bidx = {name: i + 1 for i, name in enumerate(desc) if name}
            req = (
                "before_mndwi", "after_mndwi", "after_ndbi", "after_bsi", "after_ndvi",
                "before_subpixel_water_fraction", "subpixel_ndbi_change",
                "before_subpixel_unmixing_residual_rmse", "valid_pair_mask", "water_loss",
            )
            if not all(k in bidx for k in req):
                continue

            h, w = src.height, src.width
            # rasters store nodata as -9999: make it NaN so the finite checks below drop it
            rd = lambda name: (lambda x: np.where(x <= -9000.0, np.nan, x))(src.read(bidx[name], masked=False).astype(np.float32))
            bm = rd("before_mndwi")
            am = rd("after_mndwi")
            andbi = rd("after_ndbi")
            absi = rd("after_bsi")
            andvi = rd("after_ndvi")
            bsp = rd("before_subpixel_water_fraction")
            d_ndbi = rd("subpixel_ndbi_change")
            brmse = rd("before_subpixel_unmixing_residual_rmse")
            v_mask = rd("valid_pair_mask") > 0.5
            wloss = rd("water_loss") > 0.5

            bndbi = np.where(np.isfinite(andbi) & np.isfinite(d_ndbi), andbi - d_ndbi, np.nan)
            jrc = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
            corr, core = _corridor_mask_for_raster(region_bbox[rid], (h, w), src.crs, src.transform)

        valid = (
            v_mask
            & corr
            & np.isfinite(bm)
            & np.isfinite(am)
            & np.isfinite(bndbi)
            & np.isfinite(bsp)
            & np.isfinite(brmse)
            # only pixels that were water by the analysis rule can be labelled "lost"; marginal pixels below the
            # threshold were guaranteed "remained" labels and taught the model that marginal water is safe
            & (bm >= float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05)))
        )
        if int(np.count_nonzero(valid)) < 30:
            continue

        used_rasters += 1
        used_pairs.add(pair)
        label = np.full((h, w), -1, dtype=np.int64)
        is_bare = wloss & ((andbi >= 0.0) | (absi >= 0.05))
        is_veg = wloss & (~is_bare) & (andvi >= 0.25)
        is_remained = (~wloss) & (am >= 0.02)
        label[valid & is_remained] = 0
        label[valid & is_bare] = 1
        label[valid & is_veg] = 2
        if args.labels == "persistent":
            conf = _confirm_mndwi(rows, rid, a_day, (h, w))
            if conf is None:
                skipped_noconfirm += 1
                used_rasters -= 1
                used_pairs.discard(pair)
                continue
            known = np.isfinite(conf)
            still_dry = known & (conf < float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05)))
            relabel = label.copy()
            relabel[(label >= 0) & ~known] = -1
            relabel[(label > 0) & known & ~still_dry] = 0  # water came back: seasonal drying, not encroachment
            label = relabel

        rr, cc = np.where(label >= 0)
        if rr.size == 0:
            continue

        # Balanced cap per raster so no single scene dominates
        if rr.size > 4000:
            pick = np.random.choice(rr.size, size=4000, replace=False)
            rr, cc = rr[pick], cc[pick]

        feats = np.stack([
            bm[rr, cc],
            bndbi[rr, cc],
            bsp[rr, cc],
            brmse[rr, cc],
            jrc[rr, cc],
            core[rr, cc].astype(np.float32),
            np.full(rr.size, bldg_density.get(rid, 0.5), dtype=np.float32),
            np.full(rr.size, dry_flag, dtype=np.float32),
        ], axis=1)
        labs = label[rr, cc]

        # Spatial-block 75/25 split (16x16 blocks)
        for idx_i in range(rr.size):
            key = f"{rid}:{int(rr[idx_i]) // 16}:{int(cc[idx_i]) // 16}"
            bucket = int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16) % 100
            if bucket < 75:
                X_train.append(feats[idx_i])
                y_train.append(int(labs[idx_i]))
            else:
                X_test.append(feats[idx_i])
                y_test.append(int(labs[idx_i]))

    print(f"[canal_fill_ml] pairs used={used_rasters} | skipped short (<{args.min_interval_days} d)={skipped_short} | duplicates={skipped_dup} | no confirming scene={skipped_noconfirm} | labels={args.labels}", flush=True)
    if used_rasters < MIN_RASTERS:
        raise SystemExit(
            f"Only {used_rasters} distinct year-scale scene pairs; need >= {MIN_RASTERS}. Run same-season paired analyses "
            "a year or more apart for each canal pilot (or import field labels) before retraining. The existing "
            "checkpoint was left unchanged. Evaluate with scripts/evaluate_canal_fill.py."
        )
    Xtr = np.asarray(X_train, dtype=np.float32)
    ytr = np.asarray(y_train, dtype=np.int64)
    Xte = np.asarray(X_test, dtype=np.float32)
    yte = np.asarray(y_test, dtype=np.int64)
    print(f"[canal_fill_ml] rasters={used_rasters} | train={len(ytr):,} | test={len(yte):,} | dist_train={np.bincount(ytr, minlength=3).tolist()}", flush=True)

    mean = np.mean(Xtr, axis=0)
    std = np.maximum(np.std(Xtr, axis=0), 1e-4)
    Xtr_n = np.clip((Xtr - mean) / std, -6.0, 6.0)
    Xte_n = np.clip((Xte - mean) / std, -6.0, 6.0)

    counts = np.maximum(np.bincount(ytr, minlength=3).astype(np.float32), 1.0)
    inv_w = np.sum(counts) / (3.0 * counts)
    inv_w = np.clip(inv_w, 0.4, 6.0)
    cls_weights = torch.from_numpy(inv_w)

    model = CanalFillMLP(in_dim=8, hidden=48, num_classes=3)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    tx_tr = torch.from_numpy(Xtr_n)
    ty_tr = torch.from_numpy(ytr)

    batch_size = min(512, max(32, len(ytr) // 20))
    for epoch in range(1, 36):
        model.train()
        perm = torch.randperm(len(ytr))
        for start in range(0, len(ytr), batch_size):
            idx_b = perm[start : start + batch_size]
            if idx_b.numel() < 2:
                continue
            opt.zero_grad(set_to_none=True)
            loss = F.cross_entropy(model(tx_tr[idx_b]), ty_tr[idx_b], weight=cls_weights)
            loss.backward()
            opt.step()

    model.eval()
    with torch.no_grad():
        probs = torch.softmax(model(torch.from_numpy(Xte_n)), dim=1).numpy()
    preds = np.argmax(probs, axis=1)

    def _platt(prob: np.ndarray, target: np.ndarray) -> dict:
        """Fit p_cal = sigmoid(a*logit(p) + b) on held-out pixels (class weighting inflates raw probabilities)."""
        z = np.log(np.clip(prob, 1e-6, 1 - 1e-6) / np.clip(1 - prob, 1e-6, 1))
        a, b = 1.0, 0.0
        for _ in range(800):
            pc = 1 / (1 + np.exp(-np.clip(a * z + b, -30, 30)))
            a -= 0.5 * float(np.mean((pc - target) * z))
            b -= 0.5 * float(np.mean(pc - target))
        return {"a": round(a, 5), "b": round(b, 5)}

    platt = {"fill": _platt(probs[:, 1], (yte == 1).astype(float)),
             "choke": _platt(probs[:, 2], (yte == 2).astype(float))}

    # Metrics
    f1s = []
    for c in range(3):
        tp = float(np.count_nonzero((preds == c) & (yte == c)))
        fp = float(np.count_nonzero((preds == c) & (yte != c)))
        fn = float(np.count_nonzero((preds != c) & (yte == c)))
        f1s.append((2 * tp / max(2 * tp + fp + fn, 1e-6)))

    y_bin = (yte > 0).astype(np.int64)
    enc_score = probs[:, 1] + probs[:, 2]
    roc_auc = _binary_roc_auc(y_bin, enc_score)
    top_k = max(1, int(0.10 * len(y_bin)))
    top_idx = np.argsort(enc_score)[::-1][:top_k]
    prec_at_10 = round(float(np.mean(y_bin[top_idx])) * 100.0, 1)
    acc = round(float(np.mean(preds == yte)) * 100.0, 1)

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_ckpt = CKPT_PATH.with_suffix(".pt.tmp")
    torch.save({
        "arch": "canal_fill_mlp_v1",
        "feature_names": FEATURE_NAMES,
        "classes": CLASS_NAMES,
        "mean": mean.tolist(),
        "std": std.tolist(),
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "model_state_dict": model.state_dict(),
    }, tmp_ckpt)
    os.replace(tmp_ckpt, CKPT_PATH)

    metrics = {
        "checkpoint": str(CKPT_PATH.relative_to(ROOT)),
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "rasters_used": used_rasters,
        "train_samples": int(len(ytr)),
        "test_samples": int(len(yte)),
        "test_accuracy_pct": acc,
        "macro_f1": round(float(np.mean(f1s)), 4),
        "encroachment_roc_auc": roc_auc,
        "precision_at_top10_pct": prec_at_10,
        "baseline_encroachment_rate_pct": round(float(np.mean(y_bin)) * 100.0, 1),
        "train_base_rate_fill_pct": round(float(np.mean(ytr == 1)) * 100.0, 2),
        "train_base_rate_choke_pct": round(float(np.mean(ytr == 2)) * 100.0, 2),
        "platt": platt,
        "training_regions": target_regions,
        "labels": args.labels,
        "random_block_split_note": "accuracy/AUC above use a random 16-px block split and are optimistic; "
                                   "see honest_evaluation once added from scripts/evaluate_canal_fill.py",
    }
    tmp_m = METRICS_PATH.with_suffix(".json.tmp")
    tmp_m.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    os.replace(tmp_m, METRICS_PATH)
    print(f"[canal_fill_ml] DONE: acc={acc}% | macro_f1={metrics['macro_f1']} | ROC-AUC={roc_auc} | P@10%={prec_at_10}% (base={metrics['baseline_encroachment_rate_pct']}%)", flush=True)


if __name__ == "__main__":
    main()
