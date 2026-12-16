# EWDS / CEMS GloFAS setup

The owner has reported an EWDS account and accepted the CEMS-FLOODS licence. The project already has the public CEMS GloFAS v4.0 upstream-area and local-drainage-direction auxiliary grids for a Jamuna cell review. There is no forecast payload or API credential in the project yet.

## Configure a personal API token on Windows

1. Sign in to the [EWDS API setup page](https://ewds.climate.copernicus.eu/how-to-api) and copy the personal token value shown for your account. The official profile uses `https://ewds.climate.copernicus.eu/api` as the URL and a personal token as the `key` value. EWDS requires the dataset licence to be accepted on its download form before its API can retrieve that dataset.
2. From the project folder, run the local helper and paste the token at its hidden prompt:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\configure_ewds_token.ps1
   ```

   It writes `%USERPROFILE%\.cdsapirc`, applies a current-user-only Windows ACL, refuses to overwrite an existing profile file, and never prints the token. The helper does not access the internet or accept licence terms. If you prefer, create the file manually with the two lines shown on your EWDS profile. Keep the file on this computer and do not paste its contents into chat, source files, or screenshots.

3. From the project folder, install the optional client if needed:

   ```powershell
   .\.venv\Scripts\python.exe -m pip install -r requirements-cems.txt
   ```

4. Start a small, manual research download for the current UTC date:

   ```powershell
   .\.venv\Scripts\python.exe scripts\download_cems_glofas_forecast.py
   ```

   The default request covers the Sariakandi/Kazipur Jamuna context, daily river discharge, and up to 30 lead days. To select another available forecast date or the control forecast, use `--date YYYY-MM-DD` or `--product-type control_forecast`. Downloads are written under `.data\reference\glofas\cems_downloads\`, which is excluded from source control.

5. If EWDS rejects a request because that date/product/format is not currently available, use the dataset's [Download form](https://ewds.climate.copernicus.eu/datasets/cems-glofas-forecast?tab=download), choose the available values, and click **Show API request**. The official form is the source of truth for currently accepted request fields.

## Data-use boundary

The download is for independent model-cell and forecast-context review. The CEMS dataset page says CDS/EWDS access is not advised or supported for time-critical operation. GloFAS is a coarse model product and does not replace FFWC/BWDB gauges or official warnings. This downloader saves an isolated local file; it does not update CanalWatchAI analyses, reports, warning routes, or the Open-Meteo provider. Review the data and mapping before proposing any application integration.

Attribution for redistributed CEMS material: “Generated using Copernicus Emergency Management Service information 2026.” Do not redistribute forecasts without following the [CEMS-FLOODS licence](https://ewds.climate.copernicus.eu/licences/cems-floods).

## Official references

- [EWDS API setup](https://ewds.climate.copernicus.eu/how-to-api)
- [EWDS API examples, including GloFAS forecast requests](https://confluence.ecmwf.int/spaces/CEMS/pages/242067432/EWDS+API)
- [CEMS GloFAS forecast dataset and download form](https://ewds.climate.copernicus.eu/datasets/cems-glofas-forecast?tab=download)
- [CEMS GloFAS v4.0 auxiliary grid data](https://confluence.ecmwf.int/spaces/CEMS/pages/242067380/Auxiliary+Data)

## 14-day forecast skill from GloFAS reforecasts

GloFAS reforecasts (`cems-glofas-reforecast`) re-run the forecast system on past dates, so they give hundreds of 14-day forecasts that include past Jamuna floods. After the token, client and licence steps above (open the reforecast dataset's download form once and accept its licence if asked):

1. Check the requests without sending them:

   ```powershell
   .\.venv\Scripts\python.exe scripts\download_glofas_reforecast.py --dry-run --start-year 2020 --end-year 2020 --months 7
   ```

2. Try one month, then the full monsoon set (defaults: 2004–2022, June–October, control + ensemble, leads 1–14 days, Jamuna box only). EWDS queues requests, so the full set can take hours; re-running skips files already downloaded.

   ```powershell
   .\.venv\Scripts\python.exe scripts\download_glofas_reforecast.py --start-year 2020 --end-year 2020 --months 7
   .\.venv\Scripts\python.exe scripts\download_glofas_reforecast.py
   ```

   Check the year range on the dataset's form and adjust `--start-year/--end-year`. If requests fail with field or value errors, retry with `--month-style name`, or click **Show API request** on the form, save that request as JSON and pass it with `--request-template <file>`; the script then only replaces the date, lead-time and area fields. Use `--kind forecast` for the archived operational forecasts instead.

3. Score the forecasts:

   ```powershell
   .\.venv\Scripts\python.exe scripts\evaluate_glofas_forecast_skill.py
   ```

   This writes `docs/guides/glofas-forecast-skill.md`: for each lead from 1 to 14 days, AUC, Brier skill, hit rate, false-alarm ratio and CSI for the chance of reaching the 2-year flood, plus a comparison with the statistical outlook for the 1-, 3- and 7-day windows. Truth is GloFAS reanalysis at the same cell, so this measures GloFAS against itself; gauge verification still needs FFWC/BWDB data.

## After 10 December 2026 (GloFAS v5 form change)

EWDS warned that the GloFAS reforecast form changes with the v5 release on 10 December 2026: a new "Timespan" option, the 24-hour discharge variable renamed "Average river discharge in the last 24 hours", v4 and v5 side by side, and separate reference and hindcast dates. Requests written for the old form may be rejected.

`scripts/download_glofas_reforecast.py` now stops with instructions when EWDS rejects a request outright, instead of failing every file. To continue:

1. On the dataset's Download form, pick one sample (GloFAS v4 if offered, control reforecast, one date, 24-hour discharge, NetCDF) and click **Show API request**.
2. Save only the request dictionary as JSON, for example `.data/reference/glofas/reforecast/request_template_v5.json`.
3. Rerun the same command with `--request-template <that file>`. The script fills in the dates, leads, area and product; files already downloaded are skipped.

Keep using v4 for the skill test if the form still offers it, so results stay comparable with the 1997–2024 GloFAS v4 reanalysis used everywhere else.

## EWDS form change (GloFAS v5 release, 10 Dec 2026)

`scripts/download_glofas_reforecast.py` now sends the new form, checked against the dataset's `constraints.json` on 12 Dec 2026:

- `timespan: time_mean` is now required.
- The variable is renamed to `average_river_discharge_in_the_last_24_hours`.
- `hydrological_model` is gone.
- Version 4 reforecasts are addressed by a **reference date in 2025**, with the same month and day as the hindcast date (`year`/`month`/`day` plus `hyear`/`hmonth`/`hday`).
- Runs exist only on days 01, 05, 09, 13, 17, 21, 25 and 29.
- **Hindcast years are now 2005–2024.** 2004 is no longer offered for v4, so the script skips it.

Files downloaded before the change came from the earlier reference cycle (same v4 model, a different reforecast run). Treat them as one set unless a comparison shows otherwise.
