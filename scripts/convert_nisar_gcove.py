"""Subset one local NISAR GCOV covariance term to a pilot AOI GeoTIFF."""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai import settings  # noqa: E402
from canalwatchai.geo import local_utm_epsg  # noqa: E402


TERMS = ("HHHH", "HVHV", "VVVV", "VHVH", "RHRH", "RVRV")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="Downloaded NISAR GCOV .h5 product")
    parser.add_argument("--region-id", required=True, choices=tuple(settings.REGIONS))
    parser.add_argument("--frequency", default="A", choices=("A", "B"))
    parser.add_argument("--term", required=True, choices=TERMS, help="Available polarization covariance term from GCOV metadata")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()

    source = args.input.expanduser().resolve()
    if not source.is_file() or source.suffix.lower() not in (".h5", ".hdf5"):
        parser.error("--input must point to an existing NISAR HDF5 product")
    gdalwarp = shutil.which("gdalwarp")
    if not gdalwarp:
        print("gdalwarp was not found. Install GDAL 3.13 or newer and make its command-line tools available on PATH.", file=sys.stderr)
        return 2

    region = settings.REGIONS[args.region_id]
    west, south, east, north = region["bbox"]
    cutline = f"POLYGON(({west} {south},{east} {south},{east} {north},{west} {north},{west} {south}))"
    output = args.output.expanduser().resolve() if args.output else (
        settings.DATA_DIR / "nisar" / f"{args.region_id}_{args.frequency}_{args.term}_{source.stem[-20:]}.tif").resolve()
    if not output.parent.is_dir():
        output.parent.mkdir(parents=True, exist_ok=True)
    if output == source or source in output.parents:
        parser.error("Output must not overwrite the source product or its parent directory")

    subdataset = (f'HDF5:"{source}"://science/LSAR/GCOV/grids/'
                  f'frequency{args.frequency}/{args.term}')
    epsg = local_utm_epsg(*region["center"])
    command = [gdalwarp, "-overwrite", "-of", "GTiff", subdataset, str(output),
               "-cutline", cutline, "-cutline_srs", "EPSG:4326", "-crop_to_cutline",
               "-t_srs", f"EPSG:{epsg}", "-dstalpha",
               "-co", "COMPRESS=DEFLATE", "-co", "TILED=YES"]
    completed = subprocess.run(command, cwd=ROOT, check=False)
    if completed.returncode != 0:
        print("GDAL could not extract the chosen dataset. Inspect the GCOV file with gdalinfo and choose a covariance term present in that acquisition.", file=sys.stderr)
        return completed.returncode
    print(output)
    print("This is gamma-zero covariance power, not a calibrated CanalWatchAI water or structure classification.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
