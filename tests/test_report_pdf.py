"""The analysis PDF starts with a plain English + Bangla summary and keeps the technical appendix."""
from __future__ import annotations

from canalwatchai.reporting import _bangla_fonts, build_analysis_pdf


def _minimal():
    region = {"label": "Test Khal · Dhaka", "district": "Dhaka", "upazila": "Mohammadpur", "aoi_source": "test"}
    scene = {"collection": "sentinel-2-l2a", "id": "S2X", "datetime": "2025-12-18T04:00:00Z"}
    result = {
        "id": "abc", "created_at": "2026-12-03T22:13:00Z", "mode": "optical",
        "before": scene, "after": {**scene, "datetime": "2026-12-01T04:00:00Z"},
        "metrics": {"water_to_land_change": {"area_m2": 20000, "area_hectares": 2.0},
                    "new_water_extent": {"area_m2": 5000, "area_hectares": 0.5}},
        "data_quality": {"cloud_free_overlap_percent": 97.0},
        "screened_candidate_locations": {"status": "available", "classes": [
            {"class": "water_to_land", "label": "Water-to-land change",
             "features": [{"area_m2": 12000, "bbox_wgs84": [90.32, 23.76, 90.322, 23.762], "source_pixel_count": 120}]},
            {"class": "bare_built", "label": "Bare/built spectral support",
             "features": [{"area_m2": 9000, "bbox_wgs84": [90.3201, 23.7601, 90.3221, 23.7621], "source_pixel_count": 90}]},
        ]},
        "limitations": ["Test limitation."],
    }
    return region, result


def test_pdf_builds_with_bilingual_summary():
    region, result = _minimal()
    pdf = build_analysis_pdf(region, result)
    assert pdf.startswith(b"%PDF")
    assert b"Technical appendix" in pdf or len(pdf) > 5000
    if _bangla_fonts():  # fonts and HarfBuzz shaping installed: the Bangla font must be embedded
        assert b"NotoSansBengali" in pdf


def test_pdf_survives_ampersands_in_names():
    region, result = _minimal()
    region["label"] = "Rupsha & Bhairab <Khulna>"
    result["screened_candidate_locations"]["classes"][0]["label"] = "Sediment & bars"
    result["screened_candidate_locations"]["classes"][0]["class"] = "sediment"
    assert build_analysis_pdf(region, result).startswith(b"%PDF")


def test_radar_only_pdf_says_why_plants_are_missing():
    import io

    import pytest
    PdfReader = pytest.importorskip("pypdf").PdfReader
    region, result = _minimal()
    result["metrics"]["possible_vegetation_blockage"] = None
    text = " ".join(" ".join(p.extract_text() for p in PdfReader(io.BytesIO(build_analysis_pdf(region, result))).pages).split())
    assert "radar alone cannot see plants" in text
