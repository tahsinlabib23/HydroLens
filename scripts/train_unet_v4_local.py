"""Throttled local CPU trainer for HydroLens v4 (ResSEASPPUNet, 12-channel, 2021 multi-basin).

Throttles OpenMP/MKL/PyTorch threads and lowers Windows process priority to BELOW_NORMAL
so the machine stays responsive for interactive work while training runs in the background.
"""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import math
import os
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train HydroLens v4 locally (throttled CPU).")
    parser.add_argument("--epochs", type=int, default=25, help="Number of training epochs (default: 25).")
    parser.add_argument("--threads", type=int, default=6, help="CPU thread cap for Torch/BLAS (default: 6).")
    parser.add_argument("--batch-size", type=int, default=12, help="Training batch size (default: 12).")
    parser.add_argument("--rebuild-tiles", action="store_true", help="Force re-download and rebuild of 2021 tiles.")
    return parser.parse_args()


ARGS = _parse_args()

# Set BLAS/OpenMP thread caps BEFORE importing numpy or torch
os.environ["OMP_NUM_THREADS"] = str(ARGS.threads)
os.environ["MKL_NUM_THREADS"] = str(ARGS.threads)
os.environ["OPENBLAS_NUM_THREADS"] = str(ARGS.threads)
os.environ["NUMEXPR_NUM_THREADS"] = str(ARGS.threads)

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import httpx  # noqa: E402
import numpy as np  # noqa: E402
import planetary_computer  # noqa: E402
import pystac_client  # noqa: E402
import rasterio  # noqa: E402
import torch  # noqa: E402
import torch.nn as nn  # noqa: E402
import torch.nn.functional as F  # noqa: E402
from rasterio.transform import from_bounds  # noqa: E402
from rasterio.warp import Resampling, reproject, transform_bounds  # noqa: E402
from torch.utils.data import DataLoader, Dataset  # noqa: E402

from canalwatchai import ml_classifier, settings  # noqa: E402

STAC_URL = settings.STAC_URL
JRC_BASE_URL = "https://s3.waw4-1.cloudferro.com/swift/v1/global-surface-water/download2024/Aggregated/VER1-5/occurrence"
JRC_DIR = settings.DATA_DIR / "reference" / "gsw1_5"
TILES_DIR = settings.DATA_DIR / "cache" / "tiles_v4"
MODELS_DIR = ml_classifier.MODELS_DIR
CKPT_PATH = ml_classifier.UNET_ESA_V4_CKPT
METRICS_PATH = CKPT_PATH.with_suffix(".metrics.json")

CLASSES = ml_classifier.CLASSES
IGNORE_INDEX = 255
CHANNEL_NAMES = [
    "before_mndwi",
    "after_mndwi",
    "delta_mndwi",
    "after_ndvi",
    "after_ndbi",
    "after_bsi",
    "subpixel_water_fraction_loss",
    "subpixel_ndbi_change",
    "sar_vv_db_norm",
    "sar_vh_db_norm",
    "jrc_water_occurrence",
    "copdem_elevation_norm",
]

# 16 diverse Bangladesh river, canal, wetland & coastal basins
BASINS: dict[str, tuple[float, float, float]] = {
    "dhaka_buriganga_turag": (23.715, 90.385, 0.030),
    "dhaka_hatirjheel_rampura": (23.758, 90.415, 0.028),
    "chattogram_chaktai_khal": (22.332, 91.845, 0.028),
    "jamuna_sariakandi": (24.890, 89.585, 0.032),
    "padma_shariatpur": (23.310, 90.360, 0.032),
    "padma_goalundo": (23.760, 89.790, 0.032),
    "meghna_chandpur": (23.225, 90.640, 0.032),
    "surma_sylhet": (24.890, 91.870, 0.030),
    "tanguar_haor": (25.145, 91.075, 0.032),
    "chalan_beel": (24.360, 89.260, 0.032),
    "teesta_rangpur": (25.775, 89.420, 0.032),
    "rupsha_khulna": (22.805, 89.575, 0.030),
    "sundarbans_mongla": (22.460, 89.595, 0.032),
    "karnaphuli_estuary": (22.275, 91.835, 0.030),
    "arial_khan_madaripur": (23.175, 90.215, 0.030),
    "gorai_kushtia": (23.915, 89.145, 0.030),
}


def _configure_throttling(threads: int) -> None:
    torch.set_num_threads(max(1, threads))
    try:
        torch.set_num_interop_threads(2)
    except RuntimeError:
        pass

    if sys.platform == "win32":
        below_normal = 0x00004000
        try:
            k32 = ctypes.windll.kernel32
            k32.GetCurrentProcess.restype = ctypes.c_void_p
            k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
            k32.SetPriorityClass.restype = ctypes.c_int
            handle = k32.GetCurrentProcess()
            ok = k32.SetPriorityClass(handle, below_normal)
            if not ok:
                raise ctypes.WinError()
            print(f"[throttle] Windows BELOW_NORMAL priority set=True | threads={threads}", flush=True)
        except Exception as exc:
            print(f"[throttle] Warning setting Windows priority: {exc} | threads={threads}", flush=True)
    else:
        print(f"[throttle] CPU threads={threads}", flush=True)


def _local_utm_epsg(lat: float, lon: float) -> int:
    zone = int(math.floor((lon + 180.0) / 6.0) + 1)
    return (32600 if lat >= 0 else 32700) + zone


def _make_grid(lat: float, lon: float, half_deg: float, pixel_size_m: float = 10.0) -> dict[str, Any]:
    bbox = [lon - half_deg, lat - half_deg, lon + half_deg, lat + half_deg]
    crs = f"EPSG:{_local_utm_epsg(lat, lon)}"
    left, bottom, right, top = transform_bounds("EPSG:4326", crs, *bbox, densify_pts=21)
    width = max(1, math.ceil((right - left) / pixel_size_m))
    height = max(1, math.ceil((top - bottom) / pixel_size_m))
    transform = from_bounds(left, bottom, right, top, width, height)
    return {"bbox": bbox, "crs": crs, "transform": transform, "width": width, "height": height}


def _read_stac_asset(item: Any, asset_key: str, grid: dict[str, Any], *, categorical: bool = False) -> np.ndarray:
    asset = item.assets.get(asset_key)
    if asset is None:
        raise ValueError(f"Missing asset {asset_key} in {item.id}")
    fill = 0 if categorical else np.nan
    dtype = np.uint8 if categorical else np.float32
    dst = np.full((grid["height"], grid["width"]), fill, dtype=dtype)
    with rasterio.Env(
        GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
        CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff",
        GDAL_HTTP_MAX_RETRY="3",
        GDAL_HTTP_TIMEOUT="30",
    ):
        with rasterio.open(asset.href) as src:
            reproject(
                source=rasterio.band(src, 1),
                destination=dst,
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=grid["transform"],
                dst_crs=grid["crs"],
                src_nodata=src.nodata if src.nodata is not None else (0 if categorical else None),
                dst_nodata=0 if categorical else np.nan,
                resampling=Resampling.nearest if categorical else Resampling.bilinear,
                num_threads=2,
            )
    return dst


def _read_s2_features(item: Any, grid: dict[str, Any]) -> dict[str, np.ndarray] | None:
    try:
        bands = {
            name: _read_stac_asset(item, key, grid, categorical=False)
            for name, key in (("blue", "B02"), ("green", "B03"), ("red", "B04"), ("nir", "B08"), ("swir1", "B11"))
        }
        scl = _read_stac_asset(item, "SCL", grid, categorical=True)
    except Exception as exc:
        print(f"    S2 read error ({item.id}): {exc}", flush=True)
        return None

    cloud_classes = np.isin(scl, [0, 1, 3, 7, 8, 9, 10, 11])
    valid = ~cloud_classes
    for arr in bands.values():
        valid &= np.isfinite(arr)
    if float(np.mean(valid)) < 0.35:
        return None

    scale = 0.0001 * float(item.properties.get("s2:reflectance_conversion_factor", 1.0))
    b = bands["blue"].astype(np.float32) * scale
    g = bands["green"].astype(np.float32) * scale
    r = bands["red"].astype(np.float32) * scale
    nir = bands["nir"].astype(np.float32) * scale
    swir = bands["swir1"].astype(np.float32) * scale

    def nd(a: np.ndarray, c: np.ndarray) -> np.ndarray:
        den = a + c
        return np.divide(
            a - c,
            den,
            out=np.full_like(a, np.nan, dtype=np.float32),
            where=np.isfinite(den) & (np.abs(den) > 1e-6),
        )

    mndwi = nd(g, swir)
    ndvi = nd(nir, r)
    ndbi = nd(swir, nir)
    bsi_num = (swir + r) - (nir + b)
    bsi_den = (swir + r) + (nir + b)
    bsi = np.divide(
        bsi_num,
        bsi_den,
        out=np.full_like(bsi_num, np.nan, dtype=np.float32),
        where=np.isfinite(bsi_den) & (np.abs(bsi_den) > 1e-6),
    )

    w_end = np.asarray([0.025, 0.015], dtype=np.float32)
    l_end = np.asarray([0.28, 0.24], dtype=np.float32)
    delta = w_end - l_end
    denom = float(np.dot(delta, delta))
    num = (nir - l_end[0]) * delta[0] + (swir - l_end[1]) * delta[1]
    sp_water = np.clip(num / denom, 0.0, 1.0).astype(np.float32)

    valid &= np.isfinite(mndwi) & np.isfinite(ndvi) & np.isfinite(ndbi) & np.isfinite(bsi) & np.isfinite(sp_water)
    return {
        "mndwi": mndwi,
        "ndvi": ndvi,
        "ndbi": ndbi,
        "bsi": bsi,
        "sp_water": sp_water,
        "valid": valid,
    }


def _fetch_sar_norm(catalog: pystac_client.Client, grid: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
    shape = (grid["height"], grid["width"])
    try:
        items = list(
            catalog.search(
                collections=["sentinel-1-rtc"],
                bbox=grid["bbox"],
                datetime="2021-06-01/2021-12-31",
                max_items=8,
            ).items()
        )
        for item in items:
            if "vv" in item.assets and "vh" in item.assets:
                vv = _read_stac_asset(item, "vv", grid, categorical=False)
                vh = _read_stac_asset(item, "vh", grid, categorical=False)
                vv_db = np.where(np.isfinite(vv) & (vv > 0), 10.0 * np.log10(np.maximum(vv, 1e-6)), np.nan)
                vh_db = np.where(np.isfinite(vh) & (vh > 0), 10.0 * np.log10(np.maximum(vh, 1e-6)), np.nan)
                vv_norm = np.where(np.isfinite(vv_db), np.clip((vv_db + 12.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
                vh_norm = np.where(np.isfinite(vh_db), np.clip((vh_db + 18.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32)
                if float(np.mean(vv_norm != 0.0)) > 0.25:
                    return vv_norm, vh_norm
    except Exception as exc:
        print(f"    SAR fallback to 0: {exc}", flush=True)
    return np.zeros(shape, dtype=np.float32), np.zeros(shape, dtype=np.float32)


def _fetch_copdem_norm(catalog: pystac_client.Client, grid: dict[str, Any]) -> np.ndarray:
    shape = (grid["height"], grid["width"])
    try:
        items = [
            it
            for it in catalog.search(collections=["cop-dem-glo-30"], bbox=grid["bbox"], max_items=10).items()
            if "data" in it.assets
        ]
        mosaic = np.full(shape, np.nan, dtype=np.float32)
        for item in items:
            arr = _read_stac_asset(item, "data", grid, categorical=False)
            mask = (~np.isfinite(mosaic)) & np.isfinite(arr)
            mosaic[mask] = arr[mask]
        arr = np.where(np.isfinite(mosaic), mosaic, 0.0).astype(np.float32)
        std = float(np.std(arr))
        return np.clip((arr - float(np.mean(arr))) / max(std, 1.0), -4.0, 4.0).astype(np.float32)
    except Exception as exc:
        print(f"    DEM fallback to 0: {exc}", flush=True)
        return np.zeros(shape, dtype=np.float32)


def _fetch_jrc_occurrence(grid: dict[str, Any]) -> np.ndarray:
    JRC_DIR.mkdir(parents=True, exist_ok=True)
    shape = (grid["height"], grid["width"])
    west, south, east, north = grid["bbox"]
    out = np.full(shape, np.nan, dtype=np.float32)
    tiles: set[str] = set()
    for lon in range(math.floor(west / 10) * 10, math.floor(east / 10) * 10 + 1, 10):
        for lat in range(math.floor(south / 10) * 10, math.floor(north / 10) * 10 + 1, 10):
            north_edge = lat + 10 if lat >= 0 else lat
            tiles.add(f"{lon}{'E' if lon >= 0 else 'W'}_{abs(north_edge)}{'N' if north_edge >= 0 else 'S'}")

    for tile in sorted(tiles):
        fname = f"occurrence_{tile}_v1_5_2024.tif"
        fpath = JRC_DIR / fname
        if not fpath.is_file():
            url = f"{JRC_BASE_URL}/{fname}"
            try:
                with httpx.Client(timeout=120.0, follow_redirects=True) as client:
                    with client.stream("GET", url) as resp:
                        resp.raise_for_status()
                        tmp_part = fpath.with_suffix(".part")
                        with tmp_part.open("wb") as fh:
                            for chunk in resp.iter_bytes(1024 * 1024):
                                fh.write(chunk)
                        tmp_part.replace(fpath)
            except Exception as exc:
                print(f"    JRC download failed ({fname}): {exc}", flush=True)
                continue
        try:
            tmp = np.full(shape, np.nan, dtype=np.float32)
            with rasterio.open(fpath) as src:
                reproject(
                    source=rasterio.band(src, 1),
                    destination=tmp,
                    src_transform=src.transform,
                    src_crs=src.crs,
                    dst_transform=grid["transform"],
                    dst_crs=grid["crs"],
                    src_nodata=255,
                    dst_nodata=np.nan,
                    resampling=Resampling.bilinear,
                )
            valid = np.isfinite(tmp) & (tmp <= 100.0) & (~np.isfinite(out))
            out[valid] = tmp[valid] / 100.0
        except Exception as exc:
            print(f"    JRC reproject error ({fname}): {exc}", flush=True)
    return np.where(np.isfinite(out), np.clip(out, 0.0, 1.0), 0.0).astype(np.float32)


def _fetch_esa_worldcover_mask(catalog: pystac_client.Client, grid: dict[str, Any]) -> np.ndarray | None:
    shape = (grid["height"], grid["width"])
    try:
        items = list(
            catalog.search(
                collections=["esa-worldcover"],
                bbox=grid["bbox"],
                query={"esa_worldcover:product_version": {"eq": "2.0.0"}},
            ).items()
        )
        if not items:
            return None
        raw = np.zeros(shape, dtype=np.uint8)
        for item in items:
            if "map" not in item.assets:
                continue
            tmp = _read_stac_asset(item, "map", grid, categorical=True)
            fill = (raw == 0) & (tmp > 0)
            raw[fill] = tmp[fill]
        out = np.full(shape, IGNORE_INDEX, dtype=np.uint8)
        out[raw == 80] = 0
        out[np.isin(raw, (50, 60))] = 1
        out[np.isin(raw, (10, 20, 30, 90, 95))] = 2
        out[raw == 40] = 3
        return out
    except Exception as exc:
        print(f"    ESA WorldCover error: {exc}", flush=True)
        return None


def _spatial_split(region_id: str, row_idx: int, col_idx: int, block_size: int = 2) -> str:
    key = f"{region_id}:{row_idx // block_size}:{col_idx // block_size}"
    digest = int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16) % 100
    if digest < 70:
        return "train"
    if digest < 85:
        return "val"
    return "test"


def build_or_load_dataset(
    *,
    rebuild: bool = False,
    tile_size: int = 128,
    stride: int = 96,
    min_valid_fraction: float = 0.70,
) -> dict[str, Any]:
    manifest_path = TILES_DIR / "manifest.json"
    if manifest_path.is_file() and not rebuild:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        print(f"[dataset] Reusing cached tiles from {TILES_DIR}: {manifest['split_counts']}", flush=True)
        return manifest

    for split in ("train", "val", "test"):
        split_dir = TILES_DIR / split
        split_dir.mkdir(parents=True, exist_ok=True)
        if rebuild:
            for f in split_dir.glob("*.npz"):
                f.unlink(missing_ok=True)

    print(f"[dataset] Building 2021-aligned 12ch tiles across {len(BASINS)} Bangladesh basins...", flush=True)
    catalog = pystac_client.Client.open(STAC_URL, modifier=planetary_computer.sign_inplace, timeout=45.0)
    split_counts = {"train": 0, "val": 0, "test": 0}
    class_counts = {c: 0 for c in CLASSES}
    ch_sum = np.zeros(len(CHANNEL_NAMES), dtype=np.float64)
    ch_sq = np.zeros(len(CHANNEL_NAMES), dtype=np.float64)
    total_train_px = 0

    for idx, (basin_id, (lat, lon, half_deg)) in enumerate(BASINS.items(), start=1):
        print(f"[{idx:02d}/{len(BASINS)}] {basin_id}...", flush=True)
        grid = _make_grid(lat, lon, half_deg, pixel_size_m=10.0)
        label_mask = _fetch_esa_worldcover_mask(catalog, grid)
        if label_mask is None or float(np.mean(label_mask != IGNORE_INDEX)) < 0.4:
            print(f"  Skipping {basin_id}: insufficient ESA WorldCover 2021 labels", flush=True)
            continue

        dry_items = sorted(
            catalog.search(
                collections=["sentinel-2-l2a"],
                bbox=grid["bbox"],
                datetime="2021-01-01/2021-04-30",
                query={"eo:cloud_cover": {"lt": 20}},
                max_items=6,
            ).items(),
            key=lambda it: float(it.properties.get("eo:cloud_cover", 100.0)),
        )
        post_items = sorted(
            catalog.search(
                collections=["sentinel-2-l2a"],
                bbox=grid["bbox"],
                datetime="2021-10-01/2021-12-31",
                query={"eo:cloud_cover": {"lt": 20}},
                max_items=6,
            ).items(),
            key=lambda it: float(it.properties.get("eo:cloud_cover", 100.0)),
        )
        if not dry_items or not post_items:
            print(f"  Skipping {basin_id}: missing clear 2021 dry/post-monsoon scenes", flush=True)
            continue

        before_pairs = []
        for it in dry_items[:3]:
            feats = _read_s2_features(it, grid)
            if feats is not None:
                before_pairs.append((it.id, feats))
            if len(before_pairs) >= 2:
                break

        after_pairs = []
        for it in post_items[:3]:
            feats = _read_s2_features(it, grid)
            if feats is not None:
                after_pairs.append((it.id, feats))
            if len(after_pairs) >= 1:
                break

        if not before_pairs or not after_pairs:
            print(f"  Skipping {basin_id}: cloud mask rejected candidate scenes", flush=True)
            continue

        vv_norm, vh_norm = _fetch_sar_norm(catalog, grid)
        jrc_occ = _fetch_jrc_occurrence(grid)
        dem_norm = _fetch_copdem_norm(catalog, grid)

        _, af = after_pairs[0]
        basin_tiles = 0
        for p_idx, (_, bf) in enumerate(before_pairs):
            valid = bf["valid"] & af["valid"] & (label_mask != IGNORE_INDEX)
            clean = lambda a: np.where(np.isfinite(a), a, 0.0).astype(np.float32)
            sp_loss = np.maximum(bf["sp_water"] - af["sp_water"], 0.0)
            stack = np.stack(
                [
                    clean(bf["mndwi"]),
                    clean(af["mndwi"]),
                    clean(af["mndwi"] - bf["mndwi"]),
                    clean(af["ndvi"]),
                    clean(af["ndbi"]),
                    clean(af["bsi"]),
                    clean(sp_loss),
                    clean(af["ndbi"] - bf["ndbi"]),
                    vv_norm,
                    vh_norm,
                    jrc_occ,
                    dem_norm,
                ],
                axis=0,
            )

            h, w = label_mask.shape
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
                    out_file = TILES_DIR / split / f"{basin_id}_p{p_idx}_r{r_idx}_c{c_idx}.npz"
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

        print(f"  +{basin_tiles} tiles | cumulative splits={split_counts}", flush=True)

    if split_counts["train"] < 40 or split_counts["val"] < 8 or split_counts["test"] < 8:
        raise RuntimeError(f"Insufficient tiles built: {split_counts}")

    mean = (ch_sum / max(1, total_train_px)).astype(np.float32)
    var = np.maximum((ch_sq / max(1, total_train_px)) - mean.astype(np.float64) ** 2, 1e-6)
    std = np.sqrt(var).astype(np.float32)

    manifest = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "label_mode": "esa_worldcover_10m_2021_aligned",
        "tile_size": tile_size,
        "stride": stride,
        "channels": CHANNEL_NAMES,
        "classes": CLASSES,
        "split_counts": split_counts,
        "class_pixel_counts": class_counts,
        "channel_mean": [round(float(v), 6) for v in mean],
        "channel_std": [round(float(v), 6) for v in std],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[dataset] Complete: {split_counts} | train_px={total_train_px:,}", flush=True)
    return manifest


def _lovasz_grad(gt_sorted: torch.Tensor) -> torch.Tensor:
    p = len(gt_sorted)
    gts = gt_sorted.sum()
    intersection = gts - gt_sorted.float().cumsum(0)
    union = gts + (1 - gt_sorted).float().cumsum(0)
    jaccard = 1.0 - intersection / torch.clamp(union, min=1e-6)
    if p > 1:
        jaccard[1:p] = jaccard[1:p] - jaccard[0:-1]
    return jaccard


class CombinedSegLoss(nn.Module):
    def __init__(self, ignore_index: int = IGNORE_INDEX, dice_w: float = 0.35, lovasz_w: float = 0.25) -> None:
        super().__init__()
        self.ignore_index = ignore_index
        self.dice_w = dice_w
        self.lovasz_w = lovasz_w

    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        ce = F.cross_entropy(logits, targets, ignore_index=self.ignore_index, label_smoothing=0.03)
        valid = targets != self.ignore_index
        if not valid.any():
            return ce

        probs = F.softmax(logits.float(), dim=1)
        num_cls = logits.shape[1]
        safe_targets = torch.where(valid, targets, torch.zeros_like(targets))
        one_hot = F.one_hot(safe_targets, num_classes=num_cls).permute(0, 3, 1, 2).float()
        vf = valid.unsqueeze(1).float()
        p_m = probs * vf
        t_m = one_hot * vf
        inter = (p_m * t_m).sum(dim=(0, 2, 3))
        union = (p_m + t_m).sum(dim=(0, 2, 3))
        present = t_m.sum(dim=(0, 2, 3)) > 0
        dice = (
            1.0 - ((2.0 * inter[present] + 1e-4) / (union[present] + 1e-4)).mean()
            if present.any()
            else ce.new_tensor(0.0)
        )

        v_probs = probs.permute(0, 2, 3, 1)[valid]
        v_labels = targets[valid]
        lovasz_losses = []
        for c in range(num_cls):
            fg = (v_labels == c).float()
            if fg.sum() == 0 and (v_labels != c).sum() == 0:
                continue
            errors = (fg - v_probs[:, c]).abs()
            errors_sorted, perm = torch.sort(errors, descending=True)
            fg_sorted = fg[perm]
            lovasz_losses.append(torch.dot(errors_sorted, _lovasz_grad(fg_sorted)))
        lovasz = torch.stack(lovasz_losses).mean() if lovasz_losses else ce.new_tensor(0.0)
        return ce + self.dice_w * dice + self.lovasz_w * lovasz


class CanalPatchDataset(Dataset):
    def __init__(self, split: str, mean: np.ndarray, std: np.ndarray, *, augment: bool = False) -> None:
        self.files = sorted((TILES_DIR / split).glob("*.npz"))
        self.mean = mean[:, None, None].astype(np.float32)
        self.std = np.maximum(std[:, None, None], 1e-4).astype(np.float32)
        self.augment = augment

    def __len__(self) -> int:
        return len(self.files)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor]:
        with np.load(self.files[idx]) as data:
            raw = data["image"].astype(np.float32)
            mask = data["mask"].astype(np.int64)

        if self.augment and random.random() < 0.10:
            raw[8:10] = 0.0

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
            if random.random() < 0.35:
                scale = random.uniform(0.96, 1.04)
                shift = random.uniform(-0.04, 0.04)
                noise = np.random.normal(0.0, 0.015, size=img.shape).astype(np.float32)
                img = np.clip(img * scale + shift + noise, -6.0, 6.0)
        return torch.from_numpy(img), torch.from_numpy(mask)


def _eval_confusion(conf: np.ndarray) -> dict[str, Any]:
    tp = np.diag(conf).astype(np.float64)
    fp = np.sum(conf, axis=0).astype(np.float64) - tp
    fn = np.sum(conf, axis=1).astype(np.float64) - tp
    denom = tp + fp + fn
    iou = np.where(denom > 0, tp / np.maximum(denom, 1.0), np.nan)
    per_cls = {cls_name: (round(float(iou[i]), 4) if np.isfinite(iou[i]) else None) for i, cls_name in enumerate(CLASSES)}
    miou = float(np.nanmean(iou)) if np.any(np.isfinite(iou)) else 0.0
    acc = float(np.sum(tp) / max(1.0, float(np.sum(conf))))
    return {"miou": round(miou, 4), "pixel_accuracy": round(acc, 4), "per_class_iou": per_cls}


def _atomic_save_torch(payload: dict[str, Any], target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".tmp")
    torch.save(payload, tmp)
    os.replace(tmp, target)


def _atomic_save_json(payload: dict[str, Any], target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    os.replace(tmp, target)


def main() -> None:
    seed = 42
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    _configure_throttling(ARGS.threads)

    manifest = build_or_load_dataset(rebuild=ARGS.rebuild_tiles)
    channel_mean = np.asarray(manifest["channel_mean"], dtype=np.float32)
    channel_std = np.asarray(manifest["channel_std"], dtype=np.float32)

    train_ds = CanalPatchDataset("train", channel_mean, channel_std, augment=True)
    val_ds = CanalPatchDataset("val", channel_mean, channel_std, augment=False)
    test_ds = CanalPatchDataset("test", channel_mean, channel_std, augment=False)

    batch_size = min(max(2, ARGS.batch_size), max(2, len(train_ds)))
    train_loader = DataLoader(train_ds, batch_size=batch_size, shuffle=True, num_workers=0, drop_last=True)
    val_loader = DataLoader(val_ds, batch_size=batch_size, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=batch_size, shuffle=False, num_workers=0)

    base_channels = 48
    model = ml_classifier._build_unet_model("resse_aspp_unet", len(CHANNEL_NAMES), len(CLASSES), base_channels)
    criterion = CombinedSegLoss(ignore_index=IGNORE_INDEX)
    optimizer = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=ARGS.epochs, eta_min=1e-5)

    best_val_miou = -1.0
    history: list[dict[str, Any]] = []
    t_start = time.perf_counter()

    print(
        f"[train] Starting ResSEASPPUNet (base={base_channels}) | epochs={ARGS.epochs} batch={batch_size} "
        f"| train={len(train_ds)} val={len(val_ds)} test={len(test_ds)}",
        flush=True,
    )

    for epoch in range(1, ARGS.epochs + 1):
        ep_t0 = time.perf_counter()
        model.train()
        running_loss = 0.0
        steps = 0
        for imgs, masks in train_loader:
            optimizer.zero_grad(set_to_none=True)
            logits = model(imgs)
            loss = criterion(logits, masks)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            optimizer.step()
            running_loss += float(loss.item())
            steps += 1
        scheduler.step()

        model.eval()
        conf = np.zeros((len(CLASSES), len(CLASSES)), dtype=np.int64)
        with torch.no_grad():
            for imgs, masks in val_loader:
                preds = torch.argmax(model(imgs), dim=1).cpu().numpy()
                t_np = masks.numpy()
                valid = t_np != IGNORE_INDEX
                if np.any(valid):
                    idx = t_np[valid] * len(CLASSES) + preds[valid]
                    conf += np.bincount(idx, minlength=len(CLASSES) ** 2).reshape(len(CLASSES), len(CLASSES))

        metrics = _eval_confusion(conf)
        train_loss = round(running_loss / max(1, steps), 4)
        history.append({"epoch": epoch, "train_loss": train_loss, "val_miou": metrics["miou"]})

        improved = ""
        if metrics["miou"] > best_val_miou:
            best_val_miou = metrics["miou"]
            _atomic_save_torch(
                {
                    "arch": "resse_aspp_unet",
                    "pad_divisor": 16,
                    "in_channels": len(CHANNEL_NAMES),
                    "num_classes": len(CLASSES),
                    "base_channels": base_channels,
                    "channel_names": CHANNEL_NAMES,
                    "classes": CLASSES,
                    "channel_mean": channel_mean.tolist(),
                    "channel_std": channel_std.tolist(),
                    "label_mode": manifest["label_mode"],
                    "trained_at": datetime.now(timezone.utc).isoformat(),
                    "best_val_miou": best_val_miou,
                    "model_state_dict": model.state_dict(),
                },
                CKPT_PATH,
            )
            improved = " [SAVED]"

        ep_sec = time.perf_counter() - ep_t0
        elapsed_min = (time.perf_counter() - t_start) / 60.0
        eta_min = (elapsed_min / epoch) * (ARGS.epochs - epoch)
        print(
            f"Epoch {epoch:02d}/{ARGS.epochs} ({ep_sec:.0f}s | elapsed {elapsed_min:.1f}m | ETA {eta_min:.1f}m) "
            f"| loss={train_loss:.4f} | val_mIoU={metrics['miou']:.4f} (best={best_val_miou:.4f}) "
            f"| acc={metrics['pixel_accuracy']:.4f}{improved}",
            flush=True,
        )

    # Held-out test evaluation with 4x flip TTA
    print("[eval] Running 4x flip TTA on held-out test set...", flush=True)
    best_ckpt = torch.load(CKPT_PATH, map_location="cpu", weights_only=False)
    eval_model = ml_classifier._build_unet_model("resse_aspp_unet", len(CHANNEL_NAMES), len(CLASSES), base_channels)
    eval_model.load_state_dict(best_ckpt["model_state_dict"])
    eval_model.eval()

    test_conf = np.zeros((len(CLASSES), len(CLASSES)), dtype=np.int64)
    with torch.no_grad():
        for imgs, masks in test_loader:
            p0 = F.softmax(eval_model(imgs), dim=1)
            p1 = torch.flip(F.softmax(eval_model(torch.flip(imgs, dims=[3])), dim=1), dims=[3])
            p2 = torch.flip(F.softmax(eval_model(torch.flip(imgs, dims=[2])), dim=1), dims=[2])
            p3 = torch.flip(F.softmax(eval_model(torch.flip(imgs, dims=[2, 3])), dim=1), dims=[2, 3])
            preds = torch.argmax(0.25 * (p0 + p1 + p2 + p3), dim=1).cpu().numpy()
            t_np = masks.numpy()
            valid = t_np != IGNORE_INDEX
            if np.any(valid):
                idx = t_np[valid] * len(CLASSES) + preds[valid]
                test_conf += np.bincount(idx, minlength=len(CLASSES) ** 2).reshape(len(CLASSES), len(CLASSES))

    test_metrics = _eval_confusion(test_conf)
    metrics_payload = {
        "checkpoint": ".data\\models\\unet_esa_worldcover_v4.pt",
        "arch": "resse_aspp_unet",
        "device": "cpu",
        "loss": "ce_dice_lovasz",
        "tta": "4x_flip",
        "epochs": ARGS.epochs,
        "label_mode": manifest["label_mode"],
        "is_weak_bootstrap_only": False,
        "best_val_miou": round(float(best_val_miou), 4),
        "test_metrics": {
            "tiles": len(test_ds),
            **test_metrics,
        },
        "history": history,
    }
    _atomic_save_json(metrics_payload, METRICS_PATH)
    print(
        f"[done] v4 complete! Best val mIoU={best_val_miou*100:.2f}% | Held-out test mIoU={test_metrics['miou']*100:.2f}% "
        f"| acc={test_metrics['pixel_accuracy']*100:.2f}% | saved to {CKPT_PATH}",
        flush=True,
    )


if __name__ == "__main__":
    main()
