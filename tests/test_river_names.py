"""A scan is named after the water at the spot, not after the largest water whose outer limits touch the box."""
from __future__ import annotations

import json
import sqlite3

import pytest

from canalwatchai import anywhere_scan, basemap, exposure

LAT, LON = 24.0, 90.0


def line(*points):
    return {"type": "LineString", "coordinates": [[LON + x, LAT + y] for x, y in points]}


def area(x0, y0, x1, y1):
    ring = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
    return {"type": "Polygon", "coordinates": [[[LON + x, LAT + y] for x, y in ring]]}


@pytest.fixture
def waters(monkeypatch, tmp_path):
    path = tmp_path / "w.sqlite"
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE waterways (id INTEGER PRIMARY KEY, name, name_bn, wtype, area_km2, length_km, geojson)")
    conn.execute("CREATE VIRTUAL TABLE waterways_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat)")
    monkeypatch.setattr(basemap, "OSM_WATERWAYS_SQLITE", path)

    def add(name, kind, shape, km2=0.0):
        points = shape["coordinates"] if shape["type"] == "LineString" else shape["coordinates"][0]
        xs, ys = [p[0] for p in points], [p[1] for p in points]
        cur = conn.execute("INSERT INTO waterways (name, name_bn, wtype, area_km2, length_km, geojson) VALUES (?, '', ?, ?, 0, ?)",
                           (name, kind, km2, json.dumps(shape)))
        conn.execute("INSERT INTO waterways_rtree VALUES (?,?,?,?,?)", (cur.lastrowid, min(xs), max(xs), min(ys), max(ys)))
        conn.commit()
    yield add
    conn.close()


def names():
    found = exposure.waterways_near(*anywhere_scan.make_bbox_from_radius(LAT, LON, 2.5), LAT, LON)
    return [w["name"] for w in found if w["near"]]


def test_river_beats_bigger_lake_and_water_that_only_touches_the_box_limits(waters):
    waters("Big Lake", "lake", area(0.015, 0.015, 0.02, 0.02), 50)
    waters("Far River", "river", line((-0.3, 0), (0, 0.3)))  # its outer limits hold the spot, the river itself is 23 km away
    waters("Right River", "river", line((-0.3, 0.01), (0.3, 0.01)))
    assert names() == ["Right River"]


def test_wide_river_counts_from_its_edge(waters):
    waters("", "riverbank", area(-0.3, 0.004, 0.3, 0.04), 200)
    waters("Wide River", "river", line((-0.3, 0.02), (0.3, 0.02)))
    waters("Small River", "river", line((-0.3, -0.01), (0.3, -0.01)))
    found = exposure.waterways_near(*anywhere_scan.make_bbox_from_radius(LAT, LON, 2.5), LAT, LON)
    assert found[0]["name"] == "Wide River" and found[0]["area_km2"] == 200


def test_name_is_looked_up_outside_the_box_for_a_very_wide_river(waters):
    waters("", "riverbank", area(-0.15, -0.2, 0.15, 0.2), 300)
    waters("Side Khal", "river", line((0.14, 0.03), (0.3, 0.03)))
    waters("Great River", "river", line((0.1, -0.2), (0.1, 0.2)))
    assert names() == ["Great River"]


def test_pond_only_when_the_spot_is_at_it(waters):
    waters("Near Pond", "pond", area(0.01, 0.01, 0.011, 0.011))
    assert names() == []
    waters("Clicked Pond", "pond", area(-0.001, -0.001, 0.001, 0.001))
    assert names() == ["Clicked Pond"]


def test_small_river_further_away_does_not_give_its_name_to_the_wide_one(waters):
    waters("", "riverbank", area(-0.3, 0.003, 0.3, 0.06), 150)
    waters("Small River", "river", line((-0.3, -0.015), (0.3, -0.015)))
    waters("Great River", "river", line((-0.3, 0.04), (0.3, 0.04)))  # its middle line is outside the box
    assert names() == ["Great River", "Small River"]
