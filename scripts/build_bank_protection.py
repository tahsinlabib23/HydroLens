"""Bank-protection and embankment structures from the local OpenStreetMap extract, for the 18 erosion reaches.

Categories (from tags; names are used only for explicit structure words, and features that are POIs, i.e. have
amenity / building / shop / office / religion tags, are never counted):
  bank_protection   man_made=groyne / breakwater / revetment, or a way / node named "hard point", "revetment",
                    "groyne", "spur", "bank protection", "protection work" (also in Bangla)
  flood_embankment  man_made=embankment / dyke / levee, or embankment=yes on a non-road way
  road_embankment   embankment=yes on a highway (road on raised fill): kept for reference, not protection

OSM maps very few of these along the big rivers (see docs/guides/bank-protection.md), so this layer is used as an
independent check of the satellite "stopped bank" signal, not as the protection mask itself.

Source: .data/reference/osm/bangladesh-latest.osm.pbf (local, ODbL). Output:
.data/reference/bank_protection/osm_bank_protection.geojson
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts", ROOT / ".data" / "python"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import osmium  # noqa: E402
import rasterio  # noqa: E402
from rasterio.warp import transform_bounds  # noqa: E402

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402

PBF = settings.DATA_DIR / "reference" / "osm" / "bangladesh-latest.osm.pbf"
OUT = settings.DATA_DIR / "reference" / "bank_protection" / "osm_bank_protection.geojson"
PAD_DEG = 0.02
PROTECT_MAN_MADE = {"groyne", "breakwater", "revetment"}
EMBANK_MAN_MADE = {"embankment", "dyke", "levee"}
PROTECT_NAME = re.compile(
    r"hard\s*-?\s*point|revetment|groyne|groin\b|\bspur\b|bank\s+protection|protection\s+work|"
    "হার্ড পয়েন্ট|"   # হার্ড পয়েন্ট
    "তীর রক্ষা",                             # তীর রক্ষা
    re.I)
# buildings / services named after a structure (e.g. the "T-badh" mosque at Rajshahi) are not the structure; a park
# or viewpoint laid on top of one (Sirajganj "Hard Point", leisure=park) is, so leisure / tourism are allowed
POI_KEYS = ("amenity", "building", "shop", "office", "religion")


def reach_boxes() -> dict[str, tuple[float, float, float, float]]:
    boxes = {}
    for site, root, _, _ in bbc.REACHES:
        if not (root / f"{site}.json").is_file():
            continue
        sc = dict(bjl.read_scenes(root, site, qa=False))
        with rasterio.open(sc[max(sc)].path) as s:
            boxes[site] = transform_bounds(s.crs, "EPSG:4326", *s.bounds)
    return boxes


def classify(tags: dict[str, str]) -> str | None:
    if any(k in tags for k in POI_KEYS):
        return None
    mm = tags.get("man_made", "")
    if mm in PROTECT_MAN_MADE or tags.get("waterway") == "groyne":
        return "bank_protection"
    names = " ".join(tags.get(k, "") for k in ("name", "name:en", "name:bn", "description"))
    if PROTECT_NAME.search(names):
        return "bank_protection"
    if mm in EMBANK_MAN_MADE:
        return "flood_embankment"
    if tags.get("embankment") == "yes":
        return "road_embankment" if "highway" in tags else "flood_embankment"
    return None


class Collector:
    def __init__(self, boxes):
        self.boxes = {k: (a - PAD_DEG, b - PAD_DEG, c + PAD_DEG, d + PAD_DEG) for k, (a, b, c, d) in boxes.items()}
        self.feats: list[dict] = []

    def _sites(self, coords):
        return sorted({k for lon, lat in coords for k, (a, b, c, d) in self.boxes.items()
                       if a <= lon <= c and b <= lat <= d})

    def add(self, kind, geom, coords, tags, osm_id):
        sites = self._sites(coords)
        if sites:
            self.feats.append({"type": "Feature", "geometry": geom, "properties": {
                "category": kind, "osm_id": osm_id, "sites": sites,
                "man_made": tags.get("man_made"), "embankment": tags.get("embankment"),
                "highway": tags.get("highway"), "name": tags.get("name") or tags.get("name:en")}})


def scan(boxes) -> list[dict]:
    """One pass; the C++ key filter hands Python only objects that carry one of the keys classify() reads."""
    col = Collector(boxes)
    fp = (osmium.FileProcessor(str(PBF)).with_locations()
          .with_filter(osmium.filter.KeyFilter("man_made", "embankment", "waterway", "name", "name:en", "name:bn",
                                               "description")))
    for obj in fp:
        tags = dict(obj.tags)
        kind = classify(tags)
        if not kind:
            continue
        if obj.is_node():
            if obj.location.valid():
                c = [obj.location.lon, obj.location.lat]
                col.add(kind, {"type": "Point", "coordinates": c}, [c], tags, f"node/{obj.id}")
        elif obj.is_way():
            try:
                coords = [[nd.lon, nd.lat] for nd in obj.nodes]
            except osmium.InvalidLocationError:
                continue
            if len(coords) >= 2:
                col.add(kind, {"type": "LineString", "coordinates": coords}, coords, tags, f"way/{obj.id}")
    return col.feats


def main() -> None:
    feats = scan(reach_boxes())
    counts: dict[str, int] = {}
    for f in feats:
        counts[f["properties"]["category"]] = counts.get(f["properties"]["category"], 0) + 1
    src = json.loads((PBF.parent / f"{PBF.name}.json").read_text(encoding="utf-8"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"type": "FeatureCollection", "features": feats, "metadata": {
        "generated_utc": datetime.now(timezone.utc).isoformat(), "counts": counts,
        "osm_snapshot": src.get("osmosis_replication_timestamp"), "attribution": "© OpenStreetMap contributors (ODbL)"}},
        ensure_ascii=False), encoding="utf-8")
    print(counts, "->", OUT, flush=True)


if __name__ == "__main__":
    main()
