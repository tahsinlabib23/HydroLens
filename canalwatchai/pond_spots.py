"""Confidence tiers and yearly re-checks for the flagged pond / wetland spots (docs/guides/pond-tiers-and-rechecks.md).

Tier: a spot is "strong" when it contains at least MIN_STRONG_PIXELS pixels in raw patches scoring in the top 5 % of
labelled points, else "possible". Precision per tier comes from hand-checked points with their site held out.

Re-check: was there open water in the latest September-November? On labelled points this does NOT separate real spots
from false alarms (choked ponds hold water too), but filled ponds rarely show water again. So a re-check never removes
a spot; it only says whether filling still fits.
"""
from __future__ import annotations

import json
import os
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import numpy as np
from shapely.geometry import Point, shape

from .canal_change_detect import SAR_WATER_VV_DB, WATER_MNDWI

MIN_STRONG_PIXELS = 2
RECHECK_MONTHS = (9, 10, 11)
WATER_SHARE = 0.5      # share of dates with water, in each of optical and radar
MIN_DATES = 2          # clear dates needed from each sensor
SAMPLE_POINTS = 5
MODEL_AFTER_DAYS = 330  # the detector already read images up to this long after the after-scene


def write_json(path: Path, doc: Any) -> None:
    """Write next to the target and swap, so the running app never reads half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(doc), encoding="utf-8")
    os.replace(tmp, path)


def load_tiers(path: Path, model_trained: str | None) -> dict | None:
    """Tier evidence, only if it was measured for the installed model."""
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return doc if model_trained and doc.get("model_trained") == model_trained else None


def assign_tiers(fc: dict, raw: dict, tiers: dict | None) -> dict:
    """Set properties.tier on every spot from the raw per-pixel patches; without evidence, remove any old tier."""
    feats = fc.get("features", [])
    if not tiers:
        for f in feats:
            f["properties"].pop("tier", None)
        fc.setdefault("meta", {}).pop("tiers", None)
        return fc
    strong = [(shape(f["geometry"]).representative_point(), f["properties"]["pixels"]) for f in raw.get("features", [])
              if f["properties"]["score_pct"] >= tiers["strong_min_score_pct"]]
    for f in feats:
        g = shape(f["geometry"])
        px = sum(n for pt, n in strong if g.contains(pt))
        f["properties"]["tier"] = "strong" if px >= MIN_STRONG_PIXELS else "possible"
    feats.sort(key=lambda f: f["properties"]["tier"] != "strong")  # stable: strong first, old order inside a tier
    fc.setdefault("meta", {})["tiers"] = {
        **{k: tiers[k] for k in ("strong_min_score_pct", "strong", "possible")},
        "spots": {t: sum(f["properties"]["tier"] == t for f in feats) for t in ("strong", "possible")}}
    return fc


def spot_id(geometry: dict) -> str:
    p = shape(geometry).representative_point()
    return f"{p.y:.5f}_{p.x:.5f}"


def sample_points(geometry: dict, n: int = SAMPLE_POINTS) -> list[tuple[float, float]]:
    """Up to n (lon, lat) points spread over the spot, on a roughly 10 m grid."""
    g = shape(geometry)
    x0, y0, x1, y1 = g.bounds
    step = 0.0001
    pts = [(float(x), float(y)) for y in np.arange(y0 + step / 2, y1, step) for x in np.arange(x0 + step / 2, x1, step)
           if g.contains(Point(x, y))]
    if not pts:
        p = g.representative_point()
        return [(p.x, p.y)]
    return [pts[i] for i in sorted({int(i) for i in np.linspace(0, len(pts) - 1, min(n, len(pts)))})]


def due_season(today: date) -> int:
    """Latest year whose September-November is complete."""
    return today.year if today.month == 12 else today.year - 1


def season_window(season: int) -> tuple[date, date]:
    return date(season, 9, 1), date(season, 11, 30)


def is_new_evidence(after: str, season: int) -> bool:
    """False when the detector had already read (some of) this season's images."""
    return season_window(season)[0] >= date.fromisoformat(after) + timedelta(days=MODEL_AFTER_DAYS)


def recheck_status(series: list[dict]) -> dict:
    """series: one {"s2": [[date, mndwi, ..]], "s1": [[date, vv, vh]]} per sample point of a spot."""
    def share(key, is_water):
        per_point = [[is_water(r[1]) for r in s.get(key, [])] for s in series]
        per_point = [p for p in per_point if len(p) >= MIN_DATES]
        return float(np.median([np.mean(p) for p in per_point])) if per_point else None
    s2 = share("s2", lambda v: v > WATER_MNDWI)
    s1 = share("s1", lambda v: v < SAR_WATER_VV_DB)
    if s2 is None or s1 is None:
        status = "not_enough_images"
    elif s2 >= WATER_SHARE and s1 >= WATER_SHARE:
        status = "water_back"
    elif s2 < WATER_SHARE and s1 < WATER_SHARE:
        status = "still_dry"
    else:
        status = "mixed"
    pct = lambda v: None if v is None else round(100 * v)  # noqa: E731
    return {"status": status, "optical_water_pct": pct(s2), "radar_water_pct": pct(s1)}


def needs_recheck(fc: dict, season: int) -> bool:
    start = season_window(season)[0]
    return any(int(f["properties"].get("recheck_season") or 0) < season
               and date.fromisoformat(f["properties"].get("after") or "9999-12-31") <= start for f in fc.get("features", []))
