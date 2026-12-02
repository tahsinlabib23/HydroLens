"""MVC Controller: Provider-ready SMS alert preview and dispatch."""
from __future__ import annotations

import hmac
import logging
from typing import Any

from fastapi import APIRouter, Header, HTTPException
from sqlalchemy import select

from .. import settings, sms
from ..models import SMSPreviewRequest, SMSSendRequest, engine, regions, row_dict

logger = logging.getLogger("canalwatchai")
router = APIRouter(tags=["telephony"])


def _get_region(region_id: str) -> dict[str, Any]:
    with engine.connect() as connection:
        row = connection.execute(select(regions).where(regions.c.id == region_id)).first()
    if row is None:
        raise HTTPException(404, f"Unknown monitoring area: {region_id}")
    return row_dict(row)


def _require_admin(token: str | None) -> None:
    if not settings.API_ADMIN_TOKEN:
        raise HTTPException(503, "Admin actions are disabled. Set a long random API_ADMIN_TOKEN in .env first.")
    if not token or not hmac.compare_digest(token, settings.API_ADMIN_TOKEN):
        raise HTTPException(401, "Admin token is missing or invalid.")


@router.post("/api/v1/telephony/sms/preview")
def preview_sms(payload: SMSPreviewRequest) -> dict[str, Any]:
    region = _get_region(payload.region_id)
    return sms.render_preview(
        region_label=region["label"],
        template_id=payload.template_id,
        language=payload.language,
        zone_code=payload.zone_code,
        custom_note=payload.custom_note,
    )


@router.post("/api/v1/telephony/sms/send", status_code=202)
def send_sms_alert(payload: SMSSendRequest, x_api_admin_token: str | None = Header(default=None)) -> dict[str, Any]:
    _require_admin(x_api_admin_token)
    _get_region(payload.region_id)
    try:
        return sms.send_sms(payload.to_number, payload.body)
    except (RuntimeError, PermissionError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("SMS gateway request failed")
        raise HTTPException(502, f"SMS request failed: {type(exc).__name__}.") from exc
