#!/usr/bin/env python3
"""Verify the file hashes in a CanalWatchAI review ZIP without extracting it."""

from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
import re
import sys
import zipfile
import zlib
from pathlib import Path, PurePosixPath
from typing import Any


EXPECTED_ARTIFACTS = {"analysis.json", "analysis.geojson", "analysis.tif", "review.pdf"}
EXPECTED_ENTRIES = EXPECTED_ARTIFACTS | {"manifest.json", "README.txt"}
MAX_MANIFEST_BYTES = 1_000_000
MAX_README_BYTES = 100_000
MAX_BUNDLE_UNCOMPRESSED_BYTES = 1_000_000_000
SHA256_PATTERN = re.compile(r"^[0-9a-f]{64}$")


class BundleVerificationError(Exception):
    pass


def _read_manifest(bundle: zipfile.ZipFile, entries: dict[str, zipfile.ZipInfo]) -> dict[str, Any]:
    info = entries.get("manifest.json")
    if info is None:
        raise BundleVerificationError("manifest.json is missing.")
    if info.file_size > MAX_MANIFEST_BYTES:
        raise BundleVerificationError("manifest.json is unexpectedly large.")
    try:
        with bundle.open(info) as stream:
            manifest = json.load(stream)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, zipfile.BadZipFile) as exc:
        raise BundleVerificationError(f"manifest.json could not be read: {exc}") from exc
    if not isinstance(manifest, dict) or manifest.get("manifest_version") != 1:
        raise BundleVerificationError("Unsupported or malformed manifest version.")
    if not isinstance(manifest.get("artifacts"), list):
        raise BundleVerificationError("Manifest has no artifact list.")
    return manifest


def verify_bundle(path: Path, expected_zip_sha256: str | None = None) -> dict[str, Any]:
    if not path.is_file():
        raise BundleVerificationError(f"Bundle file does not exist: {path}")
    if not zipfile.is_zipfile(path):
        raise BundleVerificationError("Input is not a readable ZIP archive.")

    try:
        with zipfile.ZipFile(path, "r") as bundle:
            infos = bundle.infolist()
            names = [info.filename for info in infos]
            duplicates = sorted(name for name, count in Counter(names).items() if count > 1)
            if duplicates:
                raise BundleVerificationError(f"ZIP contains duplicate entry names: {', '.join(duplicates)}")
            unexpected = sorted(set(names) - EXPECTED_ENTRIES)
            missing = sorted(EXPECTED_ENTRIES - set(names))
            if unexpected or missing:
                details = []
                if missing:
                    details.append(f"missing entries: {', '.join(missing)}")
                if unexpected:
                    details.append(f"unexpected entries: {', '.join(unexpected)}")
                raise BundleVerificationError("ZIP layout mismatch (" + "; ".join(details) + ").")
            total_uncompressed = sum(info.file_size for info in infos)
            if total_uncompressed > MAX_BUNDLE_UNCOMPRESSED_BYTES:
                raise BundleVerificationError("ZIP expands beyond the 1 GB verification limit.")
            entries = {info.filename: info for info in infos}
            manifest = _read_manifest(bundle, entries)
            readme_info = entries["README.txt"]
            if readme_info.file_size > MAX_README_BYTES:
                raise BundleVerificationError("README.txt is unexpectedly large.")
            try:
                with bundle.open(readme_info) as readme_stream:
                    readme_stream.read(MAX_README_BYTES + 1).decode("utf-8")
            except UnicodeDecodeError as exc:
                raise BundleVerificationError("README.txt is not valid UTF-8.") from exc

            listed: dict[str, dict[str, Any]] = {}
            for artifact in manifest["artifacts"]:
                if not isinstance(artifact, dict):
                    raise BundleVerificationError("Manifest contains a malformed artifact record.")
                name = artifact.get("path")
                if not isinstance(name, str):
                    raise BundleVerificationError("Manifest artifact path must be text.")
                candidate = PurePosixPath(name)
                if (candidate.is_absolute() or candidate.parts != (name,)
                        or "\\" in name or name in {".", ".."}):
                    raise BundleVerificationError(f"Unsafe artifact path in manifest: {name!r}")
                if name not in EXPECTED_ARTIFACTS:
                    raise BundleVerificationError(f"Unexpected manifest artifact: {name}")
                if name in listed:
                    raise BundleVerificationError(f"Duplicate manifest artifact: {name}")
                if not isinstance(artifact.get("size_bytes"), int) or artifact["size_bytes"] < 0:
                    raise BundleVerificationError(f"Invalid byte size for {name}.")
                digest = artifact.get("sha256")
                if not isinstance(digest, str) or not SHA256_PATTERN.fullmatch(digest):
                    raise BundleVerificationError(f"Invalid SHA-256 value for {name}.")
                listed[name] = artifact

            if set(listed) != EXPECTED_ARTIFACTS:
                missing_artifacts = sorted(EXPECTED_ARTIFACTS - set(listed))
                raise BundleVerificationError(
                    "Manifest artifact list is incomplete: " + ", ".join(missing_artifacts)
                )

            verified = []
            for name in sorted(EXPECTED_ARTIFACTS):
                info = entries[name]
                expected = listed[name]
                if info.file_size != expected["size_bytes"]:
                    raise BundleVerificationError(
                        f"{name}: ZIP size {info.file_size} differs from manifest size {expected['size_bytes']}."
                    )
                digest = hashlib.sha256()
                byte_count = 0
                with bundle.open(info) as stream:
                    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                        byte_count += len(chunk)
                        digest.update(chunk)
                actual = digest.hexdigest()
                if byte_count != expected["size_bytes"]:
                    raise BundleVerificationError(
                        f"{name}: read {byte_count} bytes, expected {expected['size_bytes']}."
                    )
                if actual != expected["sha256"]:
                    raise BundleVerificationError(f"{name}: SHA-256 does not match the manifest.")
                verified.append({"path": name, "size_bytes": byte_count, "sha256": actual})

            integrity_scope = manifest.get("integrity_scope")
            if not isinstance(integrity_scope, str) or not integrity_scope.strip():
                raise BundleVerificationError("Manifest has no integrity-scope disclaimer.")
            zip_digest = hashlib.sha256()
            with path.open("rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    zip_digest.update(chunk)
            actual_zip_sha256 = zip_digest.hexdigest()
            if expected_zip_sha256 and actual_zip_sha256 != expected_zip_sha256.lower():
                raise BundleVerificationError("Whole-ZIP SHA-256 does not match the expected value.")
            return {
                "analysis_id": manifest.get("analysis_id"),
                "region": manifest.get("region"),
                "verified_artifacts": verified,
                "integrity_scope": integrity_scope,
                "zip_sha256": actual_zip_sha256,
            }
    except (zipfile.BadZipFile, RuntimeError, EOFError, zlib.error) as exc:
        raise BundleVerificationError(f"ZIP archive could not be verified: {exc}") from exc


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path, help="Path to a downloaded review-bundle.zip")
    parser.add_argument(
        "--expected-zip-sha256",
        help="Optional trusted digest copied from the X-Content-SHA256 response header.",
    )
    args = parser.parse_args()
    if args.expected_zip_sha256 and not SHA256_PATTERN.fullmatch(args.expected_zip_sha256.lower()):
        parser.error("--expected-zip-sha256 must contain exactly 64 hexadecimal characters")
    try:
        report = verify_bundle(args.bundle, args.expected_zip_sha256)
    except (BundleVerificationError, OSError) as exc:
        print(f"Verification failed: {exc}", file=sys.stderr)
        return 1
    print(f"Verified review bundle for analysis {report['analysis_id']} ({len(report['verified_artifacts'])} artifacts).")
    for artifact in report["verified_artifacts"]:
        print(f"  OK  {artifact['path']} · {artifact['size_bytes']:,} bytes · SHA-256 {artifact['sha256']}")
    print(f"ZIP SHA-256: {report['zip_sha256']}")
    print(f"Scope: {report['integrity_scope']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
