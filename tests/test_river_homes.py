"""Homes and people near a riverbank: what is counted, what is left out, and the order of places to visit."""
import json
import sys
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import rasterio
from rasterio.transform import from_origin

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import river_homes  # noqa: E402
from canalwatchai import assistant, exposure  # noqa: E402

CELL = 0.001


def homes(tmp_path):
    lon = [90.0015, 90.0025, 90.0035, 90.0045, 90.0055, 90.0065]
    t = pa.table({"lon": lon, "lat": [23.9985] * 6, "area_m2": pa.array([40, 40, 40, 40, 5, 40], pa.float32()),
                  "confidence": pa.array([0.9, 0.5, None, None, 0.9, 0.9], pa.float32()),
                  "source": ["google", "google", "microsoft", "osm", "google", "google"]})
    pq.write_table(t.replace_schema_metadata({"boxes": json.dumps([[90, 23.99, 90.02, 24]])}), tmp_path / "b.parquet")
    with rasterio.open(tmp_path / "p.tif", "w", driver="GTiff", width=20, height=10, count=1, dtype="float32", crs="EPSG:4326",
                       transform=from_origin(90, 24, CELL, CELL), nodata=-99999) as dst:
        dst.write(np.full((1, 10, 20), 2, np.float32))
    return river_homes.RiverHomes(tmp_path / "b.parquet", tmp_path / "p.tif")


def strip(w, e):
    return {"type": "Polygon", "coordinates": [[[w, 23.997], [e, 23.997], [e, 24], [w, 24], [w, 23.997]]]}


def test_sure_buildings_on_land_are_counted(tmp_path):
    mask = np.ones((10, 20), np.uint8)
    mask[:, 6] = 2  # the last building is in the river now
    got = homes(tmp_path).count(strip(90.0, 90.01), mask, from_origin(90, 24, CELL, CELL), "EPSG:4326")
    # unsure, tiny and drowned ones are out; those without a score (Microsoft, OpenStreetMap) stay in
    assert got["buildings"] == 3
    assert got["people_low"] == 13 and got["people_high"] == 60  # 3 x 4.3, and 30 squares x 2


def test_outside_the_download_is_unknown_not_zero(tmp_path):
    assert homes(tmp_path).count(strip(90.015, 90.03), np.ones((10, 20), np.uint8), from_origin(90, 24, CELL, CELL), "EPSG:4326") is None


def test_places_to_visit_weigh_chance_and_people():
    def f(lon, chance, people, level="high"):
        return {"geometry": {"coordinates": [[lon, 24], [lon, 24.002]]},
                "properties": {"p_retreat_gt50m_pct": chance, "people_low": people, "people_high": people, "level": level}}
    feats = [f(90.0, 60, 5), f(90.1, 30, 400), f(90.1005, 30, 390), f(90.2, 9, 9000, "low"), f(90.3, 50, 0)]
    river_homes.add_visit_order(feats, exposure._haversine_m)
    assert [x["properties"].get("visit_rank") for x in feats] == [2, 1, None, None, None]


def test_the_chat_rounds_like_the_map():
    assert [assistant._about(n) for n in (None, 3, 43, 306, 1135)] == [None, 0, 40, 300, 1100]
