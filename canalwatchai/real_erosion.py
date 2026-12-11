"""REAL reach-scale bank erosion rates for Bangladesh, as a map layer.

REAL (River Erosion and Accretion from Landsat; Langhorst & Pavelsky 2022, CC BY 4.0,
zenodo.org/records/7045021): mean bank erosion and accretion per ~10 km SWORD reach, 2000-2019.
scripts/compare_real_erosion.py clips it to Bangladesh and writes the GeoJSON read here; the same
script compares it with HydroLens' own measured rates (docs/guides/real-erosion-comparison.md).
"""
from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from . import settings

PATH = settings.DATA_DIR / "reference" / "real_erosion" / "bd_real_reaches.geojson"
ATTRIBUTION = "REAL, Langhorst & Pavelsky 2022 (CC BY 4.0)"
# Rate classes used by the map legend (m/yr of bank erosion)
CLASSES = [(0.0, 5.0, "low"), (5.0, 15.0, "moderate"), (15.0, 30.0, "high"), (30.0, float("inf"), "very high")]


def erosion_class(rate: float | None) -> str:
    if rate is None:
        return "unknown"
    return next(name for lo, hi, name in CLASSES if lo <= rate < hi)


@lru_cache(maxsize=1)
def _load(mtime: float) -> dict[str, Any] | None:
    from shapely.geometry import mapping, shape
    data = json.loads(PATH.read_text(encoding="utf-8"))
    feats = []
    for f in data.get("features", []):
        p = dict(f.get("properties") or {})
        geom = shape(f["geometry"]).simplify(0.0003, preserve_topology=False)  # ~30 m; keeps the file small
        p["erosion_class"] = erosion_class(p.get("erosion_m_per_yr"))
        feats.append({"type": "Feature", "geometry": mapping(geom), "properties": p})
    feats.sort(key=lambda f: f["properties"].get("erosion_m_per_yr") or 0)  # most active drawn last (on top)
    return {"type": "FeatureCollection", "features": feats,
            "metadata": {"source": ATTRIBUTION, "period": "2000-2019", "reaches": len(feats),
                         "classes_m_per_yr": [[lo, None if hi == float("inf") else hi, name] for lo, hi, name in CLASSES],
                         "note": "Mean bank erosion per ~10 km reach from Landsat; a screening layer, not a forecast."}}


def load_geojson() -> dict[str, Any] | None:
    if not PATH.is_file():
        return None
    return _load(PATH.stat().st_mtime)


# CEGIS erosion-prediction hotspots for the Jamuna (2018/2019 prediction for BWDB), as digitised in the
# Freihardt & Frey (2023) Earth Engine tool; checked against our masks in docs/guides/cegis-hotspots-check.md.
HOTSPOTS_PATH = settings.DATA_DIR / "reference" / "freihardt_frey_2023" / "cegis_hotspots.geojson"
HOTSPOTS_ATTRIBUTION = "CEGIS erosion prediction for BWDB (2018/2019), via Freihardt & Frey 2023 (CC BY 4.0)"


EROSION_PROB_PATH = settings.DATA_DIR / "reference" / "erosion_probability" / "erosion_probability.geojson"
BANK_RISK_PATH = settings.DATA_DIR / "reference" / "bank_risk" / "bank_risk_strips.geojson"


def load_erosion_probability() -> dict[str, Any] | None:
    """Next-year erosion probability polygons from the 2D U-Net (scripts/build_erosion_probability.py)."""
    if not EROSION_PROB_PATH.is_file():
        return None
    return json.loads(EROSION_PROB_PATH.read_text(encoding="utf-8"))


def load_bank_risk() -> dict[str, Any] | None:
    """Whole-reach bank-risk strips (scripts/build_bank_risk_strips.py)."""
    if not BANK_RISK_PATH.is_file():
        return None
    return json.loads(BANK_RISK_PATH.read_text(encoding="utf-8"))


def load_hotspots() -> dict[str, Any] | None:
    if not HOTSPOTS_PATH.is_file():
        return None
    data = json.loads(HOTSPOTS_PATH.read_text(encoding="utf-8"))
    for f in data.get("features", []):
        p = f.setdefault("properties", {})
        p["label"] = f"CEGIS hotspot {p.get('id', '')} ({p.get('bank', '?')} bank)"
        p["source"] = HOTSPOTS_ATTRIBUTION
    data["metadata"] = {"source": HOTSPOTS_ATTRIBUTION, "hotspots": len(data.get("features", [])),
                        "note": "Areas CEGIS predicted for severe erosion; a reference, not a HydroLens forecast."}
    return data
