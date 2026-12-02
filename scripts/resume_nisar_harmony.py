"""Resume an accepted NASA Harmony GCOV job and clip its layers to a pilot AOI."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.nisar import resume_gcove_layers  # noqa: E402
from canalwatchai.nisar_context import clip_layer  # noqa: E402
from canalwatchai.settings import REGIONS  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--job-id", required=True, help="Existing NASA Harmony job UUID; does not submit a new request")
    parser.add_argument("--region-id", required=True, choices=sorted(REGIONS))
    parser.add_argument("--overwrite", action="store_true", help="Replace existing AOI-clipped rasters")
    args = parser.parse_args()

    try:
        outputs = resume_gcove_layers(
            args.job_id,
            args.region_id,
            progress=lambda percent, message: print(f"{percent}% {message}", flush=True),
        )
        for source_path in outputs:
            aoi_path = clip_layer(args.region_id, source_path, overwrite=args.overwrite)
            print(f"Ready AOI layer: {aoi_path}")
    except Exception as exc:
        print(f"NISAR Harmony resume failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1

    print("Clips contain GCOV power or valid-sample context only; they do not classify or validate waterway change.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
