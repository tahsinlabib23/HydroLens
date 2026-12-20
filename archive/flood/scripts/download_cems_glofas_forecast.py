from __future__ import annotations

import argparse
from datetime import date, datetime, timezone
from pathlib import Path

from dotenv import dotenv_values


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / ".data" / "reference" / "glofas" / "cems_downloads"
DATASET = "cems-glofas-forecast"
AREA_NWSE = [25.15, 89.35, 24.55, 90.05]
LEADTIMES = [str(hour) for hour in range(24, 24 * 31, 24)]


def main() -> None:
    parser = argparse.ArgumentParser(
        description=(
            "Download a CEMS GloFAS forecast subset for Jamuna model review. "
            "This is a manual research/reference download, not an operational warning feed."
        )
    )
    parser.add_argument(
        "--date",
        default=datetime.now(timezone.utc).date().isoformat(),
        help="Forecast initialisation date in UTC (YYYY-MM-DD); defaults to today's UTC date.",
    )
    parser.add_argument(
        "--product-type",
        choices=("control_forecast", "ensemble_perturbed_forecasts"),
        default="ensemble_perturbed_forecasts",
        help="CEMS forecast product to retrieve (default: ensemble members).",
    )
    parser.add_argument(
        "--output",
        type=Path,
        help="Optional target path; default is .data/reference/glofas/cems_downloads/.",
    )
    args = parser.parse_args()

    try:
        run_date = date.fromisoformat(args.date)
    except ValueError as exc:
        raise SystemExit("--date must be a valid YYYY-MM-DD date.") from exc

    config = dotenv_values(ROOT / ".env")
    accepted = str(config.get("CEMS_FLOODS_TERMS_ACCEPTED", "")).strip().lower()
    if accepted not in {"1", "true", "yes", "accepted"}:
        raise SystemExit(
            "CEMS-FLOODS licence acceptance is not recorded in .env. "
            "Accept the dataset terms in EWDS and set CEMS_FLOODS_TERMS_ACCEPTED=true first."
        )
    config_path = Path.home() / ".cdsapirc"
    if not config_path.is_file():
        raise SystemExit(
            "EWDS API configuration is missing. Follow docs/guides/ewds-api-setup.md "
            "to create %USERPROFILE%\\.cdsapirc locally. Do not share its personal token."
        )

    try:
        import cdsapi
    except ImportError as exc:
        raise SystemExit(
            'CDS API client is missing. Install the optional dependency with '
            '".venv\\Scripts\\python.exe -m pip install -r requirements-cems.txt".'
        ) from exc

    if args.output:
        target = args.output.expanduser().resolve()
    else:
        OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        suffix = "ensemble" if args.product_type == "ensemble_perturbed_forecasts" else "control"
        target = OUTPUT_DIR / f"jamuna_{suffix}_{args.date}.nc"
    target.parent.mkdir(parents=True, exist_ok=True)

    request = {
        "system_version": "operational",
        "hydrological_model": "lisflood",
        "product_type": args.product_type,
        "variable": "river_discharge_in_the_last_24_hours",
        "year": run_date.strftime("%Y"),
        "month": run_date.strftime("%m"),
        "day": run_date.strftime("%d"),
        "leadtime_hour": LEADTIMES,
        "area": AREA_NWSE,
        "data_format": "netcdf",
        "download_format": "unarchived",
    }

    print(f"Requesting {DATASET} for {args.date} UTC, {args.product_type}.")
    print("Area order is North, West, South, East; extent covers the Jamuna pilot review area.")
    print("CEMS says EWDS API access is not intended for time-critical operations.")
    client = cdsapi.Client()
    client.retrieve(DATASET, request).download(str(target))
    print(f"Saved CEMS reference data to {target}")
    print("This file is not imported into CanalWatchAI analysis, reports, or warnings.")


if __name__ == "__main__":
    main()
