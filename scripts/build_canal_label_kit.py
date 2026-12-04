"""Build a hand-labeling kit for canal encroachment, and score models against filled labels.

  build   Sample points along OSM canal lines at every canal site (pilots + training sites),
          stratified so the sheet contains model-flagged, rule-flagged and random points.
          For each point the latest year-scale screen (pair >= 270 days apart) gives the
          before/after dates to compare. Writes, under artifacts/canal-label-kit/:
            canal_label_sheet.csv      one row per point; fill `label` (and `confidence`)
            canal_label_points.kml     open in Google Earth Pro, use the historical imagery slider
            canal_label_points.geojson same points for GIS
  score   Read a filled sheet and report how well the model score and the threshold rules
          separate `filled`/`choked` from `clear` (docs/guides/canal-hand-label-score.md).

Labels (compare the imagery at before_date and after_date at the point):
  filled   water surface replaced by earth, construction or dumping
  choked   water surface covered by vegetation (water hyacinth, grass, crops)
  clear    open water at both dates (or water gained)
  unclear  cannot tell (cloud, no imagery, point not on water)
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sqlite3
import sys
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from shapely.geometry import shape
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from evaluate_canal_fill import _scene_date, canal_regions  # noqa: E402

KIT_DIR = ROOT / "artifacts" / "canal-label-kit"
WATERWAYS_DB = settings.DATA_DIR / "reference" / "bangladesh_osm_waterways.sqlite"
SCORE_MD = ROOT / "docs" / "guides" / "canal-hand-label-score.md"
SPACING_M = 120


def canal_points(bbox: list[float]) -> list[tuple[float, float, str]]:
    """Points every SPACING_M metres along OSM waterway lines inside the bbox."""
    w, s, e, n = bbox
    con = sqlite3.connect(WATERWAYS_DB)
    rows = con.execute("SELECT w.geojson, coalesce(w.name, '') FROM waterways w JOIN waterways_rtree r ON w.id = r.id "
                       "WHERE r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ?", (w, e, s, n)).fetchall()
    con.close()
    zone = int((((w + e) / 2) + 180) // 6) + 1
    to_m = Transformer.from_crs("EPSG:4326", f"EPSG:326{zone:02d}", always_xy=True)
    to_ll = Transformer.from_crs(f"EPSG:326{zone:02d}", "EPSG:4326", always_xy=True)
    pts = []
    for gj, name in rows:
        g = shape(json.loads(gj))
        lines = [g] if g.geom_type == "LineString" else (list(g.geoms) if g.geom_type == "MultiLineString" else
                                                          [g.exterior] if g.geom_type == "Polygon" else [])
        for ln in lines:
            xy = [to_m.transform(x, y) for x, y in ln.coords]
            from shapely.geometry import LineString
            lm = LineString(xy)
            for d in np.arange(SPACING_M / 2, lm.length, SPACING_M):
                x, y = lm.interpolate(d).coords[0]
                lon, lat = to_ll.transform(x, y)
                if w <= lon <= e and s <= lat <= n:
                    pts.append((lon, lat, name))
    return pts


def latest_year_pair(region_id: str) -> dict[str, Any] | None:
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(select(analyses).where(analyses.c.region_id == region_id)).all()]
    best = None
    for r in rows:
        b, a = _scene_date(r.get("before_item") or ""), _scene_date(r.get("after_item") or "")
        if not b or not a or (a - b).days < 270 or not r.get("after_raster"):
            continue
        if not (settings.RESULTS_DIR / r["after_raster"]).is_file():
            continue
        if best is None or a > best["after"]:
            best = {"row": r, "before": b, "after": a}
    return best


def sample_values(raster: Path, pts: list[tuple[float, float, str]]) -> list[dict[str, float]]:
    with rasterio.open(raster) as src:
        names = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}
        tf = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
        xy = [tf.transform(lon, lat) for lon, lat, _ in pts]
        want = ["before_mndwi", "after_mndwi", "after_ndbi", "after_bsi", "after_ndvi", "water_loss",
                "before_subpixel_water_fraction"]
        out = [dict() for _ in pts]
        for k in want:
            if k not in names:
                continue
            for i, v in enumerate(src.sample(xy, indexes=names[k])):
                out[i][k] = float(v[0])
    return out


def build(per_site: int, seed: int) -> None:
    rng = np.random.default_rng(seed)
    regions = canal_regions()
    rows_out: list[dict[str, Any]] = []
    for rid, bbox in regions.items():
        pair = latest_year_pair(rid)
        pts = canal_points(bbox)
        if not pair or not pts:
            print(f"{rid}: skipped (no year-scale screen or no OSM canal lines)", flush=True)
            continue
        vals = sample_values(settings.RESULTS_DIR / pair["row"]["after_raster"], pts)
        ok = [i for i, v in enumerate(vals) if math.isfinite(v.get("before_mndwi", math.nan))]
        if not ok:
            continue
        rule_loss = [i for i in ok if vals[i].get("water_loss", 0) > 0.5]
        # proxy risk score: low before water fraction near water + high after NDBI/NDVI (rank only)
        risk = {i: (vals[i].get("after_ndbi", 0) + max(0, vals[i].get("after_ndvi", 0)) - vals[i].get("after_mndwi", 0))
                for i in ok}
        top = sorted(ok, key=lambda i: risk[i], reverse=True)[: max(1, len(ok) // 10)]
        chosen: list[tuple[int, str]] = []
        for pool, n, tag in ((rule_loss, int(per_site * 0.3), "rule_loss"), (top, int(per_site * 0.35), "high_risk"),
                             (ok, per_site, "random")):
            pool = [i for i in pool if i not in {c for c, _ in chosen}]
            take = list(rng.choice(pool, size=min(n, len(pool)), replace=False)) if pool else []
            chosen += [(int(i), tag) for i in take]
            if len(chosen) >= per_site:
                break
        for i, tag in chosen[:per_site]:
            lon, lat, name = pts[i]
            v = vals[i]
            rows_out.append({
                "point_id": f"{rid[:24]}_{i:05d}", "site": rid, "canal_name": name, "longitude": round(lon, 6),
                "latitude": round(lat, 6), "before_date": pair["before"].isoformat(), "after_date": pair["after"].isoformat(),
                "analysis_id": pair["row"]["id"], "sample_stratum": tag,
                "rule_water_loss": int(v.get("water_loss", 0) > 0.5), "risk_rank_score": round(risk[i], 4),
                "label": "", "confidence": "", "imagery_used": "", "notes": "",
            })
        print(f"{rid}: {min(per_site, len(chosen))} points from {len(ok)} canal points "
              f"({pair['before']} -> {pair['after']})", flush=True)
    if not rows_out:
        raise SystemExit("No points sampled.")
    rng.shuffle(rows_out)  # hide strata order from the labeler
    KIT_DIR.mkdir(parents=True, exist_ok=True)
    hidden = ("analysis_id", "sample_stratum", "rule_water_loss", "risk_rank_score")
    sheet = KIT_DIR / "canal_label_sheet.csv"
    with sheet.open("w", newline="", encoding="utf-8") as f:  # what the labeler sees (no model hints)
        wr = csv.DictWriter(f, fieldnames=[k for k in rows_out[0] if k not in hidden])
        wr.writeheader(); wr.writerows([{k: v for k, v in r.items() if k not in hidden} for r in rows_out])
    with (KIT_DIR / "canal_label_key.csv").open("w", newline="", encoding="utf-8") as f:  # kept for scoring
        wr = csv.DictWriter(f, fieldnames=["point_id", *hidden])
        wr.writeheader(); wr.writerows([{k: r[k] for k in ("point_id", *hidden)} for r in rows_out])
    feats = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [r["longitude"], r["latitude"]]},
              "properties": {k: r[k] for k in ("point_id", "site", "canal_name", "before_date", "after_date")}} for r in rows_out]
    (KIT_DIR / "canal_label_points.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}),
                                                        encoding="utf-8")
    kml = ['<?xml version="1.0" encoding="UTF-8"?>', '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>',
           "<name>Canal labeling points</name>"]
    for r in rows_out:
        kml.append(f"<Placemark><name>{r['point_id']}</name><description>Compare {r['before_date']} vs {r['after_date']}. "
                   f"{r['canal_name']}</description><Point><coordinates>{r['longitude']},{r['latitude']},0</coordinates>"
                   "</Point></Placemark>")
    kml.append("</Document></kml>")
    (KIT_DIR / "canal_label_points.kml").write_text("\n".join(kml), encoding="utf-8")
    print(f"kit: {len(rows_out)} points -> {KIT_DIR}")


def score(sheet: Path) -> None:
    rows = list(csv.DictReader(sheet.open(encoding="utf-8")))
    key_path = sheet.parent / "canal_label_key.csv"
    if not key_path.exists():
        key_path = KIT_DIR / "canal_label_key.csv"
    key = {r["point_id"]: r for r in csv.DictReader(key_path.open(encoding="utf-8"))}
    rows = [{**r, **key.get(r["point_id"], {})} for r in rows]
    lab = [r for r in rows if r.get("label", "").strip().lower() in ("filled", "choked", "clear")]
    if len(lab) < 20:
        raise SystemExit(f"Only {len(lab)} usable labels (filled/choked/clear); label at least 20 points first.")
    y = np.asarray([r["label"].strip().lower() in ("filled", "choked") for r in lab], dtype=float)
    out = {"labels": len(lab), "positives": int(y.sum())}
    for name, key in (("threshold rule (water loss)", "rule_water_loss"), ("risk rank score", "risk_rank_score")):
        s = np.asarray([float(r[key]) for r in lab])
        pos, neg = s[y == 1], s[y == 0]
        auc = (np.mean([(p > q) + 0.5 * (p == q) for p in pos for q in neg]) if len(pos) and len(neg) else None)
        out[name] = {"auc": round(float(auc), 3) if auc is not None else None}
    rl = np.asarray([int(r["rule_water_loss"]) for r in lab])
    tp, fp, fn = int(((rl == 1) & (y == 1)).sum()), int(((rl == 1) & (y == 0)).sum()), int(((rl == 0) & (y == 1)).sum())
    out["rule_precision"] = round(tp / (tp + fp), 3) if tp + fp else None
    out["rule_recall"] = round(tp / (tp + fn), 3) if tp + fn else None
    SCORE_MD.write_text("# Canal hand-label score\n\n```json\n" + json.dumps(out, indent=1) + "\n```\n", encoding="utf-8")
    print(json.dumps(out, indent=1))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build"); b.add_argument("--per-site", type=int, default=30); b.add_argument("--seed", type=int, default=7)
    sc = sub.add_parser("score"); sc.add_argument("sheet", type=Path, nargs="?", default=KIT_DIR / "canal_label_sheet.csv")
    args = ap.parse_args()
    build(args.per_site, args.seed) if args.cmd == "build" else score(args.sheet)


if __name__ == "__main__":
    main()
