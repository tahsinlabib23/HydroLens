"""Whole-reach bank-risk strips: automatic transects every 250 m along both outer banks of each river reach.

For every Jamuna / Meghna / Padma reach with a 2D erosion-probability raster:
  1. River corridor from the latest post-monsoon mask (water closed and hole-filled, largest piece), so chars
     inside the river are ignored and only the two outer banks are used.
  2. Every 250 m across the river, one transect per bank, drawn water-to-land: 200 m into the water, 450 m onto land
     (the backtest's transect).
  3. Each transect's bank is measured on the last 15 years of masks with the backtest's rule (a year counts only when
     there is exactly one clear edge), because the risk score and bands were fitted on such series.
  4. Same outputs as an app forecast: river method (half-trend or no change), calibrated 90 % band, the combined
     P(retreat > 50 m) (bank_forecast.combined_risk_probability) and buildings / people between the bank and the
     far edge of the 1-year 90 % band (river_homes.py; OpenStreetMap only where that data is missing).
  5. Consecutive bank points on the same bank are joined into coloured line segments.

Output: .data/reference/bank_risk/bank_risk_strips.geojson (served at /api/v1/reference/bank-risk/geojson).
Run after build_erosion_probability.py (the yearly refresh does this).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import bank_forecast as bf, bank_shift, exposure, settings  # noqa: E402
from backtest_jamuna_banklines import LAND_SEARCH_M, WATER_SEARCH_M  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import bank_risk_extend as bre  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402
import river_homes  # noqa: E402

OUT = settings.DATA_DIR / "reference" / "bank_risk" / "bank_risk_strips.geojson"
LOG_DIR = settings.DATA_DIR / "research" / "bank_forecast_log"   # frozen per-season forecasts, scored a year later
SPACING_M = 250.0
HISTORY_YEARS = 15
MAX_JOIN_M = 600.0
LABELS = {
    "sariakandi": "Jamuna · Sariakandi", "kazipur": "Jamuna · Kazipur",
    "jamuna_sirajganj_hotspots": "Jamuna · Sirajganj", "jamuna_chilmari": "Jamuna · Chilmari",
    "jamuna_gaibandha": "Jamuna · Fulchhari / Gaibandha", "jamuna_bahadurabad": "Jamuna · Bahadurabad",
    "jamuna_chouhali": "Jamuna · Chouhali", "jamuna_bera": "Jamuna · Bera / Nagarbari",
    "chandpur_meghna": "Lower Meghna · Chandpur", "haimchar_meghna": "Lower Meghna · Haimchar",
    "meghna_char_bhairabi": "Lower Meghna · Char Bhairabi", "meghna_bhola_east": "Lower Meghna · Bhola East",
    "padma_23p62_90p04": "Padma · below Goalundo", "padma_rajbari": "Padma · Rajbari / Goalundo",
    "padma_munshiganj": "Padma · Louhajang / Munshiganj", "padma_shariatpur": "Padma · Naria / Shariatpur",
    "padma_rajshahi": "Padma · Rajshahi", "teesta_dalia": "Teesta · Dalia",
    "ganges_hardinge": "Ganges · Hardinge Bridge", "ganges_pabna": "Ganges · Pabna / Kushtia",
}


PROTECTION = settings.DATA_DIR / "reference" / "bank_protection" / "osm_bank_protection.geojson"
_PROT: tuple | None = None
_HOMES: river_homes.RiverHomes | None = None
# Reaches that run west to east are turned on their side for the calculation, so its "west" is really north there.
# Only the map layer gets the real name; the frozen forecast log keeps the calculation's, which is part of its row key.
TURNED = {"west": "north", "east": "south", "char_w": "char_n", "char_e": "char_s"}


def real_side(bank: str, transpose: bool) -> str:
    return TURNED[bank] if transpose else bank


def nearby(strip: dict, mask: np.ndarray, transform, crs) -> dict:
    """Buildings, a range of people and schools inside one strip. None, not 0, for what could not be counted."""
    global _HOMES
    if _HOMES is None and river_homes.HOMES.is_file() and river_homes.POPULATION.is_file():
        _HOMES = river_homes.RiverHomes()
    try:
        ex = exposure.query_exposure_geometry(strip, buffer_m=0)
    except Exception:
        ex = {}
    new = _HOMES.count(strip, mask, transform, crs) if _HOMES else None
    people = ex.get("estimated_residents")
    new = new or {"buildings": ex.get("buildings"), "people_low": people, "people_high": people, "source": "osm"}
    return {"buildings_in_band": new["buildings"], "people_low": new["people_low"], "people_high": new["people_high"],
            "homes_source": new.get("source", "google_microsoft_osm"), "schools_in_band": ex.get("schools")}


def protection_distance(lonlat: list[float], max_m: float = 1000.0) -> float | None:
    """Metres from a bank point to the nearest OSM bank-protection structure (groyne, breakwater, revetment,
    hard point; scripts/build_bank_protection.py), or None when none is within max_m or the layer is missing."""
    global _PROT
    if _PROT is None:
        from pyproj import Transformer
        from shapely.geometry import shape
        from shapely.ops import transform as shp_transform
        from shapely.strtree import STRtree
        to_m = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True).transform
        geoms = []
        if PROTECTION.is_file():
            fc = json.loads(PROTECTION.read_text(encoding="utf-8"))
            geoms = [shp_transform(to_m, shape(f["geometry"])) for f in fc["features"]
                     if f["properties"]["category"] == "bank_protection"]
        _PROT = (to_m, geoms, STRtree(geoms) if geoms else None)
    to_m, geoms, tree = _PROT
    if tree is None:
        return None
    from shapely.geometry import Point
    pt = Point(*to_m(*lonlat))
    d = float(geoms[int(tree.nearest(pt))].distance(pt))
    return d if d <= max_m else None


def track(profiles: list[tuple[float, np.ndarray]], distances: np.ndarray) -> tuple[list[float], list[float], bool]:
    """Outer-edge rule of the v2 risk backtest (bank_risk_extend.outer_edge): ponds <= 50 m ignored, landmost
    water-to-land edge with >= 150 m of land behind it. Also returns whether the latest year is braided (the strict
    one-edge rule fails there), which is a model input."""
    t_out, y_out = [], []
    for t, codes in profiles:
        status, p = bre.outer_edge(codes, distances)
        if status == "measured" and p is not None:
            t_out.append(t)
            y_out.append(float(p))
    s_st, _ = bank_shift._edge_position(profiles[-1][1], distances, water_codes=(2,), observed_codes=(1, 2))
    return t_out, y_out, s_st != "measured"


def site_features(site: str, root: Path, river: str, method: str, as_of: int | None = None) -> tuple[list[dict], list[dict]]:
    """Returns (map segments, per-transect forecast rows for the log). as_of: use only masks up to that season
    (a hindcast; the U-Net raster is for the current season, so no risk probability then)."""
    transpose = bool(brm.SITES.get(site, {}).get("transpose"))
    scenes = dict(bjl.read_scenes(root, site))
    years = sorted(y for y in scenes if as_of is None or y <= as_of)[-HISTORY_YEARS:]
    masks = {}
    for yr in years:
        with rasterio.open(scenes[yr].path) as src:
            a = src.read(1)
            masks[yr] = a.T.copy() if transpose else a
            px, tf, crs = src.transform.a, src.transform, src.crs
    latest = masks[years[-1]]
    W = latest.shape[1]
    z90, _ = settings.BANK_BAND_Z[river]
    floor = settings.REGIONS.get(site, {}).get("bank_band_floor_m")
    points = []
    for ln in bre.seed_lines(latest, px):
        n, d, row, water_c = ln["n"], ln["d"], ln["row"], ln["water_col"]
        distances = np.arange(n, dtype=float) * px
        idx = water_c - d * np.arange(n)          # water -> land
        if ((idx >= 0) & (idx < W)).sum() < n * 0.6:
            continue
        profiles = []
        for yr in years:
            ob = scenes[yr].observed_on
            profiles.append((ob.year + (ob.timetuple().tm_yday - 0.5) / 365.25, bre.profile(masks[yr], ln)))
        t_list, y_list, braided = track(profiles, distances)
        if len(t_list) < 4 or int(math.floor(t_list[-1])) < years[-1] - 1:
            continue  # too few edges, or no edge in the last two seasons (char gone / bank outside the mask)
        is_char = ln["kind"] == "char"
        bank = ln["side"]
        kz = (settings.BANK_BAND_Z_KIND["char"][0] if is_char else
              settings.BANK_BAND_Z_KIND["braided"][0] if braided else z90)
        t = np.asarray(t_list); y = np.asarray(y_list)
        rate, _ = bf._recent_median_rate(t, y)
        risk = bf._recent_max_retreat_risk(t, y)
        max3 = risk.get("max_3yr_retreat_m")
        sigma = bbc.app_sigma(t, y, method, floor)
        sigma = max(sigma, (floor or 0) / kz)
        central = y[-1] + (bf.HALF_TREND_FACTOR * rate if method == "half_trend" else 0.0)
        # geometry (array row/col -> raster row/col -> lon/lat)
        ends = [(row, int(np.clip(water_c, 0, W - 1))), (row, int(np.clip(idx[-1], 0, W - 1)))]
        rc = [(c, r) for r, c in ends] if transpose else ends
        xs, ys = zip(*[rasterio.transform.xy(tf, r, c) for r, c in rc])
        lon, lat = warp_transform(crs, "EPSG:4326", list(xs), list(ys))
        coords = [[lon[0], lat[0]], [lon[1], lat[1]]]
        L = float(distances[-1])
        unet_p = None if as_of is not None else bf._unet_strip_probability(site, coords, float(y[-1]), L)
        mean_move = float(np.mean(np.abs(np.diff(y)))) if len(y) > 1 else 0.0
        span = bf.recent_span(y)
        p = (bf.combined_risk_probability(max3, unet_p, rate, mean_move, river, braided=braided, char=is_char,
                                          recent_span_m=span)
             if unet_p is not None and river in bf.RISK_RIVERS else None)
        feat_x = (bf.risk_features(max3, unet_p, rate, mean_move, river, braided=braided, char=is_char,
                                   recent_span_m=span) if p is not None else None)
        bank_pt = bf._position_to_wgs84(coords, float(y[-1]), L)
        reach_pt = bf._position_to_wgs84(coords, float(min(L, max(y[-1], central + kz * sigma))), L)
        points.append({"bank": bank, "row": row, "bank_pt": bank_pt, "reach_pt": reach_pt, "p": p,
                       "rate": rate, "max3": max3, "unet_p": unet_p, "mean_move": mean_move,
                       "braided": braided, "char": is_char, "span": span, "feat_x": feat_x,
                       "d_protect": protection_distance(bank_pt),
                       "shift_1y": float(central - y[-1]), "half90": float(kz * sigma),
                       "last_year": int(math.floor(t[-1])), "n_years": len(t_list),
                       "log": {"site": site, "river": river, "method": method, "bank": bank,
                               "kind": ln["kind"], "braided": bool(braided), "edge_rule": "outer_v2",
                               "issue_season": int(years[-1]), "target_season": int(years[-1]) + 1,
                               "row": int(row), "water_col": int(water_c), "direction": int(d), "n": int(n),
                               "transpose": transpose, "last_edge_season": int(math.floor(t[-1])),
                               "last_m": round(float(y[-1]), 1), "central_m": round(float(central), 1),
                               "half90_m": round(float(kz * sigma), 1),
                               "recent_span_m": round(float(span), 1) if span is not None else None,
                               "risk_model": "teesta_v2" if river == "teesta" else "v3",
                               "p_retreat_gt50": round(p, 4) if p is not None else None,
                               "bank_point": [round(v, 6) for v in bank_pt]}})
    # join consecutive points on the same bank into segments; exposure in the band strip behind each segment
    feats = []
    pairs = []
    for bank in ("west", "east", "char_w", "char_e"):
        by_row: dict[int, list[dict]] = {}
        for q in points:
            if q["bank"] == bank:
                by_row.setdefault(q["row"], []).append(q)
        rows = sorted(by_row)
        for r0, r1 in zip(rows, rows[1:]):
            for a in by_row[r0]:   # link each point to the nearest same-side point on the next row (chars: several)
                dist, b = min(((exposure._haversine_m(a["bank_pt"][1], a["bank_pt"][0], q["bank_pt"][1], q["bank_pt"][0]), q)
                               for q in by_row[r1]), key=lambda v: v[0])
                if dist <= MAX_JOIN_M:  # else the bank jumped (side channel, gap in the mask): no segment across it
                    pairs.append((bank, a, b))
    for bank, a, b in pairs:
            ps = [q["p"] for q in (a, b) if q["p"] is not None]
            p = max(ps) if ps else None
            top = max((q for q in (a, b) if q["p"] is not None), key=lambda q: q["p"], default=None)
            strip = {"type": "Polygon", "coordinates": [[a["bank_pt"], b["bank_pt"], b["reach_pt"], a["reach_pt"], a["bank_pt"]]]}
            feats.append({"type": "Feature",
                          "geometry": {"type": "LineString", "coordinates": [a["bank_pt"], b["bank_pt"]]},
                          "properties": {
                              "site": site, "reach": LABELS.get(site, site), "river": river,
                              "bank": real_side(bank, transpose),
                              "p_retreat_gt50m_pct": round(100 * p, 1) if p is not None else None,
                              "level": bf.risk_level(p) if p is not None else "unknown",
                              "method": method,
                              "kind": "char" if a["char"] else "bank",
                              "braided": bool(a["braided"] or b["braided"]),
                              "recent_span_m": round(max(q["span"] or 0.0 for q in (a, b)), 1),
                              "stopped": bool(river != "teesta" and all(q["span"] is not None and q["span"] <= bf.STOPPED_SPAN_M
                                                                        for q in (a, b))),
                              "osm_protection_m": (round(min(q["d_protect"] for q in (a, b) if q["d_protect"] is not None))
                                                   if any(q["d_protect"] is not None for q in (a, b)) else None),
                              "shift_1y_m": round((a["shift_1y"] + b["shift_1y"]) / 2, 1),
                              "band90_half_m": round(max(a["half90"], b["half90"]), 1),
                              "recent_rate_m_per_year": round((a["rate"] + b["rate"]) / 2, 1),
                              "max_3yr_retreat_m": max((q["max3"] or 0) for q in (a, b)),
                              "unet_strip_probability": round(max((q["unet_p"] or 0) for q in (a, b)), 3),
                              "last_year": max(a["last_year"], b["last_year"]),
                              **nearby(strip, latest.T if transpose else latest, tf, crs),
                              "mean_yearly_move_m": round((a["mean_move"] + b["mean_move"]) / 2, 1),
                              "_risk_x": top["feat_x"] if top is not None else None,
                          }})
    return feats, [q["log"] for q in points]


def add_risk_reasons(feats: list[dict]) -> None:
    """Name the top 1-2 features that push each segment's risk above a typical segment's (the median of each
    feature over all segments scored by the same model), so the popup can say WHY a bank is flagged."""
    groups: dict[str, list[tuple[float, ...]]] = {}
    for f in feats:
        rx = f["properties"].get("_risk_x")
        if rx is not None:
            groups.setdefault(rx[0], []).append(rx[2])
    refs = {k: dict(zip(next(f["properties"]["_risk_x"][1] for f in feats
                             if f["properties"].get("_risk_x") and f["properties"]["_risk_x"][0] == k),
                        np.median(np.array(v), axis=0).tolist()))
            for k, v in groups.items()}
    for f in feats:
        rx = f["properties"].pop("_risk_x", None)
        f["properties"]["risk_reasons"] = (bf.risk_reasons(rx[0], rx[1], rx[2], refs[rx[0]])
                                           if rx is not None else [])


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--site", action="append")
    ap.add_argument("--as-of", type=int, help="Hindcast: use masks up to this season only; writes a hindcast log, not the map layer.")
    args = ap.parse_args()
    feats, meta, log_rows = [], {}, []
    for site, root, river, method in bbc.REACHES:
        if args.site and site not in args.site:
            continue
        if not (bf.RISK_DIR / f"prob_{site}.tif").is_file() or not (root / f"{site}.json").is_file():
            print(f"skip {site}: no probability raster or masks", flush=True)
            continue
        f, rows = site_features(site, root, river, method, args.as_of)
        feats += f
        log_rows += rows
        lv = [x["properties"]["level"] for x in f]
        meta[site] = {"segments": len(f), **{k: lv.count(k) for k in ("low", "moderate", "high", "very_high")},
                      "buildings_in_band": sum(x["properties"]["buildings_in_band"] or 0 for x in f)}
        print(site, meta[site], flush=True)
    add_risk_reasons(feats)
    river_homes.add_visit_order(feats, exposure._haversine_m)
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    season = max((r["issue_season"] for r in log_rows), default=None)
    log_doc = {"generated_utc": datetime.now(timezone.utc).isoformat(), "issue_season": season,
               "kind": "hindcast" if args.as_of else "issued", "spacing_m": SPACING_M, "forecasts": log_rows}
    if args.as_of:
        (LOG_DIR / f"hindcast_{args.as_of}.json").write_text(json.dumps(log_doc), encoding="utf-8")
        print(f"hindcast as of {args.as_of}: {len(log_rows)} transect forecasts -> {LOG_DIR}", flush=True)
        return
    issued = LOG_DIR / f"issued_{season}.json"
    if season is not None:
        # frozen: rows already logged for a season are never changed; transects new to the log are appended
        if issued.exists():
            old = json.loads(issued.read_text(encoding="utf-8"))
            def key(r):
                # water_col too: one grid row can cross several char edges, each its own transect
                # (same-season masks, so a transect's anchor column is stable between rebuilds)
                return r["site"], r["bank"], r["row"], r.get("kind", "bank"), r.get("water_col")
            have = {key(r) for r in old["forecasts"]}
            new_rows = [r for r in log_rows if key(r) not in have and r["issue_season"] == season]
            if new_rows:
                old["forecasts"] += new_rows
                old.setdefault("appended", []).append({"utc": log_doc["generated_utc"],
                                                       "sites": sorted({r["site"] for r in new_rows}),
                                                       "rows": len(new_rows)})
                issued.write_text(json.dumps(old), encoding="utf-8")
                print(f"appended {len(new_rows)} forecasts for new transects to {issued.name}", flush=True)
        else:
            log_doc["forecasts"] = [r for r in log_rows if r["issue_season"] == season]
            issued.write_text(json.dumps(log_doc), encoding="utf-8")
            print(f"logged {len(log_doc['forecasts'])} transect forecasts for season {season} -> {issued}", flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": feats, "metadata": {
        "generated_utc": datetime.now(timezone.utc).isoformat(), "sites": meta, "spacing_m": SPACING_M,
        "levels": {"low": "< 10 %", "moderate": "10-22 %", "high": "22-40 %", "very_high": ">= 40 %"},
        "skill": {"held_out_auc": 0.822, "base_rate_pct": 21, "teesta_held_out_auc": 0.70,
                  "reference": "docs/guides/bank-protection.md"},
        "note": ("Chance each outer-bank segment retreats more than 50 m by next post-monsoon (calibrated on held-out "
                 "reaches), with the 1-year 90 % band and the buildings and people between today's bank and the band's far edge. "
                 "Automatic transects every 250 m on both outer banks (braided ones included) and on the edges of chars "
                 "wider than 300 m; the Teesta tracks its active-belt edge."),
        "credits": ("Buildings: Google Open Buildings, Microsoft and OpenStreetMap contributors, combined by VIDA (ODbL 1.0). "
                    "People: WorldPop R2025A v1, 2026 (CC BY 4.0).")}}), encoding="utf-8")
    print(f"wrote {len(feats)} segments -> {OUT}", flush=True)


if __name__ == "__main__":
    main()
