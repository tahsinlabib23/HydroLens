"""Cache compact CHIRPS v3 daily rainfall samples for the five CanalWatchAI pilots."""
from __future__ import annotations

import argparse
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.chirps_rainfall import cache_interval, validate_interval  # noqa: E402
from canalwatchai.settings import DATA_DIR  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start-date", required=True, help="First UTC date, YYYY-MM-DD (1981-01-01 or later)")
    parser.add_argument("--end-date", required=True, help="Last UTC date, YYYY-MM-DD (inclusive; not in the future)")
    args = parser.parse_args()
    try:
        start = date.fromisoformat(args.start_date)
        end = date.fromisoformat(args.end_date)
        count = validate_interval(start, end)
        result = cache_interval(start, end, lambda current, total, day: print(
            f"[{current}/{total}] {day}", flush=True
        ))
    except (ValueError, RuntimeError) as exc:
        print(f"CHIRPS cache failed: {exc}", file=sys.stderr)
        return 1

    print(f"Requested {count} day(s); read {result['new_days_read']} new daily COG(s).")
    print(f"Unavailable or not-yet-published dates: {len(result['unavailable_dates'])}.")
    for region_id, available in result["available_days_by_region"].items():
        print(f"{region_id}: {available}/{count} day(s) cached for this period.")
    print(f"Compact summaries: {DATA_DIR / 'reference' / 'chirps_v3_rnl'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
