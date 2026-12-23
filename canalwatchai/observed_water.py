"""Picture of what the satellite saw in a saved check, for the map background.

Big rivers move, so the river on a street map can be years out of date. For river places the picture paints the water and
land of the later image; for every place it stripes the part that could not be compared (outside the image, or cloud).
"""
from __future__ import annotations

import io
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image
from rasterio.warp import Resampling, calculate_default_transform, reproject, transform_bounds

WATER = (150, 196, 214, 255)
LAND = (226, 223, 218, 255)     # same as the street map's land
STRIPE = (95, 105, 100, 105)
STRIPE_GAP = (95, 105, 100, 40)
BANDS = ("after_water_screen", "valid_pair_mask")


@lru_cache(maxsize=32)
def _render(path: str, _mtime: float, paint_river: bool) -> tuple[bytes, tuple[float, float, float, float]]:
    with rasterio.open(path) as src:
        names = list(src.descriptions)
        if any(b not in names for b in BANDS):
            raise ValueError("This saved check has no water picture.")
        transform, width, height = calculate_default_transform(src.crs, "EPSG:3857", src.width, src.height, *src.bounds)
        water, valid = (np.zeros((height, width), dtype="float32") for _ in BANDS)
        inside = np.zeros((height, width), dtype="uint8")
        warp = {"src_transform": src.transform, "src_crs": src.crs, "dst_transform": transform, "dst_crs": "EPSG:3857",
                "resampling": Resampling.nearest}
        for name, out in zip(BANDS, (water, valid)):
            reproject(src.read(names.index(name) + 1), out, **warp)
        reproject(np.ones((src.height, src.width), dtype="uint8"), inside, **warp)
    valid = (valid > 0.5) & (inside > 0)
    picture = np.zeros((height, width, 4), dtype="uint8")
    rows, cols = np.indices((height, width))
    hidden = (inside > 0) & ~valid
    picture[hidden] = STRIPE_GAP
    picture[hidden & ((rows + cols) % 36 < 12)] = STRIPE
    if paint_river:
        picture[valid] = LAND
        picture[valid & (water > 0.5)] = WATER
    out = io.BytesIO()
    Image.fromarray(picture).save(out, "PNG", optimize=True)
    left, top = transform.c, transform.f
    bounds = transform_bounds("EPSG:3857", "EPSG:4326", left, top + transform.e * height, left + transform.a * width, top)
    return out.getvalue(), bounds


def picture(path: Path, paint_river: bool) -> tuple[bytes, tuple[float, float, float, float]]:
    """(PNG in web-map projection, (west, south, east, north)); ValueError when the file lacks the needed bands."""
    return _render(str(path), path.stat().st_mtime, paint_river)
