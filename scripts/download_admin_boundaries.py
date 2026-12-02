"""Download a free geoBoundaries ADM3 reference layer for Bangladesh.

This is administrative context only. It is not a mouza, parcel, cadastral, or
legally authoritative canal boundary dataset.
"""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from canalwatchai.settings import DATA_DIR  # noqa: E402


METADATA_URL = "https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM3/"
OUTPUT_DIR = DATA_DIR / "reference" / "admin_boundaries"
GEOJSON_PATH = OUTPUT_DIR / "bangladesh_adm3_simplified.geojson"
PROVENANCE_PATH = OUTPUT_DIR / "source.json"
MAX_DOWNLOAD_BYTES = 15_000_000
ALLOWED_HOSTS = {"github.com", "raw.githubusercontent.com"}


def main() -> int:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": "CanalWatchAI/0.4 (free Bangladesh administrative context)"}
    with httpx.Client(timeout=httpx.Timeout(20, read=90), follow_redirects=True, headers=headers) as client:
        response = client.get(METADATA_URL)
        response.raise_for_status()
        metadata = response.json()
        if metadata.get("boundaryISO") != "BGD" or metadata.get("boundaryType") != "ADM3":
            raise RuntimeError("geoBoundaries returned an unexpected country or boundary level.")
        download_url = metadata.get("simplifiedGeometryGeoJSON")
        parsed_url = urlparse(download_url or "")
        if parsed_url.scheme != "https" or parsed_url.hostname not in ALLOWED_HOSTS:
            raise RuntimeError("geoBoundaries returned a download URL outside the expected HTTPS hosts.")

        partial_path = GEOJSON_PATH.with_suffix(GEOJSON_PATH.suffix + ".part")
        total = 0
        digest = hashlib.sha256()
        with client.stream("GET", download_url) as download:
            download.raise_for_status()
            with partial_path.open("wb") as output:
                for chunk in download.iter_bytes(128 * 1024):
                    total += len(chunk)
                    if total > MAX_DOWNLOAD_BYTES:
                        raise RuntimeError(f"Download exceeded {MAX_DOWNLOAD_BYTES:,} bytes.")
                    digest.update(chunk)
                    output.write(chunk)

        try:
            collection = json.loads(partial_path.read_text(encoding="utf-8"))
            features = collection.get("features") if collection.get("type") == "FeatureCollection" else None
            expected_count = int(metadata.get("admUnitCount", 0))
            if not isinstance(features, list) or not features or len(features) != expected_count:
                raise RuntimeError("Downloaded GeoJSON has an unexpected feature count or format.")
            for feature in features:
                geometry = feature.get("geometry") or {}
                if geometry.get("type") not in {"Polygon", "MultiPolygon"}:
                    raise RuntimeError("Downloaded layer contains a non-polygon feature.")
                properties = feature.get("properties") or {}
                if not (properties.get("shapeName") or properties.get("shapeGroup")):
                    raise RuntimeError("Downloaded layer has a feature without an administrative label.")
        except Exception:
            partial_path.unlink(missing_ok=True)
            raise

        partial_path.replace(GEOJSON_PATH)
        provenance = {
            "provider": "geoBoundaries",
            "product": "gbOpen",
            "boundary_id": metadata.get("boundaryID"),
            "country_iso3": "BGD",
            "boundary_type": "ADM3",
            "boundary_canonical": metadata.get("boundaryCanonical"),
            "boundary_year_represented": metadata.get("boundaryYearRepresented"),
            "source_data_update_date": metadata.get("sourceDataUpdateDate"),
            "source": metadata.get("boundarySource"),
            "source_url": METADATA_URL,
            "download_url": download_url,
            "license": metadata.get("boundaryLicense"),
            "feature_count": len(features),
            "simplified_geometry": True,
            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
            "file": GEOJSON_PATH.name,
            "file_size_bytes": total,
            "sha256": digest.hexdigest(),
            "intended_use": "Regional administrative context and orientation only; not cadastral, parcel, mouza, or legal canal boundaries.",
            "attribution": "geoBoundaries (gbOpen), source BBS/OCHA ROAP, CC BY 3.0 IGO",
        }
        PROVENANCE_PATH.write_text(json.dumps(provenance, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Installed {len(features)} Bangladesh ADM3 polygons ({total:,} bytes) at {GEOJSON_PATH}")
    print(f"Boundary year: {provenance['boundary_year_represented']}; license: {provenance['license']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
