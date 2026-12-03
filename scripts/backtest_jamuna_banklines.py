"""Measure and backtest candidate Jamuna bank positions from local Sentinel-2 masks."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import sys
from collections import Counter
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings
from canalwatchai.bank_shift import _edge_position

PILOTS = ("sariakandi", "kazipur")
FIRST_TARGET_YEAR = 2023
REFERENCE_YEAR = FIRST_TARGET_YEAR - 1
TARGET_MONTH = 12
TARGET_DAY = 15
TARGET_TOLERANCE_DAYS = 45
TRANSECT_SPACING_M = 250
REACH_BLOCK_M = 2000
LAND_SEARCH_M = 450
WATER_SEARCH_M = 200
MIN_BASELINE_WATER_M = 250
MIN_TRAIN_POINTS = 3
TRAIN_WINDOW_YEARS = 5
DAYS_PER_YEAR = 365.25


@dataclass(frozen=True)
class Scene:
    observed_on: date
    scene_id: str
    path: Path


@dataclass(frozen=True)
class Transect:
    id: str
    reach: str
    row: int
    water_col: int
    land_col: int


def read_scenes(root: Path, region: str) -> list[Scene]:
    manifest = json.loads((root / f"{region}.json").read_text(encoding="utf-8"))
    by_year: dict[int, Scene] = {}
    for record in manifest["observations"]:
        if record["season"] != "post_monsoon":
            continue
        observed_on = date.fromisoformat(record["date"])
        target = date(observed_on.year, TARGET_MONTH, TARGET_DAY)
        if abs((observed_on - target).days) > TARGET_TOLERANCE_DAYS:
            continue
        path = root / region / f"{observed_on}_water.tif"
        if not path.is_file():
            continue
        candidate = Scene(observed_on, str(record["scene_id"]), path)
        previous = by_year.get(observed_on.year)
        if previous is None or (abs((observed_on - target).days), observed_on) < (
            abs((previous.observed_on - target).days), previous.observed_on
        ):
            by_year[observed_on.year] = candidate
    return [by_year[year] for year in sorted(by_year)]


def seed_transects(mask: np.ndarray, x_spacing: float, y_spacing: float) -> list[Transect]:
    """Choose west-facing edges of wide water runs in the reference scene only."""
    row_step = max(1, round(TRANSECT_SPACING_M / y_spacing))
    land_pixels = math.ceil(LAND_SEARCH_M / x_spacing)
    water_pixels = math.ceil(WATER_SEARCH_M / x_spacing)
    min_water_pixels = math.ceil(MIN_BASELINE_WATER_M / x_spacing)
    transects = []
    for row in range(row_step // 2, mask.shape[0], row_step):
        profile = mask[row]
        boundaries = np.r_[0, np.flatnonzero(profile[1:] != profile[:-1]) + 1, profile.size]
        for land_start, water_start, water_end in zip(boundaries, boundaries[1:], boundaries[2:]):
            if profile[land_start] != 1 or profile[water_start] != 2:
                continue
            if water_start - land_start < land_pixels or water_end - water_start < min_water_pixels:
                continue
            reach = f"block_{math.floor(row * y_spacing / REACH_BLOCK_M):02d}"
            transects.append(Transect(
                id=f"west_{row:04d}",
                reach=reach,
                row=row,
                water_col=int(water_start + water_pixels - 1),
                land_col=int(water_start - land_pixels),
            ))
            break
    return transects


def measure(mask: np.ndarray, transect: Transect, pixel_m: float) -> tuple[str, float | None]:
    profile = mask[transect.row, transect.land_col:transect.water_col + 1][::-1]
    distances = np.arange(profile.size, dtype=float) * pixel_m
    return _edge_position(profile, distances, water_codes=(2,), observed_codes=(1, 2))


def evaluate_transect(
    transect: Transect, scenes: list[Scene], observations: dict[date, float], pixel_m: float,
) -> list[dict]:
    rows = []
    scenes_by_year = {scene.observed_on.year: scene for scene in scenes}
    for target_year in range(FIRST_TARGET_YEAR, scenes[-1].observed_on.year + 1):
        target_date = date(target_year, TARGET_MONTH, TARGET_DAY)
        issue = scenes_by_year.get(target_year - 1)
        verification = scenes_by_year.get(target_year)
        issued_on = issue.observed_on if issue else None
        target_observed_on = verification.observed_on if verification else None
        actual = observations.get(target_observed_on)
        last = observations.get(issued_on)
        training = sorted(
            (day, value) for day, value in observations.items()
            if issued_on is not None
            and issued_on.year - TRAIN_WINDOW_YEARS < day.year
            and day <= issued_on
        )
        trend = None
        status = "no_valid_issue_observation"
        if last is not None:
            status = "insufficient_trend_history"
            if len(training) >= MIN_TRAIN_POINTS and (issued_on - training[0][0]).days >= 650:
                slopes = [
                    (right[1] - left[1]) * DAYS_PER_YEAR / (right[0] - left[0]).days
                    for index, left in enumerate(training) for right in training[index + 1:]
                ]
                lead_years = (target_date - issued_on).days / DAYS_PER_YEAR
                trend = last + float(np.median(slopes)) * lead_years
                status = "scored" if actual is not None else "no_valid_verification_observation"

        # A later image is supporting evidence only. It never enters the prediction.
        followup = scenes_by_year.get(target_year + 1)
        later = observations.get(followup.observed_on) if followup else None
        large_retreat = last is not None and actual is not None and actual - last >= 2 * pixel_m
        support = None
        if large_retreat and later is not None:
            support = later - last >= 2 * pixel_m
        rows.append({
            "transect_id": transect.id,
            "reach_block": transect.reach,
            "target_date": target_date.isoformat(),
            "issue_observation_date": issued_on.isoformat() if issued_on else None,
            "training_dates": " ".join(day.isoformat() for day, _ in training),
            "verification_date": target_observed_on.isoformat() if target_observed_on else None,
            "status": status,
            "observed_position_m": actual,
            "no_change_position_m": last,
            "recent_trend_position_m": trend,
            "observed_retreat_ge_two_pixels": large_retreat if last is not None and actual is not None else None,
            "later_same_season_support": support,
        })
    return rows


def scores(rows: list[dict]) -> dict:
    paired = [row for row in rows if row["status"] == "scored"]
    result = {
        "candidate_cases": len(rows),
        "paired_cases": len(paired),
        "paired_transects": len({row["transect_id"] for row in paired}),
        "paired_reach_blocks": len({row["reach_block"] for row in paired}),
        "paired_target_years": len({row["target_date"] for row in paired}),
    }
    if paired:
        actual = np.asarray([row["observed_position_m"] for row in paired])
        for model in ("no_change", "recent_trend"):
            error = np.asarray([row[f"{model}_position_m"] for row in paired]) - actual
            result[model] = {
                "mae_m": round(float(np.mean(np.abs(error))), 2),
                "bias_m": round(float(np.mean(error)), 2),
            }
    return result


def write_csv(path: Path, rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def run(region: str, input_root: Path, output_root: Path) -> dict:
    scenes = read_scenes(input_root, region)
    reference = next((scene for scene in scenes if scene.observed_on.year == REFERENCE_YEAR), None)
    if reference is None:
        raise ValueError(f"{region} requires a {REFERENCE_YEAR} post-monsoon reference mask.")
    if scenes[-1].observed_on.year < FIRST_TARGET_YEAR:
        raise ValueError(f"{region} needs imagery through at least {FIRST_TARGET_YEAR}.")

    with rasterio.open(reference.path) as source:
        transform, crs, shape = source.transform, source.crs, source.shape
        if (
            crs is None or not crs.is_projected or crs.linear_units != "metre"
            or transform.b != 0 or transform.d != 0 or transform.a <= 0 or transform.e >= 0
        ):
            raise ValueError("Expected a north-up projected raster in metres.")
        transects = seed_transects(source.read(1), transform.a, abs(transform.e))
    if not transects:
        raise ValueError(f"No eligible west-bank candidates in {region}'s reference mask.")
    to_lonlat = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
    observations: dict[str, dict[date, float]] = {transect.id: {} for transect in transects}
    observation_rows = []
    observation_features = []
    transect_features = []
    for transect in transects:
        endpoints = [to_lonlat.transform(*(transform * (col + 0.5, transect.row + 0.5)))
                     for col in (transect.water_col, transect.land_col)]
        transect_features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": endpoints},
            "properties": {"transect_id": transect.id, "reach_block": transect.reach},
        })

    for scene in scenes:
        with rasterio.open(scene.path) as source:
            if (source.transform, source.crs, source.shape) != (transform, crs, shape):
                raise ValueError(f"Raster grid differs from the reference: {scene.path.name}")
            mask = source.read(1)
        for transect in transects:
            status, position = measure(mask, transect, transform.a)
            lon, lat = None, None
            if position is not None:
                observations[transect.id][scene.observed_on] = position
                col = transect.water_col + 0.5 - position / transform.a
                lon, lat = to_lonlat.transform(*(transform * (col, transect.row + 0.5)))
            row = {
                "transect_id": transect.id,
                "reach_block": transect.reach,
                "observed_on": scene.observed_on.isoformat(),
                "scene_id": scene.scene_id,
                "status": status,
                "position_m": position,
                "longitude": lon,
                "latitude": lat,
            }
            observation_rows.append(row)
            if position is not None:
                observation_features.append({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": {key: value for key, value in row.items() if key not in ("longitude", "latitude")},
                })

    predictions = [
        row for transect in transects
        for row in evaluate_transect(transect, scenes, observations[transect.id], transform.a)
    ]
    years = sorted({row["target_date"][:4] for row in predictions})
    reaches = sorted({t.reach for t in transects})
    summary = {
        "region": region,
        "status": "experimental_satellite_benchmark",
        "reference_date": reference.observed_on.isoformat(),
        "transects": len(transects),
        "pixel_width_m": transform.a,
        "scenes": [
            {"date": scene.observed_on.isoformat(), "id": scene.scene_id,
             "sha256": hashlib.sha256(scene.path.read_bytes()).hexdigest()}
            for scene in scenes
        ],
        "observation_status_counts": dict(Counter(row["status"] for row in observation_rows)),
        "forecast_status_counts": dict(Counter(row["status"] for row in predictions)),
        "scores_paired": scores(predictions),
        "scores_by_target_year": {year: scores([r for r in predictions if r["target_date"].startswith(year)])
                                  for year in years},
        "scores_by_reach_block": {reach: scores([r for r in predictions if r["reach_block"] == reach])
                                  for reach in reaches},
        "scores_by_year_and_reach": {
            year: {reach: scores([r for r in predictions if r["target_date"].startswith(year)
                                  and r["reach_block"] == reach]) for reach in reaches}
            for year in years
        },
        "method": (
            f"Fixed candidate westward transects chosen from the {REFERENCE_YEAR} mask before "
            "any verification season. Each year forecasts "
            "December 15 using imagery through the prior post-monsoon only. Verification uses "
            "an acquisition within 45 days of the target. Both models are scored on the same cases."
        ),
        "limits": (
            "Scores measure agreement with a satellite water edge, which can shift with stage, "
            "classification errors or channel changes. The transects are east-west, not normal to "
            "each bend. Adjacent cases are correlated, and ambiguous or out-of-window edges are "
            "excluded. Later image support is retrospective and does not establish physical land loss."
        ),
    }
    output_dir = output_root / region
    output_dir.mkdir(parents=True, exist_ok=True)
    write_csv(output_dir / "observations.csv", observation_rows)
    write_csv(output_dir / "backtest.csv", predictions)
    for name, features in (("transects", transect_features), ("bank_edges", observation_features)):
        (output_dir / f"{name}.geojson").write_text(
            json.dumps({"type": "FeatureCollection", "features": features}, allow_nan=False) + "\n",
            encoding="utf-8",
        )
    (output_dir / "summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", help="Repeat for a separate pilot evaluation.")
    parser.add_argument("--input-dir", type=Path, default=settings.DATA_DIR / "reference" / "sentinel2_multiyr")
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "research" / "jamuna_banklines")
    args = parser.parse_args()
    for region in args.region_id or ["sariakandi"]:
        report = run(region, args.input_dir, args.output_dir)
        print(region, json.dumps(report["scores_paired"]), args.output_dir / region)


if __name__ == "__main__":
    main()
