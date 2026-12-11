# Does flood size improve the bank-risk score? No.

Script: `scripts/bank_risk_flood_test.py`. Output: `.data/research/bank_flood/summary.json`. No download: it uses the GloFAS v4 daily discharge already cached in `.data/research/flood_daily/raw` (1997-2024).

**Setup.** The cases are the v3 risk-score cases (`bank-protection.md`) with targets 2015–2024, since the flow series end in 2024: 4,601 Jamuna / Meghna / Padma cases and 153 Teesta cases. Each reach takes its flow from the nearest GloFAS point:

- Upper Jamuna: Bahadurabad.
- Sariakandi and Kazipur: their own cells.
- Lower Jamuna: Kazipur.
- Padma: Goalundo.
- Rajshahi: Hardinge.
- Lower Meghna: Goalundo plus Bhairab.
- Teesta: Dalia.

**Inputs.** Flood size is measured over the June–October monsoon, relative to each point's median annual peak. Two inputs are added to v3:

- `log(peak / median peak)`
- `log1p(days above the median peak)`

Two versions are tested:

- **This year's flood:** not known when the forecast is issued in December, so this is an upper bound.
- **Last year's flood:** known at issue.

Flood size is shared by every bank in a given year, so the deciding test holds out whole target years. The 95% intervals resample years.

**Rule, set before running:** a version counts as useful only if its year-held-out Brier is lower, with the interval below zero.

| Brier, year held out | v3 | + this year's flood | + last year's flood |
|---|---|---|---|
| Jamuna (1,541) | 0.1929 | 0.1938 (CI -0.0009 to +0.0030) | 0.1940 (-0.0001 to +0.0034) |
| Meghna (1,926) | 0.0828 | 0.0829 (-0.0004 to +0.0008) | 0.0841 (0.0000 to +0.0030) |
| Padma (1,134) | 0.1370 | 0.1461 (+0.0002 to +0.0199) | 0.1313 (-0.0132 to +0.0063) |
| All three (4,601) | 0.1342 | 0.1348 (-0.0010 to +0.0028) | 0.1338 (-0.0016 to +0.0018) |
| Teesta (153, 5 years) | 0.1203 | 0.1164 (-0.0099 to -0.0009) | 0.1209 (-0.0016 to +0.0053) |

**Verdict: not deployed.**

- **Main rivers:** even knowing the actual flood in advance doesn't help. The fitted flood effect changes sign between rivers.
- **Teesta:** the one passing result is fragile. It rests on 5 years, and with 10 tests run one pass by chance is expected. Held out by 2 km block instead of by year, the same input makes the score worse (0.1168 → 0.1186). It also needs this year's flood, which isn't known when the forecast is issued.

**Why.** Erosion years don't track flood years. Across all reaches, the share of >50 m retreats against the peak relative to the median:

| Year | Share >50 m | Peak / median |
|---|---|---|
| 2017 | 17% | 1.26 (big flood) |
| 2019 | 35% | 1.21 |
| 2020 | 47% | 1.22 |
| 2021 | 41% | 0.96 |
| 2024 | 13% | 1.01 |

Where the bank moves depends on which channel is attacking it, and the bank's own recent history, which the score already uses, captures that better than basin-wide flow. This agrees with the earlier position-forecast test (`erosion-flood-driver.md`).

**What would change this.** Gauge stage at each reach (FFWC daily water levels, days above danger level) instead of model discharge at a few points. A longer record would also help: the scored seasons add a year each.
