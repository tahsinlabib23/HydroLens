"""Review the frozen Jamuna backtest with Sentinel-2 and same-orbit Sentinel-1."""

from __future__ import annotations

import argparse
from collections import Counter
import csv
from dataclasses import dataclass, replace
from datetime import date
from functools import lru_cache
from itertools import combinations
import json
import math
from pathlib import Path

import numpy as np
import rasterio

from backtest_jamuna_banklines import (
    PILOTS, REFERENCE_YEAR, measure, read_scenes, scores, seed_transects, settings, write_csv,
)

EDGE_TOLERANCE_M = 30.0
GAUGE_TOLERANCE_M = 0.30
EXTENT_TOLERANCE = 0.08
IGNORE_NEARBY_M = 1000
MIN_CONTROL_WATER_PIXELS = 10000
MIN_PAIRED_COVERAGE = 0.85
NEARBY_IMAGE_DAYS = 9
SWOT_MAX_LAG_DAYS = 1
TARGET_WINDOW_DAYS = 45
FOLLOWUP_MIN_DAYS = 60
FOLLOWUP_MAX_DAYS = 400
MATCHED_EDGE_FIELDS = (
    "transect_id", "earlier_date", "later_date", "earlier_scene", "later_scene",
    "height_comparison", "landward_water_edge_shift_m",
)


@dataclass(frozen=True)
class Image:
    day: date
    id: str
    sensor: str
    mask: np.ndarray


@dataclass(frozen=True)
class Reading:
    image: Image
    position: float


def read_mask(path: Path, grid: tuple) -> np.ndarray:
    with rasterio.open(path) as raster:
        if (raster.transform, raster.crs, raster.shape) != grid:
            raise ValueError(f"Image is on a different grid: {path.name}")
        return raster.read(1)


def load_gauge(path: Path) -> dict[date, float]:
    """Load one already confirmed gauge in metres on a consistent datum."""
    levels = {}
    with path.open(newline="", encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            day = date.fromisoformat(row["date"])
            level = float(row["level_m"])
            if not np.isfinite(level) or day in levels:
                raise ValueError(f"Gauge records must have one finite value per day: {day}.")
            levels[day] = level
    if not levels:
        raise ValueError("Gauge CSV contains no readings.")
    return levels


class StageComparison:
    def __init__(
        self, radar: list[Image], y_spacing: float, gauge: dict[date, float],
        swot: dict[date, tuple[float, float]],
    ):
        self.radar = radar
        self.radar_by_id = {image.id: image for image in radar}
        self.excluded_rows = round(IGNORE_NEARBY_M / y_spacing)
        self.gauge = gauge
        self.swot = swot
        if gauge:
            self.basis = "same_station_daily_gauge_m"
        elif swot:
            self.basis = "same_reach_swot_if_nearby_else_off_reach_radar_extent_proxy"
        else:
            self.basis = "same_orbit_off_reach_water_extent_proxy"

    def closest_radar(self, day: date) -> Image | None:
        nearby = [image for image in self.radar if abs((image.day - day).days) <= NEARBY_IMAGE_DAYS]
        return min(nearby, key=lambda image: (abs((image.day - day).days), image.day)) if nearby else None

    @lru_cache(maxsize=128)
    def control_counts(self, left_id: str, right_id: str) -> np.ndarray:
        left = self.radar_by_id[left_id].mask
        right = self.radar_by_id[right_id].mask
        valid = (left > 0) & (right > 0)
        by_row = np.stack((
            valid.sum(axis=1), (valid & (left == 2)).sum(axis=1), (valid & (right == 2)).sum(axis=1),
        ))
        return np.pad(np.cumsum(by_row, axis=1), ((0, 0), (1, 0)))

    def relation(self, earlier: date, later: date, row: int) -> tuple[str, str]:
        if earlier == later:
            return "similar", f"same acquisition day: {earlier}"
        if self.gauge:
            left, right = self.gauge.get(earlier), self.gauge.get(later)
            if left is None or right is None:
                return "unavailable", "missing_gauge_date"
            diff = right - left
            return self.direction(diff, GAUGE_TOLERANCE_M), f"{earlier}/{later}: {diff:+.2f} m"
        swot_pair = self.compare_swot(earlier, later)
        if swot_pair is not None:
            return swot_pair
        left_radar, right_radar = self.closest_radar(earlier), self.closest_radar(later)
        if left_radar is None or right_radar is None or left_radar.id == right_radar.id:
            return "unavailable", "missing_distinct_radar_control_dates"
        height, width = left_radar.mask.shape
        start, end = max(0, row - self.excluded_rows), min(height, row + self.excluded_rows + 1)
        totals = self.control_counts(left_radar.id, right_radar.id)
        valid, wet_left, wet_right = totals[:, -1] - (totals[:, end] - totals[:, start])
        if valid < MIN_PAIRED_COVERAGE * (height - end + start) * width or wet_left < MIN_CONTROL_WATER_PIXELS:
            return "unavailable", "insufficient_off_reach_control_coverage"
        diff = float((wet_right - wet_left) / wet_left)
        return self.direction(diff, EXTENT_TOLERANCE), f"radar extent {left_radar.day}/{right_radar.day}: {diff:+.1%}"

    def compare_swot(self, earlier: date, later: date) -> tuple[str, str] | None:
        nearby = []
        for day in (earlier, later):
            dates = [d for d in self.swot if abs((d - day).days) <= SWOT_MAX_LAG_DAYS]
            if not dates:
                return None
            nearby.append(min(dates, key=lambda d: (abs((d - day).days), d)))
        if nearby[0] == nearby[1]:
            return None
        left, left_u = self.swot[nearby[0]]
        right, right_u = self.swot[nearby[1]]
        diff = right - left
        uncertainty = math.hypot(left_u, right_u)
        evidence = f"SWOT {nearby[0]}/{nearby[1]}: {diff:+.2f} m, reported combined uncertainty {uncertainty:.2f} m"
        if abs(abs(diff) - GAUGE_TOLERANCE_M) <= uncertainty:
            return "unavailable", evidence
        return self.direction(diff, GAUGE_TOLERANCE_M), evidence

    @staticmethod
    def direction(delta: float, tolerance: float) -> str:
        if abs(delta) <= tolerance:
            return "similar"
        return "higher" if delta > 0 else "lower"


def radar_measure(image: Image, transect, pixel_width: float) -> float | None:
    # A majority over five rows cuts speckle while keeping gaps as unobserved.
    row = transect.row
    corridor = image.mask[max(0, row - 2):row + 3, transect.land_col:transect.water_col + 1]
    land_count = (corridor == 1).sum(axis=0)
    water_count = (corridor == 2).sum(axis=0)
    profile = np.where(land_count >= 3, 1, np.where(water_count >= 3, 2, 0)).astype(np.uint8)
    # A single odd valid pixel between two agreeing pixels is treated as speckle.
    speckle = (profile[:-2] == profile[2:]) & (profile[:-2] > 0) & (profile[1:-1] > 0)
    profile[1:-1] = np.where(speckle, profile[:-2], profile[1:-1])
    line = replace(transect, row=0, land_col=0, water_col=profile.size - 1)
    return measure(profile[None, :], line, pixel_width)[1]


def review_case(row: dict, transect, readings: list[Reading], stage: StageComparison) -> dict:
    output = {
        **row,
        "label": "unclear",
        "review_reason": "no_valid_issue_observation",
        "comparison_basis": stage.basis,
        "verification_sensor_reviewed": None,
        "verification_scene_reviewed": None,
        "verification_date_reviewed": None,
        "verification_position_reviewed_m": None,
        "stage_estimate": None,
        "supporting_scenes": None,
        "scored_on_reviewed_case": False,
    }
    if not row["issue_observation_date"] or row["no_change_position_m"] == "":
        return output
    issue = date.fromisoformat(row["issue_observation_date"])
    target = date.fromisoformat(row["target_date"])
    start = float(row["no_change_position_m"])
    candidates = [
        reading for reading in readings
        if reading.image.day > issue and abs((reading.image.day - target).days) <= TARGET_WINDOW_DAYS
    ]
    candidates.sort(key=lambda item: (item.image.sensor != "Sentinel-2", abs((item.image.day - target).days), item.image.day))
    evaluated = [(item, *stage.relation(issue, item.image.day, transect.row)) for item in candidates]
    if not evaluated:
        output["review_reason"] = "no_usable_target_edge"
        return output

    for candidate, relation, evidence in evaluated:
        image, position = candidate.image, candidate.position
        nearby = [
            reading for reading in candidates if reading.image.id != image.id
            and abs((reading.image.day - image.day).days) <= 26
            and stage.relation(image.day, reading.image.day, transect.row)[0] == "similar"
        ]
        agrees = [reading for reading in nearby if abs(reading.position - position) <= EDGE_TOLERANCE_M]
        contradicts = any(abs(reading.position - position) > 2 * EDGE_TOLERANCE_M for reading in nearby)
        if contradicts or (image.sensor == "Sentinel-1" and not agrees):
            continue

        label = "unclear"
        reason = "no_comparable_water_extent_or_level"
        support = []
        if position - start >= EDGE_TOLERANCE_M:
            followups = [
                reading for reading in readings
                if FOLLOWUP_MIN_DAYS <= (reading.image.day - image.day).days <= FOLLOWUP_MAX_DAYS
                and stage.relation(issue, reading.image.day, transect.row)[0] in {"similar", "lower"}
            ]
            returns = [reading for reading in followups if abs(reading.position - start) < EDGE_TOLERANCE_M]
            loss = [reading for reading in followups
                    if reading.position - start >= EDGE_TOLERANCE_M
                    and reading.position >= position - EDGE_TOLERANCE_M]
            if relation == "similar" and agrees and loss and not returns:
                label, reason, support = "permanent_land_loss", "provisional_persistent_landward_edge", [*agrees, *loss]
            elif relation == "higher" and agrees and returns and not loss:
                label, reason, support = "temporary_flooding", "provisional_edge_returns_at_lower_water", [*agrees, *returns]
            elif relation == "similar":
                reason = "persistent_loss_not_corroborated"
        elif relation == "similar" and abs(position - start) < EDGE_TOLERANCE_M and agrees:
            label, reason, support = "no_material_change", "comparable_edge_stays_within_30_m", agrees
        elif relation == "similar":
            reason = "advance_or_uncorroborated_edge"

        # Prefer a clear optical edge for the case. If it is missing or fails review,
        # allow independently corroborated radar at the same approximate stage.
        reviewed = {
            "label": label,
            "review_reason": reason,
            "verification_sensor_reviewed": image.sensor,
            "verification_scene_reviewed": image.id,
            "verification_date_reviewed": image.day.isoformat(),
            "verification_position_reviewed_m": position,
            "stage_estimate": evidence,
            "supporting_scenes": " ".join(item.image.id for item in support),
            "scored_on_reviewed_case": label in {"permanent_land_loss", "no_material_change"}
            and row["recent_trend_position_m"] != "",
        }
        # Commit to the first usable scene before looking at the label outcome.
        # Prefer comparable water, and retain the closest usable unmatched scene
        # as evidence if no comparable candidate is available.
        if relation == "similar":
            return {**output, **reviewed}
        if output["verification_scene_reviewed"] is None:
            output.update(reviewed)

    if output["verification_scene_reviewed"] is None:
        output["review_reason"] = "target_edges_conflict_or_radar_uncorroborated"
    return output


def load_swot(path: Path) -> dict[date, tuple[float, float]]:
    if not path.is_file():
        return {}
    with path.open(newline="", encoding="utf-8") as stream:
        rows = list(csv.DictReader(stream))
    if len({row["reach_id"] for row in rows}) > 1:
        raise ValueError("Water heights must use a fixed SWOT reach and datum.")
    result = {}
    for row in rows:
        day = date.fromisoformat(row["date"])
        height = float(row["level_m"])
        uncertainty = float(row["uncertainty_m"])
        if day in result or not math.isfinite(height) or not 0 <= uncertainty <= 0.25:
            raise ValueError(f"Invalid or repeated SWOT observation on {day}.")
        result[day] = height, uncertainty
    return result


def same_height_pairs(by_line: dict[str, list[Reading]], stage: StageComparison) -> list[dict]:
    """Audit comparable optical observations independently of forecast timing."""
    rows = []
    for transect_id, readings in by_line.items():
        optical = sorted(
            (reading for reading in readings if reading.image.sensor == "Sentinel-2"),
            key=lambda reading: reading.image.day,
        )
        for earlier, later in combinations(optical, 2):
            days = (later.image.day - earlier.image.day).days
            if days < 60 or days > 800:
                continue
            earlier_post = earlier.image.day.month in (11, 12, 1)
            later_post = later.image.day.month in (11, 12, 1)
            if not (earlier_post and later_post):
                continue
            comparison = stage.compare_swot(earlier.image.day, later.image.day)
            if comparison and comparison[0] == "similar":
                rows.append({
                    "transect_id": transect_id,
                    "earlier_date": earlier.image.day.isoformat(),
                    "later_date": later.image.day.isoformat(),
                    "earlier_scene": earlier.image.id,
                    "later_scene": later.image.id,
                    "height_comparison": comparison[1],
                    "landward_water_edge_shift_m": round(later.position - earlier.position, 2),
                })
    return rows


def load_pilot_images(region: str, optical_root: Path, stage_optical_root: Path, radar_root: Path):
    optical_scenes = read_scenes(optical_root, region)
    reference = next(scene for scene in optical_scenes if scene.observed_on.year == REFERENCE_YEAR)
    with rasterio.open(reference.path) as raster:
        grid = raster.transform, raster.crs, raster.shape
        pixel_width, y_spacing = raster.transform.a, -raster.transform.e
        transects = {t.id: t for t in seed_transects(raster.read(1), pixel_width, y_spacing)}
    optical_metadata = json.loads((optical_root / f"{region}.json").read_text(encoding="utf-8"))
    optical = []
    for record in optical_metadata["observations"]:
        day = date.fromisoformat(record["date"])
        path = optical_root / region / f"{day.isoformat()}_water.tif"
        if day.year >= REFERENCE_YEAR and path.is_file():
            optical.append(Image(day, record["scene_id"], "Sentinel-2", read_mask(path, grid)))
    stage_optical_dir = stage_optical_root / region
    seen = {image.id for image in optical}
    for sidecar in sorted(stage_optical_dir.glob("stage-*.json")):
        record = json.loads(sidecar.read_text(encoding="utf-8"))
        if record["scene_id"] in seen:
            continue
        scene_path = stage_optical_dir / record["filename"]
        optical.append(Image(date.fromisoformat(record["date"]), record["scene_id"], "Sentinel-2",
                             read_mask(scene_path, grid)))
        seen.add(record["scene_id"])
    radar_dir = radar_root / region
    radar_records = json.loads((radar_dir / "manifest.json").read_text(encoding="utf-8"))["scenes"]
    orbit_signatures = {(record["orbit"], record["orbit_state"]) for record in radar_records}
    if len(orbit_signatures) != 1:
        raise ValueError("Review requires one radar orbit and pass direction.")
    if any(record["screen_parameters"] != radar_records[0]["screen_parameters"] for record in radar_records):
        raise ValueError("Radar masks must use the same screening settings.")
    radar = [
        Image(date.fromisoformat(record["date"]), record["scene_id"], "Sentinel-1",
              read_mask(radar_dir / record["filename"], grid))
        for record in radar_records
    ]
    return grid, transects, optical, radar, radar_records


def run(region: str, baseline_root: Path, optical_root: Path, radar_root: Path, output_root: Path,
        gauge_path: Path | None, swot_path: Path, stage_optical_root: Path) -> dict:
    with (baseline_root / region / "backtest.csv").open(newline="", encoding="utf-8") as stream:
        predictions = list(csv.DictReader(stream))
    grid, transects, optical, radar, radar_records = load_pilot_images(
        region, optical_root, stage_optical_root, radar_root,
    )
    pixel_width, y_spacing = grid[0].a, -grid[0].e
    stage = StageComparison(radar, y_spacing, load_gauge(gauge_path) if gauge_path else {}, load_swot(swot_path))
    by_line = {}
    for transect in transects.values():
        measurements = []
        for image in optical + radar:
            position = (
                radar_measure(image, transect, pixel_width) if image.sensor == "Sentinel-1"
                else measure(image.mask, transect, pixel_width)[1]
            )
            if position is not None:
                measurements.append(Reading(image, position))
        by_line[transect.id] = measurements
    reviewed = [review_case(row, transects[row["transect_id"]], by_line[row["transect_id"]], stage)
                for row in predictions]
    score_rows = [
        {
            **row,
            "status": "scored" if row["scored_on_reviewed_case"] else "excluded",
            "observed_position_m": row["verification_position_reviewed_m"],
            "no_change_position_m": float(row["no_change_position_m"]) if row["no_change_position_m"] else None,
            "recent_trend_position_m": (
                float(row["recent_trend_position_m"]) if row["recent_trend_position_m"] else None
            ),
        }
        for row in reviewed
    ]
    stage.control_counts.cache_clear()
    destination = output_root / region
    destination.mkdir(parents=True, exist_ok=True)
    write_csv(destination / "reviewed_cases.csv", reviewed)
    stage_pairs = same_height_pairs(by_line, stage)
    with (destination / "swot_matched_edges.csv").open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=MATCHED_EDGE_FIELDS)
        writer.writeheader()
        writer.writerows(stage_pairs)
    summary = {
        "region": region,
        "comparison_basis": stage.basis,
        "optical_images": len(optical),
        "radar_images": len(radar),
        "swot_height_dates": len(stage.swot),
        "swot_primary_comparisons": sum(str(row["stage_estimate"]).startswith("SWOT ") for row in reviewed),
        "swot_matched_optical_edge_comparisons": len(stage_pairs),
        "swot_matched_date_pairs": len({(row["earlier_date"], row["later_date"]) for row in stage_pairs}),
        "radar_orbit": [radar_records[0]["orbit"], radar_records[0]["orbit_state"]],
        "screen_parameters": radar_records[0]["screen_parameters"],
        "water_comparison_tolerance": {
            "height_m": GAUGE_TOLERANCE_M, "relative_radar_extent": EXTENT_TOLERANCE,
            "max_swot_scene_lag_days": SWOT_MAX_LAG_DAYS,
            "max_radar_scene_lag_days": NEARBY_IMAGE_DAYS,
        },
        "edge_tolerance_m": EDGE_TOLERANCE_M,
        "followup_window_days": [FOLLOWUP_MIN_DAYS, FOLLOWUP_MAX_DAYS],
        "review_labels": dict(Counter(row["label"] for row in reviewed)),
        "review_reasons": dict(Counter(row["review_reason"] for row in reviewed)),
        "radar_verifications_reviewed": sum(row["verification_sensor_reviewed"] == "Sentinel-1" and
                                           row["label"] != "unclear" for row in reviewed),
        "radar_recovered_without_baseline_optical_edge": sum(
            row["verification_sensor_reviewed"] == "Sentinel-1"
            and row["label"] != "unclear" and row["observed_position_m"] == "" for row in reviewed
        ),
        "radar_verifications_scored": sum(row["verification_sensor_reviewed"] == "Sentinel-1" and
                                         row["scored_on_reviewed_case"] for row in reviewed),
        "reviewed_scores": scores(score_rows),
        "scores_by_target_year": {
            year: scores([row for row in score_rows if row["target_date"].startswith(year)])
            for year in sorted({row["target_date"][:4] for row in score_rows})
        },
        "limitations": (
            "Labels are rules-based screening evidence, not field-confirmed erosion. Off-reach water extent "
            "is a proxy, not measured stage. Without surveyed banklines and independent review, scores "
            "are conditional on the narrow subset of cases with corroborating imagery and usable predictions."
        ),
    }
    (destination / "summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    data = settings.DATA_DIR
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--baseline-dir", type=Path, default=data / "research" / "jamuna_banklines")
    parser.add_argument("--optical-dir", type=Path, default=data / "reference" / "sentinel2_multiyr")
    parser.add_argument("--radar-dir", type=Path, default=data / "reference" / "jamuna_review_radar")
    parser.add_argument("--swot-dir", type=Path, default=data / "reference" / "jamuna_swot_heights")
    parser.add_argument("--stage-optical-dir", type=Path, default=data / "reference" / "jamuna_stage_optical")
    parser.add_argument("--output-dir", type=Path, default=data / "research" / "jamuna_bankline_review")
    parser.add_argument("--gauge-dir", type=Path, help="Optional directory with a confirmed <region>.csv of date,level_m.")
    args = parser.parse_args()
    for region in args.region_id:
        gauge = args.gauge_dir / f"{region}.csv" if args.gauge_dir else None
        result = run(region, args.baseline_dir, args.optical_dir, args.radar_dir, args.output_dir, gauge,
                     args.swot_dir / f"{region}.csv", args.stage_optical_dir)
        print(region, json.dumps(result, indent=2), flush=True)


if __name__ == "__main__":
    main()
