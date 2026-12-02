"""All-Weather Monsoon AI: Sentinel-1 C-band SAR dual-pol false-color preview renderer
and automatic Optical + Sentinel-1 SAR cloud-proof scene pairing / fusion helper.
"""
from __future__ import annotations

import hashlib
import io
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import rasterio
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds

from . import catalog, settings
from .geo import local_utm_epsg
from .processing import lee_sigma_filter, sar_to_db

SAR_PREVIEW_DIR = settings.RESULTS_DIR / "sar_previews"


def _parse_dt(value: str | datetime | None) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def render_sar_false_color_png(
    scene_id: str,
    bbox: list[float] | tuple[float, float, float, float],
    *,
    max_dim: int = 512,
) -> bytes:
    """Render an ESA Copernicus Dual-Pol False-Color Sentinel-1 RTC PNG cropped to `bbox`:
      - Red   : VV backscatter dB (-22 to -2 dB) -> bright red/orange for buildings, embankments & fill
      - Green : VH backscatter dB (-28 to -8 dB) -> emerald green for vegetation / crops
      - Blue  : Inverted VV water response       -> deep blue/cyan for smooth open water & monsoon floods
    Works through 100% cloud cover and caches the rendered PNG on disk.
    """
    west, south, east, north = [float(x) for x in bbox]
    key = hashlib.sha256(
        f"{scene_id}|{west:.4f},{south:.4f},{east:.4f},{north:.4f}|{max_dim}".encode("utf-8")
    ).hexdigest()[:20]
    SAR_PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = SAR_PREVIEW_DIR / f"sar_{key}.png"
    if cache_path.is_file():
        return cache_path.read_bytes()

    item = catalog.get_item("sentinel-1-rtc", scene_id, sign_assets=True)
    vv_asset = item.assets.get("vv")
    vh_asset = item.assets.get("vh")
    if vv_asset is None or vh_asset is None:
        raise ValueError(f"Sentinel-1 RTC scene {scene_id} is missing vv/vh assets.")

    center_lat = (south + north) * 0.5
    center_lon = (west + east) * 0.5
    epsg = local_utm_epsg(center_lat, center_lon)
    left, bottom, right, top = transform_bounds("EPSG:4326", f"EPSG:{epsg}", west, south, east, north, densify_pts=15)
    span_x = max(100.0, right - left)
    span_y = max(100.0, top - bottom)
    if span_x >= span_y:
        width = max_dim
        height = max(64, int(round(max_dim * (span_y / span_x))))
    else:
        height = max_dim
        width = max(64, int(round(max_dim * (span_x / span_y))))
    dst_transform = from_bounds(left, bottom, right, top, width, height)
    dst_crs = f"EPSG:{epsg}"

    def _read_band(href: str) -> np.ndarray:
        out = np.full((height, width), np.nan, dtype=np.float32)
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.tiff"):
            with rasterio.open(href) as src:
                reproject(
                    source=rasterio.band(src, 1),
                    destination=out,
                    src_transform=src.transform,
                    src_crs=src.crs,
                    dst_transform=dst_transform,
                    dst_crs=dst_crs,
                    src_nodata=src.nodata,
                    dst_nodata=np.nan,
                    resampling=Resampling.bilinear,
                    num_threads=2,
                )
        return out

    vv_lin = _read_band(vv_asset.href)
    vh_lin = _read_band(vh_asset.href)
    valid = np.isfinite(vv_lin) & np.isfinite(vh_lin) & (vv_lin > 0) & (vh_lin > 0)

    if np.any(valid):
        vv_f = lee_sigma_filter(vv_lin, valid, window_size=5, equivalent_looks=4.4, sigma_multiplier=2.0)
        vh_f = lee_sigma_filter(vh_lin, valid, window_size=5, equivalent_looks=4.4, sigma_multiplier=2.0)
        vv_db = sar_to_db(vv_f)
        vh_db = sar_to_db(vh_f)
    else:
        vv_db = np.full((height, width), -22.0, dtype=np.float32)
        vh_db = np.full((height, width), -28.0, dtype=np.float32)

    # Copernicus Dual-Pol RGB mapping tailored for Bangladesh river/flood visibility
    r = np.clip((vv_db - (-22.0)) / 20.0, 0.0, 1.0)
    g = np.clip((vh_db - (-28.0)) / 18.0, 0.0, 1.0)
    water_signal = np.clip(((-13.5) - vv_db) / 10.5, 0.0, 1.0)
    b = np.clip(0.18 + 0.82 * water_signal, 0.0, 1.0)

    rgb = np.zeros((height, width, 3), dtype=np.uint8)
    rgb[..., 0] = np.where(valid, np.round(r * 255.0), 15).astype(np.uint8)
    rgb[..., 1] = np.where(valid, np.round(g * 255.0), 23).astype(np.uint8)
    rgb[..., 2] = np.where(valid, np.round(b * 255.0), 42).astype(np.uint8)

    buf = io.BytesIO()
    Image.fromarray(rgb, mode="RGB").save(buf, format="PNG", optimize=True)
    png_bytes = buf.getvalue()
    try:
        cache_path.write_bytes(png_bytes)
    except OSError:
        pass
    return png_bytes


def find_auto_fusion_scenes(
    region: dict[str, Any],
    *,
    start_date: date | None = None,
    end_date: date | None = None,
    mode: str = "fusion",
    max_cloud: float = 45.0,
) -> dict[str, Any]:
    """Automatically choose the best paired scenes for any Bangladesh AOI:
      - mode='sar'    : Pure all-weather Sentinel-1 RTC pair (100% cloud-proof monsoon mode)
      - mode='optical': Clear Sentinel-2 L2A pair
      - mode='fusion' : Clear Sentinel-2 L2A pair + matched Sentinel-1 RTC radar pair (<=5d gap);
                        automatically falls back to cloud-proof Sentinel-1 RTC if clouds block optical!
    """
    end_d = end_date or date.today()
    start_d = start_date or (end_d - timedelta(days=365))
    mode_norm = mode.strip().lower()

    sar_scenes: list[dict[str, Any]] = []
    if mode_norm in {"sar", "fusion", "auto"}:
        try:
            sar_scenes = catalog.search_scenes(region, "sentinel-1-rtc", start_d, end_d, limit=40, max_cloud=100)
        except Exception:
            sar_scenes = []

    opt_scenes: list[dict[str, Any]] = []
    if mode_norm in {"optical", "fusion", "auto"}:
        try:
            opt_scenes = catalog.search_scenes(region, "sentinel-2-l2a", start_d, end_d, limit=40, max_cloud=max_cloud)
        except Exception:
            opt_scenes = []

    def _pick_spaced_pair(scenes: list[dict[str, Any]], min_days: int = 14) -> tuple[dict[str, Any], dict[str, Any]] | None:
        if len(scenes) < 2:
            return None
        # scenes are sorted newest -> oldest
        after = scenes[0]
        after_dt = _parse_dt(after.get("datetime"))
        if after_dt is None:
            return None
        # Prefer a scene at least ~60-365 days earlier (or oldest available >= min_days)
        best_before = None
        for cand in reversed(scenes[1:]):
            cdt = _parse_dt(cand.get("datetime"))
            if cdt is None:
                continue
            gap_days = (after_dt - cdt).total_seconds() / 86400.0
            if gap_days >= min_days:
                best_before = cand
                break
        if best_before is None:
            for cand in reversed(scenes[1:]):
                cdt = _parse_dt(cand.get("datetime"))
                if cdt and (after_dt - cdt).total_seconds() >= 86400.0:
                    best_before = cand
                    break
        if best_before is None:
            return None
        return best_before, after

    def _match_sar_within_days(target_scene: dict[str, Any], candidates: list[dict[str, Any]], max_days: int = 5) -> dict[str, Any] | None:
        tdt = _parse_dt(target_scene.get("datetime"))
        if tdt is None:
            return None
        best = None
        best_gap = timedelta(days=max_days + 1)
        for s in candidates:
            sdt = _parse_dt(s.get("datetime"))
            if sdt is None:
                continue
            gap = abs(tdt - sdt)
            if gap <= timedelta(days=max_days) and gap < best_gap:
                best = s
                best_gap = gap
        return best

    # Pure SAR mode
    if mode_norm == "sar":
        sar_pair = _pick_spaced_pair(sar_scenes, min_days=12)
        if sar_pair is None:
            raise ValueError("Could not find two Sentinel-1 RTC scenes >=12 days apart for this area and date window.")
        return {
            "resolved_mode": "sar_all_weather",
            "request_data": {
                "before": {"collection": "sentinel-1-rtc", "id": sar_pair[0]["id"]},
                "after": {"collection": "sentinel-1-rtc", "id": sar_pair[1]["id"]},
            },
            "scenes_summary": {
                "before": sar_pair[0],
                "after": sar_pair[1],
                "sar_before": sar_pair[0],
                "sar_after": sar_pair[1],
            },
        }

    # Optical or Fusion mode
    opt_pair = _pick_spaced_pair(opt_scenes, min_days=14)
    if opt_pair is not None:
        before_opt, after_opt = opt_pair
        req: dict[str, Any] = {
            "before": {"collection": "sentinel-2-l2a", "id": before_opt["id"]},
            "after": {"collection": "sentinel-2-l2a", "id": after_opt["id"]},
        }
        sar_b = _match_sar_within_days(before_opt, sar_scenes, max_days=5) if mode_norm in {"fusion", "auto"} else None
        sar_a = _match_sar_within_days(after_opt, sar_scenes, max_days=5) if mode_norm in {"fusion", "auto"} else None
        resolved = "optical_sentinel2"
        if sar_b and sar_a and sar_b["id"] != sar_a["id"]:
            sb_dt = _parse_dt(sar_b.get("datetime"))
            sa_dt = _parse_dt(sar_a.get("datetime"))
            if sb_dt and sa_dt and (sa_dt - sb_dt) >= timedelta(days=1):
                req["sar_before"] = {"collection": "sentinel-1-rtc", "id": sar_b["id"]}
                req["sar_after"] = {"collection": "sentinel-1-rtc", "id": sar_a["id"]}
                resolved = "optical_sar_fusion"
        return {
            "resolved_mode": resolved,
            "request_data": req,
            "scenes_summary": {
                "before": before_opt,
                "after": after_opt,
                "sar_before": sar_b if "sar_before" in req else None,
                "sar_after": sar_a if "sar_after" in req else None,
            },
        }

    # Cloud-proof automatic fallback to Sentinel-1 SAR when clouds block Sentinel-2!
    if mode_norm in {"fusion", "auto"}:
        sar_pair = _pick_spaced_pair(sar_scenes, min_days=12)
        if sar_pair is not None:
            return {
                "resolved_mode": "sar_cloud_fallback",
                "request_data": {
                    "before": {"collection": "sentinel-1-rtc", "id": sar_pair[0]["id"]},
                    "after": {"collection": "sentinel-1-rtc", "id": sar_pair[1]["id"]},
                },
                "scenes_summary": {
                    "before": sar_pair[0],
                    "after": sar_pair[1],
                    "sar_before": sar_pair[0],
                    "sar_after": sar_pair[1],
                },
            }

    raise ValueError(
        "No usable Sentinel-2 optical or Sentinel-1 SAR scene pair was found for this location and date range."
    )
