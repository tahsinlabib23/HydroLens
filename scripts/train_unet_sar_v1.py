"""Train all-weather Sentinel-1 SAR-only 5-channel ResSEASPPUNet (unet_sar_monsoon_v1.pt).

Reuses cached 2021 tiles in .data/cache/tiles_v4/{train,val,test} with zero downloads:
  Channels extracted:
    0: raw[8]  = sar_vv_db_norm
    1: raw[9]  = sar_vh_db_norm
    2: raw[8] - raw[9] = sar_vv_vh_contrast
    3: raw[10] = jrc_water_occurrence
    4: raw[11] = copdem_elevation_norm
"""
from __future__ import annotations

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
CKPT_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v1.pt"
METRICS_PATH = CKPT_PATH.with_suffix(".metrics.json")

CLASSES = ml_classifier.CLASSES
IGNORE_INDEX = 255
SAR_CHANNELS = [
    "sar_vv_db_norm",
    "sar_vh_db_norm",
    "sar_vv_minus_vh",
    "jrc_water_occurrence",
    "copdem_elevation_norm",
]


def _extract_sar_5ch(raw12: np.ndarray) -> np.ndarray:
    vv = raw12[8]
    vh = raw12[9]
    contrast = vv - vh
    jrc = raw12[10]
    dem = raw12[11]
    return np.stack([vv, vh, contrast, jrc, dem], axis=0).astype(np.float32)


def _compute_sar_stats() -> tuple[np.ndarray, np.ndarray]:
    files = sorted((TILES_DIR / "train").glob("*.npz"))
    ch_sum = np.zeros(5, dtype=np.float64)
    ch_sq = np.zeros(5, dtype=np.float64)
    n_px = 0
    for f in files:
        with np.load(f) as d:
            s5 = _extract_sar_5ch(d["image"].astype(np.float32))
            v = d["valid"] > 0
            # Keep tiles with valid pixels; compute across all valid pixels
            if np.any(v):
                vals = s5[:, v].astype(np.float64)
                ch_sum += np.sum(vals, axis=1)
                ch_sq += np.sum(vals ** 2, axis=1)
                n_px += int(vals.shape[1])
    mean = (ch_sum / max(1, n_px)).astype(np.float32)
    var = np.maximum((ch_sq / max(1, n_px)) - mean.astype(np.float64) ** 2, 1e-4)
    return mean, np.sqrt(var).astype(np.float32)


class SarPatchDataset(Dataset):
    def __init__(self, split: str, mean: np.ndarray, std: np.ndarray, *, augment: bool = False) -> None:
        all_files = sorted((TILES_DIR / split).glob("*.npz"))
        # For train/val/test keep tiles that have real SAR backscatter signal
        kept: list[Path] = []
        for f in all_files:
            with np.load(f) as d:
                img = d["image"]
                if float(np.mean(img[8] != 0.0)) > 0.15:
                    kept.append(f)
        self.files = kept if kept else all_files
        self.mean = mean[:, None, None].astype(np.float32)
        self.std = np.maximum(std[:, None, None], 1e-4).astype(np.float32)
        self.augment = augment

    def __len__(self) -> int:
        return len(self.files)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        with np.load(self.files[idx]) as d:
            raw = _extract_sar_5ch(d["image"].astype(np.float32))
            mask = d["mask"].astype(np.int64)
        img = np.clip((raw - self.mean) / self.std, -6.0, 6.0)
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


def _lovasz_grad(gt_sorted: torch.Tensor) -> torch.Tensor:
    p = len(gt_sorted)
    gts = gt_sorted.sum()
    inter = gts - gt_sorted.float().cumsum(0)
    union = gts + (1 - gt_sorted).float().cumsum(0)
    jacc = 1.0 - inter / torch.clamp(union, min=1e-6)
    if p > 1:
        jacc[1:p] = jacc[1:p] - jacc[0:-1]
    return jacc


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
        dice = 1.0 - ((2.0 * inter[present] + 1e-4) / (union[present] + 1e-4)).mean() if present.any() else ce.new_tensor(0.0)
        return ce + 0.35 * dice


def _eval_confusion(conf: np.ndarray) -> dict[str, Any]:
    tp = np.diag(conf).astype(np.float64)
    fp = np.sum(conf, axis=0).astype(np.float64) - tp
    fn = np.sum(conf, axis=1).astype(np.float64) - tp
    denom = tp + fp + fn
    iou = np.where(denom > 0, tp / np.maximum(denom, 1.0), np.nan)
    per_cls = {cls_name: (round(float(iou[i]), 4) if np.isfinite(iou[i]) else None) for i, cls_name in enumerate(CLASSES)}
    return {
        "miou": round(float(np.nanmean(iou)) if np.any(np.isfinite(iou)) else 0.0, 4),
        "pixel_accuracy": round(float(np.sum(tp) / max(1.0, float(np.sum(conf)))), 4),
        "per_class_iou": per_cls,
    }


def main() -> None:
    random.seed(42)
    np.random.seed(42)
    torch.manual_seed(42)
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
    if use_amp:
        torch.cuda.manual_seed_all(42)

    mean, std = _compute_sar_stats()
    train_ds = SarPatchDataset("train", mean, std, augment=True)
    val_ds = SarPatchDataset("val", mean, std, augment=False)
    test_ds = SarPatchDataset("test", mean, std, augment=False)
    dev_label = torch.cuda.get_device_name(0) if use_amp else "cpu"
    print(f"[sar_unet] device={device} ({dev_label}) | amp={use_amp} | train={len(train_ds)} | val={len(val_ds)} | test={len(test_ds)}", flush=True)

    train_loader = DataLoader(train_ds, batch_size=min(16, max(2, len(train_ds))), shuffle=True, drop_last=True, pin_memory=use_amp)
    val_loader = DataLoader(val_ds, batch_size=16, shuffle=False, pin_memory=use_amp)
    test_loader = DataLoader(test_ds, batch_size=16, shuffle=False, pin_memory=use_amp)

    base_channels = 24
    model = ml_classifier._build_unet_model("resse_aspp_unet", 5, len(CLASSES), base_channels).to(device)
    criterion = CombinedSegLoss()
    epochs = 20
    opt = torch.optim.AdamW(model.parameters(), lr=1.2e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=2e-5)
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    best_val = -1.0
    history = []
    t0 = time.perf_counter()
    ml_classifier.MODELS_DIR.mkdir(parents=True, exist_ok=True)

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
        history.append({"epoch": epoch, "train_loss": tr_loss, "val_miou": m["miou"]})
        saved = ""
        if m["miou"] > best_val:
            best_val = m["miou"]
            tmp = CKPT_PATH.with_suffix(".pt.tmp")
            torch.save({
                "arch": "resse_aspp_unet",
                "pad_divisor": 16,
                "in_channels": 5,
                "num_classes": len(CLASSES),
                "base_channels": base_channels,
                "channel_names": SAR_CHANNELS,
                "classes": CLASSES,
                "channel_mean": mean.tolist(),
                "channel_std": std.tolist(),
                "label_mode": "sar_all_weather_monsoon_v1",
                "trained_at": datetime.now(timezone.utc).isoformat(),
                "best_val_miou": best_val,
                "model_state_dict": {k: v.detach().cpu() for k, v in model.state_dict().items()},
            }, tmp)
            os.replace(tmp, CKPT_PATH)
            saved = " [SAVED]"
        if epoch == 1 or epoch % 5 == 0 or saved:
            print(f"Epoch {epoch:02d}/{epochs} ({(time.perf_counter()-t0)/60:.1f}m) | loss={tr_loss:.4f} | val_mIoU={m['miou']:.4f} | acc={m['pixel_accuracy']:.4f}{saved}", flush=True)

    best_ckpt = torch.load(CKPT_PATH, map_location="cpu", weights_only=False)
    eval_m = ml_classifier._build_unet_model("resse_aspp_unet", 5, len(CLASSES), base_channels).to(device)
    eval_m.load_state_dict(best_ckpt["model_state_dict"])
    eval_m.eval()

    test_conf = np.zeros((4, 4), dtype=np.int64)
    with torch.no_grad():
        for imgs, masks in test_loader:
            imgs = imgs.to(device, non_blocking=use_amp)
            with torch.amp.autocast("cuda", enabled=use_amp):
                p0 = F.softmax(eval_m(imgs), dim=1)
                p1 = torch.flip(F.softmax(eval_m(torch.flip(imgs, dims=[3])), dim=1), dims=[3])
                p2 = torch.flip(F.softmax(eval_m(torch.flip(imgs, dims=[2])), dim=1), dims=[2])
                p3 = torch.flip(F.softmax(eval_m(torch.flip(imgs, dims=[2, 3])), dim=1), dims=[2, 3])
                preds = torch.argmax(0.25 * (p0 + p1 + p2 + p3), dim=1).cpu().numpy()
            t_np = masks.numpy()
            valid = t_np != IGNORE_INDEX
            if np.any(valid):
                test_conf += np.bincount(t_np[valid] * 4 + preds[valid], minlength=16).reshape(4, 4)

    tm = _eval_confusion(test_conf)
    tmp_m = METRICS_PATH.with_suffix(".json.tmp")
    tmp_m.write_text(json.dumps({
        "checkpoint": ".data\\models\\unet_sar_monsoon_v1.pt",
        "arch": "resse_aspp_unet",
        "in_channels": 5,
        "device": str(device),
        "loss": "ce_dice",
        "tta": "4x_flip",
        "epochs": epochs,
        "label_mode": "sar_all_weather_monsoon_v1",
        "is_weak_bootstrap_only": False,
        "best_val_miou": round(float(best_val), 4),
        "test_metrics": {"tiles": len(test_ds), **tm},
        "history": history,
    }, indent=2), encoding="utf-8")
    os.replace(tmp_m, METRICS_PATH)
    print(f"[sar_unet] DONE: val_mIoU={best_val*100:.2f}% | test_mIoU={tm['miou']*100:.2f}% | acc={tm['pixel_accuracy']*100:.2f}%", flush=True)


if __name__ == "__main__":
    main()
