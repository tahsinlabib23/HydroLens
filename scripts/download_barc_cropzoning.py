"""Download the public BARC crop-zoning tables used by the CharLife reference panel."""
from __future__ import annotations

import hashlib
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / ".data" / "reference" / "barc_cropzoning"
SOURCE_PAGE = "https://apps.barc.gov.bd/cropzoning/homes/downloads/2"
LICENSE_SOURCE = "https://apps.barc.gov.bd/index.html"
LICENSE_TEXT = "CC BY 4.0 (BARC states downloadable maps and datasets use CC BY 4.0 unless otherwise noted)"
ATTRIBUTION = "Bangladesh Agricultural Research Council (BARC), Crop Zoning Data; CC BY 4.0 unless otherwise noted."
FILES = {
    "Boro-zone.xls": "https://apps.barc.gov.bd/cropzoning/files/data/Boro-zone.xls",
    "Mustard-zone.xls": "https://apps.barc.gov.bd/cropzoning/files/data/Mustard-zone.xls",
    "Groundnut-zone.xls": "https://apps.barc.gov.bd/cropzoning/files/data/Groundnut-zone.xls",
}
OLE_SIGNATURE = bytes.fromhex("d0cf11e0a1b11ae1")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def valid_legacy_excel(path: Path) -> bool:
    try:
        with path.open("rb") as source:
            return source.read(8) == OLE_SIGNATURE and path.stat().st_size > 1024
    except OSError:
        return False


def download_file(name: str, url: str) -> Path:
    target = OUTPUT_DIR / name
    if valid_legacy_excel(target):
        print(f"Keeping verified {name} ({target.stat().st_size:,} bytes)")
        return target

    temporary = target.with_name(target.name + ".download")
    request = urllib.request.Request(url, headers={"User-Agent": "CanalWatchAI/0.1 (local data setup)"})
    try:
        with urllib.request.urlopen(request, timeout=90) as response, temporary.open("wb") as output:
            while chunk := response.read(1024 * 1024):
                output.write(chunk)
        if not valid_legacy_excel(temporary):
            raise ValueError(f"{name} is not a nonempty legacy Excel workbook")
        temporary.replace(target)
    except Exception:
        if temporary.exists():
            temporary.unlink()
        raise
    print(f"Downloaded {name} ({target.stat().st_size:,} bytes)")
    return target


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    records = {}
    for name, url in FILES.items():
        path = download_file(name, url)
        records[name] = {"url": url, "size_bytes": path.stat().st_size, "sha256": sha256(path)}

    manifest = {
        "dataset": "BARC Bangladesh crop zoning",
        "source_page": SOURCE_PAGE,
        "license_source": LICENSE_SOURCE,
        "license": LICENSE_TEXT,
        "attribution": ATTRIBUTION,
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        "published_vintage": None,
        "vintage_notice": "No publication vintage was stated on the linked workbook download page or in the workbook headers.",
        "files": records,
    }
    manifest_path = OUTPUT_DIR / "source.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote provenance to {manifest_path}")


if __name__ == "__main__":
    main()
