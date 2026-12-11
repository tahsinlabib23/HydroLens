# Teesta: forecasting the active-belt edge instead of the water edge

*Scripts: `scripts/build_teesta_active_belt.py` (masks), `scripts/teesta_belt_backtest.py` (tests). Results: `.data/research/teesta_belt/summary.json`.*

## Why
The dry-season Teesta near Dalia is a thin channel inside a 3–4 km sand bed. On open-water masks only 2 transects (7 forecast cases) met the seeding rule, so the river could not be tested and stayed off. What threatens farmland and villages is the edge of the bare belt cutting into vegetated land, and that edge is wide and easy to see.

## Mask definition (same 37 post-monsoon scenes, 1988–2026, 10 m grid)
Active belt = open water (MNDWI ≥ threshold) **plus** bare land (NDVI < 0.20) that was water in at least one earlier scene of the last 10 years (30 m buffer), kept only where connected to water (≥ 0.2 km²), with vegetated chars inside the belt filled in.

- **NDVI alone failed:** in a third of the years the "belt" covered 60–99 % of the box, because harvested December rice fields are as bare as sand.
- **The 10-year water history fixed it with no look-ahead:** the belt is 12–28 % of the box in most years. Scenes with more than 15 % water (flood or haze, such as 28 Dec 2006) are kept out of the history, and the flicker check rejects them in the backtest.

## Results
| | Water edge (old) | Active-belt edge |
|---|---:|---:|
| Transects / forecast cases | 2 / 7 | **65 / 246** |
| Year-ahead error, no change | 48.8 m | **28.4 m** |
| Year-ahead error, half-trend | 53.8 m | 30.5 m |
| Half-trend minus no change (95 % CI) | +0.6 to +6.8 m | **+0.4 to +3.9 m** |
| Median yearly edge move | 20.7 m | 5.2 m |

By window, no change also wins in both testable windows: 31.2 vs 33.9 m (2003–12) and 25.5 vs 26.9 m (2013–26). The 1993–2002 window has no seed scene.

**Noise floor.** The December belt edge measured against the Feb–Mar Sentinel-2 edge of the same season (2021, 2022, 2024) differs by a median of **31 m**, with a 90th percentile of 186 m. Banks barely move in the dry season, but rabi crops green up, so this is an upper bound that includes crop-calendar effects. Typical yearly moves (5–10 m) are below it. Most year-to-year changes on this edge are therefore not measurable; only large shifts are real signals.

**Band calibration.** With the app's usual 15 m minimum, the 90 % no-change band held 81 % of next-year outcomes. A 45 m minimum half-width gives **90 %** (246 cases), so the Teesta uses `bank_band_floor_m = 45`.

## In the app (11 Dec 2026)
- **New region:** `teesta_dalia` ("Teesta · Dalia (active belt)"). It uses no change with the calibrated band (`bank_forecast_method = no_change`, `bank_edge = active_belt`), reading masks from `river_long_masks/teesta_dalia/`.
- **Radar off here:** the November radar bankline update is not applied, because radar tracks water, not the sand-belt edge. The radar build and the yearly refresh skip `active_belt` regions.
- **Yearly refresh:** when new Teesta water masks arrive, the refresh rebuilds the belt masks. Index layers are cached, so only new scenes are read.
- **Drawing transects:** as on the other rivers, draw from inside the belt (river side) out across its edge onto the land.

## Limits
- **This is a measured, honest "no change ± band", not a skilful erosion forecast.** Nothing tested beats no change on this edge.
- **The edge depends on dry-season cropping.** Farmed sandbars and grassed old channels make the belt shrink without erosion, as in 2013–2015 on some transects.
- **Teesta erosion comes in bursts.** It is driven by flash floods, such as the October 2023 glacial lake outburst in Sikkim, which the yearly series cannot anticipate.
