from __future__ import annotations

import export_report_labels as erl


def _obs(i, category, status="field_verified", acc=10.0, geom=True):
    return {"id": f"{i:08d}-x", "region_id": "ramchandrapur", "category": category, "status": status, "accuracy_m": acc,
            "geometry_json": {"type": "Point", "coordinates": [90.36, 23.76]} if geom else None,
            "reporter": "r", "observed_at": "2026-11-20", "created_at": "2026-11-20"}


def test_only_verified_precise_reports_become_labels():
    rows = [_obs(1, "bare_fill"), _obs(2, "built_surface"), _obs(3, "vegetation_covered_waterway"),
            _obs(4, "bare_fill", status="pending_review"), _obs(5, "bare_fill", acc=80.0), _obs(6, "bare_fill", geom=False),
            _obs(7, "bank_erosion"), _obs(8, "flood_condition")]
    canal, erosion, dropped = erl.usable_points(rows)
    assert [c["label"] for c in canal] == ["filled", "filled", "choked"]
    assert len(erosion) == 1
    assert dropped["not field_verified"] == 1 and dropped["no GPS point"] == 1
    assert sum(v for k, v in dropped.items() if k.startswith("GPS accuracy")) == 1
    assert dropped["category flood_condition not used"] == 1


def test_case_summary_counts_by_site():
    out = erl.case_summary([{"region_id": "a", "status": "resolved"}, {"region_id": "a", "status": "false_alarm"},
                            {"region_id": "b", "status": None}])
    assert out == {"a": {"resolved": 1, "false_alarm": 1}, "b": {"open": 1}}
