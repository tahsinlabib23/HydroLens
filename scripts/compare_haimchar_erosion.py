"""Compare our 1994-2024 water masks at Haimchar (Lower Meghna) with the Mendeley Haimchar erosion dataset.

Mendeley zfrtgjntj2 v3 (CC BY 4.0) gives Haimchar's land area, eroded area and accreted area for each
5-year period 1994-2024 ("Area haimchar.xlsx"). Their study area is the official upazila area
(134.16 km2); the geoBoundaries polygon we have is today's land outline (85 km2). So the study area here
is our polygon buffered outward until it covers 134 km2, and land/erosion/accretion are measured on the
post-monsoon masks from scripts/build_river_erosion_masks.py (site haimchar_meghna). Absolute areas
depend on that boundary; the trend and the per-period pattern are what's compared.

Writes .data/research/haimchar_check/summary.json and docs/guides/haimchar-erosion-check.md.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import rasterize

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402

MASK_DIR = settings.DATA_DIR / "reference" / "river_long_masks"
SITE = "haimchar_meghna"
ADM3 = settings.DATA_DIR / "reference" / "admin_boundaries" / "bangladesh_adm3_simplified.geojson"
XLSX = settings.DATA_DIR / "reference" / "haimchar_erosion" / "Haimchar Riverbank Erosion — Household Survey and" / "Area haimchar.xlsx"
OUT = settings.DATA_DIR / "research" / "haimchar_check" / "summary.json"
REPORT_MD = ROOT / "docs" / "guides" / "haimchar-erosion-check.md"
EPOCHS = (1994, 1999, 2004, 2009, 2014, 2019, 2024)
TARGET_KM2 = 134.16


def paper_table() -> list[dict]:
    import pandas as pd
    df = pd.read_excel(XLSX, header=0)
    rows = []
    for _, r in df.iterrows():
        if str(r.iloc[0]).count("-") == 1 and str(r.iloc[0])[:4].isdigit():
            rows.append({"period": str(r.iloc[0]), "y1": int(r.iloc[1]), "y2": int(r.iloc[2]), "land1_km2": float(r.iloc[3]),
                         "land2_km2": float(r.iloc[4]), "erosion_km2": float(r.iloc[6]), "accretion_km2": float(r.iloc[7])})
    return rows


def study_area(crs, transform, shape_hw):
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.ops import transform as shp_transform
    feat = next(f for f in json.loads(ADM3.read_text(encoding="utf-8"))["features"] if f["properties"]["shapeName"] == "Haim Char")
    poly = shp_transform(Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform, shape(feat["geometry"]))
    lo, hi = 0.0, 6000.0
    for _ in range(40):  # buffer distance that brings the area to the official 134 km2
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if poly.buffer(mid).area / 1e6 < TARGET_KM2 else (lo, mid)
    area = poly.buffer(hi)
    mask = rasterize([(area, 1)], out_shape=shape_hw, transform=transform, fill=0, dtype=np.uint8) > 0
    return mask, round(hi), round(poly.area / 1e6, 1)


def footprint_sweep(scenes: dict, pick: dict, distances=(500, 1000, 1500, 2000, 3000)) -> list[dict]:
    """Fixed-footprint check: measure every epoch on one area that doesn't depend on today's shoreline.

    Footprint = pixels that were land in any December 1988-2024, within D m of Haimchar's polygon,
    outside neighbouring upazilas' polygons, and connected (8-neighbour) to Haimchar."""
    from pyproj import Transformer
    from rasterio.features import shapes
    from shapely.geometry import shape
    from shapely.ops import transform as shp_transform, unary_union
    masks = {}
    for y in sorted(scenes):
        if y <= 2024:
            with rasterio.open(scenes[y].path) as src:
                masks[y] = src.read(1)
                tf, crs, shp = src.transform, src.crs, src.shape
    px_km2 = abs(tf.a * tf.e) / 1e6
    feats = json.loads(ADM3.read_text(encoding="utf-8"))["features"]
    to = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    hc = shp_transform(to, shape(next(f for f in feats if f["properties"]["shapeName"] == "Haim Char")["geometry"]))
    others = unary_union([shp_transform(to, shape(f["geometry"])) for f in feats if f["properties"]["shapeName"] != "Haim Char"])
    ras = lambda g: rasterize([(g, 1)], out_shape=shp, transform=tf, fill=0, dtype=np.uint8) > 0
    ever = np.zeros(shp, bool)
    for a in masks.values():
        ever |= a == 1
    not_other = ~ras(others.intersection(hc.buffer(max(distances) + 5000)))
    five = [p for p in paper_table() if p["y2"] - p["y1"] == 5]
    out = []
    for d in distances:
        cand = ever & ras(hc.buffer(d)) & not_other
        parts = [shape(g) for g, _ in shapes(cand.astype(np.uint8), mask=cand, connectivity=8, transform=tf)]
        fp = ras(unary_union([q for q in parts if q.intersects(hc)])) & cand
        land = {e: round(float(((masks[pick[e]] == 1) & fp).sum() * px_km2), 1) for e in pick}
        ero, acc = [], []
        for p in five:
            a, b = masks[pick[p["y1"]]], masks[pick[p["y2"]]]
            ok = fp & (a > 0) & (b > 0)
            ero.append(float(((a == 1) & (b == 2) & ok).sum() * px_km2))
            acc.append(float(((a == 2) & (b == 1) & ok).sum() * px_km2))
        c = lambda u, v: round(float(np.corrcoef(u, v)[0, 1]), 2)
        out.append({"distance_m": d, "footprint_km2": round(float(fp.sum() * px_km2), 1), "land_km2": land,
                    "corr_net_change": c([p["land2_km2"] - p["land1_km2"] for p in five], [land[p["y2"]] - land[p["y1"]] for p in five]),
                    "corr_erosion": c([p["erosion_km2"] for p in five], ero), "corr_accretion": c([p["accretion_km2"] for p in five], acc),
                    "erosion_sum_km2": round(sum(ero), 1), "accretion_sum_km2": round(sum(acc), 1)})
    return out


SEASONAL_DIR = MASK_DIR / f"{SITE}_seasonal"


def seasonal_comparison(area_mask: np.ndarray, px_km2: float) -> dict | None:
    """Same comparison on the dry-season majority composites from scripts/haimchar_seasonal_composite.py."""
    codes = {}
    for e in EPOCHS:
        path = SEASONAL_DIR / f"{e}_composite_water.tif"
        if path.is_file():
            with rasterio.open(path) as src:
                codes[e] = src.read(1)
    if len(codes) < 4:
        return None
    rows = []
    for p in paper_table():
        a, b = p["y1"], p["y2"]
        if a not in codes or b not in codes:
            continue
        ok = area_mask & (codes[a] > 0) & (codes[b] > 0)
        rows.append({"period": p["period"], "y1": a, "y2": b,
                     "their_net_km2": round(p["land2_km2"] - p["land1_km2"], 1),
                     "ours_net_km2": round(float((((codes[b] == 1) & ok).sum() - ((codes[a] == 1) & ok).sum()) * px_km2), 1),
                     "their_erosion_km2": p["erosion_km2"], "ours_erosion_km2": round(float(((codes[a] == 1) & (codes[b] == 2) & ok).sum() * px_km2), 1),
                     "their_accretion_km2": p["accretion_km2"], "ours_accretion_km2": round(float(((codes[a] == 2) & (codes[b] == 1) & ok).sum() * px_km2), 1),
                     "common_coverage_pct": round(float(ok.sum() / area_mask.sum() * 100), 1)})
    five = [r for r in rows if r["y2"] - r["y1"] == 5]
    c = lambda k1, k2: round(float(np.corrcoef([r[k1] for r in five], [r[k2] for r in five])[0, 1]), 2) if len(five) >= 4 else None
    land = {e: round(float(((codes[e] == 1) & area_mask).sum() * px_km2), 1) for e in codes}
    return {"land_km2": land, "periods": rows, "corr_net_change": c("their_net_km2", "ours_net_km2"),
            "corr_erosion": c("their_erosion_km2", "ours_erosion_km2"), "corr_accretion": c("their_accretion_km2", "ours_accretion_km2")}


def main() -> None:
    scenes = dict(bjl.read_scenes(MASK_DIR, SITE))
    if not scenes:
        raise SystemExit("no Haimchar masks yet: run scripts/build_river_erosion_masks.py --site haimchar_meghna")
    pick = {}
    for e in EPOCHS:  # nearest season year within 1 year
        near = sorted((abs(y - e), y) for y in scenes if abs(y - e) <= 1)
        if near:
            pick[e] = near[0][1]
    codes, px_km2, area_mask = {}, None, None
    for e, y in pick.items():
        with rasterio.open(scenes[y].path) as src:
            codes[e] = src.read(1)
            if area_mask is None:
                px_km2 = abs(src.transform.a * src.transform.e) / 1e6
                area_mask, buf_m, poly_km2 = study_area(src.crs, src.transform, (src.height, src.width))
    rows, ours = [], {}
    for e in pick:
        ok = area_mask & (codes[e] > 0)
        ours[e] = {"mask_year": pick[e], "date": scenes[pick[e]].observed_on.isoformat(),
                   "coverage_pct": round(float(ok.sum() / area_mask.sum() * 100), 1),
                   "land_km2": round(float((ok & (codes[e] == 1)).sum() * px_km2), 1)}
    for p in paper_table():
        a, b = p["y1"], p["y2"]
        if a not in pick or b not in pick:
            continue
        ok = area_mask & (codes[a] > 0) & (codes[b] > 0)
        ero = ok & (codes[a] == 1) & (codes[b] == 2)
        acc = ok & (codes[a] == 2) & (codes[b] == 1)
        rows.append({**p, "ours_land1_km2": ours[a]["land_km2"], "ours_land2_km2": ours[b]["land_km2"],
                     "ours_erosion_km2": round(float(ero.sum() * px_km2), 1), "ours_accretion_km2": round(float(acc.sum() * px_km2), 1),
                     "ours_common_coverage_pct": round(float(ok.sum() / area_mask.sum() * 100), 1)})
    five = [r for r in rows if r["y2"] - r["y1"] == 5]

    def corr(k1: str, k2: str) -> float | None:
        a, b = [r[k1] for r in five], [r[k2] for r in five]
        return round(float(np.corrcoef(a, b)[0, 1]), 2) if len(a) >= 4 else None

    res = {"study_area_buffer_m": buf_m, "polygon_km2": poly_km2, "epochs": ours, "periods": rows,
           "corr_erosion": corr("erosion_km2", "ours_erosion_km2"), "corr_accretion": corr("accretion_km2", "ours_accretion_km2"),
           "corr_net_change": None, "footprint_sweep": footprint_sweep(scenes, pick),
           "seasonal_composite": seasonal_comparison(area_mask, px_km2)}
    if len(five) >= 4:
        a = [r["land2_km2"] - r["land1_km2"] for r in five]
        b = [r["ours_land2_km2"] - r["ours_land1_km2"] for r in five]
        res["corr_net_change"] = round(float(np.corrcoef(a, b)[0, 1]), 2)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    lines = ["# Haimchar (Lower Meghna): our masks vs the Mendeley erosion dataset", "",
             "The Mendeley Haimchar dataset (zfrtgjntj2 v3, CC BY 4.0) reports land, erosion and accretion areas for 1994–2024. "
             f"Our study area is Haimchar's polygon buffered by {buf_m} m to the official 134 km², measured on our post-monsoon "
             "Landsat/Sentinel-2 masks (`scripts/compare_haimchar_erosion.py`). Absolute areas depend on the boundary, so compare trends.", "",
             "| Period | Their land (start → end) | Our land | Their erosion | Our erosion | Their accretion | Our accretion | Our coverage |",
             "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['period']} | {r['land1_km2']:.1f} → {r['land2_km2']:.1f} | {r['ours_land1_km2']} → {r['ours_land2_km2']} | "
                     f"{r['erosion_km2']:.1f} | {r['ours_erosion_km2']} | {r['accretion_km2']:.1f} | {r['ours_accretion_km2']} | {r['ours_common_coverage_pct']}% |")
    lines += ["", f"Correlation over the 5-year periods: net land change {res['corr_net_change']}, erosion {res['corr_erosion']}, "
              f"accretion {res['corr_accretion']}.", "",
              "Masks used: " + ", ".join(f"{e} → {v['date']}" for e, v in ours.items()) + ".", "",
              "**Fixed-footprint check.** Every epoch measured on one area: land in any December 1988–2024, within D of Haimchar, "
              "outside neighbouring upazilas, connected to Haimchar.", "",
              "| D | Footprint | Land 1994 → 1999 → 2024 | Corr. net | Corr. erosion | Corr. accretion |", "|---|---|---|---|---|---|"]
    for f in res["footprint_sweep"]:
        lines.append(f"| {f['distance_m']} m | {f['footprint_km2']} km² | {f['land_km2'][1994]} → {f['land_km2'][1999]} → {f['land_km2'][2024]} | "
                     f"{f['corr_net_change']} | {f['corr_erosion']} | {f['corr_accretion']} |")
    lines += [""]
    sc = res["seasonal_composite"]
    if sc:
        lines += ["**Dry-season composites** (every clear Landsat scene Nov–Feb, majority vote per pixel; "
                  "`scripts/haimchar_seasonal_composite.py`):", "",
                  "| Period | Their net | Our net | Their erosion | Our erosion | Their accretion | Our accretion |", "|---|---|---|---|---|---|---|"]
        for r in sc["periods"]:
            lines.append(f"| {r['period']} | {r['their_net_km2']} | {r['ours_net_km2']} | {r['their_erosion_km2']:.1f} | {r['ours_erosion_km2']} | "
                         f"{r['their_accretion_km2']:.1f} | {r['ours_accretion_km2']} |")
        lines += ["", f"Correlation over the 5-year periods: net {sc['corr_net_change']}, erosion {sc['corr_erosion']}, "
                  f"accretion {sc['corr_accretion']}.", ""]
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
