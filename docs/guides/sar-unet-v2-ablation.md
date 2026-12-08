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
