# Canal-fill model evaluation

*Generated 2026-12-05T13:54:47.733970+00:00 by `scripts/evaluate_canal_fill.py`.*

Labels are the app's threshold rules applied to the later scene (water loss with NDBI/BSI = fill, with NDVI = choking), not field truth. Features are pre-change only. The target is *any* rule-defined water loss in the canal corridor.

Saved canal analyses: 323; exact duplicate scene pairs removed: 0; older-format rasters skipped: 24; rasters used: 299; samples: 839,719.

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
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2018-12-13 | 2019-11-28 | 350 | 9.9% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2019-11-28 | 2020-12-02 | 370 | 2.8% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2020-12-02 | 2021-12-17 | 380 | 40.6% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2021-12-17 | 2022-12-02 | 350 | 7.0% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2022-12-02 | 2023-12-17 | 380 | 38.5% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2023-12-17 | 2024-12-16 | 365 | 1.2% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2024-12-16 | 2025-12-18 | 367 | 23.6% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2025-12-18 | 2026-12-01 | 348 | 27.8% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2018-03-08 | 2019-03-08 | 365 | 5.5% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2019-03-08 | 2020-03-27 | 385 | 59.2% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2020-03-27 | 2021-04-06 | 375 | 2.2% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2021-04-06 | 2022-03-07 | 335 | 25.4% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2022-03-07 | 2023-04-11 | 400 | 90.0% |
| bd_cumilla_canals_training__23p422_91p170 | 2018-11-28 | 2019-11-28 | 365 | 19.3% |
| bd_savar_canals_training_si_23p962_90p248 | 2018-12-13 | 2019-11-28 | 350 | 15.6% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2023-04-11 | 2024-04-15 | 370 | 1.5% |
| bd_cumilla_canals_training__23p422_91p170 | 2019-11-28 | 2020-12-27 | 395 | 1.7% |
| bd_savar_canals_training_si_23p962_90p248 | 2019-11-28 | 2020-12-02 | 370 | 2.5% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2024-04-15 | 2025-03-26 | 345 | 8.7% |
| bd_savar_canals_training_si_23p962_90p248 | 2020-12-02 | 2021-12-17 | 380 | 61.5% |
| bd_cumilla_canals_training__23p422_91p170 | 2020-12-27 | 2021-12-17 | 355 | 44.9% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2025-03-26 | 2026-03-06 | 345 | 11.0% |
| bd_savar_canals_training_si_23p962_90p248 | 2021-12-17 | 2022-12-02 | 350 | 35.4% |
| bd_cumilla_canals_training__23p422_91p170 | 2021-12-17 | 2022-12-02 | 350 | 33.1% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2018-12-13 | 2019-11-28 | 350 | 3.8% |
| bd_savar_canals_training_si_23p962_90p248 | 2022-12-02 | 2023-12-17 | 380 | 8.4% |
| bd_cumilla_canals_training__23p422_91p170 | 2022-12-02 | 2023-12-17 | 380 | 4.8% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2019-11-28 | 2020-12-02 | 370 | 3.6% |
| bd_savar_canals_training_si_23p962_90p248 | 2023-12-17 | 2024-12-16 | 365 | 7.5% |
| bd_cumilla_canals_training__23p422_91p170 | 2023-12-17 | 2024-12-16 | 365 | 33.6% |
| bd_savar_canals_training_si_23p962_90p248 | 2024-12-16 | 2025-12-18 | 367 | 23.4% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2020-12-02 | 2021-12-17 | 380 | 39.2% |
| bd_cumilla_canals_training__23p422_91p170 | 2024-12-16 | 2025-12-18 | 367 | 35.9% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2021-12-17 | 2022-12-02 | 350 | 9.2% |
| bd_savar_canals_training_si_23p962_90p248 | 2025-12-18 | 2026-12-01 | 348 | 26.8% |
| bd_cumilla_canals_training__23p422_91p170 | 2025-12-18 | 2026-12-03 | 350 | 6.3% |
| bd_savar_canals_training_si_23p962_90p248 | 2018-03-08 | 2019-03-08 | 365 | 25.0% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2022-12-02 | 2023-12-17 | 380 | 4.6% |
| bd_cumilla_canals_training__23p422_91p170 | 2018-03-08 | 2019-03-13 | 370 | 6.7% |
| bd_savar_canals_training_si_23p962_90p248 | 2019-03-08 | 2020-03-27 | 385 | 41.9% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2023-12-17 | 2024-12-16 | 365 | 0.1% |
| bd_cumilla_canals_training__23p422_91p170 | 2019-03-13 | 2020-04-01 | 385 | 39.2% |
| bd_savar_canals_training_si_23p962_90p248 | 2020-03-27 | 2021-04-06 | 375 | 14.4% |
| bd_cumilla_canals_training__23p422_91p170 | 2020-04-01 | 2021-03-27 | 360 | 100.0% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2024-12-16 | 2025-12-18 | 367 | 20.5% |
| bd_savar_canals_training_si_23p962_90p248 | 2021-04-06 | 2022-03-07 | 335 | 29.1% |
| bd_cumilla_canals_training__23p422_91p170 | 2021-03-27 | 2022-03-17 | 355 | 0.0% |
| bd_savar_canals_training_si_23p962_90p248 | 2022-03-07 | 2023-04-11 | 400 | 65.9% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2025-12-18 | 2026-12-01 | 348 | 77.7% |
| bd_cumilla_canals_training__23p422_91p170 | 2022-03-17 | 2023-04-11 | 390 | 24.0% |
| bd_cumilla_canals_training__23p422_91p170 | 2023-04-11 | 2024-03-11 | 335 | 5.5% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2018-03-08 | 2019-03-08 | 365 | 1.2% |
| bd_savar_canals_training_si_23p962_90p248 | 2023-04-11 | 2024-04-15 | 370 | 5.0% |
| bd_cumilla_canals_training__23p422_91p170 | 2024-03-11 | 2025-03-26 | 380 | 10.6% |
| bd_savar_canals_training_si_23p962_90p248 | 2024-04-15 | 2025-03-26 | 345 | 5.0% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2019-03-08 | 2020-03-27 | 385 | 98.7% |
| bd_cumilla_canals_training__23p422_91p170 | 2025-03-26 | 2026-03-06 | 345 | 58.2% |
| bd_savar_canals_training_si_23p962_90p248 | 2025-03-26 | 2026-03-06 | 345 | 8.1% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2020-03-27 | 2021-04-06 | 375 | 0.0% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2018-12-11 | 2019-12-31 | 385 | 5.4% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2021-04-06 | 2022-03-07 | 335 | 3.4% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2019-12-31 | 2020-11-30 | 335 | 8.9% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2022-03-07 | 2023-04-11 | 400 | 100.0% |
| bd_khulna_city_canals_train_22p793_89p550 | 2020-12-02 | 2021-12-17 | 380 | 24.7% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2020-11-30 | 2021-12-20 | 385 | 1.9% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2023-04-11 | 2024-04-15 | 370 | 0.0% |
| bd_khulna_city_canals_train_22p793_89p550 | 2021-12-17 | 2022-11-27 | 345 | 6.4% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2021-12-20 | 2022-12-05 | 350 | 13.6% |
| bd_khulna_city_canals_train_22p793_89p550 | 2022-11-27 | 2023-12-17 | 385 | 10.7% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2024-04-15 | 2025-03-26 | 345 | 4.3% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2022-12-05 | 2023-12-30 | 390 | 4.8% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2025-03-26 | 2026-03-06 | 345 | 1.2% |
| bd_khulna_city_canals_train_22p793_89p550 | 2023-12-17 | 2024-12-16 | 365 | 7.1% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2023-12-30 | 2024-12-29 | 365 | 3.1% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2018-12-13 | 2019-11-28 | 350 | 11.3% |
| bd_khulna_city_canals_train_22p793_89p550 | 2024-12-16 | 2025-12-18 | 367 | 52.0% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2019-11-28 | 2020-12-02 | 370 | 3.1% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2024-12-29 | 2025-12-14 | 350 | 11.9% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2020-12-02 | 2021-12-17 | 380 | 75.1% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2025-12-14 | 2026-12-04 | 355 | 0.9% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2021-12-17 | 2022-12-02 | 350 | 6.3% |
| bd_khulna_city_canals_train_22p793_89p550 | 2019-03-08 | 2020-04-01 | 390 | 31.4% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2018-02-04 | 2019-03-01 | 390 | 13.4% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2022-12-02 | 2023-12-17 | 380 | 3.0% |
| bd_khulna_city_canals_train_22p793_89p550 | 2020-04-01 | 2021-04-06 | 370 | 1.2% |
| bd_khulna_city_canals_train_22p793_89p550 | 2021-04-06 | 2022-03-17 | 345 | 35.8% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2023-12-17 | 2024-12-16 | 365 | 1.8% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2019-03-01 | 2020-02-29 | 365 | 31.4% |
| bd_khulna_city_canals_train_22p793_89p550 | 2022-03-17 | 2023-03-12 | 360 | 1.0% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2024-12-16 | 2025-12-18 | 367 | 10.9% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2020-02-29 | 2021-03-15 | 380 | 44.5% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2021-03-15 | 2022-03-10 | 360 | 1.7% |
| bd_khulna_city_canals_train_22p793_89p550 | 2023-03-12 | 2024-03-11 | 365 | 0.7% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2025-12-18 | 2026-12-01 | 348 | 51.9% |
| bd_khulna_city_canals_train_22p793_89p550 | 2024-03-11 | 2025-03-11 | 365 | 43.5% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2018-03-08 | 2019-03-08 | 365 | 4.9% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2022-03-10 | 2023-04-14 | 400 | 33.3% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2019-03-08 | 2020-03-27 | 385 | 24.3% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2023-04-14 | 2024-02-28 | 320 | 1.8% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2018-11-08 | 2019-11-28 | 385 | 11.4% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2020-03-27 | 2021-04-06 | 375 | 2.7% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2024-02-28 | 2025-03-29 | 395 | 21.6% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2021-04-06 | 2022-03-07 | 335 | 19.2% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2019-11-28 | 2020-11-12 | 350 | 3.0% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2025-03-29 | 2026-03-04 | 340 | 1.8% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2022-03-07 | 2023-04-11 | 400 | 99.9% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2020-11-12 | 2021-12-17 | 400 | 10.2% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2018-12-31 | 2019-12-31 | 365 | 30.0% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2023-04-11 | 2024-04-15 | 370 | 0.0% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2021-12-17 | 2022-11-27 | 345 | 7.6% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2019-12-31 | 2020-11-10 | 315 | 6.5% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2024-04-15 | 2025-03-26 | 345 | 5.8% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2022-11-27 | 2023-12-17 | 385 | 5.6% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2020-11-10 | 2021-11-05 | 360 | 36.6% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2025-03-26 | 2026-03-06 | 345 | 17.2% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2023-12-17 | 2024-12-26 | 375 | 3.2% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2021-11-05 | 2022-11-25 | 385 | 39.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2018-12-13 | 2019-11-28 | 350 | 2.2% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2024-12-26 | 2025-12-18 | 357 | 11.9% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2022-11-25 | 2023-11-30 | 370 | 24.9% |
| bd_north_munshiganj_canals__23p512_90p540 | 2019-11-28 | 2020-12-22 | 390 | 5.3% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2023-11-30 | 2024-12-24 | 390 | 13.3% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2025-12-18 | 2026-12-03 | 350 | 28.7% |
| bd_north_munshiganj_canals__23p512_90p540 | 2020-12-22 | 2021-12-17 | 360 | 78.3% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2018-03-08 | 2019-03-28 | 385 | 44.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2021-12-17 | 2022-12-07 | 355 | 0.9% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2024-12-24 | 2025-12-14 | 355 | 2.2% |
| bd_north_munshiganj_canals__23p512_90p540 | 2022-12-07 | 2023-12-17 | 375 | 9.1% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2019-03-28 | 2020-03-12 | 350 | 1.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2023-12-17 | 2024-12-16 | 365 | 26.3% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2025-12-14 | 2026-11-26 | 347 | 18.7% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2020-03-12 | 2021-04-06 | 390 | 13.0% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2018-03-21 | 2019-03-21 | 365 | 13.5% |
| bd_north_munshiganj_canals__23p512_90p540 | 2024-12-16 | 2025-12-18 | 367 | 44.2% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2021-04-06 | 2022-03-22 | 350 | 14.2% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2019-03-21 | 2020-02-29 | 345 | 2.7% |
| bd_north_munshiganj_canals__23p512_90p540 | 2025-12-18 | 2026-12-01 | 348 | 30.3% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2020-02-29 | 2021-03-05 | 370 | 31.4% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2022-03-22 | 2023-04-11 | 385 | 2.4% |
| bd_north_munshiganj_canals__23p512_90p540 | 2018-04-12 | 2019-04-22 | 375 | 99.1% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2023-04-11 | 2024-02-10 | 305 | 1.8% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2021-03-05 | 2022-03-20 | 380 | 68.1% |
| bd_north_munshiganj_canals__23p512_90p540 | 2019-04-22 | 2020-04-01 | 345 | 100.0% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2022-03-20 | 2023-04-14 | 390 | 78.8% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2024-02-10 | 2025-02-09 | 365 | 8.5% |
| bd_north_munshiganj_canals__23p512_90p540 | 2020-04-01 | 2021-04-26 | 390 | 0.0% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2023-04-14 | 2024-03-09 | 330 | 0.0% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2025-02-09 | 2026-03-06 | 390 | 77.0% |
| bd_north_munshiganj_canals__23p512_90p540 | 2021-04-26 | 2022-03-17 | 325 | 100.0% |
| bd_barishal_canals_training_22p770_90p427 | 2018-11-28 | 2019-11-28 | 365 | 8.1% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2024-03-09 | 2025-03-19 | 375 | 63.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2022-03-17 | 2023-04-11 | 390 | nan% |
| bd_barishal_canals_training_22p770_90p427 | 2019-11-28 | 2020-12-02 | 370 | 0.7% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2025-03-19 | 2026-02-17 | 335 | 12.2% |
| bd_north_munshiganj_canals__23p512_90p540 | 2023-04-11 | 2024-04-15 | 370 | 0.0% |
| bd_barishal_canals_training_22p770_90p427 | 2020-12-02 | 2021-12-17 | 380 | 3.9% |
| bd_south_mymensingh_canals__24p682_90p427 | 2018-12-13 | 2019-11-28 | 350 | 49.6% |
| bd_north_munshiganj_canals__23p512_90p540 | 2024-04-15 | 2025-03-26 | 345 | 0.0% |
| bd_barishal_canals_training_22p770_90p427 | 2021-12-17 | 2022-12-02 | 350 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2019-11-28 | 2020-12-02 | 370 | 4.9% |
| bd_north_munshiganj_canals__23p512_90p540 | 2025-03-26 | 2026-03-06 | 345 | 100.0% |
| bd_barishal_canals_training_22p770_90p427 | 2022-12-02 | 2023-11-22 | 355 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2020-12-02 | 2021-12-17 | 380 | 41.4% |
| bd_barishal_canals_training_22p770_90p427 | 2023-11-22 | 2024-12-16 | 390 | 1.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2021-12-17 | 2022-12-07 | 355 | 12.2% |
| bd_south_mymensingh_canals__24p682_90p427 | 2022-12-07 | 2023-12-17 | 375 | 2.9% |
| bd_barishal_canals_training_22p770_90p427 | 2024-12-16 | 2025-12-18 | 367 | 1.6% |
| bd_south_mymensingh_canals__24p682_90p427 | 2023-12-17 | 2024-12-26 | 375 | 21.9% |
| bd_barishal_canals_training_22p770_90p427 | 2025-12-18 | 2026-12-01 | 348 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2024-12-26 | 2025-12-18 | 357 | 39.3% |
| bd_barishal_canals_training_22p770_90p427 | 2018-03-08 | 2019-03-28 | 385 | 2.4% |
| bd_south_mymensingh_canals__24p682_90p427 | 2025-12-18 | 2026-11-13 | 330 | 18.7% |
| bd_barishal_canals_training_22p770_90p427 | 2019-03-28 | 2020-04-01 | 370 | 1.7% |
| bd_south_mymensingh_canals__24p682_90p427 | 2018-03-08 | 2019-03-23 | 380 | 75.5% |
| bd_barishal_canals_training_22p770_90p427 | 2020-04-01 | 2021-04-06 | 370 | 1.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2019-03-23 | 2020-03-27 | 370 | 12.2% |
| bd_barishal_canals_training_22p770_90p427 | 2021-04-06 | 2022-03-07 | 335 | 1.6% |
| bd_barishal_canals_training_22p770_90p427 | 2022-03-07 | 2023-04-11 | 400 | 0.9% |
| bd_barishal_canals_training_22p770_90p427 | 2023-04-11 | 2024-04-15 | 370 | 0.3% |
| bd_south_mymensingh_canals__24p682_90p427 | 2022-03-17 | 2023-04-11 | 390 | 20.7% |
| bd_barishal_canals_training_22p770_90p427 | 2024-04-15 | 2025-03-26 | 345 | 3.7% |
| bd_south_mymensingh_canals__24p682_90p427 | 2023-04-11 | 2024-03-11 | 335 | 3.7% |
| bd_barishal_canals_training_22p770_90p427 | 2025-03-26 | 2026-03-06 | 345 | 0.2% |
| bd_south_mymensingh_canals__24p682_90p427 | 2024-03-11 | 2025-03-06 | 360 | 10.9% |
| bd_south_mymensingh_canals__24p682_90p427 | 2025-03-06 | 2026-03-06 | 365 | 11.7% |

Rule-defined loss rate: None for pairs ≤ 30 days apart (n=0), 0.1583 for pairs ≥ 180 days (n=839,719).

## Leave one pilot out

Scored samples: 839,719; base loss rate 15.8%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8198 | 46.0% |
| logistic | 0.6557 | 30.1% |
| low_before_water_fraction | 0.52 | 20.1% |
| low_before_mndwi | 0.5687 | 0.0% |
| low_jrc_occurrence | 0.6627 | 30.2% |

## Leave one year out

Scored samples: 839,719; base loss rate 15.8%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.809 | 42.3% |
| logistic | 0.6349 | 27.3% |
| low_before_water_fraction | 0.52 | 20.1% |
| low_before_mndwi | 0.5687 | 0.0% |
| low_jrc_occurrence | 0.6627 | 30.2% |

## Leave one scene pair out

Scored samples: 831,310; base loss rate 15.8%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8202 | 45.4% |
| logistic | 0.6739 | 30.1% |
| low_before_water_fraction | 0.5185 | 20.1% |
| low_before_mndwi | 0.5733 | 0.0% |
| low_jrc_occurrence | 0.6636 | 30.3% |
