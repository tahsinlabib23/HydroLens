"""Evaluate Optical U-Net v4 and SAR U-Nets (v3 + pure_v2) on real human-checked canal labels.

Uses the canonical human-checked points from:
  - .data/research/canal_labels/claude_labels.txt
  - .data/research/canal_strict/{visual_sheet_labelled, visual_sheet_r2_labelled, detect_sheet_labelled}.csv
  - .data/research/canal_labels/user_checks.csv (overrides Claude verdict)

Maps: water -> 0 (open_water), filled -> 1 (bare_fill_or_built),
      choked -> 2 (vegetation_blockage), field -> 3 (unchanged_land).
Drops 'unclear' and 'notwater'.

For SAR evaluation, fetches & caches matching Sentinel-1 RTC (VV/VH dB) around each
analysis raster's before_item (dry) and after_item (target) dates onto the exact raster grid.

Outputs:
  .data/research/canal_labels/unet_hand_eval.json
"""
from __future__ import annotations

import csv
import json
import os
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import pystac_client
import rasterio
import torch
from pyproj import Transformer
from rasterio.transform import rowcol
from rasterio.warp import Resampling, reproject
from sklearn.metrics import roc_auc_score
from sqlalchemy import select

os.environ.update({
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GDAL_HTTP_MULTIPLEX": "YES",
    "GDAL_HTTP_VERSION": "2",
    "GDAL_HTTP_MERGE_CONSECUTIVE_RANGES": "YES",
    "GDAL_HTTP_TIMEOUT": "15",
    "GDAL_HTTP_CONNECTTIMEOUT": "10",
    "GDAL_HTTP_MAX_RETRY": "2",
    "GDAL_HTTP_RETRY_DELAY": "1",
    "VSI_CACHE": "TRUE",
})

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
import canal_timeseries_test as ctt  # noqa: E402
import canal_visual_point_test as vpt  # noqa: E402
from evaluate_canal_fill import _scene_date  # noqa: E402

LABEL_MAP = {
    "water": 0,   # open_water
    "filled": 1,  # bare_fill_or_built
    "choked": 2,  # vegetation_blockage
    "field": 3,   # unchanged_land
}
CLASSES = ml_classifier.CLASSES
SAR_CACHE_DIR = settings.DATA_DIR / "research" / "canal_labels" / "sar_eval_cache"
OUT_JSON = settings.DATA_DIR / "research" / "canal_labels" / "unet_hand_eval.json"


def load_matched_points() -> list[dict[str, Any]]:
    """Load all usable human-checked points and resolve their exact analysis raster and pixel (row, col)."""
    labs = ctt.labels()
    uc_vids = set()
    uc_path = ctt.LAB / "user_checks.csv"
    if uc_path.exists():
        for r in csv.DictReader(open(uc_path, encoding="utf-8")):
            if r.get("verdict") not in ("", "unclear", None):
                uc_vids.add(r["vid"])

    with engine.connect() as conn:
        db_rows = [row_dict(r) for r in conn.execute(select(analyses)).all()]
    by_id = {r["id"]: r for r in db_rows}

    sp_rows = {r["vid"]: r for r in csv.DictReader(open(ctt.LAB / "sample_points.csv", encoding="utf-8"))}
    extra_rows: dict[str, dict[str, str]] = {}
    for fn in ("visual_sheet_labelled.csv", "visual_sheet_r2_labelled.csv", "detect_sheet_labelled.csv"):
        for r in csv.DictReader(open(ctt.OLD / fn, encoding="utf-8")):
            extra_rows[r["vid"]] = r

    pts: list[dict[str, Any]] = []
    for vid, lab_str in sorted(labs.items()):
        if lab_str not in LABEL_MAP:
            continue
        cls_idx = LABEL_MAP[lab_str]
        is_user = vid in uc_vids
        if vid in sp_rows:
            r = sp_rows[vid]
            aid = r["analysis_id"]
            arow = by_id.get(aid) or {}
            tif_name = arow.get("after_raster") or f"{aid}.tif"
            tif_path = settings.RESULTS_DIR / tif_name
            if not tif_path.is_file():
                continue
            pts.append({
                "vid": vid,
                "site": r["site"],
                "region_id": arow.get("region_id") or r["site"],
                "analysis_id": aid,
                "tif_path": str(tif_path),
                "lon": float(r["lon"]),
                "lat": float(r["lat"]),
                "row": int(r["row"]),
                "col": int(r["col"]),
                "before_item": arow.get("before_item") or "",
                "after_item": arow.get("after_item") or "",
                "label": lab_str,
                "cls_idx": cls_idx,
                "is_user_checked": is_user,
                "source": "sample_points",
            })
        elif vid in extra_rows:
            r = extra_rows[vid]
            arow = vpt.pair_raster(db_rows, r["site"])
            if not arow:
                continue
            tif_path = settings.RESULTS_DIR / str(arow["after_raster"])
            if not tif_path.is_file():
                continue
            with rasterio.open(tif_path) as src:
                tr = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
                x, y = tr.transform(float(r["lon"]), float(r["lat"]))
                pr, pc = rowcol(src.transform, x, y)
                if not (0 <= pr < src.height and 0 <= pc < src.width):
                    continue
            pts.append({
                "vid": vid,
                "site": r["site"],
                "region_id": arow["region_id"],
                "analysis_id": arow["id"],
                "tif_path": str(tif_path),
                "lon": float(r["lon"]),
                "lat": float(r["lat"]),
                "row": int(pr),
                "col": int(pc),
                "before_item": arow.get("before_item") or "",
                "after_item": arow.get("after_item") or "",
                "label": lab_str,
                "cls_idx": cls_idx,
                "is_user_checked": is_user,
                "source": "canal_strict",
            })
    return pts


def _predict_net_4x_tta(
    stack: np.ndarray,
    ckpt_path: Path,
    device: torch.device,
) -> np.ndarray:
    """Run U-Net forward pass with exact normalization and 4x flip TTA on GPU/CPU."""
    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
    arch = str(ckpt.get("arch", "canalwatch_unet"))
    pad_div = int(ckpt.get("pad_divisor", 16 if arch == "resse_aspp_unet" else 8))
    net = ml_classifier._build_unet_model(
        arch,
        int(ckpt["in_channels"]),
        int(ckpt["num_classes"]),
        int(ckpt.get("base_channels", 48 if arch == "resse_aspp_unet" else 32)),
    ).to(device)
    state_dict = {
        (k[7:] if k.startswith("module.") else k): v
        for k, v in ckpt["model_state_dict"].items()
    }
    net.load_state_dict(state_dict)
    net.eval()

    _, h, w = stack.shape
    pad_h = (pad_div - h % pad_div) % pad_div
    pad_w = (pad_div - w % pad_div) % pad_div
    m_mean = np.asarray(ckpt["channel_mean"], dtype=np.float32)[:, None, None]
    m_std = np.maximum(np.asarray(ckpt["channel_std"], dtype=np.float32)[:, None, None], 1e-4)
    m_norm = np.clip((stack - m_mean) / m_std, -6.0, 6.0)
    if pad_h or pad_w:
        m_norm = np.pad(m_norm, ((0, 0), (0, pad_h), (0, pad_w)), mode="reflect")
    with torch.no_grad():
        x = torch.from_numpy(m_norm[None, ...]).to(device)
        p0 = torch.softmax(net(x), dim=1)
        p1 = torch.flip(torch.softmax(net(torch.flip(x, dims=[3])), dim=1), dims=[3])
        p2 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2])), dim=1), dims=[2])
        p3 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2, 3])), dim=1), dims=[2, 3])
        probs = (0.25 * (p0 + p1 + p2 + p3))[0, :, :h, :w].cpu().numpy()
    return np.transpose(probs, (1, 2, 0)).astype(np.float32)  # (H, W, 4)


def _fetch_s1_pair_for_raster(
    catalog: pystac_client.Client,
    tif_path: Path,
    before_item: str,
    after_item: str,
) -> dict[str, np.ndarray] | None:
    """Fetch & cache Sentinel-1 RTC before/after VV/VH dB onto tif_path's exact grid."""
    SAR_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    aid = tif_path.stem
    cache_path = SAR_CACHE_DIR / f"{aid}.npz"
    if cache_path.is_file():
        with np.load(cache_path) as d:
            return {k: d[k].astype(np.float32) for k in d.keys()}

    b_dt = _scene_date(before_item)
    a_dt = _scene_date(after_item)
    if not b_dt or not a_dt:
        return None

    with rasterio.open(tif_path) as src:
        dst_h, dst_w = src.height, src.width
        dst_tf, dst_crs = src.transform, src.crs
        wgs84 = Transformer.from_crs(dst_crs, "EPSG:4326", always_xy=True)
        xs = [src.bounds.left, src.bounds.right]
        ys = [src.bounds.bottom, src.bounds.top]
        lons, lats = wgs84.transform(xs, ys)
        bbox = [min(lons), min(lats), max(lons), max(lats)]

    def _pull_window(center_dt) -> tuple[np.ndarray, np.ndarray] | None:
        for half_days in (20, 45):
            s_d = (center_dt - timedelta(days=half_days)).isoformat()
            e_d = (center_dt + timedelta(days=half_days)).isoformat()
            try:
                items = list(
                    catalog.search(
                        collections=["sentinel-1-rtc"],
                        bbox=bbox,
                        datetime=f"{s_d}/{e_d}",
                        max_items=6,
                    ).items()
                )
            except Exception:
                continue
            items.sort(key=lambda it: abs((it.datetime.date() - center_dt).days) if it.datetime else 999)
            for item in items[:4]:
                if "vv" not in item.assets or "vh" not in item.assets:
                    continue
                signed = planetary_computer.sign(item)
                vv_dst = np.full((dst_h, dst_w), np.nan, dtype=np.float32)
                vh_dst = np.full((dst_h, dst_w), np.nan, dtype=np.float32)
                try:
                    with rasterio.open(signed.assets["vv"].href) as s_vv:
                        reproject(
                            source=rasterio.band(s_vv, 1), destination=vv_dst,
                            src_transform=s_vv.transform, src_crs=s_vv.crs,
                            dst_transform=dst_tf, dst_crs=dst_crs,
                            src_nodata=s_vv.nodata, dst_nodata=np.nan, resampling=Resampling.bilinear,
                        )
                    ok_vv = np.isfinite(vv_dst) & (vv_dst > 0)
                    if float(np.mean(ok_vv)) < 0.65:
                        continue
                    with rasterio.open(signed.assets["vh"].href) as s_vh:
                        reproject(
                            source=rasterio.band(s_vh, 1), destination=vh_dst,
                            src_transform=s_vh.transform, src_crs=s_vh.crs,
                            dst_transform=dst_tf, dst_crs=dst_crs,
                            src_nodata=s_vh.nodata, dst_nodata=np.nan, resampling=Resampling.bilinear,
                        )
                except Exception:
                    continue
                ok = ok_vv & np.isfinite(vh_dst) & (vh_dst > 0)
                if float(np.mean(ok)) >= 0.65:
                    vv_db = np.where(ok, 10.0 * np.log10(np.maximum(vv_dst, 1e-6)), np.nan).astype(np.float32)
                    vh_db = np.where(ok, 10.0 * np.log10(np.maximum(vh_dst, 1e-6)), np.nan).astype(np.float32)
                    return vv_db, vh_db
        return None

    b_sar = _pull_window(b_dt)
    a_sar = _pull_window(a_dt)
    if b_sar is None or a_sar is None:
        return None
    payload = {
        "before_vv_db": b_sar[0],
        "before_vh_db": b_sar[1],
        "after_vv_db": a_sar[0],
        "after_vh_db": a_sar[1],
    }
    np.savez_compressed(cache_path, **payload)
    return payload


def _extract_optical_and_sar_stacks(
    tif_path: Path,
    region_id: str,
    sar_data: dict[str, np.ndarray] | None,
) -> dict[str, np.ndarray]:
    """Build exact 12ch optical v4, 12ch SAR v3, and 7ch SAR pure_v2 feature stacks for a raster."""
    with rasterio.open(tif_path) as src:
        desc = list(src.descriptions or [])
        bidx = {n: i + 1 for i, n in enumerate(desc) if n}
        h, w = src.height, src.width

        def rd(name: str, default: float = 0.0) -> np.ndarray:
            return src.read(bidx[name]).astype(np.float32) if name in bidx else np.full((h, w), default, dtype=np.float32)

        bm = rd("before_mndwi", np.nan)
        am = rd("after_mndwi", np.nan)
        ndvi = rd("after_ndvi", np.nan)
        ndbi = rd("after_ndbi", np.nan)
        bsi = rd("after_bsi", np.nan)
        sp_loss = rd("subpixel_water_fraction_loss", 0.0)
        sp_ndbi = rd("subpixel_ndbi_change", 0.0)
        jrc_occ = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
        dem_norm = ml_classifier._reproject_dem_norm(region_id, (h, w), src.transform, src.crs)

    clean = lambda a: np.where(np.isfinite(a), a, 0.0).astype(np.float32)
    if sar_data is not None:
        avv = sar_data["after_vv_db"]
        avh = sar_data["after_vh_db"]
        bvv = sar_data["before_vv_db"]
        bvh = sar_data["before_vh_db"]
        vv_norm = np.where(np.isfinite(avv), np.clip((avv + 12.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
        vh_norm = np.where(np.isfinite(avh), np.clip((avh + 18.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
        bvv_norm = np.where(np.isfinite(bvv), np.clip((bvv + 12.0) / 8.0, -3.0, 3.0), vv_norm).astype(np.float32)
        bvh_norm = np.where(np.isfinite(bvh), np.clip((bvh + 18.0) / 8.0, -3.0, 3.0), vh_norm).astype(np.float32)
    else:
        vv_norm = np.zeros((h, w), dtype=np.float32)
        vh_norm = np.zeros((h, w), dtype=np.float32)
        bvv_norm = np.zeros((h, w), dtype=np.float32)
        bvh_norm = np.zeros((h, w), dtype=np.float32)

    opt_stack = np.stack([
        clean(bm), clean(am), clean(am - bm),
        clean(ndvi), clean(ndbi), clean(bsi),
        clean(sp_loss), clean(sp_ndbi),
        vv_norm, vh_norm, jrc_occ, dem_norm,
    ], axis=0)

    out: dict[str, np.ndarray] = {"opt_v4": opt_stack}
    if sar_data is not None:
        vh_vv_ratio, dprvi = ml_classifier._compute_sar_pol_features(vv_norm, vh_norm)
        vh_std_5x5 = ml_classifier._local_std_5x5(vh_norm)
        delta_vv = np.clip(vv_norm - bvv_norm, -3.0, 3.0).astype(np.float32)
        delta_vh = np.clip(vh_norm - bvh_norm, -3.0, 3.0).astype(np.float32)
        # Note: use the dry-season ("before") optical prior if available? Live analysis stores after_ndvi/mndwi
        # so match ml_classifier._reproject_dry_optical_priors (after_ndvi, after_mndwi, avail=1) AND also
        # test avail=0 (no optical prior) for SAR v3!
        dry_ndvi = clean(ndvi)
        dry_mndwi = clean(am)
        avail_on = np.isfinite(ndvi).astype(np.float32)
        out["sar_v3_with_prior"] = np.stack([
            vv_norm, vh_norm, vh_vv_ratio, dprvi,
            delta_vv, delta_vh, vh_std_5x5,
            dry_ndvi, dry_mndwi, avail_on,
            jrc_occ, dem_norm,
        ], axis=0)
        zeros = np.zeros((h, w), dtype=np.float32)
        out["sar_v3_no_prior"] = np.stack([
            vv_norm, vh_norm, vh_vv_ratio, dprvi,
            delta_vv, delta_vh, vh_std_5x5,
            zeros, zeros, zeros,
            jrc_occ, dem_norm,
        ], axis=0)
        out["sar_pure_v2"] = np.stack([
            vv_norm, vh_norm, vh_vv_ratio, dprvi,
            vh_std_5x5, jrc_occ, dem_norm,
        ], axis=0)
    return out


def compute_metrics(y_true: np.ndarray, probs: np.ndarray) -> dict[str, Any]:
    pred = np.argmax(probs, axis=1)
    acc = float(np.mean(pred == y_true))
    cm = np.zeros((4, 4), dtype=int)
    for t, p in zip(y_true, pred):
        cm[int(t), int(p)] += 1

    per_class: dict[str, Any] = {}
    f1s = []
    for c_idx, cname in enumerate(CLASSES):
        tp = int(cm[c_idx, c_idx])
        fp = int(cm[:, c_idx].sum() - tp)
        fn = int(cm[c_idx, :].sum() - tp)
        prec = tp / max(tp + fp, 1)
        rec = tp / max(tp + fn, 1)
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        f1s.append(f1)
        per_class[cname] = {
            "support": int(cm[c_idx, :].sum()),
            "predicted": int(cm[:, c_idx].sum()),
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1": round(f1, 4),
        }

    # Binary AUCs of operational interest
    aucs: dict[str, float | None] = {}
    for name, pos_mask, score_arr in (
        ("filled_vs_rest", y_true == 1, probs[:, 1]),
        ("choked_vs_rest", y_true == 2, probs[:, 2]),
        ("any_loss_vs_water_field", (y_true == 1) | (y_true == 2), probs[:, 1] + probs[:, 2]),
        ("water_vs_nonwater", y_true == 0, probs[:, 0]),
    ):
        if pos_mask.sum() > 0 and (~pos_mask).sum() > 0:
            aucs[name] = round(float(roc_auc_score(pos_mask.astype(int), score_arr)), 4)
        else:
            aucs[name] = None

    return {
        "n": int(len(y_true)),
        "accuracy": round(acc, 4),
        "macro_f1": round(float(np.mean(f1s)), 4),
        "per_class": per_class,
        "aucs": aucs,
        "confusion_matrix_rows_true_cols_pred": cm.tolist(),
    }


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-sar-fetch", action="store_true", help="Only evaluate optical + already cached SAR.")
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    pts = load_matched_points()
    print(f"Matched {len(pts)} usable human-checked points ({sum(p['is_user_checked'] for p in pts)} user-checked)", flush=True)
    print("Class distribution:", Counter(p["label"] for p in pts), flush=True)

    by_tif: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for p in pts:
        by_tif[p["tif_path"]].append(p)
    print(f"Unique analysis rasters: {len(by_tif)}", flush=True)

    catalog = None
    if not args.skip_sar_fetch:
        catalog = pystac_client.Client.open(settings.STAC_URL, modifier=planetary_computer.sign_inplace)

    model_preds: dict[str, list[np.ndarray]] = defaultdict(list)
    model_preds_3x3: dict[str, list[np.ndarray]] = defaultdict(list)
    model_targets: dict[str, list[int]] = defaultdict(list)
    model_user_flags: dict[str, list[bool]] = defaultdict(list)

    per_point_records: dict[str, dict[str, Any]] = {}

    for idx_t, (tif_str, plist) in enumerate(sorted(by_tif.items()), 1):
        tif_path = Path(tif_str)
        reg_id = plist[0]["region_id"]
        b_item = plist[0]["before_item"]
        a_item = plist[0]["after_item"]

        sar_data = None
        cache_npz = SAR_CACHE_DIR / f"{tif_path.stem}.npz"
        if cache_npz.is_file():
            with np.load(cache_npz) as d:
                sar_data = {k: d[k].astype(np.float32) for k in d.keys()}
        elif catalog is not None:
            sar_data = _fetch_s1_pair_for_raster(catalog, tif_path, b_item, a_item)

        stacks = _extract_optical_and_sar_stacks(tif_path, reg_id, sar_data)

        # Evaluate optical v4 (and optical v4 with zeroed SAR as baseline ablation if SAR present)
        ckpt_map = {
            "opt_v4": (ml_classifier.UNET_ESA_V4_CKPT, stacks["opt_v4"]),
        }
        if "sar_v3_with_prior" in stacks and ml_classifier.UNET_SAR_V3_CKPT.is_file():
            ckpt_map["sar_v3_with_prior"] = (ml_classifier.UNET_SAR_V3_CKPT, stacks["sar_v3_with_prior"])
            ckpt_map["sar_v3_no_prior"] = (ml_classifier.UNET_SAR_V3_CKPT, stacks["sar_v3_no_prior"])
        if "sar_pure_v2" in stacks and ml_classifier.UNET_SAR_PURE_V2_CKPT.is_file():
            ckpt_map["sar_pure_v2"] = (ml_classifier.UNET_SAR_PURE_V2_CKPT, stacks["sar_pure_v2"])

        probs_by_model = {
            mname: _predict_net_4x_tta(st, ckpt_p, device)
            for mname, (ckpt_p, st) in ckpt_map.items()
        }

        h, w = stacks["opt_v4"].shape[1:]
        for p in plist:
            r0, c0 = p["row"], p["col"]
            rec = per_point_records.setdefault(p["vid"], {
                "vid": p["vid"], "site": p["site"], "label": p["label"], "cls_idx": p["cls_idx"],
                "is_user_checked": p["is_user_checked"], "tif_path": tif_str, "row": r0, "col": c0,
            })
            for mname, pmap in probs_by_model.items():
                pr_1x1 = pmap[r0, c0]
                r_lo, r_hi = max(0, r0 - 1), min(h, r0 + 2)
                c_lo, c_hi = max(0, c0 - 1), min(w, c0 + 2)
                pr_3x3 = pmap[r_lo:r_hi, c_lo:c_hi].mean(axis=(0, 1))
                model_preds[mname].append(pr_1x1)
                model_preds_3x3[mname].append(pr_3x3)
                model_targets[mname].append(p["cls_idx"])
                model_user_flags[mname].append(p["is_user_checked"])
                rec[f"probs_{mname}"] = [round(float(v), 4) for v in pr_1x1]
                rec[f"pred_{mname}"] = int(np.argmax(pr_1x1))

        if idx_t % 5 == 0 or idx_t == len(by_tif):
            print(f"  Processed {idx_t}/{len(by_tif)} rasters ({tif_path.stem[:12]} SAR={sar_data is not None})", flush=True)

    summary: dict[str, Any] = {
        "device": str(device),
        "total_matched_points": len(pts),
        "user_checked_points": sum(p["is_user_checked"] for p in pts),
        "class_names": CLASSES,
        "models": {},
    }
    for mname in ("opt_v4", "sar_v3_with_prior", "sar_v3_no_prior", "sar_pure_v2"):
        if mname not in model_preds:
            continue
        y_arr = np.asarray(model_targets[mname], dtype=np.int64)
        p_arr = np.asarray(model_preds[mname], dtype=np.float32)
        p3_arr = np.asarray(model_preds_3x3[mname], dtype=np.float32)
        u_arr = np.asarray(model_user_flags[mname], dtype=bool)
        summary["models"][mname] = {
            "all_1x1": compute_metrics(y_arr, p_arr),
            "all_3x3_mean": compute_metrics(y_arr, p3_arr),
            "user_checked_1x1": compute_metrics(y_arr[u_arr], p_arr[u_arr]) if u_arr.any() else None,
        }
        m = summary["models"][mname]["all_1x1"]
        print(f"\n=== {mname} (n={m['n']}) ===")
        print(f"  Accuracy={m['accuracy']}  Macro-F1={m['macro_f1']}  AUCs={m['aucs']}")
        for cname, cstat in m["per_class"].items():
            print(f"    {cname:22s}: sup={cstat['support']:3d} pred={cstat['predicted']:3d} P={cstat['precision']:.3f} R={cstat['recall']:.3f} F1={cstat['f1']:.3f}")

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps({"summary": summary, "points": list(per_point_records.values())}, indent=2), encoding="utf-8")
    print(f"\nSaved -> {OUT_JSON}")


if __name__ == "__main__":
    main()
