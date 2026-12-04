# Canal-fill model evaluation

*Generated 2026-12-03T21:52:01.858834+00:00 by `scripts/evaluate_canal_fill.py`.*

Labels are the app's threshold rules applied to the later scene (water loss with NDBI/BSI = fill, with NDVI = choking), not field truth. Features are pre-change only. The target is *any* rule-defined water loss in the canal corridor.

Saved canal analyses: 26; exact duplicate scene pairs removed: 0; older-format rasters skipped: 8; rasters used: 18; samples: 72,000.

| Pilot | Before | After | Interval (days) | Loss share |
|---|---|---|---:|---:|
| ramchandrapur | 2024-11-01 | 2026-11-01 | 730 | 15.4% |
| chaktai | 2024-10-27 | 2026-10-27 | 730 | 2.0% |
| ramchandrapur | 2026-10-27 | 2026-11-01 | 5 | 10.1% |
| chaktai | 2026-10-22 | 2026-11-03 | 12 | 0.6% |
| chaktai | 2026-10-17 | 2026-10-22 | 5 | 1.7% |
| chaktai | 2026-10-31 | 2026-11-03 | 3 | 0.1% |
| ramchandrapur | 2026-10-17 | 2026-11-01 | 15 | 11.4% |
| ramchandrapur | 2026-10-12 | 2026-10-27 | 15 | 16.4% |
| arial_beel | 2026-10-12 | 2026-11-01 | 20 | 24.6% |
| chaktai | 2026-10-22 | 2026-10-27 | 5 | 1.0% |
| chaktai | 2026-10-27 | 2026-11-03 | 7 | 0.1% |
| ramchandrapur | 2026-10-24 | 2026-11-01 | 8 | 7.8% |
| arial_beel | 2026-10-24 | 2026-11-01 | 8 | 9.4% |
| chaktai | 2026-10-27 | 2026-11-01 | 5 | 0.4% |
| arial_beel | 2026-11-01 | 2026-11-06 | 5 | 9.2% |
| ramchandrapur | 2026-11-01 | 2026-11-06 | 5 | 31.9% |
| chaktai | 2026-11-01 | 2026-11-06 | 5 | 0.1% |
| chaktai | 2026-10-27 | 2026-11-06 | 10 | 0.1% |

Rule-defined loss rate: 0.0781 for pairs ≤ 30 days apart (n=64,000), 0.087 for pairs ≥ 180 days (n=8,000).

## Leave one pilot out

Scored samples: 72,000; base loss rate 7.9%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.7687 | 13.5% |
| logistic | 0.5581 | 13.1% |
| low_before_water_fraction | 0.5069 | 2.0% |
| low_before_mndwi | 0.7199 | 1.2% |
| low_jrc_occurrence | 0.8027 | 20.4% |

## Leave one scene pair out

Scored samples: 72,000; base loss rate 7.9%.

| Model | ROC-AUC | Precision @ top 10% |
|---|---:|---:|
| mlp | 0.8759 | 37.5% |
| logistic | 0.787 | 19.1% |
| low_before_water_fraction | 0.5069 | 2.0% |
| low_before_mndwi | 0.7199 | 1.2% |
| low_jrc_occurrence | 0.8027 | 20.4% |

## Update 2026-12-04: retrained on year-scale pairs

`scripts/generate_canal_year_pairs.py` ran 48 same-season paired screens (dry and post-monsoon, consecutive years 2018–2026) for the three canal pilots; the database was backed up first under `.data/backups/`. With only pairs ≥ 270 days apart (50 distinct pairs, 165,053 samples), the held-out results are in [canal-fill-evaluation-min270d.md](canal-fill-evaluation-min270d.md):

| Held out | MLP AUC | Best one-feature baseline AUC | MLP precision @ top 10% | Base rate |
|---|---:|---:|---:|---:|
| Pilot | 0.723 | 0.690 | 23.4% | 9.8% |
| Year | 0.863 | 0.690 | 42.9% | 9.8% |
| Scene pair | 0.870 | 0.690 | 43.5% | 9.8% |

The model now beats the baseline, so `canal_fill_mlp_v1.pt` was retrained on these pairs (the previous short-pair checkpoint is archived in `.data/models/archive/`) and is blended back into the canal score, scaled to its training base rate (50 = typical pixel). The narrowing rate now uses the net same-season water-area trend instead of gross loss. Labels remain threshold rules, not field-verified encroachment.
