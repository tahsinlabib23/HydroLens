"""Places added by a scan can have the same map layers as the built-in ones."""
import json

from canalwatchai import database, osm_wetland_context


def test_layers_load_for_a_place_added_by_a_scan(tmp_path, monkeypatch):
    monkeypatch.setattr(osm_wetland_context, "WETLANDS_DIR", tmp_path / "WETLANDS_DIR")
    (tmp_path / "WETLANDS_DIR").mkdir()
    assert osm_wetland_context.load_geojson("bd_test_river") is None
    assert osm_wetland_context.summarize_region("bd_test_river")["status"] == "unknown_region"
    meta = {
        "source_name": osm_wetland_context.SOURCE_NAME,
        "source_license": osm_wetland_context.SOURCE_LICENSE,
        "source_pbf_sha256": "x",
    }
    (tmp_path / "WETLANDS_DIR" / "bd_test_river.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "metadata": meta, "features": []})
    )
    (tmp_path / "WETLANDS_DIR" / "bd_test_river.summary.json").write_text(json.dumps({"source_archive_sha256": "x"}))
    assert osm_wetland_context.load_geojson("bd_test_river")["features"] == []
    assert osm_wetland_context.summarize_region("bd_test_river")["status"].startswith("no_")


def test_watched_places_leave_out_training_sites():
    database.init_db()
    r = database.regions
    base = {c.name: None for c in r.columns}
    with database.engine.begin() as conn:
        one = dict(conn.execute(r.select().limit(1)).first()._mapping)
        conn.execute(r.insert().values(**{**base, **one, "id": "t_scan", "aoi_source": "click_anywhere_nationwide_scan"}))
        conn.execute(r.insert().values(**{**base, **one, "id": "t_train", "aoi_source": database.TRAINING_AOI_SOURCE}))
    try:
        places = database.watched_places()
        assert "t_scan" in places and "t_train" not in places
    finally:
        with database.engine.begin() as conn:
            conn.execute(r.delete().where(r.c.id.in_(["t_scan", "t_train"])))
