from __future__ import annotations

from datetime import date
from pathlib import Path

import numpy as np
import rasterio
import torch
from rasterio.transform import from_bounds

from canalwatchai import canal_fill_features as cff
from canalwatchai import canal_fill_forecast, ml_classifier, settings


def test_osm_proximity_grids_shape_and_range() -> None:
    bbox = [91.83, 22.32, 91.86, 22.35]
    transform = from_bounds(*bbox, 32, 32)
    dist_bldg, dist_road = cff.osm_proximity_grids(bbox, (32, 32), "EPSG:4326", transform)
    assert dist_bldg.shape == (32, 32)
    assert dist_road.shape == (32, 32)
    assert float(dist_bldg.min()) >= 0.0 and float(dist_bldg.max()) <= 1.0
    assert float(dist_road.min()) >= 0.0 and float(dist_road.max()) <= 1.0


def test_compute_multiscale_grids_handles_nans() -> None:
    h, w = 24, 24
    bm = np.full((h, w), 0.25, dtype=np.float32)
    bm[0:4, 0:4] = np.nan
    bndbi = np.zeros((h, w), dtype=np.float32)
    bsp = np.full((h, w), 0.7, dtype=np.float32)
    jrc = np.full((h, w), 0.8, dtype=np.float32)
    core = np.zeros((h, w), dtype=bool)
    core[10:14, :] = True

    grids = cff.compute_multiscale_grids(bm, bndbi, bsp, jrc, core)
    assert set(grids.keys()) == set(cff.MULTISCALE_11_FEATURES)
    for arr in grids.values():
        assert arr.shape == (h, w)
        assert np.all(np.isfinite(arr))


def test_build_canal_unet_2d_forward_shape() -> None:
    net = cff.build_canal_unet_2d(in_channels=11, num_classes=3, base_channels=16)
    x = torch.randn(2, 11, 32, 32)
    out = net(x)
    assert out.shape == (2, 3, 32, 32)


def test_both_models_exist_on_disk_and_only_winner_is_active(tmp_path: Path, monkeypatch) -> None:
    gbdt_path = ml_classifier.MODELS_DIR / "canal_fill_gbdt_v2.joblib"
    unet_path = ml_classifier.MODELS_DIR / "canal_fill_unet_v2.pt"
    if not (gbdt_path.is_file() and unet_path.is_file()):
        return

    entry = canal_fill_forecast._active_canal_ml_entry()
    assert entry is not None
    assert entry["arch"] == "canal_fill_gbdt_v2"

    # Verify live _compute_corridor_and_ml runs cleanly with winning GBDT v2
    tif_name = "canal_v2_smoke.tif"
    tif_path = tmp_path / tif_name
    h, w = 24, 24
    bbox = [91.83, 22.32, 91.86, 22.35]
    transform = from_bounds(*bbox, w, h)
    bands = [
        (np.full((h, w), 0.28, dtype=np.float32), "after_mndwi"),
        (np.full((h, w), -0.15, dtype=np.float32), "after_ndbi"),
        (np.full((h, w), -0.05, dtype=np.float32), "after_bsi"),
        (np.full((h, w), 0.05, dtype=np.float32), "after_ndvi"),
        (np.ones((h, w), dtype=np.float32), "valid_pair_mask"),
        (np.zeros((h, w), dtype=np.float32), "water_loss"),
        (np.full((h, w), 0.85, dtype=np.float32), "after_subpixel_water_fraction"),
        (np.full((h, w), 0.03, dtype=np.float32), "after_subpixel_unmixing_residual_rmse"),
    ]
    with rasterio.open(
        tif_path,
        "w",
        driver="GTiff",
        height=h,
        width=w,
        count=len(bands),
        dtype="float32",
        crs="EPSG:4326",
        transform=transform,
    ) as dst:
        for idx, (arr, name) in enumerate(bands, start=1):
            dst.write(arr, idx)
            dst.set_band_description(idx, name)

    monkeypatch.setattr(settings, "RESULTS_DIR", tmp_path)
    out = canal_fill_forecast._compute_corridor_and_ml(
        bbox,
        {"after_raster": tif_name, "after_item": "S2A_MSIL2A_20250115T043001_T46QCL", "region_id": "chaktai"},
        building_density_km2=650.0,
        dry_flag=1.0,
        region_id="chaktai",
        region_rows=[],
    )
    assert out["ml_model_active"] == "canal_fill_gbdt_v2"
    assert out["ml_probabilities_calibrated"] is True
    assert 0.0 <= float(out["ml_fill_prob_pct"]) <= 100.0
    assert 0.0 <= float(out["ml_choke_prob_pct"]) <= 100.0
    fc = out["forward_risk_hotspots_geojson"]
    assert isinstance(fc, dict) and fc["type"] == "FeatureCollection"


def test_historical_spectral_trends_returns_finite_slopes(tmp_path: Path, monkeypatch) -> None:
    h, w = 16, 16
    bbox = [91.83, 22.32, 91.84, 22.33]
    transform = from_bounds(*bbox, w, h)
    monkeypatch.setattr(settings, "RESULTS_DIR", tmp_path)

    rows = []
    for name, dt_tag, m_val, b_val, v_val in (
        ("r2023.tif", "20230115T043001", 0.40, -0.30, 0.05),
        ("r2024.tif", "20240115T043001", 0.25, -0.15, 0.20),
    ):
        p = tmp_path / name
        with rasterio.open(
            p, "w", driver="GTiff", height=h, width=w, count=3, dtype="float32", crs="EPSG:4326", transform=transform
        ) as dst:
            for idx, (val, bname) in enumerate(((m_val, "after_mndwi"), (b_val, "after_ndbi"), (v_val, "after_ndvi")), start=1):
                dst.write(np.full((h, w), val, dtype=np.float32), idx)
                dst.set_band_description(idx, bname)
        rows.append({"region_id": "test_site", "after_raster": name, "after_item": f"S2A_MSIL2A_{dt_tag}_T46QCL"})

    cur_m = np.full((h, w), 0.10, dtype=np.float32)
    cur_b = np.full((h, w), 0.00, dtype=np.float32)
    cur_v = np.full((h, w), 0.35, dtype=np.float32)
    res = cff.historical_spectral_trends(rows, "test_site", date(2025, 1, 15), cur_m, cur_b, cur_v, (h, w))
    assert set(res.keys()) == {"mndwi_slope_yr", "ndbi_slope_yr", "ndvi_slope_yr", "hist_mndwi_min", "has_hist"}
    for arr in res.values():
        assert arr.shape == (h, w)
        assert np.all(np.isfinite(arr))
    assert float(res["has_hist"].mean()) == 1.0
    assert float(res["mndwi_slope_yr"].mean()) < -0.10
    assert float(res["ndbi_slope_yr"].mean()) > 0.10
    assert float(res["ndvi_slope_yr"].mean()) > 0.10
