"""Build JRC observed non-water run-length rasters from cached Bangladesh history clips."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai import water_persistence  # noqa: E402
from canalwatchai.settings import REGIONS  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", choices=sorted(REGIONS), help="Build one Bangladesh pilot; default builds all pilots.")
    args = parser.parse_args()
    region_ids = [args.region_id] if args.region_id else list(REGIONS)
    for region_id in region_ids:
        outputs = water_persistence.build_region_persistence(region_id)
        print(f"{region_id}:")
        for period, path in outputs.items():
            print(f"  {period}: {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
