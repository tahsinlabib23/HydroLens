# Bank-forecast bands: calibrated per river (11 Dec 2026)

*Script: `scripts/bank_band_calibration.py`. Cases: `.data/research/bank_bands/cases.json`. Fit: `calibration.json`.*

## The check
For 17 reaches (8 Jamuna, 4 Meghna, 4 Padma, 1 Teesta), every backtest transect was forecast one season ahead **exactly as the app does it**, with no look-ahead:
- the last 15 years of edges up to the issue year;
- the river's method: half-trend, or no change for the Padma and Teesta;
- the same sigma: the transect's own walk-forward error, or the robust spread of its yearly moves for no change;
- the same band multipliers and floors.

That gives 6,982 forecast cases on 1,965 transects. We then counted how often the next observed edge fell inside the bands.

## The old bands were too narrow everywhere
| River | Cases | Inside "90 %" band | Inside "50 %" band | Median 90 % half-width |
|---|---:|---:|---:|---:|
| Jamuna | 2,621 | 83.0 % | 39.3 % | 145 m |
| Meghna | 2,543 | 85.0 % | 40.3 % | 52 m |
| Padma | 1,542 | 84.0 % | 37.4 % | 43 m |
| Teesta | 276 | 87.7 % | 55.8 % | 46 m |

By reach, the "90 %" band covered between 75 % (Jamuna at Gaibandha, Padma at Rajbari) and 91.5 % (Chandpur). The single multiplier pair (1.79 / 0.36) came from 168 Jamuna cases and does not hold on the wider set. Errors are heavy-tailed, so one minimum width does not fix it: the Jamuna would need a 145 m minimum.

## Fix: multipliers fitted per river
The 90th and 50th percentiles of |error| / sigma, per river:

| River | z90 (old 1.79) | z50 (old 0.36) | Held-out-reach coverage, 90 % / 50 % |
|---|---:|---:|---:|
| Jamuna | 2.43 | 0.53 | 89.9 % / 50.0 % |
| Meghna | 2.40 | 0.52 | 89.5 % / 49.7 % |
| Padma | 2.14 | 0.67 | 88.7 % / 50.2 % |
| Teesta | 2.25 | 0.20 | one reach: in-sample |

Coverage is checked leave-one-reach-out: fitted on the other reaches of the same river, tested on the one left out. The 90 % bands get about 35 % wider. That is the honest width: an edge measured to about 30 m that moves a few hundred metres in a bad year.

**In the app:** `settings.BANK_BAND_Z` sets the multipliers, and each region carries `bank_band_z`. The Teesta keeps a minimum sigma of 25 m (`bank_band_floor_m = 57`). Sariakandi and Kazipur use the Jamuna pair, but their app series also mix in JRC monthly edges, which this check did not cover, so their coverage is the least certain.

## The "chance of retreat > 50 m" had almost no skill
Over all cases, the app's normal-band probability averaged 18 % while 26 % of cases retreated more than 50 m. Its Brier score (0.176) is barely better than quoting each river's base rate (0.191), and on the Jamuna it is 0.234 against 0.236. See [bank-risk-score.md](bank-risk-score.md) for the replacement test.

## Update: v2

See `bank-risk-v2.md`. The score was refitted with braided banks, chars and Rajshahi (held-out AUC 0.81, calibrated per kind), and the Teesta got its own weak score. Braided and char edges get wider bands. Sariakandi and Kazipur now forecast from the calibrated December series only.
