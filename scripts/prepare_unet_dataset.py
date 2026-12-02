"""Prepare 12-channel multi-sensor (Sentinel-2 + Sentinel-1 + JRC GSW + Copernicus DEM)
patches for PyTorch U-Net segmentation/change training.

Gathers real cached data across all configured Bangladesh pilots:
  - Saved optical + SAR analysis GeoTIFFs (.data/results/*.tif)
  - JRC Global Surface Water v1.5 1984-2024 occurrence (.data/reference/gsw1_5/)
  - Copernicus DEM GLO-30 30m elevation (.data/reference/copernicus_dem/)
  - Field-verified ground-truth observations from SQLite (or optional weak bootstrap masks)

Outputs compressed .npz tiles (image, mask, valid) + manifest.json with spatial block splits.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.warp import Resampling, reproject
from shapely.geometry import shape as shape_geometry
from shapely.ops import transform as transform_geometry
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import ml_classifier, settings, terrain
from canalwatchai.database import analyses, engine, observations, row_dict

IGNORE_INDEX = 255
CLASSES = ml_classifier.CLASSES  # ['open_water', 'bare_fill_or_built', 'vegetation_blockage', 'unchanged_land']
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


def _reproject_single_band(src_path: Path, dst_shape: tuple[int, int], dst_transform, dst_crs, default_val: float = 0.0) -> np.ndarray:
    dst = np.full(dst_shape, np.nan, dtype=np.float32)
    if not src_path.is_file():
        return np.full(dst_shape, default_val, dtype=np.float32)
    with rasterio.open(src_path) as src:
        reproject(
            source=rasterio.band(src, 1),
            destination=dst,
            src_transform=src.transform,
            src_crs=src.crs,
            dst_transform=dst_transform,
            dst_crs=dst_crs,
            src_nodata=src.nodata,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear,
        )
    return np.where(np.isfinite(dst), dst, default_val).astype(np.float32)


def _reproject_jrc_occurrence(dst_shape: tuple[int, int], dst_transform, dst_crs) -> np.ndarray:
    gsw_dir = settings.DATA_DIR / "reference" / "gsw1_5"
    tiles = sorted(gsw_dir.glob("occurrence_*_v1_5_2024.tif"))
    out = np.full(dst_shape, np.nan, dtype=np.float32)
    for tile in tiles:
        tmp = np.full(dst_shape, np.nan, dtype=np.float32)
        with rasterio.open(tile) as src:
            reproject(
                source=rasterio.band(src, 1),
                destination=tmp,
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=dst_transform,
                dst_crs=dst_crs,
                src_nodata=255,
                dst_nodata=np.nan,
                resampling=Resampling.bilinear,
            )
        valid = np.isfinite(tmp) & (tmp <= 100.0) & (~np.isfinite(out))
        out[valid] = tmp[valid] / 100.0
    return np.where(np.isfinite(out), np.clip(out, 0.0, 1.0), 0.0).astype(np.float32)


def _build_12ch_stack(raster_path: Path, region_id: str) -> tuple[np.ndarray, np.ndarray, dict[str, Any]]:
    with rasterio.open(raster_path) as src:
        descriptions = list(src.descriptions or [])
        band_idx = {name: i + 1 for i, name in enumerate(descriptions) if name}
        required = ("before_mndwi", "after_mndwi", "after_ndvi", "after_ndbi", "after_bsi")
        if not all(k in band_idx for k in required):
            raise ValueError(f"{raster_path.name} is missing optical bands (probably SAR-only).")
        h, w = src.height, src.width

        def rd(name: str, default: float = 0.0) -> np.ndarray:
            if name not in band_idx:
                return np.full((h, w), default, dtype=np.float32)
            arr = src.read(band_idx[name]).astype(np.float32)
            return arr

        before_mndwi = rd("before_mndwi", np.nan)
        after_mndwi = rd("after_mndwi", np.nan)
        after_ndvi = rd("after_ndvi", np.nan)
        after_ndbi = rd("after_ndbi", np.nan)
        after_bsi = rd("after_bsi", np.nan)
        sp_loss = rd("subpixel_water_fraction_loss", 0.0)
        sp_ndbi = rd("subpixel_ndbi_change", 0.0)
        valid_mask = rd("valid_pair_mask", 1.0) > 0.5
        vv_db = rd("after_vv_db", np.nan)
        vh_db = rd("after_vh_db", np.nan)
        has_sar = ("after_vv_db" in band_idx) and ("after_vh_db" in band_idx)

        delta_mndwi = after_mndwi - before_mndwi
        vv_norm = np.where(np.isfinite(vv_db), np.clip((vv_db + 12.0) / 8.0, -3.0, 3.0), 0.0)
        vh_norm = np.where(np.isfinite(vh_db), np.clip((vh_db + 18.0) / 8.0, -3.0, 3.0), 0.0)

        jrc_occ = _reproject_jrc_occurrence((h, w), src.transform, src.crs)
        dem_raw = _reproject_single_band(terrain.file_for(region_id), (h, w), src.transform, src.crs, default_val=0.0)
        dem_std = float(np.std(dem_raw))
        dem_norm = ((dem_raw - float(np.mean(dem_raw))) / max(dem_std, 1.0)).astype(np.float32)
        dem_norm = np.clip(dem_norm, -4.0, 4.0)

        valid = (
            valid_mask
            & np.isfinite(before_mndwi)
            & np.isfinite(after_mndwi)
            & np.isfinite(after_ndvi)
            & np.isfinite(after_ndbi)
            & np.isfinite(after_bsi)
        )
        clean = lambda arr: np.where(np.isfinite(arr), arr, 0.0).astype(np.float32)
        stack = np.stack([
            clean(before_mndwi),
            clean(after_mndwi),
            clean(delta_mndwi),
            clean(after_ndvi),
            clean(after_ndbi),
            clean(after_bsi),
            clean(sp_loss),
            clean(sp_ndbi),
            vv_norm.astype(np.float32),
            vh_norm.astype(np.float32),
            jrc_occ,
            dem_norm,
        ], axis=0)

        meta = {
            "crs": src.crs,
            "transform": src.transform,
            "height": h,
            "width": w,
            "has_sar": has_sar,
        }
    return stack, valid, meta


def _rasterize_field_labels(obs_rows: list[dict[str, Any]], meta: dict[str, Any], point_buffer_m: float = 15.0) -> np.ndarray:
    h, w = meta["height"], meta["width"]
    mask = np.full((h, w), IGNORE_INDEX, dtype=np.uint8)
    to_local = Transformer.from_crs("EPSG:4326", meta["crs"], always_xy=True).transform
    shapes_to_burn: list[tuple[Any, int]] = []
    for obs in obs_rows:
        cat = str(obs.get("category") or "").strip().lower()
        if cat not in ml_classifier.LABEL_TO_CLASS_INDEX:
            continue
        geom_json = obs.get("geometry_json")
        if not geom_json:
            continue
        geom = transform_geometry(to_local, shape_geometry(geom_json))
        if geom.is_empty:
            continue
        if geom.geom_type in ("Point", "MultiPoint"):
            radius = max(point_buffer_m, float(obs.get("accuracy_m") or 0.0))
            geom = geom.buffer(min(radius, 35.0))
        shapes_to_burn.append((geom, ml_classifier.LABEL_TO_CLASS_INDEX[cat]))
    if shapes_to_burn:
        burned = rasterize(
            shapes_to_burn,
            out_shape=(h, w),
            transform=meta["transform"],
            fill=IGNORE_INDEX,
            dtype=np.uint8,
            all_touched=True,
        )
        mask = burned
    return mask


def _weak_bootstrap_mask(raster_path: Path, region_id: str) -> np.ndarray:
    model = ml_classifier.load_model(region_id)
    cube, valid, _ = ml_classifier._extract_feature_cube(raster_path)
    probs, pred_cls = ml_classifier._predict_cube(cube, valid, model)
    max_p = np.max(probs, axis=-1)
    # Only keep confident pixels (>= 0.50); low-confidence or invalid pixels become IGNORE_INDEX
    return np.where(valid & (max_p >= 0.50), pred_cls.astype(np.uint8), IGNORE_INDEX).astype(np.uint8)


def _esa_worldcover_mask(region_id: str, meta: dict[str, Any]) -> np.ndarray:
    """Reproject local 10m ESA WorldCover 2021 (CC BY 4.0) onto the analysis UTM grid.

    Mapping to CanalWatchAI 4-class schema:
      80 (Permanent water bodies) -> 0 (open_water)
      50 (Built-up), 60 (Bare / sparse vegetation) -> 1 (bare_fill_or_built)
      10, 20, 30, 90, 95 (Trees, Shrub, Grass, Wetland, Mangrove) -> 2 (vegetation_blockage / vegetated)
      40 (Cropland) -> 3 (unchanged_land)
      other / 0 -> 255 (IGNORE_INDEX)
    """
    src_path = settings.DATA_DIR / "reference" / "esa_worldcover" / region_id / "esa_worldcover_2021_10m.tif"
    if not src_path.is_file():
        raise FileNotFoundError(
            f"ESA WorldCover clip not found for {region_id}: {src_path}. Run scripts/download_esa_worldcover.py first."
        )
    h, w = meta["height"], meta["width"]
    raw = np.zeros((h, w), dtype=np.uint8)
    with rasterio.open(src_path) as src:
        reproject(
            source=rasterio.band(src, 1),
            destination=raw,
            src_transform=src.transform,
            src_crs=src.crs,
            dst_transform=meta["transform"],
            dst_crs=meta["crs"],
            src_nodata=0,
            dst_nodata=0,
            resampling=Resampling.nearest,
        )
    out = np.full((h, w), IGNORE_INDEX, dtype=np.uint8)
    out[raw == 80] = 0
    out[np.isin(raw, (50, 60))] = 1
    out[np.isin(raw, (10, 20, 30, 90, 95))] = 2
    out[raw == 40] = 3
    return out


def _spatial_split(region_id: str, row_idx: int, col_idx: int, block_size: int = 2) -> str:
    """Deterministic spatial-block split to prevent overlapping-patch leakage."""
    key = f"{region_id}:{row_idx // block_size}:{col_idx // block_size}"
    digest = int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16) % 100
    if digest < 70:
        return "train"
    if digest < 85:
        return "val"
    return "test"


def prepare_dataset(
    output_dir: Path,
    *,
    label_mode: str = "field_verified",
    tile_size: int = 128,
    stride: int = 96,
    min_valid_fraction: float = 0.65,
    max_analyses_per_region: int = 2,
) -> dict[str, Any]:
    output_dir.mkdir(parents=True, exist_ok=True)
    for split in ("train", "val", "test"):
        (output_dir / split).mkdir(parents=True, exist_ok=True)

    with engine.connect() as conn:
        all_analyses = [
            row_dict(r)
            for r in conn.execute(select(analyses).order_by(analyses.c.created_at.desc())).all()
        ]
        verified_obs_by_region: dict[str, list[dict[str, Any]]] = {}
        for r in conn.execute(select(observations).where(observations.c.status == "field_verified")).all():
            item = row_dict(r)
            verified_obs_by_region.setdefault(item["region_id"], []).append(item)

    selected_by_region: dict[str, list[dict[str, Any]]] = {}
    for rec in all_analyses:
        rid = rec["region_id"]
        bucket = selected_by_region.setdefault(rid, [])
        if len(bucket) >= max_analyses_per_region:
            continue
        fname = rec.get("after_raster")
        if not fname:
            continue
        rpath = (settings.RESULTS_DIR / fname).resolve()
        if rpath.is_file():
            bucket.append({**rec, "_raster_path": rpath})

    split_counts = {"train": 0, "val": 0, "test": 0}
    class_pixel_counts = {name: 0 for name in CLASSES}
    channel_sum = np.zeros(len(CHANNEL_NAMES), dtype=np.float64)
    channel_sq_sum = np.zeros(len(CHANNEL_NAMES), dtype=np.float64)
    total_valid_pixels = 0
    tile_index: list[dict[str, Any]] = []
    skipped_rasters: list[str] = []

    for region_id, records in sorted(selected_by_region.items()):
        for rec in records:
            rpath: Path = rec["_raster_path"]
            try:
                stack, valid, meta = _build_12ch_stack(rpath, region_id)
            except Exception as exc:
                skipped_rasters.append(f"{rpath.name}: {exc}")
                continue

            if label_mode == "field_verified":
                mask = _rasterize_field_labels(verified_obs_by_region.get(region_id, []), meta)
            elif label_mode == "esa_worldcover_10m":
                mask = _esa_worldcover_mask(region_id, meta)
            elif label_mode == "weak_bootstrap":
                mask = _weak_bootstrap_mask(rpath, region_id)
            else:
                raise ValueError(f"Unsupported label_mode: {label_mode}")

            h, w = meta["height"], meta["width"]
            rows = list(range(0, max(1, h - tile_size + 1), stride))
            cols = list(range(0, max(1, w - tile_size + 1), stride))
            for ri, r0 in enumerate(rows):
                for ci, c0 in enumerate(cols):
                    r1, c1 = r0 + tile_size, c0 + tile_size
                    if r1 > h or c1 > w:
                        continue
                    v_patch = valid[r0:r1, c0:c1]
                    valid_frac = float(np.mean(v_patch))
                    if valid_frac < min_valid_fraction:
                        continue
                    m_patch = mask[r0:r1, c0:c1]
                    labeled_px = int(np.count_nonzero(m_patch != IGNORE_INDEX))
                    if labeled_px == 0:
                        continue

                    img_patch = stack[:, r0:r1, c0:c1]
                    split = _spatial_split(region_id, ri, ci)
                    tile_name = f"{region_id}_{rec['id'][:8]}_r{r0}_c{c0}.npz"
                    tile_path = output_dir / split / tile_name
                    np.savez_compressed(tile_path, image=img_patch, mask=m_patch, valid=v_patch.astype(np.uint8))

                    split_counts[split] += 1
                    for cls_idx, cls_name in enumerate(CLASSES):
                        class_pixel_counts[cls_name] += int(np.count_nonzero(m_patch == cls_idx))

                    if split == "train":
                        vp = img_patch[:, v_patch]
                        if vp.size:
                            channel_sum += np.sum(vp, axis=1, dtype=np.float64)
                            channel_sq_sum += np.sum(vp.astype(np.float64) ** 2, axis=1)
                            total_valid_pixels += int(vp.shape[1])

                    tile_index.append({
                        "file": f"{split}/{tile_name}",
                        "split": split,
                        "region_id": region_id,
                        "analysis_id": rec["id"],
                        "has_sar": meta["has_sar"],
                        "valid_fraction": round(valid_frac, 4),
                        "labeled_pixels": labeled_px,
                    })

    if total_valid_pixels > 0:
        ch_mean = (channel_sum / total_valid_pixels).tolist()
        ch_var = np.maximum(channel_sq_sum / total_valid_pixels - np.square(ch_mean), 1e-6)
        ch_std = np.sqrt(ch_var).tolist()
    else:
        ch_mean = [0.0] * len(CHANNEL_NAMES)
        ch_std = [1.0] * len(CHANNEL_NAMES)

    manifest = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "label_mode": label_mode,
        "is_weak_bootstrap_only": label_mode == "weak_bootstrap",
        "is_reference_pretrain": label_mode == "esa_worldcover_10m",
        "tile_size": tile_size,
        "stride": stride,
        "ignore_index": IGNORE_INDEX,
        "channels": CHANNEL_NAMES,
        "classes": CLASSES,
        "channel_mean": [round(float(v), 6) for v in ch_mean],
        "channel_std": [round(float(v), 6) for v in ch_std],
        "split_counts": split_counts,
        "total_tiles": sum(split_counts.values()),
        "class_pixel_counts": class_pixel_counts,
        "regions_included": sorted(selected_by_region.keys()),
        "skipped_rasters": skipped_rasters,
        "tiles": tile_index,
        "caveat": (
            "Dataset built from field_verified ground-truth observations."
            if label_mode == "field_verified"
            else (
                "REFERENCE PRE-TRAINING DATASET: masks come from ESA WorldCover 10 m 2021 v200 (CC BY 4.0). "
                "Suitable for pre-training; fine-tune and validate with 2026 field_verified labels before operational use."
                if label_mode == "esa_worldcover_10m"
                else "WEAK BOOTSTRAP DATASET: masks are generated from uncalibrated multi-index rules for architecture testing only, NOT field-validated ground truth."
            )
        ),
    }
    (output_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare 12-channel PyTorch U-Net dataset from local CanalWatchAI rasters.")
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "datasets" / "unet_v1")
    parser.add_argument("--label-mode", choices=("field_verified", "esa_worldcover_10m", "weak_bootstrap"), default="field_verified")
    parser.add_argument("--tile-size", type=int, default=128)
    parser.add_argument("--stride", type=int, default=96)
    parser.add_argument("--min-valid-fraction", type=float, default=0.65)
    parser.add_argument("--max-analyses-per-region", type=int, default=2)
    parser.add_argument(
        "--all-analyses",
        action="store_true",
        help="Extract tiles across all saved multi-season analyses per region (overrides --max-analyses-per-region).",
    )
    args = parser.parse_args()

    manifest = prepare_dataset(
        args.output_dir,
        label_mode=args.label_mode,
        tile_size=args.tile_size,
        stride=args.stride,
        min_valid_fraction=args.min_valid_fraction,
        max_analyses_per_region=999 if args.all_analyses else args.max_analyses_per_region,
    )
    print(
        f"Prepared {manifest['total_tiles']} tiles ({manifest['split_counts']}) in {args.output_dir} "
        f"[mode={manifest['label_mode']}, regions={manifest['regions_included']}]."
    )
    print("Class pixel counts:", manifest["class_pixel_counts"])
    if manifest["total_tiles"] == 0 and args.label_mode == "field_verified":
        print(
            "No field_verified labels found in SQLite yet. Import verified field labels first, "
            "or pass --label-mode weak_bootstrap to build an architecture-test dataset."
        )


if __name__ == "__main__":
    main()
