"""Build real cross-season 2-date Sentinel-1 + dry-season Sentinel-2 dataset (.data/cache/tiles_sar_cross_season).

For each of the 16 Bangladesh basins:
  - Dry-season Sentinel-2 L2A (Jan-Apr 2021, clear)   -> dry_ndvi, dry_mndwi
  - Dry-season Sentinel-1 RTC (Jan-Apr 2021)          -> before_vv_norm, before_vh_norm
  - Peak-monsoon Sentinel-1 RTC (Jun-Sep 2021)        -> after_vv_norm, after_vh_norm
  - JRC GSW 1984-2024 + Copernicus DEM GLO-30         -> jrc_occ, copdem_norm
  - ESA WorldCover 10m 2021 labels (4 classes)        -> mask

Output tiles (8, 128, 128) float32 in .data/cache/tiles_sar_cross_season/{train,val,test}/*.npz.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import pystac_client

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import ml_classifier, settings  # noqa: E402
from scripts.train_unet_v4_local import (  # noqa: E402
    BASINS,
    CLASSES,
    IGNORE_INDEX,
    STAC_URL,
    _fetch_copdem_norm,
    _fetch_esa_worldcover_mask,
    _fetch_jrc_occurrence,
    _make_grid,
    _read_s2_features,
    _read_stac_asset,
    _spatial_split,
)

OUT_DIR = settings.DATA_DIR / "cache" / "tiles_sar_cross_season"
RAW_8_CHANNELS = [
    "before_vv_norm",
    "before_vh_norm",
    "after_vv_norm",
    "after_vh_norm",
    "dry_ndvi",
    "dry_mndwi",
    "jrc_occ",
    "copdem_norm",
]


def _fetch_s1_window(
    catalog: pystac_client.Client,
    grid: dict[str, Any],
    windows: tuple[str, ...],
) -> tuple[np.ndarray, np.ndarray, np.ndarray] | None:
    for dt_range in windows:
        try:
            items = list(
                catalog.search(
                    collections=["sentinel-1-rtc"],
                    bbox=grid["bbox"],
                    datetime=dt_range,
                    max_items=8,
                ).items()
            )
            for item in items:
                if "vv" not in item.assets or "vh" not in item.assets:
                    continue
                vv = _read_stac_asset(item, "vv", grid, categorical=False)
                vh = _read_stac_asset(item, "vh", grid, categorical=False)
                valid_sar = np.isfinite(vv) & np.isfinite(vh) & (vv > 0) & (vh > 0)
                if float(np.mean(valid_sar)) <= 0.35:
                    continue
                vv_db = np.where(valid_sar, 10.0 * np.log10(np.maximum(vv, 1e-6)), np.nan)
                vh_db = np.where(valid_sar, 10.0 * np.log10(np.maximum(vh, 1e-6)), np.nan)
                vv_norm = np.where(np.isfinite(vv_db), np.clip((vv_db + 12.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
                vh_norm = np.where(np.isfinite(vh_db), np.clip((vh_db + 18.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
                return vv_norm, vh_norm, valid_sar
        except Exception as exc:
            print(f"    S1 window {dt_range} error: {exc}", flush=True)
    return None


def _fetch_dry_s2(catalog: pystac_client.Client, grid: dict[str, Any]) -> dict[str, np.ndarray] | None:
    for dt_range in ("2021-01-15/2021-04-15", "2021-01-01/2021-04-30"):
        try:
            items = sorted(
                catalog.search(
                    collections=["sentinel-2-l2a"],
                    bbox=grid["bbox"],
                    datetime=dt_range,
                    query={"eo:cloud_cover": {"lt": 20}},
                    max_items=6,
                ).items(),
                key=lambda it: float(it.properties.get("eo:cloud_cover", 100.0)),
            )
            for it in items[:3]:
                feats = _read_s2_features(it, grid)
                if feats is not None:
                    return feats
        except Exception as exc:
            print(f"    S2 window {dt_range} error: {exc}", flush=True)
    return None


def build_dataset(*, rebuild: bool = False, tile_size: int = 128, stride: int = 96, min_valid_fraction: float = 0.70) -> dict[str, Any]:
    manifest_path = OUT_DIR / "manifest.json"
    if manifest_path.is_file() and not rebuild:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        print(f"[cross_season] Reusing cached tiles from {OUT_DIR}: {manifest['split_counts']}", flush=True)
        return manifest

    for split in ("train", "val", "test"):
        split_dir = OUT_DIR / split
        split_dir.mkdir(parents=True, exist_ok=True)
        if rebuild:
            for f in split_dir.glob("*.npz"):
                f.unlink(missing_ok=True)

    print(f"[cross_season] Building real Feb-Mar S2/S1 + Jul-Sep S1 tiles across {len(BASINS)} basins...", flush=True)
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace, timeout=45.0)
    split_counts = {"train": 0, "val": 0, "test": 0}
    class_counts = {c: 0 for c in CLASSES}
    ch_sum = np.zeros(len(RAW_8_CHANNELS), dtype=np.float64)
    ch_sq = np.zeros(len(RAW_8_CHANNELS), dtype=np.float64)
    total_train_px = 0
    basins_ok = 0

    for idx, (basin_id, (lat, lon, half_deg)) in enumerate(BASINS.items(), start=1):
        print(f"[{idx:02d}/{len(BASINS)}] {basin_id}...", flush=True)
        try:
            grid = _make_grid(lat, lon, half_deg, pixel_size_m=10.0)
            label_mask = _fetch_esa_worldcover_mask(catalog, grid)
            if label_mask is None or float(np.mean(label_mask != IGNORE_INDEX)) < 0.4:
                print(f"  Skipping {basin_id}: insufficient ESA WorldCover 2021 labels", flush=True)
                continue

            dry_s2 = _fetch_dry_s2(catalog, grid)
            if dry_s2 is None:
                print(f"  Skipping {basin_id}: no clear dry-season S2 scene", flush=True)
                continue

            s1_before = _fetch_s1_window(catalog, grid, ("2021-01-15/2021-04-15", "2021-01-01/2021-04-30"))
            s1_after = _fetch_s1_window(catalog, grid, ("2021-06-15/2021-09-30", "2021-06-01/2021-10-31"))
            if s1_before is None or s1_after is None:
                print(f"  Skipping {basin_id}: missing dry/monsoon Sentinel-1 RTC pair", flush=True)
                continue

            b_vv, b_vh, b_valid = s1_before
            a_vv, a_vh, a_valid = s1_after
            jrc_occ = _fetch_jrc_occurrence(grid)
            dem_norm = _fetch_copdem_norm(catalog, grid)

            valid = dry_s2["valid"] & b_valid & a_valid & (label_mask != IGNORE_INDEX)
            clean = lambda arr: np.where(np.isfinite(arr), arr, 0.0).astype(np.float32)
            stack = np.stack(
                [
                    b_vv,
                    b_vh,
                    a_vv,
                    a_vh,
                    np.clip(clean(dry_s2["ndvi"]), -1.0, 1.0),
                    np.clip(clean(dry_s2["mndwi"]), -1.0, 1.0),
                    jrc_occ,
                    dem_norm,
                ],
                axis=0,
            ).astype(np.float32)

            h, w = label_mask.shape
            basin_tiles = 0
            for r_idx, y in enumerate(range(0, max(1, h - tile_size + 1), stride)):
                for c_idx, x in enumerate(range(0, max(1, w - tile_size + 1), stride)):
                    patch_valid = valid[y : y + tile_size, x : x + tile_size]
                    patch_mask = label_mask[y : y + tile_size, x : x + tile_size]
                    if patch_valid.shape != (tile_size, tile_size):
                        continue
                    if float(np.mean(patch_valid & (patch_mask != IGNORE_INDEX))) < min_valid_fraction:
                        continue
                    patch_img = stack[:, y : y + tile_size, x : x + tile_size]
                    split = _spatial_split(basin_id, r_idx, c_idx)
                    out_file = OUT_DIR / split / f"{basin_id}_r{r_idx}_c{c_idx}.npz"
                    np.savez_compressed(out_file, image=patch_img, mask=patch_mask, valid=patch_valid.astype(np.uint8))
                    split_counts[split] += 1
                    basin_tiles += 1

                    if split == "train":
                        v_flat = patch_img[:, patch_valid].astype(np.float64)
                        ch_sum += np.sum(v_flat, axis=1)
                        ch_sq += np.sum(v_flat ** 2, axis=1)
                        total_train_px += int(v_flat.shape[1])
                    for cls_i, cls_name in enumerate(CLASSES):
                        class_counts[cls_name] += int(np.count_nonzero(patch_mask == cls_i))

            basins_ok += 1
            print(f"  +{basin_tiles} tiles | basins_ok={basins_ok} | splits={split_counts}", flush=True)
        except Exception as exc:
            print(f"  Basin {basin_id} error: {exc}", flush=True)

    if basins_ok < 10 or split_counts["train"] < 40 or split_counts["val"] < 8 or split_counts["test"] < 8:
        raise RuntimeError(f"Insufficient cross-season dataset: basins_ok={basins_ok}, splits={split_counts}")

    mean = (ch_sum / max(1, total_train_px)).astype(np.float32)
    var = np.maximum((ch_sq / max(1, total_train_px)) - mean.astype(np.float64) ** 2, 1e-6)
    std = np.sqrt(var).astype(np.float32)

    manifest = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "label_mode": "cross_season_s2_dry_s1_pair_esa_worldcover_2021",
        "basins_succeeded": basins_ok,
        "basins_total": len(BASINS),
        "tile_size": tile_size,
        "stride": stride,
        "channels": RAW_8_CHANNELS,
        "classes": CLASSES,
        "split_counts": split_counts,
        "class_pixel_counts": class_counts,
        "channel_mean": [round(float(v), 6) for v in mean],
        "channel_std": [round(float(v), 6) for v in std],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[cross_season] Complete: basins={basins_ok}/{len(BASINS)} | splits={split_counts}", flush=True)
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--rebuild", action="store_true")
    args = parser.parse_args()
    build_dataset(rebuild=args.rebuild)


if __name__ == "__main__":
    main()
