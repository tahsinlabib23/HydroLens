# Canal hand-labeling guide

The canal model is trained on threshold rules, not on checked encroachment. A few hundred hand labels give the first real accuracy number. The kit is in `artifacts/canal-label-kit/`:

**Easiest way:** double-click `canal_labeler.html`. Each point has links to Sentinel-2 views at the before and after dates (Copernicus Browser, ±10 days; choose "Use anonymously" or log in), plus Google Maps satellite. Pick a label from the dropdown; labels save in your browser as you go. When you're done (or want to score), click **Export CSV**, then run the score command on the downloaded file:

```powershell
.\.venv\Scripts\python.exe scripts\build_canal_label_kit.py score "$env:USERPROFILE\Downloads\canal_label_sheet_filled.csv"
```

Saved labels live in that browser only. Export now and then as a backup. To regenerate the page after a new `build`, run `scripts\canal_label_page.py`.

| File | Use |
|---|---|
| `canal_labeler.html` | The labeling page described above. |
| `canal_label_sheet.csv` | One row per point (362 points across all 19 canal sites, up to 20 per site). Fill in `label`, `confidence`, `imagery_used` and `notes`. |
| `canal_label_points.kml` | The same points for Google Earth Pro. |
| `canal_label_points.geojson` | The same points for QGIS or other GIS tools. |
| `canal_label_key.csv` | Sampling group and model/rule outputs for scoring. **Do not open it while labeling**, so the labels stay independent. |

Points are spread along mapped OSM canal lines, and every point was water in the before image, so the forecast applies. Some are where the canal model gives the highest chance of loss, some are where the threshold rules saw water loss, and the rest are random. The sheet is shuffled and does not show which is which.

**Rebuilt 6 Dec 2026 for the current model** (19 sites, nodata fix). The hidden key now holds the deployed model's own chance of loss at each point, computed from the before image as in training (`model_loss_prob`). Before, it held a rough index. OSM canal lines are often offset from the 10 m water pixels of narrow khals, so each point is snapped to the wettest pixel within 20 m of the line. That took Cumilla from 1 point to 20, Purbachal from 3 to 20, and Keraniganj from 10 to 19. North Munshiganj still has only 7 points.

**Caveat when scoring:** each site's latest pair is also one of the model's training pairs. The model has seen the satellite-rule labels at these pixels, never hand labels, so its score against hand labels will be somewhat optimistic. The score report says so.

## How to label a point

Compare the imagery around the point at `before_date` and `after_date` (one year apart, both after the monsoon).

| Label | Meaning |
|---|---|
| `filled` | The water surface was replaced by earth, construction, a road or dumped material. |
| `choked` | The water surface is now covered by vegetation (water hyacinth, grass, crops). |
| `clear` | Open water at both dates, or water was gained. |
| `unclear` | You cannot tell: cloud, no imagery near the dates, or the point is not on a canal. |

`confidence`: `high`, `medium` or `low`. `imagery_used`: what you looked at, such as `copernicus-browser S2 2025-12-18 / 2026-12-01` or `google-earth 2024-02`.

## Free imagery that covers the dates

- **Copernicus Browser** (<https://browser.dataspace.copernicus.eu>, free sign-up): Sentinel-2 at 10 m on the exact dates. Search the coordinates, set the date, and use True Color or the "False color (urban)" view. This matches what the model sees.
- **Google Earth Pro** (desktop, free): open `canal_label_points.kml`, then use the clock icon (historical imagery) for sub-metre views. Its dates rarely match exactly; use the closest images on each side and note the dates in `imagery_used`.
- Local knowledge, field visits and dated news photos of evictions or filling are also good evidence; note them in `notes`.
- **Street photos (Mapillary)**: every point has a "Street photos" link. Photos taken from bridges and banks can show whether a patch is floating vegetation, rubbish or solid fill. Coverage varies, and photo dates are shown in the viewer.
- **Drone/aerial imagery (OpenAerialMap, CC BY 4.0)**: points covered by an OpenAerialMap image get a green "Drone/aerial" link with the image date and resolution. Tick "Only points with drone imagery" to work through those first. Coverage checked 6 Dec 2026 (142 of 362 points):

  | Site | Points with imagery | Image dates | Sources |
  |---|---|---|---|
  | Ramchandrapur | 20 of 20 | 2019–2023 | DNCC drone, GPAD |
  | Mirpur / Turag | 20 of 20 | 2019–2024 | DNCC drone, GPAD |
  | Dholai / Shuvadda (Old Dhaka) | 20 of 20 | 2019–2023 | GPAD, Maxar |
  | DND Canal, Demra | 20 of 20 | 2019–2023 | GPAD, AIGEO, Maxar |
  | Purbachal | 20 of 20 | 2019–2023 | GPAD, Maxar |
  | Chaktai (Chattogram) | 15 of 20 | Jun–Sep 2026 | GPAD drone |
  | Keraniganj | 14 of 19 | 2019 | Maxar |
  | Siddhirganj | 13 of 20 | 2019–2023 | GPAD, AIGEO, Maxar |

  Most of these images are older than the label pair (Dec 2025 to Dec 2026), so they show the canal's earlier shape at 1–10 cm, not the change itself. Chaktai's 2026 drone flights fall inside the pair. Write the drone image date in `notes`. To refresh coverage, delete `oam_coverage.json` and rerun `scripts\canal_label_page.py`.

Narrow canals (under about 10 m wide) can be hard to judge from Sentinel-2. Use Google Earth for those, or mark them `unclear`.

## Score the model against your labels

After labeling at least 20 points as `filled`, `choked` or `clear`:

```powershell
.\.venv\Scripts\python.exe scripts\build_canal_label_kit.py score
```

It writes `docs/guides/canal-hand-label-score.md` with how well the threshold rule and the model's risk ranking separate encroached points from clear ones. To make a new sample, run `build_canal_label_kit.py build`; this overwrites the sheet, so save filled sheets under another name first.

## Labels from users' field reports

`scripts/export_report_labels.py` turns reviewed citizen reports into labels in the same format, written to `artifacts/canal-label-kit/from-reports/`. Score them with the same command:

```powershell
.\.venv\Scripts\python.exe scripts\build_canal_label_kit.py score artifacts\canal-label-kit\from-reports\canal_label_sheet.csv
```

- Only reports a reviewer marked **field_verified**, with a GPS point accurate to 30 m or better, are used. "Bare fill" and "built surface" become *filled*, "vegetation-covered waterway" becomes *choked*. "Bank erosion" reports go to `erosion_points.csv` as checks for the erosion model. Flood reports aren't used.
- Agency cases have no point location, so `case_summary.json` only counts them per site (cleared vs dismissed).
- The script warns when one reporter supplies more than half of a site's labels. Public input can be wrong or deliberately false, so review comes first.
- Nothing retrains automatically. Once a few hundred verified labels exist, they can be used to recalibrate or retrain the model, with a held-out-site check before any new version replaces the current one.
