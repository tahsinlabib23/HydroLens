"""Clip downloaded NASA Harmony GCOV terms to a Bangladesh pilot AOI."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.nisar_context import TERMS, clip_layer  # noqa: E402
from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


def source_for(region_id: str, term: str) -> Path:
    root = DATA_DIR / "nisar" / "harmony" / region_id
    matches = sorted(root.glob(f"*_{term}_reformatted.tif"), key=lambda path: path.stat().st_mtime, reverse=True)
    if not matches:
        raise FileNotFoundError(f"No downloaded full-scene {term} Harmony GeoTIFF is available for {region_id}.")
    return matches[0]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--region-id", required=True, choices=sorted(REGIONS))
    clip_terms = (*TERMS, "MASK")
    parser.add_argument("--term", choices=("all", *clip_terms), default="all")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing AOI-clipped rasters.")
    args = parser.parse_args()
    if args.term == "all":
        source_root = DATA_DIR / "nisar" / "harmony" / args.region_id
        terms = tuple(term for term in clip_terms if any(source_root.glob(f"*_{term}_reformatted.tif")))
        if not terms:
            print(f"No downloaded Harmony GCOV terms found for {args.region_id} under {source_root}.", file=sys.stderr)
            return 1
    else:
        terms = (args.term,)
    for term in terms:
        path = clip_layer(args.region_id, source_for(args.region_id, term), overwrite=args.overwrite)
        print(f"Ready {term} for {args.region_id}: {path.stat().st_size:,} bytes at {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
