# GloFAS cell review · 2026-11-06

This local diagnostic packet compares four sample points on the mapped HydroRIVERS v1 Jamuna main-channel lines with the grid-cell centers returned for those coordinates by the user's accepted non-commercial Open-Meteo Flood API integration.

| Sample | Requested mapped-channel point (lat, lon) | Selected cell center (lat, lon) | Daily flow on 2026-11-06 UTC |
| --- | --- | --- | ---: |
| SAR-1 | 24.851220, 89.640446 | 24.875000, 89.625000 | 1.35 m³/s |
| SAR-2 | 24.823929, 89.655238 | 24.825005, 89.675020 | 3.55 m³/s |
| KAZ-1 | 24.698958, 89.752083 | 24.675003, 89.775024 | 12.49 m³/s |
| KAZ-2 | 24.690804, 89.759196 | 24.675003, 89.775024 | 12.49 m³/s |

The feature collection includes four requested points and three unique selected-cell points. Load `glofas-cells.geojson` in QGIS or another GeoJSON viewer. A local geometric check in UTM zone 46N found the cell footprints overlap HydroRIVERS reaches sharing main-river ID `41067217` (stream order 8): nearest reach IDs are `40980151` (0.211 km), `40985056` (1.914 km), and `40991787` (0.860 km) from the respective cell centers. This supports broad spatial proximity only. Open-Meteo's official documentation identifies GloFAS v4 Seamless as the default, but the response has no grid-cell or river ID and the provider warns that selection within roughly 5 km may choose the wrong river. The exact cell-to-river assignment and the low-flow discrepancy remain unresolved; the operational route stays disabled. Do not enable operational use based on proximity, the values above, or HydroRIVERS attributes alone.

When the local dashboard is running, open `http://127.0.0.1:8022/glofas-cell-review` for an interactive, vector-only map of the returned centers, HydroRIVERS pilot reaches, and official CEMS GloFAS v4.0 large-basin grid cells. The purple CEMS cells are filtered to at least 10,000 km² upstream area. After accepting Open-Meteo's non-commercial terms, the page also has a manual button for a live Open-Meteo research preview. Preview values remain unverified and are not stored or used in project analysis, reports, or warnings. The CEMS layer is static auxiliary context; no CEMS forecast has been downloaded.

HydroRIVERS' average flow is a long-term source attribute; Open-Meteo's values above are one day's modeled discharge, so they are not a direct apples-to-apples comparison. The local interactive review page displays the diagnostic values for human review only. They are not stored in the database, main dashboard summaries, analyses, reports, warnings, or crop advice.

### Official GloFAS v4.0 upstream-area check · 2026-11-06

The official [CEMS auxiliary-data page](https://confluence.ecmwf.int/spaces/CEMS/pages/242067380/Auxiliary+Data) describes the v4.0 upstream-area and local-drainage-direction (LDD) grids as 0.05-degree model context and says auxiliary maps must match the GloFAS version. The cached `uparea_glofas_v4_0.nc` file is 86,495,717 bytes, SHA-256 `e0a90c2f5bc43092241b122317412e6e64b791cba17f35b9b9e5e4ece89be198`; `ldd_glofas_v4_0.nc` is 21,695,538 bytes, SHA-256 `d42e7b02ffcdf190e06de60b64e83b6d4640f3c1a3db570f6299efe463fa06f5`. Each has a 7,200 × 3,000 grid. The upstream-area values are stored in square metres.

| Location/cell | Grid center (lat, lon) | GloFAS v4.0 upstream area | Open-Meteo result |
| --- | --- | ---: | --- |
| Sariakandi original selected cell | 24.875, 89.625 | 56.0 km² | 1.35 m³/s on Nov 6 |
| Sariakandi original selected cell | 24.825, 89.675 | 167.9 km² | 3.55 m³/s on Nov 6 |
| Kazipur original selected cell | 24.675, 89.775 | 84.1 km² | 12.49 m³/s on Nov 6 |
| Sariakandi high-uparea candidate | 24.825, 89.625 | 517,327.7 km² | 4.25, 4.15, 4.06 m³/s on Nov 6–8 |
| Kazipur high-uparea candidate | 24.675, 89.675 | 517,803.8 km² | 0.56, 0.52, 0.49 m³/s on Nov 6–8 |

The current interactive map also includes an official v4.0 upstream-area context overlay filtered at 10,000 km². The nearest such large-basin grid cell to the SAR-1 and SAR-2 selected centers is about 5 km west; the nearest to the Kazipur center is about 10 km west. The Open-Meteo selected-cell CEMS v4.0 upstream areas (56.0, 167.9, and 84.1 km²) are shown in the map popups and table. This comparison strengthens the evidence that the returned centers may be adjacent to the Jamuna trunk rather than on its main GloFAS network cell, but cannot prove which CEMS grid/version Open-Meteo used.

The v4.0 grid places the last two candidate cells near local HydroRIVERS Jamuna samples, whose upstream-area attributes are about 519,800–520,400 km². Open-Meteo returned those same grid centers, but the requested daily discharges remain inconsistent with this large-basin context. Its documentation identifies GloFAS v4 Seamless as the default; each response still lacks a grid-cell or river ID, and the provider warns that a 5 km query may select the wrong river. The version family is documented, but exact cell-to-river alignment and the low-flow discrepancy remain unresolved. Keep `OPEN_METEO_FLOOD_CELL_VALIDATED=false`; the separate manual preview is review-only and no value enters project analysis or reports.

### CEMS access and operational limit

The owner reported an EWDS account and acceptance of the CEMS-FLOODS licence on 2026-11-07. A private EWDS API token is not configured in this workspace and no CEMS forecast has been downloaded. The local setup and request guide is `archive/flood/docs/ewds-api-setup.md`; it instructs the owner to keep the personal token in `%USERPROFILE%\.cdsapirc`. The official dataset page says EWDS/CDS access is not advised or supported for time-critical operation. These files and the Open-Meteo preview are for manual review only; the operational route remains disabled.

### Attribution

Open-Meteo: Copernicus GloFAS v4 via Open-Meteo. Data under CC BY 4.0; summary by CanalWatchAI. See https://open-meteo.com/en/docs/flood-api and https://open-meteo.com/en/licence.

CEMS: Generated using Copernicus Emergency Management Service information 2026. See https://ewds.climate.copernicus.eu/licences/cems-floods and https://confluence.ecmwf.int/spaces/CEMS/pages/242067380/Auxiliary+Data.

HydroRIVERS: This product CanalWatchAI incorporates data from the HydroSHEDS version 1 database which is © World Wildlife Fund, Inc. (2006-2022) and has been used herein under license. WWF has not evaluated the data as altered and incorporated within CanalWatchAI, and therefore gives no warranty regarding its accuracy, completeness, currency or suitability for any particular purpose.

Portions of the HydroSHEDS v1 database incorporate data which are the intellectual property rights of © USGS (2006-2008), NASA (2000-2005), ESRI (1992-1998), CIAT (2004-2006), UNEP-WCMC (1993), WWF (2004), Commonwealth of Australia (2007), and Her Royal Majesty and the British Crown and are used under license. The HydroSHEDS v1 database and more information are available at https://www.hydrosheds.org.
