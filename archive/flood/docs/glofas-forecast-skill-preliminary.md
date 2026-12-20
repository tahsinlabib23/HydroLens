> **Preliminary (5 Dec 2026).** Only the control run (no ensemble) for 2004, 2007 and 2020 had downloaded, so probabilities are 0/1 and n is small. Rerun when the reforecast download finishes.

# GloFAS 14-day forecast skill (Jamuna pilots)

*Generated 2026-12-05T17:23:35.914641+00:00 by `scripts/evaluate_glofas_forecast_skill.py`.*

107 initialisation dates (2004-06-01 to 2020-07-31) from 6 files. Event: discharge ≥ the site's 2-year flood (RP2), RP2 recomputed without the initialisation year. Truth is GloFAS v4 reanalysis at the same cell, so this is model-vs-model verification, not gauge verification.

## Sariakandi

Forecast cell 24.975, 89.625 (lead-1 median |log error| vs reanalysis 0.0314).

| Lead (days) | Events / n | AUC | Brier skill | Hit rate @ p≥0.5 | FAR @ p≥0.5 | Best CSI (p) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 12 / 107 | 0.911 | 0.739 | 0.833 | 0.091 | 0.769 (0.1) |
| 2 | 12 / 107 | 0.859 | 0.466 | 0.75 | 0.25 | 0.6 (0.1) |
| 3 | 13 / 107 | 0.879 | 0.668 | 0.769 | 0.091 | 0.714 (0.1) |
| 4 | 11 / 107 | 0.883 | 0.34 | 0.818 | 0.357 | 0.562 (0.1) |
| 5 | 13 / 107 | 0.836 | 0.502 | 0.692 | 0.182 | 0.6 (0.1) |
| 6 | 11 / 107 | 0.838 | 0.245 | 0.727 | 0.385 | 0.5 (0.1) |
| 7 | 12 / 107 | 0.771 | 0.199 | 0.583 | 0.364 | 0.438 (0.1) |
| 8 | 12 / 107 | 0.796 | 0.044 | 0.667 | 0.467 | 0.421 (0.1) |
| 9 | 12 / 107 | 0.833 | 0.021 | 0.75 | 0.471 | 0.45 (0.1) |
| 10 | 13 / 107 | 0.837 | 0.003 | 0.769 | 0.474 | 0.455 (0.1) |
| 11 | 11 / 107 | 0.806 | -0.321 | 0.727 | 0.579 | 0.364 (0.1) |
| 12 | 12 / 107 | 0.661 | -0.424 | 0.417 | 0.643 | 0.238 (0.1) |
| 13 | 10 / 107 | 0.609 | -0.54 | 0.3 | 0.727 | 0.167 (0.1) |
| 14 | 10 / 107 | 0.509 | -0.737 | 0.1 | 0.889 | 0.056 (0.1) |

Bias-corrected thresholds (RP2 × LOYO median forecast/reanalysis ratio). Raw-threshold scores are in the JSON.

Any day within L days, GloFAS ensemble vs the statistical outlook (same dates):

| Window | GloFAS AUC | Outlook AUC | Average AUC | GloFAS Brier skill | Outlook Brier skill | Average Brier skill |
|---|---:|---:|---:|---:|---:|---:|
| 1d | 0.911 | 0.996 | 0.996 | 0.718 | 0.763 | 0.796 |
| 3d | 0.883 | 0.927 | 0.949 | 0.666 | 0.495 | 0.653 |
| 7d | 0.911 | 0.893 | 0.959 | 0.758 | 0.32 | 0.662 |

## Kazipur

Forecast cell 24.675, 89.675 (lead-1 median |log error| vs reanalysis 0.0354).

| Lead (days) | Events / n | AUC | Brier skill | Hit rate @ p≥0.5 | FAR @ p≥0.5 | Best CSI (p) |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 13 / 107 | 0.923 | 0.839 | 0.846 | 0.0 | 0.846 (0.1) |
| 2 | 11 / 107 | 0.893 | 0.535 | 0.818 | 0.25 | 0.643 (0.1) |
| 3 | 13 / 107 | 0.923 | 0.839 | 0.846 | 0.0 | 0.846 (0.1) |
| 4 | 12 / 107 | 0.896 | 0.481 | 0.833 | 0.286 | 0.625 (0.1) |
| 5 | 12 / 107 | 0.859 | 0.481 | 0.75 | 0.25 | 0.6 (0.1) |
| 6 | 12 / 107 | 0.854 | 0.394 | 0.75 | 0.308 | 0.562 (0.1) |
| 7 | 11 / 107 | 0.792 | 0.162 | 0.636 | 0.417 | 0.438 (0.1) |
| 8 | 13 / 107 | 0.814 | 0.195 | 0.692 | 0.4 | 0.474 (0.1) |
| 9 | 11 / 107 | 0.862 | -0.024 | 0.818 | 0.5 | 0.45 (0.1) |
| 10 | 13 / 107 | 0.881 | 0.195 | 0.846 | 0.421 | 0.524 (0.1) |
| 11 | 12 / 107 | 0.864 | -0.038 | 0.833 | 0.5 | 0.455 (0.1) |
| 12 | 11 / 107 | 0.675 | -0.489 | 0.455 | 0.667 | 0.238 (0.1) |
| 13 | 11 / 107 | 0.595 | -0.489 | 0.273 | 0.727 | 0.158 (0.1) |
| 14 | 9 / 107 | 0.515 | -0.727 | 0.111 | 0.889 | 0.059 (0.1) |

Bias-corrected thresholds (RP2 × LOYO median forecast/reanalysis ratio). Raw-threshold scores are in the JSON.

Any day within L days, GloFAS ensemble vs the statistical outlook (same dates):

| Window | GloFAS AUC | Outlook AUC | Average AUC | GloFAS Brier skill | Outlook Brier skill | Average Brier skill |
|---|---:|---:|---:|---:|---:|---:|
| 1d | 0.923 | 0.996 | 0.998 | 0.825 | 0.734 | 0.83 |
| 3d | 0.941 | 0.962 | 0.982 | 0.86 | 0.587 | 0.798 |
| 7d | 0.979 | 0.915 | 0.991 | 0.946 | 0.419 | 0.818 |

## What changed in the app

Skill falls off after day 11 at both pilots (AUC 0.51–0.68 and negative Brier skill on days 12–14). The 14-day forecast now labels each day's confidence (days 1–7 higher, 8–11 moderate, 12–14 low), and the summary says when the peak falls on a low-confidence day.
