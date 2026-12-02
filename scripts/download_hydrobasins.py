"""Download and validate the official HydroBASINS Asia level-12 archive.

The owner must personally accept the HydroSHEDS v1 license first. This tool
records the owner's confirmation; it does not accept legal terms on their behalf.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

import httpx

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from canalwatchai.settings import DATA_DIR  # noqa: E402


SOURCE_PAGE = "https://www.hydrosheds.org/products/hydrobasins"
SOURCE_URL = "https://data.hydrosheds.org/file/hydrobasins/standard/hybas_as_lev12_v1c.zip"
LICENSE_URL = "https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf"
ARCHIVE_NAME = "hybas_as_lev12_v1c.zip"
REQUIRED_SUFFIXES = {".shp", ".shx", ".dbf", ".prj"}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_archive(path: Path, expected_bytes: int | None = None) -> dict[str, object]:
    actual_bytes = path.stat().st_size
    if expected_bytes is not None and actual_bytes != expected_bytes:
        raise ValueError(f"Downloaded {actual_bytes} bytes; source advertised {expected_bytes}.")
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        if not entries or len(entries) > 100:
            raise ValueError(f"Unexpected HydroBASINS archive entry count: {len(entries)}.")
        uncompressed_bytes = sum(item.file_size for item in entries)
        if uncompressed_bytes > 1_000_000_000:
            raise ValueError(f"Unexpected uncompressed archive size: {uncompressed_bytes} bytes.")
        unsafe = [item.filename for item in entries
                  if PurePosixPath(item.filename).is_absolute()
                  or ".." in PurePosixPath(item.filename).parts
                  or "\\" in item.filename]
        if unsafe:
            raise ValueError(f"Archive contains unsafe paths: {unsafe[:3]}.")
        corrupt = archive.testzip()
        if corrupt:
            raise ValueError(f"Archive CRC check failed at {corrupt}.")
        components = {
            PurePosixPath(item.filename).name.lower()
            for item in entries if PurePosixPath(item.filename).suffix.lower() in REQUIRED_SUFFIXES
        }
        missing = sorted(f"hybas_as_lev12_v1c{suffix}" for suffix in REQUIRED_SUFFIXES
                         if f"hybas_as_lev12_v1c{suffix}" not in components)
        if missing:
            raise ValueError(f"Archive is missing expected shapefile components: {missing}.")
        return {"bytes": actual_bytes, "uncompressed_bytes": uncompressed_bytes, "entries": len(entries)}


def download(destination: Path, license_accepted: bool, force: bool) -> dict[str, object]:
    if not license_accepted:
        raise ValueError("Review and accept the HydroSHEDS v1 license yourself, then pass --license-accepted.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    metadata_path = destination.with_name("download_metadata.json")
    pending = destination.with_name(destination.name + ".pending")

    if not force and destination.is_file():
        try:
            previous = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            previous = {}
        if previous.get("source_url") == SOURCE_URL and previous.get("sha256"):
            check = validate_archive(destination, previous.get("bytes"))
            actual_hash = sha256_file(destination)
            if actual_hash == previous["sha256"]:
                return {"status": "current", "path": str(destination), **check,
                        "sha256": actual_hash, "source_url": SOURCE_URL}

    with httpx.Client(timeout=httpx.Timeout(180, connect=30), follow_redirects=True,
                      headers={"User-Agent": "CanalWatchAI/0.1", "Accept": "application/zip"}) as client:
        head = client.head(SOURCE_URL)
        head.raise_for_status()
        size_text = head.headers.get("content-length")
        expected_bytes = int(size_text) if size_text and size_text.isdigit() else None
        transferred = 0
        with client.stream("GET", SOURCE_URL) as response:
            response.raise_for_status()
            response_size = response.headers.get("content-length")
            response_expected = int(response_size) if response_size and response_size.isdigit() else expected_bytes
            with pending.open("wb") as output:
                for chunk in response.iter_bytes(1024 * 1024):
                    if chunk:
                        output.write(chunk)
                        transferred += len(chunk)
                        if transferred % (16 * 1024 * 1024) < len(chunk):
                            print(f"Downloaded {transferred:,} bytes", flush=True)
        check = validate_archive(pending, response_expected)
        archive_sha256 = sha256_file(pending)
        pending.replace(destination)

    metadata = {
        "source_name": "HydroBASINS v1c Asia level 12, standard format",
        "source_page": SOURCE_PAGE,
        "source_url": SOURCE_URL,
        "downloaded_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "license": "HydroSHEDS v1 License Agreement (Appendix A); owner confirmed acceptance",
        "license_url": LICENSE_URL,
        "license_acceptance_confirmation_date": "2026-11-05",
        "sha256": archive_sha256,
        **check,
    }
    metadata_pending = metadata_path.with_name(metadata_path.name + ".pending")
    metadata_pending.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    metadata_pending.replace(metadata_path)
    return {"status": "downloaded", "path": str(destination), **metadata}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--license-accepted", action="store_true",
                        help="Owner confirms personal acceptance of the HydroSHEDS v1 license.")
    parser.add_argument("--force", action="store_true", help="Download and validate a fresh archive.")
    parser.add_argument("--destination", type=Path,
                        default=DATA_DIR / "reference" / "hydrobasins" / ARCHIVE_NAME)
    args = parser.parse_args()
    try:
        result = download(args.destination.expanduser().resolve(), args.license_accepted, args.force)
    except (OSError, ValueError, httpx.HTTPError, zipfile.BadZipFile) as exc:
        print(f"Could not download HydroBASINS: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
