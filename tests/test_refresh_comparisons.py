from __future__ import annotations

import sys
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import refresh_comparisons as rc  # noqa: E402

from canalwatchai import database, settings  # noqa: E402


def scene(day, name=None):
    return {"id": name or day, "datetime": f"{day}T04:30:00+00:00"}


def pick(monkeypatch, scenes, cloudy=(), today=date(2026, 12, 27), last=date(2026, 11, 29)):
    def search(region, collection, start, end, **kw):
        return sorted((s for s in scenes if start <= rc.picture_day(s) <= end), key=lambda s: s["datetime"], reverse=True)

    monkeypatch.setattr(rc.catalog, "search_scenes", search)
    monkeypatch.setattr(rc, "clear_share", lambda region, scene_id: 0.5 if scene_id in cloudy else 1.0)
    out = rc.pick_pair({}, today, last)
    return out if isinstance(out, str) else (out[0]["id"], out[1]["id"])


def test_newest_clear_picture_against_the_same_time_last_year(monkeypatch):
    scenes = [scene(d) for d in ("2025-12-01", "2025-12-14", "2025-12-19", "2025-12-29", "2026-11-29", "2026-12-16", "2026-12-23")]
    assert pick(monkeypatch, scenes) == ("2025-12-19", "2026-12-23")
    assert pick(monkeypatch, scenes, cloudy={"2026-12-23", "2025-12-14"}) == ("2025-12-19", "2026-12-16")


def test_nothing_new_or_no_partner_keeps_the_old_check(monkeypatch):
    assert pick(monkeypatch, [scene("2026-11-29"), scene("2025-11-29")]) == "no newer clear picture"
    assert pick(monkeypatch, [scene("2026-12-23")]) == "no clear picture from a year earlier"
    assert "already" in pick(monkeypatch, [], last=date(2026, 12, 27))


def test_rainy_season_pictures_are_not_used(monkeypatch):
    scenes = [scene("2026-10-28"), scene("2027-06-03"), scene("2026-06-03")]
    assert pick(monkeypatch, scenes, today=date(2026, 11, 2), last=date(2026, 5, 1)) == "no newer clear picture"
    assert pick(monkeypatch, scenes, today=date(2027, 6, 5), last=date(2027, 5, 1)) == "no newer clear picture"


def row(i, day, made_by=rc.MADE_BY):
    return SimpleNamespace(id=i, result_json={"after": {"datetime": f"{day}T04:30:00Z"}, "made_by": made_by})


def test_only_its_own_old_checks_go():
    rows = [row("a", "2027-01-20"), row("b", "2027-01-10"), row("person", "2027-01-05", None), row("c", "2026-12-20"),
            row("case", "2026-12-10"), row("first26", "2026-11-05"), row("d", "2026-02-02"), row("first25", "2025-11-20")]
    assert [r.id for r in rc.old_automatic(rows, {"case"})] == ["c", "d"]


def test_clean_up_deletes_row_and_file_but_not_a_persons_check():
    database.init_db()
    settings.RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    base = {"region_id": "teesta_dalia", "module": "charlife", "mode": "x", "before_collection": rc.S2, "before_item": "b",
            "after_collection": rc.S2, "after_item": "a", "geojson": None, "before_raster": None, "created_at": "2026-12-01T00:00:00+00:00"}
    ids = {"rc-new": ("2027-02-20", rc.MADE_BY), "rc-new2": ("2027-02-10", rc.MADE_BY), "rc-old": ("2027-01-20", rc.MADE_BY),
           "rc-first": ("2026-11-20", rc.MADE_BY), "rc-person": ("2027-01-19", None)}
    a = database.analyses
    try:
        with database.engine.begin() as conn:
            for i, (day, by) in ids.items():
                conn.execute(a.insert().values(id=i, after_raster=f"{i}.tif", result_json=row(i, day, by).result_json, **base))
                (settings.RESULTS_DIR / f"{i}.tif").write_bytes(b"x")
        assert rc.clean_up("teesta_dalia") == 1
        left = {r.id for r in rc.saved_checks("teesta_dalia")}
        assert left & set(ids) == set(ids) - {"rc-old"}
        assert {i for i in ids if (settings.RESULTS_DIR / f"{i}.tif").is_file()} == set(ids) - {"rc-old"}
    finally:
        with database.engine.begin() as conn:
            conn.execute(a.delete().where(a.c.id.in_(list(ids))))
        for i in ids:
            (settings.RESULTS_DIR / f"{i}.tif").unlink(missing_ok=True)


@pytest.mark.parametrize("month,expected", [(7, "not_due"), (12, "would_run")])
def test_weekly_step_season(month, expected):
    import yearly_refresh as yr
    assert yr.step_compare(date(2026, month, 5), False, True)["status"] == expected
    assert list(yr.STEPS).index("backup") < list(yr.STEPS).index("compare") < list(yr.STEPS).index("scoring")
