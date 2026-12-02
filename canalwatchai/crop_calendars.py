from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import settings


_BAMIS = "https://www.bamis.gov.bd/en/calendar/1"
_BARC_CROPZONING = "https://apps.barc.gov.bd/cropzoning/homes"
_BARC_METHOD = "https://apps.barc.gov.bd/cropzoning/homes/intro"
_BARC_DATA = settings.DATA_DIR / "reference" / "barc_cropzoning" / "upazila_crop_zones.json"

_BARC_ZONING_REFERENCES = {
    "sariakandi": [
        {"crop": "Rice Boro", "regional_scope": "Bogra district crop zoning; the BARC page lists Shariakandi.",
         "url": f"{_BARC_CROPZONING}/zonalDistrict/3/30"},
        {"crop": "Mustard", "regional_scope": "Shariakandi upazila crop-suitability page.",
         "url": f"{_BARC_CROPZONING}/upazila/9/421"},
    ],
    "kazipur": [
        {"crop": "Rice Boro", "regional_scope": "Sirajganj district crop zoning; the BARC page lists Kazipur.",
         "url": f"{_BARC_CROPZONING}/zonalDistrict/3/44"},
        {"crop": "Groundnut", "regional_scope": "Sirajganj district crop zoning; the BARC page lists Kazipur.",
         "url": f"{_BARC_CROPZONING}/zonalDistrict/8/44"},
    ],
}

_REGION_REFERENCES = {
    "sariakandi": [
        ("Rice Boro", f"{_BAMIS}/75/1/", "Bogura region; includes Bogura, Joypurhat, Pabna, and Sirajganj."),
        ("Mustard", f"{_BAMIS}/44/1/", "Bogura region."),
        ("Gourd", f"{_BAMIS}/14/1/", "Bogura region; crop-season calendar."),
        ("Maize (Rabi)", f"{_BAMIS}/79/1/", "Bogura-region crop-weather calendar."),
        ("Maize (Kharif-1)", f"{_BAMIS}/78/1/", "Bogura-region crop-weather calendar."),
        ("Chili", f"{_BAMIS}/45/1/", "Bogura-region crop-weather calendar."),
        ("Garlic", f"{_BAMIS}/48/1/", "Bogura-region crop-weather calendar."),
    ],
    "kazipur": [
        ("Rice Boro", f"{_BAMIS}/75/1/", "Bogura region; includes Bogura, Joypurhat, Pabna, and Sirajganj."),
        ("Mustard", f"{_BAMIS}/44/1/", "Bogura region."),
        ("Gourd", f"{_BAMIS}/14/1/", "Bogura region; crop-season calendar."),
        ("Maize (Rabi)", f"{_BAMIS}/79/1/", "Bogura-region reference; the page does not confirm Sirajganj-specific coverage."),
        ("Maize (Kharif-1)", f"{_BAMIS}/78/1/", "Bogura-region reference; the page does not confirm Sirajganj-specific coverage."),
        ("Chili", f"{_BAMIS}/45/1/", "Bogura-region reference; the page does not confirm Sirajganj-specific coverage."),
        ("Garlic", f"{_BAMIS}/48/1/", "Bogura-region reference; the page does not confirm Sirajganj-specific coverage."),
    ],
    "ramchandrapur": [
        ("Rice Boro", f"{_BAMIS}/75/9/", "Dhaka region."),
        ("Mustard", f"{_BAMIS}/44/9/", "Dhaka region."),
        ("Gourd", f"{_BAMIS}/14/9/", "Dhaka region."),
        ("Ground nut (Robi)", f"{_BAMIS}/80/9/", "Dhaka-region crop-weather calendar."),
        ("Maize (Rabi)", f"{_BAMIS}/79/9/", "Dhaka-region crop-weather calendar."),
        ("Maize (Kharif-1)", f"{_BAMIS}/78/9/", "Dhaka-region crop-weather calendar."),
        ("Garlic", f"{_BAMIS}/48/9/", "Dhaka-region crop-weather calendar."),
    ],
    "chaktai": [
        ("Rice Boro", f"{_BAMIS}/75/13/", "Chattogram region."),
        ("Mustard", f"{_BAMIS}/44/13/", "Chattogram region."),
        ("Gourd", f"{_BAMIS}/14/13/", "Chattogram region."),
        ("Ground nut (Robi)", f"{_BAMIS}/80/13/", "Chattogram-region crop-weather calendar."),
        ("Maize (Rabi)", f"{_BAMIS}/79/13/", "Chattogram-region crop-weather calendar."),
        ("Chili", f"{_BAMIS}/45/13/", "Chattogram-region crop-weather calendar."),
    ],
    "arial_beel": [
        ("Rice Boro", f"{_BAMIS}/75/9/", "Dhaka region; BAMIS's regional calendar includes Munshiganj district."),
        ("Mustard", f"{_BAMIS}/44/9/", "Dhaka region; regional reference for Munshiganj."),
        ("Gourd", f"{_BAMIS}/14/9/", "Dhaka region; regional reference for Munshiganj."),
        ("Ground nut (Robi)", f"{_BAMIS}/80/9/", "Dhaka-region reference; the page does not confirm Munshiganj-specific coverage."),
        ("Maize (Rabi)", f"{_BAMIS}/79/9/", "Dhaka-region reference; the page does not confirm Munshiganj-specific coverage."),
        ("Maize (Kharif-1)", f"{_BAMIS}/78/9/", "Dhaka-region reference; the page does not confirm Munshiganj-specific coverage."),
        ("Garlic", f"{_BAMIS}/48/9/", "Dhaka-region reference; the page does not confirm Munshiganj-specific coverage."),
    ],
}


def _barc_zoning_data(region_id: str) -> dict[str, Any]:
    if not _BARC_DATA.is_file():
        return {"records": [], "status": "not_installed"}
    try:
        data = json.loads(_BARC_DATA.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"records": [], "status": "unreadable"}
    records = [row for row in data.get("records", []) if row.get("region_id") == region_id]
    if not records:
        return {"records": [], "status": "no_exact_upazila_row"}
    return {
        "records": records,
        "status": "reference_only",
        "license": data.get("license"),
        "attribution": data.get("attribution"),
        "source_page": data.get("source_page"),
        "license_source": data.get("license_source"),
        "published_vintage": data.get("published_vintage"),
        "vintage_notice": data.get("vintage_notice"),
        "scope_notice": data.get("scope_notice"),
    }


def references_for_region(region_id: str) -> dict[str, Any]:
    zoning_data = _barc_zoning_data(region_id)
    return {
        "region_id": region_id,
        "status": "reference_only",
        "source": "Bangladesh Agro-Meteorological Information Service (BAMIS), Department of Agricultural Extension",
        "references": [{"crop": crop, "regional_scope": scope, "url": url}
                       for crop, url, scope in _REGION_REFERENCES.get(region_id, [])],
        "suitability_source": "Bangladesh Agricultural Research Council (BARC)",
        "suitability_references": _BARC_ZONING_REFERENCES.get(region_id, []),
        "suitability_methodology_url": _BARC_METHOD,
        "zoning_data_status": zoning_data["status"],
        "zoning_data": zoning_data["records"],
        "zoning_license": zoning_data.get("license"),
        "zoning_attribution": zoning_data.get("attribution"),
        "zoning_source_page": zoning_data.get("source_page", f"{_BARC_CROPZONING}/downloads/2"),
        "zoning_license_source": zoning_data.get("license_source", "https://apps.barc.gov.bd/index.html"),
        "zoning_scope_notice": zoning_data.get("scope_notice"),
        "zoning_vintage_notice": zoning_data.get("vintage_notice"),
        "notice": ("BAMIS calendars are seasonal references. BARC zoning links are broad district/upazila context; "
                   "their pages do not show a publication vintage and are not char- or field-specific. "
                   "No planting window, crop-safety advice, or erosion-safe window is inferred."),
    }
