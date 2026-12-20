"""Does knowing BWDB flood-control polders fix the HAND flood map? Checked against real flood maps (UNOSAT).

Polders: BWDB project areas (public ArcGIS Online copy, 2021, 536 areas; licence not stated),
.data/reference/bwdb_polders/bwdb_projects.geojson. "Protected" = types FC, FCD, FCDI and PRO (town protection);
irrigation-only and drainage-only projects are left out.

For every HAND site and UNOSAT flood event already used in scripts/validate_flood_layers_unosat.py, on land:
  - share of land inside protected polders;
  - flood rate inside vs outside polders (does protection show in real floods?);
  - HAND AUC on all land (baseline) vs a "protected-aware" ranking (protected land ranked as least flood-prone,
    HAND order kept within each group) and HAND AUC outside polders only;
  - lift of the app's HAND <= 1.5 m class with and without polder land.

Output: .data/research/flood_validation/polder_vs_unosat.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio import features as rfeatures
from shapely.geometry import box, mapping, shape
from shapely.ops import transform as shp_transform
from sklearn.metrics import roc_auc_score

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings, terrain  # noqa: E402
import build_hand_flood_layers as bhf  # noqa: E402
import download_copdem  # noqa: E402
import validate_flood_layers_unosat as v  # noqa: E402

POLDERS = settings.DATA_DIR / "reference" / "bwdb_polders" / "bwdb_projects.geojson"
PROTECTED_TYPES = {"FC", "FCD", "FCDI", "PRO"}


def load_protected() -> list[tuple[Any, dict[str, Any]]]:
    doc = json.loads(POLDERS.read_text(encoding="utf-8"))
    out = []
    for f in doc["features"]:
        props = f.get("properties") or {}
        if str(props.get("NEWTYPE", "")).strip() in PROTECTED_TYPES and f.get("geometry"):
            g = shape(f["geometry"])
            if not g.is_valid:
                g = g.buffer(0)
            out.append((g, props))
    return out


def polder_mask(polys, bounds_ll, grid) -> tuple[np.ndarray, list[str]]:
    clip = box(*bounds_ll)
    to_grid = Transformer.from_crs("EPSG:4326", grid["crs"], always_xy=True).transform
    shapes, names = [], []
    for g, props in polys:
        if not g.intersects(clip):
            continue
        gi = g.intersection(clip)
        if gi.is_empty:
            continue
        shapes.append((mapping(shp_transform(to_grid, gi)), 1))
        names.append(f"{str(props.get('SNAME', '')).strip()} ({str(props.get('NEWTYPE', '')).strip()})")
    if not shapes:
        return np.zeros((grid["height"], grid["width"]), bool), []
    m = rfeatures.rasterize(shapes, out_shape=(grid["height"], grid["width"]), transform=grid["transform"],
                            fill=0, dtype="uint8").astype(bool)
    return m, names


def _auc(obs: np.ndarray, score: np.ndarray) -> float | None:
    if obs.all() or not obs.any():
        return None
    return round(float(roc_auc_score(obs, score)), 3)


def score_site(region_id: str, polys) -> dict[str, Any]:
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
    prot_full, names = polder_mask(polys, bounds_ll, grid)

    out: dict[str, Any] = {"site": region_id, "polders": names,
                           "protected_land_pct": round(100 * float(prot_full[land].mean()), 1), "events": {}}
    for name, gdb, flood_layer, extent_layer in v.EVENTS:
        extent = v._rasterize(gdb, extent_layer, bounds_ll, grid)
        m = land & extent
        if m.sum() < 1000:
            continue
        flood = v._rasterize(gdb, flood_layer, bounds_ll, grid) & m
        obs = flood[m]
        base = float(obs.mean())
        if 100 * base < v.MIN_FLOODED_PCT or base > 0.99:
            continue
        h = hand_m[m]
        prot = prot_full[m]
        rec: dict[str, Any] = {"flooded_pct": round(100 * base, 1),
                               "protected_pct": round(100 * float(prot.mean()), 1),
                               "hand_auc": _auc(obs, -h)}
        if prot.any() and (~prot).any():
            rin, rout = float(obs[prot].mean()), float(obs[~prot].mean())
            rec.update({
                "flood_rate_in_polders_pct": round(100 * rin, 1),
                "flood_rate_outside_pct": round(100 * rout, 1),
                "in_vs_out_ratio": round(rin / rout, 2) if rout > 0 else None,
                # protected land ranked below all unprotected land, HAND order kept inside each group
                "protected_aware_auc": _auc(obs, -h - 1000.0 * prot),
                "hand_auc_outside_polders": _auc(obs[~prot], -h[~prot]),
                "hand_le1_5m_lift": v._lift(h <= 1.5, obs, base),
                "hand_le1_5m_unprotected_lift": v._lift((h <= 1.5) & ~prot, obs, base),
                "hand_le1_5m_share_pct": round(100 * float((h <= 1.5).mean()), 1),
                "hand_le1_5m_unprotected_share_pct": round(100 * float(((h <= 1.5) & ~prot).mean()), 1),
            })
        out["events"][name] = rec
    return out


def main() -> None:
    polys = load_protected()
    print(f"{len(polys)} protected polder/project areas", flush=True)
    results = []
    for rid in bhf.DEFAULT_REGIONS:
        try:
            r = score_site(rid, polys)
        except Exception as exc:  # keep going; report the failure
            r = {"site": rid, "error": f"{type(exc).__name__}: {exc}"}
        results.append(r)
        print(json.dumps(r), flush=True)
    recs = [e for r in results for e in r.get("events", {}).values() if "in_vs_out_ratio" in e]

    def med(k):
        vals = [e[k] for e in recs if e.get(k) is not None]
        return round(float(np.median(vals)), 3) if vals else None

    summary = {"site_events_with_polders": len(recs),
               **{k: med(k) for k in ("in_vs_out_ratio", "hand_auc", "protected_aware_auc", "hand_auc_outside_polders",
                                      "hand_le1_5m_lift", "hand_le1_5m_unprotected_lift",
                                      "hand_le1_5m_share_pct", "hand_le1_5m_unprotected_share_pct")}}
    print("SUMMARY", json.dumps(summary), flush=True)
    (v.VAL / "polder_vs_unosat.json").write_text(json.dumps({"summary": summary, "sites": results}, indent=1),
                                                 encoding="utf-8")


if __name__ == "__main__":
    main()
