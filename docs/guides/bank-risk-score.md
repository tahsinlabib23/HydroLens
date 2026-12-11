# Combined bank-risk score: chance of > 50 m retreat next year (11 Dec 2026)

*Script: `scripts/bank_risk_score.py`. Results: `.data/research/bank_bands/risk_summary.json`; model: `risk_model.json`.*

## Question
Can we say how likely a bank is to retreat more than 50 m by the next post-monsoon, better than the app's normal-band probability, which [bank-band-calibration.md](bank-band-calibration.md) found barely beats the base rate?

## Test
- **Cases:** 1,780 transect-years from 15 Jamuna, Meghna and Padma reaches, built by `bank_band_calibration.py` (app-style history, no look-ahead). 17.3 % of them retreated more than 50 m.
- **Years:** targets 2015–2026 only. The 2D U-Net used (`unet_deep_scaled.pt`) was trained on targets up to 2014, so it is time-held-out on every reach and never saw four of them.
- **U-Net feature:** the highest probability that land in the 100 m strip just behind the last bank becomes water.
- **Fitting:** every score is fitted leave-one-reach-out, on the other 14 reaches, and tested on the reach left out.

| Score | AUC | Brier | Hit rate in the top 20 % |
|---|---:|---:|---:|
| River base rate | – | 0.141 | 18 % |
| App normal-band P(>50 m) | 0.719 | 0.135 | 33 % |
| Largest retreat in last 3 years (max3) alone | 0.572 | 0.142 | 31 % |
| U-Net strip probability alone | 0.734 | 0.131 | 34 % |
| **Combined** (U-Net + max3 + recent rate + mean yearly move + river) | **0.785** | **0.123** | **41 %** |

The combined score is the best on AUC, Brier and top-20 % hit rate. Its Brier is 13 % better than the base rate, against 4 % for the current probability. By reach, it beats the normal-band probability on 11 of 14 reaches. The exceptions are the Padma at Munshiganj and Shariatpur, where max3 alone ranks best, and Chandpur, where it is about level.

**Calibration** (held-out predictions in five equal bins):

| Predicted | 2.3 % | 6.3 % | 12.2 % | 22.0 % | 43.5 % |
|---|---:|---:|---:|---:|---:|
| Observed | 1.7 % | 5.9 % | 12.9 % | 25.0 % | 41.0 % |

**Coefficients** (logistic, fitted on all 1,780 cases):
- The U-Net probability (0.65 per logit unit) and the bank's mean yearly move (0.81 per log-metre) carry most of the signal.
- max3 adds little once those are in (0.09).
- The Padma's lower base rate is a separate term (−0.99).

## In the app
- **Forecast output:** `bank_forecast._combined_bank_risk` adds `combined_risk` to every bank forecast on the Jamuna, Meghna and Padma (`region["river"]`). It gives the probability and a level: low < 10 %, moderate 10–22 %, high 22–40 %, very high ≥ 40 %.
- **U-Net source:** the U-Net input comes from `erosion_probability/prob_<site>.tif`, written by `build_erosion_probability.py` (production model, refreshed yearly).
- **Display:** the hydrology panel shows a "Bank risk: N % chance of > 50 m retreat next year" badge. The old band-based "cut risk" line is hidden wherever the combined score is available.
- **Teesta:** not covered. Its belt-edge masks and the U-Net's water inputs measure different things.

## Limits
- **Different data in the app.** It was fitted on December long-mask edges. In the app, Sariakandi and Kazipur also mix in JRC monthly and Sentinel-2 seasonal edges. Their features are reduced to one edge per year, but the inputs are not identical.
- **It ranks banks; it does not place them.** It says which banks are likely to move a lot, not where the bank will be (that is the band).
- **It misses new attack points.** Banks that have been quiet and then start eroding suddenly are hard for every score tested, since all of them lean on recent movement.

## Update: v2

See `bank-risk-v2.md`. The score was refitted with braided banks, chars and Rajshahi (held-out AUC 0.81, calibrated per kind), and the Teesta got its own weak score. Braided and char edges get wider bands. Sariakandi and Kazipur now forecast from the calibrated December series only.
