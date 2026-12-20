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

from datetime import date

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


MATCH_AFTER_DAYS = 120  # the after scene must be within this many days of the report


def pair_for_date(region_id: str, observed: date) -> dict[str, Any] | None:
    """Year-scale pair matched to a report's own date, instead of the site's latest pair.

    The after scene must be the closest one to the observation date (within MATCH_AFTER_DAYS), and the before scene
    must come before the observation. The model score is read from the BEFORE scene only, so nothing from after the
    observation leaks into the forecast check."""
    with engine.connect() as conn:
        rows = [row_dict(r) for r in conn.execute(select(analyses).where(analyses.c.region_id == region_id)).all()]
    best = None
    for r in rows:
        b, a = _scene_date(r.get("before_item") or ""), _scene_date(r.get("after_item") or "")
        if not b or not a or (a - b).days < 270 or not r.get("after_raster"):
            continue
        if not (settings.RESULTS_DIR / r["after_raster"]).is_file() or b >= observed:
            continue
        gap = abs((a - observed).days)
        if gap > MATCH_AFTER_DAYS:
            continue
        if best is None or gap < best["gap_days"]:
            best = {"row": r, "before": b, "after": a, "gap_days": gap}
    return best


SNAP_PX = 2  # snap a canal point to the wettest before-scene pixel within 2 px (20 m at 10 m)


def snap_to_water(bm: np.ndarray, r: int, c: int, thr: float, radius: int = SNAP_PX) -> tuple[int, int] | None:
    """OSM canal lines are often offset from the 10 m water pixels of narrow khals. Return the pixel with the
    highest before-scene MNDWI within `radius` pixels if it is water (>= thr), else None."""
    h, w = bm.shape
    r0, r1, c0, c1 = max(0, r - radius), min(h, r + radius + 1), max(0, c - radius), min(w, c + radius + 1)
    if r0 >= r1 or c0 >= c1:
        return None
    win = np.where(np.isfinite(bm[r0:r1, c0:c1]), bm[r0:r1, c0:c1], -np.inf)
    k = int(np.argmax(win))
    rr, cc = r0 + k // win.shape[1], c0 + k % win.shape[1]
    return (rr, cc) if win.flat[k] >= thr else None


def model_scores(bbox: list[float], pair: dict[str, Any], pts: list[tuple[float, float, str]]) -> list[dict[str, float]]:
    """Deployed CanalFillMLP chance of loss at each point, from the pair's BEFORE scene (as in training),
    plus the rule outcome and a simple index proxy. Each point is first snapped to water within 20 m
    (lon/lat in the result are the snapped pixel centre); points with no water nearby get no model score."""
    import torch
    from datetime import datetime
    from canalwatchai import canal_fill_forecast as cff, exposure
    from train_canal_fill_ml import _corridor_mask_for_raster
    entry = cff._load_canal_mlp()
    if not entry:
        raise SystemExit("Canal MLP checkpoint not found.")
    raster = settings.RESULTS_DIR / pair["row"]["after_raster"]
    with rasterio.open(raster) as src:
        names = {n: i + 1 for i, n in enumerate(src.descriptions or []) if n}

        def rd(k: str) -> np.ndarray:
            if k not in names:
                return np.full((src.height, src.width), np.nan, np.float32)
            x = src.read(names[k]).astype(np.float32)
            return np.where(x <= -9000.0, np.nan, x)  # rasters store nodata as -9999

        bm, am, andbi, d_ndbi = rd("before_mndwi"), rd("after_mndwi"), rd("after_ndbi"), rd("subpixel_ndbi_change")
        bsp, brmse = rd("before_subpixel_water_fraction"), rd("before_subpixel_unmixing_residual_rmse")
        andvi, wloss = rd("after_ndvi"), rd("water_loss")
        h, w, tf_r, crs = src.height, src.width, src.transform, src.crs
        to_r = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
        rc = [src.index(*to_r.transform(lon, lat)) for lon, lat, _ in pts]
    jrc = ml_classifier._reproject_jrc_occurrence((h, w), tf_r, crs)
    _, core = _corridor_mask_for_raster(bbox, (h, w), crs, tf_r)
    area_km2 = max(0.1, abs(bbox[2] - bbox[0]) * 102.0 * abs(bbox[3] - bbox[1]) * 110.6)  # same as training
    try:
        bldg = min(2.0, (float(exposure.query_exposure_bbox(*bbox).get("buildings") or 0) / area_km2) / 1000.0)
    except Exception:
        bldg = 0.5
    after_dt = ((pair["row"].get("result_json") or {}).get("after") or {}).get("datetime") or pair["after"].isoformat()
    month = datetime.fromisoformat(str(after_dt).replace("Z", "+00:00")).month
    dry = 1.0 if month in (11, 12, 1, 2, 3, 4) else 0.0
    thr = float(getattr(settings, "MNDWI_WATER_THRESHOLD", 0.05))
    to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
    out: list[dict[str, float]] = []
    feats, idx = [], []
    taken: set[tuple[int, int]] = set()
    for i, (r0, c0) in enumerate(rc):
        v: dict[str, float] = {}
        snapped = snap_to_water(bm, r0, c0, thr) if (0 <= r0 < h and 0 <= c0 < w) else None
        if snapped and snapped not in taken:  # two line points snapping to one pixel count once
            taken.add(snapped)
            r, c = snapped
            lon, lat = to_ll.transform(*(tf_r * (c + 0.5, r + 0.5)))
            v = {"lon": float(lon), "lat": float(lat), "snapped_m": round(float(math.hypot(r - r0, c - c0) * abs(tf_r.a)), 1),
                 "before_mndwi": float(bm[r, c]), "water_loss": float(np.nan_to_num(wloss[r, c])),
                 "proxy": float(np.nan_to_num(andbi[r, c]) + max(0.0, float(np.nan_to_num(andvi[r, c]))) - float(np.nan_to_num(am[r, c])))}
            f = [bm[r, c], andbi[r, c] - d_ndbi[r, c], bsp[r, c], brmse[r, c], jrc[r, c], float(core[r, c]), bldg, dry]
            if np.isfinite(bm[r, c]) and bm[r, c] >= thr and all(np.isfinite(f)):
                feats.append(f)
                idx.append(i)
        out.append(v)
    if feats:
        X = np.clip((np.asarray(feats, np.float32) - entry["mean"]) / entry["std"], -6, 6).astype(np.float32)
        with torch.no_grad():
            p = torch.softmax(entry["model"](torch.from_numpy(X)), dim=1).numpy()
        for j, i in enumerate(idx):
            out[i]["model"] = float(p[j, 1] + p[j, 2])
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
        vals = model_scores(bbox, pair, pts)
        ok = [i for i, v in enumerate(vals) if "model" in v]  # water in the before scene, so the model applies
        if not ok:
            print(f"{rid}: skipped (no canal points were water in the before scene)", flush=True)
            continue
        rule_loss = [i for i in ok if vals[i].get("water_loss", 0) > 0.5]
        top = sorted(ok, key=lambda i: vals[i]["model"], reverse=True)[: max(1, len(ok) // 10)]
        chosen: list[tuple[int, str]] = []
        for pool, n, tag in ((rule_loss, int(per_site * 0.3), "rule_loss"), (top, int(per_site * 0.35), "high_risk"),
                             (ok, per_site, "random")):
            pool = [i for i in pool if i not in {c for c, _ in chosen}]
            take = list(rng.choice(pool, size=min(n, len(pool)), replace=False)) if pool else []
            chosen += [(int(i), tag) for i in take]
            if len(chosen) >= per_site:
                break
        for i, tag in chosen[:per_site]:
            _, _, name = pts[i]
            v = vals[i]
            lon, lat = v["lon"], v["lat"]  # snapped to the water pixel the model scored
            rows_out.append({
                "point_id": f"{rid[:24]}_{i:05d}", "site": rid, "canal_name": name, "longitude": round(lon, 6),
                "latitude": round(lat, 6), "before_date": pair["before"].isoformat(), "after_date": pair["after"].isoformat(),
                "analysis_id": pair["row"]["id"], "sample_stratum": tag,
                "rule_water_loss": int(v.get("water_loss", 0) > 0.5), "model_loss_prob": round(v["model"], 4),
                "risk_rank_score": round(v.get("proxy", 0.0), 4),
                "label": "", "confidence": "", "imagery_used": "", "notes": "",
            })
        print(f"{rid}: {min(per_site, len(chosen))} points from {len(ok)} canal-water points "
              f"({pair['before']} -> {pair['after']})", flush=True)
    if not rows_out:
        raise SystemExit("No points sampled.")
    rng.shuffle(rows_out)  # hide strata order from the labeler
    KIT_DIR.mkdir(parents=True, exist_ok=True)
    hidden = ("analysis_id", "sample_stratum", "rule_water_loss", "model_loss_prob", "risk_rank_score")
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
    out["caveat"] = ("Each site's latest year-scale pair is also a training pair, so the model has seen the satellite-rule "
                     "labels at these pixels (never hand labels); its AUC here is somewhat optimistic.")
    for name, key in (("canal model (before scene)", "model_loss_prob"), ("threshold rule (water loss)", "rule_water_loss"),
                      ("simple index (after NDBI + NDVI - MNDWI)", "risk_rank_score")):
        if not all(r.get(key, "") != "" for r in lab):
            continue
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


def rescore() -> None:
    """Recompute the hidden key's model scores for the existing points with the current model (no resampling)."""
    key_path = KIT_DIR / "canal_label_key.csv"
    sheet = {r["point_id"]: r for r in csv.DictReader((KIT_DIR / "canal_label_sheet.csv").open(encoding="utf-8"))}
    key = list(csv.DictReader(key_path.open(encoding="utf-8")))
    regions = canal_regions()
    by_site: dict[str, list[dict]] = {}
    for k in key:
        by_site.setdefault(sheet[k["point_id"]]["site"], []).append(k)
    for site, ks in by_site.items():
        pair = latest_year_pair(site)
        if not pair or site not in regions:
            continue
        pts = [(float(sheet[k["point_id"]]["longitude"]), float(sheet[k["point_id"]]["latitude"]), "") for k in ks]
        for k, v in zip(ks, model_scores(regions[site], pair, pts)):
            if "model" in v:
                k["model_loss_prob"] = round(v["model"], 4)
    with key_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(key[0])); w.writeheader(); w.writerows(key)
    print(f"rescored {len(key)} points with the current model -> {key_path}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build"); b.add_argument("--per-site", type=int, default=20); b.add_argument("--seed", type=int, default=7)
    sub.add_parser("rescore")
    sc = sub.add_parser("score"); sc.add_argument("sheet", type=Path, nargs="?", default=KIT_DIR / "canal_label_sheet.csv")
    args = ap.parse_args()
    if args.cmd == "build":
        build(args.per_site, args.seed)
    elif args.cmd == "rescore":
        rescore()
    else:
        score(args.sheet)


if __name__ == "__main__":
    main()
