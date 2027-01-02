"""The card WhatsApp and Facebook show for a link. They do not run scripts, so the server writes it into the page."""
from __future__ import annotations

import re
from html import escape
from typing import Any

from . import area_words

SITE = {"en": "HydroLens: rivers, canals and ponds of Bangladesh", "bn": "হাইড্রোলেন্স: বাংলাদেশের নদী, খাল ও পুকুর"}
ABOUT = {"en": "See from free satellite images where riverbanks break and canals or ponds lose water.",
         "bn": "বিনামূল্যের স্যাটেলাইট ছবিতে দেখুন কোথায় নদীর পাড় ভাঙছে, কোথায় খাল বা পুকুরে পানি কমছে।"}
SECTIONS = {"area": {"en": "Is my area at risk?", "bn": "আমার এলাকা কি ঝুঁকিতে?"},
            "review": {"en": "Before and after images", "bn": "আগে ও পরের ছবি"},
            "hydrology": {"en": "Riverbanks and rain", "bn": "নদীতীর ও বৃষ্টি"},
            "community": {"en": "Citizen reports", "bn": "নাগরিক রিপোর্ট"},
            "ops": {"en": "Official follow-up", "bn": "সরকারি পদক্ষেপ"}}


def words(lang: str | None, facts: dict[str, Any] | None, tab: str = "") -> tuple[str, str]:
    """Title and text, with what areas.facts() says of the place or area. A link that does not say its language gets both."""
    langs = [lang] if lang in area_words.LANGS else ["bn", "en"]
    titles, texts = [], []
    for x in langs:
        section = SECTIONS.get(tab, {}).get(x)
        if facts:
            name = facts["name_bn"] if x == "bn" else facts["name"]
            answer = area_words.answer(facts, x)
            about_risk = tab in ("", "area")  # the other sections are not about the answer
            titles.append(f"{name}: {answer['title'] if about_risk or not section else section}")
            texts.append(" ".join([*answer["lines"][:1], area_words.warning(x)]) if about_risk else ABOUT[x])
        else:
            titles.append(f"{section} · HydroLens" if section else SITE[x])
            texts.append(ABOUT[x])
    return " | ".join(titles), " ".join(texts)


def tags(title: str, text: str, base: str, path: str) -> str:
    """`path` is the page's own address, built by us from checked parts."""
    image = f"{base}/icons/share-card.png"
    pairs = [("og:type", "website"), ("og:site_name", "HydroLens"), ("og:title", title), ("og:description", text), ("og:url", base + path),
             ("og:image", image), ("og:image:width", "1200"), ("og:image:height", "630"),
             ("og:image:alt", "HydroLens · হাইড্রোলেন্স")]
    return (f'<meta name="description" content="{escape(text)}">'
            + "".join(f'<meta property="{k}" content="{escape(v)}">' for k, v in pairs)
            + '<meta name="twitter:card" content="summary_large_image">')


def into(html: str, title: str, text: str, base: str, path: str) -> str:
    """The built page with this link's title and card."""
    html = re.sub(r'\s*<meta name="description"[^>]*>', "", html, count=1)
    return re.sub(r"<title>.*?</title>", lambda _: f"<title>{escape(title)}</title>{tags(title, text, base, path)}", html, count=1, flags=re.S)
