"""MVC Controller: PyTorch U-Net / ML change classification & CharLife bank-shift forecasting."""
from __future__ import annotations

import hmac
from typing import Any, Literal

from fastapi import APIRouter, Header, HTTPException, Query
from sqlalchemy import select

from .. import bank_forecast, forecast_log, ml_classifier, settings
from ..models import (
    BankShiftForecastRequest,
    ModelTrainRequest,
    analyses,
    engine,
    observations,
    regions,
    row_dict,
)

router = APIRouter(tags=["ml"])


def _get_region(region_id: str) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(regions).where(regions.c.id == region_id)).first()
    if row is None:
        raise HTTPException(404, f"Unknown monitoring area: {region_id}")
    region = row_dict(row)
    # per-river bank-forecast routing lives in settings, not the database row
    for key in ("bank_forecast_method", "bank_mask_root", "bank_edge", "bank_forecast_note",
                "bank_band_floor_m", "bank_band_z", "river"):
        if key in settings.REGIONS.get(region_id, {}):
            region[key] = settings.REGIONS[region_id][key]
    return region


def _require_admin(token: str | None) -> None:
    if not settings.API_ADMIN_TOKEN:
        raise HTTPException(503, "Admin actions are disabled. Set a long random API_ADMIN_TOKEN in .env first.")
    if not token or not hmac.compare_digest(token, settings.API_ADMIN_TOKEN):
        raise HTTPException(401, "Admin token is missing or invalid.")


@router.post("/api/v1/reference/bank-shift/{region_id}/forecast")
def bank_shift_forecast_reference(region_id: str, payload: BankShiftForecastRequest) -> dict[str, Any]:
    region = _get_region(region_id)
    if region.get("module") != "charlife":
        raise HTTPException(422, "Bank-shift forecasting is available only for Sariakandi and Kazipur.")
    try:
        result = bank_forecast.forecast_transect(region, payload.coordinates, payload.name)
    except FileNotFoundError as exc:
        raise HTTPException(503, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    forecast_log.record("erosion", region_id, result, subject=forecast_log.transect_key(payload.coordinates))
    return result


@router.get("/api/v1/models/status")
def models_status(region_id: str | None = None) -> dict[str, Any]:
    if region_id:
        _get_region(region_id)
    return ml_classifier.model_status(region_id)


@router.get("/api/v1/analyses/{analysis_id}/ml-predict")
def analysis_ml_predict(
    analysis_id: str,
    min_probability: float = Query(default=0.55, ge=0.25, le=0.95),
    engine_mode: Literal["auto", "unet", "linear"] = Query(default="auto", alias="engine"),
) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(analyses).where(analyses.c.id == analysis_id)).first()
    if row is None:
        raise HTTPException(404, "Analysis not found.")
    record = row_dict(row)
    raster_rel = record.get("after_raster")
    raster_path = (settings.RESULTS_DIR / raster_rel).resolve() if raster_rel else None
    if not raster_path or raster_path.parent != settings.RESULTS_DIR.resolve() or not raster_path.is_file():
        raise HTTPException(404, "This analysis has no saved GeoTIFF raster for ML classification.")
    try:
        return ml_classifier.predict_analysis(
            analysis_id=analysis_id,
            region_id=record["region_id"],
            raster_path=raster_path,
            min_probability=min_probability,
            engine=engine_mode,
        )
    except FileNotFoundError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/api/v1/models/train")
def train_ml_model(
    payload: ModelTrainRequest,
    x_api_admin_token: str | None = Header(default=None),
) -> dict[str, Any]:
    _require_admin(x_api_admin_token)
    _get_region(payload.region_id)
    with engine.connect() as connection:
        if payload.analysis_id:
            a_row = connection.execute(
                select(analyses).where(analyses.c.id == payload.analysis_id, analyses.c.region_id == payload.region_id)
            ).first()
        else:
            a_row = connection.execute(
                select(analyses).where(analyses.c.region_id == payload.region_id)
                .order_by(analyses.c.created_at.desc()).limit(1)
            ).first()
        if a_row is None:
            raise HTTPException(404, "No saved analysis found for this pilot to extract training features.")
        record = row_dict(a_row)
        obs_rows = connection.execute(
            select(observations).where(
                observations.c.region_id == payload.region_id,
                observations.c.status == "field_verified",
            )
        ).all()
    raster_rel = record.get("after_raster")
    raster_path = (settings.RESULTS_DIR / raster_rel).resolve() if raster_rel else None
    if not raster_path or raster_path.parent != settings.RESULTS_DIR.resolve() or not raster_path.is_file():
        raise HTTPException(404, "Selected analysis has no saved GeoTIFF raster.")
    try:
        return ml_classifier.train_from_observations(
            region_id=payload.region_id,
            raster_path=raster_path,
            verified_observations=[row_dict(r) for r in obs_rows],
        )
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
