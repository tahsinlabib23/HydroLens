# Forecast log scorecard

Written by `scripts/score_forecast_log.py`. This scores forecasts the app actually issued, after the fact.
Unlike the backtests, nothing here could have been tuned on the outcome.

Updated 2026-12-20 03:04 UTC.

| Model | Pending | Partly scored | Scored | Unscorable |
|---|---|---|---|---|
| flood | 19 | 41 | 7 | 0 |
| canal_fill | 32 | 0 | 0 | 0 |
| erosion | 53 | 1 | 3 | 0 |

## Flood (against later GloFAS discharge, not gauges)

| Lead day | Days | 2-yr events | Mean forecast chance | Event rate | Brier | Median error (m³/s) | Issued trigger hits / false alarms / misses |
|---|---|---|---|---|---|---|---|
| 0 | 48 | 0 | 0.0% | 0.0% | 0.0 | 0.0 | 0 / 0 / 0 |
| 1 | 46 | 0 | 0.0% | 0.0% | 0.0 | 0.0 | 0 / 0 / 0 |
| 2 | 42 | 0 | 0.0% | 0.0% | 0.0 | 13.0 | 0 / 0 / 0 |
| 3 | 42 | 0 | 0.0% | 0.0% | 0.0 | 17.0 | 0 / 0 / 0 |
| 4 | 42 | 0 | 0.0% | 0.0% | 0.0 | 56.0 | 0 / 0 / 0 |
| 5 | 42 | 0 | 0.0% | 0.0% | 0.0 | 56.0 | 0 / 0 / 0 |
| 6 | 41 | 0 | 0.0% | 0.0% | 0.0 | 56.0 | 0 / 0 / 0 |
| 7 | 29 | 0 | 0.0% | 0.0% | 0.0 | 56.0 | 0 / 0 / 0 |
| 8 | 29 | 0 | 0.0% | 0.0% | 0.0 | 56.0 | 0 / 0 / 0 |
| 9 | 29 | 0 | 0.0% | 0.0% | 0.0 | 55.0 | 0 / 0 / 0 |
| 10 | 18 | 0 | 0.0% | 0.0% | 0.0 | 54.0 | 0 / 0 / 0 |
| 11 | 18 | 0 | 0.0% | 0.0% | 0.0 | 54.0 | 0 / 0 / 0 |
| 12 | 8 | 0 | 0.0% | 0.0% | 0.0 | 50.0 | 0 / 0 / 0 |

## Canal fill

Scored forecasts: 0. Mean error of the 1-year water-loss projection: None ha.

## Erosion

No erosion forecasts have reached their target dates yet.

Canal and erosion outcomes take months to a year to arrive, so those sections fill in slowly.
