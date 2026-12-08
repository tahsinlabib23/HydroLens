"""Stage 1 + 2 GPU experiment on cached .data/cache/tiles_v4:
  - Run A (Item 2): Train & save 6ch pure-SAR fallback checkpoint (unet_sar_monsoon_pure_v2.pt)
  - Run B (Item 1): Benchmark 9ch (+ dry_ndvi_prior + dry_mndwi_prior) on tiles_v4
"""
from __future__ import annotations

import copy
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
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import torch  # noqa: E402
import torch.nn as nn  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from torch.utils.data import DataLoader, Dataset  # noqa: E402

from canalwatchai import ml_classifier, settings  # noqa: E402

TILES_DIR = settings.DATA_DIR / "cache" / "tiles_v4"
PURE_CKPT_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_pure_v2.pt"
PURE_METRICS_PATH = PURE_CKPT_PATH.with_suffix(".metrics.json")
ABLATION_PATH = ml_classifier.MODELS_DIR / "unet_sar_v3_stage12_ablation.json"
V2_METRICS_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v2.metrics.json"

CLASSES = ml_classifier.CLASSES
IGNORE_INDEX = 255

PURE_6_CHANNELS = [
    "sar_vv_db_norm",
    "sar_vh_db_norm",
    "sar_vh_vv_ratio",
    "sar_dprvi",
    "jrc_water_occurrence",
    "copdem_elevation_norm",
]

OPT9_CHANNELS = [
    "sar_vv_db_norm",
    "sar_vh_db_norm",
    "sar_vh_vv_ratio",
    "sar_dprvi",
    "dry_ndvi_prior",
    "dry_mndwi_prior",
    "dry_opt_available",
    "jrc_water_occurrence",
    "copdem_elevation_norm",
]


def _box_blur_3x3(arr: np.ndarray) -> np.ndarray:
    p = np.pad(arr.astype(np.float32), 1, mode="edge")
    return (
        p[:-2, :-2] + p[:-2, 1:-1] + p[:-2, 2:]
        + p[1:-1, :-2] + p[1:-1, 1:-1] + p[1:-1, 2:]
        + p[2:, :-2] + p[2:, 1:-1] + p[2:, 2:]
    ) / 9.0


def _extract_pure_6ch(raw12: np.ndarray) -> np.ndarray:
    vv = raw12[8].astype(np.float32)
    vh = raw12[9].astype(np.float32)
    vh_vv_ratio, dprvi = ml_classifier._compute_sar_pol_features(vv, vh)
    jrc = raw12[10].astype(np.float32)
    dem = raw12[11].astype(np.float32)
    return np.stack([vv, vh, vh_vv_ratio, dprvi, jrc, dem], axis=0).astype(np.float32)


def _extract_opt_9ch(
    raw12: np.ndarray,
    *,
    prior_mode: str = "clean",
    rng: np.random.Generator | None = None,
) -> np.ndarray:
    vv = raw12[8].astype(np.float32)
    vh = raw12[9].astype(np.float32)
    vh_vv_ratio, dprvi = ml_classifier._compute_sar_pol_features(vv, vh)
    jrc = raw12[10].astype(np.float32)
    dem = raw12[11].astype(np.float32)
    ndvi_clean = np.clip(raw12[3].astype(np.float32), -1.0, 1.0)
    mndwi_clean = np.clip(raw12[1].astype(np.float32), -1.0, 1.0)

    if prior_mode == "clean":
        ndvi_prior, mndwi_prior = ndvi_clean, mndwi_clean
        avail = np.ones_like(ndvi_clean, dtype=np.float32)
    elif prior_mode == "none":
        ndvi_prior = np.zeros_like(ndvi_clean, dtype=np.float32)
        mndwi_prior = np.zeros_like(mndwi_clean, dtype=np.float32)
        avail = np.zeros_like(ndvi_clean, dtype=np.float32)
    elif prior_mode == "drifted_det":
        assert rng is not None
        ndvi_b = _box_blur_3x3(ndvi_clean)
        mndwi_b = _box_blur_3x3(mndwi_clean)
        ndvi_prior = np.clip(ndvi_b + rng.normal(0.0, 0.05, size=ndvi_b.shape).astype(np.float32), -1.0, 1.0).astype(np.float32)
        mndwi_prior = np.clip(mndwi_b + rng.normal(0.0, 0.05, size=mndwi_b.shape).astype(np.float32), -1.0, 1.0).astype(np.float32)
        avail = np.ones_like(ndvi_clean, dtype=np.float32)
    elif prior_mode == "train_aug":
        assert rng is not None
        if float(rng.random()) < 0.25:
            ndvi_prior = np.zeros_like(ndvi_clean, dtype=np.float32)
            mndwi_prior = np.zeros_like(mndwi_clean, dtype=np.float32)
            avail = np.zeros_like(ndvi_clean, dtype=np.float32)
        else:
            do_blur = float(rng.random()) < 0.5
            ndvi_w = _box_blur_3x3(ndvi_clean) if do_blur else ndvi_clean
            mndwi_w = _box_blur_3x3(mndwi_clean) if do_blur else mndwi_clean
            n1 = rng.normal(0.0, 0.05, size=ndvi_w.shape).astype(np.float32)
            n2 = rng.normal(0.0, 0.05, size=mndwi_w.shape).astype(np.float32)
            b1 = float(rng.uniform(-0.04, 0.04))
            b2 = float(rng.uniform(-0.04, 0.04))
            ndvi_prior = np.clip(ndvi_w + n1 + b1, -1.0, 1.0).astype(np.float32)
            mndwi_prior = np.clip(mndwi_w + n2 + b2, -1.0, 1.0).astype(np.float32)
            avail = np.ones_like(ndvi_clean, dtype=np.float32)
    else:
        raise ValueError(f"Unsupported prior_mode: {prior_mode}")

    return np.stack(
        [vv, vh, vh_vv_ratio, dprvi, ndvi_prior, mndwi_prior, avail, jrc, dem],
        axis=0,
    ).astype(np.float32)


def _list_valid_sar_files(split: str) -> list[Path]:
    all_files = sorted((TILES_DIR / split).glob("*.npz"))
    kept: list[Path] = []
    for f in all_files:
        with np.load(f) as d:
            if float(np.mean(d["image"][8] != 0.0)) > 0.15:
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


class Stage12Dataset(Dataset):
    def __init__(
        self,
        files: list[Path],
        mean: np.ndarray,
        std: np.ndarray,
        *,
        mode: str,
        prior_mode: str = "clean",
        augment: bool = False,
        seed_offset: int = 0,
    ) -> None:
        self.files = files
        self.mean = mean[:, None, None].astype(np.float32)
        self.std = np.maximum(std[:, None, None], 1e-4).astype(np.float32)
        self.mode = mode
        self.prior_mode = prior_mode
        self.augment = augment
        self.seed_offset = seed_offset

    def __len__(self) -> int:
        return len(self.files)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        with np.load(self.files[idx]) as d:
            raw12 = d["image"].astype(np.float32)
            mask = d["mask"].astype(np.int64)

        if self.mode == "pure6":
            feat = _extract_pure_6ch(raw12)
        elif self.mode == "opt9":
            rng = (
                np.random.default_rng(self.seed_offset + idx)
                if self.prior_mode == "drifted_det"
                else (np.random.default_rng() if self.prior_mode == "train_aug" else None)
            )
            feat = _extract_opt_9ch(raw12, prior_mode=self.prior_mode, rng=rng)
        else:
            raise ValueError(f"Unsupported mode: {self.mode}")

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
    conf = np.zeros((4, 4), dtype=np.int64)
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


def _train_model(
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
    train_loader = DataLoader(train_ds, batch_size=min(16, max(2, len(train_ds))), shuffle=True, drop_last=True, pin_memory=use_amp)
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
                f"[{tag}] Epoch {epoch:02d}/{epochs} ({time.perf_counter() - t0:.1f}s) | "
                f"loss={tr_loss:.4f} | val_mIoU={m['miou']:.4f} | veg_IoU={veg_iou:.4f}{saved}",
                flush=True,
            )

    best_model = ml_classifier._build_unet_model("resse_aspp_unet", in_channels, len(CLASSES), base_channels).to(device)
    assert best_state is not None
    best_model.load_state_dict(best_state)
    best_model.eval()
    return best_model, float(best_val), history


def main() -> None:
    torch.set_num_threads(THREADS)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_amp = device.type == "cuda"
    print(f"[stage12] device={device} ({torch.cuda.get_device_name(0) if use_amp else 'cpu'}) | amp={use_amp}", flush=True)

    train_files = _list_valid_sar_files("train")
    val_files = _list_valid_sar_files("val")
    test_files = _list_valid_sar_files("test")

    # ------------------------------------------------------------------
    # Run A (Item 2): Dedicated 6ch Pure-SAR fallback checkpoint
    # ------------------------------------------------------------------
    mean_p, std_p = _compute_stats(train_files, _extract_pure_6ch)
    pure_train = Stage12Dataset(train_files, mean_p, std_p, mode="pure6", augment=True)
    pure_val = Stage12Dataset(val_files, mean_p, std_p, mode="pure6", augment=False)
    pure_test = Stage12Dataset(test_files, mean_p, std_p, mode="pure6", augment=False)

    print("\n=== Run A (Item 2): 6ch Pure-SAR Fallback (VV, VH, VH/VV, dpRVI, JRC, DEM) ===", flush=True)
    pure_model, pure_val_miou, pure_hist = _train_model(
        tag="pure6",
        in_channels=6,
        train_ds=pure_train,
        val_ds=pure_val,
        device=device,
        epochs=20,
        base_channels=24,
    )
    pure_test_m = {"tiles": len(test_files), **_eval_loader_tta(pure_model, DataLoader(pure_test, batch_size=16, shuffle=False, pin_memory=use_amp), device)}
    print(f"[pure6] TEST (4x TTA): {json.dumps(pure_test_m)}", flush=True)

    ml_classifier.MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_p = PURE_CKPT_PATH.with_suffix(".pt.tmp")
    torch.save({
        "arch": "resse_aspp_unet",
        "pad_divisor": 16,
        "in_channels": 6,
        "num_classes": len(CLASSES),
        "base_channels": 24,
        "channel_names": PURE_6_CHANNELS,
        "classes": CLASSES,
        "channel_mean": mean_p.tolist(),
        "channel_std": std_p.tolist(),
        "label_mode": "sar_all_weather_monsoon_pure_v2",
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "best_val_miou": pure_val_miou,
        "model_state_dict": {k: v.detach().cpu() for k, v in pure_model.state_dict().items()},
    }, tmp_p)
    os.replace(tmp_p, PURE_CKPT_PATH)

    tmp_pm = PURE_METRICS_PATH.with_suffix(".json.tmp")
    tmp_pm.write_text(json.dumps({
        "checkpoint": ".data\\models\\unet_sar_monsoon_pure_v2.pt",
        "arch": "resse_aspp_unet",
        "in_channels": 6,
        "channel_names": PURE_6_CHANNELS,
        "device": str(device),
        "loss": "ce_dice",
        "tta": "4x_flip",
        "epochs": 20,
        "label_mode": "sar_all_weather_monsoon_pure_v2",
        "is_weak_bootstrap_only": False,
        "best_val_miou": round(pure_val_miou, 4),
        "test_metrics": pure_test_m,
        "history": pure_hist,
    }, indent=2), encoding="utf-8")
    os.replace(tmp_pm, PURE_METRICS_PATH)

    # ------------------------------------------------------------------
    # Run B (Item 1): 9ch (+ dry_ndvi_prior + dry_mndwi_prior) on tiles_v4
    # ------------------------------------------------------------------
    mean_o, std_o = _compute_stats(train_files, lambda r: _extract_opt_9ch(r, prior_mode="clean"))
    mean_o[6] = 0.0
    std_o[6] = 1.0

    opt_train = Stage12Dataset(train_files, mean_o, std_o, mode="opt9", prior_mode="train_aug", augment=True)
    opt_val = Stage12Dataset(val_files, mean_o, std_o, mode="opt9", prior_mode="drifted_det", augment=False, seed_offset=1000)

    print("\n=== Run B (Item 1): 9ch SAR + dry_ndvi_prior + dry_mndwi_prior (tiles_v4) ===", flush=True)
    opt_model, opt_val_miou, opt_hist = _train_model(
        tag="opt9_mndwi",
        in_channels=9,
        train_ds=opt_train,
        val_ds=opt_val,
        device=device,
        epochs=20,
        base_channels=24,
    )

    test_drift = Stage12Dataset(test_files, mean_o, std_o, mode="opt9", prior_mode="drifted_det", augment=False, seed_offset=2000)
    test_clean = Stage12Dataset(test_files, mean_o, std_o, mode="opt9", prior_mode="clean", augment=False)
    test_none = Stage12Dataset(test_files, mean_o, std_o, mode="opt9", prior_mode="none", augment=False)

    opt_drift_m = {"tiles": len(test_files), **_eval_loader_tta(opt_model, DataLoader(test_drift, batch_size=16, shuffle=False, pin_memory=use_amp), device)}
    opt_clean_m = {"tiles": len(test_files), **_eval_loader_tta(opt_model, DataLoader(test_clean, batch_size=16, shuffle=False, pin_memory=use_amp), device)}
    opt_none_m = {"tiles": len(test_files), **_eval_loader_tta(opt_model, DataLoader(test_none, batch_size=16, shuffle=False, pin_memory=use_amp), device)}

    print(f"[opt9_mndwi] TEST drifted prior (honest): {json.dumps(opt_drift_m)}", flush=True)
    print(f"[opt9_mndwi] TEST clean prior:            {json.dumps(opt_clean_m)}", flush=True)
    print(f"[opt9_mndwi] TEST no prior:               {json.dumps(opt_none_m)}", flush=True)

    v2_ref = json.loads(V2_METRICS_PATH.read_text(encoding="utf-8")) if V2_METRICS_PATH.is_file() else {}
    ABLATION_PATH.write_text(json.dumps({
        "device": str(device),
        "pure_v2_6ch": {"best_val_miou": round(pure_val_miou, 4), "test_metrics": pure_test_m},
        "opt9_with_dry_mndwi": {
            "best_val_miou": round(opt_val_miou, 4),
            "test_metrics_drifted": opt_drift_m,
            "test_metrics_clean": opt_clean_m,
            "test_metrics_no_prior": opt_none_m,
        },
        "v2_8ch_reference": {
            "best_val_miou": v2_ref.get("best_val_miou"),
            "test_metrics_drifted": v2_ref.get("test_metrics"),
        },
    }, indent=2), encoding="utf-8")
    print(f"[stage12] Saved {PURE_CKPT_PATH} and {ABLATION_PATH}", flush=True)


if __name__ == "__main__":
    main()
