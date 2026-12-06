"""Compare REAL (Langhorst & Pavelsky 2022) reach erosion rates with HydroLens' own measured bank migration,
and write a Bangladesh reach-scale erosion screening layer.

REAL: zenodo.org/records/7045021 (CC BY 4.0), .data/reference/real_erosion/REAL_reach.shp. Mean bank
erosion (ERate) and accretion (ARate) per ~10 km SWORD reach, 2000-2019, from Landsat, in m/yr.

Ours: the same post-monsoon water masks the erosion backtests use (Jamuna pilots, Chandpur, Padma,
Teesta). For each reach, transects are seeded on the 2000 mask (or the nearest year), the bankline
position is measured every year 2000-2019, and each transect's linear trend (m/yr) is taken.

Outputs:
  .data/reference/real_erosion/bd_real_reaches.geojson   REAL reaches clipped to Bangladesh (screening map)
  .data/research/real_erosion/comparison.json
  docs/guides/real-erosion-comparison.md
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from backtest_jamuna_banklines import measure, seed_transects  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402

REAL_SHP = settings.DATA_DIR / "reference" / "real_erosion" / "REAL_reach.shp"
BD_GEOJSON = settings.DATA_DIR / "reference" / "admin_boundaries" / "bangladesh_adm3_simplified.geojson"
OUT_LAYER = settings.DATA_DIR / "reference" / "real_erosion" / "bd_real_reaches.geojson"
OUT_JSON = settings.DATA_DIR / "research" / "real_erosion" / "comparison.json"
REPORT_MD = ROOT / "docs" / "guides" / "real-erosion-comparison.md"
REACHES = {  # name: (mask dir, pilot, transpose, box [w, s, e, n])
    "Jamuna · Sariakandi": (bjl.IN_DIR, "sariakandi", False, None),
    "Jamuna · Kazipur": (bjl.IN_DIR, "kazipur", False, None),
    "Lower Meghna · Chandpur": (settings.DATA_DIR / "reference" / "river_long_masks", "chandpur_meghna", False, [90.53, 23.17, 90.67, 23.27]),
    "Padma below Goalundo": (settings.DATA_DIR / "reference" / "river_long_masks", "padma_23p62_90p04", True, [89.97, 23.57, 90.11, 23.67]),
    "Teesta near Dalia": (settings.DATA_DIR / "reference" / "river_long_masks", "teesta_26p05_89p11", False, [89.04, 26.00, 89.18, 26.10]),
}


def load_real_bd() -> list[dict[str, Any]]:
    import shapefile
    from shapely.geometry import shape
    from shapely.ops import unary_union
    from shapely.prepared import prep
    bd = unary_union([shape(f["geometry"]) for f in json.loads(BD_GEOJSON.read_text(encoding="utf-8"))["features"]])
    bd_p = prep(bd.buffer(0.02))
    r = shapefile.Reader(str(REAL_SHP))
    names = [f[0] for f in r.fields[1:]]
    out = []
    for i, rec in enumerate(r.iterRecords()):
        d = dict(zip(names, rec))
        if not (88.0 <= d["x"] <= 92.7 and 20.5 <= d["y"] <= 26.7) or d["ERate"] is None:
            continue
        from shapely.geometry import Point
        if not bd_p.contains(Point(d["x"], d["y"])):
            continue
        d["_idx"] = i
        out.append(d)
    return out


def write_layer(reaches: list[dict[str, Any]]) -> None:
    import shapefile
    from pyproj import Transformer
    r = shapefile.Reader(str(REAL_SHP))
    to_ll = Transformer.from_crs(r.shapeRecord(0).shape and _prj_crs(), "EPSG:4326", always_xy=True)
    feats = []
    for d in reaches:
        pts = r.shape(d["_idx"]).points
        xs, ys = to_ll.transform([p[0] for p in pts], [p[1] for p in pts])
        feats.append({"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[round(x, 5), round(y, 5)] for x, y in zip(xs, ys)]},
                      "properties": {"reach_id": d["reach_id"], "river": d["river_name"], "width_m": _f(d["width_y"]),
                                     "erosion_m_per_yr": _f(d["ERate"]), "accretion_m_per_yr": _f(d["ARate"]),
                                     "false_erosion_m_per_yr": _f(d["FalseERate"]), "period": "2000-2019",
                                     "source": "REAL, Langhorst & Pavelsky 2022, CC BY 4.0"}})
    OUT_LAYER.write_text(json.dumps({"type": "FeatureCollection", "features": feats}), encoding="utf-8")


def _prj_crs() -> str:
    from pyproj import CRS
    return CRS.from_wkt(REAL_SHP.with_suffix(".prj").read_text()).to_string()


def _f(v: Any) -> float | None:
    return None if v is None else round(float(v), 2)


def our_rates(in_dir: Path, pilot: str, transpose: bool) -> dict[str, Any]:
    scenes = dict(bjl.read_scenes(in_dir, pilot))
    years = [y for y in sorted(scenes) if 2000 <= y <= 2019]
    masks, pixel_m = {}, None
    for y in years:
        with rasterio.open(scenes[y].path) as src:
            masks[y] = src.read(1).T.copy() if transpose else src.read(1)
            pixel_m = src.transform.a
    seed = years[0]
    transects = seed_transects(masks[seed], pixel_m, pixel_m)
    slopes = []
    for t in transects:
        pts = [(scenes[y].observed_on.toordinal() / 365.25, p) for y in years for _, p in [measure(masks[y], t, pixel_m)] if p is not None]
        if len(pts) >= 8 and pts[-1][0] - pts[0][0] >= 10:
            x, v = np.asarray(pts).T
            slopes.append(float(np.polyfit(x, v, 1)[0]))
    s = np.abs(np.asarray(slopes))
    return {"years": f"{years[0]}-{years[-1]}", "masks": len(years), "transects": len(slopes),
            "median_abs_rate_m_yr": round(float(np.median(s)), 1) if len(s) else None,
            "p90_abs_rate_m_yr": round(float(np.percentile(s, 90)), 1) if len(s) else None,
            "mean_abs_rate_m_yr": round(float(s.mean()), 1) if len(s) else None}


def _box_for(in_dir: Path, pilot: str, box: list[float] | None) -> list[float]:
    if box:
        return box
    reg = settings.REGIONS[pilot]
    return list(reg["bbox"])


def main() -> None:
    reaches = load_real_bd()
    write_layer(reaches)
    print(f"REAL reaches in Bangladesh: {len(reaches)} -> {OUT_LAYER}", flush=True)
    rows: list[dict[str, Any]] = []
    scored: list[dict[str, Any]] = []
    for name, (in_dir, pilot, transpose, box) in REACHES.items():
        w, s, e, n = _box_for(in_dir, pilot, box)
        near = [d for d in reaches if w - 0.05 <= d["x"] <= e + 0.05 and s - 0.05 <= d["y"] <= n + 0.05]
        if not near:  # fall back to the closest reach centre
            cx, cy = (w + e) / 2, (s + n) / 2
            near = [min(reaches, key=lambda d: (d["x"] - cx) ** 2 + (d["y"] - cy) ** 2)]
        ours = our_rates(in_dir, pilot, transpose)
        rows.append({"reach": name, "ours": ours,
                     "real": {"reaches": [d["reach_id"] for d in near],
                              "erosion_m_yr": round(float(np.mean([d["ERate"] for d in near])), 1),
                              "accretion_m_yr": round(float(np.mean([d["ARate"] or 0 for d in near])), 1),
                              "false_erosion_m_yr": round(float(np.mean([d["FalseERate"] or 0 for d in near])), 1)}})
        print(json.dumps(rows[-1]), flush=True)
    scored = [r for r in rows if r["ours"]["median_abs_rate_m_yr"] is not None]
    ours_v = [r["ours"]["median_abs_rate_m_yr"] for r in scored]
    real_v = [r["real"]["erosion_m_yr"] for r in scored]
    rank = float(np.corrcoef(np.argsort(np.argsort(ours_v)), np.argsort(np.argsort(real_v)))[0, 1])
    e_all = sorted((d["ERate"] for d in reaches), reverse=True)
    top = sorted(reaches, key=lambda d: -d["ERate"])[:10]
    res = {"rows": rows, "rank_correlation": round(rank, 2), "bd_reaches": len(reaches),
           "bd_erosion_quantiles_m_yr": {q: round(float(np.percentile(e_all, q)), 1) for q in (50, 75, 90)},
           "top_reaches": [{"reach_id": d["reach_id"], "river": d["river_name"], "lon": round(d["x"], 3), "lat": round(d["y"], 3),
                            "erosion_m_yr": round(d["ERate"], 1), "accretion_m_yr": round(d["ARate"] or 0, 1)} for d in top]}
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(res, indent=1), encoding="utf-8")
    lines = ["# REAL reach erosion rates vs HydroLens measurements", "",
             "REAL (River Erosion and Accretion from Landsat; Langhorst & Pavelsky 2022, CC BY 4.0) gives mean bank erosion and "
             "accretion per ~10 km reach for 2000–2019. Our numbers come from the same post-monsoon masks the erosion backtests use: "
             "each transect's linear bankline trend over 2000–2019, as an absolute value (`scripts/compare_real_erosion.py`).", "",
             "| Reach | Our median |rate| | Our 90th pct | REAL erosion | REAL accretion | REAL false-erosion floor | Transects |",
             "|---|---|---|---|---|---|---|"]
    for r in rows:
        o, q = r["ours"], r["real"]
        lines.append(f"| {r['reach']} | {o['median_abs_rate_m_yr']} m/yr | {o['p90_abs_rate_m_yr']} m/yr | {q['erosion_m_yr']} m/yr | "
                     f"{q['accretion_m_yr']} m/yr | {q['false_erosion_m_yr']} m/yr | {o['transects']} |")
    lines += ["", f"Rank correlation between our median rate and REAL erosion across the {len(scored)} reaches with transects: **{res['rank_correlation']}**.", "",
              f"Screening layer: {len(reaches)} REAL reaches inside Bangladesh written to `.data/reference/real_erosion/bd_real_reaches.geojson` "
              f"(median erosion {res['bd_erosion_quantiles_m_yr'][50]} m/yr, 90th percentile {res['bd_erosion_quantiles_m_yr'][90]} m/yr).", "",
              "Most active reaches in Bangladesh by REAL erosion rate:", "", "| River | Lon, lat | Erosion | Accretion |", "|---|---|---|---|"]
    for t in res["top_reaches"]:
        lines.append(f"| {t['river']} | {t['lon']}, {t['lat']} | {t['erosion_m_yr']} m/yr | {t['accretion_m_yr']} m/yr |")
    REPORT_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(json.dumps({k: res[k] for k in ("rank_correlation", "bd_reaches", "bd_erosion_quantiles_m_yr")}))


if __name__ == "__main__":
    main()
