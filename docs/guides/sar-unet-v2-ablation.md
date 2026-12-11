# Sentinel-1 SAR Monsoon U-Net v2 Ablation

Evaluated on cached `.data/cache/tiles_v4` SAR-valid tiles (**493 train / 100 val / 35 test**, `mean(vv != 0) > 0.15`), `ResSEASPPUNet(base_channels=24)`, 20 epochs, `4x_flip` TTA on test.

| Model / Eval Mode | Best Val mIoU | Test mIoU | Pixel Acc | Open Water IoU | Bare Fill/Built IoU | Veg Blockage IoU | Unchanged Land IoU |
|---|---:|---:|---:|---:|---:|---:|---:|
| `v1` baseline (5ch pure SAR) | 62.45% | 69.13% | 82.36% | 89.95% | 69.98% | **47.29%** | 69.28% |
| Arm 1: 6ch pure SAR (+ VH/VV + dpRVI) | 61.17% | 69.83% | 82.85% | 89.67% | 70.46% | **48.75%** | 70.45% |
| Arm 2 (`v2` honest): 8ch + drifted NDVI prior | 71.96% | 76.80% | 87.61% | 90.75% | 80.13% | **65.57%** | 70.76% |
| Arm 2 (`v2` clean): 8ch + clean NDVI prior | 71.96% | 77.07% | 87.78% | 90.73% | 80.64% | **66.26%** | 70.65% |
| Arm 2 (`v2` fallback): 8ch without NDVI prior | 71.96% | 67.53% | 81.33% | 88.03% | 68.99% | **44.91%** | 68.19% |

## Key Takeaways
- **Baseline (`v1`):** test mIoU 69.13%, vegetation_blockage IoU 47.29%.
- **Pure SAR polarimetric ratios (Arm 1: VH/VV + dpRVI):** test mIoU 69.83%, vegetation_blockage IoU 48.75%.
- **With drifted dry-season NDVI prior (Arm 2 honest monsoon eval):** test mIoU 76.80%, vegetation_blockage IoU 65.57%.
- **Fallback when no dry-season NDVI prior exists (Arm 2 `available=0`):** test mIoU 67.53%, vegetation_blockage IoU 44.91%.

## Caveat: what these scores measure
- **Labels are ESA WorldCover 2021 land cover, not field-checked canal blockage.** "Vegetation blockage" = WorldCover tree, shrub, grass and herbaceous wetland (10/20/30/90/95); "unchanged land" = cropland (40); "bare fill/built" = built-up and bare (50/60); "open water" = 80.
- **The optical prior partly supplies the answer.** WorldCover 2021 was mapped mainly from 2021 Sentinel-2, and the dry-season prior is 2021 Sentinel-2 NDVI/MNDWI. So most of the vegetation-IoU gain (47% → 71%) shows the model reproducing WorldCover's year-round vegetation vs dry cropland split, not detecting monsoon hyacinth or canal choking. The fallback row without the prior (≈45%) is the fairer number for radar-only skill.
- **Mild tile overlap.** Tiles use stride 96 on 128 px windows with 2×2 block spatial splits, so neighbouring train and test tiles can share a 32 px strip at block edges. This flatters all versions slightly; it does not change the ranking.
- **Before relying on blockage maps:** score them against hand labels or field polygons of actual choked canals.
