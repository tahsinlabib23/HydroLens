"""Score archived threshold forecasts against observed Jamuna gauge levels."""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timedelta
import json
import math
from pathlib import Path

from backtest_jamuna_issue_recovery import read_csv
from backtest_jamuna_banklines import PILOTS

LEADS = (24, 48, 72)


def timestamp(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.utcoffset() is None:
        raise ValueError(f"Timestamp needs a UTC offset: {value}")
    return parsed


def rate(numerator: int, denominator: int) -> float | None:
    return numerator / denominator if denominator else None


def evaluate(forecasts: list[dict], observations: list[dict], schedule: list[dict],
             stations: list[dict]) -> dict:
    """Use the declared issue schedule so missing runs remain in the denominator."""
    refs = {}
    for row in stations:
        region = row["pilot"]
        if region not in PILOTS or region in refs:
            raise ValueError(f"Unexpected or duplicate pilot: {region}")
        level = float(row["danger_level_m"])
        if not math.isfinite(level) or not row["station_id"] or not row["datum"]:
            raise ValueError(f"Incomplete station metadata: {region}")
        refs[region] = (row["station_id"], row["datum"], level)

    observed = {}
    for row in observations:
        region = row["pilot"]
        station, datum, danger = refs[region]
        if (row["station_id"], row["datum"]) != (station, datum):
            raise ValueError(f"Observation station or datum mismatch: {region}")
        key = (region, timestamp(row["observed_at"]))
        level = float(row["water_level_m"])
        if key in observed or not math.isfinite(level):
            raise ValueError(f"Duplicate or invalid observation: {key}")
        observed[key] = level > danger

    issued = {}
    for row in forecasts:
        issue = timestamp(row["issued_at"])
        if timestamp(row["latest_input_at"]) > issue:
            raise ValueError("A forecast contains information dated after issue time.")
        lead = int(row["lead_hours"])
        if lead not in LEADS or timestamp(row["valid_at"]) != issue + timedelta(hours=lead):
            raise ValueError("The forecast valid time does not match its supported lead.")
        region = row["pilot"]
        station, datum, _ = refs[region]
        if (row["station_id"], row["datum"]) != (station, datum):
            raise ValueError(f"Forecast station or datum mismatch: {region}")
        key = (region, issue, lead)
        forecast_value = row["predicts_exceedance"].strip()
        if forecast_value not in {"0", "1"} or key in issued:
            raise ValueError(f"Duplicate forecast or invalid exceeds-danger prediction: {key}")
        issued[key] = forecast_value == "1"

    totals = {(region, lead): Counter() for region in refs for lead in LEADS}
    planned = set()
    for row in schedule:
        region, issue = row["pilot"], timestamp(row["issued_at"])
        if region not in refs or (region, issue) in planned:
            raise ValueError(f"Duplicate or unconfigured scheduled issue: {region}, {issue}")
        planned.add((region, issue))
        for lead in LEADS:
            c = totals[(region, lead)]
            c["scheduled"] += 1
            expected = observed.get((region, issue + timedelta(hours=lead)))
            predicted = issued.get((region, issue, lead))
            if expected is None:
                c["missing_observation"] += 1
            if predicted is None:
                c["missing_forecast"] += 1
                if expected:
                    c["observed_exceedances_without_forecast"] += 1
            if expected is None or predicted is None:
                continue
            if predicted and expected:
                c["hit"] += 1
            elif expected:
                c["miss"] += 1
            elif predicted:
                c["false_alarm"] += 1
            else:
                c["correct_negative"] += 1
    if any((region, issue) not in planned for region, issue, _ in issued):
        raise ValueError("Forecasts contain issue times outside the declared schedule.")
    result = {}
    for (region, lead), c in totals.items():
        paired = sum(c[name] for name in ("hit", "miss", "false_alarm", "correct_negative"))
        result.setdefault(region, {})[str(lead)] = {
            "scheduled": c["scheduled"], "paired": paired,
            **{key: c[key] for key in ("missing_observation", "missing_forecast",
                                      "observed_exceedances_without_forecast")},
            "hits": c["hit"] if paired else None,
            "misses": c["miss"] if paired else None,
            "false_alarms": c["false_alarm"] if paired else None,
            "correct_negatives": c["correct_negative"] if paired else None,
            "paired_coverage": rate(paired, c["scheduled"]),
            "miss_rate": rate(c["miss"], c["hit"] + c["miss"]),
            "false_alarm_ratio": rate(c["false_alarm"], c["hit"] + c["false_alarm"]),
            "false_positive_rate": rate(c["false_alarm"], c["false_alarm"] + c["correct_negative"]),
        }
    return {"unit": "station forecast valid time", "by_pilot_and_lead_hours": result}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("forecasts", "observations", "schedule", "stations", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    args = parser.parse_args()
    report = evaluate(*(read_csv(getattr(args, name)) for name in ("forecasts", "observations", "schedule", "stations")))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
