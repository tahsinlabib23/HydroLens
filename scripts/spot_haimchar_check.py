"""Independent check of Haimchar's 1993-94 and 1998 land area from SPOT World Heritage scenes.

SPOT SWH Level 1A scenes (raw sensor geometry, DIMAP) from CNES GEODES, non-commercial SWH licence,
in .data/reference/spot_swh/extracted/<scene>/IMAGERY.TIF + METADATA.DIM.

1. Georeference with the scene's own Direct_Location_Model (2nd-order polynomial row/col -> lon/lat):
   a 21x21 grid of model points is used as GCPs to warp onto the Haimchar 10 m Landsat/Sentinel grid.
2. Water (file band order is NIR, red, green, SWIR; see water_mask): SPOT 3 (green, red, NIR) uses (green - NIR)/(green + NIR); SPOT 4 adds SWIR and uses
   (green - SWIR)/(green + SWIR), as Landsat's MNDWI does. Threshold by Otsu over the frame
   (raw DNs are uncalibrated, so a fixed threshold would not transfer).
3. Align: the model has no ground control, so the warped mask is shifted to best agree with the Landsat
   seasonal composite of the same dry season (search +-1.5 km). The best shift is reported.
4. Land is measured on the same study area as scripts/compare_haimchar_erosion.py, and on the
   tight 500 m fixed footprint.

Writes .data/research/haimchar_check/spot.json.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.control import GroundControlPoint
from rasterio.warp import Resampling, reproject

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402
import compare_haimchar_erosion as ch  # noqa: E402

SPOT_DIR = settings.DATA_DIR / "reference" / "spot_swh" / "extracted"
OUT_JSON = settings.DATA_DIR / "research" / "haimchar_check" / "spot.json"
SEASON_OF = {"1993-11-26": 1993, "1994-03-10": 1993, "1998-12-26": 1998}


def _floats(tag: str, text: str) -> list[float]:
    block = re.search(rf"<{tag}>(.*?)</{tag}>", text, re.S).group(1)
    return [float(v) for v in re.findall(r">([+\-0-9.eE]+)<", block)]


def location_model(dim: str):
    block = re.search(r"<Direct_Location_Model>(.*?)</Direct_Location_Model>", dim, re.S).group(1)
    lc, pc = _floats("lc_List", block), _floats("pc_List", block)
    def lonlat(row: np.ndarray, col: np.ndarray):
        t = np.stack([np.ones_like(row), row, col, row * row, row * col, col * col])
        return np.tensordot(lc, t, 1), np.tensordot(pc, t, 1)
    return lonlat


def band_names(dim: str) -> list[str]:
    return re.findall(r"<BAND_DESCRIPTION>\s*([^<]+?)\s*</BAND_DESCRIPTION>", dim)


def otsu(v: np.ndarray) -> float:
    hist, edges = np.histogram(v, bins=256)
    w = np.cumsum(hist); mu = np.cumsum(hist * (edges[:-1] + edges[1:]) / 2)
    wt, mt = w[-1], mu[-1]
    between = (mt * w - mu * wt) ** 2 / np.maximum(w * (wt - w), 1)
    return float(edges[int(np.argmax(between)) + 1])


def warp_scene(folder: Path, grid: dict) -> tuple[dict[str, np.ndarray], list[str]]:
    dim = (folder / "METADATA.DIM").read_text(errors="ignore")
    lonlat = location_model(dim)
    rr, cc = np.meshgrid(np.linspace(1, 3000, 21), np.linspace(1, 3000, 21), indexing="ij")
    lon, lat = lonlat(rr.ravel(), cc.ravel())
    gcps = [GroundControlPoint(row=r - 0.5, col=c - 0.5, x=x, y=y) for r, c, x, y in zip(rr.ravel(), cc.ravel(), lon, lat)]
    names = band_names(dim)
    out = {}
    with rasterio.open(folder / "IMAGERY.TIF") as src:
        for b in range(1, src.count + 1):
            dst = np.zeros((grid["height"], grid["width"]), np.float32)
            reproject(src.read(b).astype(np.float32), dst, gcps=gcps, src_crs="EPSG:4326", dst_transform=grid["transform"],
                      dst_crs=grid["crs"], resampling=Resampling.bilinear, src_nodata=0, dst_nodata=0)
            out[names[b - 1] if b - 1 < len(names) else f"B{b}"] = dst
    return out, names


def water_mask(bands: dict[str, np.ndarray]) -> tuple[np.ndarray, np.ndarray, str, float]:
    # The SWH L1A GeoTIFFs store the bands as NIR, red, green (+ SWIR) even though METADATA.DIM labels
    # them XS1, XS2, XS3: checked against Landsat water/land, band 1 is dark over water (36 vs 91 on land)
    # and band 3 is not. The DIMAP display order (red channel = band 1) is consistent with that.
    keys = list(bands)
    nir, green = bands[keys[0]], bands[keys[2]]
    other, name = (bands[keys[3]], "green-SWIR") if len(keys) >= 4 else (nir, "green-NIR")
    valid = (green > 0) & (other > 0) & (green < 255) & (other < 255)
    idx = np.where(valid, (green - other) / np.maximum(green + other, 1), np.nan)
    thr = otsu(idx[valid])
    return valid, valid & (idx >= thr), name, thr


def best_shift(spot_water: np.ndarray, spot_valid: np.ndarray, ref: np.ndarray, max_px: int = 150, step: int = 3):
    """Shift (dy, dx) in 10 m pixels maximising agreement with the Landsat composite (codes 1/2)."""
    def score(dy, dx):
        sw = np.roll(np.roll(spot_water, dy, 0), dx, 1); sv = np.roll(np.roll(spot_valid, dy, 0), dx, 1)
        ok = sv & (ref > 0)
        return float(((sw == (ref == 2)) & ok).sum() / max(ok.sum(), 1))
    best = max(((score(dy, dx), dy, dx) for dy in range(-max_px, max_px + 1, step * 5) for dx in range(-max_px, max_px + 1, step * 5)))
    _, by, bx = best
    best = max(((score(dy, dx), dy, dx) for dy in range(by - 15, by + 16, step) for dx in range(bx - 15, bx + 16, step)))
    _, by, bx = best
    best = max(((score(dy, dx), dy, dx) for dy in range(by - 3, by + 4) for dx in range(bx - 3, bx + 4)))
    return best


def main() -> None:
    bl.S2_DIR = brm.S2_DIR
    grid = bl.reference_grid(ch.SITE)
    shape_hw = (grid["height"], grid["width"])
    area, _, _ = ch.study_area(grid["crs"], grid["transform"], shape_hw)
    px_km2 = grid["pixel_area_m2"] / 1e6
    res = {}
    for folder in sorted(SPOT_DIR.iterdir()):
        date = re.search(r"(\d{4}-\d{2}-\d{2})", folder.name).group(1)
        season = SEASON_OF.get(date)
        ref_path = ch.SEASONAL_DIR / f"{season}_composite_water.tif"
        with rasterio.open(ref_path) as src:
            ref = src.read(1)
        bands, names = warp_scene(folder, grid)
        valid, water, index_name, thr = water_mask(bands)
        agree, dy, dx = best_shift(water, valid, ref)
        water = np.roll(np.roll(water, dy, 0), dx, 1); valid = np.roll(np.roll(valid, dy, 0), dx, 1)
        ok = valid & area
        cov = float(ok.sum() / area.sum())
        land = float((ok & ~water).sum() * px_km2 / max(cov, 1e-6))
        ref_land = float(((ref == 1) & area).sum() * px_km2)
        codes = np.zeros(shape_hw, np.uint8); codes[valid & ~water] = 1; codes[water] = 2
        bl.write_mask(ch.SEASONAL_DIR.parent / f"{ch.SITE}_spot" / f"{date}_spot_water.tif", codes, grid["profile"])
        res[date] = {"scene": folder.name, "bands": names, "water_index": index_name, "otsu_threshold": round(thr, 3),
                     "shift_m": [int(dy * 10), int(dx * 10)], "agreement_with_landsat": round(agree, 3),
                     "study_area_coverage": round(cov, 3), "spot_land_km2": round(land, 1),
                     "landsat_season": season, "landsat_composite_land_km2": round(ref_land, 1)}
        print(date, json.dumps(res[date]), flush=True)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(res, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
