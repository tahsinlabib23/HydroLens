from __future__ import annotations

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import backtest_jamuna_long as bjl  # noqa: E402


def test_flicker_flags_one_year_water():
    land = np.ones((10, 10), np.uint8)
    noisy = land.copy(); noisy[:3, :] = 2          # 30% water only this year
    assert bjl._flicker(noisy, land, land) == 0.3
    assert bjl._flicker(noisy, land, land) > bjl.MAX_FLICKER


def test_flicker_ignores_persistent_water_and_nodata():
    a = np.ones((10, 10), np.uint8); a[:, :4] = 2
    assert bjl._flicker(a, a, a) == 0.0
    nod = np.zeros((10, 10), np.uint8)
    assert bjl._flicker(a, nod, a) == 0.0
