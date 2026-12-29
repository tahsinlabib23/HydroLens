# Canal / pond water loss from full-year time series (Dec 2026)

**Status:** research only, not in the app. The app's canal layer is the unchanged 12-month model, now labelled "water-shrink risk" because it does not single out real filling (see `canal-label-audit-khulna.md`).

## Idea

A two-image comparison mistakes seasonal paddy, chars and muddy water for filling. This test uses every clear Sentinel-2 image and every Sentinel-1 radar image in the year before and the year after each labelled pair. Filled land should be water most of the year before and never water afterwards, in any season and on radar.

## Data

- `scripts/canal_timeseries_extract.py` reads the time series at all 436 labelled points from Planetary Computer. Each point gets about 80–170 clear S2 dates and 90–165 S1 dates. Per-point values are kept in `.data/research/canal_labels/timeseries/`.
- Features and the rule are in `canalwatchai/canal_change_detect.py`. The test is `scripts/canal_timeseries_test.py`.
- Points with ≥ 60% water in the 50 m window around them count as "wide water" (`wide_water.json`).

## Results (353 judged points, 73 real filling/choking, 25 sites, each site held out)

| Method | AUC real vs water + field | Top-20 % precision (base 21 %) |
|---|---|---|
| Two images, 32 raster bands (earlier test) | 0.69 | 39 % |
| **Full-year S2 + S1, logistic** | **0.72** | 37 % |
| — wide water only (210 pts, 38 real) | 0.74 | 45 % |
| — narrow channels only | 0.68 | 43 % |

Best single measures: after-year NDVI median (0.75), dry-season water frequency after (0.74), water frequency after (0.73). Radar measures are weaker on their own (0.60–0.64).

**Strict rule** (water ≥ 60% of the year before; ≤ 15% after, including the monsoon; radar agrees):
- It flagged 9 points, and 7 are real (78%). Six of the 9 are in one site, Ramchandrapur.
- It caught only 7 of the 73 real changes.

## Verdict

The full-year series is a small improvement (AUC 0.69 → 0.72; 0.74 on wide water). It is not reliable enough to show as a "detected filling" layer:
- The ranking is still weak.
- The precise rule misses 90% of real changes.
- Its 78% precision rests on 9 points, mostly from one site.

A general "detected filling" layer was not added. The labels are Claude's and still need the user's check (`.data/pilot_viewer/review.html`); re-run `canal_timeseries_test.py` after that.

## Update: more labels and the pond/wetland layer (13 Dec 2026)

### More labels

- 163 "active" points were added: the 3 top-scored pond/wetland core pixels per site-year (`scripts/canal_active_sample.py`).
- They were not richer in real change than random points: 21 real of 119 judgeable (18%).
- Total now: 472 points with a full-year series, 94 of them real.

| Held out by site | AUC | Real among top 20% | Real at random |
|---|---|---|---|
| All water | 0.723 | 36% | 20% |
| Wide water (ponds, wetlands) | 0.738 | 48% | 18% |
| Narrow | 0.705 | 38% | 21% |

The strict rule flagged 10 points; 8 were real, but it caught only 8 of the 94 real changes.

### Size cut-off

- Water bodies of 0.3–100 ha are kept. This means connected before-water, MNDWI ≥ `WATER_THRESHOLD`.
- Above 100 ha (big rivers, large beels), the model has no skill: seasonal rise and fall swamps any filling.
- A cut-off on width alone did not help.

Trained on the 207 labelled points in that size range (47 real, 22 sites):
- **AUC:** 0.749, testing each site with a model that never saw it.
- **Threshold:** set to flag the top 20% of points.
- **At that threshold:** 48% of flagged points are real (precision), and it finds 43% of all real changes (recall).
- **Base rate:** 23% of points are real.
- **Saved to:** `.data/models/pond_loss_logistic.joblib`.

### App layer: "Pond / Wetland Water-Loss Candidates"

Built by `scripts/build_pond_loss_layers.py` and served at `GET /api/v1/canal/pond-loss/{site}`. For each canal site:
1. **Pick the scan pair.** Use the latest year-scale scan pair that has a full year of images after it (after date ≤ today − 300 days). Currently this is 2024-12-16 → 2025-12-18.
2. **Choose pixels.** Take channel-core pixels in a 0.3–100 ha water body, up to 6,000 per site, sampled if there are more.
3. **Score.** Score each pixel on every Sentinel-2 and Sentinel-1 image, then flag it if it scores above the threshold.
4. **Group into spots.** Flagged pixels within 25 m become one spot. A lone flagged pixel is dropped. The 40 strongest spots are kept, ranked by pixels × score.
   - Per-pixel layers are kept in `.data/research/pond_loss/raw/`.
   - `--regroup` redoes the grouping without new satellite reads.

Results across 31 sites:
- 21 sites have at least one spot. 10 have none: Barishal, Bogura, Feni, Pabna, Joydebpur, Madari Khal, Rajshahi, Sonargaon, Chaktai, and Dholai, whose only flagged pixel was a lone one.
- Most sites have 1–22 spots.
- Arial Beel has 200 spots, and the app shows the 40 strongest. As a large seasonal wetland, it most likely contains many seasonal false alarms.

**Spot check, Ramchandrapur (Esri sub-metre imagery):**
- Spot 1 (1.5 ha) was real water-hyacinth choking beside sand filling and a new embankment.
- Spot 2 (0.7 ha) was already partly covered in plants before, so it is ongoing choking rather than new.

### What the canal layers predict, and how they help

| Layer | What it says | Use |
|---|---|---|
| 12-mo Canal Water-Shrink Risk (`canal_fill_gbdt_v2`) | Chance that satellites see persistent water loss along the canal in the next 12 months. This includes silt, sandbars, seasonal drying and plants as well as filling. Against real filling it scores about 0.5 AUC (no better than chance). | Plan dredging, clearing and waterlogging work before the monsoon. |
| Pond / Wetland Water-Loss Candidates | Ponds and wetlands that were water most of the last-but-one year and rarely water in the last year. About half are real filling or plant choking. | A short field-check list for city corporations, RAJUK, DoE and BWDB. Natural water reservoirs are protected under the Playground, Open Space, Park and Natural Water Reservoir Conservation Act 2000, so a confirmed spot can be acted on. |

### Limits

- Canals narrower than about 30 m are below what 10 m imagery can resolve.
- The layer looks back one year. It is not a forecast.
- 403 points were checked by the user (15–16 Dec 2026): the 254 review-page points and 149 of the model-picked points. The older sheets (canal_strict) and 14 model-picked points without clear images are still Claude's calls only.
- Sites with more than 6,000 candidate pixels are sampled, so their spots are sparser than the true extent.

## Update: the user's label check (15 Dec 2026)

The user checked all 254 points on the review page (`.data/pilot_viewer/review.html`). Their answers are in `.data/research/canal_labels/user_checks.csv`, and `canal_timeseries_test.labels()` now prefers them over Claude's.

**How the check compared with Claude's labels:**
- Exact agreement on 208 of 254 points (82%).
- On real versus not real, 20 flipped: 10 of Claude's "real" were not real, and 10 of Claude's "not real" were real.
- Most corrections were Claude's "not water to begin with", "field" or "unclear" points that the user saw as still water.
- 22 points that Claude left unusable now have a label.

**Results after the check (each site held out):**

| | Before the check | After |
|---|---|---|
| Full-year model, all water | AUC 0.723 | AUC 0.796 |
| Wide water (ponds, wetlands) | AUC 0.738 | AUC 0.850 |
| Narrow | AUC 0.705 | AUC 0.751 |
| Pond model (0.3–100 ha; 228 points, 50 real) | AUC 0.749, precision 0.48 at the top-20% threshold | AUC 0.804, precision 0.48, recall 0.44 |

The ranking improved clearly: real changes now sit higher in the list. Precision at the flag threshold stayed about the same, so "about half of flagged spots are real" still holds.

All 31 site layers were rebuilt with the new model (16 Dec 2026). The previous model is backed up in the session scratchpad.

- 22 sites have spots, 220 shown in all.
- The most are at Arial Beel (40, the cap), North Sylhet (29), Savar (28), Mirpur/Turag and Dinajpur (19 each) and West Jashore (16).
- 9 sites have none: Barishal, Bogura, Feni, Joydebpur, Madari Khal, Rajshahi, Shyamasundari, Sonargaon and Chaktai.
- If the network drops, the builder now skips that site and keeps its old layer. Re-run those sites with `--sites`.

## Update: second check round (16 Dec 2026)

The user checked the 149 model-picked ("active") points that had images, added to the review page as points 255–403.
- Exact agreement with Claude was 121 of 149.
- On 9 of Claude's 21 "real" calls, the user said not real. The user added no new real ones.

**Bug fixed.** The active points had no entry in `water_body_size.json` or `wide_water.json`. Because of that, the pond model and the wide-water test had silently left them out. Their sizes are now computed the same way as the others:
- body size = the connected before-water body;
- width = distance to the nearest non-water pixel;
- wide = share of water in the 50 m window.

All 163 fall in the 0.3–100 ha range, as they were picked from it.

**Results, testing each site with a model that never saw it:**

| | After round 1 | After round 2 |
|---|---|---|
| Full-year model, all water (509 pts, 85 real) | 0.796 | 0.813 |
| Wide water (267 pts, 39 real) | 0.850 | 0.843 |
| Narrow | 0.751 | 0.778 |
| Pond model | 228 pts / 50 real / 22 sites, AUC 0.804, precision 0.48, recall 0.44, base 0.22 | 362 pts / 62 real / 26 sites, AUC 0.818, precision 0.44, recall 0.52, base 0.17 |

Precision at the flag threshold is now about 4 in 10, against a base rate under 2 in 10. The app wording now says "about 4 in 10". The previous model is backed up in the session scratchpad.

All 31 layers were rebuilt with this model (16 Dec 2026).
- 23 sites have spots, 266 shown in all.
- Arial Beel, North Sylhet and Savar each reach the cap of 40. Dinajpur has 30, Mirpur/Turag 20 and West Jashore 19.
- 8 sites have none: Barishal, Bogura, Feni, Joydebpur, Madari Khal, Shyamasundari, Sonargaon and Chaktai.

## Radar cause tagging (`likely_plants` vs `likely_fill`)

Script: `scripts/tag_pond_loss_causes.py` (also runnable via `scripts/build_pond_loss_layers.py --tag-causes`). Map UI: `frontend/src/components/map/BangladeshMap.tsx`.

**How the map shows the hint (16 Dec 2026).** About 6 in 10 flagged spots are not real changes. A dry field or bare bank also reads as "not plants" to radar, so it would wrongly get "likely fill". The popup therefore makes a conditional claim, in English or Bangla to match the app's language:
- **Likely fill:** "If this is a real change, radar suggests earth or sand filling rather than plants. A dry field or bare bank can look the same, so check on the ground."
- **Likely plants:** "If this is a real change, radar suggests plants (such as water hyacinth) rather than earth filling."
- **Unclear:** "Radar cannot tell whether this is plants or earth filling."

The radar probability is no longer shown in the popup or the hover label.

**Cut-off check, each site held out.** I re-ran the cut-off check holding each of the 20 sites out:
- "Likely plants" was right 74% of the time (43 points), against a 62% base rate.
- "Likely fill" was right 80% of the time (10 points), against a 38% base rate.

The in-sample figures of 83% and 75% hold up roughly. "Likely fill" is the more informative tag.

1. **Separating plants from earth fill on real spots (`choked` vs `filled`):**
   - `sar_v3_no_prior` (`unet_sar_monsoon_v3.pt`, radar-only 2-date Sentinel-1 with optical priors zeroed) scores **AUC `0.779`** across all 85 labelled choked/filled points (`53` choked, `32` filled) and **`0.802`** on the 46 user-verified points.
   - Thresholds (`P(choked) >= 0.45` $\to$ `Likely plants`; `<= 0.15` $\to$ `Likely fill`; middle $\to$ `Unclear / mixed`) yield `83%` plants precision and `75%` fill precision on the 85-point test.
   - Tagged across all **23/23** sites with purple spots (**266** spots): **`31` likely plants, `73` likely fill, `162` unclear / mixed**.
2. **Why `sar_v3` was NOT added as a ranking feature to `pond_loss_logistic.joblib`:**
   - Testing `sar_v3` `P(choked)` and `1 - P(water)` inside the leave-one-site-out pond model (362 pts / 62 real in 0.3–100 ha) moved held-out AUC from **`0.8183` $\to$ `0.8143–0.8154`** (no gain), so candidate scoring stays purely full-year S2 + S1 time series while radar U-Net runs post-hoc on the final 266 purple spots.

## Size-specific cut-offs (18 Dec 2026): no gain, not adopted

`scripts/pond_size_threshold_test.py`: same 362 points, 62 real, 26 sites, each site held out, all compared at 20% of points flagged.

| Approach | Flagged | Real | Precision | Recall |
|---|---|---|---|---|
| One cut-off (current) | 72 | 32 | **44%** | 52% |
| Separate calibration per size band (fitted on other sites) | 72 | 28 | 39% (−13 to 0 points) | 45% |
| Water-body size as a model feature | 72 | 31 | 43% (−7 to +2 points) | 50% |

Under the current cut-off, precision by size is: 0.3–2 ha 46% (48 flagged), 2–10 ha 53% (15), 10–100 ha 22% (2 of 9). Large water bodies look weaker, but 9 flags are too few to justify a separate rule. Revisit after the detector label round adds points.

## Long-term water history (19 Dec 2026): no gain, not adopted

Idea: false alarms are mostly ponds that dry seasonally, so a record of how often a spot was water over decades should separate them. `scripts/pond_history_test.py` adds JRC Global Surface Water v1.5 values (on disk) at each point: occurrence 1984–2024 (3×3 mean and max), months with water in 2024, and whether the JRC transition class is seasonal.

These layers run to the end of 2024, so only points whose before scene is December 2024 or later are used; for older pairs the history would already contain the fill. 251 points, 63 real, 20 sites, each site held out, top 20% flagged.

| Features | AUC | Precision | Recall |
|---|---|---|---|
| Current full-year features | **0.845** | **56%** | 44% |
| Current + water history | 0.825 (−0.042 to −0.005) | 48% (−13 to +4 points) | 38% |
| Water history only | 0.461 | 18% | 14% |

Real and false-alarm points have nearly the same history: occurrence 30% vs 37%, 3.2 vs 4.6 wet months, and 84% vs 76% seasonal class. At 30 m Landsat resolution these small ponds blur into their surroundings. Not adopted. A per-year history (1984–2021 yearly and 2022–2024 monthly JRC files) would let older pairs be tested too, but the 30 m blur is the likelier limit.

## Seasonal-field (paddy) signals (19 Dec 2026): adopted as pond-loss v2

Seasonal fields were the largest false alarm in the user's check of 90 flagged spots (26 of 54 false flags). The current features describe the year before only by how often it was water. `scripts/pond_paddy_test.py` adds signals from the readings already downloaded: water in monsoon vs dry months, NDVI peak and swing, greening after a flood date (transplanted paddy), and radar VH swing and rise. The points were 466 scored (87 real) plus the 90 flagged points for training only, 26 sites, each site held out.

| Features | AUC | Right at top 5% | Top 10% | Top 20% | Top 20%, user-checked only |
|---|---|---|---|---|---|
| Current | 0.822 | 65% | 49% | 44% (41 of 87 caught) | 30% |
| **+ 3 before-year signals** (dry-season water, NDVI peak, NDVI swing) | **0.843** (+0.001 to +0.044) | 52% | 53% | **54%** (50 caught; −1 to +17 points) | **42%** |
| + all 11 signals | 0.846 (−0.002 to +0.046) | 57% | 40% | 50% | 43% |
| Separate "field" filter (field model AUC 0.69) | — | 57% | 38% | 38% | 31% |

The three before-year signals are the clearest win: the AUC gain's 95% range is above zero, and at the app's 20% setting about 1 more flag in 10 is real. In the year before, fields had less dry-season water (54%, against 71% for real loss and 80% for water) and were greener (NDVI peak 0.36 against 0.27 and 0.19). It does not reach 8 in 10. The most confident 5% gets slightly worse.

**Adopted (user approval, 19 Dec 2026).** The 3 signals are in `canal_change_detect.FEATURES`, and the model was retrained with `pond_retrain_compare.py --promote`. The previous model is in `.data/models/archive/pond_loss_logistic_20261219T104419Z.joblib`; the previous map layer is in `.data/research/archive/pond_loss_20261219_before_field_signals/`.

v2 recorded scores: 466 scored points (87 real), held-out-site AUC 0.843, 53% of flags real, 58% of real changes caught. On the 104 user-checked points it never saw, it ties v1 (AUC 0.842 vs 0.843, both 62%). The compare script's strict rule said "keep" over that 0.001 gap. The app text now says "about 4 to 5 in 10" flagged spots are real.


## Presto, a pre-trained transformer (28 Dec 2026): no gain, not adopted

`scripts/pond_presto_test.py`: Presto (NASA Harvest, MIT licence, 3.3 MB) kept frozen, its description of each point's two years added to the current features. 573 scored points, 93 real, 26 sites, each site held out, compared at 20% of points flagged.

| Approach | AUC | Precision | Recall | AUC change vs current, 95% range |
|---|---|---|---|---|
| Current features | 0.858 | 0.478 | 0.591 | |
| Presto alone, saved records (NDVI + radar) | 0.809 | 0.365 | 0.452 | -0.112 to 0.011 |
| Current + Presto, saved records | 0.861 | 0.504 | 0.624 | -0.013 to 0.022 |
| Current + Presto, colours rebuilt from our indices | 0.874 | 0.530 | 0.656 | -0.016 to 0.046 |

- No version is clearly better: every range includes zero.
- The best row does not come from what Presto learned. The same network with **random** weights, three tries each, does as well: with 5 / 10 / 20 / 40 summary numbers kept, trained Presto scores 0.854 / 0.874 / 0.861 / 0.863 and random ones average 0.867 / 0.855 / 0.860 / 0.858.
- Limit: our records hold indices, not raw colours, so the rebuilt colours are a rough stand-in. A test with the true colours needs all labelled points read again from the satellite archive.
