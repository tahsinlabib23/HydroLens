from __future__ import annotations

import hmac
import hashlib
import io
import json
import logging
import math
import re
import subprocess
import sys
import threading
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import httpx
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from shapely.geometry import Point, shape

from . import settings
from . import admin_context, bank_forecast, bank_shift, bamis_rainfall, barc_crop_suitability, basemap, chirps_rainfall, crop_calendars, event_spectral_history, flood_discharge, hydrobasins_context, hydrorivers_context, imerg_rainfall, ivr_prompts, ml_classifier, nisar, nisar_context, osm_context, osm_topology, osm_wetland_context, soilgrids, surface_water, terrain, water_history, water_persistence
from .controllers import register_controllers
from .analysis import run_analysis_and_persist
from .spectral_history import build_spectral_history
from .catalog import COLLECTIONS, get_item, provider_status as catalog_status, search_scenes, summarize_item
from .database import (analyses, baselines, engine, field_measurements, init_db, jobs, microzones, now_iso, observations,
                       regions, row_dict, scenes, create_job, update_job)
from .geo import allowed_upload_region, region_geometry, validate_geojson_baseline
from .land_units import estimated_land_units
from .reporting import build_analysis_pdf
from . import sms, telephony
from .weather import forecast_for_region, provider_status as weather_provider_status


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
# GDAL may include signed cloud-asset query strings in informational error logs.
# Keep those credential-bearing URLs out of redirected local server logs.
logging.getLogger("rasterio._env").setLevel(logging.WARNING)
logging.getLogger("rasterio._err").setLevel(logging.WARNING)
logger = logging.getLogger("canalwatchai")
ROOT = settings.ROOT_DIR
BANGLADESH_TIMEZONE = timezone(timedelta(hours=6), name="Bangladesh Standard Time")
app = FastAPI(title="CanalWatchAI", version="0.3.0",
              description="Local-first public satellite screening and field observation API.",
              docs_url="/api/docs", redoc_url="/api/redoc")


@app.middleware("http")
async def limit_request_size(request: Request, call_next):
    size = request.headers.get("content-length")
    if size and size.isdigit() and int(size) > settings.MAX_GEOJSON_BYTES + 256_000:
        return Response("Request body is too large.", status_code=413)
    return await call_next(request)


@app.on_event("startup")
def startup() -> None:
    init_db()
    _recover_nisar_jobs()


def get_region(region_id: str) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(regions).where(regions.c.id == region_id)).first()
    if row is None:
        raise HTTPException(404, f"Unknown monitoring area: {region_id}")
    region = row_dict(row)
    configured = settings.REGIONS.get(region_id, {})
    region["aoi_scope"] = configured.get("aoi_scope", "Approximate pilot review area; not a parcel or navigation boundary.")
    region["aoi_notice"] = configured.get("aoi_notice", "Approximate pilot review area; not a parcel or navigation boundary.")
    region["map_zoom"] = configured.get("map_zoom", 14 if region["module"] == "canalwatch" else 12)
    return region


def require_admin(token: str | None) -> None:
    if not settings.API_ADMIN_TOKEN:
        raise HTTPException(503, "Admin actions are disabled. Set a long random API_ADMIN_TOKEN in .env first.")
    if not token or not hmac.compare_digest(token, settings.API_ADMIN_TOKEN):
        raise HTTPException(401, "Admin token is missing or invalid.")


def public_region(region: dict[str, Any]) -> dict[str, Any]:
    public = {key: region[key] for key in ("id", "label", "module", "district", "upazila", "center", "bbox", "geometry_json", "aoi_source")}
    public["aoi_scope"] = region.get("aoi_scope", "Approximate pilot review area; not a parcel or navigation boundary.")
    public["aoi_notice"] = region.get("aoi_notice", "Approximate pilot review area; not a parcel or navigation boundary.")
    public["map_zoom"] = region.get("map_zoom", 14 if region["module"] == "canalwatch" else 12)
    return public


def providers() -> dict[str, Any]:
    jrc = surface_water.status()
    jrc_history = water_history.status()
    jrc_persistence = water_persistence.status()
    soil = soilgrids.status()
    terrain_data = terrain.status()
    nisar_provider = nisar.provider_status()
    nisar_local = nisar_context.status()
    glofas_auxiliary_ready = (
        (ROOT / ".data" / "reference" / "glofas" / "uparea_glofas_v4_0.nc").is_file()
        and (ROOT / ".data" / "reference" / "glofas" / "ldd_glofas_v4_0.nc").is_file()
    )
    glofas_forecast_dir = ROOT / ".data" / "reference" / "glofas" / "cems_downloads"
    glofas_forecast_files = sorted(glofas_forecast_dir.glob("*.nc")) if glofas_forecast_dir.is_dir() else []
    ewds_config_present = (Path.home() / ".cdsapirc").is_file()
    return {
        "satellite_catalog": {**catalog_status(), "status": "available"},
        "nisar": {"name": "NASA-ISRO NISAR", **nisar_provider,
                  "available_aoi_layers": nisar_local["available_aoi_layers"],
                  "required_aoi_layers": nisar_local["required_aoi_layers"],
                  "regions_with_aoi_layers": nisar_local["regions_with_aoi_layers"],
                  "quality_mask_regions": nisar_local["quality_mask_regions"],
                  "quality_mask_valid_sample_regions": nisar_local["quality_mask_valid_sample_regions"],
                  "local_context_notice": (f"{nisar_local['available_aoi_layers']}/{nisar_local['required_aoi_layers']} AOI-clipped HH/HV layers are installed; mask files are present for {nisar_local['quality_mask_region_count']}/{nisar_local['required_aoi_layers'] // 2} pilots and at least one installed scene has valid samples in {len(nisar_local['quality_mask_valid_sample_regions'])}/{nisar_local['required_aoi_layers'] // 2}. Time-matched comparison requires valid mask pixels and never changes screen classes, area, or confidence.")},
        "jrc_surface_water": {"name": "JRC Global Surface Water",
                              "status": "available" if jrc["configured"] else "needs_download",
                              "configured": jrc["configured"], "available_files": jrc["available_files"],
                              "required_files": jrc["required_files"],
                              "notice": ("Local 1984–2024 occurrence/transition and 2024 seasonality tiles are ready." if jrc["configured"]
                                         else f"Run python scripts/download_gsw.py to fetch the public pilot tiles ({jrc['available_files']}/{jrc['required_files']} files present).")},
        "jrc_water_history": {"name": "JRC annual/monthly water history",
                              "status": jrc_history["status"],
                              "configured": jrc_history["status"] == "available",
                              "available_files": jrc_history["available_files"],
                              "required_files": jrc_history["required_files"],
                              "notice": (f"AOI-clipped 30 m chronology: {jrc_history['yearly_period']} and {jrc_history['monthly_period']}; the history ends in 2024 and is not a forecast."
                                         if jrc_history["status"] == "available" else
                                         f"Run python scripts/download_gsw_history.py for Bangladesh AOI clips ({jrc_history['available_files']}/{jrc_history['required_files']} files present).")},
        "jrc_water_persistence": {"name": "JRC observed non-water streak context",
                                  "status": jrc_persistence["status"],
                                  "configured": jrc_persistence["status"] == "available",
                                  "available_aoi_pairs": jrc_persistence["available_aoi_pairs"],
                                  "required_aoi_pairs": jrc_persistence["required_aoi_pairs"],
                                  "notice": (f"Annual and monthly streak rasters are installed for {jrc_persistence['available_aoi_pairs']}/{jrc_persistence['required_aoi_pairs']} Bangladesh pilot AOIs. These are observed class runs, not land age or forecasts."
                                             if jrc_persistence["status"] == "available" else
                                             f"Run {jrc_persistence['download_command']} after the local JRC history clips are present to build non-water streak rasters.")},
        "soilgrids": {"name": "ISRIC SoilGrids topsoil context",
                      "status": "available" if soil["configured"] else "needs_download",
                      "configured": soil["configured"], "available_files": soil["available_files"],
                      "required_files": soil["required_files"], "resolution_m": soil["resolution_m"],
                      "notice": ("250 m modeled topsoil organic-carbon and clay context is installed for the Bangladesh pilot AOIs; not a field sample, soil-age estimate, or crop recommendation." if soil["configured"]
                                 else f"Run python scripts/download_soilgrids.py to fetch public Bangladesh pilot subsets ({soil['available_files']}/{soil['required_files']} files present).")},
        "terrain": {"name": "Copernicus DEM GLO-30 surface context",
                    "status": ("available" if terrain_data["configured"] else
                               "partial" if terrain_data["available_aoi_subsets"] else "needs_download"),
                    "configured": terrain_data["configured"],
                    "available_aoi_subsets": terrain_data["available_aoi_subsets"],
                    "required_aoi_subsets": terrain_data["required_aoi_subsets"],
                    "resolution_m": terrain_data["resolution_m"],
                    "notice": (f"30 m DSM surface-relief context is installed for "
                               f"{terrain_data['available_aoi_subsets']}/{terrain_data['required_aoi_subsets']} Bangladesh pilot AOIs. "
                               "It is not hydrologically conditioned and cannot resolve narrow canals or estimate flood depth."
                               if terrain_data["available_aoi_subsets"] else
                               "Run python scripts/download_copdem.py to cache public 30 m DSM windows for configured Bangladesh pilot AOIs.")},
        "osm_waterways": osm_context.provider_status(),
        "osm_wetlands": osm_wetland_context.provider_status(),
        "hydrorivers": hydrorivers_context.provider_status(),
        "hydrobasins": hydrobasins_context.provider_status(),
        "imerg_rainfall": imerg_rainfall.provider_status(),
        "chirps_rainfall": chirps_rainfall.provider_status(),
        "weather": weather_provider_status(),
        "glofas_openmeteo": flood_discharge.provider_status(),
        "glofas": {"name": "Copernicus GloFAS river-flow forecast",
                   "status": "reference_only",
                   "configured": (ROOT / "artifacts" / "glofas-cell-review-2026-11-06" / "glofas-v4-network.geojson").is_file(),
                   "auxiliary_grid_configured": glofas_auxiliary_ready,
                   "forecast_configured": bool(glofas_forecast_files),
                   "forecast_file_count": len(glofas_forecast_files),
                   "ewds_client_config_detected": ewds_config_present,
                   "cems_floods_terms_accepted": settings.CEMS_FLOODS_TERMS_ACCEPTED,
                   "viewer_url": "https://global-flood.emergency.copernicus.eu/glofas-forecasting/",
                   "registration_url": "https://global-flood.emergency.copernicus.eu/accounts/signup/",
                   "dataset_url": "https://ewds.climate.copernicus.eu/datasets/cems-glofas-forecast?tab=overview",
                   "terms_url": "https://ewds.climate.copernicus.eu/licences/cems-floods",
                   "general_terms_url": "https://ewds.climate.copernicus.eu/licences/terms-of-use-cems",
                   "api_setup_url": "https://ewds.climate.copernicus.eu/how-to-api",
                   "auxiliary_data_url": "https://confluence.ecmwf.int/spaces/CEMS/pages/242067380/Auxiliary+Data",
                   "documentation_url": "https://confluence.ecmwf.int/display/CEMS/CEMS-Flood+Data+User+Guide",
                   "notice": ("The owner reports an EWDS account and CEMS-FLOODS licence acceptance. The local project includes a CEMS GloFAS v4.0 static upstream-area/drainage grid for Jamuna cell review. "
                              "GloFAS is regional model context for large river catchments: the current documented grid is about 0.05° (~5 km), "
                              "and ECMWF recommends it mainly for basins over 10,000 km². It may help frame Jamuna conditions after the model point and "
                              "upstream area are checked; it cannot resolve urban khals or the Arial Beel sample, provide local water level, or replace "
                              "Bangladesh FFWC/BWDB warnings. CEMS states its information is not an authorized national/regional warning. "
                              f"{'EWDS licence acceptance is recorded' if settings.CEMS_FLOODS_TERMS_ACCEPTED else 'record the CEMS-FLOODS licence acceptance before using CEMS data'}. "
                              f"{'An EWDS API config file is present, but access has not been verified' if ewds_config_present else 'No EWDS API config file is present'}. "
                              f"{len(glofas_forecast_files)} local forecast file(s) detected; downloaded data remain manual references and are not imported. "
                              "The static grid is context only and the account API is not recommended for time-critical operation. Open-Meteo is a separate feed: its non-commercial terms are "
                              f"{'accepted' if settings.OPEN_METEO_FLOOD_NONCOMMERCIAL_ACCEPTED else 'not accepted'} and its model-cell mapping is "
                              f"{'validated' if settings.OPEN_METEO_FLOOD_CELL_VALIDATED else 'pending review'}. This dashboard entry is a manual CEMS reference only.")},
        "ffwc": {"name": "Bangladesh FFWC / BWDB", "status": "needs_registration_and_official_docs",
                 "configured": False,
                 "configuration_values_present": bool(settings.FFWC_API_BASE_URL and settings.FFWC_STATIONS_PATH and settings.FFWC_LEVELS_PATH),
                 "registration_url": "https://api.ffwc.gov.bd/",
                 "support_email": "api.support@bwdb.gov.bd",
                 "notice": "FFWC provides API documentation after registration, but its public portal does not state whether access or use is free. Confirm costs before proceeding; no paid access or data order is authorized. Until official routes, response schema, and authorization details are supplied, no live values are imported and no endpoint/auth scheme is guessed."},
        "bwdb_hydrology_archive": {"name": "BWDB historical water-level archive",
                                   "status": "reference_only", "configured": True,
                                   "portal_url": "https://hydrology.bwdb.gov.bd/index.php?SUBID=132&id=134&pagetitle=water_level_data_view&sub2=213",
                                   "summary_url": "https://hydrology.bwdb.gov.bd/index.php?pagetitle=water_level&sub3=1",
                                   "availability_url": "https://www.hydrology.bwdb.gov.bd/includes/water_level_data_available_print.php",
                                   "realtime_availability_url": "https://www.hydrology.bwdb.gov.bd/includes/water_level_rt_data_available_print.php?dist=&river=",
                                   "recent_view_url": "https://hydrology.bwdb.gov.bd/index.php?pagetitle=water_level_data_view",
                                   "rate_url": "https://hydrology.bwdb.gov.bd/index.php?id=225&pagetitle=rate_of_data&subid=131",
                                   "registration_url": "https://hydrology.bwdb.gov.bd/index.php?id=76&pagetitle=registration&subid=131",
                                   "registration_fee_bdt": 200,
                                   "registration_fee_checked_date": "2026-11-05",
                                   "station_reference_print_date": "2026-02-26",
                                   "realtime_reference_print_date": "2026-02-19",
                                   "station_references": [
                                       {"region_id": "sariakandi", "site_label": "Sariakandi", "stations": [
                                           {"id": "SW15J", "name": "Mathurpara-Milanpur", "river": "Brahmaputra-Jamuna",
                                            "distance_km_from_approx_center": 2.82, "archive_last_date": "2026-01-31",
                                            "note": "Not listed in the printed real-time availability register; the manual viewer showed an August 2026 table, so the source views disagree."}]},
                                       {"region_id": "kazipur", "site_label": "Kazipur", "stations": [
                                           {"id": "SW49A", "name": "Kazipur", "river": "Brahmaputra-Jamuna",
                                            "distance_km_from_approx_center": 5.60, "archive_last_date": "2026-01-31",
                                            "note": "Not listed in the printed real-time availability register."}]},
                                       {"region_id": "ramchandrapur", "site_label": "Ramchandrapur Khal", "stations": [
                                           {"id": "SW302", "name": "Mirpur", "river": "Turag",
                                            "distance_km_from_approx_center": 2.13, "archive_last_date": "2026-01-31",
                                            "realtime_register_last_date": "2026-02-18",
                                            "note": "Register proximity only; connection from the Turag to Ramchandrapur Khal has not been verified."}]},
                                       {"region_id": "chaktai", "site_label": "Chaktai Khal", "stations": [
                                           {"id": "SW153", "name": "Chittagong", "river": "Karnafuli",
                                            "distance_km_from_approx_center": 3.01, "archive_last_date": "2016-03-14",
                                            "note": "Nearest listed candidate, but the printed archive shows records only from 2016-02-03 to 2016-03-14."},
                                           {"id": "SW152.2", "name": "Kalurghat", "river": "Karnafuli",
                                            "distance_km_from_approx_center": 7.98, "archive_last_date": "2026-01-31",
                                            "realtime_register_last_date": "2026-02-18",
                                            "note": "Longer archive coverage, but farther from the approximate pilot center; local canal connection is unverified."}]},
                                       {"region_id": "arial_beel", "site_label": "Arial Beel sample", "stations": [],
                                        "note": "No gauge candidate has been selected for the wetland sample. Ask BWDB to identify free, current stations and confirm their hydrologic connection before using any readings."}
                                   ],
                                   "notice": ("Public station-selected records are available in the official BWDB hydrology viewer. "
                                              "On 2026-11-03, Mathurpara-Milanpur (SW15J) showed daily values through 2026-08-31 in mMSL, "
                                              "but the printed station-availability register lists coverage only through 2026-01-31. "
                                              "These are station references for agency confirmation, not live telemetry or hydrologically verified connections. "
                                              "Check the current station summary and both coverage registers; no archive values are imported into analysis or warnings, "
                                              "and mMSL must not be mixed with another datum without an official conversion. BWDB's published rate chart lists fees for some requested historical data; check before requesting anything, as no paid data order is authorized. "
                                              "The separate BWDB Hydrology portal registration page lists a ৳200 fee as checked 2026-11-05; do not register or request paid products under the no-spend plan. This is separate from FFWC API pricing, which is not published.")},
        "earth_engine": {"name": "Google Earth Engine", "status": "needs_cloud_project_and_authentication",
                         "configured": bool(settings.GOOGLE_EE_PROJECT)},
        "deep_models": ml_classifier.model_status(),
        "crop_calendar": {"name": "BAMIS regional crop-weather calendars", "status": "reference_only",
                          "configured": True,
                         "notice": "BAMIS seasonal calendars, BARC regional crop-zoning pages, upazila-level BARC suitability classes, and available BARC area-class tables are shown as references. Numeric suitability values have no stated unit or vintage in the live API. None is char/field-specific or a planting window, safety recommendation, or analysis input."},
        "barc_climate": {"name": "BARC Climate Information Management System · BMD daily weather",
                         "status": "reference_only", "configured": False,
                         "portal_url": "https://apps.barc.gov.bd/climate/",
                         "notice": "BARC's public Climate Information Management System lists daily temperature, rainfall, humidity, cloud, wind, sunshine, PET, and radiation data, and says the daily data are collected from BMD. Viewing requires account signup. The public page does not state access fees, reuse terms, data coverage, station metadata, or an API/export contract. No account or observations are configured or imported; request written no-cost access and display terms before using this as reference context. This is not an FFWC gauge or warning."},
        "administrative_boundaries": admin_context.provider_status(),
        "cadastral": {"name": "Paid cadastral map layer (excluded)", "status": "not_configured",
                      "configured": False,
                      "notice": "Paid DLRS map copies are excluded from the active plan. Free OpenStreetMap waterway lines and approximate AOIs remain available for context; no parcel or legal boundary is loaded. User-supplied GeoJSON remains an unverified reference until independently reviewed."},
        "telephony": {"name": "Twilio Voice", "status": "available" if telephony.configured() else "needs_credentials_and_https_webhook",
                      "configured": telephony.configured(), "allowlisted_destinations": len(settings.TWILIO_ALLOWED_TO),
                      "local_greeting_audio_configured": settings.TWILIO_BN_AUDIO_URL.startswith("https://"),
                      "local_menu_audio_configured": settings.TWILIO_BN_MENU_AUDIO_URL.startswith("https://"),
                      "local_observation_audio_configured": settings.TWILIO_BN_OBSERVATION_AUDIO_URL.startswith("https://"),
                      "notice": "The three-choice menu reports crop-calendar availability, bank/channel measurement availability, or records an anonymous report. It uses Bengali (India) speech unless local HTTPS Bangla audio URLs are configured. It does not provide unvalidated crop advice or retreat speeds."},
        "sms": sms.provider_status(),
    }


@app.get("/api/v1/refresh-status")
def refresh_status():
    from .refresh_status import snapshot
    return snapshot()


@app.get("/api/v1/health")
def health() -> dict[str, Any]:
    try:
        with engine.connect() as connection:
            connection.exec_driver_sql("SELECT 1")
        database = "ok"
    except Exception as exc:
        logger.exception("Database health check failed")
        database = f"error: {type(exc).__name__}"
    return {"status": "ok" if database == "ok" else "degraded", "database": database,
            "version": app.version, "time": datetime.now(timezone.utc).isoformat(),
            "runtime_capabilities": {
                "radar_pair_min_separation_hours": 24,
                "analysis_list_order": "acquisition_datetime",
                "sar_lee_sigma_prefilter": True,
                "sentinel1_sdwi_diagnostic": True,
                "subpixel_water_fraction_unmixing": True,
                "sentinel2_monthly_spectral_history": True,
                "candidate_feature_spectral_history": True,
                "same_bangladesh_acquisition_date_pair_guard": True,
                "jrc_bank_shift_transects": True,
                "nisar_valid_sample_mask_diagnostic": True,
                "field_measurements_review_workflow": True,
                "chirps_historical_rainfall_reference": True,
            },
            "providers": providers()}


@app.get("/api/v1/providers")
def get_providers() -> dict[str, Any]:
    return providers()


# Regions created only to train/test the canal model (scripts/generate_canal_year_pairs.py --training-sites).
TRAINING_AOI_SOURCE = "canal_model_training_site"


@app.get("/api/v1/regions")
def list_regions(include_training: bool = False) -> list[dict[str, Any]]:
    with engine.connect() as connection:
        rows = connection.execute(select(regions).order_by(regions.c.label)).all()
    out = [row_dict(row) for row in rows]
    if not include_training:
        out = [r for r in out if r.get("aoi_source") != TRAINING_AOI_SOURCE]
    return [public_region(r) for r in out]


@app.get("/api/v1/regions/{region_id}")
def region_detail(region_id: str) -> dict[str, Any]:
    return public_region(get_region(region_id))


@app.get("/api/v1/reference/surface-water/{region_id}")
def surface_water_reference(region_id: str) -> dict[str, Any]:
    region = get_region(region_id)
    summary = surface_water.summarize_region(region)
    if summary.get("missing_files"):
        summary["status"] = "partial" if any(summary.get(key) for key in ("occurrence", "seasonality_2024")) else "not_downloaded"
    return summary


@app.get("/api/v1/reference/osm-waterways/{region_id}")
def osm_waterway_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return osm_context.summarize_region(region_id)


@app.get("/api/v1/reference/osm-waterways/{region_id}/geojson")
def osm_waterway_geojson(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    result = osm_context.load_geojson(region_id)
    if result is None:
        raise HTTPException(404, "No local OSM waterway GeoJSON is available for this pilot area.")
    return result


@app.get("/api/v1/reference/osm-wetlands/{region_id}")
def osm_wetland_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return osm_wetland_context.summarize_region(region_id)


@app.get("/api/v1/reference/osm-wetlands/{region_id}/geojson")
def osm_wetland_geojson(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    result = osm_wetland_context.load_geojson(region_id)
    if result is None:
        raise HTTPException(404, "No local OSM wetland polygon is available for this pilot area.")
    return result


@app.get("/api/v1/reference/hydrorivers/{region_id}")
def hydrorivers_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return hydrorivers_context.summarize_region(region_id)


@app.get("/api/v1/reference/hydrorivers/{region_id}/geojson")
def hydrorivers_geojson(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    result = hydrorivers_context.load_geojson(region_id)
    if result is None:
        raise HTTPException(404, "No local HydroRIVERS context GeoJSON is available for this pilot area.")
    return result


@app.get("/api/v1/reference/real-erosion/geojson")
def real_erosion_geojson() -> dict[str, Any]:
    from . import real_erosion
    result = real_erosion.load_geojson()
    if result is None:
        raise HTTPException(404, "The REAL erosion layer is not installed: run scripts/compare_real_erosion.py.")
    return result


@app.get("/api/v1/reference/bank-risk/geojson")
def bank_risk_geojson() -> dict[str, Any]:
    from . import real_erosion
    result = real_erosion.load_bank_risk()
    if result is None:
        raise HTTPException(404, "The bank-risk layer is not built: run scripts/build_bank_risk_strips.py.")
    return result


@app.get("/api/v1/reference/erosion-probability/geojson")
def erosion_probability_geojson() -> dict[str, Any]:
    from . import real_erosion
    result = real_erosion.load_erosion_probability()
    if result is None:
        raise HTTPException(404, "The erosion probability layer is not built: run scripts/build_erosion_probability.py.")
    return result


@app.get("/api/v1/reference/cegis-hotspots/geojson")
def cegis_hotspots_geojson() -> dict[str, Any]:
    from . import real_erosion
    result = real_erosion.load_hotspots()
    if result is None:
        raise HTTPException(404, "The CEGIS hotspot layer is not installed.")
    return result


@app.get("/api/v1/reference/cegis-2026/geojson")
def cegis_2026_geojson() -> dict[str, Any]:
    """CEGIS 2026 predicted erosion areas at upazila level (scripts/build_cegis_2026_sites.py)."""
    path = settings.DATA_DIR / "reference" / "cegis_2026" / "cegis_2026_sites.geojson"
    if not path.is_file():
        raise HTTPException(404, "The CEGIS 2026 layer is not built: run scripts/build_cegis_2026_sites.py.")
    return json.loads(path.read_text(encoding="utf-8"))


@app.get("/api/v1/reference/glofas-cell-review/geojson")
def glofas_cell_review_geojson() -> dict[str, Any]:
    path = ROOT / "artifacts" / "glofas-cell-review-2026-11-06" / "glofas-cells.geojson"
    if not path.is_file():
        raise HTTPException(404, "The local GloFAS cell-review packet is not installed.")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(500, "The local GloFAS cell-review data could not be read.") from exc


@app.get("/api/v1/reference/glofas-v4-network/geojson")
def glofas_v4_network_geojson() -> dict[str, Any]:
    path = ROOT / "artifacts" / "glofas-cell-review-2026-11-06" / "glofas-v4-network.geojson"
    if not path.is_file():
        raise HTTPException(404, "The local CEMS GloFAS v4.0 context grid is not installed.")
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(500, "The local CEMS GloFAS v4.0 context grid could not be read.") from exc


@app.get("/api/v1/reference/hydrobasins/{region_id}")
def hydrobasins_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return hydrobasins_context.summarize_region(region_id)


@app.get("/api/v1/reference/hydrobasins/{region_id}/geojson")
def hydrobasins_geojson(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    result = hydrobasins_context.load_geojson(region_id)
    if result is None:
        raise HTTPException(404, "No local HydroBASINS context GeoJSON is available for this pilot area.")
    return result


class OSMBlockageScenarioRequest(BaseModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)
    max_snap_distance_m: float = Field(default=100, ge=10, le=500)


@app.post("/api/v1/reference/osm-waterways/{region_id}/connectivity-scenario")
def osm_waterway_connectivity_scenario(region_id: str, payload: OSMBlockageScenarioRequest) -> dict[str, Any]:
    get_region(region_id)
    try:
        return osm_topology.analyze_blockage_scenario(
            region_id,
            longitude=payload.longitude,
            latitude=payload.latitude,
            max_snap_distance_m=payload.max_snap_distance_m,
        )
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/v1/reference/admin-boundaries/{region_id}")
def admin_boundary_reference(region_id: str) -> dict[str, Any]:
    region = get_region(region_id)
    result = admin_context.region_boundaries(region)
    if result is None:
        raise HTTPException(404, "No local geoBoundaries administrative context layer is available.")
    return result


@app.get("/api/v1/reference/rainfall-observations/{region_id}")
async def rainfall_observations(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return await bamis_rainfall.observations_for_region(region_id)


@app.get("/api/v1/reference/chirps-rainfall/{region_id}")
def chirps_rainfall_reference(region_id: str, start: date | None = None,
                             end: date | None = None) -> dict[str, Any]:
    region = get_region(region_id)
    if (start is None) != (end is None):
        raise HTTPException(422, "Provide both start and end dates, or neither.")
    try:
        if start is not None and end is not None:
            chirps_rainfall.validate_interval(start, end)
        return chirps_rainfall.summarize_region(region_id, region, start, end)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


class ChirpsCacheRequest(BaseModel):
    start_date: date
    end_date: date


def _run_chirps_cache_job(job_id: str, region_id: str, start: date, end: date) -> None:
    region = get_region(region_id)
    update_job(job_id, state="running", progress=2,
               message=f"Reading CHIRPS v3 rainfall for {start.isoformat()} through {end.isoformat()}")

    def report_progress(current: int, total: int, day_label: str) -> None:
        progress = 5 + int(90 * current / max(total, 1))
        update_job(job_id, progress=progress,
                   message=f"Read {current}/{total} CHIRPS dates through {day_label}")

    try:
        result = chirps_rainfall.cache_interval(start, end, report_progress)
        summary = chirps_rainfall.summarize_region(region_id, region, start, end)
        update_job(job_id, state="complete", progress=100,
                   message=(f"CHIRPS period cached: {summary['available_days']}/{summary['requested_days']} days "
                            f"for {region_id}"),
                   result={**result,
                           "selected_region_available_days": summary["available_days"],
                           "selected_region_coverage_percent": summary["coverage_percent"],
                           "selected_region_latest_date_utc": summary["latest_date_utc"]})
    except Exception as exc:
        logger.exception("CHIRPS rainfall cache job %s failed", job_id)
        update_job(job_id, state="failed", progress=100,
                   message="CHIRPS rainfall retrieval failed",
                   error=f"{type(exc).__name__}: {str(exc)[:600]}")


@app.post("/api/v1/reference/chirps-rainfall/{region_id}/jobs", status_code=202)
def create_chirps_cache_job(region_id: str, payload: ChirpsCacheRequest,
                            background_tasks: BackgroundTasks,
                            x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    get_region(region_id)
    require_admin(x_api_admin_token)
    try:
        chirps_rainfall.validate_interval(payload.start_date, payload.end_date)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    with engine.connect() as connection:
        active = connection.execute(select(jobs).where(
            jobs.c.kind == "chirps_rainfall_cache", jobs.c.state.in_(["queued", "running"])
        ).order_by(jobs.c.created_at.desc()).limit(1)).first()
    if active is not None:
        current = row_dict(active)
        requested = {"start_date": payload.start_date.isoformat(), "end_date": payload.end_date.isoformat()}
        if current.get("request_json") != requested:
            raise HTTPException(409, "Another CHIRPS date range is loading. Wait for it to finish, then retry.")
        return {"job_id": current["id"], "state": current["state"],
                "status_url": f"/api/v1/jobs/{current['id']}", "reused_active_job": True}
    job_id = create_job("chirps_rainfall_cache", region_id,
                        {"start_date": payload.start_date.isoformat(), "end_date": payload.end_date.isoformat()})
    background_tasks.add_task(_run_chirps_cache_job, job_id, region_id,
                              payload.start_date, payload.end_date)
    return {"job_id": job_id, "state": "queued", "status_url": f"/api/v1/jobs/{job_id}"}


@app.get("/api/v1/reference/satellite-rainfall/{region_id}")
def satellite_rainfall_reference(region_id: str) -> dict[str, Any]:
    region = get_region(region_id)
    return imerg_rainfall.summarize_region(region_id, region)


def _run_imerg_download_job(job_id: str, region_id: str) -> None:
    update_job(job_id, state="running", progress=5, message="Searching NASA IMERG daily catalog")
    command = [sys.executable, str(ROOT / "scripts" / "download_imerg_daily.py"),
               "--days", "7", "--region", region_id]
    try:
        completed = subprocess.run(
            command, cwd=ROOT, capture_output=True, text=True, timeout=600,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), check=False,
        )
        if completed.returncode != 0:
            detail = next((line.strip() for line in reversed(completed.stderr.splitlines()) if line.strip()),
                          "NASA IMERG refresh did not complete.")
            update_job(job_id, state="failed", progress=100, message="NASA IMERG refresh needs attention",
                       error=detail[:800])
            return
        status = imerg_rainfall.provider_status()
        update_job(job_id, state="complete", progress=100,
                   message=f"NASA IMERG cache has {status['available_days']} daily file(s)",
                   result={"available_days": status["available_days"],
                           "latest_date_utc": status["latest_date_utc"],
                           "catalog_output": completed.stdout[-4000:]})
    except subprocess.TimeoutExpired:
        update_job(job_id, state="failed", progress=100, message="NASA IMERG refresh timed out",
                   error="The seven-day download exceeded ten minutes; retry after checking the Earthdata connection.")
    except Exception as exc:
        logger.exception("NASA IMERG download job %s failed", job_id)
        update_job(job_id, state="failed", progress=100, message="NASA IMERG refresh failed",
                   error=f"{type(exc).__name__}: {str(exc)[:600]}")


@app.post("/api/v1/reference/satellite-rainfall/{region_id}/jobs", status_code=202)
def create_imerg_download_job(region_id: str, background_tasks: BackgroundTasks,
                              x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    get_region(region_id)
    require_admin(x_api_admin_token)
    with engine.connect() as connection:
        active = connection.execute(select(jobs).where(
            jobs.c.kind == "imerg_rainfall_download", jobs.c.state.in_(["queued", "running"])
        ).order_by(jobs.c.created_at.desc()).limit(1)).first()
    if active is not None:
        current = row_dict(active)
        return {"job_id": current["id"], "state": current["state"],
                "status_url": f"/api/v1/jobs/{current['id']}", "reused_active_job": True}
    job_id = create_job("imerg_rainfall_download", region_id, {"days": 7})
    background_tasks.add_task(_run_imerg_download_job, job_id, region_id)
    return {"job_id": job_id, "state": "queued", "status_url": f"/api/v1/jobs/{job_id}"}


@app.get("/api/v1/reference/water-history/{region_id}")
def water_history_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return water_history.summarize_region_history(region_id)


class BankShiftTransectRequest(BaseModel):
    coordinates: list[list[float]]
    name: str = "Bank transect"


class BankShiftProfileRequest(BaseModel):
    coordinates: list[list[float]]
    land_side: Literal["left", "right"]
    name: str = "Bankline profile"


@app.post("/api/v1/reference/bank-shift/{region_id}")
def bank_shift_reference(region_id: str, payload: BankShiftTransectRequest) -> dict[str, Any]:
    region = get_region(region_id)
    if region.get("module") != "charlife":
        raise HTTPException(422, "Historical bank transects are available only for Sariakandi and Kazipur.")
    try:
        return bank_shift.measure_region_transect(region_id, region, payload.coordinates, payload.name)
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/v1/reference/bank-shift/{region_id}/profile")
def bank_shift_profile_reference(region_id: str, payload: BankShiftProfileRequest) -> dict[str, Any]:
    region = get_region(region_id)
    if region.get("module") != "charlife":
        raise HTTPException(422, "Historical bank profiles are available only for Sariakandi and Kazipur.")
    try:
        return bank_shift.measure_bankline_profile(
            region_id, region, payload.coordinates, payload.land_side, payload.name
        )
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/v1/reference/spectral-history/{region_id}")
def spectral_history_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(jobs).where(
            jobs.c.kind == "spectral_history", jobs.c.region_id == region_id
        ).order_by(jobs.c.created_at.desc()).limit(50)).all()
    records = [row_dict(row) for row in rows]
    latest = next((row for row in records if row["state"] == "complete" and row.get("result_json")), None)
    active = next((row for row in records if row["state"] in {"queued", "running"}), None)
    return {
        "region_id": region_id,
        "history": latest.get("result_json") if latest else None,
        "history_job_id": latest.get("id") if latest else None,
        "active_job": ({"id": active["id"], "state": active["state"],
                        "progress": active["progress"], "message": active["message"]}
                       if active else None),
        "last_failed": ({"id": records[0]["id"], "error": records[0].get("error"),
                         "updated_at": records[0].get("updated_at")}
                        if records and records[0]["state"] == "failed" else None),
    }


class FeatureSpectralHistoryRequest(BaseModel):
    feature_index: int = Field(ge=0)


def _run_feature_spectral_history_job(job_id: str, analysis_id: str, region_id: str,
                                      feature_index: int, region: dict[str, Any],
                                      feature: dict[str, Any], history_points: list[dict[str, Any]],
                                      history_job_id: str) -> None:
    update_job(job_id, state="running", progress=1, message="Preparing candidate geometry and monthly scenes")

    def report(progress: int, message: str) -> None:
        update_job(job_id, state="running", progress=progress, message=message)

    try:
        result = event_spectral_history.build_feature_spectral_history(
            region_id, region, feature, history_points, history_job_id, progress=report
        )
        result["analysis_id"] = analysis_id
        result["feature_index"] = feature_index
        update_job(job_id, state="complete", progress=100,
                   message=f"Candidate spectral history ready: {result['months_with_50_percent_coverage']} chartable months",
                   result=result)
    except Exception as exc:
        logger.exception("Candidate spectral-history job %s failed", job_id)
        update_job(job_id, state="failed", progress=100, message="Candidate spectral history failed",
                   error=f"{type(exc).__name__}: {str(exc)[:800]}")


@app.post("/api/v1/analyses/{analysis_id}/feature-spectral-history", status_code=202)
def create_feature_spectral_history(analysis_id: str, payload: FeatureSpectralHistoryRequest,
                                    background_tasks: BackgroundTasks) -> dict[str, Any]:
    row = get_analysis(analysis_id)
    region_id = row["region_id"]
    geojson = row.get("geojson") or {}
    features = geojson.get("features") if isinstance(geojson, dict) else None
    if not isinstance(features, list) or payload.feature_index >= len(features):
        raise HTTPException(422, "The selected candidate feature index is not present in this analysis.")
    feature = features[payload.feature_index]
    properties = feature.get("properties") or {}
    if (properties.get("feature_role") != "candidate_parent"
            or properties.get("class") != "possible_water_to_land_change"):
        raise HTTPException(422, "Choose a parent water-to-land candidate polygon; contextual subclasses and radar proxies cannot be selected.")

    with engine.connect() as connection:
        history_rows = connection.execute(select(jobs).where(
            jobs.c.kind == "spectral_history", jobs.c.region_id == region_id
        ).order_by(jobs.c.created_at.desc()).limit(50)).all()
        feature_rows = connection.execute(select(jobs).where(
            jobs.c.kind == "feature_spectral_history", jobs.c.region_id == region_id
        ).order_by(jobs.c.created_at.desc()).limit(100)).all()

    history_record = next((row_dict(item) for item in history_rows
                           if item.state == "complete" and item.result_json), None)
    if history_record is None or not (history_record.get("result_json") or {}).get("points"):
        raise HTTPException(409, "Build a 24-month AOI optical history for this pilot first; the candidate history reuses its saved scene choices.")

    for item in feature_rows:
        existing = row_dict(item)
        request = existing.get("request_json") or {}
        if request.get("analysis_id") != analysis_id or request.get("feature_index") != payload.feature_index:
            continue
        if existing["state"] == "complete" and existing.get("result_json"):
            return {"job_id": existing["id"], "state": "complete", "reused_result": True,
                    "result": existing["result_json"], "status_url": f"/api/v1/jobs/{existing['id']}"}
        if existing["state"] in {"queued", "running"}:
            return {"job_id": existing["id"], "state": existing["state"], "reused_active_job": True,
                    "status_url": f"/api/v1/jobs/{existing['id']}"}

    region = get_region(region_id)
    selected_feature = {**feature, "analysis_id": analysis_id,
                        "feature_index": payload.feature_index}
    request_data = {"analysis_id": analysis_id, "feature_index": payload.feature_index,
                    "history_job_id": history_record["id"]}
    job_id = create_job("feature_spectral_history", region_id, request_data)
    background_tasks.add_task(
        _run_feature_spectral_history_job, job_id, analysis_id, region_id,
        payload.feature_index, region, selected_feature,
        (history_record["result_json"] or {}).get("points", []), history_record["id"],
    )
    return {"job_id": job_id, "state": "queued", "status_url": f"/api/v1/jobs/{job_id}",
            "feature_class": properties.get("class"), "feature_area_m2": properties.get("area_m2")}


def _run_spectral_history_job(job_id: str, region_id: str, region: dict[str, Any]) -> None:
    def report(progress: int, message: str) -> None:
        update_job(job_id, state="running", progress=progress, message=message)

    update_job(job_id, state="running", progress=1, message="Preparing AOI grid")
    try:
        result = build_spectral_history(region_id, region, progress=report)
        update_job(job_id, state="complete", progress=100,
                   message=f"Monthly optical history ready: {result['months_with_valid_data']} of {result['months_requested']} months have valid pixels",
                   result=result)
    except Exception as exc:
        logger.exception("Spectral history job %s failed", job_id)
        update_job(job_id, state="failed", progress=100, message="Monthly optical history failed",
                   error=f"{type(exc).__name__}: {str(exc)[:800]}")


class SpectralHistoryRequest(BaseModel):
    months: int = Field(default=24, ge=24, le=24)


@app.post("/api/v1/reference/spectral-history/{region_id}/jobs", status_code=202)
def create_spectral_history_job(region_id: str, payload: SpectralHistoryRequest,
                                background_tasks: BackgroundTasks) -> dict[str, Any]:
    region = get_region(region_id)
    with engine.connect() as connection:
        active = connection.execute(select(jobs).where(
            jobs.c.kind == "spectral_history", jobs.c.region_id == region_id,
            jobs.c.state.in_(["queued", "running"])
        ).order_by(jobs.c.created_at.desc()).limit(1)).first()
    if active is not None:
        current = row_dict(active)
        return {"job_id": current["id"], "state": current["state"],
                "status_url": f"/api/v1/jobs/{current['id']}", "reused_active_job": True}

    job_id = create_job("spectral_history", region_id, {"months": payload.months})
    background_tasks.add_task(_run_spectral_history_job, job_id, region_id, region)
    return {"job_id": job_id, "state": "queued", "status_url": f"/api/v1/jobs/{job_id}"}


@app.get("/api/v1/reference/water-persistence/{region_id}")
def water_persistence_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return water_persistence.summarize_region(region_id)


@app.get("/api/v1/reference/water-persistence/{region_id}/{period}/raster")
def water_persistence_raster(region_id: str, period: str) -> FileResponse:
    get_region(region_id)
    if period not in {"monthly", "annual"}:
        raise HTTPException(404, "Choose the monthly or annual observed non-water streak raster.")
    path = water_persistence.raster_path(region_id, period)
    summary = water_persistence.summarize_region(region_id).get(period)
    if not summary or not path.is_file():
        raise HTTPException(404, "JRC observed non-water streak raster is not built for this area.")
    return FileResponse(path, media_type="image/tiff", filename=path.name)


@app.get("/api/v1/reference/soil/{region_id}")
def soil_reference(region_id: str) -> dict[str, Any]:
    region = get_region(region_id)
    return soilgrids.summarize_region(region)


@app.get("/api/v1/reference/terrain/{region_id}")
def terrain_reference(region_id: str) -> dict[str, Any]:
    region = get_region(region_id)
    return terrain.summarize_region(region)


@app.get("/api/v1/reference/terrain/{region_id}/raster")
def terrain_raster(region_id: str) -> FileResponse:
    region = get_region(region_id)
    path = terrain.file_for(region_id)
    if terrain.summarize_region(region).get("status") != "available" or not path.is_file():
        raise HTTPException(404, "Copernicus DEM AOI subset is unavailable.")
    return FileResponse(path, media_type="image/tiff", filename=f"copdem-glo30-{region_id}-30m.tif")


@app.get("/api/v1/reference/nisar/{region_id}")
def nisar_reference(region_id: str, reference_datetime: str | None = None) -> dict[str, Any]:
    region = get_region(region_id)
    return nisar_context.summarize_region(region, reference_datetime)


@app.get("/api/v1/reference/crop-calendars/{region_id}")
def crop_calendar_references(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return crop_calendars.references_for_region(region_id)


@app.get("/api/v1/reference/barc-crop-suitability/{region_id}")
def barc_crop_suitability_reference(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    return barc_crop_suitability.reference_for_region(region_id)


@app.get("/api/v1/nisar/scenes")
def nisar_scene_search(region_id: str = "sariakandi",
                       start: date = Query(default=date(2026, 6, 1)),
                       end: date = Query(default_factory=date.today),
                       limit: int = Query(default=20, ge=1, le=100)) -> dict[str, Any]:
    region = get_region(region_id)
    if start > end:
        raise HTTPException(422, "The scene start date must be on or before its end date.")
    try:
        scenes_found = nisar.search_gcov(region, start, end, limit)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:
        logger.exception("NISAR scene search failed for %s", region_id)
        raise HTTPException(502, f"NASA CMR NISAR search failed: {type(exc).__name__}.") from exc
    return {"region_id": region_id, "collection": nisar.GCOV_SHORT_NAME,
            "start": start.isoformat(), "end": end.isoformat(), "count": len(scenes_found),
            "scenes": scenes_found,
            "notice": "CMR scene discovery is public. With local Earthdata Login, select a granule below to request HH/HV gamma-zero layers plus the GCOV valid-sample mask through NASA Harmony. AOI clips are compared only when time matched; NISAR never changes paired-screen classifications."}


class NisarSubsetRequest(BaseModel):
    region_id: str = "sariakandi"
    granule_name: str = Field(min_length=1, max_length=200)
    frequency: Literal["A", "B"] = "A"
    terms: list[Literal["HHHH", "HVHV", "VVVV", "VHVH", "RHRH", "RVRV"]] = Field(
        default_factory=lambda: ["HHHH", "HVHV"], min_length=1, max_length=6)
    mask_only: bool = False
    beta: bool = False


def _finish_nisar_subset_job(job_id: str, payload: dict[str, Any], harmony_job_id: str | None = None) -> None:
    def report(progress: int, message: str) -> None:
        result = {"harmony_job_id": harmony_job_id} if harmony_job_id else None
        update_job(job_id, state="running", progress=progress, message=message, result=result)

    def submitted(remote_job_id: str) -> None:
        nonlocal harmony_job_id
        harmony_job_id = remote_job_id
        update_job(job_id, state="running", progress=28,
                   message=(f"NASA Harmony job {remote_job_id} accepted; processing valid-sample mask only"
                            if payload.get("mask_only") else
                            f"NASA Harmony job {remote_job_id} accepted; processing full-scene layers"),
                   result={"harmony_job_id": remote_job_id})

    try:
        if harmony_job_id:
            outputs = nisar.resume_gcove_layers(
                harmony_job_id, payload["region_id"], progress=report)
        else:
            outputs = nisar.extract_gcove_layers(
                payload["granule_name"], payload["region_id"], frequency=payload["frequency"],
                terms=() if payload.get("mask_only") else tuple(payload["terms"]),
                beta=payload["beta"], progress=report,
                on_job_submitted=submitted)
        region_id = payload["region_id"]
        files = [{"name": path.name, "kind": "full_scene",
                  "download_url": f"/api/v1/nisar/files/{region_id}/{path.name}"} for path in outputs]
        clip_errors: list[str] = []
        for path in outputs:
            try:
                clipped = nisar_context.clip_layer(region_id, path)
                files.append({"name": clipped.name, "kind": "approximate_aoi_clip",
                              "download_url": f"/api/v1/nisar/files/{region_id}/{clipped.name}"})
            except Exception as exc:
                clip_errors.append(f"{path.name}: {type(exc).__name__}")
                logger.exception("Could not clip NISAR layer %s for AOI context", path.name)
        if payload.get("mask_only"):
            notice = ("GCOV valid-sample mask only, requested for existing local HH/HV layers. "
                      "The mask is clipped to the approximate AOI and is used only as a quality screen; "
                      "it does not change candidate classifications or validate them.")
        else:
            notice = ("Full-scene GCOV gamma-zero power and valid-sample mask layers plus approximate-AOI clips. "
                      "A time-matched diagnostic uses the quality mask for descriptive context only; "
                      "it is not field-validated and does not change candidate classifications.")
        if clip_errors:
            notice += f" Some AOI clips were unavailable ({'; '.join(clip_errors)}); full-scene downloads remain available."
        update_job(job_id, state="complete", progress=100,
                   message="Harmony GeoTIFF layers downloaded; AOI context prepared where possible",
                   result={"harmony_job_id": harmony_job_id, "files": files,
                           "notice": notice})
    except Exception as exc:
        logger.exception("NISAR Harmony job %s failed", job_id)
        update_job(job_id, state="failed", progress=100, message="NISAR Harmony extraction failed",
                   result={"harmony_job_id": harmony_job_id} if harmony_job_id else None,
                   error=f"{type(exc).__name__}: {str(exc)[:1200]}")


def _run_nisar_subset_job(job_id: str, payload: dict[str, Any]) -> None:
    update_job(job_id, state="running", progress=5, message="Preparing NASA Harmony request")
    _finish_nisar_subset_job(job_id, payload)


def _recover_nisar_jobs() -> None:
    """Resume accepted Harmony jobs and queued local requests after an app restart."""
    with engine.connect() as connection:
        rows = connection.execute(select(jobs).where(
            jobs.c.kind == "nisar_harmony", jobs.c.state.in_(["queued", "running"]))).all()
    for row in rows:
        item = row_dict(row)
        payload = item.get("request_json") or {}
        result = item.get("result_json") or {}
        harmony_job_id = result.get("harmony_job_id") if isinstance(result, dict) else None
        if not harmony_job_id:
            match = re.search(r"NASA Harmony job ([0-9a-f-]{36})", item.get("message", ""), re.IGNORECASE)
            harmony_job_id = match.group(1) if match else None
        if item["state"] == "running" and not harmony_job_id:
            update_job(item["id"], state="failed", progress=100,
                       message="Local worker stopped before the NASA job ID was saved; request was not resubmitted to avoid a duplicate job.",
                       error="No recoverable NASA Harmony job identifier was stored.")
            continue
        thread = threading.Thread(target=_finish_nisar_subset_job,
                                  args=(item["id"], payload, harmony_job_id),
                                  name=f"nisar-recovery-{item['id'][:8]}", daemon=True)
        thread.start()


@app.post("/api/v1/nisar/subsets", status_code=202)
def create_nisar_subset(payload: NisarSubsetRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
    get_region(payload.region_id)
    if not nisar.earthdata_configured():
        raise HTTPException(503, "Earthdata Login is not configured. Run scripts/earthdata_auth.py locally first.")
    request_data = payload.model_dump()
    job_id = create_job("nisar_harmony", payload.region_id, request_data)
    background_tasks.add_task(_run_nisar_subset_job, job_id, request_data)
    return {"job_id": job_id, "state": "queued", "status_url": f"/api/v1/jobs/{job_id}"}


@app.post("/api/v1/nisar/jobs/{job_id}/resume-download", status_code=202)
def resume_nisar_download(job_id: str, background_tasks: BackgroundTasks) -> dict[str, Any]:
    """Retry downloads and AOI clipping from a previously accepted Harmony job; do not resubmit processing."""
    with engine.connect() as connection:
        row = connection.execute(select(jobs).where(jobs.c.id == job_id)).first()
    if row is None:
        raise HTTPException(404, "NISAR job not found.")
    failed_job = row_dict(row)
    if failed_job.get("kind") != "nisar_harmony" or failed_job.get("state") != "failed":
        raise HTTPException(409, "Only a failed NISAR Harmony job can resume its existing download.")
    if re.search(r"NASA Harmony job (?:failed|canceled|cancelled|paused)",
                 str(failed_job.get("error") or ""), re.IGNORECASE):
        raise HTTPException(409, "NASA Harmony did not produce downloadable output for this granule. Select a different GCOV scene.")
    result = failed_job.get("result_json") or {}
    harmony_job_id = result.get("harmony_job_id") if isinstance(result, dict) else None
    payload = failed_job.get("request_json") or {}
    region_id = payload.get("region_id") or failed_job.get("region_id")
    if not harmony_job_id or region_id not in settings.REGIONS:
        raise HTTPException(409, "This failed job has no recoverable NASA Harmony output or pilot region.")
    get_region(region_id)

    resumed_id = create_job("nisar_harmony", region_id, payload)
    update_job(resumed_id, state="running", progress=28,
               message=f"Resuming downloads from completed NASA Harmony job {harmony_job_id}",
               result={"harmony_job_id": harmony_job_id, "resumed_from_job_id": job_id})
    background_tasks.add_task(_finish_nisar_subset_job, resumed_id, payload, harmony_job_id)
    return {"job_id": resumed_id, "resumed_from_job_id": job_id, "harmony_job_id": harmony_job_id,
            "state": "running", "status_url": f"/api/v1/jobs/{resumed_id}"}


@app.get("/api/v1/nisar/files/{region_id}/{filename}")
def download_nisar_harmony_file(region_id: str, filename: str) -> FileResponse:
    get_region(region_id)
    if Path(filename).name != filename or Path(filename).suffix.lower() not in {".tif", ".tiff"}:
        raise HTTPException(404, "NISAR output not found.")
    output_root = (settings.DATA_DIR / "nisar" / "harmony" / region_id).resolve()
    path = (output_root / filename).resolve()
    if path.parent != output_root or not path.is_file():
        raise HTTPException(404, "NISAR output not found.")
    return FileResponse(path, media_type="image/tiff", filename=path.name)


@app.get("/api/v1/scenes")
def scene_search(region_id: str = "sariakandi", collection: str = "sentinel-2",
                 start: date = Query(default=date(2024, 1, 1)), end: date = Query(default_factory=date.today),
                 limit: int = Query(default=20, ge=1, le=100), max_cloud: float = Query(default=80, ge=0, le=100)) -> dict[str, Any]:
    region = get_region(region_id)
    try:
        found = search_scenes(region, collection, start, end, limit, max_cloud)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("STAC scene search failed for %s", region_id)
        raise HTTPException(502, f"Public satellite catalog search failed: {type(exc).__name__}.") from exc
    stamp = now_iso()
    with engine.begin() as connection:
        for item in found:
            values = {"id": item["id"], "collection": item["collection"], "region_id": region_id,
                      "datetime": item["datetime"] or "", "platform": item["platform"],
                      "cloud_cover": item["cloud_cover"], "item_json": item, "fetched_at": stamp}
            existing = connection.execute(select(scenes.c.id).where(
                scenes.c.id == item["id"], scenes.c.collection == item["collection"],
                scenes.c.region_id == region_id)).first()
            if existing:
                connection.execute(scenes.update().where(scenes.c.id == item["id"],
                    scenes.c.collection == item["collection"], scenes.c.region_id == region_id).values(
                        **{k: v for k, v in values.items() if k not in ("id", "collection", "region_id")}))
            else:
                connection.execute(scenes.insert().values(**values))
    return {"region_id": region_id, "collection": collection, "start": start.isoformat(),
            "end": end.isoformat(), "count": len(found), "scenes": found,
            "notice": "Catalog scenes are candidates. Review dates, cloud cover, footprint, and image quality before analysis."}


@app.get("/api/v1/scenes/{collection}/{item_id}/preview")
def scene_preview(collection: str, item_id: str) -> Response:
    try:
        item = get_item(collection, item_id, sign_assets=True)
        asset_keys = [key for key in ("rendered_preview", "thumbnail") if item.assets.get(key) is not None]
        if not asset_keys:
            raise HTTPException(404, "This catalog item has no rendered preview asset.")
        last_error: Exception | None = None
        for asset_key in asset_keys:
            try:
                chunks = []
                total = 0
                with httpx.stream("GET", item.assets[asset_key].href, timeout=45, follow_redirects=True) as upstream:
                    upstream.raise_for_status()
                    media_type = upstream.headers.get("content-type", "image/jpeg").split(";")[0]
                    if not media_type.startswith("image/"):
                        raise HTTPException(502, "Catalog preview returned a non-image response.")
                    for chunk in upstream.iter_bytes(64 * 1024):
                        total += len(chunk)
                        if total > 20 * 1024 * 1024:
                            raise HTTPException(413, "Catalog preview exceeds the 20 MB limit.")
                        chunks.append(chunk)
                return Response(b"".join(chunks), media_type=media_type,
                                headers={"Cache-Control": "public, max-age=3600"})
            except Exception as exc:
                last_error = exc
                # Avoid logging signed asset URLs or provider exception text.
                logger.warning("Preview asset %s failed for %s/%s (%s)", asset_key, collection, item_id,
                               type(exc).__name__)
        if isinstance(last_error, HTTPException) and last_error.status_code == 413:
            raise last_error
        raise HTTPException(502, f"Catalog preview image is unavailable ({type(last_error).__name__ if last_error else 'unknown error'}).") from last_error
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Preview lookup failed for %s/%s (%s)", collection, item_id, type(exc).__name__)
        raise HTTPException(502, f"Catalog preview is unavailable: {type(exc).__name__}.") from exc


@app.get("/api/v1/weather/{region_id}")
def weather(region_id: str) -> dict[str, Any]:
    try:
        return forecast_for_region(get_region(region_id))
    except Exception as exc:
        logger.exception("Weather request failed")
        raise HTTPException(502, f"Weather provider request failed: {type(exc).__name__}.") from exc


@app.get("/api/v1/reference/river-discharge/{region_id}")
def reference_river_discharge(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    try:
        return flood_discharge.discharge_for_region(region_id)
    except flood_discharge.TermsNotAcceptedError as exc:
        raise HTTPException(503, str(exc)) from exc
    except flood_discharge.CellSelectionUnverifiedError as exc:
        raise HTTPException(503, str(exc)) from exc
    except flood_discharge.UnsupportedRegionError as exc:
        raise HTTPException(404, str(exc)) from exc
    except Exception as exc:
        logger.exception("GloFAS discharge context request failed")
        raise HTTPException(502, f"GloFAS discharge context is unavailable: {type(exc).__name__}.") from exc


@app.get("/api/v1/reference/river-discharge-preview/{region_id}")
def reference_river_discharge_preview(region_id: str) -> dict[str, Any]:
    """Return explicitly requested, review-only model output after terms acceptance."""
    get_region(region_id)
    try:
        return flood_discharge.discharge_for_region(region_id, allow_unverified=True)
    except flood_discharge.TermsNotAcceptedError as exc:
        raise HTTPException(503, str(exc)) from exc
    except flood_discharge.UnsupportedRegionError as exc:
        raise HTTPException(404, str(exc)) from exc
    except Exception as exc:
        logger.exception("GloFAS research preview request failed")
        raise HTTPException(502, f"GloFAS research preview is unavailable: {type(exc).__name__}.") from exc


@app.get("/api/v1/ffwc/{region_id}")
def ffwc_placeholder(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    raise HTTPException(503, detail={"status": "not_configured",
        "message": "FFWC station and level paths, response schema, and auth scheme must come from your registered official API documentation. No live FFWC values are available."})


class SceneChoice(BaseModel):
    collection: str = Field(min_length=1, max_length=64)
    id: str = Field(min_length=1, max_length=160)


class AnalysisRequest(BaseModel):
    region_id: str = "sariakandi"
    before: SceneChoice
    after: SceneChoice
    sar_before: SceneChoice | None = None
    sar_after: SceneChoice | None = None
    mndwi_water_threshold: float | None = Field(default=None, ge=-5, le=5)


def _bangladesh_acquisition_date(value: datetime | None) -> date | None:
    if value is None:
        return None
    timestamp = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return timestamp.astimezone(BANGLADESH_TIMEZONE).date()


def _run_analysis_job(job_id: str, analysis_id: str, request_data: dict[str, Any], region: dict[str, Any]) -> None:
    update_job(job_id, state="running", progress=8, message="Reading selected satellite scenes")
    try:
        outcome = run_analysis_and_persist(analysis_id, region["id"], region, request_data)
        update_job(job_id, state="complete", progress=100, message="Screening complete; results need field review",
                   result={"analysis_id": analysis_id, "summary": outcome["result"].get("metrics", {})})
    except Exception as exc:
        logger.exception("Analysis job %s failed", job_id)
        update_job(job_id, state="failed", progress=100, message="Analysis failed", error=f"{type(exc).__name__}: {str(exc)[:1200]}")


@app.post("/api/v1/analyses", status_code=202)
def create_analysis(payload: AnalysisRequest, background_tasks: BackgroundTasks) -> dict[str, Any]:
    region = get_region(payload.region_id)
    request_data = payload.model_dump()
    request_data.pop("region_id", None)
    selected_items = {}
    for key in ("before", "after", "sar_before", "sar_after"):
        choice = request_data.get(key)
        if choice:
            if choice["collection"] not in COLLECTIONS and choice["collection"] not in {v["id"] for v in COLLECTIONS.values()}:
                raise HTTPException(422, f"Unsupported collection in {key}.")
            try:
                candidate = get_item(choice["collection"], choice["id"])
            except Exception as exc:
                raise HTTPException(422, f"Scene in {key} could not be retrieved from the selected collection.") from exc
            if not candidate.bbox:
                raise HTTPException(422, f"Scene in {key} has no catalog footprint.")
            choice["collection"] = candidate.collection_id or choice["collection"]
            west, south, east, north = region["bbox"]
            item_west, item_south, item_east, item_north = candidate.bbox
            if item_east < west or item_west > east or item_north < south or item_south > north:
                raise HTTPException(422, f"Scene in {key} does not overlap the selected area.")
            selected_items[key] = candidate
    if selected_items["before"].collection_id != selected_items["after"].collection_id:
        raise HTTPException(422, "Reference and comparison scenes must come from the same collection.")
    before_date = selected_items["before"].datetime
    after_date = selected_items["after"].datetime
    if payload.mndwi_water_threshold is not None and selected_items["before"].collection_id == "sentinel-1-rtc":
        raise HTTPException(422, "MNDWI threshold overrides apply only to optical scene analyses.")
    if before_date and after_date and before_date >= after_date:
        raise HTTPException(422, "The reference scene must be earlier than the comparison scene.")
    if (before_date and after_date
            and _bangladesh_acquisition_date(before_date) == _bangladesh_acquisition_date(after_date)):
        raise HTTPException(422, "Reference and comparison scenes must come from different Bangladesh acquisition dates.")
    if payload.sar_before or payload.sar_after:
        if not (payload.sar_before and payload.sar_after):
            raise HTTPException(422, "Set both optional radar scenes or leave both blank.")
        if selected_items["sar_before"].collection_id != "sentinel-1-rtc" or selected_items["sar_after"].collection_id != "sentinel-1-rtc":
            raise HTTPException(422, "Optional radar inputs must be Sentinel-1 RTC scenes.")
        sar_before_date = selected_items["sar_before"].datetime
        sar_after_date = selected_items["sar_after"].datetime
        if sar_before_date and sar_after_date and sar_before_date >= sar_after_date:
            raise HTTPException(422, "The reference radar scene must be earlier than the comparison radar scene.")
        if sar_before_date and sar_after_date and sar_after_date - sar_before_date < timedelta(days=1):
            raise HTTPException(422, "Choose Sentinel-1 acquisitions at least 24 hours apart; adjacent tiles from one overpass are not a temporal pair.")
        max_fusion_gap = timedelta(days=5)
        if ((before_date and sar_before_date and abs(before_date - sar_before_date) > max_fusion_gap)
                or (after_date and sar_after_date and abs(after_date - sar_after_date) > max_fusion_gap)):
            raise HTTPException(422, "Pair each Sentinel-1 scene within five days of its corresponding optical acquisition to limit river-stage mismatch.")
    job_id, analysis_id = str(uuid4()), str(uuid4())
    stamp = now_iso()
    with engine.begin() as connection:
        connection.execute(jobs.insert().values(id=job_id, kind="analysis", region_id=region["id"],
            state="queued", progress=0, message="Queued for processing", request_json=request_data,
            result_json={"analysis_id": analysis_id}, error=None, created_at=stamp, updated_at=stamp))
    if settings.CELERY_BROKER_URL:
        try:
            from .tasks import run_analysis_task
            run_analysis_task.delay(job_id, analysis_id, request_data, region)
        except Exception as exc:
            update_job(job_id, state="failed", progress=100, message="Worker queue unavailable",
                       error=f"{type(exc).__name__}: task was not queued.")
            raise HTTPException(503, "Background worker queue is unavailable. Check Redis and the worker service.") from exc
    else:
        background_tasks.add_task(_run_analysis_job, job_id, analysis_id, request_data, region)
    return {"job_id": job_id, "analysis_id": analysis_id, "state": "queued", "status_url": f"/api/v1/jobs/{job_id}"}


@app.get("/api/v1/jobs/{job_id}")
def job_detail(job_id: str) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(jobs).where(jobs.c.id == job_id)).first()
    if row is None:
        raise HTTPException(404, "Job not found.")
    return row_dict(row)


@app.get("/api/v1/analyses")
def list_analyses(region_id: str | None = None, limit: int = Query(default=50, ge=1, le=200),
                  summary_only: bool = Query(default=False)) -> list[dict[str, Any]]:
    statement = select(analyses)
    if region_id:
        statement = statement.where(analyses.c.region_id == region_id)
    with engine.connect() as connection:
        rows = connection.execute(statement).all()
    rows.sort(key=analysis_recency_key, reverse=True)
    rows = rows[:limit]
    if summary_only:
        summaries = []
        for row in rows:
            result = row.result_json if isinstance(row.result_json, dict) else {}
            after = result.get("after") if isinstance(result.get("after"), dict) else {}
            summaries.append({
                "id": row.id,
                "region_id": row.region_id,
                "module": row.module,
                "mode": row.mode,
                "created_at": row.created_at,
                "after_datetime": after.get("datetime"),
                "after_collection": after.get("collection") or after.get("sensor"),
                "status": result.get("status"),
            })
        return summaries
    return [{"id": row.id, "region_id": row.region_id, "module": row.module, "mode": row.mode,
             "created_at": row.created_at, "result": _with_analysis_area_units(row.result_json)} for row in rows]


def analysis_recency_key(row) -> tuple[datetime, datetime]:
    result = row.result_json or {}
    after = (result.get("after") or {}).get("datetime")

    def parse(value: Any) -> datetime:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return (parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)

    try:
        acquired_at = parse(after)
    except (TypeError, ValueError):
        acquired_at = parse(row.created_at)
    try:
        created_at = parse(row.created_at)
    except (TypeError, ValueError):
        created_at = datetime.min.replace(tzinfo=timezone.utc)
    return acquired_at, created_at


def get_analysis(analysis_id: str) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(analyses).where(analyses.c.id == analysis_id)).first()
    if row is None:
        raise HTTPException(404, "Analysis not found.")
    return row_dict(row)


def _analysis_nisar_diagnostic(row: dict[str, Any], result: dict[str, Any]) -> dict[str, Any]:
    """Attach a time-matched NISAR distribution check to the saved screen masks."""
    import rasterio

    unavailable = {
        "source": nisar_context.SOURCE,
        "status": "diagnostic_unavailable",
        "classification_effect": "none",
        "reason": "The saved analysis raster does not contain the masks needed for NISAR comparison.",
    }
    filename = row.get("after_raster")
    path = (settings.RESULTS_DIR / filename).resolve() if filename else None
    if not path or path.parent != settings.RESULTS_DIR.resolve() or not path.is_file():
        return unavailable
    try:
        with rasterio.open(path) as raster:
            descriptions = {str(description).strip().lower(): index
                            for index, description in enumerate(raster.descriptions, start=1)
                            if description}
            candidate_band = descriptions.get("water_loss")
            valid_band = descriptions.get("valid_pair_mask")
            if candidate_band is None or valid_band is None:
                return unavailable
            candidate = raster.read(candidate_band) >= 0.5
            valid = raster.read(valid_band) >= 0.5
            grid = {"height": raster.height, "width": raster.width,
                    "transform": raster.transform, "crs": raster.crs}
        return nisar_context.compare_screen_to_nisar(
            row["region_id"], (result.get("after") or {}).get("datetime"),
            grid, candidate, valid,
        )
    except (OSError, ValueError, rasterio.errors.RasterioError) as exc:
        logger.info("NISAR comparison unavailable for analysis %s (%s)", row.get("id"), type(exc).__name__)
        return {**unavailable, "reason": f"The saved analysis raster could not be read ({type(exc).__name__})."}


def _with_area_unit_estimates(properties: dict[str, Any] | None) -> dict[str, Any]:
    result = dict(properties or {})
    if "area_m2" in result:
        try:
            result.update(estimated_land_units(result["area_m2"]))
        except (TypeError, ValueError):
            pass
    return result


def _with_geojson_area_units(geojson: dict[str, Any] | None) -> dict[str, Any]:
    result = dict(geojson or {"type": "FeatureCollection", "features": []})
    result["features"] = [
        {**feature,
         "properties": _with_area_unit_estimates(feature.get("properties"))}
        if isinstance(feature, dict) else feature
        for feature in result.get("features", [])
    ]
    return result


def _with_analysis_area_units(result_json: dict[str, Any] | None) -> dict[str, Any]:
    result = dict(result_json or {})
    metrics = result.get("metrics")
    if isinstance(metrics, dict):
        result["metrics"] = {
            key: _with_area_unit_estimates(value) if isinstance(value, dict) else value
            for key, value in metrics.items()
        }
    if isinstance(result.get("geojson"), dict):
        result["geojson"] = _with_geojson_area_units(result["geojson"])
    fusion = dict(result.get("fusion") or {})
    after = result.get("after") or {}
    if after.get("collection") == "sentinel-1-rtc":
        classification_rule = (
            "Sentinel-1 VV/VH threshold screen only. Uncalibrated; NISAR does not change classes."
        )
    elif fusion.get("used_sar"):
        classification_rule = (
            "Optical MNDWI class where optical pixels are valid; Sentinel-1 VV/VH thresholds fill only optical-invalid cells. "
            "Uncalibrated; NISAR does not change classes."
        )
    else:
        classification_rule = (
            "Optical MNDWI threshold screen only; no paired Sentinel-1 input. "
            "Uncalibrated; NISAR does not change classes."
        )
    fusion["classification_rule"] = classification_rule
    result["fusion"] = fusion
    return result


def _screened_candidate_locations(geojson: dict[str, Any] | None, limit_per_class: int = 5) -> dict[str, Any]:
    """Summarize the largest screening support polygons for human field review."""
    class_info = {
        "possible_water_to_land_change": ("Water-to-land change", "candidate_parent"),
        "possible_bare_or_built_fill": ("Bare/built spectral support", "candidate_subclass"),
        "possible_vegetation_or_sediment_blockage": ("Vegetation/sediment support", "candidate_subclass"),
    }
    grouped: dict[str, list[dict[str, Any]]] = {key: [] for key in class_info}
    for feature in (geojson or {}).get("features", []):
        if not isinstance(feature, dict):
            continue
        properties = feature.get("properties") or {}
        class_name = properties.get("class")
        expected_role = class_info.get(class_name, (None, None))[1]
        if not expected_role or properties.get("feature_role") != expected_role:
            continue
        geometry_json = feature.get("geometry")
        if not isinstance(geometry_json, dict):
            continue
        try:
            geometry = shape(geometry_json)
            area_m2 = float(properties.get("area_m2"))
        except (TypeError, ValueError, AttributeError):
            continue
        if geometry.is_empty or not geometry.is_valid or not math.isfinite(area_m2) or area_m2 <= 0:
            continue
        west, south, east, north = geometry.bounds
        if not all(math.isfinite(value) for value in (west, south, east, north)):
            continue
        grouped[class_name].append({
            "class": class_name,
            "area_m2": round(area_m2, 2),
            "source_pixel_count": int(properties.get("source_pixel_count", 0) or 0),
            "bbox_wgs84": [round(west, 6), round(south, 6), round(east, 6), round(north, 6)],
            "review_status": str(properties.get("review_status", "pending_field_verification")),
        })

    classes = []
    for class_name, (label, _role) in class_info.items():
        candidates = sorted(grouped[class_name], key=lambda item: item["area_m2"], reverse=True)
        classes.append({"class": class_name, "label": label, "feature_count": len(candidates),
                        "features": candidates[:limit_per_class]})
    return {
        "status": "available" if any(item["feature_count"] for item in classes) else "no_candidates",
        "coordinate_reference": "WGS84 longitude/latitude (EPSG:4326)",
        "limit_per_class": limit_per_class,
        "classes": classes,
        "notice": ("These boxes enclose full analysis-grid support polygons. They are screening coordinates, not surveyed parcel corners or verified encroachment boundaries. Class groups may overlap; do not sum their areas. Review each location in the map and verify it in the field."),
    }


@app.get("/api/v1/analyses/{analysis_id}")
def analysis_detail(analysis_id: str) -> dict[str, Any]:
    row = get_analysis(analysis_id)
    result = _with_analysis_area_units(row["result_json"])
    region = get_region(row["region_id"])
    result["soilgrids_context"] = soilgrids.summarize_region(region)
    result["terrain_context"] = terrain.summarize_region(region)
    result["nisar_context"] = nisar_context.summarize_region(region, (result.get("after") or {}).get("datetime"))
    result["nisar_diagnostic"] = _analysis_nisar_diagnostic(row, result)
    result["water_history_context"] = water_history.summarize_region_history(row["region_id"])
    result["water_persistence_context"] = water_persistence.summarize_region(row["region_id"])
    result["screened_candidate_locations"] = _screened_candidate_locations(row.get("geojson"))
    result["crop_context"] = crop_calendars.references_for_region(row["region_id"])
    return {"id": row["id"], "region_id": row["region_id"], "module": row["module"],
            "mode": row["mode"], "created_at": row["created_at"], "result": result}


@app.get("/api/v1/analyses/{analysis_id}/geojson")
def analysis_geojson(analysis_id: str) -> dict[str, Any]:
    return _with_geojson_area_units(get_analysis(analysis_id).get("geojson"))


@app.get("/api/v1/analyses/{analysis_id}/raster")
def analysis_raster(analysis_id: str) -> FileResponse:
    row = get_analysis(analysis_id)
    filename = row.get("after_raster")
    path = (settings.RESULTS_DIR / filename).resolve() if filename else None
    if not path or path.parent != settings.RESULTS_DIR.resolve() or not path.is_file():
        raise HTTPException(404, "Analysis raster output is unavailable.")
    return FileResponse(path, media_type="image/tiff", filename=f"canalwatchai-{analysis_id}.tif")


@app.get("/api/v1/analyses/{analysis_id}/report.pdf")
def analysis_pdf(analysis_id: str, feature_index: int | None = Query(default=None, ge=0)) -> Response:
    row = get_analysis(analysis_id)
    region = get_region(row["region_id"])
    result = analysis_report_context(row, region)
    candidate_history = None
    filename = f"canalwatchai-{analysis_id}.pdf"
    if feature_index is not None:
        geojson = row.get("geojson") or {}
        features = geojson.get("features") if isinstance(geojson, dict) else None
        if not isinstance(features, list) or feature_index >= len(features):
            raise HTTPException(422, "The selected candidate feature index is not present in this analysis.")
        properties = features[feature_index].get("properties") or {}
        if (properties.get("feature_role") != "candidate_parent"
                or properties.get("class") != "possible_water_to_land_change"):
            raise HTTPException(422, "Choose a parent water-to-land candidate polygon for the review PDF.")
        with engine.connect() as connection:
            history_rows = connection.execute(select(jobs).where(
                jobs.c.kind == "feature_spectral_history", jobs.c.region_id == row["region_id"]
            ).order_by(jobs.c.created_at.desc())).all()
        for item in history_rows:
            history_job = row_dict(item)
            request_data = history_job.get("request_json") or {}
            if (request_data.get("analysis_id") == analysis_id
                    and request_data.get("feature_index") == feature_index
                    and history_job.get("state") == "complete"
                    and isinstance(history_job.get("result_json"), dict)):
                candidate_history = history_job["result_json"]
                break
        if candidate_history is None:
            raise HTTPException(409, "Complete the selected candidate's 24-month spectral sample before downloading its review PDF.")
        if (candidate_history.get("analysis_id") != analysis_id
                or candidate_history.get("feature_index") != feature_index):
            raise HTTPException(409, "The saved candidate history does not match this analysis feature.")
        filename = f"canalwatchai-{analysis_id}-candidate-{feature_index + 1}.pdf"
    payload = build_analysis_pdf(region, result, feature_spectral_history=candidate_history)
    return Response(payload, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def _field_label_raster_support(dataset: Any, geometry: Any, projected: Any,
                                accuracy_m: float | None,
                                max_support_pixels: int = 2_000_000) -> tuple[Any, Any, str | None, str | None]:
    """Return raster pixels supporting a field label, using reported point accuracy conservatively."""
    import numpy as np
    from rasterio.errors import WindowError
    from rasterio.features import geometry_mask, geometry_window
    from rasterio.windows import Window
    from shapely.geometry import box, mapping

    if geometry.geom_type == "Point":
        if accuracy_m is not None and accuracy_m > 0:
            support_geometry = projected.buffer(float(accuracy_m)).intersection(box(*dataset.bounds))
            if support_geometry.is_empty or support_geometry.area <= 0:
                return None, None, None, "outside"
            try:
                window = geometry_window(dataset, [mapping(support_geometry)])
            except WindowError:
                return None, None, None, "outside"
            mode = "accuracy_envelope"
            mask_geometry = mapping(support_geometry)
        else:
            pixel_row, pixel_col = dataset.index(projected.x, projected.y)
            if not (0 <= pixel_row < dataset.height and 0 <= pixel_col < dataset.width):
                return None, None, None, "outside"
            window = Window(pixel_col, pixel_row, 1, 1)
            return window, np.ones((1, 1), dtype=bool), "point_center", None
    elif geometry.geom_type in {"Polygon", "MultiPolygon"}:
        try:
            window = geometry_window(dataset, [mapping(projected)])
        except WindowError:
            return None, None, None, "outside"
        mode = "area"
        mask_geometry = mapping(projected)
    else:
        return None, None, None, "unsupported"

    if int(window.width * window.height) > max_support_pixels:
        return None, None, mode, "large_support"
    support = geometry_mask(
        [mask_geometry], out_shape=(int(window.height), int(window.width)),
        transform=dataset.window_transform(window), invert=True, all_touched=True,
    )
    if not np.any(support):
        return None, None, mode, "outside"
    return window, support, mode, None


@app.get("/api/v1/analyses/{analysis_id}/validation")
def analysis_field_validation(analysis_id: str,
                              max_time_delta_days: int = Query(default=5, ge=0, le=30)) -> dict[str, Any]:
    import numpy as np
    import rasterio
    from pyproj import Transformer
    from rasterio.errors import WindowError
    from shapely.geometry import box, shape
    from shapely.ops import transform as transform_geometry, unary_union

    row = get_analysis(analysis_id)
    result = row.get("result_json") or {}
    after_datetime = (result.get("after") or {}).get("datetime")
    if not after_datetime:
        raise HTTPException(409, "Analysis has no comparison-scene timestamp for field validation.")
    try:
        after_time = datetime.fromisoformat(after_datetime.replace("Z", "+00:00"))
    except (TypeError, ValueError) as exc:
        raise HTTPException(409, "Analysis comparison-scene timestamp is invalid.") from exc
    if after_time.tzinfo is None or after_time.utcoffset() is None:
        raise HTTPException(409, "Analysis comparison-scene timestamp must include a timezone.")
    raster_name = row.get("after_raster")
    raster_path = (settings.RESULTS_DIR / raster_name).resolve() if raster_name else None
    if not raster_path or raster_path.parent != settings.RESULTS_DIR.resolve() or not raster_path.is_file():
        raise HTTPException(404, "Analysis raster output is unavailable.")

    with engine.connect() as connection:
        verified_rows = connection.execute(select(observations).where(
            observations.c.region_id == row["region_id"],
            observations.c.status == "field_verified",
        ).order_by(observations.c.observed_at.asc())).all()
    labels = [row_dict(item) for item in verified_rows]
    positive_classes = {"open_water"}
    negative_classes = {"bare_fill", "built_surface"}
    evaluation_classes = positive_classes | negative_classes
    counts = {
        "field_verified_records": len(labels), "eligible_class_records": 0,
        "calibration_records": sum(1 for item in labels if item.get("validation_role") == "calibration"),
        "holdout_records": sum(1 for item in labels if item.get("validation_role") != "calibration"),
        "within_time_window": 0, "used": 0, "excluded_class": 0,
        "excluded_time_or_missing_time": 0, "excluded_without_valid_pixels": 0,
        "excluded_calibration_role": 0, "excluded_spatial_proximity": 0,
        "point_accuracy_envelope_records": 0, "point_center_pixel_records": 0,
        "excluded_incomplete_accuracy_support": 0,
        "excluded_spatially_ambiguous_accuracy_support": 0,
        "excluded_large_support_window": 0,
    }
    confusion = {"true_positive": 0, "false_positive": 0, "true_negative": 0, "false_negative": 0}
    class_results = {name: {"used": 0, "predicted_water": 0} for name in sorted(evaluation_classes)}
    supported_pixels = 0

    with rasterio.open(raster_path) as dataset:
        descriptions = {name: index for index, name in enumerate(dataset.descriptions, start=1) if name}
        if "after_water_screen" in descriptions and "valid_pair_mask" in descriptions:
            screen_band = descriptions["after_water_screen"]
            valid_band = descriptions["valid_pair_mask"]
            prediction_method = "saved paired-scene water screen"
            mndwi_threshold = None
        elif "after_mndwi" in descriptions:
            screen_band = descriptions["after_mndwi"]
            valid_band = None
            mndwi_threshold = float((result.get("thresholds") or {}).get("mndwi_water", settings.MNDWI_WATER_THRESHOLD))
            prediction_method = f"MNDWI threshold fallback (≥ {mndwi_threshold:g}); saved paired-validity mask unavailable"
        else:
            raise HTTPException(409, "This raster lacks the water-screen and validity bands needed for evaluation. Rerun the analysis with the current pipeline.")

        transformer = Transformer.from_crs("EPSG:4326", dataset.crs, always_xy=True)
        calibration_buffers = []
        for item in labels:
            if item.get("validation_role") != "calibration" or item.get("category") not in evaluation_classes:
                continue
            observed_at = item.get("observed_at")
            try:
                observed_time = datetime.fromisoformat(observed_at.replace("Z", "+00:00")) if observed_at else None
            except (TypeError, ValueError):
                observed_time = None
            if observed_time is None or abs((observed_time - after_time).total_seconds()) > max_time_delta_days * 86400:
                continue
            try:
                calibration_geometry = shape(item.get("geometry_json"))
                if calibration_geometry.is_empty or not calibration_geometry.is_valid:
                    continue
                projected_calibration = transform_geometry(transformer.transform, calibration_geometry)
                if projected_calibration.intersects(box(*dataset.bounds)):
                    calibration_accuracy = item.get("accuracy_m")
                    if calibration_geometry.geom_type == "Point" and calibration_accuracy is not None and calibration_accuracy > 0:
                        projected_calibration = projected_calibration.buffer(float(calibration_accuracy))
                    calibration_buffers.append(projected_calibration.buffer(1000))
            except Exception:
                continue
        calibration_exclusion_area = unary_union(calibration_buffers) if calibration_buffers else None

        def read_prediction(window):
            screen = dataset.read(screen_band, window=window, masked=True)
            screen_values = np.asarray(screen.data, dtype=np.float32)
            valid = ~np.ma.getmaskarray(screen) & np.isfinite(screen_values)
            if valid_band is not None:
                paired = dataset.read(valid_band, window=window, masked=True)
                paired_values = np.asarray(paired.data, dtype=np.float32)
                valid &= (~np.ma.getmaskarray(paired) & np.isfinite(paired_values) & (paired_values >= 0.5))
                prediction = screen_values >= 0.5
            else:
                prediction = screen_values >= mndwi_threshold
            return prediction, valid

        for label in labels:
            if label.get("validation_role") == "calibration":
                counts["excluded_calibration_role"] += 1
                continue
            category = label.get("category")
            if category not in evaluation_classes:
                counts["excluded_class"] += 1
                continue
            counts["eligible_class_records"] += 1
            observed_at = label.get("observed_at")
            try:
                observed_time = datetime.fromisoformat(observed_at.replace("Z", "+00:00")) if observed_at else None
            except (TypeError, ValueError):
                observed_time = None
            if observed_time is None or abs((observed_time - after_time).total_seconds()) > max_time_delta_days * 86400:
                counts["excluded_time_or_missing_time"] += 1
                continue
            counts["within_time_window"] += 1
            geometry_json = label.get("geometry_json")
            try:
                geometry = shape(geometry_json) if isinstance(geometry_json, dict) else None
            except Exception:
                geometry = None
            if geometry is None or geometry.is_empty or not geometry.is_valid:
                counts["excluded_without_valid_pixels"] += 1
                continue
            try:
                projected = transform_geometry(transformer.transform, geometry)
                leakage_geometry = projected
                accuracy_m = label.get("accuracy_m")
                if geometry.geom_type == "Point" and accuracy_m is not None and accuracy_m > 0:
                    leakage_geometry = projected.buffer(float(accuracy_m))
                if calibration_exclusion_area is not None and calibration_exclusion_area.intersects(leakage_geometry):
                    counts["excluded_spatial_proximity"] += 1
                    continue
                window, support, sample_mode, support_error = _field_label_raster_support(
                    dataset, geometry, projected, label.get("accuracy_m"),
                )
                if support_error == "large_support":
                    counts["excluded_large_support_window"] += 1
                    continue
                if support_error or window is None or support is None:
                    counts["excluded_without_valid_pixels"] += 1
                    continue
                predictions, valid = read_prediction(window)
                support_count = int(np.count_nonzero(support))
                selected = support & valid
                pixel_count = int(np.count_nonzero(selected))
                if pixel_count == 0:
                    counts["excluded_without_valid_pixels"] += 1
                    continue
                if sample_mode == "accuracy_envelope" and pixel_count != support_count:
                    counts["excluded_incomplete_accuracy_support"] += 1
                    continue
                selected_predictions = predictions[selected]
                if sample_mode == "accuracy_envelope":
                    if np.any(selected_predictions != selected_predictions[0]):
                        counts["excluded_spatially_ambiguous_accuracy_support"] += 1
                        continue
                    predicted_water = bool(selected_predictions[0])
                    counts["point_accuracy_envelope_records"] += 1
                elif sample_mode == "point_center":
                    predicted_water = bool(selected_predictions[0])
                    counts["point_center_pixel_records"] += 1
                else:
                    predicted_water = float(np.count_nonzero(selected_predictions)) / pixel_count >= 0.5
                supported_pixels += pixel_count
            except WindowError:
                counts["excluded_without_valid_pixels"] += 1
                continue

            truth_water = category in positive_classes
            counts["used"] += 1
            class_results[category]["used"] += 1
            class_results[category]["predicted_water"] += int(predicted_water)
            key = ("true_positive" if predicted_water else "false_negative") if truth_water else (
                "false_positive" if predicted_water else "true_negative")
            confusion[key] += 1

    tp, fp = confusion["true_positive"], confusion["false_positive"]
    tn, fn = confusion["true_negative"], confusion["false_negative"]

    def ratio(numerator: int, denominator: int) -> float | None:
        return round(numerator / denominator, 4) if denominator else None

    precision = ratio(tp, tp + fp)
    recall = ratio(tp, tp + fn)
    specificity = ratio(tn, tn + fp)
    f1_denominator = 2 * tp + fp + fn
    f1 = round(2 * tp / f1_denominator, 4) if f1_denominator else None
    accuracy = ratio(tp + tn, counts["used"])
    balanced_accuracy = round((recall + specificity) / 2, 4) if recall is not None and specificity is not None else None
    status = ("no_holdout_labels" if counts["holdout_records"] == 0 else "no_eligible_labels") if counts["used"] == 0 else (
        "single_class_reference_subset" if tp + fn == 0 or tn + fp == 0 else "holdout_reference_comparison")
    return {
        "analysis_id": analysis_id, "region_id": row["region_id"],
        "status": status, "prediction_method": prediction_method,
        "comparison_scene_datetime": after_datetime,
        "max_time_delta_days": max_time_delta_days,
        "label_classes": {"water": sorted(positive_classes), "non_water": sorted(negative_classes)},
        "counts": counts, "confusion_matrix": confusion,
        "metrics": {"accuracy": accuracy, "precision_water": precision,
                    "recall_water": recall, "specificity_non_water": specificity,
                    "f1_water": f1, "balanced_accuracy": balanced_accuracy},
        "class_results": class_results, "raster_pixels_supporting_used_labels": supported_pixels,
        "scope": "Metrics use reviewer-marked holdout labels only; calibration-role labels are excluded. Holdout labels within 1,000 m of a time-matched calibration label are excluded to reduce spatial leakage. This distance guard does not prove statistical independence or representative sampling. Points with reported accuracy_m use a projected circular support envelope: every intersected paired-valid pixel must be valid and agree, or the record is excluded as incomplete or spatially ambiguous. This is not a probabilistic GPS-error model. Points without accuracy_m sample one raster cell; area labels use the majority of intersecting valid cells. Seasonal, vegetation-covered, unchanged-reference, and other classes are excluded from this water/non-water comparison. This endpoint evaluates the saved screen and does not train or alter thresholds.",
    }


@app.post("/api/v1/analyses/{analysis_id}/calibration/mndwi")
def propose_mndwi_calibration(analysis_id: str,
                              max_time_delta_days: int = Query(default=5, ge=0, le=30),
                              x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    import numpy as np
    import rasterio
    from pyproj import Transformer
    from rasterio.errors import WindowError
    from shapely.geometry import shape
    from shapely.ops import transform as transform_geometry

    require_admin(x_api_admin_token)
    row = get_analysis(analysis_id)
    result = row.get("result_json") or {}
    after_datetime = (result.get("after") or {}).get("datetime")
    if not after_datetime:
        raise HTTPException(409, "Analysis has no comparison-scene timestamp for calibration.")
    try:
        after_time = datetime.fromisoformat(after_datetime.replace("Z", "+00:00"))
    except (TypeError, ValueError) as exc:
        raise HTTPException(409, "Analysis comparison-scene timestamp is invalid.") from exc
    if after_time.tzinfo is None or after_time.utcoffset() is None:
        raise HTTPException(409, "Analysis comparison-scene timestamp must include a timezone.")
    raster_name = row.get("after_raster")
    raster_path = (settings.RESULTS_DIR / raster_name).resolve() if raster_name else None
    if not raster_path or raster_path.parent != settings.RESULTS_DIR.resolve() or not raster_path.is_file():
        raise HTTPException(404, "Analysis raster output is unavailable.")
    with engine.connect() as connection:
        verified_rows = connection.execute(select(observations).where(
            observations.c.region_id == row["region_id"],
            observations.c.status == "field_verified",
            observations.c.validation_role == "calibration",
        ).order_by(observations.c.observed_at.asc())).all()
    labels = [row_dict(item) for item in verified_rows]
    water_classes = {"open_water"}
    non_water_classes = {"bare_fill", "built_surface"}
    evaluation_classes = water_classes | non_water_classes
    counts: dict[str, Any] = {
        "field_verified_calibration_records": len(labels), "eligible_class_records": 0,
        "within_time_window": 0, "used": 0,
        "excluded_class": 0, "excluded_time_or_missing_time": 0,
        "excluded_without_valid_pixels": 0, "excluded_large_polygon": 0,
        "point_accuracy_envelope_records": 0, "point_center_pixel_records": 0,
        "excluded_incomplete_accuracy_support": 0, "excluded_large_support_window": 0,
        "open_water": 0, "non_water": 0,
    }
    sample_score_lows: list[float] = []
    sample_score_highs: list[float] = []
    sample_truth: list[bool] = []
    with rasterio.open(raster_path) as dataset:
        descriptions = {name: index for index, name in enumerate(dataset.descriptions, start=1) if name}
        if "after_mndwi" not in descriptions or "valid_pair_mask" not in descriptions:
            raise HTTPException(409, "MNDWI calibration requires an optical analysis raster with after_mndwi and valid_pair_mask bands.")
        mndwi_band = descriptions["after_mndwi"]
        valid_band = descriptions["valid_pair_mask"]
        transformer = Transformer.from_crs("EPSG:4326", dataset.crs, always_xy=True)

        for label in labels:
            category = label.get("category")
            if category not in evaluation_classes:
                counts["excluded_class"] += 1
                continue
            counts["eligible_class_records"] += 1
            observed_at = label.get("observed_at")
            try:
                observed_time = datetime.fromisoformat(observed_at.replace("Z", "+00:00")) if observed_at else None
            except (TypeError, ValueError):
                observed_time = None
            if observed_time is None or abs((observed_time - after_time).total_seconds()) > max_time_delta_days * 86400:
                counts["excluded_time_or_missing_time"] += 1
                continue
            counts["within_time_window"] += 1
            geometry_json = label.get("geometry_json")
            try:
                geometry = shape(geometry_json) if isinstance(geometry_json, dict) else None
            except Exception:
                geometry = None
            if geometry is None or geometry.is_empty or not geometry.is_valid:
                counts["excluded_without_valid_pixels"] += 1
                continue
            try:
                projected = transform_geometry(transformer.transform, geometry)
                window, support, sample_mode, support_error = _field_label_raster_support(
                    dataset, geometry, projected, label.get("accuracy_m"),
                )
                if support_error == "large_support":
                    if geometry.geom_type in {"Polygon", "MultiPolygon"}:
                        counts["excluded_large_polygon"] += 1
                    else:
                        counts["excluded_large_support_window"] += 1
                    continue
                if support_error or window is None or support is None:
                    counts["excluded_without_valid_pixels"] += 1
                    continue
                mndwi = dataset.read(mndwi_band, window=window, masked=True)
                paired = dataset.read(valid_band, window=window, masked=True)
                valid = (~np.ma.getmaskarray(mndwi) & np.isfinite(mndwi.data)
                         & ~np.ma.getmaskarray(paired) & np.isfinite(paired.data) & (paired.data >= 0.5))
                selected = support & valid
                support_count = int(np.count_nonzero(support))
                selected_count = int(np.count_nonzero(selected))
                if sample_mode == "accuracy_envelope" and selected_count != support_count:
                    counts["excluded_incomplete_accuracy_support"] += 1
                    continue
                values = np.asarray(mndwi.data[selected], dtype=np.float32)
            except WindowError:
                counts["excluded_without_valid_pixels"] += 1
                continue
            if values.size == 0:
                counts["excluded_without_valid_pixels"] += 1
                continue
            if sample_mode == "accuracy_envelope":
                sample_score_lows.append(float(np.min(values)))
                sample_score_highs.append(float(np.max(values)))
                counts["point_accuracy_envelope_records"] += 1
            else:
                # The upper median makes the >= rule match majority-water
                # classification for both odd and even area-label pixel counts.
                score = float(np.partition(values, values.size // 2)[values.size // 2])
                sample_score_lows.append(score)
                sample_score_highs.append(score)
                if sample_mode == "point_center":
                    counts["point_center_pixel_records"] += 1
            is_water = category in water_classes
            sample_truth.append(is_water)
            counts["used"] += 1
            counts["open_water" if is_water else "non_water"] += 1

    current_threshold = float((result.get("thresholds") or {}).get(
        "mndwi_water", settings.MNDWI_WATER_THRESHOLD))
    response: dict[str, Any] = {
        "analysis_id": analysis_id, "region_id": row["region_id"],
        "status": "no_calibration_labels", "comparison_scene_datetime": after_datetime,
        "max_time_delta_days": max_time_delta_days,
        "current_threshold": current_threshold, "candidate_threshold": None,
        "counts": counts,
        "method": "Search empirical quantile thresholds on calibration-role labels. Points without accuracy_m use one paired-valid pixel. Points with accuracy_m use every paired-valid pixel intersecting the reported-radius support envelope; a threshold only predicts that label when all envelope pixels agree, and mixed envelopes are excluded as ambiguous. Polygon/MultiPolygon labels use the upper median of paired-valid intersecting pixels. Select the threshold maximizing record-level balanced accuracy, then unambiguous-label coverage, then proximity to the current threshold.",
        "notice": "This only proposes an MNDWI threshold. It does not tune water-fraction endmembers, NDBI, SAR, fusion, or future predictions; it never changes workspace defaults. Reported point accuracy is used as a conservative spatial support envelope, not as a probabilistic error model. Use a spatially separated holdout only once after applying the candidate to a new analysis.",
    }
    if counts["used"] == 0:
        return response
    if counts["open_water"] == 0 or counts["non_water"] == 0:
        response["status"] = "single_class_calibration_subset"
        response["notice"] = "Calibration needs both open_water and bare_fill/built_surface labels. No threshold recommendation was produced."
        return response

    score_lows = np.asarray(sample_score_lows, dtype=np.float64)
    score_highs = np.asarray(sample_score_highs, dtype=np.float64)
    truth = np.asarray(sample_truth, dtype=bool)
    candidate_thresholds = np.unique(np.concatenate((
        np.quantile(np.concatenate((score_lows, score_highs)), np.linspace(0.0, 1.0, 401)),
        np.asarray([current_threshold]),
    )))

    def score_threshold(threshold: float) -> dict[str, Any]:
        predicted_water = score_lows >= threshold
        predicted_non_water = score_highs < threshold
        determinate = predicted_water | predicted_non_water
        ambiguous = ~determinate
        tp = int(np.count_nonzero(predicted_water & truth))
        fn = int(np.count_nonzero(predicted_non_water & truth))
        tn = int(np.count_nonzero(predicted_non_water & ~truth))
        fp = int(np.count_nonzero(predicted_water & ~truth))
        water_count = int(np.count_nonzero(determinate & truth))
        non_water_count = int(np.count_nonzero(determinate & ~truth))
        used = water_count + non_water_count
        recall = tp / (tp + fn) if tp + fn else None
        specificity = tn / (tn + fp) if tn + fp else None
        precision = tp / (tp + fp) if tp + fp else None
        balanced = (recall + specificity) / 2 if recall is not None and specificity is not None else None
        return {"threshold": float(threshold), "balanced_accuracy": balanced,
                "accuracy": (tp + tn) / used if used else None, "precision_water": precision,
                "recall_water": recall, "specificity_non_water": specificity,
                "counts": {"input_records": int(len(truth)), "used": used,
                           "ambiguous_support_records": int(np.count_nonzero(ambiguous)),
                           "open_water": water_count, "non_water": non_water_count},
                "confusion_matrix": {"true_positive": tp, "false_positive": fp,
                                     "true_negative": tn, "false_negative": fn}}

    baseline = score_threshold(current_threshold)
    candidate_results = [score_threshold(float(value)) for value in candidate_thresholds]
    rankable = [item for item in candidate_results if item["balanced_accuracy"] is not None]
    eligible = [item for item in rankable
                if min(item["counts"]["open_water"], item["counts"]["non_water"]) >= 10]
    best = min(eligible or rankable,
               key=lambda item: (-float(item["balanced_accuracy"]), -item["counts"]["used"],
                                 abs(item["threshold"] - current_threshold), item["threshold"])) if rankable else None
    response.update({
        "status": "candidate_ready" if eligible else "insufficient_calibration_labels",
        "candidate_threshold": round(best["threshold"], 6) if eligible and best is not None else None,
        "baseline_calibration_metrics": baseline,
        "best_calibration_metrics": best,
        "threshold_candidates_evaluated": len(candidate_results),
    })
    if response["candidate_threshold"] is None:
        response["notice"] = "At least 10 time-matched, field-verified and spatially unambiguous calibration labels are required in each of open_water and bare_fill/built_surface at the selected threshold. Mixed reported-accuracy envelopes are excluded. These minimum counts still do not establish adequate statistical power."
        return response

    artifact = {
        "artifact_type": "mndwi_threshold_calibration_proposal",
        "created_at": now_iso(), "analysis_id": analysis_id, "region_id": row["region_id"],
        "comparison_scene_datetime": after_datetime, "max_time_delta_days": max_time_delta_days,
        "current_threshold": current_threshold, "candidate_threshold": response["candidate_threshold"],
        "minimum_per_class": 10, "counts": counts,
        "baseline_calibration_metrics": baseline, "best_calibration_metrics": best,
        "selection_method": response["method"],
        "application": "For the next optical analysis request for this area, pass mndwi_water_threshold with candidate_threshold. This override applies to that analysis only and does not alter global defaults.",
        "holdout_protocol": "Keep holdout labels separate from calibration labels. After running a new analysis with this threshold, use its field-validation endpoint once for the predesignated holdout. Holdout labels within 1,000 m of time-matched calibration geometries are excluded. Do not select or reselect a threshold based on the holdout result.",
        "limitations": [
            "This proposal tunes MNDWI water classification only; it does not calibrate NDBI, water-fraction endmembers, Sentinel-1 thresholds, or sensor fusion.",
            "The 10-label minimum per class is only a computational guard, not a sample-size or statistical-power guarantee.",
            "Reported point accuracy_m is used as a circular spatial support envelope, not as a probability distribution. Calibration labels whose support pixels are incomplete or cross the candidate threshold are excluded at that threshold; threshold-specific counts report this loss of coverage.",
            "A spatial buffer reduces direct leakage but does not prove independent or representative sampling.",
            "The calibration labels must be independently reviewed, time-matched, and collected with an approved field protocol.",
        ],
    }
    settings.RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    artifact_path = settings.RESULTS_DIR / f"{analysis_id}-mndwi-calibration.json"
    artifact_path.write_text(json.dumps(artifact, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    response["artifact_url"] = f"/api/v1/analyses/{analysis_id}/calibration/mndwi.json"
    return response


@app.get("/api/v1/analyses/{analysis_id}/calibration/mndwi.json")
def mndwi_calibration_artifact(analysis_id: str) -> FileResponse:
    get_analysis(analysis_id)
    path = (settings.RESULTS_DIR / f"{analysis_id}-mndwi-calibration.json").resolve()
    if path.parent != settings.RESULTS_DIR.resolve() or not path.is_file():
        raise HTTPException(404, "No MNDWI calibration proposal has been saved for this analysis.")
    return FileResponse(path, media_type="application/json", filename=f"canalwatchai-{analysis_id}-mndwi-calibration.json")


def analysis_report_context(row: dict[str, Any], region: dict[str, Any]) -> dict[str, Any]:
    result = _with_analysis_area_units(row["result_json"])
    result["soilgrids_context"] = soilgrids.summarize_region(region)
    result["terrain_context"] = terrain.summarize_region(region)
    result["nisar_context"] = nisar_context.summarize_region(region, (result.get("after") or {}).get("datetime"))
    result["nisar_diagnostic"] = _analysis_nisar_diagnostic(row, result)
    result["water_history_context"] = water_history.summarize_region_history(row["region_id"])
    result["water_persistence_context"] = water_persistence.summarize_region(row["region_id"])
    result["screened_candidate_locations"] = _screened_candidate_locations(row.get("geojson"))
    result["crop_context"] = crop_calendars.references_for_region(row["region_id"])
    try:
        result["field_validation_context"] = analysis_field_validation(row["id"], 5)
    except HTTPException as exc:
        result["field_validation_context"] = {"status": "unavailable", "reason": exc.detail}
    return result


@app.get("/api/v1/analyses/{analysis_id}/review-bundle.zip")
def analysis_review_bundle(analysis_id: str) -> Response:
    row = get_analysis(analysis_id)
    region = get_region(row["region_id"])
    raster_name = row.get("after_raster")
    raster_path = (settings.RESULTS_DIR / raster_name).resolve() if raster_name else None
    if not raster_path or raster_path.parent != settings.RESULTS_DIR.resolve() or not raster_path.is_file():
        raise HTTPException(404, "Analysis raster output is unavailable; the review bundle cannot be built.")

    result = analysis_report_context(row, region)
    analysis_document = {
        "analysis": {key: row.get(key) for key in (
            "id", "region_id", "module", "mode", "before_collection", "before_item",
            "after_collection", "after_item", "created_at",
        )},
        "result": result,
    }
    geojson_document = _with_geojson_area_units(row.get("geojson"))
    artifacts = [
        ("analysis.json", json.dumps(analysis_document, ensure_ascii=False, sort_keys=True,
                                      separators=(",", ":"), allow_nan=False).encode("utf-8"), "application/json"),
        ("analysis.geojson", json.dumps(geojson_document, ensure_ascii=False, sort_keys=True,
                                         separators=(",", ":"), allow_nan=False).encode("utf-8"), "application/geo+json"),
        ("review.pdf", build_analysis_pdf(region, result), "application/pdf"),
    ]
    raster_digest = hashlib.sha256()
    with raster_path.open("rb") as raster_file:
        for chunk in iter(lambda: raster_file.read(1024 * 1024), b""):
            raster_digest.update(chunk)
    manifest = {
        "manifest_version": 1,
        "generated_at": now_iso(),
        "analysis_id": row["id"],
        "region": {"id": region["id"], "label": region["label"], "district": region["district"],
                   "upazila": region["upazila"], "aoi_source": region["aoi_source"]},
        "source_scenes": {"before": result.get("before"), "after": result.get("after"),
                           "radar": result.get("radar_scenes")},
        "artifacts": ([{"path": name, "media_type": media_type, "size_bytes": len(payload),
                        "sha256": hashlib.sha256(payload).hexdigest()}
                       for name, payload, media_type in artifacts]
                      + [{"path": "analysis.tif", "media_type": "image/tiff",
                          "size_bytes": raster_path.stat().st_size, "sha256": raster_digest.hexdigest()}]),
        "integrity_scope": "SHA-256 values detect changes to bundled files relative to this manifest. They do not authenticate the source, operator, acquisition, or legal status. This bundle is unsigned and is not court-ready evidence.",
    }
    readme = (
        "CanalWatchAI screening review bundle\n\n"
        "Contents: analysis.json, analysis.geojson, analysis.tif, review.pdf, and manifest.json.\n"
        "The manifest lists a SHA-256 digest and byte size for each analysis artifact. Verify the files before review.\n"
        "This is a preliminary, uncalibrated screening package for human review. Hashes provide file-integrity checks only; "
        "they are not a digital signature, do not prove source authenticity, and do not make this a legal or court-ready dossier.\n"
    ).encode("utf-8")
    output = io.BytesIO()
    with zipfile.ZipFile(output, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as bundle:
        for name, payload, _media_type in artifacts:
            bundle.writestr(name, payload)
        bundle.write(raster_path, arcname="analysis.tif", compress_type=zipfile.ZIP_STORED)
        bundle.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2,
                                                     allow_nan=False).encode("utf-8"))
        bundle.writestr("README.txt", readme)
    payload = output.getvalue()
    return Response(payload, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="canalwatchai-{analysis_id}-review-bundle.zip"',
                             "X-Content-SHA256": hashlib.sha256(payload).hexdigest()})


@app.get("/api/v1/regions/{region_id}/legal-baselines")
def list_baselines(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(baselines).where(baselines.c.region_id == region_id)
                                  .order_by(baselines.c.uploaded_at.desc())).all()
    features = []
    for row in rows:
        item = row_dict(row)
        geom = item["geometry_json"]
        if geom.get("type") == "FeatureCollection":
            features.extend(geom.get("features", []))
        else:
            features.append({"type": "Feature", "geometry": geom,
                "properties": {"baseline_id": item["id"], "label": item["label"], "source_name": item["source_name"],
                               "source_survey": item["source_survey"], "source_date": item["source_date"],
                               "is_authoritative": item["is_authoritative"]}})
    return {"type": "FeatureCollection", "features": features,
            "notice": "User-supplied baseline data is not authoritative unless independently verified.",
            "count": len(rows)}


@app.post("/api/v1/regions/{region_id}/legal-baselines", status_code=201)
async def upload_baseline(region_id: str, request: Request,
                          x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    region = get_region(region_id)
    body = await request.body()
    if len(body) > settings.MAX_GEOJSON_BYTES:
        raise HTTPException(413, "GeoJSON upload exceeds the configured size limit.")
    try:
        payload = json.loads(body)
        features, warnings = validate_geojson_baseline(payload)
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        raise HTTPException(422, str(exc)) from exc
    for feature in features:
        if not allowed_upload_region(region_id, feature):
            raise HTTPException(422, "Every baseline polygon must intersect the pilot area's approximate review envelope.")
    source_name = str((payload.get("properties") or {}).get("source_name", "User supplied"))[:240]
    source_survey = str((payload.get("properties") or {}).get("source_survey", "unknown"))[:24]
    label = str((payload.get("properties") or {}).get("label", "Imported reference baseline"))[:200]
    record_id = str(uuid4())
    geometry_json = {"type": "FeatureCollection", "features": features}
    with engine.begin() as connection:
        connection.execute(baselines.insert().values(id=record_id, region_id=region_id, label=label,
            source_name=source_name, source_survey=source_survey, geometry_json=geometry_json,
            source_date=(payload.get("properties") or {}).get("source_date"), is_authoritative=False,
            uploaded_at=now_iso()))
        if engine.dialect.name == "postgresql":
            connection.exec_driver_sql("UPDATE legal_baselines SET geom = ST_SetSRID(ST_GeomFromGeoJSON(geometry_json::text), 4326) WHERE id = %s", (record_id,))
    return {"id": record_id, "region_id": region_id, "feature_count": len(features),
            "is_authoritative": False, "warnings": warnings,
            "notice": "Stored as an unverified reference only; this upload does not grant cadastral or legal authority."}


@app.get("/api/v1/regions/{region_id}/microzones/template", response_class=Response)
def microzone_template(region_id: str) -> Response:
    region = get_region(region_id)
    template = {
        "type": "FeatureCollection",
        "name": f"canalwatchai-{region_id}-microzones-template",
        "properties": {
            "region_id": region_id,
            "source_name": "",
            "source_license": "",
            "source_url": "",
            "source_date": "",
        },
        "metadata": {
            "template_version": 1,
            "region_id": region_id,
            "region_label": region["label"],
            "collection_note": ("Empty template only. Add polygons from a source whose reuse is permitted, "
                                "and confirm local zone labels and boundaries before import."),
            "example_feature_not_for_import": {
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": []},
                "properties": {
                    "zone_code": "replace-with-locally-confirmed-code",
                    "label": "replace-with-locally-confirmed-label",
                    "landmark": "optional locally confirmed landmark",
                },
            },
        },
        "features": [],
    }
    content = json.dumps(template, ensure_ascii=False, indent=2) + "\n"
    return Response(
        content=content,
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="canalwatchai-{region_id}-microzones-template.geojson"'},
    )


@app.get("/api/v1/regions/{region_id}/microzones")
def list_microzones(region_id: str) -> dict[str, Any]:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(microzones).where(microzones.c.region_id == region_id)
                                  .order_by(microzones.c.zone_code)).all()
    features = [{"type": "Feature", "geometry": row.geometry_json,
                 "properties": {"id": row.id, "region_id": row.region_id, "zone_code": row.zone_code,
                                "label": row.label, "landmark": row.landmark, "source_name": row.source_name,
                                "source_url": row.source_url, "source_license": row.source_license,
                                "source_date": row.source_date, "created_at": row.created_at,
                                "boundary_status": "operator_supplied_unverified"}}
                for row in rows]
    return {"type": "FeatureCollection", "features": features, "count": len(features),
            "notice": "Operator-supplied microzones are unverified reference geometry, not cadastral or legal boundaries."}


def microzone_matches_for_point(connection, region_id: str, longitude: float, latitude: float) -> tuple[list[dict[str, Any]], int]:
    rows = connection.execute(select(microzones).where(microzones.c.region_id == region_id)
                              .order_by(microzones.c.zone_code)).all()
    point = Point(longitude, latitude)
    matches = []
    for row in rows:
        geometry = shape(row.geometry_json)
        if geometry.covers(point):
            matches.append({"id": row.id, "zone_code": row.zone_code, "label": row.label,
                            "landmark": row.landmark, "source_name": row.source_name})
    return matches, len(rows)


class MicrozoneCoordinate(BaseModel):
    longitude: float = Field(ge=-180, le=180)
    latitude: float = Field(ge=-90, le=90)


@app.post("/api/v1/regions/{region_id}/microzones/locate")
def locate_microzone(region_id: str, payload: MicrozoneCoordinate) -> dict[str, Any]:
    get_region(region_id)
    with engine.connect() as connection:
        matches, configured_count = microzone_matches_for_point(
            connection, region_id, payload.longitude, payload.latitude)
    status = (
        "no_zones_loaded" if configured_count == 0 else
        "no_zone_match" if not matches else
        "matched" if len(matches) == 1 else
        "overlapping_zones"
    )
    return {"region_id": region_id, "status": status, "matches": matches,
            "notice": "Only a single matching operator-supplied polygon can assign a local zone; overlaps are left unresolved."}


@app.post("/api/v1/regions/{region_id}/microzones", status_code=201)
async def upload_microzones(region_id: str, request: Request,
                            x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    get_region(region_id)
    body = await request.body()
    if len(body) > settings.MAX_GEOJSON_BYTES:
        raise HTTPException(413, "GeoJSON upload exceeds the configured size limit.")
    try:
        payload = json.loads(body)
        features, warnings = validate_geojson_baseline(payload)
    except (json.JSONDecodeError, UnicodeDecodeError, ValueError, TypeError) as exc:
        raise HTTPException(422, str(exc)) from exc
    if payload.get("type") != "FeatureCollection":
        raise HTTPException(422, "Microzone imports must be a GeoJSON FeatureCollection in EPSG:4326.")
    collection_properties = payload.get("properties") or {}
    if not isinstance(collection_properties, dict):
        raise HTTPException(422, "FeatureCollection properties must be a JSON object.")
    source_name = str(collection_properties.get("source_name") or "").strip()
    source_license = str(collection_properties.get("source_license") or "").strip()
    source_url = str(collection_properties.get("source_url") or "").strip() or None
    source_date = str(collection_properties.get("source_date") or "").strip() or None
    if not source_name or len(source_name) > 240:
        raise HTTPException(422, "Provide a source name no longer than 240 characters.")
    if not source_license or len(source_license) > 160:
        raise HTTPException(422, "Provide the source licence or permission basis (up to 160 characters).")
    if source_url:
        try:
            parsed_url = httpx.URL(source_url)
        except httpx.InvalidURL as exc:
            raise HTTPException(422, "Source URL must be a valid HTTP or HTTPS URL.") from exc
        if parsed_url.scheme not in {"http", "https"} or not parsed_url.host or len(source_url) > 500:
            raise HTTPException(422, "Source URL must be a valid HTTP or HTTPS URL up to 500 characters.")
    if source_date and len(source_date) > 32:
        raise HTTPException(422, "Source date or vintage must be no longer than 32 characters.")
    zone_codes: set[str] = set()
    pilot_envelope = region_geometry(settings.REGIONS[region_id]).buffer(0.05)
    for feature in features:
        if not allowed_upload_region(region_id, feature):
            raise HTTPException(422, "Every microzone polygon must intersect the pilot area's approximate review envelope.")
        if not pilot_envelope.covers(shape(feature["geometry"])):
            raise HTTPException(422, "Every microzone polygon must fit inside the pilot area's buffered review envelope.")
        properties = feature.get("properties") or {}
        zone_code = str(properties.get("zone_code") or "").strip()
        label = str(properties.get("label") or "").strip()
        if not zone_code or len(zone_code) > 80 or not label or len(label) > 200:
            raise HTTPException(422, "Every polygon needs a zone_code (up to 80 characters) and label (up to 200 characters).")
        normalized_code = zone_code.casefold()
        if normalized_code in zone_codes:
            raise HTTPException(422, f"Duplicate zone_code in upload: {zone_code}.")
        zone_codes.add(normalized_code)
    with engine.connect() as connection:
        existing_codes = {str(code).casefold() for code in connection.execute(
            select(microzones.c.zone_code).where(microzones.c.region_id == region_id)
        ).scalars()}
    conflicts = sorted(zone_codes & existing_codes)
    if conflicts:
        raise HTTPException(409, "These zone_code values already exist for the selected pilot: " + ", ".join(conflicts[:10]))
    stamp = now_iso()
    saved = []
    with engine.begin() as connection:
        for index, feature in enumerate(features, start=1):
            props = feature.get("properties") or {}
            zone_id = str(uuid4())
            zone_code = str(props["zone_code"]).strip()
            label = str(props["label"]).strip()
            landmark = str(props.get("landmark") or "")[:240]
            connection.execute(microzones.insert().values(id=zone_id, region_id=region_id,
                zone_code=zone_code, label=label, landmark=landmark, geometry_json=feature["geometry"],
                source_name=source_name, source_url=source_url, source_license=source_license,
                source_date=source_date, created_at=stamp))
            saved.append({"id": zone_id, "zone_code": zone_code, "label": label, "landmark": landmark})
    return {"region_id": region_id, "zones": saved, "warnings": warnings,
            "notice": "Microzones were saved as operator-supplied, unverified reference data; no cadastral or legal status is implied."}


class ObservationInput(BaseModel):
    reporter: str = Field(default="Anonymous", max_length=120)
    category: str = Field(min_length=2, max_length=80)
    note: str = Field(min_length=2, max_length=1000)
    observed_at: str | None = Field(default=None, max_length=40)
    accuracy_m: float | None = Field(default=None, gt=0, le=100000)
    geometry: dict[str, Any] | None = None


FIELD_VALIDATION_CLASSES = {
    "open_water", "seasonal_waterway", "vegetation_covered_waterway",
    "bare_fill", "built_surface", "unchanged_reference",
}
FIELD_VALIDATION_ROLES = {"calibration", "holdout"}

FIELD_MEASUREMENT_SCHEMA = {
    "soil_moisture_vwc_pct": {"label": "Soil volumetric moisture", "unit": "% v/v", "minimum": 0, "maximum": 100},
    "soil_ph": {"label": "Soil pH", "unit": "pH", "minimum": 0, "maximum": 14},
    "soil_ec": {"label": "Soil electrical conductivity", "unit": "dS/m", "minimum": 0, "maximum": 1000},
    "soil_organic_carbon": {"label": "Soil organic carbon", "unit": "g/kg", "minimum": 0, "maximum": 1000},
    "soil_clay": {"label": "Soil clay fraction", "unit": "% dry mass", "minimum": 0, "maximum": 100},
    "soil_sand": {"label": "Soil sand fraction", "unit": "% dry mass", "minimum": 0, "maximum": 100},
    "water_level": {"label": "Water level", "unit": "m", "minimum": -100, "maximum": 100},
    "discharge": {"label": "River or channel discharge", "unit": "m3/s", "minimum": 0, "maximum": 100000},
    "flow_velocity": {"label": "Water flow velocity", "unit": "m/s", "minimum": 0, "maximum": 30},
    "rainfall": {"label": "Gauge rainfall over a recorded duration", "unit": "mm", "minimum": 0, "maximum": 5000},
}
FIELD_SOIL_MEASUREMENT_TYPES = {key for key in FIELD_MEASUREMENT_SCHEMA if key.startswith("soil_")}


def parse_observation_timestamp(value: Any, *, required: bool = False) -> str:
    if value is None or value == "":
        if required:
            raise HTTPException(422, "Field labels require an observed_at timestamp with a timezone.")
        return now_iso()
    if not isinstance(value, str):
        raise HTTPException(422, "Observation time must be an ISO 8601 timestamp with a timezone.")
    try:
        parsed_time = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(422, "Observation time must be an ISO 8601 timestamp with a timezone.") from exc
    if parsed_time.tzinfo is None or parsed_time.utcoffset() is None:
        raise HTTPException(422, "Observation time must include its timezone offset.")
    observation_utc = parsed_time.astimezone(timezone.utc)
    if observation_utc > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise HTTPException(422, "Observation time cannot be in the future.")
    return observation_utc.isoformat()


def normalize_observation_geometry(geometry: dict[str, Any], region: dict[str, Any]) -> dict[str, Any]:
    from shapely.geometry import MultiPolygon, Point, Polygon, box, shape

    try:
        geom = shape(geometry)
    except Exception as exc:
        raise HTTPException(422, "Observation geometry is invalid GeoJSON.") from exc
    if geom.is_empty or not geom.is_valid or not isinstance(geom, (Point, Polygon, MultiPolygon)):
        raise HTTPException(422, "Observation geometry must be a valid Point, Polygon, or MultiPolygon.")
    min_x, min_y, max_x, max_y = geom.bounds
    if min_x < -180 or max_x > 180 or min_y < -90 or max_y > 90:
        raise HTTPException(422, "Observation coordinates must use WGS84 longitude and latitude (EPSG:4326).")
    west, south, east, north = region["bbox"]
    review_envelope = box(west, south, east, north).buffer(0.05)
    if not review_envelope.covers(geom):
        raise HTTPException(422, "Observation geometry is outside the approximate review envelope.")
    return geom.__geo_interface__


def validate_observation_crs(crs: Any) -> None:
    if crs is None:
        return
    from pyproj import CRS
    from pyproj.exceptions import CRSError

    name = crs.get("properties", {}).get("name") if isinstance(crs, dict) else crs
    try:
        epsg = CRS.from_user_input(name).to_epsg()
    except (TypeError, ValueError, CRSError) as exc:
        raise HTTPException(422, "GeoJSON CRS must be EPSG:4326 longitude/latitude.") from exc
    if epsg != 4326:
        raise HTTPException(422, "GeoJSON CRS must be EPSG:4326 longitude/latitude.")


@app.get("/api/v1/observations/field-label-template/{region_id}", response_class=Response)
def field_label_template(region_id: str, validation_role: str = Query(default="holdout")) -> Response:
    region = get_region(region_id)
    if validation_role not in FIELD_VALIDATION_ROLES:
        raise HTTPException(422, "validation_role must be calibration or holdout.")
    template = {
        "type": "FeatureCollection",
        "name": f"canalwatchai-{region_id}-field-labels-template",
        "metadata": {
            "template_version": 1,
            "region_id": region_id,
            "region_label": region["label"],
            "validation_role": validation_role,
            "collection_note": "Empty collection template. Add only directly observed, time-stamped field features before import.",
            "example_feature_not_for_import": {
                "type": "Feature",
                "geometry": None,
                "properties": {
                    "class": "open_water",
                    "observed_at": "YYYY-MM-DDTHH:MM:SS+06:00",
                    "source": "replace-with-field-campaign",
                    "accuracy_m": 5,
                    "validation_role": validation_role,
                },
            },
        },
        "features": [],
    }
    content = json.dumps(template, ensure_ascii=False, indent=2) + "\n"
    return Response(
        content=content,
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="canalwatchai-{region_id}-field-labels-template.geojson"'},
    )


@app.get("/api/v1/observations")
def list_observations(region_id: str = "sariakandi", limit: int = Query(default=50, ge=1, le=200)) -> list[dict[str, Any]]:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(observations).where(observations.c.region_id == region_id)
                                  .order_by(observations.c.created_at.desc()).limit(limit)).all()
    return [{k: v for k, v in row_dict(row).items() if k != "reporter"} for row in rows]


@app.get("/api/v1/observations/geojson")
def export_verified_observations(region_id: str = "sariakandi") -> Response:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(observations).where(
            observations.c.region_id == region_id,
            observations.c.status == "field_verified",
        ).order_by(observations.c.observed_at.asc())).all()
    features = []
    without_geometry = 0
    without_observation_time = 0
    for row in rows:
        item = row_dict(row)
        geometry = item.get("geometry_json")
        if not isinstance(geometry, dict) or geometry.get("type") not in {"Point", "Polygon", "MultiPolygon"}:
            without_geometry += 1
            continue
        observed_at = item.get("observed_at")
        if not observed_at:
            without_observation_time += 1
            continue
        features.append({
            "type": "Feature",
            "geometry": geometry,
            "properties": {
                "class": item["category"],
                "observed_at": observed_at,
                "source": item["source"],
                "accuracy_m": item.get("accuracy_m"),
                "review_status": "field_verified",
                "validation_role": item.get("validation_role") or "holdout",
                "microzone_code": item.get("microzone_code"),
                "microzone_label": item.get("microzone_label"),
                "microzone_source": item.get("microzone_source"),
                "region_id": region_id,
            },
        })
    collection = {
        "type": "FeatureCollection",
        "name": f"{region_id}-field-verified-observations",
        "features": features,
        "metadata": {
            "exported_at": now_iso(),
            "region_id": region_id,
            "filter": "field_verified observations with a Point, Polygon, or MultiPolygon geometry and observation timestamp",
            "feature_count": len(features),
            "excluded_verified_without_supported_geometry": without_geometry,
            "excluded_verified_without_observation_time": without_observation_time,
            "personal_reporter_names_and_free_text_notes_included": False,
        },
    }
    return Response(
        content=json.dumps(collection, ensure_ascii=False),
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="canalwatchai-{region_id}-verified-observations.geojson"'},
    )


@app.post("/api/v1/observations", status_code=201)
def create_observation(region_id: str, payload: ObservationInput) -> dict[str, Any]:
    region = get_region(region_id)
    geometry = payload.geometry
    if payload.accuracy_m is not None and geometry is None:
        raise HTTPException(422, "GPS accuracy can only be recorded with an observation location.")
    if geometry is not None:
        geometry = normalize_observation_geometry(geometry, region)
        if payload.accuracy_m is not None and geometry.get("type") != "Point":
            raise HTTPException(422, "GPS accuracy can only be recorded for a Point observation.")
    observed_at = parse_observation_timestamp(payload.observed_at)
    item = {"id": str(uuid4()), "region_id": region_id,
            "reporter": payload.reporter.strip() or "Anonymous", "category": payload.category.strip(),
            "note": payload.note.strip(), "observed_at": observed_at, "accuracy_m": payload.accuracy_m,
            "geometry_json": geometry, "status": "pending_review",
            "source": "web_form", "microzone_code": None, "microzone_label": None,
            "microzone_source": None, "created_at": now_iso()}
    microzone_match_status = "point_location_required"
    with engine.begin() as connection:
        if geometry and geometry.get("type") == "Point":
            longitude, latitude = geometry["coordinates"][:2]
            matches, configured_count = microzone_matches_for_point(connection, region_id, longitude, latitude)
            microzone_match_status = (
                "no_zones_loaded" if configured_count == 0 else
                "no_zone_match" if not matches else
                "matched" if len(matches) == 1 else
                "overlapping_zones"
            )
            if microzone_match_status == "matched":
                match = matches[0]
                item.update({"microzone_code": match["zone_code"], "microzone_label": match["label"],
                             "microzone_source": match["source_name"]})
        connection.execute(observations.insert().values(**item))
    return {**item, "microzone_match_status": microzone_match_status}


@app.post("/api/v1/observations/field-labels", status_code=201)
async def import_field_labels(region_id: str, request: Request,
                              validation_role: str = Query(default="holdout"),
                              x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    region = get_region(region_id)
    if validation_role not in FIELD_VALIDATION_ROLES:
        raise HTTPException(422, "validation_role must be calibration or holdout.")
    body = await request.body()
    if len(body) > settings.MAX_GEOJSON_BYTES:
        raise HTTPException(413, "GeoJSON upload exceeds the configured size limit.")
    try:
        payload = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(422, "Upload must be valid UTF-8 GeoJSON.") from exc
    if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection":
        raise HTTPException(422, "Upload must be a GeoJSON FeatureCollection in EPSG:4326.")
    validate_observation_crs(payload.get("crs"))
    features = payload.get("features")
    if not isinstance(features, list) or not features or len(features) > 20000:
        raise HTTPException(422, "GeoJSON must contain between 1 and 20,000 field-label features.")
    metadata = payload.get("metadata") or payload.get("properties") or {}
    dataset_source = None
    dataset_validation_role = validation_role
    if isinstance(metadata, dict):
        template_region_id = metadata.get("region_id")
        if template_region_id is not None and template_region_id != region_id:
            raise HTTPException(422, f"This field-label template is for {template_region_id}; import it for that pilot area or use the matching template.")
        template_role = metadata.get("validation_role")
        if template_role is not None and template_role != validation_role:
            raise HTTPException(422, f"This field-label template is for the {template_role} role; select the matching role or use the matching template.")
        dataset_source = metadata.get("source") or metadata.get("source_name")
    stamp = now_iso()
    records: list[dict[str, Any]] = []
    class_counts: dict[str, int] = {}
    role_counts: dict[str, int] = {"calibration": 0, "holdout": 0}
    for index, feature in enumerate(features, start=1):
        if not isinstance(feature, dict) or feature.get("type") != "Feature":
            raise HTTPException(422, f"Feature {index} is malformed.")
        validate_observation_crs(feature.get("crs"))
        properties = feature.get("properties")
        if not isinstance(properties, dict):
            raise HTTPException(422, f"Feature {index} must have a properties object.")
        category = str(properties.get("class") or "").strip()
        if category not in FIELD_VALIDATION_CLASSES:
            allowed = ", ".join(sorted(FIELD_VALIDATION_CLASSES))
            raise HTTPException(422, f"Feature {index} class must be one of: {allowed}.")
        geometry_json = feature.get("geometry")
        if not isinstance(geometry_json, dict):
            raise HTTPException(422, f"Feature {index} has no geometry.")
        geometry = normalize_observation_geometry(geometry_json, region)
        accuracy = properties.get("accuracy_m")
        if accuracy is not None:
            try:
                accuracy = float(accuracy)
            except (TypeError, ValueError) as exc:
                raise HTTPException(422, f"Feature {index} accuracy_m must be a positive number.") from exc
            if not 0 < accuracy <= 100000 or geometry.get("type") != "Point":
                raise HTTPException(422, f"Feature {index} accuracy_m is valid only for a Point and must be at most 100,000 m.")
        source = str(properties.get("source") or dataset_source or "").strip()
        if not source or len(source) > 40:
            raise HTTPException(422, f"Feature {index} requires a source of 1–40 characters (feature property or collection metadata).")
        record_validation_role = str(properties.get("validation_role") or dataset_validation_role).strip()
        if record_validation_role not in FIELD_VALIDATION_ROLES:
            raise HTTPException(422, f"Feature {index} validation_role must be calibration or holdout.")
        observed_at = parse_observation_timestamp(properties.get("observed_at"), required=True)
        records.append({
            "id": str(uuid4()), "region_id": region_id,
            "reporter": "Field label import", "category": category,
            "note": "Structured field label imported; free-text notes are not retained.",
            "observed_at": observed_at, "accuracy_m": accuracy,
            "geometry_json": geometry, "status": "pending_review",
            "source": source, "validation_role": record_validation_role, "created_at": stamp,
        })
        class_counts[category] = class_counts.get(category, 0) + 1
        role_counts[record_validation_role] += 1
    with engine.begin() as connection:
        connection.execute(observations.insert(), records)
    return {
        "region_id": region_id, "imported_count": len(records),
        "status": "pending_review", "class_counts": class_counts, "validation_role_counts": role_counts,
        "notice": "Imported labels remain pending review and are excluded from validation and calibration until a reviewer marks them field_verified. Calibration and holdout are kept separate; holdout labels within 1,000 m of calibration labels are excluded from holdout metrics.",
    }


def _measurement_text(properties: dict[str, Any], key: str, index: int, *, required: bool,
                      max_length: int) -> str | None:
    value = properties.get(key)
    if value is None or value == "":
        if required:
            raise HTTPException(422, f"Feature {index} requires {key}.")
        return None
    if not isinstance(value, str):
        raise HTTPException(422, f"Feature {index} {key} must be text.")
    value = value.strip()
    if (required and not value) or len(value) > max_length:
        raise HTTPException(422, f"Feature {index} {key} must contain 1–{max_length} characters.")
    return value or None


def _parse_measurement_feature(feature: Any, index: int, region_id: str,
                               dataset_source: str | None, stamp: str) -> dict[str, Any]:
    if not isinstance(feature, dict) or feature.get("type") != "Feature":
        raise HTTPException(422, f"Feature {index} is malformed.")
    validate_observation_crs(feature.get("crs"))
    properties = feature.get("properties")
    if not isinstance(properties, dict):
        raise HTTPException(422, f"Feature {index} must have a properties object.")

    measurement_type = str(properties.get("measurement_type") or "").strip()
    definition = FIELD_MEASUREMENT_SCHEMA.get(measurement_type)
    if not definition:
        raise HTTPException(422, f"Feature {index} measurement_type must be one of: {', '.join(FIELD_MEASUREMENT_SCHEMA)}.")
    raw_value = properties.get("value")
    if isinstance(raw_value, bool):
        raise HTTPException(422, f"Feature {index} value must be numeric.")
    try:
        value = float(raw_value)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, f"Feature {index} value must be numeric.") from exc
    if not math.isfinite(value) or not definition["minimum"] <= value <= definition["maximum"]:
        raise HTTPException(422, f"Feature {index} value is outside the permitted {definition['unit']} range.")
    unit = str(properties.get("unit") or "").strip()
    if unit != definition["unit"]:
        raise HTTPException(422, f"Feature {index} unit must be exactly {definition['unit']} for {measurement_type}.")

    observed_at = parse_observation_timestamp(properties.get("observed_at"), required=True)
    method = _measurement_text(properties, "method", index, required=True, max_length=160)
    source = _measurement_text(properties, "source", index, required=False, max_length=40) or dataset_source
    if not source:
        raise HTTPException(422, f"Feature {index} requires a source code of 1–40 characters.")
    instrument = _measurement_text(properties, "instrument", index, required=False, max_length=160)
    sample_id = _measurement_text(properties, "sample_id", index, required=False, max_length=120)
    station_id = _measurement_text(properties, "station_id", index, required=False, max_length=120)
    datum = _measurement_text(properties, "datum", index, required=measurement_type == "water_level", max_length=80)
    note = _measurement_text(properties, "note", index, required=False, max_length=500)

    depth_cm = None
    if properties.get("depth_cm") not in (None, ""):
        if isinstance(properties["depth_cm"], bool):
            raise HTTPException(422, f"Feature {index} depth_cm must be numeric.")
        try:
            depth_cm = float(properties["depth_cm"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, f"Feature {index} depth_cm must be numeric.") from exc
        if not math.isfinite(depth_cm) or not 0 <= depth_cm <= 200:
            raise HTTPException(422, f"Feature {index} depth_cm must be between 0 and 200 cm.")
    if measurement_type in FIELD_SOIL_MEASUREMENT_TYPES and depth_cm is None:
        raise HTTPException(422, f"Feature {index} soil measurements require depth_cm.")
    if measurement_type not in FIELD_SOIL_MEASUREMENT_TYPES and depth_cm is not None:
        raise HTTPException(422, f"Feature {index} depth_cm is only valid for soil measurements.")
    if sample_id and measurement_type not in FIELD_SOIL_MEASUREMENT_TYPES:
        raise HTTPException(422, f"Feature {index} sample_id is only valid for soil measurements.")
    if datum and measurement_type != "water_level":
        raise HTTPException(422, f"Feature {index} datum is only valid for water_level measurements.")

    duration_minutes = None
    if properties.get("duration_minutes") not in (None, ""):
        if isinstance(properties["duration_minutes"], bool):
            raise HTTPException(422, f"Feature {index} duration_minutes must be an integer.")
        try:
            duration_value = float(properties["duration_minutes"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, f"Feature {index} duration_minutes must be an integer.") from exc
        if not math.isfinite(duration_value) or not duration_value.is_integer():
            raise HTTPException(422, f"Feature {index} duration_minutes must be an integer.")
        duration_minutes = int(duration_value)
        if duration_minutes < 1 or duration_minutes > 44640:
            raise HTTPException(422, f"Feature {index} duration_minutes must be between 1 and 44,640 minutes.")
    if measurement_type == "rainfall" and duration_minutes is None:
        raise HTTPException(422, f"Feature {index} rainfall measurements require duration_minutes.")
    if measurement_type != "rainfall" and duration_minutes is not None:
        raise HTTPException(422, f"Feature {index} duration_minutes is only valid for rainfall measurements.")

    geometry = feature.get("geometry")
    if not isinstance(geometry, dict) or geometry.get("type") != "Point":
        raise HTTPException(422, f"Feature {index} measurements require a WGS84 Point geometry.")
    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, (list, tuple)) or len(coordinates) not in (2, 3):
        raise HTTPException(422, f"Feature {index} Point must contain longitude, latitude, and optional altitude.")
    try:
        if isinstance(coordinates[0], bool) or isinstance(coordinates[1], bool):
            raise ValueError("boolean coordinate")
        longitude, latitude = float(coordinates[0]), float(coordinates[1])
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, f"Feature {index} coordinates must be numeric WGS84 longitude/latitude.") from exc
    if (not math.isfinite(longitude) or not math.isfinite(latitude)
            or longitude < -180 or longitude > 180 or latitude < -90 or latitude > 90):
        raise HTTPException(422, f"Feature {index} coordinates must be valid WGS84 longitude/latitude.")
    saved_coordinates = [longitude, latitude]
    if len(coordinates) == 3:
        try:
            if isinstance(coordinates[2], bool):
                raise ValueError("boolean altitude")
            altitude = float(coordinates[2])
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, f"Feature {index} optional altitude must be numeric.") from exc
        if not math.isfinite(altitude):
            raise HTTPException(422, f"Feature {index} optional altitude must be finite.")
        saved_coordinates.append(altitude)

    return {
        "id": str(uuid4()), "region_id": region_id, "measurement_type": measurement_type,
        "value": value, "unit": unit, "observed_at": observed_at,
        "geometry_json": {"type": "Point", "coordinates": saved_coordinates},
        "method": method, "source": source, "instrument": instrument, "sample_id": sample_id,
        "depth_cm": depth_cm, "station_id": station_id, "datum": datum,
        "duration_minutes": duration_minutes, "note": note,
        "status": "pending_review", "created_at": stamp,
    }


@app.get("/api/v1/measurements/template/{region_id}", response_class=Response)
def field_measurement_template(region_id: str) -> Response:
    region = get_region(region_id)
    template = {
        "type": "FeatureCollection",
        "name": f"canalwatchai-{region_id}-field-measurements-template",
        "metadata": {
            "template_version": 1, "region_id": region_id, "region_label": region["label"],
            "collection_note": "Empty import template. Add only directly observed measurements with their source, method, units, time, and location.",
            "measurement_types": FIELD_MEASUREMENT_SCHEMA,
            "status_on_import": "pending_review",
            "analysis_usage": "Stored measurements do not enter classifications, validation scores, forecasts, or advice.",
        },
        "features": [],
    }
    return Response(
        content=json.dumps(template, ensure_ascii=False, indent=2) + "\n",
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="canalwatchai-{region_id}-field-measurements-template.geojson"'},
    )


@app.get("/api/v1/measurements")
def list_field_measurements(region_id: str = "sariakandi", limit: int = Query(default=100, ge=1, le=500)) -> list[dict[str, Any]]:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(field_measurements).where(
            field_measurements.c.region_id == region_id
        ).order_by(field_measurements.c.observed_at.desc()).limit(limit)).all()
    return [{key: value for key, value in row_dict(row).items() if key != "note"} for row in rows]


@app.get("/api/v1/measurements/geojson")
def export_verified_field_measurements(region_id: str = "sariakandi") -> Response:
    get_region(region_id)
    with engine.connect() as connection:
        rows = connection.execute(select(field_measurements).where(
            field_measurements.c.region_id == region_id,
            field_measurements.c.status == "field_verified",
        ).order_by(field_measurements.c.observed_at.asc())).all()
    features = []
    for row in rows:
        item = row_dict(row)
        features.append({
            "type": "Feature", "geometry": item["geometry_json"],
            "properties": {key: item.get(key) for key in (
                "measurement_type", "value", "unit", "observed_at", "method", "source",
                "instrument", "sample_id", "depth_cm", "station_id", "datum", "duration_minutes",
            )} | {"review_status": "field_verified", "region_id": region_id},
        })
    collection = {
        "type": "FeatureCollection", "name": f"{region_id}-field-verified-measurements",
        "features": features,
        "metadata": {
            "exported_at": now_iso(), "region_id": region_id,
            "filter": "Reviewer-verified measurements with numeric value, unit, time, method, source, and Point geometry.",
            "feature_count": len(features), "personal_notes_included": False,
            "analysis_usage": "Export only; these records are not automatically joined to satellite screens or forecasts.",
        },
    }
    return Response(
        content=json.dumps(collection, ensure_ascii=False),
        media_type="application/geo+json",
        headers={"Content-Disposition": f'attachment; filename="canalwatchai-{region_id}-verified-measurements.geojson"'},
    )


@app.post("/api/v1/measurements", status_code=201)
async def import_field_measurements(region_id: str, request: Request,
                                    x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    get_region(region_id)
    body = await request.body()
    if len(body) > settings.MAX_GEOJSON_BYTES:
        raise HTTPException(413, "Measurement GeoJSON exceeds the configured size limit.")
    try:
        payload = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise HTTPException(422, "Upload must be valid UTF-8 GeoJSON.") from exc
    if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection":
        raise HTTPException(422, "Upload must be a GeoJSON FeatureCollection in EPSG:4326.")
    validate_observation_crs(payload.get("crs"))
    metadata_value = payload.get("metadata") or payload.get("properties") or {}
    metadata_value = metadata_value if isinstance(metadata_value, dict) else {}
    template_region_id = metadata_value.get("region_id")
    if template_region_id is not None and template_region_id != region_id:
        raise HTTPException(422, f"This measurement template is for {template_region_id}; select that pilot or use the matching template.")
    dataset_source = metadata_value.get("source") or metadata_value.get("source_name")
    if dataset_source is not None and (not isinstance(dataset_source, str) or not dataset_source.strip() or len(dataset_source.strip()) > 40):
        raise HTTPException(422, "Collection metadata source must be a nonempty code of at most 40 characters.")
    dataset_source = dataset_source.strip() if isinstance(dataset_source, str) else None
    features = payload.get("features")
    if not isinstance(features, list) or not features or len(features) > 20000:
        raise HTTPException(422, "Measurement GeoJSON must contain between 1 and 20,000 features.")
    stamp = now_iso()
    records = [_parse_measurement_feature(feature, index, region_id, dataset_source, stamp)
               for index, feature in enumerate(features, start=1)]
    with engine.begin() as connection:
        connection.execute(field_measurements.insert(), records)
    counts: dict[str, int] = {}
    for record in records:
        kind = record["measurement_type"]
        counts[kind] = counts.get(kind, 0) + 1
    return {
        "region_id": region_id, "imported_count": len(records), "measurement_type_counts": counts,
        "status": "pending_review",
        "notice": "Imported measurements remain pending review. They do not alter analysis classifications, validation scores, forecasts, or crop advice.",
    }


class MeasurementReviewInput(BaseModel):
    status: str = Field(pattern="^(pending_review|field_verified|not_verified|duplicate)$")


@app.patch("/api/v1/measurements/{measurement_id}/review")
def review_field_measurement(measurement_id: str, payload: MeasurementReviewInput,
                             x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    with engine.begin() as connection:
        result = connection.execute(field_measurements.update().where(
            field_measurements.c.id == measurement_id
        ).values(status=payload.status))
        if result.rowcount == 0:
            raise HTTPException(404, "Measurement record not found.")
        row = connection.execute(select(field_measurements).where(
            field_measurements.c.id == measurement_id
        )).first()
    return row_dict(row)


class ReviewInput(BaseModel):
    status: str = Field(pattern="^(pending_review|field_verified|not_verified|duplicate)$")
    validation_role: str | None = Field(default=None, pattern="^(calibration|holdout)$")


@app.patch("/api/v1/observations/{observation_id}")
def review_observation(observation_id: str, payload: ReviewInput,
                       x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    values = {"status": payload.status}
    if payload.validation_role is not None:
        values["validation_role"] = payload.validation_role
    with engine.begin() as connection:
        result = connection.execute(observations.update().where(observations.c.id == observation_id)
                                    .values(**values))
        if result.rowcount == 0:
            raise HTTPException(404, "Observation not found.")
        row = connection.execute(select(observations).where(observations.c.id == observation_id)).first()
    return row_dict(row)


def twilio_url(path: str, query: str = "") -> str:
    base = settings.PUBLIC_BASE_URL.rstrip("/")
    return base + path + (f"?{query}" if query else "")


IVR_PREVIEW_PROMPTS = frozenset(ivr_prompts.PROMPTS)


@app.get("/api/v1/telephony/audio/{prompt_id}.wav")
def telephony_audio_preview(prompt_id: str) -> FileResponse:
    if prompt_id not in IVR_PREVIEW_PROMPTS:
        raise HTTPException(404, "Bangla audio preview was not found.")
    path = settings.DATA_DIR / "telephony_prompts" / f"{prompt_id}.wav"
    if not path.is_file():
        raise HTTPException(404, "Bangla audio preview has not been generated on this computer.")
    return FileResponse(path, media_type="audio/wav", headers={"Cache-Control": "no-store"})


@app.post("/api/v1/telephony/voice/{region_id}")
async def telephony_voice(region_id: str, request: Request,
                          x_twilio_signature: str | None = Header(default=None)) -> Response:
    region = get_region(region_id)
    if not telephony.configured():
        raise HTTPException(503, "Telephony adapter is disabled until Twilio credentials, an allowlist, and a public HTTPS URL are configured.")
    form = dict(await request.form()) if request.method == "POST" else {}
    signed_url = twilio_url(request.url.path, request.url.query)
    if not telephony.validate_webhook(signed_url, {str(k): str(v) for k, v in form.items()}, x_twilio_signature):
        raise HTTPException(403, "Invalid Twilio webhook signature.")
    action = twilio_url(f"/api/v1/telephony/action/{region_id}")
    xml = telephony.voice_xml(region, action)
    return Response(xml, media_type="application/xml")


@app.post("/api/v1/telephony/action/{region_id}")
async def telephony_action(region_id: str, request: Request,
                           x_twilio_signature: str | None = Header(default=None)) -> Response:
    region = get_region(region_id)
    if not telephony.configured():
        raise HTTPException(503, "Telephony adapter is not configured.")
    form = {str(k): str(v) for k, v in dict(await request.form()).items()}
    if not telephony.validate_webhook(twilio_url(request.url.path), form, x_twilio_signature):
        raise HTTPException(403, "Invalid Twilio webhook signature.")
    from twilio.twiml.voice_response import Gather, VoiceResponse
    response = VoiceResponse()
    digit = form.get("Digits")
    if digit == "1":
        telephony.append_prompt(response, "crop_response")
    elif digit == "2":
        telephony.append_prompt(response, "bank_response")
    elif digit == "3":
        gather = Gather(num_digits=1, action=twilio_url(f"/api/v1/telephony/observation/{region_id}"), method="POST")
        telephony.append_prompt(gather, "observation_menu")
        response.append(gather)
        telephony.append_prompt(response, "no_selection")
        return Response(str(response), media_type="application/xml")
    else:
        telephony.append_prompt(response, "invalid_choice")
    return Response(str(response), media_type="application/xml")


@app.post("/api/v1/telephony/observation/{region_id}")
async def telephony_observation(region_id: str, request: Request,
                                x_twilio_signature: str | None = Header(default=None)) -> Response:
    get_region(region_id)
    form = {str(k): str(v) for k, v in dict(await request.form()).items()}
    if not telephony.configured() or not telephony.validate_webhook(twilio_url(request.url.path), form, x_twilio_signature):
        raise HTTPException(403, "Telephony is disabled or webhook signature is invalid.")
    categories = {"1": "bank_or_channel_change", "2": "blockage_or_dumping", "3": "flooding"}
    category = categories.get(form.get("Digits", ""))
    if category:
        item = {"id": str(uuid4()), "region_id": region_id, "reporter": "Anonymous phone report",
                "category": category, "note": "Anonymous DTMF field report; follow-up details not captured.",
                "observed_at": now_iso(), "accuracy_m": None, "geometry_json": None,
                "status": "pending_review", "source": "twilio_ivr", "created_at": now_iso()}
        with engine.begin() as connection:
            connection.execute(observations.insert().values(**item))
    from twilio.twiml.voice_response import VoiceResponse
    response = VoiceResponse()
    telephony.append_prompt(response, "report_acknowledged")
    return Response(str(response), media_type="application/xml")


class CallRequest(BaseModel):
    region_id: str
    to_number: str = Field(min_length=8, max_length=24)


@app.post("/api/v1/telephony/calls", status_code=202)
def initiate_call(payload: CallRequest, x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    require_admin(x_api_admin_token)
    region = get_region(payload.region_id)
    try:
        return telephony.send_alert(payload.to_number, region["id"], region["label"])
    except (RuntimeError, PermissionError) as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("Twilio call could not be initiated")
        raise HTTPException(502, f"Twilio request failed: {type(exc).__name__}.") from exc


@app.post("/api/v1/telephony/status")
async def telephony_status(request: Request,
                           x_twilio_signature: str | None = Header(default=None)) -> Response:
    if not telephony.configured():
        raise HTTPException(503, "Telephony adapter is disabled.")
    form = {str(k): str(v) for k, v in dict(await request.form()).items()}
    if not telephony.validate_webhook(twilio_url(request.url.path), form, x_twilio_signature):
        raise HTTPException(403, "Invalid Twilio webhook signature.")
    logger.info("Twilio voice call status callback received: %s", form.get("CallStatus", "unknown"))
    return Response(status_code=204)


register_controllers(app)
