# Padma (Ganges) at Rajshahi: a new reach and an independent test (11 Dec 2026)

*Scripts: `build_river_erosion_masks.py --site padma_rajshahi` (masks), `scripts/rajshahi_check.py` (tests). Results: `.data/research/rajshahi/summary.json`.*

## The reach
- **Box:** 88.50–88.70 E, 24.26–24.40 N. It covers the Padma along Rajshahi city, which is on the north bank. The channel position was checked against the OSM riverbank polygons (24.31–24.37 N).
- **Masks:** 38 post-monsoon masks for 1988–2026, from Landsat for 1988–2017 and Sentinel-2 for 2018–2026, on a 10 m grid. The river runs west–east, so masks are transposed and transects run north–south across the banks.
- **Independent test:** none of the erosion models (band multipliers, risk score, 2D U-Net) were fitted on Rajshahi.

## Results
**Which forecast to use (year-ahead backtest, 156 transects, 721 cases):**

| Window | Cases | No change | Half-trend |
|---|---:|---:|---:|
| 1993–2002 | 261 | **21.8 m** | 22.5 m |
| 2003–2012 | 297 | **14.4 m** | 15.5 m |
| 2014–2026 | 163 | **36.7 m** | 38.9 m |
| All | 721 | **22.1 m** | 23.3 m |

Half-trend is reliably worse (paired bootstrap over transects: +0.4 to +1.9 m), as on the rest of the Padma, so Rajshahi uses **no change with a band**. The last window is seeded on 2013 because the 2012 scene is a striped Landsat 7 SLC-off image (73 % cover) that formed only 5 cases.

**Bands:** the Padma multipliers (z90 2.14, fitted on the four lower-Padma reaches) put 93.0 % of next-year edges inside the "90 %" band; the old multipliers gave 88.4 %. 55 % fell inside the "50 %" band.

**Risk score** (143 cases, targets 2014–2026; U-Net trained only on targets up to 2014):

| | AUC | Brier |
|---|---:|---:|
| Padma base rate (5.3 %) | – | 0.134 |
| Old normal-band P(> 50 m) | 0.755 | 0.112 |
| **Combined score** | **0.839** | **0.110** |

It ranks the risky banks clearly better on a reach it never saw. It **under-predicts** the level, though: it averages 8.2 % while 14.7 % of cases retreated more than 50 m. Rajshahi has been more active since 2014 than the lower Padma the score learned from, so its risk numbers should be read as a lower bound until the frozen yearly forecasts confirm the level.

## In the app
- **Region:** `padma_rajshahi` ("Padma · Rajshahi"), `river = padma`, no change with the Padma band multipliers.
- **Erosion-probability map:** predicted with the production U-Net.
- **Bank-risk strips:** 82 segments. Inside the 1-year 90 % band are 1,504 OSM buildings, the most of any reach so far, because the city sits on the bank.
- **Forecast log:** 92 transect forecasts appended to the frozen 2026 forecast log.
- **Yearly refresh:** it now includes the reach (masks, map, strips, scoring).
- **South-side segments:** these trace the north edge of the large mid-river char, because the narrow southern channel is too thin to join the river corridor.

## Update: v2

See `bank-risk-v2.md`. The score was refitted with braided banks, chars and Rajshahi (held-out AUC 0.81, calibrated per kind), and the Teesta got its own weak score. Braided and char edges get wider bands. Sariakandi and Kazipur now forecast from the calibrated December series only.
