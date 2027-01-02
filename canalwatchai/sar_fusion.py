"""All-Weather Monsoon AI: Sentinel-1 C-band SAR dual-pol false-color preview renderer
and automatic Optical + Sentinel-1 SAR cloud-proof scene pairing / fusion helper.
"""
from __future__ import annotations

import hashlib
import io
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from typing import Any

import numpy as np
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


S2, S1 = "sentinel-2-l2a", "sentinel-1-rtc"
CLEAR_ENOUGH = 0.95      # share of the place a photo shows without cloud; the first such photo is taken
CLEAR_LEAST = 0.60       # otherwise the clearest photo, if it shows at least this much
LOOKS = 6                # photos opened at once; at most two rounds per search
SEASON_DAYS = 45         # how far from the same day a year earlier the older picture may be
RADAR_REPEAT = 360       # 30 passes of 12 days: the same radar track, about a year earlier
NO_PAIR = "No clear pair of satellite pictures from the same season was found here. Try photo + radar or radar only."
NO_RADAR_PAIR = "No pair of radar pictures from the same season was found for this place and time."


def _day(scene: dict[str, Any]) -> date:
    return _parse_dt(scene["datetime"]).date()


def _search(region: dict[str, Any], collection: str, start: date, end: date, max_cloud: float = 100) -> list[dict[str, Any]]:
    """Newest first. Windows are kept short, because one search returns at most 100 pictures."""
    if start > end:
        return []
    return [s for s in catalog.search_scenes(region, collection, start, end, limit=100, max_cloud=max_cloud) if _parse_dt(s.get("datetime"))]


def _clearest(region: dict[str, Any], scenes: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The first photo, in the order given, that shows the place itself clearly. The cloud figure in the catalogue is
    for a whole 110 km picture, and many pictures only touch a corner of the place."""
    from . import analysis
    grid = analysis.make_grid(region)

    def share(scene: dict[str, Any]) -> float:
        try:
            return analysis.clear_share(catalog.get_item(S2, scene["id"]), grid)
        except Exception:  # noqa: BLE001 - one unreadable picture must not stop the search
            return 0.0

    best: tuple[float, dict[str, Any]] | None = None
    with ThreadPoolExecutor(LOOKS) as pool:
        for at in range(0, 2 * LOOKS, LOOKS):
            group = scenes[at:at + LOOKS]
            for scene, clear in zip(group, pool.map(share, group)):
                if clear >= CLEAR_ENOUGH:
                    return scene
                if clear >= CLEAR_LEAST and (best is None or clear > best[0]):
                    best = (clear, scene)
    return best[1] if best else None


def _older_window(after: date, back: int, start: date | None) -> tuple[date, date, date]:
    """(day aimed for, first day, last day) for the older picture. Dates a person chose are kept."""
    target = max(after - timedelta(days=back), start or date.min)
    first = max(target - timedelta(days=SEASON_DAYS), start or date.min)
    return target, first, min(target + timedelta(days=SEASON_DAYS), after - timedelta(days=12))


def _photo_pair(region: dict[str, Any], start: date | None, end: date, max_cloud: float,
                windows: tuple[tuple[int, int], ...]) -> tuple[dict[str, Any], dict[str, Any]] | None:
    after = None
    for first, last in windows:
        opened = _search(region, S2, max(end - timedelta(days=first), start or date.min), end - timedelta(days=last), max_cloud)
        after = _clearest(region, opened)
        if after:
            break
    if after is None:
        return None
    target, first_day, last_day = _older_window(_day(after), 365, start)
    older = _search(region, S2, first_day, last_day, max_cloud)
    before = _clearest(region, sorted(older, key=lambda s: abs((_day(s) - target).days)))
    return (before, after) if before else None


def _covering(region: dict[str, Any], scenes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    w, s, e, n = region["bbox"]
    return [x for x in scenes if x.get("bbox") and x["bbox"][0] <= w and x["bbox"][1] <= s and x["bbox"][2] >= e and x["bbox"][3] >= n]


def _track_gap(a: dict[str, Any], b: dict[str, Any]) -> float:
    """Minutes between the times of day of two radar passes: near 0 for the same track, which sees the ground from the
    same side."""
    ta, tb = _parse_dt(a["datetime"]), _parse_dt(b["datetime"])
    gap = abs((ta.hour * 60 + ta.minute + ta.second / 60) - (tb.hour * 60 + tb.minute + tb.second / 60))
    return min(gap, 1440 - gap)


def _radar_pair(region: dict[str, Any], start: date | None, end: date) -> tuple[dict[str, Any], dict[str, Any]] | None:
    recent = _covering(region, _search(region, S1, max(end - timedelta(days=60), start or date.min), end))
    for after in recent[:8]:
        target, first_day, last_day = _older_window(_day(after), RADAR_REPEAT, start)
        older = [s for s in _covering(region, _search(region, S1, first_day, last_day)) if _track_gap(s, after) < 2]
        if older:
            return min(older, key=lambda s: abs((_day(s) - target).days)), after
    return None


def _radar_for_photos(region: dict[str, Any], before: dict[str, Any], after: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]] | None:
    """Radar pictures within 5 days of both photos, from the same track."""
    def near(photo: dict[str, Any]) -> list[dict[str, Any]]:
        day = _day(photo)
        found = _covering(region, _search(region, S1, day - timedelta(days=6), min(day + timedelta(days=6), date.today())))
        taken = _parse_dt(photo["datetime"])
        gap = lambda s: abs(_parse_dt(s["datetime"]) - taken)  # noqa: E731
        return sorted((s for s in found if gap(s) <= timedelta(days=5)), key=gap)

    pairs = [(b, a) for b in near(before) for a in near(after) if _track_gap(b, a) < 2 and _day(b) < _day(a)]
    return pairs[0] if pairs else None


def suggest_pair(region: dict[str, Any], collection: str, start: date | None, end: date, max_cloud: float) -> list[dict[str, Any]] | None:
    """[older, newer]: a good pair of one kind of picture to compare, for a person choosing by hand."""
    end = min(end, date.today())
    if collection == S2:
        pair = _photo_pair(region, start, end, max_cloud, ((60, 0), (150, 61)))
    else:
        pair = _radar_pair(region, start, end)
    return list(pair) if pair else None


def find_auto_fusion_scenes(
    region: dict[str, Any],
    *,
    start_date: date | None = None,
    end_date: date | None = None,
    mode: str = "fusion",
    max_cloud: float = 45.0,
) -> dict[str, Any]:
    """Choose the two pictures to compare: the newest good one, and one from the same season a year earlier, so that
    the yearly rise and fall of the rivers is not mistaken for change.
      - mode='sar'    : two Sentinel-1 radar pictures, which see through cloud
      - mode='optical': two clear Sentinel-2 photos
      - mode='fusion' : two clear photos, with radar pictures within 5 days of them when there are any;
                        radar alone when cloud hides the place
    A narrower date range from the person is respected.
    """
    if start_date and end_date and start_date > end_date:
        raise ValueError("The scene start date must be on or before its end date.")
    end = min(end_date or date.today(), date.today())
    mode = mode.strip().lower()

    if mode != "sar":
        # photos alone may be up to 150 days old; otherwise recent radar is better than an old photo
        photos = _photo_pair(region, start_date, end, max_cloud, ((60, 0), (150, 61)) if mode == "optical" else ((60, 0),))
        if photos:
            before, after = photos
            radar = _radar_for_photos(region, before, after) if mode != "optical" else None
            request = {"before": {"collection": S2, "id": before["id"]}, "after": {"collection": S2, "id": after["id"]}}
            if radar:
                request.update(sar_before={"collection": S1, "id": radar[0]["id"]}, sar_after={"collection": S1, "id": radar[1]["id"]})
            return {
                "resolved_mode": "optical_sar_fusion" if radar else "optical_sentinel2",
                "request_data": request,
                "scenes_summary": {"before": before, "after": after, "sar_before": radar[0] if radar else None,
                                   "sar_after": radar[1] if radar else None},
            }
        if mode == "optical":
            raise ValueError(NO_PAIR)

    radar = _radar_pair(region, start_date, end)
    if radar is None:
        raise ValueError(NO_RADAR_PAIR)
    return {
        "resolved_mode": "sar_all_weather" if mode == "sar" else "sar_cloud_fallback",
        "request_data": {"before": {"collection": S1, "id": radar[0]["id"]}, "after": {"collection": S1, "id": radar[1]["id"]}},
        "scenes_summary": {"before": radar[0], "after": radar[1], "sar_before": radar[0], "sar_after": radar[1]},
    }
