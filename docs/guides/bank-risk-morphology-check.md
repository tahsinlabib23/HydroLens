# Do Braid-Morphology Features Improve Bank-Risk v3? No (Overall Null).

Script: `scripts/bank_risk_morphology_test.py`  
Output: `.data/research/bank_morphology/summary.json`  
Dataset: `.data/research/bank_bands/extend_cases.json` (**5,832** cases across all **18 reaches**; yearly 1988–2026 water masks cached on disk, zero downloads).

---

## 1. Strictly Causal Braid-Morphology Features Tested

Measured at each case's `(row, bank_col, d)` from `M[issue]` (and `M[issue-2]` fallback `M[issue-1]`):
1. **`bank_curvature`**: signed outer-bend concavity over $\pm 1{,}000\text{ m}$ along-bank ($+$ = concave outer bend into land).
2. **`log1p_bar_dist_m` & `has_near_bar_600m`**: offshore distance ($0\text{–}3{,}000\text{ m}$) to the first $\ge 90\text{ m}$ mid-channel bar/char, plus indicator $\le 600\text{ m}$.
3. **`bar_growth_2yr`**: annual change in offshore land/bar fraction inside $[0\text{–}1{,}500\text{ m offshore} \times \pm 750\text{ m along-bank}]$.
4. **`near_water_frac`**: open-water fraction inside $[0\text{–}300\text{ m offshore} \times \pm 500\text{ m along-bank}]$.
5. **`thread_impingement`**: upstream-to-local narrowing of adjacent channel width ($\text{width}(r - 1{,}000\text{ m}) - \text{width}(r)$).

---

## 2. Main-River Results (17 Reaches: Jamuna, Meghna, Padma; $n = 5{,}679$)

### Univariate Signal & Single-Feature Ablations (Added to Bank-Risk v3)

| Feature | Raw AUC / Corr | LORO AUC (`v3 = 0.8223`) | LORO Brier (`v3 = 0.1299`) | LORO Brier 95% CI vs `v3` | LOYO AUC (`v3 = 0.8246`) |
|---|---:|---:|---:|---:|---:|
| `bank_curvature` | 0.4702 (-0.029) | 0.8228 | 0.1298 | `[-0.0003, +0.0002]` | 0.8251 |
| `log1p_bar_dist_m` | 0.5043 (+0.018) | 0.8230 | 0.1297 | `[-0.0008, +0.0004]` | 0.8253 |
| `has_near_bar_600m` | 0.4546 (-0.079) | 0.8232 | 0.1297 | `[-0.0009, +0.0005]` | 0.8258 |
| `bar_growth_2yr` | 0.4279 (-0.101) | 0.8215 | 0.1303 | `[0.0000, +0.0006]` | 0.8241 |
| `near_water_frac` | 0.5320 (+0.053) | 0.8220 | 0.1300 | `[-0.0001, +0.0003]` | 0.8243 |
| `thread_impingement` | 0.4878 (-0.044) | 0.8223 | 0.1300 | `[-0.0006, +0.0006]` | 0.8248 |

### Pooled LORO & LOYO Models

| Model | LORO AUC | LORO Brier | LORO Brier 95% CI | LOYO AUC | LOYO Brier |
|---|---:|---:|---:|---:|---:|
| **Bank-Risk v3** (`logistic`) | **0.8223** | **0.1299** | ref | 0.8246 | 0.1296 |
| `v3 + all morphology` (`logistic`) | 0.8216 | 0.1304 | `[-0.0006, +0.0012]` | 0.8254 | 0.1295 |
| `v3` (`HistGBDT`, depth 3) | **0.8243** | **0.1294** | — | 0.8266 | 0.1287 |
| `v3 + all morphology` (`HistGBDT`) | 0.8231 | 0.1300 | — | 0.8293 | 0.1278 |

### Breakdown by Bank Type & River (LORO)
- **`braided` outer banks ($n = 356$):** AUC `0.7909` $\to$ **`0.7996`** (`+0.009`), Brier `0.1589` $\to$ `0.1561`.
- **`bank` clear outer banks ($n = 3{,}598$):** AUC `0.8248` $\to$ `0.8254`, Brier `0.1099` $\to$ `0.1096`.
- **`char` island edges ($n = 1{,}725$):** AUC `0.7932` $\to$ **`0.7863`** (hurts chars, where opposite-bank geometry differs from outer banks).
- **By river (LORO AUC):** Jamuna `0.7672` $\to$ `0.7678` (Brier `0.1853` $\to$ `0.1856`); Meghna `0.8002` $\to$ `0.8011` (Brier `0.0874` $\to$ `0.0884`); Padma `0.7791` $\to$ `0.7798` (Brier `0.1239` $\to$ `0.1235`).
- **Teesta (`teesta_dalia`, $n = 153$):** Adding morphology overfits strongly (`LOBO AUC 0.6797 -> 0.5992`, Brier `0.1262 -> 0.1604`).

---

## 3. Verdict

**Keep Bank-Risk v3 unchanged.** Across 5,679 main-river cases and 17 held-out reaches, adding 2D static planform morphology from the yearly masks gives no significant out-of-sample gain (LORO AUC `0.8223 -> 0.8216`, paired reach-bootstrap Brier 95% CI `[-0.0006, +0.0012]`). Two physical reasons explain why:
1. **The U-Net + recent movement already absorb persistent planform exposure:** `unet_p` inside Bank-Risk v3 already looks directly at the issue-year 2D mask patch around the bank, and `max3_m` / `mean_abs_move_m` / `recent_span_m` already reflect whether flow is actively attacking the bank.
2. **Annual post-monsoon dry-season masks miss thalweg depth:** Two chars at identical dry-season planform distance can behave oppositely depending on which channel actually carries the monsoon thalweg — information not visible in binary water/land masks.


---

## 4. Follow-up: share of the river's flow next to the bank (16 Dec 2026) — also no gain

RivGraph estimates how flow splits between braid channels from their widths. The one idea the planform check had not covered was **which channel carries the flow**. `scripts/bank_risk_flowshare_test.py` measures that directly on the same cached masks, with no RivGraph install. The width of a channel is used as a stand-in for its flow, as RivGraph does. Three features:
- **`adj_width_share`:** the width of the channel touching the bank, divided by all the water width across the river. It uses the median of 3 rows, looks up to 10 km offshore, and ignores water runs under 60 m.
- **`adj_is_widest`:** whether the channel touching the bank is the widest one.
- **`adj_share_change`:** the change in that share since the year before.

These could be measured for 98.7% of the 5,679 main-river cases.

**Each feature on its own** points the right way, but weakly:
- banks beside a bigger share of the flow retreat more (raw AUC 0.557);
- so do banks beside the widest channel (0.548);
- so do banks where the flow has shifted towards them since last year (0.561).

**Added to Bank-Risk v3:**

| Model | Held-out reach AUC | Brier | Brier change, 95% CI |
|---|---:|---:|---|
| v3 (logistic) | 0.8223 | 0.1299 | ref |
| v3 + flow share | 0.8233 | 0.1297 | `[-0.0007, +0.0003]` |
| v3 (HistGBDT) | 0.8243 | 0.1294 | — |
| v3 + flow share (HistGBDT) | 0.8225 | 0.1299 | — |

- **Held-out year AUC:** 0.8246 → 0.8250 (Brier change, 95% CI `[-0.0006, +0.0003]`).
- **Braided outer banks:** AUC 0.791 → 0.798 (n = 356). This is the same small, unconfirmed bump the planform features gave.
- **Banks and chars:** unchanged.

**Verdict:** the flow next to a bank is already reflected in v3's recent-movement features and U-Net patch. Keep Bank-Risk v3 unchanged, and **do not install RivGraph**: the width-based flow split it would supply adds nothing measurable here. The remaining gap is the deep monsoon channel, which needs depth or flow data (bathymetry, SWOT slope, monsoon radar), not dry-season masks.
