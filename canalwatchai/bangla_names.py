"""Bangla for the names of watched places and river reaches, such as "Padma · below Goalundo".

Names are translated piece by piece from the lists below and the place labels. If any piece is unknown, or has two
different Bangla spellings, there is no Bangla name and the page shows the English one: nothing is guessed."""
from __future__ import annotations

import re
import unicodedata
from functools import lru_cache
from typing import Any

from . import basemap

WHOLE = {
    "below goalundo": "গোয়ালন্দের ভাটিতে",
    "hardinge bridge": "হার্ডিঞ্জ ব্রিজ",
    "shyamsiddhi sample": "শ্যামসিদ্ধি নমুনা এলাকা",
    "border india - bangladesh": "ভারত-বাংলাদেশ সীমান্ত",
    "active belt": "সক্রিয় নদীপথ",
}
RIVERS = {
    "jamuna": "যমুনা", "padma": "পদ্মা", "meghna": "মেঘনা", "lower meghna": "নিম্ন মেঘনা", "upper meghna": "উচ্চ মেঘনা",
    "teesta": "তিস্তা", "ganges": "গঙ্গা", "brahmaputra": "ব্রহ্মপুত্র", "ghaghot": "ঘাঘট", "turag": "তুরাগ",
    "buriganga": "বুড়িগঙ্গা", "surma": "সুরমা", "kushiyara": "কুশিয়ারা", "karnaphuli": "কর্ণফুলী", "dharla": "ধরলা",
    "dhaleshwari": "ধলেশ্বরী", "shitalakshya": "শীতলক্ষ্যা", "atrai": "আত্রাই", "karatoya": "করতোয়া", "gorai": "গড়াই",
    "bengali": "বাঙ্গালী",  # OpenStreetMap's name for the river
    "ghorautra": "ঘোড়াউত্রা", "mahananda": "মহানন্দা", "kongso": "কংস", "jaldhaka": "জলঢাকা", "gangadhar": "গঙ্গাধর",
    # spellings used in the REAL river file
    "bharmaputra": "ব্রহ্মপুত্র", "tista": "তিস্তা", "shitalakya": "শীতলক্ষ্যা", "jaldhak": "জলঢাকা",
}
PLACES = {
    "arial beel": "আড়িয়াল বিল", "chaktai": "চাক্তাই", "ramchandrapur": "রামচন্দ্রপুর", "chawkbazar": "চকবাজার",
    "dalia": "ডালিয়া", "goalundo": "গোয়ালন্দ", "daulatdia": "দৌলতদিয়া", "rajshahi city": "রাজশাহী শহর",
    "bahadurabad": "বাহাদুরাবাদ", "nagarbari": "নগরবাড়ী", "chouhali": "চৌহালী", "bera": "বেড়া", "char bhairabi": "চর ভৈরবী",
    "bhola east": "ভোলা (পূর্ব)", "haimchar": "হাইমচর", "naria": "নড়িয়া", "louhajang": "লৌহজং", "chilmari": "চিলমারী",
    "fulchhari": "ফুলছড়ি", "sreenagar": "শ্রীনগর", "ishwardi": "ঈশ্বরদী",
}
KINDS = {"river": "নদী", "khal": "খাল", "canal": "খাল", "beel": "বিল"}


@lru_cache(maxsize=1)
def _labelled(_version: int) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for label in basemap.load_place_labels().get("labels", []):
        if label.get("kind") in ("district", "upazila") and label.get("name_bn"):
            out.setdefault(label["name_en"].lower(), set()).add(unicodedata.normalize("NFC", label["name_bn"]))
    return out


def _piece(text: str) -> str | None:
    key = text.strip().lower()
    for names in (WHOLE, RIVERS, PLACES):
        if key in names:
            return names[key]
    if key.endswith(" waterway watch"):  # automatic name of a clicked place without a named river
        name = _piece(key.removesuffix(" waterway watch"))
        return f"{name} জলপথ পর্যবেক্ষণ" if name else None
    base, _, kind = key.rpartition(" ")
    if kind in KINDS and base:
        name = RIVERS.get(base) if kind == "river" else PLACES.get(base)
        return f"{name} {KINDS[kind]}" if name else None
    found = _labelled(id(basemap.load_place_labels())).get(key, set())  # a rebuilt label file is a new object
    return next(iter(found)) if len(found) == 1 else None


def to_bangla(text: str | None) -> str | None:
    parts = re.split(r"( · | / |, |; | \(|\))", text or "")
    out = [p if i % 2 or not p.strip() else _piece(p) for i, p in enumerate(parts)]
    return "".join(out) if text and all(p is not None for p in out) else None


def add_bangla(doc: dict[str, Any], *fields: str) -> dict[str, Any]:
    """Give each map feature a <field>_bn beside each named field, where it is known."""
    for feature in doc.get("features", []):
        props = feature.get("properties") or {}
        for field in fields:
            bn = to_bangla(props.get(field))
            if bn:
                props[f"{field}_bn"] = bn
    return doc
