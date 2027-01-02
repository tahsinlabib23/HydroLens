"""MVC Controller: Government Operations, Case Lifecycle, RBAC Audit Trail, and Continuous MLOps."""
from __future__ import annotations

from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select

from .. import bangla_names, cases, database, ml_classifier, rbac, settings, storage

router = APIRouter(prefix="/api/v1/ops", tags=["gov-ops"])


class CaseCreateRequest(BaseModel):
    region_id: str = Field(..., min_length=2, max_length=64)
    analysis_id: str | None = Field(default=None, max_length=36)
    title: str = Field(..., min_length=3, max_length=240)
    category: str = Field(default="suspected_fill", max_length=64)
    area_ha: float | None = Field(default=None, ge=0.0)
    assigned_agency: str = Field(default="BWDB", min_length=1, max_length=80)
    notes: str | None = Field(default=None, max_length=2000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    observation_id: str | None = Field(default=None, max_length=36)


class CaseUpdateRequest(BaseModel):
    status: str | None = Field(default=None, max_length=32)
    assigned_agency: str | None = Field(default=None, min_length=1, max_length=80)
    assigned_officer: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=2000)


@router.get("/overview")
def ops_overview(actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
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
                database.encroachment_cases.c.status.in_(cases.ACTIVE)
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
def run_ingestion_check(actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
    with database.engine.connect() as conn:
        counts = dict(
            conn.execute(
                select(database.analyses.c.region_id, func.count()).group_by(database.analyses.c.region_id)
            ).all()
        )
    places = database.watched_places()
    run_id = str(uuid4())
    summary = {
        "pilots_checked": len(places),
        "saved_analyses_by_pilot": {place: counts.get(place, 0) for place in places},
        "schedule_cadence": "Sentinel-2 (5d) / Sentinel-1 SAR (6-12d)",
        "note": f"Counted the saved satellite checks of all {len(places)} watched places.",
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
def run_retrain_cycle(actor: dict[str, Any] = Depends(rbac.needs("upazila_reviewer"))) -> dict[str, Any]:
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
def list_cases(region_id: str | None = Query(default=None), limit: int = Query(default=500, ge=1, le=500),
               actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> list[dict[str, Any]]:
    return cases.register(region_id, limit=limit)


@router.get("/cases.xlsx")
def cases_excel(region_id: str | None = None, agency: str | None = None, status: str | None = None, district: str | None = None,
                lang: Literal["bn", "en"] = "bn", actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> Response:
    rows = cases.register(region_id, agency, status, district, limit=5000)
    return Response(cases.register_xlsx(rows, lang), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="hydrolens-cases.xlsx"'})


@router.post("/cases", status_code=201)
def create_case(payload: CaseCreateRequest, actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
    return cases.create(payload.model_dump(), actor)


@router.get("/cases/{case_id}")
def case_detail(case_id: str, actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
    return cases.load(case_id)


@router.patch("/cases/{case_id}")
def update_case(case_id: str, payload: CaseUpdateRequest, actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> dict[str, Any]:
    return cases.update(case_id, payload.model_dump(exclude_none=True), actor)


@router.get("/cases/{case_id}/dossier.pdf")
def case_dossier(case_id: str, actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> Response:
    case = cases.load(case_id)
    return Response(cases.dossier_pdf(case), media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="hydrolens-case-{case_id[:8]}.pdf"'})


class PlaceChange(BaseModel):
    listed: bool


_PLACE_STATE = {database.SCAN_WAITING: "waiting", database.SCAN_LISTED: "listed", database.SCAN_REMOVED: "removed"}


@router.get("/scanned-places")
def scanned_places(actor: dict[str, Any] = Depends(rbac.needs("upazila_reviewer"))) -> list[dict[str, Any]]:
    """Places added with Scan Anywhere, those waiting for approval first."""
    r = database.regions
    with database.engine.connect() as conn:
        rows = conn.execute(select(r.c.id, r.c.label, r.c.district, r.c.aoi_source, r.c.created_at)
                            .where(r.c.aoi_source.in_(_PLACE_STATE)).order_by(desc(r.c.created_at))).all()
    order = list(_PLACE_STATE)
    return [{"id": p.id, "label": p.label, "label_bn": bangla_names.to_bangla(p.label), "district": p.district,
             "district_bn": bangla_names.to_bangla(p.district), "state": _PLACE_STATE[p.aoi_source], "created_at": p.created_at}
            for p in sorted(rows, key=lambda p: order.index(p.aoi_source))]


@router.patch("/scanned-places/{region_id}")
def change_scanned_place(region_id: str, payload: PlaceChange,
                         actor: dict[str, Any] = Depends(rbac.needs("upazila_reviewer"))) -> dict[str, Any]:
    """List a scanned place for everyone, or take it off the list. Its checks and cases are kept."""
    r, source = database.regions, database.SCAN_LISTED if payload.listed else database.SCAN_REMOVED
    with database.engine.begin() as conn:
        done = conn.execute(r.update().where(r.c.id == region_id, r.c.aoi_source.in_(_PLACE_STATE)).values(aoi_source=source)).rowcount
    if not done:
        raise HTTPException(404, "Only places added with Scan Anywhere can be changed here.")
    rbac.record_audit(actor, action="list_place" if payload.listed else "remove_place", target_type="region", target_id=region_id)
    return {"id": region_id, "state": _PLACE_STATE[source]}


@router.get("/audit-logs")
def list_audit_logs(limit: int = Query(default=40, ge=1, le=200),
                    actor: dict[str, Any] = Depends(rbac.needs("field_inspector"))) -> list[dict[str, Any]]:
    with database.engine.connect() as conn:
        rows = conn.execute(select(database.audit_logs).order_by(desc(database.audit_logs.c.created_at)).limit(limit)).all()
    return [database.row_dict(r) for r in rows]
