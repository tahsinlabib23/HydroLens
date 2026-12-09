"""Shared spatial, OSM proximity, SAR, and historical-trend features plus 2D U-Net for canal filling."""
from __future__ import annotations

import math
import re
import sqlite3
from datetime import date, datetime
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.transform import rowcol
from scipy.ndimage import distance_transform_edt, uniform_filter

from . import exposure, settings

BASE_8_FEATURES = [
    "t_mndwi",
    "t_ndbi",
    "t_subpixel_water_fraction",
    "t_unmixing_rmse",
    "jrc_water_occurrence",
    "in_core_channel",
    "osm_bldg_density_norm",
    "dry_season_flag",
]

MULTISCALE_11_FEATURES = [
    "bm_mean_3",
    "bm_mean_7",
    "bm_mean_15",
    "bm_diff_7",
    "bndbi_mean_7",
    "bndbi_mean_15",
    "bsp_mean_7",
    "jrc_mean_7",
    "jrc_mean_15",
    "water_frac_7",
    "core_mean_7",
]

ITEM3_FEATURES = [
    "dist_bldg_norm",
    "dist_road_norm",
    "sar_vv_norm",
    "sar_vh_norm",
    "sar_avail",
]

ITEM4_FEATURES = [
    "mndwi_slope_yr",
    "hist_mndwi_min",
    "has_hist",
]

ITEM4B_FEATURES = [
    "ndbi_slope_yr",
    "ndvi_slope_yr",
]


def _scene_date(item_id: str) -> date | None:
    m = re.search(r"_(\d{8})T", item_id or "")
    return datetime.strptime(m.group(1), "%Y%m%d").date() if m else None


def osm_proximity_grids(
    bbox: list[float],
    shape_hw: tuple[int, int],
    crs: Any,
    transform: Any,
) -> tuple[np.ndarray, np.ndarray]:
    """Compute normalized distance (in 300 m units, clipped [0, 1]) to nearest OSM building & road."""
    h, w = shape_hw
    ones = np.ones((h, w), dtype=np.float32)
    if not exposure.EXPOSURE_SQLITE.is_file():
        return ones, ones.copy()

    west, south, east, north = [float(x) for x in bbox]
    pad = 0.004
    try:
        conn = sqlite3.connect(f"file:{exposure.EXPOSURE_SQLITE}?mode=ro", uri=True)
        try:
            rows = conn.execute(
                """
                SELECT e.category, e.lon, e.lat
                FROM exposure_rtree r
                JOIN exposure e ON e.id = r.id
                WHERE r.max_lon >= ? AND r.min_lon <= ?
                  AND r.max_lat >= ? AND r.min_lat <= ?
                  AND e.category IN ('building', 'road')
                LIMIT 120000
                """,
                (west - pad, east + pad, south - pad, north + pad),
            ).fetchall()
        finally:
            conn.close()
    except Exception:
        return ones, ones.copy()

    if not rows:
        return ones, ones.copy()

    bldg_pts = [(float(lon), float(lat)) for cat, lon, lat in rows if cat == "building"]
    road_pts = [(float(lon), float(lat)) for cat, lon, lat in rows if cat == "road"]

    transformer = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
    px_m = math.sqrt(abs(float(transform.a) * float(transform.e)))

    def _dist_norm(pts: list[tuple[float, float]]) -> np.ndarray:
        if not pts:
            return ones.copy()
        arr = np.asarray(pts, dtype=np.float64)
        xs, ys = transformer.transform(arr[:, 0], arr[:, 1])
        rr, cc = rowcol(transform, xs, ys)
        rr = np.asarray(rr, dtype=np.int64)
        cc = np.asarray(cc, dtype=np.int64)
        inb = (rr >= 0) & (rr < h) & (cc >= 0) & (cc < w)
        if not np.any(inb):
            return ones.copy()
        mask = np.zeros((h, w), dtype=bool)
        mask[rr[inb], cc[inb]] = True
        dist_m = distance_transform_edt(~mask).astype(np.float32) * px_m
        return np.clip(dist_m / 300.0, 0.0, 1.0).astype(np.float32)

    return _dist_norm(bldg_pts), _dist_norm(road_pts)


def _ols_slope_over_time(
    prior_arrays: list[np.ndarray],
    prior_years: list[float],
    cur_arr: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Compute vectorized per-pixel OLS slope (/yr) across priors (+ optional current), plus prior valid count."""
    stack_priors = np.stack(prior_arrays, axis=0)
    valid_priors = np.isfinite(stack_priors)
    count_valid = np.sum(valid_priors, axis=0)

    if cur_arr is not None:
        cur_clean = np.where(np.isfinite(cur_arr), cur_arr, 0.0).astype(np.float32)
        cur_valid = np.isfinite(cur_arr)
        all_y = np.concatenate([stack_priors, cur_clean[None, ...]], axis=0)
        all_m = np.concatenate([valid_priors, cur_valid[None, ...]], axis=0)
        all_t = np.asarray(prior_years + [0.0], dtype=np.float32)[:, None, None]
        enough = (count_valid >= 1) & cur_valid
    else:
        all_y = stack_priors
        all_m = valid_priors
        all_t = np.asarray(prior_years, dtype=np.float32)[:, None, None]
        enough = count_valid >= 2

    denom_cnt = np.maximum(np.sum(all_m, axis=0).astype(np.float32), 1.0)
    t_mean = np.sum(np.where(all_m, all_t, 0.0), axis=0) / denom_cnt
    y_mean = np.sum(np.where(all_m, all_y, 0.0), axis=0) / denom_cnt
    dt = np.where(all_m, all_t - t_mean[None, ...], 0.0)
    dy = np.where(all_m, all_y - y_mean[None, ...], 0.0)
    s_tt = np.sum(dt * dt, axis=0)
    s_ty = np.sum(dt * dy, axis=0)
    slope = np.where(enough & (s_tt > 1e-4), s_ty / np.maximum(s_tt, 1e-4), 0.0)
    return np.clip(slope, -0.5, 0.5).astype(np.float32), count_valid


def historical_spectral_trends(
    region_rows: list[dict[str, Any]],
    region_id: str,
    ref_date: date | None,
    cur_mndwi: np.ndarray,
    cur_ndbi: np.ndarray | None,
    cur_ndvi: np.ndarray | None,
    shape_hw: tuple[int, int],
    *,
    include_ndbi_ndvi: bool = True,
) -> dict[str, np.ndarray]:
    """Compute leak-free historical MNDWI/NDBI/NDVI slopes (/yr), prior min MNDWI, and availability."""
    h, w = shape_hw
    cur_m = np.where(np.isfinite(cur_mndwi), cur_mndwi, 0.0).astype(np.float32)
    zeros = np.zeros((h, w), dtype=np.float32)
    default_out = {
        "mndwi_slope_yr": zeros,
        "ndbi_slope_yr": zeros.copy(),
        "ndvi_slope_yr": zeros.copy(),
        "hist_mndwi_min": cur_m,
        "has_hist": zeros.copy(),
    }
    if ref_date is None:
        return default_out

    candidates: list[tuple[date, Path]] = []
    seen_dates: set[date] = set()
    for o in region_rows:
        if o.get("region_id") != region_id or not o.get("after_raster"):
            continue
        p = settings.RESULTS_DIR / str(o["after_raster"])
        if not p.is_file():
            continue
        d = _scene_date(o.get("after_item") or "") or _scene_date(o.get("before_item") or "")
        if d is None:
            continue
        delta_days = (ref_date - d).days
        if 60 <= delta_days <= 1200 and d not in seen_dates:
            seen_dates.add(d)
            candidates.append((d, p))

    if not candidates:
        return default_out

    candidates.sort(key=lambda x: x[0])
    if len(candidates) > 4:
        idxs = np.linspace(0, len(candidates) - 1, 4, dtype=int).tolist()
        candidates = [candidates[i] for i in idxs]

    m_priors: list[np.ndarray] = []
    m_years: list[float] = []
    b_priors: list[np.ndarray] = []
    b_years: list[float] = []
    v_priors: list[np.ndarray] = []
    v_years: list[float] = []

    def _rd(src_ds, bidx_map: dict[str, int], key: str) -> np.ndarray | None:
        if key not in bidx_map:
            return None
        arr = src_ds.read(bidx_map[key], masked=False).astype(np.float32)
        return np.where(arr <= -9000.0, np.nan, arr)

    for d, p in candidates:
        try:
            with rasterio.open(p) as src:
                if (src.height, src.width) != (h, w):
                    continue
                bidx = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
                yr_rel = (d - ref_date).days / 365.25
                m_key = "after_mndwi" if "after_mndwi" in bidx else ("before_mndwi" if "before_mndwi" in bidx else None)
                if m_key is not None:
                    arr_m = _rd(src, bidx, m_key)
                    if arr_m is not None:
                        m_priors.append(arr_m)
                        m_years.append(yr_rel)
                if include_ndbi_ndvi and "after_ndbi" in bidx:
                    arr_b = _rd(src, bidx, "after_ndbi")
                    if arr_b is not None:
                        b_priors.append(arr_b)
                        b_years.append(yr_rel)
                if include_ndbi_ndvi and "after_ndvi" in bidx:
                    arr_v = _rd(src, bidx, "after_ndvi")
                    if arr_v is not None:
                        v_priors.append(arr_v)
                        v_years.append(yr_rel)
        except Exception:
            continue

    if not m_priors:
        return default_out

    m_stack = np.stack(m_priors, axis=0)
    m_valid = np.isfinite(m_stack)
    m_cnt = np.sum(m_valid, axis=0)
    has_hist = (m_cnt >= 1).astype(np.float32)
    safe_for_min = np.where(m_valid, m_stack, np.inf)
    hist_mndwi_min = np.where(m_cnt >= 1, np.min(safe_for_min, axis=0), cur_m).astype(np.float32)
    m_slope, _ = _ols_slope_over_time(m_priors, m_years, cur_mndwi)

    if include_ndbi_ndvi and (len(b_priors) >= 2 or (b_priors and cur_ndbi is not None)):
        b_slope = _ols_slope_over_time(b_priors, b_years, cur_ndbi)[0]
    else:
        b_slope = zeros.copy()

    if include_ndbi_ndvi and (len(v_priors) >= 2 or (v_priors and cur_ndvi is not None)):
        v_slope = _ols_slope_over_time(v_priors, v_years, cur_ndvi)[0]
    else:
        v_slope = zeros.copy()

    return {
        "mndwi_slope_yr": m_slope,
        "ndbi_slope_yr": b_slope,
        "ndvi_slope_yr": v_slope,
        "hist_mndwi_min": hist_mndwi_min,
        "has_hist": has_hist,
    }


def historical_mndwi_trend(
    region_rows: list[dict[str, Any]],
    region_id: str,
    ref_date: date | None,
    cur_mndwi: np.ndarray,
    shape_hw: tuple[int, int],
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Compute leak-free historical MNDWI slope (/yr), prior minimum MNDWI, and availability mask."""
    t = historical_spectral_trends(region_rows, region_id, ref_date, cur_mndwi, None, None, shape_hw)
    return t["mndwi_slope_yr"], t["hist_mndwi_min"], t["has_hist"]


def compute_multiscale_grids(
    bm: np.ndarray,
    bndbi: np.ndarray,
    bsp: np.ndarray,
    jrc: np.ndarray,
    core: np.ndarray,
    *,
    water_threshold: float = 0.05,
) -> dict[str, np.ndarray]:
    """Compute 11 neighborhood mean/gradient grids capturing linear canal geometry & fill edges."""
    clean = lambda a: np.where(np.isfinite(a), a, 0.0).astype(np.float32)
    bm_c = clean(bm)
    bndbi_c = clean(bndbi)
    bsp_c = clean(bsp)
    jrc_c = clean(jrc)
    water_bin = (np.isfinite(bm) & (bm >= water_threshold)).astype(np.float32)
    core_f = core.astype(np.float32)

    bm_mean_3 = uniform_filter(bm_c, size=3, mode="nearest").astype(np.float32)
    bm_mean_7 = uniform_filter(bm_c, size=7, mode="nearest").astype(np.float32)
    bm_mean_15 = uniform_filter(bm_c, size=15, mode="nearest").astype(np.float32)
    bm_diff_7 = (bm_c - bm_mean_7).astype(np.float32)

    bndbi_mean_7 = uniform_filter(bndbi_c, size=7, mode="nearest").astype(np.float32)
    bndbi_mean_15 = uniform_filter(bndbi_c, size=15, mode="nearest").astype(np.float32)
    bsp_mean_7 = uniform_filter(bsp_c, size=7, mode="nearest").astype(np.float32)
    jrc_mean_7 = uniform_filter(jrc_c, size=7, mode="nearest").astype(np.float32)
    jrc_mean_15 = uniform_filter(jrc_c, size=15, mode="nearest").astype(np.float32)
    water_frac_7 = uniform_filter(water_bin, size=7, mode="nearest").astype(np.float32)
    core_mean_7 = uniform_filter(core_f, size=7, mode="nearest").astype(np.float32)

    return {
        "bm_mean_3": bm_mean_3,
        "bm_mean_7": bm_mean_7,
        "bm_mean_15": bm_mean_15,
        "bm_diff_7": bm_diff_7,
        "bndbi_mean_7": bndbi_mean_7,
        "bndbi_mean_15": bndbi_mean_15,
        "bsp_mean_7": bsp_mean_7,
        "jrc_mean_7": jrc_mean_7,
        "jrc_mean_15": jrc_mean_15,
        "water_frac_7": water_frac_7,
        "core_mean_7": core_mean_7,
    }


def build_canal_unet_2d(in_channels: int, num_classes: int = 3, base_channels: int = 24):
    """Build a 3-level PyTorch 2D U-Net (pad_divisor=8) shared between training and live inference."""
    import torch
    import torch.nn as nn
    import torch.nn.functional as F

    def _dconv(c_in: int, c_out: int) -> nn.Sequential:
        return nn.Sequential(
            nn.Conv2d(c_in, c_out, 3, padding=1, bias=False),
            nn.BatchNorm2d(c_out),
            nn.ReLU(inplace=True),
            nn.Conv2d(c_out, c_out, 3, padding=1, bias=False),
            nn.BatchNorm2d(c_out),
            nn.ReLU(inplace=True),
        )

    class CanalFillUNet2D(nn.Module):
        def __init__(self, c_in: int, c_out: int, base: int) -> None:
            super().__init__()
            self.enc1 = _dconv(c_in, base)
            self.enc2 = _dconv(base, base * 2)
            self.enc3 = _dconv(base * 2, base * 4)
            self.bot = _dconv(base * 4, base * 8)
            self.pool = nn.MaxPool2d(2)
            self.up3 = nn.ConvTranspose2d(base * 8, base * 4, 2, stride=2)
            self.dec3 = _dconv(base * 8, base * 4)
            self.up2 = nn.ConvTranspose2d(base * 4, base * 2, 2, stride=2)
            self.dec2 = _dconv(base * 4, base * 2)
            self.up1 = nn.ConvTranspose2d(base * 2, base, 2, stride=2)
            self.dec1 = _dconv(base * 2, base)
            self.head = nn.Conv2d(base, c_out, 1)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            e1 = self.enc1(x)
            e2 = self.enc2(self.pool(e1))
            e3 = self.enc3(self.pool(e2))
            b = self.bot(self.pool(e3))
            d3 = self.up3(b)
            if d3.shape[2:] != e3.shape[2:]:
                d3 = F.interpolate(d3, size=e3.shape[2:], mode="bilinear", align_corners=False)
            d3 = self.dec3(torch.cat([d3, e3], dim=1))
            d2 = self.up2(d3)
            if d2.shape[2:] != e2.shape[2:]:
                d2 = F.interpolate(d2, size=e2.shape[2:], mode="bilinear", align_corners=False)
            d2 = self.dec2(torch.cat([d2, e2], dim=1))
            d1 = self.up1(d2)
            if d1.shape[2:] != e1.shape[2:]:
                d1 = F.interpolate(d1, size=e1.shape[2:], mode="bilinear", align_corners=False)
            d1 = self.dec1(torch.cat([d1, e1], dim=1))
            return self.head(d1)

    return CanalFillUNet2D(in_channels, num_classes, base_channels)
