# Forecast log scorecard

Written by `scripts/score_forecast_log.py`. This scores forecasts the app actually issued, after the fact.
Unlike the backtests, nothing here could have been tuned on the outcome.

Updated 2026-12-06 16:57 UTC.

| Model | Pending | Partly scored | Scored | Unscorable |
|---|---|---|---|---|
| flood | 18 | 0 | 0 | 0 |
| canal_fill | 9 | 0 | 0 | 0 |
| erosion | 1 | 0 | 1 | 0 |

## Canal fill

Scored forecasts: 0. Mean error of the 1-year water-loss projection: None ha.

## Erosion

No erosion forecasts have reached their target dates yet.

Canal and erosion outcomes take months to a year to arrive, so those sections fill in slowly.
