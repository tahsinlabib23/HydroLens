# Ganges between Kushtia and Pabna: two new reaches (17 Dec 2026)

**Why:** CEGIS's 2026 erosion forecast names five Ganges upazilas here: Daulatpur, Ishwardi, Kushtia Sadar, Pabna Sadar and Sujanagar. HydroLens had no reach on this stretch (`cegis-2026-check.md`).

**Scripts:**
- `build_river_erosion_masks.py --site ganges_hardinge --site ganges_pabna` (masks)
- `build_erosion_probability.py --reuse` (U-Net map; the production model is unchanged, checksum verified)
- `ganges_check.py` (independent test)
- `build_bank_risk_strips.py` (map strips)

**Results:** `.data/research/ganges/summary.json`.

## The reaches

| Reach | Box | Covers |
|---|---|---|
| `ganges_hardinge` "Ganges · Hardinge Bridge" | 88.78–89.08 E, 24.01–24.18 N | Daulatpur and Bheramara (Kushtia, south bank) and Ishwardi (Pabna, north bank) |
| `ganges_pabna` "Ganges · Pabna / Kushtia" | 89.08–89.46 E, 23.83–24.03 N | Pabna Sadar and Sujanagar (north) and Kushtia Sadar / Kumarkhali (south) |

- **Masks:** 38 post-monsoon masks each, for 1988–2026, on a 10 m grid. Landsat is used for 1988–2017 and Sentinel-2 for 2018–2026.
- **Orientation:** both reaches are transposed like Rajshahi, because the river runs roughly west–east.
- **Gap below Hardinge Bridge:** the river runs north–south there. Its transects would run along the river, so no strips were made for that part.
- **Side channels:** a few low-risk strips sit on side channels, including the Gorai, which leaves the Ganges towards Kushtia.

## Independent test

None of the erosion models were fitted on these reaches. The test cases follow the map's own transect rules. Targets are the 2015–2026 seasons, and the U-Net inputs come from the model trained on targets up to 2014.

| | Hardinge Bridge | Pabna / Kushtia | Both |
|---|---:|---:|---:|
| Cases | 183 | 110 | 293 |
| Retreated more than 50 m | 16.9% | 22.7% | 19.1% |
| v3 mean prediction | 14.7% | 21.7% | 17.3% |
| **v3 AUC** | **0.81** | **0.74** | **0.78** |
| Largest recent retreat alone (AUC) | 0.64 | 0.49 | — |
| v3 Brier vs Padma base rate | 0.118 vs 0.141 | 0.156 vs 0.178 | 0.132 vs 0.155 |

- **Ranking:** Bank-Risk v3, applied unchanged, ranks the risky banks well on this new river stretch. The 0.78 pooled AUC is close to its 0.82 held-out-reach figure.
- **Level:** its average prediction is close to the observed rate, slightly low.
- **The U-Net does the work at Pabna:** the largest recent retreat alone is no better than chance there.

**Year-ahead position backtest:**

| Reach | No change | Half-trend | Transects | Half-trend minus no change, 95% CI |
|---|---:|---:|---:|---|
| Hardinge Bridge | 51.5 m | 52.8 m | 108 | −0.4 to +2.8 m |
| Pabna / Kushtia | 67.5 m | 69.1 m | 193 | −0.2 to +3.4 m |

Half-trend is never reliably better, so both reaches use **no change with a band**, as on the rest of the Padma and Ganges.

## In the app

- **Places:** both reaches are new places ("Ganges · Hardinge Bridge", "Ganges · Pabna / Kushtia").
- **Strips:** they add 195 bank-risk strips (Hardinge 50, Pabna 145; 66 high or very high). About 530 OSM buildings lie inside the Pabna 1-year band.
- **Other reaches:** the 1,735 existing strips are unchanged (checked strip by strip).
- **Forecast log:** 320 new transect forecasts were added to the frozen `issued_2026.json`. Existing rows were not changed.
- **Yearly refresh:** both reaches are included.

**CEGIS 2026 overlap.** All five Ganges upazilas now have strips:

| Upazila | Strips | High or very high |
|---|---:|---:|
| Pabna Sadar | 52 | 23 |
| Sujanagar | 20 | 10 |
| Daulatpur | 23 | 5 |
| Ishwardi | 8 | 1 |
| Kushtia Sadar | 23 | 0 |

Agreement is weaker than on the Jamuna. At Kushtia Sadar many strips are on the Gorai side channel rather than the main bank. Still uncovered: Kurigram Sadar (Jamuna) and Sadarpur (Padma).
