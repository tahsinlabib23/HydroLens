"""Click-Anywhere Nationwide Bangladesh AI Screening:
Resolves any coordinate in Bangladesh to its ADM3 Upazila + nearest 1:1 OSM river/canal,
computes instant OSM human & infrastructure exposure, registers a monitoring area, and
runs live Sentinel-2 + Sentinel-1 SAR Fusion + PyTorch U-Net screening.
"""
from __future__ import annotations

import math
import re
from datetime import datetime, timezone
from typing import Any

from shapely.geometry import Point, shape
from sqlalchemy import select

from . import bangla_names, basemap, exposure
from .database import engine, regions, row_dict

BD_MIN_LAT, BD_MAX_LAT = 20.50, 26.70
BD_MIN_LON, BD_MAX_LON = 88.00, 92.80
M_PER_DEG_LAT = 110750.0
M_PER_DEG_LON = 101900.0


def validate_bangladesh_coord(lat: float, lon: float) -> None:
    if not (BD_MIN_LAT <= lat <= BD_MAX_LAT and BD_MIN_LON <= lon <= BD_MAX_LON):
        raise ValueError(
            f"Coordinates ({lat:.4f}, {lon:.4f}) are outside Bangladesh ({BD_MIN_LAT}..{BD_MAX_LAT}°N, {BD_MIN_LON}..{BD_MAX_LON}°E)."
        )


def make_bbox_from_radius(lat: float, lon: float, radius_km: float = 2.5) -> list[float]:
    r_km = max(0.8, min(8.0, float(radius_km)))
    dlat = (r_km * 1000.0) / M_PER_DEG_LAT
    dlon = (r_km * 1000.0) / (M_PER_DEG_LON * max(0.5, math.cos(math.radians(lat)) / math.cos(math.radians(23.7))))
    west = round(max(BD_MIN_LON, lon - dlon), 5)
    east = round(min(BD_MAX_LON, lon + dlon), 5)
    south = round(max(BD_MIN_LAT, lat - dlat), 5)
    north = round(min(BD_MAX_LAT, lat + dlat), 5)
    return [west, south, east, north]


def resolve_bangladesh_location(lat: float, lon: float, radius_km: float = 2.5) -> dict[str, Any]:
    """Resolve ADM3 upazila, nearest 1:1 OSM waterways, and instant OSM exposure for ANY point in Bangladesh."""
    validate_bangladesh_coord(lat, lon)
    bbox = make_bbox_from_radius(lat, lon, radius_km)
    pt = Point(lon, lat)

    upazila_name = "Bangladesh"
    try:
        bm = basemap.load_basemap()
        for feat in (bm.get("regions") or {}).get("features", []):
            geom = feat.get("geometry")
            if not geom:
                continue
            sg = shape(geom)
            if sg.contains(pt):
                upazila_name = str((feat.get("properties") or {}).get("n") or "Bangladesh").strip()
                break
    except Exception:
        pass

    exp = exposure.query_exposure_bbox(bbox[0], bbox[1], bbox[2], bbox[3], buffer_m=0.0, max_named=10)
    waterways = exp.get("waterways_in_zone") or []
    primary_waterway = waterways[0]["name"] if waterways else None

    # Auto-infer module: major wide rivers -> charlife (erosion/braided river), khals/urban/smaller -> canalwatch
    major_river_keywords = ("jamuna", "padma", "meghna", "brahmaputra", "teesta", "ganges", "arial khan")
    is_major_river = any(
        (w.get("area_km2", 0) >= 2.0) or any(k in w.get("name", "").lower() for k in major_river_keywords)
        for w in waterways
    )
    inferred_module = "charlife" if is_major_river else "canalwatch"

    suggested_label = (
        f"{primary_waterway} · {upazila_name}"
        if primary_waterway and primary_waterway.lower() not in upazila_name.lower()
        else f"{upazila_name} Waterway Watch"
    )

    return {
        "lat": round(lat, 5),
        "lon": round(lon, 5),
        "radius_km": round(radius_km, 2),
        "bbox": bbox,
        "upazila": upazila_name,
        "primary_waterway": primary_waterway,
        "waterways": waterways,
        "inferred_module": inferred_module,
        "suggested_label": suggested_label,
        "suggested_label_bn": bangla_names.to_bangla(suggested_label),
        "upazila_bn": bangla_names.to_bangla(upazila_name),
        "exposure": exp,
    }


def register_dynamic_region(
    lat: float,
    lon: float,
    *,
    radius_km: float = 2.5,
    custom_name: str | None = None,
    module_override: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Create or reuse a persistent monitoring region row for any clicked location in Bangladesh."""
    loc = resolve_bangladesh_location(lat, lon, radius_km)
    lat_key = f"{lat:.3f}".replace(".", "p")
    lon_key = f"{lon:.3f}".replace(".", "p")
    base_slug = re.sub(r"[^a-z0-9]+", "_", (custom_name or loc["primary_waterway"] or loc["upazila"]).lower()).strip("_")[:24]
    region_id = f"bd_{base_slug or 'site'}_{lat_key}_{lon_key}"
    module = module_override if module_override in {"charlife", "canalwatch"} else loc["inferred_module"]
    label = (custom_name or loc["suggested_label"]).strip()[:80]
    bbox = loc["bbox"]
    now = datetime.now(timezone.utc).isoformat()

    west, south, east, north = bbox
    aoi_feature = {
        "type": "Feature",
        "properties": {
            "name": label,
            "upazila": loc["upazila"],
            "aoi_source": "click_anywhere_nationwide_scan",
        },
        "geometry": {
            "type": "Polygon",
            "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
        },
    }
    row_payload = {
        "id": region_id,
        "module": module,
        "label": label,
        "district": "Bangladesh (Nationwide Scan)",
        "upazila": loc["upazila"],
        "bbox": bbox,
        "center": [round(lat, 5), round(lon, 5)],
        "geometry_json": aoi_feature,
        "aoi_source": "click_anywhere_nationwide_scan",
        "created_at": now,
    }

    with engine.begin() as conn:
        # a second click a few metres away would otherwise list the same box twice
        for row in conn.execute(select(regions).where(regions.c.id.like(f"bd\\_{base_slug or 'site'}\\_%", escape="\\"),
                                                      regions.c.module == module, regions.c.label == label)).all():
            if all(abs(a - b) < 0.002 for a, b in zip(row.bbox, bbox)):  # about 200 m on every side
                region_id, bbox = row.id, row.bbox
                row_payload.update(id=row.id, bbox=row.bbox, center=row.center, geometry_json=row.geometry_json)
                break
        existing = conn.execute(select(regions).where(regions.c.id == region_id)).first()
        if existing is None:
            conn.execute(regions.insert().values(**row_payload))
        else:
            conn.execute(
                regions.update()
                .where(regions.c.id == region_id)
                .values(
                    label=row_payload["label"],
                    bbox=row_payload["bbox"],
                    center=row_payload["center"],
                    geometry_json=row_payload["geometry_json"],
                    module=row_payload["module"],
                )
            )
        saved = conn.execute(select(regions).where(regions.c.id == region_id)).first()

    rec = row_dict(saved)
    region_dict = {
        "id": rec["id"],
        "module": rec["module"],
        "label": rec["label"],
        "district": rec["district"],
        "upazila": rec["upazila"],
        "bbox": rec["bbox"],
        "center": rec["center"],
        "geometry_json": rec["geometry_json"],
        "aoi_source": rec["aoi_source"],
        "map_zoom": 13 if radius_km <= 3.0 else 12,
    }
    return region_dict, loc
