from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from . import settings
from .land_units import estimated_land_units


@dataclass
class SpectralStack:
    bands: dict[str, np.ndarray]
    valid: np.ndarray
    scale_factor: float = 1.0
    offset: float = 0.0


def normalized_difference(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    denominator = a + b
    return np.divide(a - b, denominator, out=np.full_like(a, np.nan, dtype=np.float32),
                     where=np.isfinite(denominator) & (np.abs(denominator) > 1e-6))


def optical_indices(stack: SpectralStack) -> dict[str, np.ndarray]:
    reflectance = {name: (value.astype(np.float32) * stack.scale_factor + stack.offset)
                   for name, value in stack.bands.items()}
    green, blue = reflectance["green"], reflectance["blue"]
    red, nir, swir = reflectance["red"], reflectance["nir"], reflectance["swir1"]
    mndwi = normalized_difference(green, swir)
    ndwi = normalized_difference(green, nir)
    ndvi = normalized_difference(nir, red)
    ndbi = normalized_difference(swir, nir)
    bsi_numerator = (swir + red) - (nir + blue)
    bsi_denominator = (swir + red) + (nir + blue)
    bsi = np.divide(bsi_numerator, bsi_denominator, out=np.full_like(bsi_numerator, np.nan),
                    where=np.isfinite(bsi_denominator) & (np.abs(bsi_denominator) > 1e-6))
    valid = stack.valid.copy()
    for value in (mndwi, ndwi, ndvi, ndbi, bsi):
        valid &= np.isfinite(value)
    return {"mndwi": mndwi, "ndwi": ndwi, "ndvi": ndvi, "ndbi": ndbi, "bsi": bsi, "valid": valid}


def subpixel_water_fraction_unmixing(stack: SpectralStack) -> tuple[np.ndarray, np.ndarray]:
    """Estimate water fraction and spectral residual with a constrained two-endmember NIR/SWIR mixture.

    The endmembers are configurable scene-independent reflectance defaults. They need
    local calibration; the fraction is a screening estimate, not a sub-pixel boundary.
    """
    nir = stack.bands["nir"].astype(np.float32) * stack.scale_factor + stack.offset
    swir = stack.bands["swir1"].astype(np.float32) * stack.scale_factor + stack.offset
    water_endmember = np.asarray([
        float(getattr(settings, "WATER_ENDMEMBER_NIR", 0.025)),
        float(getattr(settings, "WATER_ENDMEMBER_SWIR", 0.015)),
    ], dtype=np.float32)
    land_endmember = np.asarray([
        float(getattr(settings, "LAND_ENDMEMBER_NIR", 0.28)),
        float(getattr(settings, "LAND_ENDMEMBER_SWIR", 0.24)),
    ], dtype=np.float32)
    endmember_delta = water_endmember - land_endmember
    denominator = float(np.dot(endmember_delta, endmember_delta))
    fraction = np.full(nir.shape, np.nan, dtype=np.float32)
    residual = np.full(nir.shape, np.nan, dtype=np.float32)
    valid = np.asarray(stack.valid, dtype=bool) & np.isfinite(nir) & np.isfinite(swir)
    if not np.isfinite(denominator) or denominator <= 1e-8 or not np.any(valid):
        return fraction, residual

    # This is the constrained least-squares projection of each two-band observation
    # onto the water-land endmember line segment, with abundance constrained to [0, 1].
    numerator = ((nir - land_endmember[0]) * endmember_delta[0]
                 + (swir - land_endmember[1]) * endmember_delta[1])
    fraction[valid] = np.clip(numerator[valid] / denominator, 0.0, 1.0)
    reconstructed_nir = land_endmember[0] + fraction[valid] * endmember_delta[0]
    reconstructed_swir = land_endmember[1] + fraction[valid] * endmember_delta[1]
    residual[valid] = np.sqrt(((nir[valid] - reconstructed_nir) ** 2
                               + (swir[valid] - reconstructed_swir) ** 2) / 2.0)
    return fraction, residual


def subpixel_water_fraction(stack: SpectralStack) -> np.ndarray:
    """Backward-compatible water-fraction accessor using the linear unmixing model."""
    return subpixel_water_fraction_unmixing(stack)[0]


def sar_to_db(power: np.ndarray) -> np.ndarray:
    """Planetary Computer Sentinel-1 RTC samples are linear power in this provider."""
    values = power.astype(np.float32)
    result = np.full_like(values, np.nan, dtype=np.float32)
    positive = np.isfinite(values) & (values > 0)
    result[positive] = 10.0 * np.log10(values[positive])
    return result


def lee_sigma_filter(power: np.ndarray, valid: np.ndarray, *, window_size: int = 3,
                     equivalent_looks: float = 4.0, sigma_multiplier: float = 2.0) -> np.ndarray:
    """Apply the classic Lee Sigma range filter to linear SAR power.

    The neighborhood mean is formed from valid samples within a multiplicative
    two-sigma interval around the center pixel. The speckle coefficient of
    variation is approximated as 1/sqrt(equivalent_looks); this assumption and
    the window size need local calibration before the output is treated as a
    validated classifier input.
    """
    values = np.asarray(power, dtype=np.float32)
    valid_mask = np.asarray(valid, dtype=bool) & np.isfinite(values) & (values > 0)
    if values.ndim != 2 or valid_mask.shape != values.shape:
        raise ValueError("Lee Sigma filtering expects matching 2-D power and validity arrays.")
    if window_size < 3 or window_size > 15 or window_size % 2 == 0:
        raise ValueError("Lee Sigma window size must be an odd integer from 3 through 15.")
    if not np.isfinite(equivalent_looks) or equivalent_looks <= 0:
        raise ValueError("Equivalent number of looks must be positive.")
    if not np.isfinite(sigma_multiplier) or sigma_multiplier <= 0:
        raise ValueError("Sigma multiplier must be positive.")

    radius = window_size // 2
    source = np.where(valid_mask, values, 0.0).astype(np.float32, copy=False)
    padded_values = np.pad(source, radius, mode="reflect")
    padded_valid = np.pad(valid_mask, radius, mode="reflect")
    center = padded_values[radius:radius + values.shape[0], radius:radius + values.shape[1]]
    center_valid = padded_valid[radius:radius + values.shape[0], radius:radius + values.shape[1]]
    relative_range = sigma_multiplier / np.sqrt(equivalent_looks)
    lower = np.maximum(0.0, center * (1.0 - relative_range))
    upper = center * (1.0 + relative_range)
    total = np.zeros_like(center, dtype=np.float32)
    count = np.zeros_like(center, dtype=np.uint16)

    for row in range(window_size):
        for col in range(window_size):
            neighbor = padded_values[row:row + values.shape[0], col:col + values.shape[1]]
            neighbor_valid = padded_valid[row:row + values.shape[0], col:col + values.shape[1]]
            include = (center_valid & neighbor_valid & (neighbor >= lower) & (neighbor <= upper))
            total += np.where(include, neighbor, 0.0)
            count += include.astype(np.uint16)

    filtered = np.divide(total, count, out=center.copy(), where=count > 0)
    filtered[~center_valid] = np.nan
    return filtered.astype(np.float32, copy=False)


def sentinel_dual_water_index(vv_db: np.ndarray, vh_db: np.ndarray) -> np.ndarray:
    """Compute SDWI = ln(10 × VV × VH) − 8 from Sentinel-1 dB inputs."""
    vv = np.asarray(vv_db, dtype=np.float32)
    vh = np.asarray(vh_db, dtype=np.float32)
    if vv.shape != vh.shape:
        raise ValueError("VV and VH arrays must have matching shapes for SDWI.")
    result = np.full(vv.shape, np.nan, dtype=np.float32)
    valid = np.isfinite(vv) & np.isfinite(vh)
    result[valid] = (math.log(10.0) + (math.log(10.0) / 10.0) * (vv[valid] + vh[valid]) - 8.0)
    return result


def sar_water_mask(vv_db: np.ndarray, vh_db: np.ndarray) -> np.ndarray:
    return (np.isfinite(vv_db) & np.isfinite(vh_db)
            & (vv_db <= settings.SAR_VV_WATER_THRESHOLD_DB)
            & (vh_db <= settings.SAR_VH_WATER_THRESHOLD_DB))


def sar_high_vv_structure_proxy(vv_db: np.ndarray, vh_db: np.ndarray) -> np.ndarray:
    """Flag high VV return with VV/VH contrast as a structure-change proxy, not a classifier."""
    return (np.isfinite(vv_db) & np.isfinite(vh_db)
            & (vv_db >= settings.SAR_VV_STRUCTURE_THRESHOLD_DB)
            & ((vv_db - vh_db) >= settings.SAR_VV_VH_STRUCTURE_CONTRAST_DB))


def water_fusion(optical_water: np.ndarray, optical_valid: np.ndarray,
                 radar_water: np.ndarray | None, radar_valid: np.ndarray | None) -> np.ndarray:
    if radar_water is None or radar_valid is None:
        return optical_water & optical_valid
    optical_vote = optical_water.astype(np.float32) * 0.65
    radar_vote = radar_water.astype(np.float32) * 0.35
    score = optical_vote + radar_vote
    score[~optical_valid & radar_valid] = radar_water[~optical_valid & radar_valid].astype(np.float32)
    return score >= 0.5


def area_summary(mask: np.ndarray, pixel_area_m2: float) -> dict[str, float | int]:
    count = int(np.count_nonzero(mask))
    square_meters = count * pixel_area_m2
    return {"pixel_count": count, "area_m2": round(square_meters, 2),
            "area_hectares": round(square_meters / 10000, 4),
            **estimated_land_units(square_meters)}


def fractional_area_summary(fraction: np.ndarray, pixel_area_m2: float,
                            valid: np.ndarray) -> dict[str, float | int | str]:
    """Convert water fractions to water-equivalent area over valid grid cells."""
    values = np.asarray(fraction, dtype=np.float32)
    valid_mask = np.asarray(valid, dtype=bool)
    if values.shape != valid_mask.shape:
        raise ValueError("Fraction and validity arrays must have matching shapes.")
    selected = valid_mask & np.isfinite(values)
    if not np.any(selected):
        area_m2 = 0.0
        mean_fraction = None
    else:
        clipped = np.clip(values[selected], 0.0, 1.0)
        area_m2 = float(np.sum(clipped, dtype=np.float64) * pixel_area_m2)
        mean_fraction = round(float(np.mean(clipped)), 4)
    return {"valid_pixel_count": int(np.count_nonzero(selected)),
            "mean_fraction": mean_fraction,
            "area_m2": round(area_m2, 2),
            "area_hectares": round(area_m2 / 10000, 4),
            **estimated_land_units(area_m2),
            "area_basis": "sum of estimated water fractions multiplied by grid-cell area"}


def finite_mean(values: np.ndarray, valid: np.ndarray) -> float | None:
    selected = values[valid & np.isfinite(values)]
    return round(float(np.mean(selected)), 4) if selected.size else None


def spectral_signature_report(indices: dict[str, np.ndarray], water_loss: np.ndarray,
                              valid: np.ndarray) -> dict[str, Any]:
    vegetation = water_loss & valid & (indices["ndvi"] >= 0.25)
    bare_or_built = water_loss & valid & ((indices["bsi"] >= 0.05) | (indices["ndbi"] >= 0.0)) & ~vegetation
    return {"vegetation_blockage_pixels": int(np.count_nonzero(vegetation)),
            "possible_bare_or_built_fill_pixels": int(np.count_nonzero(bare_or_built)),
            "vegetation_blockage_area_hectares": None,
            "possible_bare_or_built_fill_area_hectares": None,
            "status": "heuristic_screening_requires_field_review"}
