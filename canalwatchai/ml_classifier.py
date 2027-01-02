"""CanalWatch optical/SAR multi-class ML change classifier (pure NumPy)."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import shapes
from rasterio.transform import rowcol
from rasterio.warp import Resampling, reproject
from shapely.geometry import mapping, shape as shape_geometry
from shapely.ops import transform as transform_geometry

from . import settings, terrain
from .geo import polygon_area_properties

MODELS_DIR = settings.DATA_DIR / "models"
ML_CACHE_DIR = settings.DATA_DIR / "cache" / "ml_predictions"
UNET_FIELD_CKPT = MODELS_DIR / "unet_change_v1.pt"
UNET_SAR_V3_CKPT = MODELS_DIR / "unet_sar_monsoon_v3.pt"
UNET_SAR_V2_CKPT = MODELS_DIR / "unet_sar_monsoon_v2.pt"
UNET_SAR_PURE_V2_CKPT = MODELS_DIR / "unet_sar_monsoon_pure_v2.pt"
UNET_SAR_V1_CKPT = MODELS_DIR / "unet_sar_monsoon_v1.pt"

SAR_LABEL_CAVEAT = (
    "Radar (SAR) U-Net scores are measured against ESA WorldCover 2021 land-cover classes, not field-checked "
    "canal blockage: 'vegetation blockage' is WorldCover tree/shrub/grass/wetland and 'unchanged land' is cropland. "
    "WorldCover was itself mapped mainly from 2021 Sentinel-2, so the dry-season Sentinel-2 NDVI/MNDWI inputs partly "
    "supply the answer; most of the vegetation-IoU gain (47% to 71%) reflects matching WorldCover land cover, not "
    "detecting monsoon hyacinth or choking. Train and test tiles also overlap by 32 px at block edges. "
    "Judge blockage skill on hand labels or field polygons before relying on it."
)
UNET_ESA_V4_CKPT = MODELS_DIR / "unet_esa_worldcover_v4.pt"
UNET_ESA_V3_CKPT = MODELS_DIR / "unet_esa_worldcover_v3.pt"
UNET_ESA_V2_CKPT = MODELS_DIR / "unet_esa_worldcover_v2.pt"
UNET_ESA_CKPT = MODELS_DIR / "unet_esa_worldcover_v1.pt"
UNET_ENSEMBLE_METRICS = MODELS_DIR / "unet_ensemble_tta.metrics.json"
_UNET_MODEL_CACHE: dict[tuple[str, float], tuple[Any, dict[str, Any]]] = {}

CLASSES = [
    "open_water",
    "bare_fill_or_built",
    "vegetation_blockage",
    "unchanged_land",
]

FEATURE_NAMES = [
    "after_mndwi",
    "delta_mndwi",
    "after_ndvi",
    "after_ndbi",
    "after_bsi",
    "subpixel_water_fraction_loss",
    "subpixel_ndbi_change",
    "sar_vv_vh_contrast",
]

# Physically informed bootstrap weights (used only when no field-trained weights exist).
# Rows = CLASSES, Cols = FEATURE_NAMES.
BOOTSTRAP_MEANS = np.array([0.0, 0.0, 0.20, 0.0, 0.0, 0.10, 0.0, 4.0], dtype=np.float64)
BOOTSTRAP_STDS = np.array([0.35, 0.30, 0.25, 0.25, 0.25, 0.25, 0.15, 3.0], dtype=np.float64)
BOOTSTRAP_WEIGHTS = np.array([
    # mndwi  d_mndwi  ndvi   ndbi   bsi   sp_loss d_ndbi  vv_vh
    [ 2.6,    0.7,   -0.9,  -1.1,  -0.9,  -1.5,   -0.5,  -0.3],  # open_water
    [-1.4,   -1.5,   -1.1,   1.8,   1.7,   2.1,    1.2,   0.9],  # bare_fill_or_built
    [-0.9,   -1.1,    2.4,  -0.7,  -0.6,   1.4,   -0.3,  -0.2],  # vegetation_blockage
    [-1.1,    0.2,    0.4,   0.2,   0.1,  -1.2,   -0.4,  -0.1],  # unchanged_land
], dtype=np.float64)
BOOTSTRAP_BIAS = np.array([0.1, -0.55, -0.45, 0.35], dtype=np.float64)

LABEL_TO_CLASS_INDEX = {
    "open_water": 0,
    "bare_fill": 1,
    "built_surface": 1,
    "vegetation_covered_waterway": 2,
    "unchanged_reference": 3,
    "seasonal_waterway": 3,
}


def model_path(region_id: str) -> Path:
    return MODELS_DIR / f"{region_id}_change_classifier.json"


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=-1, keepdims=True)


def _photo_clear(src, band_index: dict[str, int]) -> np.ndarray:
    """Where both photos were clear. In a check with radar, valid_pair_mask is also set under cloud, where the photo's
    colours are the cloud's; the water-fraction band is empty (-9999) there."""
    if "subpixel_water_fraction_loss" not in band_index:
        return np.ones((src.height, src.width), dtype=bool)
    fraction = src.read(band_index["subpixel_water_fraction_loss"])
    return np.isfinite(fraction) & (fraction > -9000)


def _input_stamp(region_id: str, raster_path: Path) -> str:
    """Changes when a model or the picture changes, so an old saved answer is not reused."""
    files = [raster_path, model_path(region_id), *sorted(MODELS_DIR.glob("unet_*.pt"))]
    text = "|".join(f"{f.name}:{f.stat().st_mtime_ns}" for f in files if f.is_file())
    return hashlib.sha1(f"clear-photos-only|{text}".encode()).hexdigest()[:10]


def load_model(region_id: str) -> dict[str, Any]:
    path = model_path(region_id)
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if data.get("feature_names") == FEATURE_NAMES and data.get("classes") == CLASSES:
                return data
        except (OSError, json.JSONDecodeError):
            pass
    return {
        "region_id": region_id,
        "model_mode": "experimental_physics_bootstrap_uncalibrated",
        "trained_at": None,
        "training_samples": 0,
        "feature_names": FEATURE_NAMES,
        "classes": CLASSES,
        "means": BOOTSTRAP_MEANS.tolist(),
        "stds": BOOTSTRAP_STDS.tolist(),
        "weights": BOOTSTRAP_WEIGHTS.tolist(),
        "bias": BOOTSTRAP_BIAS.tolist(),
        "metrics": None,
        "notice": (
            "No field-trained weights are saved for this pilot yet. Using experimental "
            "physics-bootstrapped multi-index softmax weights; probabilities are uncalibrated "
            "until trained on field-verified labels."
        ),
    }


def active_unet_checkpoint() -> Path | None:
    def _metrics(path: Path) -> dict[str, Any]:
        mpath = path.with_suffix(".metrics.json")
        if mpath.is_file():
            try:
                return json.loads(mpath.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                pass
        return {}

    def _is_weak(path: Path) -> bool:
        return bool(_metrics(path).get("is_weak_bootstrap_only", False))

    if UNET_FIELD_CKPT.is_file() and not _is_weak(UNET_FIELD_CKPT):
        return UNET_FIELD_CKPT

    candidates = [p for p in (UNET_ESA_CKPT, UNET_ESA_V2_CKPT, UNET_ESA_V3_CKPT, UNET_ESA_V4_CKPT) if p.is_file()]
    if candidates:
        def _score(path: Path) -> tuple[float, float]:
            m = _metrics(path)
            tm = m.get("test_metrics") or {}
            return (float(tm.get("miou") or 0.0), float(m.get("best_val_miou") or 0.0))
        return max(candidates, key=_score)

    if UNET_FIELD_CKPT.is_file():
        return UNET_FIELD_CKPT
    return None


def _load_ablation_comparison() -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for label, mpath, ckpt_name in (
        ("U-Net v1 (Weighted CE)", UNET_ESA_CKPT.with_suffix(".metrics.json"), UNET_ESA_CKPT.name),
        ("U-Net v2 (Balanced CE+Dice)", UNET_ESA_V2_CKPT.with_suffix(".metrics.json"), UNET_ESA_V2_CKPT.name),
        ("Ensemble (v1+v2 + 4x TTA)", UNET_ENSEMBLE_METRICS, "ensemble(v1+v2)+4xTTA"),
        ("U-Net v3 (Multi-Season 2752)", UNET_ESA_V3_CKPT.with_suffix(".metrics.json"), UNET_ESA_V3_CKPT.name),
        ("ResSE-ASPP U-Net v4 (2021 Multi-Basin GPU)", UNET_ESA_V4_CKPT.with_suffix(".metrics.json"), UNET_ESA_V4_CKPT.name),
    ):
        if not mpath.is_file():
            continue
        try:
            data = json.loads(mpath.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        tm = data.get("test_metrics") or {}
        entries.append({
            "version": label,
            "checkpoint": ckpt_name,
            "loss": data.get("loss", data.get("tta", "ce")),
            "val_miou": data.get("best_val_miou"),
            "test_miou": tm.get("miou"),
            "test_pixel_accuracy": tm.get("pixel_accuracy"),
            "per_class_iou": tm.get("per_class_iou") or {},
        })
    return entries


def model_status(region_id: str | None = None) -> dict[str, Any]:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    trained_regions = sorted(
        p.stem.replace("_change_classifier", "")
        for p in MODELS_DIR.glob("*_change_classifier.json")
    )
    unet_ckpt = active_unet_checkpoint()
    unet_metrics = None
    if unet_ckpt and unet_ckpt.with_suffix(".metrics.json").is_file():
        try:
            unet_metrics = json.loads(unet_ckpt.with_suffix(".metrics.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            unet_metrics = None
    sar_ckpt = (
        UNET_SAR_V3_CKPT
        if UNET_SAR_V3_CKPT.is_file()
        else (
            UNET_SAR_V2_CKPT
            if UNET_SAR_V2_CKPT.is_file()
            else (UNET_SAR_V1_CKPT if UNET_SAR_V1_CKPT.is_file() else None)
        )
    )
    sar_metrics = None
    if sar_ckpt and sar_ckpt.with_suffix(".metrics.json").is_file():
        try:
            sar_metrics = json.loads(sar_ckpt.with_suffix(".metrics.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            sar_metrics = None
    info = load_model(region_id) if region_id else None
    if unet_ckpt is not None:
        is_weak = bool((unet_metrics or {}).get("is_weak_bootstrap_only", False))
        label_mode = (unet_metrics or {}).get("label_mode", "esa_worldcover_10m")
        status_str = "pytorch_unet_ready" if not is_weak else "pytorch_unet_bootstrap"
        notice_str = (
            f"12-channel PyTorch U-Net checkpoint ({unet_ckpt.name}, mode={label_mode}) is active for live inference. "
            f"Best val mIoU: {(unet_metrics or {}).get('best_val_miou')}, held-out test mIoU: {((unet_metrics or {}).get('test_metrics') or {}).get('miou')}. "
            "Fine-tune with 2026 field_verified labels before operational or legal decisions."
        )
    else:
        status_str = "field_trained" if (region_id and region_id in trained_regions) else "experimental_bootstrap_ready"
        notice_str = (
            f"Field-trained classifier active for {len(trained_regions)} pilot(s)."
            if trained_regions
            else "Experimental multi-index optical/SAR probability scorer is active. Train a U-Net or import field-verified labels."
        )
    return {
        "name": "Optical/SAR ML change classifier (PyTorch U-Net + linear)",
        "status": status_str,
        "unet_checkpoint": unet_ckpt.name if unet_ckpt else None,
        "unet_metrics": unet_metrics,
        "sar_unet_checkpoint": sar_ckpt.name if sar_ckpt else None,
        "sar_unet_metrics": sar_metrics,
        "sar_label_caveat": SAR_LABEL_CAVEAT if sar_ckpt else None,
        "sar_pure_fallback_checkpoint": (
            UNET_SAR_PURE_V2_CKPT.name if UNET_SAR_PURE_V2_CKPT.is_file() else None
        ),
        "unet_ablation": _load_ablation_comparison(),
        "trained_regions": trained_regions,
        "active_region_mode": info["model_mode"] if info else None,
        "training_samples": info["training_samples"] if info else 0,
        "metrics": info["metrics"] if info else None,
        "notice": notice_str,
    }


def _extract_feature_cube(raster_path: Path) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    with rasterio.open(raster_path) as src:
        descriptions = list(src.descriptions or [])
        band_index = {name: idx + 1 for idx, name in enumerate(descriptions) if name}
        required = ("before_mndwi", "after_mndwi", "after_ndvi", "after_ndbi", "after_bsi")
        if not all(k in band_index for k in required):
            raise ValueError(
                "Saved analysis raster does not contain the optical feature bands required for ML classification."
            )
        height, width = src.height, src.width

        def read_band(name: str, default: float = 0.0) -> np.ndarray:
            if name not in band_index:
                return np.full((height, width), default, dtype=np.float32)
            arr = src.read(band_index[name]).astype(np.float32)
            return arr

        before_mndwi = read_band("before_mndwi", np.nan)
        after_mndwi = read_band("after_mndwi", np.nan)
        after_ndvi = read_band("after_ndvi", np.nan)
        after_ndbi = read_band("after_ndbi", np.nan)
        after_bsi = read_band("after_bsi", np.nan)
        sp_loss = read_band("subpixel_water_fraction_loss", 0.0)
        sp_ndbi = read_band("subpixel_ndbi_change", 0.0)
        valid_mask = read_band("valid_pair_mask", 1.0) > 0.5
        vv_db = read_band("after_vv_db", np.nan)
        vh_db = read_band("after_vh_db", np.nan)
        has_sar = ("after_vv_db" in band_index) and ("after_vh_db" in band_index)

        sar_contrast = np.where(np.isfinite(vv_db) & np.isfinite(vh_db), vv_db - vh_db, 4.0)
        delta_mndwi = after_mndwi - before_mndwi
        sp_loss = np.where(np.isfinite(sp_loss), sp_loss, 0.0)
        sp_ndbi = np.where(np.isfinite(sp_ndbi), sp_ndbi, 0.0)

        valid = (
            valid_mask
            & _photo_clear(src, band_index)
            & np.isfinite(before_mndwi)
            & np.isfinite(after_mndwi)
            & np.isfinite(after_ndvi)
            & np.isfinite(after_ndbi)
            & np.isfinite(after_bsi)
        )
        cube = np.stack(
            [after_mndwi, delta_mndwi, after_ndvi, after_ndbi, after_bsi, sp_loss, sp_ndbi, sar_contrast],
            axis=-1,
        ).astype(np.float64)
        meta = {
            "crs": src.crs,
            "transform": src.transform,
            "width": width,
            "height": height,
            "pixel_area_m2": abs(src.transform.a * src.transform.e),
            "has_sar": has_sar,
        }
    return cube, valid, meta


def _predict_cube(cube: np.ndarray, valid: np.ndarray, model: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
    means = np.asarray(model["means"], dtype=np.float64)
    stds = np.maximum(np.asarray(model["stds"], dtype=np.float64), 1e-6)
    W = np.asarray(model["weights"], dtype=np.float64)
    b = np.asarray(model["bias"], dtype=np.float64)

    flat_valid = valid.reshape(-1)
    probs = np.zeros((flat_valid.size, len(CLASSES)), dtype=np.float32)
    pred_cls = np.full(flat_valid.size, -1, dtype=np.int8)
    if np.any(flat_valid):
        X = (cube.reshape(-1, len(FEATURE_NAMES))[flat_valid] - means) / stds
        X = np.clip(X, -6.0, 6.0)
        P = _softmax(X @ W.T + b)
        probs[flat_valid] = P.astype(np.float32)
        pred_cls[flat_valid] = np.argmax(P, axis=1).astype(np.int8)
    h, w = valid.shape
    return probs.reshape(h, w, len(CLASSES)), pred_cls.reshape(h, w)


def _reproject_jrc_occurrence(dst_shape: tuple[int, int], dst_transform, dst_crs) -> np.ndarray:
    gsw_dir = settings.DATA_DIR / "reference" / "gsw1_5"
    tiles = sorted(gsw_dir.glob("occurrence_*_v1_5_2024.tif"))
    out = np.full(dst_shape, np.nan, dtype=np.float32)
    for tile in tiles:
        tmp = np.full(dst_shape, np.nan, dtype=np.float32)
        with rasterio.open(tile) as src:
            reproject(
                source=rasterio.band(src, 1), destination=tmp,
                src_transform=src.transform, src_crs=src.crs,
                dst_transform=dst_transform, dst_crs=dst_crs,
                src_nodata=255, dst_nodata=np.nan, resampling=Resampling.bilinear,
            )
        valid = np.isfinite(tmp) & (tmp <= 100.0) & (~np.isfinite(out))
        out[valid] = tmp[valid] / 100.0
    return np.where(np.isfinite(out), np.clip(out, 0.0, 1.0), 0.0).astype(np.float32)


def _reproject_dem_norm(region_id: str, dst_shape: tuple[int, int], dst_transform, dst_crs) -> np.ndarray:
    src_path = terrain.file_for(region_id)
    if not src_path.is_file():
        return np.zeros(dst_shape, dtype=np.float32)
    dst = np.full(dst_shape, np.nan, dtype=np.float32)
    with rasterio.open(src_path) as src:
        reproject(
            source=rasterio.band(src, 1), destination=dst,
            src_transform=src.transform, src_crs=src.crs,
            dst_transform=dst_transform, dst_crs=dst_crs,
            src_nodata=src.nodata, dst_nodata=np.nan, resampling=Resampling.bilinear,
        )
    arr = np.where(np.isfinite(dst), dst, 0.0).astype(np.float32)
    std = float(np.std(arr))
    return np.clip((arr - float(np.mean(arr))) / max(std, 1.0), -4.0, 4.0).astype(np.float32)


def _compute_sar_pol_features(vv_norm: np.ndarray, vh_norm: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Compute linear VH/VV cross-pol ratio and Dual-Pol RVI (dpRVI) from normalized dB channels."""
    vv_db = vv_norm * 8.0 - 12.0
    vh_db = vh_norm * 8.0 - 18.0
    vv_lin = np.power(10.0, vv_db / 10.0, dtype=np.float32)
    vh_lin = np.power(10.0, vh_db / 10.0, dtype=np.float32)
    vh_vv_ratio = np.clip(vh_lin / (vv_lin + 1e-6), 0.0, 1.5).astype(np.float32)
    dprvi = np.clip(4.0 * vh_lin / (vv_lin + vh_lin + 1e-6), 0.0, 2.0).astype(np.float32)
    return vh_vv_ratio, dprvi


def _local_std_5x5(arr: np.ndarray) -> np.ndarray:
    """Pure-NumPy 5x5 local standard deviation texture filter."""
    x = arr.astype(np.float32)
    p = np.pad(x, 2, mode="edge")
    p2 = p * p
    h, w = x.shape
    s1 = np.zeros((h, w), dtype=np.float32)
    s2 = np.zeros((h, w), dtype=np.float32)
    for dy in range(5):
        for dx in range(5):
            s1 += p[dy : dy + h, dx : dx + w]
            s2 += p2[dy : dy + h, dx : dx + w]
    mean1 = s1 / 25.0
    mean2 = s2 / 25.0
    return np.sqrt(np.maximum(mean2 - mean1 * mean1, 0.0)).astype(np.float32)


def _reproject_dry_optical_priors(
    region_id: str,
    dst_shape: tuple[int, int],
    dst_transform,
    dst_crs,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Fetch and reproject the most recent cached optical after_ndvi + after_mndwi rasters for region_id."""
    zeros = np.zeros(dst_shape, dtype=np.float32)
    if not region_id:
        return zeros, zeros.copy(), zeros.copy()
    try:
        from sqlalchemy import select
        from .database import analyses, engine

        with engine.connect() as conn:
            rows = conn.execute(
                select(analyses.c.after_raster)
                .where(analyses.c.region_id == region_id)
                .where(analyses.c.after_raster.is_not(None))
                .order_by(analyses.c.created_at.desc())
                .limit(10)
            ).fetchall()
    except Exception:
        return zeros, zeros.copy(), zeros.copy()

    results_root = settings.RESULTS_DIR.resolve()
    for (raster_name,) in rows:
        if not raster_name:
            continue
        candidate = (settings.RESULTS_DIR / str(raster_name)).resolve()
        if candidate.parent != results_root or not candidate.is_file():
            continue
        try:
            with rasterio.open(candidate) as opt_src:
                descriptions = list(opt_src.descriptions or [])
                if "after_ndvi" not in descriptions:
                    continue
                ndvi_idx = descriptions.index("after_ndvi") + 1
                dst_ndvi = np.full(dst_shape, np.nan, dtype=np.float32)
                reproject(
                    source=rasterio.band(opt_src, ndvi_idx),
                    destination=dst_ndvi,
                    src_transform=opt_src.transform,
                    src_crs=opt_src.crs,
                    dst_transform=dst_transform,
                    dst_crs=dst_crs,
                    src_nodata=opt_src.nodata,
                    dst_nodata=np.nan,
                    resampling=Resampling.bilinear,
                )
                valid = np.isfinite(dst_ndvi) & (dst_ndvi >= -1.5) & (dst_ndvi <= 1.5)
                if not np.any(valid):
                    continue
                ndvi_prior = np.where(valid, np.clip(dst_ndvi, -1.0, 1.0), 0.0).astype(np.float32)
                mndwi_prior = zeros.copy()
                if "after_mndwi" in descriptions:
                    mndwi_idx = descriptions.index("after_mndwi") + 1
                    dst_mndwi = np.full(dst_shape, np.nan, dtype=np.float32)
                    reproject(
                        source=rasterio.band(opt_src, mndwi_idx),
                        destination=dst_mndwi,
                        src_transform=opt_src.transform,
                        src_crs=opt_src.crs,
                        dst_transform=dst_transform,
                        dst_crs=dst_crs,
                        src_nodata=opt_src.nodata,
                        dst_nodata=np.nan,
                        resampling=Resampling.bilinear,
                    )
                    m_valid = valid & np.isfinite(dst_mndwi) & (dst_mndwi >= -1.5) & (dst_mndwi <= 1.5)
                    mndwi_prior = np.where(m_valid, np.clip(dst_mndwi, -1.0, 1.0), 0.0).astype(np.float32)
                avail = valid.astype(np.float32)
                return ndvi_prior, mndwi_prior, avail
        except Exception:
            continue
    return zeros, zeros.copy(), zeros.copy()


def _reproject_dry_ndvi_prior(
    region_id: str,
    dst_shape: tuple[int, int],
    dst_transform,
    dst_crs,
) -> tuple[np.ndarray, np.ndarray]:
    """Fetch and reproject the most recent cached optical after_ndvi raster for region_id, if available."""
    ndvi_prior, _mndwi_prior, avail = _reproject_dry_optical_priors(
        region_id, dst_shape, dst_transform, dst_crs
    )
    return ndvi_prior, avail


def _build_unet_model(
    arch: str = "canalwatch_unet",
    in_channels: int = 12,
    num_classes: int = 4,
    base_channels: int = 32,
):
    """Instantiate pure-PyTorch segmentation architectures for v1-v3 and v4 checkpoints."""
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    class DoubleConv(nn.Module):
        def __init__(self, in_ch: int, out_ch: int) -> None:
            super().__init__()
            self.net = nn.Sequential(
                nn.Conv2d(in_ch, out_ch, kernel_size=3, padding=1, bias=False),
                nn.BatchNorm2d(out_ch),
                nn.ReLU(inplace=True),
                nn.Conv2d(out_ch, out_ch, kernel_size=3, padding=1, bias=False),
                nn.BatchNorm2d(out_ch),
                nn.ReLU(inplace=True),
            )

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            return self.net(x)

    class CanalWatchUNet(nn.Module):
        def __init__(self, in_ch: int, n_cls: int, base: int) -> None:
            super().__init__()
            self.enc1 = DoubleConv(in_ch, base)
            self.enc2 = DoubleConv(base, base * 2)
            self.enc3 = DoubleConv(base * 2, base * 4)
            self.bottleneck = DoubleConv(base * 4, base * 8)
            self.pool = nn.MaxPool2d(2)
            self.up3 = nn.ConvTranspose2d(base * 8, base * 4, kernel_size=2, stride=2)
            self.dec3 = DoubleConv(base * 8, base * 4)
            self.up2 = nn.ConvTranspose2d(base * 4, base * 2, kernel_size=2, stride=2)
            self.dec2 = DoubleConv(base * 4, base * 2)
            self.up1 = nn.ConvTranspose2d(base * 2, base, kernel_size=2, stride=2)
            self.dec1 = DoubleConv(base * 2, base)
            self.head = nn.Conv2d(base, n_cls, kernel_size=1)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            e1 = self.enc1(x)
            e2 = self.enc2(self.pool(e1))
            e3 = self.enc3(self.pool(e2))
            b = self.bottleneck(self.pool(e3))
            d3 = self.dec3(torch.cat([self.up3(b), e3], dim=1))
            d2 = self.dec2(torch.cat([self.up2(d3), e2], dim=1))
            d1 = self.dec1(torch.cat([self.up1(d2), e1], dim=1))
            return self.head(d1)

    class SEBlock(nn.Module):
        def __init__(self, channels: int, reduction: int = 8) -> None:
            super().__init__()
            mid = max(4, channels // reduction)
            self.fc = nn.Sequential(
                nn.AdaptiveAvgPool2d(1),
                nn.Flatten(),
                nn.Linear(channels, mid),
                nn.ReLU(inplace=True),
                nn.Linear(mid, channels),
                nn.Sigmoid(),
            )

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            w = self.fc(x).unsqueeze(-1).unsqueeze(-1)
            return x * w

    class ResSEConv(nn.Module):
        def __init__(self, in_ch: int, out_ch: int) -> None:
            super().__init__()
            self.conv = DoubleConv(in_ch, out_ch)
            self.se = SEBlock(out_ch)
            self.skip = nn.Conv2d(in_ch, out_ch, kernel_size=1, bias=False) if in_ch != out_ch else nn.Identity()

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            return F.relu(self.se(self.conv(x)) + self.skip(x), inplace=True)

    class ASPP(nn.Module):
        def __init__(self, in_ch: int, out_ch: int, rates: tuple[int, ...] = (1, 2, 4, 6)) -> None:
            super().__init__()
            mid = max(16, out_ch // 4)
            branches = [
                nn.Sequential(
                    nn.Conv2d(in_ch, mid, kernel_size=1, bias=False),
                    nn.BatchNorm2d(mid),
                    nn.ReLU(inplace=True),
                )
            ]
            for r in rates[1:]:
                branches.append(
                    nn.Sequential(
                        nn.Conv2d(in_ch, mid, kernel_size=3, padding=r, dilation=r, bias=False),
                        nn.BatchNorm2d(mid),
                        nn.ReLU(inplace=True),
                    )
                )
            self.branches = nn.ModuleList(branches)
            self.pool_branch = nn.Sequential(
                nn.AdaptiveAvgPool2d(1),
                nn.Conv2d(in_ch, mid, kernel_size=1, bias=False),
                nn.BatchNorm2d(mid),
                nn.ReLU(inplace=True),
            )
            self.project = nn.Sequential(
                nn.Conv2d(mid * (len(self.branches) + 1), out_ch, kernel_size=1, bias=False),
                nn.BatchNorm2d(out_ch),
                nn.ReLU(inplace=True),
                nn.Dropout2d(0.1),
            )

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            bh, bw = x.shape[2], x.shape[3]
            feats = [b(x) for b in self.branches]
            p = F.interpolate(self.pool_branch(x), size=(bh, bw), mode="bilinear", align_corners=False)
            feats.append(p)
            return self.project(torch.cat(feats, dim=1))

    class ResSEASPPUNet(nn.Module):
        def __init__(self, in_ch: int, n_cls: int, base: int) -> None:
            super().__init__()
            self.enc1 = ResSEConv(in_ch, base)
            self.enc2 = ResSEConv(base, base * 2)
            self.enc3 = ResSEConv(base * 2, base * 4)
            self.enc4 = ResSEConv(base * 4, base * 8)
            self.pool = nn.MaxPool2d(2)
            self.bottleneck = ASPP(base * 8, base * 8)
            self.up4 = nn.ConvTranspose2d(base * 8, base * 8, kernel_size=2, stride=2)
            self.dec4 = ResSEConv(base * 16, base * 4)
            self.up3 = nn.ConvTranspose2d(base * 4, base * 4, kernel_size=2, stride=2)
            self.dec3 = ResSEConv(base * 8, base * 2)
            self.up2 = nn.ConvTranspose2d(base * 2, base * 2, kernel_size=2, stride=2)
            self.dec2 = ResSEConv(base * 4, base)
            self.up1 = nn.ConvTranspose2d(base, base, kernel_size=2, stride=2)
            self.dec1 = ResSEConv(base * 2, base)
            self.head = nn.Conv2d(base, n_cls, kernel_size=1)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            e1 = self.enc1(x)
            e2 = self.enc2(self.pool(e1))
            e3 = self.enc3(self.pool(e2))
            e4 = self.enc4(self.pool(e3))
            b = self.bottleneck(self.pool(e4))
            d4 = self.dec4(torch.cat([self.up4(b), e4], dim=1))
            d3 = self.dec3(torch.cat([self.up3(d4), e3], dim=1))
            d2 = self.dec2(torch.cat([self.up2(d3), e2], dim=1))
            d1 = self.dec1(torch.cat([self.up1(d2), e1], dim=1))
            return self.head(d1)

    if arch == "resse_aspp_unet":
        return ResSEASPPUNet(in_channels, num_classes, base_channels)
    if arch == "canalwatch_unet":
        return CanalWatchUNet(in_channels, num_classes, base_channels)
    raise ValueError(f"Unsupported U-Net architecture in checkpoint: {arch}")


def _predict_with_unet(raster_path: Path, region_id: str, ckpt_path: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, dict[str, Any], dict[str, Any]]:
    import torch

    with rasterio.open(raster_path) as src:
        descriptions = list(src.descriptions or [])
        band_idx = {name: i + 1 for i, name in enumerate(descriptions) if name}
        required = ("before_mndwi", "after_mndwi", "after_ndvi", "after_ndbi", "after_bsi")
        has_optical = all(k in band_idx for k in required)
        has_sar = ("after_vv_db" in band_idx) and ("after_vh_db" in band_idx)
        h, w = src.height, src.width
        def rd(name: str, default: float = 0.0) -> np.ndarray:
            return src.read(band_idx[name]).astype(np.float32) if name in band_idx else np.full((h, w), default, dtype=np.float32)

        valid_mask = rd("valid_pair_mask", 1.0) > 0.5
        vv_db = rd("after_vv_db", np.nan)
        vh_db = rd("after_vh_db", np.nan)
        vv_norm = np.where(np.isfinite(vv_db), np.clip((vv_db + 12.0) / 8.0, -3.0, 3.0), 0.0)
        vh_norm = np.where(np.isfinite(vh_db), np.clip((vh_db + 18.0) / 8.0, -3.0, 3.0), 0.0)
        jrc_occ = _reproject_jrc_occurrence((h, w), src.transform, src.crs)
        dem_norm = _reproject_dem_norm(region_id, (h, w), src.transform, src.crs)

        if has_optical:
            before_mndwi = rd("before_mndwi", np.nan)
            after_mndwi = rd("after_mndwi", np.nan)
            after_ndvi = rd("after_ndvi", np.nan)
            after_ndbi = rd("after_ndbi", np.nan)
            after_bsi = rd("after_bsi", np.nan)
            sp_loss = rd("subpixel_water_fraction_loss", 0.0)
            sp_ndbi = rd("subpixel_ndbi_change", 0.0)
            valid = valid_mask & _photo_clear(src, band_idx) & np.isfinite(before_mndwi) & np.isfinite(after_mndwi) & np.isfinite(after_ndvi) & np.isfinite(after_ndbi) & np.isfinite(after_bsi)
            clean = lambda a: np.where(np.isfinite(a), a, 0.0).astype(np.float32)
            stack = np.stack([
                clean(before_mndwi), clean(after_mndwi), clean(after_mndwi - before_mndwi),
                clean(after_ndvi), clean(after_ndbi), clean(after_bsi),
                clean(sp_loss), clean(sp_ndbi), vv_norm.astype(np.float32), vh_norm.astype(np.float32),
                jrc_occ, dem_norm,
            ], axis=0)
        elif has_sar and (UNET_SAR_V3_CKPT.is_file() or UNET_SAR_V2_CKPT.is_file() or UNET_SAR_PURE_V2_CKPT.is_file() or UNET_SAR_V1_CKPT.is_file()):
            valid = valid_mask & np.isfinite(vv_db) & np.isfinite(vh_db)
            vh_vv_ratio, dprvi = _compute_sar_pol_features(vv_norm, vh_norm)
            dry_ndvi_prior, dry_mndwi_prior, dry_opt_avail = _reproject_dry_optical_priors(
                region_id, (h, w), src.transform, src.crs
            )
            if float(np.mean(dry_opt_avail > 0.5)) < 0.05 and UNET_SAR_PURE_V2_CKPT.is_file():
                # Route regions without cached optical priors to dedicated pure-SAR U-Net
                ckpt_path = UNET_SAR_PURE_V2_CKPT
                p_ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
                if int(p_ckpt.get("in_channels", 7)) == 7:
                    vh_std_5x5 = _local_std_5x5(vh_norm)
                    stack = np.stack([
                        vv_norm.astype(np.float32),
                        vh_norm.astype(np.float32),
                        vh_vv_ratio,
                        dprvi,
                        vh_std_5x5,
                        jrc_occ,
                        dem_norm,
                    ], axis=0)
                else:
                    stack = np.stack([
                        vv_norm.astype(np.float32),
                        vh_norm.astype(np.float32),
                        vh_vv_ratio,
                        dprvi,
                        jrc_occ,
                        dem_norm,
                    ], axis=0)
            elif UNET_SAR_V3_CKPT.is_file():
                # Route SAR monsoon scans with optical priors to 12ch 2-date cross-season SAR v3 U-Net
                ckpt_path = UNET_SAR_V3_CKPT
                before_vv_db = rd("before_vv_db", np.nan)
                before_vh_db = rd("before_vh_db", np.nan)
                before_vv_norm = np.where(np.isfinite(before_vv_db), np.clip((before_vv_db + 12.0) / 8.0, -3.0, 3.0), vv_norm)
                before_vh_norm = np.where(np.isfinite(before_vh_db), np.clip((before_vh_db + 18.0) / 8.0, -3.0, 3.0), vh_norm)
                delta_vv = np.clip(vv_norm - before_vv_norm, -3.0, 3.0).astype(np.float32)
                delta_vh = np.clip(vh_norm - before_vh_norm, -3.0, 3.0).astype(np.float32)
                v3_ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
                if int(v3_ckpt.get("in_channels", 12)) == 12:
                    vh_std_5x5 = _local_std_5x5(vh_norm)
                    stack = np.stack([
                        vv_norm.astype(np.float32),
                        vh_norm.astype(np.float32),
                        vh_vv_ratio,
                        dprvi,
                        delta_vv,
                        delta_vh,
                        vh_std_5x5,
                        dry_ndvi_prior,
                        dry_mndwi_prior,
                        dry_opt_avail,
                        jrc_occ,
                        dem_norm,
                    ], axis=0)
                else:
                    stack = np.stack([
                        vv_norm.astype(np.float32),
                        vh_norm.astype(np.float32),
                        vh_vv_ratio,
                        dprvi,
                        delta_vv,
                        delta_vh,
                        dry_ndvi_prior,
                        dry_mndwi_prior,
                        dry_opt_avail,
                        jrc_occ,
                        dem_norm,
                    ], axis=0)
            elif UNET_SAR_V2_CKPT.is_file():
                ckpt_path = UNET_SAR_V2_CKPT
                stack = np.stack([
                    vv_norm.astype(np.float32),
                    vh_norm.astype(np.float32),
                    vh_vv_ratio,
                    dprvi,
                    dry_ndvi_prior,
                    dry_opt_avail,
                    jrc_occ,
                    dem_norm,
                ], axis=0)
            else:
                ckpt_path = UNET_SAR_V1_CKPT
                stack = np.stack([
                    vv_norm.astype(np.float32),
                    vh_norm.astype(np.float32),
                    (vv_norm - vh_norm).astype(np.float32),
                    jrc_occ,
                    dem_norm,
                ], axis=0)
        elif has_sar and UNET_SAR_V1_CKPT.is_file():
            # Fallback to 5-channel all-weather SAR v1 U-Net if v2 checkpoint is unavailable
            ckpt_path = UNET_SAR_V1_CKPT
            valid = valid_mask & np.isfinite(vv_db) & np.isfinite(vh_db)
            stack = np.stack([
                vv_norm.astype(np.float32),
                vh_norm.astype(np.float32),
                (vv_norm - vh_norm).astype(np.float32),
                jrc_occ,
                dem_norm,
            ], axis=0)
        else:
            raise ValueError("Saved analysis raster does not contain the optical bands (or SAR U-Net bands) required for U-Net inference.")
        meta = {
            "crs": src.crs, "transform": src.transform, "width": w, "height": h,
            "pixel_area_m2": abs(src.transform.a * src.transform.e), "has_sar": has_sar,
        }

    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)

    # Use Softmax Ensemble + 4x TTA when both ESA v1 and v2 checkpoints exist
    ensemble_ckpts = [ckpt_path]
    if ckpt_path in (UNET_ESA_CKPT, UNET_ESA_V2_CKPT) and UNET_ESA_CKPT.is_file() and UNET_ESA_V2_CKPT.is_file():
        ensemble_ckpts = [UNET_ESA_CKPT, UNET_ESA_V2_CKPT]

    prob_accum: np.ndarray | None = None
    for member_path in ensemble_ckpts:
        cache_key = (str(member_path.resolve()), member_path.stat().st_mtime)
        cached_entry = _UNET_MODEL_CACHE.get(cache_key)
        if cached_entry is None:
            m_ckpt = torch.load(member_path, map_location="cpu", weights_only=False)
            arch = str(m_ckpt.get("arch", "canalwatch_unet"))
            pad_divisor = int(m_ckpt.get("pad_divisor", 16 if arch == "resse_aspp_unet" else 8))
            net = _build_unet_model(
                arch,
                int(m_ckpt["in_channels"]),
                int(m_ckpt["num_classes"]),
                int(m_ckpt.get("base_channels", 48 if arch == "resse_aspp_unet" else 32)),
            )
            state_dict = {
                (k[7:] if k.startswith("module.") else k): v
                for k, v in m_ckpt["model_state_dict"].items()
            }
            net.load_state_dict(state_dict)
            net.eval()
            meta_ckpt = {
                "channel_mean": m_ckpt["channel_mean"],
                "channel_std": m_ckpt["channel_std"],
                "pad_divisor": pad_divisor,
            }
            _UNET_MODEL_CACHE[cache_key] = (net, meta_ckpt)
        else:
            net, meta_ckpt = cached_entry

        pad_divisor = int(meta_ckpt.get("pad_divisor", 8))
        pad_h = (pad_divisor - h % pad_divisor) % pad_divisor
        pad_w = (pad_divisor - w % pad_divisor) % pad_divisor

        m_mean = np.asarray(meta_ckpt["channel_mean"], dtype=np.float32)[:, None, None]
        m_std = np.maximum(np.asarray(meta_ckpt["channel_std"], dtype=np.float32)[:, None, None], 1e-4)
        m_norm = np.clip((stack - m_mean) / m_std, -6.0, 6.0)
        if pad_h or pad_w:
            m_norm = np.pad(m_norm, ((0, 0), (0, pad_h), (0, pad_w)), mode="reflect")
        with torch.no_grad():
            x = torch.from_numpy(m_norm[None, ...])
            p0 = torch.softmax(net(x), dim=1)
            p1 = torch.flip(torch.softmax(net(torch.flip(x, dims=[3])), dim=1), dims=[3])
            p2 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2])), dim=1), dims=[2])
            p3 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2, 3])), dim=1), dims=[2, 3])
            p_tta = (0.25 * (p0 + p1 + p2 + p3))[0, :, :h, :w].numpy()
        prob_accum = p_tta if prob_accum is None else (prob_accum + p_tta)

    probs_chw = (prob_accum / len(ensemble_ckpts)) if prob_accum is not None else np.zeros((len(CLASSES), h, w), dtype=np.float32)
    probs = np.transpose(probs_chw, (1, 2, 0)).astype(np.float32)
    pred_cls = np.where(valid, np.argmax(probs, axis=-1), -1).astype(np.int8)
    info = {
        "model_mode": f"pytorch_unet_ensemble_tta_{ckpt.get('label_mode', 'pretrained')}" if len(ensemble_ckpts) > 1 else f"pytorch_unet_{ckpt.get('label_mode', 'pretrained')}",
        "trained_at": ckpt.get("trained_at"),
        "training_samples": 0,
        "best_val_miou": ckpt.get("best_val_miou"),
        "checkpoint": "ensemble(v1+v2)+4xTTA" if len(ensemble_ckpts) > 1 else ckpt_path.name,
    }
    return probs, pred_cls, valid, meta, info


def predict_analysis(
    analysis_id: str,
    region_id: str,
    raster_path: Path,
    *,
    min_probability: float = 0.55,
    max_features: int = 250,
    engine: str = "auto",
) -> dict[str, Any]:
    """Run pixel-level ML classification (PyTorch U-Net if available, else linear) and vectorize top candidates."""
    if not raster_path.is_file():
        raise FileNotFoundError("Saved analysis GeoTIFF raster is not available on disk.")

    unet_ckpt = active_unet_checkpoint() if engine in ("auto", "unet") else None
    ckpt_sig = "linear"
    if unet_ckpt is not None and unet_ckpt.is_file():
        mtimes = [int(unet_ckpt.stat().st_mtime)]
        if unet_ckpt in (UNET_ESA_CKPT, UNET_ESA_V2_CKPT) and UNET_ESA_CKPT.is_file() and UNET_ESA_V2_CKPT.is_file():
            mtimes = [int(UNET_ESA_CKPT.stat().st_mtime), int(UNET_ESA_V2_CKPT.stat().st_mtime)]
        ckpt_sig = f"{unet_ckpt.stem}_{'_'.join(map(str, mtimes))}"
    cache_file = ML_CACHE_DIR / f"{analysis_id}_{engine}_{ckpt_sig}_{min_probability:.2f}_{max_features}_{_input_stamp(region_id, raster_path)}.json"
    if cache_file.is_file():
        try:
            cached_payload = json.loads(cache_file.read_text(encoding="utf-8"))
            cached_payload["cached"] = True
            return cached_payload
        except (OSError, json.JSONDecodeError):
            pass

    used_unet = False
    model_info: dict[str, Any] = {}
    if unet_ckpt is not None:
        try:
            probs, pred_cls, valid, meta, model_info = _predict_with_unet(raster_path, region_id, unet_ckpt)
            used_unet = True
        except Exception:
            if engine == "unet":
                raise
            used_unet = False

    if not used_unet:
        model = load_model(region_id)
        cube, valid, meta = _extract_feature_cube(raster_path)
        probs, pred_cls = _predict_cube(cube, valid, model)
        model_info = {
            "model_mode": model["model_mode"],
            "trained_at": model.get("trained_at"),
            "training_samples": model.get("training_samples", 0),
        }

    pixel_area_m2 = float(meta["pixel_area_m2"])
    valid_count = int(np.count_nonzero(valid))
    class_summary: dict[str, Any] = {}
    for idx, cls_name in enumerate(CLASSES):
        mask = valid & (pred_cls == idx)
        count = int(np.count_nonzero(mask))
        mean_p = float(np.mean(probs[:, :, idx][mask])) if count else 0.0
        class_summary[cls_name] = {
            "pixel_count": count,
            "area_ha": round(count * pixel_area_m2 / 10_000.0, 3),
            "share_pct": round((count / valid_count) * 100.0, 2) if valid_count else 0.0,
            "mean_probability": round(mean_p, 3),
        }

    # Vectorize high-probability change classes (bare_fill_or_built & vegetation_blockage)
    to_wgs84 = Transformer.from_crs(meta["crs"], "EPSG:4326", always_xy=True).transform
    features: list[dict[str, Any]] = []
    min_pixels = 4
    for target_idx in (1, 2):
        cls_name = CLASSES[target_idx]
        prob_band = probs[:, :, target_idx]
        mask = valid & (pred_cls == target_idx) & (prob_band >= min_probability)
        if not np.any(mask):
            continue
        for geom_raw, val in shapes(mask.astype(np.uint8), mask=mask, transform=meta["transform"]):
            if int(val) != 1:
                continue
            geom_local = shape_geometry(geom_raw)
            if geom_local.area < min_pixels * pixel_area_m2 * 0.9:
                continue
            geom_wgs = transform_geometry(to_wgs84, geom_local)
            if geom_wgs.is_empty:
                continue
            # Sample mean probability at centroid pixel
            cx, cy = geom_local.centroid.x, geom_local.centroid.y
            r, c = rowcol(meta["transform"], cx, cy)
            r = max(0, min(meta["height"] - 1, int(r)))
            c = max(0, min(meta["width"] - 1, int(c)))
            p_val = float(prob_band[r, c])
            geom_mapping = mapping(geom_wgs)
            area_props = polygon_area_properties(geom_mapping)
            features.append({
                "type": "Feature",
                "geometry": geom_mapping,
                "properties": {
                    "predicted_class": cls_name,
                    "probability": round(p_val, 3),
                    "model_mode": model_info["model_mode"],
                    "region_id": region_id,
                    "analysis_id": analysis_id,
                    **area_props,
                },
            })

    features.sort(key=lambda f: (f["properties"].get("area_m2", 0.0), f["properties"].get("probability", 0.0)), reverse=True)
    features = features[:max_features]

    payload = {
        "analysis_id": analysis_id,
        "region_id": region_id,
        "engine_used": "pytorch_unet" if used_unet else "linear_softmax",
        "model_mode": model_info["model_mode"],
        "checkpoint": model_info.get("checkpoint"),
        "best_val_miou": model_info.get("best_val_miou"),
        "trained_at": model_info.get("trained_at"),
        "training_samples": model_info.get("training_samples", 0),
        "sar_features_used": bool(meta["has_sar"]),
        "min_probability_threshold": min_probability,
        "valid_pixel_count": valid_count,
        "class_summary": class_summary,
        "feature_count": len(features),
        "geojson": {"type": "FeatureCollection", "features": features},
        "cached": False,
        "caveat": (
            SAR_LABEL_CAVEAT
            if used_unet and "sar_monsoon" in str(model_info.get("checkpoint") or "")
            else "12-channel PyTorch U-Net inference (pre-trained on ESA WorldCover 10 m 2021 CC BY 4.0); "
            "fine-tune and verify with 2026 field_verified labels before operational or legal decisions."
            if used_unet
            else (
                "Field-trained multinomial classifier output; review flagged polygons before action."
                if model_info["model_mode"] == "field_trained"
                else "Experimental physics-bootstrapped ML probability overlay (uncalibrated). Import field-verified labels and train via /api/v1/models/train before operational decisions."
            )
        ),
    }
    if used_unet or unet_ckpt is None:  # a stand-in answer after a U-Net failure is not kept
        try:
            ML_CACHE_DIR.mkdir(parents=True, exist_ok=True)
            part = cache_file.with_suffix(f".{uuid4().hex[:8]}.part")
            part.write_text(json.dumps(payload), encoding="utf-8")
            part.replace(cache_file)
        except OSError:
            pass
    return payload


def train_from_observations(
    region_id: str,
    raster_path: Path,
    verified_observations: list[dict[str, Any]],
    *,
    l2_reg: float = 0.05,
    epochs: int = 350,
    lr: float = 0.25,
) -> dict[str, Any]:
    """Train multinomial logistic regression from field_verified observations & save weights."""
    cube, valid, meta = _extract_feature_cube(raster_path)
    to_local = Transformer.from_crs("EPSG:4326", meta["crs"], always_xy=True)

    X_train_rows: list[np.ndarray] = []
    y_train_rows: list[int] = []
    X_hold_rows: list[np.ndarray] = []
    y_hold_rows: list[int] = []

    for obs in verified_observations:
        cat = str(obs.get("category") or "").strip().lower()
        if cat not in LABEL_TO_CLASS_INDEX:
            continue
        geom_json = obs.get("geometry_json")
        if not geom_json:
            continue
        geom = shape_geometry(geom_json)
        pt = geom.representative_point()
        x, y = to_local.transform(pt.x, pt.y)
        r, c = rowcol(meta["transform"], x, y)
        r, c = int(r), int(c)
        if not (0 <= r < meta["height"] and 0 <= c < meta["width"]) or not valid[r, c]:
            continue
        feat = cube[r, c]
        label = LABEL_TO_CLASS_INDEX[cat]
        role = str(obs.get("validation_role") or "calibration").lower()
        if role == "holdout":
            X_hold_rows.append(feat)
            y_hold_rows.append(label)
        else:
            X_train_rows.append(feat)
            y_train_rows.append(label)

    if len(X_train_rows) < 8 or len(set(y_train_rows)) < 2:
        raise ValueError(
            f"Need at least 8 valid field-verified calibration labels spanning 2+ classes "
            f"(found {len(X_train_rows)} valid samples across {len(set(y_train_rows))} class(es))."
        )

    X_tr = np.asarray(X_train_rows, dtype=np.float64)
    y_tr = np.asarray(y_train_rows, dtype=np.int64)
    means = np.mean(X_tr, axis=0)
    stds = np.maximum(np.std(X_tr, axis=0), 1e-4)
    Xn = np.clip((X_tr - means) / stds, -6.0, 6.0)

    n_samples, n_features = Xn.shape
    n_classes = len(CLASSES)
    W = np.zeros((n_classes, n_features), dtype=np.float64)
    b = np.zeros(n_classes, dtype=np.float64)
    Y_onehot = np.eye(n_classes, dtype=np.float64)[y_tr]

    for _ in range(epochs):
        P = _softmax(Xn @ W.T + b)
        diff = (P - Y_onehot) / n_samples
        grad_W = diff.T @ Xn + l2_reg * W
        grad_b = np.sum(diff, axis=0)
        W -= lr * grad_W
        b -= lr * grad_b

    tr_preds = np.argmax(_softmax(Xn @ W.T + b), axis=1)
    tr_acc = float(np.mean(tr_preds == y_tr))

    holdout_metrics: dict[str, Any] = {"samples": len(X_hold_rows), "accuracy": None}
    if X_hold_rows:
        X_ho = np.clip((np.asarray(X_hold_rows, dtype=np.float64) - means) / stds, -6.0, 6.0)
        y_ho = np.asarray(y_hold_rows, dtype=np.int64)
        ho_preds = np.argmax(_softmax(X_ho @ W.T + b), axis=1)
        holdout_metrics["accuracy"] = round(float(np.mean(ho_preds == y_ho)), 4)

    artifact = {
        "region_id": region_id,
        "model_mode": "field_trained",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "training_samples": int(n_samples),
        "feature_names": FEATURE_NAMES,
        "classes": CLASSES,
        "means": [round(float(v), 6) for v in means],
        "stds": [round(float(v), 6) for v in stds],
        "weights": [[round(float(v), 6) for v in row] for row in W],
        "bias": [round(float(v), 6) for v in b],
        "metrics": {
            "train_accuracy": round(tr_acc, 4),
            "holdout": holdout_metrics,
        },
    }
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    model_path(region_id).write_text(json.dumps(artifact, indent=2), encoding="utf-8")
    return artifact
