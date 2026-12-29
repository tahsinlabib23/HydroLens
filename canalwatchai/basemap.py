"""1:1 self-hosted Bangladesh vector basemap & spatially indexed OSM river/canal query engine."""
from __future__ import annotations

import gzip
import json
import sqlite3
from functools import lru_cache
from pathlib import Path
from typing import Any

from shapely.geometry import mapping, shape

from . import settings

BASEMAP_PATH = settings.DATA_DIR / "reference" / "bangladesh_basemap.json"
BASEMAP_GZ_PATH = settings.DATA_DIR / "reference" / "bangladesh_basemap.json.gz"
PLACE_LABELS_PATH = settings.DATA_DIR / "reference" / "place_labels.json"
PLACE_LABELS_GZ_PATH = settings.DATA_DIR / "reference" / "place_labels.json.gz"
OSM_NATIONAL_GZ_PATH = settings.DATA_DIR / "reference" / "bangladesh_osm_national.json.gz"
OSM_WATERWAYS_SQLITE = settings.DATA_DIR / "reference" / "bangladesh_osm_waterways.sqlite"
ADM3_PATH = settings.DATA_DIR / "reference" / "admin_boundaries" / "bangladesh_adm3_simplified.geojson"
OSM_WATERWAYS_DIR = settings.DATA_DIR / "reference" / "osm_waterways"

BANGLADESH_BBOX = (88.0, 20.55, 92.72, 26.66)

MAJOR_LABELS = [
    {"name": "Jamuna", "name_bn": "যমুনা", "kind": "river", "lon": 89.76, "lat": 24.75},
    {"name": "Brahmaputra", "name_bn": "ব্রহ্মপুত্র", "kind": "river", "lon": 89.76, "lat": 25.60},
    {"name": "Padma (Ganges)", "name_bn": "পদ্মা", "kind": "river", "lon": 89.95, "lat": 23.62},
    {"name": "Meghna", "name_bn": "মেঘনা", "kind": "river", "lon": 90.68, "lat": 23.35},
    {"name": "Upper Meghna", "name_bn": "উচ্চ মেঘনা", "kind": "river", "lon": 90.95, "lat": 24.08},
    {"name": "Surma", "name_bn": "সুরমা", "kind": "river", "lon": 91.62, "lat": 24.92},
    {"name": "Kushiyara", "name_bn": "কুশিয়ারা", "kind": "river", "lon": 91.75, "lat": 24.62},
    {"name": "Teesta", "name_bn": "তিস্তা", "kind": "river", "lon": 89.38, "lat": 25.88},
    {"name": "Karnaphuli", "name_bn": "কর্ণফুলী", "kind": "river", "lon": 92.02, "lat": 22.40},
    {"name": "Kaptai Lake", "name_bn": "কাপ্তাই হ্রদ", "kind": "river", "lon": 92.22, "lat": 22.65},
    {"name": "Buriganga / Turag", "name_bn": "বুড়িগঙ্গা / তুরাগ", "kind": "river", "lon": 90.34, "lat": 23.75},
    {"name": "Shitalakshya", "name_bn": "শীতলক্ষ্যা", "kind": "river", "lon": 90.58, "lat": 23.78},
    {"name": "Gorai / Madhumati", "name_bn": "গড়াই / মধুমতি", "kind": "river", "lon": 89.62, "lat": 23.42},
    {"name": "Arial Khan", "name_bn": "আড়িয়াল খাঁ", "kind": "river", "lon": 90.22, "lat": 23.22},
    {"name": "Pashur / Rupsha", "name_bn": "পশুর / রূপসা", "kind": "river", "lon": 89.57, "lat": 22.42},
    {"name": "Atrai", "name_bn": "আত্রাই", "kind": "river", "lon": 88.95, "lat": 24.72},
    {"name": "Sangu", "name_bn": "সাঙ্গু", "kind": "river", "lon": 92.18, "lat": 22.08},
    {"name": "Sundarbans", "name_bn": "সুন্দরবন", "kind": "sea", "lon": 89.38, "lat": 21.95},
    {"name": "Bay of Bengal", "name_bn": "বঙ্গোপসাগর", "kind": "sea", "lon": 90.45, "lat": 21.05},
    {"name": "Dhaka", "name_bn": "ঢাকা", "kind": "city", "lon": 90.4125, "lat": 23.8103},
    {"name": "Chattogram", "name_bn": "চট্টগ্রাম", "kind": "city", "lon": 91.8317, "lat": 22.3569},
    {"name": "Bogura", "name_bn": "বগুড়া", "kind": "city", "lon": 89.3711, "lat": 24.8465},
    {"name": "Sirajganj", "name_bn": "সিরাজগঞ্জ", "kind": "city", "lon": 89.7000, "lat": 24.4534},
    {"name": "Sylhet", "name_bn": "সিলেট", "kind": "city", "lon": 91.8687, "lat": 24.8949},
    {"name": "Khulna", "name_bn": "খুলনা", "kind": "city", "lon": 89.5403, "lat": 22.8456},
    {"name": "Rajshahi", "name_bn": "রাজশাহী", "kind": "city", "lon": 88.6042, "lat": 24.3745},
    {"name": "Barishal", "name_bn": "বরিশাল", "kind": "city", "lon": 90.3535, "lat": 22.7010},
    {"name": "Rangpur", "name_bn": "রংপুর", "kind": "city", "lon": 89.2508, "lat": 25.7439},
    {"name": "Mymensingh", "name_bn": "ময়মনসিংহ", "kind": "city", "lon": 90.4203, "lat": 24.7471},
    {"name": "Cumilla", "name_bn": "কুমিল্লা", "kind": "city", "lon": 91.1809, "lat": 23.4607},
    {"name": "Cox's Bazar", "name_bn": "কক্সবাজার", "kind": "city", "lon": 91.9847, "lat": 21.4272},
]


def _round_coords(obj: Any, digits: int = 4) -> Any:
    if isinstance(obj, (list, tuple)):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), digits) for x in obj]
        return [_round_coords(item, digits) for item in obj]
    return obj


def _simplify_geometry(geom_dict: dict[str, Any], tolerance: float, digits: int = 4) -> dict[str, Any] | None:
    try:
        geom = shape(geom_dict)
        if geom.is_empty:
            return None
        simplified = geom.simplify(tolerance, preserve_topology=True)
        if simplified.is_empty:
            return None
        out = mapping(simplified)
        return {"type": out["type"], "coordinates": _round_coords(out["coordinates"], digits)}
    except Exception:
        return None


def _build_adm3_features() -> list[dict[str, Any]]:
    if not ADM3_PATH.is_file():
        return []
    raw = json.loads(ADM3_PATH.read_text(encoding="utf-8"))
    features: list[dict[str, Any]] = []
    for item in raw.get("features", []):
        geom_dict = item.get("geometry")
        if not geom_dict:
            continue
        # High-precision 0.0018 deg (~180 m) preserves coastal delta islands & Sundarbans crisply
        simplified = _simplify_geometry(geom_dict, tolerance=0.0018, digits=4)
        if not simplified:
            continue
        props = item.get("properties") or {}
        try:
            rep = shape(geom_dict).representative_point()
            center = [round(rep.x, 4), round(rep.y, 4)]
        except Exception:
            center = None
        features.append({
            "type": "Feature",
            "properties": {
                "n": props.get("shapeName") or "",
                "c": center,
            },
            "geometry": simplified,
        })
    return features


def _load_national_osm_bundle() -> dict[str, Any]:
    if not OSM_NATIONAL_GZ_PATH.is_file():
        return {"water_polygons": [], "osm_rivers": [], "osm_canals": [], "counts": {}}
    try:
        with gzip.open(OSM_NATIONAL_GZ_PATH, "rt", encoding="utf-8") as gz:
            return json.load(gz)
    except (OSError, json.JSONDecodeError):
        return {"water_polygons": [], "osm_rivers": [], "osm_canals": [], "counts": {}}


def _build_pilot_canals() -> list[dict[str, Any]]:
    if not OSM_WATERWAYS_DIR.is_dir():
        return []
    features: list[dict[str, Any]] = []
    for path in sorted(OSM_WATERWAYS_DIR.glob("*.geojson")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        region_id = path.stem
        for item in data.get("features", []):
            geom = item.get("geometry")
            if not geom:
                continue
            props = item.get("properties") or {}
            features.append({
                "type": "Feature",
                "properties": {
                    "r": region_id,
                    "w": props.get("waterway") or "canal",
                    "n": props.get("name_en") or props.get("name") or "",
                },
                "geometry": {
                    "type": geom["type"],
                    "coordinates": _round_coords(geom["coordinates"], 5),
                },
            })
    return features


def build_basemap(output_path: Path = BASEMAP_PATH) -> dict[str, Any]:
    adm3 = _build_adm3_features()
    osm_bundle = _load_national_osm_bundle()
    water_polygons = osm_bundle.get("water_polygons") or []
    osm_rivers = osm_bundle.get("osm_rivers") or []
    osm_canals = osm_bundle.get("osm_canals") or _build_pilot_canals()

    payload: dict[str, Any] = {
        "bounds": list(BANGLADESH_BBOX),
        "labels": MAJOR_LABELS,
        "regions": {"type": "FeatureCollection", "features": adm3},
        "water_polygons": {"type": "FeatureCollection", "features": water_polygons},
        "rivers": {"type": "FeatureCollection", "features": []},
        "osm_rivers": {"type": "FeatureCollection", "features": osm_rivers},
        "canals": {"type": "FeatureCollection", "features": osm_canals},
        "viewport_waterways_available": OSM_WATERWAYS_SQLITE.is_file(),
        "counts": {
            "adm3_upazilas": len(adm3),
            "water_polygons": len(water_polygons),
            "osm_rivers": len(osm_rivers),
            "osm_canals": len(osm_canals),
            "full_osm_indexed": osm_bundle.get("counts") or {},
        },
        "attribution": (
            "1:1 Bangladesh vector atlas · Rivers & Canals: © OpenStreetMap contributors (ODbL) · "
            "ADM3: geoBoundaries (CC BY 3.0 IGO)"
        ),
        "scope": "Self-hosted 1:1 Bangladesh river & canal vector map for orientation; not cadastral or legal boundary data.",
    }
    raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(raw_bytes)
    BASEMAP_GZ_PATH.write_bytes(gzip.compress(raw_bytes, compresslevel=6))
    load_basemap.cache_clear()
    load_basemap_gzip_bytes.cache_clear()
    return payload


@lru_cache(maxsize=1)
def load_basemap() -> dict[str, Any]:
    if BASEMAP_PATH.is_file():
        try:
            return json.loads(BASEMAP_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            pass
    return build_basemap()


@lru_cache(maxsize=1)
def load_basemap_gzip_bytes() -> bytes:
    if BASEMAP_GZ_PATH.is_file():
        return BASEMAP_GZ_PATH.read_bytes()
    payload = load_basemap()
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    gz = gzip.compress(raw, compresslevel=6)
    try:
        BASEMAP_GZ_PATH.write_bytes(gz)
    except OSError:
        pass
    return gz


@lru_cache(maxsize=1)
def load_place_labels() -> dict[str, Any]:
    """Load prebuilt bilingual place labels from fixed local reference files."""
    if PLACE_LABELS_PATH.is_file():
        try:
            return json.loads(PLACE_LABELS_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            pass
    if PLACE_LABELS_GZ_PATH.is_file():
        try:
            return json.loads(gzip.decompress(PLACE_LABELS_GZ_PATH.read_bytes()).decode("utf-8"))
        except (OSError, json.JSONDecodeError):
            pass
    return {"count": 0, "labels": []}


@lru_cache(maxsize=1)
def load_place_labels_gzip_bytes() -> bytes:
    """Return gzipped JSON bytes for place labels."""
    if PLACE_LABELS_GZ_PATH.is_file():
        return PLACE_LABELS_GZ_PATH.read_bytes()
    payload = load_place_labels()
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return gzip.compress(raw, compresslevel=9)


def waterway_lines(bbox: list[float]) -> dict[str, Any] | None:
    """Mapped rivers and canals inside a place, cut from the national file: for places added by a scan, which have
    no file of their own. Same property names as those files (osm_context)."""
    if not OSM_WATERWAYS_SQLITE.is_file():
        return None
    from shapely.geometry import box, mapping, shape

    area = box(*bbox)
    features = []
    for f in query_waterways_bbox(*bbox, zoom=19)["features"]:
        p = f["properties"]
        if p["k"] != "line":
            continue
        line = shape(f["geometry"]).intersection(area)
        if line.length == 0:  # outside, or only touching the edge
            continue
        props = {"waterway": p["w"], **({"name_en": p["n"]} if p["n"] else {}), **({"name": p["bn"] or p["n"]} if p["bn"] or p["n"] else {})}
        features.append({"type": "Feature", "id": f["id"], "geometry": mapping(line), "properties": props})
    return {"type": "FeatureCollection", "features": features,
            "metadata": {"status": "available" if features else "no_mapped_waterways", "feature_count": len(features),
                         "source_name": "OpenStreetMap contributors", "source_license": "Open Database License (ODbL) 1.0"}}


def query_waterways_bbox(
    west: float,
    south: float,
    east: float,
    north: float,
    *,
    zoom: float = 12.0,
    limit: int = 5000,
) -> dict[str, Any]:
    """Query exact 1:1 unsimplified OSM rivers, canals, khals, drains & water polygons for a viewport bbox."""
    if not OSM_WATERWAYS_SQLITE.is_file():
        return {"type": "FeatureCollection", "features": [], "truncated": False, "source": "unavailable"}

    conn = sqlite3.connect(f"file:{OSM_WATERWAYS_SQLITE}?mode=ro", uri=True)
    try:
        # Order polygons & major rivers/canals first so even dense urban viewports prioritize major waterways
        rows = conn.execute(
            """
            SELECT w.id, w.geom_kind, w.wtype, w.name, w.name_bn, w.area_km2, w.length_km, w.geojson
            FROM waterways_rtree r
            JOIN waterways w ON w.id = r.id
            WHERE r.max_lon >= ? AND r.min_lon <= ?
              AND r.max_lat >= ? AND r.min_lat <= ?
              AND w.min_zoom <= ?
            ORDER BY w.min_zoom ASC, w.area_km2 DESC, w.length_km DESC
            LIMIT ?
            """,
            (west, east, south, north, zoom + 0.4, limit + 1),
        ).fetchall()
    finally:
        conn.close()

    truncated = len(rows) > limit
    rows = rows[:limit]
    features: list[dict[str, Any]] = []
    for fid, geom_kind, wtype, name, name_bn, area_km2, length_km, gj in rows:
        features.append({
            "type": "Feature",
            "id": fid,
            "properties": {
                "k": geom_kind,
                "w": wtype,
                "n": name,
                "bn": name_bn,
                "a": area_km2,
                "l": length_km,
            },
            "geometry": json.loads(gj),
        })
    return {
        "type": "FeatureCollection",
        "features": features,
        "count": len(features),
        "truncated": truncated,
        "zoom": zoom,
    }
