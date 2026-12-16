"""Build HAND (Height Above Nearest Drainage) flood-susceptibility overlays and
validate them against observed Sentinel-1 peak-monsoon flood extents.

Methodology & honest limitations:
  - Terrain: Copernicus DEM GLO-30 (30 m DSM) from .data/reference/copernicus_dem/
    (auto-downloaded via scripts/download_copdem.py when absent), filtered with a
    150 m morphological grey opening to approximate bare-earth ground elevation
    under villages and trees.
  - Drainage network: EC JRC Global Surface Water v1.5 occurrence >= 25%
    (.data/reference/gsw1_5/occurrence_*), avoiding noisy D8 routing on flat
    Bangladesh deltas.
  - Susceptibility classes (excluding permanent water JRC occurrence >= 50%):
      * very_low: HAND <= 1.5 m   (highest low-lying flood susceptibility)
      * low:      1.5 < HAND <= 3.5 m (moderate low-lying flood susceptibility)
  - Validation: Compared over non-permanent-water land against a peak-monsoon
    (Jul-Sep 2024, or Jun-Sep 2022) Sentinel-1 RTC median composite (`sar_water_mask`).
  - Explicit caveat: HAND captures terrain elevation relative to rivers only;
    it does NOT model polders, embankments, BWDB flood walls, or sluice gates.

Outputs:
  .data/research/hand_flood/<region_id>.geojson
  .data/research/hand_flood/summary.json
  docs/guides/hand-flood-susceptibility.md
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import rasterio
from pyproj import Transformer
from rasterio.features import shapes
from rasterio.warp import Resampling, reproject
from shapely.geometry import mapping, shape as shape_geometry
from shapely.ops import transform as transform_geometry

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import analysis, catalog, processing, settings, surface_water, terrain  # noqa: E402
import download_copdem  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "hand_flood"
CACHE_DIR = OUT_DIR / "s1_cache"
REPORT_MD = ROOT / "docs" / "guides" / "hand-flood-susceptibility.md"
DEFAULT_REGIONS = (
    "sunamganj_surma",
    "sariakandi",
    "kazipur",
    "chandpur_meghna",
    "padma_23p62_90p04",
    "teesta_dalia",
    "arial_beel",
)
MIN_POLYGON_AREA_M2 = 20_000.0  # 2 ha minimum to suppress single-cell terrain speckles
SIMPLIFY_TOL_DEG = 0.00025      # ~25 m topological simplification


def _load_jrc_occurrence(region: dict[str, Any], dem_profile: dict[str, Any]) -> np.ndarray:
    shape = (int(dem_profile["height"]), int(dem_profile["width"]))
    out = np.full(shape, np.nan, dtype=np.float32)
    for tile in surface_water.tile_ids_for_bbox(region["bbox"]):
        path = surface_water.file_for("occurrence", tile)
        if not path.is_file():
            continue
        tmp = np.full(shape, np.nan, dtype=np.float32)
        with rasterio.open(path) as src:
            reproject(
                source=rasterio.band(src, 1),
                destination=tmp,
                src_transform=src.transform,
                src_crs=src.crs,
                src_nodata=src.nodata,
                dst_transform=dem_profile["transform"],
                dst_crs=dem_profile["crs"],
                dst_nodata=np.nan,
                resampling=Resampling.nearest,
            )
        valid = np.isfinite(tmp) & (tmp >= 0) & (tmp <= 100)
        fill = valid & ~np.isfinite(out)
        out[fill] = tmp[fill]
    return np.where(np.isfinite(out), out, 0.0).astype(np.float32)


def _fetch_monsoon_s1(region_id: str, region: dict[str, Any], grid: dict[str, Any]) -> tuple[np.ndarray, np.ndarray, list[str]]:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / f"{region_id}_monsoon_s1.npz"
    if cache_path.is_file():
        z = np.load(cache_path)
        return z["vv_db"].astype(np.float32), z["vh_db"].astype(np.float32), list(json.loads(str(z["scenes"])))

    stac = catalog.catalog()
    chosen_items: list[Any] = []
    for window in ("2024-07-01/2024-09-15", "2022-06-15/2022-09-15"):
        items = list(stac.search(
            collections=["sentinel-1-rtc"],
            bbox=region["bbox"],
            datetime=window,
            max_items=24,
        ).items())
        if len(items) >= 3:
            chosen_items = items[:8]
            break
    if not chosen_items and items:
        chosen_items = items[:8]

    vv_stack: list[np.ndarray] = []
    vh_stack: list[np.ndarray] = []
    scene_ids: list[str] = []
    for it in chosen_items:
        try:
            signed = planetary_computer.sign(it)
            vv = analysis._read_asset(signed, "vv", grid)
            vh = analysis._read_asset(signed, "vh", grid)
            vv = np.where((vv > 0) & np.isfinite(vv), vv, np.nan)
            vh = np.where((vh > 0) & np.isfinite(vh), vh, np.nan)
            vv_stack.append(vv)
            vh_stack.append(vh)
            scene_ids.append(it.id)
        except Exception:
            continue
        if len(vv_stack) >= 6:
            break

    h, w = grid["height"], grid["width"]
    if not vv_stack:
        empty = np.full((h, w), np.nan, dtype=np.float32)
        return empty, empty, []

    vv_med = processing.sar_to_db(np.nanmedian(np.stack(vv_stack, axis=0), axis=0))
    vh_med = processing.sar_to_db(np.nanmedian(np.stack(vh_stack, axis=0), axis=0))
    np.savez_compressed(cache_path, vv_db=vv_med, vh_db=vh_med, scenes=json.dumps(scene_ids))
    return vv_med, vh_med, scene_ids


def _binary_metrics(pred: np.ndarray, obs: np.ndarray) -> dict[str, Any]:
    tp = int(np.count_nonzero(pred & obs))
    fp = int(np.count_nonzero(pred & ~obs))
    fn = int(np.count_nonzero(~pred & obs))
    tn = int(np.count_nonzero(~pred & ~obs))
    prec = tp / (tp + fp) if (tp + fp) else 0.0
    rec = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0
    iou = tp / (tp + fp + fn) if (tp + fp + fn) else 0.0
    return {
        "precision": round(prec, 3),
        "recall": round(rec, 3),
        "f1": round(f1, 3),
        "iou": round(iou, 3),
        "pred_area_pct": round(100.0 * (tp + fp) / max(1, tp + fp + fn + tn), 1),
        "obs_flood_pct": round(100.0 * (tp + fn) / max(1, tp + fp + fn + tn), 1),
    }


def _polygonize_tier(mask: np.ndarray, grid: dict[str, Any], tier: str, label: str, hand_range: str) -> list[dict[str, Any]]:
    if not np.any(mask):
        return []
    to_wgs84 = Transformer.from_crs(grid["crs"], "EPSG:4326", always_xy=True).transform
    feats: list[dict[str, Any]] = []
    for geom_json, val in shapes(mask.astype(np.uint8), mask=mask, transform=grid["transform"], connectivity=4):
        if int(val) != 1:
            continue
        geom_utm = shape_geometry(geom_json)
        area_m2 = float(geom_utm.area)
        if geom_utm.is_empty or not geom_utm.is_valid or area_m2 < MIN_POLYGON_AREA_M2:
            continue
        geom_ll = transform_geometry(to_wgs84, geom_utm).simplify(SIMPLIFY_TOL_DEG, preserve_topology=True)
        if geom_ll.is_empty or not geom_ll.is_valid:
            continue
        feats.append({
            "type": "Feature",
            "geometry": mapping(geom_ll),
            "properties": {
                "tier": tier,
                "label": label,
                "hand_range_m": hand_range,
                "area_ha": round(area_m2 / 10_000.0, 2),
            },
        })
    return feats


def build_region(region_id: str) -> dict[str, Any]:
    region = {"id": region_id, **settings.REGIONS[region_id]}
    dem_path = download_copdem.download_one(region_id, overwrite=False)
    with rasterio.open(dem_path) as src:
        dem = src.read(1).astype(np.float32)
        profile = dict(src.profile)
        valid = np.isfinite(dem) & (dem != src.nodata) & (dem > -500) & (dem < 9000)

    grid = {
        "crs": str(profile["crs"]),
        "transform": profile["transform"],
        "width": int(profile["width"]),
        "height": int(profile["height"]),
        "pixel_area_m2": abs(float(profile["transform"].a) * float(profile["transform"].e)),
    }

    jrc_occ = _load_jrc_occurrence(region, profile)
    drain = valid & (jrc_occ >= 25.0)
    drain_thresh = 25
    if int(drain.sum()) < 25:
        drain = valid & (jrc_occ >= 10.0)
        drain_thresh = 10
    if int(drain.sum()) < 10:
        p5 = float(np.percentile(dem[valid], 5))
        drain = valid & (dem <= p5)
        drain_thresh = 0

    hand_m, _ = terrain.compute_hand(dem, drain, valid_mask=valid, bare_earth_window_px=5)
    land = valid & (jrc_occ < 50.0) & np.isfinite(hand_m)
    very_low = land & (hand_m <= 1.5)
    low = land & (hand_m > 1.5) & (hand_m <= 3.5)
    higher = land & (hand_m > 3.5)

    vv_db, vh_db, s1_scenes = _fetch_monsoon_s1(region_id, region, grid)
    s1_eval_mask = land & np.isfinite(vv_db) & np.isfinite(vh_db)
    validation: dict[str, Any] = {"scenes": s1_scenes, "evaluated_land_pixels": int(s1_eval_mask.sum())}
    if int(s1_eval_mask.sum()) >= 100:
        s1_flood_dual = processing.sar_water_mask(vv_db, vh_db) & s1_eval_mask
        s1_flood_vv = (vv_db <= float(settings.SAR_VV_WATER_THRESHOLD_DB)) & s1_eval_mask
        validation["dual_water_le1_5m"] = _binary_metrics(very_low & s1_eval_mask, s1_flood_dual)
        validation["dual_water_le3_5m"] = _binary_metrics((very_low | low) & s1_eval_mask, s1_flood_dual)
        validation["vv_water_le3_5m"] = _binary_metrics((very_low | low) & s1_eval_mask, s1_flood_vv)

        def _rate(m: np.ndarray) -> float | None:
            sub = m & s1_eval_mask
            return round(100.0 * float((s1_flood_dual & sub).sum()) / int(sub.sum()), 1) if np.any(sub) else None

        validation["observed_monsoon_flood_rate_pct"] = {
            "very_low_le1_5m": _rate(very_low),
            "low_1_5_to_3_5m": _rate(low),
            "higher_gt3_5m": _rate(higher),
        }

    # Build low polygons first so very_low draws cleanly on top
    features = _polygonize_tier(low, grid, "low", "Low-lying flood-prone terrain (HAND 1.5–3.5 m)", "1.5–3.5 m")
    features += _polygonize_tier(very_low, grid, "very_low", "Lowest flood-prone terrain (HAND ≤ 1.5 m)", "≤ 1.5 m")

    land_px = max(1, int(land.sum()))
    px_ha = grid["pixel_area_m2"] / 10_000.0
    meta = {
        "region_id": region_id,
        "region_label": region["label"],
        "status": "available",
        "dem_source": "Copernicus DEM GLO-30 (30 m) + 150 m bare-earth grey-opening filter",
        "drainage_source": f"EC JRC Global Surface Water v1.5 occurrence >= {drain_thresh}%",
        "very_low_area_ha": round(int(very_low.sum()) * px_ha, 1),
        "low_area_ha": round(int(low.sum()) * px_ha, 1),
        "very_low_pct_of_land": round(100.0 * int(very_low.sum()) / land_px, 1),
        "low_pct_of_land": round(100.0 * int(low.sum()) / land_px, 1),
        "feature_count": len(features),
        "s1_monsoon_validation": validation,
        "caveat": (
            "Low-lying terrain susceptibility (HAND) — shows elevation above nearby drainage channels only. "
            "Ignores embankments, polders, flood walls, and sluice gates."
        ),
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUT_DIR / f"{region_id}.geojson"
    out_path.write_text(
        json.dumps({"type": "FeatureCollection", "meta": meta, "features": features}, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Built {region_id}: {len(features)} polys ({out_path.stat().st_size // 1024} KB), "
          f"<=1.5m={meta['very_low_pct_of_land']}%, 1.5-3.5m={meta['low_pct_of_land']}%, "
          f"S1 rates={validation.get('observed_monsoon_flood_rate_pct')}", flush=True)
    return meta


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--regions", nargs="+", default=list(DEFAULT_REGIONS))
    args = parser.parse_args()

    results = [build_region(r) for r in args.regions if r in settings.REGIONS]
    summary = {"regions": results}
    (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")

    lines = [
        "# HAND Flood-Susceptibility Layers & Sentinel-1 Monsoon Validation",
        "",
        "*Generated by `scripts/build_hand_flood_layers.py`.* Identifies low-lying floodplain land "
        "most exposed to river overbanking and rainfall ponding using **Height Above Nearest Drainage (HAND)**.",
        "",
        "- **Terrain:** Copernicus DEM GLO-30 (30 m) filtered with a 150 m morphological grey opening to approximate bare-earth ground elevation under trees and village roofs.",
        "- **Drainage:** EC JRC Global Surface Water v1.5 occurrence (>= 25%) to avoid unstable D8 flow-routing artifacts across flat deltas.",
        "- **Important Caveat:** HAND measures relative ground elevation only. **It ignores polders, BWDB embankments, and sluice gates**, so it must be read as *low-lying flood-prone terrain*, not guaranteed flooding.",
        "",
        "## Region Summary & Sentinel-1 Monsoon Check",
        "",
        "| Region | Land ≤ 1.5 m | Land 1.5–3.5 m | S1 flood rate (≤ 1.5 m) | S1 flood rate (1.5–3.5 m) | S1 flood rate (> 3.5 m) | ≤ 3.5 m Recall / Precision |",
        "|---|---:|---:|---:|---:|---:|---|",
    ]
    for m in results:
        val = m.get("s1_monsoon_validation") or {}
        rates = val.get("observed_monsoon_flood_rate_pct") or {}
        m35 = val.get("dual_water_le3_5m") or {}
        lines.append(
            f"| {m['region_label']} | {m['very_low_pct_of_land']}% | {m['low_pct_of_land']}% | "
            f"{rates.get('very_low_le1_5m', '—')}% | {rates.get('low_1_5_to_3_5m', '—')}% | "
            f"{rates.get('higher_gt3_5m', '—')}% | {m35.get('recall', '—')} / {m35.get('precision', '—')} |"
        )
    lines.append("")
    REPORT_MD.parent.mkdir(parents=True, exist_ok=True)
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
