"""The chat assistant with a stand-in for Google: tools, limits, errors, and that the key stays private."""
from __future__ import annotations

import json

import httpx
import pytest

from canalwatchai import assistant, settings

KEY = "test-key-not-real"


@pytest.fixture
def google(monkeypatch, tmp_path):
    """Replies are given in order; every request body is recorded."""
    sent, replies = [], []
    monkeypatch.setattr(settings, "VERTEX_API_KEY", KEY)
    monkeypatch.setattr(settings, "VERTEX_PROJECT", "")
    monkeypatch.setattr(assistant, "_usage_path", lambda: tmp_path / "usage.json")
    assistant._recent.clear()

    def post(url, json=None, headers=None, timeout=None):
        sent.append({"url": url, "body": __import__("copy").deepcopy(json), "headers": headers})
        status, content = replies.pop(0)
        return httpx.Response(status, json=content)

    monkeypatch.setattr(assistant.httpx, "post", post)
    return sent, replies


def say(*parts):
    return 200, {"candidates": [{"content": {"role": "model", "parts": list(parts)}}]}


def ask(client, message="hello", **extra):
    return client.post("/api/v1/assistant/chat", json={"message": message, **extra})


def test_off_without_a_key(client, monkeypatch):
    monkeypatch.setattr(settings, "VERTEX_API_KEY", "")
    assert client.get("/api/v1/assistant/status").json() == {"enabled": False}
    r = ask(client)
    assert r.status_code == 503 and r.json()["detail"] == "not_configured"


def test_uses_tools_then_answers_and_opens_a_place(client, google):
    sent, replies = google
    call = {"functionCall": {"name": "find_places", "args": {"query": "Sariakandi"}}, "thoughtSignature": "sig"}
    replies += [say(call), say({"functionCall": {"name": "open_in_app", "args": {"place_id": "sariakandi", "section": "overview"}}}),
                say({"text": "hidden", "thought": True}, {"text": "**Opened** Sariakandi."})]
    r = ask(client, "show Sariakandi", history=[{"role": "model", "text": "Hi"}, {"role": "user", "text": "a"}, {"role": "model", "text": "b"}], lang="bn")
    assert r.json() == {"answer": "Opened Sariakandi.", "action": {"place_id": "sariakandi", "section": "overview"}, "sources": []}
    second = sent[1]["body"]["contents"]
    assert second[0] == {"role": "user", "parts": [{"text": "a"}]}  # a chat must start with the user
    assert second[-2]["parts"] == [call]  # sent back whole, with its signature
    found = second[-1]["parts"][0]["functionResponse"]["response"]["places"]
    assert found[0]["place_id"] == "sariakandi" and "_search" not in found[0]
    assert "Bangla" in sent[0]["body"]["systemInstruction"]["parts"][0]["text"]
    assert sent[0]["headers"] == {"x-goog-api-key": KEY} and KEY not in sent[0]["url"]


def test_stops_after_the_last_round(client, google):
    sent, replies = google
    replies += [say({"functionCall": {"name": "find_places", "args": {}}})] * assistant.MAX_ROUNDS + [say({"text": "Done."})]
    assert ask(client).json()["answer"] == "Done."
    assert len(sent) == assistant.MAX_ROUNDS + 1 and sent[-1]["body"]["toolConfig"]["functionCallingConfig"]["mode"] == "NONE"


@pytest.mark.parametrize("status,code", [(403, "bad_setup"), (404, "bad_setup"), (429, "busy"), (500, "unreachable")])
def test_google_errors_are_plain_and_never_show_the_key(client, google, caplog, status, code):
    google[1].append((status, {"error": {"message": f"bad {KEY}"}}))
    r = ask(client)
    assert r.json()["detail"] == code and KEY not in r.text and KEY not in caplog.text


def test_empty_answer(client, google):
    google[1].append((200, {"candidates": [{"finishReason": "SAFETY"}]}))
    assert ask(client).json()["detail"] == "no_answer"


def test_limits(client, google, monkeypatch):
    google[1].extend([say({"text": "ok"})] * 20)
    codes = [ask(client).status_code for _ in range(assistant.PER_MINUTE + 1)]
    assert codes == [200] * assistant.PER_MINUTE + [429]
    assistant._recent.clear()
    monkeypatch.setattr(settings, "ASSISTANT_DAILY_LIMIT", assistant.PER_MINUTE)
    r = ask(client)
    assert r.status_code == 429 and r.json()["detail"] == "daily_limit"


def test_tools_refuse_bad_input_and_only_read(client):
    assert "error" in assistant.run_tool("latest_check", {"place_id": "../../.env"})
    assert "error" in assistant.run_tool("pond_warnings", {"place_id": "../x"})
    assert "error" in assistant.run_tool("weather", {})
    assert "error" in assistant.run_tool("drop_table", {})
    assert "error" in assistant.run_tool("open_in_app", {"section": "admin"})
    assert {t["name"] for t in assistant.TOOLS} == set(assistant.FUNCTIONS)
    json.dumps(assistant.run_tool("find_places", {}))


@pytest.mark.parametrize("model", ["gemini-4-hydrogen", "gemini-3.8-flash"])
def test_bigger_models_are_told_to_think_less(client, google, monkeypatch, model):
    monkeypatch.setattr(settings, "VERTEX_MODEL", model)
    google[1].append(say({"text": "ok"}))
    ask(client)
    assert google[0][0]["body"]["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "LOW"}


def test_project_address(monkeypatch):
    monkeypatch.setattr(settings, "VERTEX_PROJECT", "my-project")
    assert "/v1/projects/my-project/locations/global/publishers/google/models/" in assistant._url()


def test_bangla_names_match_however_the_letters_are_stored(monkeypatch):
    """The letter yya is one character on some keyboards and two on others."""
    one, two = "\u09df", "\u09af\u09bc"
    region = {"id": "x", "label": "X", "label_bn": f"a{one}b", "district": "D", "upazila": "U", "module": "charlife"}
    monkeypatch.setattr(assistant, "_regions", lambda: [region])
    monkeypatch.setattr(assistant, "_risk", lambda: [])
    for letter in (one, two):
        assert len(assistant.find_places(f"a{letter}b")["places"]) == 1


WEATHER = {"functionCall": {"name": "weather", "args": {"place_id": "sariakandi"}}}


@pytest.fixture
def dated(monkeypatch):
    monkeypatch.setitem(assistant.FUNCTIONS, "weather", lambda place_id: {"before": "2025-12-18", "lost_ha": 70.2, "area_m2": 15560})


def test_a_wrong_year_is_sent_back_and_corrected(client, google, dated):
    sent, replies = google
    replies += [say(WEATHER), say({"text": "১৮ ডিসেম্বর ২০২৩, ৭০.২ হেক্টর"}), say({"text": "১৮ ডিসেম্বর ২০২৫, ৭০.২ হেক্টর"})]
    assert ask(client, lang="bn").json()["answer"] == "১৮ ডিসেম্বর ২০২৫, ৭০.২ হেক্টর"
    assert "2023" in sent[2]["body"]["contents"][-1]["parts"][0]["text"]
    given = sent[1]["body"]["contents"][-1]["parts"][0]["functionResponse"]["response"]
    assert given["before"] == "১৮ ডিসেম্বর ২০২৫"  # written out, so nothing has to be converted


def test_a_wrong_number_twice_is_never_shown(client, google, dated):
    google[1].extend([say(WEATHER), say({"text": "about 99.9 ha"}), say({"text": "about 88.8 ha"})])
    r = ask(client)
    assert r.status_code == 502 and r.json()["detail"] == "no_answer"


def test_number_check_allows_roundings_and_separators():
    source = '{"a": 70.2, "b": 15560, "c": "2025-12-18"}'
    assert assistant.unsupported_numbers("70 ha, 15,560 m2, 3 places, ১৮ ডিসেম্বর ২০২৫", source) == []
    assert assistant.unsupported_numbers("71 ha in 2023", source) == [71.0, 2023.0]


@pytest.fixture
def stretch(monkeypatch):
    rows = [{"geometry": {"coordinates": [[89.7 + i / 100, 24.1]]}, "properties": {"site": "jamuna_chouhali", "reach": "Jamuna · Chouhali", "bank": "west",
             "level": "very_high" if i else "low", "p_retreat_gt50m_pct": 10.0 + i, "buildings_in_band": 4, "last_year": 2026}} for i in range(3)]
    monkeypatch.setattr(assistant, "_risk", lambda: rows)


def test_a_place_is_found_when_spelled_differently(client, stretch):
    found = assistant.find_places("Chauhali")
    assert [p["place_id"] for p in found["places"]] == ["jamuna_chouhali"] and "spelling" in found
    assert assistant.find_places("Khulna")["count"] == assistant.find_places("Barisal")["count"] == 0


def test_a_stretch_without_a_page_opens_on_the_country_map(client, stretch):
    assert assistant.open_in_app("jamuna_chouhali")["_action"] == {"section": "overview", "lat": 24.1, "lon": 89.71}
    risk = assistant.riverbank_risk("jamuna_chouhali")
    assert risk["very_high_percent"] == 67 and risk["buildings_close_to_all_these_banks"] == 12


def test_totals_over_all_places(client, monkeypatch):
    real = assistant.latest_check
    monkeypatch.setattr(assistant, "latest_check", lambda p="": {"place": p, "water_no_longer_seen_ha": 2.0, "new_water_ha": 1.0} if p else real())
    total = assistant.latest_check()
    n = total["places_counted"]
    assert n and total["total_water_no_longer_seen_ha"] == 2 * n and total["total_new_water_ha"] == n


def test_one_lost_reply_is_tried_again(client, google, monkeypatch):
    normal, tries = assistant.httpx.post, []

    def flaky(*args, **kw):
        tries.append(1)
        if len(tries) == 1:
            raise httpx.ReadTimeout("slow")
        return normal(*args, **kw)

    monkeypatch.setattr(assistant.httpx, "post", flaky)
    google[1].append(say({"text": "ok"}))
    assert ask(client).json()["answer"] == "ok" and len(tries) == 2


def test_an_upazila_without_its_own_page_still_gives_its_bank_forecast(client, monkeypatch):
    pieces = [{"reach": "Jamuna · Chilmari", "level": "high", "p_retreat_gt50m_pct": 40.0}, {"reach": "Jamuna · Chilmari", "level": "very_high", "p_retreat_gt50m_pct": 56.6}]
    monkeypatch.setattr(assistant, "_upazila_banks", lambda built: {"Sundarganj": [pieces], "Daulatpur": [[{**pieces[0], "reach": "Ganges · Pabna / Kushtia"}], pieces]})
    monkeypatch.setattr(assistant, "_cegis", lambda: {"Sundarganj": "Jamuna", "Sadarpur": "Padma", "Daulatpur": "Ganges"})
    for spelling in ("Sundarganj", "sundorganj"):
        found = assistant.find_places(spelling)["upazilas"]
        assert [u["upazila"] for u in found] == ["Sundarganj"] and found[0]["highest_chance_percent"] == 56.6 and "cegis_2026" in found[0]
    assert "no riverbank forecast" in assistant.find_places("Sadarpur")["upazilas"][0]["note"]
    assert "upazilas" not in assistant.find_places("London")
    ganges, jamuna = assistant.find_places("Daulatpur")["upazilas"]  # two upazilas, one name
    assert (ganges["bank_pieces"], jamuna["bank_pieces"]) == (1, 2) and "cegis_2026" in ganges and "cegis_2026" not in jamuna


def test_listing_checks_does_not_read_their_map_shapes(client):
    from sqlalchemy import event
    from canalwatchai.database import engine
    asked = []
    event.listen(engine, "before_cursor_execute", lambda c, cur, sql, *a: asked.append(sql))
    assert client.get("/api/v1/analyses").status_code == 200
    assistant.latest_check()
    reads = [s for s in asked if "FROM analyses" in s]
    assert reads and not any("geojson" in s for s in reads)
