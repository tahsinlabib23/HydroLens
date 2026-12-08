from __future__ import annotations

from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_bounds

from canalwatchai import ml_classifier


def test_compute_sar_pol_features_ranges_and_veg_response() -> None:
    # Water: low VV (-20 dB -> norm=-1.0), very low VH (-28 dB -> norm=-1.25)
    # Vegetation: moderate VV (-10 dB -> norm=+0.25), relatively high VH (-13 dB -> norm=+0.625)
    vv_norm = np.array([[-1.0, 0.25], [-0.5, 0.5]], dtype=np.float32)
    vh_norm = np.array([[-1.25, 0.625], [-1.0, 0.0]], dtype=np.float32)

    vh_vv_ratio, dprvi = ml_classifier._compute_sar_pol_features(vv_norm, vh_norm)

    assert vh_vv_ratio.shape == vv_norm.shape
    assert dprvi.shape == vv_norm.shape
    assert np.all(np.isfinite(vh_vv_ratio))
    assert np.all(np.isfinite(dprvi))
    assert float(vh_vv_ratio.min()) >= 0.0 and float(vh_vv_ratio.max()) <= 1.5
    assert float(dprvi.min()) >= 0.0 and float(dprvi.max()) <= 2.0
    # Dense canopy (index [0, 1]) has stronger cross-pol dpRVI than smooth water (index [0, 0])
    assert float(dprvi[0, 1]) > float(dprvi[0, 0])


def test_reproject_dry_ndvi_prior_unknown_region_returns_zeros() -> None:
    transform = from_bounds(91.0, 22.0, 91.01, 22.01, 16, 16)
    prior, avail = ml_classifier._reproject_dry_ndvi_prior(
        "nonexistent_region_xyz",
        (16, 16),
        transform,
        "EPSG:4326",
    )
    assert prior.shape == (16, 16)
    assert avail.shape == (16, 16)
    assert np.all(prior == 0.0)
    assert np.all(avail == 0.0)


def test_model_status_surfaces_sar_ckpt_and_predicts_sar_raster(tmp_path: Path, monkeypatch) -> None:
    if not ml_classifier.UNET_SAR_V2_CKPT.is_file():
        return
    monkeypatch.setattr(ml_classifier, "UNET_SAR_V3_CKPT", tmp_path / "missing_v3.pt")
    monkeypatch.setattr(ml_classifier, "UNET_SAR_PURE_V2_CKPT", tmp_path / "missing_pure.pt")
    status = ml_classifier.model_status()
    assert status["sar_unet_checkpoint"] == "unet_sar_monsoon_v2.pt"
    assert (status["sar_unet_metrics"] or {}).get("in_channels") == 8

    # Synthetic SAR-only GeoTIFF routes cleanly through v2 8-channel U-Net when v3/pure_v2 are disabled
    tif_path = tmp_path / "sar_only_test.tif"
    h, w = 32, 32
    transform = from_bounds(91.8, 22.3, 91.81, 22.31, w, h)
    vv = np.full((h, w), -11.5, dtype=np.float32)
    vh = np.full((h, w), -16.5, dtype=np.float32)
    mask = np.ones((h, w), dtype=np.float32)
    with rasterio.open(
        tif_path,
        "w",
        driver="GTiff",
        height=h,
        width=w,
        count=3,
        dtype="float32",
        crs="EPSG:4326",
        transform=transform,
    ) as dst:
        dst.write(vv, 1)
        dst.set_band_description(1, "after_vv_db")
        dst.write(vh, 2)
        dst.set_band_description(2, "after_vh_db")
        dst.write(mask, 3)
        dst.set_band_description(3, "valid_pair_mask")

    probs, pred_cls, valid, _meta, info = ml_classifier._predict_with_unet(
        tif_path,
        "nonexistent_region_xyz",
        ml_classifier.active_unet_checkpoint() or ml_classifier.UNET_SAR_V2_CKPT,
    )
    assert info["checkpoint"] == "unet_sar_monsoon_v2.pt"
    assert probs.shape == (h, w, len(ml_classifier.CLASSES))
    assert pred_cls.shape == (h, w)
    assert np.all(valid)
