# Canal labels: first visual check (Khulna) and a training-label audit (12 Dec 2026)

## Visual check: 20 Khulna points (AI first pass)

**Why Khulna.** The latest label pair, Dec 2025 → Dec 2026, can't be checked with free high-resolution imagery at any site, because Esri's newest images are from Jan–Feb 2026. Khulna's pair is **16 Dec 2024 → 18 Dec 2025**, and Esri Wayback has Vantor images of every point on **18 Jan 2025 (0.5 m)** and **22 Jan 2026 (0.34 m)**. Each is about a month after the pair dates.

**Result.** Labels are in `.data/research/canal_labels/khulna_ai_first_pass.csv`.

- 17 points are **clear**: open water on both dates, mostly mid-channel in the Hatia / Moyur rivers. 16 are high confidence and 1 medium.
- 3 points are **unclear, not a canal**: a compound pond, a fish pond or wetland, and a duckweed pond or grassed lot.
- 0 are filled and 0 are choked.

**Against the hidden key.** The threshold rule marked **all 20 as water lost**. The model gives these points a 30–92% chance of loss, against a ~6% base rate.

**Why.** Khulna's tidal rivers are muddy, so their water index (MNDWI) sits near zero: about 0.08–0.11 in Dec 2024 and −0.04 in Dec 2025. That small dip crosses the 0.05 water threshold. The sub-pixel unmixing band disagrees with the rule: at 00071 it says water rose from 0.50 to 0.58. This pair was **not** used in training (no confirming scene), but the same mechanism reaches the training labels.

## Audit of the training labels

Script: scratch `label_audit.py`, which replicates `train_canal_fill_v3._extract_persistent_all_sites` label rules. It covered 306 pairs that have a confirming scene.

A pixel becomes **filled** when the rule says water was lost, it looks "bare" (after NDBI ≥ 0 or BSI ≥ 0.05), and its MNDWI is still below 0.05 in the confirming scene a year later. Muddy water satisfies all three.

| | Training "filled" pixels | Still ≥ 50 % water by sub-pixel unmixing | After-MNDWI only just below the threshold (> −0.10) |
|---|---|---|---|
| All sites | 96,677 | **35 %** | **65 %** |
| Worst sites | Siddhirganj 10,000; Mirpur 11,975; Old Dhaka 6,167 | 65 %, 47 %, 48 % | 85 %, 78 %, 84 % |

"Choked" pixels: 21% are still water by unmixing.

**Reading.** Unmixing is itself an estimate, but the Khulna images show it was right where the rule was wrong. Real fill (earth, construction) usually has MNDWI well below −0.2. So a large share of the "filled" training labels are probably muddy or shallow water whose index hovers around zero, not encroachment. The model's AUC of 0.88 measures how well it reproduces those labels, noise included.

## Suggested fix (not yet done)

1. **Positives must be clearly dry.** Require after-MNDWI ≤ −0.10 in both the after scene and the confirming scene, **and** after sub-pixel water fraction < 0.5. Borderline pixels become "unknown" (excluded), not positives.
2. **Retrain and compare** on held-out sites and years. Check that muddy-river points like Khulna's drop to low risk.
3. **Check visually on more sites** where Esri images bracket a training pair. These have Jan–Mar 2025 and Jan–Feb 2026 images, for the Dec 2024 → Dec 2025 pair: Barishal, Cumilla, Purbachal, Munshiganj, Keraniganj, Mirpur, Savar and Ramchandrapur. Sample both the model's top-risk pixels and random ones.

## Follow-up: strict labels, retrain and an independent check (12 Dec 2026)

**What was built.** `train_canal_fill_v3._extract_persistent_all_sites(return_strict=True)` now also returns strict labels. A loss counts only if after- and confirming-scene MNDWI are ≤ −0.10 **and** the sub-pixel water fraction is < 0.5; borderline losses are excluded. The strict rule removes 71% of the old positives (82% of "filled", 57% of "choked"). The positive rate falls from 10.3% to 3.0%.

**Blind visual check of the labels** (`scripts/canal_strict_visual_sample.py`).
- Sample: 48 points, Dec 2024 → Dec 2025 pair, 8 sites with sub-metre Esri images from early 2025 and early 2026. 36 were judgeable.
- Labels are in `.data/research/canal_strict/visual_sheet_labelled.csv`; the hidden key was opened only after labelling.

| Group | Real fill / choke | Still water | Flooded field (paddy / crops) |
|---|---|---|---|
| Dropped by the strict rule (18) | 3 (17 %) | **13 (72 %)** | 2 |
| Kept by the strict rule (18) | 7 (39 %) | 4 (22 %) | **7 (39 %)** |

**Reading.**
- The strict rule is right to drop what it drops: mostly muddy river water.
- Its positives are still mostly not encroachment. The main remaining noise is **farmland that was flooded in December 2024** (the late-2024 eastern floods, e.g. Cumilla paddies) and dry later.
- Water-history (JRC occurrence) can't separate these: fields 0–45%, real fill 1–64%, narrow choked canals 0–13%.

**Independent model check** (`scripts/canal_visual_point_test.py`). Each judged point is scored with its exact training features by a model trained on loose labels and one on strict labels, both **leaving that point's site out**.

| | Loose labels | Strict labels |
|---|---|---|
| Mean P(loss): filled / choked / water / field | 0.71 / 0.74 / 0.77 / 0.90 | 0.38 / 0.28 / 0.33 / 0.77 |
| AUC real change vs still water | 0.41 | 0.45 |
| AUC real change vs water + field | 0.33 | 0.34 |

**Decision: not deployed.** Among the pixels the satellite rule flags, neither model can tell real filling or choking from water or flooded fields; both rank flooded fields highest. Strict labels lower all scores but don't improve the ranking, and 36 points can't show a gain. The deployed model is unchanged. A backup is in `.data/models/archive/canal_fill_gbdt_v2_loose_labels_20261212.*`.

The 31-site held-out comparison (`scripts/canal_strict_label_test.py`) was stopped before finishing. It grades against strict labels, so it can't overrule this independent check.

**What this means for the canal layer.**
- Its high-risk pixels are where the satellite rule expects water loss. That includes muddy rivers and flooded fields, not only encroachment.
- Its reported AUC (0.88) measures agreement with those rules, not with real filling.
- Treat it as a screening layer that needs a field or imagery check.

**What would actually improve it.**
1. **Restrict to canal channels.** Only score pixels on the canal itself (narrow buffers around OSM canal lines, excluding farmland and floodplain), so flooded fields are never candidates.
2. **Real labels.** Train and test on visually or field-checked labels, not on threshold rules. Hundreds are needed; the 56 so far (20 Khulna + 36 here) are a start.
3. **Sharper input.** Many khals are narrower than one Sentinel-2 pixel, which limits any 10 m model.

## Round 2: channel-only mask, more labels, and forecast vs detection (12 Dec 2026)

**Channel mask.** The 20 m "core" buffer around mapped waterways (already computed in `_corridor_mask_for_raster`) excluded 8 of 9 flooded-field points from round 1. It kept all 4 filled, 5 of 6 choked and 16 of 17 water points. Training and the point test have a switch: `train_canal_fill_v3.CANDIDATES = "core"` and `canal_visual_point_test.py --candidates core`.

**Round-2 labels.** 64 blind points, channel only, Dec 2024 → Dec 2025 pair, 8 sites. 3 strict, 2 borderline and 3 "stayed water" per site, labelled side by side from early-2025 and early-2026 Esri images. Labels are in `.data/research/canal_strict/visual_sheet_r2_labelled.csv`, with 55 judgeable. Against the hidden key:

| Rule group | Real fill / choke | Water | Field / marsh |
|---|---|---|---|
| Stayed water (rule negative) | 0 | **22 / 22** | 0 |
| Borderline, dropped by strict | 4 (31 %) | 9 (69 %) | 0 |
| Strict loss | 9 (45 %) | 3 (15 %) | 8 (40 %) |

Fields still get in through waterway lines that cross paddies and marsh (Cumilla, Keraniganj, Savar).

**Forecast model on 81 judged channel points** (both rounds; each site held out):

| | AUC real change vs water | AUC real vs water + field | Top-20 % precision (base 27 %) | AUC vs the rule outcome it was trained on |
|---|---|---|---|---|
| Current labels | 0.52 | 0.45 | 25 % | 0.77 |
| Strict labels | 0.52 | 0.46 | 19 % | 0.68 |

The model forecasts where the threshold rule will fire. The rule fires mostly on muddy, seasonal or flooded water, so the forecast has **no skill for real encroachment**, with either label set or mask.

**Detection (nowcast) on the same 81 points.** These measures read off the before/after pair, not forecasts:

| Measure | AUC real change vs water + field |
|---|---|
| **`subpixel_water_fraction_loss`** | **0.95** (filled 0.94, choked 0.97) |
| after NDVI | 0.85 |
| after MNDWI (low = change) | 0.83 |

**Cut-offs on `subpixel_water_fraction_loss`.**
- At **≥ 0.4**, 18 of 21 flagged are real (86%), 18 of 22 real changes are caught, and no fields are flagged.
- At **≥ 0.5**, 15 of 15 are real, 15 of 22 caught.

Two cautions: the cut-offs were chosen on these points, and the sample is enriched with flagged pixels, so precision across all canal pixels will be lower. After NDVI roughly splits choked (mostly ≥ 0.37) from filled (mostly ≤ 0.34).

**Decision.** The forecast model and the 80 m corridor are unchanged; the strict and core options are off by default. The useful product here is a **"detected change in the last year" layer**: sub-pixel water-fraction loss ≥ 0.4 on the 20 m channel, with NDVI to label filled vs choked. It should be confirmed on fresh labelled points before it is shown in the app.

## Fresh-point check of the change detector (12 Dec 2026): failed

Before building the "detected change" layer, I drew a new blind sample with `scripts/canal_detect_validation_sample.py` (seed 47):
- 4 flagged pixels (water-fraction loss ≥ 0.4) and 2 near-miss pixels (0.2–0.4) per site, on the 20 m channel, Dec 2024 → Dec 2025 pair.
- 44 points; 38 judgeable. Labels are in `.data/research/canal_strict/detect_sheet_labelled.csv`.

| Group | Real fill / choke | Water | Field / char |
|---|---|---|---|
| Flagged (≥ 0.4) | **11 / 27 (41 %)** | 8 | 8 |
| Near miss (0.2–0.4) | 5 / 11 (45 %) | 3 | 3 |

On these points, `subpixel_water_fraction_loss` has AUC **0.50** for real change vs the rest (it was 0.95 on the earlier points). After NDVI is 0.61. The earlier 0.95 came from sampling: those points were drawn from rule groups (stayed water vs flagged), so "low loss = water" was built into the sample. Among pixels that already show some loss, the band cannot separate real fill from:
- seasonal paddy (Savar, Mirpur);
- natural chars (Barishal);
- water that Sentinel saw as vegetated in December but Esri shows open in Jan–Feb.

Real change was clear in drained or filled ponds and new embankments (Cumilla, Purbachal, Savar), but the satellite bands do not single those out.

**Decision: the layer is not built.** Nothing in the app changed. A reliable canal-encroachment signal needs either sub-metre imagery or many more labelled points to train a classifier on more than one band. The labels gathered here (185 so far) are the start of that.

## Large label set across sites and years (12 Dec 2026)

**Sample.**
- Matched Esri Wayback releases to Sentinel-2 pairs: 56 site-years with sub-metre images near both scenes (25 sites, 2017–2024).
- `scripts/canal_label_sample.py` drew 6 channel points per site-year: 2 each at water-fraction loss < 0.1, 0.1–0.3 and ≥ 0.3.
- After checking image dates per point, 254 were labelled by Claude in `.data/research/canal_labels/claude_labels.txt`.

**Labels.** water 176, filled 16, choked 18, field/char 14, "not water to begin with" 26, unclear 4. Real change by stratum:

| Stratum | Real |
|---|---|
| Loss < 0.1 | 8 / 84 |
| Loss 0.1–0.3 | 11 / 68 |
| Loss ≥ 0.3 | 15 / 72 |

**Classifier test** (`scripts/canal_label_classifier_test.py`):
- Data: 353 points with all earlier sheets (73 real), 32 raster features (point and 3×3 mean), each site held out in turn.
- Logistic: AUC 0.69, top-20% precision 0.39 (base 0.21).
- GBDT: AUC 0.63.
- On the new unbiased sample only: AUC 0.59 / 0.54.

Real filling is visible in sub-metre images, but 10 m Sentinel-2 bands barely separate it from water, seasonal paddy and chars. More labels of the same kind are unlikely to change this much. Not deployed.

**User check.** Open `http://localhost:8095/review.html` (pilot-viewer server). Points come in this order: real changes first, then fields, "not water", unclear, then water. Agree or correct each one with A/1–5; checks are kept in the browser. Use "Download my checks" to export a CSV.
