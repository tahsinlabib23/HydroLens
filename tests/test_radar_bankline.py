from __future__ import annotations

from datetime import date

import numpy as np

from canalwatchai import radar_bankline as rb


def test_season_year_switches_after_window():
    assert rb.season_year(date(2026, 11, 10)) == 2025
    assert rb.season_year(date(2026, 12, 6)) == 2026


def test_majority_smooth_removes_speckle():
    codes = np.full((9, 9), 1, np.uint8)
    codes[:, :4] = 2
    codes[6, 7] = 2                      # isolated speckle in land
    out = rb.majority_smooth(codes, size=3)
    assert out[6, 7] == 1 and out[4, 1] == 2


def test_edge_matching_picks_bank_not_bar():
    d = np.arange(0, 3000, 10.0)
    codes = np.full(d.size, 2, np.uint8)
    codes[100:120] = 1                   # mid-river bar edge at ~1000 m
    codes[245:] = 1                      # real bank at ~2450 m
    edges = rb.persistent_edges(codes, d)
    assert len(edges) == 2
    assert abs(rb.match_edge(edges, 2400.0) - 2445.0) < 10
    assert rb.match_edge(edges, 1700.0) is None  # nothing within 600 m


def test_river_routing_config():
    from canalwatchai import settings
    assert settings.REGIONS["chandpur_meghna"]["bank_forecast_method"] == "half_trend"
    assert settings.REGIONS["padma_23p62_90p04"]["bank_forecast_method"] == "no_change"
    for rid in ("chandpur_meghna", "padma_23p62_90p04"):
        assert settings.REGIONS[rid]["module"] == "charlife"
        assert (settings.DATA_DIR / "reference" / settings.REGIONS[rid]["bank_mask_root"]).name == "river_long_masks"
