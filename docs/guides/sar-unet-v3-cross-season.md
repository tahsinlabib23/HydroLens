# Sentinel-1 SAR Monsoon U-Net v3 Cross-Season Progression

## Part A — Synthetic Drift Benchmark (`.data/cache/tiles_v4`, 35 test tiles)

| Model | Channels | Best Val mIoU | Test mIoU | Pixel Acc | Veg Blockage IoU | Bare Fill/Built IoU | Open Water IoU |
|---|---|---:|---:|---:|---:|---:|---:|
| `v1` baseline pure SAR | 5ch | 62.45% | 69.13% | 82.36% | **47.29%** | 69.98% | 89.95% |
| `pure_v2` pure SAR (`VH/VV` + `dpRVI`) | 6ch | 63.83% | 69.22% | 82.37% | **47.49%** | 69.28% | 89.33% |
| `v2` + drifted NDVI prior | 8ch | 71.96% | 76.80% | 87.61% | **65.57%** | 80.13% | 90.75% |
| Stage 1: + `dry_mndwi_prior` (drifted) | 9ch | 73.08% | 76.74% | 87.70% | **65.53%** | 81.10% | 91.27% |

## Part B — Real Cross-Season Pair Benchmark (`.data/cache/tiles_sar_cross_season`, 318 train / 74 val / 25 test)
Paired real Feb–Mar dry Sentinel-2 + Feb–Mar dry Sentinel-1 + Jul–Sep peak-monsoon Sentinel-1.

| Stage / Model | Channels | Best Val mIoU | Test mIoU | Pixel Acc | Veg Blockage IoU | Bare Fill/Built IoU | Open Water IoU |
|---|---|---:|---:|---:|---:|---:|---:|
| Stage 3A: Single-date SAR + dry NDVI baseline | 8ch (b24) | 77.55% | 74.59% | 85.77% | **69.74%** | 72.82% | 88.40% |
| Stage 3B (Item 3): 2-date SAR + `dry_ndvi` + `dry_mndwi` | 11ch (b24) | 79.31% | 76.06% | 86.54% | **70.59%** | 73.10% | 88.09% |
| Stage 4 (Item 5): `v3` + `5x5` VH std, `b32`, `35ep`, `1.5x` veg | 12ch (b32) | 79.88% | 77.40% | 87.26% | **71.38%** | 74.30% | 89.17% |
| Pure-SAR Stage 1 (`VH/VV` + `dpRVI`) | 6ch (b24) | n/a | 59.63% | 73.98% | **38.82%** | 56.22% | 87.47% |
| Pure-SAR Item 5 (`+ 5x5` VH std, `b32`, `35ep`, `1.5x` veg) | 7ch (b32) | 72.47% | 66.75% | 79.23% | **55.69%** | 56.11% | 88.77% |

## Promoted Checkpoints
- **Optical-prior SAR checkpoint:** `unet_sar_monsoon_v3.pt` (`stage4_item5_12ch_base32`, test mIoU 77.40%, veg IoU 71.38%)
- **Pure-SAR fallback checkpoint:** `unet_sar_monsoon_pure_v2.pt` (`stage4_7ch_cross_season`)

## Caveat: what these scores measure
- **Labels are ESA WorldCover 2021 land cover, not field-checked canal blockage.** "Vegetation blockage" = WorldCover tree, shrub, grass and herbaceous wetland (10/20/30/90/95); "unchanged land" = cropland (40); "bare fill/built" = built-up and bare (50/60); "open water" = 80.
- **The optical prior partly supplies the answer.** WorldCover 2021 was mapped mainly from 2021 Sentinel-2, and the dry-season prior is 2021 Sentinel-2 NDVI/MNDWI. So most of the vegetation-IoU gain (47% → 71%) shows the model reproducing WorldCover's year-round vegetation vs dry cropland split, not detecting monsoon hyacinth or canal choking. The fallback row without the prior (≈45%) is the fairer number for radar-only skill.
- **Mild tile overlap.** Tiles use stride 96 on 128 px windows with 2×2 block spatial splits, so neighbouring train and test tiles can share a 32 px strip at block edges. This flatters all versions slightly; it does not change the ranking.
- **Before relying on blockage maps:** score them against hand labels or field polygons of actual choked canals.
- **Hand-label evaluation completed:** See `docs/guides/unet-hand-label-evaluation.md` (`scripts/evaluate_unet_on_hand_labels.py`, `scripts/finetune_unet_hand_labels.py`) for scores across all 509 human-checked points (`sar_v3` `choked` AUC `0.796` with prior / `0.750` radar-only vs `0.677` for 1-date `pure_v2`, while WorldCover `bare_fill_or_built` misses canal filling `0/32`).
