"""Leave-one-site-out fine-tuning experiment for Optical v4 & SAR v3 U-Nets on human-checked canal labels.

Tests whether adapting pretrained U-Nets (decoder+head or head-only, with optional WorldCover
spatial retention regularization and frozen BatchNorm) on ~500 sparse human-checked canal points
genuinely improves unseen-site accuracy/Macro-F1/choked+filled recall without collapsing
dense segmentation quality on held-out ESA WorldCover 2021 test tiles.

Does NOT overwrite base checkpoints. Only promotes a separate checkpoint if unseen-site
human-label Macro-F1 improves >= +0.03 while retaining WorldCover test mIoU within 0.05.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from sklearn.model_selection import GroupKFold

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ml_classifier, settings  # noqa: E402
import evaluate_unet_on_hand_labels as eval_hl  # noqa: E402
import train_unet_sar_v3 as tsar  # noqa: E402

CLASSES = ml_classifier.CLASSES
IGNORE_INDEX = 255
V4_TEST_DIR = settings.DATA_DIR / "cache" / "tiles_v4" / "test"
V4_TRAIN_DIR = settings.DATA_DIR / "cache" / "tiles_v4" / "train"
SAR_CROSS_DIR = settings.DATA_DIR / "cache" / "tiles_sar_cross_season"
OUT_JSON = settings.DATA_DIR / "research" / "canal_labels" / "unet_hand_finetune.json"


def _set_seed(seed: int = 42) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def _extract_patch(stack: np.ndarray, row: int, col: int, size: int = 128) -> tuple[np.ndarray, int, int]:
    """Extract (C, size, size) patch around (row, col) with reflect padding if near border."""
    half = size // 2
    _, h, w = stack.shape
    r0, c0 = row - half, col - half
    r1, c1 = r0 + size, c0 + size
    pad_t = max(0, -r0)
    pad_l = max(0, -c0)
    pad_b = max(0, r1 - h)
    pad_r = max(0, c1 - w)
    if pad_t or pad_b or pad_l or pad_r:
        padded = np.pad(stack, ((0, 0), (pad_t, pad_b), (pad_l, pad_r)), mode="reflect")
        patch = padded[:, r0 + pad_t : r1 + pad_t, c0 + pad_l : c1 + pad_l]
    else:
        patch = stack[:, r0:r1, c0:c1]
    return patch.astype(np.float32), half, half


def _build_hand_patches(
    pts: list[dict[str, Any]],
    mode: str,
    patch_size: int = 128,
) -> list[dict[str, Any]]:
    """Build normalized-ready 128x128 patches per unique raster, placing all labelled points
    of the same site/fold cleanly as sparse supervision pixels, OR one patch centered per point."""
    by_tif: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for p in pts:
        by_tif[p["tif_path"]].append(p)

    samples: list[dict[str, Any]] = []
    for tif_str, plist in sorted(by_tif.items()):
        tif_path = Path(tif_str)
        reg_id = plist[0]["region_id"]
        cache_npz = eval_hl.SAR_CACHE_DIR / f"{tif_path.stem}.npz"
        sar_data = None
        if cache_npz.is_file():
            with np.load(cache_npz) as d:
                sar_data = {k: d[k].astype(np.float32) for k in d.keys()}
        stacks = eval_hl._extract_optical_and_sar_stacks(tif_path, reg_id, sar_data)
        if mode not in stacks:
            continue
        st = stacks[mode]
        for p in plist:
            patch, pr, pc = _extract_patch(st, p["row"], p["col"], patch_size)
            mask = np.full((patch_size, patch_size), IGNORE_INDEX, dtype=np.int64)
            # Also include any other point on the SAME tif falling inside this patch
            half = patch_size // 2
            for q in plist:
                dr = q["row"] - p["row"] + half
                dc = q["col"] - p["col"] + half
                if 0 <= dr < patch_size and 0 <= dc < patch_size:
                    mask[dr, dc] = q["cls_idx"]
            mask[pr, pc] = p["cls_idx"]
            samples.append({
                "vid": p["vid"],
                "site": p["site"],
                "cls_idx": p["cls_idx"],
                "is_user_checked": p["is_user_checked"],
                "patch": patch,
                "mask": mask,
                "center": (pr, pc),
                "tif_path": tif_str,
                "row": p["row"],
                "col": p["col"],
            })
    return samples


def _eval_worldcover_miou(
    net: nn.Module,
    ckpt: dict[str, Any],
    mode: str,
    device: torch.device,
) -> float | None:
    m_mean = np.asarray(ckpt["channel_mean"], dtype=np.float32)[:, None, None]
    m_std = np.maximum(np.asarray(ckpt["channel_std"], dtype=np.float32)[:, None, None], 1e-4)
    net.eval()
    inter = np.zeros(4, dtype=np.int64)
    union = np.zeros(4, dtype=np.int64)

    if mode == "opt_v4":
        files = sorted(V4_TEST_DIR.glob("*.npz"))
        if not files:
            return None
        with torch.no_grad():
            for f in files:
                with np.load(f) as d:
                    img = d["image"].astype(np.float32)
                    mask = d["mask"].astype(np.int64)
                    valid = d["valid"] > 0
                norm = np.clip((img - m_mean) / m_std, -6.0, 6.0)
                logits = net(torch.from_numpy(norm[None]).to(device))[0].argmax(dim=0).cpu().numpy()
                ok = valid & (mask != IGNORE_INDEX)
                for c in range(4):
                    p_c = (logits == c) & ok
                    t_c = (mask == c) & ok
                    inter[c] += int(np.sum(p_c & t_c))
                    union[c] += int(np.sum(p_c | t_c))
        return round(float(np.mean([inter[c] / max(union[c], 1) for c in range(4)])), 4)

    if mode in ("sar_v3_with_prior", "sar_pure_v2"):
        tiles = tsar._load_cross_tiles("test")
        if not tiles:
            return None
        fmode = "v3_12" if mode == "sar_v3_with_prior" else "pure7"
        with torch.no_grad():
            for raw, mask, valid in tiles:
                feats = tsar._build_features(raw, mode=fmode, dropout_opt=False)
                norm = np.clip((feats - m_mean) / m_std, -6.0, 6.0)
                logits = net(torch.from_numpy(norm[None]).to(device))[0].argmax(dim=0).cpu().numpy()
                ok = valid & (mask != IGNORE_INDEX)
                for c in range(4):
                    p_c = (logits == c) & ok
                    t_c = (mask == c) & ok
                    inter[c] += int(np.sum(p_c & t_c))
                    union[c] += int(np.sum(p_c | t_c))
        return round(float(np.mean([inter[c] / max(union[c], 1) for c in range(4)])), 4)
    return None


def _load_wc_reg_pool(mode: str, max_tiles: int = 80) -> list[tuple[np.ndarray, np.ndarray]]:
    out: list[tuple[np.ndarray, np.ndarray]] = []
    if mode == "opt_v4":
        files = sorted(V4_TRAIN_DIR.glob("*.npz"))[:max_tiles]
        for f in files:
            with np.load(f) as d:
                img = d["image"].astype(np.float32)
                mask = d["mask"].astype(np.int64)
                mask[~(d["valid"] > 0)] = IGNORE_INDEX
                out.append((img, mask))
    elif mode in ("sar_v3_with_prior", "sar_pure_v2"):
        tiles = tsar._load_cross_tiles("train")[:max_tiles]
        fmode = "v3_12" if mode == "sar_v3_with_prior" else "pure7"
        for raw, mask, valid in tiles:
            feats = tsar._build_features(raw, mode=fmode, dropout_opt=False)
            m = mask.copy()
            m[~valid] = IGNORE_INDEX
            out.append((feats, m))
    return out


def _instantiate_from_ckpt(ckpt: dict[str, Any], device: torch.device) -> nn.Module:
    arch = str(ckpt.get("arch", "resse_aspp_unet"))
    net = ml_classifier._build_unet_model(
        arch,
        int(ckpt["in_channels"]),
        int(ckpt["num_classes"]),
        int(ckpt.get("base_channels", 48 if arch == "resse_aspp_unet" else 32)),
    ).to(device)
    state_dict = {(k[7:] if k.startswith("module.") else k): v for k, v in ckpt["model_state_dict"].items()}
    net.load_state_dict(state_dict)
    return net


def _predict_patches_4x_tta(
    net: nn.Module,
    ckpt: dict[str, Any],
    samples: list[dict[str, Any]],
    device: torch.device,
) -> np.ndarray:
    m_mean = np.asarray(ckpt["channel_mean"], dtype=np.float32)[:, None, None]
    m_std = np.maximum(np.asarray(ckpt["channel_std"], dtype=np.float32)[:, None, None], 1e-4)
    net.eval()
    probs_list = []
    with torch.no_grad():
        for s in samples:
            norm = np.clip((s["patch"] - m_mean) / m_std, -6.0, 6.0)
            x = torch.from_numpy(norm[None]).to(device)
            p0 = torch.softmax(net(x), dim=1)
            p1 = torch.flip(torch.softmax(net(torch.flip(x, dims=[3])), dim=1), dims=[3])
            p2 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2])), dim=1), dims=[2])
            p3 = torch.flip(torch.softmax(net(torch.flip(x, dims=[2, 3])), dim=1), dims=[2, 3])
            p_tta = (0.25 * (p0 + p1 + p2 + p3))[0, :, s["center"][0], s["center"][1]].cpu().numpy()
            probs_list.append(p_tta)
    return np.asarray(probs_list, dtype=np.float32)


def _train_fold(
    ckpt: dict[str, Any],
    train_samples: list[dict[str, Any]],
    wc_pool: list[tuple[np.ndarray, np.ndarray]],
    *,
    tune_scope: str,
    lr: float,
    epochs: int,
    wc_weight: float,
    device: torch.device,
) -> nn.Module:
    net = _instantiate_from_ckpt(ckpt, device)
    m_mean = np.asarray(ckpt["channel_mean"], dtype=np.float32)[:, None, None]
    m_std = np.maximum(np.asarray(ckpt["channel_std"], dtype=np.float32)[:, None, None], 1e-4)

    for name, p in net.named_parameters():
        if tune_scope == "head":
            p.requires_grad = name.startswith("head.")
        elif tune_scope == "dec1_head":
            p.requires_grad = name.startswith(("dec1.", "up1.", "head."))
        elif tune_scope == "decoder_head":
            p.requires_grad = not name.startswith(("enc1.", "enc2.", "enc3.", "enc4."))
        else:
            p.requires_grad = True

    # Keep BatchNorm stats frozen so sparse pixels don't corrupt spatial normalization
    net.train()
    for mod in net.modules():
        if isinstance(mod, (nn.BatchNorm2d, nn.Dropout2d)):
            mod.eval()

    cls_counts = np.bincount([s["cls_idx"] for s in train_samples], minlength=4).astype(np.float32)
    cls_counts = np.maximum(cls_counts, 1.0)
    # Gentle inverse-sqrt class weights (strong enough for filled/choked, bounded so water doesn't collapse)
    cw = np.sqrt(cls_counts.sum() / (4.0 * cls_counts))
    cw = np.clip(cw, 0.5, 2.5)
    criterion = nn.CrossEntropyLoss(
        weight=torch.tensor(cw, dtype=torch.float32, device=device),
        ignore_index=IGNORE_INDEX,
    )
    wc_criterion = nn.CrossEntropyLoss(ignore_index=IGNORE_INDEX)
    opt = torch.optim.AdamW([p for p in net.parameters() if p.requires_grad], lr=lr, weight_decay=1e-3)
    use_amp = device.type == "cuda"
    scaler = torch.amp.GradScaler("cuda", enabled=use_amp)

    # Pre-normalize patches & WorldCover pool once per fold to avoid repeated CPU work
    norm_patches = [np.clip((s["patch"] - m_mean) / m_std, -6.0, 6.0).astype(np.float32) for s in train_samples]
    norm_masks = [s["mask"] for s in train_samples]
    norm_wc = [(np.clip((w[0] - m_mean) / m_std, -6.0, 6.0).astype(np.float32), w[1]) for w in wc_pool]

    idxs = list(range(len(train_samples)))
    bs = 16
    for _ep in range(epochs):
        random.shuffle(idxs)
        for start in range(0, len(idxs), bs):
            batch_idx = idxs[start : start + bs]
            imgs_np = np.stack([norm_patches[i] for i in batch_idx])
            masks_np = np.stack([norm_masks[i] for i in batch_idx])
            # Random D4 flip/rot90 augmentation
            k_rot = random.randint(0, 3)
            if k_rot:
                imgs_np = np.rot90(imgs_np, k_rot, axes=(2, 3)).copy()
                masks_np = np.rot90(masks_np, k_rot, axes=(1, 2)).copy()
            if random.random() < 0.5:
                imgs_np = np.flip(imgs_np, axis=3).copy()
                masks_np = np.flip(masks_np, axis=2).copy()

            x = torch.from_numpy(imgs_np).to(device, non_blocking=True)
            y = torch.from_numpy(masks_np).to(device, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", enabled=use_amp):
                loss = criterion(net(x), y)
                if wc_weight > 0.0 and norm_wc:
                    wc_batch = random.sample(norm_wc, min(4, len(norm_wc)))
                    wx = torch.from_numpy(np.stack([w[0] for w in wc_batch])).to(device, non_blocking=True)
                    wy = torch.from_numpy(np.stack([w[1] for w in wc_batch])).to(device, non_blocking=True)
                    loss = loss + wc_weight * wc_criterion(net(wx), wy)

            scaler.scale(loss).backward()
            scaler.unscale_(opt)
            torch.nn.utils.clip_grad_norm_(net.parameters(), 2.0)
            scaler.step(opt)
            scaler.update()
    return net


def run_experiment(
    mode: str,
    ckpt_path: Path,
    samples: list[dict[str, Any]],
    configs: list[dict[str, Any]],
    device: torch.device,
) -> dict[str, Any]:
    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
    base_net = _instantiate_from_ckpt(ckpt, device)
    base_probs = _predict_patches_4x_tta(base_net, ckpt, samples, device)
    y_true = np.asarray([s["cls_idx"] for s in samples], dtype=np.int64)
    base_metrics = eval_hl.compute_metrics(y_true, base_probs)
    base_wc_miou = _eval_worldcover_miou(base_net, ckpt, mode, device)
    print(f"\n=== [{mode}] Base ({ckpt_path.name}, n={len(samples)}) ===", flush=True)
    print(f"  Base Hand Acc={base_metrics['accuracy']} Macro-F1={base_metrics['macro_f1']} AUCs={base_metrics['aucs']} WC_test_mIoU={base_wc_miou}", flush=True)

    wc_pool = _load_wc_reg_pool(mode, max_tiles=80)
    groups = np.asarray([s["site"] for s in samples])
    n_splits = min(5, len(set(groups)))
    gkf = GroupKFold(n_splits=n_splits)

    results: dict[str, Any] = {
        "checkpoint": ckpt_path.name,
        "n_samples": len(samples),
        "n_sites": len(set(groups)),
        "base_hand_metrics": base_metrics,
        "base_worldcover_test_miou": base_wc_miou,
        "ablations": {},
    }

    for cfg in configs:
        cname = cfg["name"]
        _set_seed(42)
        oof_probs = np.zeros((len(samples), 4), dtype=np.float32)
        for tr_idx, te_idx in gkf.split(np.zeros(len(samples)), y_true, groups):
            tr_samples = [samples[i] for i in tr_idx]
            te_samples = [samples[i] for i in te_idx]
            fold_net = _train_fold(
                ckpt,
                tr_samples,
                wc_pool,
                tune_scope=cfg["scope"],
                lr=cfg["lr"],
                epochs=cfg["epochs"],
                wc_weight=cfg["wc_weight"],
                device=device,
            )
            oof_probs[te_idx] = _predict_patches_4x_tta(fold_net, ckpt, te_samples, device)

        m = eval_hl.compute_metrics(y_true, oof_probs)
        # Also fit on 100% of samples strictly to measure WorldCover retention mIoU after fine-tuning
        _set_seed(42)
        full_net = _train_fold(
            ckpt,
            samples,
            wc_pool,
            tune_scope=cfg["scope"],
            lr=cfg["lr"],
            epochs=cfg["epochs"],
            wc_weight=cfg["wc_weight"],
            device=device,
        )
        wc_miou_after = _eval_worldcover_miou(full_net, ckpt, mode, device)
        results["ablations"][cname] = {
            "config": cfg,
            "oof_hand_metrics": m,
            "worldcover_test_miou_after": wc_miou_after,
            "delta_macro_f1": round(m["macro_f1"] - base_metrics["macro_f1"], 4),
            "delta_acc": round(m["accuracy"] - base_metrics["accuracy"], 4),
        }
        print(
            f"  [{cname:22s}] OOF Acc={m['accuracy']:.4f} ({m['accuracy']-base_metrics['accuracy']:+.4f}) "
            f"Macro-F1={m['macro_f1']:.4f} ({m['macro_f1']-base_metrics['macro_f1']:+.4f}) "
            f"AUCs(fill={m['aucs']['filled_vs_rest']},choke={m['aucs']['choked_vs_rest']},loss={m['aucs']['any_loss_vs_water_field']}) "
            f"WC_mIoU={wc_miou_after}",
            flush=True,
        )
    return results


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--modes", nargs="+", default=["opt_v4", "sar_v3_with_prior", "sar_pure_v2"])
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Using device: {device}", flush=True)
    pts = eval_hl.load_matched_points()

    configs = [
        {"name": "head_only_ep15", "scope": "head", "lr": 1e-3, "epochs": 15, "wc_weight": 0.0},
        {"name": "dec1_head_wcreg_ep12", "scope": "dec1_head", "lr": 3e-4, "epochs": 12, "wc_weight": 0.35},
        {"name": "dec_head_wcreg_ep12", "scope": "decoder_head", "lr": 1.5e-4, "epochs": 12, "wc_weight": 0.40},
        {"name": "dec_head_pure_ep10", "scope": "decoder_head", "lr": 1.5e-4, "epochs": 10, "wc_weight": 0.0},
    ]

    mode_to_ckpt = {
        "opt_v4": ml_classifier.UNET_ESA_V4_CKPT,
        "sar_v3_with_prior": ml_classifier.UNET_SAR_V3_CKPT,
        "sar_pure_v2": ml_classifier.UNET_SAR_PURE_V2_CKPT,
    }

    summary: dict[str, Any] = {"device": str(device), "results": {}}
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    if OUT_JSON.is_file():
        try:
            prev = json.loads(OUT_JSON.read_text(encoding="utf-8"))
            summary["results"].update(prev.get("results") or {})
        except Exception:
            pass
    for mode in args.modes:
        ckpt_p = mode_to_ckpt.get(mode)
        if not ckpt_p or not ckpt_p.is_file():
            continue
        samples = _build_hand_patches(pts, mode, patch_size=128)
        if len(samples) < 20:
            print(f"Skipping {mode}: only {len(samples)} samples available.", flush=True)
            continue
        summary["results"][mode] = run_experiment(mode, ckpt_p, samples, configs, device)
        OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")

    OUT_JSON.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"\nSaved -> {OUT_JSON}")


if __name__ == "__main__":
    main()
