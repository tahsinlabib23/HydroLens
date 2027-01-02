"""Attacks on the login, the roles, the citizen reports and the limits."""
import io
import re
import secrets
from datetime import timedelta
from typing import get_args

import pytest
from fastapi.routing import APIRoute
from sqlalchemy import select

from canalwatchai import auth, database, limits, main, security, settings

AUTH = "/api/v1/auth"


def new_password():
    return secrets.token_urlsafe(16)


@pytest.fixture
def account(client):
    """A new official: (username, password, account)."""
    def make(role="field_inspector"):
        username, password = f"u{secrets.token_hex(6)}", new_password()
        user, _ = auth.add(username, "Test Officer", role, password=password)
        return username, password, user
    return make


def log_in(client, username, password, **headers):
    """Log in without leaving the cookie in the shared client."""
    r = client.post(f"{AUTH}/login", json={"username": username, "password": password}, headers=headers)
    client.cookies.clear()
    return r


def cookie_of(r):
    return {"Cookie": f"{auth.COOKIE}={re.search(auth.COOKIE + '=([^;]+)', r.headers['set-cookie'])[1]}"}


def test_nobody_gets_a_role_by_saying_so(client):
    forged = {"X-Actor-Role": "agency_admin", "X-Actor-Name": "Boss", "X-API-Admin-Token": "anything"}
    assert client.post("/api/v1/ops/cases", json={"region_id": "chaktai", "title": "Forged"}, headers=forged).status_code == 401
    for cookie in ("agency_admin", "x" * 500, "' OR 1=1 --"):
        assert client.get("/api/v1/ops/cases", headers={"Cookie": f"{auth.COOKIE}={cookie}"}).status_code == 401


# Everything a visitor may send. A new endpoint that changes something must be added here on purpose or need a login.
OPEN_TO_ALL = {
    "/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/auth/password", "/api/v1/assistant/chat",
    "/api/v1/analyses", "/api/v1/analyses/auto-fusion", "/api/v1/analyses/{analysis_id}/feature-spectral-history",
    "/api/v1/anywhere/scan", "/api/v1/areas/at", "/api/v1/exposure/geometry", "/api/v1/observations", "/api/v1/observations/{observation_id}/photo",
    "/api/v1/reference/bank-shift/{region_id}", "/api/v1/reference/bank-shift/{region_id}/forecast",
    "/api/v1/reference/bank-shift/{region_id}/profile", "/api/v1/reference/osm-waterways/{region_id}/connectivity-scenario",
    "/api/v1/reference/spectral-history/{region_id}/jobs", "/api/v1/regions/{region_id}/microzones/locate",
    "/api/v1/telephony/sms/preview", "/api/v1/telephony/voice/{region_id}", "/api/v1/telephony/action/{region_id}",
    "/api/v1/telephony/observation/{region_id}", "/api/v1/telephony/status",
}


def all_routes(app):
    def walk(routes):
        for r in routes:
            if isinstance(r, APIRoute):
                yield r.path, r.methods
            elif hasattr(r, "original_router"):
                yield from walk(r.original_router.routes)
    found = list(walk(app.routes))
    return found or []


def test_every_other_change_needs_a_login(client):
    routes = all_routes(client.app)
    assert len(routes) > 80 and any(p == "/api/v1/ops/cases" for p, _ in routes)  # the list is whole
    checked = 0
    for path, methods in routes:
        for method in methods - {"GET", "HEAD", "OPTIONS"}:
            if path in OPEN_TO_ALL:
                continue
            r = client.request(method, re.sub(r"\{region_id\}", "chaktai", re.sub(r"\{(?!region_id)[^}]+\}", "x", path)), json={})
            assert r.status_code == 401, (method, path, r.status_code)
            checked += 1
    assert checked >= 18
    for path in ("ops/overview", "ops/cases", "ops/cases/x", "ops/cases/x/dossier.pdf", "ops/audit-logs", "auth/accounts", "health/ops"):
        assert client.get(f"/api/v1/{path}").status_code == 401, path


def test_each_role_stops_where_it_should(client, login_as):
    inspector, reviewer, admin = (login_as(r) for r in auth.ROLES)
    review = lambda h: client.patch("/api/v1/observations/none", json={"status": "field_verified"}, headers=h).status_code  # noqa: E731
    assert [review(h) for h in (inspector, reviewer, admin)] == [403, 404, 404]
    accounts = lambda h: client.get(f"{AUTH}/accounts", headers=h).status_code  # noqa: E731
    assert [accounts(h) for h in (inspector, reviewer, admin)] == [403, 403, 200]
    sms = {"region_id": "chaktai", "to_number": "+8801000000000", "body": "hello"}
    assert client.post("/api/v1/telephony/sms/send", json=sms, headers=reviewer).status_code == 403


def test_login_cookie_and_logout(client, account):
    username, password, user = account("upazila_reviewer")
    r = log_in(client, username.upper(), password)
    assert r.status_code == 200 and "password" not in str(r.json()["user"]).replace("must_change_password", "")
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "secure" not in cookie
    me = cookie_of(r)
    assert client.get(f"{AUTH}/me", headers=me).json()["user"]["username"] == username
    with database.engine.connect() as conn:  # neither secret is in the database
        kept = [str(x) for row in conn.execute(select(database.sessions)).all() for x in row]
        kept += [str(x) for row in conn.execute(select(database.users)).all() for x in row]
    assert me["Cookie"].split("=", 1)[1] not in kept and not any(password in x for x in kept)
    assert client.post(f"{AUTH}/logout", headers=me).status_code == 200
    client.cookies.clear()
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 401  # a copied cookie is dead too
    assert client.get(f"{AUTH}/me").json() == {"user": None}


def test_cookie_is_secure_on_https(client, account, monkeypatch):
    from canalwatchai import settings
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", "https://example.test")
    username, password, _ = account()
    r = log_in(client, username, password)
    assert "secure" in r.headers["set-cookie"].lower() and "strict-transport-security" in r.headers


def test_wrong_logins_look_the_same_and_are_limited(client, account):
    username, password, _ = account()
    wrong, unknown = log_in(client, username, "not-the-password"), log_in(client, "nobody-here", "not-the-password")
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json()) == (401, {"detail": "wrong_login"})
    assert [log_in(client, username, "guess-%d" % i).status_code for i in range(6)] == [401] * 5 + [429]
    assert log_in(client, username, password).status_code == 429  # even the right one, from this address
    other, other_password, _ = account()
    assert log_in(client, other, other_password).status_code == 200


def test_right_logins_are_not_counted(client, account):
    username, password, _ = account()
    assert {log_in(client, username, password).status_code for _ in range(9)} == {200}


def test_blocking_works_at_once(client, account, login_as):
    username, password, user = account("agency_admin")
    me, admin = cookie_of(log_in(client, username, password)), login_as("agency_admin")
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 200
    assert client.patch(f"{AUTH}/accounts/{user['id']}", json={"active": False}, headers=admin).status_code == 200
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 401
    assert log_in(client, username, password).status_code == 401
    client.patch(f"{AUTH}/accounts/{user['id']}", json={"active": True}, headers=admin)
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 401  # the old login stays dead


def test_a_changed_role_works_at_once(client, account, login_as):
    username, password, user = account("upazila_reviewer")
    me, admin = cookie_of(log_in(client, username, password)), login_as("agency_admin")
    assert client.post("/api/v1/ops/retrain-cycle", headers=me).status_code == 200
    client.patch(f"{AUTH}/accounts/{user['id']}", json={"role": "field_inspector"}, headers=admin)
    assert client.post("/api/v1/ops/retrain-cycle", headers=me).status_code == 403


@pytest.mark.parametrize("column, age", [("last_seen_at", auth.IDLE), ("expires_at", timedelta(0))])
def test_old_logins_end(client, account, column, age):
    _, _, user = account()
    me = {"Cookie": f"{auth.COOKIE}={auth.start_session(user['id'])}"}
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 200
    past = (auth._now() - age - timedelta(minutes=1)).isoformat()
    with database.engine.begin() as conn:
        conn.execute(database.sessions.update().where(database.sessions.c.user_id == user["id"]).values({column: past}))
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 401


def test_new_account_must_choose_its_own_password(client, login_as):
    admin, username = login_as("agency_admin"), f"n{secrets.token_hex(5)}"
    made = client.post(f"{AUTH}/accounts", json={"username": username, "name": "করিম", "role": "upazila_reviewer"}, headers=admin)
    assert made.status_code == 201
    temporary = made.json()["temporary_password"]
    r = log_in(client, username, temporary)
    me = cookie_of(r)
    assert r.json()["user"]["must_change_password"] is True
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 401  # nothing else until then
    change = lambda old, new: client.post(f"{AUTH}/password", json={"current_password": old, "new_password": new}, headers=me)  # noqa: E731
    assert change("wrong-password", new_password()).status_code == 403
    for bad in (temporary, "short", "password123", f"{username}2026", "aaaaaaaaaaaa"):
        assert change(temporary, bad).status_code == 422, bad
    elsewhere = cookie_of(log_in(client, username, temporary))
    good = new_password()
    assert change(temporary, good).status_code == 200
    assert client.get("/api/v1/ops/cases", headers=me).status_code == 200
    assert client.get(f"{AUTH}/me", headers=elsewhere).json()["user"] is None  # logged out everywhere else
    assert log_in(client, username, temporary).status_code == 401 and log_in(client, username, good).status_code == 200
    again = client.post(f"{AUTH}/accounts", json={"username": username, "name": "Other", "role": "field_inspector"}, headers=admin)
    assert (again.status_code, again.json()["detail"]) == (409, "username_taken")


def test_admin_cannot_lock_everyone_out(client, login_as):
    admin = login_as("agency_admin")
    my_id = client.get(f"{AUTH}/me", headers=admin).json()["user"]["id"]
    assert client.patch(f"{AUTH}/accounts/{my_id}", json={"active": False}, headers=admin).status_code == 409
    with database.engine.connect() as conn:
        others = [r.id for r in conn.execute(select(database.users).where(
            database.users.c.role == "agency_admin", database.users.c.active.is_(True), database.users.c.id != my_id))]
    try:
        for other in others:
            assert client.patch(f"{AUTH}/accounts/{other}", json={"active": False}, headers=admin).status_code == 200
        from fastapi import HTTPException
        for change in ({"active": False}, {"role": "field_inspector"}):
            with pytest.raises(HTTPException) as err:
                auth.change(my_id, dict(change))
            assert err.value.detail == "last_admin"
        assert client.get(f"{AUTH}/accounts", headers=admin).status_code == 200  # nothing was changed
    finally:
        for other in others:
            auth.change(other, {"active": True})


def test_the_record_names_the_account_not_what_was_typed(client, account):
    username, password, _ = account()
    me = cookie_of(log_in(client, username, password))
    client.post("/api/v1/ops/cases", json={"region_id": "chaktai", "title": "Recorded case"}, headers={**me, "X-Actor-Name": "Someone Else"})
    entry = client.get("/api/v1/ops/audit-logs", headers=me).json()[0]
    assert (entry["action"], entry["actor_username"], entry["actor_name"]) == ("create_case", username, "Test Officer")
    assert not re.search(password, str(client.get("/api/v1/ops/audit-logs", headers=me).json()))


def test_requests_from_other_websites_are_refused(client, login_as):
    me, case = login_as("upazila_reviewer"), {"region_id": "chaktai", "title": "From elsewhere"}
    send = lambda **h: client.post("/api/v1/ops/cases", json=case, headers={**me, **{k.replace("_", "-"): v for k, v in h.items()}}).status_code  # noqa: E731
    assert send(Origin="https://evil.example") == send(Origin="null") == send(Sec_Fetch_Site="cross-site") == 403
    assert send(Origin="http://testserver.evil.example") == 403
    assert send(Origin="http://testserver") == send() == 201


def test_safety_headers_and_no_outside_scripts(client):
    for path in ("/", "/legacy", "/api/v1/regions", "/api/v1/ops/cases", "/nothing-here"):
        h = client.get(path).headers
        assert "script-src 'self';" in h["content-security-policy"] and "frame-ancestors 'none'" in h["content-security-policy"], path
        assert h["x-content-type-options"] == "nosniff" and h["x-frame-options"] == "DENY"
    assert client.get("/api/docs").status_code == 404
    assert client.get("/api/v1/observations?region_id=chaktai").headers["cache-control"] == "no-store"


def test_a_body_without_a_size_is_refused(client):
    r = client.post("/api/v1/observations?region_id=chaktai", content=iter([b"x" * 10]), headers={"content-type": "application/json"})
    assert r.status_code == 411


# ---------------------------------------------------------------- citizen reports

SECRET = "Call Karim on 01700-000000"


def photo_with_place(size=(60, 40)):
    from PIL import Image
    exif = Image.Exif()
    exif[0x010F] = "SecretPhone"
    exif.get_ifd(0x8825)[1] = "N"
    out = io.BytesIO()
    Image.new("RGB", size, "green").save(out, "JPEG", exif=exif)
    return out.getvalue()


def report(client, **extra):
    r = client.post("/api/v1/observations?region_id=chaktai", json={"reporter": "Secret Reporter", "category": "blockage_or_dumping",
                    "note": SECRET, "geometry": {"type": "Point", "coordinates": [91.8475, 22.3352]}, **extra})
    assert r.status_code == 201, r.text
    return r.json()


def seen(client, rid, headers=None):
    return next((o for o in client.get("/api/v1/observations?region_id=chaktai", headers=headers or {}).json() if o["id"] == rid), None)


def test_reports_hide_private_details_until_checked(client, login_as):
    inspector, reviewer = login_as("field_inspector"), login_as("upazila_reviewer")
    sent = report(client)
    rid, key = sent["id"], sent["photo_key"]
    upload = lambda k, data=None: client.post(f"/api/v1/observations/{rid}/photo", files={"file": ("a.jpg", data or photo_with_place(), "image/jpeg")},  # noqa: E731
                                              headers={"X-Photo-Key": k}).status_code
    assert upload("") == upload("wrong") == 403
    assert upload(key, b"<script>alert(1)</script>") == 400
    assert upload(key) == 200 and upload(key) == 409  # cannot be swapped later
    listed = client.get("/api/v1/observations?region_id=chaktai").text
    assert SECRET not in listed and "Secret Reporter" not in listed and "photo_key" not in listed
    assert client.get(f"/api/v1/observations/{rid}/photo").status_code == 404
    full = seen(client, rid, inspector)
    assert full["note"] == SECRET and full["reporter"] == "Secret Reporter" and "photo_key_hash" not in full
    picture = client.get(f"/api/v1/observations/{rid}/photo", headers=inspector)
    assert picture.status_code == 200 and b"SecretPhone" not in picture.content and b"Exif" not in picture.content

    review = lambda s: client.patch(f"/api/v1/observations/{rid}", json={"status": s}, headers=reviewer)  # noqa: E731
    assert "photo_key" not in review("field_verified").text
    assert seen(client, rid)["note"] == SECRET and "reporter" not in seen(client, rid)
    assert client.get(f"/api/v1/observations/{rid}/photo").status_code == 200
    review("not_verified")
    assert seen(client, rid) is None and client.get(f"/api/v1/observations/{rid}/photo").status_code == 404


def test_reporter_name_is_nowhere_public(client):
    report(client)
    for path in ("/api/v1/observations/geojson?region_id=chaktai", "/api/v1/feeds/status", "/api/v1/regions/chaktai"):
        text = client.get(path).text
        assert "Secret Reporter" not in text and SECRET not in text, path


def test_huge_pictures_are_refused(client, monkeypatch):
    from canalwatchai.controllers import media_controller
    monkeypatch.setattr(media_controller, "MAX_PIXELS", 1000)
    sent = report(client)
    r = client.post(f"/api/v1/observations/{sent['id']}/photo", files={"file": ("a.jpg", photo_with_place(), "image/jpeg")},
                    headers={"X-Photo-Key": sent["photo_key"]})
    assert r.status_code == 413


def test_report_flood_stops(client):
    body = {"category": "flooding", "note": "again"}
    codes = [client.post("/api/v1/observations?region_id=chaktai", json=body).status_code for _ in range(security.REPORTS_PER_HOUR + 1)]
    assert codes[:-1] == [201] * security.REPORTS_PER_HOUR and codes[-1] == 429


def test_scan_flood_stops(client, login_as):
    send = lambda h=None: client.post("/api/v1/analyses", json={}, headers=h or {}).status_code  # noqa: E731
    codes = [send() for _ in range(security.SCANS_PER_HOUR + 1)]
    assert set(codes[:-1]) == {422} and codes[-1] == 429  # empty requests: nothing really runs
    ids = [database.create_job("analysis", "chaktai", {}) for _ in range(security.MAX_JOBS)]
    limits.reset()
    r = client.post("/api/v1/analyses", json={})
    for i in ids:
        database.update_job(i, state="failed", progress=100, message="test")
    assert (r.status_code, r.json()["detail"]) == (429, "busy")
    assert send(login_as("field_inspector")) == 422


def test_general_speed_limit(client, monkeypatch):
    monkeypatch.setattr(security, "API_PER_MINUTE", 5)
    assert [client.get("/api/v1/auth/me").status_code for _ in range(6)] == [200] * 5 + [429]


def test_one_visitor_cannot_use_up_the_assistant(monkeypatch, tmp_path):
    from canalwatchai import assistant, settings
    monkeypatch.setattr(assistant, "PER_MINUTE", 1000)
    monkeypatch.setattr(assistant, "_usage_path", lambda: tmp_path / "usage.json")
    monkeypatch.setattr(settings, "ASSISTANT_DAILY_LIMIT", 100)
    monkeypatch.setattr(assistant, "_recent", {})
    for _ in range(assistant.VISITOR_PER_DAY):
        assistant.take_turn("1.1.1.1")
    with pytest.raises(assistant.AssistantError) as err:
        assistant.take_turn("1.1.1.1")
    assert err.value.code == "visitor_limit"
    assistant.take_turn("2.2.2.2")
    assistant.take_turn("1.1.1.1", official=True)


def test_admin_command(client, monkeypatch, capsys):
    import manage_accounts
    username, first, second = f"c{secrets.token_hex(5)}", new_password(), new_password()
    typed = iter(["short", first, "different", first, first])
    monkeypatch.setattr("builtins.input", lambda q: username if "Login" in q else "Server Admin")
    monkeypatch.setattr(manage_accounts.getpass, "getpass", lambda q: next(typed))
    monkeypatch.setattr("sys.argv", ["x", "add-admin"])
    assert manage_accounts.main() == 0 and log_in(client, username, first).json()["user"]["role"] == "agency_admin"
    monkeypatch.setattr(manage_accounts.getpass, "getpass", lambda q: second)
    monkeypatch.setattr("sys.argv", ["x", "reset", username])
    assert manage_accounts.main() == 0
    assert log_in(client, username, first).status_code == 401 and log_in(client, username, second).status_code == 200
    out = capsys.readouterr().out
    assert first not in out and second not in out


def test_report_type_cannot_carry_free_text(client):
    url = "/api/v1/observations?region_id=chaktai"
    assert client.post(url, json={"category": "CALL 01700 CHEAP LOANS", "note": "x y"}).status_code == 422
    page = (settings.ROOT_DIR / "frontend/src/components/community/CommunityPanel.tsx").read_text(encoding="utf8")
    old = (settings.ROOT_DIR / "index.html").read_text(encoding="utf8").split('name="kind"')[1].split("</select>")[0]
    offered = set(re.findall(r"^    id: '(\w+)',", page, re.M)) | set(re.findall(r'value="(\w+)"', old))
    assert len(offered) >= 9 and offered <= set(get_args(main.ReportType))
