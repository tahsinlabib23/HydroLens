"""HAND flood-susceptibility math and API endpoint tests."""
from __future__ import annotations

import json

import numpy as np
import pytest

from canalwatchai import settings, terrain


def test_compute_hand_identifies_low_floodplain_and_ignores_roof_spikes():
    # 12x12 synthetic floodplain sloped upward to the right, with one drainage channel on col 0..1
    # and a single 10 m rooftop/tree spike at (6, 4) that the 5x5 bare-earth opening should strip.
    dem = np.tile(np.linspace(1.0, 7.0, 12, dtype=np.float32), (12, 1))
    dem[6, 4] = 18.0  # building/tree spike on low terrain
    drain = np.zeros_like(dem, dtype=bool)
    drain[:, :2] = True  # river channel at 1.0–1.55 m

    hand, bare = terrain.compute_hand(dem, drain, bare_earth_window_px=5)
    assert np.all(np.isfinite(hand))
    assert float(hand.min()) == pytest.approx(0.0, abs=1e-4)
    # Channel/adjacent strip is <= 1.5 m
    assert float(hand[6, 2]) <= 1.5
    # Rooftop/tree spike was suppressed to local ground (~1.0-3.2 m), not 17 m above river
    assert float(bare[6, 4]) < 8.0
    assert float(hand[6, 4]) < 4.0
    # Upper terrace on right side remains clearly higher than river
    assert float(hand[6, 11]) > 2.5


def test_compute_hand_handles_empty_drainage_or_invalid():
    dem = np.full((6, 6), 5.0, dtype=np.float32)
    hand, _ = terrain.compute_hand(dem, np.zeros_like(dem, dtype=bool))
    assert np.all(np.isnan(hand))


def test_flood_susceptibility_endpoint(client):
    missing = client.get("/api/v1/forecasts/flood-susceptibility/no_such_site")
    assert missing.status_code == 200
    assert missing.json()["features"] == []
    assert missing.json()["meta"]["status"] == "not_built"

    assert client.get("/api/v1/forecasts/flood-susceptibility/bad..id").status_code == 400

    out_dir = settings.DATA_DIR / "research" / "hand_flood"
    out_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "type": "FeatureCollection",
        "meta": {"region_id": "t_hand", "status": "available", "very_low_pct_of_land": 42.0},
        "features": [{
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [91.4, 25.07]},
            "properties": {"tier": "very_low", "hand_range_m": "≤ 1.5 m"},
        }],
    }
    (out_dir / "t_hand.geojson").write_text(json.dumps(payload), encoding="utf-8")
    hit = client.get("/api/v1/forecasts/flood-susceptibility/t_hand")
    assert hit.status_code == 200
    assert hit.json()["features"][0]["properties"]["tier"] == "very_low"
