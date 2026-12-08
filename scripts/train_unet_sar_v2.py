"""Train & ablate Sentinel-1 SAR monsoon ResSEASPPUNet v2 (VH/VV + dpRVI + dry-season NDVI prior).

Reuses cached 2021 tiles in .data/cache/tiles_v4/{train,val,test} with zero downloads:
  - Arm 1 (sar_pol_only, 6ch):
      [vv_norm, vh_norm, vh_vv_ratio, dprvi, jrc_occ, dem_norm]
  - Arm 2 (sar_v2_ndvi_prior, 8ch -> saved to unet_sar_monsoon_v2.pt):
      [vv_norm, vh_norm, vh_vv_ratio, dprvi, dry_ndvi_prior, dry_ndvi_available, jrc_occ, dem_norm]
    Trained with monsoon-drift + 25% modality-dropout augmentation on dry_ndvi_prior so
    evaluation with drifted/blurred NDVI prior reflects realistic monsoon usage and pure-SAR
    fallback stays intact when dry optical is unavailable.
"""
from __future__ import annotations

import copy
import ctypes
import json
import os
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Set BLAS thread caps before importing numpy/torch
THREADS = 6
os.environ["OMP_NUM_THREADS"] = str(THREADS)
os.environ["MKL_NUM_THREADS"] = str(THREADS)
os.environ["OPENBLAS_NUM_THREADS"] = str(THREADS)
os.environ["NUMEXPR_NUM_THREADS"] = str(THREADS)

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import torch  # noqa: E402
import torch.nn as nn  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from torch.utils.data import DataLoader, Dataset  # noqa: E402

from canalwatchai import ml_classifier, settings  # noqa: E402

TILES_DIR = settings.DATA_DIR / "cache" / "tiles_v4"
V1_METRICS_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v1.metrics.json"
V2_CKPT_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v2.pt"
V2_METRICS_PATH = V2_CKPT_PATH.with_suffix(".metrics.json")
ABLATION_DOC_PATH = ROOT / "docs" / "guides" / "sar-unet-v2-ablation.md"

CLASSES = ml_classifier.CLASSES
IGNORE_INDEX = 255

ARM1_CHANNELS = [
    "sar_vv_db_norm",
    "sar_vh_db_norm",
    "sar_vh_vv_ratio",
    "sar_dprvi",
    "jrc_water_occurrence",
    "copdem_elevation_norm",
]

ARM2_CHANNELS = [
    "sar_vv_db_norm",
    "sar_vh_db_norm",
    "sar_vh_vv_ratio",
    "sar_dprvi",
    "dry_ndvi_prior",
    "dry_ndvi_available",
    "jrc_water_occurrence",
    "copdem_elevation_norm",
]


def compute_sar_pol_features(vv_norm: np.ndarray, vh_norm: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Compute linear VH/VV cross-pol ratio and Dual-Pol RVI (dpRVI) from normalized dB channels."""
    vv_db = vv_norm * 8.0 - 12.0
    vh_db = vh_norm * 8.0 - 18.0
    vv_lin = np.power(10.0, vv_db / 10.0, dtype=np.float32)
    vh_lin = np.power(10.0, vh_db / 10.0, dtype=np.float32)
    vh_vv_ratio = np.clip(vh_lin / (vv_lin + 1e-6), 0.0, 1.5).astype(np.float32)
    dprvi = np.clip(4.0 * vh_lin / (vv_lin + vh_lin + 1e-6), 0.0, 2.0).astype(np.float32)
    return vh_vv_ratio, dprvi


def _box_blur_3x3(arr: np.ndarray) -> np.ndarray:
    """Pure-NumPy 3x3 mean filter for seasonal spatial drift simulation."""
    p = np.pad(arr.astype(np.float32), 1, mode="edge")
    return (
        p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:]
        + p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:]
        + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
    ) / 9.0


def _extract_arm1_6ch(raw12: np.ndarray) -> np.ndarray:
    vv = raw12[8].astype(np.float32)
    vh = raw12[9].astype(np.float32)
    vh_vv_ratio, dprvi = compute_sar_pol_features(vv, vh)
    jrc = raw12[10].astype(np.float32)
    dem = raw12[11].astype(np.float32)
    return np.stack([vv, vh, vh_vv_ratio, dprvi, jrc, dem], axis=0).astype(np.float32)


def _extract_arm2_8ch(
    raw12: np.ndarray,
    *,
    prior_mode: str = "clean",
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    vv = raw12[8].astype(np.float32)
    vh = raw12[9].astype(np.float32)
    vh_vv_ratio, dprvi = compute_sar_pol_features(vv, vh)
    jrc = raw12[10].astype(np.float32)
    dem = raw12[11].astype(np.float32)
    ndvi_clean = np.clip(raw12[3].astype(np.float32), -1.0, 1.0)

    if prior_mode == "clean":
        ndvi_prior = ndvi_clean
        ndvi_avail = np.ones_like(ndvi_clean, dtype=np.float32)
    elif prior_mode == "none":
        ndvi_prior = np.zeros_like(ndvi_clean, dtype=np.float32)
        ndvi_avail = np.zeros_like(ndvi_clean, dtype=np.float32)
    elif prior_mode == "drifted_det":
        assert rng is not None
        blurred = _box_blur_3x3(ndvi_clean)
        noise = rng.normal(0.0, 0.05, size=blurred.shape).astype(np.float32)
        ndvi_prior = np.clip(blurred + noise, -1.0, 1.0).astype(np.float32)
        ndvi_avail = np.ones_like(ndvi_clean, dtype=np.float32)
    elif prior_mode == "train_aug":
        assert rng is not None
        if float(rng.random()) < 0.25:
            ndvi_prior = np.zeros_like(ndvi_clean, dtype=np.float32)
            ndvi_avail = np.zeros_like(ndvi_clean, dtype=np.float32)
        else:
            ndvi_work = _box_blur_3x3(ndvi_clean) if float(rng.random()) < 0.5 else ndvi_clean
            noise = rng.normal(0.0, 0.05, size=ndvi_work.shape).astype(np.float32)
            bias = float(rng.uniform(-0.04, 0.04))
            ndvi_prior = np.clip(ndvi_work + noise + bias, -1.0, 1.0).astype(np.float32)
            ndvi_avail = np.ones_like(ndvi_clean, dtype=np.float32)
    else:
        raise ValueError(f"Unsupported prior_mode: {prior_mode}")

    return np.stack(
        [vv, vh, vh_vv_ratio, dprvi, ndvi_prior, ndvi_avail, jrc, dem],
        axis=0,
    ).astype(np.float32)


def _list_valid_sar_files(split: str) -> list[Path]:
    all_files = sorted((TILES_DIR / split).glob("*.npz"))
    kept: list[Path] = []
    for f in all_files:
        with np.load(f) as d:
            img = d["image"]
            if float(np.mean(img[8] != 0.0)) > 0.15:
                kept.append(f)
    return kept if kept else all_files


def _compute_stats(files: list[Path], extractor) -> tuple[np.ndarray, np.ndarray]:
    with np.load(files[0]) as d0:
        c = extractor(d0["image"].astype(np.float32)).shape[0]
    ch_sum = np.zeros(c, dtype=np.float64)
    ch_sq = np.zeros(c, dtype=np.float64)
    n_px = 0
    for f in files:
        with np.load(f) as d:
            stack = extractor(d["image"].astype(np.float32))
            v = d["valid"] > 0
            if np.any(v):
                vals = stack[:, v].astype(np.float64)
                ch_sum += np.sum(vals, axis=1)
                ch_sq += np.sum(vals ** 2, axis=1)
                n_px += int(vals.shape[1])
    mean = (ch_sum / max(1, n_px)).astype(np.float32)
    var = np.maximum((ch_sq / max(1, n_px)) - mean.astype(np.float64) ** 2, 1e-4)
    return mean, np.sqrt(var).astype(np.float32)


class SarV2Dataset(Dataset):
    def __init__(
        self,
        files: list[Path],
        mean: np.ndarray,
        std: np.ndarray,
        *,
        arm: str,
        prior_mode: str = "clean",
        augment: bool = False,
        seed_offset: int = 0,
    ) -> None:
        self.files = files
        self.mean = mean[:, None, None].astype(np.float32)
        self.std = np.maximum(std[:, None, None], 1e-4).astype(np.float32)
        self.arm = arm
        self.prior_mode = prior_mode
        self.augment = augment
        self.seed_offset = seed_offset

    def __len__(self) -> int:
        return len(self.files)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        with np.load(self.files[idx]) as d:
            raw12 = d["image"].astype(np.float32)
            mask = d["mask"].astype(np.int64)

        if self.arm == "arm1":
            feat = _extract_arm1_6ch(raw12)
        elif self.arm == "arm2":
            if self.prior_mode == "drifted_det":
                rng = np.random.default_rng(self.seed_offset + idx)
            elif self.prior_mode == "train_aug":
                rng = np.random.default_rng()
            else:
                rng = None
            feat = _extract_arm2_8ch(raw12, prior_mode=self.prior_mode, rng=rng)
        else:
            raise ValueError(f"Unsupported arm: {self.arm}")

        img = np.clip((feat - self.mean) / self.std, -6.0, 6.0)
        if self.augment:
            if random.random() < 0.5:
                img = np.flip(img, axis=2).copy()
                mask = np.flip(mask, axis=1).copy()
            if random.random() < 0.5:
                img = np.flip(img, axis=1).copy()
                mask = np.flip(mask, axis=0).copy()
            k = random.randint(0, 3)
            if k:
                img = np.rot90(img, k, axes=(1, 2)).copy()
                mask = np.rot90(mask, k, axes=(0, 1)).copy()
        return torch.from_numpy(img), torch.from_numpy(mask)


class CombinedSegLoss(nn.Module):
    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        ce = F.cross_entropy(logits, targets, ignore_index=IGNORE_INDEX, label_smoothing=0.03)
        valid = targets != IGNORE_INDEX
        if not valid.any():
            return ce
        probs = F.softmax(logits.float(), dim=1)
        num_cls = logits.shape[1]
        safe_targets = torch.where(valid, targets, torch.zeros_like(targets))
        one_hot = F.one_hot(safe_targets, num_classes=num_cls).permute(0, 3, 1, 2).float()
        vf = valid.unsqueeze(1).float()
        p_m, t_m = probs * vf, one_hot * vf
        inter = (p_m * t_m).sum(dim=(0, 2, 3))
        union = (p_m + t_m).sum(dim=(0, 2, 3))
        present = t_m.sum(dim=(0, 2, 3)) > 0
        dice = (
            1.0 - ((2.0 * inter[present] + 1e-4) / (union[present] + 1e-4)).mean()
            if present.any()
            else ce.new_tensor(0.0)
        )
        return ce + 0.35 * dice


def _eval_confusion(conf: np.ndarray) -> dict[str, Any]:
    tp = np.diag(conf).astype(np.float64)
    fp = np.sum(conf, axis=0).astype(np.float64) - tp
    fn = np.sum(conf, axis=1).astype(np.float64) - tp
    denom = tp + fp + fn
    iou = np.where(denom > 0, tp / np.maximum(denom, 1.0), np.nan)
    per_cls = {
        cls_name: (round(float(iou[i]), 4) if np.isfinite(iou[i]) else None)
        for i, cls_name in enumerate(CLASSES)
    }
    return {
        "miou": round(float(np.nanmean(iou)) if np.any(np.isfinite(iou)) else 0.0, 4),
        "pixel_accuracy": round(float(np.sum(tp) / max(1.0, float(np.sum(conf)))), 4),
        "per_class_iou": per_cls,
    }


def _eval_loader_tta(model: nn.Module, loader: DataLoader, device: torch.device) -> dict[str, Any]:
    model.eval()
    use_amp = device.type == "cuda"
    conf = np.zeros((len(CLASSES), len(CLASSES)), dtype=np.int64)
    with torch.no_grad():
        for imgs, masks in loader:
            imgs = imgs.to(device, non_blocking=use_amp)
            with torch.amp.autocast("cuda", enabled=use_amp):
                p0 = F.softmax(model(imgs), dim=1)
                p1 = torch.flip(F.softmax(model(torch.flip(imgs, dims=[3])), dim=1), dims=[3])
                p2 = torch.flip(F.softmax(model(torch.flip(imgs, dims=[2])), dim=1), dims=[2])
                p3 = torch.flip(F.softmax(model(torch.flip(imgs, dims=[2, 3])), dim=1), dims=[2, 3])
                preds = torch.argmax(0.25 * (p0 + p1 + p2 + p3), dim=1).cpu().numpy()
            t_np = masks.numpy()
            valid = t_np != IGNORE_INDEX
            if np.any(valid):
                conf += np.bincount(t_np[valid] * 4 + preds[valid], minlength=16).reshape(4, 4)
    return _eval_confusion(conf)


def _train_arm(
    *,
    tag: str,
    in_channels: int,
    train_ds: Dataset,
    val_ds: Dataset,
    device: torch.device,
    epochs: int = 20,
    base_channels: int = 24,
) -> tuple[nn.Module, float, list[dict[str, Any]]]:
    random.seed(42)
    np.random.seed(42)
    torch.manual_seed(42)
    if device.type == "cuda":
        torch.cuda.manual_seed_all(42)

    use_amp = device.type == "cuda"
    train_loader = DataLoader(
        train_ds,
        batch_size=min(16, max(2, len(train_ds))),
        shuffle=True,
        drop_last=True,
        pin_memory=use_amp,
    )
    val_loader = DataLoader(val_ds, batch_size=16, shuffle=False, pin_memory=use_amp)

    model = ml_classifier._build_unet_model("resse_aspp_unet", in_channels, len(CLASSES), base_channels).to(device)
    criterion = CombinedSegLoss()
    opt = torch.optim.AdamW(model.parameters(), lr=1.2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=2e-5)
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    best_val = -1.0
    best_state: dict[str, torch.Tensor] | None = None
    history: list[dict[str, Any]] = []
    t0 = time.perf_counter()

    for epoch in range(1, epochs + 1):
        model.train()
        loss_sum, steps = 0.0, 0
        for imgs, masks in train_loader:
            imgs = imgs.to(device, non_blocking=use_amp)
            masks = masks.to(device, non_blocking=use_amp)
            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", enabled=use_amp):
                loss = criterion(model(imgs), masks)
            scaler.scale(loss).backward()
            scaler.unscale_(opt)
            nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            scaler.step(opt)
            scaler.update()
            loss_sum += float(loss.item())
            steps += 1
        sched.step()

        model.eval()
        conf = np.zeros((4, 4), dtype=np.int64)
        with torch.no_grad():
            for imgs, masks in val_loader:
                imgs = imgs.to(device, non_blocking=use_amp)
                with torch.amp.autocast("cuda", enabled=use_amp):
                    preds = torch.argmax(model(imgs), dim=1).cpu().numpy()
                t_np = masks.numpy()
                valid = t_np != IGNORE_INDEX
                if np.any(valid):
                    conf += np.bincount(t_np[valid] * 4 + preds[valid], minlength=16).reshape(4, 4)

        m = _eval_confusion(conf)
        tr_loss = round(loss_sum / max(1, steps), 4)
        veg_iou = m["per_class_iou"].get("vegetation_blockage")
        history.append({"epoch": epoch, "train_loss": tr_loss, "val_miou": m["miou"], "val_veg_iou": veg_iou})

        saved = ""
        if m["miou"] > best_val:
            best_val = m["miou"]
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
            saved = " [BEST]"
        if epoch == 1 or epoch % 5 == 0 or saved:
            print(
                f"[{tag}] Epoch {epoch:02d}/{epochs} ({(time.perf_counter() - t0) / 60:.1f}m) | "
                f"loss={tr_loss:.4f} | val_mIoU={m['miou']:.4f} | veg_IoU={veg_iou:.4f} | "
                f"acc={m['pixel_accuracy']:.4f}{saved}",
                flush=True,
            )

    best_model = ml_classifier._build_unet_model("resse_aspp_unet", in_channels, len(CLASSES), base_channels).to(device)
    assert best_state is not None
    best_model.load_state_dict(best_state)
    best_model.eval()
    return best_model, float(best_val), history


def _fmt_pct(v: float | None) -> str:
    return f"{v * 100:.2f}%" if v is not None else "n/a"


def _write_ablation_doc(
    v1_ref: dict[str, Any] | None,
    arm1_test: dict[str, Any],
    arm1_best_val: float,
    arm2_best_val: float,
    arm2_clean: dict[str, Any],
    arm2_drifted: dict[str, Any],
    arm2_no_prior: dict[str, Any],
    n_train: int,
    n_val: int,
    n_test: int,
) -> None:
    v1_tm = (v1_ref or {}).get("test_metrics") or {}
    v1_cls = v1_tm.get("per_class_iou") or {}
    v1_val = (v1_ref or {}).get("best_val_miou")

    rows = [
        ("`v1` baseline (5ch pure SAR)", v1_val, v1_tm),
        ("Arm 1: 6ch pure SAR (+ VH/VV + dpRVI)", arm1_best_val, arm1_test),
        ("Arm 2 (`v2` honest): 8ch + drifted NDVI prior", arm2_best_val, arm2_drifted),
        ("Arm 2 (`v2` clean): 8ch + clean NDVI prior", arm2_best_val, arm2_clean),
        ("Arm 2 (`v2` fallback): 8ch without NDVI prior", arm2_best_val, arm2_no_prior),
    ]

    lines = [
        "# Sentinel-1 SAR Monsoon U-Net v2 Ablation",
        "",
        f"Evaluated on cached `.data/cache/tiles_v4` SAR-valid tiles "
        f"(**{n_train} train / {n_val} val / {n_test} test**, `mean(vv != 0) > 0.15`), "
        "`ResSEASPPUNet(base_channels=24)`, 20 epochs, `4x_flip` TTA on test.",
        "",
        "| Model / Eval Mode | Best Val mIoU | Test mIoU | Pixel Acc | Open Water IoU | Bare Fill/Built IoU | Veg Blockage IoU | Unchanged Land IoU |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for label, bval, tm in rows:
        cls = tm.get("per_class_iou") or {}
        lines.append(
            f"| {label} | {_fmt_pct(bval)} | {_fmt_pct(tm.get('miou'))} | {_fmt_pct(tm.get('pixel_accuracy'))} | "
            f"{_fmt_pct(cls.get('open_water'))} | {_fmt_pct(cls.get('bare_fill_or_built'))} | "
            f"**{_fmt_pct(cls.get('vegetation_blockage'))}** | {_fmt_pct(cls.get('unchanged_land'))} |"
        )

    v1_veg = v1_cls.get("vegetation_blockage")
    arm1_veg = (arm1_test.get("per_class_iou") or {}).get("vegetation_blockage")
    drift_veg = (arm2_drifted.get("per_class_iou") or {}).get("vegetation_blockage")
    lines.extend([
        "",
        "## Key Takeaways",
        f"- **Baseline (`v1`):** test mIoU {_fmt_pct(v1_tm.get('miou'))}, vegetation_blockage IoU {_fmt_pct(v1_veg)}.",
        f"- **Pure SAR polarimetric ratios (Arm 1: VH/VV + dpRVI):** test mIoU {_fmt_pct(arm1_test.get('miou'))}, vegetation_blockage IoU {_fmt_pct(arm1_veg)}.",
        f"- **With drifted dry-season NDVI prior (Arm 2 honest monsoon eval):** test mIoU {_fmt_pct(arm2_drifted.get('miou'))}, vegetation_blockage IoU {_fmt_pct(drift_veg)}.",
        f"- **Fallback when no dry-season NDVI prior exists (Arm 2 `available=0`):** test mIoU {_fmt_pct(arm2_no_prior.get('miou'))}, vegetation_blockage IoU {_fmt_pct((arm2_no_prior.get('per_class_iou') or {}).get('vegetation_blockage'))}.",
    ])
    ABLATION_DOC_PATH.parent.mkdir(parents=True, exist_ok=True)
    ABLATION_DOC_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    torch.set_num_threads(THREADS)
    try:
        torch.set_num_interop_threads(2)
    except RuntimeError:
        pass
    if sys.platform == "win32":
        try:
            k32 = ctypes.windll.kernel32
            k32.GetCurrentProcess.restype = ctypes.c_void_p
            k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
            k32.SetPriorityClass.restype = ctypes.c_int
            k32.SetPriorityClass(k32.GetCurrentProcess(), 0x00004000)
        except Exception:
            pass

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_amp = device.type == "cuda"
    dev_label = torch.cuda.get_device_name(0) if use_amp else "cpu"

    train_files = _list_valid_sar_files("train")
    val_files = _list_valid_sar_files("val")
    test_files = _list_valid_sar_files("test")
    print(
        f"[sar_unet_v2] device={device} ({dev_label}) | amp={use_amp} | "
        f"train={len(train_files)} | val={len(val_files)} | test={len(test_files)}",
        flush=True,
    )

    # ------------------------------------------------------------------
    # Arm 1: 6-channel pure SAR (+ VH/VV ratio + dpRVI, no optical)
    # ------------------------------------------------------------------
    mean1, std1 = _compute_stats(train_files, _extract_arm1_6ch)
    arm1_train = SarV2Dataset(train_files, mean1, std1, arm="arm1", augment=True)
    arm1_val = SarV2Dataset(val_files, mean1, std1, arm="arm1", augment=False)
    arm1_test = SarV2Dataset(test_files, mean1, std1, arm="arm1", augment=False)

    print("\n=== Arm 1: 6-channel Pure SAR (VV, VH, VH/VV, dpRVI, JRC, DEM) ===", flush=True)
    arm1_model, arm1_best_val, arm1_hist = _train_arm(
        tag="arm1_pol",
        in_channels=6,
        train_ds=arm1_train,
        val_ds=arm1_val,
        device=device,
        epochs=20,
        base_channels=24,
    )
    arm1_test_loader = DataLoader(arm1_test, batch_size=16, shuffle=False, pin_memory=use_amp)
    arm1_test_metrics = {"tiles": len(test_files), **_eval_loader_tta(arm1_model, arm1_test_loader, device)}
    print(f"[arm1_pol] TEST (4x TTA): {json.dumps(arm1_test_metrics)}", flush=True)

    # ------------------------------------------------------------------
    # Arm 2: 8-channel SAR + dry-season NDVI prior + availability flag
    # ------------------------------------------------------------------
    mean2, std2 = _compute_stats(train_files, lambda r: _extract_arm2_8ch(r, prior_mode="clean"))
    mean2[5] = 0.0
    std2[5] = 1.0

    arm2_train = SarV2Dataset(train_files, mean2, std2, arm="arm2", prior_mode="train_aug", augment=True)
    arm2_val = SarV2Dataset(val_files, mean2, std2, arm="arm2", prior_mode="drifted_det", augment=False, seed_offset=1000)

    print("\n=== Arm 2: 8-channel SAR + Dry-Season NDVI Prior (drifted val & modality dropout) ===", flush=True)
    arm2_model, arm2_best_val, arm2_hist = _train_arm(
        tag="arm2_ndvi",
        in_channels=8,
        train_ds=arm2_train,
        val_ds=arm2_val,
        device=device,
        epochs=20,
        base_channels=24,
    )

    ml_classifier.MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_ckpt = V2_CKPT_PATH.with_suffix(".pt.tmp")
    torch.save({
        "arch": "resse_aspp_unet",
        "pad_divisor": 16,
        "in_channels": 8,
        "num_classes": len(CLASSES),
        "base_channels": 24,
        "channel_names": ARM2_CHANNELS,
        "classes": CLASSES,
        "channel_mean": mean2.tolist(),
        "channel_std": std2.tolist(),
        "label_mode": "sar_all_weather_monsoon_v2_ndvi_prior",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "best_val_miou": arm2_best_val,
        "model_state_dict": {k: v.detach().cpu() for k, v in arm2_model.state_dict().items()},
    }, tmp_ckpt)
    os.replace(tmp_ckpt, V2_CKPT_PATH)

    test_clean = SarV2Dataset(test_files, mean2, std2, arm="arm2", prior_mode="clean", augment=False)
    test_drift = SarV2Dataset(test_files, mean2, std2, arm="arm2", prior_mode="drifted_det", augment=False, seed_offset=2000)
    test_none = SarV2Dataset(test_files, mean2, std2, arm="arm2", prior_mode="none", augment=False)

    arm2_clean_m = {"tiles": len(test_files), **_eval_loader_tta(arm2_model, DataLoader(test_clean, batch_size=16, shuffle=False, pin_memory=use_amp), device)}
    arm2_drift_m = {"tiles": len(test_files), **_eval_loader_tta(arm2_model, DataLoader(test_drift, batch_size=16, shuffle=False, pin_memory=use_amp), device)}
    arm2_none_m = {"tiles": len(test_files), **_eval_loader_tta(arm2_model, DataLoader(test_none, batch_size=16, shuffle=False, pin_memory=use_amp), device)}

    print(f"[arm2_ndvi] TEST drifted prior (honest): {json.dumps(arm2_drift_m)}", flush=True)
    print(f"[arm2_ndvi] TEST clean prior:            {json.dumps(arm2_clean_m)}", flush=True)
    print(f"[arm2_ndvi] TEST no prior (pure SAR):    {json.dumps(arm2_none_m)}", flush=True)

    v1_ref = None
    if V1_METRICS_PATH.is_file():
        try:
            v1_ref = json.loads(V1_METRICS_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            v1_ref = None

    metrics_payload = {
        "checkpoint": ".data\\models\\unet_sar_monsoon_v2.pt",
        "arch": "resse_aspp_unet",
        "in_channels": 8,
        "channel_names": ARM2_CHANNELS,
        "device": str(device),
        "loss": "ce_dice",
        "tta": "4x_flip",
        "epochs": 20,
        "label_mode": "sar_all_weather_monsoon_v2_ndvi_prior",
        "is_weak_bootstrap_only": False,
        "best_val_miou": round(arm2_best_val, 4),
        "test_metrics": arm2_drift_m,
        "test_metrics_clean_prior": arm2_clean_m,
        "test_metrics_no_prior": arm2_none_m,
        "arm1_sar_pol_only": {
            "in_channels": 6,
            "channel_names": ARM1_CHANNELS,
            "best_val_miou": round(arm1_best_val, 4),
            "test_metrics": arm1_test_metrics,
            "history": arm1_hist,
        },
        "v1_reference": {
            "best_val_miou": v1_ref.get("best_val_miou") if v1_ref else None,
            "test_metrics": v1_ref.get("test_metrics") if v1_ref else None,
        },
        "history": arm2_hist,
    }
    tmp_m = V2_METRICS_PATH.with_suffix(".json.tmp")
    tmp_m.write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")
    os.replace(tmp_m, V2_METRICS_PATH)

    _write_ablation_doc(
        v1_ref,
        arm1_test_metrics,
        arm1_best_val,
        arm2_best_val,
        arm2_clean_m,
        arm2_drift_m,
        arm2_none_m,
        len(train_files),
        len(val_files),
        len(test_files),
    )
    print(f"[sar_unet_v2] Saved checkpoint -> {V2_CKPT_PATH}", flush=True)
    print(f"[sar_unet_v2] Saved metrics    -> {V2_METRICS_PATH}", flush=True)
    print(f"[sar_unet_v2] Saved report     -> {ABLATION_DOC_PATH}", flush=True)


if __name__ == "__main__":
    main()
