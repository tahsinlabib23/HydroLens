"""Extract nationwide Bangladesh buildings, schools, hospitals, mosques/shelters,
flood embankments, bridges, and roads from local OpenStreetMap PBF into a fast
SQLite R-Tree spatial index for instant hotspot & erosion exposure quantification.

Source (100% local, zero external calls):
  - .data/reference/osm/bangladesh-latest.osm.pbf (OpenStreetMap contributors, ODbL 1.0)
"""
from __future__ import annotations

import math
import sqlite3
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
LOCAL_OSM_PACKAGES = ROOT / ".data" / "python"
if LOCAL_OSM_PACKAGES.is_dir() and str(LOCAL_OSM_PACKAGES) not in sys.path:
    sys.path.insert(0, str(LOCAL_OSM_PACKAGES))

import osmium  # noqa: E402

from canalwatchai import settings  # noqa: E402

PBF_PATH = settings.DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf"
SQLITE_PATH = settings.DATA_DIR / "reference" / "bangladesh_osm_exposure.sqlite"

# Bangladesh geographic envelope
MIN_LON, MAX_LON = 88.00, 92.72
MIN_LAT, MAX_LAT = 20.55, 26.68
M_PER_DEG_LAT = 110750.0
M_PER_DEG_LON = 101900.0

SCHOOL_AMENITIES = {"school", "college", "university", "kindergarten", "madrasa"}
HEALTH_AMENITIES = {"hospital", "clinic", "doctors", "health_post", "pharmacy"}
WORSHIP_AMENITIES = {"place_of_worship"}
SHELTER_AMENITIES = {"shelter", "community_centre", "social_facility", "townhall", "fire_station", "police"}
ROAD_TYPES = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential"}
NON_RESIDENTIAL_BUILDINGS = {
    "commercial", "industrial", "warehouse", "retail", "office", "school",
    "college", "university", "hospital", "clinic", "mosque", "temple",
    "church", "chapel", "cathedral", "shrine", "civic", "public",
    "government", "garages", "garage", "shed", "barn", "greenhouse",
    "ruins", "roof", "bridge", "kiosk", "toilets", "transformer_tower",
}


def _classify_poi(tags) -> tuple[str, str] | None:
    amenity = tags.get("amenity", "")
    healthcare = tags.get("healthcare", "")
    emergency = tags.get("emergency", "")
    if amenity in SCHOOL_AMENITIES or tags.get("building") in {"school", "college", "university", "kindergarten"}:
        return "school", amenity or tags.get("building", "school")
    if amenity in HEALTH_AMENITIES or healthcare in {"hospital", "clinic", "centre", "doctor"} or tags.get("building") in {"hospital", "clinic"}:
        return "health", amenity or healthcare or "clinic"
    if amenity in WORSHIP_AMENITIES or tags.get("building") in {"mosque", "temple", "church"}:
        return "worship", tags.get("religion") or tags.get("building") or "place_of_worship"
    if amenity in SHELTER_AMENITIES or emergency in {"assembly_point", "shelter", "cyclone_shelter"} or tags.get("social_facility") == "shelter":
        return "shelter", emergency or amenity or "shelter"
    return None


def _extract_names(tags) -> tuple[str, str]:
    name = (tags.get("name:en") or tags.get("name") or "").strip()[:120]
    name_bn = (tags.get("name:bn") or "").strip()[:120]
    if not name and name_bn:
        name = name_bn
    return name, name_bn


class BangladeshExposureExtractor(osmium.SimpleHandler):
    def __init__(self, conn: sqlite3.Connection) -> None:
        super().__init__()
        self.conn = conn
        self.next_id = 1
        self.batch_rows: list[tuple] = []
        self.batch_rtree: list[tuple] = []
        self.counts: dict[str, int] = {
            "building": 0,
            "school": 0,
            "health": 0,
            "worship": 0,
            "shelter": 0,
            "embankment": 0,
            "bridge": 0,
            "road": 0,
        }

    def _add(
        self,
        category: str,
        subtype: str,
        name: str,
        name_bn: str,
        lon: float,
        lat: float,
        min_lon: float,
        min_lat: float,
        max_lon: float,
        max_lat: float,
        area_m2: float = 0.0,
        length_m: float = 0.0,
        est_residents: float = 0.0,
    ) -> None:
        fid = self.next_id
        self.next_id += 1
        self.counts[category] = self.counts.get(category, 0) + 1
        self.batch_rows.append((
            fid,
            category,
            subtype[:40],
            name,
            name_bn,
            round(lon, 6),
            round(lat, 6),
            round(area_m2, 1),
            round(length_m, 1),
            round(est_residents, 2),
        ))
        self.batch_rtree.append((fid, min_lon, max_lon, min_lat, max_lat))
        if len(self.batch_rows) >= 8000:
            self.flush()

    def flush(self) -> None:
        if not self.batch_rows:
            return
        self.conn.executemany(
            "INSERT INTO exposure (id, category, subtype, name, name_bn, lon, lat, area_m2, length_m, est_residents) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            self.batch_rows,
        )
        self.conn.executemany(
            "INSERT INTO exposure_rtree (id, min_lon, max_lon, min_lat, max_lat) VALUES (?, ?, ?, ?, ?)",
            self.batch_rtree,
        )
        self.batch_rows.clear()
        self.batch_rtree.clear()

    def node(self, n) -> None:
        if not n.tags:
            return
        poi = _classify_poi(n.tags)
        if poi is None:
            return
        loc = n.location
        if not loc.valid():
            return
        lon, lat = loc.lon, loc.lat
        if not (MIN_LON <= lon <= MAX_LON and MIN_LAT <= lat <= MAX_LAT):
            return
        cat, sub = poi
        name, name_bn = _extract_names(n.tags)
        self._add(cat, sub, name, name_bn, lon, lat, lon, lat, lon, lat, area_m2=0.0, length_m=0.0, est_residents=0.0)

    def way(self, w) -> None:
        if not w.tags:
            return
        bldg = w.tags.get("building")
        hwy = w.tags.get("highway")
        man_made = w.tags.get("man_made")
        waterway = w.tags.get("waterway")
        barrier = w.tags.get("barrier")
        bridge = w.tags.get("bridge")
        poi = _classify_poi(w.tags)

        is_embankment = (
            man_made in {"embankment", "dyke", "levee", "breakwater"}
            or waterway in {"dam", "weir", "sluice_gate"}
            or barrier in {"retaining_wall", "ditch"}
            or w.tags.get("embankment") == "yes"
        )
        is_road = hwy in ROAD_TYPES
        is_bridge = bridge in {"yes", "viaduct", "cantilever", "trestle"} and is_road

        if not (bldg or poi or is_embankment or is_road):
            return

        pts: list[tuple[float, float]] = []
        min_lon = 999.0
        max_lon = -999.0
        min_lat = 999.0
        max_lat = -999.0
        for node in w.nodes:
            if not node.location.valid():
                continue
            lon, lat = node.location.lon, node.location.lat
            pts.append((lon, lat))
            if lon < min_lon:
                min_lon = lon
            if lon > max_lon:
                max_lon = lon
            if lat < min_lat:
                min_lat = lat
            if lat > max_lat:
                max_lat = lat

        if len(pts) < 2:
            return
        if max_lon < MIN_LON or min_lon > MAX_LON or max_lat < MIN_LAT or min_lat > MAX_LAT:
            return

        cx = (min_lon + max_lon) * 0.5
        cy = (min_lat + max_lat) * 0.5
        name, name_bn = _extract_names(w.tags)

        # Building or critical facility footprint
        if (bldg and bldg != "no") or poi:
            area_m2 = 0.0
            if len(pts) >= 4:
                area2 = 0.0
                for i in range(len(pts) - 1):
                    x1 = (pts[i][0] - cx) * M_PER_DEG_LON
                    y1 = (pts[i][1] - cy) * M_PER_DEG_LAT
                    x2 = (pts[i + 1][0] - cx) * M_PER_DEG_LON
                    y2 = (pts[i + 1][1] - cy) * M_PER_DEG_LAT
                    area2 += x1 * y2 - x2 * y1
                area_m2 = abs(area2) * 0.5
            if poi:
                cat, sub = poi
                self._add(cat, sub, name, name_bn, cx, cy, min_lon, min_lat, max_lon, max_lat, area_m2=area_m2)
            if bldg and bldg != "no":
                b_low = bldg.lower()
                # Conservative Bangladesh BBS household estimate (avg 4.3 people/household, scaled by multi-unit footprint)
                if b_low in NON_RESIDENTIAL_BUILDINGS or poi is not None:
                    est_res = 0.0
                elif area_m2 <= 0:
                    est_res = 4.3
                elif area_m2 < 120.0:
                    est_res = 4.3
                else:
                    est_res = min(48.0, max(4.3, (area_m2 / 28.0)))
                self._add("building", b_low, name, name_bn, cx, cy, min_lon, min_lat, max_lon, max_lat, area_m2=area_m2, est_residents=est_res)
            return

        # Linear infrastructure: embankments, bridges, roads
        length_m = 0.0
        for i in range(len(pts) - 1):
            dx = (pts[i + 1][0] - pts[i][0]) * M_PER_DEG_LON
            dy = (pts[i + 1][1] - pts[i][1]) * M_PER_DEG_LAT
            length_m += math.hypot(dx, dy)
        if length_m < 5.0:
            return

        if is_embankment:
            sub = man_made or waterway or barrier or "embankment"
            self._add("embankment", sub, name, name_bn, cx, cy, min_lon, min_lat, max_lon, max_lat, length_m=length_m)
        elif is_bridge:
            self._add("bridge", hwy or "bridge", name, name_bn, cx, cy, min_lon, min_lat, max_lon, max_lat, length_m=length_m)
        elif is_road:
            self._add("road", hwy, name, name_bn, cx, cy, min_lon, min_lat, max_lon, max_lat, length_m=length_m)


def main() -> None:
    if not PBF_PATH.is_file():
        raise FileNotFoundError(f"Missing Bangladesh OSM PBF: {PBF_PATH}")

    t0 = time.perf_counter()
    tmp_db = SQLITE_PATH.with_suffix(".sqlite.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    conn = sqlite3.connect(str(tmp_db))
    conn.execute("PRAGMA journal_mode = OFF")
    conn.execute("PRAGMA synchronous = OFF")
    conn.execute("PRAGMA temp_store = MEMORY")
    conn.execute("PRAGMA cache_size = -131072")
    conn.executescript(
        """
        CREATE TABLE exposure (
            id INTEGER PRIMARY KEY,
            category TEXT NOT NULL,
            subtype TEXT NOT NULL,
            name TEXT NOT NULL DEFAULT '',
            name_bn TEXT NOT NULL DEFAULT '',
            lon REAL NOT NULL,
            lat REAL NOT NULL,
            area_m2 REAL NOT NULL DEFAULT 0,
            length_m REAL NOT NULL DEFAULT 0,
            est_residents REAL NOT NULL DEFAULT 0
        );
        CREATE VIRTUAL TABLE exposure_rtree USING rtree(
            id, min_lon, max_lon, min_lat, max_lat
        );
        CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        """
    )

    print(f"Scanning {PBF_PATH.name} ({PBF_PATH.stat().st_size / 1e6:.1f} MB) for nationwide Bangladesh exposure…", flush=True)
    extractor = BangladeshExposureExtractor(conn)
    extractor.apply_file(str(PBF_PATH), locations=True, idx="flex_mem")
    extractor.flush()

    conn.execute("CREATE INDEX idx_exposure_cat ON exposure(category)")
    conn.execute(
        "INSERT INTO metadata (key, value) VALUES (?, ?)",
        ("counts", str(extractor.counts)),
    )
    conn.commit()
    conn.close()

    if SQLITE_PATH.exists():
        SQLITE_PATH.unlink()
    tmp_db.rename(SQLITE_PATH)

    elapsed = time.perf_counter() - t0
    size_mb = SQLITE_PATH.stat().st_size / 1e6
    print(f"Exposure R-Tree DB built in {elapsed:.1f}s -> {SQLITE_PATH.name} ({size_mb:.1f} MB) · counts={extractor.counts}", flush=True)


if __name__ == "__main__":
    main()
