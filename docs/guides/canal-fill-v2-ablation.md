# Canal Filling v2 Model & Feature Ablation

Evaluated on **181 confirmed persistent rasters** across 19 sites (`515,026` sampled pixels, `10.61%` persistent loss rate).

## 1. Feature Ablation (Spatial GBDT, 19-fold LOPO & LOYO)

| Feature Set | # Features | LOPO AUC | LOPO Prec@10% | LOYO AUC | LOYO Prec@10% | Mean AUC |
|---|---:|---:|---:|---:|---:|---:|
| `F0_base8` | 8 | 0.8257 | 41.3% | 0.8433 | 40.9% | **0.8345** |
| `F1_spatial19` | 19 | 0.8272 | 41.3% | 0.8505 | 42.8% | **0.8389** |
| `F2_plus_item3` | 24 | 0.8236 | 41.0% | 0.8533 | 44.1% | **0.8384** |
| `F3_plus_item4` | 22 | 0.8725 | 51.9% | 0.8758 | 50.9% | **0.8741** |

**Selected feature flags:** `use_item3=False` (OSM proximity + SAR), `use_item4=True` (historical MNDWI trend).

## 2. Model Comparison (Same Pixels, Same Persistent Splits)

| Model | LOPO AUC | LOPO Prec@10% | LOPO Brier | LOYO AUC | LOYO Prec@10% | LOYO Brier | Mean AUC |
|---|---:|---:|---:|---:|---:|---:|---:|
| `v1` 1px MLP (8f) | 0.8535 | 42.4% | - | 0.8408 | 38.6% | 0.0847 | 0.8472 |
| `gbdt_v2` Spatial GBDT (22f) | 0.8725 | 51.9% | 0.0702 | 0.8758 | 50.9% | 0.0737 | **0.8741** |
| `unet_v2` 2D U-Net (11ch, GPU) | 0.8247 | 32.1% | 0.0868 | 0.7700 | 25.6% | 0.0927 | **0.7974** |

## Winner Promoted to Production: **`gbdt_v2`**
- Both `canal_fill_gbdt_v2.joblib` and `canal_fill_unet_v2.pt` remain saved on disk; only the winner is wired for live predictions.
