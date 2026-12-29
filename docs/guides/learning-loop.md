# Learning loop: check, retrain, compare, promote (Dec 2026)

A small human-in-the-loop setup for the canal / pond models. No model changes unless a person approves it.

## 1. Collect

- **Citizen reports** now send the GPS accuracy (only when the phone supplied the location) and the date the problem was seen (asked on the form; midday for past days). The label exporter needs both: a point accurate to 30 m or better, matched to images from its own date.
- **Review queue:** `scripts/build_review_queue.py` (default 40 points) adds points to the review page.

  | Share | Type | What it picks |
  |---|---|---|
  | 30% | Disagreement | Sub-pixel detector and threshold rule disagree |
  | 25% | Near the cut-off | Detector's water-share drop within 0.08 of its 0.4 cut-off |
  | 20% | Pending citizen reports | None yet; this share goes to random |
  | 15% | Random | Keeps the scoring fair |
  | 10% | Under-covered sites | Sites with the fewest checked points |

  Points are at least 40 m from anything already sampled. Run it when you're ready for more points; 102 detector points are already waiting.
- **Flagged-spot queue:** `scripts/build_review_queue.py --flagged --n 90` takes one point from each of the pond-loss model's own flagged spots (the purple layer), strongest first and spread across sites. About 6 in 10 flags are false alarms, so each check is a hard example. These points (stratum `queue_flagged`) are **used for training only**: the model chose them, so `pond_retrain_compare.py` and the model's recorded scores and threshold leave them out. 90 were added on 19 Dec 2026 (15 sites). Six sites with flagged spots have no Esri Wayback image pair yet and were skipped (96 spots: Arial Beel, Dinajpur, West Jashore, South Mymensingh, Keraniganj, Dholai).

## 2. Check (blind)

Open the review page (`pilot-viewer` preview, port 8095, `review.html`). The computer's guess stays hidden until you pick a verdict; the "Blind" box turns this off. Download the CSV and add the rows to `.data/research/canal_labels/user_checks.csv` (columns `vid,verdict`; the `blind` column is kept if present).

## 3. Ground truth

`python -m canalwatchai.ground_truth` merges everything into `.data/ground_truth/canal_pond_points.csv`, plus `summary.json`:
- first-pass labels, the strict sheets, your verdicts, and field-verified reports;
- for each point: who decided it, how it was sampled, the image dates, the water-body size;
- `used_by`: which models or tests already used it.

At the start: 559 points, 509 usable (373 water, 51 field, 53 choked, 32 filled) across 26 sites. 403 were decided by you and 156 by Claude. 142 sampled points are waiting for review.

Then run `scripts/pond_body_sizes.py`: it measures the water body around each new point, and points without a size are left out of the pond model.

Points in the strata `queue_flagged` (picked by the model) and `visual_found` (found by eye while checking) are used for training only.

## 4. Retrain and compare (pond-loss model)

```
.venv\Scripts\python.exe scripts\canal_timeseries_extract.py      # fetches full-year series for newly checked points only
.venv\Scripts\python.exe scripts\pond_retrain_compare.py          # compare, writes .data/evaluations/pond_loss/<time>.json
```

The fair test is the **new** points, which the current model never saw (`pond_loss_used_vids.json`):
- The current model scores them directly.
- The candidate, for each site, is trained on everything except that site's new points (older points from the same site stay in, as they did for the current model).

Both are compared at 20% flagged, with a 95% bootstrap over sites. The script recommends promoting only with at least 30 new points (8 or more real) and no loss on those points or overall (more than 0.01 AUC). Today it reproduces the current 0.818 / 44% exactly and says "keep current": there are no new checked points yet.

### First real run (19 Dec 2026)

142 waiting points were labelled by Claude (not yet checked by the user; 97 water, 16 choked, 4 filled, 6 field, 10 not water, 9 unclear). On the 104 new pond-sized points (17 real): current model AUC 0.861 / 52% precision, retrained candidate 0.811 / 33%. Kept the current model. The new points were mostly easy open water with few real fills, so they did not teach the model anything.

### Second run: the 90 flagged points (19 Dec 2026)

You checked all 90 flagged points (not blind): 13 filled, 23 choked, 28 still water, 26 field. That's 36 real (40%), in line with the model's expected 44%. Seasonal fields are the main false alarm. These were added for training only.

| | AUC | Precision | Recall |
|---|---|---|---|
| Candidate, all 466 scored points, site held out (first run, without flagged points) | 0.819 | 40% | 47% |
| Candidate, same points, now trained with the 90 flagged points | 0.826 | 44% | 52% |
| Current model on the 104 new points (Claude's labels, 17 real) | **0.861** | **52%** | 65% |
| Candidate on the same 104 points | 0.825 (−0.111 to +0.028) | 33% (−35 to 0 points) | 41% |

The flagged examples helped the retrained model (+0.007 AUC, +4 points precision overall), but it still doesn't beat the current model on the new points. Kept the current model. The new-point test rests on Claude's labels, and 17 real points is a small test.

### Third run: you checked the 104 test points (19 Dec 2026)

You checked the 104 new pond-sized points (blind mode off): 78 water, 16 choked, 9 filled, 1 field, so 25 real. You agreed with Claude's label on 90 of 104 (87%). Most of the 14 disagreements were spots Claude called water or seasonal field that you saw as plant cover or fill.

**Scoring fix.** The comparison held out each test site entirely for the candidate, while the current model had trained on older points from those same sites. That handicapped only the candidate. Now, for each site, the candidate trains on everything except that site's new points, the same footing as the current model.

| On the 104 user-checked new points (25 real) | AUC | Precision | Recall |
|---|---|---|---|
| Current model | **0.843** | **62%** | 52% |
| Candidate (fixed scoring) | 0.813 (−0.071 to +0.003) | 57% (−17 to +8 points) | 48% |
| Candidate (old scoring, whole site held out) | 0.775 | 43% | 36% |

Kept the current model. On user-checked points it does better than its recorded 44% precision, and the extra labels do not yet improve on it. The candidate's overall site-held-out score is 0.822 / 44%.

### Fourth run: 66 more points, checked by Claude (24 Dec 2026)

Claude labelled 66 new points on Wayback photos (visual checks, not field proof, and not yet checked by the user): 5 filled, 5 choked, 13 water, 19 field, 1 not water, 23 unclear. Most "unclear" ones are in Sylhet, where the before and after photos are the same picture. Three filled points were found by eye next to flagged spots. All are for training only.

Of the 14 strong warnings checked on 23 Dec, 9 already had labels nearby (mostly the user's), 3 were added here (c0689, c0753, c0754), and 2 in West Jashore have no sharp photo pair, so they were not saved.

| Same 466 scored points, site held out | AUC | Precision | Recall |
|---|---|---|---|
| Current model | **0.844** | **50%** | **54%** |
| Candidate with the 39 new usable points | 0.838 | 47% | 51% |

Kept the current model. The new points do not make a fair new test, because none was picked at random.

### Fifth run: 90 random ponds and the 40 waiting points (24 Dec 2026)

`scripts/pond_random_sample.py` drew 90 ponds without looking at the model's score. Claude labelled them and the 40 points already waiting on Wayback photos (visual checks, not field proof, not yet checked by the user). 107 usable new points the current model never saw: 6 real losses, 101 not.

| 107 new points | AUC | Real losses in the top 20% |
|---|---|---|
| Current model | 0.965 | 6 of 6 |
| Candidate | 0.967 | 6 of 6 |

Precision at the top 20% is 29% for both, the most possible with only 6 real losses among 21 picks. On all 573 scored points, site held out, the candidate has AUC 0.856, precision 50%, recall 61%; that is a different set of points from the current model's recorded 0.844, so the two are not a direct comparison.

Kept the current model: 6 real losses, 8 needed.

**At the map's own cut-off** (score 0.616) the current model flagged 18 of the 107 points: 6 right, 12 wrong, none missed. On the 81 usable random ponds alone: 12 flagged, 4 right, 8 wrong. So about 2 in 3 warnings were wrong here, against "about half" on the older points, where real losses are more common. The sample is small, so the true share is uncertain.

### Sixth run: 46 more of the model's own warnings, checked by the user (24 Dec 2026)

c0845-c0890: warned patches at least 80 m apart and from every checked point (stratum `queue_flagged`, training only). User's verdicts, which win: 16 field, 14 water, 13 choked, 3 filled, so 16 of 46 were real. The "Blind" box was off, so the user could see Claude's label; of Claude's 37 clear labels the user changed 8 (three points in one Mirpur pond from water to filled). 36 of the 46 are at Savar and Mirpur, because most other sites have no matching photo pair.

| 573 scored points, site held out | AUC | Wrong warnings when half the real losses are found | ... when 70% are found |
|---|---|---|---|
| Trained without the 46 | 0.856 | 38 of 85 | 86 of 152 |
| Trained with the 46 | 0.858 | 38 of 85 | 84 of 150 |

No real gain (AUC difference -0.003 to +0.006). Kept the current model; the fair test still has 6 real losses, 8 needed. This is the third set of extra labels without a clear gain, so more labels of this kind are unlikely to cut false alarms; a different kind of evidence is needed.

## 5. Promote or roll back (your decision)

```
.venv\Scripts\python.exe scripts\pond_retrain_compare.py --promote   # archives the current model, trains and installs the candidate
.venv\Scripts\python.exe scripts\pond_retrain_compare.py --rollback  # restores the previous archived model
.venv\Scripts\python.exe scripts\build_pond_loss_layers.py           # then rebuild the purple map layer
```

Both steps rebuild `model_manifest.json` and log to `.data/evaluations/pond_loss/history.jsonl`.

## Not done yet

- The canal model, which follows the same pattern once this one has been through a real cycle.
- A dashboard.
- Using citizen photos for training, which needs a consent and privacy policy first.
- Flood, erosion and radar models, which need gauge data, surveyed banklines or labelled image patches.

The "Check retraining readiness" button in Official Follow-up only counts verified reports; it never trains.
