"""Extract 1:1 full-Bangladesh OpenStreetMap rivers, canals, khals, drains, and riverbank/water polygons
into a spatially indexed SQLite R-Tree database + compact high-fidelity national basemap.

Sources (all local, zero external network calls):
  - .data/reference/osm/bangladesh-latest.osm.pbf (OpenStreetMap contributors, ODbL 1.0)
  - .data/reference/hydrorivers/HydroRIVERS_v10_as_shp.zip (HydroSHEDS HydroRIVERS v1)
  - .data/reference/admin_boundaries/bangladesh_adm3_simplified.geojson (geoBoundaries ADM3)
"""
from __future__ import annotations

import gzip
import json
import math
import sqlite3
import sys
import time
from pathlib import Path
from typing import Any

from shapely import wkb as shapely_wkb
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon, mapping, shape
from shapely.ops import unary_union
from shapely.prepared import prep

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
LOCAL_OSM_PACKAGES = ROOT / ".data" / "python"
if LOCAL_OSM_PACKAGES.is_dir() and str(LOCAL_OSM_PACKAGES) not in sys.path:
    sys.path.insert(0, str(LOCAL_OSM_PACKAGES))

import osmium  # noqa: E402

from canalwatchai import basemap, settings  # noqa: E402

PBF_PATH = settings.DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf"
SQLITE_PATH = settings.DATA_DIR / "reference" / "bangladesh_osm_waterways.sqlite"

LINEAR_WATERWAYS = {
    "river",
    "canal",
    "tidal_channel",
    "stream",
    "drain",
    "ditch",
    "fairway",
    "derelict_canal",
}

WATER_AREA_VALUES = {
    "river",
    "canal",
    "lake",
    "reservoir",
    "oxbow",
    "lagoon",
    "basin",
    "stream",
    "pond",
    "wetland",
    "estuary",
}


def _round_coords(obj: Any, digits: int = 5) -> Any:
    if isinstance(obj, (list, tuple)):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), digits) for x in obj]
        return [_round_coords(item, digits) for item in obj]
    return obj


def _approx_area_km2(geom) -> float:
    # At Bangladesh latitude (~23.7°N), 1 deg lat ≈ 110.75 km, 1 deg lon ≈ 101.9 km
    return float(geom.area) * 110.75 * 101.9


def _approx_length_km(geom) -> float:
    return float(geom.length) * 106.3


def _build_bd_clip():
    raw = json.loads(basemap.ADM3_PATH.read_text(encoding="utf-8"))
    geoms = [shape(f["geometry"]) for f in raw.get("features", []) if f.get("geometry")]
    # Slight 0.025 deg buffer (~2.5 km) preserves Sundarbans coastal estuaries & border rivers cleanly
    union = unary_union(geoms).buffer(0.025)
    return union, prep(union)


class BangladeshWaterwayExtractor(osmium.SimpleHandler):
    def __init__(self, conn: sqlite3.Connection, clip_poly, clip_prep) -> None:
        super().__init__()
        self.conn = conn
        self.clip_poly = clip_poly
        self.clip_prep = clip_prep
        self.wkbfab = osmium.geom.WKBFactory()
        self.next_id = 1
        self.batch_rows: list[tuple] = []
        self.batch_rtree: list[tuple] = []
        self.counts: dict[str, int] = {
            "water_poly": 0,
            "river": 0,
            "canal": 0,
            "stream": 0,
            "drain": 0,
            "other_line": 0,
        }
        # Collected for the national Tier-1 basemap
        self.national_water_polys: list[dict[str, Any]] = []
        self.national_osm_rivers: list[dict[str, Any]] = []
        self.national_osm_canals: list[dict[str, Any]] = []

    def _flush(self) -> None:
        if not self.batch_rows:
            return
        self.conn.executemany(
            "INSERT INTO waterways (id, geom_kind, wtype, name, name_bn, area_km2, length_km, min_zoom, geojson) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            self.batch_rows,
        )
        self.conn.executemany(
            "INSERT INTO waterways_rtree (id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)",
            self.batch_rtree,
        )
        self.batch_rows.clear()
        self.batch_rtree.clear()

    def _insert_feature(
        self,
        geom,
        *,
        geom_kind: str,
        wtype: str,
        name: str,
        name_bn: str,
        area_km2: float,
        length_km: float,
        min_zoom: float,
        digits: int = 5,
    ) -> None:
        minx, miny, maxx, maxy = geom.bounds
        out = mapping(geom)
        gj = json.dumps(
            {"type": out["type"], "coordinates": _round_coords(out["coordinates"], digits)},
            separators=(",", ":"),
        )
        fid = self.next_id
        self.next_id += 1
        self.batch_rows.append((fid, geom_kind, wtype, name, name_bn, round(area_km2, 4), round(length_km, 4), min_zoom, gj))
        self.batch_rtree.append((fid, float(minx), float(maxx), float(miny), float(maxy)))
        if len(self.batch_rows) >= 2000:
            self._flush()

    def way(self, w: osmium.osm.Way) -> None:
        tags = w.tags
        wtype = tags.get("waterway")
        if wtype not in LINEAR_WATERWAYS:
            return
        coords: list[tuple[float, float]] = []
        for n in w.nodes:
            if not n.location.valid():
                return
            coords.append((n.lon, n.lat))
        if len(coords) < 2:
            return
        try:
            line = LineString(coords)
        except Exception:
            return
        if line.is_empty:
            return
        if not self.clip_prep.intersects(line):
            return
        if not self.clip_prep.contains(line):
            line = line.intersection(self.clip_poly)
            if line.is_empty:
                return

        name_en = (tags.get("name:en") or tags.get("name") or "").strip()
        name_bn = (tags.get("name:bn") or "").strip()

        parts = list(line.geoms) if isinstance(line, MultiLineString) else ([line] if isinstance(line, LineString) else [])
        for seg in parts:
            if not isinstance(seg, LineString) or len(seg.coords) < 2:
                continue
            length_km = _approx_length_km(seg)
            if wtype == "river":
                min_zoom = 7.0 if length_km >= 1.5 else 9.0
                self.counts["river"] += 1
            elif wtype in ("canal", "tidal_channel", "fairway", "derelict_canal"):
                min_zoom = 9.0 if length_km >= 0.8 else 10.5
                self.counts["canal"] += 1
            elif wtype == "stream":
                min_zoom = 11.2
                self.counts["stream"] += 1
            else:
                min_zoom = 12.2
                self.counts["drain"] += 1

            self._insert_feature(
                seg,
                geom_kind="line",
                wtype=wtype,
                name=name_en,
                name_bn=name_bn,
                area_km2=0.0,
                length_km=length_km,
                min_zoom=min_zoom,
                digits=5,
            )

            # Add rivers & significant canals to national Tier-1 basemap
            if wtype == "river" and length_km >= 0.6:
                simp = seg.simplify(0.0009, preserve_topology=False)
                if not simp.is_empty and len(simp.coords) >= 2:
                    self.national_osm_rivers.append({
                        "type": "Feature",
                        "properties": {"w": "river", "n": name_en, "l": round(length_km, 2)},
                        "geometry": {"type": "LineString", "coordinates": _round_coords(list(simp.coords), 4)},
                    })
            elif wtype in ("canal", "tidal_channel") and length_km >= 0.5:
                simp = seg.simplify(0.0008, preserve_topology=False)
                if not simp.is_empty and len(simp.coords) >= 2:
                    self.national_osm_canals.append({
                        "type": "Feature",
                        "properties": {"w": wtype, "n": name_en, "l": round(length_km, 2)},
                        "geometry": {"type": "LineString", "coordinates": _round_coords(list(simp.coords), 4)},
                    })

    def area(self, a: osmium.osm.Area) -> None:
        tags = a.tags
        natural = tags.get("natural")
        waterway = tags.get("waterway")
        water = tags.get("water")
        is_water = (
            natural == "water"
            or waterway == "riverbank"
            or (water in WATER_AREA_VALUES)
        )
        is_major_wetland = natural == "wetland" and tags.get("wetland") in ("marsh", "swamp", "tidalflat", "mangrove", None)
        if not (is_water or is_major_wetland):
            return
        try:
            wkb_bytes = self.wkbfab.create_multipolygon(a)
            geom = shapely_wkb.loads(wkb_bytes, hex=True)
        except Exception:
            return
        if geom.is_empty:
            return
        area_km2 = _approx_area_km2(geom)
        # Skip tiny village ponds (< 1,200 m²) from R-Tree to keep DB ultra-fast; keep all rivers, canals, lakes, large ponds
        if is_major_wetland and not is_water and area_km2 < 0.25:
            return
        if area_km2 < 0.0012:
            return

        if not self.clip_prep.intersects(geom):
            return
        if not self.clip_prep.contains(geom):
            try:
                geom = geom.intersection(self.clip_poly)
            except Exception:
                try:
                    geom = geom.buffer(0).intersection(self.clip_poly)
                except Exception:
                    return
            if geom.is_empty:
                return

        wtype = (
            "riverbank"
            if (waterway == "riverbank" or water == "river")
            else ("canal_area" if water == "canal" else ("wetland" if (is_major_wetland and not is_water) else (water or "water")))
        )
        name_en = (tags.get("name:en") or tags.get("name") or "").strip()
        name_bn = (tags.get("name:bn") or "").strip()

        polys = (
            list(geom.geoms)
            if isinstance(geom, MultiPolygon)
            else ([geom] if isinstance(geom, Polygon) else [g for g in getattr(geom, "geoms", []) if isinstance(g, Polygon)])
        )
        for poly in polys:
            if poly.is_empty:
                continue
            p_area = _approx_area_km2(poly)
            if p_area < 0.0012:
                continue
            min_zoom = 6.2 if p_area >= 0.08 else (9.5 if p_area >= 0.015 else 11.5)
            self.counts["water_poly"] += 1
            self._insert_feature(
                poly,
                geom_kind="poly",
                wtype=wtype,
                name=name_en,
                name_bn=name_bn,
                area_km2=p_area,
                length_km=0.0,
                min_zoom=min_zoom,
                digits=5,
            )

            # Add rivers, lakes, estuaries & major waterbodies (>= 0.06 km²) to national Tier-1 basemap!
            if p_area >= 0.06 and wtype != "wetland":
                tol = 0.00055 if p_area < 2.0 else 0.00075
                simp = poly.simplify(tol, preserve_topology=True)
                if not simp.is_empty and simp.geom_type in ("Polygon", "MultiPolygon"):
                    m = mapping(simp)
                    self.national_water_polys.append({
                        "type": "Feature",
                        "properties": {"w": wtype, "n": name_en, "a": round(p_area, 3)},
                        "geometry": {"type": m["type"], "coordinates": _round_coords(m["coordinates"], 4)},
                    })


def main() -> None:
    if not PBF_PATH.is_file():
        raise SystemExit(f"OSM PBF not found: {PBF_PATH}")

    t0 = time.perf_counter()
    print(f"Building Bangladesh clip polygon from {basemap.ADM3_PATH.name}…", flush=True)
    clip_poly, clip_prep = _build_bd_clip()

    tmp_db = SQLITE_PATH.with_suffix(".sqlite.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    conn = sqlite3.connect(str(tmp_db))
    conn.execute("PRAGMA journal_mode=OFF")
    conn.execute("PRAGMA synchronous=OFF")
    conn.execute("PRAGMA temp_store=MEMORY")
    conn.execute(
        """
        CREATE TABLE waterways (
            id INTEGER PRIMARY KEY,
            geom_kind TEXT NOT NULL,
            wtype TEXT NOT NULL,
            name TEXT NOT NULL,
            name_bn TEXT NOT NULL,
            area_km2 REAL NOT NULL,
            length_km REAL NOT NULL,
            min_zoom REAL NOT NULL,
            geojson TEXT NOT NULL
        )
        """
    )
    conn.execute(
        "CREATE VIRTUAL TABLE waterways_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat)"
    )

    print(f"Scanning full Bangladesh OSM extract ({PBF_PATH.stat().st_size / 1e6:.1f} MB) with osmium…", flush=True)
    extractor = BangladeshWaterwayExtractor(conn, clip_poly, clip_prep)
    extractor.apply_file(str(PBF_PATH), locations=True, idx="flex_mem")
    extractor._flush()
    conn.execute("CREATE INDEX idx_waterways_min_zoom ON waterways(min_zoom)")
    conn.commit()
    conn.close()

    if SQLITE_PATH.exists():
        SQLITE_PATH.unlink()
    tmp_db.rename(SQLITE_PATH)

    t1 = time.perf_counter()
    print(
        f"OSM R-Tree DB built in {t1 - t0:.1f}s -> {SQLITE_PATH.name} "
        f"({SQLITE_PATH.stat().st_size / 1e6:.1f} MB) · counts={extractor.counts}",
        flush=True,
    )
    print(
        f"National Tier-1 extracted: water_polys={len(extractor.national_water_polys)}, "
        f"osm_rivers={len(extractor.national_osm_rivers)}, osm_canals={len(extractor.national_osm_canals)}",
        flush=True,
    )

    # Save national Tier-1 OSM overlay cache file so basemap.build_basemap() uses it cleanly
    osm_national_path = settings.DATA_DIR / "reference" / "bangladesh_osm_national.json.gz"
    national_bundle = {
        "water_polygons": extractor.national_water_polys,
        "osm_rivers": extractor.national_osm_rivers,
        "osm_canals": extractor.national_osm_canals,
        "counts": extractor.counts,
    }
    with gzip.open(osm_national_path, "wt", encoding="utf-8", compresslevel=6) as gz:
        json.dump(national_bundle, gz, separators=(",", ":"))
    print(f"Saved national OSM bundle: {osm_national_path.name} ({osm_national_path.stat().st_size / 1e6:.2f} MB gz)", flush=True)


if __name__ == "__main__":
    main()
