# Canal-fill model evaluation

*Generated 2026-12-07T20:56:59.140668+00:00 by `scripts/evaluate_canal_fill.py` (`--labels persistent`).*

Labels require a confirming post-monsoon scene 270–500 days later (MNDWI < WATER_THRESHOLD), converting refilled pixels back to `remained` (seasonal drying), not field truth. Features are pre-change only. The target is persistent water loss in the canal corridor.

Saved canal analyses: 323; exact duplicate scene pairs removed: 0; older-format rasters skipped: 142; rasters used: 181; samples: 515,026.

| Pilot | Before | After | Interval (days) | Loss share |
|---|---|---|---:|---:|
| ramchandrapur | 2018-12-13 | 2019-11-28 | 350 | 3.1% |
| ramchandrapur | 2019-11-28 | 2020-12-02 | 370 | 1.5% |
| ramchandrapur | 2020-12-02 | 2021-12-17 | 380 | 17.3% |
| ramchandrapur | 2021-12-17 | 2022-12-07 | 355 | 2.8% |
| ramchandrapur | 2022-12-07 | 2023-12-17 | 375 | 14.4% |
| ramchandrapur | 2023-12-17 | 2024-12-16 | 365 | 3.4% |
| ramchandrapur | 2024-12-16 | 2025-12-18 | 367 | 5.0% |
| ramchandrapur | 2025-03-26 | 2026-03-06 | 345 | 8.1% |
| arial_beel | 2018-12-13 | 2019-11-28 | 350 | 11.2% |
| arial_beel | 2019-11-28 | 2020-12-02 | 370 | 2.8% |
| arial_beel | 2020-12-02 | 2021-12-17 | 380 | 12.8% |
| arial_beel | 2021-12-17 | 2022-12-07 | 355 | 1.6% |
| arial_beel | 2022-12-07 | 2023-12-17 | 375 | 4.2% |
| arial_beel | 2023-12-17 | 2024-12-16 | 365 | 3.4% |
| arial_beel | 2024-12-16 | 2025-12-18 | 367 | 3.1% |
| chaktai | 2018-12-30 | 2019-12-13 | 348 | 0.8% |
| chaktai | 2019-12-13 | 2020-12-27 | 380 | 1.1% |
| chaktai | 2020-12-27 | 2021-12-29 | 367 | 0.8% |
| chaktai | 2021-12-29 | 2022-12-12 | 348 | 0.9% |
| chaktai | 2022-12-12 | 2023-12-19 | 372 | 0.3% |
| chaktai | 2023-12-19 | 2024-12-16 | 363 | 0.2% |
| chaktai | 2024-12-16 | 2025-12-11 | 360 | 0.9% |
| chaktai | 2019-03-25 | 2020-03-14 | 355 | 0.5% |
| chaktai | 2021-04-18 | 2022-03-17 | 333 | 0.4% |
| chaktai | 2023-04-08 | 2024-03-06 | 333 | 0.2% |
| bd_purbachal_expressway_can_23p831_90p450 | 2018-12-13 | 2019-11-28 | 350 | 16.9% |
| bd_purbachal_expressway_can_23p831_90p450 | 2019-11-28 | 2020-12-02 | 370 | 6.5% |
| bd_purbachal_expressway_can_23p831_90p450 | 2020-12-02 | 2021-12-17 | 380 | 75.9% |
| bd_purbachal_expressway_can_23p831_90p450 | 2021-12-17 | 2022-12-02 | 350 | 50.7% |
| bd_purbachal_expressway_can_23p831_90p450 | 2022-12-02 | 2023-12-17 | 380 | 6.1% |
| bd_purbachal_expressway_can_23p831_90p450 | 2023-12-17 | 2024-12-16 | 365 | 10.5% |
| bd_purbachal_expressway_can_23p831_90p450 | 2024-12-16 | 2025-12-18 | 367 | 45.0% |
| bd_purbachal_expressway_can_23p831_90p450 | 2021-04-06 | 2022-03-07 | 335 | 67.3% |
| bd_purbachal_expressway_can_23p831_90p450 | 2025-03-26 | 2026-03-06 | 345 | 14.5% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2018-12-13 | 2019-11-28 | 350 | 6.7% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2019-11-28 | 2020-12-02 | 370 | 7.7% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2020-12-02 | 2021-12-17 | 380 | 63.8% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2021-12-17 | 2022-12-02 | 350 | 28.3% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2022-12-02 | 2023-12-17 | 380 | 8.8% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2023-12-17 | 2024-12-16 | 365 | 9.0% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2024-12-16 | 2025-12-18 | 367 | 14.7% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2021-04-06 | 2022-03-07 | 335 | 48.5% |
| bd_dnd_canal_demra_training_23p700_90p480 | 2025-03-26 | 2026-03-06 | 345 | 15.0% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2018-12-13 | 2019-11-28 | 350 | 1.8% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2019-11-28 | 2020-12-02 | 370 | 0.5% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2020-12-02 | 2021-12-17 | 380 | 32.6% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2021-12-17 | 2022-12-02 | 350 | 2.1% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2022-12-02 | 2023-12-17 | 380 | 0.2% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2023-12-17 | 2024-12-16 | 365 | 0.1% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2024-12-16 | 2025-12-18 | 367 | 9.1% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2021-04-06 | 2022-03-07 | 335 | 16.8% |
| bd_dholai_shuvadda_khals_ol_23p700_90p413 | 2025-03-26 | 2026-03-06 | 345 | 36.2% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2018-11-28 | 2019-12-13 | 380 | 2.8% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2019-12-13 | 2020-12-27 | 380 | 0.9% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2020-12-27 | 2021-12-29 | 367 | 1.9% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2021-12-29 | 2022-12-12 | 348 | 1.1% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2022-12-12 | 2023-12-19 | 372 | 0.1% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2023-12-19 | 2024-12-16 | 363 | 0.1% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2024-12-16 | 2025-12-11 | 360 | 0.2% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2019-03-25 | 2020-03-14 | 355 | 0.1% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2020-03-14 | 2021-03-14 | 365 | 0.2% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2021-03-14 | 2022-03-07 | 358 | 0.3% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2022-03-07 | 2023-03-07 | 365 | 2.0% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2023-03-07 | 2024-03-06 | 365 | 0.4% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2024-03-06 | 2025-03-08 | 367 | 1.1% |
| bd_madari_khal_chattogram_t_22p463_91p847 | 2025-03-08 | 2026-02-19 | 348 | 0.1% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2018-12-13 | 2019-11-28 | 350 | 5.3% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2019-11-28 | 2020-12-02 | 370 | 3.3% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2020-12-02 | 2021-12-17 | 380 | 29.0% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2021-12-17 | 2022-12-02 | 350 | 8.1% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2022-12-02 | 2023-12-17 | 380 | 12.4% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2023-12-17 | 2024-12-16 | 365 | 2.4% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2024-12-16 | 2025-12-18 | 367 | 23.9% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2021-04-06 | 2022-03-07 | 335 | 21.6% |
| bd_cumilla_canals_training__23p422_91p170 | 2018-11-28 | 2019-11-28 | 365 | 10.5% |
| bd_savar_canals_training_si_23p962_90p248 | 2018-12-13 | 2019-11-28 | 350 | 12.4% |
| bd_cumilla_canals_training__23p422_91p170 | 2019-11-28 | 2020-12-27 | 395 | 4.5% |
| bd_savar_canals_training_si_23p962_90p248 | 2019-11-28 | 2020-12-02 | 370 | 3.0% |
| bd_savar_canals_training_si_23p962_90p248 | 2020-12-02 | 2021-12-17 | 380 | 56.4% |
| bd_cumilla_canals_training__23p422_91p170 | 2020-12-27 | 2021-12-17 | 355 | 48.1% |
| bd_mirpur_turag_canals_dhak_23p872_90p360 | 2025-03-26 | 2026-03-06 | 345 | 10.5% |
| bd_savar_canals_training_si_23p962_90p248 | 2021-12-17 | 2022-12-02 | 350 | 29.5% |
| bd_cumilla_canals_training__23p422_91p170 | 2021-12-17 | 2022-12-02 | 350 | 35.3% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2018-12-13 | 2019-11-28 | 350 | 2.2% |
| bd_savar_canals_training_si_23p962_90p248 | 2022-12-02 | 2023-12-17 | 380 | 5.4% |
| bd_cumilla_canals_training__23p422_91p170 | 2022-12-02 | 2023-12-17 | 380 | 7.8% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2019-11-28 | 2020-12-02 | 370 | 4.9% |
| bd_savar_canals_training_si_23p962_90p248 | 2023-12-17 | 2024-12-16 | 365 | 11.9% |
| bd_cumilla_canals_training__23p422_91p170 | 2023-12-17 | 2024-12-16 | 365 | 37.5% |
| bd_savar_canals_training_si_23p962_90p248 | 2024-12-16 | 2025-12-18 | 367 | 21.7% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2020-12-02 | 2021-12-17 | 380 | 38.6% |
| bd_cumilla_canals_training__23p422_91p170 | 2024-12-16 | 2025-12-18 | 367 | 29.7% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2021-12-17 | 2022-12-02 | 350 | 3.7% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2022-12-02 | 2023-12-17 | 380 | 3.1% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2023-12-17 | 2024-12-16 | 365 | 0.2% |
| bd_cumilla_canals_training__23p422_91p170 | 2019-03-13 | 2020-04-01 | 385 | 1.6% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2024-12-16 | 2025-12-18 | 367 | 20.7% |
| bd_savar_canals_training_si_23p962_90p248 | 2021-04-06 | 2022-03-07 | 335 | 32.5% |
| bd_cumilla_canals_training__23p422_91p170 | 2023-04-11 | 2024-03-11 | 335 | 4.9% |
| bd_cumilla_canals_training__23p422_91p170 | 2025-03-26 | 2026-03-06 | 345 | 17.3% |
| bd_savar_canals_training_si_23p962_90p248 | 2025-03-26 | 2026-03-06 | 345 | 8.4% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2018-12-11 | 2019-12-31 | 385 | 2.2% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2021-04-06 | 2022-03-07 | 335 | 2.3% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2019-12-31 | 2020-11-30 | 335 | 2.8% |
| bd_khulna_city_canals_train_22p793_89p550 | 2020-12-02 | 2021-12-17 | 380 | 21.4% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2020-11-30 | 2021-12-20 | 385 | 1.8% |
| bd_khulna_city_canals_train_22p793_89p550 | 2021-12-17 | 2022-11-27 | 345 | 7.2% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2021-12-20 | 2022-12-05 | 350 | 12.3% |
| bd_khulna_city_canals_train_22p793_89p550 | 2022-11-27 | 2023-12-17 | 385 | 9.2% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2022-12-05 | 2023-12-30 | 390 | 0.3% |
| bd_keraniganj_canals_dhaka__23p670_90p360 | 2025-03-26 | 2026-03-06 | 345 | 1.5% |
| bd_khulna_city_canals_train_22p793_89p550 | 2023-12-17 | 2024-12-16 | 365 | 7.4% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2023-12-30 | 2024-12-29 | 365 | 0.7% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2018-12-13 | 2019-11-28 | 350 | 6.2% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2019-11-28 | 2020-12-02 | 370 | 3.3% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2024-12-29 | 2025-12-14 | 350 | 8.2% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2020-12-02 | 2021-12-17 | 380 | 65.6% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2021-12-17 | 2022-12-02 | 350 | 10.9% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2018-02-04 | 2019-03-01 | 390 | 8.2% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2022-12-02 | 2023-12-17 | 380 | 4.1% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2023-12-17 | 2024-12-16 | 365 | 1.7% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2019-03-01 | 2020-02-29 | 365 | 26.0% |
| bd_khulna_city_canals_train_22p793_89p550 | 2022-03-17 | 2023-03-12 | 360 | 1.5% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2024-12-16 | 2025-12-18 | 367 | 10.8% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2020-02-29 | 2021-03-15 | 380 | 34.9% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2021-03-15 | 2022-03-10 | 360 | 0.3% |
| bd_khulna_city_canals_train_22p793_89p550 | 2023-03-12 | 2024-03-11 | 365 | 0.5% |
| bd_khulna_city_canals_train_22p793_89p550 | 2024-03-11 | 2025-03-11 | 365 | 31.7% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2022-03-10 | 2023-04-14 | 400 | 6.7% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2023-04-14 | 2024-02-28 | 320 | 0.0% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2018-11-08 | 2019-11-28 | 385 | 4.3% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2021-04-06 | 2022-03-07 | 335 | 18.3% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2019-11-28 | 2020-11-12 | 350 | 2.2% |
| bd_west_jashore_canals_trai_23p197_89p100 | 2025-03-29 | 2026-03-04 | 340 | 0.0% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2020-11-12 | 2021-12-17 | 400 | 5.9% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2018-12-31 | 2019-12-31 | 365 | 14.2% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2021-12-17 | 2022-11-27 | 345 | 5.1% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2019-12-31 | 2020-11-10 | 315 | 4.8% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2022-11-27 | 2023-12-17 | 385 | 4.7% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2020-11-10 | 2021-11-05 | 360 | 31.7% |
| bd_siddhirganj_canals_naray_23p648_90p495 | 2025-03-26 | 2026-03-06 | 345 | 19.3% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2023-12-17 | 2024-12-26 | 375 | 2.7% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2021-11-05 | 2022-11-25 | 385 | 34.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2018-12-13 | 2019-11-28 | 350 | 0.3% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2024-12-26 | 2025-12-18 | 357 | 12.4% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2022-11-25 | 2023-11-30 | 370 | 17.7% |
| bd_north_munshiganj_canals__23p512_90p540 | 2019-11-28 | 2020-12-22 | 390 | 7.7% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2023-11-30 | 2024-12-24 | 390 | 4.8% |
| bd_north_munshiganj_canals__23p512_90p540 | 2020-12-22 | 2021-12-17 | 360 | 64.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2021-12-17 | 2022-12-07 | 355 | 2.4% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2024-12-24 | 2025-12-14 | 355 | 1.8% |
| bd_north_munshiganj_canals__23p512_90p540 | 2022-12-07 | 2023-12-17 | 375 | 22.6% |
| bd_north_munshiganj_canals__23p512_90p540 | 2023-12-17 | 2024-12-16 | 365 | 52.5% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2018-03-21 | 2019-03-21 | 365 | 0.0% |
| bd_north_munshiganj_canals__23p512_90p540 | 2024-12-16 | 2025-12-18 | 367 | 71.9% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2022-03-22 | 2023-04-11 | 385 | 1.1% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2023-04-11 | 2024-02-10 | 305 | 1.6% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2024-02-10 | 2025-02-09 | 365 | 4.7% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2023-04-14 | 2024-03-09 | 330 | 0.0% |
| bd_north_sylhet_canals_trai_24p953_91p845 | 2025-02-09 | 2026-03-06 | 390 | 57.4% |
| bd_barishal_canals_training_22p770_90p427 | 2018-11-28 | 2019-11-28 | 365 | 6.0% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2024-03-09 | 2025-03-19 | 375 | 80.1% |
| bd_barishal_canals_training_22p770_90p427 | 2019-11-28 | 2020-12-02 | 370 | 0.7% |
| bd_bogura_paschim_khal_trai_24p817_89p370 | 2025-03-19 | 2026-02-17 | 335 | 10.8% |
| bd_barishal_canals_training_22p770_90p427 | 2020-12-02 | 2021-12-17 | 380 | 1.6% |
| bd_south_mymensingh_canals__24p682_90p427 | 2018-12-13 | 2019-11-28 | 350 | 21.0% |
| bd_barishal_canals_training_22p770_90p427 | 2021-12-17 | 2022-12-02 | 350 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2019-11-28 | 2020-12-02 | 370 | 10.3% |
| bd_north_munshiganj_canals__23p512_90p540 | 2025-03-26 | 2026-03-06 | 345 | 93.6% |
| bd_barishal_canals_training_22p770_90p427 | 2022-12-02 | 2023-11-22 | 355 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2020-12-02 | 2021-12-17 | 380 | 43.1% |
| bd_barishal_canals_training_22p770_90p427 | 2023-11-22 | 2024-12-16 | 390 | 1.0% |
| bd_south_mymensingh_canals__24p682_90p427 | 2021-12-17 | 2022-12-07 | 355 | 8.8% |
| bd_south_mymensingh_canals__24p682_90p427 | 2022-12-07 | 2023-12-17 | 375 | 2.8% |
| bd_barishal_canals_training_22p770_90p427 | 2024-12-16 | 2025-12-18 | 367 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2023-12-17 | 2024-12-26 | 375 | 28.7% |
| bd_south_mymensingh_canals__24p682_90p427 | 2024-12-26 | 2025-12-18 | 357 | 42.2% |
| bd_barishal_canals_training_22p770_90p427 | 2021-04-06 | 2022-03-07 | 335 | 1.0% |
| bd_south_mymensingh_canals__24p682_90p427 | 2023-04-11 | 2024-03-11 | 335 | 0.5% |
| bd_barishal_canals_training_22p770_90p427 | 2025-03-26 | 2026-03-06 | 345 | 0.1% |
| bd_south_mymensingh_canals__24p682_90p427 | 2024-03-11 | 2025-03-06 | 360 | 3.5% |

Rule-defined loss rate: None for pairs ≤ 30 days apart (n=0), 0.1061 for pairs ≥ 180 days (n=515,026).

## Leave one pilot out

Scored samples: 515,026; base loss rate 10.6%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8433 | 41.5% |
| logistic | 0.7975 | 36.4% |
| low_before_water_fraction | 0.5599 | 21.5% |
| low_before_mndwi | 0.7006 | 24.9% |
| low_jrc_occurrence | 0.7768 | 33.8% |

Platt calibration: Brier `0.079`, mean forecast `0.1072` vs observed `0.1061`.

## Leave one year out

Scored samples: 515,026; base loss rate 10.6%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8408 | 38.6% |
| logistic | 0.7549 | 30.8% |
| low_before_water_fraction | 0.5599 | 21.5% |
| low_before_mndwi | 0.7006 | 24.9% |
| low_jrc_occurrence | 0.7768 | 33.8% |

Platt calibration: Brier `0.0847`, mean forecast `0.1065` vs observed `0.1061`.

## Leave one scene pair out

Scored samples: 515,026; base loss rate 10.6%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8628 | 44.4% |
| logistic | 0.8079 | 38.5% |
| low_before_water_fraction | 0.5599 | 21.5% |
| low_before_mndwi | 0.7006 | 24.9% |
| low_jrc_occurrence | 0.7768 | 33.8% |

Platt calibration: Brier `0.0761`, mean forecast `0.1059` vs observed `0.1061`.
