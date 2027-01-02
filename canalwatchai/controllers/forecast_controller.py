"""MVC Controller: canal filling/choking forecasts, pond-loss layers, 2D erosion and the forecast scorecard."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from .. import canal_fill_forecast, erosion_2d, forecast_log, place_summary, settings
from ..database import engine, regions, row_dict

router = APIRouter(tags=["forecasts"])


def _resolve_region(region_id: str) -> dict:
    with engine.connect() as conn:
        row = conn.execute(select(regions).where(regions.c.id == region_id)).first()
    if row is not None:
        rec = row_dict(row)
        return {
            "id": rec["id"],
            "module": rec["module"],
            "label": rec["label"],
            "district": rec["district"],
            "upazila": rec["upazila"],
            "bbox": rec["bbox"],
            "center": rec["center"],
            "geometry_json": rec.get("geometry_json"),
            "aoi_source": rec.get("aoi_source"),
        }
    if region_id in settings.REGIONS:
        return {"id": region_id, **settings.REGIONS[region_id]}
    raise HTTPException(404, f"Unknown monitoring area: {region_id}")


@router.get("/api/v1/forecasts/canal-fill/{region_id}")
def get_canal_fill_forecast(region_id: str):
    region = _resolve_region(region_id)
    result = canal_fill_forecast.cached_forecast(region)
    forecast_log.record("canal_fill", region["id"], result)
    return result


@router.get("/api/v1/canal/pond-loss/{region_id}")
def get_pond_loss(region_id: str):
    """Pond / wetland water-loss candidates (scripts/build_pond_loss_layers.py). Empty collection when not built."""
    import json
    import re

    if not re.fullmatch(r"[A-Za-z0-9_\-]+", region_id):
        raise HTTPException(400, "Bad region id")
    path = settings.DATA_DIR / "research" / "pond_loss" / f"{region_id}.geojson"
    if not path.is_file():
        return {"type": "FeatureCollection", "features": [], "meta": {"site": region_id, "status": "not_built"}}
    return json.loads(path.read_text(encoding="utf-8"))


@router.get("/api/v1/places/{region_id}/summary")
def get_place_summary(region_id: str):
    """Facts for the plain-language answer at the top of a place."""
    return place_summary.place_summary(_resolve_region(region_id))


@router.get("/api/v1/forecasts/erosion-2d/{region_id}")
def get_erosion_2d_forecast(region_id: str):
    region = _resolve_region(region_id)
    return erosion_2d.compute_erosion_2d(region)


@router.get("/api/v1/forecast-log/scorecard")
def get_forecast_log_scorecard():
    """Running score of forecasts the app actually issued (filled in by scripts/score_forecast_log.py)."""
    path = settings.DATA_DIR / "research" / "forecast_log" / "scorecard.json"
    if not path.is_file():
        return {"status": "not_scored_yet", "notice": "Run scripts/score_forecast_log.py to build the scorecard."}
    import json
    return {"status": "available", **json.loads(path.read_text(encoding="utf-8"))}
