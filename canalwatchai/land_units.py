from __future__ import annotations

import math


# Ministry of Land approximate standard factors. Local record conventions can vary.
SQUARE_METERS_PER_DECIMAL = 40.47
SQUARE_METERS_PER_KATHA = 66.9


def estimated_land_units(area_m2: float) -> dict[str, float]:
    square_meters = float(area_m2)
    if not math.isfinite(square_meters):
        raise ValueError("Area must be a finite number of square metres.")
    square_meters = max(0.0, square_meters)
    return {
        "area_decimal_estimate": round(square_meters / SQUARE_METERS_PER_DECIMAL, 2),
        "area_katha_estimate": round(square_meters / SQUARE_METERS_PER_KATHA, 2),
    }
