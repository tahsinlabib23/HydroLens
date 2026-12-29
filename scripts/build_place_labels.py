"""Build compact bilingual (English + Bangla) place labels from local OSM & ADM boundaries.

Sources (all local, no network requests):
  - .data/reference/osm/bangladesh-latest.osm.pbf (OpenStreetMap ODbL)
  - .data/reference/admin_boundaries/bangladesh_adm3_simplified.geojson (geoBoundaries ADM3, CC BY 3.0 IGO)
  - .data/reference/admin_boundaries/bangladesh_adm4_pilots.geojson (geoBoundaries ADM4 pilot unions)

Outputs:
  - .data/reference/place_labels.json
  - .data/reference/place_labels.json.gz  (target < 3 MB gzipped)
"""
from __future__ import annotations

import csv
import gzip
import json
import math
import re
import sys
import unicodedata
from collections import Counter
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any

import osmium
from shapely import from_wkb
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import settings  # noqa: E402
from canalwatchai.basemap import ADM3_PATH, BANGLADESH_BBOX, PLACE_LABELS_GZ_PATH, PLACE_LABELS_PATH  # noqa: E402

OSM_PBF_PATH = settings.DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf"
ADM4_PILOTS_PATH = settings.DATA_DIR / "reference" / "admin_boundaries" / "bangladesh_adm4_pilots.geojson"
# Nationwide union polygons (GADM-based; NAME_2 district, NAME_3 upazila, NAME_4 union). Used for all 64 district labels
# and nationwide union labels. GADM data is free for non-commercial use; only derived label points are served.
UNION_FILE_PATH = settings.DATA_DIR / "reference" / "bamis_admin" / "bangladesh_union_bounds.json"
# GADM uses older spellings; show the current official ones
UNION_NAMES_PATH = settings.DATA_DIR / "reference" / "union_names" / "unions.csv"  # github.com/nuhil/bangladesh-geocode
GADM_DISTRICT_FIX = {
    "Barisal": "Barishal", "Bogra": "Bogura", "Brahamanbaria": "Brahmanbaria", "Chittagong": "Chattogram",
    "Comilla": "Cumilla", "Cox'S Bazar": "Cox's Bazar", "Jessore": "Jashore", "Maulvibazar": "Moulvibazar",
    "Nawabganj": "Chapai Nawabganj", "Netrakona": "Netrokona",
}
DISTRICT_BN = {
    "Bagerhat": "বাগেরহাট", "Bandarban": "বান্দরবান", "Barguna": "বরগুনা", "Barishal": "বরিশাল", "Bhola": "ভোলা",
    "Bogura": "বগুড়া", "Brahmanbaria": "ব্রাহ্মণবাড়িয়া", "Chandpur": "চাঁদপুর", "Chattogram": "চট্টগ্রাম",
    "Chuadanga": "চুয়াডাঙ্গা", "Cumilla": "কুমিল্লা", "Cox's Bazar": "কক্সবাজার", "Dhaka": "ঢাকা", "Dinajpur": "দিনাজপুর",
    "Faridpur": "ফরিদপুর", "Feni": "ফেনী", "Gaibandha": "গাইবান্ধা", "Gazipur": "গাজীপুর", "Gopalganj": "গোপালগঞ্জ",
    "Habiganj": "হবিগঞ্জ", "Jamalpur": "জামালপুর", "Jashore": "যশোর", "Jhalokati": "ঝালকাঠি", "Jhenaidah": "ঝিনাইদহ",
    "Joypurhat": "জয়পুরহাট", "Khagrachhari": "খাগড়াছড়ি", "Khulna": "খুলনা", "Kishoreganj": "কিশোরগঞ্জ",
    "Kurigram": "কুড়িগ্রাম", "Kushtia": "কুষ্টিয়া", "Lakshmipur": "লক্ষ্মীপুর", "Lalmonirhat": "লালমনিরহাট",
    "Madaripur": "মাদারীপুর", "Magura": "মাগুরা", "Manikganj": "মানিকগঞ্জ", "Moulvibazar": "মৌলভীবাজার",
    "Meherpur": "মেহেরপুর", "Munshiganj": "মুন্সিগঞ্জ", "Mymensingh": "ময়মনসিংহ", "Naogaon": "নওগাঁ", "Narail": "নড়াইল",
    "Narayanganj": "নারায়ণগঞ্জ", "Narsingdi": "নরসিংদী", "Natore": "নাটোর", "Chapai Nawabganj": "চাঁপাইনবাবগঞ্জ",
    "Netrokona": "নেত্রকোনা", "Nilphamari": "নীলফামারী", "Noakhali": "নোয়াখালী", "Pabna": "পাবনা",
    "Panchagarh": "পঞ্চগড়", "Patuakhali": "পটুয়াখালী", "Pirojpur": "পিরোজপুর", "Rajbari": "রাজবাড়ী",
    "Rajshahi": "রাজশাহী", "Rangamati": "রাঙ্গামাটি", "Rangpur": "রংপুর", "Satkhira": "সাতক্ষীরা",
    "Shariatpur": "শরীয়তপুর", "Sherpur": "শেরপুর", "Sirajganj": "সিরাজগঞ্জ", "Sunamganj": "সুনামগঞ্জ",
    "Sylhet": "সিলেট", "Tangail": "টাঙ্গাইল", "Thakurgaon": "ঠাকুরগাঁও",
}

BENGALI_RE = re.compile(r"[\u0980-\u09FF]")
SPACE_RE = re.compile(r"\s+")

BASE_RANK: dict[str, float] = {
    "division": 1000.0,
    "city": 900.0,
    "district": 800.0,
    "upazila": 600.0,
    "town": 500.0,
    "union": 350.0,
    "suburb": 300.0,
    "village": 100.0,
}

# Fallback coordinates + bilingual names for the 8 administrative divisions of Bangladesh
DIVISIONS_FALLBACK: list[dict[str, Any]] = [
    {"name_en": "Dhaka Division", "name_bn": "ঢাকা বিভাগ", "lon": 90.4125, "lat": 23.8103, "pop": 44215107},
    {"name_en": "Chattogram Division", "name_bn": "চট্টগ্রাম বিভাগ", "lon": 91.8317, "lat": 22.3569, "pop": 33202326},
    {"name_en": "Rajshahi Division", "name_bn": "রাজশাহী বিভাগ", "lon": 88.9400, "lat": 24.4500, "pop": 20353119},
    {"name_en": "Khulna Division", "name_bn": "খুলনা বিভাগ", "lon": 89.3500, "lat": 22.9000, "pop": 17416645},
    {"name_en": "Sylhet Division", "name_bn": "সিলেট বিভাগ", "lon": 91.7700, "lat": 24.7200, "pop": 11034863},
    {"name_en": "Rangpur Division", "name_bn": "রংপুর বিভাগ", "lon": 89.2508, "lat": 25.7439, "pop": 17610956},
    {"name_en": "Barishal Division", "name_bn": "বরিশাল বিভাগ", "lon": 90.3535, "lat": 22.4500, "pop": 9100102},
    {"name_en": "Mymensingh Division", "name_bn": "ময়মনসিংহ বিভাগ", "lon": 90.4203, "lat": 24.7471, "pop": 12225498},
]

# Known Bangla names for district headquarters / major cities to enrich fallback & OSM entries
MAJOR_BN_MAP: dict[str, str] = {
    "dhaka": "ঢাকা",
    "chattogram": "চট্টগ্রাম",
    "chittagong": "চট্টগ্রাম",
    "rajshahi": "রাজশাহী",
    "khulna": "খুলনা",
    "sylhet": "সিলেট",
    "rangpur": "রংপুর",
    "barishal": "বরিশাল",
    "barisal": "বরিশাল",
    "mymensingh": "ময়মনসিংহ",
    "cumilla": "কুমিল্লা",
    "comilla": "কুমিল্লা",
    "bogura": "বগুড়া",
    "bogra": "বগুড়া",
    "sirajganj": "সিরাজগঞ্জ",
    "cox's bazar": "কক্সবাজার",
    "coxs bazar": "কক্সবাজার",
    "sunamganj": "সুনামগঞ্জ",
    "narayanganj": "নারায়ণগঞ্জ",
    "gazipur": "গাজীপুর",
    "tangail": "টাঙ্গাইল",
    "jamalpur": "জামালপুর",
    "netrokona": "নেত্রকোণা",
    "kishoreganj": "কিশোরগঞ্জ",
    "pabna": "পাবনা",
    "natore": "নাটোর",
    "naogaon": "নওগাঁ",
    "joypurhat": "জয়পুরহাট",
    "chapai nawabganj": "চাঁপাইনবাবগঞ্জ",
    "dinajpur": "দিনাজপুর",
    "thakurgaon": "ঠাকুরগাঁও",
    "panchagarh": "পঞ্চগড়",
    "nilphamari": "নীলফামারী",
    "lalmonirhat": "লালমনিরহাট",
    "kurigram": "কুড়িগ্রাম",
    "gaibandha": "গাইবান্ধা",
    "habiganj": "হবিগঞ্জ",
    "moulvibazar": "মৌলভীবাজার",
    "brahmanbaria": "ব্রাহ্মণবাড়িয়া",
    "chandpur": "চাঁদপুর",
    "lakshmipur": "লক্ষ্মীপুর",
    "noakhali": "নোয়াখালী",
    "feni": "ফেনী",
    "rangamati": "রাঙ্গামাটি",
    "khagrachhari": "খাগড়াছড়ি",
    "bandarban": "বান্দরবান",
    "jessore": "যশোর",
    "jashore": "যশোর",
    "satkhira": "সাতক্ষীরা",
    "bagerhat": "বাগেরহাট",
    "kushtia": "কুষ্টিয়া",
    "chuadanga": "চুয়াডাঙ্গা",
    "meherpur": "মেহেরপুর",
    "jhenaidah": "ঝিনাইদহ",
    "magura": "মাগুরা",
    "narail": "নড়াইল",
    "faridpur": "ফরিদপুর",
    "rajbari": "রাজবাড়ী",
    "gopalganj": "গোপালগঞ্জ",
    "madaripur": "মাদারীপুর",
    "shariatpur": "শরীয়তপুর",
    "manikganj": "মানিকগঞ্জ",
    "munshiganj": "মুন্সীগঞ্জ",
    "narsingdi": "নরসিংদী",
    "sherpur": "শেরপুর",
    "bhola": "ভোলা",
    "patuakhali": "পটুয়াখালী",
    "barguna": "বরগুনা",
    "pirojpur": "পিরোজপুর",
    "jhalokati": "ঝালকাঠি",
    "sariakandi": "সারিয়াকান্দি",
    "kazipur": "কাজিপুর",
    "zianagar": "জিয়ানগর",  # OpenStreetMap has its other name, Indurkani
}

DISTRICT_COORDS: list[tuple[str, float, float]] = [
    ("Dhaka", 90.4125, 23.8103), ("Gazipur", 90.4125, 24.0023), ("Narayanganj", 90.5000, 23.6238),
    ("Narsingdi", 90.7177, 23.9226), ("Munshiganj", 90.5305, 23.5422), ("Manikganj", 90.0018, 23.8617),
    ("Tangail", 89.9167, 24.2513), ("Kishoreganj", 90.7829, 24.4449), ("Faridpur", 89.8429, 23.6071),
    ("Rajbari", 89.6445, 23.7574), ("Gopalganj", 89.8266, 23.0051), ("Madaripur", 90.1897, 23.1641),
    ("Shariatpur", 90.3492, 23.2423), ("Chattogram", 91.8317, 22.3569), ("Cox's Bazar", 91.9847, 21.4272),
    ("Cumilla", 91.1809, 23.4607), ("Brahmanbaria", 91.1116, 23.9571), ("Chandpur", 90.6713, 23.2333),
    ("Lakshmipur", 90.8415, 22.9447), ("Noakhali", 91.0973, 22.8696), ("Feni", 91.3976, 23.0159),
    ("Rangamati", 92.1789, 22.6533), ("Khagrachhari", 91.9847, 23.1193), ("Bandarban", 92.2184, 22.1953),
    ("Rajshahi", 88.6042, 24.3745), ("Bogura", 89.3711, 24.8465), ("Sirajganj", 89.7000, 24.4534),
    ("Pabna", 89.2331, 24.0063), ("Natore", 88.9860, 24.4206), ("Naogaon", 88.9487, 24.7936),
    ("Joypurhat", 89.0227, 25.0968), ("Chapai Nawabganj", 88.2775, 24.5965), ("Khulna", 89.5403, 22.8456),
    ("Jashore", 89.2081, 23.1664), ("Satkhira", 89.0705, 22.7185), ("Bagerhat", 89.7895, 22.6516),
    ("Kushtia", 89.1220, 23.9013), ("Chuadanga", 88.8418, 23.6402), ("Meherpur", 88.6318, 23.7622),
    ("Jhenaidah", 89.1539, 23.5448), ("Magura", 89.4199, 23.4873), ("Narail", 89.5040, 23.1725),
    ("Sylhet", 91.8687, 24.8949), ("Sunamganj", 91.3950, 25.0658), ("Habiganj", 91.4155, 24.3749),
    ("Moulvibazar", 91.7774, 24.4829), ("Rangpur", 89.2508, 25.7439), ("Dinajpur", 88.6332, 25.6217),
    ("Thakurgaon", 88.4660, 26.0337), ("Panchagarh", 88.5542, 26.3411), ("Nilphamari", 88.8560, 25.9318),
    ("Lalmonirhat", 89.4458, 25.9923), ("Kurigram", 89.6362, 25.8054), ("Gaibandha", 89.5281, 25.3288),
    ("Barishal", 90.3535, 22.7010), ("Bhola", 90.6311, 22.6859), ("Patuakhali", 90.3312, 22.3596),
    ("Barguna", 90.1264, 22.1592), ("Pirojpur", 89.9720, 22.5841), ("Jhalokati", 90.1987, 22.6406),
    ("Mymensingh", 90.4203, 24.7471), ("Jamalpur", 89.9378, 24.9375), ("Netrokona", 90.7279, 24.8710),
    ("Sherpur", 90.0153, 25.0205),
]


# Upazilas and city thanas whose boundary is missing or older in OpenStreetMap, so no shape or name match exists.
UPAZILA_BN = {
    "beani bazar": "বিয়ানীবাজার", "bogra sadar": "বগুড়া সদর", "durgapur": "দুর্গাপুর", "gabtali": "গাবতলী",
    "manoharganj": "মনোহরগঞ্জ", "maulvi bazar sadar": "মৌলভীবাজার সদর", "nawabganj sadar": "চাঁপাইনবাবগঞ্জ সদর",
    "shajahanpur": "শাজাহানপুর", "sonatola": "সোনাতলা",
    "adabor": "আদাবর", "bakalia": "বাকলিয়া", "bangshal": "বংশাল", "bijoynagar": "বিজয়নগর", "biman bandar": "বিমানবন্দর",
    "boalia": "বোয়ালিয়া", "cantonment": "ক্যান্টনমেন্ট", "chak bazar": "চকবাজার", "chandgaon": "চান্দগাঁও",
    "chittagong port": "চট্টগ্রাম বন্দর", "comilla sadar dakshin": "কুমিল্লা সদর দক্ষিণ", "dakshin sunamganj": "দক্ষিণ সুনামগঞ্জ",
    "dakshin surma": "দক্ষিণ সুরমা", "dakshinkhan": "দক্ষিণখান", "daulatpur": "দৌলতপুর", "double mooring": "ডবলমুরিং",
    "gaffargaon": "গফরগাঁও", "halishahar": "হালিশহর", "juri": "জুড়ী", "kalabagan": "কলাবাগান", "kalukhali": "কালুখালী",
    "kamrangir char": "কামরাঙ্গীরচর", "khan jahan ali": "খানজাহান আলী", "kotwali": "কোতোয়ালী", "kushtia sadar": "কুষ্টিয়া সদর",
    "lalbagh": "লালবাগ", "matihar": "মতিহার", "meghna": "মেঘনা", "mujib nagar": "মুজিবনগর", "netrokona sadar": "নেত্রকোণা সদর",
    "new market": "নিউ মার্কেট", "pahartali": "পাহাড়তলী", "patenga": "পতেঙ্গা", "rajpara": "রাজপাড়া", "rangpur sadar": "রংপুর সদর",
    "sabujbagh": "সবুজবাগ", "saltha": "সালথা", "shah ali": "শাহ আলী", "shah makhdum": "শাহ মখদুম", "shahbagh": "শাহবাগ",
    "tejgaon ind. area": "তেজগাঁও শিল্পাঞ্চল", "titas": "তিতাস", "turag": "তুরাগ",
}
BN_DIGITS = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")
EN_SUFFIX_RE = re.compile(r"\b(upazila|subdistrict|union|parishad|council|thana|bazar|bazaar)\b")
BN_SUFFIX_RE = re.compile(r"\s*(উপজেলা|থানা|ইউনি\S*( পরিষদ)?)(\s*\(.*\))?$")


def name_key(name: str) -> str:
    """English spelling reduced so that common variants of one Bangla name come out alike."""
    s = re.sub(r"\(.*?\)", "", name.lower())
    s = re.sub(r"[^a-z]", "", EN_SUFFIX_RE.sub("", s))
    for a, b in (("aa", "a"), ("ee", "i"), ("oo", "u"), ("h", ""), ("v", "b"), ("w", "o"), ("z", "j"), ("y", "i")):
        s = s.replace(a, b)
    return s


def similar(a: str, b: str, least: float) -> bool:
    ka, kb = name_key(a), name_key(b)
    return bool(ka and kb) and SequenceMatcher(None, ka, kb).ratio() >= least


def strip_bn_suffix(bn: str) -> str:
    """English labels carry no "Upazila"/"Union" suffix; match that in Bangla."""
    return BN_SUFFIX_RE.sub("", unicodedata.normalize("NFC", bn)).strip() or bn


class NameShapes:
    """Bangla names found by where a place is, so namesakes elsewhere cannot be mixed up."""

    def __init__(self, areas: list[tuple[str, str, Any]], places: list[tuple[float, float, str, str]]):
        self.areas, self.places = areas, places
        self.area_tree = STRtree([a[2] for a in areas])
        self.place_tree = STRtree([Point(p[:2]) for p in places])

    def by_area(self, geom: Any, name_en: str, least_overlap: float = 0.2) -> str | None:
        """The OpenStreetMap area covering the same ground, if its English name also agrees."""
        best, name = least_overlap, None
        for i in self.area_tree.query(geom, predicate="intersects"):
            en, bn, other = self.areas[i]
            shared = geom.intersection(other).area
            overlap = shared / (geom.area + other.area - shared)
            if overlap >= best and similar(name_en, en, 0.8):
                best, name = overlap, strip_bn_suffix(bn)
        return name

    def by_place_inside(self, geom: Any, name_en: str) -> str | None:
        """A town or village of the same name inside the area (unions are named after one)."""
        found = {unicodedata.normalize("NFC", self.places[i][3]) for i in self.place_tree.query(geom, predicate="contains")
                 if similar(name_en, self.places[i][2], 1.0)}  # a near miss may be another village
        return found.pop() if len(found) == 1 else None


SIDES = {"uttar": ("north", "উত্তর"), "north": ("north", "উত্তর"), "dakshin": ("south", "দক্ষিণ"), "dakhin": ("south", "দক্ষিণ"),
         "dhakhin": ("south", "দক্ষিণ"), "dakkhin": ("south", "দক্ষিণ"), "south": ("south", "দক্ষিণ"), "purba": ("east", "পূর্ব"),
         "purbo": ("east", "পূর্ব"), "east": ("east", "পূর্ব"), "paschim": ("west", "পশ্চিম"), "poschim": ("west", "পশ্চিম"),
         "pashchim": ("west", "পশ্চিম"), "west": ("west", "পশ্চিম"), "madhya": ("middle", "মধ্য"), "moddho": ("middle", "মধ্য"),
         "middle": ("middle", "মধ্য")}
SIDES_BN = {bn for _, bn in SIDES.values()}
# Misspellings in the union list, wrong wherever they occur
BN_TYPOS = (("গজ্ঞ", "গঞ্জ"), ("দক্ষিন", "দক্ষিণ"), ("নারায়ন", "নারায়ণ"), ("ব্রক্ষ্ম", "ব্রহ্ম"), ("পুর্ব", "পূর্ব"), ("ব্রাহ্মন", "ব্রাহ্মণ"),
            ("লক্ষীপুর", "লক্ষ্মীপুর"), ("দূর্গা", "দুর্গা"), ("চাঁন্দ", "চান্দ"), ("কতুবপুর", "কুতুবপুর"),
            ("কৃঞ্চ", "কৃষ্ণ"), ("রম্ন", "রু"), ("কাঁশোকাপুর", "কাঁশোপাড়া"),
            ("ইজারাসিন্দুর", "এগারসিন্দুর"))
# Bangla consonants grouped by how English spellings write them
BN_SOUNDS = {c: s for s, cs in {"k": "কখ", "g": "গঘ", "j": "জঝয", "t": "টঠতথৎ", "d": "ডঢদধ", "n": "নণঙঞং", "p": "পফ", "b": "বভ",
                                "m": "ম", "r": "র", "l": "ল", "s": "শষসচছ"}.items() for c in cs}


def _bn_sounds(bn: str, nasal: str) -> str:
    text = unicodedata.normalize("NFD", bn).replace("ঁ", nasal)
    for a, b in (("ক্ষ", "ক"), ("জ্ঞ", "গ"), ("ড\u09bc", "র"), ("ঢ\u09bc", "র"), ("য\u09bc", ""), ("্য", ""), ("্ব", ""), ("ঙ্গ", "ঙ")):
        text = text.replace(a, b)
    return re.sub(r"(.)\1+", r"\1", "".join(BN_SOUNDS.get(c, "") for c in text))


def _en_sounds(en: str, ng: str) -> str:
    s = re.sub(r"[^a-z]", "", re.sub(r"ga?ou?n\b", "ga", en.lower()))
    for a, b in (("ksh", "k"), ("ng", ng), ("ch", "s"), ("x", "k"), ("q", "k"), ("c", "k"), ("f", "p"), ("v", "b"), ("z", "j")):
        s = s.replace(a, b)
    return re.sub(r"(.)\1+", r"\1", re.sub(r"[aeiouhwy]", "", s))


def sounds_alike(bn: str, en: str) -> float:
    """How well the consonants of a Bangla name fit an English spelling, 0 to 1. Catches a name put on the wrong row."""
    bn = " ".join(w for w in bn.split() if w not in SIDES_BN and w != "সদর")
    en = " ".join(w for w in re.findall(r"[a-z]+", re.sub(r"\(part\)", "", en.lower())) if w not in SIDES and w != "sadar")
    # "ঁ" is written as n or left out; "ng" is one sound in Rangpur and two in Khanganj
    pairs = [(_bn_sounds(bn, nasal), _en_sounds(en, ng)) for nasal in ("", "ন") for ng in ("n", "ng")]
    return max(SequenceMatcher(None, a, b, autojunk=False).ratio() if a or b else 1.0 for a, b in pairs)


def split_side(name_en: str) -> tuple[frozenset[str], str, bool]:
    """'Paikpara (South)' and 'Dakshin Paik Para' are the same: ({'south'}, 'paikpara', False). The last says 'Sadar'."""
    words = re.findall(r"[a-z]+", re.sub(r"\(part\)", "", name_en.lower()))
    side = frozenset(SIDES[w][0] for w in words if w in SIDES)
    rest = [w for w in words if w not in SIDES and w != "sadar"]
    # list spellings write the inherent vowel as "o" (Boro), the map as "a" (Bara)
    return side, name_key(" ".join(rest)).replace("o", "a"), "sadar" in words


class UnionList:
    """The bangladesh-geocode union list: names with a position, used only where both position and spelling agree."""

    def __init__(self, rows: list[list[str]]):
        self.rows = []
        for row in rows:
            if len(row) < 8 or not row[6] or not row[7] or not BENGALI_RE.search(row[3]):
                continue
            side, key, sadar = split_side(row[2])
            if key:
                self.rows.append((float(row[7]), float(row[6]), row[2].strip(), self.clean(row[3]), side, key, sadar))
        self.tree = STRtree([Point(r[:2]) for r in self.rows])
        self.doubtful: list[tuple[str, str, str]] = []

    @staticmethod
    def clean(bn: str) -> str:
        bn = SPACE_RE.sub(" ", unicodedata.normalize("NFC", bn)).strip()
        for wrong, right in BN_TYPOS:
            bn = bn.replace(unicodedata.normalize("NFC", wrong), unicodedata.normalize("NFC", right))
        words, sides = strip_bn_suffix(bn).split(), []
        while len(words) > 1 and words[-1].strip("()") in SIDES_BN:  # the map writes the side first
            sides.insert(0, words.pop().strip("()"))
        return " ".join(sides + words)

    def find(self, geom: Any, name_en: str, least: float = 0.84) -> tuple[str, float] | None:
        """Bangla name and spelling agreement of the listed union inside this boundary."""
        if name_en.lower().split()[-1].startswith("paurasha"):
            return None  # a town, not the union around it
        side, key, sadar = split_side(name_en)
        found = []
        for i in self.tree.query(geom, predicate="contains"):
            row = self.rows[i]
            ratio = SequenceMatcher(None, key, row[5], autojunk=False).ratio() if key and row[4] == side else 0
            longer, shorter = sorted((key, row[5]), key=len, reverse=True)
            if len(longer) - len(shorter) >= 2 and (longer.startswith(shorter) or longer.endswith(shorter)):
                continue  # Hatfulbari is not Fulbari but the union next to it
            if ratio >= least:
                found.append((ratio, row))
        if not found:
            return None
        found.sort(key=lambda f: -f[0])
        ratio, row = found[0]
        if len(found) > 1 and found[1][0] == ratio and found[1][1][3] != row[3]:
            self.doubtful.append((name_en, row[3], f"also {found[1][1][3]}"))
            return None
        fit = min(sounds_alike(row[3], row[2]), sounds_alike(row[3], name_en))
        if fit <= 0.75 or re.search(r"[A-Za-z0-9?]", row[3]):
            self.doubtful.append((name_en, row[3], f"not used, listed as {row[2]}"))
            return None
        if fit < 0.85:
            self.doubtful.append((name_en, row[3], f"used, listed as {row[2]}"))
        bn = row[3] if sadar or not row[6] else re.sub(r"\s*সদর$", "", row[3])
        return bn, ratio


def load_union_list() -> UnionList | None:
    if not UNION_NAMES_PATH.is_file():
        return None
    with UNION_NAMES_PATH.open(encoding="utf-8-sig", newline="") as f:
        return UnionList(list(csv.reader(f)))


def numbered_bn(name_en: str) -> str | None:
    """'Ward No-05 (Part)', 'Paurashava' and 'Camp 8E' are descriptions, not names."""
    if name_en == "Paurashava":
        return "পৌরসভা"
    m = re.fullmatch(r"Ward No-(\d+)( \([Pp]art\))?", name_en)
    if m:
        return f"ওয়ার্ড নং {m[1].translate(BN_DIGITS)}{' (অংশ)' if m[2] else ''}"
    m = re.fullmatch(r"Camp (\d+)([EW]?)", name_en)
    if m:
        return f"ক্যাম্প {m[1].translate(BN_DIGITS)}{ {'E': 'ই', 'W': 'ডব্লিউ', '': ''}[m[2]]}"
    return None


def _clean_text(val: str | None) -> str | None:
    if not val:
        return None
    s = SPACE_RE.sub(" ", str(val)).strip()
    return s or None


def extract_bilingual_names(
    name: str | None,
    name_en: str | None,
    name_bn: str | None,
) -> tuple[str | None, str | None]:
    """Return `(resolved_name_en, resolved_name_bn)` cleanly separated by script."""
    raw = _clean_text(name)
    en = _clean_text(name_en)
    bn = _clean_text(name_bn)

    if raw:
        has_bn_chars = bool(BENGALI_RE.search(raw))
        if has_bn_chars and not bn:
            bn = raw
        elif not has_bn_chars and not en:
            en = raw

    if en and not bn:
        bn = MAJOR_BN_MAP.get(en.lower())
    if not en and bn:
        en = bn
    return en, bn


def _parse_population(raw: str | None) -> int | None:
    if not raw:
        return None
    digits = re.sub(r"[^\d]", "", str(raw))
    if not digits:
        return None
    try:
        pop = int(digits)
        return pop if pop > 0 else None
    except ValueError:
        return None


def compute_rank(kind: str, population: int | None, has_bn: bool) -> float:
    rank = BASE_RANK.get(kind, 100.0)
    if population and population > 0:
        rank += min(150.0, 20.0 * math.log10(population))
    if has_bn:
        rank += 5.0
    return round(rank, 1)


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r_km = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r_km * math.asin(min(1.0, math.sqrt(max(0.0, a))))


def _norm_key(label: dict[str, Any]) -> str:
    en = (label.get("name_en") or "").strip().lower()
    en = re.sub(r"\s+", " ", en)
    return en or (label.get("name_bn") or "").strip()


def deduplicate_labels(labels: list[dict[str, Any]], radius_km: float = 1.0) -> list[dict[str, Any]]:
    """Drop duplicate same-name points within `radius_km`, keeping highest rank and preserving Bangla."""
    ordered = sorted(
        labels,
        key=lambda item: (float(item.get("rank", 0.0)), 1 if item.get("name_bn") else 0),
        reverse=True,
    )
    cell_deg = max(0.01, radius_km / 90.0)
    buckets: dict[tuple[str, int, int], list[dict[str, Any]]] = {}
    kept: list[dict[str, Any]] = []

    for item in ordered:
        key = _norm_key(item)
        if not key:
            continue
        lon = float(item["lon"])
        lat = float(item["lat"])
        gx = math.floor(lon / cell_deg)
        gy = math.floor(lat / cell_deg)

        duplicate_of: dict[str, Any] | None = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for existing in buckets.get((key, gx + dx, gy + dy), ()):
                    if haversine_km(lon, lat, float(existing["lon"]), float(existing["lat"])) <= radius_km:
                        duplicate_of = existing
                        break
                if duplicate_of is not None:
                    break
            if duplicate_of is not None:
                break

        if duplicate_of is not None:
            if not duplicate_of.get("name_bn") and item.get("name_bn"):
                duplicate_of["name_bn"] = item["name_bn"]
            if duplicate_of.get("population") is None and item.get("population") is not None:
                duplicate_of["population"] = item["population"]
            continue

        entry = dict(item)
        kept.append(entry)
        buckets.setdefault((key, gx, gy), []).append(entry)

    return kept


def _scan_osm_pbf(pbf_path: Path, bbox: tuple[float, float, float, float]) -> tuple[list[dict[str, Any]], dict[str, tuple[float, float, str]]]:
    """Use C++-level osmium FileProcessor filters so the 356 MB PBF parses in seconds."""
    west, south, east, north = bbox
    items: list[dict[str, Any]] = []
    name_to_bn: dict[str, tuple[float, float, str]] = {}

    # Pass 1: admin relations -> map admin_centre/label node IDs to union/upazila/district tags
    rel_level_map = {"4": "division", "5": "district", "6": "upazila", "7": "upazila", "8": "union"}
    rel_node_meta: dict[int, tuple[str, str | None, str | None, int | None]] = {}
    rel_fp = (
        osmium.FileProcessor(str(pbf_path), osmium.osm.RELATION)
        .with_filter(osmium.filter.EmptyTagFilter().enable_for(osmium.osm.RELATION))
        .with_filter(osmium.filter.KeyFilter("admin_level"))
    )
    for rel in rel_fp:
        al = (rel.tags.get("admin_level") or "").strip()
        kind = rel_level_map.get(al)
        if not kind:
            continue
        en, bn = extract_bilingual_names(rel.tags.get("name"), rel.tags.get("name:en"), rel.tags.get("name:bn"))
        if not en:
            continue
        pop = _parse_population(rel.tags.get("population"))
        for mem in rel.members:
            if mem.type == "n" and mem.role in ("admin_centre", "label"):
                rel_node_meta[int(mem.ref)] = (kind, en, bn, pop)
                break

    # Pass 2: all place/admin-tagged nodes
    node_fp = (
        osmium.FileProcessor(str(pbf_path), osmium.osm.NODE)
        .with_filter(osmium.filter.EmptyTagFilter().enable_for(osmium.osm.NODE))
        .with_filter(osmium.filter.KeyFilter("place", "admin_level"))
    )
    seen_node_ids: set[int] = set()
    for n in node_fp:
        if not n.location.valid():
            continue
        lon, lat = float(n.location.lon), float(n.location.lat)
        if not (west <= lon <= east and south <= lat <= north):
            continue
        place = (n.tags.get("place") or "").strip().lower()
        admin_level = (n.tags.get("admin_level") or "").strip()
        if place == "hamlet":
            continue

        if place in ("city", "town", "village"):
            kind = place
        elif place in ("suburb", "quarter", "neighbourhood"):
            kind = "suburb"
        elif place in ("state", "division") or admin_level == "4":
            kind = "division"
        elif place == "district" or admin_level == "5":
            kind = "district"
        elif place in ("county", "municipality", "subdistrict") or admin_level in ("6", "7"):
            kind = "upazila"
        elif admin_level == "8":
            kind = "union"
        else:
            continue

        en, bn = extract_bilingual_names(n.tags.get("name"), n.tags.get("name:en"), n.tags.get("name:bn"))
        if not en:
            continue
        seen_node_ids.add(int(n.id))
        if bn:
            name_to_bn.setdefault(en.lower(), (lon, lat, bn))
        pop = _parse_population(n.tags.get("population"))
        entry: dict[str, Any] = {
            "name_en": en,
            "name_bn": bn,
            "kind": kind,
            "lon": round(lon, 4),
            "lat": round(lat, 4),
            "rank": compute_rank(kind, pop, bool(bn)),
        }
        if pop is not None:
            entry["population"] = pop
        items.append(entry)

    # Pass 3: coordinates for relation admin_centre/label nodes that lacked a `place` tag
    missing_ids = [nid for nid in rel_node_meta if nid not in seen_node_ids]
    if missing_ids:
        id_fp = osmium.FileProcessor(str(pbf_path), osmium.osm.NODE).with_filter(osmium.filter.IdFilter(missing_ids))
        for n in id_fp:
            if not n.location.valid():
                continue
            lon, lat = float(n.location.lon), float(n.location.lat)
            if not (west <= lon <= east and south <= lat <= north):
                continue
            kind, en, bn, pop = rel_node_meta[int(n.id)]
            if bn and en:
                name_to_bn.setdefault(en.lower(), (lon, lat, bn))
            entry = {
                "name_en": en,
                "name_bn": bn,
                "kind": kind,
                "lon": round(lon, 4),
                "lat": round(lat, 4),
                "rank": compute_rank(kind, pop, bool(bn)),
            }
            if pop is not None:
                entry["population"] = pop
            items.append(entry)

    return items, name_to_bn


def _scan_name_shapes(pbf_path: Path) -> dict[str, NameShapes]:
    """Upazila and union areas with a Bangla name, and every place that has both names."""
    areas: dict[str, list] = {"upazila": [], "union": []}
    places = []
    to_wkb = osmium.geom.WKBFactory()
    fp = (osmium.FileProcessor(str(pbf_path)).with_areas(osmium.filter.KeyFilter("admin_level"))
          .with_filter(osmium.filter.KeyFilter("admin_level", "place")))
    for o in fp:
        en, bn = extract_bilingual_names(o.tags.get("name"), o.tags.get("name:en"), o.tags.get("name:bn"))
        if not en or not bn or BENGALI_RE.search(en) or not BENGALI_RE.search(bn):
            continue
        if o.is_node():
            if o.tags.get("place") and o.location.valid():
                places.append((o.location.lon, o.location.lat, en, bn))
        elif o.is_area() and not o.from_way():
            kind = {"6": "upazila", "7": "upazila", "8": "union"}.get(o.tags.get("admin_level") or "")
            if kind:
                try:
                    areas[kind].append((en, bn, from_wkb(bytes.fromhex(to_wkb.create_multipolygon(o))).buffer(0)))
                except RuntimeError:  # broken outline
                    continue
    return {kind: NameShapes(found, places) for kind, found in areas.items()}


def _scan_admin_relation_names(pbf_path: Path) -> dict[str, dict[str, set[str]]]:
    """{level_kind: {english name lower: {bangla names}}} from every OSM admin relation (no geometry needed)."""
    out: dict[str, dict[str, set[str]]] = {"district": {}, "upazila": {}, "union": {}}
    level_kind = {"5": "district", "6": "upazila", "7": "upazila", "8": "union"}
    fp = (
        osmium.FileProcessor(str(pbf_path), osmium.osm.RELATION)
        .with_filter(osmium.filter.EmptyTagFilter().enable_for(osmium.osm.RELATION))
        .with_filter(osmium.filter.KeyFilter("admin_level"))
    )
    for rel in fp:
        kind = level_kind.get((rel.tags.get("admin_level") or "").strip())
        if not kind:
            continue
        en, bn = extract_bilingual_names(rel.tags.get("name"), rel.tags.get("name:en"), rel.tags.get("name:bn"))
        if not en or not bn or not BENGALI_RE.search(bn) or BENGALI_RE.search(en):
            continue
        for key in {en.lower(), re.sub(r"\s+(upazila|union|union parishad|sadar upazila|thana)$", "", en.lower())}:
            out[kind].setdefault(key, set()).add(bn)
    return out


def _unique_bn(names: dict[str, set[str]], key: str) -> str | None:
    """Bangla name only when every OSM relation with this English name agrees (no guessing between namesakes)."""
    hits = names.get(key.lower()) or set()
    return next(iter(hits)) if len(hits) == 1 else None


def _load_union_file_labels(name_to_bn: dict[str, tuple[float, float, str]],
                            rel_names: dict[str, dict[str, set[str]]],
                            shapes: NameShapes | None = None,
                            union_list: UnionList | None = None) -> list[dict[str, Any]]:
    """All 64 districts (dissolved from unions) and every union, from the nationwide union file."""
    if not UNION_FILE_PATH.is_file():
        return []
    from shapely.ops import unary_union
    raw = json.loads(UNION_FILE_PATH.read_text(encoding="utf-8"))
    by_district: dict[str, list] = {}
    labels: list[dict[str, Any]] = []
    for feat in raw.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry")
        if not geom:
            continue
        try:
            g = shape(geom)
        except Exception:
            continue
        dist = GADM_DISTRICT_FIX.get(props.get("NAME_2") or "", props.get("NAME_2") or "")
        if dist:
            by_district.setdefault(dist, []).append(g)
        name_en = _clean_text(props.get("NAME_4"))
        if not name_en or (props.get("ENGTYPE_4") or "Union") != "Union":
            continue
        rep = g.representative_point()
        lon, lat = round(float(rep.x), 4), round(float(rep.y), 4)
        bn = None
        hit = name_to_bn.get(name_en.lower())
        if hit and haversine_km(lon, lat, hit[0], hit[1]) <= 6.0:
            bn = hit[2]
        if shapes and not bn:
            solid = g.buffer(0)
            bn = shapes.by_area(solid, name_en) or shapes.by_place_inside(solid, name_en)
        bn = bn or _unique_bn(rel_names.get("union", {}), name_en)
        listed = union_list.find(g.buffer(0), name_en) if union_list else None
        if listed and bn and listed[1] == 1.0 and sounds_alike(bn, name_en) < 0.4:
            union_list.doubtful.append((name_en, listed[0], f"replaced {bn}"))
            bn = None  # OpenStreetMap has another place's name here
        bn = bn or (listed[0] if listed else None)
        labels.append({"name_en": name_en, "name_bn": bn, "kind": "union", "lon": lon, "lat": lat,
                       "rank": compute_rank("union", None, bool(bn)) + 5.0})
    for dist, geoms in by_district.items():
        try:
            rep = unary_union([x.buffer(0) for x in geoms]).representative_point()
        except Exception:
            continue
        bn = DISTRICT_BN.get(dist) or _unique_bn(rel_names.get("district", {}), dist)
        labels.append({"name_en": dist, "name_bn": bn, "kind": "district", "lon": round(float(rep.x), 4),
                       "lat": round(float(rep.y), 4), "rank": compute_rank("district", None, bool(bn)) + 20.0})
    return labels


def _country_clip_tree() -> STRtree | None:
    if not ADM3_PATH.is_file():
        return None
    raw = json.loads(ADM3_PATH.read_text(encoding="utf-8"))
    geoms = []
    for f in raw.get("features", []):
        if f.get("geometry"):
            try:
                geoms.append(shape(f["geometry"]).buffer(0.025))
            except Exception:
                continue
    return STRtree(geoms) if geoms else None


def _load_adm_labels(name_to_bn: dict[str, tuple[float, float, str]],
                     rel_names: dict[str, dict[str, set[str]]] | None = None,
                     shapes: dict[str, NameShapes] | None = None,
                     union_list: UnionList | None = None) -> list[dict[str, Any]]:
    rel_names = rel_names or {}
    shapes = shapes or {}
    labels: list[dict[str, Any]] = []

    if ADM3_PATH.is_file():
        raw = json.loads(ADM3_PATH.read_text(encoding="utf-8"))
        for feat in raw.get("features", []):
            props = feat.get("properties") or {}
            name_en = _clean_text(props.get("shapeName"))
            geom = feat.get("geometry")
            if not name_en or not geom:
                continue
            try:
                rep = shape(geom).representative_point()
                lon, lat = round(float(rep.x), 4), round(float(rep.y), 4)
            except Exception:
                continue
            bn = _clean_text(props.get("name_bn") or props.get("shapeName_bn")) or MAJOR_BN_MAP.get(name_en.lower())
            if not bn and "upazila" in shapes:
                bn = shapes["upazila"].by_area(shape(geom).buffer(0), name_en)
            bn = bn or UPAZILA_BN.get(name_en.lower()) or _unique_bn(rel_names.get("upazila", {}), name_en)
            if not bn:
                hit = name_to_bn.get(name_en.lower()) or name_to_bn.get(f"{name_en.lower()} upazila")
                if hit and haversine_km(lon, lat, hit[0], hit[1]) <= 20.0:
                    bn = hit[2]
            labels.append({
                "name_en": name_en,
                "name_bn": bn,
                "kind": "upazila",
                "lon": lon,
                "lat": lat,
                "rank": compute_rank("upazila", None, bool(bn)) + 15.0,
            })

    if ADM4_PILOTS_PATH.is_file():
        raw4 = json.loads(ADM4_PILOTS_PATH.read_text(encoding="utf-8"))
        for feat in raw4.get("features", []):
            props = feat.get("properties") or {}
            name_en = _clean_text(props.get("shapeName"))
            geom = feat.get("geometry")
            if not name_en or not geom:
                continue
            try:
                rep = shape(geom).representative_point()
                lon, lat = round(float(rep.x), 4), round(float(rep.y), 4)
            except Exception:
                continue
            hit = name_to_bn.get(name_en.lower()) or name_to_bn.get(f"{name_en.lower()} union")
            bn = hit[2] if (hit and haversine_km(lon, lat, hit[0], hit[1]) <= 15.0) else None
            if not bn and "union" in shapes:
                solid = shape(geom).buffer(0)
                bn = shapes["union"].by_area(solid, name_en) or shapes["union"].by_place_inside(solid, name_en)
            if not bn and union_list:
                listed = union_list.find(shape(geom).buffer(0), name_en)
                bn = listed[0] if listed else None
            labels.append({
                "name_en": name_en,
                "name_bn": bn,
                "kind": "union",
                "lon": lon,
                "lat": lat,
                "rank": compute_rank("union", None, bool(bn)) + 15.0,
            })

    return labels


def build_place_labels(
    *,
    pbf_path: Path = OSM_PBF_PATH,
    out_json: Path = PLACE_LABELS_PATH,
    out_gz: Path = PLACE_LABELS_GZ_PATH,
) -> dict[str, Any]:
    name_to_bn: dict[str, tuple[float, float, str]] = {}
    combined: list[dict[str, Any]] = []
    if pbf_path.is_file():
        print(f"Scanning OSM places & admin relations in {pbf_path}...", flush=True)
        osm_items, name_to_bn = _scan_osm_pbf(pbf_path, BANGLADESH_BBOX)
        combined.extend(osm_items)
        print(f"  OSM items extracted: {len(osm_items):,}", flush=True)
    else:
        print(f"WARNING: {pbf_path} not found; building from ADM boundaries only.", flush=True)

    rel_names = _scan_admin_relation_names(pbf_path) if pbf_path.is_file() else {}
    shapes = _scan_name_shapes(pbf_path) if pbf_path.is_file() else {}
    union_list = load_union_list()
    if union_list is None:
        print(f"WARNING: {UNION_NAMES_PATH} not found; most unions will have no Bangla name.", flush=True)
    combined.extend(_load_adm_labels(name_to_bn, rel_names, shapes, union_list))
    union_file_labels = _load_union_file_labels(name_to_bn, rel_names, shapes.get("union"), union_list)
    combined.extend(union_file_labels)
    have_districts = {it["name_en"].lower() for it in union_file_labels if it["kind"] == "district"}

    seen_divisions = {it["name_en"].lower() for it in combined if it["kind"] == "division"}
    for div in DIVISIONS_FALLBACK:
        if div["name_en"].lower() not in seen_divisions:
            combined.append({
                "name_en": div["name_en"],
                "name_bn": div["name_bn"],
                "kind": "division",
                "lon": div["lon"],
                "lat": div["lat"],
                "population": div["pop"],
                "rank": compute_rank("division", div["pop"], True) + 20.0,
            })

    # Deduplicate divisions across wide radius (60 km) so each of the 8 divisions appears once
    divs_only = [it for it in combined if it["kind"] == "division"]
    non_divs = [it for it in combined if it["kind"] != "division"]
    combined = deduplicate_labels(divs_only, radius_km=80.0) + non_divs

    for d_en, d_lon, d_lat in DISTRICT_COORDS:
        if d_en.lower() in have_districts:
            continue  # the union file gives every district a point inside its own boundary
        d_bn = MAJOR_BN_MAP.get(d_en.lower())
        combined.append({
            "name_en": d_en,
            "name_bn": d_bn,
            "kind": "district",
            "lon": round(d_lon, 4),
            "lat": round(d_lat, 4),
            "rank": compute_rank("district", None, bool(d_bn)) + 20.0,
        })

    clip_tree = _country_clip_tree()
    if clip_tree is not None:
        combined = [
            it for it in combined
            if it["kind"] in ("division", "district")
            or len(clip_tree.query(Point(it["lon"], it["lat"]), predicate="intersects")) > 0
        ]

    if have_districts:
        combined = [it for it in combined
                    if it["kind"] != "district" or it in union_file_labels or it["name_en"].lower() not in have_districts]

    # a "Bangla" name must contain Bangla letters (a few OSM name:bn tags are Latin)
    for it in combined:
        if it.get("name_bn") and not BENGALI_RE.search(it["name_bn"]):
            it["name_bn"] = None
        elif it.get("name_bn") and it["kind"] in ("upazila", "union"):
            it["name_bn"] = strip_bn_suffix(it["name_bn"])
        if not it.get("name_bn"):
            it["name_bn"] = numbered_bn(it["name_en"]) or (UPAZILA_BN.get(it["name_en"].lower()) if it["kind"] == "upazila" else None)
        elif it["kind"] == "suburb" and numbered_bn(it["name_en"]):
            it["name_bn"] = numbered_bn(it["name_en"])

    # "Natore Paurashava" is the town of that upazila
    towns: dict[str, set[str]] = {}
    for it in combined:
        if it["kind"] in ("upazila", "district", "town") and it.get("name_bn"):
            towns.setdefault(it["name_en"].lower(), set()).add(unicodedata.normalize("NFC", it["name_bn"]))
    for it in combined:
        m = re.fullmatch(r"(.+) Paurashav?a?", it["name_en"])
        if m and not it.get("name_bn"):
            town = _unique_bn(towns, m[1])
            it["name_bn"] = f"{town} পৌরসভা" if town else None

    deduped = deduplicate_labels(combined, radius_km=1.0)
    deduped.sort(key=lambda item: float(item.get("rank", 0.0)), reverse=True)

    counts = Counter(item["kind"] for item in deduped)
    bn_count = sum(1 for item in deduped if item.get("name_bn"))
    payload: dict[str, Any] = {
        "count": len(deduped),
        "counts_by_kind": dict(sorted(counts.items())),
        "bangla_coverage_pct": round(100.0 * bn_count / max(1, len(deduped)), 1),
        "sources": [
            "OpenStreetMap places (ODbL)",
            "geoBoundaries Bangladesh ADM3 & pilot ADM4 (CC BY 3.0 IGO)",
            "GADM-based union boundaries (bamis_admin; non-commercial use) for all 64 districts and nationwide unions",
        ],
        "labels": deduped,
    }

    out_json.parent.mkdir(parents=True, exist_ok=True)
    if union_list:
        payload["sources"].append("Bangla union names: bangladesh-geocode (MIT, (c) 2014 Nuhil Mehdy); positions from BBS via "
                                  "UN OCHA COD-AB (CC BY 3.0 IGO)")
        with out_json.with_name("place_labels_doubtful.csv").open("w", encoding="utf-8-sig", newline="") as f:
            csv.writer(f).writerows([("union", "bangla in list", "why"), *sorted(set(union_list.doubtful))])
    raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    tmp_json = out_json.with_suffix(".json.tmp")
    tmp_json.write_bytes(raw_bytes)
    tmp_json.replace(out_json)

    gz_bytes = gzip.compress(raw_bytes, compresslevel=9)
    tmp_gz = out_gz.with_suffix(".gz.tmp")
    tmp_gz.write_bytes(gz_bytes)
    tmp_gz.replace(out_gz)

    gz_mb = len(gz_bytes) / (1024.0 * 1024.0)
    print(
        f"Wrote {out_json} ({len(raw_bytes) / 1024:.1f} KiB) & {out_gz} ({gz_mb:.2f} MiB): "
        f"{len(deduped):,} labels, {payload['bangla_coverage_pct']}% with Bangla; kinds={payload['counts_by_kind']}",
        flush=True,
    )
    if gz_mb >= 3.0:
        raise RuntimeError(f"place_labels.json.gz exceeded 3 MB target ({gz_mb:.2f} MiB)")
    return payload


if __name__ == "__main__":
    build_place_labels()
