# Haimchar (Lower Meghna): our masks vs the Mendeley erosion dataset

The Mendeley Haimchar dataset (zfrtgjntj2 v3, CC BY 4.0) reports land, erosion and accretion areas for 1994–2024. Our study area is Haimchar's polygon buffered by 494 m to the official 134 km², measured on our post-monsoon Landsat/Sentinel-2 masks (`scripts/compare_haimchar_erosion.py`). Absolute areas depend on the boundary, so compare trends.

| Period | Their land (start → end) | Our land | Their erosion | Our erosion | Their accretion | Our accretion | Our coverage |
|---|---|---|---|---|---|---|---|
| 1994-1999 | 127.1 → 126.4 | 85.4 → 109.9 | 33.4 | 4.3 | 32.7 | 28.8 | 100.0% |
| 1999-2004 | 126.4 → 123.8 | 109.9 → 99.3 | 31.0 | 15.1 | 28.8 | 4.6 | 100.0% |
| 2004-2009 | 123.8 → 114.2 | 99.3 → 96.4 | 31.2 | 15.2 | 21.6 | 12.3 | 100.0% |
| 2009-2014 | 114.2 → 102.0 | 96.4 → 90.4 | 40.0 | 10.2 | 27.0 | 4.2 | 100.0% |
| 2014-2019 | 102.0 → 90.8 | 90.4 → 83.9 | 38.8 | 10.1 | 27.6 | 5.7 | 97.8% |
| 2019-2024 | 90.8 → 85.8 | 83.9 → 72.3 | 35.0 | 18.7 | 30.0 | 5.5 | 97.8% |
| 1994-2024 | 127.1 → 85.8 | 85.4 → 72.3 | 67.0 | 34.1 | 26.0 | 21.1 | 99.9% |

Correlation over the 5-year periods: net land change 0.48, erosion -0.29, accretion 0.38.

Masks used: 1994 → 1994-12-20, 1999 → 1999-12-18, 2004 → 2004-12-15, 2009 → 2009-11-27, 2014 → 2014-11-25, 2019 → 2019-11-28, 2024 → 2024-12-16.

**Fixed-footprint check.** Every epoch measured on one area: land in any December 1988–2024, within D of Haimchar, outside neighbouring upazilas, connected to Haimchar.

| D | Footprint | Land 1994 → 1999 → 2024 | Corr. net | Corr. erosion | Corr. accretion |
|---|---|---|---|---|---|
| 500 m | 114.4 km² | 70.8 → 93.1 → 57.5 | 0.46 | -0.32 | 0.4 |
| 1000 m | 137.1 km² | 80.8 → 98.9 → 68.1 | 0.21 | -0.54 | 0.2 |
| 1500 m | 160.9 km² | 87.3 → 101.0 → 80.4 | -0.04 | -0.66 | -0.01 |
| 2000 m | 176.0 km² | 92.3 → 102.7 → 88.3 | -0.22 | -0.64 | -0.18 |
| 3000 m | 204.4 km² | 103.0 → 105.0 → 102.0 | -0.51 | -0.53 | -0.39 |

**Dry-season composites** (every clear Landsat scene Nov–Feb, majority vote per pixel; `scripts/haimchar_seasonal_composite.py`):

| Period | Their net | Our net | Their erosion | Our erosion | Their accretion | Our accretion |
|---|---|---|---|---|---|---|
| 1994-1999 | -0.7 | 23.7 | 33.4 | 4.3 | 32.7 | 27.9 |
| 1999-2004 | -2.7 | -6.9 | 31.0 | 13.3 | 28.8 | 6.4 |
| 2004-2009 | -9.6 | -5.6 | 31.2 | 15.6 | 21.6 | 10.0 |
| 2009-2014 | -12.2 | -4.1 | 40.0 | 9.9 | 27.0 | 5.8 |
| 2014-2019 | -11.2 | -4.9 | 38.8 | 11.0 | 27.6 | 6.0 |
| 2019-2024 | -5.0 | -15.5 | 35.0 | 20.0 | 30.0 | 4.5 |
| 1994-2024 | -41.3 | -13.4 | 67.0 | 34.3 | 26.0 | 20.8 |

Correlation over the 5-year periods: net 0.46, erosion -0.2, accretion 0.46.

## What it shows

Our land area inside the study area for every year, 1988–2026 (km²): 73 (1988), 73, 71, 73, 77, 80, 85 (1994), 60, 77, 99, 110 (1999), 110, 108, 109, 104, 99 (2004), 97, 105, 84*, 98, 96 (2009), 96, 55*, 81*, 91, 90 (2014), 91, 88, 88, 83, 84 (2019), 40*, 78, 74, 72, 72 (2024), 75, 71. (* = partly cloudy scene, coverage under 90%.)

- **1999–2024 agrees in total.** Land fell 110 → 72 km² in our masks and 126 → 86 km² in theirs: a net loss of 38 vs 41 km² (their boundary is larger, so absolute areas differ).
- **The timing within that period agrees only loosely.** Per 5-year period, net change correlates at 0.48 overall and poorly within 1999–2024. Their erosion and accretion areas (about 30 km² of each, every period) are about 3× ours, so their maps count much more land↔water swapping. That could be seasonal water or a different classification, and it can't be checked from the published table.

## The 1994–1999 disagreement (checked 5–6 Dec 2026)

- **Not bad masks.** Every early December scene agrees: 71–85 km² of land each year 1988–1994, then 99 (1997) and 110 (1999), all on Landsat 5 path 137/044. The one noisy scene (1995) is dropped by the flicker filter in `backtest_jamuna_long.read_scenes`. The Jamuna masks passed the same check (`jamuna-long-backtest.md`).
- **Not our boundary either.** Our original area is drawn around today's land, so a fixed footprint was tested (table above): land in any year, connected to Haimchar, within 0.5–3 km of it. At every size our masks still show land rising from 1994 to 1999. The closer the footprint follows Haimchar, the better the match (net-change correlation 0.46 at 500 m). Wider footprints pull in neighbouring chars that grew after 2010, and the match falls apart.
- **So the two datasets genuinely differ for 1994–1999.** In our masks, 21 km² of today's Haimchar turned from water to land in that period. Their table shows land flat (127 → 126 km²), with about 33 km² of both erosion and accretion. Their erosion and accretion run about 3× ours in every period, which points to a different classification method, not a boundary. An outside image was needed to say which is right; see the SPOT check below.
- **What to trust:** both agree on steady net loss from 1999 to 2024 (38 vs 41 km²). The 1994–1999 question is settled by the SPOT check below.

## Single images vs dry-season composites (6 Dec 2026)

Every clear Landsat scene from November to February was read for each epoch year (42 scenes), and Haimchar's land measured in each (`.data/research/haimchar_check/seasonal.json`).

- **Single images do wobble.** Within one dry season, land typically varies by 2–5 km² (2024: 12 scenes, 68–76 km²). Some seasons have a single outlier: November 1999 (96 km² while still draining after the monsoon, vs 107–111 later) and February 2010 (77 vs 93–99).
- **But that isn't what separates us from the study.** Rebuilt on majority-vote seasonal composites, our numbers barely move. Net change per period is within about 4 km² of the single-image results, and the 1994–1999 gain (+24 km²) remains. Our erosion and accretion are still about a third of theirs. Per-period timing still runs opposite to theirs for 1999–2024.
- **So our record is internally consistent,** and the disagreement comes from their method (classification, boundary or image choice), which can't be checked without their maps. On gross erosion, ours agrees with the independent REAL rates for the Lower Meghna (about 10–12 m a year); theirs implies several times that.
- **Decision:** the erosion backtests keep using one image per season with the flicker filter. The composites agree with it to within the noise, so a full rebuild isn't worth it. For per-period Haimchar numbers, use the composite table above.

## Independent check: SPOT World Heritage (6 Dec 2026)

Three cloud-free SPOT scenes covering all of Haimchar were taken from the CNES SPOT World Heritage archive (GEODES, non-commercial SWH licence) and processed with `scripts/spot_haimchar_check.py`. Each was georeferenced with its own location model, mapped for water at 20 m, aligned to Landsat, and measured on the same study area.

| SPOT scene | Satellite | Water index | Offset after alignment | Pixel agreement with Landsat | SPOT land | Landsat seasonal map, same dry season |
|---|---|---|---|---|---|---|
| 26 Nov 1993 | SPOT 3 | green–NIR | 54 m | 97.5% | 80.3 km² | 84.3 km² (1993–94) |
| 10 Mar 1994 | SPOT 3 | green–NIR | 284 m | 97.6% | 88.8 km² | 84.3 km² (1993–94) |
| 26 Dec 1998 | SPOT 4 | green–SWIR | 103 m | 96.2% | 101.0 km² | 103.5 km² (1998–99) |

- **SPOT agrees with our Landsat masks.** SPOT's two 1993–94 scenes average 84.6 km², the Landsat seasonal map 84.3 km². In December 1998, SPOT gives 101.0 km² and Landsat 103.5 km².
- **Haimchar did gain land in the late 1990s.** SPOT shows about +16 km² from the 1993–94 dry season to December 1998, on a different satellite and sensor, a different water index (SPOT 4 uses shortwave infrared) and 20 m pixels. The Mendeley table's flat 127 → 126 km² for 1994–1999 is not supported.
- **Verdict:** our record holds for 1994–1999 as well. Use our numbers for the whole 1988–2024 record. The Mendeley table agrees with us only on total net loss for 1999–2024.
- Processing note: these SWH Level 1A files store the bands as NIR, red, green (+ SWIR), although the metadata labels them XS1–XS3. This was checked against Landsat water and land and handled in the script.
