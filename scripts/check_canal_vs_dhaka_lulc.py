"""Check the canal model against independent Dhaka land-cover maps (World Bank EO4SD-Urban, 2006 and 2017).

EO4SD Dhaka LULC VHR (CC BY 4.0, .data/reference/wb_dhaka_lulc) maps "Inland Water" (code 51000) from
very-high-resolution imagery. Water in 2006 that is not water in 2017 is historical encroachment or
drying, mapped by people, independent of our Sentinel-2 threshold labels.

The model can't be run on 2006 imagery (Sentinel-2 starts in 2015), so this is not a forecast test.
It asks two sanity questions:

1. Pixel level: on each Dhaka canal site's latest scan, are the model's high-risk water pixels the ones
   next to (<= 60 m from) water that was lost 2006-2017? Encroachment tends to continue along the same
   fronts, so a sensible risk map should concentrate there. Scored with AUC, against simple baselines.
2. Site level: do sites that lost more of their 2006 water by 2017 also show more loss in our
   2018-2026 labels, and a higher mean model risk?

Writes .data/research/canal_lulc_check/summary.json and docs/guides/canal-dhaka-lulc-check.md.
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from rasterio.features import rasterize

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import select  # noqa: E402

from canalwatchai import canal_fill_forecast as cff, exposure, ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, regions, row_dict  # noqa: E402

LULC = settings.DATA_DIR / "reference" / "wb_dhaka_lulc"
SHP = {2006: LULC / "eo4sd_dhaka_lulcvhr_2006" / "EO4SD_DHAKA_LULCVHR_2006",
       2017: LULC / "eo4sd_dhaka_lulcvhr_2017" / "EO4SD_DHAKA_LULCVHR_2017"}
WATER_CODE = 51000
NEAR_M = 60.0
OUT_DIR = settings.DATA_DIR / "research" / "canal_lulc_check"
REPORT_MD = ROOT / "docs" / "guides" / "canal-dhaka-lulc-check.md"
EVAL_JSON = settings.DATA_DIR / "research" / "canal_fill_eval" / "min270d-19sites-v2" / "evaluation.json"


def water_polys(year: int) -> tuple[list[Any], str]:
    import shapefile
    from pyproj import CRS
    from shapely.geometry import shape
    r = shapefile.Reader(str(SHP[year]))
    crs = CRS.from_wkt(Path(str(SHP[year]) + ".prj").read_text()).to_string()
    polys = [shape(sr.shape.__geo_interface__) for sr in r.iterShapeRecords() if int(sr.record[0]) == WATER_CODE]
    return polys, crs


def extent_ll() -> list[float]:
    import shapefile
    from pyproj import Transformer
    r = shapefile.Reader(str(SHP[2006]))
    t = Transformer.from_crs("EPSG:32646", "EPSG:4326", always_xy=True)
    (w, s), (e, n) = t.transform(r.bbox[0], r.bbox[1]), t.transform(r.bbox[2], r.bbox[3])
    return [w, s, e, n]


def canal_sites() -> list[dict[str, Any]]:
    w, s, e, n = extent_ll()
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(select(regions).where(regions.c.module == "canalwatch")).all()]
    out = []
    for r in rows:
        b = r.get("bbox_json") or r.get("bbox")
        if isinstance(b, str):
            b = json.loads(b)
        if not b:
            continue
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        if w <= cx <= e and s <= cy <= n:
            out.append({"id": r["id"], "label": r.get("label") or r["id"], "bbox": b})
    return out


def latest_analysis(region_id: str) -> dict[str, Any] | None:
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(select(analyses).where(analyses.c.region_id == region_id)).all()]
    best, best_dt = None, ""
    for rec in rows:
        res = rec.get("result_json") or {}
        dt = str((res.get("after") or {}).get("datetime") or "")
        if rec.get("after_raster") and (settings.RESULTS_DIR / str(rec["after_raster"])).is_file() and dt > best_dt:
            best, best_dt = rec, dt
    return best


def _auc(score: np.ndarray, y: np.ndarray) -> float | None:
    y = y.astype(bool)
    n1, n0 = int(y.sum()), int((~y).sum())
    if n1 < 5 or n0 < 5:
        return None
    order = np.argsort(score, kind="mergesort")
    ranks = np.empty(len(score)); ranks[order] = np.arange(1, len(score) + 1)
    # average ties
    _, inv, counts = np.unique(score, return_inverse=True, return_counts=True)
    sums = np.bincount(inv, weights=ranks); ranks = (sums / counts)[inv]
    return float((ranks[y].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def site_check(site: dict[str, Any], water: dict[int, tuple[list[Any], str]]) -> dict[str, Any] | None:
    from pyproj import Transformer
    from shapely.geometry import box as shp_box
    from shapely.ops import transform as shp_transform, unary_union
    rec = latest_analysis(site["id"])
    if not rec:
        return None
    with rasterio.open(settings.RESULTS_DIR / str(rec["after_raster"])) as src:
        bidx = {name: i + 1 for i, name in enumerate(src.descriptions or []) if name}
        h, w, tf, crs = src.height, src.width, src.transform, src.crs
        rd = lambda name, default=0.0: np.where((x := src.read(bidx[name]).astype(np.float32)) <= -9000.0, np.nan, x) if name in bidx else np.full((h, w), default, np.float32)
        am, andbi = rd("after_mndwi", np.nan), rd("after_ndbi", np.nan)
        asp, armse = rd("after_subpixel_water_fraction", np.nan), rd("after_subpixel_unmixing_residual_rmse", 0.05)
        valid = (rd("valid_pair_mask", 1.0) > 0.5) & np.isfinite(am)
        frame = shp_box(*src.bounds).buffer(200)
    geoms = {}
    for year, (polys, pcrs) in water.items():
        t = Transformer.from_crs(pcrs, crs, always_xy=True).transform
        parts = [g for g in (shp_transform(t, p).buffer(0) for p in polys) if g.intersects(frame)]
        geoms[year] = unary_union(parts).intersection(frame) if parts else frame.difference(frame)

    def raster(g: Any) -> np.ndarray:
        if g.is_empty:
            return np.zeros((h, w), bool)
        return rasterize([(g, 1)], out_shape=(h, w), transform=tf, fill=0, dtype=np.uint8) > 0

    masks = {y: raster(g) for y, g in geoms.items()}
    lost_g = geoms[2006].difference(geoms[2017])
    lost = raster(lost_g)
    if masks[2006].sum() < 20:
        return {"site": site["label"], "skipped": "little mapped water in 2006"}
    near = raster(lost_g.buffer(NEAR_M)) if not lost_g.is_empty else np.zeros((h, w), bool)
    # corridor (same as the app): OSM canals buffered 80 m, and core 20 m
    west, south, east, north = site["bbox"]
    corr = np.ones((h, w), bool); core = np.zeros((h, w), bool)
    con = sqlite3.connect(cff.WATERWAYS_DB)
    try:
        rows = con.execute("SELECT w.geojson FROM waterways w JOIN waterways_rtree r ON w.id = r.id "
                           "WHERE r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ?",
                           (west - 0.004, east + 0.004, south - 0.004, north + 0.004)).fetchall()
    finally:
        con.close()
    if rows:
        from shapely.geometry import shape
        to_local = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
        gs = [shp_transform(to_local, shape(json.loads(g))) for (g,) in rows]
        corr = rasterize([(g.buffer(80.0), 1) for g in gs], out_shape=(h, w), transform=tf, fill=0, dtype=np.uint8, all_touched=True) > 0
        core = rasterize([(g.buffer(20.0), 1) for g in gs], out_shape=(h, w), transform=tf, fill=0, dtype=np.uint8, all_touched=True) > 0
    asp_c = np.where(np.isfinite(asp), asp, np.clip((am + 0.2) / 0.6, 0, 1))
    water_px = valid & corr & (am >= float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))) & np.isfinite(andbi)  # same rule as the app
    rr, cc = np.where(water_px)
    if rr.size < 50:
        return {"site": site["label"], "skipped": "too few corridor water pixels"}
    area_km2 = max(0.1, abs(east - west) * 111.32 * np.cos(np.radians((south + north) / 2)) * abs(north - south) * 110.57)
    try:
        bldg = float(exposure.query_exposure_bbox(*site["bbox"]).get("buildings") or 0) / area_km2
    except Exception:
        bldg = 0.0
    month = int(str(((rec.get("result_json") or {}).get("after") or {}).get("datetime") or "2025-01")[5:7])
    dry = 1.0 if month in (11, 12, 1, 2, 3, 4) else 0.0  # same as training and the app
    jrc = ml_classifier._reproject_jrc_occurrence((h, w), tf, crs)
    feats = np.stack([am[rr, cc], andbi[rr, cc], asp_c[rr, cc], np.where(np.isfinite(armse[rr, cc]), armse[rr, cc], 0.05),
                      jrc[rr, cc], core[rr, cc].astype(np.float32), np.full(rr.size, min(2.0, bldg / 1000.0), np.float32),
                      np.full(rr.size, dry, np.float32)], axis=1).astype(np.float32)
    entry = cff._load_canal_mlp()
    import torch
    with torch.no_grad():
        probs = torch.softmax(entry["model"](torch.from_numpy(np.clip((feats - entry["mean"]) / entry["std"], -6, 6))), dim=1).numpy()
    risk = probs[:, 1] + probs[:, 2]
    y = near[rr, cc]
    in_corr_2006 = masks[2006] & corr
    return {
        "site": site["label"], "region_id": site["id"],
        "scan_after": str(((rec.get("result_json") or {}).get("after") or {}).get("datetime") or "")[:10],
        "corridor_water_px": int(rr.size), "near_past_loss_px": int(y.sum()),
        "share_2006_corridor_water_lost_by_2017": round(float((lost & corr).sum() / max(1, in_corr_2006.sum())), 3),
        "mean_model_risk": round(float(risk.mean()), 3),
        "auc_model_risk": _r(_auc(risk, y)),
        "auc_model_fill": _r(_auc(probs[:, 1], y)),
        "auc_model_choke": _r(_auc(probs[:, 2], y)),
        "auc_low_mndwi": _r(_auc(-am[rr, cc], y)),
        "auc_low_jrc": _r(_auc(-jrc[rr, cc], y)),
        "auc_high_ndbi": _r(_auc(andbi[rr, cc], y)),
        "top10_risk_near_loss_pct": round(float(y[risk >= np.percentile(risk, 90)].mean() * 100), 1),
        "base_near_loss_pct": round(float(y.mean() * 100), 1),
    }


def _r(v: float | None) -> float | None:
    return None if v is None else round(v, 3)


def _spearman(a: list[float], b: list[float]) -> float | None:
    if len(a) < 4:
        return None
    return round(float(np.corrcoef(np.argsort(np.argsort(a)), np.argsort(np.argsort(b)))[0, 1]), 2)


def main() -> None:
    water = {y: water_polys(y) for y in SHP}
    print({y: len(v[0]) for y, v in water.items()}, "water polygons", flush=True)
    sites = canal_sites()
    print(f"{len(sites)} canal sites inside the VHR extent", flush=True)
    folds = {}
    if EVAL_JSON.is_file():
        for f in json.loads(EVAL_JSON.read_text(encoding="utf-8"))["leave_one_pilot_out"]["folds"]:
            folds[f["held_out"]] = f
    results = []
    for s in sites:
        r = site_check(s, water)
        if r:
            key = next((k for k in folds if k == s["id"] or k in s["id"] or s["id"] in k), None)
            if key and "skipped" not in r:
                r["label_loss_rate_2018_2026"] = folds[key]["loss_rate"]
                r["unseen_site_auc"] = folds[key]["auc_mlp"]
            results.append(r)
            print(json.dumps(r), flush=True)
    ok = [r for r in results if "skipped" not in r]
    pooled = {k: _r(float(np.mean([r[k] for r in ok if r.get(k) is not None]))) for k in ("auc_model_risk", "auc_low_mndwi", "auc_low_jrc", "auc_high_ndbi")} if ok else {}
    with_lab = [r for r in ok if "label_loss_rate_2018_2026" in r]
    site_level = {
        "n_sites": len(with_lab),
        "spearman_lulc_loss_vs_label_loss": _spearman([r["share_2006_corridor_water_lost_by_2017"] for r in with_lab], [r["label_loss_rate_2018_2026"] for r in with_lab]),
        "spearman_lulc_loss_vs_model_risk": _spearman([r["share_2006_corridor_water_lost_by_2017"] for r in ok], [r["mean_model_risk"] for r in ok]),
    }
    res = {"sites": results, "mean_site_auc": pooled, "site_level": site_level, "near_m": NEAR_M}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "summary.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    lines = ["# Canal model vs World Bank Dhaka land cover (2006 → 2017)", "",
             "EO4SD-Urban Dhaka LULC VHR maps (World Bank, CC BY 4.0) mark *Inland Water* in 2006 and 2017. Water present in 2006 but "
             "gone by 2017 is historical encroachment or drying, mapped independently of our Sentinel-2 labels. The model can't be run "
             "on 2006 imagery, so this is a sanity check, not a forecast test (`scripts/check_canal_vs_dhaka_lulc.py`).", "",
             f"**Pixel level.** On each site's latest scan, are the model's high-risk canal-water pixels the ones within {int(NEAR_M)} m of "
             "2006–2017 water loss?", "",
             "| Site | Scan | 2006 corridor water lost by 2017 | AUC model risk | AUC low MNDWI | AUC low JRC | AUC high NDBI | Top-10% risk near past loss | Base rate |",
             "|---|---|---|---|---|---|---|---|---|"]
    for r in results:
        if "skipped" in r:
            lines.append(f"| {r['site']} | — | skipped: {r['skipped']} | | | | | | |")
            continue
        lines.append(f"| {r['site']} | {r['scan_after']} | {r['share_2006_corridor_water_lost_by_2017']:.0%} | {r['auc_model_risk']} | {r['auc_low_mndwi']} | "
                     f"{r['auc_low_jrc']} | {r['auc_high_ndbi']} | {r['top10_risk_near_loss_pct']}% | {r['base_near_loss_pct']}% |")
    if pooled:
        lines += ["", f"Mean over sites: model {pooled['auc_model_risk']}, low MNDWI {pooled['auc_low_mndwi']}, low JRC {pooled['auc_low_jrc']}, "
                  f"high NDBI {pooled['auc_high_ndbi']}.", ""]
    lines += [f"**Site level** ({site_level['n_sites']} sites with labels): rank correlation of 2006–2017 mapped loss with our 2018–2026 label loss "
              f"rate = {site_level['spearman_lulc_loss_vs_label_loss']}; with mean model risk = {site_level['spearman_lulc_loss_vs_model_risk']}.", ""]
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps({"mean_site_auc": pooled, "site_level": site_level}, indent=1))


if __name__ == "__main__":
    main()
