"""Plain tables of what the site shows, for other programs: CSV and GeoJSON, by district and river. Nothing private is in them."""
from __future__ import annotations

import csv
import io
import json
from collections import defaultdict
from typing import Any

from sqlalchemy import select

from . import areas, bangla_names, cases, database

KINDS = ("banks", "ponds", "places", "reports")
SOURCES = ("HydroLens. Uses modified Copernicus Sentinel data, OpenStreetMap contributors (ODbL 1.0), WorldPop (CC BY 4.0) and "
           "geoBoundaries (CC BY 3.0 IGO). Early warnings from satellites, not official warnings: check on the ground.")


def _where(union: str | None) -> dict[str, Any]:
    area = areas.get(union) if union else None
    steps = [area, *areas.parents(area)] if area else []
    out: dict[str, Any] = {"district_id": ".".join(union.split(".")[:2]) if area else None}
    for kind in ("union", "upazila", "district"):
        names = next((areas.names(a) for a in steps if a["kind"] == kind), {})
        out[kind], out[f"{kind}_bn"] = names.get("name"), names.get("name_bn")
    return out


def _banks() -> list[dict[str, Any]]:
    keys = {"river": "river", "side": "bank", "risk": "level", "chance_over_50m_pct": "p_retreat_gt50m_pct", "people_near_from": "people_low",
            "people_near_to": "people_high", "schools_near": "schools_in_band", "newest_picture": "last_year"}
    return [{"code": s["code"], **_where(s["union"]), **{k: s["p"].get(v) for k, v in keys.items()}, "lat": s["lat"], "lon": s["lon"],
             "geometry": s["geometry"]} for s in areas.spots() if s["kind"] == "bank"]


def _ponds() -> list[dict[str, Any]]:
    keys = {"warning": "tier", "last_check": "recheck_status", "area_m2": "area_m2", "picture_before": "before", "picture_after": "after"}
    return [{"code": s["code"], **_where(s["union"]), **{k: s["p"].get(v) for k, v in keys.items()}, "lat": s["lat"], "lon": s["lon"]}
            for s in areas.spots() if s["kind"] == "pond"]


def _places() -> list[dict[str, Any]]:
    out = []
    for r in database.watched_places().values():
        west, south, east, north = r["bbox"]
        lat, lon = round((south + north) / 2, 5), round((west + east) / 2, 5)
        out.append({"id": r["id"], "name": r["label"], "name_bn": bangla_names.to_bangla(r["label"]), "watched_for": "canals and ponds"
                    if r["module"] == "canalwatch" else "riverbanks", **_where(areas.union_at(lat, lon)), "lat": lat, "lon": lon})
    return out


def _reports() -> list[dict[str, Any]]:
    """Reports an official has checked: type, day and place. The note, photo and name are left out."""
    o, listed = database.observations, database.watched_places()
    with database.engine.connect() as conn:
        rows = conn.execute(select(o.c.id, o.c.region_id, o.c.category, o.c.observed_at, o.c.created_at, o.c.geometry_json)
                            .where(o.c.status == "field_verified").order_by(o.c.created_at)).all()
    out = []
    for r in rows:
        place = listed.get(r.region_id)
        if place is None:
            continue
        point = (r.geometry_json or {}).get("coordinates") if (r.geometry_json or {}).get("type") == "Point" else None
        lon, lat = point[:2] if point else (None, None)
        west, south, east, north = place["bbox"]
        out.append({"code": r.id[:8].upper(), "type": r.category, "seen_on": (r.observed_at or r.created_at)[:10], "place": place["label"],
                    **_where(areas.union_at(lat, lon) if point else areas.union_at((south + north) / 2, (west + east) / 2)), "lat": lat, "lon": lon})
    return out


def rows(kind: str, district: str | None = None, river: str | None = None) -> list[dict[str, Any]]:
    found = {"banks": _banks, "ponds": _ponds, "places": _places, "reports": _reports}[kind]()
    return [r for r in found if (not district or r["district_id"] == district) and (not river or r.get("river") == river)]


def as_csv(table: list[dict[str, Any]]) -> bytes:
    def safe(v: Any) -> Any:  # a text that a spreadsheet would run as a formula
        return f"'{v}" if isinstance(v, str) and v[:1] in "=+-@\t\r" and v else v
    out = io.StringIO()
    columns = [c for c in (table[0] if table else {"code": 0}) if c != "geometry"]
    writer = csv.writer(out, lineterminator="\r\n")
    writer.writerow(columns)
    writer.writerows([safe(r[c]) for c in columns] for r in table)
    return out.getvalue().encode("utf-8-sig")  # Excel needs the mark to show Bangla


def as_geojson(table: list[dict[str, Any]]) -> bytes:
    features = [{"type": "Feature", "properties": {k: v for k, v in r.items() if k != "geometry"},
                 "geometry": r.get("geometry") or ({"type": "Point", "coordinates": [r["lon"], r["lat"]]} if r["lat"] is not None else None)}
                for r in table]
    return json.dumps({"type": "FeatureCollection", "sources": SOURCES, "features": features}, ensure_ascii=False, separators=(",", ":")).encode()


def overview() -> dict[str, Any]:
    tables = {k: rows(k) for k in KINDS}
    districts = {r["district_id"]: {"id": r["district_id"], "name": r["district"], "name_bn": r["district_bn"]}
                 for t in tables.values() for r in t if r["district_id"]}
    return {"counts": {k: len(t) for k, t in tables.items()}, "districts": sorted(districts.values(), key=lambda d: d["name"]),
            "rivers": [{"id": x, "name": x.title(), "name_bn": bangla_names.to_bangla(x) or x} for x in
                       sorted({r["river"] for r in tables["banks"] if r["river"]})], "sources": SOURCES}


def public_summary() -> dict[str, Any]:
    """How many reports came in and what became of them. Numbers only."""
    o, c, listed = database.observations, database.encroachment_cases, database.watched_places()
    with database.engine.connect() as conn:
        reports = conn.execute(select(o.c.region_id, o.c.status).where(o.c.status != "duplicate")).all()
        opened = conn.execute(select(c.c.region_id, c.c.status, c.c.assigned_agency)).all()
    empty = lambda: {"reports": 0, "checked": 0, "cases": 0, "working": 0, "resolved": 0, "false_alarm": 0}  # noqa: E731
    by_district: dict[str, dict[str, int]] = defaultdict(empty)
    by_agency: dict[str, dict[str, int]] = defaultdict(empty)
    for r in reports:
        if r.region_id in listed:
            row = by_district[listed[r.region_id]["district"]]
            row["reports"] += 1
            row["checked"] += r.status != "pending_review"
    for r in opened:
        if r.region_id in listed:
            for row in (by_district[listed[r.region_id]["district"]], by_agency[r.assigned_agency]):
                row["cases"] += 1
                row["working" if r.status in cases.ACTIVE else r.status] += 1
    return {"districts": [{"name": k, "name_bn": bangla_names.to_bangla(k) or k, **v} for k, v in sorted(by_district.items())],
            "agencies": [{"name": k, **{x: v[x] for x in ("cases", "working", "resolved", "false_alarm")}} for k, v in sorted(by_agency.items())]}
