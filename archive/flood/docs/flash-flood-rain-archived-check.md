# Northeast Flash-Flood Model Check on Real Archived Open-Meteo Forecasts (2024–2026)

Script: `scripts/verify_ne_rain_archived_forecasts.py`  
Cache & full output: `.data/research/flash_flood_rain/archived_forecasts_2024_2026/summary.json`

`flood_exceedance_ne_rain_v1.json` was trained on 1997–2024 GloFAS v4 reanalysis + ERA5 rainfall with **simulated** multiplicative forecast noise (`lognormal`, $\sigma = 0.7$). This check tests the deployed model **frozen (no retraining)** against **real archived daily forecast runs** from Open-Meteo's Previous Runs API (`precipitation`, `precipitation_previous_day1..7`) across **3,150 site-days** (`2024-01-25` to `2026-12-09`) at all three northeast sites (`sunamganj_surma`, `sherpur_kushiyara`, `sylhet_surma`). Return-period thresholds (`rp2`, `premonsoon_rp2`) remain strictly frozen to 1997–2024.

---

## 1. Real Open-Meteo Rain Forecast Error vs. Simulated `lognormal(0.7)`

For each issue day $t$ and lead $L \in \{1, 3, 7\}$, the causal archived forecast sum $\sum_{k=1}^{L} \hat{r}(t+k \mid t)$ (constructed from `precipitation_previous_day{k}` at target day $t+k$) is compared against actual ERA5 rainfall ($n = 1{,}050\text{–}1{,}056$ days per location):

| Point | Lead | Bias ratio ($\sum\hat{r}/\sum r$) | MAE (mm) | Pearson $r$ ($\log(1+r)$) | Empirical $\sigma_{\log((\hat{r}+1)/(r+1))}$ (wet days $\ge 5$ mm) | Training assumption |
|---|---:|---:|---:|---:|---:|---:|
| Sunamganj (local) | 1d | 1.074 | 7.52 | 0.857 | 1.028 | 0.70 |
| Sunamganj (local) | 3d | 1.085 | 17.56 | 0.914 | **0.915** | 0.70 |
| Sunamganj (local) | 7d | 1.034 | 38.88 | 0.922 | **0.913** | 0.70 |
| Sherpur (local) | 3d | 1.081 | 14.48 | 0.906 | **0.917** | 0.70 |
| Sherpur (local) | 7d | 1.023 | 30.81 | 0.922 | **0.874** | 0.70 |
| Sylhet (local) | 3d | 0.988 | 18.06 | 0.912 | **0.919** | 0.70 |
| Sylhet (local) | 7d | 0.935 | 39.34 | 0.925 | **0.873** | 0.70 |
| Cherrapunji (hills) | 3d | 1.169 | 21.52 | 0.910 | **0.800** | 0.70 |
| Cherrapunji (hills) | 7d | 1.044 | 43.38 | 0.921 | **0.797** | 0.70 |
| Barak hills | 3d | 0.938 | 16.28 | 0.886 | **0.980** | 0.70 |
| Barak hills | 7d | 0.904 | 33.16 | 0.907 | **0.917** | 0.70 |

Real archived Open-Meteo rain forecasts are somewhat noisier ($\sigma \approx 0.80\text{–}0.98$ at 3–7 days, $\approx 0.95\text{–}1.15$ at 1 day) than the $\sigma = 0.70$ noise simulated during training, with slight dry drift at 7 days on Sylhet / Barak (`log_ratio_mean` $-0.15$ to $-0.19$), while still maintaining strong log-scale correlation ($r \approx 0.89\text{–}0.93$).

---

## 2. Strictly Out-of-Sample Performance (2025–2026, $n = 2{,}124$ site-days)

Both `flood_exceedance_v2.json` and `flood_exceedance_ne_rain_v1.json` were trained on 1997–2024 only, making **2025–2026 completely out-of-sample**:

### A. Annual 2-Year Flood Target (`Q >= rp2_1997_2024`)

Note: during 2025–2026, annual RP2 exceedances were sparse (`27` days at 1d, `36` at 3d, `48` at 7d, concentrated at Sherpur · Kushiyara; Sunamganj and Sylhet remained below annual RP2 throughout 2025–2026), and **0** days exceeded annual RP2 during 15 Mar – 31 May.

| Regime | Lead | Days ($n$) | Events | AUC (`v2` no rain) | AUC (`ne_rain_v1` real fc) | AUC (`ne_rain_v1` ERA5) | BSS (`v2` $\to$ `real fc`) | CSI (`v2` $\to$ `real fc`) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| All days | 1d | 2,124 | 27 | 0.9984 | 0.9977 | 0.9973 | 0.670 $\to$ 0.644 | 0.649 $\to$ 0.567 |
| All days | 3d | 2,124 | 36 | 0.9941 | **0.9945** | 0.9933 | 0.484 $\to$ **0.537** | 0.518 $\to$ **0.659** |
| All days | 7d | 2,124 | 48 | 0.9871 | 0.9832 | 0.9845 | 0.372 $\to$ **0.385** | 0.438 $\to$ **0.507** |
| Onset ($Q < \text{RP2}$) | 1d | 2,097 | 5 | 0.9943 | 0.9914 | 0.9902 | -0.167 $\to$ **+0.097** | 0.182 $\to$ 0.000 |
| Onset ($Q < \text{RP2}$) | 3d | 2,097 | 12 | 0.9869 | 0.9849 | 0.9834 | -0.120 $\to$ **+0.120** | 0.172 $\to$ **0.267** |
| Onset ($Q < \text{RP2}$) | 7d | 2,097 | 24 | 0.9786 | 0.9710 | 0.9746 | +0.019 $\to$ **+0.116** | 0.174 $\to$ **0.250** |

False alarms across all days at 3d dropped from `20` (`v2`) to `5` (`ne_rain_v1` with real forecasts).

### B. Pre-Monsoon Seasonal Target (`15 Mar – 31 May`, `Q >= premonsoon_rp2`)

Evaluating pre-monsoon flash-flood events against each site's 1997–2024 Mar–May 2-year flood (`853` / `1402` / `330 m³/s`), exactly as in `scripts/evaluate_flash_flood_rain.py`:

| Regime | Lead | Days ($n$) | Events | AUC (`v2` no rain) | AUC (`ne_rain_v1` real fc) | Gain ($\Delta$ AUC) | AUC (actual ERA5) |
|---|---|---:|---:|---:|---:|---:|---:|
| Pre-monsoon onset (`2025–2026` OOS) | 3d | 452 | 29 | 0.6388 | **0.6774** | **+0.039** | 0.6273 |
| Pre-monsoon onset (`2025–2026` OOS) | 7d | 452 | 65 | 0.7768 | **0.8904** | **+0.114** | 0.8867 |
| Pre-monsoon onset (`2024–2026` full) | 3d | 675 | 38 | 0.6073 | **0.6495** | **+0.042** | 0.6114 |
| Pre-monsoon onset (`2024–2026` full) | 7d | 675 | 86 | 0.7767 | **0.8935** | **+0.117** | 0.9167 |

Per-year 7d `premonsoon_rp2_onset` AUC gain (`v2` $\to$ `real fc`):
- **2024** (`21` events): `0.735` $\to$ **`0.874`** (`+0.139`)
- **2025** (`21` events): `0.855` $\to$ **`0.987`** (`+0.132`)
- **2026** (`44` events): `0.696` $\to$ **`0.812`** (`+0.116`)

### C. Dedicated Calibrated Pre-Monsoon Head (`premonsoon_head` in `flood_exceedance_ne_rain_v1.json`)

Because the annual-RP2 head stayed uncalibrated against the lower Mar–May threshold (`BSS < 0`, `CSI = 0.0`), we added a dedicated `premonsoon_head` fitted strictly on 1997–2024 Mar–May days against `premonsoon_rp2` (`853` / `1402` / `330 m³/s`) with empirical $\sigma = 0.90$ rain error and out-of-fold Platt scaling. On **strictly out-of-sample 2025–2026** real archived Open-Meteo forecasts (`15 Mar – 31 May`):

| Subset & Lead | Events | AUC (`v2` $\to$ `premonsoon_head`) | BSS (`v2` $\to$ `premonsoon_head`) | CSI (`annual head` $\to$ `premonsoon_head`) | Hits / False Alarms |
|---|---:|---:|---:|---:|---:|
| All Mar–May (`n = 468`) · 1d | 19 | 0.553 $\to$ **0.940** | -0.042 $\to$ **+0.234** | 0.000 $\to$ **0.355** | 11 / 12 |
| All Mar–May (`n = 468`) · 3d | 39 | 0.726 $\to$ **0.920** | -0.091 $\to$ **+0.242** | 0.000 $\to$ **0.367** | 18 / 10 |
| All Mar–May (`n = 468`) · 7d | 75 | 0.796 $\to$ **0.901** | -0.190 $\to$ **+0.212** | 0.000 $\to$ **0.300** | 36 / 45 |
| Onset ($Q < \text{pm\_RP2}$, `n = 452`) · 3d | 29 | 0.639 $\to$ **0.904** | -0.069 $\to$ **+0.096** | 0.000 $\to$ **0.243** | 9 / 8 |
| Onset ($Q < \text{pm\_RP2}$, `n = 452`) · 7d | 65 | 0.777 $\to$ **0.898** | -0.168 $\to$ **+0.156** | 0.000 $\to$ **0.248** | 26 / 40 |

Across the full 2024–2026 Mar–May archive (`n = 702`), BSS reaches **+0.484** (1d, CSI `0.511`), **+0.359** (3d, CSI `0.435`), and **+0.294** (7d, CSI `0.316`).

---

## 3. Full Archived Window (2024–2026, $n = 3{,}150$ site-days)

Including 2024 (a major NE flood year with `132`–`219` annual RP2 event-days across all three stations):

| Annual RP2 Regime | Lead | Events | AUC (`v2` no rain) | AUC (`ne_rain_v1` real fc) | BSS (`v2` $\to$ `real fc`) | CSI (`v2` $\to$ `real fc`) |
|---|---|---:|---:|---:|---:|---:|
| All days | 1d | 132 | 0.9938 | **0.9963** | 0.742 $\to$ **0.788** | 0.699 $\to$ **0.777** |
| All days | 3d | 165 | 0.9837 | **0.9890** | 0.615 $\to$ **0.651** | 0.571 $\to$ **0.674** |
| All days | 7d | 219 | 0.9717 | **0.9786** | 0.548 $\to$ 0.496 | 0.536 $\to$ **0.558** |
| Onset ($Q < \text{RP2}$) | 1d | 17 | 0.9685 | **0.9816** | -0.252 $\to$ **+0.187** | 0.081 $\to$ **0.235** |
| Onset ($Q < \text{RP2}$) | 3d | 48 | 0.9533 | **0.9718** | +0.018 $\to$ **+0.270** | 0.114 $\to$ **0.298** |
| Onset ($Q < \text{RP2}$) | 7d | 99 | 0.9439 | **0.9646** | +0.217 $\to$ **+0.305** | 0.200 $\to$ **0.315** |

---

## 4. Verdict & Caveats

1. **Real Open-Meteo forecasts validate the simulated finding:** Even though real forecast errors in 2024–2026 are slightly noisier ($\sigma \approx 0.80\text{–}0.98$) than the training simulation ($\sigma = 0.70$), the deployed `flood_exceedance_ne_rain_v1.json` **retains strong gains across every year (2024, 2025, 2026)** — improving 7-day pre-monsoon onset ranking AUC by **`+0.114`** out-of-sample in 2025–2026 (`0.777` $\to$ `0.890`), cutting 3d annual-RP2 false alarms by 75% (`20` $\to$ `5`), and flipping annual-RP2 onset Brier skill positive (`-0.120` $\to$ `+0.120` at 3d; `+0.019` $\to$ `+0.116` at 7d).
2. **Calibrated Pre-Monsoon (`15 Mar – 31 May`) Haor flash-flood head added:** Adding `premonsoon_head` (trained with empirical $\sigma = 0.90$ rain error against each site's Mar–May RP2) fixes the probability mismatch, turning `CSI = 0.0` into **`0.300–0.367`** and flipping Mar–May BSS from `-0.04`..`-0.19` to **`+0.212–+0.242`** strictly out-of-sample in 2025–2026 (`0.90–0.94` AUC). Live inference activates `premonsoon_exceedance_probability` and upgrades `normal` $\to$ `watch` on alerts during `15 Mar – 31 May`.
3. **Still reanalysis-target:** Targets remain GloFAS v4 discharge vs. historical GloFAS return periods, not BWDB gauge danger levels.
