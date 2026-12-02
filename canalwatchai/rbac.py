"""Role-Based Access Control (RBAC) & Immutable Audit Trail for Government Operations."""
from __future__ import annotations

import hmac
from typing import Any
from uuid import uuid4

from fastapi import Header, HTTPException

from . import database, settings

ROLES = ("public_viewer", "field_inspector", "upazila_reviewer", "agency_admin")
ROLE_RANK = {role: idx for idx, role in enumerate(ROLES)}


def resolve_actor(
    x_actor_role: str | None = Header(default="field_inspector"),
    x_actor_name: str | None = Header(default="Field Officer"),
    x_api_admin_token: str | None = Header(default=None),
) -> dict[str, Any]:
    role = (x_actor_role or "field_inspector").strip().lower()
    if role not in ROLE_RANK:
        role = "public_viewer"
    name = (x_actor_name or "Field Officer").strip()[:120] or "Field Officer"
    token_configured = bool(settings.API_ADMIN_TOKEN)
    token_valid = (
        bool(x_api_admin_token)
        and token_configured
        and hmac.compare_digest(x_api_admin_token.strip(), settings.API_ADMIN_TOKEN)
    )
    return {
        "role": role,
        "name": name,
        "token_configured": token_configured,
        "token_valid": token_valid,
    }


def require_role(actor: dict[str, Any], min_role: str) -> None:
    if ROLE_RANK.get(actor["role"], 0) < ROLE_RANK.get(min_role, 0):
        raise HTTPException(403, f"Role '{actor['role']}' is not authorized; requires '{min_role}' or higher.")
    if ROLE_RANK.get(min_role, 0) >= ROLE_RANK["upazila_reviewer"]:
        if actor["token_configured"] and not actor["token_valid"]:
            raise HTTPException(401, "Valid X-API-Admin-Token is required for reviewer/admin actions.")


def record_audit(
    actor: dict[str, Any],
    *,
    action: str,
    target_type: str,
    target_id: str,
    detail: dict[str, Any] | None = None,
) -> dict[str, Any]:
    entry = {
        "id": str(uuid4()),
        "actor_role": actor.get("role", "system"),
        "actor_name": actor.get("name", "System"),
        "action": action,
        "target_type": target_type,
        "target_id": target_id,
        "detail_json": detail or {},
        "created_at": database.now_iso(),
    }
    with database.engine.begin() as conn:
        conn.execute(database.audit_logs.insert().values(**entry))
    return entry
