import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "scripts")]

from canalwatchai import settings  # noqa: E402
import build_teesta_active_belt as btb  # noqa: E402


def _npz(tmp_path, mndwi, ndvi):
    p = tmp_path / "s.npz"
    np.savez_compressed(p, mndwi=mndwi.astype(np.float16), ndvi=ndvi.astype(np.float16),
                        bsi=np.zeros_like(mndwi, dtype=np.float16), valid=np.ones(mndwi.shape, np.uint8))
    return p


def test_belt_excludes_bare_fields_never_reached_by_the_river(tmp_path):
    h, w = 120, 120
    mndwi = np.full((h, w), -0.5)
    ndvi = np.full((h, w), 0.6)
    mndwi[:, 55:60] = 0.4               # channel
    ndvi[:, 30:85] = 0.05               # sand bed either side of the channel
    ndvi[:, 0:30] = 0.10                # harvested field, bare but never river, touching the sand
    ever = np.zeros((h, w), bool)
    ever[:, 32:83] = True               # river wandered across the sand bed in earlier years
    codes, _ = btb.belt_mask(_npz(tmp_path, mndwi, ndvi), ever)
    assert (codes[:, 40:75] == 2).all()        # sand bed is belt
    assert (codes[:, 0:25] == 1).mean() > 0.95  # the bare field stays land
    codes_no_hist, _ = btb.belt_mask(_npz(tmp_path, mndwi, ndvi), None)
    assert (codes_no_hist[:, 0:25] == 2).all()  # without history the field would merge into the belt


def test_teesta_region_routing():
    r = settings.REGIONS["teesta_dalia"]
    assert r["bank_forecast_method"] == "no_change"
    assert r["bank_edge"] == "active_belt"
    assert r["bank_band_floor_m"] / r["bank_band_z"][0] >= 25
    assert btb.OUT_NAME == "teesta_dalia"  # mask folder must match the region id
