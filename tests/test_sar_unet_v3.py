from __future__ import annotations

from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_bounds

from canalwatchai import ml_classifier


def _write_two_date_sar_tif(path: Path, h: int = 32, w: int = 32) -> None:
    transform = from_bounds(91.8, 22.3, 91.81, 22.31, w, h)
    after_vv = np.full((h, w), -10.5, dtype=np.float32)
    after_vh = np.full((h, w), -14.0, dtype=np.float32)
    before_vv = np.full((h, w), -17.0, dtype=np.float32)
    before_vh = np.full((h, w), -23.0, dtype=np.float32)
    mask = np.ones((h, w), dtype=np.float32)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=h,
        width=w,
        count=5,
        dtype="float32",
        crs="EPSG:4326",
        transform=transform,
    ) as dst:
        bands = [
            (after_vv, "after_vv_db"),
            (after_vh, "after_vh_db"),
            (before_vv, "before_vv_db"),
            (before_vh, "before_vh_db"),
            (mask, "valid_pair_mask"),
        ]
        for idx, (arr, name) in enumerate(bands, start=1):
            dst.write(arr, idx)
            dst.set_band_description(idx, name)


def test_local_std_5x5_shape_and_texture_sensitivity() -> None:
    flat = np.full((16, 16), -0.5, dtype=np.float32)
    flat_std = ml_classifier._local_std_5x5(flat)
    assert flat_std.shape == flat.shape
    assert np.allclose(flat_std, 0.0, atol=1e-6)

    textured = np.indices((16, 16)).sum(axis=0).astype(np.float32) % 2
    tex_std = ml_classifier._local_std_5x5(textured)
    assert tex_std.shape == textured.shape
    assert float(tex_std.min()) >= 0.0
    assert float(tex_std.mean()) > 0.45


def test_model_status_surfaces_v3_and_pure_fallback() -> None:
    if not (ml_classifier.UNET_SAR_V3_CKPT.is_file() and ml_classifier.UNET_SAR_PURE_V2_CKPT.is_file()):
        return
    status = ml_classifier.model_status()
    assert status["sar_unet_checkpoint"] == "unet_sar_monsoon_v3.pt"
    assert status["sar_pure_fallback_checkpoint"] == "unet_sar_monsoon_pure_v2.pt"
    assert (status["sar_unet_metrics"] or {}).get("in_channels") == 12


def test_sar_routing_pure_fallback_when_no_optical_prior(tmp_path: Path) -> None:
    if not ml_classifier.UNET_SAR_PURE_V2_CKPT.is_file():
        return
    tif_path = tmp_path / "sar_no_opt.tif"
    _write_two_date_sar_tif(tif_path)

    probs, pred_cls, valid, _meta, info = ml_classifier._predict_with_unet(
        tif_path,
        "nonexistent_region_xyz",
        ml_classifier.active_unet_checkpoint() or ml_classifier.UNET_SAR_V3_CKPT,
    )
    assert info["checkpoint"] == "unet_sar_monsoon_pure_v2.pt"
    assert probs.shape == (32, 32, len(ml_classifier.CLASSES))
    assert pred_cls.shape == (32, 32)
    assert np.all(valid)


def test_sar_routing_v3_when_optical_prior_available(tmp_path: Path, monkeypatch) -> None:
    if not ml_classifier.UNET_SAR_V3_CKPT.is_file():
        return
    tif_path = tmp_path / "sar_with_opt.tif"
    _write_two_date_sar_tif(tif_path)

    def _fake_priors(_region_id: str, dst_shape: tuple[int, int], _transform, _crs):
        ndvi = np.full(dst_shape, 0.35, dtype=np.float32)
        mndwi = np.full(dst_shape, 0.25, dtype=np.float32)
        avail = np.ones(dst_shape, dtype=np.float32)
        return ndvi, mndwi, avail

    monkeypatch.setattr(ml_classifier, "_reproject_dry_optical_priors", _fake_priors)

    probs, pred_cls, valid, _meta, info = ml_classifier._predict_with_unet(
        tif_path,
        "dummy_region_with_opt",
        ml_classifier.active_unet_checkpoint() or ml_classifier.UNET_SAR_V3_CKPT,
    )
    assert info["checkpoint"] == "unet_sar_monsoon_v3.pt"
    assert probs.shape == (32, 32, len(ml_classifier.CLASSES))
    assert pred_cls.shape == (32, 32)
    assert np.all(valid)
