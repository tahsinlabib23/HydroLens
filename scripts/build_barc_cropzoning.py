"""Extract selected BARC crop-zoning rows into a compact reference-only JSON file."""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / ".data" / "reference" / "barc_cropzoning"

try:
    import xlrd
except ImportError:
    # Keep the optional parser with the local download for one-off offline builds.
    sys.path.insert(0, str(DATA_DIR / ".vendor"))
    import xlrd


PRODUCTS = {
    "Boro-zone.xls": {"crop": "Rice Boro", "zone_column": "Boro Zone", "reference_crop_id": 3},
    "Mustard-zone.xls": {"crop": "Mustard", "zone_column": "Mustard Zone", "reference_crop_id": 9},
    "Groundnut-zone.xls": {"crop": "Groundnut", "zone_column": "Ground nut Zone", "reference_crop_id": 8},
}
PILOT_UNITS = {
    "sariakandi": {"district_key": "BOGRA", "upazila_key": "SHARIAKANDI",
                   "district": "Bogura", "upazila": "Sariakandi"},
    "kazipur": {"district_key": "SIRAJGANJ", "upazila_key": "KAZIPUR",
                "district": "Sirajganj", "upazila": "Kazipur"},
}
CLASS_COLUMNS = {
    "very_suitable_ha": "Very Suitable",
    "suitable_ha": "Suitable",
    "moderately_suitable_ha": "Moderately Suitable",
    "marginally_suitable_ha": "Marginally Suitable",
    "not_suitable_ha": "Not Suitable",
}
SOURCE_PAGE = "https://apps.barc.gov.bd/cropzoning/homes/downloads/2"
LICENSE_SOURCE = "https://apps.barc.gov.bd/index.html"
LICENSE = "CC BY 4.0 unless otherwise noted (BARC general downloadable-data notice)"
ATTRIBUTION = "Bangladesh Agricultural Research Council (BARC), Crop Zoning Data; CC BY 4.0 unless otherwise noted."


def _read_table(path: Path, zone_column: str) -> list[dict[str, Any]]:
    workbook = xlrd.open_workbook(str(path), on_demand=True)
    if workbook.sheet_names() != ["Zone-En"]:
        raise ValueError(f"Unexpected workbook sheets in {path.name}: {workbook.sheet_names()}")
    sheet = workbook.sheet_by_index(0)
    headers = [str(value).strip() for value in sheet.row_values(0)]
    expected = ["District Name", "Upazila Name", *CLASS_COLUMNS.values(), "Total Area", zone_column]
    if headers != expected:
        raise ValueError(f"Unexpected header row in {path.name}: {headers}")
    rows = []
    for index in range(1, sheet.nrows):
        values = sheet.row_values(index)
        if len(values) != len(headers):
            raise ValueError(f"Unexpected row width at {path.name}:{index + 1}")
        record = dict(zip(headers, values))
        if not str(record["District Name"]).strip() or not str(record["Upazila Name"]).strip():
            raise ValueError(f"Missing administrative name at {path.name}:{index + 1}")
        rows.append(record)
    return rows


def _area(value: Any, where: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Non-numeric area at {where}") from exc
    if number < 0:
        raise ValueError(f"Negative area at {where}")
    return round(number, 2)


def main() -> None:
    provenance_path = DATA_DIR / "source.json"
    if not provenance_path.is_file():
        raise SystemExit("BARC provenance is missing. Run scripts/download_barc_cropzoning.py first.")
    provenance = json.loads(provenance_path.read_text(encoding="utf-8"))

    output_records: list[dict[str, Any]] = []
    source_files = {}
    for filename, product in PRODUCTS.items():
        path = DATA_DIR / filename
        if not path.is_file():
            raise SystemExit(f"Required BARC table is missing: {path}; run scripts/download_barc_cropzoning.py first.")
        source = provenance.get("files", {}).get(filename)
        if not source or source.get("sha256") is None:
            raise ValueError(f"No hash recorded for {filename} in source.json")
        source_files[filename] = source
        rows = _read_table(path, product["zone_column"])
        for region_id, unit in PILOT_UNITS.items():
            matches = [row for row in rows
                       if str(row["District Name"]).strip().upper() == unit["district_key"]
                       and str(row["Upazila Name"]).strip().upper() == unit["upazila_key"]]
            if len(matches) != 1:
                raise ValueError(f"Expected one {unit['upazila']} row in {filename}, found {len(matches)}")
            row = matches[0]
            area_classes = {
                key: _area(row[column], f"{filename}:{unit['upazila']}:{column}")
                for key, column in CLASS_COLUMNS.items()
            }
            total_area = _area(row["Total Area"], f"{filename}:{unit['upazila']}:Total Area")
            class_total = sum(area_classes.values())
            if abs(class_total - total_area) > max(0.1, total_area * 0.0001):
                raise ValueError(f"Suitability area classes do not reconcile to Total Area for {unit['upazila']} in {filename}")
            zone_code_value = float(row[product["zone_column"]])
            if not zone_code_value.is_integer():
                raise ValueError(f"Unexpected non-integer zone code for {unit['upazila']} in {filename}")
            output_records.append({
                "region_id": region_id,
                "district": unit["district"],
                "upazila": unit["upazila"],
                "crop": product["crop"],
                "zone_code": int(zone_code_value),
                "area_unit": "hectares, following BARC's district zonal-information pages",
                "barc_classified_total_area_ha": total_area,
                "area_classes_ha": area_classes,
                "source_file": filename,
                "source_url": source["url"],
                "district_page_url": (
                    f"https://apps.barc.gov.bd/cropzoning/homes/zonalDistrict/"
                    f"{product['reference_crop_id']}/{'30' if region_id == 'sariakandi' else '44'}"
                ),
            })

    result = {
        "dataset": "Selected BARC upazila crop-zoning rows",
        "source_page": SOURCE_PAGE,
        "license_source": LICENSE_SOURCE,
        "license": LICENSE,
        "attribution": ATTRIBUTION,
        "published_vintage": provenance.get("published_vintage"),
        "vintage_notice": provenance.get("vintage_notice"),
        "retrieved_at_utc": provenance.get("retrieved_at_utc"),
        "built_at_utc": datetime.now(timezone.utc).isoformat(),
        "source_files": source_files,
        "status": "reference_only",
        "scope_notice": (
            "BARC rows summarize broad upazila-level crop suitability areas. They have no parcel, char, or field geometry, "
            "the workbook vintage is not stated, and they are not a current planting calendar, erosion-safe window, "
            "field measurement, model input, or crop recommendation."
        ),
        "records": output_records,
    }
    output_path = DATA_DIR / "upazila_crop_zones.json"
    output_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Built {len(output_records)} reference rows at {output_path}")
    for row in output_records:
        print(f"{row['region_id']} · {row['crop']} · zone {row['zone_code']} · {row['barc_classified_total_area_ha']:.2f} ha")


if __name__ == "__main__":
    main()
