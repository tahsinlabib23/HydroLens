# Bank-risk score v2: braided banks, chars, Teesta, Rajshahi

Script: `scripts/bank_risk_extend.py`. Outputs go to `.data/research/bank_bands/`: `extend_cases.json`, `extend_summary.json` and `risk_model_v2.json`.

The first score (`bank-risk-score.md`) left five gaps:

- It was fitted only on west-facing banks with a single clear edge, so the map dropped braided banks.
- Chars were not scored.
- The Teesta had no score.
- It under-predicted at Rajshahi (8% predicted, 15% observed).
- Sariakandi and Kazipur forecasts mixed in JRC and Sentinel-2 edges that the calibration never saw.

v2 closes all five.

## Cases

Transects are drawn exactly as the map draws them, on all 18 reaches. Each is seeded on the 2012 mask (Rajshahi: 2013).

- **Outer banks:** both sides of the river corridor, every 250 m. Each transect runs 200 m into the water and 450 m onto land.
- **Char edges:** both edges of every char wider than 300 m. The transect stays within its half of the char.

**Outer-edge rule.** Water runs of 50 m or less inside land (ponds, ditches) are ignored. The bank is the landmost water-to-land edge with at least 150 m of land behind it.

**Braided.** A case is braided when the strict single-edge rule fails on the issue-year mask. This is known when the forecast is made; an earlier draft also used the target year, which leaked the outcome.

**Banks or chars that disappear.** If the target year is water along the whole transect, the bank is placed at the transect's end. The strict rule had silently dropped these cases, which are the largest retreats.

**Years.** Targets run from 2015 to 2026, so the U-Net (trained on targets up to 2014) never saw the outcome. That gives 5,679 Jamuna, Meghna and Padma cases (3,598 bank, 356 braided, 1,725 char) and 153 Teesta cases.

## Results (each reach held out in turn)

| | AUC | Brier | mean predicted / observed |
|---|---|---|---|
| base rate (per kind and river) | 0.66 | 0.157 | 22.9 / 21.5 % |
| v1 (deployed until now) | 0.81 | 0.139 | 15.8 / 21.5 % |
| **v2** (+ is_braided, is_char, Rajshahi) | **0.81** | **0.131** | **21.8 / 21.5 %** |

By kind, v2 predicted against observed:

- Outer banks: 16.5% vs 16.4% (AUC 0.82)
- Braided banks: 28.4% vs 27.8% (AUC 0.79)
- Chars: 31.5% vs 30.8% (AUC 0.78)

v1 ranked these cases well but under-predicted braided banks and chars by about a third. In the 2–55% range, every reliability bin is within 1.2 points of the observed rate.

**Rajshahi**, held out (fitted without it): 20.8% predicted vs 24.1% observed, Brier 0.156. v1 gave 10.6% and a Brier of 0.183. The deployed model now includes Rajshahi.

**Teesta** (active-belt edges, a single reach, so each 2 km block is held out in turn): its own logistic scores AUC 0.70 and Brier 0.117, against a base-rate Brier of 0.121. That is weak but real skill, so it is shown and labelled as a rough guide. The Jamuna model applied to the Teesta over-predicts (24% vs 14%), so the Teesta keeps its own coefficients. Its U-Net input is `prob_teesta_dalia.tif`, predicted by the production U-Net on belt masks. The Teesta is never in the U-Net's training data and is not drawn on the 2D erosion layer (`PREDICT_ONLY` in `build_erosion_probability.py`).

## Bands

With the river multipliers, braided and char edges were covered only 74–85% of the time. Pooled multipliers per kind are now set in `settings.BANK_BAND_Z_KIND`:

- Braided: z90 3.66, z50 0.61. Leaving each reach out gives 90.1% / 50.4% coverage.
- Char: z90 3.60, z50 0.69. Leaving each reach out gives 90.0% / 51.3% coverage.

Outer banks keep the river pairs, which cover 88–96% / 53–63% under the outer rule.

## In the app

- **Forecasts:** every reach with long masks, Sariakandi and Kazipur included, now forecasts from one December scene per year with the single-edge rule. That is the series the method, bands and score were fitted on. Only when a transect has fewer than 4 such edges does it fall back to tracked edges. It is then flagged braided and gets the braided band.
- **Map:** `build_bank_risk_strips.py` now draws 1,735 segments: 924 clear outer banks, 243 braided outer banks, 568 char edges (dashed), including 48 Teesta segments.
- **Forecast log:** the new transects were appended to `issued_2026.json` with `edge_rule: "outer_v2"`. Rows already logged were not changed, and the scorer measures each row with its own rule.

## Limits

- The Teesta score is weak (AUC 0.70).
- Chars are only scored where they are wider than 300 m in the latest mask.
- New chars that emerge are not forecast.
- All of this is backtesting. The first real scoring is the 2026–27 season.

## Update: v3 (protected / stopped banks)

See `bank-protection.md`. The main-river score now also uses how still the bank has been over its last 4 yearly edges. That removes most false alarms on protected or stabilised banks: held-out AUC 0.822, Brier 0.1299. The Teesta keeps the v2 model.
