# Canal segments, multi-year history and the detector label round (Dec 2026)

**Status:** tested; not added to the app, because it did not beat the simple point detector. The detector's
accuracy figures in the app were corrected using this test.

## 1. Detector-picked label round (waiting for your checks)

`scripts/canal_detector_sample.py` added **102 points** to the review page (`.data/pilot_viewer/review.html`,
points 404–505; serve it with the `pilot-viewer` preview, port 8095). These are spots where the sub-pixel water
signal fell by 40% or more, within 20 m of mapped canals, in water bodies of 0.3–100 ha. Each is at least 60 m
from the others and 40 m from any point already checked. The first guess (46 filled, 56 choked) comes only from
plant cover, so expect to change many to "still water".

When done, press **Download my checks (CSV)** and save it over `.data/research/canal_labels/user_checks.csv`
(columns `vid,verdict`: keep the earlier rows too). Then rerun `scripts/canal_segment_test.py --unit cell` and
`scripts/canal_timeseries_test.py`.

## 2. Units tested

| Unit | How it is built | Hand-checked points it covers |
|---|---|---|
| **Line segment** | OSM canal lines cut into ~100 m pieces, 20 m either side | 119 of 509 (15 real) |
| **100 m cell** | 100 m map-grid cells inside the 80 m corridor of all mapped waterways (lines and areas) | 509 of 509 (85 real) |

Most checked points are in ponds and khals mapped as areas, a median of 300 m from the nearest mapped line, so
line segments miss three-quarters of them. Cells cover all of them.

Each unit is measured in every scan pair about a year apart (16 per site, 2017–2026):
- **This pair:** sub-pixel loss (mean, 90th percentile, share ≥ 0.4), water before and after, NDVI/NDBI/BSI after, and the neighbours' share.
- **History:** only pairs that ended before this pair began. Number of years, maximum and mean earlier loss, "recovery" (earlier loss that came back as water), water trend, and the lowest earlier water share.

## 3. Results (each site held out, logistic model)

Real = filled or choked; not real = still water or field.

| | 100 m cells (509 pts, 85 real) | Line segments (119 pts, 15 real) |
|---|---|---|
| A. Point detector (sub-pixel loss at the point) | **0.754**, top-20% precision 36% | **0.748**, 29% |
| B. Unit, this pair only | 0.723, 30% | 0.597, 0% |
| C. Unit, this pair + history | 0.760, 35% (C − A: −0.04 to +0.06) | 0.546, 17% |
| D. Forecast: history only, nothing from the judged pair | **0.587**, 13% (base 17%) | 0.502 |

Filled only (32 real): A 0.74, C 0.81. Choked only (53 real): A 0.77, C 0.73.

**Reading.**
- Grouping into segments or cells, and adding history, gives **no clear gain** over the point detector. The confidence interval for C − A straddles zero. History may help for filled sites (0.81 vs 0.74), but 32 examples are too few to rely on.
- **A true forecast from past years scores 0.59.** That is barely better than a guess, and in line with the 12-month model's 0.45–0.52. So the 12-month outlook stays marked experimental.
- **The detector is weaker than the Khulna audit suggested.** On all 509 points, a cut-off of 0.4 flags 107 points and 38 are real (36%, against a 17% base rate). It catches 38 of the 85 real changes. Most false alarms (55) were still water that looked muddy. The 81-point audit (18 of 21 right, AUC 0.95) was a smaller, easier sample. The app now quotes the 509-point figures.

| Cut-off | Flagged | Real | Precision | Recall |
|---|---|---|---|---|
| 0.25 | 192 | 61 | 32% | 72% |
| 0.4 | 107 | 38 | 36% | 45% |
| 0.5 | 56 | 19 | 34% | 22% |

## 4. What would help next

1. **Finish the 102-point round.** That would add around 30–50 real examples if the detector's precision holds, which is enough to retest whether history helps for filled sites.
2. **Separate muddy water from fill.** The biggest error is muddy or shallow water read as loss. Radar after-image backscatter, and whether the place is water again in the next wet season (the full-year time-series features), are the most promising signals. Both are already extracted for the earlier points.
3. **Per-segment app layer:** only if a retest shows a real gain. The per-site unit tables are already written to `.data/research/canal_segments/<site>.<unit>.json`.

## Files

- `scripts/canal_detector_sample.py`: picks the label-round points.
- `scripts/canal_segment_test.py --unit segment|cell`: this test. Results are in `.data/research/canal_segments/{segment,cell}_test.json`.
