"""Recover historical starting edges and compare three fixed erosion baselines."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import csv
from dataclasses import replace
from datetime import date, datetime
from itertools import combinations
import json
from pathlib import Path

import numpy as np
from pyproj import Transformer

from backtest_jamuna_banklines import (
    DAYS_PER_YEAR, MIN_TRAIN_POINTS, PILOTS, ROOT, TRAIN_WINDOW_YEARS,
    measure, settings, write_csv,
)
from review_jamuna_bank_changes import (
    EDGE_TOLERANCE_M, Image, Reading, StageComparison, load_pilot_images, load_swot,
    radar_measure, read_mask, review_case,
)

MAX_SEAWARD_EXTENSION_M = 600
TRACE_MISMATCH_M = 100
HOLDOUT_YEARS = {2025, 2026}
HOLDOUT_BLOCKS = {"block_01", "block_04"}
MODELS = ("no_change", "recent_trend", "half_trend")
# The production bank_forecast ensemble (weighted ridge + damped Holt) is scored as
# an extra model on its own subset: it needs >= 4 seasonal points.
APP_MODEL = "app_ensemble"
APP_MIN_POINTS = 4


def _decimal_year(day: date) -> float:
    start = date(day.year, 1, 1)
    return day.year + (day - start).days / ((date(day.year + 1, 1, 1) - start).days)


def app_ensemble_forecast(history: list[dict], target: date) -> float | str:
    """Same estimator the app runs on Sentinel-2 seasonal edges (bank_forecast._ensemble_predict,
    annual mode, half-life 12 y), fitted only on edges available before the issue cutoff."""
    if len(history) < APP_MIN_POINTS:
        return ""
    import sys
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from canalwatchai import bank_forecast
    t = np.asarray([_decimal_year(e["day"]) for e in history], dtype=float)
    y = np.asarray([float(e["position"]) for e in history], dtype=float)
    pred, *_ = bank_forecast._ensemble_predict(t, y, np.asarray([_decimal_year(target)]),
                                               seasonal=False, half_life=12.0)
    return float(pred[0])


def read_csv(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream))


def product_date(scene_id: str, acquired: date) -> date:
    if not scene_id.startswith(("S2A_", "S2B_", "S2C_")):
        return acquired
    return max(acquired, datetime.strptime(scene_id.rsplit("_", 1)[-1], "%Y%m%dT%H%M%S").date())


def load_issue_optical(region: str, root: Path, grid: tuple) -> tuple[list[Image], list[Image]]:
    def read_set(prefix: str) -> list[Image]:
        result = []
        for sidecar in sorted((root / region).glob(f"{prefix}-*.json")):
            record = json.loads(sidecar.read_text(encoding="utf-8"))
            result.append(Image(date.fromisoformat(record["date"]), record["scene_id"], "Sentinel-2",
                                read_mask(sidecar.parent / record["filename"], grid)))
        return result

    return read_set("issue"), read_set("original")


def starting_edges(image: Image, transect, pixel_m: float) -> tuple[float | None, bool]:
    if image.sensor == "Sentinel-1":
        return radar_measure(image, transect, pixel_m), False
    status, position = measure(image.mask, transect, pixel_m)
    if status != "water_not_at_start":
        return position, False
    # Extend only when the original corridor is all observed land. The same
    # land anchor and single crossing requirement still apply.
    inside = image.mask[transect.row, transect.land_col:transect.water_col + 1]
    if np.any(inside != 1):
        return None, False
    max_col = min(image.mask.shape[1] - 1, transect.water_col + round(MAX_SEAWARD_EXTENSION_M / pixel_m))
    outside = image.mask[transect.row, transect.water_col + 1:max_col + 1]
    if not np.any(outside == 2):
        return None, False
    first_water = int(np.flatnonzero(outside == 2)[0])
    water_length = round(200 / pixel_m)
    if first_water + water_length > outside.size or not np.all(outside[first_water:first_water + water_length] == 2):
        return None, False
    edge_end = transect.water_col + first_water + water_length
    extended_line = replace(transect, water_col=edge_end)
    _, position = measure(image.mask, extended_line, pixel_m)
    return (position - (edge_end - transect.water_col) * pixel_m, True) if position is not None else (None, False)


def reconstruct(year: int, row: int, options: list[tuple[Reading, bool]], stage: StageComparison):
    cutoff = date(year, 12, 31)
    middle = date(year, 12, 15)
    available = [(reading, extended) for reading, extended in options
                 if date(year, 11, 15) <= reading.image.day <= cutoff
                 and product_date(reading.image.id, reading.image.day) <= cutoff]
    available.sort(key=lambda item: (
        item[1], item[0].image.sensor != "Sentinel-2",
        abs((item[0].image.day - middle).days), item[0].image.day, item[0].image.id,
    ))
    for candidate, extended in available:
        support = []
        contradictory = False
        for check, _ in available:
            lag = abs((check.image.day - candidate.image.day).days)
            if not 2 <= lag <= 26:
                continue
            earlier, later = sorted((candidate.image.day, check.image.day))
            if stage.relation(earlier, later, row)[0] != "similar":
                continue
            difference = abs(candidate.position - check.position)
            if difference <= EDGE_TOLERANCE_M:
                support.append(check)
            elif difference > 2 * EDGE_TOLERANCE_M:
                contradictory = True
        if contradictory or not support:
            continue
        return {
            "day": candidate.image.day, "scene": candidate.image.id, "position": candidate.position,
            "method": ("optical_extended_same_line" if extended else
                       "optical_alternate" if candidate.image.sensor == "Sentinel-2" else "radar_corroborated"),
            "support": [item.image.id for item in support],
            "support_days": [item.image.day for item in support],
        }
    return None


def audit_traces(
    region: str, path: Path, transects: dict, grid: tuple, optical: list[Image],
    stage: StageComparison, destination: Path,
):
    transform, crs, _ = grid
    by_day = defaultdict(list)
    for vertex in read_csv(path):
        if vertex["pilot"] == region:
            by_day[date.fromisoformat(vertex["image_date"])].append((int(vertex["row"]), int(vertex["column"])))
    to_wgs = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
    raster_by_day = {image.day: image for image in optical}
    excluded = set()
    audit, features = [], []
    for day, vertices in sorted(by_day.items()):
        vertices.sort()
        image = raster_by_day[day]
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [
                to_wgs.transform(*(transform * (col + 0.5, row + 0.5))) for row, col in vertices
            ]},
            "properties": {"date": day.isoformat(), "scene_id": image.id, "source": "visual trace of water mask"},
        })
        for transect in transects.values():
            if not vertices[0][0] <= transect.row <= vertices[-1][0]:
                continue
            rows, columns = zip(*vertices)
            col = float(np.interp(transect.row, rows, columns))
            manual = (transect.water_col - col) * transform.a
            position, _ = starting_edges(image, transect, transform.a)
            offset = abs(position - manual) if position is not None else None
            outside = col < transect.land_col or col > transect.water_col
            # Only the reference scene may screen a line out of forecast scoring.
            reject = day == date(2022, 12, 5) and (outside or (offset is not None and offset > TRACE_MISMATCH_M))
            if reject:
                excluded.add(transect.id)
            audit.append({
                "date": day.isoformat(), "scene": image.id, "transect_id": transect.id,
                "manual_col": round(col, 1), "manual_position_m": round(manual, 1),
                "automated_position_m": position, "distance_m": round(offset, 1) if offset is not None else None,
                "outside_original_transect": outside, "reference_branch_mismatch": reject,
            })
    write_csv(destination / "manual_trace_audit.csv", audit)
    (destination / "manual_bank_traces.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, allow_nan=False) + "\n", encoding="utf-8",
    )
    stage_checks = []
    for earlier, later in combinations(sorted(by_day), 2):
        comparison = stage.compare_swot(earlier, later)
        if comparison is None or comparison[0] != "similar":
            continue
        by_row = dict(by_day[later])
        latest = sorted(day for day in by_day if day > later)
        last_by_row = dict(by_day[latest[-1]]) if latest else {}
        for row, earlier_col in by_day[earlier]:
            if row not in by_row:
                continue
            stage_checks.append({
                "earlier_image": earlier.isoformat(), "later_image": later.isoformat(), "raster_row": row,
                "height_evidence": comparison[1],
                "landward_shift_m": round((earlier_col - by_row[row]) * transform.a, 1),
                "later_followup": latest[-1].isoformat() if row in last_by_row else "",
                "landward_shift_at_followup_m": (
                    round((earlier_col - last_by_row[row]) * transform.a, 1) if row in last_by_row else ""
                ),
            })
    if stage_checks:
        write_csv(destination / "manual_similar_height_checks.csv", stage_checks)
    return excluded, audit, stage_checks


def predict(row: dict, archived: dict[int, dict], recovered: dict[int, dict | None]) -> dict:
    target = date.fromisoformat(row["target_date"])
    cutoff = date(target.year - 1, 12, 31)
    # A reprocessed historical scene may be usable in later forecasts even if
    # the exact product did not exist by its own season's issue date.
    seasonal = {
        **{year: edge for year, edge in archived.items()
           if product_date(edge["scene"], edge["day"]) <= cutoff},
        **{year: edge for year, edge in recovered.items() if edge is not None},
    }
    start = seasonal.get(cutoff.year)
    history = [edge for year, edge in sorted(seasonal.items())
               if cutoff.year - TRAIN_WINDOW_YEARS < year <= cutoff.year and edge is not None]
    initial = start["position"] if start else ""
    full_history = [edge for year, edge in sorted(seasonal.items()) if year <= cutoff.year and edge is not None]
    app = app_ensemble_forecast(full_history, target) if start else ""
    trend = damped = ""
    if start and len(history) >= MIN_TRAIN_POINTS and (start["day"] - history[0]["day"]).days >= 650:
        rates = [(b["position"] - a["position"]) * DAYS_PER_YEAR / (b["day"] - a["day"]).days
                 for a, b in combinations(history, 2)]
        delta = float(np.median(rates)) * (target - start["day"]).days / DAYS_PER_YEAR
        trend, damped = initial + delta, initial + 0.5 * delta
    return {
        **row,
        "forecast_cutoff": cutoff.isoformat(),
        "original_issue_available": bool(row["no_change_position_m"] != ""),
        "issue_observation_date": start["day"].isoformat() if start else "",
        "issue_scene": start["scene"] if start else "",
        "issue_product_date": product_date(start["scene"], start["day"]).isoformat() if start else "",
        "issue_method": start["method"] if start else "missing",
        "issue_support_scenes": " ".join(start["support"]) if start else "",
        "issue_support_dates": " ".join(day.isoformat() for day in start["support_days"]) if start else "",
        "issue_support_product_dates": " ".join(
            product_date(scene_id, day).isoformat()
            for scene_id, day in zip(start["support"], start["support_days"])
        ) if start else "",
        "training_dates": " ".join(edge["day"].isoformat() for edge in history),
        "training_product_dates": " ".join(product_date(edge["scene"], edge["day"]).isoformat()
                                           for edge in history),
        "no_change_position_m": initial,
        "recent_trend_position_m": trend,
        "half_trend_position_m": damped,
        f"{APP_MODEL}_position_m": app,
        "held_out_season": target.year in HOLDOUT_YEARS,
        "held_out_reach": row["reach_block"] in HOLDOUT_BLOCKS,
    }


def score_cases(rows: list[dict]) -> dict:
    paired = [row for row in rows if row["scored_on_reviewed_case"]]
    result = {
        "cases": len(rows), "scored": len(paired),
        "scored_reach_blocks": len({row["reach_block"] for row in paired}),
        "scored_target_years": len({row["target_date"] for row in paired}),
    }
    if paired:
        actual = np.asarray([row["verification_position_reviewed_m"] for row in paired], dtype=float)
        for model in MODELS:
            forecast = np.asarray([row[f"{model}_position_m"] for row in paired], dtype=float)
            result[f"{model}_mae_m"] = round(float(np.mean(np.abs(forecast - actual))), 2)
        # Production ensemble on the subset where it can run, with baselines on that same subset
        app_rows = [row for row in paired if str(row.get(f"{APP_MODEL}_position_m", "")) not in ("", "nan")]
        result[f"{APP_MODEL}_cases"] = len(app_rows)
        if app_rows:
            a_actual = np.asarray([row["verification_position_reviewed_m"] for row in app_rows], dtype=float)
            for model in (*MODELS, APP_MODEL):
                f = np.asarray([row[f"{model}_position_m"] for row in app_rows], dtype=float)
                result[f"{APP_MODEL}_subset_{model}_mae_m"] = round(float(np.mean(np.abs(f - a_actual))), 2)
    return result


def run(region: str, data: Path, output: Path, trace_path: Path) -> dict:
    root = data / "reference"
    grid, transects, optical, radar, _ = load_pilot_images(
        region, root / "sentinel2_multiyr", root / "jamuna_stage_optical", root / "jamuna_review_radar",
    )
    optical_extra, original_versions = load_issue_optical(region, root / "jamuna_issue_optical", grid)
    destination = output / region
    destination.mkdir(parents=True, exist_ok=True)
    swot = load_swot(root / "jamuna_swot_heights" / f"{region}.csv")
    stages = {}
    y_spacing, pixel_m = -grid[0].e, grid[0].a
    holdout_stage = StageComparison(radar, y_spacing, {}, swot)
    exclusions, trace_checks, manual_height_checks = audit_traces(
        region, trace_path, transects, grid, optical, holdout_stage, destination,
    )
    baseline = data / "research" / "jamuna_banklines" / region
    original = read_csv(baseline / "backtest.csv")
    archived = defaultdict(dict)
    for row in read_csv(baseline / "observations.csv"):
        if row["status"] != "measured":
            continue
        day = date.fromisoformat(row["observed_on"])
        archived[row["transect_id"]][day.year] = {
            "day": day, "scene": row["scene_id"], "position": float(row["position_m"]),
            "method": "original_optical", "support": [], "support_days": [],
        }
    by_line = defaultdict(list)
    for row in original:
        by_line[row["transect_id"]].append(row)
    seasons = sorted({int(row["target_date"][:4]) - 1 for row in original})
    for year in seasons:
        cutoff = date(year, 12, 31)
        stages[year] = StageComparison(
            [image for image in radar if image.day <= cutoff],
            y_spacing, {}, {day: obs for day, obs in swot.items() if day <= cutoff},
        )
    output_rows = []
    for transect_id, cases in by_line.items():
        transect = transects[transect_id]
        historic, verification = [], []
        for images, issue_only in ((optical + radar, False), (optical_extra + original_versions, True)):
            for image in images:
                position, extended = starting_edges(image, transect, pixel_m)
                if position is not None:
                    reading = Reading(image, position)
                    historic.append((reading, extended))
                    # Freeze the outcome images and their original transect bounds.
                    if not issue_only and not extended:
                        verification.append(reading)
        archive = archived[transect_id]
        recovered_seasons = {}
        for image in original_versions:
            _, position = measure(image.mask, transect, pixel_m)
            if position is not None and product_date(image.id, image.day) <= date(image.day.year, 12, 31):
                recovered_seasons[image.day.year] = {
                    "day": image.day, "scene": image.id, "position": position,
                    "method": "original_optical_product", "support": [], "support_days": [],
                }
        for year in seasons:
            if year in recovered_seasons:
                continue
            existing = archive.get(year)
            if existing is None or product_date(existing["scene"], existing["day"]) > date(year, 12, 31):
                recovered_seasons[year] = reconstruct(year, transect.row, historic, stages[year])
        for case in cases:
            row = predict(case, archive, recovered_seasons)
            row = review_case(row, transect, verification, holdout_stage)
            row["excluded_reference_branch"] = transect_id in exclusions
            if row["excluded_reference_branch"]:
                row["scored_on_reviewed_case"] = False
                row["score_status"] = "manual_reference_branch_mismatch"
            elif row["scored_on_reviewed_case"]:
                row["score_status"] = "scored"
            elif not row["issue_observation_date"]:
                row["score_status"] = "missing_start"
            elif row["label"] not in {"permanent_land_loss", "no_material_change"}:
                row["score_status"] = "outcome_not_verified_for_scoring"
            else:
                row["score_status"] = "insufficient_trend_history"
            output_rows.append(row)
    holdout_stage.control_counts.cache_clear()
    write_csv(destination / "backfilled_cases.csv", output_rows)
    missing = [row for row in output_rows if not row["original_issue_available"]]
    recovered = [row for row in missing if row["issue_observation_date"]]
    review_exclusions = [row for row in output_rows if row["excluded_reference_branch"]]
    summary = {
        "region": region,
        "extra_optical_images": len(optical_extra),
        "original_optical_versions": len(original_versions),
        "original_missing_issue": len(missing),
        "recovered_issue": len(recovered),
        "original_start_unavailable_at_cutoff": sum(
            row["original_issue_available"] and not row["issue_observation_date"] for row in output_rows
        ),
        "recovery_by_method": dict(Counter(row["issue_method"] for row in recovered)),
        "recovered_and_scored": sum(row["scored_on_reviewed_case"] for row in recovered),
        "manual_date_transect_checks": len(trace_checks),
        "manual_similar_height_checks": len(manual_height_checks),
        "reference_branch_exclusions": sorted(exclusions),
        "cases_excluded_by_reference_branch": len(review_exclusions),
        "score_status_counts": dict(Counter(row["score_status"] for row in output_rows)),
        "labels": dict(Counter(row["label"] for row in output_rows if not row["excluded_reference_branch"])),
        "all_years": score_cases(output_rows),
        "held_out_seasons_2025_2026": score_cases([row for row in output_rows if row["held_out_season"]]),
        "held_out_reaches": score_cases([row for row in output_rows if row["held_out_reach"]]),
        "held_out_seasons_and_reaches": score_cases(
            [row for row in output_rows if row["held_out_season"] and row["held_out_reach"]]
        ),
        "by_year": {
            year: score_cases([row for row in output_rows if row["target_date"].startswith(year)])
            for year in sorted({row["target_date"][:4] for row in output_rows})
        },
        "by_reach_block": {
            block: score_cases([row for row in output_rows if row["reach_block"] == block])
            for block in sorted({row["reach_block"] for row in output_rows})
        },
    }
    (destination / "summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "research" / "jamuna_issue_backfill")
    parser.add_argument("--trace-csv", type=Path, default=ROOT / "docs" / "guides" / "jamuna-bank-trace-sample.csv")
    args = parser.parse_args()
    for region in args.region_id:
        result = run(region, settings.DATA_DIR, args.output_dir, args.trace_csv)
        print(json.dumps(result, indent=2), flush=True)


if __name__ == "__main__":
    main()
