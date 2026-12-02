"""Fine-tune the pretrained ESA WorldCover PyTorch U-Net decoder/head on 2026 field_verified labels.

Freezes the encoder weights so small field-verified 2026 ground-truth sets (e.g. 50-100 polygons/points
from SQLite observations with status='field_verified') adapt the classifier cleanly without catastrophic
forgetting. Never fabricates labels.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import ml_classifier, settings
from scripts.prepare_unet_dataset import prepare_dataset
from scripts.train_unet import BalancedCEDiceLoss, CanalPatchDataset, CanalWatchUNet, compute_miou


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune U-Net decoder/head on 2026 field_verified labels.")
    parser.add_argument("--base-checkpoint", type=Path, default=ml_classifier.active_unet_checkpoint())
    parser.add_argument("--output-checkpoint", type=Path, default=settings.DATA_DIR / "models" / "unet_change_v1.pt")
    parser.add_argument("--dataset-dir", type=Path, default=settings.DATA_DIR / "datasets" / "unet_field_2026")
    parser.add_argument("--epochs", type=int, default=12)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--batch-size", type=int, default=4)
    args = parser.parse_args()

    if not args.base_checkpoint or not args.base_checkpoint.is_file():
        raise SystemExit("No pretrained base U-Net checkpoint found. Train on ESA WorldCover first.")

    manifest = prepare_dataset(
        args.dataset_dir,
        label_mode="field_verified",
        tile_size=128,
        stride=96,
        min_valid_fraction=0.5,
        max_analyses_per_region=4,
    )
    if manifest["total_tiles"] == 0:
        print(
            "No field_verified 2026 observations with geometry found in SQLite yet. "
            "Collect and verify field observations (with GPS/polygons) in the Community tab, then re-run this script."
        )
        return

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(args.base_checkpoint, map_location=device, weights_only=False)
    model = CanalWatchUNet(
        in_channels=int(ckpt["in_channels"]),
        num_classes=int(ckpt["num_classes"]),
        base=int(ckpt.get("base_channels", 32)),
    ).to(device)
    model.load_state_dict(ckpt["model_state_dict"])

    # Freeze encoder blocks; fine-tune bottleneck + decoder + head
    for name, param in model.named_parameters():
        if name.startswith(("enc1.", "enc2.", "enc3.")):
            param.requires_grad = False

    mean = np.asarray(ckpt["channel_mean"], dtype=np.float32)
    std = np.asarray(ckpt["channel_std"], dtype=np.float32)
    ignore_index = int(manifest.get("ignore_index", 255))
    num_classes = int(ckpt["num_classes"])

    train_ds = CanalPatchDataset(args.dataset_dir, "train", mean, std, augment=True)
    val_ds = CanalPatchDataset(args.dataset_dir, "val", mean, std, augment=False)
    if len(train_ds) == 0:
        raise SystemExit("Field-verified dataset has no training tiles.")

    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=args.lr, weight_decay=1e-4)
    criterion = BalancedCEDiceLoss(ignore_index=ignore_index, dice_weight=0.25, label_smoothing=0.02)
    loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True)

    best_val = -1.0
    for epoch in range(1, args.epochs + 1):
        model.train()
        for imgs, masks in loader:
            imgs, masks = imgs.to(device), masks.to(device)
            optimizer.zero_grad()
            loss = criterion(model(imgs), masks)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            optimizer.step()

        val_miou = 0.0
        if len(val_ds):
            model.eval()
            preds, targs = [], []
            with torch.no_grad():
                for i in range(len(val_ds)):
                    img, mask = val_ds[i]
                    preds.append(torch.argmax(model(img.unsqueeze(0).to(device)), dim=1).squeeze(0).cpu())
                    targs.append(mask)
            val_miou, _ = compute_miou(torch.stack(preds), torch.stack(targs), num_classes, ignore_index)
        if val_miou >= best_val:
            best_val = val_miou
            torch.save({
                **ckpt,
                "model_state_dict": model.state_dict(),
                "label_mode": "field_verified_2026_finetuned",
                "is_weak_bootstrap_only": False,
                "best_val_miou": round(best_val, 4),
                "finetuned_from": args.base_checkpoint.name,
                "trained_at": datetime.now(timezone.utc).isoformat(),
            }, args.output_checkpoint)

    print(f"Fine-tuned 2026 field_verified U-Net saved to {args.output_checkpoint} (val_mIoU={best_val:.4f})")


if __name__ == "__main__":
    main()
