"""MVC Controller: Government Operations, Case Lifecycle, RBAC Audit Trail, and Continuous MLOps."""
from __future__ import annotations

import os
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select

from .. import database, ml_classifier, rbac, settings, storage

router = APIRouter(prefix="/api/v1/ops", tags=["gov-ops"])

VALID_CASE_STATUSES = ("flagged", "field_inspected", "notice_issued", "cleared", "dismissed")
VALID_AGENCIES = ("BWDB", "DNCC", "DSCC", "CCC", "BIWTA", "Upazila Parishad", "Department of Environment")


class CaseCreateRequest(BaseModel):
    region_id: str = Field(..., min_length=2, max_length=64)
    analysis_id: str | None = Field(default=None, max_length=36)
    title: str = Field(..., min_length=3, max_length=240)
    category: str = Field(default="suspected_fill", max_length=64)
    area_ha: float | None = Field(default=None, ge=0.0)
    assigned_agency: str = Field(default="BWDB", max_length=80)
    notes: str | None = Field(default=None, max_length=2000)


class CaseUpdateRequest(BaseModel):
    status: str | None = None
    assigned_agency: str | None = Field(default=None, max_length=80)
    notes: str | None = Field(default=None, max_length=2000)


@router.get("/overview")
def ops_overview() -> dict[str, Any]:
    with database.engine.connect() as conn:
        verified_obs = conn.execute(
            select(func.count()).select_from(database.observations).where(database.observations.c.status == "field_verified")
        ).scalar_one()
        total_obs = conn.execute(select(func.count()).select_from(database.observations)).scalar_one()
        total_analyses = conn.execute(select(func.count()).select_from(database.analyses)).scalar_one()
        auth_baselines = conn.execute(
            select(func.count()).select_from(database.baselines).where(database.baselines.c.is_authoritative == True)  # noqa: E712
        ).scalar_one()
        open_cases = conn.execute(
            select(func.count()).select_from(database.encroachment_cases).where(
                database.encroachment_cases.c.status.in_(("flagged", "field_inspected", "notice_issued"))
            )
        ).scalar_one()
        runs = [
            database.row_dict(r)
            for r in conn.execute(
                select(database.pipeline_runs).order_by(desc(database.pipeline_runs.c.created_at)).limit(10)
            ).all()
        ]

    ms = ml_classifier.model_status()
    return {
        "infrastructure": storage.storage_status(),
        "gov_connectors": {
            "dlrs_cadastral": {
                "status": "connected" if auth_baselines > 0 else "awaiting_official_upload",
                "authoritative_layers": int(auth_baselines),
                "note": (
                    f"{auth_baselines} authoritative parcel baseline(s) loaded."
                    if auth_baselines > 0
                    else "Upload official DLRS CS/RS/BS mouza GeoJSON via /api/v1/regions/{id}/legal-baselines for legal parcel matching."
                ),
            },
            "active_learning_pool": {
                "field_verified_2026_labels": int(verified_obs),
                "total_field_observations": int(total_obs),
                "min_labels_for_finetune": 25,
                "ready_to_finetune": int(verified_obs) >= 25,
                "saved_multi_season_analyses": int(total_analyses),
            },
        },
        "model_registry": {
            "active_checkpoint": ms.get("unet_checkpoint"),
            "status": ms.get("status"),
            "versions": ms.get("unet_ablation") or [],
            "gating_rule": "Promote new checkpoint only when held-out test mIoU beats active champion.",
        },
        "open_cases_count": int(open_cases),
        "recent_pipeline_runs": runs,
    }


@router.post("/ingestion-check")
def run_ingestion_check(actor: dict[str, Any] = Depends(rbac.resolve_actor)) -> dict[str, Any]:
    rbac.require_role(actor, "field_inspector")
    with database.engine.connect() as conn:
        counts = dict(
            conn.execute(
                select(database.analyses.c.region_id, func.count()).group_by(database.analyses.c.region_id)
            ).all()
        )
    run_id = str(uuid4())
    summary = {
        "pilots_checked": len(settings.REGIONS),
        "saved_analyses_by_pilot": counts,
        "schedule_cadence": "Sentinel-2 (5d) / Sentinel-1 SAR (6-12d)",
        "note": "Checked local catalog archive across all 5 pilots; ready for automated cron/Celery Beat scheduling.",
    }
    row = {
        "id": run_id,
        "kind": "scheduled_satellite_check",
        "status": "completed",
        "summary_json": summary,
        "created_at": database.now_iso(),
    }
    with database.engine.begin() as conn:
        conn.execute(database.pipeline_runs.insert().values(**row))
    rbac.record_audit(actor, action="run_ingestion_check", target_type="pipeline_run", target_id=run_id, detail=summary)
    return row


@router.post("/retrain-cycle")
def run_retrain_cycle(actor: dict[str, Any] = Depends(rbac.resolve_actor)) -> dict[str, Any]:
    rbac.require_role(actor, "upazila_reviewer")
    with database.engine.connect() as conn:
        verified_count = int(
            conn.execute(
                select(func.count()).select_from(database.observations).where(database.observations.c.status == "field_verified")
            ).scalar_one()
        )
    run_id = str(uuid4())
    eligible = verified_count >= 25
    summary = {
        "field_verified_labels": verified_count,
        "min_required": 25,
        # this endpoint only counts labels; it never trains, evaluates or replaces a model
        "enough_labels_to_try_training": eligible,
        "trains_a_model": False,
        "next_step": (".venv\\Scripts\\python.exe scripts\\pond_retrain_compare.py  (pond-loss model: retrain on the "
                      "ground-truth table, compare with the current model, promote only on approval)"),
        "status_note": (
            f"Readiness check only (nothing was trained): {verified_count} field-verified reports, enough to try a "
            "candidate model. Run the next step and compare it with the current model before any change."
            if eligible
            else f"Readiness check only (nothing was trained): {verified_count} of 25 field-verified reports so far. "
                 "The current models stay in use."
        ),
    }
    row = {
        "id": run_id,
        "kind": "closed_loop_retrain_check",
        "status": "enough_labels" if eligible else "awaiting_field_labels",
        "summary_json": summary,
        "created_at": database.now_iso(),
    }
    with database.engine.begin() as conn:
        conn.execute(database.pipeline_runs.insert().values(**row))
    rbac.record_audit(actor, action="retrain_cycle_check", target_type="model_registry", target_id=run_id, detail=summary)
    return row


@router.get("/cases")
def list_cases(region_id: str | None = Query(default=None), limit: int = Query(default=50, ge=1, le=200)) -> list[dict[str, Any]]:
    stmt = select(database.encroachment_cases).order_by(desc(database.encroachment_cases.c.updated_at)).limit(limit)
    if region_id:
        stmt = stmt.where(database.encroachment_cases.c.region_id == region_id)
    with database.engine.connect() as conn:
        return [database.row_dict(r) for r in conn.execute(stmt).all()]


@router.post("/cases", status_code=201)
def create_case(payload: CaseCreateRequest, actor: dict[str, Any] = Depends(rbac.resolve_actor)) -> dict[str, Any]:
    rbac.require_role(actor, "field_inspector")
    if payload.region_id not in settings.REGIONS:
        raise HTTPException(404, f"Unknown region_id '{payload.region_id}'.")
    now = database.now_iso()
    case_row = {
        "id": str(uuid4()),
        "region_id": payload.region_id,
        "analysis_id": payload.analysis_id,
        "title": payload.title.strip(),
        "category": payload.category.strip(),
        "area_ha": payload.area_ha,
        "status": "flagged",
        "assigned_agency": payload.assigned_agency.strip(),
        "notes": (payload.notes or "").strip() or None,
        "created_by": actor["name"],
        "created_at": now,
        "updated_at": now,
    }
    with database.engine.begin() as conn:
        conn.execute(database.encroachment_cases.insert().values(**case_row))
    rbac.record_audit(
        actor,
        action="create_case",
        target_type="encroachment_case",
        target_id=case_row["id"],
        detail={"region_id": payload.region_id, "assigned_agency": case_row["assigned_agency"], "title": case_row["title"]},
    )
    return case_row


@router.patch("/cases/{case_id}")
def update_case(case_id: str, payload: CaseUpdateRequest, actor: dict[str, Any] = Depends(rbac.resolve_actor)) -> dict[str, Any]:
    with database.engine.connect() as conn:
        existing = conn.execute(select(database.encroachment_cases).where(database.encroachment_cases.c.id == case_id)).first()
    if existing is None:
        raise HTTPException(404, "Case not found.")

    updates: dict[str, Any] = {"updated_at": database.now_iso()}
    if payload.status is not None:
        if payload.status not in VALID_CASE_STATUSES:
            raise HTTPException(400, f"Invalid status. Allowed: {', '.join(VALID_CASE_STATUSES)}")
        # Issuing notices or dismissing/clearing requires Upazila Reviewer or Agency Admin
        if payload.status in ("notice_issued", "cleared", "dismissed"):
            rbac.require_role(actor, "upazila_reviewer")
        else:
            rbac.require_role(actor, "field_inspector")
        updates["status"] = payload.status
    if payload.assigned_agency is not None:
        updates["assigned_agency"] = payload.assigned_agency.strip()
    if payload.notes is not None:
        updates["notes"] = payload.notes.strip()

    with database.engine.begin() as conn:
        conn.execute(database.encroachment_cases.update().where(database.encroachment_cases.c.id == case_id).values(**updates))
        updated = conn.execute(select(database.encroachment_cases).where(database.encroachment_cases.c.id == case_id)).first()

    rbac.record_audit(
        actor,
        action="update_case",
        target_type="encroachment_case",
        target_id=case_id,
        detail={k: v for k, v in updates.items() if k != "updated_at"},
    )
    return database.row_dict(updated)


@router.get("/audit-logs")
def list_audit_logs(limit: int = Query(default=40, ge=1, le=200)) -> list[dict[str, Any]]:
    with database.engine.connect() as conn:
        rows = conn.execute(select(database.audit_logs).order_by(desc(database.audit_logs.c.created_at)).limit(limit)).all()
    return [database.row_dict(r) for r in rows]
