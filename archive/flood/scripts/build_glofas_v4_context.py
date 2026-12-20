from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from netCDF4 import Dataset


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / ".data" / "reference" / "glofas"
PACKET = ROOT / "artifacts" / "glofas-cell-review-2026-11-06"
CELL_REVIEW = PACKET / "glofas-cells.geojson"
NETWORK_OUTPUT = PACKET / "glofas-v4-network.geojson"
UPAREA_FILE = DATA / "uparea_glofas_v4_0.nc"
LDD_FILE = DATA / "ldd_glofas_v4_0.nc"

CELL_SIZE = 0.05
NETWORK_MIN_UPAREA_KM2 = 10_000
EXTENT = {"south": 24.55, "north": 25.15, "west": 89.35, "east": 90.05}


def nearest_index(values: np.ndarray, target: float) -> int:
    index = int(np.abs(values - target).argmin())
    if abs(float(values[index]) - target) > CELL_SIZE / 2:
        raise ValueError(f"Coordinate {target} is outside the GloFAS v4 grid tolerance.")
    return index


def main() -> None:
    for path in (CELL_REVIEW, UPAREA_FILE, LDD_FILE):
        if not path.is_file():
            raise FileNotFoundError(f"Required review input is missing: {path}")

    review = json.loads(CELL_REVIEW.read_text(encoding="utf-8"))
    with Dataset(UPAREA_FILE) as uparea_ds, Dataset(LDD_FILE) as ldd_ds:
        latitudes = np.asarray(uparea_ds.variables["latitude"][:], dtype=float)
        longitudes = np.asarray(uparea_ds.variables["longitude"][:], dtype=float)
        uparea = uparea_ds.variables["uparea"]
        ldd = ldd_ds.variables["ldd"]

        # Attach the official v4.0 grid values to the cells returned for the
        # Open-Meteo samples. These attributes are diagnostics, not validation.
        for feature in review["features"]:
            properties = feature["properties"]
            if properties.get("feature_role") != "openmeteo_selected_glofas_cell":
                continue
            longitude, latitude = feature["geometry"]["coordinates"]
            row = nearest_index(latitudes, latitude)
            column = nearest_index(longitudes, longitude)
            grid_latitude = float(latitudes[row])
            grid_longitude = float(longitudes[column])
            area_km2 = float(uparea[row, column]) / 1_000_000
            properties.update(
                {
                    "cems_v4_0_grid_center_latitude": round(grid_latitude, 5),
                    "cems_v4_0_grid_center_longitude": round(grid_longitude, 5),
                    "cems_v4_0_upstream_area_km2": round(area_km2, 1),
                    "cems_v4_0_ldd_code": int(ldd[row, column]),
                    "cems_v4_0_context_notice": (
                        "Official CEMS v4.0 auxiliary-grid match by nearest cell center; "
                        "not proof that Open-Meteo used this exact grid/version or river."
                    ),
                }
            )

        CELL_REVIEW.write_text(
            json.dumps(review, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )

        row_indexes = np.flatnonzero(
            (latitudes >= EXTENT["south"]) & (latitudes <= EXTENT["north"])
        )
        column_indexes = np.flatnonzero(
            (longitudes >= EXTENT["west"]) & (longitudes <= EXTENT["east"])
        )
        features = []
        for row in row_indexes:
            for column in column_indexes:
                area_km2 = float(uparea[row, column]) / 1_000_000
                if not np.isfinite(area_km2) or area_km2 < NETWORK_MIN_UPAREA_KM2:
                    continue
                latitude = float(latitudes[row])
                longitude = float(longitudes[column])
                half = CELL_SIZE / 2
                features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [[
                                [longitude - half, latitude - half],
                                [longitude + half, latitude - half],
                                [longitude + half, latitude + half],
                                [longitude - half, latitude + half],
                                [longitude - half, latitude - half],
                            ]],
                        },
                        "properties": {
                            "feature_role": "cems_glofas_v4_0_major_basin_cell",
                            "grid_center_latitude": round(latitude, 5),
                            "grid_center_longitude": round(longitude, 5),
                            "upstream_area_km2": round(area_km2, 1),
                            "ldd_code": int(ldd[row, column]),
                            "network_display_threshold_km2": NETWORK_MIN_UPAREA_KM2,
                            "model_version": "CEMS GloFAS v4.0 auxiliary grid",
                            "interpretation": (
                                "Large-basin river-grid context only; not a forecast, "
                                "gauge observation, cell identity validation, or warning."
                            ),
                        },
                    }
                )

    collection = {
        "type": "FeatureCollection",
        "name": "CEMS GloFAS v4.0 Jamuna upstream-area context",
        "metadata": {
            "source": "Copernicus Emergency Management Service / ECMWF",
            "source_page": "https://confluence.ecmwf.int/spaces/CEMS/pages/242067380/Auxiliary+Data",
            "model_version": "GloFAS v4.0 auxiliary grid",
            "grid_resolution_degrees": CELL_SIZE,
            "display_threshold_upstream_area_km2": NETWORK_MIN_UPAREA_KM2,
            "extent": EXTENT,
            "attribution": "Generated using Copernicus Emergency Management Service information 2026",
            "limitations": [
                "This is static auxiliary grid context; no CEMS forecast has been downloaded.",
                "Open-Meteo does not disclose exact grid-cell or sub-version identifiers.",
                "Grid proximity and upstream area do not validate discharge or establish a warning.",
                "The grid is too coarse for urban canals and small drainage areas.",
            ],
        },
        "features": features,
    }
    NETWORK_OUTPUT.write_text(
        json.dumps(collection, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(
        f"Updated {CELL_REVIEW.relative_to(ROOT)} with CEMS cell context; "
        f"wrote {len(features)} v4.0 major-basin cells to {NETWORK_OUTPUT.relative_to(ROOT)}."
    )


if __name__ == "__main__":
    main()
