"""Accounts and login for officials. Visitors need no account.

An admin makes each account; nobody can sign up. The first admin is made on the computer that runs the app:
    python scripts/manage_accounts.py add-admin
Passwords are kept only as salted scrypt hashes, and login tokens only as SHA-256 hashes, so a copy of the database
does not let anyone log in. The role is read from the database on every request, so blocking an account works at once.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from . import database

COOKIE = "hydrolens_session"
ROLES = ("field_inspector", "upazila_reviewer", "agency_admin")
IDLE, LONGEST = timedelta(hours=12), timedelta(days=7)
MIN_LENGTH, MAX_LENGTH = 10, 128
_N, _R, _P = 2 ** 15, 8, 3  # OWASP's scrypt setting for 32 MB; about 0.2 s a try
_working = threading.BoundedSemaphore(3)  # a flood of logins must not use up the memory
_users, _sessions = database.users, database.sessions
_COMMON = ("password", "qwerty", "123456", "111111", "000000", "abcdef", "bangladesh", "hydrolens", "canalwatch", "admin", "letmein", "iloveyou")


# ---------------------------------------------------------------- passwords

def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    with _working:
        return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=n, r=r, p=p, maxmem=256 * n * r, dklen=32)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, _N, _R, _P)
    return "$".join(["scrypt", str(_N), str(_R), str(_P), base64.b64encode(salt).decode(), base64.b64encode(digest).decode()])


def password_matches(password: str, stored: str) -> bool:
    try:
        kind, n, r, p, salt, digest = stored.split("$")
        if kind != "scrypt" or len(password) > MAX_LENGTH:
            return False
        return hmac.compare_digest(_scrypt(password, base64.b64decode(salt), int(n), int(r), int(p)), base64.b64decode(digest))
    except (ValueError, TypeError):
        return False


_NOBODY = hash_password(secrets.token_urlsafe(16))  # checked for unknown names, so they take as long as real ones


def check_password_rules(password: str, username: str) -> None:
    low = password.lower()
    if not MIN_LENGTH <= len(password) <= MAX_LENGTH:
        raise HTTPException(422, "password_length")
    rest = low.replace(username.lower(), "")
    for word in _COMMON:
        rest = rest.replace(word, "")
    if len(rest) < 5 or len(set(low)) < 5:  # little left once the name and common words are taken out
        raise HTTPException(422, "password_easy")


def temporary_password() -> str:
    letters = "abcdefghjkmnpqrstuvwxyz23456789"  # no look-alikes: it is read out or copied by hand
    return "-".join("".join(secrets.choice(letters) for _ in range(4)) for _ in range(4))


# ---------------------------------------------------------------- accounts

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def clean_username(username: str) -> str:
    name = username.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]{2,39}", name):
        raise HTTPException(422, "bad_username")
    return name


def public(user: dict[str, Any]) -> dict[str, Any]:
    return {k: user[k] for k in ("id", "username", "name", "agency", "role", "active", "must_change_password",
                                 "created_at", "last_login_at")}


def get(user_id: str) -> dict[str, Any]:
    with database.engine.connect() as conn:
        user = database.row_dict(conn.execute(select(_users).where(_users.c.id == user_id)).first())
    if not user:
        raise HTTPException(404, "Account not found.")
    return user


def listing() -> list[dict[str, Any]]:
    with database.engine.connect() as conn:
        return [public(database.row_dict(r)) for r in conn.execute(select(_users).order_by(_users.c.name)).all()]


def add(username: str, name: str, role: str, *, agency: str | None = None, password: str | None = None) -> tuple[dict[str, Any], str | None]:
    """Make an account. Without a password a temporary one is made, which must be changed at the first login."""
    username, name = clean_username(username), name.strip()
    if not 2 <= len(name) <= 120:
        raise HTTPException(422, "bad_name")
    if role not in ROLES:
        raise HTTPException(422, "bad_role")
    if password is not None:
        check_password_rules(password, username)
    temporary = None if password is not None else temporary_password()
    now = database.now_iso()
    user = {"id": str(uuid4()), "username": username, "name": name, "agency": (agency or "").strip()[:80] or None, "role": role,
            "password_hash": hash_password(password if password is not None else temporary), "active": True,
            "must_change_password": temporary is not None, "created_at": now, "updated_at": now, "last_login_at": None}
    try:
        with database.engine.begin() as conn:
            conn.execute(_users.insert().values(**user))
    except IntegrityError as exc:
        raise HTTPException(409, "username_taken") from exc
    return public(user), temporary


def change(user_id: str, values: dict[str, Any]) -> dict[str, Any]:
    """Change name, agency, role or active. The last working admin cannot be blocked or moved to another role."""
    if "role" in values and values["role"] not in ROLES:
        raise HTTPException(422, "bad_role")
    if "name" in values:
        values["name"] = values["name"].strip()
        if not 2 <= len(values["name"]) <= 120:
            raise HTTPException(422, "bad_name")
    with database.engine.begin() as conn:
        # lock the admins (on SQLite the write below does it), so two of them cannot remove each other at the same moment
        conn.execute(select(_users.c.id).where(_users.c.role == "agency_admin").order_by(_users.c.id).with_for_update()).all()
        if not conn.execute(_users.update().where(_users.c.id == user_id).values(**values, updated_at=database.now_iso())).rowcount:
            raise HTTPException(404, "Account not found.")
        admins = conn.execute(select(func.count()).select_from(_users).where(
            _users.c.role == "agency_admin", _users.c.active.is_(True))).scalar_one()
        if not admins:
            raise HTTPException(409, "last_admin")  # undoes the change
        if values.get("active") is False:
            conn.execute(_sessions.delete().where(_sessions.c.user_id == user_id))
    return public(get(user_id))


def set_password(user: dict[str, Any], password: str | None, keep_token: str | None = None) -> str | None:
    """Set a new password and log the account out everywhere else. None makes a temporary one and returns it."""
    temporary = None
    if password is None:
        temporary = password = temporary_password()
    else:
        check_password_rules(password, user["username"])
    hashed = hash_password(password)
    with database.engine.begin() as conn:
        conn.execute(_users.update().where(_users.c.id == user["id"]).values(
            password_hash=hashed, must_change_password=temporary is not None, updated_at=database.now_iso()))
        conn.execute(_sessions.delete().where(_sessions.c.user_id == user["id"],
                                              _sessions.c.token_hash != (_hash(keep_token) if keep_token else "")))
    return temporary


# ---------------------------------------------------------------- login sessions

def check_login(username: str, password: str) -> dict[str, Any] | None:
    with database.engine.connect() as conn:
        user = database.row_dict(conn.execute(select(_users).where(_users.c.username == username.strip().lower())).first())
    right = password_matches(password, user["password_hash"] if user else _NOBODY)
    return user if user and right and user["active"] else None


def start_session(user_id: str) -> str:
    token, now = secrets.token_urlsafe(32), _now()
    with database.engine.begin() as conn:
        conn.execute(_sessions.delete().where(_sessions.c.expires_at < now.isoformat()))
        conn.execute(_sessions.insert().values(token_hash=_hash(token), user_id=user_id, created_at=now.isoformat(),
                                               last_seen_at=now.isoformat(), expires_at=(now + LONGEST).isoformat()))
        conn.execute(_users.update().where(_users.c.id == user_id).values(last_login_at=database.now_iso()))
    return token


def end_session(token: str | None) -> None:
    if token:
        with database.engine.begin() as conn:
            conn.execute(_sessions.delete().where(_sessions.c.token_hash == _hash(token)))


def user_for(token: str | None) -> dict[str, Any] | None:
    if not token or len(token) > 200:
        return None
    now = _now()
    with database.engine.connect() as conn:
        row = database.row_dict(conn.execute(
            select(_users, _sessions.c.expires_at, _sessions.c.last_seen_at)
            .join(_sessions, _sessions.c.user_id == _users.c.id).where(_sessions.c.token_hash == _hash(token))).first())
    if not row or not row["active"]:
        return None
    seen = datetime.fromisoformat(row["last_seen_at"])
    if now > datetime.fromisoformat(row["expires_at"]) or now - seen > IDLE:
        end_session(token)
        return None
    if now - seen > timedelta(minutes=5):  # not on every request: that would be a database write each time
        with database.engine.begin() as conn:
            conn.execute(_sessions.update().where(_sessions.c.token_hash == _hash(token)).values(last_seen_at=now.isoformat()))
    return row
