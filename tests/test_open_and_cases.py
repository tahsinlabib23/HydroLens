"""All-places case list, cases opened from reports, report progress, open data, the alert feed and the public summary."""
import io
import json
import xml.etree.ElementTree as ET
import zipfile
from datetime import date

import pytest

from canalwatchai import alerts, areas, database, open_data, retention, settings

KEY = "k" * 40


def send(client, region="chaktai", **extra):
    r = client.post(f"/api/v1/observations?region_id={region}", json={"category": "bare_fill", "note": "Soil dumped, call 01700000000",
                                                                      "reporter": "Secret Name", **extra})
    assert r.status_code == 201, r.text
    return r.json()


def test_a_report_sent_twice_is_stored_once(client):
    one, two = send(client, send_key=KEY), send(client, send_key=KEY)
    assert one["id"] == two["id"] and one["photo_key"] == two["photo_key"] == KEY
    assert "photo_key_hash" not in two
    assert send(client)["id"] != send(client)["id"]
    assert client.post("/api/v1/observations?region_id=chaktai", json={"category": "bare_fill", "note": "abc", "send_key": "short"}).status_code == 422


def test_progress_of_a_report_and_one_case_per_report(client, login_as):
    me = login_as("upazila_reviewer", "Progress Officer")
    rid = send(client)["id"]
    code = rid[:8].upper()
    look = lambda: client.get(f"/api/v1/observations/progress?code={code}").json()  # noqa: E731
    assert look()["progress"] == "received"
    assert set(look()) == {"category", "sent_on", "progress"}
    case = {"region_id": "chaktai", "title": "Filled canal", "observation_id": rid}
    assert client.post("/api/v1/ops/cases", headers=me, json=case).json()["detail"] == "report_not_checked"
    client.patch(f"/api/v1/observations/{rid}", headers=me, json={"status": "field_verified"})
    assert look()["progress"] == "verified"
    assert client.post("/api/v1/ops/cases", headers=me, json={**case, "region_id": "sariakandi"}).status_code == 422
    made = client.post("/api/v1/ops/cases", headers=me, json=case)
    assert made.status_code in (200, 201), made.text
    again = client.post("/api/v1/ops/cases", headers=me, json=case)
    assert (again.status_code, again.json()["detail"]) == (409, "case_exists")
    assert look()["progress"] == "case_opened"
    for step in ({"status": "assigned", "assigned_officer": "A"}, {"status": "field_verified", "note": "Looked"}, {"status": "false_alarm", "note": "Nothing there"}):
        r = client.patch(f"/api/v1/ops/cases/{made.json()['id']}", headers=me, json=step)
        assert r.status_code == 200, r.text
    assert look()["progress"] == "no_problem"
    public = next(o for o in client.get("/api/v1/observations?region_id=chaktai").json() if o["id"] == rid)
    assert public["progress"] == "no_problem" and "reporter" not in public
    assert client.get("/api/v1/observations/progress?code=00000000").status_code == 404
    assert client.get("/api/v1/observations/progress?code=%25%25%25%25%25%25%25%25").status_code == 422


def test_case_list_of_all_places_and_excel(client, login_as):
    me = login_as("field_inspector", "Register Officer")
    for place in ("chaktai", "sariakandi"):
        client.post("/api/v1/ops/cases", headers=me, json={"region_id": place, "title": f"=Case in {place}"})
    rows = client.get("/api/v1/ops/cases", headers=me).json()
    assert {"chaktai", "sariakandi"} <= {r["region_id"] for r in rows}
    assert all(r["label"] and r["district"] for r in rows)
    assert all((r["days_open"] is None) == (r["status"] in ("resolved", "false_alarm")) for r in rows)
    r = client.get("/api/v1/ops/cases.xlsx?lang=en&region_id=sariakandi", headers=me)
    sheet = zipfile.ZipFile(io.BytesIO(r.content)).read("xl/worksheets/sheet1.xml").decode()
    assert "=Case in sariakandi" in sheet and "chaktai" not in sheet and "<f>" not in sheet
    assert client.get("/api/v1/ops/cases.xlsx").status_code == 401


def test_open_data_has_no_private_text(client, login_as):
    me = login_as("upazila_reviewer", "Open Officer")
    waiting, checked = send(client)["id"], send(client)["id"]
    client.patch(f"/api/v1/observations/{checked}", headers=me, json={"status": "field_verified"})
    got = client.get("/api/v1/open-data/reports.csv").content.decode("utf-8-sig")
    assert checked[:8].upper() in got and waiting[:8].upper() not in got
    assert "Secret" not in got and "01700000000" not in got
    for kind in open_data.KINDS:
        assert client.get(f"/api/v1/open-data/{kind}.geojson").json()["type"] == "FeatureCollection"
    assert client.get("/api/v1/open-data/users.csv").status_code == 422
    assert client.get("/api/v1/open-data/banks.csv?district=zz").status_code == 404
    about = client.get("/api/v1/open-data").json()
    assert about["counts"]["places"] and about["wms_url"].endswith("/feeds/wms")


def test_csv_cannot_run_a_formula():
    assert b"'=1+1" in open_data.as_csv([{"code": "=1+1", "lat": -3.5}]) and b",-3.5" in open_data.as_csv([{"code": "x", "lat": -3.5}])


def test_public_summary_is_numbers_only(client):
    send(client)
    doc = client.get("/api/v1/public-summary").json()
    for d in doc["districts"]:
        assert d["checked"] <= d["reports"] and d["cases"] == d["working"] + d["resolved"] + d["false_alarm"]
    assert "Secret" not in json.dumps(doc)


@pytest.fixture
def few_spots(monkeypatch, tmp_path):
    monkeypatch.setattr(alerts, "log_path", lambda: tmp_path / "refresh" / "seen.json")
    area = {"id": "b.1", "kind": "district"}
    monkeypatch.setattr(areas, "get", lambda i: area if i in ("b.1", "b.1.2.3") else None)
    monkeypatch.setattr(areas, "names", lambda a: {"name": "A & B", "name_bn": "ক"})
    spots = [{"kind": "bank", "lat": 24.0, "lon": 89.0, "union": "b.1.2.3", "p": {"level": "very_high"}},
             {"kind": "pond", "lat": 24.0, "lon": 89.0, "union": "b.1.2.3", "p": {"tier": "possible"}}]
    monkeypatch.setattr(areas, "spots", lambda: spots)
    return spots


def test_alert_feed_lists_only_new_places(few_spots):
    assert alerts.entries("http://x", "en") == []
    assert alerts.update(date(2027, 1, 3)) == {"new": 0, "seen": 1}
    few_spots[0].update(lat=24.001)  # 111 m away: the same bank on the next map
    assert alerts.update(date(2027, 1, 10)) == {"new": 0, "seen": 1}
    few_spots.append({"kind": "pond", "lat": 24.5, "lon": 89.0, "union": "b.1.2.3", "p": {"tier": "strong"}})
    assert alerts.update(date(2027, 1, 17)) == {"new": 1, "seen": 2}
    new, old = alerts.entries("http://x", "en")
    assert "1 pond that" in new["title"] and "(new)" in new["title"] and "already known" in old["title"]
    assert len(ET.fromstring(alerts.rss("http://x", "en").encode()).findall("./channel/item")) == 2
    assert "নতুন" in alerts.entries("http://x", "bn")[0]["title"]
    assert alerts.entries("http://x", "en", "b.9") == []


def test_damaged_list_is_not_taken_for_a_first_look(few_spots):
    alerts.log_path().parent.mkdir(parents=True)
    alerts.log_path().write_text("{", encoding="utf-8")
    with pytest.raises(ValueError):
        alerts.update(date(2027, 1, 3))


def test_feed_addresses(client):
    assert client.get("/api/v1/feeds/alerts.rss").headers["content-type"].startswith("application/rss+xml")
    assert client.get("/api/v1/feeds/alerts.json?lang=en").json()["language"] == "en"
    assert database.encroachment_cases.c.observation_id is not None


def test_old_reports_lose_name_note_and_photo_but_not_while_a_case_is_open(client, login_as, monkeypatch):
    me = login_as("upazila_reviewer", "Keep Officer")
    o = database.observations
    plain, busy, fresh = (send(client)["id"] for _ in range(3))
    client.patch(f"/api/v1/observations/{busy}", headers=me, json={"status": "field_verified"})
    client.post("/api/v1/ops/cases", headers=me, json={"region_id": "chaktai", "title": "Still open", "observation_id": busy})
    photo = settings.DATA_DIR / "old-photo.jpg"
    photo.write_bytes(b"x")
    with database.engine.begin() as conn:
        conn.execute(o.update().where(o.c.id.in_([plain, busy])).values(created_at="2020-01-31T00:00:00+00:00"))
        conn.execute(o.update().where(o.c.id == plain).values(photo_path="old-photo.jpg"))
    monkeypatch.setattr(settings, "REPORT_KEEP_MONTHS", 0)
    assert retention.clean_old_reports(date(2021, 2, 1))["status"] == "not_due" and photo.exists()
    monkeypatch.setattr(settings, "REPORT_KEEP_MONTHS", 12)
    assert retention.clean_old_reports(date(2021, 1, 31))["cleaned"] == 0
    assert retention.clean_old_reports(date(2021, 2, 1))["cleaned"] == 1 and not photo.exists()
    with database.engine.connect() as conn:
        names = {r.id: (r.reporter, r.note) for r in conn.execute(o.select().where(o.c.id.in_([plain, busy, fresh])))}
    assert names[plain] == ("Anonymous", "-") and names[busy][0] == names[fresh][0] == "Secret Name"
    assert client.get("/api/v1/health").json()["report_keep_months"] == 12
