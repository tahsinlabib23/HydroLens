"""MVC Controller: Nationwide Click-Anywhere AI Scan (#1), OSM Human & Infrastructure
Exposure Quantification (#2), and All-Weather Sentinel-1 SAR / Optical Fusion (#3).
"""
from __future__ import annotations

import logging
from datetime import date, datetime, timezone
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import anywhere_scan, exposure, ml_classifier, rbac, sar_fusion, security, settings
from ..analysis import job_error, run_analysis_and_persist
from ..database import analyses, engine, jobs, regions, row_dict, update_job

logger = logging.getLogger("canalwatchai.intelligence")
router = APIRouter(tags=["intelligence"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _get_region_row(region_id: str) -> dict[str, Any]:
    with engine.connect() as conn:
        row = conn.execute(select(regions).where(regions.c.id == region_id)).first()
    if row is None:
        raise HTTPException(404, f"Unknown monitoring area: {region_id}")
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


def _run_intelligent_scan_job(
    job_id: str,
    analysis_id: str,
    region: dict[str, Any],
    request_data: dict[str, Any],
    resolved_mode: str,
    run_unet: bool,
) -> None:
    update_job(
        job_id,
        state="running",
        progress=12,
        message="Downloading satellite pictures…",
    )
    try:
        outcome = run_analysis_and_persist(analysis_id, region["id"], region, request_data)
        metrics = outcome["result"].get("metrics", {})
        ml_summary = None

        if run_unet and outcome.get("after_raster"):
            raster_path = settings.RESULTS_DIR / outcome["after_raster"]
            if raster_path.is_file():
                update_job(
                    job_id,
                    state="running",
                    progress=78,
                    message="AI is checking land and water…",
                )
                try:
                    ml_res = ml_classifier.predict_analysis(
                        analysis_id=analysis_id,
                        region_id=region["id"],
                        raster_path=raster_path,
                        min_probability=0.55,
                        engine="auto",
                    )
                    ml_summary = {
                        "model_type": ml_res.get("checkpoint") or ml_res.get("engine_used"),
                        "feature_count": len((ml_res.get("geojson") or {}).get("features", [])),
                    }
                except Exception as exc:
                    logger.warning("Auto U-Net pass skipped for %s: %s", analysis_id, exc)

        update_job(
            job_id,
            state="running",
            progress=92,
            message="Counting homes, schools and embankments nearby…",
        )
        exp_summary = None
        try:
            exp_summary = exposure.compute_analysis_exposure(
                outcome.get("geojson"),
                region["bbox"],
                hotspot_buffer_m=150.0,
            )
        except Exception as exc:
            logger.warning("Exposure pass skipped for %s: %s", analysis_id, exc)

        update_job(
            job_id,
            state="complete",
            progress=100,
            message="Check finished",
            result={
                "analysis_id": analysis_id,
                "region_id": region["id"],
                "resolved_mode": resolved_mode,
                "summary": metrics,
                "ml_summary": ml_summary,
                "exposure_summary": (exp_summary or {}).get("hotspot_corridor"),
            },
        )
    except Exception as exc:
        logger.exception("Intelligent scan job %s failed", job_id)
        update_job(
            job_id,
            state="failed",
            progress=100,
            message="Check failed",
            error=job_error(exc),
        )


# ---------------------------------------------------------------------------
# #2: Nationwide OSM Human & Critical Infrastructure Exposure Endpoints
# ---------------------------------------------------------------------------

@router.get("/api/v1/exposure/bbox")
def get_exposure_bbox(
    west: float = Query(..., ge=87.5, le=93.2),
    south: float = Query(..., ge=20.2, le=26.9),
    east: float = Query(..., ge=87.5, le=93.2),
    north: float = Query(..., ge=20.2, le=26.9),
    buffer_m: float = Query(default=0.0, ge=0.0, le=2000.0),
) -> dict[str, Any]:
    if east <= west or north <= south:
        raise HTTPException(422, "Invalid bounding box.")
    if (east - west) > 1.2 or (north - south) > 1.2:
        raise HTTPException(422, "Exposure query bbox is too large (max 1.2° span).")
    return exposure.query_exposure_bbox(west, south, east, north, buffer_m=buffer_m)


class GeometryExposureRequest(BaseModel):
    geometry: dict[str, Any]
    buffer_m: float = Field(default=150.0, ge=0.0, le=2000.0)


@router.post("/api/v1/exposure/geometry")
def post_exposure_geometry(payload: GeometryExposureRequest) -> dict[str, Any]:
    try:
        return exposure.query_exposure_geometry(payload.geometry, buffer_m=payload.buffer_m)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/api/v1/analyses/{analysis_id}/exposure")
def get_analysis_exposure(
    analysis_id: str,
    buffer_m: float = Query(default=150.0, ge=0.0, le=1000.0),
) -> dict[str, Any]:
    with engine.connect() as conn:
        row = conn.execute(select(analyses).where(analyses.c.id == analysis_id)).first()
    if row is None:
        raise HTTPException(404, "Analysis not found.")
    rec = row_dict(row)
    region = _get_region_row(rec["region_id"])
    return exposure.compute_analysis_exposure(
        rec.get("geojson"),
        region["bbox"],
        hotspot_buffer_m=buffer_m,
    )


# ---------------------------------------------------------------------------
# #3: All-Weather Monsoon Sentinel-1 SAR Preview & Auto-Fusion Endpoints
# ---------------------------------------------------------------------------

@router.get("/api/v1/scenes/sentinel-1-rtc/{scene_id}/sar-preview")
def get_sar_scene_preview(
    scene_id: str,
    region_id: str | None = Query(default=None),
    west: float | None = Query(default=None, ge=87.5, le=93.2),
    south: float | None = Query(default=None, ge=20.2, le=26.9),
    east: float | None = Query(default=None, ge=87.5, le=93.2),
    north: float | None = Query(default=None, ge=20.2, le=26.9),
) -> Response:
    if region_id:
        region = _get_region_row(region_id)
        bbox = region["bbox"]
    elif None not in (west, south, east, north):
        bbox = [float(west), float(south), float(east), float(north)]
    else:
        raise HTTPException(422, "Provide either region_id or west/south/east/north bbox coordinates.")

    try:
        png_bytes = sar_fusion.render_sar_false_color_png(scene_id, bbox)
    except Exception as exc:
        logger.warning("SAR preview render failed for %s: %s", scene_id, exc)
        raise HTTPException(502, f"Sentinel-1 SAR preview unavailable: {type(exc).__name__}") from exc

    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=86400"},
    )


class AutoFusionRequest(BaseModel):
    region_id: str
    mode: Literal["fusion", "sar", "optical"] = "fusion"
    start_date: date | None = None
    end_date: date | None = None
    max_cloud: float = Field(default=45.0, ge=5.0, le=100.0)
    run_unet: bool = True


@router.post("/api/v1/analyses/auto-fusion", status_code=202, dependencies=[Depends(security.scan_limit)])
def create_auto_fusion_analysis(
    payload: AutoFusionRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    region = _get_region_row(payload.region_id)
    try:
        picked = sar_fusion.find_auto_fusion_scenes(
            region,
            start_date=payload.start_date,
            end_date=payload.end_date,
            mode=payload.mode,
            max_cloud=payload.max_cloud,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("Auto-fusion scene search failed")
        raise HTTPException(502, f"Satellite catalog search failed: {type(exc).__name__}") from exc

    job_id, analysis_id = str(uuid4()), str(uuid4())
    stamp = _now_iso()
    with engine.begin() as conn:
        conn.execute(
            jobs.insert().values(
                id=job_id,
                kind="analysis",
                region_id=region["id"],
                state="queued",
                progress=0,
                message="Waiting to start",
                request_json=picked["request_data"],
                result_json={"analysis_id": analysis_id, "resolved_mode": picked["resolved_mode"]},
                error=None,
                created_at=stamp,
                updated_at=stamp,
            )
        )

    background_tasks.add_task(
        _run_intelligent_scan_job,
        job_id,
        analysis_id,
        region,
        picked["request_data"],
        picked["resolved_mode"],
        payload.run_unet,
    )
    return {
        "job_id": job_id,
        "analysis_id": analysis_id,
        "region_id": region["id"],
        "resolved_mode": picked["resolved_mode"],
        "scenes_summary": picked["scenes_summary"],
        "state": "queued",
        "status_url": f"/api/v1/jobs/{job_id}",
    }


# ---------------------------------------------------------------------------
# #1: Click-Anywhere Nationwide Bangladesh AI Screening Endpoints
# ---------------------------------------------------------------------------

@router.get("/api/v1/anywhere/inspect")
def inspect_anywhere(
    lat: float = Query(..., ge=20.4, le=26.8),
    lon: float = Query(..., ge=87.9, le=92.9),
    radius_km: float = Query(default=2.5, ge=0.8, le=8.0),
) -> dict[str, Any]:
    """Instant (<25ms) inspection for any clicked coordinate in Bangladesh:
    ADM3 upazila, nearest 1:1 OSM waterways, and exact OSM building/school/embankment exposure."""
    try:
        return anywhere_scan.resolve_bangladesh_location(lat, lon, radius_km=radius_km)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


class AnywhereScanRequest(BaseModel):
    lat: float = Field(..., ge=20.4, le=26.8)
    lon: float = Field(..., ge=87.9, le=92.9)
    radius_km: float = Field(default=2.5, ge=0.8, le=6.5)
    name: str | None = Field(default=None, max_length=80)
    module: Literal["auto", "charlife", "canalwatch"] = "auto"
    mode: Literal["fusion", "sar", "optical"] = "fusion"
    start_date: date | None = None
    end_date: date | None = None
    run_unet: bool = True


@router.post("/api/v1/anywhere/scan", status_code=202, dependencies=[Depends(security.scan_limit)])
def launch_anywhere_scan(
    payload: AnywhereScanRequest,
    background_tasks: BackgroundTasks,
    actor: dict[str, Any] = Depends(rbac.resolve_actor),
) -> dict[str, Any]:
    """Register any clicked river/canal/upazila in Bangladesh and launch live
    Sentinel-2 + Sentinel-1 SAR Fusion + PyTorch U-Net + OSM Exposure screening."""
    try:
        # a reviewer's place is listed at once; anyone else's waits for approval, and only under its automatic name
        trusted = rbac.ROLE_RANK.get(actor["role"], 0) >= rbac.ROLE_RANK["upazila_reviewer"]
        place = {"lat": payload.lat, "lon": payload.lon, "radius_km": payload.radius_km, "custom_name": payload.name if trusted else None,
                 "module_override": None if payload.module == "auto" else payload.module}
        region, location = anywhere_scan.register_dynamic_region(**place, save=False, listed=trusted)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    try:
        picked = sar_fusion.find_auto_fusion_scenes(
            region,
            start_date=payload.start_date,
            end_date=payload.end_date,
            mode=payload.mode,
            max_cloud=45.0,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("Click-anywhere STAC search failed")
        raise HTTPException(502, f"Satellite catalog search failed: {type(exc).__name__}") from exc
    # saved only now: a scan without pictures must not leave an empty place on the list
    region, location = anywhere_scan.register_dynamic_region(**place, location=location, listed=trusted)

    job_id, analysis_id = str(uuid4()), str(uuid4())
    stamp = _now_iso()
    with engine.begin() as conn:
        conn.execute(
            jobs.insert().values(
                id=job_id,
                kind="analysis",
                region_id=region["id"],
                state="queued",
                progress=0,
                message="Waiting to start",
                request_json=picked["request_data"],
                result_json={
                    "analysis_id": analysis_id,
                    "region_id": region["id"],
                    "resolved_mode": picked["resolved_mode"],
                },
                error=None,
                created_at=stamp,
                updated_at=stamp,
            )
        )

    background_tasks.add_task(
        _run_intelligent_scan_job,
        job_id,
        analysis_id,
        region,
        picked["request_data"],
        picked["resolved_mode"],
        payload.run_unet,
    )

    return {
        "job_id": job_id,
        "analysis_id": analysis_id,
        "region": region,
        "location": location,
        "resolved_mode": picked["resolved_mode"],
        "scenes_summary": picked["scenes_summary"],
        "state": "queued",
        "status_url": f"/api/v1/jobs/{job_id}",
    }
