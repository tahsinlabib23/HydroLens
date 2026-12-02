# CanalWatchAI operator runbook

This runbook covers the no-cost, local screening workflow for the five Bangladesh pilots: Sariakandi, Kazipur, Ramchandrapur Khal, Chaktai Khal, and the compact Arial Beel sample. It does not turn preliminary satellite screens into official warnings, measurements, crop advice, or legal evidence.

## Start the local workspace

The current verified workspace instance is running at `http://127.0.0.1:8022/`. Open that address and wait for the header to show **Local API connected**. The dashboard retries its health check up to three times before declaring the API offline; while it starts, the demonstration/loading view may appear briefly. This API runs in a Codex-managed local session, so there may be no separate PowerShell window to find. You do not need to press Ctrl+C for normal use; leave it running and use the dashboard address above.

If the server has stopped, open PowerShell in the project folder and run:

```powershell
.\start-local.ps1 -Port 8022
```

Keep that PowerShell window open. The service is bound to loopback for local use; do not expose it directly to the public internet. Check availability at `http://127.0.0.1:8022/api/v1/health`; the source includes the `same_bangladesh_acquisition_date_pair_guard` capability.

Ports 8014 and 8016 serve older builds, 8017–8021 are previous API sessions. Use port 8022 for the latest source.

If the header says **Local API · update pending**, the page is newer than the Python process serving its API. From the project folder, run `./restart-local.ps1 -Port 8022`. The script checks the port owner, Python environment, exact CanalWatchAI Uvicorn command, and current Windows user before stopping a matching project listener and starting the current source. It reports an error without stopping anything if those checks do not match. Keep the resulting Codex or PowerShell session open while using the dashboard. Do not search for or stop unrelated Python processes. If the project listener is absent, the same command starts it. Do not start another server on a port already in use. Ports 8021 and 8022 share the same local SQLite database, so submit jobs from only one dashboard at a time.


The dashboard's provider and source panels show which cached references and public services are available. Missing or stale sources should stay visibly unavailable; do not replace them with guessed values.

## Create a paired satellite screen

1. Choose a monitoring module in the left sidebar, then select its Bangladesh pilot from the workspace selector. CharLife contains Sariakandi and Kazipur; CanalWatch contains Ramchandrapur Khal, Chaktai Khal, and the compact Arial Beel sample. Pilot rectangles are approximate review areas, not official boundaries.
2. In **Find satellite scenes**, search Sentinel-2 for a date range that covers the change you want to review. Inspect dates, cloud coverage, valid overlap, and quicklooks before choosing an earlier reference and later comparison. A swipe control appears only for two Sentinel-2 quicklooks from the same MGRS tile with nearly matching footprints; its range slider also works from the keyboard. If those checks fail or a preview cannot load, inspect the separate images instead. Every quicklook is a provider-rendered scene-selection aid, not an analysis raster or calibrated measurement.
3. Sentinel-1 is optional. Search the radar catalog separately and choose a temporally appropriate pair when one exists. Radar quicklooks are display aids, not calibrated analysis imagery. NISAR is separate context and only descriptive when it falls within the configured five-day comparison window.
4. Leave the MNDWI override empty unless an independently reviewed calibration proposal exists for this analysis. A proposal is not an automatic model update.
5. Select **Run paired screening** and wait for the job to finish. Review optical and radar coverage before interpreting any candidate area. Low or incomplete coverage can make a screen unsuitable for review.
6. Treat every result as `preliminary_screening_pending_field_verification`. A water-to-land transition does not establish filling, construction, cause, ownership, legal status, or an exact event date. The high-backscatter layer is not a building detector.

For a feature-level optical context check, first build or load the pilot's 24-month optical history. Turn on **Candidate water-to-land change**, click one parent candidate polygon, then choose **Plot this candidate’s monthly spectral sample** in its popup. The API reuses the saved history's monthly scene choices and clips each sample to that polygon; while it runs, its progress text reports the month being sampled. Months with fewer than three valid feature pixels or less than 50% valid feature coverage are omitted from the chart. This is a descriptive sample of an unverified candidate; it does not confirm the event or validate the classifier. Very small features may have no chartable months. When the chart loads, select **Download candidate review PDF** to export the saved analysis with that candidate chart and its coverage caveats; the PDF remains a preliminary review artifact, not legal evidence.

The paired screen, review PDF, GeoTIFF, and review ZIP are available from the saved-analysis panel. To check the ZIP manifest and artifact hashes without extracting the archive:

```powershell
python scripts/verify_review_bundle.py .\path\to\review-bundle.zip
```

The hashes detect file mismatches against the included manifest. They are not a digital signature, source-authenticity check, or legal certification.

## Field reports and reference data

The NASA IMERG panel shows the newest cached day and the UTC timestamp and date window of the last successful catalog refresh recorded in the local manifest. It shows a seven-day nearest-cell accumulation only when all seven consecutive UTC days have a daily center-cell estimate and 48/48 half-hour samples; this is coarse satellite context, not a gauge total or flood warning. Check the dates and sample counts before interpreting either view.

The **Jamuna river-flow context · GloFAS** is disabled for operational use. The owner accepted Open-Meteo's non-commercial [terms](https://open-meteo.com/en/terms) and CC BY 4.0 [attribution requirements](https://open-meteo.com/en/licence), and reports an EWDS account with CEMS-FLOODS acceptance. The local [model-cell review map](http://127.0.0.1:8022/glofas-cell-review) shows CEMS GloFAS v4.0 static upstream-area/LDD context next to the Open-Meteo selected cells. The selected cell centers map to only 56.0, 167.9, and 84.1 km² in that CEMS v4.0 grid; nearby Jamuna trunk cells exceed 517,000 km². This context does not prove which grid/version Open-Meteo used. The review map also has a **Fetch current model reference** button for Sariakandi or Kazipur. The preview is on-demand, review-only, cached in memory, and excluded from analyses, reports, warnings, and database records. Keep `OPEN_METEO_FLOOD_CELL_VALIDATED=false`; the ordinary reference endpoint remains disabled until the exact cell is reconciled and the flow discrepancy is resolved. The [dated cell-review packet](../../artifacts/glofas-cell-review-2026-11-06/README.md) and [EWDS setup guide](ewds-api-setup.md) explain the optional manual CEMS forecast path. The core satellite screens and reports for all five pilots do not require an EWDS token or forecast. The local EWDS API token is not configured and no CEMS forecast is downloaded. CEMS states its EWDS/CDS access is not intended for time-critical operations. GloFAS remains simulated regional context, never BWDB/FFWC gauge readings, local warnings, erosion forecasts, or analysis inputs.

- Community reports saved from the dashboard remain pending review. Do not treat them as calibration labels or verified measurements.
- Collect field labels only from real, time-stamped observations. Use the empty region-specific template and the [field-validation guide](field-validation.md); keep calibration and holdout records separate and mark labels verified only after independent review.
- Measurement imports are stored separately and are not analysis or forecast inputs. Follow the [field-measurements guide](field-measurements.md).
- BAMIS links are regional seasonal references, not crop-safety windows or site-specific planting advice. The automatic-gauge panel separately counts pilot-upazila name matches and labels district-only rows; current data show no exact pilot-upazila matches, and the source lists no station coordinates. Treat any returned readings as district context, not nearest-station values, rainfall surfaces, warnings, or analysis inputs.
- FFWC pages are manual references until the project owner obtains the official API documentation and written no-cost access terms, and BWDB confirms station identity, hydrological connection, units, datum, and quality fields. The app does not ingest values copied from the pages.
- NASA IMERG daily rainfall is an approximately 11 km public satellite estimate. To refresh from PowerShell, run `.\.venv\Scripts\python.exe scripts\download_imerg_daily.py --days 7` from the project folder. It reuses valid cached granules and downloads only missing files. Earthdata credentials and the GES DISC EULA must be configured on the account used by this project. For dashboard refreshes and other reviewer actions, open **Field observations → Reviewer tools**, then enter the `API_ADMIN_TOKEN` value from the project `.env` in **Local admin token**. The page keeps it in memory and sends it only to the local API. Never paste it into chat. If the catalog has no newer complete daily granule, the cache correctly stays on its latest available date.
- OSM, HydroRIVERS, HydroBASINS, and geoBoundaries are contextual data with the attribution and license notices shown in the app. They do not define parcels or legal waterway edges. Paid DLRS map copies are excluded from this project.
- The Ministry of Land's Smart Bhumi Naksha viewer is linked for manual land-use/zoning lookup. Coverage and map reuse rights are unverified; do not scrape, import, or treat it as cadastral/legal evidence. Skip any action that asks for payment.

## Bangla audio and phone service

The dashboard's **Voice options preview only** section links to the local [Bangla speaker review page](http://127.0.0.1:8022/guide/ivr-audio-review). It lists all eight machine-generated WAV drafts, Bengali scripts, and per-clip review fields. Notes stay in the open page until the reviewer downloads the JSON; the page does not upload them. A Bangladesh-local Bangla speaker must review wording, dialect, pronunciation, and clarity before any public use. Return the downloaded JSON to the project owner for corrections. The browser menu is not a phone service. Outbound calls or inbound keypad menus remain unavailable until a telephony account, approved caller ID/number, public HTTPS webhook, allowlist, and reviewed prompts are configured. No paid gateway or public endpoint is configured by this runbook.

## What this local workflow does not provide

It does not produce calibrated AI classifications, an erosion forecast, crop recommendation, local soil maturity/accretion age, drainage-impact estimate, official flood alert, cadastral overlay, signed legal dossier, or live phone/SMS service. Those claims require the missing agency access, locally verified maps, ground observations and measurements, model calibration, legal review, or approved telephony setup described in [Getting Required Inputs](../../GETTING_REQUIRED_INPUTS.md).
