# Flood trigger vs FFWC danger levels (gauge ground truth)

FFWC annual reports 2010–2021 give each gauge's danger level (DL) and how many days the river stayed above it. This checks the app's GloFAS 2-year-flood (RP2) trigger against those real crossings, station by station (`scripts/evaluate_ffwc_danger_levels.py`). GloFAS is reanalysis discharge at the nearest main-channel cell; FFWC is measured water level, so some mismatch is expected.

Station-years scored: **78**.

| Trigger | Hits | Misses | False alarms | Correct no | CSI | Days-above error |
|---|---|---|---|---|---|---|
| RP2 (app today) | 34 | 25 | 6 | 13 | 0.523 | 13.4 d |
| DL-equivalent (held-out years) | 44 | 15 | 3 | 16 | 0.71 | 7.8 d |

Days-above error gain from the DL-equivalent: 5.63 d (95% CI 2.72 to 8.62).

| Station | DL (m PWD) | Years | Years above DL | RP2 hits/misses/false | RP2 days error | Days rank corr. | Peak rank corr. | DL ≈ × RP2 | DL-equiv. days error |
|---|---|---|---|---|---|---|---|---|---|
| Sariakandi | 16.7 | 5 | 5 | 3/2/0 | 18.4 d | 0.9 | 0.9 | 0.66 | 4.2 d |
| Kazipur | 15.25 | 4 | 4 | 2/2/0 | 14.5 d | 0.8 | 1.0 | 0.76 | 8.5 d |
| Bahadurabad | 19.5 | 12 | 12 | 6/6/0 | 14.4 d | 0.76 | 0.83 | 0.76 | 4.8 d |
| Goalundo | 8.65 | 12 | 11 | 7/4/0 | 16.3 d | 0.37 | 0.67 | 0.8 | 7.4 d |
| Dalia | 52.6 | 11 | 11 | 6/5/0 | 7.8 d | -0.21 | -0.21 | 0.88 | 6.7 d |
| Sylhet | 11.25 | 12 | 8 | 5/3/0 | 3.0 d | 0.87 | 0.85 | 1.02 | 1.2 d |
| Sherpur | 9.0 | 12 | 8 | 5/3/1 | 21.6 d | -0.03 | 0.22 | 1.46 | 26.1 d |
| Bhairab | 6.25 | 10 | 0 | 0/0/5 | 14.4 d | None | 0.33 | 1.3 | 0.1 d |

*Days rank corr.*: Spearman correlation between GloFAS days above RP2 and FFWC days above DL across years. *Peak rank corr.*: GloFAS season peak vs FFWC peak water level. *DL ≈ × RP2*: the discharge, as a multiple of RP2, that best reproduces FFWC's days above DL over all years.
## What it shows

- **Jamuna and Padma (Bahadurabad, Sariakandi, Kazipur, Goalundo): RP2 is set too high.** FFWC danger level corresponds to about **0.66–0.80 × RP2**. The RP2 trigger caught only about half of the years above danger level, and under-counted days above danger level by 14–18 days a year. The *ranking* is right, though: years with more GloFAS days above RP2 had more days above danger level (rank correlation 0.76–0.9). So GloFAS knows which years are bad; only the bar is in the wrong place.
- **Sylhet (Surma): RP2 ≈ danger level** (1.02 × RP2, days error 1.2 d). Here the RP2 trigger is already good.
- **Dalia (Teesta) and Sherpur (Kushiyara): GloFAS does not track the gauge** (rank correlation about 0 or negative). Dalia sits at a barrage, and the Kushiyara at Sherpur is backwater-affected. Don't trust a discharge trigger at either.
- **Bhairab Bazar (Upper Meghna): RP2 gives false alarms.** The gauge never reached danger level in 2010–2021, but GloFAS passed RP2 in half those years. Meghna stage there is tide- and backwater-controlled.

## Recommendation (deployed 5 Dec 2026 in `canalwatchai/flood_forecast.py`, `DANGER_LEVEL_EQUIVALENTS`)

Add a per-station "danger-level equivalent" discharge, as a multiple of RP2, to the Jamuna and Padma forecasts: Bahadurabad 0.76, Sariakandi ≈ 0.7, Kazipur 0.76, Goalundo 0.8. Report "likely above danger level" when the forecast discharge passes it. On held-out years this raises the hit rate from 58% to 75% and cuts the days-above error from 13.4 to 7.8 days (gain 5.6 d, 95% CI 2.7–8.6). Keep RP2 as the "2-year flood" severity line. For Dalia, Sherpur and Bhairab, show the BWDB danger level as a static benchmark only. Caveat: only 4–12 years per station, and Sariakandi and Kazipur appear in the reports only from 2017 and 2018.

## How stable are the fractions? (5 Dec 2026)

`scripts/robust_ffwc_danger_fractions.py` resampled years 500 times per station (90% intervals):

| Station | Years | Own fraction | 90% interval |
|---|---|---|---|
| Bahadurabad | 12 | 0.76 | 0.72–0.78 |
| Sariakandi | 5 | 0.66 | 0.66–0.82 |
| Kazipur | 4 | 0.76 | 0.64–0.82 |
| Goalundo | 12 | 0.80 | 0.78–0.82 |
| **Jamuna, all three together** | **21** | **0.76** | **0.72–0.76** |

Sariakandi and Kazipur alone are too short to pin a fraction down. The three Jamuna gauges share a reach and an almost identical RP2, so one fraction was fitted on all 21 station-years. On held-out years it scores within noise of the per-station fractions (days-above error 5.95 vs 5.38 d; difference −0.57 d, 95% CI −2.9 to +1.8), and its held-out fits only range 0.74–0.76.

**Deployed:** Jamuna (Bahadurabad, Sariakandi, Kazipur) 0.76 from the shared fit; Goalundo 0.80. The only change from the first deployment is Sariakandi, 0.66 → 0.76. More FFWC years (2022 onward, and pre-2010) would tighten these further.
