"""MVC Controller: login, and the accounts that an admin manages (canalwatchai/auth.py)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .. import auth, limits, rbac, security

router = APIRouter(prefix="/api/v1/auth", tags=["accounts"])
QUARTER = 900  # seconds
ADMIN = Depends(rbac.needs("agency_admin"))


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=auth.MAX_LENGTH)


class PasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=auth.MAX_LENGTH)
    new_password: str = Field(min_length=1, max_length=auth.MAX_LENGTH)


class AccountRequest(BaseModel):
    username: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=120)
    agency: str | None = Field(default=None, max_length=80)
    role: str


class AccountChange(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    agency: str | None = Field(default=None, max_length=80)
    role: str | None = None
    active: bool | None = None


def _me(user: dict[str, Any] | None) -> dict[str, Any]:
    return {"user": {k: user[k] for k in ("id", "username", "name", "agency", "role", "must_change_password")} if user else None}


def _logged_in(request: Request) -> dict[str, Any]:
    user = auth.user_for(request.cookies.get(auth.COOKIE))
    if user is None:
        raise HTTPException(401, "login_required")
    return user


def _try_password(request: Request, username: str, password: str) -> dict[str, Any] | None:
    """Only wrong passwords count. The limit for one name is higher from everywhere than from one address, so a
    stranger cannot easily keep an official out by guessing wrongly on purpose."""
    who, name = limits.client(request), username.strip().lower()[:80]
    keys = ((f"login:{who}:{name}", 6), (f"login:{who}", 30), (f"login-name:{name}", 60))
    if any(limits.full(key, most, QUARTER) for key, most in keys):
        raise HTTPException(429, "too_many_logins", headers={"Retry-After": str(QUARTER)})
    for key, _ in keys:  # counted before checking, so many tries at the same moment cannot slip past
        limits.count(key, QUARTER)
    user = auth.check_login(username, password)
    if user:
        for key, _ in keys:
            limits.uncount(key)
    return user


@router.get("/me")
def me(request: Request) -> dict[str, Any]:
    return _me(auth.user_for(request.cookies.get(auth.COOKIE)))


@router.post("/login")
def login(payload: LoginRequest, request: Request, response: Response) -> dict[str, Any]:
    user = _try_password(request, payload.username, payload.password)
    if user is None:
        raise HTTPException(401, "wrong_login")
    auth.end_session(request.cookies.get(auth.COOKIE))
    security.set_login_cookie(request, response, auth.start_session(user["id"]))
    rbac.record_audit(user, action="login", target_type="account", target_id=user["id"])
    return _me(user)


@router.post("/logout")
def logout(request: Request, response: Response) -> dict[str, Any]:
    auth.end_session(request.cookies.get(auth.COOKIE))
    response.delete_cookie(auth.COOKIE, path="/", httponly=True, samesite="strict", secure=security.is_https(request))
    return _me(None)


@router.post("/password")
def change_password(payload: PasswordRequest, request: Request) -> dict[str, Any]:
    user = _logged_in(request)
    if _try_password(request, user["username"], payload.current_password) is None:
        raise HTTPException(403, "wrong_password")
    if payload.new_password == payload.current_password:
        raise HTTPException(422, "same_password")
    auth.set_password(user, payload.new_password, keep_token=request.cookies.get(auth.COOKIE))
    rbac.record_audit(user, action="change_password", target_type="account", target_id=user["id"])
    return _me(auth.get(user["id"]))


@router.get("/accounts")
def accounts(actor: dict[str, Any] = ADMIN) -> list[dict[str, Any]]:
    return auth.listing()


@router.post("/accounts", status_code=201)
def add_account(payload: AccountRequest, actor: dict[str, Any] = ADMIN) -> dict[str, Any]:
    user, temporary = auth.add(payload.username, payload.name, payload.role, agency=payload.agency)
    rbac.record_audit(actor, action="add_account", target_type="account", target_id=user["id"],
                      detail={"username": user["username"], "role": user["role"]})
    return {"account": user, "temporary_password": temporary}


@router.patch("/accounts/{user_id}")
def change_account(user_id: str, payload: AccountChange, actor: dict[str, Any] = ADMIN) -> dict[str, Any]:
    values = payload.model_dump(exclude_none=True)
    if not values:
        raise HTTPException(422, "Nothing to change.")
    if user_id == actor["id"] and ("role" in values or "active" in values):
        raise HTTPException(409, "own_account")
    user = auth.change(user_id, dict(values))
    rbac.record_audit(actor, action="change_account", target_type="account", target_id=user_id,
                      detail={"username": user["username"], **values})
    return user


@router.post("/accounts/{user_id}/reset-password")
def reset_password(user_id: str, actor: dict[str, Any] = ADMIN) -> dict[str, Any]:
    if user_id == actor["id"]:
        raise HTTPException(409, "own_account")
    user = auth.get(user_id)
    temporary = auth.set_password(user, None)
    rbac.record_audit(actor, action="reset_password", target_type="account", target_id=user_id, detail={"username": user["username"]})
    return {"temporary_password": temporary}
