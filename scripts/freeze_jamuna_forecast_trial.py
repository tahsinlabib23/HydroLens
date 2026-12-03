"""Save the pre-target Jamuna predictions and record their input provenance."""
from __future__ import annotations

import argparse
import csv
from datetime import date, datetime
import hashlib
import io
import json
from pathlib import Path
from zoneinfo import ZoneInfo

from backtest_jamuna_banklines import PILOTS, settings
from backtest_jamuna_issue_recovery import read_csv

TIME_COLUMNS = (
    "issue_observation_date", "issue_product_date", "training_dates",
    "training_product_dates", "issue_support_dates", "issue_support_product_dates",
)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def freeze(target: date, destination: Path) -> dict:
    now = datetime.now(ZoneInfo("Asia/Dhaka"))
    if now.date() >= target:
        raise ValueError("Create a pre-target snapshot before the local target date.")
    data = settings.DATA_DIR / "research"
    manifest = {"target_date": target.isoformat(), "frozen_at_dhaka": now.isoformat(), "pilots": {}}
    table_bytes = {}
    for pilot in PILOTS:
        source = data / "jamuna_issue_backfill" / pilot / "backfilled_cases.csv"
        rows = [row for row in read_csv(source) if row["target_date"] == target.isoformat()]
        if not rows:
            raise ValueError(f"No saved predictions for {pilot} on {target}.")
        for row in rows:
            cutoff = date.fromisoformat(row["forecast_cutoff"])
            if cutoff >= target or cutoff > now.date():
                raise ValueError("Prediction input cutoff is after the snapshot or target date.")
            for field in TIME_COLUMNS:
                if any(date.fromisoformat(value) > cutoff for value in row[field].split()):
                    raise ValueError(f"Input date after cutoff: {pilot} {row['transect_id']} {field}.")
        buffer = io.StringIO(newline="")
        writer = csv.DictWriter(buffer, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
        payload = buffer.getvalue().encode("utf-8")
        table_bytes[pilot] = payload
        eligible = [row for row in rows if row["excluded_reference_branch"] == "False"]
        manifest["pilots"][pilot] = {
            "rows": len(rows),
            "usable_no_change": sum(bool(row["no_change_position_m"]) for row in eligible),
            "paired_forecasts": sum(bool(row["recent_trend_position_m"]) for row in eligible),
            "csv_sha256": hashlib.sha256(payload).hexdigest(),
            "source_csv_sha256": digest(source),
            "historical_benchmark_sha256": digest(data / "jamuna_verified_outcomes" / pilot / "summary.json"),
        }
    destination.mkdir(parents=True, exist_ok=False)
    for pilot, payload in table_bytes.items():
        folder = destination / pilot
        folder.mkdir()
        (folder / "backfilled_cases.csv").write_bytes(payload)
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def read_frozen_cases(snapshot: Path, pilot: str) -> list[dict]:
    manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
    table = snapshot / pilot / "backfilled_cases.csv"
    expected = manifest["pilots"][pilot]
    if digest(table) != expected["csv_sha256"]:
        raise ValueError(f"Frozen forecast file changed for {pilot}.")
    rows = read_csv(table)
    if len(rows) != expected["rows"] or any(row["target_date"] != manifest["target_date"] for row in rows):
        raise ValueError(f"Frozen forecast rows do not match the manifest for {pilot}.")
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", type=date.fromisoformat, required=True)
    parser.add_argument("--snapshot-dir", type=Path)
    args = parser.parse_args()
    destination = args.snapshot_dir or settings.DATA_DIR / "research" / "jamuna_december_trial" / str(args.target)
    print(json.dumps(freeze(args.target, destination), indent=2))


if __name__ == "__main__":
    main()
