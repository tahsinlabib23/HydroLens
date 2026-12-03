"""Cache public, quality-screened SWOT elevations for two fixed Jamuna reaches."""

from __future__ import annotations

import argparse
import csv
from datetime import date, datetime, timezone
from pathlib import Path

import httpx

from backtest_jamuna_banklines import PILOTS, settings

SERVICE = ("https://gis.earthdata.nasa.gov/portal/rest/services/"
           "C3233944997_POCLOUD/SWOT_L2_HR_RiverSP_reach_vD/MapServer/1/query")
# Fixed main-channel reach IDs selected by location and median observed width
# in NASA's river vector product. Adjacent narrow side channels are excluded.
REACHES = {"sariakandi": "45253000095", "kazipur": "45253000075"}
FIELDS = ("date", "level_m", "uncertainty_m", "quality", "width_m", "reach_id", "source")


def download(region: str, destination: Path, through: date) -> int:
    reach_id = REACHES[region]
    response = httpx.get(SERVICE, timeout=40, params={
        "where": f"reach_id = '{reach_id}' AND reach_q <= 1 AND wse > -100 AND wse < 200 AND width >= 1000",
        "outFields": "reach_id,date_time,wse,wse_u,reach_q,width",
        "returnGeometry": "false",
        "f": "json",
        "resultRecordCount": 1000,
    })
    response.raise_for_status()
    payload = response.json()
    if payload.get("error") or payload.get("exceededTransferLimit"):
        raise RuntimeError(f"Could not obtain a complete SWOT series for {region}: {payload.get('error')}")
    rows = {}
    for feature in payload["features"]:
        item = feature["attributes"]
        observed = datetime.fromtimestamp(item["date_time"] / 1000, timezone.utc).date()
        uncertainty = item["wse_u"]
        if observed > through or uncertainty is None or not 0 <= uncertainty <= 0.25:
            continue
        candidate = {
            "date": observed.isoformat(),
            "level_m": item["wse"],
            "uncertainty_m": uncertainty,
            "quality": item["reach_q"],
            "width_m": item["width"],
            "reach_id": reach_id,
            "source": SERVICE.rsplit("/query", 1)[0],
        }
        prior = rows.get(observed)
        if prior is None or (candidate["quality"], uncertainty) < (prior["quality"], prior["uncertainty_m"]):
            rows[observed] = candidate
    if not rows:
        raise ValueError(f"No suitable SWOT height observations for {region}.")
    destination.mkdir(parents=True, exist_ok=True)
    target = destination / f"{region}.csv"
    pending = target.with_suffix(".tmp")
    with pending.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows[day] for day in sorted(rows))
    pending.replace(target)
    return len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=PILOTS, action="append", required=True)
    parser.add_argument("--available-through", type=date.fromisoformat, default=date.today())
    parser.add_argument("--output-dir", type=Path, default=settings.DATA_DIR / "reference" / "jamuna_swot_heights")
    args = parser.parse_args()
    for region in args.region_id:
        count = download(region, args.output_dir, args.available_through)
        print(f"{region}: {count} SWOT heights on reach {REACHES[region]}", flush=True)


if __name__ == "__main__":
    main()
