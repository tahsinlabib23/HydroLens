# Satellite flood labels (Srabon-bot dataset): check and calibration test

Source: `.data/reference/srabon_flood_labels/all_stations.parquet` (GitHub Srabon-bot/Bangladesh-flood-data-set; **no licence, so private use only**). Only its `observed` satellite labels were used: 2013–2015 and 2021–2026 have full coverage, while 2016–2020 is almost empty. The `unobserved_positive` rows are event lists (DFO) that contain only positives and are identical across whole basins, so they can't be scored.

## 1. Do the satellite labels agree with the gauges?

Satellite flood days (Apr–Nov) were compared with FFWC days above danger level for the same station and year (26 station-years where both exist):

- Rank correlation between them: **0.18**.
- The satellites flagged flooding in **every** station-year, including 9 where the gauge never reached danger level (Bhairab Bazar in all 4 years; Sherpur and Sylhet in dry years).

So the label means "flood water visible somewhere near the station", not "the river is above danger level". It is a different and noisier target, not an independent check of the flood trigger.

## 2. Does GloFAS discharge rank satellite flood days?

On Apr–Nov days from 2013 to 2024, ranked by discharge ÷ RP2:

| Station | AUC | Satellite flood rate when Q ≥ RP2 | Rate when Q < RP2 |
|---|---|---|---|
| Dalia (Teesta) | 0.85 | 0.29 | 0.05 |
| Bahadurabad | 0.82 | 0.25 | 0.07 |
| Sariakandi | 0.82 | 0.50 | 0.07 |
| Sunamganj | 0.76 | 0.26 | 0.09 |
| Kazipur (Sirajganj label) | 0.74 | 0.14 | 0.05 |
| Goalundo | 0.73 | 0.00 | 0.14 |
| Sylhet | 0.69 | 0.27 | 0.11 |
| Bhairab Bazar | 0.66 | 0.28 | 0.09 |
| Sherpur (Kushiyara) | 0.60 | 0.14 | 0.10 |

High discharge does go with more satellite-visible flooding, but most days above RP2 have no satellite flood flag.

## 3. Calibration layer

A per-station logistic layer (P(satellite flood) from log Q/RP2) was trained on 2013–2021 and tested on 2022–2024. Brier score: layer **0.083**, climatology 0.078, raw RP2 rule 0.108. Skill vs climatology was **−6%**, so it does not generalise to new years. **Not deployed.**

## Verdict

These labels don't add a usable target or check for the flood model. The FFWC danger-level check (`ffwc-danger-level-check.md`) is the better ground truth. If labels like these are wanted later, rebuild them from the original GFM/MODIS sources with a fixed footprint along the river channel, and get a licence.
