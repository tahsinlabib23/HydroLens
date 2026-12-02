"""Download and validate the official HydroRIVERS v1 Asia shapefile archive.

The caller must explicitly acknowledge the HydroSHEDS v1 license. This tool
does not accept legal terms on the caller's behalf.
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


SOURCE_PAGE = "https://www.hydrosheds.org/products/hydrorivers"
SOURCE_URL = "https://data.hydrosheds.org/file/HydroRIVERS/HydroRIVERS_v10_as_shp.zip"
LICENSE_URL = "https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf"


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
            raise ValueError(f"Unexpected HydroRIVERS archive entry count: {len(entries)}.")
        total_uncompressed = sum(item.file_size for item in entries)
        if total_uncompressed > 2_000_000_000:
            raise ValueError(f"Unexpected uncompressed archive size: {total_uncompressed} bytes.")
        unsafe = [item.filename for item in entries
                  if PurePosixPath(item.filename).is_absolute()
                  or ".." in PurePosixPath(item.filename).parts
                  or "\\" in item.filename]
        if unsafe:
            raise ValueError(f"Archive contains unsafe paths: {unsafe[:3]}.")
        corrupt = archive.testzip()
        if corrupt:
            raise ValueError(f"Archive CRC check failed at {corrupt}.")
        names = {item.filename.rsplit("/", 1)[-1] for item in entries}
        required = {
            "HydroRIVERS_v10_as.shp",
            "HydroRIVERS_v10_as.shx",
            "HydroRIVERS_v10_as.dbf",
            "HydroRIVERS_v10_as.prj",
            "HydroRIVERS_TechDoc_v10.pdf",
        }
        missing = sorted(required - names)
        if missing:
            raise ValueError(f"Archive is missing expected files: {missing}.")
        return {"bytes": actual_bytes, "uncompressed_bytes": total_uncompressed, "entries": len(entries)}


def download(destination: Path, license_accepted: bool, force: bool) -> dict[str, object]:
    if not license_accepted:
        raise ValueError("Review and accept the HydroSHEDS v1 license yourself, then pass --license-accepted.")
    destination.parent.mkdir(parents=True, exist_ok=True)
    metadata_path = destination.with_name("download_metadata.json")
    pending = destination.with_name(destination.name + ".pending")

    if not force and destination.is_file():
        # A verified archive may have been installed outside this downloader.
        # Reuse it when the builder's local source record matches its SHA-256.
        source_record = destination.parent / "pilots" / "source.json"
        try:
            recorded = json.loads(source_record.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            recorded = {}
        recorded_hash = recorded.get("source_archive_sha256")
        if recorded.get("source_url") == SOURCE_URL and recorded_hash:
            check = validate_archive(destination)
            actual_hash = sha256_file(destination)
            if actual_hash == recorded_hash:
                return {"status": "current", "path": str(destination), **check,
                        "sha256": actual_hash, "source_url": SOURCE_URL}

    with httpx.Client(timeout=httpx.Timeout(120, connect=30), follow_redirects=True,
                      headers={"User-Agent": "CanalWatchAI/0.1", "Accept": "application/zip"}) as client:
        try:
            head = client.head(SOURCE_URL)
        except httpx.HTTPError as exc:
            print(f"HEAD request unavailable ({type(exc).__name__}); trying the archive GET directly.", file=sys.stderr)
            head = None
        etag = head.headers.get("etag") if head and head.is_success else None
        last_modified = head.headers.get("last-modified") if head and head.is_success else None
        size_text = head.headers.get("content-length") if head and head.is_success else None
        expected_bytes = int(size_text) if size_text and size_text.isdigit() else None

        previous: dict[str, object] = {}
        try:
            previous = json.loads(metadata_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            pass
        if (not force and destination.is_file() and etag and last_modified
                and previous.get("etag") == etag and previous.get("last_modified") == last_modified):
            check = validate_archive(destination, expected_bytes)
            return {"status": "current", "path": str(destination), **check,
                    "sha256": sha256_file(destination), "etag": etag}

        transferred = 0
        with client.stream("GET", SOURCE_URL) as response:
            response.raise_for_status()
            response_bytes = response.headers.get("content-length")
            response_expected = int(response_bytes) if response_bytes and response_bytes.isdigit() else expected_bytes
            with pending.open("wb") as output:
                for chunk in response.iter_bytes(1024 * 1024):
                    if not chunk:
                        continue
                    output.write(chunk)
                    transferred += len(chunk)
                    if transferred % (16 * 1024 * 1024) < len(chunk):
                        print(f"Downloaded {transferred:,} bytes", flush=True)
        check = validate_archive(pending, response_expected)
        sha256 = sha256_file(pending)
        pending.replace(destination)

    downloaded_at = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    metadata = {
        "source_name": "HydroRIVERS v1.0 Asia shapefile",
        "source_page": SOURCE_PAGE,
        "source_url": SOURCE_URL,
        "downloaded_at": downloaded_at,
        "license": "HydroSHEDS v1 License Agreement (Appendix A); owner confirmed acceptance",
        "license_url": LICENSE_URL,
        "license_acceptance_confirmation_date": "2026-11-05",
        "etag": etag,
        "last_modified": last_modified,
        "sha256": sha256,
        **check,
    }
    metadata_pending = metadata_path.with_name(metadata_path.name + ".pending")
    metadata_pending.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    metadata_pending.replace(metadata_path)
    return {"status": "downloaded", "path": str(destination), **metadata}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--destination", type=Path,
                        default=DATA_DIR / "reference" / "hydrorivers" / "HydroRIVERS_v10_as_shp.zip")
    parser.add_argument("--license-accepted", action="store_true",
                        help="Acknowledge that the project owner has personally reviewed and accepted the HydroSHEDS v1 license.")
    parser.add_argument("--force", action="store_true", help="Download again even when ETag and Last-Modified are unchanged.")
    args = parser.parse_args()
    try:
        result = download(args.destination.expanduser().resolve(), args.license_accepted, args.force)
    except (httpx.HTTPError, OSError, ValueError, zipfile.BadZipFile) as exc:
        print(f"HydroRIVERS download failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
