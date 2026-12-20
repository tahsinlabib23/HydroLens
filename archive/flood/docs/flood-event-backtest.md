# Multi-Event Historical Flood Hindcast Backtest (1997–2024 LOYO)

*Generated: 2026-12-03T20:13:23.683330+00:00*

## Scope & Caveat

This replay evaluates `canalwatchai/flood_forecast.py`'s exact multi-driver scoring formula (`0.50 * discharge + 0.30 * rain/API + 0.20 * JRC/DEM`) across **10 historical Bangladesh windows** (5 documented flood events + 5 dry-season/ordinary monsoon controls) using **Leave-One-Year-Out (LOYO)** `1997–2024` GloFAS v4 river discharge (excluding each test event's year from the baseline) and causal Open-Meteo ERA5 precipitation.

> **Note:** This is a GloFAS v4 + ERA5 reanalysis hindcast replay, not an official BWDB/FFWC observed river-gauge verification.

## Summary Metrics

| Metric | Value |
|---|---:|
| Flood windows / Control windows | 5 / 5 |
| Empirical ROC-AUC | 1.0000 |
| Recall @ Warning (`>= 60`) | 100% |
| Recall @ Watch (`>= 35`) | 100% |
| False Alarm Rate @ Warning (`>= 60`) | 40% |
| False Alarm Rate @ Watch (`>= 35`) | 40% |
| Mean Flood vs Control Score | 92.5 vs 39.7 (+52.9) |

## Per-Window Results

| Event | Type | Site | Window | Peak Flow (m³/s) | LOYO 2-Yr Flood | Peak Score | Tier | Return Period |
|---|---|---|---|---:|---:|---:|---|---|
| 2004 Catastrophic Jamuna Flood | Flood (1) | Kazipur · Jamuna | 2004-07-10..2004-07-23 | 108,142 | 79,067 | **94.2** | `severe` | > 20-yr extreme flood level |
| 2017 Northern Bangladesh Mega-Flood | Flood (1) | Sariakandi · Jamuna | 2017-08-08..2017-08-21 | 96,382 | 79,432 | **93.3** | `severe` | 5–10 yr major flood level |
| 2019 Jamuna Monsoon Flood | Flood (1) | Kazipur · Jamuna | 2019-07-10..2019-07-23 | 100,461 | 79,067 | **94.2** | `severe` | 10–20 yr severe flood level |
| 2020 Protracted Jamuna Flood | Flood (1) | Sariakandi · Jamuna | 2020-07-10..2020-07-23 | 99,540 | 79,432 | **93.3** | `severe` | 10–20 yr severe flood level |
| 2022 Sylhet / Surma Catastrophic Flood | Flood (1) | Sunamganj · Surma Basin | 2022-06-12..2022-06-25 | 1,962 | 1,922 | **87.7** | `severe` | 2–5 yr bankfull flood level |
| 2018 Dry-Season Baseline (Kazipur) | Control (0) | Kazipur · Jamuna | 2018-02-05..2018-02-18 | 4,245 | 79,615 | **23.2** | `normal` | Below 2-yr flood level |
| 2021 Pre-Monsoon Dry Baseline (Sariakandi) | Control (0) | Sariakandi · Jamuna | 2021-03-01..2021-03-14 | 4,623 | 79,432 | **23.8** | `normal` | Below 2-yr flood level |
| 2023 Dry-Season Baseline (Sunamganj) | Control (0) | Sunamganj · Surma Basin | 2023-02-10..2023-02-23 | 171 | 1,962 | **12.7** | `normal` | Below 2-yr flood level |
| 2023 Lower-Monsoon Ordinary Control (Kazipur) | Control (0) | Kazipur · Jamuna | 2023-07-15..2023-07-28 | 65,162 | 79,615 | **74.8** | `warning` | Below 2-yr flood level |
| 2018 Ordinary Monsoon Control (Sariakandi) | Control (0) | Sariakandi · Jamuna | 2018-07-10..2018-07-23 | 50,465 | 79,432 | **63.9** | `warning` | Below 2-yr flood level |
