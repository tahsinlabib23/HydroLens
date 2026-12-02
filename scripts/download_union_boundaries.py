"""Download free geoBoundaries ADM4 context and retain pilot-intersecting areas.

ADM4 here represents Union Councils / Municipal Corporations / City Corporations.
The geometries are simplified administrative reference only, not cadastral or
legal boundaries. The script preserves source attribution and hashes the full
source file while storing only features that intersect configured pilot boxes.
"""
from __future__ import annotations

import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import httpx
from shapely.geometry import box, shape

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai.settings import DATA_DIR, REGIONS  # noqa: E402


METADATA_URL = "https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM4/"
OUTPUT_DIR = DATA_DIR / "reference" / "admin_boundaries"
OUTPUT_PATH = OUTPUT_DIR / "bangladesh_adm4_pilots.geojson"
PROVENANCE_PATH = OUTPUT_DIR / "source_adm4.json"
MAX_DOWNLOAD_BYTES = 400_000_000
ALLOWED_DOWNLOAD_HOSTS = {"github.com", "raw.githubusercontent.com"}
ATTRIBUTION = "geoBoundaries (gbOpen), source BBS/OCHA ROAP, CC BY 3.0 IGO"


def main() -> int:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    source_temp = OUTPUT_DIR / "bangladesh_adm4_source.part.geojson"
    output_temp = OUTPUT_PATH.with_suffix(".geojson.part")
    provenance_temp = PROVENANCE_PATH.with_suffix(".json.part")
    headers = {"User-Agent": "CanalWatchAI/0.4 (free Bangladesh administrative context)"}
    try:
        with httpx.Client(timeout=httpx.Timeout(30, read=180), follow_redirects=True,
                          headers=headers) as client:
            metadata_response = client.get(METADATA_URL)
            metadata_response.raise_for_status()
            metadata = metadata_response.json()
            if metadata.get("boundaryISO") != "BGD" or metadata.get("boundaryType") != "ADM4":
                raise RuntimeError("geoBoundaries returned an unexpected country or boundary level.")
            download_url = metadata.get("simplifiedGeometryGeoJSON")
            parsed_url = urlparse(download_url or "")
            if parsed_url.scheme != "https" or parsed_url.hostname not in ALLOWED_DOWNLOAD_HOSTS:
                raise RuntimeError("geoBoundaries returned a download URL outside the expected HTTPS hosts.")

            total = 0
            digest = hashlib.sha256()
            with client.stream("GET", download_url) as download:
                download.raise_for_status()
                with source_temp.open("wb") as output:
                    for chunk in download.iter_bytes(128 * 1024):
                        total += len(chunk)
                        if total > MAX_DOWNLOAD_BYTES:
                            raise RuntimeError(f"Download exceeded {MAX_DOWNLOAD_BYTES:,} bytes.")
                        digest.update(chunk)
                        output.write(chunk)

        with source_temp.open("r", encoding="utf-8") as source:
            collection = json.load(source)
        features = collection.get("features") if collection.get("type") == "FeatureCollection" else None
        expected_count = int(metadata.get("admUnitCount", 0))
        if not isinstance(features, list) or not features or len(features) != expected_count:
            raise RuntimeError("Downloaded ADM4 GeoJSON has an unexpected feature count or format.")

        pilot_boxes = {
            region_id: box(*region["bbox"])
            for region_id, region in REGIONS.items()
        }
        matched: list[dict] = []
        counts = {region_id: 0 for region_id in pilot_boxes}
        skipped_geometry = 0
        for feature in features:
            geometry_json = feature.get("geometry") or {}
            if geometry_json.get("type") not in {"Polygon", "MultiPolygon"}:
                skipped_geometry += 1
                continue
            try:
                geometry = shape(geometry_json)
                region_ids = [region_id for region_id, bounds in pilot_boxes.items()
                              if geometry.intersects(bounds)]
            except Exception:
                skipped_geometry += 1
                continue
            if not region_ids:
                continue
            properties = feature.get("properties")
            if not isinstance(properties, dict) or not properties.get("shapeName"):
                skipped_geometry += 1
                continue
            derived = dict(feature)
            derived["properties"] = {**properties, "_canalwatch_pilot_regions": region_ids}
            matched.append(derived)
            for region_id in region_ids:
                counts[region_id] += 1

        if not matched:
            raise RuntimeError("No named ADM4 administrative areas intersect the configured pilot boxes.")

        pilot_collection = {
            "type": "FeatureCollection",
            "name": "Bangladesh geoBoundaries ADM4 pilot context",
            "features": matched,
        }
        with output_temp.open("w", encoding="utf-8", newline="\n") as output:
            json.dump(pilot_collection, output, ensure_ascii=False, separators=(",", ":"))
            output.write("\n")
        clipped_bytes = output_temp.stat().st_size
        clipped_hash = hashlib.sha256(output_temp.read_bytes()).hexdigest()
        provenance = {
            "provider": "geoBoundaries",
            "product": "gbOpen",
            "country_iso3": "BGD",
            "boundary_type": "ADM4",
            "boundary_id": metadata.get("boundaryID"),
            "boundary_canonical": metadata.get("boundaryCanonical"),
            "boundary_year_represented": metadata.get("boundaryYearRepresented"),
            "source_data_update_date": metadata.get("sourceDataUpdateDate"),
            "source": metadata.get("boundarySource"),
            "source_url": METADATA_URL,
            "download_url": download_url,
            "source_data_url": metadata.get("boundarySourceURL"),
            "license": metadata.get("boundaryLicense"),
            "attribution": ATTRIBUTION,
            "full_source_feature_count": len(features),
            "full_source_size_bytes": total,
            "full_source_sha256": digest.hexdigest(),
            "pilot_feature_counts": counts,
            "skipped_invalid_or_unlabeled_features": skipped_geometry,
            "stored_file": OUTPUT_PATH.name,
            "stored_file_size_bytes": clipped_bytes,
            "stored_file_sha256": clipped_hash,
            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
            "intended_use": "Administrative orientation only. Names and boundaries require local confirmation; not union jurisdiction certification, cadastral, parcel, mouza, canal, or legal geometry.",
        }
        with provenance_temp.open("w", encoding="utf-8", newline="\n") as output:
            json.dump(provenance, output, ensure_ascii=False, indent=2)
            output.write("\n")
        output_temp.replace(OUTPUT_PATH)
        provenance_temp.replace(PROVENANCE_PATH)
        size_mb = total / (1024 * 1024)
        print(f"Installed {len(matched)} named Bangladesh ADM4 context polygons across "
              f"{sum(count > 0 for count in counts.values())}/{len(counts)} pilots.")
        print(f"Source: {metadata.get('boundaryCanonical')} · {metadata.get('boundaryYearRepresented')} · "
              f"{metadata.get('boundaryLicense')} · {size_mb:.1f} MiB.")
        print(f"Per-pilot feature counts: {json.dumps(counts, ensure_ascii=False, sort_keys=True)}")
        print(f"Saved {OUTPUT_PATH}")
        return 0
    finally:
        source_temp.unlink(missing_ok=True)
        output_temp.unlink(missing_ok=True)
        provenance_temp.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())
