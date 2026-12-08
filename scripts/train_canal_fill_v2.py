"""Canal Filling v2: Item 2 (Spatial GBDT vs 2D U-Net) + Item 3 (OSM proximity + SAR) + Item 4 (Historical MNDWI).

Evaluates on the exact same 19-site 2-season persistent dataset (>=270d, 181 confirmed rasters) across:
  - 19-fold Leave-One-Pilot-Out (LOPO)
  - Leave-One-Year-Out (LOYO)
Compares feature sets (Items 3 & 4 kept strictly if they improve honest held-out metrics),
trains and saves BOTH:
  - .data/models/canal_fill_gbdt_v2.joblib
  - .data/models/canal_fill_unet_v2.pt (trained on RTX 4050 GPU with AMP)
on the winning feature set, and writes docs/guides/canal-fill-v2-ablation.md.
"""
from __future__ import annotations

import json
import os
import random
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
import torch  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from sklearn.ensemble import HistGradientBoostingClassifier  # noqa: E402
from sqlalchemy import select  # noqa: E402

from canalwatchai import canal_fill_features as cff  # noqa: E402
from canalwatchai import exposure, ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import (  # noqa: E402
    MAX_PER_RASTER,
    SAR_CACHE,
    WATER_THRESHOLD,
    _auc,
    _nodata_to_nan,
    _p_at_10,
    _platt_oof,
    _scene_date,
    canal_regions,
)
from train_canal_fill_ml import CLASS_NAMES, _confirm_mndwi, _corridor_mask_for_raster  # noqa: E402

GBDT_PATH = ml_classifier.MODELS_DIR / "canal_fill_gbdt_v2.joblib"
GBDT_METRICS_PATH = GBDT_PATH.with_suffix(".metrics.json")
UNET_PATH = ml_classifier.MODELS_DIR / "canal_fill_unet_v2.pt"
UNET_METRICS_PATH = UNET_PATH.with_suffix(".metrics.json")
COMPARISON_PATH = ml_classifier.MODELS_DIR / "canal_fill_v2_comparison.json"
V1_METRICS_PATH = ml_classifier.MODELS_DIR / "canal_fill_mlp_v1.metrics.json"
REPORT_MD = ROOT / "docs" / "guides" / "canal-fill-v2-ablation.md"


def _fit_platt_params(prob: np.ndarray, yb: np.ndarray) -> dict[str, float]:
    z = np.log(np.clip(prob, 1e-6, 1 - 1e-6) / np.clip(1 - prob, 1e-6, 1))
    valid = np.isfinite(z)
    z, yb = z[valid], yb[valid]
    a, b = 1.0, 0.0
    for _ in range(500):
        p = 1.0 / (1.0 + np.exp(-np.clip(a * z + b, -30.0, 30.0)))
        a -= 0.5 * float(np.mean((p - yb) * z))
        b -= 0.5 * float(np.mean(p - yb))
    return {"a": round(float(a), 5), "b": round(float(b), 5)}


def _extract_persistent_dataset() -> tuple[list[dict[str, Any]], np.ndarray, np.ndarray, np.ndarray, np.ndarray, list[str]]:
    region_bbox = canal_regions()
    regions = list(region_bbox)
    with engine.connect() as conn:
        rows = [
            row_dict(r)
            for r in conn.execute(
                select(analyses).where(analyses.c.region_id.in_(regions)).order_by(analyses.c.created_at.asc())
            ).all()
        ]

    density: dict[str, float] = {}
    for rid in regions:
        bbox = region_bbox[rid]
        area_km2 = max(0.1, abs(bbox[2] - bbox[0]) * 102.0 * abs(bbox[3] - bbox[1]) * 110.6)
        try:
            density[rid] = min(2.0, (float(exposure.query_exposure_bbox(*bbox).get("buildings") or 0) / area_km2) / 1000.0)
        except Exception:
            density[rid] = 0.5

    all_tab_names = cff.BASE_8_FEATURES + cff.MULTISCALE_11_FEATURES + cff.ITEM3_FEATURES + cff.ITEM4_FEATURES
    osm_cache: dict[tuple[str, int, int], tuple[np.ndarray, np.ndarray]] = {}
    corr_cache: dict[tuple[str, int, int], tuple[np.ndarray, np.ndarray]] = {}

    rng = np.random.default_rng(42)
    seen: set[tuple[str, str, str]] = set()
    rasters_data: list[dict[str, Any]] = []
    X_chunks: list[np.ndarray] = []
    y_chunks: list[np.ndarray] = []
    reg_chunks: list[np.ndarray] = []
    yr_chunks: list[np.ndarray] = []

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
            )
            if not all(k in bidx for k in need):
                continue
            rd = lambda n: _nodata_to_nan(src.read(bidx[n], masked=False).astype(np.float32))  # noqa: E731
            bm, am, andbi, absi, andvi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("after_bsi"), rd("after_ndvi")
            bsp, dndbi, brmse = rd("before_subpixel_water_fraction"), rd("subpixel_ndbi_change"), rd("before_subpixel_unmixing_residual_rmse")
            vmask, wloss = rd("valid_pair_mask") > 0.5, rd("water_loss") > 0.5
            h, w = src.height, src.width
            jrc = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
            ckey = (rid, h, w)
            if ckey not in corr_cache:
                corr_cache[ckey] = _corridor_mask_for_raster(region_bbox[rid], (h, w), src.crs, src.transform)
            corr, core = corr_cache[ckey]
            if ckey not in osm_cache:
                osm_cache[ckey] = cff.osm_proximity_grids(region_bbox[rid], (h, w), src.crs, src.transform)
            dist_bldg, dist_road = osm_cache[ckey]

        bndbi = np.where(np.isfinite(andbi) & np.isfinite(dndbi), andbi - dndbi, np.nan)
        valid = (
            vmask & corr & np.isfinite(bm) & np.isfinite(am) & np.isfinite(bndbi)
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
        label = lab_p
        if int((label >= 0).sum()) < 30:
            continue

        rr, cc = np.where(label >= 0)
        if rr.size > MAX_PER_RASTER:
            pick = rng.choice(rr.size, size=MAX_PER_RASTER, replace=False)
            rr, cc = rr[pick], cc[pick]
        seen.add(key)

        dry_flag = 1.0 if a_date.month in (11, 12, 1, 2, 3, 4) else 0.0
        # Cached SAR from before optical date
        sar_path = SAR_CACHE / f"{rec['id']}.npz"
        sar_vv = np.zeros((h, w), dtype=np.float32)
        sar_vh = np.zeros((h, w), dtype=np.float32)
        sar_avail = np.zeros((h, w), dtype=np.float32)
        if sar_path.is_file():
            try:
                z = np.load(sar_path)
                if z["vv"].shape == (h, w):
                    svv, svh = z["vv"].astype(np.float32), z["vh"].astype(np.float32)
                    s_ok = np.isfinite(svv) & np.isfinite(svh)
                    sar_vv = np.where(s_ok, np.clip((svv + 12.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
                    sar_vh = np.where(s_ok, np.clip((svh + 18.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
                    sar_avail = s_ok.astype(np.float32)
            except Exception:
                pass

        # Historical MNDWI trend strictly before b_date (or a_date)
        ref_d = b_date or a_date
        slope_yr, hist_min, has_hist = cff.historical_mndwi_trend(rows, rid, ref_d, bm, (h, w))

        # Multi-scale spatial grids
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
            "dist_bldg_norm": dist_bldg,
            "dist_road_norm": dist_road,
            "sar_vv_norm": sar_vv,
            "sar_vh_norm": sar_vh,
            "sar_avail": sar_avail,
            "mndwi_slope_yr": slope_yr,
            "hist_mndwi_min": hist_min,
            "has_hist": has_hist,
        }

        X_r = np.stack([grid_map[name][rr, cc] for name in all_tab_names], axis=1).astype(np.float32)
        y_r = label[rr, cc].astype(np.int64)

        # Compact float16 2D stack (base8 + item3 + item4 = 16ch) for fast GPU U-Net training
        unet_names_all = cff.BASE_8_FEATURES + cff.ITEM3_FEATURES + cff.ITEM4_FEATURES
        unet_2d_all = np.stack([grid_map[name] for name in unet_names_all], axis=0).astype(np.float16)

        X_chunks.append(X_r)
        y_chunks.append(y_r)
        reg_chunks.append(np.full(len(y_r), rid, dtype=object))
        yr_chunks.append(np.full(len(y_r), a_date.year, dtype=np.int64))
        rasters_data.append({
            "region": rid,
            "after_year": a_date.year,
            "rr": rr,
            "cc": cc,
            "y_sampled": y_r,
            "label_2d": label.astype(np.int64),
            "unet_2d_all": unet_2d_all,
        })

    X_all = np.concatenate(X_chunks, axis=0)
    y_all = np.concatenate(y_chunks, axis=0)
    reg_all = np.concatenate(reg_chunks, axis=0)
    yr_all = np.concatenate(yr_chunks, axis=0)
    return rasters_data, X_all, y_all, reg_all, yr_all, all_tab_names


def _score_cv_probs(probs_oof: np.ndarray, y: np.ndarray, groups: np.ndarray) -> dict[str, Any]:
    yb = (y > 0).astype(np.int64)
    score = probs_oof[:, 1] + probs_oof[:, 2]
    cal = _platt_oof(score, yb, groups)
    brier = round(float(np.mean((cal[np.isfinite(cal)] - yb[np.isfinite(cal)]) ** 2)), 4)
    return {
        "auc": _auc(score, yb),
        "precision_at_top10_pct": _p_at_10(score, yb),
        "platt_brier": brier,
    }


def _run_gbdt_cv(
    X: np.ndarray,
    y: np.ndarray,
    groups: np.ndarray,
) -> tuple[dict[str, Any], np.ndarray]:
    oof = np.zeros((len(y), 3), dtype=np.float32)
    for g in np.unique(groups):
        tr = groups != g
        te = ~tr
        counts = np.maximum(np.bincount(y[tr], minlength=3).astype(np.float64), 1.0)
        cls_w = np.clip(counts.sum() / (3.0 * counts), 0.4, 6.0)
        sw = cls_w[y[tr]]
        clf = HistGradientBoostingClassifier(
            max_iter=200,
            max_depth=6,
            learning_rate=0.06,
            min_samples_leaf=50,
            l2_regularization=1.0,
            random_state=42,
        )
        clf.fit(X[tr], y[tr], sample_weight=sw)
        oof[te] = clf.predict_proba(X[te]).astype(np.float32)
    return _score_cv_probs(oof, y, groups), oof


def _sample_patch(img_chw: np.ndarray, lbl_hw: np.ndarray, patch: int = 128) -> tuple[np.ndarray, np.ndarray]:
    c, h, w = img_chw.shape
    pad_h = max(0, patch - h)
    pad_w = max(0, patch - w)
    if pad_h > 0 or pad_w > 0:
        img_chw = np.pad(img_chw, ((0, 0), (0, pad_h), (0, pad_w)), mode="reflect")
        lbl_hw = np.pad(lbl_hw, ((0, pad_h), (0, pad_w)), mode="constant", constant_values=-1)
        _, h, w = img_chw.shape

    pos = np.argwhere(lbl_hw >= 0)
    if len(pos) > 0:
        pick = pos[random.randrange(len(pos))]
        cy, cx = int(pick[0]), int(pick[1])
        y0 = max(0, min(h - patch, cy - patch // 2 + random.randint(-24, 24)))
        x0 = max(0, min(w - patch, cx - patch // 2 + random.randint(-24, 24)))
    else:
        y0 = random.randint(0, max(0, h - patch))
        x0 = random.randint(0, max(0, w - patch))

    p_img = img_chw[:, y0 : y0 + patch, x0 : x0 + patch]
    p_lbl = lbl_hw[y0 : y0 + patch, x0 : x0 + patch]
    if random.random() < 0.5:
        p_img = np.flip(p_img, axis=2).copy()
        p_lbl = np.flip(p_lbl, axis=1).copy()
    if random.random() < 0.5:
        p_img = np.flip(p_img, axis=1).copy()
        p_lbl = np.flip(p_lbl, axis=0).copy()
    return p_img, p_lbl


def _fit_unet_fold(
    train_rasters: list[dict[str, Any]],
    ch_indices: list[int],
    binary_flags: set[str],
    ch_names: list[str],
    device: torch.device,
    *,
    epochs: int = 25,
    base_channels: int = 24,
) -> tuple[torch.nn.Module, np.ndarray, np.ndarray]:
    c = len(ch_indices)
    ch_sum = np.zeros(c, dtype=np.float64)
    ch_sq = np.zeros(c, dtype=np.float64)
    n_px = 0
    cls_counts = np.zeros(3, dtype=np.float64)

    for r in train_rasters:
        lbl = r["label_2d"]
        m = lbl >= 0
        vals = r["unet_2d_all"][ch_indices][:, m].astype(np.float64)
        ch_sum += np.sum(vals, axis=1)
        ch_sq += np.sum(vals ** 2, axis=1)
        n_px += int(vals.shape[1])
        cls_counts += np.bincount(lbl[m], minlength=3).astype(np.float64)

    mean = (ch_sum / max(1, n_px)).astype(np.float32)
    var = np.maximum((ch_sq / max(1, n_px)) - mean.astype(np.float64) ** 2, 1e-4)
    std = np.sqrt(var).astype(np.float32)
    for i, name in enumerate(ch_names):
        if name in binary_flags:
            mean[i] = 0.0
            std[i] = 1.0

    weights = torch.from_numpy(np.clip(cls_counts.sum() / (3.0 * np.maximum(cls_counts, 1.0)), 0.4, 6.0).astype(np.float32)).to(device)
    model = cff.build_canal_unet_2d(c, num_classes=3, base_channels=base_channels).to(device)
    use_amp = device.type == "cuda"
    opt = torch.optim.AdamW(model.parameters(), lr=2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=5e-5)
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    mean_bc = mean[:, None, None]
    std_bc = std[:, None, None]
    norm_train = [
        (np.clip((r["unet_2d_all"][ch_indices].astype(np.float32) - mean_bc) / std_bc, -6.0, 6.0), r["label_2d"])
        for r in train_rasters
    ]

    bs = 16
    for _ in range(epochs):
        model.train()
        order = list(range(len(norm_train)))
        random.shuffle(order)
        for s in range(0, len(order), bs):
            batch_idx = order[s : s + bs]
            if len(batch_idx) < 2:
                continue
            imgs, lbls = zip(*[_sample_patch(norm_train[i][0], norm_train[i][1], 128) for i in batch_idx])
            xb = torch.from_numpy(np.stack(imgs, axis=0)).to(device, non_blocking=use_amp)
            yb = torch.from_numpy(np.stack(lbls, axis=0)).to(device, non_blocking=use_amp)
            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", enabled=use_amp):
                loss = F.cross_entropy(model(xb), yb, weight=weights, ignore_index=-1)
            scaler.scale(loss).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            scaler.step(opt)
            scaler.update()
        sched.step()

    model.eval()
    return model, mean, std


def _predict_unet_sampled(
    model: torch.nn.Module,
    mean: np.ndarray,
    std: np.ndarray,
    raster: dict[str, Any],
    ch_indices: list[int],
    device: torch.device,
) -> np.ndarray:
    use_amp = device.type == "cuda"
    img = raster["unet_2d_all"][ch_indices].astype(np.float32)
    xn = np.clip((img - mean[:, None, None]) / std[:, None, None], -6.0, 6.0)
    _, h, w = xn.shape
    pad_h = (8 - h % 8) % 8
    pad_w = (8 - w % 8) % 8
    if pad_h or pad_w:
        xn = np.pad(xn, ((0, 0), (0, pad_h), (0, pad_w)), mode="reflect")
    with torch.no_grad():
        xb = torch.from_numpy(xn[None, ...]).to(device)
        with torch.amp.autocast("cuda", enabled=use_amp):
            probs = F.softmax(model(xb).float(), dim=1)[0, :, :h, :w].cpu().numpy()
    return probs[:, raster["rr"], raster["cc"]].T.astype(np.float32)


def _run_unet_cv(
    rasters: list[dict[str, Any]],
    group_key: str,
    ch_indices: list[int],
    ch_names: list[str],
    device: torch.device,
    *,
    epochs: int = 25,
) -> tuple[dict[str, Any], np.ndarray]:
    binary_flags = {"in_core_channel", "dry_season_flag", "sar_avail", "has_hist"}
    groups_r = np.asarray([r[group_key] for r in rasters])
    y_all = np.concatenate([r["y_sampled"] for r in rasters])
    groups_px = np.concatenate([np.full(len(r["y_sampled"]), r[group_key], dtype=object if group_key == "region" else np.int64) for r in rasters])
    oof = np.zeros((len(y_all), 3), dtype=np.float32)

    offsets = np.cumsum([0] + [len(r["y_sampled"]) for r in rasters])
    random.seed(42)
    np.random.seed(42)
    torch.manual_seed(42)
    if device.type == "cuda":
        torch.cuda.manual_seed_all(42)

    for g in np.unique(groups_r):
        tr_r = [r for r, gr in zip(rasters, groups_r) if gr != g]
        model, mean, std = _fit_unet_fold(tr_r, ch_indices, binary_flags, ch_names, device, epochs=epochs, base_channels=24)
        for idx, (r, gr) in enumerate(zip(rasters, groups_r)):
            if gr == g:
                oof[offsets[idx] : offsets[idx + 1]] = _predict_unet_sampled(model, mean, std, r, ch_indices, device)
    return _score_cv_probs(oof, y_all, groups_px), oof


def main() -> None:
    t0 = time.perf_counter()
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[canal_v2] device={device} ({torch.cuda.get_device_name(0) if device.type == 'cuda' else 'cpu'})", flush=True)

    rasters, X_all, y_all, reg_all, yr_all, all_tab_names = _extract_persistent_dataset()
    name_to_idx = {n: i for i, n in enumerate(all_tab_names)}
    print(f"[canal_v2] Extracted {len(rasters)} rasters, {len(y_all):,} sampled pixels ({100*np.mean(y_all>0):.2f}% persistent loss)", flush=True)

    # ------------------------------------------------------------------
    # Step 1: Feature Ablation (Items 3 & 4 — keep strictly if better)
    # ------------------------------------------------------------------
    def _cols(names: list[str]) -> np.ndarray:
        return X_all[:, [name_to_idx[n] for n in names]]

    f0_names = list(cff.BASE_8_FEATURES)
    f1_names = f0_names + list(cff.MULTISCALE_11_FEATURES)
    f2_names = f1_names + list(cff.ITEM3_FEATURES)

    print("\n=== Feature Ablation on GBDT (19-fold LOPO & LOYO) ===", flush=True)
    ablation: dict[str, Any] = {}
    for tag, names in (("F0_base8", f0_names), ("F1_spatial19", f1_names), ("F2_plus_item3", f2_names)):
        t_s = time.perf_counter()
        m_lopo, _ = _run_gbdt_cv(_cols(names), y_all, reg_all)
        m_loyo, _ = _run_gbdt_cv(_cols(names), y_all, yr_all)
        mean_auc = round(0.5 * (m_lopo["auc"] + m_loyo["auc"]), 4)
        ablation[tag] = {"features": len(names), "lopo": m_lopo, "loyo": m_loyo, "mean_auc": mean_auc}
        print(f"  {tag:14s} ({len(names):2d}f, {time.perf_counter()-t_s:4.1f}s): LOPO={m_lopo['auc']:.4f} (P@10={m_lopo['precision_at_top10_pct']:.1f}%) | LOYO={m_loyo['auc']:.4f} (P@10={m_loyo['precision_at_top10_pct']:.1f}%) | mean={mean_auc:.4f}", flush=True)

    use_item3 = (
        ablation["F2_plus_item3"]["mean_auc"] > ablation["F1_spatial19"]["mean_auc"]
        and ablation["F2_plus_item3"]["lopo"]["precision_at_top10_pct"] >= ablation["F1_spatial19"]["lopo"]["precision_at_top10_pct"] - 0.5
    )
    base_win_tag = "F2_plus_item3" if use_item3 else "F1_spatial19"
    base_win_names = f2_names if use_item3 else f1_names

    f3_names = base_win_names + list(cff.ITEM4_FEATURES)
    t_s = time.perf_counter()
    m_lopo_4, _ = _run_gbdt_cv(_cols(f3_names), y_all, reg_all)
    m_loyo_4, _ = _run_gbdt_cv(_cols(f3_names), y_all, yr_all)
    mean_auc_4 = round(0.5 * (m_lopo_4["auc"] + m_loyo_4["auc"]), 4)
    ablation["F3_plus_item4"] = {"features": len(f3_names), "lopo": m_lopo_4, "loyo": m_loyo_4, "mean_auc": mean_auc_4}
    print(f"  {'F3_plus_item4':14s} ({len(f3_names):2d}f, {time.perf_counter()-t_s:4.1f}s): LOPO={m_lopo_4['auc']:.4f} (P@10={m_lopo_4['precision_at_top10_pct']:.1f}%) | LOYO={m_loyo_4['auc']:.4f} (P@10={m_loyo_4['precision_at_top10_pct']:.1f}%) | mean={mean_auc_4:.4f}", flush=True)

    use_item4 = (
        mean_auc_4 > ablation[base_win_tag]["mean_auc"]
        and m_lopo_4["precision_at_top10_pct"] >= ablation[base_win_tag]["lopo"]["precision_at_top10_pct"] - 0.5
    )
    win_tab_names = f3_names if use_item4 else base_win_names
    print(f"[canal_v2] Selected features -> use_item3={use_item3}, use_item4={use_item4} ({len(win_tab_names)} tabular features)", flush=True)

    # ------------------------------------------------------------------
    # Step 2A: Spatial GBDT v2 CV + Final Fit
    # ------------------------------------------------------------------
    print("\n=== Model A: Multi-Scale Spatial GBDT ===", flush=True)
    gbdt_lopo, gbdt_oof_lopo = _run_gbdt_cv(_cols(win_tab_names), y_all, reg_all)
    gbdt_loyo, _ = _run_gbdt_cv(_cols(win_tab_names), y_all, yr_all)
    gbdt_mean_auc = round(0.5 * (gbdt_lopo["auc"] + gbdt_loyo["auc"]), 4)
    print(f"  [GBDT v2] LOPO={gbdt_lopo['auc']:.4f} (P@10={gbdt_lopo['precision_at_top10_pct']:.1f}%) | LOYO={gbdt_loyo['auc']:.4f} (P@10={gbdt_loyo['precision_at_top10_pct']:.1f}%) | mean={gbdt_mean_auc:.4f}", flush=True)

    counts_all = np.maximum(np.bincount(y_all, minlength=3).astype(np.float64), 1.0)
    cls_w_all = np.clip(counts_all.sum() / (3.0 * counts_all), 0.4, 6.0)
    gbdt_final = HistGradientBoostingClassifier(
        max_iter=200, max_depth=6, learning_rate=0.06, min_samples_leaf=50, l2_regularization=1.0, random_state=42
    )
    gbdt_final.fit(_cols(win_tab_names), y_all, sample_weight=cls_w_all[y_all])
    gbdt_platt = {
        "fill": _fit_platt_params(gbdt_oof_lopo[:, 1], (y_all == 1).astype(np.int64)),
        "choke": _fit_platt_params(gbdt_oof_lopo[:, 2], (y_all == 2).astype(np.int64)),
    }

    # ------------------------------------------------------------------
    # Step 2B: 2D Spatial U-Net v2 CV + Final Fit (RTX 4050 GPU)
    # ------------------------------------------------------------------
    unet_all_names = cff.BASE_8_FEATURES + cff.ITEM3_FEATURES + cff.ITEM4_FEATURES
    u_name_to_idx = {n: i for i, n in enumerate(unet_all_names)}
    unet_names = list(cff.BASE_8_FEATURES) + (list(cff.ITEM3_FEATURES) if use_item3 else []) + (list(cff.ITEM4_FEATURES) if use_item4 else [])
    unet_idx = [u_name_to_idx[n] for n in unet_names]

    print(f"\n=== Model B: 2D Spatial U-Net ({len(unet_names)}ch, RTX 4050 GPU) ===", flush=True)
    t_u = time.perf_counter()
    unet_lopo, unet_oof_lopo = _run_unet_cv(rasters, "region", unet_idx, unet_names, device, epochs=25)
    unet_loyo, _ = _run_unet_cv(rasters, "after_year", unet_idx, unet_names, device, epochs=25)
    unet_mean_auc = round(0.5 * (unet_lopo["auc"] + unet_loyo["auc"]), 4)
    print(f"  [2D U-Net v2] ({time.perf_counter()-t_u:.1f}s) LOPO={unet_lopo['auc']:.4f} (P@10={unet_lopo['precision_at_top10_pct']:.1f}%) | LOYO={unet_loyo['auc']:.4f} (P@10={unet_loyo['precision_at_top10_pct']:.1f}%) | mean={unet_mean_auc:.4f}", flush=True)

    binary_flags = {"in_core_channel", "dry_season_flag", "sar_avail", "has_hist"}
    unet_final, unet_mean, unet_std = _fit_unet_fold(rasters, unet_idx, binary_flags, unet_names, device, epochs=35, base_channels=24)
    unet_platt = {
        "fill": _fit_platt_params(unet_oof_lopo[:, 1], (y_all == 1).astype(np.int64)),
        "choke": _fit_platt_params(unet_oof_lopo[:, 2], (y_all == 2).astype(np.int64)),
    }

    # ------------------------------------------------------------------
    # Decide winner & save BOTH trained models on disk
    # ------------------------------------------------------------------
    v1_ref = json.loads(V1_METRICS_PATH.read_text(encoding="utf-8")) if V1_METRICS_PATH.is_file() else {}
    v1_lopo = ((v1_ref.get("honest_evaluation") or {}).get("leave_one_pilot_out") or {}).get("mlp") or {}
    v1_loyo = ((v1_ref.get("honest_evaluation") or {}).get("leave_one_year_out") or {}).get("mlp") or {}
    v1_mean_auc = round(0.5 * (float(v1_lopo.get("auc") or 0.0) + float(v1_loyo.get("auc") or 0.0)), 4)

    if unet_mean_auc > gbdt_mean_auc:
        winner = "unet_v2"
    elif gbdt_mean_auc > unet_mean_auc:
        winner = "gbdt_v2"
    else:
        winner = "unet_v2" if unet_lopo["precision_at_top10_pct"] >= gbdt_lopo["precision_at_top10_pct"] else "gbdt_v2"
    if max(gbdt_mean_auc, unet_mean_auc) <= v1_mean_auc:
        winner = "mlp_v1"

    base_fill = round(float(np.mean(y_all == 1)) * 100.0, 2)
    base_choke = round(float(np.mean(y_all == 2)) * 100.0, 2)
    now_iso = datetime.now(timezone.utc).isoformat()

    ml_classifier.MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_g = GBDT_PATH.with_suffix(".joblib.tmp")
    joblib.dump({
        "arch": "canal_fill_gbdt_v2",
        "trained_at": now_iso,
        "feature_names": win_tab_names,
        "use_item3": use_item3,
        "use_item4": use_item4,
        "classes": CLASS_NAMES,
        "platt": gbdt_platt,
        "model": gbdt_final,
    }, tmp_g, compress=3)
    os.replace(tmp_g, GBDT_PATH)

    GBDT_METRICS_PATH.write_text(json.dumps({
        "checkpoint": ".data\\models\\canal_fill_gbdt_v2.joblib",
        "arch": "canal_fill_gbdt_v2",
        "trained_at": now_iso,
        "rasters_used": len(rasters),
        "samples": int(len(y_all)),
        "feature_names": win_tab_names,
        "use_item3": use_item3,
        "use_item4": use_item4,
        "encroachment_roc_auc": gbdt_lopo["auc"],
        "precision_at_top10_pct": gbdt_lopo["precision_at_top10_pct"],
        "train_base_rate_fill_pct": base_fill,
        "train_base_rate_choke_pct": base_choke,
        "platt": gbdt_platt,
        "winner_for_production": winner == "gbdt_v2",
        "honest_evaluation": {
            "leave_one_pilot_out": {"gbdt_v2": gbdt_lopo, "labels": "persistent"},
            "leave_one_year_out": {"gbdt_v2": gbdt_loyo, "labels": "persistent"},
        },
    }, indent=2), encoding="utf-8")

    tmp_u = UNET_PATH.with_suffix(".pt.tmp")
    torch.save({
        "arch": "canal_fill_unet_2d",
        "pad_divisor": 8,
        "in_channels": len(unet_names),
        "base_channels": 24,
        "num_classes": 3,
        "trained_at": now_iso,
        "feature_names": unet_names,
        "use_item3": use_item3,
        "use_item4": use_item4,
        "classes": CLASS_NAMES,
        "mean": unet_mean.tolist(),
        "std": unet_std.tolist(),
        "platt": unet_platt,
        "model_state_dict": {k: v.detach().cpu() for k, v in unet_final.state_dict().items()},
    }, tmp_u)
    os.replace(tmp_u, UNET_PATH)

    UNET_METRICS_PATH.write_text(json.dumps({
        "checkpoint": ".data\\models\\canal_fill_unet_v2.pt",
        "arch": "canal_fill_unet_2d",
        "trained_at": now_iso,
        "rasters_used": len(rasters),
        "samples": int(len(y_all)),
        "feature_names": unet_names,
        "use_item3": use_item3,
        "use_item4": use_item4,
        "encroachment_roc_auc": unet_lopo["auc"],
        "precision_at_top10_pct": unet_lopo["precision_at_top10_pct"],
        "train_base_rate_fill_pct": base_fill,
        "train_base_rate_choke_pct": base_choke,
        "platt": unet_platt,
        "winner_for_production": winner == "unet_v2",
        "honest_evaluation": {
            "leave_one_pilot_out": {"unet_v2": unet_lopo, "labels": "persistent"},
            "leave_one_year_out": {"unet_v2": unet_loyo, "labels": "persistent"},
        },
    }, indent=2), encoding="utf-8")

    COMPARISON_PATH.write_text(json.dumps({
        "winner": winner,
        "use_item3": use_item3,
        "use_item4": use_item4,
        "ablation": ablation,
        "v1_mlp": {"lopo": v1_lopo, "loyo": v1_loyo, "mean_auc": v1_mean_auc},
        "gbdt_v2": {"lopo": gbdt_lopo, "loyo": gbdt_loyo, "mean_auc": gbdt_mean_auc},
        "unet_v2": {"lopo": unet_lopo, "loyo": unet_loyo, "mean_auc": unet_mean_auc},
    }, indent=2), encoding="utf-8")

    lines = [
        "# Canal Filling v2 Model & Feature Ablation",
        "",
        f"Evaluated on **{len(rasters)} confirmed persistent rasters** across 19 sites (`{len(y_all):,}` sampled pixels, `{100*np.mean(y_all>0):.2f}%` persistent loss rate).",
        "",
        "## 1. Feature Ablation (Spatial GBDT, 19-fold LOPO & LOYO)",
        "",
        "| Feature Set | # Features | LOPO AUC | LOPO Prec@10% | LOYO AUC | LOYO Prec@10% | Mean AUC |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for tag in ("F0_base8", "F1_spatial19", "F2_plus_item3", "F3_plus_item4"):
        row = ablation[tag]
        lines.append(
            f"| `{tag}` | {row['features']} | {row['lopo']['auc']:.4f} | {row['lopo']['precision_at_top10_pct']:.1f}% | "
            f"{row['loyo']['auc']:.4f} | {row['loyo']['precision_at_top10_pct']:.1f}% | **{row['mean_auc']:.4f}** |"
        )

    lines.extend([
        "",
        f"**Selected feature flags:** `use_item3={use_item3}` (OSM proximity + SAR), `use_item4={use_item4}` (historical MNDWI trend).",
        "",
        "## 2. Model Comparison (Same Pixels, Same Persistent Splits)",
        "",
        "| Model | LOPO AUC | LOPO Prec@10% | LOPO Brier | LOYO AUC | LOYO Prec@10% | LOYO Brier | Mean AUC |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        f"| `v1` 1px MLP (8f) | {v1_lopo.get('auc', 0):.4f} | {v1_lopo.get('precision_at_top10_pct', 0):.1f}% | - | {v1_loyo.get('auc', 0):.4f} | {v1_loyo.get('precision_at_top10_pct', 0):.1f}% | {v1_loyo.get('platt_brier', 0):.4f} | {v1_mean_auc:.4f} |",
        f"| `gbdt_v2` Spatial GBDT ({len(win_tab_names)}f) | {gbdt_lopo['auc']:.4f} | {gbdt_lopo['precision_at_top10_pct']:.1f}% | {gbdt_lopo['platt_brier']:.4f} | {gbdt_loyo['auc']:.4f} | {gbdt_loyo['precision_at_top10_pct']:.1f}% | {gbdt_loyo['platt_brier']:.4f} | **{gbdt_mean_auc:.4f}** |",
        f"| `unet_v2` 2D U-Net ({len(unet_names)}ch, GPU) | {unet_lopo['auc']:.4f} | {unet_lopo['precision_at_top10_pct']:.1f}% | {unet_lopo['platt_brier']:.4f} | {unet_loyo['auc']:.4f} | {unet_loyo['precision_at_top10_pct']:.1f}% | {unet_loyo['platt_brier']:.4f} | **{unet_mean_auc:.4f}** |",
        "",
        f"## Winner Promoted to Production: **`{winner}`**",
        "- Both `canal_fill_gbdt_v2.joblib` and `canal_fill_unet_v2.pt` remain saved on disk; only the winner is wired for live predictions.",
    ])
    REPORT_MD.parent.mkdir(parents=True, exist_ok=True)
    REPORT_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n[canal_v2] DONE in {time.perf_counter()-t0:.1f}s -> WINNER={winner}", flush=True)


if __name__ == "__main__":
    main()
