"""Areas, warnings to visit, field results, the files and the light page, on small made-up data."""
import io
import json
import zipfile
from datetime import date, timedelta

import pytest

from canalwatchai import anywhere_scan, area_words, areas, basemap, field_checks, field_pack, real_erosion, settings, xlsx

API = "/api/v1/areas"


def square(x, y, size=0.1):
    return {"type": "Polygon", "coordinates": [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]]}


def union(number, name, x, y, upazila="Kazipur"):
    d, u = number.rsplit(".", 2)[0], number.rsplit(".", 1)[0]
    return {"type": "Feature", "geometry": square(x, y), "properties": {
        "GID_2": f"BGD.{d}_1", "NAME_2": "Bogra", "GID_3": f"BGD.{u}_1", "NAME_3": upazila, "GID_4": f"BGD.{number}_1", "NAME_4": name}}


def strip(lat, lon, pct=45.0, people=100, level="very_high", bank="west", site="kazipur"):
    return {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[lon, lat - 0.001], [lon, lat + 0.001]]}, "properties": {
        "site": site, "reach": "Jamuna · Kazipur", "river": "jamuna", "bank": bank, "p_retreat_gt50m_pct": pct, "level": level, "kind": "bank",
        "last_year": 2026, "people_low": people, "people_high": people, "schools_in_band": 1}}


def pond(x, y, **p):
    return {"type": "Feature", "geometry": square(x, y, 0.001), "properties": {"tier": "possible", "recheck_status": "still_dry", "area_m2": 4047, **p}}


@pytest.fixture
def country(client, tmp_path, monkeypatch):
    """Two unions beside each other; a riverbank in the first, ponds in the second."""
    def put(path, doc):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(doc), encoding="utf-8")
        return path
    monkeypatch.setattr(settings, "DATA_DIR", tmp_path)
    monkeypatch.setattr(anywhere_scan, "UNION_BOUNDS", put(tmp_path / "unions.json", {"features": [
        union("5.8.4.1", "Tekani", 89.6, 24.6), union("5.8.4.2", "Natuar Para", 89.7, 24.6), union("5.8.5.1", "Tekani", 90.0, 24.6, "Sherpur")]}))
    monkeypatch.setattr(real_erosion, "BANK_RISK_PATH", put(tmp_path / "strips.geojson", {"features": [
        strip(24.650, 89.65), strip(24.652, 89.65, people=90), strip(24.670, 89.65, people=10), strip(24.690, 89.65, pct=3, level="low")]}))
    monkeypatch.setattr(areas, "CHANGES_PATH", put(tmp_path / "changes.json", {"from": 2025, "to": 2026, "points": [
        {"site": "kazipur", "lat": 24.65, "lon": 89.65, "kind": "bank", "lost_m": 80.0, "at_least": False},
        {"site": "kazipur", "lat": 24.67, "lon": 89.65, "kind": "bank", "lost_m": 20.0, "at_least": False}]}))
    put(tmp_path / "research" / "pond_loss" / "chaktai.geojson", {"features": [
        pond(89.75, 24.65), pond(89.76, 24.65, tier="strong"), pond(89.77, 24.65, recheck_status="water_back")],
        "meta": {"tiers": {"strong": {"right": 7, "checked": 10}, "possible": {"right": 4, "checked": 10}}}})
    labels = [{"kind": "union", "name_en": "Natuar Para", "name_bn": "নাটুয়ারপাড়া", "lat": 24.65, "lon": 89.75, "rank": 1},
              {"kind": "upazila", "name_en": "Kazipur", "name_bn": "কাজিপুর", "lat": 24.65, "lon": 89.7, "rank": 2},
              {"kind": "district", "name_en": "Bogura", "name_bn": "বগুড়া", "lat": 24.8, "lon": 89.4, "rank": 3}]
    monkeypatch.setattr(basemap, "load_place_labels", lambda: {"labels": labels})
    caches = (areas._index, areas._spots, areas._placed_changes, anywhere_scan._unions)
    for c in caches:
        c.cache_clear()
    from canalwatchai import database
    with database.engine.begin() as conn:
        conn.execute(database.field_checks.delete())
    yield client
    for c in caches:
        c.cache_clear()


def test_search_in_both_languages(country):
    find = lambda q: [(a["id"], a["kind"]) for a in country.get(f"{API}/search", params={"q": q}).json()]  # noqa: E731
    assert find("natuar") == find("নাটুয়ারপাড়া") == find("Natuarpara") == [("5.8.4.2", "union")]
    assert find("bogra") == find("Bogura") == [("5.8", "district")]
    assert find("tekani") == [("5.8.4.1", "union"), ("5.8.5.1", "union")]  # the one with warnings first
    assert find("Kajipur") == [("5.8.4", "upazila")]  # close spelling
    assert find("%") == find("zzzzzz") == []


def test_union_page(country):
    a = country.get(f"{API}/5.8.4.1").json()
    assert (a["name"], a["within"], a["within_bn"]) == ("Tekani", "Kazipur, Bogura", "কাজিপুর, বগুড়া")
    assert a["banks"]["high_stretches"] == 3 and a["banks"]["people_high"] == 200 and a["ponds"] is None
    assert a["banks"]["change"]["measured"] == 2 and a["banks"]["change"]["lost_over_50m"] == 1
    assert [s["lat"] for s in a["visits"]["bank"]] == [24.65, 24.67]  # not the neighbour 200 m away, not the low one
    assert a["answer"]["en"]["tone"] == "danger" and "খুব বেশি" in a["answer"]["bn"]["title"]
    assert a["message"]["bn"].startswith("Tekani, কাজিপুর, বগুড়া") and "1090" in a["message"]["en"]
    district = country.get(f"{API}/5.8").json()
    assert [(b["id"], b["warnings"]) for b in district["below"]] == [("5.8.4", 5)]
    assert country.get(f"{API}/5.8.4.9").status_code == 404


def test_pond_warnings_say_how_often_they_are_right(country):
    a = country.get(f"{API}/5.8.4.2").json()
    assert (a["ponds"]["strong"], a["ponds"]["weaker"]) == (1, 1) and a["banks"] is None
    assert len(a["visits"]["pond"]) == 2  # the one where water came back is left out
    assert any("about 4 are right" in x and "about 7" in x for x in a["answer"]["en"]["lines"])


def test_an_unwatched_union_is_never_called_safe(country):
    a = country.get(f"{API}/5.8.5.1").json()
    assert a["answer"]["en"]["tone"] == "unknown" and "does not mean it is safe" in " ".join(a["answer"]["en"]["lines"])
    assert a["nearest_place"]["id"]
    for path in ("field-sheet.pdf", "warnings.xlsx", "monsoon-report.pdf"):
        assert country.get(f"{API}/5.8.5.1/{path}").json() == {"detail": "nothing_to_check"}


def test_position_is_sent_in_the_body(country):
    assert country.post(f"{API}/at", json={"lat": 24.65, "lon": 89.65}).json()["id"] == "5.8.4.1"
    assert country.post(f"{API}/at", json={"lat": 51.5, "lon": 0.1}).json() == {"detail": "spot_outside"}


@pytest.mark.parametrize("lang", area_words.LANGS)
def test_files(country, lang):
    pypdf = pytest.importorskip("pypdf")
    for path in ("5.8.4.1/field-sheet.pdf?kind=bank", "5.8.4.2/field-sheet.pdf", "5.8.4/monsoon-report.pdf?season=before",
                 "5.8.4/monsoon-report.pdf?season=after"):
        r = country.get(f"{API}/{path}{'&' if '?' in path else '?'}lang={lang}")
        assert r.status_code == 200 and r.content.startswith(b"%PDF"), path
        pages = len(pypdf.PdfReader(io.BytesIO(r.content)).pages)
        assert pages == 1 if "sheet" in path else pages <= 3
    r = country.get(f"{API}/5.8.4/warnings.xlsx?lang={lang}")
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        assert z.testzip() is None and "xl/worksheets/sheet3.xml" in z.namelist()  # banks, ponds, about


def test_sheet_codes_are_in_the_pdf_and_unique(country):
    pypdf = pytest.importorskip("pypdf")
    text = pypdf.PdfReader(io.BytesIO(country.get(f"{API}/5.8.4.1/field-sheet.pdf?lang=en").content)).pages[0].extract_text()
    codes = [s["code"] for s in country.get(f"{API}/5.8.4.1").json()["visits"]["bank"]]
    assert codes and all(c in text for c in codes)
    assert len({s["code"] for s in areas.spots()}) == len(areas.spots())


def test_excel_text_is_never_a_formula():
    data = xlsx.workbook([("A & <B>", [["h"], ["=1+1"], [None], [2.5]], [10], True)])
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        sheet = z.read("xl/worksheets/sheet1.xml").decode()
    assert "<f>" not in sheet and 't="inlineStr"><is><t xml:space="preserve">=1+1' in sheet and "<v>2.5</v>" in sheet
    openpyxl = pytest.importorskip("openpyxl")
    book = openpyxl.load_workbook(io.BytesIO(data))
    assert book.sheetnames == ["A & <B>"] and [c.value for c in book.worksheets[0]["A"]] == ["h", "=1+1", None, 2.5]


def test_field_results_need_a_login_and_make_the_score(country, login_as):
    ops = "/api/v1/ops/field-checks"
    first, second = (s["code"] for s in country.get(f"{API}/5.8.4.1").json()["visits"]["bank"])
    today = field_checks._today()
    body = {"code": first.replace("-", " ").lower(), "outcome": "eroding", "checked_on": today.isoformat(), "note": "secret note"}
    assert country.post(ops, json=body).status_code == 401 and country.get(ops).status_code == 401
    assert country.get(f"{ops}/spot/{first}").status_code == 401
    me = login_as("field_inspector", "Secret Name")
    assert [o["id"] for o in country.get(f"{ops}/spot/{first}", headers=me).json()["outcomes"]] == list(field_checks.OUTCOMES["bank"])
    send = lambda **kw: country.post(ops, json={**body, **kw}, headers=me)  # noqa: E731
    assert send().status_code == 201
    assert send(code=second, outcome="stable").status_code == 201
    assert send(code="B-222222").json() == {"detail": "unknown_spot"}
    assert send(outcome="filled").json() == {"detail": "wrong_outcome"}
    assert send(checked_on=(today + timedelta(days=1)).isoformat()).json() == {"detail": "check_date"}
    assert send(checked_on=date(2020, 1, 1).isoformat()).json() == {"detail": "check_date"}
    r = country.get("/api/v1/field-checks/score")
    assert (r.json()["found"], r.json()["not_found"]) == (1, 1) and "secret" not in r.text.lower()
    send(outcome="unsure")  # a later visit replaces the earlier one
    assert field_checks.score()["found"] == 0 and field_checks.score()["unsure"] == 1
    assert field_checks.score(areas.get("5.8.4.2"))["not_found"] == 0
    assert "secret" not in country.get(f"{API}/5.8.4.1").text.lower() and "secret" not in country.get("/lite?area=5.8.4.1").text.lower()
    assert country.get(ops, headers=me).json()[0]["note"] == "secret note"


def test_light_page(country):
    home = country.get("/lite")
    assert home.status_code == 200 and 'lang="bn"' in home.text and "<script" not in home.text and len(home.content) < 20_000
    assert "/lite?lang=en&amp;area=5.8.4.1" in country.get("/lite?lang=en&q=tekani").text
    page = country.get("/lite?lang=en&area=5.8.4.1").text
    assert "Very high risk of erosion" in page and "Message to forward" in page
    assert country.get("/lite?area=nope").status_code == 404
    evil = country.get("/lite", params={"q": '"><script>alert(1)</script>'}).text
    assert "<script" not in evil


def test_no_public_link_before_the_site_is_online(country, monkeypatch):
    assert "http" not in country.get(f"{API}/5.8.4.1").json()["message"]["en"]
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", "https://example.test")
    assert "https://example.test/lite?area=5.8.4.1" in country.get(f"{API}/5.8.4.1").json()["message"]["en"]


def test_works_without_the_boundary_file(country, monkeypatch, tmp_path):
    monkeypatch.setattr(anywhere_scan, "UNION_BOUNDS", tmp_path / "missing.json")
    assert country.get(f"{API}/search?q=tekani").json() == [] and country.get(f"{API}/districts").json() == []
    assert country.get("/lite").status_code == 200
    a = country.get(f"{API}/place:kazipur").json()
    assert a["banks"]["high_stretches"] == 3
    assert field_pack.sheet_pdf(areas.get("place:kazipur"), "bank", "en").startswith(b"%PDF")


# ---------------------------------------------------------------- going online

def test_copy_database_keeps_every_row(tmp_path, monkeypatch):
    """PostgreSQL is not on this computer, so the copy is tried from one SQLite file to another."""
    from sqlalchemy import create_engine, select
    from canalwatchai import database
    from scripts import copy_database
    monkeypatch.setattr(database, "engine", database.engine)  # put back afterwards
    source, target = (create_engine(f"sqlite:///{(tmp_path / n).as_posix()}") for n in ("a.db", "b.db"))
    database.engine = source
    database.init_db()
    row = {"id": "x1", "actor_id": "u", "actor_name": "ক", "created_at": "2027-01-01"}
    row = {c.name: row.get(c.name, {} if "JSON" in str(c.type) else "x") for c in database.audit_logs.columns}
    with source.begin() as conn:
        conn.execute(database.audit_logs.insert().values(**row))
    assert copy_database.problems(source) == []
    done = copy_database.copy(source, target)
    assert done["audit_logs"] == 1 and done["regions"] > 0
    with source.connect() as a, target.connect() as b:
        for t in copy_database.TABLES:
            assert a.execute(select(t)).all() == b.execute(select(t)).all(), t.name
    with pytest.raises(SystemExit, match="already holds data"):
        copy_database.copy(source, target)


def test_readiness_check_finds_what_is_missing(client, monkeypatch):
    from scripts import check_online_ready
    left = [text for ok, text in check_online_ready.settings_checks() if not ok]
    assert any("PostgreSQL" in t for t in left) and any("PRIVACY_CONTACT" in t for t in left)
    monkeypatch.setattr(settings, "PRIVACY_CONTACT", "help@example.test")
    assert client.get("/api/v1/health").json()["privacy_contact"] == "help@example.test"
