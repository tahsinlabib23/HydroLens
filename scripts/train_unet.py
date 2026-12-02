"""Train a 12-channel PyTorch U-Net for CanalWatchAI waterway/encroachment segmentation.

Install optional ML dependencies first:
    .venv\\Scripts\\python.exe -m pip install -r requirements-ml.txt

Prepare tiles first:
    .venv\\Scripts\\python.exe scripts\\prepare_unet_dataset.py --label-mode field_verified
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    from torch.utils.data import DataLoader, Dataset
except ImportError as exc:
    raise SystemExit(
        "PyTorch is not installed in this environment. Install it with:\n"
        "  .venv\\Scripts\\python.exe -m pip install -r requirements-ml.txt"
    ) from exc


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
    def __init__(self, in_channels: int = 12, num_classes: int = 4, base: int = 32) -> None:
        super().__init__()
        self.enc1 = DoubleConv(in_channels, base)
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
        self.head = nn.Conv2d(base, num_classes, kernel_size=1)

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
    """Squeeze-and-Excitation channel attention for multi-sensor (Optical+SAR+JRC+DEM) fusion."""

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


class ResSEUNet(nn.Module):
    """Residual Squeeze-and-Excitation U-Net for 12-channel satellite segmentation."""

    def __init__(self, in_channels: int = 12, num_classes: int = 4, base: int = 32) -> None:
        super().__init__()
        self.enc1 = ResSEConv(in_channels, base)
        self.enc2 = ResSEConv(base, base * 2)
        self.enc3 = ResSEConv(base * 2, base * 4)
        self.bottleneck = ResSEConv(base * 4, base * 8)
        self.pool = nn.MaxPool2d(2)
        self.up3 = nn.ConvTranspose2d(base * 8, base * 4, kernel_size=2, stride=2)
        self.dec3 = ResSEConv(base * 8, base * 4)
        self.up2 = nn.ConvTranspose2d(base * 4, base * 2, kernel_size=2, stride=2)
        self.dec2 = ResSEConv(base * 4, base * 2)
        self.up1 = nn.ConvTranspose2d(base * 2, base, kernel_size=2, stride=2)
        self.dec1 = ResSEConv(base * 2, base)
        self.head = nn.Conv2d(base, num_classes, kernel_size=1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        e1 = self.enc1(x)
        e2 = self.enc2(self.pool(e1))
        e3 = self.enc3(self.pool(e2))
        b = self.bottleneck(self.pool(e3))
        d3 = self.dec3(torch.cat([self.up3(b), e3], dim=1))
        d2 = self.dec2(torch.cat([self.up2(d3), e2], dim=1))
        d1 = self.dec1(torch.cat([self.up1(d2), e1], dim=1))
        return self.head(d1)


class CanalPatchDataset(Dataset):
    def __init__(self, dataset_dir: Path, split: str, mean: np.ndarray, std: np.ndarray, augment: bool = False) -> None:
        self.files = sorted((dataset_dir / split).glob("*.npz"))
        self.mean = mean[:, None, None].astype(np.float32)
        self.std = np.maximum(std[:, None, None], 1e-4).astype(np.float32)
        self.augment = augment

    def __len__(self) -> int:
        return len(self.files)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        data = np.load(self.files[idx])
        img = (data["image"].astype(np.float32) - self.mean) / self.std
        img = np.clip(img, -6.0, 6.0)
        mask = data["mask"].astype(np.int64)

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
            # Mild radiometric jitter (brightness/contrast + light sensor noise)
            if random.random() < 0.35:
                scale = random.uniform(0.96, 1.04)
                shift = random.uniform(-0.04, 0.04)
                noise = np.random.normal(0.0, 0.015, size=img.shape).astype(np.float32)
                img = np.clip(img * scale + shift + noise, -6.0, 6.0)

        return torch.from_numpy(img), torch.from_numpy(mask)


class BalancedCEDiceLoss(nn.Module):
    """Unweighted Cross-Entropy (with mild label smoothing) + Soft Dice Loss (no double-weighting)."""

    def __init__(self, ignore_index: int = 255, dice_weight: float = 0.25, label_smoothing: float = 0.03) -> None:
        super().__init__()
        self.ignore_index = ignore_index
        self.dice_weight = dice_weight
        self.label_smoothing = label_smoothing

    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        ce = F.cross_entropy(logits, targets, ignore_index=self.ignore_index, label_smoothing=self.label_smoothing)
        valid = targets != self.ignore_index
        if not valid.any():
            return ce
        probs = F.softmax(logits, dim=1)
        num_classes = logits.shape[1]
        safe_targets = torch.where(valid, targets, torch.zeros_like(targets))
        one_hot = F.one_hot(safe_targets, num_classes=num_classes).permute(0, 3, 1, 2).float()
        valid_f = valid.unsqueeze(1).float()
        probs = probs * valid_f
        one_hot = one_hot * valid_f
        dims = (0, 2, 3)
        inter = (probs * one_hot).sum(dims)
        denom = probs.sum(dims) + one_hot.sum(dims)
        dice_loss = 1.0 - ((2.0 * inter + 1.0) / (denom + 1.0)).mean()
        return (1.0 - self.dice_weight) * ce + self.dice_weight * dice_loss


class FocalDiceLoss(nn.Module):
    """Class-balanced Focal Cross-Entropy + Multi-Class Soft Dice Loss."""

    def __init__(self, weight: torch.Tensor, ignore_index: int = 255, gamma: float = 1.5, dice_weight: float = 0.45) -> None:
        super().__init__()
        self.weight = weight
        self.ignore_index = ignore_index
        self.gamma = gamma
        self.dice_weight = dice_weight

    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        ce = F.cross_entropy(logits, targets, weight=self.weight, ignore_index=self.ignore_index, reduction="none")
        valid = targets != self.ignore_index
        if not valid.any():
            return ce.sum() * 0.0
        pt = torch.exp(-ce[valid])
        focal = (((1.0 - pt) ** self.gamma) * ce[valid]).mean()

        probs = F.softmax(logits, dim=1)
        num_classes = logits.shape[1]
        safe_targets = torch.where(valid, targets, torch.zeros_like(targets))
        one_hot = F.one_hot(safe_targets, num_classes=num_classes).permute(0, 3, 1, 2).float()
        valid_f = valid.unsqueeze(1).float()
        probs = probs * valid_f
        one_hot = one_hot * valid_f
        dims = (0, 2, 3)
        inter = (probs * one_hot).sum(dims)
        denom = probs.sum(dims) + one_hot.sum(dims)
        dice_loss = 1.0 - ((2.0 * inter + 1.0) / (denom + 1.0)).mean()
        return (1.0 - self.dice_weight) * focal + self.dice_weight * dice_loss


def compute_miou(preds: torch.Tensor, targets: torch.Tensor, num_classes: int, ignore_index: int) -> tuple[float, list[float]]:
    valid = targets != ignore_index
    preds = preds[valid]
    targets = targets[valid]
    ious: list[float] = []
    for c in range(num_classes):
        inter = int(((preds == c) & (targets == c)).sum().item())
        union = int(((preds == c) | (targets == c)).sum().item())
        if union > 0:
            ious.append(inter / union)
    return (float(np.mean(ious)) if ious else 0.0), ious


def main() -> None:
    parser = argparse.ArgumentParser(description="Train 12-channel PyTorch U-Net on prepared CanalWatchAI tiles.")
    parser.add_argument("--dataset-dir", type=Path, default=settings.DATA_DIR / "datasets" / "unet_v1")
    parser.add_argument("--output-checkpoint", type=Path, default=settings.DATA_DIR / "models" / "unet_change_v1.pt")
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--lr", type=float, default=1e-3)
    parser.add_argument("--base-channels", type=int, default=32)
    parser.add_argument("--arch", choices=("unet", "res_se_unet"), default="unet")
    parser.add_argument("--loss", choices=("ce", "ce_dice", "ce_dice_focal"), default="ce_dice")
    parser.add_argument("--device", choices=("auto", "cpu", "cuda"), default="auto")
    parser.add_argument(
        "--allow-weak-bootstrap",
        action="store_true",
        help="Explicitly allow training on weak/uncalibrated bootstrap masks (for architecture testing only).",
    )
    args = parser.parse_args()

    manifest_path = args.dataset_dir / "manifest.json"
    if not manifest_path.is_file():
        raise SystemExit(f"Dataset manifest not found: {manifest_path}. Run scripts/prepare_unet_dataset.py first.")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("is_weak_bootstrap_only") and not args.allow_weak_bootstrap:
        raise SystemExit(
            "Refusing to train on weak_bootstrap masks without --allow-weak-bootstrap. "
            "Collect field_verified labels for operational training, or pass --allow-weak-bootstrap for testing."
        )

    mean = np.asarray(manifest["channel_mean"], dtype=np.float32)
    std = np.asarray(manifest["channel_std"], dtype=np.float32)
    ignore_index = int(manifest.get("ignore_index", 255))
    num_classes = len(manifest["classes"])
    in_channels = len(manifest["channels"])

    train_ds = CanalPatchDataset(args.dataset_dir, "train", mean, std, augment=True)
    val_ds = CanalPatchDataset(args.dataset_dir, "val", mean, std, augment=False)
    test_ds = CanalPatchDataset(args.dataset_dir, "test", mean, std, augment=False)
    if len(train_ds) == 0:
        raise SystemExit("No training tiles found in dataset.")

    device = torch.device("cuda" if (args.device == "auto" and torch.cuda.is_available()) or args.device == "cuda" else "cpu")
    model_cls = ResSEUNet if args.arch == "res_se_unet" else CanalWatchUNet
    model = model_cls(in_channels=in_channels, num_classes=num_classes, base=args.base_channels).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs))

    # Inverse-frequency class weights capped for stability
    counts = np.asarray([max(1, int(manifest["class_pixel_counts"].get(c, 1))) for c in manifest["classes"]], dtype=np.float64)
    inv_freq = counts.sum() / (num_classes * counts)
    class_weights = torch.tensor(np.clip(inv_freq, 0.25, 4.0), dtype=torch.float32, device=device)
    if args.loss == "ce_dice":
        criterion: nn.Module = BalancedCEDiceLoss(ignore_index=ignore_index, dice_weight=0.25, label_smoothing=0.03)
    elif args.loss == "ce_dice_focal":
        criterion = FocalDiceLoss(weight=class_weights, ignore_index=ignore_index)
    else:
        criterion = nn.CrossEntropyLoss(weight=class_weights, ignore_index=ignore_index)

    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True, drop_last=False)
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False) if len(val_ds) else None
    test_loader = DataLoader(test_ds, batch_size=args.batch_size, shuffle=False) if len(test_ds) else None

    best_miou = -1.0
    history: list[dict[str, Any]] = []
    args.output_checkpoint.parent.mkdir(parents=True, exist_ok=True)

    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for imgs, masks in train_loader:
            imgs, masks = imgs.to(device), masks.to(device)
            optimizer.zero_grad()
            logits = model(imgs)
            loss = criterion(logits, masks)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            optimizer.step()
            total_loss += float(loss.item()) * imgs.size(0)
        scheduler.step()
        train_loss = total_loss / len(train_ds)

        val_miou = 0.0
        if val_loader is not None:
            model.eval()
            all_preds, all_targets = [], []
            with torch.no_grad():
                for imgs, masks in val_loader:
                    logits = model(imgs.to(device))
                    all_preds.append(torch.argmax(logits, dim=1).cpu())
                    all_targets.append(masks)
            val_miou, _ = compute_miou(torch.cat(all_preds), torch.cat(all_targets), num_classes, ignore_index)

        history.append({"epoch": epoch, "train_loss": round(train_loss, 4), "val_miou": round(val_miou, 4)})
        print(f"Epoch {epoch:02d}/{args.epochs} · train_loss={train_loss:.4f} · val_mIoU={val_miou:.4f}")

        if val_miou >= best_miou:
            best_miou = val_miou
            torch.save({
                "model_state_dict": model.state_dict(),
                "architecture": args.arch,
                "in_channels": in_channels,
                "num_classes": num_classes,
                "base_channels": args.base_channels,
                "channels": manifest["channels"],
                "classes": manifest["classes"],
                "channel_mean": manifest["channel_mean"],
                "channel_std": manifest["channel_std"],
                "label_mode": manifest["label_mode"],
                "is_weak_bootstrap_only": manifest.get("is_weak_bootstrap_only", True),
                "best_val_miou": round(best_miou, 4),
                "trained_at": datetime.now(timezone.utc).isoformat(),
            }, args.output_checkpoint)

    test_metrics: dict[str, Any] = {"tiles": len(test_ds), "miou": None, "pixel_accuracy": None, "per_class_iou": {}}
    if test_loader is not None and args.output_checkpoint.is_file():
        best_ckpt = torch.load(args.output_checkpoint, map_location=device, weights_only=False)
        model.load_state_dict(best_ckpt["model_state_dict"])
        model.eval()
        t_preds, t_targets = [], []
        with torch.no_grad():
            for imgs, masks in test_loader:
                logits = model(imgs.to(device))
                t_preds.append(torch.argmax(logits, dim=1).cpu())
                t_targets.append(masks)
        cat_p = torch.cat(t_preds)
        cat_t = torch.cat(t_targets)
        valid_t = cat_t != ignore_index
        pix_acc = float((cat_p[valid_t] == cat_t[valid_t]).float().mean().item()) if valid_t.any() else 0.0
        test_miou, per_cls = compute_miou(cat_p, cat_t, num_classes, ignore_index)
        test_metrics = {
            "tiles": len(test_ds),
            "miou": round(test_miou, 4),
            "pixel_accuracy": round(pix_acc, 4),
            "per_class_iou": {
                manifest["classes"][i]: round(per_cls[i], 4)
                for i in range(min(len(per_cls), len(manifest["classes"])))
            },
        }
        print(
            f"Held-out TEST ({len(test_ds)} tiles) · mIoU={test_metrics['miou']:.4f} · "
            f"pixel_acc={test_metrics['pixel_accuracy']:.4f} · per_class={test_metrics['per_class_iou']}"
        )

    report_path = args.output_checkpoint.with_suffix(".metrics.json")
    report_path.write_text(json.dumps({
        "checkpoint": str(args.output_checkpoint),
        "device": str(device),
        "loss": args.loss,
        "epochs": args.epochs,
        "label_mode": manifest["label_mode"],
        "is_weak_bootstrap_only": manifest.get("is_weak_bootstrap_only", True),
        "best_val_miou": round(best_miou, 4),
        "test_metrics": test_metrics,
        "history": history,
    }, indent=2), encoding="utf-8")
    print(f"Saved best U-Net checkpoint to {args.output_checkpoint} (val_mIoU={best_miou:.4f})")


if __name__ == "__main__":
    main()
