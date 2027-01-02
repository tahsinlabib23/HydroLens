from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv


ROOT_DIR = Path(__file__).resolve().parents[1]
load_dotenv(ROOT_DIR / ".env")

# Reading satellite pictures over the web: give up on a server that stops answering, instead of waiting forever, and try
# again a few times. GDAL, which reads them, takes these from the environment.
for _name, _value in (("GDAL_HTTP_CONNECTTIMEOUT", "15"), ("GDAL_HTTP_LOW_SPEED_TIME", "30"), ("GDAL_HTTP_LOW_SPEED_LIMIT", "500"),
                      ("GDAL_HTTP_MAX_RETRY", "3"), ("GDAL_HTTP_RETRY_DELAY", "2")):
    os.environ.setdefault(_name, _value)

DATA_DIR = Path(os.getenv("DATA_DIR", ROOT_DIR / ".data")).expanduser().resolve()
RESULTS_DIR = DATA_DIR / "results"
UPLOADS_DIR = DATA_DIR / "uploads"
REPORTS_DIR = DATA_DIR / "reports"
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'canalwatch.db').as_posix()}")
CELERY_BROKER_URL = os.getenv("CELERY_BROKER_URL", "").strip()
STAC_URL = os.getenv("STAC_URL", "https://planetarycomputer.microsoft.com/api/stac/v1")
STAC_TIMEOUT_SECONDS = int(os.getenv("STAC_TIMEOUT_SECONDS", "45"))
OPEN_METEO_URL = os.getenv("OPEN_METEO_URL", "https://api.open-meteo.com/v1/forecast")
MET_WEATHER_URL = os.getenv("MET_WEATHER_URL", "https://api.met.no/weatherapi/locationforecast/2.0/compact")
MET_WEATHER_USER_AGENT = os.getenv("MET_WEATHER_USER_AGENT", "CanalWatchAI/0.1").strip()
HARMONY_HTTP_TIMEOUT_SECONDS = float(os.getenv("HARMONY_HTTP_TIMEOUT_SECONDS", "20"))
FFWC_API_BASE_URL = os.getenv("FFWC_API_BASE_URL", "").rstrip("/")
FFWC_API_TOKEN = os.getenv("FFWC_API_TOKEN", "")
FFWC_STATIONS_PATH = os.getenv("FFWC_STATIONS_PATH", "")
FFWC_LEVELS_PATH = os.getenv("FFWC_LEVELS_PATH", "")
GOOGLE_EE_PROJECT = os.getenv("GOOGLE_EE_PROJECT", "")
# Chat assistant (assistant.py). VERTEX_PROJECT is only needed when the key is not an "express mode" key.
VERTEX_API_KEY = os.getenv("VERTEX_API_KEY", "").strip()
VERTEX_PROJECT = os.getenv("VERTEX_PROJECT", "").strip()
VERTEX_MODEL = os.getenv("VERTEX_MODEL", "").strip() or "gemini-3.5-flash-lite"
PREPARE_FORECASTS = os.getenv("PREPARE_FORECASTS", "1").strip() != "0"  # make canal forecasts in the background, so pages open fast
ASSISTANT_DAILY_LIMIT = int(os.getenv("ASSISTANT_DAILY_LIMIT", "").strip() or "100")  # questions a day for the whole site
PUBLIC_BASE_URL = os.getenv("PUBLIC_BASE_URL", "")
PRIVACY_CONTACT = os.getenv("PRIVACY_CONTACT", "").strip()  # e-mail or phone shown on the privacy page
REPORT_KEEP_MONTHS = max(0, int(os.getenv("REPORT_KEEP_MONTHS", "").strip() or "0"))  # 0: no limit (retention.py)
TWILIO_ACCOUNT_SID = os.getenv("TWILIO_ACCOUNT_SID", "")
TWILIO_AUTH_TOKEN = os.getenv("TWILIO_AUTH_TOKEN", "")
TWILIO_FROM_NUMBER = os.getenv("TWILIO_FROM_NUMBER", "")
TWILIO_ALLOWED_TO = tuple(filter(None, (x.strip() for x in os.getenv("TWILIO_ALLOWED_TO", "").split(","))))
TWILIO_BN_AUDIO_URL = os.getenv("TWILIO_BN_AUDIO_URL", "")
TWILIO_BN_MENU_AUDIO_URL = os.getenv("TWILIO_BN_MENU_AUDIO_URL", "")
TWILIO_BN_OBSERVATION_AUDIO_URL = os.getenv("TWILIO_BN_OBSERVATION_AUDIO_URL", "")
TWILIO_BN_CROP_AUDIO_URL = os.getenv("TWILIO_BN_CROP_AUDIO_URL", "")
TWILIO_BN_BANK_AUDIO_URL = os.getenv("TWILIO_BN_BANK_AUDIO_URL", "")
TWILIO_BN_NO_SELECTION_AUDIO_URL = os.getenv("TWILIO_BN_NO_SELECTION_AUDIO_URL", "")
TWILIO_BN_INVALID_AUDIO_URL = os.getenv("TWILIO_BN_INVALID_AUDIO_URL", "")
TWILIO_BN_REPORT_ACK_AUDIO_URL = os.getenv("TWILIO_BN_REPORT_ACK_AUDIO_URL", "")
SMS_PROVIDER = os.getenv("SMS_PROVIDER", "").strip().lower()
SMS_API_URL = os.getenv("SMS_API_URL", "").strip()
SMS_API_KEY = os.getenv("SMS_API_KEY", "").strip()
SMS_SENDER_ID = os.getenv("SMS_SENDER_ID", "").strip()
SMS_ALLOWED_TO = tuple(filter(None, (x.strip() for x in os.getenv("SMS_ALLOWED_TO", "").split(","))))
SAR_VH_WATER_THRESHOLD_DB = float(os.getenv("SAR_VH_WATER_THRESHOLD_DB", "-18"))
SAR_VV_WATER_THRESHOLD_DB = float(os.getenv("SAR_VV_WATER_THRESHOLD_DB", "-14"))
SAR_SPECKLE_FILTER = os.getenv("SAR_SPECKLE_FILTER", "lee_sigma").strip().lower()
SAR_LEE_SIGMA_WINDOW_SIZE = int(os.getenv("SAR_LEE_SIGMA_WINDOW_SIZE", "3"))
SAR_LEE_SIGMA_EQUIVALENT_LOOKS = float(os.getenv("SAR_LEE_SIGMA_EQUIVALENT_LOOKS", "4"))
SAR_LEE_SIGMA_MULTIPLIER = float(os.getenv("SAR_LEE_SIGMA_MULTIPLIER", "2"))
SAR_VV_STRUCTURE_THRESHOLD_DB = float(os.getenv("SAR_VV_STRUCTURE_THRESHOLD_DB", "-5"))
SAR_VV_VH_STRUCTURE_CONTRAST_DB = float(os.getenv("SAR_VV_VH_STRUCTURE_CONTRAST_DB", "3"))
MNDWI_WATER_THRESHOLD = float(os.getenv("MNDWI_WATER_THRESHOLD", "0.05"))
NDVI_VEGETATION_THRESHOLD = float(os.getenv("NDVI_VEGETATION_THRESHOLD", "0.25"))
BSI_BARE_THRESHOLD = float(os.getenv("BSI_BARE_THRESHOLD", "0.05"))
NDBI_BUILT_THRESHOLD = float(os.getenv("NDBI_BUILT_THRESHOLD", "0.0"))
WATER_ENDMEMBER_NIR = float(os.getenv("WATER_ENDMEMBER_NIR", "0.025"))
WATER_ENDMEMBER_SWIR = float(os.getenv("WATER_ENDMEMBER_SWIR", "0.015"))
LAND_ENDMEMBER_NIR = float(os.getenv("LAND_ENDMEMBER_NIR", "0.28"))
LAND_ENDMEMBER_SWIR = float(os.getenv("LAND_ENDMEMBER_SWIR", "0.24"))
SUBPIXEL_WATER_FRACTION_LOSS_THRESHOLD = float(os.getenv("SUBPIXEL_WATER_FRACTION_LOSS_THRESHOLD", "0.25"))
SUBPIXEL_NDBI_CHANGE_THRESHOLD = float(os.getenv("SUBPIXEL_NDBI_CHANGE_THRESHOLD", "0.05"))
MAX_AOI_PIXELS = int(os.getenv("MAX_AOI_PIXELS", "1500000"))
MAX_GEOJSON_BYTES = int(os.getenv("MAX_GEOJSON_BYTES", str(10 * 1024 * 1024)))

# Approximate pilot windows are operator-seeded areas of interest. They are
# intended for discovery and analysis clipping, not parcel boundaries or navigation.
# Band multipliers (z90, z50) on each transect's sigma, fitted per river on the 1988-2026 bank backtests
# (scripts/bank_band_calibration.py; docs/guides/bank-band-calibration.md). Checked leave-one-reach-out:
# 89-90 % of next-year edges fell inside the "90 %" band and about 50 % inside the "50 %" band.
# The old single pair (1.79 / 0.36) covered only 83-88 % / 37-56 %.
BANK_BAND_Z = {
    "jamuna": (2.43, 0.53),
    "meghna": (2.40, 0.52),
    "padma": (2.14, 0.67),
    "teesta": (2.25, 0.20),  # one reach: fitted in-sample
}
# Braided banks (several edges in the latest mask) and char edges move more erratically: pooled multipliers from
# scripts/bank_risk_extend.py, 90.1 % / 50.4 % (braided) and 90.0 % / 51.3 % (char) coverage leaving each reach out.
BANK_BAND_Z_KIND = {"braided": (3.66, 0.61), "char": (3.60, 0.69)}

REGIONS = {
    "sariakandi": {
        "river": "jamuna",
        "bank_forecast_method": "no_change",
        "bank_forecast_note": "No change is the central estimate. Jamuna hindcast error was 54.1 m with no change versus 58.5 m with half-trend. Erosion remains possible.",
        "bank_band_z": BANK_BAND_Z["jamuna"],
        "label": "Sariakandi · Jamuna",
        "module": "charlife",
        "district": "Bogura",
        "upazila": "Sariakandi",
        "center": [24.86, 89.60],
        "bbox": [89.53, 24.81, 89.67, 24.91],
        "aoi_source": "operator_seeded_approximation",
    },
    "kazipur": {
        "river": "jamuna",
        "bank_forecast_method": "no_change",
        "bank_forecast_note": "No change is the central estimate. Jamuna hindcast error was 54.1 m with no change versus 58.5 m with half-trend. Erosion remains possible.",
        "bank_band_z": BANK_BAND_Z["jamuna"],
        "label": "Kazipur · Jamuna",
        "module": "charlife",
        "district": "Sirajganj",
        "upazila": "Kazipur",
        "center": [24.65, 89.70],
        "bbox": [89.63, 24.60, 89.77, 24.70],
        "aoi_source": "operator_seeded_approximation",
    },
    # Bank-forecast reaches beyond the Jamuna, validated in docs/guides/erosion-other-rivers.md (1988-2026 masks in
    # .data/reference/river_long_masks/<id>). Method per river: Meghna half-trend (beat no-change in all three decades),
    # Padma no-change + band (half-trend was 17% worse there).
    "chandpur_meghna": {
        "river": "meghna",
        "bank_band_z": BANK_BAND_Z["meghna"],
        "label": "Chandpur · Lower Meghna",
        "module": "charlife",
        "district": "Chandpur",
        "upazila": "Chandpur Sadar",
        "center": [23.22, 90.60],
        "bbox": [90.53, 23.17, 90.67, 23.27],
        "aoi_source": "research_reach_erosion_backtest",
        "bank_forecast_method": "half_trend",
        "bank_mask_root": "river_long_masks",
    },
    "padma_23p62_90p04": {
        "river": "padma",
        "bank_band_z": BANK_BAND_Z["padma"],
        "label": "Padma · below Goalundo",
        "module": "charlife",
        "district": "Dhaka / Faridpur",
        "upazila": "Dohar / Char Bhadrasan",
        "center": [23.62, 90.04],
        "bbox": [89.97, 23.57, 90.11, 23.67],
        "aoi_source": "research_reach_erosion_backtest",
        "bank_forecast_method": "no_change",
        "bank_mask_root": "river_long_masks",
    },
    "padma_rajshahi": {
        "label": "Padma · Rajshahi",
        "module": "charlife",
        "district": "Rajshahi",
        "upazila": "Rajshahi City / Paba",
        "center": [24.34, 88.60],
        "bbox": [88.50, 24.26, 88.70, 24.40],
        "aoi_source": "research_reach_erosion_backtest",
        "aoi_scope": "Padma (Ganges) along Rajshahi city; the city is on the north bank. 1988-2026 post-monsoon masks.",
        "river": "padma",
        "bank_band_z": BANK_BAND_Z["padma"],
        "bank_forecast_method": "no_change",
        "bank_mask_root": "river_long_masks",
        "bank_forecast_note": (
            "No-change forecast with a band from this transect's own year-to-year moves. At Rajshahi, extrapolating the "
            "recent rate was worse than no change in the 1993-2026 backtest (23.3 vs 22.1 m, 156 transects; "
            "docs/guides/padma-rajshahi.md)."
        ),
    },
    # Ganges between Kushtia and Pabna: CEGIS's 2026 forecast names five upazilas here (docs/guides/cegis-2026-check.md,
    # ganges-kushtia-pabna.md). Same method as the rest of the Padma/Ganges (no change + band).
    "ganges_hardinge": {
        "label": "Ganges · Hardinge Bridge",
        "module": "charlife",
        "district": "Kushtia / Pabna",
        "upazila": "Daulatpur / Ishwardi / Bheramara",
        "center": [24.09, 88.93],
        "bbox": [88.78, 24.01, 89.08, 24.18],
        "aoi_source": "research_reach_erosion_backtest",
        "aoi_scope": "Ganges upstream and downstream of Hardinge Bridge; Kushtia on the south bank, Pabna on the north. 1988-2026 post-monsoon masks.",
        "river": "padma",
        "bank_band_z": BANK_BAND_Z["padma"],
        "bank_forecast_method": "no_change",
        "bank_mask_root": "river_long_masks",
        "bank_forecast_note": (
            "No-change forecast with a band from this transect's own year-to-year moves, as on the rest of the "
            "Padma/Ganges (docs/guides/ganges-kushtia-pabna.md)."
        ),
    },
    "ganges_pabna": {
        "label": "Ganges · Pabna / Kushtia",
        "module": "charlife",
        "district": "Pabna / Kushtia",
        "upazila": "Pabna Sadar / Sujanagar / Kushtia Sadar / Kumarkhali",
        "center": [23.93, 89.28],
        "bbox": [89.08, 23.83, 89.46, 24.03],
        "aoi_source": "research_reach_erosion_backtest",
        "aoi_scope": "Ganges along Pabna town and Sujanagar (north bank) and Kushtia (south bank). 1988-2026 post-monsoon masks.",
        "river": "padma",
        "bank_band_z": BANK_BAND_Z["padma"],
        "bank_forecast_method": "no_change",
        "bank_mask_root": "river_long_masks",
        "bank_forecast_note": (
            "No-change forecast with a band from this transect's own year-to-year moves, as on the rest of the "
            "Padma/Ganges (docs/guides/ganges-kushtia-pabna.md)."
        ),
    },
    "teesta_dalia": {
        "river": "teesta",
        "bank_band_z": BANK_BAND_Z["teesta"],
        "label": "Teesta · Dalia (active belt)",
        "module": "charlife",
        "district": "Lalmonirhat / Nilphamari",
        "upazila": "Hatibandha / Jaldhaka",
        "center": [26.05, 89.11],
        "bbox": [89.04, 26.00, 89.18, 26.10],
        "aoi_source": "research_reach_erosion_backtest",
        "aoi_scope": (
            "Teesta braid belt near the Dalia barrage. The bank tracked is the edge of the active belt "
            "(water plus bare sand that was river in the last 10 years), not the dry-season water edge."
        ),
        "bank_forecast_method": "no_change",
        "bank_mask_root": "river_long_masks",
        "bank_edge": "active_belt",
        # minimum 90% half-width: keeps sigma >= 25 m, the floor the per-river multipliers were fitted with
        # (15 m alone covered only 81%); 57 m = 25.1 m x z90 2.25
        "bank_band_floor_m": 57.0,
        "bank_forecast_note": (
            "No-change forecast with a band from this transect's own year-to-year moves. On the Teesta active-belt "
            "edge, extrapolating the recent rate was 7% worse than no change in the 2003-2026 backtest (65 transects), "
            "and typical yearly moves (5-10 m) are below the measurement noise (about 31 m): treat only large shifts as real."
        ),
    },
    "ramchandrapur": {
        "label": "Ramchandrapur Khal · Dhaka",
        "module": "canalwatch",
        "district": "Dhaka",
        "upazila": "Mohammadpur",
        "center": [23.77, 90.35],
        "bbox": [90.32, 23.75, 90.38, 23.80],
        "aoi_source": "operator_seeded_approximation",
    },
    "arial_beel": {
        "label": "Arial Beel · Shyamsiddhi sample",
        "module": "canalwatch",
        "district": "Munshiganj",
        "upazila": "Sreenagar",
        "center": [23.5617, 90.2451],
        # A compact analysis window near the mapped OSM wetland feature center.
        # The separate OSM context layer displays the contributor-mapped wetland
        # polygon; this rectangle does not cover or define the full beel.
        "bbox": [90.2301, 23.5467, 90.2601, 23.5767],
        "aoi_source": "osm_feature_centered_sample_window",
        "aoi_scope": "Approximate 3 km satellite-analysis sample window centered near the mapped Arial Beel feature. It does not cover the full wetland and is not an official wetland, parcel, or navigation boundary.",
        "aoi_notice": "Approximate 3 km analysis sample near Arial Beel; the rectangle does not cover the full wetland. The separate OSM polygon is contributor-mapped reference only, not an official boundary.",
        "map_zoom": 12,
        "wetland_context_expected": True,
    },
    "chaktai": {
        "label": "Chaktai Khal · Chattogram",
        "module": "canalwatch",
        "district": "Chattogram",
        "upazila": "Chawkbazar",
        "center": [22.35, 91.83],
        "bbox": [91.80, 22.32, 91.87, 22.38],
        "aoi_source": "operator_seeded_approximation",
    },
}


def ensure_data_dirs() -> None:
    for path in (DATA_DIR, RESULTS_DIR, UPLOADS_DIR, REPORTS_DIR):
        path.mkdir(parents=True, exist_ok=True)

# Monitoring areas that were removed from the app. seed_regions() deletes their rows when nothing refers to them.
# sunamganj_surma was the NE flash-flood pilot; flood forecasting was dropped in Dec 2026 (FFWC is the official source).
RETIRED_REGIONS = ("sunamganj_surma", "bd_ghaghot_river_25p409_89p310")  # second: same box as ..._89p309

# Shown with the place: (English, Bangla)
REGION_CAUTIONS = {
    "bd_jamuna_river_25p375_88p979": (
        "The river here is too narrow for these satellite images. Treat changes shown here as unreliable.",
        "এখানে নদী এত সরু যে এই স্যাটেলাইট ছবিতে ঠিকমতো বোঝা যায় না। এখানে দেখানো পরিবর্তনকে নির্ভরযোগ্য ধরবেন না।",
    ),
}
