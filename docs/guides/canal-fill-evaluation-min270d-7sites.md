# Canal-fill model evaluation

*Generated 2026-12-04T14:26:19.207403+00:00 by `scripts/evaluate_canal_fill.py`.*

Labels are the app's threshold rules applied to the later scene (water loss with NDBI/BSI = fill, with NDVI = choking), not field truth. Features are pre-change only. The target is *any* rule-defined water loss in the canal corridor.

Saved canal analyses: 138; exact duplicate scene pairs removed: 0; older-format rasters skipped: 24; rasters used: 114; samples: 387,087.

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
| bd_purbachal_expressway_can_23p831_90p450 | 2018-12-13 | 2019-11-28 | 350 | 35.5% |
| bd_purbachal_expressway_can_23p831_90p450 | 2019-11-28 | 2020-12-02 | 370 | 2.4% |
| bd_purbachal_expressway_can_23p831_90p450 | 2020-12-02 | 2021-12-17 | 380 | 74.6% |
| bd_purbachal_expressway_can_23p831_90p450 | 2021-12-17 | 2022-12-02 | 350 | 47.4% |
| bd_purbachal_expressway_can_23p831_90p450 | 2022-12-02 | 2023-12-17 | 380 | 5.0% |
| bd_purbachal_expressway_can_23p831_90p450 | 2023-12-17 | 2024-12-16 | 365 | 3.3% |
| bd_purbachal_expressway_can_23p831_90p450 | 2024-12-16 | 2025-12-18 | 367 | 36.1% |
| bd_purbachal_expressway_can_23p831_90p450 | 2025-12-18 | 2026-12-01 | 348 | 19.2% |
| bd_purbachal_expressway_can_23p831_90p450 | 2018-03-08 | 2019-03-08 | 365 | 11.0% |
| bd_purbachal_expressway_can_23p831_90p450 | 2019-03-08 | 2020-03-27 | 385 | 70.2% |
| bd_purbachal_expressway_can_23p831_90p450 | 2020-03-27 | 2021-04-06 | 375 | 4.1% |
| bd_purbachal_expressway_can_23p831_90p450 | 2021-04-06 | 2022-03-07 | 335 | 66.4% |
| bd_purbachal_expressway_can_23p831_90p450 | 2022-03-07 | 2023-04-11 | 400 | 97.7% |
| bd_purbachal_expressway_can_23p831_90p450 | 2023-04-11 | 2024-04-15 | 370 | 0.2% |
| bd_purbachal_expressway_can_23p831_90p450 | 2024-04-15 | 2025-03-26 | 345 | 33.5% |
| bd_purbachal_expressway_can_23p831_90p450 | 2025-03-26 | 2026-03-06 | 345 | 10.0% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2018-12-13 | 2019-11-28 | 350 | 9.7% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2019-11-28 | 2020-12-02 | 370 | 5.4% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2020-12-02 | 2021-12-17 | 380 | 77.8% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2021-12-17 | 2022-12-02 | 350 | 14.1% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2022-12-02 | 2023-12-17 | 380 | 11.2% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2023-12-17 | 2024-12-16 | 365 | 5.1% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2024-12-16 | 2025-12-18 | 367 | 14.1% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2025-12-18 | 2026-12-01 | 348 | 41.7% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2018-03-08 | 2019-03-08 | 365 | 6.3% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2019-03-08 | 2020-03-27 | 385 | 37.0% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2020-03-27 | 2021-04-06 | 375 | 1.2% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2021-04-06 | 2022-03-07 | 335 | 50.2% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2022-03-07 | 2023-04-11 | 400 | 86.5% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2023-04-11 | 2024-04-15 | 370 | 0.3% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2024-04-15 | 2025-03-26 | 345 | 8.3% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2025-03-26 | 2026-03-06 | 345 | 14.8% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2018-12-13 | 2019-11-28 | 350 | 13.1% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2019-11-28 | 2020-12-02 | 370 | 0.4% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2020-12-02 | 2021-12-17 | 380 | 46.3% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2021-12-17 | 2022-12-02 | 350 | 2.5% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2022-12-02 | 2023-12-17 | 380 | 1.0% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2023-12-17 | 2024-12-16 | 365 | 0.2% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2024-12-16 | 2025-12-18 | 367 | 10.8% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2025-12-18 | 2026-12-01 | 348 | 10.9% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2018-03-08 | 2019-03-08 | 365 | 1.3% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2019-03-08 | 2020-03-27 | 385 | 80.1% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2020-03-27 | 2021-04-06 | 375 | 0.2% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2021-04-06 | 2022-03-07 | 335 | 27.6% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2022-03-07 | 2023-04-11 | 400 | 99.1% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2023-04-11 | 2024-04-15 | 370 | 0.3% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2024-04-15 | 2025-03-26 | 345 | 2.3% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2025-03-26 | 2026-03-06 | 345 | 33.0% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2018-11-28 | 2019-12-13 | 380 | 3.6% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2019-12-13 | 2020-12-27 | 380 | 0.6% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2020-12-27 | 2021-12-29 | 367 | 2.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2021-12-29 | 2022-12-12 | 348 | 1.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2022-12-12 | 2023-12-19 | 372 | 0.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2023-12-19 | 2024-12-16 | 363 | 0.1% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2024-12-16 | 2025-12-11 | 360 | 0.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2025-12-11 | 2026-12-03 | 357 | 0.7% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2018-03-08 | 2019-03-25 | 382 | 4.6% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2019-03-25 | 2020-03-14 | 355 | 0.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2020-03-14 | 2021-03-14 | 365 | 0.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2021-03-14 | 2022-03-07 | 358 | 0.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2022-03-07 | 2023-03-07 | 365 | 1.7% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2023-03-07 | 2024-03-06 | 365 | 0.4% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2024-03-06 | 2025-03-08 | 367 | 1.7% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2025-03-08 | 2026-02-19 | 348 | 0.2% |

Rule-defined loss rate: None for pairs ≤ 30 days apart (n=0), 0.1423 for pairs ≥ 180 days (n=387,087).

## Leave one pilot out

Scored samples: 387,087; base loss rate 14.2%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.755 | 26.9% |
| logistic | 0.5035 | 28.5% |
| low_before_water_fraction | 0.4638 | 9.7% |
| low_before_mndwi | 0.5628 | 0.0% |
| low_jrc_occurrence | 0.6592 | 21.8% |

## Leave one year out

Scored samples: 387,087; base loss rate 14.2%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.827 | 42.7% |
| logistic | 0.6434 | 26.1% |
| low_before_water_fraction | 0.4638 | 9.7% |
| low_before_mndwi | 0.5628 | 0.0% |
| low_jrc_occurrence | 0.6592 | 21.8% |

## Leave one scene pair out

Scored samples: 386,973; base loss rate 14.2%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8304 | 43.2% |
| logistic | 0.6499 | 28.2% |
| low_before_water_fraction | 0.4639 | 9.7% |
| low_before_mndwi | 0.563 | 0.0% |
| low_jrc_occurrence | 0.6593 | 21.8% |
