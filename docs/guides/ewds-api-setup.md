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
