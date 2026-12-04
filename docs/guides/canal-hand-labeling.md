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
| `canal_label_sheet.csv` | One row per point (210 points, 30 per canal site). Fill in `label`, `confidence`, `imagery_used` and `notes`. |
| `canal_label_points.kml` | The same points for Google Earth Pro. |
| `canal_label_points.geojson` | The same points for QGIS or other GIS tools. |
| `canal_label_key.csv` | Sampling group and model/rule outputs for scoring. **Do not open it while labeling**, so the labels stay independent. |

Points are spread along mapped OSM canal lines: some where the model sees high risk, some where the threshold rules saw water loss, and the rest random. The sheet is shuffled and does not show which is which.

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

Narrow canals (under about 10 m wide) can be hard to judge from Sentinel-2. Use Google Earth for those, or mark them `unclear`.

## Score the model against your labels

After labeling at least 20 points as `filled`, `choked` or `clear`:

```powershell
.\.venv\Scripts\python.exe scripts\build_canal_label_kit.py score
```

It writes `docs/guides/canal-hand-label-score.md` with how well the threshold rule and the model's risk ranking separate encroached points from clear ones. To make a new sample, run `build_canal_label_kit.py build`; this overwrites the sheet, so save filled sheets under another name first.
