"""Detected canal / pond water loss from a full year of Sentinel-2 and Sentinel-1 before and after (docs/guides/canal-change-detection.md).

Separate from the 12-month water-shrink forecast (canal_fill_forecast.py), which is unchanged.

A two-image comparison mistakes seasonal paddy, chars and muddy water for filling. Here each point gets every clear
Sentinel-2 date and every Sentinel-1 radar date in the year before and the year after:
  - filled land / built platforms: water most of the year before, never water after (dry and wet season), radar brighter;
  - paddy / chars: dry in some months but flooded or water-like in others (monsoon), strong NDVI cycle;
  - plant-choked water: never open water after, NDVI high all year, radar VH up.
"""
from __future__ import annotations

from datetime import date
from typing import Any

import numpy as np

WATER_MNDWI = 0.0          # clear-sky Sentinel-2 date counts as open water when MNDWI > 0
SAR_WATER_VV_DB = -16.0    # Sentinel-1 VV below this is water-like (smooth surface)
WET_MONTHS = (6, 7, 8, 9, 10)

FEATURES = (
    "s2_water_freq_before", "s2_water_freq_after", "s2_water_freq_drop",
    "s2_wet_water_freq_after", "s2_dry_water_freq_after",
    "ndvi_med_after", "ndvi_amp_after", "ndbi_med_after", "mndwi_max_after",
    "s1_water_freq_before", "s1_water_freq_after", "s1_water_freq_drop",
    "vv_med_before", "vv_med_after", "vv_rise", "vh_med_after", "vh_rise", "s1_wet_water_freq_after",
    # seasonal-field signals from the year before (Dec 2026, scripts/pond_paddy_test.py): fields hold less water in the
    # dry months and green up more than ponds do, so "water before, dry after" on a field is not read as filling
    "s2_dry_water_freq_before", "ndvi_p90_before", "ndvi_amp_before",
)


def _split(rows, start: date | None = None):
    return [r for r in rows if start is None or date.fromisoformat(r[0]) >= start]


def point_features(ts: dict[str, Any], meta: dict[str, Any]) -> dict[str, float] | None:
    """ts: {"s2": [[date, mndwi, ndvi, ndbi]], "s1": [[date, vv_db, vh_db]]}; meta has before/after ISO dates."""
    b, a = date.fromisoformat(meta["before"]), date.fromisoformat(meta["after"])
    mid = b + (a - b) / 2
    s2b = [r for r in ts.get("s2", []) if date.fromisoformat(r[0]) < mid]
    s2a = [r for r in ts.get("s2", []) if date.fromisoformat(r[0]) >= mid]
    s1b = [r for r in ts.get("s1", []) if date.fromisoformat(r[0]) < mid]
    s1a = [r for r in ts.get("s1", []) if date.fromisoformat(r[0]) >= mid]
    if len(s2b) < 3 or len(s2a) < 3:
        return None
    nan = float("nan")

    def wf(rows, months=None):
        sel = [r for r in rows if months is None or date.fromisoformat(r[0]).month in months]
        return float(np.mean([r[1] > WATER_MNDWI for r in sel])) if sel else nan

    def sf(rows, months=None):
        sel = [r for r in rows if months is None or date.fromisoformat(r[0]).month in months]
        return float(np.mean([r[1] < SAR_WATER_VV_DB for r in sel])) if sel else nan

    dry = tuple(m for m in range(1, 13) if m not in WET_MONTHS)
    ndvi_a = np.array([r[2] for r in s2a])
    ndvi_b = np.array([r[2] for r in s2b])
    f = {
        "s2_water_freq_before": wf(s2b),
        "s2_water_freq_after": wf(s2a),
        "s2_wet_water_freq_after": wf(s2a, WET_MONTHS),
        "s2_dry_water_freq_after": wf(s2a, dry),
        "s2_dry_water_freq_before": wf(s2b, dry),
        "ndvi_p90_before": float(np.percentile(ndvi_b, 90)),
        "ndvi_amp_before": float(np.percentile(ndvi_b, 90) - np.percentile(ndvi_b, 10)),
        "ndvi_med_after": float(np.median(ndvi_a)),
        "ndvi_amp_after": float(np.percentile(ndvi_a, 90) - np.percentile(ndvi_a, 10)),
        "ndbi_med_after": float(np.median([r[3] for r in s2a])),
        "mndwi_max_after": float(np.percentile([r[1] for r in s2a], 90)),
        "s1_water_freq_before": sf(s1b) if s1b else nan,
        "s1_water_freq_after": sf(s1a) if s1a else nan,
        "s1_wet_water_freq_after": sf(s1a, WET_MONTHS) if s1a else nan,
        "vv_med_before": float(np.median([r[1] for r in s1b])) if s1b else nan,
        "vv_med_after": float(np.median([r[1] for r in s1a])) if s1a else nan,
        "vh_med_before": float(np.median([r[2] for r in s1b])) if s1b else nan,
        "vh_med_after": float(np.median([r[2] for r in s1a])) if s1a else nan,
    }
    f["s2_water_freq_drop"] = f["s2_water_freq_before"] - f["s2_water_freq_after"]
    f["s1_water_freq_drop"] = f["s1_water_freq_before"] - f["s1_water_freq_after"]
    f["vv_rise"] = f["vv_med_after"] - f["vv_med_before"]
    f["vh_rise"] = f["vh_med_after"] - f["vh_med_before"]
    f["wide_water"] = float(ts.get("wide", nan))
    return f


def rule_flag(f: dict[str, float]) -> bool:
    """Water most of the year before; open water almost never after, in both optical and radar, including the monsoon."""
    g = lambda k, d=float("nan"): f.get(k, d)  # noqa: E731
    was_water = g("s2_water_freq_before") >= 0.6 and not (g("s1_water_freq_before") < 0.4)
    gone = g("s2_water_freq_after") <= 0.15 and not (g("s2_wet_water_freq_after") > 0.3)
    radar_gone = not (g("s1_water_freq_after") > 0.25)
    return bool(was_water and gone and radar_gone)
