from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

from . import settings


PROPERTIES = {
    "soc": {"label": "Soil organic carbon", "units": "g/kg", "raw_units": "dg/kg", "scale_factor": 10},
    "clay": {"label": "Clay fraction", "units": "%", "raw_units": "g/100g x 10", "scale_factor": 10},
    "sand": {"label": "Sand fraction", "units": "%", "raw_units": "g/100g x 10", "scale_factor": 10},
}
DEPTH = "0-5cm"
QUANTILE = "Q0.5"
SOURCE = "ISRIC SoilGrids 2.0"
LICENSE = "CC BY 4.0"
RESOLUTION_M = 250


def file_for(region_id: str, property_code: str) -> Path:
    if property_code not in PROPERTIES:
        raise ValueError("Unsupported SoilGrids property.")
    return (settings.DATA_DIR / "reference" / "soilgrids" / region_id /
            f"{property_code}_{DEPTH}_{QUANTILE}.tif")


def status() -> dict[str, Any]:
    paths = [file_for(region_id, code) for region_id in settings.REGIONS for code in PROPERTIES]
    present = [path for path in paths if path.is_file() and path.stat().st_size > 0]
    return {
        "configured": len(present) == len(paths),
        "available_files": len(present),
        "required_files": len(paths),
        "bytes_on_disk": sum(path.stat().st_size for path in present),
        "directory": str(settings.DATA_DIR / "reference" / "soilgrids"),
        "source": SOURCE,
        "resolution_m": RESOLUTION_M,
        "license": LICENSE,
    }


def summarize_region(region: dict[str, Any]) -> dict[str, Any]:
    region_id = region.get("id")
    output: dict[str, Any] = {
        "source": SOURCE,
        "license": LICENSE,
        "region_id": region_id,
        "depth": "0–5 cm",
        "prediction_quantile": "Q0.5 median prediction per cell",
        "resolution_m": RESOLUTION_M,
        "status": "needs_download",
        "layers": {},
        "scope": (f"250 m modeled soil-property context summarized over {settings.REGIONS.get(region_id, {}).get('aoi_scope', 'the approximate pilot review area')}. "
                  "Zero-valued cells are excluded because they may be masked areas or true zero predictions. "
                  "ISRIC advises against local/farm-level use; this is not a field sample, soil age or maturity estimate, or crop recommendation."),
        "download_command": (f"python scripts/download_soilgrids.py --region-id {region_id}"
                             if region_id in settings.REGIONS else "python scripts/download_soilgrids.py"),
    }
    missing: list[str] = []
    loaded = 0
    for code, description in PROPERTIES.items():
        path = file_for(region_id, code) if region_id in settings.REGIONS else None
        if not path or not path.is_file() or path.stat().st_size == 0:
            missing.append(code)
            output["layers"][code] = None
            continue
        try:
            with rasterio.open(path) as source:
                raw = np.ma.asarray(source.read(1, masked=True)).compressed().astype(np.float64, copy=False)
            raw = raw[np.isfinite(raw)]
        except (OSError, rasterio.errors.RasterioError):
            missing.append(code)
            output["layers"][code] = None
            continue
        zero_cells = int(np.count_nonzero(raw == 0))
        predictions = raw[raw > 0]
        if not predictions.size:
            missing.append(code)
            output["layers"][code] = None
            continue
        values = predictions / float(description["scale_factor"])
        sidecar = path.with_suffix(".json")
        retrieved_at = None
        if sidecar.is_file():
            try:
                retrieved_at = json.loads(sidecar.read_text(encoding="utf-8")).get("retrieved_at_utc")
            except (OSError, ValueError, TypeError):
                retrieved_at = None
        output["layers"][code] = {
            "label": description["label"],
            "units": description["units"],
            "spatial_mean": round(float(values.mean()), 3),
            "spatial_median": round(float(np.median(values)), 3),
            "spatial_p10": round(float(np.percentile(values, 10)), 3),
            "spatial_p90": round(float(np.percentile(values, 90)), 3),
            "valid_cell_count": int(values.size),
            "zero_value_cells_excluded": zero_cells,
            "retrieved_at_utc": retrieved_at,
        }
        loaded += 1
    output["missing_layers"] = missing
    output["status"] = "available" if loaded == len(PROPERTIES) else "partial" if loaded else "needs_download"
    return output
