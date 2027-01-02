from __future__ import annotations

from typing import Any

from pyproj import Transformer
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import transform
from shapely.validation import explain_validity

from .land_units import estimated_land_units


def region_geometry(region: dict[str, Any]) -> Polygon:
    west, south, east, north = region["bbox"]
    return Polygon([(west, south), (east, south), (east, north), (west, north), (west, south)])


def local_utm_epsg(latitude: float, longitude: float) -> int:
    zone = max(1, min(60, int((longitude + 180) // 6) + 1))
    return (32600 if latitude >= 0 else 32700) + zone


def geodesic_area_m2(geometry: Any) -> float:
    if geometry is None or geometry.is_empty:
        return 0.0
    center = geometry.representative_point()
    epsg = local_utm_epsg(center.y, center.x)
    project = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True).transform
    return float(transform(project, geometry).area)


def validate_geojson_baseline(payload: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str]]:
    if not isinstance(payload, dict):
        raise ValueError("Expected a GeoJSON object in EPSG:4326.")
    warnings: list[str] = []
    if payload.get("type") == "FeatureCollection":
        features = payload.get("features", [])
    elif payload.get("type") == "Feature":
        features = [payload]
    else:
        raise ValueError("Expected a GeoJSON FeatureCollection or Feature in EPSG:4326.")
    if not isinstance(features, list) or not features or len(features) > 20000:
        raise ValueError("GeoJSON must contain between 1 and 20,000 features.")
    cleaned = []
    for index, feature in enumerate(features):
        if not isinstance(feature, dict):
            raise ValueError(f"Feature {index + 1} must be a GeoJSON object.")
        geometry_json = feature.get("geometry")
        if not geometry_json:
            warnings.append(f"Feature {index + 1} has no geometry and was skipped.")
            continue
        try:
            geom = shape(geometry_json)
        except Exception as exc:  # shapely raises several kinds of error for broken shapes
            raise ValueError(f"Feature {index + 1} has geometry that is not valid GeoJSON.") from exc
        if geom.is_empty or not geom.is_valid:
            raise ValueError(f"Feature {index + 1} has invalid geometry: {explain_validity(geom)}")
        if not isinstance(geom, (Polygon, MultiPolygon)):
            raise ValueError(f"Feature {index + 1} must be Polygon or MultiPolygon.")
        min_x, min_y, max_x, max_y = geom.bounds
        if min_x < -180 or max_x > 180 or min_y < -90 or max_y > 90:
            raise ValueError("Coordinates must use WGS84 longitude and latitude (EPSG:4326).")
        props = feature.get("properties") or {}
        if not isinstance(props, dict):
            raise ValueError(f"Feature {index + 1} properties must be a JSON object.")
        cleaned.append({
            "type": "Feature", "geometry": geom.__geo_interface__,
            "properties": {str(k): str(v)[:500] for k, v in props.items() if isinstance(k, (str, int))},
        })
    if not cleaned:
        raise ValueError("No polygon features were found.")
    return cleaned, warnings


def allowed_upload_region(region: dict[str, Any], feature: dict[str, Any], tolerance: float = 0.05) -> bool:
    envelope = region_geometry(region).buffer(tolerance)
    return envelope.intersects(shape(feature["geometry"]))


def polygon_area_properties(geometry_json: dict[str, Any]) -> dict[str, float]:
    geometry = shape(geometry_json)
    square_meters = geodesic_area_m2(geometry)
    return {"area_m2": round(square_meters, 2), "area_hectares": round(square_meters / 10000, 4),
            **estimated_land_units(square_meters)}
