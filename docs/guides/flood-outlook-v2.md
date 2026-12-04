# Flood statistical outlook v2

*Generated 2026-12-04T10:37:39.263558+00:00 by `scripts/evaluate_flood_outlook_v2.py`.*

71,330 issue days, 1997–2024, sites: Sariakandi · Jamuna, Kazipur · Jamuna, Sunamganj · Surma, Hardinge Bridge · Ganges, Dalia · Teesta, Goalundo · Padma, Bhairab · Meghna. Event: GloFAS discharge reaches the site's 2-year flood within L days. Leave-one-year-out throughout; monsoon (Jun–Oct) scores. Reanalysis-vs-reanalysis, not gauge verification.

## Core sites (Jamuna, Surma): v1 vs v2 (far-upstream India inputs) vs v2 calibrated

| Lead | Model | AUC | Brier skill | Onset AUC | Best CSI (p) |
|---|---|---:|---:|---:|---:|
| 1d | v1 | 0.995 | 0.691 | 0.987 | 0.689 (0.4) |
| 1d | v2 | 0.995 | 0.688 | 0.987 | 0.68 (0.3) |
| 1d | v2 calibrated | 0.995 | 0.696 | 0.987 | 0.67 (0.3) |
| 3d | v1 | 0.965 | 0.501 | 0.928 | 0.524 (0.35) |
| 3d | v2 | 0.966 | 0.5 | 0.931 | 0.51 (0.3) |
| 3d | v2 calibrated | 0.965 | 0.497 | 0.929 | 0.508 (0.4) |
| 7d | v1 | 0.908 | 0.346 | 0.86 | 0.37 (0.35) |
| 7d | v2 | 0.909 | 0.343 | 0.862 | 0.378 (0.35) |
| 7d | v2 calibrated | 0.906 | 0.336 | 0.858 | 0.369 (0.35) |

Reliability of v2 calibrated (monsoon, 7-day):

| Forecast bin | n | Mean forecast | Observed |
|---|---:|---:|---:|
| 0.00-0.05 | 9513 | 0.009 | 0.012 |
| 0.05-0.20 | 2149 | 0.107 | 0.096 |
| 0.20-0.40 | 762 | 0.284 | 0.21 |
| 0.40-0.60 | 266 | 0.486 | 0.62 |
| 0.60-0.80 | 117 | 0.693 | 0.855 |
| 0.80-1.00 | 45 | 0.861 | 0.956 |

## All seven sites

| Lead | AUC (pooled LOYO, calibrated) | Brier skill | Onset AUC |
|---|---:|---:|---:|
| 1d | 0.996 | 0.76 | 0.983 |
| 3d | 0.974 | 0.588 | 0.931 |
| 7d | 0.93 | 0.427 | 0.876 |

### Unseen river test (leave one site out, raw v2)

| Site | Lead | AUC | Brier skill | Onset AUC | Event rate |
|---|---|---:|---:|---:|---:|
| Bhairab · Meghna | 1d | 0.99 | 0.683 | 0.927 | 0.0983 |
| Dalia · Teesta | 1d | 0.994 | 0.4 | 0.989 | 0.0093 |
| Goalundo · Padma | 1d | 0.988 | 0.573 | 0.959 | 0.0247 |
| Hardinge Bridge · Ganges | 1d | 0.999 | 0.74 | 0.996 | 0.0378 |
| Kazipur · Jamuna | 1d | 0.998 | 0.719 | 0.996 | 0.0175 |
| Sariakandi · Jamuna | 1d | 0.998 | 0.723 | 0.996 | 0.0175 |
| Sunamganj · Surma | 1d | 0.988 | 0.651 | 0.946 | 0.0476 |
| Bhairab · Meghna | 3d | 0.974 | 0.616 | 0.886 | 0.1123 |
| Dalia · Teesta | 3d | 0.957 | 0.184 | 0.934 | 0.0161 |
| Goalundo · Padma | 3d | 0.963 | 0.495 | 0.918 | 0.0345 |
| Hardinge Bridge · Ganges | 3d | 0.995 | 0.625 | 0.986 | 0.0476 |
| Kazipur · Jamuna | 3d | 0.974 | 0.499 | 0.956 | 0.0275 |
| Sariakandi · Jamuna | 3d | 0.971 | 0.496 | 0.952 | 0.028 |
| Sunamganj · Surma | 3d | 0.942 | 0.422 | 0.853 | 0.0626 |
| Bhairab · Meghna | 7d | 0.946 | 0.523 | 0.849 | 0.1373 |
| Dalia · Teesta | 7d | 0.91 | 0.128 | 0.89 | 0.0292 |
| Goalundo · Padma | 7d | 0.918 | 0.372 | 0.871 | 0.0523 |
| Hardinge Bridge · Ganges | 7d | 0.974 | 0.469 | 0.953 | 0.0672 |
| Kazipur · Jamuna | 7d | 0.923 | 0.324 | 0.897 | 0.0462 |
| Sariakandi · Jamuna | 7d | 0.922 | 0.322 | 0.898 | 0.0479 |
| Sunamganj · Surma | 7d | 0.887 | 0.284 | 0.802 | 0.0896 |

Production coefficients: `.data/models/flood_exceedance_v2.json`.
## Conclusions (2026-12-04)

- **Far-upstream inputs did not help.** In GloFAS the Brahmaputra at Pandu leads Sariakandi by only about one day (peak lag correlation of daily changes 0.85 at 1 day), which Bahadurabad already captures; v2 matches v1 within ±0.01 AUC at every lead.
- **Recalibration did not help.** v1 probabilities were already close to calibrated overall; Platt scaling changed Brier skill by less than 0.01.
- **More rivers did help coverage.** Trained without a river and tested on it, the model still reaches 7-day AUC 0.89–0.97 with positive Brier skill everywhere (weakest: Teesta, a small flashy river). The production outlook (`flood_exceedance_v2.json`) is trained on all seven sites, so it now also covers the Ganges, Teesta, Padma and Meghna sites. Areas farther than 0.5° from a trained site still get "not applicable".
- The next real gain needs forecast information (GloFAS reforecasts or rainfall forecasts), not more upstream gauges in the reanalysis.
