import io

import numpy as np
import pytest
import rasterio
from PIL import Image
from rasterio.transform import from_origin

from canalwatchai import observed_water as ow


def _raster(path, names=("after_water_screen", "valid_pair_mask")):
    water = np.zeros((100, 100), "float32")
    water[:, :50] = 1
    valid = np.ones((100, 100), "float32")
    valid[:, 75:] = 0
    with rasterio.open(path, "w", driver="GTiff", width=100, height=100, count=2, dtype="float32", nodata=-9999.0,
                       crs="EPSG:32645", transform=from_origin(760000, 2750000, 10, 10)) as dst:
        for i, (name, band) in enumerate(zip(names, (np.where(valid > 0, water, -9999), valid)), 1):
            dst.write(band.astype("float32"), i)
            dst.set_band_description(i, name)
    return path


def test_river_place_paints_water_land_and_unseen(tmp_path):
    png, (w, s, e, n) = ow.picture(_raster(tmp_path / "a.tif"), paint_river=True)
    img = np.asarray(Image.open(io.BytesIO(png)))
    mid, width = img.shape[0] // 2, img.shape[1]
    assert tuple(img[mid, width // 4]) == ow.WATER
    assert tuple(img[mid, int(width * 0.62)]) == ow.LAND
    assert tuple(img[mid, int(width * 0.87)]) in (ow.STRIPE, ow.STRIPE_GAP)
    assert 89 < w < e < 90 and 24 < s < n < 25


def test_canal_place_keeps_the_street_map_where_compared(tmp_path):
    png, _ = ow.picture(_raster(tmp_path / "b.tif"), paint_river=False)
    img = np.asarray(Image.open(io.BytesIO(png)))
    assert img[img.shape[0] // 2, img.shape[1] // 4, 3] == 0


def test_old_file_without_the_bands_is_refused(tmp_path):
    with pytest.raises(ValueError):
        ow.picture(_raster(tmp_path / "c.tif", names=("x", "y")), paint_river=True)
