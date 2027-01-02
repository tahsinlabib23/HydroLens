"""Unions, upazilas and districts: what the satellites warn of in each, and which spots to visit first.

An area id is the GADM number without its ends: "1.1" a district, "1.1.1" an upazila, "1.1.1.1" a union. A watched place
is "place:<id>". Every warning (a high-risk stretch of riverbank, a flagged pond) belongs to the union around it, or to the
nearest one: new chars and wide rivers are missing from the boundary file, which is old and rough.
"""
from __future__ import annotations

import difflib
import hashlib
import json
import math
import re
import unicodedata
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from typing import Any

from shapely.geometry import Point, shape

from . import anywhere_scan, bangla_names, basemap, database, place_summary, real_erosion, settings

KINDS = ("bank", "pond")
GAP_M = {"bank": 1000.0, "pond": 150.0}  # spots to visit are at least this far apart, or ten of them are one place
PLACE = "place:"
_LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # no 0/O or 1/I: the codes are copied by hand from paper
CHANGES_PATH = settings.DATA_DIR / "reference" / "bank_risk" / "bank_changes.json"  # scripts/build_bank_changes.py


def _key(text: str) -> str:
    """Letters and digits only, for comparing names."""
    text = unicodedata.normalize("NFC", text or "").lower()
    return re.sub(r"[^a-z0-9\u0980-\u09ff]", "", text)


def _metres(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    return math.hypot((a_lat - b_lat) * 110_900, (a_lon - b_lon) * 111_320 * math.cos(math.radians((a_lat + b_lat) / 2)))


# ---------------------------------------------------------------- names and boundaries

def _stamp(path: Path) -> float:
    return path.stat().st_mtime if path.is_file() else 0.0


@lru_cache(maxsize=1)
def _index(path: Path, changed: float) -> dict[str, Any]:
    if not changed:
        return {"areas": {}, "unions": [], "tree": None}
    tree, props = anywhere_scan._unions(path, changed)
    labels: dict[str, dict[str, list[dict[str, Any]]]] = {k: defaultdict(list) for k in ("district", "upazila", "union")}
    for lab in basemap.load_place_labels().get("labels", []):
        if lab.get("kind") in labels and lab.get("name_bn"):
            labels[lab["kind"]][_key(lab["name_en"])].append(lab)

    def bangla(kind: str, name: str, lat: float, lon: float, within_m: float) -> str | None:
        near = min(labels[kind].get(_key(name), []), key=lambda p: _metres(lat, lon, p["lat"], p["lon"]), default=None)
        return near["name_bn"] if near and _metres(lat, lon, near["lat"], near["lon"]) < within_m else None

    areas: dict[str, dict[str, Any]] = {}
    unions: list[str] = []
    parts: dict[str, list[int]] = defaultdict(list)
    for i, p in enumerate(props):
        full = re.sub(r"_\d+$", "", p["GID_4"]).removeprefix("BGD.")
        unions.append(full)
        for depth in (2, 3, 4):
            parts[".".join(full.split(".")[:depth])].append(i)
    for area_id, members in parts.items():
        depth = area_id.count(".") + 1
        kind = {2: "district", 3: "upazila", 4: "union"}[depth]
        p = props[members[0]]
        old = p[f"NAME_{depth}"]
        name = anywhere_scan.DISTRICT_NOW.get(old, old) if kind == "district" else old.replace("'S ", "'s ")
        boxes = [tree.geometries[i].bounds for i in members]
        bbox = [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)]
        lat, lon = (bbox[1] + bbox[3]) / 2, (bbox[0] + bbox[2]) / 2
        areas[area_id] = {"id": area_id, "kind": kind, "name": name, "old_name": old if old != name else None,
                          "name_bn": bangla(kind, name, lat, lon, {"district": 9e9, "upazila": 40_000, "union": 12_000}[kind]),
                          "parent": ".".join(area_id.split(".")[:-1]) if depth > 2 else None,
                          "bbox": [round(v, 5) for v in bbox], "lat": round(lat, 5), "lon": round(lon, 5)}
    return {"areas": areas, "unions": unions, "tree": tree}


def index() -> dict[str, Any]:
    path = anywhere_scan.UNION_BOUNDS
    return _index(path, _stamp(path))


def union_at(lat: float, lon: float) -> str | None:
    """The union a point is in, or the nearest one. None without the boundary file."""
    idx = index()
    if idx["tree"] is None:
        return None
    spot = Point(lon, lat)
    found = idx["tree"].query(spot, predicate="within")
    return idx["unions"][int(found[0] if len(found) else idx["tree"].nearest(spot))]


def _place_area(region: dict[str, Any]) -> dict[str, Any]:
    west, south, east, north = region["bbox"]
    return {"id": PLACE + region["id"], "kind": "place", "name": region["label"],
            "name_bn": bangla_names.to_bangla(region["label"]), "parent": None, "district": region.get("district"),
            "bbox": region["bbox"], "lat": round((south + north) / 2, 5), "lon": round((west + east) / 2, 5),
            "module": region["module"]}


def get(area_id: str) -> dict[str, Any] | None:
    if area_id.startswith(PLACE):
        region = database.watched_places().get(area_id.removeprefix(PLACE))
        return _place_area(region) if region else None
    return index()["areas"].get(area_id)


def parents(area: dict[str, Any]) -> list[dict[str, Any]]:
    """Upazila, then district."""
    out, up = [], area.get("parent")
    while up:
        above = index()["areas"][up]
        out.append(above)
        up = above["parent"]
    return out


def names(area: dict[str, Any]) -> dict[str, str]:
    """'Kazipur, Sirajganj' in both languages; a name without known Bangla stays in English."""
    chain = [area, *parents(area)]
    en, bn = [a["name"] for a in chain], [a["name_bn"] or a["name"] for a in chain]
    if area["kind"] == "place" and area.get("district"):
        en.append(area["district"])
        bn.append(bangla_names.to_bangla(area["district"]) or area["district"])
    return {"name": en[0], "name_bn": bn[0], "within": ", ".join(en[1:]), "within_bn": ", ".join(bn[1:])}


def search(text: str, limit: int = 12) -> list[dict[str, Any]]:
    """Areas whose English or Bangla name fits, the closest first; close spellings when nothing fits."""
    wanted = _key(text)
    if len(wanted) < 2:
        return []
    areas = index()["areas"].values()
    order = {"union": 0, "upazila": 1, "district": 2}
    counts = warning_counts()

    def fit(a: dict[str, Any]) -> int | None:
        own = [_key(n) for n in (a["name"], a["old_name"], a["name_bn"]) if n]
        if wanted in own:
            return 0
        if any(k.startswith(wanted) for k in own):
            return 1
        return 2 if len(wanted) > 2 and any(wanted in k for k in own) else None

    found = [(fit(a), a) for a in areas]
    found = [(f, a) for f, a in found if f is not None]
    if not found:
        by_name = defaultdict(list)
        for a in areas:
            for n in (a["name"], a["name_bn"]):
                if n:
                    by_name[_key(n)].append(a)
        close = difflib.get_close_matches(wanted, by_name, n=limit, cutoff=0.75)
        found = [(3 + i, a) for i, n in enumerate(close) for a in by_name[n]]
    found.sort(key=lambda x: (x[0], -order[x[1]["kind"]], not counts.get(x[1]["id"]), x[1]["name"], x[1]["id"]))
    return [brief(a) for _, a in found[:limit]]


def brief(area: dict[str, Any]) -> dict[str, Any]:
    return {"id": area["id"], "kind": area["kind"], **names(area), "warnings": warning_counts().get(area["id"], 0)}


# ---------------------------------------------------------------- warnings

def _code(kind: str, *what: Any) -> str:
    n = int.from_bytes(hashlib.sha256("|".join(map(str, what)).encode()).digest()[:5], "big")
    out = ""
    for _ in range(6):
        n, k = divmod(n, len(_LETTERS))
        out += _LETTERS[k]
    return f"{kind[0].upper()}-{out}"


def clean_code(text: str) -> str:
    """'b 7k3pqx' as written by hand -> 'B-7K3PQX'."""
    plain = re.sub(r"[^A-Z0-9]", "", text.upper())
    return f"{plain[:1]}-{plain[1:]}"


def _ponds_dir() -> Path:
    return settings.DATA_DIR / "research" / "pond_loss"


@lru_cache(maxsize=1)
def _spots(_bounds: float, _banks: float, _ponds: tuple[tuple[str, float], ...]) -> list[dict[str, Any]]:
    out = []
    for f in (real_erosion.load_bank_risk() or {}).get("features", []):
        p = f["properties"]
        if p.get("p_retreat_gt50m_pct") is None:
            continue
        mid = place_summary._middle(f["geometry"])
        out.append({"kind": "bank", "code": _code("bank", p["site"], p["bank"], mid["lat"], mid["lon"]), **mid,
                    "site": p["site"], "union": union_at(**mid), "p": p, "geometry": f["geometry"]})
    for site, _ in _ponds:
        layer = json.loads((_ponds_dir() / f"{site}.geojson").read_text(encoding="utf-8"))
        meta = layer.get("meta") or {}
        for f in layer.get("features", []):
            at = shape(f["geometry"]).representative_point()
            lat, lon = round(at.y, 5), round(at.x, 5)
            out.append({"kind": "pond", "code": _code("pond", site, lat, lon), "lat": lat, "lon": lon, "site": site,
                        "union": union_at(lat, lon), "p": f["properties"], "meta": meta})
    return out


def spots() -> list[dict[str, Any]]:
    """Every scored stretch of riverbank, and every flagged pond in the places listed for everyone."""
    ponds = tuple((site, _stamp(_ponds_dir() / f"{site}.geojson")) for site, r in sorted(database.watched_places().items())
                  if r["module"] == "canalwatch")
    return _spots(_stamp(anywhere_scan.UNION_BOUNDS), _stamp(real_erosion.BANK_RISK_PATH), tuple(x for x in ponds if x[1]))


def by_code(code: str) -> dict[str, Any] | None:
    return next((s for s in spots() if s["code"] == clean_code(code)), None)


def is_warning(s: dict[str, Any]) -> bool:
    if s["kind"] == "bank":
        return s["p"]["level"] in place_summary.LEVELS[2:]
    return s["p"].get("recheck_status") != "water_back"


def _in(area: dict[str, Any], s: dict[str, Any]) -> bool:
    if area["kind"] == "place":
        return PLACE + s["site"] == area["id"]
    return bool(s["union"]) and (s["union"] + ".").startswith(area["id"] + ".")


def in_area(area: dict[str, Any], kind: str | None = None) -> list[dict[str, Any]]:
    return [s for s in spots() if (kind is None or s["kind"] == kind) and _in(area, s)]


def warning_counts() -> dict[str, int]:
    """Warnings per union, upazila and district."""
    out: dict[str, int] = defaultdict(int)
    for s in spots():
        if s["union"] and is_warning(s):
            steps = s["union"].split(".")
            for depth in (2, 3, 4):
                out[".".join(steps[:depth])] += 1
    return out


def _urgency(s: dict[str, Any]) -> tuple[float, ...]:
    p = s["p"]
    if s["kind"] == "bank":  # chance x people, as in river_homes.add_visit_order; empty banks after those with people
        people = ((p.get("people_low") or 0) + (p.get("people_high") or 0)) / 2
        return p["p_retreat_gt50m_pct"] * people, p["p_retreat_gt50m_pct"]
    return p.get("tier") == "strong", p.get("recheck_status") == "still_dry", p.get("area_m2") or 0


def to_visit(area: dict[str, Any], kind: str, limit: int = 10) -> list[dict[str, Any]]:
    """The warnings to look at first."""
    chosen: list[dict[str, Any]] = []
    for s in sorted((s for s in in_area(area, kind) if is_warning(s)), key=_urgency, reverse=True):
        if all(_metres(s["lat"], s["lon"], c["lat"], c["lon"]) >= GAP_M[kind] for c in chosen):
            chosen.append(s)
            if len(chosen) == limit:
                break
    return chosen


def first_kind(area: dict[str, Any]) -> str | None:
    """Banks when there is a bank warning, else ponds, else None."""
    return next((k for k in KINDS if any(is_warning(s) for s in in_area(area, k))), None)


# ---------------------------------------------------------------- facts

def _changes() -> dict[str, Any]:
    try:
        return json.loads(CHANGES_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


@lru_cache(maxsize=1)
def _placed_changes(_changed: float, _bounds: float) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    doc = _changes()
    return doc, [{**r, "union": union_at(r["lat"], r["lon"])} for r in doc.get("points", [])]


def measured_change(area: dict[str, Any]) -> dict[str, Any] | None:
    """How far the banks really moved between the last two after-monsoon pictures."""
    doc, points = _placed_changes(_stamp(CHANGES_PATH), _stamp(anywhere_scan.UNION_BOUNDS))
    here = [r for r in points if _in(area, r)]
    if not here:
        return None
    worst = max(here, key=lambda r: r["lost_m"])
    lost = [r for r in here if r["lost_m"] > 50]
    return {"from": doc["from"], "to": doc["to"], "measured": len(here), "lost_over_50m": len(lost),
            "worst_m": round(worst["lost_m"]), "worst_is_at_least": bool(worst.get("at_least")), "lat": worst["lat"], "lon": worst["lon"]}


def nearest_place(lat: float, lon: float) -> dict[str, Any] | None:
    best = None
    for r in database.watched_places().values():
        west, south, east, north = r["bbox"]
        away = _metres(lat, lon, min(max(lat, south), north), min(max(lon, west), east))
        if best is None or away < best[0]:
            best = away, r
    if best is None:
        return None
    away, r = best
    return {"id": r["id"], "label": r["label"], "label_bn": bangla_names.to_bangla(r["label"]), "km": round(away / 1000)}


def facts(area: dict[str, Any]) -> dict[str, Any]:
    banks, ponds = in_area(area, "bank"), in_area(area, "pond")
    bank = place_summary.summarise_banks([{"properties": s["p"], "geometry": s["geometry"]} for s in banks])
    if bank:
        risky = [s["p"] for s in banks if is_warning(s)]
        bank["schools"] = sum(p.get("schools_in_band") or 0 for p in risky)
        bank["high_km"] = round(sum(_metres(a[1], a[0], b[1], b[0]) for s in banks if is_warning(s)
                                    for a, b in [s["geometry"]["coordinates"]]) / 1000, 1)
        bank["change"] = measured_change(area)
    pond = None
    watched_canal = area["kind"] == "place" and area.get("module") == "canalwatch" \
        and (_ponds_dir() / f"{area['id'].removeprefix(PLACE)}.geojson").is_file()
    if ponds or watched_canal:
        meta = ponds[0]["meta"] if ponds else {}
        pond = place_summary.pond_facts({"features": [{"properties": s["p"]} for s in ponds], "meta": meta})
    centre = area if area["kind"] != "place" else None
    return {"id": area["id"], "kind": area["kind"], **names(area), "bbox": area["bbox"], "lat": area["lat"], "lon": area["lon"],
            "above": [brief(a) for a in parents(area)], "banks": bank, "ponds": pond,
            "nearest_place": nearest_place(centre["lat"], centre["lon"]) if centre else None}


def below(area_id: str | None = None) -> list[dict[str, Any]]:
    """Areas with warnings one step down, most warnings first: districts, their upazilas, their unions."""
    depth = 2 if area_id is None else area_id.count(".") + 2
    areas = index()["areas"]
    rows = [brief(areas[a]) for a, n in warning_counts().items()
            if n and a.count(".") + 1 == depth and (area_id is None or a.startswith(area_id + "."))]
    return sorted(rows, key=lambda r: (-r["warnings"], r["name"]))
