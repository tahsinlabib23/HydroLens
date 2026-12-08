"""Stage 3 + Stage 4 (Item 5) Cross-Season & Architecture Upgrade Trainer on RTX 4050 GPU.

Trains & evaluates on real cross-season pairs (.data/cache/tiles_sar_cross_season):
  Raw channels (8): [before_vv, before_vh, after_vv, after_vh, dry_ndvi, dry_mndwi, jrc_occ, copdem_norm]

Models trained sequentially:
  - Stage 3A (s3a_single_ndvi, 8ch, base=24, 20ep): Single-date monsoon SAR + dry_ndvi baseline
  - Stage 3B (s3b_two_date_opt, 11ch, base=24, 20ep): Two-date SAR (delta_vv, delta_vh) + dry_ndvi + dry_mndwi
  - Stage 4 / Item 5 (v3_full, 12ch, base=32, 35ep, 5x5 VH std texture, 1.5x veg weight)
  - Stage 4 Pure-SAR Fallback (pure7, 7ch, base=32, 35ep, 5x5 VH std texture, 1.5x veg weight)

Promotes best cross-season optical-prior model -> .data/models/unet_sar_monsoon_v3.pt
Promotes 7ch pure-SAR model -> .data/models/unet_sar_monsoon_pure_v2.pt if it beats Stage 1's 6ch checkpoint.
Writes comprehensive comparison report -> docs/guides/sar-unet-v3-cross-season.md.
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
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import torch  # noqa: E402
import torch.nn as nn  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from torch.utils.data import DataLoader, Dataset  # noqa: E402

from canalwatchai import ml_classifier, settings  # noqa: E402

CROSS_DIR = settings.DATA_DIR / "cache" / "tiles_sar_cross_season"
V4_DIR = settings.DATA_DIR / "cache" / "tiles_v4"

V3_CKPT_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v3.pt"
V3_METRICS_PATH = V3_CKPT_PATH.with_suffix(".metrics.json")
PURE_CKPT_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_pure_v2.pt"
PURE_METRICS_PATH = PURE_CKPT_PATH.with_suffix(".metrics.json")
STAGE12_ABLATION_PATH = ml_classifier.MODELS_DIR / "unet_sar_v3_stage12_ablation.json"
V1_METRICS_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v1.metrics.json"
V2_METRICS_PATH = ml_classifier.MODELS_DIR / "unet_sar_monsoon_v2.metrics.json"
REPORT_PATH = ROOT / "docs" / "guides" / "sar-unet-v3-cross-season.md"

CLASSES = ml_classifier.CLASSES
IGNORE_INDEX = 255

CH_S3A = [
    "sar_vv_db_norm", "sar_vh_db_norm", "sar_vh_vv_ratio", "sar_dprvi",
    "dry_ndvi_prior", "dry_opt_available", "jrc_water_occurrence", "copdem_elevation_norm",
]
CH_S3B = [
    "sar_vv_db_norm", "sar_vh_db_norm", "sar_vh_vv_ratio", "sar_dprvi",
    "sar_delta_vv_norm", "sar_delta_vh_norm",
    "dry_ndvi_prior", "dry_mndwi_prior", "dry_opt_available",
    "jrc_water_occurrence", "copdem_elevation_norm",
]
CH_V3_12 = [
    "sar_vv_db_norm", "sar_vh_db_norm", "sar_vh_vv_ratio", "sar_dprvi",
    "sar_delta_vv_norm", "sar_delta_vh_norm", "sar_vh_std_5x5",
    "dry_ndvi_prior", "dry_mndwi_prior", "dry_opt_available",
    "jrc_water_occurrence", "copdem_elevation_norm",
]
CH_PURE_7 = [
    "sar_vv_db_norm", "sar_vh_db_norm", "sar_vh_vv_ratio", "sar_dprvi",
    "sar_vh_std_5x5", "jrc_water_occurrence", "copdem_elevation_norm",
]


def local_std_5x5(arr: np.ndarray) -> np.ndarray:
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


def _load_cross_tiles(split: str) -> list[tuple[np.ndarray, np.ndarray, np.ndarray]]:
    out = []
    for f in sorted((CROSS_DIR / split).glob("*.npz")):
        with np.load(f) as d:
            out.append((d["image"].astype(np.float32), d["mask"].astype(np.int64), d["valid"] > 0))
    return out


def _load_v4_sar_tiles(split: str) -> list[tuple[np.ndarray, np.ndarray, np.ndarray]]:
    out = []
    for f in sorted((V4_DIR / split).glob("*.npz")):
        with np.load(f) as d:
            img = d["image"].astype(np.float32)
            if float(np.mean(img[8] != 0.0)) > 0.15:
                out.append((img, d["mask"].astype(np.int64), d["valid"] > 0))
    return out


def _build_features(
    raw: np.ndarray,
    *,
    mode: str,
    dropout_opt: bool = False,
    rng: np.random.Generator | None = None,
    from_v4: bool = False,
) -> np.ndarray:
    if from_v4:
        b_vv = raw[8]
        b_vh = raw[9]
        a_vv = raw[8]
        a_vh = raw[9]
        dry_ndvi = np.clip(raw[3], -1.0, 1.0)
        dry_mndwi = np.clip(raw[1], -1.0, 1.0)
        jrc = raw[10]
        dem = raw[11]
    else:
        b_vv, b_vh, a_vv, a_vh, dry_ndvi, dry_mndwi, jrc, dem = [raw[i] for i in range(8)]

    vh_vv_ratio, dprvi = ml_classifier._compute_sar_pol_features(a_vv, a_vh)
    delta_vv = np.clip(a_vv - b_vv, -3.0, 3.0).astype(np.float32)
    delta_vh = np.clip(a_vh - b_vh, -3.0, 3.0).astype(np.float32)

    if mode == "pure6":
        return np.stack([a_vv, a_vh, vh_vv_ratio, dprvi, jrc, dem], axis=0).astype(np.float32)
    if mode == "pure7":
        vh_std = local_std_5x5(a_vh)
        return np.stack([a_vv, a_vh, vh_vv_ratio, dprvi, vh_std, jrc, dem], axis=0).astype(np.float32)

    if dropout_opt and rng is not None and float(rng.random()) < 0.25:
        ndvi_p = np.zeros_like(dry_ndvi, dtype=np.float32)
        mndwi_p = np.zeros_like(dry_mndwi, dtype=np.float32)
        avail = np.zeros_like(dry_ndvi, dtype=np.float32)
    elif mode.endswith("_no_opt"):
        ndvi_p = np.zeros_like(dry_ndvi, dtype=np.float32)
        mndwi_p = np.zeros_like(dry_mndwi, dtype=np.float32)
        avail = np.zeros_like(dry_ndvi, dtype=np.float32)
    else:
        ndvi_p = np.clip(dry_ndvi, -1.0, 1.0).astype(np.float32)
        mndwi_p = np.clip(dry_mndwi, -1.0, 1.0).astype(np.float32)
        avail = np.ones_like(dry_ndvi, dtype=np.float32)

    base_mode = mode.replace("_no_opt", "")
    if base_mode == "s3a":
        return np.stack([a_vv, a_vh, vh_vv_ratio, dprvi, ndvi_p, avail, jrc, dem], axis=0).astype(np.float32)
    if base_mode == "s3b":
        return np.stack(
            [a_vv, a_vh, vh_vv_ratio, dprvi, delta_vv, delta_vh, ndvi_p, mndwi_p, avail, jrc, dem],
            axis=0,
        ).astype(np.float32)
    if base_mode == "v3_12":
        vh_std = local_std_5x5(a_vh)
        return np.stack(
            [a_vv, a_vh, vh_vv_ratio, dprvi, delta_vv, delta_vh, vh_std, ndvi_p, mndwi_p, avail, jrc, dem],
            axis=0,
        ).astype(np.float32)
    raise ValueError(f"Unsupported feature mode: {mode}")


def _compute_stats(items: list[tuple[np.ndarray, np.ndarray, np.ndarray]], mode: str, avail_idx: int | None) -> tuple[np.ndarray, np.ndarray]:
    c = _build_features(items[0][0], mode=mode).shape[0]
    ch_sum = np.zeros(c, dtype=np.float64)
    ch_sq = np.zeros(c, dtype=np.float64)
    n_px = 0
    for raw, _, valid in items:
        feat = _build_features(raw, mode=mode)
        if np.any(valid):
            vals = feat[:, valid].astype(np.float64)
            ch_sum += np.sum(vals, axis=1)
            ch_sq += np.sum(vals ** 2, axis=1)
            n_px += int(vals.shape[1])
    mean = (ch_sum / max(1, n_px)).astype(np.float32)
    var = np.maximum((ch_sq / max(1, n_px)) - mean.astype(np.float64) ** 2, 1e-4)
    std = np.sqrt(var).astype(np.float32)
    if avail_idx is not None:
        mean[avail_idx] = 0.0
        std[avail_idx] = 1.0
    return mean, std


class InMemorySarDataset(Dataset):
    def __init__(
        self,
        items: list[tuple[np.ndarray, np.ndarray, np.ndarray]],
        mean: np.ndarray,
        std: np.ndarray,
        *,
        mode: str,
        dropout_opt: bool = False,
        augment: bool = False,
        from_v4: bool = False,
    ) -> None:
        self.items = items
        self.mean = mean[:, None, None].astype(np.float32)
        self.std = np.maximum(std[:, None, None], 1e-4).astype(np.float32)
        self.mode = mode
        self.dropout_opt = dropout_opt
        self.augment = augment
        self.from_v4 = from_v4
        # Precompute deterministic eval features once in RAM
        self.cached = (
            [(_build_features(r, mode=mode, from_v4=from_v4), m) for r, m, _ in items]
            if not dropout_opt
            else None
        )

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        if self.cached is not None:
            feat, mask = self.cached[idx]
        else:
            raw, mask, _ = self.items[idx]
            feat = _build_features(raw, mode=self.mode, dropout_opt=True, rng=np.random.default_rng(), from_v4=self.from_v4)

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


class WeightedSegLoss(nn.Module):
    def __init__(self, class_weights: list[float] | None = None) -> None:
        super().__init__()
        w = torch.tensor(class_weights, dtype=torch.float32) if class_weights else None
        self.register_buffer("class_weights", w)

    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        w = self.class_weights.to(logits.device) if self.class_weights is not None else None
        ce = F.cross_entropy(logits, targets, weight=w, ignore_index=IGNORE_INDEX, label_smoothing=0.03)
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
    epochs: int,
    base_channels: int,
    class_weights: list[float] | None = None,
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
    criterion = WeightedSegLoss(class_weights).to(device)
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
        if epoch == 1 or epoch % 5 == 0 or epoch == epochs or saved:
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


def _fmt_pct(v: float | None) -> str:
    return f"{v * 100:.2f}%" if v is not None else "n/a"


def main() -> None:
    torch.set_num_threads(THREADS)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    use_amp = device.type == "cuda"
    print(f"[sar_v3] device={device} ({torch.cuda.get_device_name(0) if use_amp else 'cpu'}) | amp={use_amp}", flush=True)

    tr_cross = _load_cross_tiles("train")
    va_cross = _load_cross_tiles("val")
    te_cross = _load_cross_tiles("test")
    te_v4 = _load_v4_sar_tiles("test")
    print(f"[sar_v3] cross_season train={len(tr_cross)} | val={len(va_cross)} | test={len(te_cross)} | v4_test={len(te_v4)}", flush=True)

    # ------------------------------------------------------------------
    # Stage 3A: Single-date SAR + dry_ndvi baseline (real cross-season)
    # ------------------------------------------------------------------
    mean_3a, std_3a = _compute_stats(tr_cross, "s3a", avail_idx=5)
    m_3a, val_3a, _ = _train_model(
        tag="s3a_single",
        in_channels=len(CH_S3A),
        train_ds=InMemorySarDataset(tr_cross, mean_3a, std_3a, mode="s3a", dropout_opt=True, augment=True),
        val_ds=InMemorySarDataset(va_cross, mean_3a, std_3a, mode="s3a"),
        device=device,
        epochs=20,
        base_channels=24,
    )
    te_3a = {"tiles": len(te_cross), **_eval_loader_tta(m_3a, DataLoader(InMemorySarDataset(te_cross, mean_3a, std_3a, mode="s3a"), batch_size=16, pin_memory=use_amp), device)}
    print(f"[s3a_single] TEST: {json.dumps(te_3a)}", flush=True)

    # ------------------------------------------------------------------
    # Stage 3B: Two-date SAR (before/after) + dry_ndvi + dry_mndwi
    # ------------------------------------------------------------------
    mean_3b, std_3b = _compute_stats(tr_cross, "s3b", avail_idx=8)
    m_3b, val_3b, hist_3b = _train_model(
        tag="s3b_2date",
        in_channels=len(CH_S3B),
        train_ds=InMemorySarDataset(tr_cross, mean_3b, std_3b, mode="s3b", dropout_opt=True, augment=True),
        val_ds=InMemorySarDataset(va_cross, mean_3b, std_3b, mode="s3b"),
        device=device,
        epochs=20,
        base_channels=24,
    )
    te_3b = {"tiles": len(te_cross), **_eval_loader_tta(m_3b, DataLoader(InMemorySarDataset(te_cross, mean_3b, std_3b, mode="s3b"), batch_size=16, pin_memory=use_amp), device)}
    print(f"[s3b_2date]  TEST: {json.dumps(te_3b)}", flush=True)

    # ------------------------------------------------------------------
    # Stage 4 / Item 5: 12ch (+5x5 VH std), base=32, 35ep, 1.5x veg weight
    # ------------------------------------------------------------------
    mean_v3, std_v3 = _compute_stats(tr_cross, "v3_12", avail_idx=9)
    m_v3, val_v3, hist_v3 = _train_model(
        tag="v3_item5",
        in_channels=len(CH_V3_12),
        train_ds=InMemorySarDataset(tr_cross, mean_v3, std_v3, mode="v3_12", dropout_opt=True, augment=True),
        val_ds=InMemorySarDataset(va_cross, mean_v3, std_v3, mode="v3_12"),
        device=device,
        epochs=35,
        base_channels=32,
        class_weights=[1.0, 1.0, 1.5, 1.0],
    )
    te_v3 = {"tiles": len(te_cross), **_eval_loader_tta(m_v3, DataLoader(InMemorySarDataset(te_cross, mean_v3, std_v3, mode="v3_12"), batch_size=16, pin_memory=use_amp), device)}
    te_v3_no_opt = {"tiles": len(te_cross), **_eval_loader_tta(m_v3, DataLoader(InMemorySarDataset(te_cross, mean_v3, std_v3, mode="v3_12_no_opt"), batch_size=16, pin_memory=use_amp), device)}
    print(f"[v3_item5]  TEST (with dry priors): {json.dumps(te_v3)}", flush=True)
    print(f"[v3_item5]  TEST (no dry priors):   {json.dumps(te_v3_no_opt)}", flush=True)

    # Promote winner between Stage 3B and Stage 4 as unet_sar_monsoon_v3.pt
    v3_wins = (te_v3["miou"] >= te_3b["miou"]) or (
        (te_v3["per_class_iou"].get("vegetation_blockage") or 0.0)
        > (te_3b["per_class_iou"].get("vegetation_blockage") or 0.0)
        and te_v3["miou"] >= te_3b["miou"] - 0.005
    )
    if v3_wins:
        win_model, win_val, win_te, win_chs, win_mean, win_std, win_base, win_hist, win_tag = (
            m_v3, val_v3, te_v3, CH_V3_12, mean_v3, std_v3, 32, hist_v3, "stage4_item5_12ch_base32"
        )
    else:
        win_model, win_val, win_te, win_chs, win_mean, win_std, win_base, win_hist, win_tag = (
            m_3b, val_3b, te_3b, CH_S3B, mean_3b, std_3b, 24, hist_3b, "stage3b_11ch_base24"
        )

    ml_classifier.MODELS_DIR.mkdir(parents=True, exist_ok=True)
    tmp_v3 = V3_CKPT_PATH.with_suffix(".pt.tmp")
    torch.save({
        "arch": "resse_aspp_unet",
        "pad_divisor": 16,
        "in_channels": len(win_chs),
        "num_classes": len(CLASSES),
        "base_channels": win_base,
        "channel_names": win_chs,
        "classes": CLASSES,
        "channel_mean": win_mean.tolist(),
        "channel_std": win_std.tolist(),
        "label_mode": "sar_all_weather_monsoon_v3_cross_season",
        "winner_variant": win_tag,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "best_val_miou": round(win_val, 4),
        "model_state_dict": {k: v.detach().cpu() for k, v in win_model.state_dict().items()},
    }, tmp_v3)
    os.replace(tmp_v3, V3_CKPT_PATH)

    # ------------------------------------------------------------------
    # Stage 4 Pure-SAR Fallback (7ch +5x5 VH std, base=32, 35ep, 1.5x veg)
    # Compare against existing Stage 1 6ch pure checkpoint on BOTH datasets
    # ------------------------------------------------------------------
    stage1_pure_ckpt = torch.load(PURE_CKPT_PATH, map_location="cpu", weights_only=False)
    stage1_pure_m = ml_classifier._build_unet_model(
        "resse_aspp_unet", int(stage1_pure_ckpt["in_channels"]), len(CLASSES), int(stage1_pure_ckpt["base_channels"])
    ).to(device)
    stage1_pure_m.load_state_dict(stage1_pure_ckpt["model_state_dict"])
    s1_p_mean = np.asarray(stage1_pure_ckpt["channel_mean"], dtype=np.float32)
    s1_p_std = np.asarray(stage1_pure_ckpt["channel_std"], dtype=np.float32)
    s1_pure_cross_te = {"tiles": len(te_cross), **_eval_loader_tta(stage1_pure_m, DataLoader(InMemorySarDataset(te_cross, s1_p_mean, s1_p_std, mode="pure6"), batch_size=16, pin_memory=use_amp), device)}
    s1_pure_v4_te = {"tiles": len(te_v4), **_eval_loader_tta(stage1_pure_m, DataLoader(InMemorySarDataset(te_v4, s1_p_mean, s1_p_std, mode="pure6", from_v4=True), batch_size=16, pin_memory=use_amp), device)}
    print(f"[pure6 Stage1] cross_test={s1_pure_cross_te['miou']:.4f} (veg={s1_pure_cross_te['per_class_iou']['vegetation_blockage']:.4f}) | v4_test={s1_pure_v4_te['miou']:.4f}", flush=True)

    mean_p7, std_p7 = _compute_stats(tr_cross, "pure7", avail_idx=None)
    m_p7, val_p7, hist_p7 = _train_model(
        tag="pure7_item5",
        in_channels=len(CH_PURE_7),
        train_ds=InMemorySarDataset(tr_cross, mean_p7, std_p7, mode="pure7", augment=True),
        val_ds=InMemorySarDataset(va_cross, mean_p7, std_p7, mode="pure7"),
        device=device,
        epochs=35,
        base_channels=32,
        class_weights=[1.0, 1.0, 1.5, 1.0],
    )
    p7_cross_te = {"tiles": len(te_cross), **_eval_loader_tta(m_p7, DataLoader(InMemorySarDataset(te_cross, mean_p7, std_p7, mode="pure7"), batch_size=16, pin_memory=use_amp), device)}
    p7_v4_te = {"tiles": len(te_v4), **_eval_loader_tta(m_p7, DataLoader(InMemorySarDataset(te_v4, mean_p7, std_p7, mode="pure7", from_v4=True), batch_size=16, pin_memory=use_amp), device)}
    print(f"[pure7 Item5]  cross_test={p7_cross_te['miou']:.4f} (veg={p7_cross_te['per_class_iou']['vegetation_blockage']:.4f}) | v4_test={p7_v4_te['miou']:.4f}", flush=True)

    promoted_pure = "stage4_7ch_cross_season" if p7_cross_te["miou"] >= s1_pure_cross_te["miou"] else "stage1_6ch_tiles_v4"
    if promoted_pure == "stage4_7ch_cross_season":
        tmp_p = PURE_CKPT_PATH.with_suffix(".pt.tmp")
        torch.save({
            "arch": "resse_aspp_unet",
            "pad_divisor": 16,
            "in_channels": len(CH_PURE_7),
            "num_classes": len(CLASSES),
            "base_channels": 32,
            "channel_names": CH_PURE_7,
            "classes": CLASSES,
            "channel_mean": mean_p7.tolist(),
            "channel_std": std_p7.tolist(),
            "label_mode": "sar_all_weather_monsoon_pure_v3_cross_season",
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "best_val_miou": round(val_p7, 4),
            "model_state_dict": {k: v.detach().cpu() for k, v in m_p7.state_dict().items()},
        }, tmp_p)
        os.replace(tmp_p, PURE_CKPT_PATH)
        PURE_METRICS_PATH.write_text(json.dumps({
            "checkpoint": ".data\\models\\unet_sar_monsoon_pure_v2.pt",
            "arch": "resse_aspp_unet",
            "in_channels": len(CH_PURE_7),
            "base_channels": 32,
            "channel_names": CH_PURE_7,
            "device": str(device),
            "epochs": 35,
            "label_mode": "sar_all_weather_monsoon_pure_v3_cross_season",
            "best_val_miou": round(val_p7, 4),
            "test_metrics": p7_cross_te,
            "test_metrics_tiles_v4": p7_v4_te,
            "stage1_6ch_cross_test": s1_pure_cross_te,
            "stage1_6ch_v4_test": s1_pure_v4_te,
            "history": hist_p7,
        }, indent=2), encoding="utf-8")

    # Save v3 metrics
    V3_METRICS_PATH.write_text(json.dumps({
        "checkpoint": ".data\\models\\unet_sar_monsoon_v3.pt",
        "arch": "resse_aspp_unet",
        "in_channels": len(win_chs),
        "base_channels": win_base,
        "channel_names": win_chs,
        "device": str(device),
        "loss": "weighted_ce_dice",
        "tta": "4x_flip",
        "epochs": 35 if v3_wins else 20,
        "label_mode": "sar_all_weather_monsoon_v3_cross_season",
        "winner_variant": win_tag,
        "best_val_miou": round(win_val, 4),
        "test_metrics": win_te,
        "test_metrics_no_opt": te_v3_no_opt if v3_wins else None,
        "stage3a_single_ndvi": {"best_val_miou": round(val_3a, 4), "test_metrics": te_3a},
        "stage3b_two_date_opt": {"best_val_miou": round(val_3b, 4), "test_metrics": te_3b},
        "stage4_item5_12ch": {"best_val_miou": round(val_v3, 4), "test_metrics": te_v3, "test_metrics_no_opt": te_v3_no_opt},
        "pure_fallback_promoted": promoted_pure,
        "pure7_cross_test": p7_cross_te,
        "pure6_cross_test": s1_pure_cross_te,
        "history": win_hist,
    }, indent=2), encoding="utf-8")

    # Write markdown report
    s12 = json.loads(STAGE12_ABLATION_PATH.read_text(encoding="utf-8")) if STAGE12_ABLATION_PATH.is_file() else {}
    v1_ref = json.loads(V1_METRICS_PATH.read_text(encoding="utf-8")) if V1_METRICS_PATH.is_file() else {}
    v2_ref = json.loads(V2_METRICS_PATH.read_text(encoding="utf-8")) if V2_METRICS_PATH.is_file() else {}

    lines = [
        "# Sentinel-1 SAR Monsoon U-Net v3 Cross-Season Progression",
        "",
        "## Part A — Synthetic Drift Benchmark (`.data/cache/tiles_v4`, 35 test tiles)",
        "",
        "| Model | Channels | Best Val mIoU | Test mIoU | Pixel Acc | Veg Blockage IoU | Bare Fill/Built IoU | Open Water IoU |",
        "|---|---|---:|---:|---:|---:|---:|---:|",
    ]
    part_a = [
        ("`v1` baseline pure SAR", "5ch", v1_ref.get("best_val_miou"), v1_ref.get("test_metrics") or {}),
        ("`pure_v2` pure SAR (`VH/VV` + `dpRVI`)", "6ch", (s12.get("pure_v2_6ch") or {}).get("best_val_miou"), (s12.get("pure_v2_6ch") or {}).get("test_metrics") or {}),
        ("`v2` + drifted NDVI prior", "8ch", v2_ref.get("best_val_miou"), v2_ref.get("test_metrics") or {}),
        ("Stage 1: + `dry_mndwi_prior` (drifted)", "9ch", (s12.get("opt9_with_dry_mndwi") or {}).get("best_val_miou"), (s12.get("opt9_with_dry_mndwi") or {}).get("test_metrics_drifted") or {}),
    ]
    for name, ch, bv, tm in part_a:
        cls = tm.get("per_class_iou") or {}
        lines.append(
            f"| {name} | {ch} | {_fmt_pct(bv)} | {_fmt_pct(tm.get('miou'))} | {_fmt_pct(tm.get('pixel_accuracy'))} | "
            f"**{_fmt_pct(cls.get('vegetation_blockage'))}** | {_fmt_pct(cls.get('bare_fill_or_built'))} | {_fmt_pct(cls.get('open_water'))} |"
        )

    lines.extend([
        "",
        f"## Part B — Real Cross-Season Pair Benchmark (`.data/cache/tiles_sar_cross_season`, {len(tr_cross)} train / {len(va_cross)} val / {len(te_cross)} test)",
        "Paired real Feb–Mar dry Sentinel-2 + Feb–Mar dry Sentinel-1 + Jul–Sep peak-monsoon Sentinel-1.",
        "",
        "| Stage / Model | Channels | Best Val mIoU | Test mIoU | Pixel Acc | Veg Blockage IoU | Bare Fill/Built IoU | Open Water IoU |",
        "|---|---|---:|---:|---:|---:|---:|---:|",
    ])
    part_b = [
        ("Stage 3A: Single-date SAR + dry NDVI baseline", "8ch (b24)", val_3a, te_3a),
        ("Stage 3B (Item 3): 2-date SAR + `dry_ndvi` + `dry_mndwi`", "11ch (b24)", val_3b, te_3b),
        ("Stage 4 (Item 5): `v3` + `5x5` VH std, `b32`, `35ep`, `1.5x` veg", "12ch (b32)", val_v3, te_v3),
        ("Pure-SAR Stage 1 (`VH/VV` + `dpRVI`)", "6ch (b24)", None, s1_pure_cross_te),
        ("Pure-SAR Item 5 (`+ 5x5` VH std, `b32`, `35ep`, `1.5x` veg)", "7ch (b32)", val_p7, p7_cross_te),
    ]
    for name, ch, bv, tm in part_b:
        cls = tm.get("per_class_iou") or {}
        lines.append(
            f"| {name} | {ch} | {_fmt_pct(bv)} | {_fmt_pct(tm.get('miou'))} | {_fmt_pct(tm.get('pixel_accuracy'))} | "
            f"**{_fmt_pct(cls.get('vegetation_blockage'))}** | {_fmt_pct(cls.get('bare_fill_or_built'))} | {_fmt_pct(cls.get('open_water'))} |"
        )

    lines.extend([
        "",
        "## Promoted Checkpoints",
        f"- **Optical-prior SAR checkpoint:** `unet_sar_monsoon_v3.pt` (`{win_tag}`, test mIoU {_fmt_pct(win_te.get('miou'))}, veg IoU {_fmt_pct((win_te.get('per_class_iou') or {}).get('vegetation_blockage'))})",
        f"- **Pure-SAR fallback checkpoint:** `unet_sar_monsoon_pure_v2.pt` (`{promoted_pure}`)",
    ])
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"[sar_v3] Complete! Promoted v3={win_tag}, pure={promoted_pure}", flush=True)


if __name__ == "__main__":
    main()
