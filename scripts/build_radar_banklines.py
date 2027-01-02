"""Build the November Sentinel-1 radar bankline composites the erosion forecast reads (canalwatchai/radar_bankline.py).

Run once a year after 15 November (defaults to the latest finished window and every riverbank region).
  python scripts/build_radar_banklines.py                 # all charlife regions, latest season
  python scripts/build_radar_banklines.py --region sariakandi --year 2026
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import radar_bankline, settings  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", action="append", help="Region id (repeatable). Default: all charlife regions.")
    ap.add_argument("--year", type=int, default=None)
    ap.add_argument("--force", action="store_true", help="Rebuild even if cached.")
    args = ap.parse_args()
    year = args.year or radar_bankline.season_year()
    ids = args.region or [
        rid for rid, r in settings.REGIONS.items()
        if r.get("module") == "charlife" and r.get("aoi_source") != "northeast_flash_flood_pilot"
        and r.get("bank_edge") != "active_belt"
    ]
    failed = []
    for rid in ids:
        region = {"id": rid, **settings.REGIONS[rid]}
        if radar_bankline.load_composite(rid, year) and not args.force:
            print(f"{rid} {year}: cached", flush=True)
            continue
        try:
            meta = radar_bankline.build_composite(region, year)
        except Exception as exc:  # noqa: BLE001 - a dropped connection must not stop the other places
            meta = {"status": f"failed: {type(exc).__name__}: {str(exc)[:160]}"}
        if meta.get("status") != "built":
            failed.append(rid)
        print(f"{rid} {year}: {json.dumps({k: meta.get(k) for k in ('status', 'scenes', 'threshold_db')})}", flush=True)
    if failed:
        raise SystemExit(f"not built: {', '.join(failed)}; run again to retry")


if __name__ == "__main__":
    main()
