"""Places added by a scan get their mapped rivers and canals from the national file."""
import json
import sqlite3

from canalwatchai import basemap


def test_lines_are_cut_to_the_place(tmp_path, monkeypatch):
    path = tmp_path / "waterways.sqlite"
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE waterways (id INTEGER PRIMARY KEY, geom_kind, wtype, name, name_bn, area_km2, length_km, min_zoom, geojson)")
    con.execute("CREATE VIRTUAL TABLE waterways_rtree USING rtree(id, min_lon, max_lon, min_lat, max_lat)")
    line = {"type": "LineString", "coordinates": [[89.0, 24.05], [90.0, 24.05]]}
    pond = {"type": "Polygon", "coordinates": [[[89.5, 24.0], [89.6, 24.0], [89.6, 24.1], [89.5, 24.0]]]}
    for i, kind, wtype, geometry in ((1, "line", "canal", line), (2, "poly", "pond", pond)):
        con.execute("INSERT INTO waterways VALUES (?,?,?,?,?,0,1,8,?)", (i, kind, wtype, "Test Khal", "", json.dumps(geometry)))
        con.execute("INSERT INTO waterways_rtree VALUES (?,89.0,90.0,24.0,24.1)", (i,))
    con.commit()
    con.close()
    monkeypatch.setattr(basemap, "OSM_WATERWAYS_SQLITE", path)
    out = basemap.waterway_lines([89.4, 24.0, 89.6, 24.1])
    assert [f["properties"] for f in out["features"]] == [{"waterway": "canal", "name_en": "Test Khal", "name": "Test Khal"}]
    xs = [x for x, _ in out["features"][0]["geometry"]["coordinates"]]
    assert (min(xs), max(xs)) == (89.4, 89.6)


def test_no_national_file(tmp_path, monkeypatch):
    monkeypatch.setattr(basemap, "OSM_WATERWAYS_SQLITE", tmp_path / "missing.sqlite")
    assert basemap.waterway_lines([89.4, 24.0, 89.6, 24.1]) is None
