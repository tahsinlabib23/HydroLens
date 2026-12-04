# Canal-fill model evaluation

*Generated 2026-12-03T23:43:58.647724+00:00 by `scripts/evaluate_canal_fill.py`.*

Labels are the app's threshold rules applied to the later scene (water loss with NDBI/BSI = fill, with NDVI = choking), not field truth. Features are pre-change only. The target is *any* rule-defined water loss in the canal corridor.

Saved canal analyses: 74; exact duplicate scene pairs removed: 0; older-format rasters skipped: 24; rasters used: 50; samples: 165,053.

| Pilot | Before | After | Interval (days) | Loss share |
|---|---|---|---:|---:|
| ramchandrapur | 2024-11-01 | 2026-11-01 | 730 | 15.4% |
| chaktai | 2024-10-27 | 2026-10-27 | 730 | 2.0% |
| ramchandrapur | 2018-12-13 | 2019-11-28 | 350 | 6.7% |
| ramchandrapur | 2019-11-28 | 2020-12-02 | 370 | 1.2% |
| ramchandrapur | 2020-12-02 | 2021-12-17 | 380 | 31.8% |
| ramchandrapur | 2021-12-17 | 2022-12-07 | 355 | 1.7% |
| ramchandrapur | 2022-12-07 | 2023-12-17 | 375 | 19.6% |
| ramchandrapur | 2023-12-17 | 2024-12-16 | 365 | 3.3% |
| ramchandrapur | 2024-12-16 | 2025-12-18 | 367 | 10.1% |
| ramchandrapur | 2025-12-18 | 2026-12-01 | 348 | 27.1% |
| ramchandrapur | 2018-04-12 | 2019-04-22 | 375 | 58.5% |
| ramchandrapur | 2019-04-22 | 2020-04-01 | 345 | 10.2% |
| ramchandrapur | 2020-04-01 | 2021-04-26 | 390 | 4.3% |
| ramchandrapur | 2021-04-26 | 2022-03-17 | 325 | 95.2% |
| ramchandrapur | 2022-03-17 | 2023-04-11 | 390 | 64.2% |
| ramchandrapur | 2023-04-11 | 2024-04-15 | 370 | 0.1% |
| ramchandrapur | 2024-04-15 | 2025-03-26 | 345 | 5.0% |
| ramchandrapur | 2025-03-26 | 2026-03-06 | 345 | 8.8% |
| arial_beel | 2018-12-13 | 2019-11-28 | 350 | 24.0% |
| arial_beel | 2019-11-28 | 2020-12-02 | 370 | 3.0% |
| arial_beel | 2020-12-02 | 2021-12-17 | 380 | 16.3% |
| arial_beel | 2021-12-17 | 2022-12-07 | 355 | 0.9% |
| arial_beel | 2022-12-07 | 2023-12-17 | 375 | 4.2% |
| arial_beel | 2023-12-17 | 2024-12-16 | 365 | 2.6% |
| arial_beel | 2024-12-16 | 2025-12-18 | 367 | 3.7% |
| arial_beel | 2025-12-18 | 2026-12-01 | 348 | 11.9% |
| arial_beel | 2018-04-12 | 2019-04-22 | 375 | 0.0% |
| arial_beel | 2019-04-22 | 2020-04-01 | 345 | 46.4% |
| arial_beel | 2020-04-01 | 2021-04-26 | 390 | 14.8% |
| arial_beel | 2021-04-26 | 2022-03-17 | 325 | 69.0% |
| arial_beel | 2022-03-17 | 2023-04-11 | 390 | nan% |
| arial_beel | 2023-04-11 | 2024-04-15 | 370 | 0.0% |
| arial_beel | 2024-04-15 | 2025-03-26 | 345 | 0.0% |
| arial_beel | 2025-03-26 | 2026-03-06 | 345 | 88.9% |
| chaktai | 2018-12-30 | 2019-12-13 | 348 | 1.7% |
| chaktai | 2019-12-13 | 2020-12-27 | 380 | 1.2% |
| chaktai | 2020-12-27 | 2021-12-29 | 367 | 1.2% |
| chaktai | 2021-12-29 | 2022-12-12 | 348 | 1.7% |
| chaktai | 2022-12-12 | 2023-12-19 | 372 | 0.4% |
| chaktai | 2023-12-19 | 2024-12-16 | 363 | 0.8% |
| chaktai | 2024-12-16 | 2025-12-11 | 360 | 1.8% |
| chaktai | 2025-12-11 | 2026-11-13 | 337 | 1.0% |
| chaktai | 2018-03-08 | 2019-03-25 | 382 | 0.9% |
| chaktai | 2019-03-25 | 2020-03-14 | 355 | 0.5% |
| chaktai | 2020-03-14 | 2021-04-18 | 400 | 1.3% |
| chaktai | 2021-04-18 | 2022-03-17 | 333 | 1.1% |
| chaktai | 2022-03-17 | 2023-04-08 | 387 | 1.9% |
| chaktai | 2023-04-08 | 2024-03-06 | 333 | 2.3% |
| chaktai | 2024-03-06 | 2025-03-26 | 385 | 2.4% |
| chaktai | 2025-03-26 | 2026-03-06 | 345 | 1.8% |

Rule-defined loss rate: None for pairs ≤ 30 days apart (n=0), 0.0977 for pairs ≥ 180 days (n=165,053).

## Leave one pilot out

Scored samples: 165,053; base loss rate 9.8%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.7229 | 23.4% |
| logistic | 0.3773 | 12.9% |
| low_before_water_fraction | 0.434 | 7.2% |
| low_before_mndwi | 0.5971 | 0.0% |
| low_jrc_occurrence | 0.6896 | 13.8% |

## Leave one year out

Scored samples: 165,053; base loss rate 9.8%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8634 | 42.9% |
| logistic | 0.6979 | 18.7% |
| low_before_water_fraction | 0.434 | 7.2% |
| low_before_mndwi | 0.5971 | 0.0% |
| low_jrc_occurrence | 0.6896 | 13.8% |

## Leave one scene pair out

Scored samples: 164,939; base loss rate 9.8%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8704 | 43.5% |
| logistic | 0.7065 | 20.7% |
| low_before_water_fraction | 0.4341 | 7.2% |
| low_before_mndwi | 0.5975 | 0.0% |
| low_jrc_occurrence | 0.69 | 13.9% |
