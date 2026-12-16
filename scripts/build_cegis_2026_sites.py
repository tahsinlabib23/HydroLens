"""CEGIS 2026 riverbank-erosion prediction sites as a map layer, compared with Bank-Risk v3.

Source: bdnews24, 7 Oct 2026, "How much land did Jamuna, Ganges and Padma swallow in five decades?"
(https://bdnews24.com/bangladesh/mdn5s98nt1), reporting CEGIS's 2026 prediction: 11 vulnerable areas (7 Jamuna,
3 Ganges, 1 Padma), about 988 ha in total. The article names upazilas only (no unions, villages or banks) and gives
hectares per river, not per site; the CEGIS report itself (web.cegisbd.com) could not be reached.

So each site is drawn as the main-river corridor inside the named upazila (HydroRIVERS main stem, 6 km either side,
clipped to the geoBoundaries ADM3 polygon). That is "erosion expected somewhere along this stretch", not a bank line.
For each site it counts the Bank-Risk v3 strips (.data/reference/bank_risk/bank_risk_strips.geojson) inside it.

Output: .data/reference/cegis_2026/cegis_2026_sites.geojson
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

import pyogrio
from pyproj import Transformer
from shapely import from_wkb
from shapely.geometry import mapping, shape
from shapely.ops import transform as shp_transform, unary_union

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from canalwatchai import settings  # noqa: E402

REF = settings.DATA_DIR / "reference"
OUT = REF / "cegis_2026" / "cegis_2026_sites.geojson"
SOURCE_URL = "https://bdnews24.com/bangladesh/mdn5s98nt1"

# (river, district, ADM3 name as in geoBoundaries, approximate centroid to pick the right namesake, count of sites)
SITES = [
    ("Jamuna", "Kurigram", "Kurigram Sadar", None, 1),
    ("Jamuna", "Gaibandha", "Sundarganj", None, 2),
    ("Jamuna", "Gaibandha", "Fulchhari", None, 1),
    ("Jamuna", "Kurigram", "Raumari", None, 1),
    ("Jamuna", "Jamalpur", "Dewanganj", None, 1),
    ("Jamuna", "Sirajganj", "Kazipur", None, 1),
    ("Ganges", "Kushtia", "Daulatpur", (24.03, 88.84), 1),
    ("Ganges", "Pabna", "Sujanagar", None, 1),
    ("Ganges", "Pabna / Kushtia", "Ishwardi", None, None),
    ("Ganges", "Pabna / Kushtia", "Pabna Sadar", None, None),
    ("Ganges", "Pabna / Kushtia", "Kushtia Sadar", None, None),
    ("Padma", "Faridpur", "Sadarpur", None, 1),
]
CORRIDOR_M = 6000.0
MIN_UPLAND_SKM = 400_000  # Ganges, Brahmaputra-Jamuna and Padma main stems only


def main() -> None:
    adm = json.loads((REF / "admin_boundaries" / "bangladesh_adm3_simplified.geojson").read_text(encoding="utf-8"))
    by_name: dict[str, list] = {}
    for f in adm["features"]:
        by_name.setdefault(f["properties"]["shapeName"], []).append(shape(f["geometry"]))

    shp = "/vsizip/" + str(REF / "hydrorivers" / "HydroRIVERS_v10_as_shp.zip").replace("\\", "/") + "/HydroRIVERS_v10_as_shp/HydroRIVERS_v10_as.shp"
    meta, _, wkb, cols = pyogrio.raw.read(shp, bbox=(88.0, 22.5, 91.0, 26.5), columns=["UPLAND_SKM"], where=f"UPLAND_SKM > {MIN_UPLAND_SKM}")
    rivers_ll = unary_union([g for g in from_wkb(wkb) if g is not None])

    to_m = Transformer.from_crs("EPSG:4326", "EPSG:32646", always_xy=True).transform
    to_ll = Transformer.from_crs("EPSG:32646", "EPSG:4326", always_xy=True).transform
    corridor_m = shp_transform(to_m, rivers_ll).buffer(CORRIDOR_M)

    strips = json.loads((REF / "bank_risk" / "bank_risk_strips.geojson").read_text(encoding="utf-8"))["features"]
    strip_geoms_m = [(shp_transform(to_m, shape(s["geometry"])), s["properties"]) for s in strips]

    feats = []
    for river, district, upazila, near, n_sites in SITES:
        cands = by_name.get(upazila) or []
        if not cands:
            print("missing upazila", upazila)
            continue
        poly = min(cands, key=lambda g: (g.centroid.y - near[0]) ** 2 + (g.centroid.x - near[1]) ** 2) if near else cands[0]
        stretch_m = shp_transform(to_m, poly).intersection(corridor_m)
        if stretch_m.is_empty:
            print("no main river inside", upazila)
            continue
        inside = [p for g, p in strip_geoms_m if g.intersects(stretch_m)]
        levels = Counter(p["level"] for p in inside)
        props = {
            "source": "CEGIS riverbank erosion prediction 2026, as reported by bdnews24 (7 Oct 2026)",
            "source_url": SOURCE_URL,
            "river": river,
            "district": district,
            "upazila": upazila,
            "cegis_sites": n_sites,
            "precision": "upazila only: CEGIS's exact bank and village were not published in the source",
            "hydrolens_strips": len(inside),
            "hydrolens_high_or_very_high": levels.get("high", 0) + levels.get("very_high", 0),
            "hydrolens_max_p": max((p["p_retreat_gt50m_pct"] for p in inside), default=None),
            "hydrolens_reaches": sorted({p["reach"] for p in inside}),
        }
        feats.append({"type": "Feature", "geometry": mapping(shp_transform(to_ll, stretch_m.simplify(60))), "properties": props})
        print(f"{river:7s} {upazila:14s} strips={len(inside):3d} high+={props['hydrolens_high_or_very_high']:3d} max_p={props['hydrolens_max_p']}")

    all_high = [p for g, p in strip_geoms_m if p["level"] in ("high", "very_high")]
    in_any = sum(1 for g, p in strip_geoms_m if p["level"] in ("high", "very_high")
                 and any(g.intersects(shp_transform(to_m, shape(f["geometry"]))) for f in feats))
    meta_out = {
        "title": "CEGIS 2026 predicted erosion areas (upazila level)",
        "totals_reported": {"Jamuna": "460 ha land, 64 ha settlement", "Ganges": "320 ha land, 5 ha settlement",
                            "Padma": "135 ha land, 4 ha settlement", "all": "about 988 ha"},
        "threatened_facilities_reported": ["2 government primary schools (Gaibandha)", "2 mosques (Kurigram)",
                                           "a mosque and a community clinic (Jamalpur)", "a high school (Kushtia)"],
        "cegis_2025_check_reported": "Jamuna 4 of 5 forecast sites eroded, plus 2 unforecast; Padma all forecast sites eroded; "
                                     "Ganges all sites plus 2 unforecast; 1,137 ha lost in 2025",
        "hydrolens_comparison": {
            "high_or_very_high_strips_total": len(all_high),
            "of_which_inside_a_cegis_2026_area": in_any,
            "note": "Bank-Risk v3 strips are issued from the 2026 dry-season masks (they forecast the 2027 season); "
                    "CEGIS 2026 forecasts the 2026 season, and Kurigram Sadar (Jamuna) and Sadarpur (Padma) lie outside HydroLens's 20 reaches.",
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"type": "FeatureCollection", "metadata": meta_out, "features": feats}), encoding="utf-8")
    print(json.dumps(meta_out["hydrolens_comparison"]))


if __name__ == "__main__":
    main()
