# Jamuna bankline backtest

This benchmark measures satellite water edges along candidate west-bank transects in Sariakandi and Kazipur. It runs locally with the existing Sentinel-2 seasonal masks and does not call external services.

## Run it

From the project root in PowerShell:

```powershell
.\.venv\Scripts\python.exe scripts/backtest_jamuna_banklines.py --region-id sariakandi --region-id kazipur
```

Use `--input-dir` to point to a different copy of the seasonal cache. Use `--output-dir` to keep runs in separate directories. The default output is `.data/research/jamuna_banklines/<region>/`.

| Output | Use |
| --- | --- |
| `observations.csv` | Review each scene and transect, including missing pixels and ambiguous edges. A higher position is farther west, in the landward direction along the transect. |
| `transects.geojson` and `bank_edges.geojson` | Overlay the fixed lines and dated edge points on imagery in QGIS. |
| `backtest.csv` | Inspect the two predictions, their input dates, the later observed position, and any reason the case could not be scored. |
| `summary.json` | Read the scene IDs and raster hashes, data availability, and mean absolute error and bias by season and reach block. |

## Method

- The script searches the 2022 post-monsoon image for west-facing edges of broad water bands at approximately 250 m north–south spacing. This fixes the transects before the 2023–2026 verification period. The westmost eligible water band can be a side channel, so review these lines on imagery before using them as bank labels.
- Each instance needs complete observations and one water-to-land crossing on its fixed transect. Multiple crossings and edges outside the transect are recorded as unmeasurable.
- For each December 15 target, the no-change baseline uses the previous post-monsoon position. The trend baseline extends that position using the median slope between pairs of historical measurements. It requires at least three measurements spanning roughly two years or more. The two baselines are compared on identical cases with a usable observed edge in the target season.
- An image within 45 days of the target provides the approximate verification date. Differences in river stage can move the water edge over an intact bank. Where available, the next post-monsoon image can support a large apparent retreat, but this retrospective flag is never used in the prediction.

The check is exploratory. Closely spaced transects are correlated, and the benchmark reports coverage so the scored cases can be judged alongside the excluded ones. Use stage-matched images and independently reviewed banklines to validate land loss. Keep new seasons or an additional reach for a fresh evaluation before selecting a production model.

## Review the forecast cases with radar and river heights

The review keeps the original predictions and transects fixed. Sentinel-1 water masks use ascending orbit 114 from [Planetary Computer](https://planetarycomputer.microsoft.com/dataset/group/sentinel-1) and the project's VV/VH thresholds. An independent nearby image must corroborate a radar edge before it fills an optical gap. The Sentinel-2 clips use the project's cloud screen and MNDWI threshold.

The [NASA SWOT RiverSP product](https://podaac.jpl.nasa.gov/dataset/SWOT_L2_HR_RiverSP_reach_D) provides reach-average satellite heights. The review compares distinct observations on the same reach within one day of each image. Heights must agree within 0.30 m after allowing for reported uncertainty. Where there is no nearby height pair, the exploratory comparison uses radar water extent outside the transect's surrounding reach. It requires at least 85% shared coverage and treats a relative difference of up to 8% as comparable. This extent can also change through channel migration or classification errors. It cannot establish equal river height. With confirmed daily gauge values, pass `--gauge-dir` containing one `<region>.csv` of `date,level_m` on a consistent datum per pilot.

- **Permanent land loss candidate** requires an apparent retreat of at least 30 m, a corroborating image, and a later landward edge 60–400 days on at comparable or lower water, with no observed return to the original position.
- **Temporary flooding candidate** requires an apparent retreat at higher water, a corroborating image, and a later return toward the original bank at comparable or lower water.
- **No material change** means corroborated movement under 30 m at comparable water. **Unclear** covers missing measurements, conflicting imagery, and changes without enough evidence. These are provisional water-edge labels. Physical land loss still needs reference banklines or field checks.

To reproduce the December 3, 2026 run from the project root, first run the baseline above, then:

```powershell
.\.venv\Scripts\python.exe scripts/cache_jamuna_review_radar.py --region-id sariakandi --region-id kazipur --available-through 2026-12-03
.\.venv\Scripts\python.exe scripts/cache_jamuna_swot_heights.py --region-id sariakandi --region-id kazipur --available-through 2026-12-03
.\.venv\Scripts\python.exe scripts/cache_jamuna_stage_optical.py --region-id kazipur --height-date 2023-11-20 --height-date 2023-12-11 --height-date 2023-12-31 --height-date 2024-11-29 --height-date 2024-12-20 --height-date 2025-01-10 --height-date 2025-12-10 --height-date 2026-11-09
.\.venv\Scripts\python.exe scripts/review_jamuna_bank_changes.py --region-id sariakandi --region-id kazipur
```

Results are written under `.data/research/jamuna_bankline_review/<region>/`. The case CSV keeps the original and reviewed verification dates, source images, label, and reason. The summary scores both original predictors against the same eligible reviewed outcomes. The separate `swot_matched_edges.csv` compares optical edges on similar-height dates even if those dates cannot verify a frozen forecast. A similar-height pair may still show different land–water classification, and does not establish erosion by itself.

## Recover starting bank positions and compare a slower trend

With the baseline, radar, SWOT, and stage-matched optical caches in place, run:

```powershell
.\.venv\Scripts\python.exe scripts/cache_jamuna_issue_optical.py --region-id sariakandi --region-id kazipur --issue-year 2023 --issue-year 2024 --issue-year 2025
.\.venv\Scripts\python.exe scripts/backtest_jamuna_issue_recovery.py --region-id sariakandi --region-id kazipur
```

For a December 15 target the next year, the replay freezes inputs at December 31 of the prior year. It can use an original optical scene, a corroborated alternate optical or radar edge, or a same-line extension where the original corridor is completely observed dry land and the longer line has one unambiguous crossing into a broad water band. Alternate edges require another image within 2–26 days at approximately comparable water with an edge within 30 m. Both images and the water-level evidence used for the starting edge must come from before or on the cutoff. Sentinel-2 product dates are checked from the product identifiers. The historical replay checks radar acquisition dates because the exact original catalog publication timestamps were unavailable.

The [visually traced sample](jamuna-bank-trace-sample.csv) contains approximate pixel coordinates of the outer west bank on several optical masks. Only mismatches on the December 2022 reference image can exclude a transect from scoring. Later traces and the Kazipur similar-height comparison are outcome audits. The rest of the transects still need independent verification of river branch identity. The sample lines are approximate and have no survey or cadastral status.

The three predictors share the same start and verification case. The slower model applies half the median historical slope. Reports list 2025 and 2026 as the held-out target seasons and blocks 01 and 04 as the reserved reach groups. Each model can use that transect's own prior history. These groups keep outcome reporting separate from model choice and do not test transfer to a reach with no history. The original verification scene pool remains fixed, so extra issue images cannot improve scores by changing the target evidence.

Find the results under `.data/research/jamuna_issue_backfill/<region>/`. The folder contains `backfilled_cases.csv` with timing and exclusions, `summary.json` with coverage and error, and the manual trace GeoJSON and comparison tables. Check sample counts by year and block before interpreting an average error.

## Verify forecast outcomes against repeated images

```powershell
.\.venv\Scripts\python.exe scripts/cache_jamuna_outcome_optical.py --region-id sariakandi --region-id kazipur --available-through 2026-12-03
.\.venv\Scripts\python.exe scripts/verify_jamuna_forecast_outcomes.py --region-id sariakandi --region-id kazipur --available-through 2026-12-03
```

The outcome check reads the frozen predictions from the issue backfill. It requires two images 3–24 days apart within 24 days of the target. At least one must be optical. Their edges must agree within 30 m, and both scenes must be at approximately comparable water to the starting image. SWOT is used where both dates have nearby reliable heights. Radar or optical water extent outside the local reach provides an indirect comparison elsewhere. When both extent checks are available and disagree, the case is rejected. Targets later than the requested cutoff are pending.

The [visual review log](jamuna-outcome-visual-review.csv) records whether the starting and repeat images show the same outer edge for each scored case. The decision is tied to those exact scene IDs and does not carry over if the verifier selects a different image. Cases that follow a side channel, have an ambiguous starting edge, or have no visual decision are excluded from the outer-bank scores. Review images are visualizations of classification masks. They support identifying the observed edge and do not replace survey observations or prove permanent loss.

See `.data/research/jamuna_verified_outcomes/<region>/outcomes.csv` for source dates and excluded cases, `verified_edges.geojson` for the observed positions, and `summary.json` for scores with and without the visual branch check.

## December 15, 2026 forecast trial

The saved snapshot in `.data/research/jamuna_december_trial/2026-12-15/` was created December 3, 2026, from the existing replay with its December 31, 2025 input cutoff. The manifest records the file hashes, historical benchmark hashes, and usable forecast counts. The snapshot command refuses to overwrite an existing snapshot or to create one after the local target date.

After December 15, refresh the review imagery and run the verifier on that snapshot. Use the latest actual image date available, up to the end of the scoring window on January 8, 2027.

```powershell
$cwThrough = (Get-Date).ToString('yyyy-MM-dd')
$cwSnapshot = '.data/research/jamuna_december_trial/2026-12-15'
.\.venv\Scripts\python.exe scripts/cache_jamuna_outcome_optical.py --region-id sariakandi --region-id kazipur --available-through $cwThrough
.\.venv\Scripts\python.exe scripts/cache_jamuna_review_radar.py --region-id sariakandi --region-id kazipur --available-through $cwThrough
.\.venv\Scripts\python.exe scripts/cache_jamuna_swot_heights.py --region-id sariakandi --region-id kazipur --available-through $cwThrough
.\.venv\Scripts\python.exe scripts/verify_jamuna_forecast_outcomes.py --region-id sariakandi --region-id kazipur --available-through $cwThrough --snapshot-dir $cwSnapshot
```

The trial verifier checks snapshot hashes and requires two images acquired after the target date. It writes its results under the snapshot's `verification/` folder. Review the source image pairs for the same outer edge before reporting main-bank forecast scores. Missing or ambiguous edges remain unscored.

Additional hand traces on a separate stretch in each pilot are saved in [the historical trace sample](jamuna-additional-historical-traces.csv); the matching overlays and comparisons are under `.data/research/jamuna_december_trial/historical/`. These traces do not enter the frozen forecasts.

## App model check (2026-12-04)

The app's previous bank forecast (weighted ridge + damped Holt ensemble, `bank_forecast._ensemble_predict`, annual mode) was added to the issue backfill as `app_ensemble` and scored on the same verified outcomes. It needs at least four seasonal edges, so it runs on a subset; baselines are shown on that same subset. Outputs: `.data/research/jamuna_issue_backfill_v2/` and `.data/research/jamuna_verified_outcomes_v2/` (the original folders and the December trial snapshot are unchanged; baseline scores reproduce exactly).

| Pilot | Subset cases | No change | Trend | Half-trend | App ensemble |
|---|---:|---:|---:|---:|---:|
| Sariakandi | 3 | 66.1 m | 36.4 m | 48.0 m | 55.0 m |
| Kazipur | 6 | 8.7 m | 12.0 m | 8.6 m | 22.4 m |

The ensemble lost to half-trend at both pilots, so the app now forecasts with half-trend (last edge + 0.5 × median pairwise rate over the last five years, preferring Sentinel-2 seasonal edges). The ensemble is still reported in the API response for comparison. The unfitted monsoon/soil multiplier was removed from the forecast and is shown as context only. Nine cases is a very small sample; re-check after the December 15 trial.

```powershell
cd scripts
..\.venv\Scripts\python.exe backtest_jamuna_issue_recovery.py --region-id sariakandi --region-id kazipur --output-dir ..\.data\research\jamuna_issue_backfill_v2
..\.venv\Scripts\python.exe verify_jamuna_forecast_outcomes.py --region-id sariakandi --region-id kazipur --available-through 2026-12-03 --predictions-dir ..\.data\research\jamuna_issue_backfill_v2 --output-dir ..\.data\research\jamuna_verified_outcomes_v2
```
