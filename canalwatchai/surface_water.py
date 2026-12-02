from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from rasterio.mask import mask as raster_mask
from shapely.geometry import box, mapping

from . import settings


LAYERS = {
    "occurrence": "Water occurrence frequency over the 1984–2024 observation record, percent.",
    "seasonality": "Number of months with water in 2024 (0–12).",
    "transitions": "JRC water-transition class codes, first-to-last reliable observation; see source legend.",
}


def tile_ids_for_bbox(bbox: list[float]) -> list[str]:
    west, south, east, north = bbox
    tiles: list[str] = []
    for lon in range(math.floor(west / 10) * 10, math.floor(east / 10) * 10 + 1, 10):
        for lat in range(math.floor(south / 10) * 10, math.floor(north / 10) * 10 + 1, 10):
            north_edge = lat + 10 if lat >= 0 else lat
            tiles.append(f"{lon}{'E' if lon >= 0 else 'W'}_{abs(north_edge)}{'N' if north_edge >= 0 else 'S'}")
    return tiles


def file_for(layer: str, tile: str) -> Path:
    return settings.DATA_DIR / "reference" / "gsw1_5" / f"{layer}_{tile}_v1_5_2024.tif"


def status() -> dict[str, Any]:
    required = [file_for(layer, tile) for tile in tile_ids_for_bbox(
        [min(v["bbox"][0] for v in settings.REGIONS.values()),
         min(v["bbox"][1] for v in settings.REGIONS.values()),
         max(v["bbox"][2] for v in settings.REGIONS.values()),
         max(v["bbox"][3] for v in settings.REGIONS.values())]) for layer in LAYERS]
    present = [path for path in required if path.is_file() and path.stat().st_size > 0]
    return {"configured": bool(required) and len(present) == len(required),
            "available_files": len(present), "required_files": len(required),
            "bytes_on_disk": sum(path.stat().st_size for path in present),
            "directory": str(settings.DATA_DIR / "reference" / "gsw1_5"),
            "period": "1984–2024 aggregated occurrence/transitions; 2024 seasonality",
            "source": "EC JRC/Google, Global Surface Water v1.5"}


def _clip_values(path: Path, geometry: dict[str, Any], *, maximum: int) -> np.ndarray:
    with rasterio.open(path) as src:
        clipped, _ = raster_mask(src, [geometry], crop=True, filled=False)
        data = np.ma.asarray(clipped[0]).compressed()
        values = data.astype(np.float32, copy=False)
        values = values[np.isfinite(values) & (values >= 0) & (values <= maximum)]
        return values


def _region_values(bbox: list[float], layer: str, maximum: int) -> tuple[np.ndarray, list[str]]:
    geometry = box(*bbox)
    combined: list[np.ndarray] = []
    missing: list[str] = []
    for tile in tile_ids_for_bbox(bbox):
        path = file_for(layer, tile)
        if not path.is_file():
            missing.append(path.name)
            continue
        lon_text, lat_text = tile.split("_")
        lon_origin = (1 if lon_text.endswith("E") else -1) * int(lon_text[:-1])
        lat_boundary = (1 if lat_text.endswith("N") else -1) * int(lat_text[:-1])
        lat_origin = lat_boundary - 10 if lat_text.endswith("N") else lat_boundary
        if not geometry.intersects(box(lon_origin, lat_origin, lon_origin + 10, lat_origin + 10)):
            continue
        try:
            values = _clip_values(path, mapping(geometry), maximum=maximum)
        except ValueError:
            continue
        if values.size:
            combined.append(values)
    return (np.concatenate(combined) if combined else np.array([], dtype=np.float32), missing)


def summarize_region(region: dict[str, Any]) -> dict[str, Any]:
    bbox = region["bbox"]
    output: dict[str, Any] = {
        "source": "JRC Global Surface Water v1.5 / 2024 download",
        "attribution": "Source: EC JRC/Google",
        "region_id": region.get("id"),
        "period": {"occurrence": "1984–2024", "seasonality": "2024"},
        "status": "available",
        "scope": "Historical context at the source raster resolution; does not replace current-scene screening or parcel survey.",
    }
    for layer, maximum in (("occurrence", 100), ("seasonality", 12)):
        values, missing = _region_values(bbox, layer, maximum)
        key = "occurrence" if layer == "occurrence" else "seasonality_2024"
        if values.size:
            output[key] = {
                "mean": round(float(values.mean()), 2),
                "median": round(float(np.median(values)), 2),
                "valid_pixel_count": int(values.size),
                "units": "percent" if layer == "occurrence" else "months per year",
                "over_50_percent_occurrence_pixels": int(np.count_nonzero(values >= 50)) if layer == "occurrence" else None,
                "wet_months_pixels": int(np.count_nonzero(values > 0)) if layer == "seasonality" else None,
            }
        else:
            output[key] = None
        if missing:
            output.setdefault("missing_files", {})[layer] = missing
    transitions, missing_transitions = _region_values(bbox, "transitions", 10)
    transition_labels = {
        1: "Permanent", 2: "New permanent", 3: "Lost permanent", 4: "Seasonal",
        5: "New seasonal", 6: "Lost seasonal", 7: "Seasonal to permanent",
        8: "Permanent to seasonal", 9: "Ephemeral permanent", 10: "Ephemeral seasonal",
    }
    transition_total = int(np.count_nonzero((transitions >= 1) & (transitions <= 10)))
    output["transitions_1984_2024"] = ({
        "categorized_pixel_count": transition_total,
        "classes": [{"code": code, "label": label,
                     "pixel_count": int(np.count_nonzero(transitions == code)),
                     "percent_of_categorized_pixels": round(float(np.count_nonzero(transitions == code)) / transition_total * 100, 2) if transition_total else 0.0}
                    for code, label in transition_labels.items()],
        "note": "Only documented transition categories 1–10 are summarized; other raster codes are excluded.",
    } if transition_total else None)
    if missing_transitions:
        output.setdefault("missing_files", {})["transitions"] = missing_transitions
    output["interpretation"] = {
        "occurrence": LAYERS["occurrence"],
        "seasonality_2024": LAYERS["seasonality"],
        "transitions_1984_2024": LAYERS["transitions"],
        "caveat": "The 2024 release joins Landsat Collection 1 history through 2021 with Collection 2 for 2022–2024; the producer documents residual registration offsets at the collection transition.",
    }
    return output
