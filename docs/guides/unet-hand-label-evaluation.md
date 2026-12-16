# Optical & SAR U-Net Evaluation and Fine-Tuning on Real Human-Checked Canal Labels

Scripts:
- Base evaluation: `scripts/evaluate_unet_on_hand_labels.py` $\to$ `.data/research/canal_labels/unet_hand_eval.json`
- Leave-one-site-out GPU fine-tuning: `scripts/finetune_unet_hand_labels.py` $\to$ `.data/research/canal_labels/unet_hand_finetune.json`

Both production U-Nets (`unet_esa_worldcover_v4.pt` optical and `unet_sar_monsoon_v3.pt` / `unet_sar_monsoon_pure_v2.pt` SAR) were trained and graded against **ESA WorldCover 2021** 10 m land-cover masks rather than actual filled or vegetation-choked canals. This evaluation scores both families directly against the **509 usable human-checked canal points** across **26 sites** and **63 analysis rasters** (380 directly verified by the user in `.data/research/canal_labels/user_checks.csv` + 129 from `.data/research/canal_strict/*.csv`, mapped `water` $\to$ `open_water` [373], `filled` $\to$ `bare_fill_or_built` [32], `choked` $\to$ `vegetation_blockage` [53], `field` $\to$ `unchanged_land` [51]; `notwater` and `unclear` dropped). Matching before/after **Sentinel-1 RTC** (VV/VH dB) pairs were fetched onto every raster grid.

---

## 1. Base U-Net Performance on 509 Human-Checked Canal Points

Evaluated with exact production preprocessing, channel normalization, and 4$\times$ flip TTA:

| Model | SAR Input | Acc (509) | Macro-F1 (509) | `water` F1 (373) | `filled` F1 / AUC (32) | `choked` F1 / AUC (53) | `field` F1 (51) | `any_loss` AUC (85) | `water` AUC |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `opt_v4` (no SAR cached) | zeros | 0.4519 | 0.2838 | 0.629 | 0.108 / 0.469 | 0.248 / 0.654 | 0.149 | 0.533 | 0.633 |
| `opt_v4` (+ Sentinel-1 RTC) | real S1 | **0.4990** | 0.2998 | **0.683** | **0.124** / 0.536 | 0.288 / 0.665 | 0.104 | 0.585 | 0.659 |
| `sar_v3_with_prior` (12 ch) | 2-date S1 + opt | 0.4951 | **0.3161** | 0.669 | 0.000 / 0.375 | **0.345 / 0.796** | 0.250 | **0.642** | **0.745** |
| `sar_v3_no_prior` (12 ch, opt=0) | 2-date S1 | 0.4263 | 0.2947 | 0.567 | 0.000 / 0.289 | 0.330 / **0.750** | **0.282** | 0.591 | 0.703 |
| `sar_pure_v2` (7 ch pure SAR) | 1-date S1 | 0.3713 | 0.2614 | 0.530 | 0.083 / 0.329 | 0.209 / 0.677 | 0.224 | 0.559 | 0.681 |

**Strictly User-Verified Subset ($n = 380$: 311 `water`, 15 `filled`, 31 `choked`, 23 `field`):**
- `opt_v4` (+ S1): `Acc = 0.5211`, `Macro-F1 = 0.2773`, `filled AUC = 0.6557`, `choked AUC = 0.6704`, `any_loss AUC = 0.6663`.
- `sar_v3_with_prior`: `Acc = 0.4947`, `Macro-F1 = 0.2629`, **`choked AUC = 0.8010`**, `any_loss AUC = 0.6671`, `water AUC = 0.7104`, `filled AUC = 0.2546` (`0/15`).
- `sar_v3_no_prior`: `Acc = 0.4079`, `choked AUC = 0.7245`, `water AUC = 0.6971`.
- `sar_pure_v2`: `Acc = 0.3763`, `choked AUC = 0.7345`, `water AUC = 0.6808`.

*(3$\times$3 neighborhood averaging shifted accuracy/F1 by $< 0.01$, confirming single-pixel GPS jitter is not the bottleneck.)*

### Check of `SAR_LABEL_CAVEAT`
1. **Radar choking skill is real, not just optical prior leakage:** Zeroing out the dry optical prior in `sar_v3_no_prior` drops `choked_vs_rest` AUC only modestly from **`0.796` $\to$ `0.750`** (`0.801` $\to$ `0.725` on the user-380 subset), outperforming 1-date `sar_pure_v2` (`0.677`). Two-date SAR backscatter change + 5$\times$5 VH texture genuinely separates floating/emergent canal vegetation from open water.
2. **WorldCover `bare_fill_or_built` does NOT map to canal earth-filling:** Base `sar_v3` catches **`0 / 32`** human-checked `filled` points (`AUC = 0.375`), and `opt_v4` scores only `0.536` across all 509 points (`0.656` on user-380). ESA WorldCover's built/bare class (50/60) reflects permanent urban roofs, roads, and sandbars — not narrow freshly dumped earth/sand embankments in urban khals.

---

## 2. Leave-One-Site-Out Fine-Tuning Ablation (RTX 4050 GPU)

To test whether supervised adaptation on real canal labels fixes the WorldCover mismatch without destroying dense segmentation, we ran **5-fold GroupKFold grouped by site** (zero site overlap between train and validation folds; sparse supervision on labelled pixels inside `128x128` patches with frozen BatchNorm) alongside a **WorldCover retention check** on held-out 2021 test tiles (`tiles_v4/test`, 40 tiles for `opt_v4`; `tiles_sar_cross_season/test`, 25 tiles for `sar_v3` and `sar_pure_v2`):

*(Note: base metrics in `unet_hand_finetune.json` differ by `< 0.008` from `unet_hand_eval.json` because patches use 128$\times$128 local reflection padding instead of full-raster padding.)*

| Model & Variant | Reg (`wc_weight`) | OOF Acc ($\Delta$) | OOF Macro-F1 ($\Delta$) | `water` F1 | `filled` F1 / AUC | `choked` F1 / AUC | `any_loss` AUC | WorldCover Test mIoU |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| **`opt_v4` Base** (`unet_esa_worldcover_v4.pt`) | — | 0.4990 | 0.3073 | 0.685 | 0.119 / 0.527 | 0.292 / 0.661 | 0.578 | **0.8210** |
| `opt_v4` `head_only_ep15` | 0.00 | 0.6248 (+0.126) | 0.3063 (-0.001) | 0.785 | 0.129 / 0.608 | 0.214 / **0.708** | 0.682 | 0.3895 *(collapsed)* |
| `opt_v4` `dec1_head_wcreg_ep12` | 0.35 | 0.6621 (+0.163) | 0.3603 (+0.053) | 0.819 | 0.095 / 0.660 | 0.214 / 0.677 | 0.672 | **0.7518** (-0.069) |
| `opt_v4` `dec_head_wcreg_ep12` | 0.40 | 0.6562 (+0.157) | 0.3519 (+0.045) | 0.817 | 0.107 / 0.712 | 0.239 / 0.685 | 0.660 | 0.7442 (-0.077) |
| `opt_v4` `dec_head_pure_ep10` | 0.00 | **0.6699** (+0.171) | **0.3825** (+0.075) | 0.823 | 0.206 / **0.746** | 0.204 / 0.695 | **0.707** | 0.4462 *(collapsed)* |
| **`sar_v3` Base** (`unet_sar_monsoon_v3.pt`) | — | 0.5029 | 0.3333 | 0.667 | 0.000 / 0.414 | **0.358 / 0.779** | 0.639 | **0.7750** |
| `sar_v3` `head_only_ep15` | 0.00 | 0.6464 (+0.144) | 0.3468 (+0.014) | 0.814 | 0.070 / 0.642 | 0.256 / 0.766 | **0.750** | 0.3489 *(collapsed)* |
| `sar_v3` `dec1_head_wcreg_ep12` | 0.35 | 0.6405 (+0.138) | 0.3656 (+0.032) | 0.798 | 0.059 / **0.664** | 0.279 / 0.754 | 0.707 | 0.6726 (-0.102) |
| `sar_v3` `dec_head_wcreg_ep12` | 0.40 | 0.6542 (+0.151) | **0.4037** (+0.070) | 0.800 | 0.174 / 0.612 | 0.315 / 0.774 | 0.731 | **0.7239** (-0.051) |
| `sar_v3` `dec_head_pure_ep10` | 0.00 | **0.6680** (+0.165) | 0.4003 (+0.067) | 0.815 | **0.237** / 0.658 | 0.291 / 0.768 | 0.730 | 0.4542 *(collapsed)* |
| **`sar_pure_v2` Base** | — | 0.3733 | 0.2566 | 0.522 | 0.000 / 0.317 | **0.239 / 0.648** | 0.531 | **0.6604** |
| `sar_pure_v2` `dec1_head_wcreg_ep12` | 0.35 | 0.5914 (+0.218) | 0.3112 (+0.055) | 0.775 | 0.000 / 0.618 | 0.213 / 0.600 | 0.589 | **0.6085** (-0.052) |
| `sar_pure_v2` `dec_head_pure_ep10` | 0.00 | **0.6739** (+0.301) | **0.3392** (+0.083) | 0.831 | 0.136 / **0.776** | 0.177 / **0.680** | **0.738** | 0.3174 *(collapsed)* |

---

## 3. Verdict: Keep Base Checkpoints Active

We intentionally **kept `unet_esa_worldcover_v4.pt`, `unet_sar_monsoon_v3.pt`, and `unet_sar_monsoon_pure_v2.pt` unchanged** in `canalwatchai/ml_classifier.py`:

1. **Why fine-tuning without regularization fails:** Unregularized fine-tuning (`head_only`, `dec_head_pure`) boosts sparse-point `filled` & `any_loss` AUC (`0.707`–`0.738`), but collapses dense WorldCover segmentation mIoU (`0.821` $\to$ `0.39`–`0.45` and `0.775` $\to$ `0.35`–`0.45`) because 509 canal-core pixels do not constrain surrounding buildings, cropland, and rivers.
2. **Why WorldCover-regularized fine-tuning was not promoted:** Even with `wc_weight = 0.35`–`0.40`, WorldCover dense mIoU drops `-0.051` (`sar_v3`) to `-0.069` (`opt_v4`). More importantly, the `+0.053`–`+0.070` Macro-F1 gain comes mostly from shifting predictions toward the `73.3%` `open_water` class prior (`open_water` recall `53–58%` $\to$ `78–82%`), which **cuts real `choked` recall nearly in half** (`opt_v4`: `39.6%` $\to$ `20.8%`; `sar_v3`: `64.2%` $\to$ `37.7%`).
3. **Operational division of labor:**
   - **Segmentation U-Nets** (`opt_v4` + `sar_v3`) are best used for spatial land-cover context and **monsoon vegetation choking** (where base `sar_v3` achieves **`0.796`–`0.801` AUC** / `62–64%` recall on choked canals, and `0.750` without optical priors).
   - **Full-year multi-temporal detection** (`pond_loss_logistic.joblib`, **`0.804–0.818` AUC** in `docs/guides/canal-change-detection.md`) remains superior to any 2-date segmentation U-Net for separating real permanent filling from seasonal paddy/drawdown.
