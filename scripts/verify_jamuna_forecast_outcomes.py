"""Verify frozen Jamuna forecasts against repeat satellite bank-edge observations."""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import date
from itertools import combinations
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

from backtest_jamuna_banklines import PILOTS, ROOT, measure, settings, write_csv
from backtest_jamuna_issue_recovery import load_issue_optical, read_csv, score_cases
from freeze_jamuna_forecast_trial import read_frozen_cases
from review_jamuna_bank_changes import (
    EDGE_TOLERANCE_M, Image, Reading, StageComparison, load_pilot_images, load_swot,
    radar_measure, read_mask,
)

TARGET_LAG_DAYS = 24
MIN_REPEAT_DAYS = 3
MAX_REPEAT_DAYS = 24
MAX_START_OPTICAL_LAG = 4
REVIEW_KEY = ("transect_id", "target_date", "issue_scene", "outcome_primary_scene", "outcome_repeat_scene")


def extra_images(root: Path, grid: tuple) -> list[Image]:
    images = []
    for sidecar in sorted(root.glob("outcome-*.json")):
        record = json.loads(sidecar.read_text(encoding="utf-8"))
        images.append(Image(
            date.fromisoformat(record["date"]), record["scene_id"], "Sentinel-2",
            read_mask(root / record["filename"], grid),
        ))
    return images


class WaterComparisons:
    def __init__(self, optical, radar, y_spacing, swot):
        self.radar = StageComparison(radar, y_spacing, {}, swot)
        self.optical = StageComparison(optical, y_spacing, {}, {})

    def compare(self, first: Image, second: Image, row: int) -> tuple[str, str, str]:
        if first.day == second.day:
            return "similar", "same_day", str(first.day)
        direct = self.radar.compare_swot(first.day, second.day)
        if direct is not None:
            return direct[0], "SWOT", direct[1]
        radar_result, radar_evidence = self.radar.relation(first.day, second.day, row)
        # Compare optical extents on the same footprints. Prefer the exact
        # acquisitions where available. Use a nearby optical scene for radar.
        optical_dates = [
            min((im.day for im in self.optical.radar if abs((im.day - img.day).days) <= MAX_START_OPTICAL_LAG),
                key=lambda day: (abs((day - img.day).days), day), default=None)
            for img in (first, second)
        ]
        optical_result, optical_evidence = "unavailable", ""
        if all(optical_dates) and optical_dates[0] != optical_dates[1]:
            optical_result, optical_evidence = self.optical.relation(*optical_dates, row)
            optical_evidence = optical_evidence.replace("radar extent", "optical extent")
        if radar_result != "unavailable" and optical_result != "unavailable" and radar_result != optical_result:
            return "unavailable", "conflicting_proxies", f"{radar_evidence} | {optical_evidence}"
        if radar_result != "unavailable":
            return radar_result, "radar_extent_proxy", radar_evidence
        if optical_result != "unavailable":
            return optical_result, "optical_extent_proxy", optical_evidence
        return "unavailable", "no_comparable_height", ""


def assess(row: dict, transect, readings: list[Reading], images: dict[str, Image],
           stage: WaterComparisons, through: date, *, after_target: bool = False) -> dict:
    target = date.fromisoformat(row["target_date"])
    cutoff = date.fromisoformat(row["forecast_cutoff"])
    original_scored = row["scored_on_reviewed_case"] == "True"
    output = {
        **row,
        "prior_scored": original_scored,
        "outcome_status": "no_forecast",
        "outcome_position_m": None,
        "outcome_repeat_spread_m": None,
        "outcome_primary_date": "",
        "outcome_primary_scene": "",
        "outcome_repeat_date": "",
        "outcome_repeat_scene": "",
        "start_comparison_basis": "",
        "repeat_comparison_basis": "",
        "start_comparison_evidence": "",
        "repeat_comparison_evidence": "",
        "scored_on_reviewed_case": False,
    }
    if row["excluded_reference_branch"] == "True":
        output["outcome_status"] = "reference_branch_excluded"
        return output
    if not row["issue_observation_date"]:
        return output
    if target > through:
        output["outcome_status"] = "target_not_yet_reached"
        return output
    start = images.get(row["issue_scene"])
    if start is None:
        output["outcome_status"] = "start_image_not_in_cache"
        return output
    candidates = [reading for reading in readings
                  if cutoff < reading.image.day <= through
                  and (not after_target or reading.image.day > target)
                  and abs((reading.image.day - target).days) <= TARGET_LAG_DAYS]
    if not candidates:
        output["outcome_status"] = "no_clear_target_edge"
        return output
    eligible = {}
    for reading in candidates:
        result = stage.compare(start, reading.image, transect.row)
        if result[0] == "similar":
            eligible[reading.image.id] = result
    if not eligible:
        output["outcome_status"] = "target_water_not_comparable"
        return output

    matches = []
    for first, second in combinations(candidates, 2):
        if first.image.id not in eligible or second.image.id not in eligible:
            continue
        lag = abs((first.image.day - second.image.day).days)
        if not MIN_REPEAT_DAYS <= lag <= MAX_REPEAT_DAYS:
            continue
        if first.image.sensor == second.image.sensor == "Sentinel-1":
            continue
        delta = abs(first.position - second.position)
        if delta > EDGE_TOLERANCE_M:
            continue
        relation, evidence_type, evidence = stage.compare(first.image, second.image, transect.row)
        if relation != "similar":
            continue
        primary, support = sorted((first, second), key=lambda r: (
            abs((r.image.day - target).days), r.image.sensor != "Sentinel-2", r.image.day,
        ))
        matches.append((primary, support, evidence_type, evidence))
    if not matches:
        output["outcome_status"] = "no_corroborating_edge"
        return output
    primary, support, repeat_basis, repeat_evidence = min(matches, key=lambda entry: (
        abs((entry[0].image.day - target).days),
        entry[0].image.sensor != "Sentinel-2",
        abs((entry[1].image.day - target).days),
        entry[0].image.day, entry[1].image.day,
    ))
    if any(
        reading.image.id in eligible and abs(reading.position - primary.position) > 2 * EDGE_TOLERANCE_M
        and stage.compare(primary.image, reading.image, transect.row)[0] == "similar"
        for reading in candidates
    ):
        output["outcome_status"] = "conflicting_target_edges"
        return output
    _, start_basis, start_evidence = eligible[primary.image.id]
    output.update({
        "outcome_status": "satellite_edge_verified",
        "outcome_position_m": float(primary.position),
        "outcome_repeat_spread_m": round(abs(primary.position - support.position), 1),
        "outcome_primary_date": primary.image.day.isoformat(),
        "outcome_primary_scene": primary.image.id,
        "outcome_repeat_date": support.image.day.isoformat(),
        "outcome_repeat_scene": support.image.id,
        "start_comparison_basis": start_basis,
        "repeat_comparison_basis": repeat_basis,
        "start_comparison_evidence": start_evidence,
        "repeat_comparison_evidence": repeat_evidence,
        "scored_on_reviewed_case": bool(row["half_trend_position_m"]),
    })
    return output


def run(region: str, through: date, data: Path, output: Path, review_path: Path,
        snapshot_dir: Path | None = None, predictions_dir: Path | None = None) -> dict:
    reference = data / "reference"
    source = (predictions_dir or data / "research" / "jamuna_issue_backfill") / region / "backfilled_cases.csv"
    cases = read_frozen_cases(snapshot_dir, region) if snapshot_dir else read_csv(source)
    grid, transects, optical, radar, _ = load_pilot_images(
        region, reference / "sentinel2_multiyr", reference / "jamuna_stage_optical",
        reference / "jamuna_review_radar",
    )
    issue, originals = load_issue_optical(region, reference / "jamuna_issue_optical", grid)
    extra = extra_images(reference / "jamuna_outcome_optical" / region, grid)
    all_optical = {image.id: image for image in optical + issue + originals + extra if image.day <= through}
    radar = [image for image in radar if image.day <= through]
    images = {**all_optical, **{image.id: image for image in radar}}
    # One optical product per day prevents catalog duplicates acting as repeats.
    by_day = {image.day: image for image in all_optical.values()}
    swot = load_swot(reference / "jamuna_swot_heights" / f"{region}.csv")
    stage = WaterComparisons(list(by_day.values()), radar, -grid[0].e,
                             {day: value for day, value in swot.items() if day <= through})
    pixel_width = grid[0].a
    readings = {}
    for line in transects.values():
        readings[line.id] = []
        for image in list(by_day.values()) + radar:
            position = (measure(image.mask, line, pixel_width)[1] if image.sensor == "Sentinel-2"
                        else radar_measure(image, line, pixel_width))
            if position is not None:
                readings[line.id].append(Reading(image, position))
    rows = [assess(row, transects[row["transect_id"]], readings[row["transect_id"]], images, stage, through,
                   after_target=snapshot_dir is not None)
            for row in cases]
    stage.radar.control_counts.cache_clear()
    visual_checks = {
        tuple(row[key] for key in REVIEW_KEY): row["decision"]
        for row in read_csv(review_path) if row["pilot"] == region
    }
    for row in rows:
        row["visual_branch_check"] = visual_checks.get(tuple(row[key] for key in REVIEW_KEY), "unreviewed")
    verified = [r for r in rows if r["outcome_status"] == "satellite_edge_verified"]
    to_wgs = Transformer.from_crs(grid[1], "EPSG:4326", always_xy=True)
    features = []
    for row in verified:
        line = transects[row["transect_id"]]
        col = line.water_col + 0.5 - row["outcome_position_m"] / pixel_width
        point = to_wgs.transform(*(grid[0] * (col, line.row + 0.5)))
        features.append({
            "type": "Feature", "geometry": {"type": "Point", "coordinates": point},
            "properties": {key: row[key] for key in (
                "transect_id", "target_date", "outcome_status", "outcome_primary_date",
                "outcome_repeat_date", "outcome_position_m", "start_comparison_basis", "visual_branch_check",
            )},
        })
    score_rows = [{**row, "verification_position_reviewed_m": row["outcome_position_m"]} for row in rows]
    scored = [row for row in score_rows if row["scored_on_reviewed_case"]]
    outer_bank = [row for row in scored if row["visual_branch_check"] == "same_outer_edge_visible"]
    summary = {
        "pilot": region, "available_through": through.isoformat(), "new_optical_images": len(extra),
        "status_counts": dict(Counter(row["outcome_status"] for row in rows)),
        "verified_height_basis": dict(Counter(row["start_comparison_basis"] for row in verified)),
        "valid_predictions_for_mature_targets": sum(
            bool(row["half_trend_position_m"]) and row["excluded_reference_branch"] == "False"
            and date.fromisoformat(row["target_date"]) <= through for row in rows
        ),
        "newly_verified_for_scoring": sum(not row["prior_scored"] for row in scored),
        "prior_scored_not_repeat_verified": sum(row["prior_scored"] and not row["scored_on_reviewed_case"] for row in rows),
        "scores": score_cases(score_rows),
        "visual_checks_of_scored_cases": dict(Counter(row["visual_branch_check"] for row in scored)),
        "visually_checked_outer_edge_scores": score_cases(outer_bank),
        "outer_edge_scores_by_target": {
            target: score_cases([row for row in outer_bank if row["target_date"] == target])
            for target in sorted({row["target_date"] for row in outer_bank})
        },
        "scores_by_target": {
            target: score_cases([row for row in score_rows if row["target_date"] == target])
            for target in sorted({row["target_date"] for row in score_rows})
        },
        "limit": (
            "Verified refers to a repeatable satellite water edge within the forecast transect. "
            "Water extent is an indirect comparison. Bank branch identity is only independently "
            "reviewed on sample lines. These points do not establish permanent land loss."
        ),
    }
    destination = output / region
    destination.mkdir(parents=True, exist_ok=True)
    write_csv(destination / "outcomes.csv", rows)
    (destination / "verified_edges.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    (destination / "summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--available-through", type=date.fromisoformat, required=True)
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "research" / "jamuna_verified_outcomes")
    parser.add_argument("--visual-review", type=Path,
                        default=ROOT / "docs" / "guides" / "jamuna-outcome-visual-review.csv")
    parser.add_argument("--snapshot-dir", type=Path, help="Use frozen predictions and post-target images only.")
    parser.add_argument("--predictions-dir", type=Path,
                        help="Read backfilled_cases.csv from this folder instead of research/jamuna_issue_backfill.")
    args = parser.parse_args()
    if args.snapshot_dir and args.output_dir == settings.DATA_DIR / "research" / "jamuna_verified_outcomes":
        args.output_dir = args.snapshot_dir / "verification"
    for region in args.region_id:
        print(json.dumps(run(region, args.available_through, settings.DATA_DIR, args.output_dir, args.visual_review,
                             args.snapshot_dir, args.predictions_dir),
                         indent=2))


if __name__ == "__main__":
    main()
