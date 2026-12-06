# REAL reach erosion rates vs HydroLens measurements

REAL (River Erosion and Accretion from Landsat; Langhorst & Pavelsky 2022, CC BY 4.0) gives mean bank erosion and accretion per ~10 km reach for 2000–2019. Our numbers come from the same post-monsoon masks the erosion backtests use: each transect's linear bankline trend over 2000–2019, as an absolute value (`scripts/compare_real_erosion.py`).

| Reach | Our median |rate| | Our 90th pct | REAL erosion | REAL accretion | REAL false-erosion floor | Transects |
|---|---|---|---|---|---|---|
| Jamuna · Sariakandi | 16.3 m/yr | 36.0 m/yr | 21.3 m/yr | 35.7 m/yr | 0.7 m/yr | 11 |
| Jamuna · Kazipur | 12.8 m/yr | 16.4 m/yr | 25.0 m/yr | 54.7 m/yr | 0.6 m/yr | 4 |
| Lower Meghna · Chandpur | 9.6 m/yr | 34.6 m/yr | 16.2 m/yr | 59.6 m/yr | 0.3 m/yr | 13 |
| Padma below Goalundo | 4.1 m/yr | 7.8 m/yr | 12.2 m/yr | 60.3 m/yr | 0.2 m/yr | 14 |
| Teesta near Dalia | None m/yr | None m/yr | 9.0 m/yr | 22.9 m/yr | 0.3 m/yr | 0 |

Rank correlation between our median rate and REAL erosion across the 4 reaches with transects: **0.8**.

Screening layer: 87 REAL reaches inside Bangladesh written to `.data/reference/real_erosion/bd_real_reaches.geojson` (median erosion 6.5 m/yr, 90th percentile 23.7 m/yr).

Most active reaches in Bangladesh by REAL erosion rate:

| River | Lon, lat | Erosion | Accretion |
|---|---|---|---|
| NODATA | 89.71, 25.465 | 31.7 m/yr | 74.6 m/yr |
| Ganges | 90.496, 23.322 | 31.4 m/yr | 48.3 m/yr |
| NODATA | 89.84, 25.748 | 30.5 m/yr | 83.6 m/yr |
| Ganges | 89.93, 23.711 | 29.8 m/yr | 0.9 m/yr |
| Kushiyara River | 91.18, 24.471 | 27.7 m/yr | 0.7 m/yr |
| NODATA | 88.952, 26.243 | 26.2 m/yr | 0.3 m/yr |
| NODATA | 89.652, 24.735 | 25.0 m/yr | 54.7 m/yr |
| NODATA | 89.734, 25.537 | 23.9 m/yr | 77.9 m/yr |
| Ganges | 90.593, 23.264 | 23.8 m/yr | 38.2 m/yr |
| Ganges | 89.08, 23.977 | 23.7 m/yr | 25.0 m/yr |

## What it shows

- **The ranking agrees** (0.8 across 4 reaches): Sariakandi and Kazipur are the most active, Chandpur is next, and the Padma reach below Goalundo is the least active. It also explains the backtests: on the Padma the bank trend is small next to year-to-year noise, so extrapolating it (half-trend) hurt, while on the Jamuna and Meghna it helped.
- **REAL's numbers are 1.3–3× higher than ours.** That's expected. REAL averages erosion over the whole reach, both banks and char edges included. We measure one main bankline per transect and take its 20-year net trend, which cancels back-and-forth movement. The two can be compared by rank, not by absolute value.
- **Teesta**: no transects passed the 2000–2019 coverage rule, which matches the earlier finding that the Teesta needs its own edge definition.
- REAL's false-erosion floor is 0.2–0.7 m/yr at all these reaches, far below the measured rates, so its rates here are well above noise.

## Use in the app (not deployed)

`bd_real_reaches.geojson` is a ready screening layer: "how active has this ~10 km reach been, 2000–2019". It could be shown where the app has no bank forecast (the Padma, Ganges, Kushiyara and upper Brahmaputra reaches in the table above). It is a 20-year average and can't make year-ahead forecasts. The app must credit "REAL, Langhorst & Pavelsky 2022, CC BY 4.0".

## Other benchmarks checked (6 Dec 2026)

- **CEGIS 2018/2019 erosion hotspots** (14 rectangles read from the Freihardt & Frey 2023 Earth Engine tool's imports): our masks and REAL both agree with them; see `cegis-hotspots-check.md`. Note that REAL's Jamuna main-channel reaches are named "NODATA" in its river-name field.
- **Published Jamuna bankline rates** (Landsat MNDWI, 1990–2020): about 12 m/yr on the right bank and 52 m/yr on the left bank. Sariakandi is on the right bank, and our median there is 16 m/yr, which is consistent.
- **Pinned (protected) banks:** see `pinned-banks-backtest.md`. 13–28% of our transects barely move, which may explain part of why our median rates are lower than REAL's reach averages.
