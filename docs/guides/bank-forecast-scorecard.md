# Bank-forecast scorecard (frozen season forecasts)

*Written by `scripts/score_bank_forecasts.py`.* Each season the bank-risk strip forecasts are frozen in `.data/research/bank_forecast_log/issued_<season>.json` and scored here when the next season's masks exist. Same transects, same edge rule. Hindcasts (`--as-of`) are pipeline checks, not out-of-sample results.

## issued_2026.json (issued, issued for season 2026): pending, 0 of 1354 transects measurable

## hindcast_2025.json (hindcast, issued for season 2025): scored, 841 of 1248 transects measurable

| River | n | Forecast MAE | No-change MAE | Inside 90 % band | >50 m retreats | Risk Brier (base rate) |
|---|---:|---:|---:|---:|---:|---|
| all | 841 | 39.0 m | 37.9 m | 94.8 % | 17.5 % | – |
| jamuna | 332 | 58.5 m | 54.1 m | 95.5 % | 22.6 % | – |
| meghna | 310 | 28.1 m | 29.9 m | 93.9 % | 19.0 % | – |
| padma | 199 | 23.5 m | 23.5 m | 95.0 % | 6.5 % | – |
