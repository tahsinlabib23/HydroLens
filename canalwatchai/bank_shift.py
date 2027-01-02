from __future__ import annotations

import math
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.transform import rowcol

from . import settings, water_history


SOURCE = "EC JRC Global Surface Water Yearly History"
SOURCE_RESOLUTION_M = 30
SAMPLE_SPACING_M = 10
MIN_TRANSECT_LENGTH_M = 60
MAX_TRANSECT_LENGTH_M = 5_000
MIN_RATE_SPAN_YEARS = 5
MIN_MONTHLY_RATE_SPAN_MONTHS = 24
BANKLINE_STATION_SPACING_M = 50
BANKLINE_HALF_WIDTH_M = 300
MAX_BANKLINE_TRANSECTS = 101
MONTHLY_SOURCE = "EC JRC Global Surface Water v1.5 Monthly History"
SCOPE = (
    "Retrospective position of a unique JRC water-to-non-water edge along a user-drawn, "
    "water-to-land line. Lines with multiple edges or incomplete coverage are rejected. "
    "Positive displacement is toward the land-side endpoint. "
    "This is a coarse mapped edge measurement, not a calibrated erosion rate, forecast, "
    "causal finding, legal boundary, or 5–15 m canal measurement."
)
METHOD_CAVEAT = (
    "Annual history uses water classes 2/3 and non-water class 1 for 1984–2021; the distinct monthly "
    "JRC v1.5 history uses water class 2 and non-water class 1 for 2022–2024. These source periods "
    "are reported separately and never joined. Unobserved pixels are never treated as land; a period "
    "is measured only when the full transect has observed coverage and exactly one water-to-land edge. "
    "Annualized endpoint rates require a five-year span for the annual series and a 24-month span for "
    "the monthly series; each is a signed endpoint difference divided by elapsed time, not a fitted trend. "
    "JRC pixel support is approximately 30 m, so smaller shifts are not resolved. "
    "The result depends on the operator drawing the line from inside one channel bank toward land "
    "and selecting the same physical bank throughout the source period. Multiple channels, islands, "
    "or other extra edges make that year ambiguous and it is excluded."
)
PROFILE_METHOD_CAVEAT = (
    "Annual JRC Yearly History (1984–2021) and monthly JRC v1.5 history (2022–2024) are separate products and are never joined. "
    "Each station samples one 600 m perpendicular line at approximately 10 m intervals from the local 30 m raster; only a fully "
    "observed line with exactly one water-to-land edge is measured. Multiple crossings and incomplete coverage are excluded. "
    "The 50 m station spacing is sampling layout, not shoreline-position accuracy. Results depend on the operator drawing the same "
    "approximate bank segment and selecting the correct land side. Endpoint rates require at least five years of annual history or "
    "24 months of monthly history; they are not fitted trends, calibrated erosion speeds, forecasts, legal boundaries, or suitable "
    "for narrow urban canals."
)


NO_HISTORY = "This place has no stored riverbank history, so its bank movement cannot be measured."


def has_history(region_id: str) -> bool:
    """Yearly bank lines were only prepared for the built-in river places, not for places added by a scan."""
    return settings.REGIONS.get(region_id, {}).get("module") == "charlife"


def _projected_line(region: dict[str, Any], coordinates: list[list[float]]) -> tuple[np.ndarray, np.ndarray, float, int]:
    if len(coordinates) != 2 or any(len(point) != 2 for point in coordinates):
        raise ValueError("Draw one straight, two-point transect from water toward land.")
    try:
        points = [(float(point[0]), float(point[1])) for point in coordinates]
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError("Transect coordinates must be longitude/latitude numbers.") from exc
    if any(not math.isfinite(lon) or not math.isfinite(lat) or not -180 <= lon <= 180 or not -90 <= lat <= 90
           for lon, lat in points):
        raise ValueError("Transect coordinates must be finite WGS84 longitude/latitude values.")

    west, south, east, north = map(float, region["bbox"])
    if any(not west <= lon <= east or not south <= lat <= north for lon, lat in points):
        raise ValueError("Both transect endpoints must be inside the selected approximate pilot area.")

    mean_lon = sum(point[0] for point in points) / len(points)
    mean_lat = sum(point[1] for point in points) / len(points)
    zone = math.floor((mean_lon + 180) / 6) + 1
    epsg = (32600 if mean_lat >= 0 else 32700) + zone
    to_local = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    to_wgs84 = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
    x0, y0 = to_local.transform(*points[0])
    x1, y1 = to_local.transform(*points[1])
    length = math.hypot(x1 - x0, y1 - y0)
    if length < MIN_TRANSECT_LENGTH_M:
        raise ValueError(f"Transect must be at least {MIN_TRANSECT_LENGTH_M} m long.")
    if length > MAX_TRANSECT_LENGTH_M:
        raise ValueError(f"Transect must be no longer than {MAX_TRANSECT_LENGTH_M} m.")

    count = max(2, int(math.ceil(length / SAMPLE_SPACING_M)) + 1)
    distances = np.linspace(0.0, length, count, dtype=np.float64)
    fraction = distances / length
    x = x0 + fraction * (x1 - x0)
    y = y0 + fraction * (y1 - y0)
    longitude, latitude = to_wgs84.transform(x, y)
    return np.asarray(longitude), np.asarray(latitude), length, count


def _sample_classes(path, longitude: np.ndarray, latitude: np.ndarray,
                    valid_codes: tuple[int, ...] = (0, 1, 2, 3)) -> np.ndarray:
    with rasterio.open(path) as source:
        rows, cols = rowcol(source.transform, longitude, latitude)
        rows = np.asarray(rows, dtype=np.int64)
        cols = np.asarray(cols, dtype=np.int64)
        values = np.zeros(longitude.shape, dtype=np.uint8)
        inside = (rows >= 0) & (cols >= 0) & (rows < source.height) & (cols < source.width)
        raster = source.read(1, masked=False)
        values[inside] = raster[rows[inside], cols[inside]]
    if not np.isin(values, valid_codes).all():
        raise ValueError(f"JRC source raster contains an unknown class code: {path.name}")
    return values


def _edge_position(classes: np.ndarray, distances: np.ndarray, *,
                   water_codes: tuple[int, ...] = (2, 3),
                   observed_codes: tuple[int, ...] = (1, 2, 3)) -> tuple[str, float | None]:
    observed = np.isin(classes, observed_codes)
    if not observed[0]:
        return "unobserved_at_water_start", None
    if classes[0] not in water_codes:
        return "water_not_at_start", None

    crossings: list[float] = []
    for index in range(1, classes.size):
        if not observed[index]:
            return ("unobserved_after_edge" if crossings else "unobserved_before_edge"), None
        previous_water = classes[index - 1] in water_codes
        current_water = classes[index] in water_codes
        if previous_water != current_water:
            crossing = float((distances[index - 1] + distances[index]) / 2)
            crossings.append(crossing)

    if len(crossings) > 1:
        return "ambiguous_multiple_edges", None
    if len(crossings) == 1:
        return "measured", crossings[0]
    if np.isin(classes, water_codes).all():
        return "water_spans_transect", None
    return "edge_not_found", None


def measure_region_transect(region_id: str, region: dict[str, Any], coordinates: list[list[float]],
                            name: str = "Bank transect") -> dict[str, Any]:
    if not has_history(region_id):
        raise ValueError(NO_HISTORY)
    if not isinstance(name, str) or not name.strip() or len(name) > 80:
        raise ValueError("Transect name must contain 1–80 characters.")

    longitude, latitude, length, count = _projected_line(region, coordinates)
    distances = np.linspace(0.0, length, count, dtype=np.float64)
    observations: list[dict[str, Any]] = []
    missing_years: list[int] = []
    for year in water_history.ANNUAL_YEARS:
        path = water_history.yearly_path(region_id, year)
        if not path.is_file() or path.stat().st_size == 0:
            missing_years.append(year)
            continue
        classes = _sample_classes(path, longitude, latitude)
        status, position = _edge_position(classes, distances)
        observations.append({
            "year": year,
            "status": status,
            "shoreline_position_m": round(position, 1) if position is not None else None,
            "transect_coverage_percent": round(float(np.isin(classes, (1, 2, 3)).mean() * 100), 1),
        })

    monthly_observations: list[dict[str, Any]] = []
    missing_months: list[str] = []
    for year in water_history.MONTHLY_YEARS:
        for month in water_history.MONTHS:
            period = f"{year}-{month:02d}"
            path = water_history.monthly_path(region_id, year, month)
            if not path.is_file() or path.stat().st_size == 0:
                missing_months.append(period)
                continue
            classes = _sample_classes(path, longitude, latitude, valid_codes=(0, 1, 2))
            status, position = _edge_position(classes, distances, water_codes=(2,), observed_codes=(1, 2))
            monthly_observations.append({
                "period": period,
                "year": year,
                "month": month,
                "status": status,
                "shoreline_position_m": round(position, 1) if position is not None else None,
                "transect_coverage_percent": round(float(np.isin(classes, (1, 2)).mean() * 100), 1),
            })

    measured = [item for item in observations if item["status"] == "measured"]
    endpoint_rate: dict[str, Any] = {"status": "insufficient_valid_edges"}
    if len(measured) >= 2:
        first, last = measured[0], measured[-1]
        elapsed_years = last["year"] - first["year"]
        if elapsed_years > 0:
            displacement = last["shoreline_position_m"] - first["shoreline_position_m"]
            endpoint_rate = {
                "status": "available" if elapsed_years >= MIN_RATE_SPAN_YEARS else "insufficient_time_span",
                "first_year": first["year"],
                "last_year": last["year"],
                "valid_annual_edges": len(measured),
                "net_signed_displacement_m": round(displacement, 1),
                "elapsed_years": elapsed_years,
                "interpretation": "Positive is movement toward the land-side endpoint; negative is movement toward the water-side start.",
            }
            if elapsed_years >= MIN_RATE_SPAN_YEARS:
                endpoint_rate["endpoint_rate_m_per_year"] = round(displacement / elapsed_years, 3)

    measured_months = [item for item in monthly_observations if item["status"] == "measured"]
    monthly_endpoint_rate: dict[str, Any] = {"status": "insufficient_valid_edges"}
    if len(measured_months) >= 2:
        first, last = measured_months[0], measured_months[-1]
        first_index = first["year"] * 12 + first["month"] - 1
        last_index = last["year"] * 12 + last["month"] - 1
        elapsed_months = last_index - first_index
        if elapsed_months > 0:
            displacement = last["shoreline_position_m"] - first["shoreline_position_m"]
            monthly_endpoint_rate = {
                "status": "available" if elapsed_months >= MIN_MONTHLY_RATE_SPAN_MONTHS else "insufficient_time_span",
                "first_period": first["period"],
                "last_period": last["period"],
                "valid_monthly_edges": len(measured_months),
                "net_signed_displacement_m": round(displacement, 1),
                "elapsed_months": elapsed_months,
                "elapsed_years": round(elapsed_months / 12, 2),
                "interpretation": "Positive is movement toward the land-side endpoint; negative is movement toward the water-side start.",
            }
            if elapsed_months >= MIN_MONTHLY_RATE_SPAN_MONTHS:
                monthly_endpoint_rate["endpoint_rate_m_per_year"] = round(displacement / (elapsed_months / 12), 3)

    return {
        "region_id": region_id,
        "transect_name": name.strip(),
        "transect_coordinates_wgs84": coordinates,
        "transect_length_m": round(length, 1),
        "water_side_start": coordinates[0],
        "land_side_end": coordinates[1],
        "source": SOURCE,
        "source_period": f"{water_history.ANNUAL_YEARS[0]}–{water_history.ANNUAL_YEARS[-1]}",
        "monthly_source": MONTHLY_SOURCE,
        "monthly_source_period": f"{water_history.MONTHLY_YEARS[0]}-01–{water_history.MONTHLY_YEARS[-1]}-12",
        "source_resolution_m": SOURCE_RESOLUTION_M,
        "sample_spacing_m": SAMPLE_SPACING_M,
        "endpoint_rate": endpoint_rate,
        "observations": observations,
        "available_years": len(observations),
        "missing_years": missing_years,
        "valid_edge_years": len(measured),
        "monthly_endpoint_rate": monthly_endpoint_rate,
        "monthly_observations": monthly_observations,
        "available_months": len(monthly_observations),
        "missing_months": missing_months,
        "valid_month_edges": len(measured_months),
        "scope": SCOPE,
        "method_caveat": METHOD_CAVEAT,
    }


def _read_history_grids(region_id: str, *, monthly: bool) -> tuple[list[dict[str, Any]], list[Any]]:
    periods = (
        [(f"{year}-{month:02d}", water_history.monthly_path(region_id, year, month))
         for year in water_history.MONTHLY_YEARS for month in water_history.MONTHS]
        if monthly else
        [(year, water_history.yearly_path(region_id, year)) for year in water_history.ANNUAL_YEARS]
    )
    grids: list[dict[str, Any]] = []
    missing: list[Any] = []
    for period, path in periods:
        if not path.is_file() or path.stat().st_size == 0:
            missing.append(period)
            continue
        with rasterio.open(path) as source:
            if source.crs is None or source.crs.to_epsg() != 4326:
                raise ValueError(f"JRC source raster has an unexpected CRS: {path.name}")
            grids.append({
                "period": period,
                "values": source.read(1, masked=False),
                "transform": source.transform,
                "height": source.height,
                "width": source.width,
            })
    return grids, missing


def _sample_grid(grid: dict[str, Any], longitude: np.ndarray, latitude: np.ndarray,
                 valid_codes: tuple[int, ...]) -> np.ndarray:
    rows, cols = rowcol(grid["transform"], longitude, latitude)
    rows = np.asarray(rows, dtype=np.int64)
    cols = np.asarray(cols, dtype=np.int64)
    values = np.zeros(longitude.shape, dtype=np.uint8)
    inside = ((rows >= 0) & (cols >= 0) & (rows < grid["height"]) & (cols < grid["width"]))
    values[inside] = grid["values"][rows[inside], cols[inside]]
    if not np.isin(values, valid_codes).all():
        raise ValueError(f"JRC source raster contains an unknown class code: {grid['period']}")
    return values


def _profile_endpoint_rate(observations: list[dict[str, Any]], *, monthly: bool) -> dict[str, Any]:
    measured = [item for item in observations if item["status"] == "measured"]
    if len(measured) < 2:
        return {"status": "insufficient_valid_edges"}
    first, last = measured[0], measured[-1]
    if monthly:
        first_index = first["year"] * 12 + first["month"] - 1
        last_index = last["year"] * 12 + last["month"] - 1
        elapsed = last_index - first_index
        unit = "months"
        minimum = MIN_MONTHLY_RATE_SPAN_MONTHS
    else:
        elapsed = last["year"] - first["year"]
        unit = "years"
        minimum = MIN_RATE_SPAN_YEARS
    if elapsed <= 0:
        return {"status": "insufficient_valid_edges"}
    displacement = round(last["shoreline_position_m"] - first["shoreline_position_m"], 1)
    result: dict[str, Any] = {
        "status": "available" if elapsed >= minimum else "insufficient_time_span",
        "first_period" if monthly else "first_year": first["period"] if monthly else first["year"],
        "last_period" if monthly else "last_year": last["period"] if monthly else last["year"],
        "valid_monthly_edges" if monthly else "valid_annual_edges": len(measured),
        "net_signed_displacement_m": displacement,
        f"elapsed_{unit}": elapsed,
        "interpretation": "Positive is movement toward the selected land-side direction; negative is movement toward water-side.",
    }
    if monthly:
        result["elapsed_years"] = round(elapsed / 12, 2)
    if elapsed >= minimum:
        result["endpoint_rate_m_per_year"] = round(displacement / (elapsed / 12 if monthly else elapsed), 3)
    return result


def measure_bankline_profile(region_id: str, region: dict[str, Any], coordinates: list[list[float]],
                             land_side: str, name: str = "Bankline profile") -> dict[str, Any]:
    """Sample 600 m perpendicular JRC transects every 50 m along an operator-drawn bank segment."""
    if not has_history(region_id):
        raise ValueError(NO_HISTORY)
    if land_side not in {"left", "right"}:
        raise ValueError("land_side must be 'left' or 'right' looking from the first bankline point toward the second.")
    if not isinstance(name, str) or not name.strip() or len(name) > 80:
        raise ValueError("Profile name must contain 1–80 characters.")

    # Reuse the single-transect validator for coordinate, approximate-AOI, and
    # 60 m–5 km baseline-length checks. Its sampled line is not used as data.
    _projected_line(region, coordinates)
    west, south, east, north = map(float, region["bbox"])
    lon0, lat0 = map(float, coordinates[0])
    lon1, lat1 = map(float, coordinates[1])
    mean_lon, mean_lat = (lon0 + lon1) / 2, (lat0 + lat1) / 2
    zone = math.floor((mean_lon + 180) / 6) + 1
    epsg = (32600 if mean_lat >= 0 else 32700) + zone
    to_local = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    to_wgs84 = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
    x0, y0 = to_local.transform(lon0, lat0)
    x1, y1 = to_local.transform(lon1, lat1)
    dx, dy = x1 - x0, y1 - y0
    length = math.hypot(dx, dy)
    left_sign = 1.0 if land_side == "left" else -1.0
    land_normal_x, land_normal_y = left_sign * -dy / length, left_sign * dx / length
    station_count = min(MAX_BANKLINE_TRANSECTS, int(math.floor(length / BANKLINE_STATION_SPACING_M)) + 1)
    annual_grids, missing_years = _read_history_grids(region_id, monthly=False)
    monthly_grids, missing_months = _read_history_grids(region_id, monthly=True)
    stations: list[dict[str, Any]] = []

    for index in range(station_count):
        along_distance = min(index * BANKLINE_STATION_SPACING_M, length)
        fraction = along_distance / length
        center_x, center_y = x0 + fraction * dx, y0 + fraction * dy
        water_x = center_x - land_normal_x * BANKLINE_HALF_WIDTH_M
        water_y = center_y - land_normal_y * BANKLINE_HALF_WIDTH_M
        land_x = center_x + land_normal_x * BANKLINE_HALF_WIDTH_M
        land_y = center_y + land_normal_y * BANKLINE_HALF_WIDTH_M
        water_lon, water_lat = to_wgs84.transform(water_x, water_y)
        land_lon, land_lat = to_wgs84.transform(land_x, land_y)
        cross_coordinates = [[float(water_lon), float(water_lat)], [float(land_lon), float(land_lat)]]
        if any(not west <= lon <= east or not south <= lat <= north for lon, lat in cross_coordinates):
            stations.append({
                "station": index + 1,
                "along_bank_distance_m": round(along_distance, 1),
                "status": "outside_approximate_aoi",
                "coordinates_wgs84": cross_coordinates,
            })
            continue

        sample_lon, sample_lat, transect_length, sample_count = _projected_line(region, cross_coordinates)
        sample_distances = np.linspace(0.0, transect_length, sample_count, dtype=np.float64)
        annual_observations: list[dict[str, Any]] = []
        for grid in annual_grids:
            classes = _sample_grid(grid, sample_lon, sample_lat, (0, 1, 2, 3))
            status, position = _edge_position(classes, sample_distances)
            annual_observations.append({
                "year": grid["period"], "status": status,
                "shoreline_position_m": round(position, 1) if position is not None else None,
                "transect_coverage_percent": round(float(np.isin(classes, (1, 2, 3)).mean() * 100), 1),
            })

        monthly_observations: list[dict[str, Any]] = []
        for grid in monthly_grids:
            year, month = map(int, str(grid["period"]).split("-"))
            classes = _sample_grid(grid, sample_lon, sample_lat, (0, 1, 2))
            status, position = _edge_position(classes, sample_distances, water_codes=(2,), observed_codes=(1, 2))
            monthly_observations.append({
                "period": grid["period"], "year": year, "month": month, "status": status,
                "shoreline_position_m": round(position, 1) if position is not None else None,
                "transect_coverage_percent": round(float(np.isin(classes, (1, 2)).mean() * 100), 1),
            })

        valid_annual = sum(item["status"] == "measured" for item in annual_observations)
        valid_monthly = sum(item["status"] == "measured" for item in monthly_observations)
        stations.append({
            "station": index + 1,
            "along_bank_distance_m": round(along_distance, 1),
            "status": "measured" if valid_annual or valid_monthly else "no_unique_edges",
            "coordinates_wgs84": cross_coordinates,
            "transect_length_m": round(transect_length, 1),
            "observations": annual_observations,
            "valid_edge_years": valid_annual,
            "endpoint_rate": _profile_endpoint_rate(annual_observations, monthly=False),
            "monthly_observations": monthly_observations,
            "valid_month_edges": valid_monthly,
            "monthly_endpoint_rate": _profile_endpoint_rate(monthly_observations, monthly=True),
        })

    active_stations = sum(item["status"] == "measured" for item in stations)
    return {
        "region_id": region_id,
        "profile_name": name.strip(),
        "baseline_coordinates_wgs84": coordinates,
        "baseline_length_m": round(length, 1),
        "land_side": land_side,
        "land_side_definition": "Left/right of the directed bankline, looking from its first coordinate to its second.",
        "station_spacing_m": BANKLINE_STATION_SPACING_M,
        "station_count": len(stations),
        "transect_half_width_m": BANKLINE_HALF_WIDTH_M,
        "transect_length_m": BANKLINE_HALF_WIDTH_M * 2,
        "active_stations": active_stations,
        "outside_approximate_aoi_stations": sum(item["status"] == "outside_approximate_aoi" for item in stations),
        "source": SOURCE,
        "source_period": f"{water_history.ANNUAL_YEARS[0]}–{water_history.ANNUAL_YEARS[-1]}",
        "monthly_source": MONTHLY_SOURCE,
        "monthly_source_period": f"{water_history.MONTHLY_YEARS[0]}-01–{water_history.MONTHLY_YEARS[-1]}-12",
        "source_resolution_m": SOURCE_RESOLUTION_M,
        "missing_years": missing_years,
        "missing_months": missing_months,
        "stations": stations,
        "scope": "Exploratory profile along an operator-drawn approximate bankline. Each station is a perpendicular 600 m transect with a user-selected land side; stations are at most 50 m apart. JRC pixels are approximately 30 m, the AOI is approximate, and the profile is not a legal bankline, field-calibrated erosion rate, causal finding, flood model, or forecast.",
        "method_caveat": PROFILE_METHOD_CAVEAT,
    }
