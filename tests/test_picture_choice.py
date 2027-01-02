"""A scan must compare the same season a year apart, with pictures that show the place."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from canalwatchai import analysis, catalog, sar_fusion

PLACE = {"id": "x", "bbox": [90.50, 23.61, 90.52, 23.63], "center": [23.62, 90.51]}
WIDE, CORNER = [89.9, 23.0, 91.0, 24.0], [90.51, 23.0, 91.6, 24.0]
TODAY = date(2026, 12, 31)


def scene(kind, day, clear=1.0, bbox=WIDE, hour=4):
    return {"id": f"{kind}-{day}-{hour}-{clear}", "datetime": datetime(day.year, day.month, day.day, hour, 30, tzinfo=timezone.utc).isoformat(), "bbox": bbox, "clear": clear}


@pytest.fixture
def archive(monkeypatch):
    pictures = {"sentinel-2-l2a": [], "sentinel-1-rtc": []}

    def search(region, collection, start, end, limit=20, max_cloud=80):
        found = [s for s in pictures[collection] if start.isoformat() <= s["datetime"][:10] <= end.isoformat()]
        return sorted(found, key=lambda s: s["datetime"], reverse=True)[:limit]
    monkeypatch.setattr(catalog, "search_scenes", search)
    monkeypatch.setattr(catalog, "get_item", lambda collection, scene_id: next(s for s in pictures[collection] if s["id"] == scene_id))
    monkeypatch.setattr(analysis, "make_grid", lambda region: {})
    monkeypatch.setattr(analysis, "clear_share", lambda item, grid: item["clear"])
    return pictures


def days(picked):
    return tuple(date.fromisoformat(picked["scenes_summary"][k]["datetime"][:10]) for k in ("before", "after"))


def test_photos_are_a_year_apart_and_show_the_place(archive):
    for back in range(0, 420, 2):  # so many pictures that the newest 40 reach back only 80 days
        day = TODAY - timedelta(days=back)
        archive["sentinel-2-l2a"].append(scene("s2", day, clear=0.1 if back in (0, 366) else 1.0))
    before, after = days(sar_fusion.find_auto_fusion_scenes(PLACE, mode="optical", end_date=TODAY))
    assert after == TODAY - timedelta(days=2)  # the newest one hardly shows the place
    assert 360 <= (after - before).days <= 370


def test_another_season_is_refused_instead_of_compared(archive):
    archive["sentinel-2-l2a"] += [scene("s2", TODAY), scene("s2", date(2026, 10, 7)), scene("s2", date(2026, 7, 1))]
    with pytest.raises(ValueError, match="same season"):
        sar_fusion.find_auto_fusion_scenes(PLACE, mode="optical", end_date=TODAY)


def test_radar_keeps_the_same_track_and_covers_the_place(archive):
    after = TODAY - timedelta(days=1)
    archive["sentinel-1-rtc"] += [scene("s1", TODAY, bbox=CORNER), scene("s1", after, hour=23), scene("s1", after - timedelta(days=358), hour=12),
                                  scene("s1", after - timedelta(days=372), hour=23)]
    picked = sar_fusion.find_auto_fusion_scenes(PLACE, mode="fusion", end_date=TODAY)  # no photos at all: radar steps in
    assert picked["resolved_mode"] == "sar_cloud_fallback" and days(picked) == (after - timedelta(days=372), after)


def test_photo_and_radar_together(archive):
    old = TODAY - timedelta(days=365)
    archive["sentinel-2-l2a"] += [scene("s2", TODAY), scene("s2", old)]
    archive["sentinel-1-rtc"] += [scene("s1", TODAY - timedelta(days=3), hour=23), scene("s1", old + timedelta(days=1), hour=12), scene("s1", old + timedelta(days=2), hour=23)]
    picked = sar_fusion.find_auto_fusion_scenes(PLACE, end_date=TODAY)
    assert picked["resolved_mode"] == "optical_sar_fusion"
    assert picked["request_data"]["sar_before"]["id"].startswith(f"s1-{old + timedelta(days=2)}-23")


def test_a_short_date_range_is_respected(archive):
    archive["sentinel-2-l2a"] += [scene("s2", TODAY - timedelta(days=b)) for b in range(0, 400, 5)]
    before, after = days(sar_fusion.find_auto_fusion_scenes(PLACE, mode="optical", start_date=date(2026, 11, 1), end_date=TODAY))
    assert date(2026, 11, 1) <= before < date(2026, 11, 8) and after == TODAY


def test_recent_radar_is_better_than_an_old_photo(archive):
    spring = TODAY - timedelta(days=130)
    archive["sentinel-2-l2a"] += [scene("s2", spring), scene("s2", spring - timedelta(days=365))]
    archive["sentinel-1-rtc"] += [scene("s1", TODAY), scene("s1", TODAY - timedelta(days=360))]
    assert days(sar_fusion.find_auto_fusion_scenes(PLACE, end_date=TODAY))[1] == TODAY
    assert days(sar_fusion.find_auto_fusion_scenes(PLACE, mode="optical", end_date=TODAY))[1] == spring


def test_suggested_pair_for_choosing_by_hand(client, archive):
    now = date.today()
    archive["sentinel-2-l2a"] += [scene("s2", now, clear=0.02), scene("s2", now - timedelta(days=3)), scene("s2", now - timedelta(days=370))]
    ask = {"region_id": "chaktai", "collection": "sentinel-2-l2a", "start": str(now - timedelta(days=400)), "end": str(now)}
    for s in archive["sentinel-2-l2a"]:
        s["bbox"] = WIDE
    got = client.get("/api/v1/scenes/suggested-pair", params=ask).json()
    assert got["after"]["datetime"][:10] == str(now - timedelta(days=3)) and got["before"]["datetime"][:10] == str(now - timedelta(days=370))
    archive["sentinel-2-l2a"].clear()
    assert client.get("/api/v1/scenes/suggested-pair", params=ask).json() == {"before": None, "after": None}
    assert client.get("/api/v1/scenes/suggested-pair", params={**ask, "start": "2099-01-01"}).status_code == 422


def test_a_picture_server_that_stops_answering_has_a_time_limit():
    import os

    from rasterio.errors import RasterioIOError
    assert int(os.environ["GDAL_HTTP_LOW_SPEED_TIME"]) <= 60 and int(os.environ["GDAL_HTTP_CONNECTTIMEOUT"]) <= 60
    assert "https" not in analysis.job_error(RasterioIOError("https://host/x.tif?sig=secret"))
    assert analysis.job_error(ValueError("why")) == "ValueError: why"


def test_reversed_dates_are_named_as_the_problem():
    with pytest.raises(ValueError, match="start date must be on or before"):
        sar_fusion.find_auto_fusion_scenes(PLACE, start_date=date(2026, 12, 1), end_date=date(2026, 1, 1))
