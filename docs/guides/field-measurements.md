# Soil and hydrology measurements

This workflow stores existing, authorized measurements for the Bangladesh pilot areas. It does not collect new measurements, order laboratory work, obtain paid records, or connect these measurements to CanalWatchAI classifications, validation metrics, forecasts, or crop advice.

## Use only records already available to you

Use observations you or your organization already collected, or records you are authorized to reuse and display. If access, a download, or a license requires payment, stop; paid data orders are outside this project. Do not invent values to fill the template. The empty template contains no measurements.

For soil, keep the original lab or instrument method, units, sample ID (if one exists), sampling depth, collection time, and location. For water level, record the gauge/reference datum as supplied by the source. For rainfall, record the accumulation duration. Do not convert units unless the conversion is documented and the original unit remains available in your source record.

## GeoJSON format

In the dashboard, open **Field observations → Reviewer tools → Soil and hydrology measurements** and download the selected pilot's empty template. Add one GeoJSON `Feature` per measurement to its `features` array. Use WGS84 longitude, latitude (EPSG:4326), an ISO 8601 time with an explicit timezone, and the exact unit listed below.

Allowed types and exact units:

| `measurement_type` | `unit` | Accepted value range | Extra required fields |
| --- | --- | --- | --- |
| `soil_moisture_vwc_pct` | `% v/v` | 0–100 | `depth_cm` |
| `soil_ph` | `pH` | 0–14 | `depth_cm` |
| `soil_ec` | `dS/m` | 0–1,000 | `depth_cm` |
| `soil_organic_carbon` | `g/kg` | 0–1,000 | `depth_cm` |
| `soil_clay` | `% dry mass` | 0–100 | `depth_cm` |
| `soil_sand` | `% dry mass` | 0–100 | `depth_cm` |
| `water_level` | `m` | −100 to 100 | `datum` |
| `discharge` | `m3/s` | 0–100,000 | — |
| `flow_velocity` | `m/s` | 0–30 | — |
| `rainfall` | `mm` | 0–5,000 | `duration_minutes` |

Soil `depth_cm` must be 0–200 cm. Rainfall `duration_minutes` must be 1–44,640 minutes.

Every feature requires numeric `value`, timezone-aware `observed_at`, `method`, and a short `source` code (or collection metadata `source`). Optional properties are `instrument`, `sample_id` (soil only), `station_id`, `note`, and the type-specific fields above. Do not include names, phone numbers, household details, or other personal information in identifiers or notes.

Example shape (illustrative values only; do not import it as a real observation):

```json
{
  "type": "FeatureCollection",
  "metadata": {"region_id": "sariakandi", "source": "your_source_code"},
  "features": [{
    "type": "Feature",
    "geometry": {"type": "Point", "coordinates": [89.0, 24.9]},
    "properties": {
      "measurement_type": "soil_ph",
      "value": 6.8,
      "unit": "pH",
      "observed_at": "2025-06-15T09:30:00+06:00",
      "method": "method recorded in original lab report",
      "source": "your_source_code",
      "depth_cm": 10
    }
  }]
}
```

The importer accepts up to 20,000 Point features per collection and the dashboard limits a file to 10 MB. Features are associated with the selected pilot for organization; upstream gauge coordinates may lie outside its approximate map envelope. The importer checks globally valid coordinates and required fields, but it cannot independently confirm source permission, coordinate accuracy, instrument calibration, lab quality, or gauge connectivity.

## Import and review

1. Set a local `API_ADMIN_TOKEN` in `.env`, start the current backend, open Reviewer tools, and enter the token. The page keeps it in memory only and sends it to the local API for authorized import and review actions.
2. Select the matching pilot, download its blank template, populate it only with real, authorized records, and import the completed GeoJSON.
3. Every imported record starts as `pending_review`. Inspect the original record and provenance before changing the status. Use `field_verified` only to mean the reviewer checked the source record and imported metadata; it is not scientific validation. Use `not_verified`, `duplicate`, or leave it pending when appropriate.
4. The verified GeoJSON download contains only `field_verified` records and omits free-text notes. It is a reviewed data export, not an analysis input.

The API list is limited to the most recent 500 records per request. The dashboard displays up to 100. No deduplication, quality control, model training, accuracy calculation, or automatic join to satellite observations is performed. Keep the source data and its permission and methods records under the project's restricted local data folders.
