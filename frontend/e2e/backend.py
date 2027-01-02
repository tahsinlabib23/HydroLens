"""The real HydroLens server for the browser tests, on a throwaway data folder.

Nothing here reaches the internet: satellite pictures come from a small stand-in archive in this file (drawn, not
photographed) and the weather from a fixed answer. So a passing test says that the app works, not that Planetary
Computer or Open-Meteo do. Started by playwright.config.ts; never by the app itself.
"""
from __future__ import annotations

import io
import json
import os
import shutil
import sys
import threading
from datetime import date, datetime, time, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

PORT, ARCHIVE_PORT = int(os.environ["E2E_PORT"]), int(os.environ["E2E_PORT"]) + 1
ARCHIVE = f"http://127.0.0.1:{ARCHIVE_PORT}"
ROOT = Path(__file__).resolve().parents[2]
# one folder for each port, emptied at the start: on Windows the server is stopped too hard to tidy up behind itself
DATA = ROOT / "frontend" / "node_modules" / ".cache" / f"e2e-data-{PORT}"
shutil.rmtree(DATA, ignore_errors=True)
DATA.mkdir(parents=True)

# before the first `canalwatchai` import: it reads its settings once. Values from a .env file must not win.
os.environ.update({
    "DATA_DIR": str(DATA), "DATABASE_URL": f"sqlite:///{(DATA / 'e2e.db').as_posix()}", "CELERY_BROKER_URL": "", "PUBLIC_BASE_URL": "",
    "PREPARE_FORECASTS": "0", "STAC_URL": f"{ARCHIVE}/stac", "STAC_TIMEOUT_SECONDS": "10",
    "OPEN_METEO_URL": f"{ARCHIVE}/weather", "MET_WEATHER_URL": f"{ARCHIVE}/none", "MET_WEATHER_USER_AGENT": "generic-http-client/1.0",
    "VERTEX_API_KEY": "", "VERTEX_PROJECT": "", "TWILIO_ACCOUNT_SID": "", "TWILIO_AUTH_TOKEN": "", "TWILIO_FROM_NUMBER": "", "TWILIO_ALLOWED_TO": "",
    "SMS_PROVIDER": "", "SMS_API_URL": "", "SMS_API_KEY": "", "SMS_ALLOWED_TO": "", "FFWC_API_BASE_URL": "", "FFWC_API_TOKEN": "", "GOOGLE_EE_PROJECT": "",
    # anything that still tries to leave this computer stops here
    "HTTP_PROXY": "http://127.0.0.1:9", "HTTPS_PROXY": "http://127.0.0.1:9", "ALL_PROXY": "", "NO_PROXY": "127.0.0.1,localhost",
})
sys.path.insert(0, str(ROOT))

import numpy as np  # noqa: E402
import rasterio  # noqa: E402
import uvicorn  # noqa: E402
from PIL import Image  # noqa: E402
from rasterio.transform import from_bounds  # noqa: E402

from canalwatchai import analysis, anywhere_scan, areas, auth, basemap, catalog, database, main, real_erosion, security, settings  # noqa: E402

assert settings.DATA_DIR == DATA.resolve(), "the tests must never touch real data"

# One browser plays every visitor here, so the limits for one visitor are raised. Their messages are tested with fixed answers.
security.SCANS_PER_HOUR = security.REPORTS_PER_HOUR = security.REPORTS_PER_DAY = 10_000
security.API_PER_MINUTE = security.HEAVY_PER_MINUTE = 100_000
catalog.picture_url = lambda collection, item: f"{ARCHIVE}/picture/{item}.jpg"


# ---------------------------------------------------------------- the stand-in archive of satellite pictures

NEW = date.today() - timedelta(days=12)
OLD = NEW - timedelta(days=365)
DAYS = {"old": OLD, "new": NEW, "cloudy": NEW - timedelta(days=5)}
S2, S1 = "sentinel-2-l2a", "sentinel-1-rtc"


def ground(region: dict, when: str) -> dict[str, np.ndarray]:
    """A river (or khal) through the middle of the place. In the newer picture it lies further east and one piece is filled."""
    west, south, east, north = region["bbox"]
    h, w = 420, 480
    x, y = np.meshgrid(np.linspace(0, 1, w), np.linspace(1, 0, h))
    middle = 0.5 + 0.12 * np.sin(y * 5) + (0.03 if when != "old" else 0)
    water = np.abs(x - middle) < 0.09
    if when != "old":
        water &= ~((x > middle - 0.02) & (x < middle + 0.09) & (y > 0.55) & (y < 0.66))
    sand = (np.abs(x - middle) < 0.13) & ~water
    look = np.random.default_rng(7).normal(1, 0.03, (h, w))
    paint = lambda on_water, on_sand, on_field: (np.where(water, on_water, np.where(sand, on_sand, on_field)) * look)  # noqa: E731
    cloud = (x + y > 0.9) if when == "cloudy" else (x < 0.05) & (y > 0.9)
    return {
        "B02": paint(600, 1800, 400), "B03": paint(900, 2200, 700), "B04": paint(500, 2600, 450), "B08": paint(200, 3000, 3200), "B11": paint(80, 3400, 1600),
        "SCL": np.where(cloud, 9, np.where(water, 6, np.where(sand, 5, 4))), "vv": paint(0.01, 0.06, 0.14), "vh": paint(0.0015, 0.01, 0.03),
    }


def around(region: dict) -> list[float]:
    west, south, east, north = region["bbox"]
    return [west - 0.01, south - 0.01, east + 0.01, north + 0.01]


def band_file(region_id: str, when: str, band: str) -> Path:
    path = DATA / "archive" / f"{region_id}-{when}-{band}.tif"
    if not path.is_file():
        values = ground(settings.REGIONS[region_id], when)[band]
        kind = "uint8" if band == "SCL" else "float32" if band in ("vv", "vh") else "uint16"
        path.parent.mkdir(exist_ok=True)
        part = path.with_suffix(f".{threading.get_ident()}.part.tif")
        with rasterio.open(part, "w", driver="GTiff", height=values.shape[0], width=values.shape[1], count=1, dtype=kind, crs="EPSG:4326",
                           transform=from_bounds(*around(settings.REGIONS[region_id]), values.shape[1], values.shape[0])) as file:
            file.write(values.astype(kind), 1)
        try:
            part.replace(path)
        except OSError:  # another thread was faster
            part.unlink(missing_ok=True)
    return path


def item(region_id: str, when: str, collection: str) -> dict:
    region, photo = settings.REGIONS[region_id], collection == S2
    taken = datetime.combine(DAYS[when] + timedelta(days=0 if photo else 1), time(4, 30) if photo else time(12, 0), tzinfo=timezone.utc)
    w, s, e, n = box = around(region)
    bands = ("B02", "B03", "B04", "B08", "B11", "SCL") if photo else ("vv", "vh")
    name = f"{'S2' if photo else 'S1'}-TEST-{region_id}-{when}"
    return {
        "type": "Feature", "stac_version": "1.0.0", "id": name, "collection": collection, "bbox": box, "links": [],
        "geometry": {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]},
        "properties": {"datetime": taken.isoformat().replace("+00:00", "Z"), "platform": "Test satellite (drawn)", **({"eo:cloud_cover": 55 if when == "cloudy" else 2} if photo else {})},
        "assets": {b: {"href": band_file(region_id, when, b).as_posix(), "type": "image/tiff"} for b in bands} | {"rendered_preview": {"href": f"{ARCHIVE}/picture/{name}.jpg"}},
    }


def found(query: dict) -> list[dict]:
    first, last = (datetime.fromisoformat(d.replace("Z", "+00:00")) for d in query["datetime"].split("/"))
    west, south, east, north = query["bbox"]
    most_cloud = ((query.get("query") or {}).get("eo:cloud_cover") or {}).get("lt", 101)
    out = []
    for region_id, region in settings.REGIONS.items():
        w, s, e, n = around(region)
        if e < west or w > east or n < south or s > north:
            continue
        for collection in query["collections"]:
            for when in DAYS if collection == S2 else ("old", "new") if collection == S1 else ():
                one = item(region_id, when, collection)
                taken = datetime.fromisoformat(one["properties"]["datetime"].replace("Z", "+00:00"))
                if first <= taken <= last and one["properties"].get("eo:cloud_cover", 0) < most_cloud:
                    out.append(one)
    return out


def weather() -> dict:
    start = datetime.combine(date.today(), time.min)
    hours = [start + timedelta(hours=i) for i in range(7 * 24)]
    wet = [2.5 if h.date() == date.today() + timedelta(days=1) and 9 <= h.hour < 15 else 0.0 for h in hours]
    return {"timezone": "Asia/Dhaka", "current": {"time": hours[10].isoformat(timespec="minutes"), "temperature_2m": 24.6, "relative_humidity_2m": 61, "precipitation": 0, "cloud_cover": 20},
            "hourly": {"time": [h.isoformat(timespec="minutes") for h in hours], "precipitation": wet, "precipitation_probability": [70 if r else 5 for r in wet], "cloud_cover": [80 if r else 20 for r in wet]}}


class Archive(BaseHTTPRequestHandler):
    def log_message(self, *_args):  # noqa: D102
        pass

    def give(self, body: bytes | dict, kind: str = "application/json", status: int = 200) -> None:
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def collection(self, name: str) -> dict:
        return {"type": "Collection", "stac_version": "1.0.0", "id": name, "description": "Test", "license": "none", "links": [{"rel": "items", "href": f"{ARCHIVE}/stac/collections/{name}/items"}, {"rel": "self", "href": f"{ARCHIVE}/stac/collections/{name}"}],
                "extent": {"spatial": {"bbox": [[-180, -90, 180, 90]]}, "temporal": {"interval": [["2015-01-01T00:00:00Z", None]]}}}

    def do_GET(self):  # noqa: N802
        url = urlsplit(self.path)
        parts = url.path.strip("/").split("/")
        if parts == ["weather"]:
            return self.give(weather())
        if parts == ["stac"]:
            return self.give({"type": "Catalog", "stac_version": "1.0.0", "id": "e2e", "description": "Drawn test pictures",
                              "conformsTo": ["https://api.stacspec.org/v1.0.0/core", "https://api.stacspec.org/v1.0.0/collections", "https://api.stacspec.org/v1.0.0/ogcapi-features", "https://api.stacspec.org/v1.0.0/item-search", "https://api.stacspec.org/v1.0.0/item-search#query"],
                              "links": [{"rel": "self", "href": f"{ARCHIVE}/stac"}, {"rel": "root", "href": f"{ARCHIVE}/stac"}, {"rel": "data", "href": f"{ARCHIVE}/stac/collections"}, {"rel": "search", "method": "POST", "href": f"{ARCHIVE}/stac/search", "type": "application/geo+json"}, {"rel": "search", "method": "GET", "href": f"{ARCHIVE}/stac/search", "type": "application/geo+json"}]})
        if parts[:2] == ["stac", "collections"] and len(parts) == 3:
            return self.give(self.collection(parts[2]))
        if parts[:2] == ["stac", "collections"] and len(parts) == 5:
            _, _, region_id, when = parts[4].split("-", 3)
            return self.give(item(region_id, when, parts[2])) if region_id in settings.REGIONS else self.give({}, status=404)
        if parts[0] == "picture":
            _, _, region_id, when = parts[1].removesuffix(".jpg").split("-", 3)
            look = ground(settings.REGIONS[region_id], when)
            rgb = np.stack([np.clip(look[b] / 3000 * 255, 0, 255) for b in ("B04", "B03", "B02")], -1).astype("uint8")
            out = io.BytesIO()
            Image.fromarray(rgb).save(out, "JPEG", quality=85)
            return self.give(out.getvalue(), "image/jpeg")
        return self.give({}, status=404)

    def do_POST(self):  # noqa: N802
        query = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.give({"type": "FeatureCollection", "features": found(query), "links": []})


# ---------------------------------------------------------------- what the throwaway database starts with

def put(path: Path, doc: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc), encoding="utf-8")


def square(x: float, y: float, size: float) -> dict:
    return {"type": "Polygon", "coordinates": [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]}


def layers() -> None:
    """Small layers in the shape that the scripts of this project write."""
    def union(number, name, x, y, upazila, district):
        d, u = number.rsplit(".", 2)[0], number.rsplit(".", 1)[0]
        return {"type": "Feature", "geometry": square(x, y, 0.1), "properties": {"GID_2": f"BGD.{d}_1", "NAME_2": district, "GID_3": f"BGD.{u}_1", "NAME_3": upazila, "GID_4": f"BGD.{number}_1", "NAME_4": name}}

    def strip(lat, lon, pct, low, high, level, rank=None, kind="bank"):
        return {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[lon, lat - 0.001], [lon, lat + 0.001]]},
                "properties": {"site": "sariakandi", "reach": "Jamuna · Sariakandi", "reach_bn": "যমুনা · সারিয়াকান্দি", "river": "jamuna", "bank": "west", "p_retreat_gt50m_pct": pct, "level": level, "kind": kind,
                               "last_year": 2026, "people_low": low, "people_high": high, "schools_in_band": 1, **({"visit_rank": rank} if rank else {})}}

    def pond(x, y, **more):
        return {"type": "Feature", "geometry": square(x, y, 0.001), "properties": {"tier": "possible", "recheck_status": "still_dry", "area_m2": 4047, "score_pct": 61, **more}}

    collection = lambda features, **more: {"type": "FeatureCollection", "features": features, **more}  # noqa: E731
    put(anywhere_scan.UNION_BOUNDS, collection([union("5.1.1.1", "Testpur", 89.55, 24.82, "Sariakandi", "Bogra"), union("5.1.1.2", "Nodirpar", 89.65, 24.82, "Sariakandi", "Bogra"),
                                                union("10.1.1.1", "Khalpar", 91.8, 22.3, "Chawkbazar", "Chittagong")]))
    put(real_erosion.BANK_RISK_PATH, collection([strip(24.86, 89.60, 45, 310, 420, "very_high", 1), strip(24.875, 89.605, 31, 80, 140, "high", 2, "char"), strip(24.90, 89.60, 3, 0, 0, "low")]))
    put(areas.CHANGES_PATH, {"from": 2025, "to": 2026, "points": [{"site": "sariakandi", "lat": 24.86, "lon": 89.60, "kind": "bank", "lost_m": 80.0, "at_least": False}]})
    put(DATA / "research" / "pond_loss" / "chaktai.geojson", collection([pond(91.845, 22.335), pond(91.848, 22.335, tier="strong"), pond(91.842, 22.338, tier="strong", recheck_status="water_back")],
        meta={"tiers": {"strong": {"right": 7, "checked": 10}, "possible": {"right": 4, "checked": 10}}}))
    names = [("union", "Testpur", "টেস্টপুর", 24.87, 89.6), ("upazila", "Sariakandi", "সারিয়াকান্দি", 24.86, 89.6), ("district", "Bogura", "বগুড়া", 24.85, 89.37), ("upazila", "Kazipur", "কাজিপুর", 24.65, 89.7)]
    put(basemap.PLACE_LABELS_PATH, {"count": len(names), "labels": [{"kind": k, "name_en": en, "name_bn": bn, "lat": lat, "lon": lon, "rank": i + 1} for i, (k, en, bn, lat, lon) in enumerate(names)]})


def people() -> None:
    for role in auth.ROLES:
        auth.add(role.replace("_", "-"), f"Test {role.split('_')[-1].title()}", role, agency="BWDB", password=os.environ["E2E_PASSWORD"])


FIRST_CHECK = {"sariakandi": "e2e00000-0000-4000-8000-000000000001", "chaktai": "e2e00000-0000-4000-8000-000000000002"}


def first_checks() -> None:
    for region_id in FIRST_CHECK:
        request = {"before": {"collection": S2, "id": f"S2-TEST-{region_id}-old"}, "after": {"collection": S2, "id": f"S2-TEST-{region_id}-new"}}
        analysis.run_analysis_and_persist(FIRST_CHECK[region_id], region_id, main.get_region(region_id), request)


if __name__ == "__main__":
    try:
        threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", ARCHIVE_PORT), Archive).serve_forever, daemon=True).start()
        database.init_db()
        layers()
        people()
        first_checks()
        uvicorn.run(main.app, host="127.0.0.1", port=PORT, log_level="warning")
    finally:
        database.engine.dispose()
        shutil.rmtree(DATA, ignore_errors=True)
