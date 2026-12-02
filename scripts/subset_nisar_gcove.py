"""Extract selected NISAR GCOV covariance layers through NASA Harmony."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.nisar import GCOV_BETA_SHORT_NAME, GCOV_SHORT_NAME  # noqa: E402
from canalwatchai import settings  # noqa: E402


TERMS = ("HHHH", "HVHV", "VVVV", "VHVH", "RHRH", "RVRV")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--granule", required=True, help="Exact granule name returned by /api/v1/nisar/scenes")
    parser.add_argument("--region-id", required=True, choices=tuple(settings.REGIONS),
                        help="Pilot region used to organize output; Harmony returns the full scene swath")
    parser.add_argument("--frequency", default="A", choices=("A", "B"))
    parser.add_argument("--term", nargs="+", choices=TERMS, default=("HHHH", "HVHV"),
                        help="One or more diagonal GCOV power terms; defaults to HH and HV power")
    parser.add_argument("--beta", action="store_true", help="Use the pre-calibration BETA collection")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing extracted files")
    args = parser.parse_args()

    try:
        import earthaccess
        from harmony import Client, Collection, Request
    except ImportError as exc:
        print("Install requirements.txt first to enable NASA Harmony extraction.", file=sys.stderr)
        print(f"Missing package: {exc.name}", file=sys.stderr)
        return 2

    short_name = GCOV_BETA_SHORT_NAME if args.beta else GCOV_SHORT_NAME
    try:
        granules = earthaccess.search_data(short_name=short_name, granule_name=args.granule, count=2)
        if len(granules) != 1:
            raise ValueError("The requested granule did not resolve to exactly one product in the selected collection.")
        metadata = granules[0].get("meta", {})
        collection_id = metadata.get("collection-concept-id")
        granule_id = metadata.get("concept-id")
        if not collection_id or not granule_id:
            raise ValueError("NASA CMR did not provide the collection and granule identifiers Harmony needs.")

        request = Request(
            collection=Collection(id=collection_id),
            granule_id=[granule_id],
            format="image/tiff",
            variables=[f"/science/LSAR/GCOV/grids/frequency{args.frequency}/{term}"
                       for term in (*args.term, "mask")],
        )
        if not request.is_valid():
            raise ValueError("NASA Harmony rejected the request: " + "; ".join(request.error_messages()))

        # Requests reads the user's local _netrc for Earthdata Login. Skip the
        # separate credential probe: Harmony can validate the same login on
        # submission, while the probe can stall behind some desktop proxies.
        client = Client(should_validate_auth=False, download_timeout=300)
        print("Submitting the GCOV layer request to NASA Harmony...", flush=True)
        job = client.submit(request)
        print(f"Harmony accepted job {job}; waiting for its GeoTIFF output...", flush=True)
        output_dir = settings.DATA_DIR / "nisar" / "harmony" / args.region_id
        output_dir.mkdir(parents=True, exist_ok=True)
        urls = list(client.result_urls(job, show_progress=True))
        if not urls:
            raise RuntimeError("NASA Harmony returned no files for the requested covariance terms.")
        futures = [client.download(url, directory=str(output_dir), overwrite=args.overwrite) for url in urls]
        for future in futures:
            print(Path(future.result()).resolve())
    except Exception as exc:
        print(f"NISAR Harmony extraction failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1

    print("Harmony output contains full-scene GCOV gamma-zero power and valid-sample mask layers, not an AOI clip or validated water/structure classification.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
