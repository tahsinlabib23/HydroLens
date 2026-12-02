"""Download one selected public NISAR GCOV product using local Earthdata Login."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.nisar import download_granule  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--granule", required=True, help="Exact GCOV granule name returned by /api/v1/nisar/scenes")
    parser.add_argument("--beta", action="store_true", help="Use the pre-calibration BETA collection instead of PROVISIONAL")
    args = parser.parse_args()
    try:
        for filename in download_granule(args.granule, beta=args.beta):
            print(filename)
    except Exception as exc:
        print(f"NISAR download failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
