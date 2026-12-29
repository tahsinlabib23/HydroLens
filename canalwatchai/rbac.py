"""Who is asking, what their role may do, and the record of what officials did.

The role comes only from the login (canalwatchai/auth.py). Nothing the browser says about itself is believed.
"""
from __future__ import annotations

from typing import Any, Callable
from uuid import uuid4

from fastapi import HTTPException, Request

from . import auth, database

ROLES = ("public_viewer", *auth.ROLES)
ROLE_RANK = {role: idx for idx, role in enumerate(ROLES)}
VISITOR = {"id": None, "username": None, "role": "public_viewer", "name": "Visitor"}


def resolve_actor(request: Request) -> dict[str, Any]:
    """The person logged in, or a visitor. An account with a temporary password is a visitor until it is changed."""
    user = auth.user_for(request.cookies.get(auth.COOKIE))
    if user is None or user["must_change_password"]:
        return dict(VISITOR)
    return {"id": user["id"], "username": user["username"], "role": user["role"], "name": user["name"]}


def is_official(actor: dict[str, Any]) -> bool:
    return ROLE_RANK.get(actor["role"], 0) > 0


def require_role(actor: dict[str, Any], min_role: str) -> None:
    if ROLE_RANK.get(actor["role"], 0) >= ROLE_RANK[min_role]:
        return
    if not is_official(actor):
        raise HTTPException(401, "login_required")
    raise HTTPException(403, "role_too_low")


def needs(min_role: str) -> Callable[[Request], dict[str, Any]]:
    """For Depends(): lets the request through only for this role or a higher one, and gives the person."""
    def check(request: Request) -> dict[str, Any]:
        actor = resolve_actor(request)
        require_role(actor, min_role)
        return actor
    return check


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
        "actor_username": actor.get("username"),
        "action": action,
        "target_type": target_type,
        "target_id": target_id,
        "detail_json": detail or {},
        "created_at": database.now_iso(),
    }
    with database.engine.begin() as conn:
        conn.execute(database.audit_logs.insert().values(**entry))
    return entry
