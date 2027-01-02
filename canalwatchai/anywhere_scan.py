"""Click-Anywhere Nationwide Bangladesh AI Screening:
Resolves any coordinate in Bangladesh to its ADM3 Upazila + nearest 1:1 OSM river/canal,
computes instant OSM human & infrastructure exposure, registers a monitoring area, and
runs live Sentinel-2 + Sentinel-1 SAR Fusion + PyTorch U-Net screening.
"""
from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from functools import lru_cache
from typing import Any

from shapely import STRtree
from shapely.geometry import Point, shape
from sqlalchemy import select

from . import bangla_names, basemap, exposure, settings
from .database import SCAN_LISTED, SCAN_REMOVED, SCAN_WAITING, engine, regions, row_dict

BD_MIN_LAT, BD_MAX_LAT = 20.50, 26.70
BD_MIN_LON, BD_MAX_LON = 88.00, 92.80
M_PER_DEG_LAT = 110750.0
UNKNOWN_DISTRICT = "Bangladesh"
OUTSIDE = "This spot is outside Bangladesh. Choose a place inside the country."
M_PER_DEG_LON = 101900.0


UNION_BOUNDS = settings.DATA_DIR / "reference" / "bamis_admin" / "bangladesh_union_bounds.json"
# the boundary file has the old English spellings of these districts
DISTRICT_NOW = {
    "Barisal": "Barishal", "Bogra": "Bogura", "Brahamanbaria": "Brahmanbaria", "Chittagong": "Chattogram",
    "Comilla": "Cumilla", "Cox'S Bazar": "Cox's Bazar", "Jessore": "Jashore", "Maulvibazar": "Moulvibazar",
    "Nawabganj": "Chapai Nawabganj", "Netrakona": "Netrokona",
}


@lru_cache(maxsize=1)
def _unions(path: Any, changed: float) -> tuple[STRtree, list[dict[str, Any]]]:
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    return STRtree([shape(f["geometry"]) for f in features]), [f["properties"] for f in features]


def district_at(lat: float, lon: float) -> str | None:
    """The district a point is in, or None outside every boundary or without the boundary file."""
    if not UNION_BOUNDS.is_file():
        return None
    tree, unions = _unions(UNION_BOUNDS, UNION_BOUNDS.stat().st_mtime)
    found = tree.query(Point(lon, lat), predicate="within")
    if not len(found):
        return None
    name = unions[found[0]]["NAME_2"]
    return DISTRICT_NOW.get(name, name)


def _in_country(lat: float, lon: float) -> bool:
    """Within about 2 km of a union boundary, as the boundaries are rough and border rivers lie on them. Off the coast
    15 km, because new islands such as Bhasan Char, and Saint Martin, are missing from the file."""
    if not UNION_BOUNDS.is_file():
        return True
    tree, _ = _unions(UNION_BOUNDS, UNION_BOUNDS.stat().st_mtime)
    spot = Point(lon, lat)
    coast = lat < 22.7 and 89.2 < lon < 92.34
    return spot.distance(tree.geometries[tree.nearest(spot)]) <= (0.14 if coast else 0.018)


def validate_bangladesh_coord(lat: float, lon: float) -> None:
    if not (BD_MIN_LAT <= lat <= BD_MAX_LAT and BD_MIN_LON <= lon <= BD_MAX_LON):
        raise ValueError(OUTSIDE)
    if not _in_country(lat, lon):
        raise ValueError(OUTSIDE)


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

    exp = exposure.query_exposure_bbox(bbox[0], bbox[1], bbox[2], bbox[3], buffer_m=0.0, max_named=10, whole_area=True)
    waterways = exposure.waterways_near(*bbox, lat, lon)
    exp["waterways_in_zone"] = waterways[:8]
    for w in waterways:  # many are named only in Bangla on the map
        english = bangla_names.to_english(w["name"])
        if english and english != w["name"]:
            w.update(name=english, name_bn=w["name_bn"] or w["name"])
    # an unknown Bangla name is not guessed in English: the place is then named after its upazila
    meant = waterways[0]["name"] if waterways and waterways[0]["near"] else None
    primary_waterway = None if meant is None or bangla_names.has_bangla(meant) else meant

    # Auto-infer module: major wide rivers -> charlife (erosion/braided river), khals/urban/smaller -> canalwatch
    major_river_keywords = ("jamuna", "padma", "meghna", "brahmaputra", "teesta", "ganges", "arial khan")
    is_major_river = any(
        w["type"] in ("river", "riverbank") and (w["area_km2"] >= 2.0 or any(k in w["name"].lower() for k in major_river_keywords))
        for w in waterways[:1]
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
        "waterways": waterways[:8],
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
    location: dict[str, Any] | None = None,
    save: bool = True,
    listed: bool = True,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Create or reuse a watched place for any clicked location in Bangladesh.

    With save=False nothing is stored, so the caller can first see whether there are pictures of it; pass the
    returned location back in when saving, so it is not looked up twice. With listed=False (a visitor's scan) the
    place waits for an official before others see it."""
    loc = location or resolve_bangladesh_location(lat, lon, radius_km)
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
        "district": district_at(lat, lon) or UNKNOWN_DISTRICT,
        "upazila": loc["upazila"],
        "bbox": bbox,
        "center": [round(lat, 5), round(lon, 5)],
        "geometry_json": aoi_feature,
        "aoi_source": SCAN_LISTED if listed else SCAN_WAITING,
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
        def find(wanted: str):
            return conn.execute(select(regions).where(regions.c.id == wanted)).first()

        def same(row) -> bool:
            return row.module == row_payload["module"] and all(abs(a - b) < 0.002 for a, b in zip(row.bbox, row_payload["bbox"]))

        existing = find(region_id)
        if not listed and existing is not None and not same(existing):
            # a visitor may never change a saved place, so a different box at the same spot is a place of its own
            region_id = f"{region_id}_{round(radius_km * 100)}{module[1]}"
            row_payload["id"] = region_id
            existing = find(region_id)
        if not save:
            pass
        elif existing is None:
            conn.execute(regions.insert().values(**row_payload))
        elif not listed:
            if existing.aoi_source == SCAN_REMOVED:
                conn.execute(regions.update().where(regions.c.id == region_id).values(aoi_source=SCAN_WAITING))
        else:
            source = existing.aoi_source
            if source in (SCAN_WAITING, SCAN_REMOVED):
                source = SCAN_LISTED
            conn.execute(
                regions.update()
                .where(regions.c.id == region_id)
                .values(
                    label=row_payload["label"],
                    bbox=row_payload["bbox"],
                    center=row_payload["center"],
                    geometry_json=row_payload["geometry_json"],
                    module=row_payload["module"],
                    aoi_source=source,
                )
            )
        saved = find(region_id) if save else None

    rec = row_dict(saved) if saved is not None else row_payload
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
