import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "scripts"), str(ROOT / ".data" / "python")]

import pytest  # noqa: E402

bbp = pytest.importorskip("build_bank_protection")


def test_classify_structures():
    assert bbp.classify({"man_made": "groyne"}) == "bank_protection"
    assert bbp.classify({"man_made": "breakwater"}) == "bank_protection"
    assert bbp.classify({"man_made": "revetment"}) == "bank_protection"
    assert bbp.classify({"leisure": "park", "name:en": "Hard Point"}) == "bank_protection"   # Sirajganj
    assert bbp.classify({"man_made": "embankment", "name": "Tulatuli Embankment"}) == "flood_embankment"
    assert bbp.classify({"embankment": "yes"}) == "flood_embankment"
    assert bbp.classify({"embankment": "yes", "highway": "tertiary"}) == "road_embankment"


def test_classify_rejects_places_named_after_structures():
    # mosque / school / shop named after a groyne or embankment is not the structure
    assert bbp.classify({"amenity": "place_of_worship", "building": "yes", "name": "T-badh groyne mosque"}) is None
    assert bbp.classify({"amenity": "school", "name": "Embankment school"}) is None
    assert bbp.classify({"name": "Orchard Point", "shop": "mall", "building": "yes"}) is None
    assert bbp.classify({"highway": "residential", "name": "Spurious road"}) is None   # word boundary on "spur"
    assert bbp.classify({"man_made": "pier"}) is None
