# Daily flood-model evaluation (1997–2024, leave-one-year-out)

*Generated 2026-12-03T21:30:59.536773+00:00 by `scripts/evaluate_flood_daily.py`.*

GloFAS v4 reanalysis discharge and ERA5 rainfall at Sariakandi · Jamuna, Kazipur · Jamuna, Sunamganj · Surma. 30,570 issue days. The event is discharge ≥ the site's 2-year flood (RP2), with RP2 recomputed without the test year.
This is reanalysis-vs-reanalysis, not BWDB/FFWC gauge verification.

## 1. Are the current score tiers calibrated? (same day, discharge known)

Monsoon days (Jun–Oct): 12,852; days at or above RP2: 354.

| Tier | Monsoon days | Share with flow ≥ RP2 |
|---|---:|---:|
| normal | 90 | 0.0% |
| watch | 3,408 | 0.0% |
| warning | 6,617 | 0.0% |
| severe | 2,737 | 12.9% |

Score ≥ 60 vs RP2 exceedance: hit rate 1.0, false-alarm ratio 0.962, CSI 0.038.

## 2. Forecasting exceedance from today's state (no future information)

| Lead | Season | Event rate | AUC logistic v1 | AUC persistence | AUC current score | Brier skill v1 | Onset AUC v1 | Onset AUC current |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1d | monsoon | 0.028 | 0.995 | 0.993 | 0.977 | 0.691 | 0.987 | 0.956 |
| 1d | all_days | 0.012 | 0.998 | 0.997 | 0.99 | 0.692 | 0.994 | 0.981 |
| 3d | monsoon | 0.039 | 0.965 | 0.96 | 0.939 | 0.501 | 0.928 | 0.887 |
| 3d | all_days | 0.017 | 0.985 | 0.983 | 0.973 | 0.498 | 0.969 | 0.95 |
| 7d | monsoon | 0.061 | 0.908 | 0.908 | 0.891 | 0.346 | 0.86 | 0.841 |
| 7d | all_days | 0.026 | 0.959 | 0.958 | 0.951 | 0.353 | 0.937 | 0.928 |

*Onset* = issue days when the river is still below RP2 (the hard, useful cases).

Contingency at p ≥ 0.5 vs current score ≥ 60 (monsoon):

| Lead | v1 hit rate | v1 FAR | v1 CSI | current hit rate | current FAR | current CSI |
|---|---:|---:|---:|---:|---:|---:|
| 1d | 0.658 | 0.1 | 0.613 | 1.0 | 0.962 | 0.038 |
| 3d | 0.474 | 0.134 | 0.442 | 0.996 | 0.946 | 0.054 |
| 7d | 0.297 | 0.14 | 0.284 | 0.983 | 0.917 | 0.083 |

Coefficients: `.data/models/flood_exceedance_v1.json`.
