"""Nationwide Bangladesh human & critical infrastructure exposure quantification
backed by the local OpenStreetMap R-Tree database (.data/reference/bangladesh_osm_exposure.sqlite).
"""
from __future__ import annotations

import json
import math
import re
import sqlite3
from typing import Any

import numpy as np
import shapely
from shapely import make_valid
from shapely.affinity import scale
from shapely.geometry import LineString, Point, box, shape
from shapely.ops import unary_union

from . import basemap, settings

EXPOSURE_SQLITE = settings.DATA_DIR / "reference" / "bangladesh_osm_exposure.sqlite"
# People per 100 m square in 2026 (WorldPop R2025A v1, CC BY 4.0). OpenStreetMap misses whole villages: near the changes at
# Kazipur it has 1 building where this map has about 27,000 people.
POPULATION_TIF = settings.DATA_DIR / "reference" / "worldpop" / "bgd_pop_2026_CN_100m_R2025A_v1.tif"
PERSONS_PER_BUILDING = 4.3
M_PER_DEG_LAT = 110750.0
M_PER_DEG_LON = 101900.0



ROW_LIMIT = 120_000   # most rows read per query (Dhaka-sized boxes hit this; the result then says "truncated")
MAX_SPAN_DEG = 1.2    # same limit as the bbox endpoint
CHANGE_CLASSES = {"possible_water_to_land_change", "possible_new_water_extent"}  # as analysis.py writes them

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


def _area_tier(buildings: float, places: int, embankments: int) -> str:
    """Check priority for a whole watched area. _risk_tier is for one stretch of bank: over an area of many km2 some
    clinic is nearly always near some change, so it called 13 of 15 places critical and ordered nothing."""
    if buildings >= 10_000 or places >= 50:
        return "critical"
    if buildings >= 1_000 or places >= 5:
        return "high"
    if buildings >= 100 or places or embankments:
        return "moderate"
    return "low"


def _people_on_map(west: float, south: float, east: float, north: float, tree=None, near_deg: float = 0.0) -> float | None:
    """People inside the box, or with a tree of shapes those within near_deg of one of them. None without the map."""
    if not POPULATION_TIF.is_file():
        return None
    import rasterio
    from rasterio.windows import Window
    with rasterio.open(POPULATION_TIF) as src:
        t = src.transform
        c0, c1 = math.floor((west - t.c) / t.a), math.ceil((east - t.c) / t.a)
        r0, r1 = math.floor((north - t.f) / t.e), math.ceil((south - t.f) / t.e)
        d = src.read(1, window=Window(c0, r0, max(1, c1 - c0), max(1, r1 - r0)), boundless=True, fill_value=0).astype(float)
    d[~np.isfinite(d) | (d < 0)] = 0.0
    x0, y0 = t.c + c0 * t.a, t.f + r0 * t.e
    rows, cols = np.nonzero(d)
    if tree is None:  # each square counts by the part of it inside the box
        left, top = x0 + cols * t.a, y0 + rows * t.e
        wide = np.clip(np.minimum(left + t.a, east) - np.maximum(left, west), 0, None) / t.a
        high = np.clip(np.minimum(top, north) - np.maximum(top + t.e, south), 0, None) / -t.e
        return float((d[rows, cols] * wide * high).sum())
    middle = shapely.points(x0 + (cols + 0.5) * t.a, y0 + (rows + 0.5) * t.e)
    close = np.unique(tree.query(middle, predicate="dwithin", distance=near_deg + 0.75 * t.a)[0])
    rows, cols = rows[close], cols[close]
    step = (np.arange(4) + 0.5) / 4  # 16 points share the people of each square
    px = (x0 + (cols[:, None, None] + step[None, None, :]) * t.a) + np.zeros((1, 4, 1))
    py = (y0 + (rows[:, None, None] + step[None, :, None]) * t.e) + np.zeros((1, 1, 4))
    share = np.repeat(d[rows, cols] / 16, 16)
    inside = np.unique(tree.query(shapely.points(px.ravel(), py.ravel()), predicate="dwithin", distance=near_deg)[0])
    return float(share[inside].sum())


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


# A river is meant more often than a side canal, and a pond only when the spot is right at it.
_MEANT = {"river": 1.0, "riverbank": 1.0, "tidal_channel": 1.5, "canal": 1.5, "canal_area": 1.5, "stream": 1.5}
_NOT_A_NAME = {"stream", "canal", "khal", "river", "drain", "pond", "lake", "drain under road", "under road"}
_POND_WITHIN_M = 100
_FURTHER_M = 7000


def _waters(conn: sqlite3.Connection, where: str, west: float, south: float, east: float, north: float, kx: float, ky: float):
    """(shape in metres, facts) of the stored waters whose outer limits touch the box."""
    rows = conn.execute(
        f"""
        SELECT w.name, w.name_bn, w.wtype, w.area_km2, w.length_km, w.geojson
        FROM waterways_rtree r JOIN waterways w ON w.id = r.id
        WHERE r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ? AND ({where})
        """,  # noqa: S608 - `where` is fixed text from this file
        (west, east, south, north),
    )
    for name, name_bn, wtype, area_km2, length_km, geojson in rows:
        yield make_valid(scale(shape(json.loads(geojson)), kx, ky, origin=(0, 0))), {
            "name": (name or name_bn or "").strip(), "name_bn": (name_bn or "").strip(), "type": wtype,
            "area_km2": round(float(area_km2 or 0.0), 3), "length_km": round(float(length_km or 0.0), 2)}


def waterways_near(west: float, south: float, east: float, north: float, lat: float, lon: float) -> list[dict[str, Any]]:
    """Named waters that really cross the box, the one meant by a click at lat, lon first.

    A wide river is stored as a middle line with the name and a water area that often has none, so a river counts as
    close as the edge of the water area its line runs in."""
    db = basemap.OSM_WATERWAYS_SQLITE
    if not db.is_file():
        return []
    kx, ky = M_PER_DEG_LAT * math.cos(math.radians(lat)), M_PER_DEG_LAT
    spot, zone = Point(lon * kx, lat * ky), box(west * kx, south * ky, east * kx, north * ky)
    found, banks, nameless = [], [], []
    conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        for whole, item in _waters(conn, "w.name != '' OR w.name_bn != '' OR w.wtype IN ('riverbank', 'river')",
                                   west, south, east, north, kx, ky):
            shown = whole.intersection(zone)
            if shown.is_empty:  # only its outer limits touch the box
                continue
            if item["type"] == "riverbank":
                banks.append((shown, item, whole))
            elif item["name"]:
                if item["name"].lower() not in _NOT_A_NAME:
                    found.append((shown, item))
            elif item["type"] == "river":
                nameless.append((shown.distance(spot), whole, 0.0))

        ranked = []
        used: set[int] = set()
        for shown, item in found:
            middle = away = shown.distance(spot)
            if item["type"] == "river":
                for i, (bank, facts, _) in enumerate(banks):
                    if shown.intersection(bank).length >= 0.5 * shown.length:
                        used.add(i)
                        away = min(away, bank.distance(spot))
                        item["area_km2"] = max(item["area_km2"], facts["area_km2"])
            weight = _MEANT.get(item["type"])
            if weight is None:
                weight = 1.0 if away <= _POND_WITHIN_M else 100.0
            ranked.append((away * weight, middle, item))
        for i, (bank, item, whole) in enumerate(banks):
            if i in used:
                continue
            if item["name"]:  # a water area's own name is used only when no river line runs in it
                ranked.append((bank.distance(spot), bank.distance(spot), item))
            else:
                nameless.append((bank.distance(spot), whole, item["area_km2"]))

        # A river without a name in the box: the nearest named river close by, or else the one that runs inside the
        # same water area further on. A khal is not the name of a wide river.
        if nameless:
            away, whole, area = min(nameless, key=lambda n: n[0])
            if away < min((r[0] for r in ranked), default=math.inf):
                reach = 0.2
                not_it = {item["name"] for _, _, item in ranked}  # these cross the box further from the spot
                around = box((west - reach) * kx, (south - reach) * ky, (east + reach) * kx, (north + reach) * ky)
                rivers = []
                for line, item in _waters(conn, "w.wtype = 'river' AND (w.name != '' OR w.name_bn != '')",
                                          west - reach, south - reach, east + reach, north + reach, kx, ky):
                    line = line.intersection(around)
                    if not line.is_empty and item["name"] not in not_it and not re.search(r"\b(khal|canal)\b|খাল", item["name"], re.I):
                        rivers.append((bool(area) and line.intersection(whole).length >= 0.5 * line.length, line.distance(spot), item))
                rivers = [r for r in rivers if r[1] <= _FURTHER_M] or [r for r in rivers if r[0]]
                if rivers:
                    _, middle, item = min(rivers, key=lambda r: r[1])
                    ranked.append((away, middle, {**item, "area_km2": max(item["area_km2"], area)}))
    finally:
        conn.close()
    out: dict[str, dict[str, Any]] = {}
    for away, _, item in sorted(ranked, key=lambda r: r[:2]):
        out.setdefault(item["name"].lower(), {**item, "near": away < 100 * _POND_WITHIN_M})
    return list(out.values())


def query_exposure_bbox(
    west: float,
    south: float,
    east: float,
    north: float,
    *,
    polygon_geom=None,
    buffer_m: float = 0.0,
    max_named: int = 12,
    whole_area: bool = False,
) -> dict[str, Any]:
    """Query exact OSM buildings, schools, hospitals, mosques/shelters, embankments, bridges,
    roads, and conservative BBS resident estimates inside a bounding box or buffered geometry."""
    if buffer_m > 0:
        dlat = buffer_m / M_PER_DEG_LAT
        dlon = buffer_m / M_PER_DEG_LON
        if polygon_geom is not None:
            dlat = dlon = max(dlat, dlon)
            west, south, east, north = polygon_geom.bounds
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
            # nothing was counted, so there is no number and no priority: 0 and "low" would read as "nobody lives here"
            **dict.fromkeys(("buildings", "building_footprint_m2", "estimated_residents", "schools", "hospitals_clinics", "pharmacies",
                             "worship_places", "shelters_civic", "embankments", "embankment_km", "bridges", "road_km",
                             "risk_tier")),
            "named_facilities": [],
            "waterways_in_zone": waterways,
            "notice": "Nationwide OSM exposure index is not built yet.",
        }

    center_lon = (west + east) * 0.5
    center_lat = (south + north) * 0.5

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
    truncated = len(rows) >= ROW_LIMIT

    people_tree = None
    if polygon_geom is not None:
        # measuring distances is many times faster than growing hundreds of ragged shapes by 150 m
        spots = shapely.points([row[4] for row in rows], [row[5] for row in rows])
        shapes = shapely.get_parts(polygon_geom)
        tree = shapely.STRtree(shapes)
        people_tree = tree
        near, _ = tree.query(spots, predicate="dwithin", distance=dlat if buffer_m > 0 else 0.0)
        rows = [rows[i] for i in sorted(set(near.tolist()))]

    def metres_away(lon: float, lat: float) -> float:
        """From the nearest change or bank line; without shapes, from the middle of the box."""
        if polygon_geom is None:
            return _haversine_m(center_lat, center_lon, lat, lon)
        spot = Point(lon, lat)
        (x0, y0), (x1, y1) = shapely.shortest_line(spot, shapes[tree.nearest(spot)]).coords
        return _haversine_m(y0, x0, y1, x1)

    buildings = 0
    building_area_m2 = 0.0
    est_residents = 0.0
    schools = 0
    health = 0
    pharmacies = 0
    worship = 0
    shelters = 0
    embankments = 0
    embankment_m = 0.0
    bridges = 0
    road_m = 0.0
    facilities_raw: list[tuple[int, float, dict[str, Any]]] = []
    seen_fac: set[tuple[str, str]] = set()

    priority_rank = {"health": 0, "school": 0, "shelter": 2, "embankment": 3, "bridge": 4, "worship": 5}

    for cat, sub, name, name_bn, lon, lat, area_m2, length_m, res in rows:
        if cat == "building":
            buildings += 1
            building_area_m2 += float(area_m2 or 0.0)
            est_residents += float(res or 0.0)
        elif cat == "school":
            schools += 1
        elif sub == "pharmacy":  # filed under health, but it is a shop
            pharmacies += 1
            continue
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
                dist_m = metres_away(lon, lat)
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
    on_map = _people_on_map(west, south, east, north, people_tree, dlat if buffer_m > 0 else 0.0)
    est_res_int = int(round(est_residents if on_map is None else on_map))

    return {
        "available": True,
        "status": "ok",
        "bbox": [round(west, 5), round(south, 5), round(east, 5), round(north, 5)],
        "buffer_m": round(buffer_m, 1),
        "buildings": buildings,
        "building_footprint_m2": round(building_area_m2, 1),
        "estimated_residents": est_res_int,
        "residents_source": "osm_buildings" if on_map is None else "worldpop_2026",
        "schools": schools,
        "hospitals_clinics": health,
        "pharmacies": pharmacies,
        "worship_places": worship,
        "shelters_civic": shelters,
        "embankments": embankments,
        "embankment_km": round(embankment_m / 1000.0, 2),
        "bridges": bridges,
        "road_km": round(road_m / 1000.0, 2),
        "risk_tier": (_area_tier(max(buildings, est_res_int / PERSONS_PER_BUILDING), schools + health, embankments) if whole_area
                      else _risk_tier(buildings, schools, health, embankments, est_res_int)),
        # the row cap was hit: counts are a lower bound for this area (ask for a smaller area for full counts)
        "truncated": truncated,
        "named_facilities": named_facilities,
        "waterways_in_zone": waterways,
        "methodology": (
            "Exact OpenStreetMap (ODbL 1.0) spatial intersection over Bangladesh buildings, critical facilities, "
            "flood embankments, bridges, and road network. Residents: "
            + ("OpenStreetMap buildings x 4.3 persons, which runs low where few buildings are drawn." if on_map is None
               else "WorldPop 2026 population map, 100 m (R2025A v1, CC BY 4.0).")
            + " Planning estimate only."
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
    aoi_exposure = query_exposure_bbox(west, south, east, north, buffer_m=0.0, max_named=10, whole_area=True)

    hotspot_geoms = []
    if analysis_geojson and analysis_geojson.get("type") == "FeatureCollection":
        for feat in analysis_geojson.get("features", []):
            props = feat.get("properties") or {}
            cls = str(props.get("class") or "")
            if cls in CHANGE_CLASSES:
                g = feat.get("geometry")
                if g:
                    try:
                        sg = shape(g)
                        if not sg.is_empty:
                            hotspot_geoms.append(sg)
                    except Exception:
                        continue

    if hotspot_geoms:
        merged = unary_union(hotspot_geoms)
        hw, hs, he, hn = merged.bounds
        hotspot_exposure = query_exposure_bbox(
            hw, hs, he, hn, polygon_geom=merged, buffer_m=hotspot_buffer_m, max_named=10, whole_area=True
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
            return {"available": False, "buildings": None, "estimated_residents": None}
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
