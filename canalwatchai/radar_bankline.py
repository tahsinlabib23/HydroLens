"""November radar bankline: the bank position right after the monsoon, from Sentinel-1.

Backtest (docs/guides/erosion-radar-nowcast.md, Sariakandi and Kazipur, 2016-2025, 235 cases): a bankline mapped on
a median Sentinel-1 RTC VV composite from 15 Oct to 15 Nov, shifted by a fixed bias, was 43 m from December's
optical bank on average, against 74 m for the half-trend forecast issued the previous December. Most Jamuna erosion
happens during the monsoon, so this mainly maps what the monsoon already took, 1-2 months before a clear optical
image, and gives the forecast a fresher starting point.

Composites are built once per region and year (scripts/build_radar_banklines.py, run after 15 November) and cached;
forecast requests only read the cache, so they stay fast.
"""
from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np

from . import settings
from .dates import BANGLADESH

CACHE_DIR = settings.DATA_DIR / "cache" / "radar_bankline"
WINDOW = ("10-15", "11-15")
# Median December-optical minus radar bank offset in the backtest (both pilots): radar maps slightly more water,
# so its bank sits about 3 pixels landward of the December optical bank.
BIAS_M = -31.3
SKILL = {"mae_radar_m": 42.8, "mae_half_trend_m": 74.0, "cases": 235, "sites": "Sariakandi, Kazipur", "years": "2016-2025"}


def season_year(today: date | None = None) -> int:
    today = today or date.today()
    end = date(today.year, int(WINDOW[1][:2]), int(WINDOW[1][3:]))
    return today.year if today > end else today.year - 1


def _paths(region_id: str, year: int) -> tuple[Path, Path]:
    base = CACHE_DIR / f"{region_id}_{year}"
    return base.with_suffix(".npz"), base.with_suffix(".json")


def otsu(v: np.ndarray) -> float:
    hist, edges = np.histogram(v, bins=200)
    w = np.cumsum(hist)
    mu = np.cumsum(hist * (edges[:-1] + edges[1:]) / 2)
    between = (mu[-1] * w - mu * w[-1]) ** 2 / np.maximum(w * (w[-1] - w), 1)
    return float(edges[int(np.argmax(between)) + 1])


def majority_smooth(codes: np.ndarray, size: int = 5) -> np.ndarray:
    """size x size majority vote on water vs land (radar speckle), keeping nodata where nothing valid is near."""
    water = (codes == 2).astype(np.float64)
    valid = (codes > 0).astype(np.float64)
    def box(a: np.ndarray) -> np.ndarray:
        pad = size // 2
        c = np.pad(a, pad, mode="edge").cumsum(0).cumsum(1)
        c = np.pad(c, ((1, 0), (1, 0)))
        return c[size:, size:] - c[:-size, size:] - c[size:, :-size] + c[:-size, :-size]
    w, v = box(water), box(valid)
    out = np.zeros(codes.shape, np.uint8)
    out[(v > 0) & (w * 2 <= v)] = 1
    out[(v > 0) & (w * 2 > v)] = 2
    out[codes == 0] = 0
    return out


MAX_MATCH_M = 600.0  # radar edge must be within this distance of the last optical bank


def persistent_edges(codes: np.ndarray, distances: np.ndarray, run: int = 5) -> list[float]:
    """All water-to-land steps (moving toward the land end) where water and land each persist for `run` samples."""
    out = []
    for i in range(run, len(codes) - run + 1):
        if codes[i - 1] == 2 and codes[i] == 1 and np.mean(codes[i:i + run] == 1) >= 0.8 and np.mean(codes[i - run:i] == 2) >= 0.8:
            out.append(float((distances[i - 1] + distances[i]) / 2))
    return out


def match_edge(edges: list[float], last_observed_m: float, max_dist: float = MAX_MATCH_M) -> float | None:
    """Braided rivers have many water-to-land edges (bars, chars); take the one nearest the last optical bank."""
    if not edges:
        return None
    best = min(edges, key=lambda e: abs(e - last_observed_m))
    return best if abs(best - last_observed_m) <= max_dist else None


MIN_SCENES = 3


def build_composite(region: dict[str, Any], year: int, max_scenes: int = 6) -> dict[str, Any]:
    """Median VV composite for the window, classified water/land by Otsu, cached as codes (0 nodata, 1 land, 2 water)."""
    from . import analysis, catalog
    grid = analysis.make_grid(region)
    items = list(catalog.catalog().search(collections=["sentinel-1-rtc"], bbox=list(region["bbox"]),
                                          datetime=f"{year}-{WINDOW[0]}/{year}-{WINDOW[1]}", max_items=20).items())
    stack, used, unread = [], [], 0
    for it in items[:max_scenes]:
        try:
            vv, _, valid = analysis._read_sar(it, grid)
        except Exception:
            unread += 1
            continue
        if float(np.mean(valid)) > 0.5:
            stack.append(np.where(valid, vv, np.nan).astype(np.float32))
            used.append(it.datetime.astimezone(BANGLADESH).date().isoformat())
    if not stack:
        return {"status": "no_scenes", "year": year}
    if unread and len(stack) < MIN_SCENES:  # a composite is kept for the whole season, so don't keep a poor one
        return {"status": "too_few_scenes", "year": year, "scenes": used}
    vv = np.nanmedian(np.stack(stack), axis=0)
    ok = np.isfinite(vv)
    thr = otsu(vv[ok])
    codes = np.zeros(vv.shape, np.uint8)
    codes[ok & (vv >= thr)] = 1
    codes[ok & (vv < thr)] = 2
    codes = majority_smooth(codes)
    npz, meta_path = _paths(region["id"], year)
    npz.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(npz, codes=codes)
    meta = {"status": "built", "region_id": region["id"], "year": year, "window": f"{year}-{WINDOW[0]} to {year}-{WINDOW[1]}",
            "scenes": used, "threshold_db": round(thr, 2), "crs": str(grid["crs"]), "transform": list(grid["transform"])[:6],
            "height": int(codes.shape[0]), "width": int(codes.shape[1])}
    meta_path.write_text(json.dumps(meta, indent=1), encoding="utf-8")
    return meta


def load_composite(region_id: str, year: int) -> tuple[np.ndarray, dict[str, Any]] | None:
    npz, meta_path = _paths(region_id, year)
    if not (npz.is_file() and meta_path.is_file()):
        return None
    return np.load(npz)["codes"], json.loads(meta_path.read_text(encoding="utf-8"))


def update_for_transect(region: dict[str, Any], coordinates: list[list[float]], last_observed_m: float,
                        last_observed_year_float: float, year: int | None = None) -> dict[str, Any]:
    """Radar bank position along the transect (bias-corrected) and its change since the last optical bank."""
    from affine import Affine
    from pyproj import Transformer
    from rasterio.transform import rowcol
    from . import bank_shift
    year = year or season_year()
    loaded = load_composite(region["id"], year)
    if loaded is None:
        return {"status": "not_built", "year": year,
                "notice": f"No November {year} radar composite for this region yet (run scripts/build_radar_banklines.py)."}
    codes_grid, meta = loaded
    if last_observed_year_float >= year + 9.5 / 12:  # an optical bank from mid-October onward is as recent as the radar
        return {"status": "optical_is_as_recent", "year": year,
                "notice": "This transect already has an optical bank from after mid-October, so the radar update isn't needed."}
    lon, lat, length, count = bank_shift._projected_line(region, coordinates)
    distances = np.linspace(0.0, length, count, dtype=np.float64)
    tx = Transformer.from_crs("EPSG:4326", meta["crs"], always_xy=True)
    xs, ys = tx.transform(lon, lat)
    r, c = rowcol(Affine(*meta["transform"]), xs, ys)
    r, c = np.asarray(r, np.int64), np.asarray(c, np.int64)
    inside = (r >= 0) & (c >= 0) & (r < meta["height"]) & (c < meta["width"])
    codes = np.zeros(lon.shape, np.uint8)
    codes[inside] = codes_grid[r[inside], c[inside]]
    pos = match_edge(persistent_edges(codes, distances), last_observed_m)
    if pos is None:
        return {"status": "no_single_edge", "year": year, "window": meta["window"],
                "notice": f"No radar water-to-land edge within {MAX_MATCH_M:.0f} m of the last optical bank."}
    corrected = float(max(0.0, min(length, pos + BIAS_M)))
    change = corrected - last_observed_m
    return {
        "status": "available", "year": year, "window": meta["window"], "scenes": len(meta.get("scenes", [])),
        "radar_position_raw_m": round(float(pos), 1), "bias_m": BIAS_M, "position_m": round(corrected, 1),
        "change_since_last_optical_m": round(change, 1),
        "direction": "retreat_toward_land" if change > 15 else ("accretion_toward_water" if change < -15 else "near_stationary"),
        "skill": SKILL,
        "note": ("Bank mapped from Sentinel-1 radar right after the monsoon, bias-corrected against December optical banks "
                 "(calibrated at Sariakandi and Kazipur). Mostly shows what this monsoon already eroded; changes under "
                 "about 30 m are within measurement noise."),
    }
