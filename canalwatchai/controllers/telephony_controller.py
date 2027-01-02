"""MVC Controller: Provider-ready SMS alert preview and dispatch."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select

from .. import bangla_names, rbac, sms
from ..models import SMSPreviewRequest, SMSSendRequest, engine, regions, row_dict

logger = logging.getLogger("canalwatchai")
router = APIRouter(tags=["telephony"])


def _get_region(region_id: str) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(regions).where(regions.c.id == region_id)).first()
    if row is None:
        raise HTTPException(404, f"Unknown monitoring area: {region_id}")
    return row_dict(row)


@router.post("/api/v1/telephony/sms/preview")
def preview_sms(payload: SMSPreviewRequest) -> dict[str, Any]:
    region = _get_region(payload.region_id)
    return sms.render_preview(
        region_label=region["label"],
        region_label_bn=bangla_names.to_bangla(region["label"]),
        template_id=payload.template_id,
        language=payload.language,
        zone_code=payload.zone_code,
        custom_note=payload.custom_note,
    )


@router.post("/api/v1/telephony/sms/send", status_code=202)
def send_sms_alert(payload: SMSSendRequest, actor: dict[str, Any] = Depends(rbac.needs("agency_admin"))) -> dict[str, Any]:
    _get_region(payload.region_id)
    rbac.record_audit(actor, action="send_sms", target_type="region", target_id=payload.region_id)
    try:
        return sms.send_sms(payload.to_number, payload.body)
    except (RuntimeError, PermissionError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("SMS gateway request failed")
        raise HTTPException(502, f"SMS request failed: {type(exc).__name__}.") from exc
