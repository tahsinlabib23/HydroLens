# Forecast log scorecard

Written by `scripts/score_forecast_log.py`. This scores forecasts the app actually issued, after the fact.
Unlike the backtests, nothing here could have been tuned on the outcome.

Updated 2026-12-11 03:01 UTC.

| Model | Pending | Partly scored | Scored | Unscorable |
|---|---|---|---|---|
| flood | 11 | 29 | 0 | 0 |
| canal_fill | 18 | 0 | 0 | 0 |
| erosion | 1 | 0 | 1 | 0 |

## Flood (against later GloFAS discharge, not gauges)

| Lead day | Days | 2-yr events | Mean forecast chance | Event rate | Brier | Median error (m³/s) | Warning hits / false alarms / misses |
|---|---|---|---|---|---|---|---|
| 0 | 29 | 0 | 0.0% | 0.0% | 0.0 | 0.0 | 0 / 0 / 0 |
| 1 | 18 | 0 | 0.0% | 0.0% | 0.0 | 0.0 | 0 / 0 / 0 |
| 2 | 18 | 0 | 0.0% | 0.0% | 0.0 | 0.0 | 0 / 0 / 0 |
| 3 | 8 | 0 | 0.0% | 0.0% | 0.0 | 0.0 | 0 / 0 / 0 |

## Canal fill

Scored forecasts: 0. Mean error of the 1-year water-loss projection: None ha.

## Erosion

No erosion forecasts have reached their target dates yet.

Canal and erosion outcomes take months to a year to arrive, so those sections fill in slowly.
