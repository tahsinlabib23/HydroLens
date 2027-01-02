"""Predictive urban canal filling & vegetation choking forecaster.

Fuses:
  1. Chronological satellite analyses (water loss, bare/built fill, vegetation blockage)
  2. Early-warning subpixel water-fraction decline & NDBI encroachment signal
  3. Cached v4 ResSE-ASPP U-Net semantic probabilities (when cached for the latest scan)
  4. Local 12M-feature OSM urban development pressure (building & road density)
  5. 1984–2024 JRC historical water-loss transitions & Bangladesh seasonal pressure
"""
from __future__ import annotations

import json
import logging
import math
import sqlite3
import threading
import time
from collections import defaultdict
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize, shapes
from rasterio.transform import Affine, rowcol
from shapely.geometry import mapping, shape
from shapely.ops import transform as transform_geometry
from sqlalchemy import select

from . import canal_fill_features, exposure, ml_classifier, settings, surface_water
from .database import ANALYSIS_FACTS, analyses, engine, row_dict
from .land_units import estimated_land_units

logger = logging.getLogger("canalwatchai.canal_forecast")
BANGLADESH_TIMEZONE = ZoneInfo("Asia/Dhaka")

_CANAL_MLP_CACHE: dict[str, Any] = {}
_CANAL_GBDT_CACHE: dict[str, Any] = {}
WATERWAYS_DB = settings.DATA_DIR / "reference" / "bangladesh_osm_waterways.sqlite"
CANAL_GBDT_CKPT = ml_classifier.MODELS_DIR / "canal_fill_gbdt_v3.joblib"
if not CANAL_GBDT_CKPT.exists():
    CANAL_GBDT_CKPT = ml_classifier.MODELS_DIR / "canal_fill_gbdt_v2.joblib"
GBDT_ARCHES = ("canal_fill_gbdt_v2", "canal_fill_gbdt_v3")
CANAL_MLP_CKPT = ml_classifier.MODELS_DIR / "canal_fill_mlp_v1.pt"
# Pairs closer than this are seasonal snapshots, not evidence of a yearly narrowing rate.
MIN_RATE_SPAN_YEARS = 0.75


def _load_canal_gbdt():
    if not CANAL_GBDT_CKPT.is_file():
        return None
    mtime = CANAL_GBDT_CKPT.stat().st_mtime
    if _CANAL_GBDT_CACHE.get("mtime") == mtime:
        return _CANAL_GBDT_CACHE["entry"]
    import joblib

    bundle = joblib.load(CANAL_GBDT_CKPT)
    mjson = {}
    if CANAL_GBDT_CKPT.with_suffix(".metrics.json").is_file():
        try:
            mjson = json.loads(CANAL_GBDT_CKPT.with_suffix(".metrics.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            pass
    entry = {
        "arch": "canal_fill_gbdt_v3" if bundle.get("use_item4b") else CANAL_GBDT_CKPT.stem,
        "model": bundle["model"],
        "feature_names": list(bundle["feature_names"]),
        "use_item3": bool(bundle.get("use_item3", False)),
        "use_item4": bool(bundle.get("use_item4", False)),
        "use_item4b": bool(bundle.get("use_item4b", False)),
        "platt": bundle.get("platt") or mjson.get("platt") or {},
        "metrics": mjson,
    }
    _CANAL_GBDT_CACHE["mtime"] = mtime
    _CANAL_GBDT_CACHE["entry"] = entry
    return entry


def _load_canal_mlp():
    if not CANAL_MLP_CKPT.is_file():
        return None
    mtime = CANAL_MLP_CKPT.stat().st_mtime
    if _CANAL_MLP_CACHE.get("mtime") == mtime:
        return _CANAL_MLP_CACHE["entry"]
    import torch
    import torch.nn as nn

    class CanalFillMLP(nn.Module):
        def __init__(self, in_dim: int = 8, hidden: int = 48, num_classes: int = 3) -> None:
            super().__init__()
            self.net = nn.Sequential(
                nn.Linear(in_dim, hidden),
                nn.BatchNorm1d(hidden),
                nn.ReLU(inplace=True),
                nn.Dropout(0.15),
                nn.Linear(hidden, hidden),
                nn.BatchNorm1d(hidden),
                nn.ReLU(inplace=True),
                nn.Dropout(0.10),
                nn.Linear(hidden, num_classes),
            )

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            return self.net(x)

    ckpt = torch.load(CANAL_MLP_CKPT, map_location="cpu", weights_only=False)
    model = CanalFillMLP(in_dim=len(ckpt["feature_names"]), hidden=48, num_classes=len(ckpt["classes"]))
    model.load_state_dict(ckpt["model_state_dict"])
    model.eval()
    mjson = {}
    if CANAL_MLP_CKPT.with_suffix(".metrics.json").is_file():
        try:
            mjson = json.loads(CANAL_MLP_CKPT.with_suffix(".metrics.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            pass
    entry = {
        "arch": "canal_fill_mlp_v1",
        "model": model,
        "feature_names": list(ckpt["feature_names"]),
        "mean": np.asarray(ckpt["mean"], dtype=np.float32),
        "std": np.maximum(np.asarray(ckpt["std"], dtype=np.float32), 1e-4),
        "platt": mjson.get("platt") or {},
        "metrics": mjson,
    }
    _CANAL_MLP_CACHE["mtime"] = mtime
    _CANAL_MLP_CACHE["entry"] = entry
    return entry


def _active_canal_ml_entry():
    return _load_canal_gbdt() or _load_canal_mlp()


# Detection cut-off and its hand-checked result on all 509 checked canal/pond points (scripts/canal_segment_test.py,
# docs/guides/canal-segments.md): sub-pixel water-fraction loss >= 0.4 flagged 107 points, 38 real filling/choking
# (36%; base rate 17%), catching 38 of 85 real changes; AUC 0.75. Most false alarms were still (muddy) water.
# The earlier 81-point Khulna audit (18 of 21 right, AUC 0.95) was a smaller, easier sample.
DETECT_SUBPIXEL_LOSS = 0.4
DETECTION_VALIDATION = {"points_checked": 509, "flagged": 107, "flagged_real": 38, "real_changes": 85, "caught": 38,
                        "auc_real_vs_water_and_fields": 0.75, "base_rate": 0.17,
                        "source": "docs/guides/canal-segments.md"}
# The 12-month forecast on the same 81 points: no better than a guess for real filling.
FORECAST_VALIDATION = {"points_checked": 81, "auc_real_vs_water": 0.52, "auc_real_vs_water_and_fields": 0.45,
                       "auc_vs_training_rule": 0.77, "source": "docs/guides/canal-label-audit-khulna.md"}


def _compute_corridor_and_ml(
    bbox: list[float],
    latest_rec: dict[str, Any] | None,
    building_density_km2: float,
    dry_flag: float,
    region_id: str | None = None,
    region_rows: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Mask latest scan strictly to OSM 80 m canal corridor and run winning Canal Fill ML predictor."""
    if not latest_rec or not latest_rec.get("after_raster"):
        return {}
    rpath = settings.RESULTS_DIR / str(latest_rec["after_raster"])
    if not rpath.is_file():
        return {}

    try:
        with rasterio.open(rpath) as src:
            desc = list(src.descriptions or [])
            bidx = {name: i + 1 for i, name in enumerate(desc) if name}
            if "after_mndwi" not in bidx or "valid_pair_mask" not in bidx:
                return {}
            h, w = src.height, src.width
            pixel_ha = abs(src.transform.a * src.transform.e) / 10_000.0
            # rasters store nodata as -9999; make it NaN so it is never fed to the model as a value
            rd = lambda name, default=0.0: (np.where(src.read(bidx[name], masked=False) <= -9000.0, np.nan, src.read(bidx[name], masked=False)).astype(np.float32)
                                            if name in bidx else np.full((h, w), default, dtype=np.float32))

            am = rd("after_mndwi", np.nan)
            andbi = rd("after_ndbi", np.nan)
            absi = rd("after_bsi", np.nan)
            andvi = rd("after_ndvi", np.nan)
            valid = (rd("valid_pair_mask", 1.0) > 0.5) & np.isfinite(am)
            if "subpixel_water_fraction_loss" in bidx:  # empty under cloud, where only radar could see
                valid &= np.isfinite(rd("subpixel_water_fraction_loss", np.nan))
            wloss = rd("water_loss", 0.0) > 0.5
            asp = rd("after_subpixel_water_fraction", np.nan)
            armse = rd("after_subpixel_unmixing_residual_rmse", 0.05)

            # Build OSM 80 m canal corridor mask
            corr = np.ones((h, w), dtype=bool)
            core = np.zeros((h, w), dtype=bool)
            has_osm_corridor = False
            if WATERWAYS_DB.is_file():
                west, south, east, north = bbox
                pad = 0.004
                con = sqlite3.connect(WATERWAYS_DB)
                try:
                    rows = con.execute(
                        "SELECT w.geojson FROM waterways w JOIN waterways_rtree r ON w.id = r.id "
                        "WHERE r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ?",
                        (west - pad, east + pad, south - pad, north + pad),
                    ).fetchall()
                finally:
                    con.close()
                if rows:
                    to_local = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True).transform
                    geoms_80, geoms_20 = [], []
                    for (gj_raw,) in rows:
                        try:
                            g = transform_geometry(to_local, shape(json.loads(gj_raw)))
                            if not g.is_empty:
                                geoms_80.append((g.buffer(80.0), 1))
                                geoms_20.append((g.buffer(20.0), 1))
                        except Exception:
                            continue
                    if geoms_80:
                        corr = rasterize(geoms_80, out_shape=(h, w), transform=src.transform, fill=0, dtype=np.uint8, all_touched=True) > 0
                        core = rasterize(geoms_20, out_shape=(h, w), transform=src.transform, fill=0, dtype=np.uint8, all_touched=True) > 0
                        has_osm_corridor = True

            c_valid = valid & corr
            has_soil = "after_ndbi" in bidx or "after_bsi" in bidx
            c_water = c_valid & (am >= 0.05)
            c_loss = c_valid & wloss
            c_bare = c_loss & ((andbi >= 0.0) | (absi >= 0.05))
            c_veg = c_loss & (~c_bare) & (andvi >= 0.25)

            spl = rd("subpixel_water_fraction_loss", np.nan) if "subpixel_water_fraction_loss" in bidx else None
            detected_ha = checked_ha = None
            if spl is not None and has_osm_corridor:
                core_valid = valid & core & np.isfinite(spl)
                checked_ha = round(int(np.count_nonzero(core_valid)) * pixel_ha, 3)
                detected_ha = round(int(np.count_nonzero(core_valid & (spl >= DETECT_SUBPIXEL_LOSS))) * pixel_ha, 3)

            out: dict[str, Any] = {
                "has_osm_corridor": has_osm_corridor,
                "detected_loss_ha": detected_ha,
                "detected_checked_ha": checked_ha,
                "corridor_water_ha": round(int(np.count_nonzero(c_water)) * pixel_ha, 3),
                "corridor_loss_ha": round(int(np.count_nonzero(c_loss)) * pixel_ha, 3),
                "corridor_bare_fill_ha": round(int(np.count_nonzero(c_bare)) * pixel_ha, 3) if has_soil and c_valid.any() else None,
                "corridor_veg_blockage_ha": round(int(np.count_nonzero(c_veg)) * pixel_ha, 3) if has_soil and "after_ndvi" in bidx and c_valid.any() else None,
            }

            ml_entry = _active_canal_ml_entry()
            if ml_entry is not None and np.any(c_valid):
                asp_clean = np.where(np.isfinite(asp), asp, np.clip((am + 0.2) / 0.6, 0.0, 1.0)).astype(np.float32)
                armse_clean = np.where(np.isfinite(armse), armse, 0.05).astype(np.float32)
                water_thr = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))
                # same candidates as training: water by the analysis rule (MNDWI >= threshold)
                water_px = c_valid & (am >= water_thr) & np.isfinite(andbi)
                rr, cc = np.where(water_px)
                if rr.size >= 10:
                    jrc = ml_classifier._reproject_jrc_occurrence((h, w), src.transform, src.crs)
                    bldg_norm = min(2.0, building_density_km2 / 1000.0)
                    if ml_entry["arch"] in GBDT_ARCHES:
                        clean = lambda a: np.where(np.isfinite(a), a, 0.0).astype(np.float32)
                        grid_map: dict[str, np.ndarray] = {
                            "t_mndwi": clean(am),
                            "t_ndbi": clean(andbi),
                            "t_subpixel_water_fraction": asp_clean,
                            "t_unmixing_rmse": armse_clean,
                            "jrc_water_occurrence": clean(jrc),
                            "in_core_channel": core.astype(np.float32),
                            "osm_bldg_density_norm": np.full((h, w), bldg_norm, dtype=np.float32),
                            "dry_season_flag": np.full((h, w), dry_flag, dtype=np.float32),
                            **canal_fill_features.compute_multiscale_grids(
                                am, andbi, asp_clean, jrc, core, water_threshold=water_thr
                            ),
                        }
                        if ml_entry.get("use_item3"):
                            d_bldg, d_road = canal_fill_features.osm_proximity_grids(bbox, (h, w), src.crs, src.transform)
                            vv_a = rd("after_vv_db", np.nan)
                            vh_a = rd("after_vh_db", np.nan)
                            s_ok = np.isfinite(vv_a) & np.isfinite(vh_a)
                            grid_map.update({
                                "dist_bldg_norm": d_bldg,
                                "dist_road_norm": d_road,
                                "sar_vv_norm": np.where(s_ok, np.clip((vv_a + 12.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32),
                                "sar_vh_norm": np.where(s_ok, np.clip((vh_a + 18.0) / 8.0, -3.0, 3.0), 0.0).astype(np.float32),
                                "sar_avail": s_ok.astype(np.float32),
                            })
                        if ml_entry.get("use_item4") or ml_entry.get("use_item4b"):
                            rid_eff = str(region_id or latest_rec.get("region_id") or "")
                            ref_d = canal_fill_features._scene_date(str(latest_rec.get("after_item") or ""))
                            trends = canal_fill_features.historical_spectral_trends(
                                region_rows or [],
                                rid_eff,
                                ref_d,
                                am,
                                andbi if ml_entry.get("use_item4b") else None,
                                andvi if ml_entry.get("use_item4b") else None,
                                (h, w),
                            )
                            grid_map.update(trends)
                        X_tab = np.stack([grid_map[n][rr, cc] for n in ml_entry["feature_names"]], axis=1).astype(np.float32)
                        probs = ml_entry["model"].predict_proba(X_tab).astype(np.float32)
                    else:
                        feats = np.stack([
                            am[rr, cc],
                            andbi[rr, cc],
                            asp_clean[rr, cc],
                            armse_clean[rr, cc],
                            jrc[rr, cc],
                            core[rr, cc].astype(np.float32),
                            np.full(rr.size, bldg_norm, dtype=np.float32),
                            np.full(rr.size, dry_flag, dtype=np.float32),
                        ], axis=1).astype(np.float32)
                        xn = np.clip((feats - ml_entry["mean"]) / ml_entry["std"], -6.0, 6.0)
                        import torch
                        with torch.no_grad():
                            probs = torch.softmax(ml_entry["model"](torch.from_numpy(xn)), dim=1).numpy()
                    platt = ml_entry.get("platt") or (ml_entry.get("metrics") or {}).get("platt") or {}

                    def _cal(pr: np.ndarray, key: str) -> np.ndarray:
                        # Raw class-weighted probabilities are inflated; apply held-out Platt calibration when available.
                        c = platt.get(key)
                        if not c:
                            return pr
                        z = np.log(np.clip(pr, 1e-6, 1 - 1e-6) / np.clip(1 - pr, 1e-6, 1))
                        return 1.0 / (1.0 + np.exp(-np.clip(float(c["a"]) * z + float(c["b"]), -30, 30)))

                    fill_p = _cal(probs[:, 1], "fill")
                    choke_p = _cal(probs[:, 2], "choke")
                    tot_p = np.clip(fill_p + choke_p, 0.0, 1.0)

                    out["ml_model_active"] = ml_entry["arch"]
                    out["ml_fill_prob_pct"] = round(float(np.mean(fill_p)) * 100.0, 1)
                    out["ml_choke_prob_pct"] = round(float(np.mean(choke_p)) * 100.0, 1)
                    out["ml_probabilities_calibrated"] = bool(platt)
                    out["ml_roc_auc"] = ml_entry["metrics"].get("encroachment_roc_auc")
                    out["ml_precision_at_10pct"] = ml_entry["metrics"].get("precision_at_top10_pct")

                    # Polygonize highest-risk open canal water patches for map hotspot overlay
                    pixel_area_m2 = abs(float(src.transform.a) * float(src.transform.e))
                    tot_grid = np.zeros((h, w), dtype=np.float32)
                    fill_grid = np.zeros((h, w), dtype=np.float32)
                    choke_grid = np.zeros((h, w), dtype=np.float32)
                    tot_grid[rr, cc] = tot_p
                    fill_grid[rr, cc] = fill_p
                    choke_grid[rr, cc] = choke_p

                    tier_grid = np.zeros((h, w), dtype=np.uint8)
                    tier_grid[rr, cc] = np.where(
                        tot_p >= 0.45, 3, np.where(tot_p >= 0.30, 2, np.where(tot_p >= 0.18, 1, 0))
                    ).astype(np.uint8)
                    if int(np.count_nonzero(tier_grid > 0)) < 10 and tot_p.size >= 10:
                        q90 = float(np.quantile(tot_p, 0.90))
                        if q90 >= 0.10:
                            tier_grid[rr, cc] = np.where(tot_p >= q90, 1, 0).astype(np.uint8)

                    risk_features: list[dict[str, Any]] = []
                    if np.any(tier_grid > 0):
                        to_wgs = Transformer.from_crs(src.crs, "EPSG:4326", always_xy=True).transform
                        tier_names = {3: "very_high", 2: "high", 1: "moderate"}
                        for geom_dict, tier_val in shapes(tier_grid, mask=tier_grid > 0, transform=src.transform, connectivity=4):
                            t_int = int(tier_val)
                            if t_int not in tier_names:
                                continue
                            geom_local = shape(geom_dict)
                            if geom_local.is_empty or float(geom_local.area) < 2.0 * pixel_area_m2:
                                continue
                            minx, miny, maxx, maxy = geom_local.bounds
                            r_a, c_a = rowcol(src.transform, minx, maxy)
                            r_b, c_b = rowcol(src.transform, maxx, miny)
                            r0 = max(0, min(r_a, r_b))
                            r1 = min(h, max(r_a, r_b) + 1)
                            c0 = max(0, min(c_a, c_b))
                            c1 = min(w, max(c_a, c_b) + 1)
                            if r1 <= r0 or c1 <= c0:
                                continue
                            sub_tr = src.transform * Affine.translation(c0, r0)
                            poly_mask = (
                                rasterize([(geom_local, 1)], out_shape=(r1 - r0, c1 - c0), transform=sub_tr, fill=0, dtype=np.uint8, all_touched=True) > 0
                            ) & (tier_grid[r0:r1, c0:c1] == t_int)
                            if not np.any(poly_mask):
                                continue
                            m_loss = float(np.mean(tot_grid[r0:r1, c0:c1][poly_mask])) * 100.0
                            m_fill = float(np.mean(fill_grid[r0:r1, c0:c1][poly_mask])) * 100.0
                            m_choke = float(np.mean(choke_grid[r0:r1, c0:c1][poly_mask])) * 100.0
                            area_m2 = float(geom_local.area)
                            geom_wgs = transform_geometry(to_wgs, geom_local)
                            risk_features.append({
                                "type": "Feature",
                                "geometry": mapping(geom_wgs),
                                "properties": {
                                    "risk_class": tier_names[t_int],
                                    "mean_loss_prob_pct": round(m_loss, 1),
                                    "mean_fill_prob_pct": round(m_fill, 1),
                                    "mean_choke_prob_pct": round(m_choke, 1),
                                    "dominant_threat": "earth_or_built_fill" if m_fill >= m_choke else "vegetation_choking",
                                    "area_m2": round(area_m2, 1),
                                    "model_active": ml_entry["arch"],
                                },
                            })
                        risk_features.sort(
                            key=lambda f: f["properties"]["mean_loss_prob_pct"] * math.sqrt(max(f["properties"]["area_m2"], 1.0)),
                            reverse=True,
                        )
                        risk_features = risk_features[:80]
                    out["forward_risk_hotspots_geojson"] = {
                        "type": "FeatureCollection",
                        "features": risk_features,
                        "metadata": {"model": ml_entry["arch"], "feature_count": len(risk_features)},
                    }
            return out
    except Exception:
        return {}


def _load_multiyr_sentinel2(region_id: str) -> list[dict[str, Any]]:
    path = settings.DATA_DIR / "reference" / "sentinel2_multiyr" / f"{region_id}.json"
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        obs = data.get("observations") or []
        return sorted(
            [o for o in obs if isinstance(o, dict) and o.get("water_area_ha") is not None and o.get("year_float") is not None],
            key=lambda o: float(o["year_float"]),
        )
    except (OSError, json.JSONDecodeError, TypeError, ValueError):
        return []


def _season_matched_multiyr_stats(obs: list[dict[str, Any]]) -> dict[str, Any]:
    water_slopes: list[float] = []
    bare_slopes: list[float] = []
    ndbi_slopes: list[float] = []
    bt_errors: list[float] = []
    for season in ("dry", "post_monsoon"):
        pts = [o for o in obs if o.get("season") == season]
        if len(pts) < 3 or (float(pts[-1]["year_float"]) - float(pts[0]["year_float"])) < 1.5:
            continue
        t = np.asarray([float(p["year_float"]) for p in pts], dtype=np.float64)
        w = np.asarray([float(p["water_area_ha"]) for p in pts], dtype=np.float64)
        water_slopes.append(float(np.polyfit(t - t[0], w, 1)[0]))
        bare_pts = [p for p in pts if p.get("bare_built_area_ha") is not None]
        if len(bare_pts) >= 3:
            tb = np.asarray([float(p["year_float"]) for p in bare_pts], dtype=np.float64)
            b = np.asarray([float(p["bare_built_area_ha"]) for p in bare_pts], dtype=np.float64)
            bare_slopes.append(float(np.polyfit(tb - tb[0], b, 1)[0]))
        ndbi_pts = [p for p in pts if p.get("ndbi_mean") is not None]
        if len(ndbi_pts) >= 3:
            tn = np.asarray([float(p["year_float"]) for p in ndbi_pts], dtype=np.float64)
            yn = np.asarray([float(p["ndbi_mean"]) for p in ndbi_pts], dtype=np.float64)
            ndbi_slopes.append(float(np.polyfit(tn - tn[0], yn, 1)[0]))
        # Walk-forward 1-step backtest within same season
        if len(pts) >= 4:
            for i in range(3, len(pts)):
                slope_i, inter_i = np.polyfit(t[:i] - t[0], w[:i], 1)
                pred_i = float(inter_i + slope_i * (t[i] - t[0]))
                bt_errors.append(abs(float(w[i]) - pred_i))

    if not water_slopes:
        return {"available": False}
    return {
        "available": True,
        "narrowing_ha_yr": round(max(0.0, -float(np.mean(water_slopes))), 3),
        "bare_fill_slope_ha_yr": round(float(np.mean(bare_slopes)), 3) if bare_slopes else None,
        "ndbi_slope_yr": round(float(np.mean(ndbi_slopes)), 4) if ndbi_slopes else None,
        "backtest_mae_ha": round(float(np.mean(bt_errors)), 3) if bt_errors else None,
    }


def _risk_tier(score: float) -> str:
    if score >= 75.0:
        return "critical"
    if score >= 50.0:
        return "high"
    if score >= 28.0:
        return "moderate"
    return "low"


def _parse_iso(raw: Any) -> datetime | None:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(BANGLADESH_TIMEZONE)  # dates are shown, and matched, as Bangladesh days
    except ValueError:
        return None


def _latest_cached_ml(analysis_id: str) -> dict[str, Any] | None:
    cache_dir = ml_classifier.ML_CACHE_DIR
    if not cache_dir.is_dir():
        return None
    matches = sorted(
        cache_dir.glob(f"{analysis_id}_*.json"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for path in matches:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and data.get("class_summary"):
                return data
        except (OSError, json.JSONDecodeError):
            continue
    return None


def _metric_ha(metrics: dict[str, Any], key: str) -> float | None:
    """The measured area, or None when this check did not measure it."""
    item = metrics.get(key)
    if isinstance(item, dict) and item.get("area_hectares") is not None:
        return max(0.0, float(item["area_hectares"]))
    return None


def _rounded(value: float | None, digits: int = 3) -> float | None:
    return None if value is None else round(float(value), digits)


MIN_TREND_COVERAGE = 90.0  # percent of the place that must be clear


def _rank_hotspots(geojson_obj: dict[str, Any] | None, *, max_items: int = 10) -> list[dict[str, Any]]:
    if not isinstance(geojson_obj, dict):
        return []
    ranked: list[dict[str, Any]] = []
    outlines: list[Any] = []
    for idx, feat in enumerate(geojson_obj.get("features") or []):
        props = feat.get("properties") or {}
        geom_raw = feat.get("geometry")
        if not geom_raw:
            continue
        raw_cls = str(props.get("predicted_class") or props.get("class") or "")
        if "bare" in raw_cls or "built" in raw_cls or "ndbi" in raw_cls or "sar_structure" in raw_cls:
            threat_type = "earth_or_built_fill"
            weight = 1.35
        elif "veg" in raw_cls or "sediment" in raw_cls:
            threat_type = "vegetation_choking"
            weight = 1.05
        elif "water_to_land" in raw_cls:
            threat_type = "water_loss_zone"
            weight = 1.0
        else:
            continue

        area_ha = float(props.get("area_hectares") or (float(props.get("area_m2") or 0.0) / 10_000.0))
        if area_ha <= 0.0:
            continue
        prob = props.get("probability")
        score = min(99.0, round(math.log1p(area_ha * 100.0) * 10.0 * weight, 1))  # 1 ha about 46, 100 ha about 92
        try:
            outline = shape(geom_raw)
            c = outline.representative_point()
            lon, lat = round(float(c.x), 5), round(float(c.y), 5)
        except Exception:
            outline, lon, lat = None, None, None
        outlines.append(outline)

        ranked.append({
            "rank": idx + 1,
            "threat_type": threat_type,
            "source_class": raw_cls,
            "risk_score": score,
            "area_ha": round(area_ha, 3),
            "area_katha": round(area_ha * 149.49, 1),
            "probability": None if prob is None else round(float(prob), 2),
            "lat": lat,
            "lon": lon,
        })

    order = sorted(range(len(ranked)), key=lambda i: (ranked[i]["risk_score"], ranked[i]["area_ha"]), reverse=True)
    kept: list[int] = []
    for i in order:  # the same spot is saved as "water lost" and again as its cause: list it once
        if len(kept) == max_items:
            break
        mine = outlines[i]
        if mine is not None and any(outlines[k] is not None and (outlines[k].contains(mine.representative_point())
                                    or mine.contains(outlines[k].representative_point())) for k in kept):
            continue
        kept.append(i)
    return [{**ranked[i], "rank": n} for n, i in enumerate(kept, start=1)]


_recent_forecasts: dict[str, tuple[Any, dict[str, Any]]] = {}
_forecast_locks: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)


def cached_forecast(region: dict[str, Any]) -> dict[str, Any]:
    """forecast_region takes 5-13 s, so repeat views get the last answer until something it reads changes: the place's
    saved checks, the AI land maps, the yearly satellite series, or the day."""
    region_id = str(region["id"])
    with engine.connect() as conn:
        checks = tuple(conn.execute(select(analyses.c.id).where(analyses.c.region_id == region_id).order_by(analyses.c.id)).scalars())
    files = (ml_classifier.ML_CACHE_DIR, settings.DATA_DIR / "reference" / "sentinel2_multiyr" / f"{region_id}.json")
    key = (checks, str(region["bbox"]), datetime.now(BANGLADESH_TIMEZONE).date(), tuple(f.stat().st_mtime_ns if f.exists() else 0 for f in files))
    with _forecast_locks[region_id]:  # a visitor who comes while it is being made waits for that one
        hit = _recent_forecasts.get(region_id)
        if hit is None or hit[0] != key:
            hit = _recent_forecasts[region_id] = (key, forecast_region(region))
    return hit[1]


def keep_ready(places: Callable[[], list[dict[str, Any]]], every_s: float = 900.0) -> None:
    """Make the canal places' forecasts before anyone asks: at start, then again whenever something they read has changed
    (a new day, a new check). Runs in the background for as long as the app does, one place at a time."""
    while True:
        try:
            for region in places():
                if region["module"] == "canalwatch":
                    cached_forecast(region)
        except Exception:
            logger.exception("Canal forecasts could not be made ready; they are made when a place is opened instead")
        time.sleep(every_s)


def forecast_region(region: dict[str, Any]) -> dict[str, Any]:
    """Predict future canal filling & vegetation choking risk for any Bangladesh region."""
    region_id = str(region["id"])
    bbox = [float(x) for x in region["bbox"]]

    with engine.connect() as conn:
        rows = [
            row_dict(r)
            for r in conn.execute(
                select(*ANALYSIS_FACTS)
                .where(analyses.c.region_id == region_id)
                .order_by(analyses.c.created_at.asc())
            ).all()
        ]

    # Deduplicate/summarize saved observations chronologically by after-scene date
    series: list[dict[str, Any]] = []
    latest_rec: dict[str, Any] | None = None
    for rec in rows:
        res = rec.get("result_json") or {}
        metrics = res.get("metrics") or {}
        after_dt = _parse_iso((res.get("after") or {}).get("datetime") or rec.get("created_at"))
        before_dt = _parse_iso((res.get("before") or {}).get("datetime"))
        if after_dt is None or not metrics:
            continue
        span_years = (
            max(0.08, (after_dt - before_dt).total_seconds() / (365.25 * 86400.0))
            if before_dt and after_dt > before_dt
            else 0.5
        )
        w_after = _metric_ha(metrics, "water_area_after")
        w_before = _metric_ha(metrics, "water_area_before")
        if w_after is None or w_before is None:  # no water reading: not the same as no water
            continue
        w_loss = _metric_ha(metrics, "water_to_land_change")
        bare_fill = _metric_ha(metrics, "possible_bare_or_built_fill")
        veg_block = _metric_ha(metrics, "possible_vegetation_blockage")
        sp_loss_ha = _metric_ha(metrics, "subpixel_water_equivalent_area_loss")

        series.append({
            "analysis_id": rec["id"],
            "date": after_dt.date().isoformat(),
            "before_date": before_dt.date().isoformat() if before_dt else None,
            "year_float": after_dt.year + (after_dt.timetuple().tm_yday - 0.5) / 365.25,
            "span_years": round(span_years, 2),
            "water_area_before_ha": round(w_before, 3),
            "water_area_after_ha": round(w_after, 3),
            "water_to_land_ha": _rounded(w_loss),
            "annualized_loss_ha_yr": None if w_loss is None else round(w_loss / span_years, 3),
            "bare_fill_ha": _rounded(bare_fill),
            "veg_blockage_ha": _rounded(veg_block),
            "subpixel_loss_ha": _rounded(sp_loss_ha),
            "subpixel_ndbi_change": metrics.get("subpixel_ndbi_change_mean"),
            "ndbi_after_mean": metrics.get("ndbi_after_mean"),
            "ndvi_after_mean": metrics.get("ndvi_after_mean"),
            "coverage_percent": (res.get("data_quality") or {}).get("area_coverage_percent"),
            "collection": rec.get("after_collection"),
        })
        latest_rec = rec

    # Deduplicate repeated runs on the exact same after-date (keep latest run)
    by_date: dict[str, dict[str, Any]] = {}
    for pt in series:
        # key on the full pair so a few-day pair cannot overwrite a year-scale pair sharing its after-date
        by_date[f"{pt['before_date']}|{pt['date']}"] = pt
    clean_series = sorted(by_date.values(), key=lambda p: p["year_float"])

    # Static + spatial drivers available even before many scans: OSM pressure & JRC transitions
    bbox_area_km2 = max(
        0.1,
        abs(bbox[2] - bbox[0]) * 111.32 * math.cos(math.radians((bbox[1] + bbox[3]) / 2.0)) * abs(bbox[3] - bbox[1]) * 110.57,
    )
    missing: list[str] = []  # what could not be measured: it adds nothing to the scores, and the page says so
    building_density_km2 = 0.0
    road_density_km_km2 = 0.0
    try:
        exp = exposure.query_exposure_bbox(*bbox)
        if exp["available"]:
            building_density_km2 = float(exp["buildings"]) / bbox_area_km2
            road_density_km_km2 = float(exp["road_km"]) / bbox_area_km2
        else:
            missing.append("buildings_and_roads")
    except Exception:
        missing.append("buildings_and_roads")

    jrc_lost_pct = 0.0
    jrc_seasonal_shift_pct = 0.0
    try:
        sw = surface_water.summarize_region(region)
        tr_classes = (sw.get("transitions_1984_2024") or {}).get("classes") or []
        for cls in tr_classes:
            code = cls.get("code")
            pct = float(cls.get("percent_of_categorized_pixels") or 0.0)
            if code in (3, 6):  # Lost permanent / Lost seasonal
                jrc_lost_pct += pct
            elif code == 8:  # Permanent to seasonal
                jrc_seasonal_shift_pct += pct
        if not tr_classes:
            missing.append("long_water_history")
    except Exception:
        missing.append("long_water_history")

    def density(value: float, digits: int) -> float | None:
        return None if "buildings_and_roads" in missing else round(value, digits)

    jrc_lost_shown = None if "long_water_history" in missing else round(jrc_lost_pct, 1)

    if not clean_series:
        return {
            "status": "needs_analysis",
            "region_id": region_id,
            "region_label": region.get("label", region_id),
            "notice": "Run at least 1 satellite scan in this area so the canal filling & choking predictor has live optical/SAR history.",
            "urban_pressure": {
                "buildings_per_km2": density(building_density_km2, 1),
                "road_km_per_km2": density(road_density_km_km2, 2),
                "jrc_historical_water_loss_pct": jrc_lost_shown,
            },
        }

    latest = clean_series[-1]
    # Read the corridor, hotspots and pair dates from the same scan as the headline numbers (the latest after-date),
    # not from whichever analysis was saved last: re-running an old or few-day pair must not change the card.
    latest_rec = next((r for r in rows if r["id"] == latest["analysis_id"]), latest_rec)
    latest_ml = _latest_cached_ml(latest["analysis_id"])

    # Estimate narrowing rate (ha/yr).
    # v2: only year-scale pairs (>= MIN_RATE_SPAN_YEARS apart) count toward a yearly rate. Pairs a
    # few days apart mostly capture post-monsoon recession, tide or cloud, and annualizing them
    # (the old 29-day floor) turned e.g. a 10 ha / 5-day change into ~125 ha/yr.
    year_scale = [p for p in clean_series if p["span_years"] >= MIN_RATE_SPAN_YEARS]
    # Net (loss minus gain) per year: wetlands and canals swing up and down between years, and
    # counting only gross water-to-land loss overstated narrowing.
    net_rates = [(p["water_area_before_ha"] - p["water_area_after_ha"]) / p["span_years"] for p in year_scale[-3:]]
    recent_loss_rate = max(0.0, float(np.mean(net_rates))) if net_rates else 0.0

    # Water-area trend only across season-matched scenes (within 45 days of year) spanning >= 1 year.
    slope_loss_rate = 0.0
    latest_doy = int(latest["date"][5:7]) * 30 + int(latest["date"][8:10])
    season_pts = [
        p for p in clean_series
        if min(abs(int(p["date"][5:7]) * 30 + int(p["date"][8:10]) - latest_doy),
               365 - abs(int(p["date"][5:7]) * 30 + int(p["date"][8:10]) - latest_doy)) <= 45
        # water is added up over the clear part only, so a cloudy picture or another sensor is no step in a trend
        and (p["coverage_percent"] is None or p["coverage_percent"] >= MIN_TREND_COVERAGE)
        and p["collection"] == latest["collection"]
    ]
    has_trend = len(season_pts) >= 2 and season_pts[-1]["year_float"] - season_pts[0]["year_float"] >= 1.0
    if has_trend:
        t_arr = np.asarray([p["year_float"] for p in season_pts], dtype=np.float64)
        w_arr = np.asarray([p["water_area_after_ha"] for p in season_pts], dtype=np.float64)
        slope_water = float(np.polyfit(t_arr - t_arr[0], w_arr, 1)[0])
        slope_loss_rate = max(0.0, -slope_water)

    long_trend = len(season_pts) >= 4 and season_pts[-1]["year_float"] - season_pts[0]["year_float"] >= 3.0
    if long_trend:
        # Enough same-season history: the multi-year net trend is the rate (no recent-pair blending).
        blended_loss_rate_ha_yr = slope_loss_rate
        rate_basis = f"net same-season water-area trend over {len(season_pts)} scenes"
    elif slope_loss_rate > 0.0:
        blended_loss_rate_ha_yr = 0.55 * recent_loss_rate + 0.45 * slope_loss_rate
        rate_basis = "blend of recent net year-scale change and short trend"
    else:
        blended_loss_rate_ha_yr = recent_loss_rate
        rate_basis = "recent net year-scale change" if year_scale else "no year-scale evidence"

    multiyr_obs = _load_multiyr_sentinel2(region_id)
    multiyr_stats = _season_matched_multiyr_stats(multiyr_obs)
    multiyr_span = (
        f"{multiyr_obs[0]['year']}–{multiyr_obs[-1]['year']}"
        if multiyr_obs
        else None
    )
    if multiyr_stats.get("available") and not long_trend:
        blended_loss_rate_ha_yr = 0.60 * float(multiyr_stats["narrowing_ha_yr"]) + 0.40 * recent_loss_rate
        rate_basis = "Sentinel-2 multi-year narrowing + recent net change"
    rate_known = bool(year_scale or has_trend or multiyr_stats.get("available"))
    if not rate_known:
        missing.append("yearly_change")

    water_ref_ha = max(latest["water_area_after_ha"], latest["water_area_before_ha"], 0.5)
    month = datetime.now(BANGLADESH_TIMEZONE).month  # season is a local-calendar fact (UTC is 6 h behind)
    fill_season_mult = 1.15 if month in (11, 12, 1, 2, 3, 4) else 0.94
    veg_season_mult = 1.15 if month in (9, 10, 11, 12) else 0.96
    dry_flag = 1.0 if int(latest["date"][5:7]) in (11, 12, 1, 2, 3, 4) else 0.0  # the picture's season, as in training

    corridor_ml = _compute_corridor_and_ml(
        bbox, latest_rec, building_density_km2, dry_flag, region_id=region_id, region_rows=rows
    )
    if corridor_ml.get("has_osm_corridor") and (corridor_ml.get("corridor_water_ha") or 0.0) >= 0.25:
        water_ref_ha = float(corridor_ml["corridor_water_ha"])
        # Rescale outer-box multi-year narrowing into the mapped canal corridor
        box_water = max(latest["water_area_after_ha"], latest["water_area_before_ha"], 0.5)
        corridor_ratio = max(0.15, min(1.0, water_ref_ha / box_water))
        # Scale the net box trend into the canal corridor (the corridor's own loss is gross, not net).
        blended_loss_rate_ha_yr = blended_loss_rate_ha_yr * corridor_ratio

    rel_loss_pct_yr = min(100.0, (blended_loss_rate_ha_yr / max(water_ref_ha, 0.25)) * 100.0)

    # Change signals (fill/choke areas, subpixel NDBI change) come only from a year-scale pair:
    # in a few-day pair, mud exposed by falling water passes the "bare fill" rule.
    latest_is_year_scale = latest["span_years"] >= MIN_RATE_SPAN_YEARS
    ref = latest if latest_is_year_scale else (year_scale[-1] if year_scale else None)
    use_corridor = bool(corridor_ml.get("has_osm_corridor")) and latest_is_year_scale

    # Driver components (0-100) for Earth/Built Filling Risk
    if use_corridor and corridor_ml.get("corridor_bare_fill_ha") is not None:
        fill_area_ha = float(corridor_ml["corridor_bare_fill_ha"])
    elif ref is not None and ref["bare_fill_ha"] is not None:
        fill_area_ha = ref["bare_fill_ha"]
    else:
        fill_area_ha = None
        missing.append("bare_ground")
    bare_slope_boost = max(0.0, float(multiyr_stats.get("bare_fill_slope_ha_yr") or 0.0)) * 2.5 if multiyr_stats.get("available") else 0.0
    fill_intensity = min(100.0, ((fill_area_ha or 0.0) / max(water_ref_ha * 0.15, 0.25)) * 65.0 + rel_loss_pct_yr * 1.4 + bare_slope_boost)
    ndbi_slope_boost = max(0.0, float(multiyr_stats.get("ndbi_slope_yr") or 0.0) * 1200.0) if multiyr_stats.get("available") else 0.0
    subpixel_ndbi_sig = min(
        100.0,
        (max(0.0, (ref["subpixel_ndbi_change"] or 0.0) * 380.0)
         + min(40.0, ((ref["subpixel_loss_ha"] or 0.0) / max(water_ref_ha * 0.10, 0.2)) * 35.0) if ref is not None else 0.0)
        + ndbi_slope_boost,
    )
    urban_pressure_score = min(100.0, (building_density_km2 / 1400.0) * 60.0 + (road_density_km_km2 / 8.0) * 40.0)
    jrc_loss_score = min(100.0, (jrc_lost_pct + 0.5 * jrc_seasonal_shift_pct) * 2.2)

    earth_raw = (0.38 * fill_intensity + 0.24 * subpixel_ndbi_sig + 0.23 * urban_pressure_score + 0.15 * jrc_loss_score) * fill_season_mult
    # CanalFillMLP (retrained 2026-12-05 on 285 same-season pairs >= 270 days apart, 19 sites, nodata
    # fixed) forecasts the next year's rule-defined loss from the current corridor state. Held out it
    # beat the best one-feature baseline (unseen site AUC 0.80 vs 0.72; unseen year 0.79), see
    # docs/guides/canal-fill-evaluation-min270d-19sites-v2.md. It is scaled against its training base rate:
    # 50 = typical canal pixel, 100 = twice the typical chance or more.
    ml_entry_active = _active_canal_ml_entry() or {}
    ml_metrics = ml_entry_active.get("metrics") or {}
    ml_trusted = bool(ml_metrics.get("honest_evaluation"))
    base_fill = float(ml_metrics.get("train_base_rate_fill_pct") or 0.0)
    base_choke = float(ml_metrics.get("train_base_rate_choke_pct") or 0.0)
    ml_fill_risk = ml_choke_risk = None
    if ml_trusted and corridor_ml.get("ml_fill_prob_pct") is not None and base_fill > 0:
        ml_fill_risk = min(100.0, 50.0 * float(corridor_ml["ml_fill_prob_pct"]) / base_fill)
        earth_raw = 0.68 * earth_raw + 0.32 * ml_fill_risk
    earth_fill_score = round(max(0.0, min(100.0, earth_raw)), 1)

    # Driver components (0-100) for Vegetation / Hyacinth Choking Risk
    if use_corridor and corridor_ml.get("corridor_veg_blockage_ha") is not None:
        veg_area_ha = float(corridor_ml["corridor_veg_blockage_ha"])
    elif ref is not None and ref["veg_blockage_ha"] is not None:
        veg_area_ha = ref["veg_blockage_ha"]
    else:
        veg_area_ha = None
        missing.append("plant_cover")
    veg_intensity = min(100.0, ((veg_area_ha or 0.0) / max(water_ref_ha * 0.20, 0.30)) * 75.0 + rel_loss_pct_yr * 0.8)
    if latest["ndvi_after_mean"] is None:
        missing.append("greenness")
    ndvi_sig = min(100.0, max(0.0, ((latest["ndvi_after_mean"] or 0.0) - 0.12) * 220.0))
    veg_raw = (0.55 * veg_intensity + 0.28 * ndvi_sig + 0.17 * jrc_loss_score) * veg_season_mult
    if ml_trusted and corridor_ml.get("ml_choke_prob_pct") is not None and base_choke > 0:
        ml_choke_risk = min(100.0, 50.0 * float(corridor_ml["ml_choke_prob_pct"]) / base_choke)
        veg_raw = 0.68 * veg_raw + 0.32 * ml_choke_risk
    veg_choking_score = round(max(0.0, min(100.0, veg_raw)), 1)

    overall_score = round(max(earth_fill_score, veg_choking_score, 0.55 * earth_fill_score + 0.45 * veg_choking_score), 1)
    dominant_threat = "earth_or_built_fill" if earth_fill_score >= veg_choking_score else "vegetation_choking"

    # Forward canal narrowing projections (6 months & 1 year, softly damped by overall risk)
    risk_amp = 0.85 + 0.35 * (overall_score / 100.0)
    proj_rate = min(water_ref_ha * 0.65, blended_loss_rate_ha_yr * risk_amp)
    projections = []
    # Scenarios, not tested forecasts: past loss rate x a risk multiplier. The range is a fixed +-35% guide.
    horizons = (("6_months", "6 months if the past rate continues", 0.5),
                            ("1_year", "1 year if the past rate continues", 1.0)) if rate_known else ()
    for key, label, yrs in horizons:
        est_ha = min(water_ref_ha * 0.75, proj_rate * yrs)
        uncertainty = max(0.08, est_ha * 0.35)
        low_ha = max(0.0, est_ha - uncertainty)
        high_ha = min(water_ref_ha * 0.85, est_ha + uncertainty)
        units = estimated_land_units(est_ha * 10_000.0)
        projections.append({
            "horizon": key,
            "label": label,
            "projected_loss_ha": round(est_ha, 3),
            "band_ha": [round(low_ha, 3), round(high_ha, 3)],
            "projected_loss_decimal": units["area_decimal_estimate"],
            "projected_loss_katha": units["area_katha_estimate"],
            "kind": "scenario",
        })

    years_to_25pct_loss = (
        round((0.25 * water_ref_ha) / proj_rate, 1)
        if rate_known and proj_rate >= 0.05
        else None
    )

    # places that changed in the latest check, not the AI land map, which also holds every built-up block
    hotspots_source = None
    if latest_rec:
        with engine.connect() as conn:
            hotspots_source = conn.execute(select(analyses.c.geojson).where(analyses.c.id == latest_rec["id"])).scalar()
    top_hotspots = _rank_hotspots(hotspots_source, max_items=10)

    multiyr_note = (
        f" Calibrated against {len(multiyr_obs)} seasonal Sentinel-2 scenes ({multiyr_span})."
        if multiyr_obs
        else ""
    )
    ml_window = {"label": "about 12 months", "training_pair_interval_days": {"median": 365, "p25": 350, "p75": 380},
                 "note": "The model was trained on scene pairs 270+ days apart (median 365), so its chances refer to "
                         "roughly one year after the latest scan, not a fixed calendar date."}
    ml_phrase = ""
    if ml_fill_risk is not None and corridor_ml.get("ml_fill_prob_pct") is not None:
        ml_phrase = (f" Model chance of a canal-water pixel showing persistent water loss within {ml_window['label']} of the "
                     f"{latest['date']} scan: {float(corridor_ml['ml_fill_prob_pct']):.0f}% "
                     f"(typical canal pixel: {base_fill:.0f}%).")
    detection: dict[str, Any]
    _res0 = (latest_rec or {}).get("result_json") or {}
    _b0 = _parse_iso((_res0.get("before") or {}).get("datetime"))
    _a0 = _parse_iso((_res0.get("after") or {}).get("datetime"))
    corridor_pair_year_scale = bool(_a0 and _b0 and (_a0 - _b0).days >= MIN_RATE_SPAN_YEARS * 365.25)
    if corridor_pair_year_scale and corridor_ml.get("has_osm_corridor") and corridor_ml.get("detected_loss_ha") is not None:
        det_ha = float(corridor_ml["detected_loss_ha"])
        # dates of the scan the corridor was read from (latest saved run, not necessarily the latest after-date)
        _res = (latest_rec or {}).get("result_json") or {}
        _b = _parse_iso((_res.get("before") or {}).get("datetime"))
        _a = _parse_iso((_res.get("after") or {}).get("datetime"))
        det_before = _b.date().isoformat() if _b else latest.get("before_date")
        det_after = _a.date().isoformat() if _a else latest["date"]
        det_units = estimated_land_units(det_ha * 10_000.0)
        detection = {
            "available": True,
            "water_lost_ha": round(det_ha, 3),
            "water_lost_katha": det_units["area_katha_estimate"],
            "channel_area_checked_ha": corridor_ml.get("detected_checked_ha"),
            "before_date": det_before,
            "after_date": det_after,
            "method": f"Sub-pixel water fraction fell by {DETECT_SUBPIXEL_LOSS:.0%} or more, within 20 m of mapped canals",
            "validation": DETECTION_VALIDATION,
            "note": ("Measured from two images about a year apart: where the water signal dropped. On 509 hand-checked "
                     "points about 1 in 3 such spots were real filling or plant cover; most others were still water that "
                     "looked muddy. It is a list of places to check, not proof of filling."),
        }
        detect_phrase = (f"Measured: the water signal dropped on about {det_ha:.2f} ha "
                         f"({det_units['area_katha_estimate']:.0f} katha) along mapped canals between {det_before} and {det_after}; "
                         "about 1 in 3 such spots are real filling or plants when checked. ")
    else:
        detection = {"available": False,
                     "reason": "Needs a scan pair about a year apart along mapped canals."}
        detect_phrase = ""
    past_rate_phrase = (
        f"If the past rate continues, about {projections[1]['projected_loss_ha']:.2f} ha "
        f"({projections[1]['projected_loss_katha']:.1f} katha) more could be lost in 12 months (a scenario, not a forecast)."
        if projections else "Future loss cannot be estimated yet: no two saved checks are about a year apart."
    )
    plain_summary = (
        f"{detect_phrase}"
        f"Experimental 12-month outlook (not tested against real filling): water-shrink risk is {_risk_tier(overall_score).upper()} ({overall_score:.0f}/100). "
        f"Drier/bare-ground signal: {earth_fill_score:.0f}/100 ({_risk_tier(earth_fill_score)}); "
        f"more-plants signal: {veg_choking_score:.0f}/100 ({_risk_tier(veg_choking_score)}). "
        f"{past_rate_phrase}{ml_phrase}{multiyr_note} "
        "This forecasts satellite-seen water loss, which includes seasonal fields, chars and silt; it is not a check of "
        "illegal filling."
    )

    return {
        "status": "available",
        "region_id": region_id,
        "region_label": region.get("label", region_id),
        "model_mode": "canal_fill_and_choking_predictor_v4",
        "detected_water_loss": detection,
        "forecast_status": "experimental",
        "forecast_validation": FORECAST_VALIDATION,
        "projection_note": ("Scenarios: the past loss rate carried forward, adjusted by the risk score. "
                            "The range is a fixed +/-35% guide, not a tested uncertainty."),
        "year_scale_pairs_used": len(year_scale),
        "narrowing_rate_basis": rate_basis,
        "narrowing_rate_ha_yr": round(blended_loss_rate_ha_yr, 3) if rate_known else None,
        "change_signal_source": (
            f"year-scale pair ending {ref['date']} ({ref['span_years']} yr)" if ref is not None
            else "none: no saved pair is >= 9 months apart; scores use multi-year Sentinel-2, OSM pressure and JRC only"
        ),
        "short_interval_pairs_excluded_from_rate": len(clean_series) - len(year_scale),
        "ml_used_in_score": ml_fill_risk is not None or ml_choke_risk is not None,
        "ml_model_active": corridor_ml.get("ml_model_active") or ml_entry_active.get("arch"),
        "ml_fill_risk_vs_typical": round(ml_fill_risk, 1) if ml_fill_risk is not None else None,
        "ml_choke_risk_vs_typical": round(ml_choke_risk, 1) if ml_choke_risk is not None else None,
        "ml_honest_evaluation": ml_metrics.get("honest_evaluation"),
        "ml_forecast_window": ml_window,
        "ml_note": (
            f"{ml_entry_active.get('arch')} forecasts persistent water loss about 12 months after the latest scan. "
            "Labels are 2-season satellite persistence rules, not field truth. Risk 50 = typical canal pixel, 100 = at least twice typical chance."
            if (ml_entry_active.get("arch") in GBDT_ARCHES)
            else (
                "CanalFillMLP forecasts water loss about 12 months after the latest scan that is still there the next "
                "post-monsoon (persistent loss, not seasonal drying), from the current corridor state. Trained on pairs "
                ">= 270 days apart; held-out-site AUC 0.85, see docs/guides/canal-feature-experiment.md. Labels are "
                "satellite rules, not field truth. "
                "Risk 50 = typical canal pixel, 100 = at least twice the typical chance."
            )
        ),
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "analyses_used": len(clean_series),
        "osm_corridor_masked": bool(corridor_ml.get("has_osm_corridor")),
        "corridor_water_ha": corridor_ml.get("corridor_water_ha"),
        "corridor_bare_fill_ha": corridor_ml.get("corridor_bare_fill_ha"),
        "corridor_veg_blockage_ha": corridor_ml.get("corridor_veg_blockage_ha"),
        "ml_fill_prob_pct": corridor_ml.get("ml_fill_prob_pct"),
        "ml_probabilities_calibrated": bool(corridor_ml.get("ml_probabilities_calibrated")),
        "ml_choke_prob_pct": corridor_ml.get("ml_choke_prob_pct"),
        "ml_roc_auc": corridor_ml.get("ml_roc_auc"),
        "ml_precision_at_10pct": corridor_ml.get("ml_precision_at_10pct"),
        "multiyr_sentinel2_dates": len(multiyr_obs),
        "multiyr_sentinel2_span": multiyr_span,
        "multiyr_narrowing_ha_yr": multiyr_stats.get("narrowing_ha_yr"),
        "multiyr_backtest_mae_ha": multiyr_stats.get("backtest_mae_ha"),
        "latest_scan_date": latest["date"],
        "v4_ml_cached": bool(latest_ml),
        "overall_risk_score": overall_score,
        "overall_risk_tier": _risk_tier(overall_score),
        "dominant_threat": dominant_threat,
        "earth_fill_risk_score": earth_fill_score,
        "earth_fill_risk_tier": _risk_tier(earth_fill_score),
        "vegetation_choking_risk_score": veg_choking_score,
        "vegetation_choking_risk_tier": _risk_tier(veg_choking_score),
        "current_water_area_ha": round(water_ref_ha, 3),
        "estimated_annual_narrowing_ha_yr": round(proj_rate, 3) if rate_known else None,
        "estimated_years_to_25pct_loss": years_to_25pct_loss,
        "projections": projections,
        "not_measured": missing,
        "drivers": {
            "latest_bare_fill_ha": _rounded(fill_area_ha),
            "latest_vegetation_blockage_ha": _rounded(veg_area_ha),
            "subpixel_ndbi_change_mean": _rounded(latest["subpixel_ndbi_change"], 4),
            "buildings_per_km2": density(building_density_km2, 1),
            "road_km_per_km2": density(road_density_km_km2, 2),
            "jrc_historical_loss_pct": jrc_lost_shown,
            "seasonal_pressure": (
                "Dry filling peak (Nov–Apr)" if fill_season_mult > 1.0 else "Post-monsoon weed peak (Sep–Dec)" if veg_season_mult > 1.0 else "Monsoon / shoulder"
            ),
        },
        "top_hotspots": top_hotspots,
        "forward_risk_hotspots_geojson": corridor_ml.get("forward_risk_hotspots_geojson"),
        "history_points": clean_series[-10:],
        "plain_summary": plain_summary,
        "caveat": (
            "Screening risk index & projection combining multi-date Sentinel/SAR scans, subpixel NDBI trends, "
            "cached U-Net v4 segmentation, 12M-feature OSM urban density, and JRC water transitions. Verify flagged spots on the ground."
        ),
    }
