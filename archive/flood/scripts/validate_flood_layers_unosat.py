"""Score HydroLens flood layers against real flood maps (UNOSAT satellite-detected flood water).

Flood maps (CC BY-SA, UNOSAT via HDX; downloaded to .data/research/flood_validation/raw/ with the user's OK):
  2024-06-22..29, 2024-07-04..11, 2024-07-16..23  nationwide Sentinel flood extents ("new water / water increase")
  2024-06-19..22  Sylhet division Sentinel-1 flood extent
  2017-08-12, 2017-08-22 central Bangladesh, 2017-08-16 north-western Bangladesh

For every HAND site (scripts/build_hand_flood_layers.py) it rebuilds HAND on the same 30 m grid and asks, on land
(JRC occurrence < 50%) inside each map's analysed area:
  - what share of the land was flooded;
  - how well "low HAND" ranks the flooded land (AUC; 0.5 = no better than chance);
  - the lift of the app's HAND <= 1.5 m class and of the lowest 20% of HAND (flood rate there / flood rate overall);
  - the same for a simple alternative: JRC 1984-2021 water occurrence (how often a pixel has been water before).

Output: .data/research/flood_validation/hand_vs_unosat.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pyogrio
import rasterio
from rasterio import features as rfeatures
from shapely import from_wkb
from shapely.geometry import box, mapping
from shapely.ops import transform as shp_transform
from pyproj import Transformer
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings, terrain  # noqa: E402
import build_hand_flood_layers as bhf  # noqa: E402
import download_copdem  # noqa: E402

VAL = settings.DATA_DIR / "research" / "flood_validation"
G24 = VAL / "x" / "unosat_2024_07_16-23_gdb" / "TC20240502BGD.gdb"
G17 = VAL / "x" / "unosat_2017_08_gdb" / "FL20170815BGD_20170823.gdb"
EVENTS = [
    ("2024-06-22..29", G24, "ST1_20240622_20240629_FloodExtent_Bangladesh", "ST1_20240622_20240629_AnalysisExtent_Bangladesh"),
    ("2024-07-04..11", G24, "ST1_20240704_20240711_FloodExtent_Bangladesh", "ST1_20240704_20240711_AnalysisExtent_Bangladesh"),
    ("2024-07-16..23", G24, "ST1_20240716_20240723_FloodExtent_Bangladesh", "ST1_20240716_20240723_AnalysisExtent_Bangladesh"),
    ("2024-06-19..22 Sylhet", G24, "S1_20240619_20240622_FloodExtent_Sylhet", "S1_20240619_20240622_AnalysisExtent_Sylhet"),
    ("2017-08-12 central", G17, "ST_20170812_FL20170815BGD_CentralBangladesh_SatelliteDetectedFloodWaters",
     "ST_20170812_FL20170815BGD_CentralBangladesh_Analysis_Extent"),
    ("2017-08-22 central", G17, "ST_20170822_FL20170815BGD_CentralBangladesh_SatelliteDetectedFloodWaters",
     "ST_20170822_FL20170815BGD_CentralBangladesh_Analysis_Extent"),
    ("2017-08-16 north-west", G17, "TX_20170816_FL20170815BGD_NorthWesternBangladesh_SatelliteDetectedFloodWaters",
     "TX_20170816_FL20170815BGD_NorthWesternBangladesh_Analysis_Extent"),
]
MIN_FLOODED_PCT = 1.0  # an event must flood at least 1% of a site's land to be scored there


def _layer_name(gdb: Path, name: str) -> str | None:
    names = [n for n, _ in pyogrio.list_layers(str(gdb))]
    if name in names:
        return name
    pref = [n for n in names if n.startswith(name[:60])]  # long names are truncated inside the gdb
    return pref[0] if pref else None


def _rasterize(gdb: Path, layer: str, bounds_ll: tuple[float, float, float, float], grid: dict[str, Any]) -> np.ndarray:
    lname = _layer_name(gdb, layer)
    if lname is None:
        return np.zeros((grid["height"], grid["width"]), bool)
    _, _, wkb, _ = pyogrio.raw.read(str(gdb), layer=lname, bbox=bounds_ll, read_geometry=True, columns=[])
    if wkb is None or len(wkb) == 0:
        return np.zeros((grid["height"], grid["width"]), bool)
    to_grid = Transformer.from_crs("EPSG:4326", grid["crs"], always_xy=True).transform
    clip = box(*bounds_ll)
    shapes = []
    for g in from_wkb(wkb):
        if g is None or g.is_empty:
            continue
        g = g.intersection(clip) if not clip.contains(g) else g
        if not g.is_empty:
            shapes.append((mapping(shp_transform(to_grid, g)), 1))
    if not shapes:
        return np.zeros((grid["height"], grid["width"]), bool)
    return rfeatures.rasterize(shapes, out_shape=(grid["height"], grid["width"]), transform=grid["transform"],
                               fill=0, dtype="uint8", all_touched=False).astype(bool)


def _lift(pred: np.ndarray, obs: np.ndarray, base: float) -> float | None:
    if not pred.any() or base <= 0:
        return None
    return round(float(obs[pred].mean()) / base, 2)


def score_site(region_id: str) -> dict[str, Any]:
    region = {"id": region_id, **settings.REGIONS[region_id]}
    dem_path = download_copdem.download_one(region_id, overwrite=False)
    with rasterio.open(dem_path) as src:
        dem = src.read(1).astype(np.float32)
        profile = dict(src.profile)
        valid = np.isfinite(dem) & (dem != src.nodata) & (dem > -500) & (dem < 9000)
        b = src.bounds
        to_ll = Transformer.from_crs(src.crs, "EPSG:4326", always_xy=True).transform
        xs, ys = to_ll([b.left, b.right, b.left, b.right], [b.bottom, b.bottom, b.top, b.top])
        bounds_ll = (min(xs), min(ys), max(xs), max(ys))
    grid = {"crs": str(profile["crs"]), "transform": profile["transform"], "width": int(profile["width"]),
            "height": int(profile["height"])}
    jrc = bhf._load_jrc_occurrence(region, profile)
    drain = valid & (jrc >= 25.0)
    if int(drain.sum()) < 25:
        drain = valid & (jrc >= 10.0)
    hand_m, _ = terrain.compute_hand(dem, drain, valid_mask=valid, bare_earth_window_px=5)
    land = valid & (jrc < 50.0) & np.isfinite(hand_m)

    out: dict[str, Any] = {"site": region_id, "label": region["label"], "events": {}}
    for name, gdb, flood_layer, extent_layer in EVENTS:
        extent = _rasterize(gdb, extent_layer, bounds_ll, grid)
        m = land & extent
        if m.sum() < 1000:
            continue
        flood = _rasterize(gdb, flood_layer, bounds_ll, grid) & m
        obs = flood[m]
        base = float(obs.mean())
        rec: dict[str, Any] = {"land_px": int(m.sum()), "flooded_pct": round(100 * base, 1)}
        if 100 * base < MIN_FLOODED_PCT or base > 0.99:
            rec["note"] = "too little (or too much) flooding at this site to score"
            out["events"][name] = rec
            continue
        h = hand_m[m]
        occ = jrc[m]
        low20 = h <= np.percentile(h, 20)
        occ_top20 = occ >= np.percentile(occ, 80) if np.percentile(occ, 80) > 0 else occ > 0
        rec.update({
            "hand_auc": round(float(roc_auc_score(obs, -h)), 3),
            "hand_le1_5m_share_pct": round(100 * float((h <= 1.5).mean()), 1),
            "hand_le1_5m_lift": _lift(h <= 1.5, obs, base),
            "hand_lowest20_lift": _lift(low20, obs, base),
            "jrc_occurrence_auc": round(float(roc_auc_score(obs, occ)), 3),
            "jrc_top20_lift": _lift(occ_top20, obs, base),
            "jrc_any_water_share_pct": round(100 * float((occ > 0).mean()), 1),
            "jrc_any_water_lift": _lift(occ > 0, obs, base),
        })
        out["events"][name] = rec
    return out


def main() -> None:
    sites = list(bhf.DEFAULT_REGIONS)
    results = []
    for rid in sites:
        try:
            r = score_site(rid)
        except Exception as exc:  # keep going; report the failure
            r = {"site": rid, "error": f"{type(exc).__name__}: {exc}"}
        results.append(r)
        print(json.dumps(r), flush=True)
    (VAL / "hand_vs_unosat.json").write_text(json.dumps(results, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
