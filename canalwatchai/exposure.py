"""Nationwide Bangladesh human & critical infrastructure exposure quantification
backed by the local OpenStreetMap R-Tree database (.data/reference/bangladesh_osm_exposure.sqlite).
"""
from __future__ import annotations

import math
import sqlite3
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, Point, box, shape
from shapely.ops import unary_union
from shapely.prepared import prep

from . import basemap, settings

EXPOSURE_SQLITE = settings.DATA_DIR / "reference" / "bangladesh_osm_exposure.sqlite"
M_PER_DEG_LAT = 110750.0
M_PER_DEG_LON = 101900.0



ROW_LIMIT = 120_000   # most rows read per query (Dhaka-sized boxes hit this; the result then says "truncated")
MAX_SPAN_DEG = 1.2    # same limit as the bbox endpoint

def exposure_db_available() -> bool:
    return EXPOSURE_SQLITE.is_file()


def _haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    dlat = (lat2 - lat1) * M_PER_DEG_LAT
    dlon = (lon2 - lon1) * M_PER_DEG_LON
    return math.hypot(dlat, dlon)


def _risk_tier(buildings: int, schools: int, health: int, embankments: int, est_residents: int) -> str:
    if schools >= 2 or health >= 1 or embankments >= 2 or est_residents >= 500 or buildings >= 120:
        return "critical"
    if schools >= 1 or embankments >= 1 or est_residents >= 120 or buildings >= 30:
        return "high"
    if buildings >= 5 or est_residents >= 20:
        return "moderate"
    return "low"


def _query_named_waterways(west: float, south: float, east: float, north: float, limit: int = 8) -> list[dict[str, Any]]:
    db = basemap.OSM_WATERWAYS_SQLITE
    if not db.is_file():
        return []
    conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        rows = conn.execute(
            """
            SELECT DISTINCT w.name, w.name_bn, w.wtype, w.area_km2, w.length_km
            FROM waterways_rtree r
            JOIN waterways w ON w.id = r.id
            WHERE r.max_lon >= ? AND r.min_lon <= ?
              AND r.max_lat >= ? AND r.min_lat <= ?
              AND (w.name != '' OR w.name_bn != '')
            ORDER BY w.area_km2 DESC, w.length_km DESC
            LIMIT ?
            """,
            (west, east, south, north, limit * 3),
        ).fetchall()
    finally:
        conn.close()
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for name, name_bn, wtype, area_km2, length_km in rows:
        label = (name or name_bn or "").strip()
        if not label or label.lower() in seen:
            continue
        seen.add(label.lower())
        out.append({
            "name": label,
            "name_bn": (name_bn or "").strip(),
            "type": wtype,
            "area_km2": round(float(area_km2 or 0.0), 3),
            "length_km": round(float(length_km or 0.0), 2),
        })
        if len(out) >= limit:
            break
    return out


def query_exposure_bbox(
    west: float,
    south: float,
    east: float,
    north: float,
    *,
    polygon_geom=None,
    buffer_m: float = 0.0,
    max_named: int = 12,
) -> dict[str, Any]:
    """Query exact OSM buildings, schools, hospitals, mosques/shelters, embankments, bridges,
    roads, and conservative BBS resident estimates inside a bounding box or buffered geometry."""
    if buffer_m > 0:
        dlat = buffer_m / M_PER_DEG_LAT
        dlon = buffer_m / M_PER_DEG_LON
        if polygon_geom is not None:
            polygon_geom = polygon_geom.buffer(max(dlat, dlon))
            west, south, east, north = polygon_geom.bounds
        else:
            west -= dlon
            east += dlon
            south -= dlat
            north += dlat

    waterways = _query_named_waterways(west, south, east, north, limit=8)

    if not EXPOSURE_SQLITE.is_file():
        return {
            "available": False,
            "status": "building_or_missing",
            "bbox": [round(west, 5), round(south, 5), round(east, 5), round(north, 5)],
            "buildings": 0,
            "building_footprint_m2": 0.0,
            "estimated_residents": 0,
            "schools": 0,
            "hospitals_clinics": 0,
            "worship_places": 0,
            "shelters_civic": 0,
            "embankments": 0,
            "embankment_km": 0.0,
            "bridges": 0,
            "road_km": 0.0,
            "risk_tier": "low",
            "named_facilities": [],
            "waterways_in_zone": waterways,
            "notice": "Nationwide OSM exposure index is not built yet.",
        }

    center_lon = (west + east) * 0.5
    center_lat = (south + north) * 0.5
    prepared = prep(polygon_geom) if polygon_geom is not None else None

    conn = sqlite3.connect(f"file:{EXPOSURE_SQLITE}?mode=ro", uri=True)
    try:
        rows = conn.execute(
            """
            SELECT e.category, e.subtype, e.name, e.name_bn, e.lon, e.lat, e.area_m2, e.length_m, e.est_residents
            FROM exposure_rtree r
            JOIN exposure e ON e.id = r.id
            WHERE r.max_lon >= ? AND r.min_lon <= ?
              AND r.max_lat >= ? AND r.min_lat <= ?
            LIMIT ?
            """,
            (west, east, south, north, ROW_LIMIT),
        ).fetchall()
    finally:
        conn.close()

    buildings = 0
    building_area_m2 = 0.0
    est_residents = 0.0
    schools = 0
    health = 0
    worship = 0
    shelters = 0
    embankments = 0
    embankment_m = 0.0
    bridges = 0
    road_m = 0.0
    facilities_raw: list[tuple[int, float, dict[str, Any]]] = []
    seen_fac: set[tuple[str, str]] = set()

    priority_rank = {"health": 0, "school": 1, "shelter": 2, "embankment": 3, "bridge": 4, "worship": 5}

    for cat, sub, name, name_bn, lon, lat, area_m2, length_m, res in rows:
        if prepared is not None and not prepared.contains(Point(lon, lat)):
            continue
        if cat == "building":
            buildings += 1
            building_area_m2 += float(area_m2 or 0.0)
            est_residents += float(res or 0.0)
        elif cat == "school":
            schools += 1
        elif cat == "health":
            health += 1
        elif cat == "worship":
            worship += 1
        elif cat == "shelter":
            shelters += 1
        elif cat == "embankment":
            embankments += 1
            embankment_m += float(length_m or 0.0)
        elif cat == "bridge":
            bridges += 1
        elif cat == "road":
            road_m += float(length_m or 0.0)

        if cat in priority_rank and (name or name_bn):
            label = (name or name_bn).strip()
            key = (cat, label.lower())
            if key not in seen_fac:
                seen_fac.add(key)
                dist_m = _haversine_m(center_lat, center_lon, lat, lon)
                facilities_raw.append((
                    priority_rank[cat],
                    dist_m,
                    {
                        "category": cat,
                        "subtype": sub,
                        "name": label,
                        "name_bn": (name_bn or "").strip(),
                        "lat": round(float(lat), 5),
                        "lon": round(float(lon), 5),
                        "distance_m": round(dist_m),
                    },
                ))

    facilities_raw.sort(key=lambda item: (item[0], item[1]))
    named_facilities = [item[2] for item in facilities_raw[:max_named]]
    est_res_int = int(round(est_residents))

    return {
        "available": True,
        "status": "ok",
        "bbox": [round(west, 5), round(south, 5), round(east, 5), round(north, 5)],
        "buffer_m": round(buffer_m, 1),
        "buildings": buildings,
        "building_footprint_m2": round(building_area_m2, 1),
        "estimated_residents": est_res_int,
        "schools": schools,
        "hospitals_clinics": health,
        "worship_places": worship,
        "shelters_civic": shelters,
        "embankments": embankments,
        "embankment_km": round(embankment_m / 1000.0, 2),
        "bridges": bridges,
        "road_km": round(road_m / 1000.0, 2),
        "risk_tier": _risk_tier(buildings, schools, health, embankments, est_res_int),
        # the row cap was hit: counts are a lower bound for this area (ask for a smaller area for full counts)
        "truncated": len(rows) >= ROW_LIMIT,
        "named_facilities": named_facilities,
        "waterways_in_zone": waterways,
        "methodology": (
            "Exact OpenStreetMap (ODbL 1.0) spatial intersection over Bangladesh buildings, critical facilities, "
            "flood embankments, bridges, and road network; resident estimate uses Bangladesh BBS average 4.3 "
            "persons per residential footprint (scaled for multi-unit footprints). Planning estimate only."
        ),
    }


def query_exposure_geometry(geojson_obj: dict[str, Any], *, buffer_m: float = 150.0) -> dict[str, Any]:
    """Accept a GeoJSON Geometry, Feature, or FeatureCollection and return OSM exposure.
    Malformed input raises ValueError (the API turns it into a 422, not a 500)."""
    if not isinstance(geojson_obj, dict):
        raise ValueError("GeoJSON must be an object.")
    gtype = geojson_obj.get("type")
    geoms = []
    if gtype == "FeatureCollection":
        for feat in geojson_obj.get("features") or []:
            g = feat.get("geometry") if isinstance(feat, dict) else None
            if g:
                try:
                    geom = shape(g)
                    if not geom.is_empty:
                        geoms.append(geom)
                except Exception:
                    continue
    else:
        g = geojson_obj.get("geometry") if gtype == "Feature" else geojson_obj
        if g:
            try:
                geoms.append(shape(g))
            except Exception as exc:  # KeyError / GeometryTypeError / ValueError from shapely
                raise ValueError(f"Invalid GeoJSON geometry: {type(exc).__name__}.") from exc

    if not geoms:
        raise ValueError("No valid geometries supplied for exposure analysis.")

    merged = unary_union(geoms)
    w, s, e, n = merged.bounds
    if (e - w) > MAX_SPAN_DEG or (n - s) > MAX_SPAN_DEG:
        raise ValueError(f"Geometry is too large for an exposure query (max {MAX_SPAN_DEG}° span).")
    return query_exposure_bbox(w, s, e, n, polygon_geom=merged, buffer_m=buffer_m)


def compute_analysis_exposure(
    analysis_geojson: dict[str, Any] | None,
    region_bbox: list[float] | tuple[float, float, float, float],
    *,
    hotspot_buffer_m: float = 150.0,
) -> dict[str, Any]:
    """Compute both hotspot-corridor exposure (within 150 m of detected change hotspots)
    and full monitoring AOI exposure."""
    west, south, east, north = [float(x) for x in region_bbox]
    aoi_exposure = query_exposure_bbox(west, south, east, north, buffer_m=0.0, max_named=10)

    hotspot_geoms = []
    if analysis_geojson and analysis_geojson.get("type") == "FeatureCollection":
        for feat in analysis_geojson.get("features", []):
            props = feat.get("properties") or {}
            cls = str(props.get("class") or "")
            role = str(props.get("feature_role") or "")
            if cls in {"possible_water_to_land_change", "new_water_extent"} or role in {"primary_water_loss", "primary_water_gain"}:
                g = feat.get("geometry")
                if g:
                    try:
                        sg = shape(g)
                        if not sg.is_empty:
                            hotspot_geoms.append(sg)
                    except Exception:
                        continue

    if hotspot_geoms:
        merged = unary_union(hotspot_geoms[:60])
        hw, hs, he, hn = merged.bounds
        hotspot_exposure = query_exposure_bbox(
            hw, hs, he, hn, polygon_geom=merged, buffer_m=hotspot_buffer_m, max_named=10
        )
    else:
        hotspot_exposure = {**aoi_exposure, "buffer_m": hotspot_buffer_m, "fallback_to_aoi": True}

    return {
        "available": aoi_exposure["available"],
        "hotspot_buffer_m": hotspot_buffer_m,
        "hotspot_corridor": hotspot_exposure,
        "aoi_total": aoi_exposure,
    }


def compute_transect_erosion_exposure(
    coordinates_wgs84: list[list[float]],
    last_point_wgs84: list[float] | None,
    predicted_point_wgs84: list[float] | None,
    *,
    corridor_width_m: float = 220.0,
) -> dict[str, Any]:
    """Compute buildings, schools, roads, embankments, and estimated residents located
    inside the projected riverbank erosion retreat corridor."""
    if not last_point_wgs84 or not predicted_point_wgs84:
        if len(coordinates_wgs84) >= 2:
            line = LineString(coordinates_wgs84)
        else:
            return {"available": False, "buildings": 0, "estimated_residents": 0}
    else:
        # LineString from current bank edge to projected bank position
        p0 = (float(last_point_wgs84[0]), float(last_point_wgs84[1]))
        p1 = (float(predicted_point_wgs84[0]), float(predicted_point_wgs84[1]))
        if _haversine_m(p0[1], p0[0], p1[1], p1[0]) < 15.0:
            line = Point(p1)
        else:
            line = LineString([p0, p1])

    w, s, e, n = line.bounds
    return query_exposure_bbox(w, s, e, n, polygon_geom=line, buffer_m=corridor_width_m, max_named=8)
