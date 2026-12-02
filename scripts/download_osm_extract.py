#!/usr/bin/env python3
"""Download the current Geofabrik Bangladesh OSM extract safely."""

from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx


ROOT = Path(__file__).resolve().parents[1]
LOCAL_OSM_PACKAGES = ROOT / ".data" / "python"
if LOCAL_OSM_PACKAGES.is_dir() and str(LOCAL_OSM_PACKAGES) not in sys.path:
    sys.path.insert(0, str(LOCAL_OSM_PACKAGES))

try:
    import osmium
except ImportError as exc:
    raise SystemExit(
        "The OSM PBF validator is not installed. Run: "
        "python -m pip install -r requirements-osm.txt --target .data/python"
    ) from exc


SOURCE_URL = "https://download.geofabrik.de/asia/bangladesh-latest.osm.pbf"
SOURCE_PAGE = "https://download.geofabrik.de/asia/bangladesh.html"
LICENSE = "Open Database License (ODbL) 1.0"
ATTRIBUTION = "© OpenStreetMap contributors"
DESTINATION = ROOT / ".data" / "reference" / "osm" / "bangladesh-latest.osm.pbf"
MANIFEST = DESTINATION.with_suffix(".pbf.json")
PARTIAL = DESTINATION.with_name(f"{DESTINATION.stem}.pending.pbf")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_manifest() -> dict[str, Any]:
    try:
        value = json.loads(MANIFEST.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def pbf_replication_timestamp(path: Path) -> str | None:
    reader = osmium.io.Reader(str(path))
    try:
        return reader.header().get("osmosis_replication_timestamp")
    finally:
        reader.close()


def atomic_write_manifest(value: dict[str, Any]) -> None:
    temporary = MANIFEST.with_suffix(MANIFEST.suffix + ".part")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, MANIFEST)


def verified_local(manifest: dict[str, Any]) -> bool:
    if not DESTINATION.is_file() or not isinstance(manifest.get("sha256"), str):
        return False
    try:
        return (
            DESTINATION.stat().st_size == manifest.get("size_bytes")
            and sha256_file(DESTINATION) == manifest["sha256"]
        )
    except OSError:
        return False


def main() -> int:
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    manifest = read_manifest()
    local_valid = verified_local(manifest)

    with httpx.Client(timeout=httpx.Timeout(90.0, connect=30.0), follow_redirects=True) as client:
        head = client.head(SOURCE_URL)
        head.raise_for_status()
        remote_size = int(head.headers.get("content-length", "0")) or None
        remote_etag = head.headers.get("etag")
        remote_modified = head.headers.get("last-modified")

        same_version = local_valid and remote_size == DESTINATION.stat().st_size
        if remote_etag:
            same_version = same_version and remote_etag == manifest.get("etag")
        elif remote_modified:
            same_version = same_version and remote_modified == manifest.get("last_modified")
        else:
            same_version = False
        if same_version:
            print(
                f"OSM extract is current: {DESTINATION.stat().st_size:,} bytes; "
                f"SHA-256 {manifest['sha256']}"
            )
            return 0

        request_headers: dict[str, str] = {}
        if local_valid:
            if remote_etag and manifest.get("etag"):
                request_headers["If-None-Match"] = str(manifest["etag"])
            elif manifest.get("last_modified"):
                request_headers["If-Modified-Since"] = str(manifest["last_modified"])

        try:
            with client.stream("GET", SOURCE_URL, headers=request_headers) as response:
                if response.status_code == 304 and local_valid:
                    print(
                        f"OSM extract is unchanged: {DESTINATION.stat().st_size:,} bytes; "
                        f"SHA-256 {manifest['sha256']}"
                    )
                    return 0
                response.raise_for_status()
                expected_size = int(response.headers.get("content-length", "0")) or remote_size
                byte_count = 0
                report_at = 32 * 1024 * 1024
                with PARTIAL.open("wb") as output:
                    for chunk in response.iter_bytes(chunk_size=1024 * 1024):
                        if chunk:
                            output.write(chunk)
                            byte_count += len(chunk)
                            if byte_count >= report_at:
                                total = f" / {expected_size:,} bytes" if expected_size else " bytes"
                                print(f"Downloaded {byte_count:,}{total}…", flush=True)
                                report_at = ((byte_count // (32 * 1024 * 1024)) + 1) * (32 * 1024 * 1024)
                if byte_count == 0 or (expected_size and byte_count != expected_size):
                    raise RuntimeError(
                        f"Incomplete OSM download: received {byte_count:,} bytes, "
                        f"expected {expected_size or 'an unknown amount'}."
                    )
                replication_timestamp = pbf_replication_timestamp(PARTIAL)
                digest = sha256_file(PARTIAL)
                downloaded_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
                os.replace(PARTIAL, DESTINATION)
                atomic_write_manifest({
                    "source_name": "OpenStreetMap contributors via Geofabrik Bangladesh extract",
                    "source_url": SOURCE_URL,
                    "source_page": SOURCE_PAGE,
                    "source_license": LICENSE,
                    "source_attribution": ATTRIBUTION,
                    "last_modified": response.headers.get("last-modified", remote_modified),
                    "etag": response.headers.get("etag", remote_etag),
                    "osmosis_replication_timestamp": replication_timestamp,
                    "downloaded_at_utc": downloaded_at,
                    "filename": DESTINATION.name,
                    "size_bytes": byte_count,
                    "sha256": digest,
                })
                print(f"Downloaded and validated {byte_count:,} bytes to {DESTINATION}")
                print(f"OSM replication timestamp: {replication_timestamp or 'not present'}")
                print(f"SHA-256: {digest}")
                print(f"Manifest: {MANIFEST}")
                return 0
        except BaseException:
            PARTIAL.unlink(missing_ok=True)
            raise


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (httpx.HTTPError, OSError, RuntimeError) as exc:
        print(f"OSM extract refresh failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
