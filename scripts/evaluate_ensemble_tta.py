"""Evaluate Softmax Ensemble (v1 + v2) with 4x Test-Time Augmentation (TTA) on held-out tiles."""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings
from scripts.train_unet import CanalPatchDataset, CanalWatchUNet, compute_miou


def _load_net(ckpt_path: Path, device: torch.device):
    ckpt = torch.load(ckpt_path, map_location=device, weights_only=False)
    net = CanalWatchUNet(
        in_channels=int(ckpt["in_channels"]),
        num_classes=int(ckpt["num_classes"]),
        base=int(ckpt.get("base_channels", 32)),
    ).to(device)
    net.load_state_dict(ckpt["model_state_dict"])
    net.eval()
    return net, ckpt


def _tta_probs(net: torch.nn.Module, x: torch.Tensor) -> torch.Tensor:
    """4x Test-Time Augmentation: identity, horizontal flip, vertical flip, both flips."""
    p0 = torch.softmax(net(x), dim=1)
    p1 = torch.flip(torch.softmax(net(torch.flip(x, dims=[3])), dim=1), dims=[3])
    p2 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2])), dim=1), dims=[2])
    p3 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2, 3])), dim=1), dims=[2, 3])
    return 0.25 * (p0 + p1 + p2 + p3)


def eval_split(nets: list[torch.nn.Module], ds: CanalPatchDataset, num_classes: int, ignore_index: int, device: torch.device):
    preds_all, targets_all = [], []
    with torch.no_grad():
        for i in range(len(ds)):
            img, mask = ds[i]
            x = img.unsqueeze(0).to(device)
            prob_sum = None
            for net in nets:
                p = _tta_probs(net, x)
                prob_sum = p if prob_sum is None else (prob_sum + p)
            avg_prob = prob_sum / len(nets)
            preds_all.append(torch.argmax(avg_prob, dim=1).squeeze(0).cpu())
            targets_all.append(mask)
    cat_p = torch.stack(preds_all)
    cat_t = torch.stack(targets_all)
    valid = cat_t != ignore_index
    pix_acc = float((cat_p[valid] == cat_t[valid]).float().mean().item()) if valid.any() else 0.0
    miou, per_cls = compute_miou(cat_p, cat_t, num_classes, ignore_index)
    return miou, pix_acc, per_cls


def main() -> None:
    dataset_dir = settings.DATA_DIR / "datasets" / "unet_esa_worldcover_v1"
    models_dir = settings.DATA_DIR / "models"
    ckpt_paths = [models_dir / "unet_esa_worldcover_v1.pt", models_dir / "unet_esa_worldcover_v2.pt"]
    existing = [p for p in ckpt_paths if p.is_file()]
    if not existing:
        raise SystemExit("No U-Net checkpoints found to ensemble.")

    manifest = json.loads((dataset_dir / "manifest.json").read_text(encoding="utf-8"))
    mean = np.asarray(manifest["channel_mean"], dtype=np.float32)
    std = np.asarray(manifest["channel_std"], dtype=np.float32)
    ignore_index = int(manifest.get("ignore_index", 255))
    num_classes = len(manifest["classes"])
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    nets = [_load_net(p, device)[0] for p in existing]
    val_ds = CanalPatchDataset(dataset_dir, "val", mean, std, augment=False)
    test_ds = CanalPatchDataset(dataset_dir, "test", mean, std, augment=False)

    val_miou, val_acc, _ = eval_split(nets, val_ds, num_classes, ignore_index, device)
    test_miou, test_acc, per_cls = eval_split(nets, test_ds, num_classes, ignore_index, device)
    per_class_iou = {
        manifest["classes"][i]: round(per_cls[i], 4)
        for i in range(min(len(per_cls), len(manifest["classes"])))
    }

    report = {
        "checkpoint": "ensemble(v1+v2)+4xTTA",
        "members": [p.name for p in existing],
        "tta": "4x_flip_rot_softmax_avg",
        "label_mode": manifest["label_mode"],
        "is_weak_bootstrap_only": False,
        "best_val_miou": round(val_miou, 4),
        "val_pixel_accuracy": round(val_acc, 4),
        "test_metrics": {
            "tiles": len(test_ds),
            "miou": round(test_miou, 4),
            "pixel_accuracy": round(test_acc, 4),
            "per_class_iou": per_class_iou,
        },
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
    }
    out_path = models_dir / "unet_ensemble_tta.metrics.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(
        f"ENSEMBLE_TTA_OK ({len(existing)} models) · val_mIoU={val_miou:.4f} · "
        f"test_mIoU={test_miou:.4f} · test_pixel_acc={test_acc:.4f} · per_class={per_class_iou}"
    )


if __name__ == "__main__":
    main()
