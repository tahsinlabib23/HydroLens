import pytest

REVIEWER: dict[str, str] = {}
INSPECTOR: dict[str, str] = {}
VISITOR: dict[str, str] = {}


@pytest.fixture(autouse=True, scope="module")
def officials(login_as):
    REVIEWER.update(login_as("upazila_reviewer", "রহিমা খাতুন"))
    INSPECTOR.update(login_as("field_inspector", "Inspector"))


def open_case(client, **extra):
    r = client.post("/api/v1/ops/cases", headers=INSPECTOR,
                    json={"region_id": "chaktai", "title": "Khal <fill> & sand", "assigned_agency": "CCC", **extra})
    assert r.status_code == 201, r.text
    return r.json()


def step(client, case_id, headers=REVIEWER, **body):
    return client.patch(f"/api/v1/ops/cases/{case_id}", headers=headers, json=body)


@pytest.mark.parametrize("ending", ["resolved", "false_alarm"])
def test_case_goes_through_every_step(client, ending):
    case = open_case(client, notes="প্রথম মন্তব্য", latitude=22.35, longitude=91.83)
    cid = case["id"]
    assert case["status"] == "open" and case["next_steps"] == ["assigned"]
    assert step(client, cid, status="assigned").status_code == 422  # needs an officer
    r = step(client, cid, status="assigned", assigned_officer="করিম উদ্দিন")
    assert r.status_code == 200 and r.json()["assigned_officer"] == "করিম উদ্দিন"
    assert step(client, cid, INSPECTOR, status="field_verified").status_code == 422  # needs a note
    assert step(client, cid, INSPECTOR, status="field_verified", note="x", assigned_officer="Me").status_code == 403
    assert step(client, cid, INSPECTOR, status="field_verified", note="Sand seen").status_code == 200
    assert step(client, cid, INSPECTOR, status=ending, note="x").status_code == 403  # reviewer decides
    done = step(client, cid, status=ending, note="Checked with the owner").json()
    assert done["status"] == ending and done["next_steps"] == ["open"]
    assert [e["to_status"] for e in done["events"]] == ["open", "assigned", "field_verified", ending]
    assert done["events"][1]["actor_name"] == "রহিমা খাতুন"
    listed = client.get("/api/v1/ops/cases?region_id=chaktai", headers=INSPECTOR).json()
    assert any(c["id"] == cid and c["status"] == ending for c in listed)


def test_steps_cannot_be_skipped_and_public_cannot_change(client):
    cid = open_case(client)["id"]
    assert step(client, cid, status="resolved", note="x").status_code == 409
    assert step(client, cid, status="flagged").status_code == 422
    assert step(client, cid, VISITOR, status="assigned", assigned_officer="A").status_code == 401
    assert step(client, cid).status_code == 422
    assert step(client, cid, VISITOR, note="hello").status_code == 401
    assert step(client, cid, INSPECTOR, assigned_officer="Someone").status_code == 403
    noted = step(client, cid, INSPECTOR, note="Only a note").json()
    assert noted["status"] == "open" and noted["events"][-1]["note"] == "Only a note"


def test_bad_places_are_refused(client):
    for extra, code in (({"region_id": "nowhere"}, 404), ({"latitude": 22.35}, 422), ({"latitude": 51.5, "longitude": 0.1}, 422),
                        ({"analysis_id": "not-there"}, 422)):
        r = client.post("/api/v1/ops/cases", headers=INSPECTOR, json={"region_id": "chaktai", "title": "Test case", **extra})
        assert r.status_code == code, (extra, r.text)


def test_case_file_opens_and_holds_the_history(client):
    import io
    pypdf = pytest.importorskip("pypdf")
    cid = open_case(client, notes="A <b>note</b> & more\nsecond line", latitude=22.35, longitude=91.83)["id"]
    step(client, cid, status="assigned", assigned_officer="Karim", note="long " * 380)
    r = client.get(f"/api/v1/ops/cases/{cid}/dossier.pdf", headers=INSPECTOR)
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and "attachment" in r.headers["content-disposition"]
    text = "".join(page.extract_text() for page in pypdf.PdfReader(io.BytesIO(r.content)).pages)
    for part in ("Karim", "22.35000", cid[:8].upper(), "<b>note</b>"):
        assert part in text, part
    assert client.get("/api/v1/ops/cases/missing/dossier.pdf", headers=INSPECTOR).status_code == 404


def test_two_people_cannot_overwrite_each_other(client, monkeypatch):
    from fastapi import HTTPException

    from canalwatchai import cases
    cid = open_case(client)["id"]
    stale, real = cases.load(cid), cases.load
    step(client, cid, INSPECTOR, note="first")
    monkeypatch.setattr(cases, "load", lambda _id: stale)
    with pytest.raises(HTTPException) as err:
        cases.update(cid, {"note": "second"}, {"role": "upazila_reviewer", "name": "B"})
    assert err.value.status_code == 409
    assert [e["note"] for e in real(cid)["events"]] == [None, "first"]


def test_scene_without_preview_link_is_drawn_from_the_colour_image(client, monkeypatch):
    from types import SimpleNamespace

    from canalwatchai import main
    seen = []

    class Reply:
        headers = {"content-type": "image/png"}
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def raise_for_status(self): pass
        def iter_bytes(self, n): return [b"png"]

    item = SimpleNamespace(collection_id="sentinel-2-l2a", id="S2X", assets={"visual": SimpleNamespace(href="x")})
    monkeypatch.setattr(main, "get_item", lambda *a, **k: item)
    monkeypatch.setattr(main.httpx, "stream", lambda method, url, **k: seen.append(url) or Reply())
    assert client.get("/api/v1/scenes/sentinel-2-l2a/S2X/preview").content == b"png"
    assert "item=S2X" in seen[0] and "assets=visual" in seen[0]


def test_unused_duplicate_place_is_gone_and_a_new_click_reuses_the_old_box(client, monkeypatch):
    from canalwatchai import anywhere_scan
    monkeypatch.setattr(anywhere_scan, "resolve_bangladesh_location", lambda lat, lon, r: {
        "primary_waterway": "Test River", "upazila": "Pirganj", "inferred_module": "canalwatch", "suggested_label": "Test River · Pirganj",
        "bbox": anywhere_scan.make_bbox_from_radius(lat, lon, r)})
    first, _ = anywhere_scan.register_dynamic_region(25.4089, 89.3095)
    near, _ = anywhere_scan.register_dynamic_region(25.40886, 89.30951)
    wider, _ = anywhere_scan.register_dynamic_region(25.40886, 89.30951, radius_km=5)
    far, _ = anywhere_scan.register_dynamic_region(25.43, 89.33)
    assert near["id"] == first["id"] and near["bbox"] == first["bbox"]
    assert len({first["id"], wider["id"], far["id"]}) == 3


def test_narrow_river_carries_a_warning():
    from canalwatchai import main
    row = {k: "" for k in ("label", "module", "district", "upazila", "center", "bbox", "geometry_json", "aoi_source")}
    assert "too narrow" in main.public_region({**row, "id": "bd_jamuna_river_25p375_88p979"})["caution"]
    assert "caution" not in main.public_region({**row, "id": "chaktai"})
