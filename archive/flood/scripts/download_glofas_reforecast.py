"""Batch-download CEMS GloFAS reforecasts (or archived forecasts) for the Jamuna skill test.

Fetches only the Jamuna box, daily discharge, leads 1-14 days, one file per
(year, month, product). Monsoon months by default. Already-downloaded files are
skipped, so the command can be re-run after an interruption.

Requires (see docs/guides/ewds-api-setup.md):
  * CEMS_FLOODS_TERMS_ACCEPTED=true in .env and the licence accepted on the dataset form
  * %USERPROFILE%\\.cdsapirc with your personal EWDS token
  * the cdsapi client (requirements-cems.txt)

EWDS request fields change between dataset versions. If a request is rejected,
open the dataset's Download form, choose one sample, click "Show API request",
save the request dict as JSON and pass it with --request-template; this script
then only replaces the date, lead-time and area fields in it.

Output: .data/reference/glofas/reforecast/<dataset>/jamuna_<product>_<YYYY>_<MM>.nc
Research/reference data only: not an operational warning feed.
"""
from __future__ import annotations

import argparse
import calendar
import json
import sys
import time
from datetime import date
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
OUT_ROOT = ROOT / ".data" / "reference" / "glofas" / "reforecast"
AREA_NWSE = [25.15, 89.35, 24.55, 90.05]  # covers the Sariakandi and Kazipur GloFAS cells
LEADTIMES = [str(24 * d) for d in range(1, 15)]
DATASETS = {
    "reforecast": "cems-glofas-reforecast",
    "forecast": "cems-glofas-forecast",
}
PRODUCTS = {
    "reforecast": {"control": "control_reforecast", "ensemble": "ensemble_perturbed_reforecast"},  # singular: EWDS rejects the plural
    "forecast": {"control": "control_forecast", "ensemble": "ensemble_perturbed_forecasts"},
}


# EWDS form since the GloFAS v5 release (10 Dec 2026; checked against the dataset's constraints.json, 12 Dec 2026):
# v4 reforecasts are addressed by a reference date in 2025 whose month/day equal the hindcast month/day, run days
# 01, 05, ..., 29 only, hindcast years 2005-2024, timespan "time_mean" for 24-h discharge, variable renamed.
V4_REFERENCE_YEAR = "2025"
V4_RUN_DAYS = [1, 5, 9, 13, 17, 21, 25, 29]
V4_HINDCAST_YEARS = range(2005, 2025)


def default_request(kind: str, product: str, year: int, month: int, days: list[int], month_style: str) -> dict:
    month_value = calendar.month_name[month].lower() if month_style == "name" else f"{month:02d}"
    day_values = [f"{d:02d}" for d in days]
    if kind == "reforecast":
        return {
            "system_version": ["version_4_0"],
            "product_type": [PRODUCTS[kind][product]],
            "timespan": ["time_mean"],
            "variable": "average_river_discharge_in_the_last_24_hours",
            "year": [V4_REFERENCE_YEAR],
            "month": [month_value],
            "day": day_values,
            "hyear": [str(year)],
            "hmonth": [month_value],
            "hday": day_values,
            "leadtime_hour": LEADTIMES,
            "area": AREA_NWSE,
            "data_format": "netcdf",
            "download_format": "unarchived",
        }
    return {
        "system_version": "operational",
        "hydrological_model": "lisflood",
        "product_type": PRODUCTS[kind][product],
        "variable": "river_discharge_in_the_last_24_hours",
        "year": str(year),
        "month": month_value,
        "day": day_values,
        "leadtime_hour": LEADTIMES,
        "area": AREA_NWSE,
        "data_format": "netcdf",
        "download_format": "unarchived",
    }


def from_template(template: dict, kind: str, product: str, year: int, month: int, days: list[int]) -> dict:
    req = json.loads(json.dumps(template))
    ykey, mkey, dkey = ("hyear", "hmonth", "hday") if "hyear" in req or kind == "reforecast" else ("year", "month", "day")
    sample_month = req.get(mkey)
    sample_month = sample_month[0] if isinstance(sample_month, list) and sample_month else sample_month
    named = isinstance(sample_month, str) and not sample_month.isdigit()
    req[ykey] = str(year)
    req[mkey] = calendar.month_name[month].lower() if named else f"{month:02d}"
    req[dkey] = [f"{d:02d}" for d in days]
    req["leadtime_hour"] = LEADTIMES
    req["area"] = AREA_NWSE
    req["product_type"] = PRODUCTS[kind][product]
    req.setdefault("data_format", "netcdf")
    return req


FORM_CHANGE_HELP = """
EWDS rejected the request itself (not the queue). Since 10 December 2026 the GloFAS v5 release changed the
download form (new 'Timespan' option, 'River discharge in the last 24 hours' renamed 'Average river discharge in
the last 24 hours', v4 and v5 side by side, reference date vs hindcast date). To continue:
  1. Open the dataset's Download form on ewds.climate.copernicus.eu, pick ONE sample (GloFAS v4 if offered,
     control reforecast, one year/month/day, 24-h discharge, NetCDF), click "Show API request".
  2. Save just the request dict as JSON, e.g. .data/reference/glofas/reforecast/request_template_v5.json
  3. Re-run the same command with --request-template .data/reference/glofas/reforecast/request_template_v5.json
     (files already downloaded are skipped). See docs/guides/ewds-api-setup.md.
"""


def _looks_like_form_change(text: str) -> bool:
    t = text.lower()
    return any(k in t for k in ("invalid", "not valid", "not a valid", "unknown", "constraint", "400 client error",
                                "bad request", "no data", "not available for", "required"))


def preflight() -> None:
    config = dotenv_values(ROOT / ".env")
    if str(config.get("CEMS_FLOODS_TERMS_ACCEPTED", "")).strip().lower() not in {"1", "true", "yes", "accepted"}:
        raise SystemExit("Set CEMS_FLOODS_TERMS_ACCEPTED=true in .env after accepting the CEMS-FLOODS licence in EWDS.")
    if not (Path.home() / ".cdsapirc").is_file():
        raise SystemExit("Missing %USERPROFILE%\\.cdsapirc. Run scripts\\configure_ewds_token.ps1 "
                         "(see docs/guides/ewds-api-setup.md). Never paste the token into chat.")
    try:
        import cdsapi  # noqa: F401
    except ImportError:
        raise SystemExit('Install the client: .\\.venv\\Scripts\\python.exe -m pip install -r requirements-cems.txt')


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--kind", choices=DATASETS, default="reforecast")
    ap.add_argument("--start-year", type=int, default=2004)
    ap.add_argument("--end-year", type=int, default=2022)
    ap.add_argument("--months", default="6,7,8,9,10", help="Comma-separated months (default Jun-Oct).")
    ap.add_argument("--products", default="control,ensemble", help="control, ensemble or both.")
    ap.add_argument("--days", default="all",
                    help="Run days to request: 'all' (EWDS returns the dates that exist) or e.g. '1,4,8'.")
    ap.add_argument("--month-style", choices=("number", "name"), default="number",
                    help="How the month is written in the default request (some dataset versions use names).")
    ap.add_argument("--request-template", type=Path, help="JSON from the EWDS form's 'Show API request'.")
    ap.add_argument("--per-year", action="store_true",
                    help="One request per year (all months, both products): far fewer queue entries when EWDS is busy.")
    ap.add_argument("--years", help="Explicit comma-separated year order, e.g. flood years first; overrides start/end.")
    ap.add_argument("--year-months", help="With --per-year: exact order of single months, e.g. 2004-07,2004-08,2007-07.")
    ap.add_argument("--pause-seconds", type=float, default=2.0)
    ap.add_argument("--dry-run", action="store_true", help="Print the requests without sending them.")
    args = ap.parse_args()

    months = [int(m) for m in args.months.split(",") if m.strip()]
    products = [p.strip() for p in args.products.split(",") if p.strip()]
    template = json.loads(args.request_template.read_text(encoding="utf-8")) if args.request_template else None
    dataset = DATASETS[args.kind]
    out_dir = OUT_ROOT / dataset
    if not args.dry_run:
        preflight()
        import cdsapi
        client = cdsapi.Client()
    out_dir.mkdir(parents=True, exist_ok=True)

    failures: list[str] = []
    done = skipped = 0
    years = [int(y) for y in args.years.split(",")] if args.years else list(range(args.start_year, args.end_year + 1))

    def submit(target: Path, request: dict, label: str) -> str:
        """Returns 'ok', 'too_large' or 'failed'."""
        nonlocal done
        print(f"requesting {dataset} {label} ...", flush=True)
        for attempt in range(1, 7):
            try:
                tmp = target.with_suffix(".nc.part")
                client.retrieve(dataset, request).download(str(tmp))
                tmp.replace(target)
                done += 1
                print(f"  saved {target.name} ({target.stat().st_size:,} bytes)", flush=True)
                return "ok"
            except Exception as exc:
                text = str(exc)
                if "cost limits exceeded" in text.lower() or "too large" in text.lower():
                    print("  too large for EWDS; splitting", flush=True)
                    return "too_large"
                if "queued requests" in text.lower() and attempt < 6:
                    wait = 300 * attempt
                    print(f"  queue full on EWDS; retrying in {wait // 60} min (attempt {attempt})", flush=True)
                    time.sleep(wait)
                    continue
                msg = f"{label}: {type(exc).__name__}: {text[:300]}"
                failures.append(msg)
                print(f"  FAILED {msg}", flush=True)
                if _looks_like_form_change(text):
                    # From 10 Dec 2026 (GloFAS v5) the EWDS form renames fields; every later request would fail the same way.
                    raise SystemExit(FORM_CHANGE_HELP)
                return "failed"
        return "failed"

    def chunk(year: int, mlist: list[int], plist: list[str], days: list[int]) -> None:
        """Request a block; if EWDS says it is too large, split by month, then product, then days."""
        nonlocal skipped
        tag = (f"m{mlist[0]:02d}-{mlist[-1]:02d}_{'-'.join(plist)}"
               + ("" if days in (list(range(1, 32)), V4_RUN_DAYS) else f"_d{days[0]:02d}-{days[-1]:02d}"))
        target = out_dir / f"jamuna_{year}_{tag}.nc"
        if target.exists() and target.stat().st_size > 0:
            skipped += 1
            return
        request = (from_template(template, args.kind, plist[0], year, mlist[0], days) if template
                   else default_request(args.kind, plist[0], year, mlist[0], days, args.month_style))
        mkey = "hmonth" if "hmonth" in request else "month"
        sample = request[mkey][0] if isinstance(request[mkey], list) else request[mkey]
        named = not str(sample).isdigit()
        request[mkey] = [calendar.month_name[m].lower() if named else f"{m:02d}" for m in mlist]
        if args.kind == "reforecast" and "hmonth" in request and "month" in request:
            request["month"] = list(request["hmonth"])      # v4 reference date = hindcast month/day
            request["day"] = list(request["hday"]) if isinstance(request.get("hday"), list) else request.get("hday")
        request["product_type"] = [PRODUCTS[args.kind][p] for p in plist]
        if args.dry_run:
            print(json.dumps({"dataset": dataset, "target": target.name, "request": request}))
            return
        status = submit(target, request, f"{year} {tag}")
        time.sleep(args.pause_seconds)
        if status != "too_large":
            return
        if len(mlist) > 1:
            half = len(mlist) // 2
            chunk(year, mlist[:half], plist, days); chunk(year, mlist[half:], plist, days)
        elif len(plist) > 1:
            for p in plist:
                chunk(year, mlist, [p], days)
        elif len(days) > 1:
            half = len(days) // 2
            chunk(year, mlist, plist, days[:half]); chunk(year, mlist, plist, days[half:])
        else:
            failures.append(f"{year} {tag}: still too large at the smallest split")

    run_days = V4_RUN_DAYS if args.kind == "reforecast" and not template else list(range(1, 32))

    def available(y: int) -> bool:
        if args.kind == "reforecast" and not template and y not in V4_HINDCAST_YEARS:
            msg = f"{y}: not offered for GloFAS v4 reforecasts any more (EWDS now has 2005-2024); skipped"
            print(msg, flush=True)
            failures.append(msg)
            return False
        return True

    if args.per_year and args.year_months:
        for ym in [x.strip() for x in args.year_months.split(",") if x.strip()]:
            y, m = (int(v) for v in ym.split("-"))
            if available(y):
                chunk(y, [m], products, run_days)
    elif args.per_year:
        for year in years:
            if available(year):
                chunk(year, months, products, run_days)
    if args.per_year:
        print(f"done: {done} downloaded, {skipped} already present, {len(failures)} failed -> {out_dir}")
        if failures:
            (out_dir / "failures.log").write_text("\n".join(failures), encoding="utf-8")
            sys.exit(1)
        return

    for year in years:
        for month in months:
            n_days = calendar.monthrange(year, month)[1]
            days = list(range(1, n_days + 1)) if args.days == "all" else [int(d) for d in args.days.split(",")]
            if args.kind == "forecast" and date(year, month, 1) > date.today():
                continue
            for product in products:
                target = out_dir / f"jamuna_{product}_{year}_{month:02d}.nc"
                if target.exists() and target.stat().st_size > 0:
                    skipped += 1
                    continue
                request = (from_template(template, args.kind, product, year, month, days) if template
                           else default_request(args.kind, product, year, month, days, args.month_style))
                if args.dry_run:
                    print(json.dumps({"dataset": dataset, "target": target.name, "request": request}))
                    continue
                print(f"requesting {dataset} {product} {year}-{month:02d} ...", flush=True)
                for attempt in range(1, 7):
                    try:
                        tmp = target.with_suffix(".nc.part")
                        client.retrieve(dataset, request).download(str(tmp))
                        tmp.replace(target)
                        done += 1
                        print(f"  saved {target.name} ({target.stat().st_size:,} bytes)", flush=True)
                        break
                    except Exception as exc:
                        text = str(exc)
                        # EWDS rejects new jobs while too many of this account's requests are queued
                        # (e.g. earlier, abandoned ones). Wait and retry instead of leaving a gap.
                        if "queued requests" in text.lower() and attempt < 6:
                            wait = 300 * attempt
                            print(f"  queue full on EWDS; retrying in {wait // 60} min (attempt {attempt})", flush=True)
                            time.sleep(wait)
                            continue
                        msg = f"{year}-{month:02d} {product}: {type(exc).__name__}: {text[:300]}"
                        failures.append(msg)
                        print(f"  FAILED {msg}", flush=True)
                        break
                time.sleep(args.pause_seconds)

    print(f"done: {done} downloaded, {skipped} already present, {len(failures)} failed -> {out_dir}")
    if failures:
        (out_dir / "failures.log").write_text("\n".join(failures), encoding="utf-8")
        print("If every request failed with a field/value error, use --month-style name, or --request-template "
              "with the request shown by the EWDS Download form. See failures.log.")
        sys.exit(1)


if __name__ == "__main__":
    main()
