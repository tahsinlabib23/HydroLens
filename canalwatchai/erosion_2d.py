"""Automatic 2D Riverbank Erosion Velocity & Bend-Risk Heatmap Generator.

Extracts 2D land->water bank cuts and water->land char accretion directly from
same-season 2018–2026 10 m Sentinel-2 water masks (or latest analysis GeoTIFF),
computes retreat velocity (m/yr) along every bend, and quantifies OSM buildings,
schools, clinics, and residents behind the top 5 fastest-cutting bends.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import shapes
from shapely.geometry import mapping, shape as shape_geometry
from shapely.ops import transform as transform_geometry
from sqlalchemy import select

from . import exposure, settings
from .database import ANALYSIS_FACTS, analyses, engine, row_dict
from .dates import picture_day


def _safe_dt(raw: str) -> datetime | None:
    try:
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def compute_erosion_2d(region: dict[str, Any]) -> dict[str, Any]:
    region_id = str(region["id"])
    multiyr_json = settings.DATA_DIR / "reference" / "sentinel2_multiyr" / f"{region_id}.json"
    multiyr_dir = settings.DATA_DIR / "reference" / "sentinel2_multiyr" / region_id

    early_path = None
    late_path = None
    early_date = None
    late_date = None
    season_used = None
    source_basis = None
    two_pictures = False  # then "land to water" may just be a higher river

    if multiyr_json.is_file() and multiyr_dir.is_dir():
        try:
            meta = json.loads(multiyr_json.read_text(encoding="utf-8"))
            obs = list(meta.get("observations") or [])
            best_span = -1.0
            for season in ("dry", "post_monsoon"):
                s_obs = [
                    o for o in obs
                    if o.get("season") == season and (multiyr_dir / f"{o.get('date')}_water.tif").is_file()
                ]
                s_obs.sort(key=lambda o: float(o.get("year_float") or 0.0))
                if len(s_obs) >= 2:
                    span = float(s_obs[-1]["year_float"]) - float(s_obs[0]["year_float"])
                    # Prefer dry season slightly so low-flow channel cuts are cleanest
                    score = span + (0.5 if season == "dry" else 0.0)
                    if score > best_span:
                        best_span = score
                        early_date = str(s_obs[0]["date"])
                        late_date = str(s_obs[-1]["date"])
                        early_path = multiyr_dir / f"{early_date}_water.tif"
                        late_path = multiyr_dir / f"{late_date}_water.tif"
                        season_used = season
                        source_basis = f"Same-season ({season}) 10 m Sentinel-2 water masks"
        except Exception:
            pass

    if early_path is not None and late_path is not None:
        dt0 = _safe_dt(early_date or "")
        dt1 = _safe_dt(late_date or "")
        span_years = max(0.5, ((dt1 - dt0).total_seconds() / (365.25 * 86400.0)) if (dt0 and dt1) else 1.0)
        with rasterio.open(early_path) as s0, rasterio.open(late_path) as s1:
            a0 = s0.read(1, masked=False)
            a1 = s1.read(1, masked=False)
            if a0.shape != a1.shape:
                return {"status": "unavailable", "region_id": region_id, "notice": "Mismatched water mask shapes."}
            valid = (a0 > 0) & (a1 > 0)
            eroded_mask = valid & (a0 == 1) & (a1 == 2)
            accreted_mask = valid & (a0 == 2) & (a1 == 1)
            crs = s1.crs
            transform = s1.transform
            pixel_area_m2 = abs(transform.a * transform.e)
    else:
        # Fallback to latest saved analysis raster for Click-Anywhere regions
        with engine.connect() as conn:
            rows = conn.execute(select(*ANALYSIS_FACTS).where(analyses.c.region_id == region_id)).all()

        def order(r) -> tuple:  # about a year between the pictures first, then the newest picture
            res = r.result_json or {}
            t0, t1 = (_safe_dt(picture_day(res.get(k)) or "") for k in ("before", "after"))
            return (bool(t0 and t1 and 300 <= (t1 - t0).days <= 430), t1.timestamp() if t1 else 0.0, r.created_at)
        row = max(rows, key=order, default=None)
        if row is None:
            return {
                "status": "needs_analysis",
                "region_id": region_id,
                "notice": "Run at least 1 satellite scan in this area to generate a 2D erosion heatmap.",
            }
        rec = row_dict(row)
        fname = rec.get("after_raster")
        rpath = settings.RESULTS_DIR / str(fname) if fname else None
        if not rpath or not rpath.is_file():
            return {"status": "unavailable", "region_id": region_id, "notice": "Analysis raster unavailable."}
        res = rec.get("result_json") or {}
        early_date = picture_day(res.get("before"))
        late_date = picture_day(res.get("after"))
        dt0 = _safe_dt(early_date)
        dt1 = _safe_dt(late_date)
        span_years = max(0.25, ((dt1 - dt0).total_seconds() / (365.25 * 86400.0)) if (dt0 and dt1) else 0.5)
        source_basis = "Latest paired Sentinel-2 / SAR change raster"
        two_pictures = True
        with rasterio.open(rpath) as src:
            desc = list(src.descriptions or [])
            bidx = {name: i + 1 for i, name in enumerate(desc) if name}
            if "water_gain" not in bidx or "water_loss" not in bidx:
                return {"status": "unavailable", "region_id": region_id, "notice": "Raster lacks water_gain/water_loss bands."}
            v_mask = (src.read(bidx["valid_pair_mask"], masked=False) > 0.5) if "valid_pair_mask" in bidx else np.ones((src.height, src.width), dtype=bool)
            eroded_mask = v_mask & (src.read(bidx["water_gain"], masked=False) > 0.5)
            accreted_mask = v_mask & (src.read(bidx["water_loss"], masked=False) > 0.5)
            crs = src.crs
            transform = src.transform
            pixel_area_m2 = abs(transform.a * transform.e)

    total_eroded_ha = round(int(np.count_nonzero(eroded_mask)) * pixel_area_m2 / 10_000.0, 2)
    total_accreted_ha = round(int(np.count_nonzero(accreted_mask)) * pixel_area_m2 / 10_000.0, 2)

    to_wgs84 = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
    min_bend_area_m2 = 5_000.0  # >= 0.5 ha contiguous bend cut
    bends: list[dict[str, Any]] = []
    if np.any(eroded_mask):
        for geom_raw, val in shapes(eroded_mask.astype(np.uint8), mask=eroded_mask, transform=transform, connectivity=4):
            if int(val) != 1:
                continue
            g_local = shape_geometry(geom_raw)
            if g_local.is_empty or g_local.area < min_bend_area_m2:
                continue
            g_wgs = transform_geometry(to_wgs84, g_local)
            if g_wgs.is_empty:
                continue
            area_ha = g_local.area / 10_000.0
            eff_len = max(25.0, g_local.length / 2.2)
            retreat_rate = (g_local.area / eff_len) / span_years
            pt = g_wgs.representative_point()
            bends.append({
                "eroded_ha": round(area_ha, 2),
                "retreat_rate_m_yr": None if two_pictures else round(retreat_rate, 1),
                "lat": round(float(pt.y), 5),
                "lon": round(float(pt.x), 5),
                "_geom_wgs": g_wgs,
            })

    bends.sort(key=lambda b: (b["eroded_ha"], b["retreat_rate_m_yr"] or 0.0), reverse=True)
    top_bends: list[dict[str, Any]] = []
    features: list[dict[str, Any]] = []
    for rank, b in enumerate(bends[:5], start=1):
        geom_wgs = b.pop("_geom_wgs")
        exp_info = None
        try:
            exp_info = exposure.query_exposure_geometry(mapping(geom_wgs), buffer_m=150.0)
        except Exception:
            exp_info = None
        item = {
            "rank": rank,
            **b,
            "buildings_at_risk": (exp_info or {}).get("buildings", 0),
            "residents_at_risk": (exp_info or {}).get("estimated_residents", 0),
            "schools_at_risk": (exp_info or {}).get("schools", 0),
            "hospitals_at_risk": (exp_info or {}).get("hospitals_clinics", 0),
        }
        top_bends.append(item)
        features.append({
            "type": "Feature",
            "geometry": mapping(geom_wgs),
            "properties": {k: v for k, v in item.items()},
        })

    plain_summary = (
        f"Across {early_date} to {late_date} ({span_years:.1f} yrs), {total_eroded_ha:.1f} ha eroded (land -> water) "
        f"and {total_accreted_ha:.1f} ha of new sandbar formed. Top cutting bend lost {top_bends[0]['eroded_ha']} ha "
        f"(~{top_bends[0]['retreat_rate_m_yr']} m/yr) behind {top_bends[0]['buildings_at_risk']} building(s)."
        if top_bends
        else f"Across {early_date} to {late_date} ({span_years:.1f} yrs), {total_eroded_ha:.1f} ha eroded and {total_accreted_ha:.1f} ha accreted with no >=0.5 ha concentrated bend cut."
    )

    if two_pictures:
        plain_summary = (f"Between {early_date} and {late_date}, {total_eroded_ha:.1f} ha of land became water and {total_accreted_ha:.1f} ha of water "
                         "became land. This compares only two pictures, so part of it can be a higher or lower river, not erosion.")
    return {
        "status": "available",
        "two_pictures_only": two_pictures,
        "region_id": region_id,
        "region_label": region.get("label", region_id),
        "model_mode": "automatic_2d_bank_erosion_v1",
        "source_basis": source_basis,
        "season": season_used,
        "period": [early_date, late_date],
        "span_years": round(span_years, 2),
        "total_eroded_ha": total_eroded_ha,
        "total_accreted_ha": total_accreted_ha,
        "bend_cuts_found": len(bends),
        "top_cutting_bends": top_bends,
        "geojson": {"type": "FeatureCollection", "features": features},
        "plain_summary": plain_summary,
    }
