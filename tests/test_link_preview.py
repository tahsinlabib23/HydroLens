"""The card that WhatsApp and Facebook show for a link, and the icons for the home screen."""
import io
import json

import pytest
from PIL import Image

from canalwatchai import link_preview, lite, settings, views

PAGE = '<html><head><meta name="description" content="old" />\n<title>old</title></head><body></body></html>'


@pytest.fixture
def built(tmp_path, monkeypatch):
    """A built page, whether or not the frontend was built here."""
    (tmp_path / "frontend/dist").mkdir(parents=True)
    (tmp_path / "frontend/dist/index.html").write_text(PAGE, encoding="utf-8")
    monkeypatch.setattr(views, "ROOT", tmp_path)


def test_a_link_to_a_place_names_it_in_the_language_of_the_link(client, built):
    both = client.get("/?place=chaktai").text
    # the test data has no Bangla place names, so the words of the answer show that both languages are there
    assert "Chaktai" in both and "Not watched yet" in both and "এখনো নজরদারি নেই" in both and 'content="old"' not in both and both.count("<title>") == 1
    bangla = client.get("/?place=chaktai&tab=review&lang=bn").text
    assert "আগে ও পরের ছবি" in bangla and "Before and after" not in bangla
    assert 'property="og:image" content="http://testserver/icons/share-card.png"' in bangla


def test_nothing_from_the_address_gets_into_the_page(client, built):
    for bad in ('/?place="><script>alert(1)</script>', "/?area=\"><script>&lang=" + "x" * 500, "/?tab=<script>"):
        answer = client.get(bad)
        assert answer.status_code == 200 and "og:title" in answer.text
        assert "<script>" not in answer.text


def test_the_page_opens_when_the_card_cannot_be_made(client, built, monkeypatch):
    monkeypatch.setattr("canalwatchai.areas.get", lambda _: 1 / 0)
    answer = client.get("/?place=chaktai")
    assert answer.status_code == 200 and "og:title" in answer.text


def test_the_light_page_has_a_card_too():
    page = lite.render("bn", base="https://example.org")
    assert 'property="og:url" content="https://example.org/lite?lang=bn"' in page and "og:image" in page


def test_icons_for_the_home_screen():
    public = settings.ROOT_DIR / "frontend" / "public"
    icons = json.loads((public / "manifest.webmanifest").read_text(encoding="utf-8"))["icons"]
    assert {(i["sizes"], i["purpose"]) for i in icons} == {(s, p) for s in ("192x192", "512x512") for p in ("any", "maskable")}
    for icon in icons:
        with Image.open(io.BytesIO((public / icon["src"].lstrip("/")).read_bytes())) as picture:
            assert f"{picture.width}x{picture.height}" == icon["sizes"] and picture.format == "PNG"


def test_only_known_icons_are_served(client):
    assert client.get("/icons/other.png").status_code == 422
