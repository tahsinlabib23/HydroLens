# Jamuna flood and erosion forecast evaluation

The dashboard links to the public evidence report at `/forecast-skill`. Start with Sariakandi and Kazipur. The release records the July 2020 flood, measured erosion errors, and whether forecast skill can be scored. The dated future erosion trial remains separate.

## Replay the July 2020 flood

FFWC reports the July 17 station peaks and the danger levels used that year. The radar clip series compares May 26 with July 13 and 25 on the same grid, same ascending Sentinel-1 orbit, and same jointly observed pixels. The measured areas include seasonal change around the river. An independent map or a field observation is needed to check local flood boundaries.

```powershell
.\.venv\Scripts\python.exe scripts/cache_jamuna_flood_replay.py
.\.venv\Scripts\python.exe scripts/build_jamuna_skill_report.py
```

The cache uses the existing backtest grids and the build reads the historical erosion outcome scores. A clean setup needs the optical reference grids and the [bankline evaluation outputs](jamuna-bankline-backtest.md) first. The renderer uses the project's Pillow dependency.

### Compare with the ICIMOD July 2020 flood footprint

The [ICIMOD catalog](https://rds.icimod.org/metadata/957ad7d2-22a5-4ca2-ae18-c2d949ab1c5f) lists the dataset under CC BY 4.0. The download page requires sign-in. Use the GIS layer from the download. The public catalog thumbnail does not have the georeferencing and class metadata needed for this comparison.

Extract the confirmed flood layer from the archive. For a shapefile, keep its companion files together. If the product separates countries, use the Bangladesh layer. If the product gives flooded and nonflooded polygons in one layer, export just the documented flood polygons as WGS84 GeoJSON before running the comparison.

```powershell
.\.venv\Scripts\python.exe scripts/compare_icimod_jamuna_flood.py path\to\flood_extent.shp
```

For a GeoTIFF, use the same command with the TIFF path and `--flood-code` set to the flooded pixel value documented with the product. The script writes overlap PNGs, georeferenced GeoTIFFs and `comparison.json` under `.data/research/icimod_jamuna_comparison/`. It compares each July pass and their combined footprint with the ICIMOD layer. Record the acquisition dates and any coverage limits supplied by ICIMOD when interpreting agreement. Neither a missing polygon nor a disagreement across dates counts as a forecast false alarm.

The downloaded archive contains a regional GeoTIFF with numeric classes and no named legend. Code 2 is the provisional flood class in the first comparison because it mostly falls on areas newly wet in July in both pilots. Code 3 mostly falls on water already detected in May. These observations came from the HydroLens masks, so the resulting overlap is a descriptive check rather than independent validation of the class interpretation.

```powershell
.\.venv\Scripts\python.exe scripts/clip_icimod_bangladesh.py 'path\to\downloaded.zip'
.\.venv\Scripts\python.exe scripts/compare_icimod_jamuna_flood.py .data/reference/icimod_july_2020/icimod_july_2020_bangladesh.tif --flood-code 2 --class-note 'Provisional code 2 interpretation based on HydroLens before-and-during masks.'
.\.venv\Scripts\python.exe scripts/build_jamuna_skill_report.py --icimod-comparison .data/research/icimod_jamuna_comparison/comparison.json
```

## Score archived flood forecasts

The first public report has no paired historical HydroLens forecast and gauge observations. Use the evaluator when authorized records can be matched for the selected reach and station. Use one consistent station datum and one confirmed danger-level definition over the evaluation interval. Split the interval if either changed. Archive the issue-level prediction and inputs before the outcome is known. Compare HydroLens against a simple baseline using the same schedule and observations. Keep a whole monsoon separate from any threshold tuning.

| CSV | Required columns |
| --- | --- |
| `forecasts.csv` | `pilot,station_id,datum,issued_at,latest_input_at,valid_at,lead_hours,predicts_exceedance` |
| `observations.csv` | `pilot,station_id,datum,observed_at,water_level_m` |
| `schedule.csv` | `pilot,issued_at`, including scheduled issues with missing forecasts |
| `stations.csv` | `pilot,station_id,datum,danger_level_m` |

Use ISO 8601 timestamps with offsets. Issue-time leads are exactly 24, 48, and 72 hours. The prediction is `1` for a forecast above the applicable station danger level and `0` otherwise. The evaluator refuses post-issue inputs, duplicate rows, and datum mismatches. Track model version and source permissions with the archive. A late or backfilled observation is usable as verification only after its quality is checked.

```powershell
.\.venv\Scripts\python.exe scripts/evaluate_jamuna_flood_skill.py --forecasts forecasts.csv --observations observations.csv --schedule schedule.csv --stations stations.csv --output flood-skill.json
```

After checking those results and their release permissions, pass `--flood-scores flood-skill.json --as-of YYYY-MM-DD` to the report builder. That publishes aggregate results with the evaluation coverage; it does not embed the station or forecast CSVs.

Counts apply to forecast valid times at each station and lead. A miss is an observed exceedance predicted below threshold. An alarm is false when the forecast predicts an exceedance and the station remains at or below the danger level. A missing run stays visible in coverage. A longer flood spell can contribute several valid times, so report independent flood spells and onset lead times separately before using these scores to support public warnings.

Expand to a new reach only after local verification includes both flood and ordinary conditions and shows how the forecasts compare to the baseline. Confirm the reach, gauge, and danger level separately. Use official FFWC bulletins for public warning messages.
