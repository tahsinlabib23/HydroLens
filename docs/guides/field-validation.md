# Collecting field labels for CanalWatchAI

This guide describes how to collect real, time-stamped reference observations for the five Bangladesh pilot areas: Sariakandi, Kazipur, Ramchandrapur Khal, Chaktai Khal, and the compact Arial Beel sample. It is designed for a no-purchase workflow. The downloadable GeoJSON is an **empty template**, not sample ground truth. Do not treat satellite classifications, OSM lines, portal drafts, or example values in the template as observations.

## Before collecting

1. Select one pilot area in the dashboard: `sariakandi`, `kazipur`, `ramchandrapur`, `chaktai`, or `arial_beel`. The Arial Beel pilot is a compact sample window within the mapped wetland. Pilot extents are approximate review areas, not official administrative or cadastral boundaries.
2. Plan the visit close to the date of the satellite scene you want to evaluate. The default comparison window is five days before or after the scene date. If the visit is outside that window, the label will not be used for that analysis.
3. Decide in advance whether each sampling area belongs to **calibration** or **holdout**. Keep the two groups in separate places, at least 1,000 m apart. Do not choose holdout locations by looking at the model's answer.
4. Use a phone's GPS and a repeatable field sheet or free GIS tool. No DLRS purchase is needed. Follow local access rules; do not enter unsafe banks, waterways, or private land without permission.

Collect independent examples across the pilot area and across clearly visible classes. Record what is physically present at the observation time, not what a map or model suggests. A label is a reference observation, not a legal finding. Keep personal names and sensitive household details out of the imported properties.

## Classes

| `class` | Record it when | Used by the current binary water comparison? |
| --- | --- | --- |
| `open_water` | Water is visibly exposed at the surveyed point or throughout the mapped patch. | Yes, as water. |
| `bare_fill` | Exposed fill, deposited soil, sand, or bare earth is physically visible. | Yes, as non-water. |
| `built_surface` | A roof, paved surface, or other clearly built surface is physically visible. | Yes, as non-water. |
| `seasonal_waterway` | You have direct, reliable evidence that the location is a seasonal channel, even if it is dry during the visit. Record the observed condition in your field sheet. | No. It is excluded from the current binary score. |
| `vegetation_covered_waterway` | A waterway is obscured by vegetation and its water surface cannot be confirmed from the visit. | No. It is excluded from the current binary score. |
| `unchanged_reference` | The site is a documented stable comparison location, with evidence supporting that status. | No. It is excluded from the current binary score. |

If the class is unclear, do not force it into a binary class. Revisit it or use an excluded class with supporting field evidence. The current validation only scores `open_water` against `bare_fill` and `built_surface`.

## Record geometry and evidence

- Use WGS84 longitude/latitude (EPSG:4326). The importer accepts Point, Polygon, and MultiPolygon features within the selected pilot's approximate review envelope.
- Use a Point for an individually observed location. Add `accuracy_m` when the device reports GPS accuracy; it is accepted only for Points. A Point without `accuracy_m` samples one raster pixel. With `accuracy_m`, validation treats the reported distance as a circular spatial support envelope around the recorded coordinate. All intersected analysis pixels must be valid and agree on the water/non-water prediction; incomplete or mixed support is excluded. This is a conservative spatial check, not a probabilistic GPS-error model.
- Use a Polygon or MultiPolygon only when you have mapped the outline of a homogeneous patch. The comparison summarizes the upper median of valid pixels intersecting the feature; it does not establish a precise boundary. Keep polygons small and within the observed patch.
- Record `observed_at` as an ISO 8601 timestamp with a timezone. For Bangladesh, include `+06:00`; for example, the format is `YYYY-MM-DDTHH:MM:SS+06:00` (replace the placeholders with the actual visit time).
- Give each feature a concise `source` code of 1–40 characters, such as a campaign code that contains no person's name. The source records where the label came from, not who reported it.
- Retain the field sheet, photographs, GPS accuracy, observer method, and any access/permission notes in an appropriate secure location. The application stores structured labels; it does not accept or validate that supporting evidence.

Do not create labels by tracing satellite pixels. A polygon traced from the same image being evaluated is not independent ground truth.

## Download, fill, and import

1. In **Reviewer tools**, choose the correct pilot and select the intended role: **Holdout · evaluation only** or **Calibration · threshold tuning only**.
2. Download **Blank GeoJSON template**. The file has `features: []`; its metadata records the intended pilot and role. The `metadata.example_feature_not_for_import` entry only describes expected properties. Do not move that example into `features` or import the untouched template.
3. Add one GeoJSON Feature for each actual field observation. Each feature needs a supported geometry and a `properties` object with `class`, `observed_at`, and `source`. `accuracy_m` is optional for Point geometry. The dashboard's selected role applies to the file; a feature can specify `validation_role` only when deliberately mixing roles. Prefer separate files per role.
4. If using a GIS editor, export the layer as GeoJSON in WGS84/EPSG:4326. Open the result and confirm it is a `FeatureCollection`, has at least one feature, and contains only real observations for the pilot named in the template metadata.
5. In Reviewer tools, select the matching pilot, choose the same role, select the filled file, enable reviewer actions with the locally configured admin token, then choose **Import labels for selected area**. Never paste the admin token into a file or chat. Imports are rejected if the template's `metadata.region_id` or `metadata.validation_role` does not match the selected pilot and role.
6. Imported observations start as `pending_review`. An independent reviewer must inspect the field record and supporting evidence, then mark accepted labels `field_verified`. Pending labels do not enter validation or calibration. Rejected or duplicate records should not be verified.
7. Run validation on a saved analysis only after the comparison scene and verified observations are time-matched. Pre-designate the holdout set and evaluate it once after any calibration choice; do not tune thresholds in response to holdout metrics.

The importer accepts up to 20,000 features and the dashboard limits the file to 10 MB. Each feature must have a valid timestamp with timezone and an allowed class. If `metadata.region_id` or `metadata.validation_role` is present, it must match the pilot and role selected at import. The region/geometry check is an approximate pilot envelope check, not proof that a point lies in a legally recognized boundary.

## What the numbers can and cannot establish

- A saved analysis is evaluated only against `field_verified` labels close to its later comparison scene (five days by default). The reported confusion counts are record-level; they are not a parcel-area estimate.
- Calibration uses only `open_water` and `bare_fill`/`built_surface` and currently requires at least 10 usable records in each binary class before proposing an MNDWI threshold. This is a software minimum, **not** a statistically justified sample size, power guarantee, or evidence of representative coverage. The proposal is limited to MNDWI and applies only when explicitly passed to a new analysis.
- Holdout records within 1,000 m of time-matched calibration geometries are excluded. This reduces nearby leakage but does not prove statistical independence.
- Point labels without `accuracy_m` score one raster pixel. Point labels with `accuracy_m` use the complete circular support envelope described above; mixed or partly invalid envelopes are excluded rather than forced to a majority class. Polygon labels use the upper median of valid intersecting pixels. This does not model a probability distribution for GPS error or polygon-boundary uncertainty, and satellite support is coarse relative to narrow canals.
- MNDWI calibration uses the same spatial-support rule. A point with `accuracy_m` contributes an MNDWI interval across its support pixels; it is counted at a proposed threshold only when every pixel in that interval yields the same class. Threshold selection maximizes balanced accuracy, then the number of unambiguous calibration labels, then proximity to the current threshold. The report gives both input/support counts and threshold-specific unambiguous counts. A candidate still requires at least 10 unambiguous records per class, which is only a software guard, not a statistically justified sample size.
- These labels do not validate NISAR fusion, SAR thresholds, subpixel canal width, soil maturity, erosion forecasts, flood depth, official warnings, parcel ownership, or legal claims.
- This importer is for field land/water labels only. It does not ingest soil samples, water levels, flow measurements, or rain/river gauge records; those require separately designed data schemas and quality-control workflows.

