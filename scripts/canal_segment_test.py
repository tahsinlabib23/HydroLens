"""Canal-segment scoring test (docs/guides/canal-segments.md).

Cuts mapped OSM canal lines into ~100 m segments, measures each segment in every year-scale scan pair
(20 m either side of the line), adds the segment's earlier-year history, and tests against the
hand-checked points (real = filled / choked; not real = water / field).

Compared, on the same points, each site held out:
  A  point detector: sub-pixel water-fraction loss at the point (3x3 mean)       -> today's measured-loss box
  B  segment, this pair only (detection)
  C  segment, this pair + earlier years (detection with history)
  D  segment, earlier years only (a true forecast: nothing from the pair being judged)

Writes .data/research/canal_segments/segment_test.json and per-site segment tables (for the app layer).
"""
from __future__ import annotations

import csv
import json
import math
import sqlite3
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from shapely.geometry import LineString, MultiLineString, Point, shape
from shapely.ops import substring, transform as shp_transform
from shapely.strtree import STRtree
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
from canal_label_sample import _scene_date  # noqa: E402
from canal_timeseries_test import labels, REAL, NOT  # noqa: E402
from canal_visual_point_test import pair_raster  # noqa: E402

WATERWAYS_DB = settings.DATA_DIR / "reference" / "bangladesh_osm_waterways.sqlite"
OUT = settings.DATA_DIR / "research" / "canal_segments"
LAB = settings.DATA_DIR / "research" / "canal_labels"
OLD = settings.DATA_DIR / "research" / "canal_strict"
SEG_M = 100.0
HALF_WIDTH_M = 20.0
SNAP_M = 30.0
LOSS_CUT = 0.4
WATER_T = 0.05
CUR = ["loss_mean", "loss_p90", "frac_loss40", "before_water", "after_water", "ndvi_after", "ndbi_after", "bsi_after",
       "nbr_frac_loss40"]
HIST = ["hist_years", "hist_max_frac_loss40", "hist_mean_frac_loss40", "hist_recovery", "hist_water_trend",
        "hist_min_after_water"]


# ---------------------------------------------------------------- segments

def cut_line(line: LineString, seg_m: float = SEG_M) -> list[LineString]:
    """Cut a line into pieces of about seg_m (last piece merged into the previous one when short)."""
    L = line.length
    if L <= seg_m * 1.5:
        return [line]
    n = max(1, int(round(L / seg_m)))
    step = L / n
    return [substring(line, i * step, (i + 1) * step) for i in range(n)]


def site_segments(bbox: list[float], crs) -> list[dict]:
    """~100 m segments of mapped waterway lines in the bbox, in the raster's metre CRS, with neighbour links."""
    west, south, east, north = bbox
    pad = 0.004
    con = sqlite3.connect(WATERWAYS_DB)
    try:
        rows = con.execute(
            "SELECT w.id, w.geojson FROM waterways w JOIN waterways_rtree r ON w.id = r.id "
            "WHERE r.max_lon >= ? AND r.min_lon <= ? AND r.max_lat >= ? AND r.min_lat <= ?",
            (west - pad, east + pad, south - pad, north + pad)).fetchall()
    finally:
        con.close()
    to_local = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
    segs: list[dict] = []
    for wid, gj in rows:
        try:
            g = shp_transform(to_local, shape(json.loads(gj)))
        except Exception:
            continue
        parts = list(g.geoms) if isinstance(g, MultiLineString) else [g] if isinstance(g, LineString) else []
        for part_i, part in enumerate(parts):
            pieces = cut_line(part)
            for k, piece in enumerate(pieces):
                c = piece.interpolate(0.5, normalized=True)
                lon, lat = to_ll(c.x, c.y)
                segs.append({"id": len(segs), "way": f"{wid}:{part_i}", "k": k, "geom": piece,
                             "lon": round(lon, 6), "lat": round(lat, 6), "length_m": round(piece.length, 1)})
    by_way = defaultdict(dict)
    for s in segs:
        by_way[s["way"]][s["k"]] = s["id"]
    for s in segs:
        w = by_way[s["way"]]
        s["nbrs"] = [w[j] for j in (s["k"] - 1, s["k"] + 1) if j in w]
    return segs


CELL_M = 100.0


def cell_ids(s, bbox) -> np.ndarray:
    """Unit ids for 100 m map-grid cells inside the 80 m corridor of all mapped waterways (lines and areas)."""
    from train_canal_fill_ml import _corridor_mask_for_raster
    corr, _ = _corridor_mask_for_raster(bbox, (s.height, s.width), s.crs, s.transform)
    rows_, cols_ = np.indices((s.height, s.width))
    xs = s.transform.c + (cols_ + 0.5) * s.transform.a
    ys = s.transform.f + (rows_ + 0.5) * s.transform.e
    cx = np.floor(xs / CELL_M).astype(np.int64)
    cy = np.floor(ys / CELL_M).astype(np.int64)
    key = (cx + 1_000_000) * 10_000_000 + (cy + 1_000_000)  # stable across rasters in one CRS
    return np.where(corr, key, -1)


def cell_key(x: float, y: float) -> int:
    return (int(math.floor(x / CELL_M)) + 1_000_000) * 10_000_000 + (int(math.floor(y / CELL_M)) + 1_000_000)


def cell_nbrs(key: int) -> list[int]:
    cx, cy = key // 10_000_000, key % 10_000_000
    return [(cx + dx) * 10_000_000 + (cy + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1) if dx or dy]


def segment_stats(rec: dict, segs: list[dict] | None, bbox=None) -> dict[int, dict]:
    """Per-unit measures from one scan-pair raster: line segments (20 m either side) or, with segs=None, 100 m cells."""
    path = settings.RESULTS_DIR / rec["after_raster"]
    with rasterio.open(path) as s:
        desc = [d or f"b{i}" for i, d in enumerate(s.descriptions)]
        bi = {d: i + 1 for i, d in enumerate(desc)}
        need = ["subpixel_water_fraction_loss", "before_mndwi", "after_mndwi"]
        if any(n not in bi for n in need):
            return {}

        def rd(n, default=np.nan):
            if n not in bi:
                return np.full((s.height, s.width), default)
            a = s.read(bi[n]).astype(np.float64)
            return np.where(a <= -9000, np.nan, a)

        loss, bm, am = rd("subpixel_water_fraction_loss"), rd("before_mndwi"), rd("after_mndwi")
        ndvi, ndbi, bsi = rd("after_ndvi"), rd("after_ndbi"), rd("after_bsi")
        valid = (rd("valid_pair_mask", 1.0) > 0.5) & np.isfinite(loss) & np.isfinite(bm)
        if segs is None:
            ids = cell_ids(s, bbox) + 1
        else:
            shapes = [(sg["geom"].buffer(HALF_WIDTH_M, cap_style=2), sg["id"] + 1) for sg in segs]
            if not shapes:
                return {}
            ids = rasterize(shapes, out_shape=(s.height, s.width), transform=s.transform, fill=0, dtype=np.int32,
                            all_touched=True)
    m = (ids > 0) & valid
    sid = ids[m] - 1
    out: dict[int, dict] = {}
    if sid.size == 0:
        return out
    order = np.argsort(sid, kind="stable")
    sid_s = sid[order]
    cols = {k: v[m][order] for k, v in (("loss", loss), ("bm", bm), ("am", am), ("ndvi", ndvi), ("ndbi", ndbi), ("bsi", bsi))}
    bounds = np.flatnonzero(np.diff(sid_s)) + 1
    starts = np.concatenate([[0], bounds])
    ends = np.concatenate([bounds, [sid_s.size]])
    for a, b in zip(starts, ends):
        if b - a < 3:
            continue
        L = cols["loss"][a:b]
        before_w = cols["bm"][a:b] >= WATER_T
        out[int(sid_s[a])] = {  # noqa: E501
            "n_px": int(b - a),
            "loss_mean": float(np.nanmean(L)),
            "loss_p90": float(np.nanpercentile(L, 90)),
            "frac_loss40": float(np.mean(L >= LOSS_CUT)),
            "before_water": float(np.mean(before_w)),
            "after_water": float(np.mean(cols["am"][a:b] >= WATER_T)),
            "ndvi_after": float(np.nanmean(cols["ndvi"][a:b])) if np.isfinite(cols["ndvi"][a:b]).any() else np.nan,
            "ndbi_after": float(np.nanmean(cols["ndbi"][a:b])) if np.isfinite(cols["ndbi"][a:b]).any() else np.nan,
            "bsi_after": float(np.nanmean(cols["bsi"][a:b])) if np.isfinite(cols["bsi"][a:b]).any() else np.nan,
        }
    for s_id, st in out.items():
        nb = [out[j]["frac_loss40"] for j in (segs[s_id]["nbrs"] if segs is not None else cell_nbrs(s_id)) if j in out]
        st["nbr_frac_loss40"] = float(np.mean(nb)) if nb else st["frac_loss40"]
    return out


def year_pairs(rows: list[dict], rid: str) -> list[dict]:
    """All year-scale (300-430 day) scan pairs for a site, oldest first, one per before-date."""
    keep = {}
    for r in rows:
        if r["region_id"] != rid or not r.get("after_raster"):
            continue
        b, a = _scene_date(r.get("before_item") or ""), _scene_date(r.get("after_item") or "")
        if b and a and 300 <= (a - b).days <= 430 and (settings.RESULTS_DIR / r["after_raster"]).is_file():
            keep[(b, a)] = {**r, "_b": b, "_a": a}
    return [keep[k] for k in sorted(keep)]


def history(stats_by_pair: list[tuple[dict, dict]], target: dict, seg_id: int) -> dict:
    """Earlier-year measures for one segment: only pairs whose after-image is no later than the target's before-image."""
    earlier = [(r, st[seg_id]) for r, st in stats_by_pair
               if seg_id in st and r["_a"] <= target["_b"] + timedelta(days=30) and r["id"] != target["id"]]
    if not earlier:
        return {"hist_years": 0.0, "hist_max_frac_loss40": np.nan, "hist_mean_frac_loss40": np.nan,
                "hist_recovery": np.nan, "hist_water_trend": np.nan, "hist_min_after_water": np.nan}
    fl = np.array([e[1]["frac_loss40"] for e in earlier])
    bw = np.array([e[1]["before_water"] for e in earlier])
    aw = np.array([e[1]["after_water"] for e in earlier])
    yrs = np.array([e[0]["_b"].year + e[0]["_b"].timetuple().tm_yday / 365.25 for e in earlier])
    trend = float(np.polyfit(yrs, bw, 1)[0]) if len(earlier) >= 2 and np.ptp(yrs) > 0 else 0.0
    # water lost in an earlier year that is back again in the latest earlier before-image = seasonal / recovers
    recovery = float(max(0.0, fl[:-1].max() * bw[-1])) if len(earlier) >= 2 else 0.0
    return {"hist_years": float(len(earlier)), "hist_max_frac_loss40": float(fl.max()),
            "hist_mean_frac_loss40": float(fl.mean()), "hist_recovery": recovery,
            "hist_water_trend": trend, "hist_min_after_water": float(aw.min())}


# ---------------------------------------------------------------- labelled points

def labelled_points(rows: list[dict]) -> list[dict]:
    lab = labels()
    by_id = {r["id"]: r for r in rows}
    pts = []
    for p in csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")):
        v = lab.get(p["vid"])
        if v in REAL + NOT and p["analysis_id"] in by_id:
            pts.append({"vid": p["vid"], "site": p["site"], "rec": by_id[p["analysis_id"]],
                        "lon": float(p["lon"]), "lat": float(p["lat"]), "real": int(v in REAL), "label": v})
    for f in ("visual_sheet_labelled.csv", "visual_sheet_r2_labelled.csv", "detect_sheet_labelled.csv"):
        fp = OLD / f
        if not fp.is_file():
            continue
        for p in csv.DictReader(open(fp, encoding="utf-8")):
            v = lab.get(p["vid"], p.get("label"))
            if v in REAL + NOT:
                rec = pair_raster(rows, p["site"])
                if rec:
                    pts.append({"vid": p["vid"], "site": p["site"], "rec": rec, "lon": float(p["lon"]),
                                "lat": float(p["lat"]), "real": int(v in REAL), "label": v})
    seen, out = set(), []
    for p in pts:  # a vid can appear in more than one sheet
        if p["vid"] not in seen:
            seen.add(p["vid"])
            out.append(p)
    return out


def point_loss(rec: dict, lon: float, lat: float) -> float:
    with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
        desc = [d or "" for d in s.descriptions]
        if "subpixel_water_fraction_loss" not in desc:
            return np.nan
        x, y = Transformer.from_crs("EPSG:4326", s.crs, always_xy=True).transform(lon, lat)
        r, c = s.index(x, y)
        w = s.read(desc.index("subpixel_water_fraction_loss") + 1,
                   window=((max(r - 1, 0), r + 2), (max(c - 1, 0), c + 2))).astype(float)
    w[w <= -9000] = np.nan
    return float(np.nanmean(w)) if np.isfinite(w).any() else np.nan


# ---------------------------------------------------------------- evaluation

def loso(X: np.ndarray, y: np.ndarray, site: np.ndarray) -> np.ndarray:
    X = np.where(np.isfinite(X), X, np.nanmedian(X, axis=0))
    X = np.where(np.isfinite(X), X, 0.0)
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        if len(set(y[~te])) < 2:
            p[te] = y[~te].mean()
            continue
        m = make_pipeline(StandardScaler(), LogisticRegression(C=0.3, max_iter=3000, class_weight="balanced"))
        p[te] = m.fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    return p


def score(y: np.ndarray, p: np.ndarray) -> dict:
    ok = np.isfinite(p)
    y, p = y[ok], p[ok]
    k = max(1, int(round(0.2 * len(y))))
    top = np.argsort(-p, kind="stable")[:k]
    flag = p >= np.sort(p)[-k]
    return {"n": int(len(y)), "real": int(y.sum()), "auc": round(float(roc_auc_score(y, p)), 3) if 0 < y.sum() < len(y) else None,
            "top20_precision": round(float(y[top].mean()), 3), "base_rate": round(float(y.mean()), 3),
            "recall_at_top20": round(float(y[flag].sum() / max(1, y.sum())), 3)}


def boot_diff(y, pa, pb, n=2000, seed=7):
    rng = np.random.default_rng(seed)
    d = []
    for _ in range(n):
        i = rng.integers(0, len(y), len(y))
        if 0 < y[i].sum() < len(i):
            d.append(roc_auc_score(y[i], pb[i]) - roc_auc_score(y[i], pa[i]))
    return [round(float(np.percentile(d, 2.5)), 3), round(float(np.percentile(d, 97.5)), 3)]


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--unit", choices=["segment", "cell"], default="segment")
    unit = ap.parse_args().unit
    OUT.mkdir(parents=True, exist_ok=True)
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    from evaluate_canal_fill import canal_regions
    bbox = canal_regions()
    pts = labelled_points(rows)
    print(f"{len(pts)} labelled points, {sum(p['real'] for p in pts)} real", flush=True)

    recs = []
    for site in sorted({p["site"] for p in pts}):
        if site not in bbox:
            continue
        pairs = year_pairs(rows, site)
        # make sure every labelled pair is in the list even if outside 300-430 days
        for p in pts:
            if p["site"] == site and all(p["rec"]["id"] != r["id"] for r in pairs):
                b, a = _scene_date(p["rec"].get("before_item") or ""), _scene_date(p["rec"].get("after_item") or "")
                if b and a:
                    pairs.append({**p["rec"], "_b": b, "_a": a})
        pairs.sort(key=lambda r: r["_b"])
        if not pairs:
            continue
        with rasterio.open(settings.RESULTS_DIR / pairs[-1]["after_raster"]) as s:
            crs = s.crs
        segs = site_segments(bbox[site], crs) if unit == "segment" else None
        if unit == "segment" and not segs:
            print(site[:30], "no mapped lines", flush=True)
            continue
        tree = STRtree([sg["geom"] for sg in segs]) if segs else None
        to_local = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
        stats_by_pair = []
        for r in pairs:
            with rasterio.open(settings.RESULTS_DIR / r["after_raster"]) as s:
                same_crs = s.crs == crs
            stats_by_pair.append((r, segment_stats(r, segs, bbox[site]) if same_crs else {}))
        id2stats = {r["id"]: st for r, st in stats_by_pair}

        # per-site table for the app: latest pair + history, every segment
        last_r, last_st = stats_by_pair[-1]
        table = []
        to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
        units = segs if segs is not None else [
            {"id": k, "lon": round(to_ll((k // 10_000_000 - 1_000_000 + 0.5) * CELL_M, (k % 10_000_000 - 1_000_000 + 0.5) * CELL_M)[0], 6),
             "lat": round(to_ll((k // 10_000_000 - 1_000_000 + 0.5) * CELL_M, (k % 10_000_000 - 1_000_000 + 0.5) * CELL_M)[1], 6),
             "length_m": CELL_M} for k in last_st]
        for sg in units:
            if sg["id"] in last_st:
                table.append({"seg": sg["id"], "lon": sg["lon"], "lat": sg["lat"], "length_m": sg["length_m"],
                              **{k: round(v, 4) for k, v in last_st[sg["id"]].items() if isinstance(v, float)},
                              **{k: (round(v, 4) if np.isfinite(v) else None)
                                 for k, v in history(stats_by_pair, last_r, sg["id"]).items()}})
        (OUT / f"{site}.{unit}.json").write_text(json.dumps({"site": site, "pair": [str(last_r["_b"]), str(last_r["_a"])],
                                                      "pairs_used": len(stats_by_pair), "segments": table}), encoding="utf-8")

        n_site = 0
        for p in [q for q in pts if q["site"] == site]:
            x, y = to_local(p["lon"], p["lat"])
            if segs is not None:
                pt = Point(x, y)
                j = tree.nearest(pt)
                if j is None or segs[int(j)]["geom"].distance(pt) > SNAP_M:
                    continue
                sid = int(j)
            else:
                sid = cell_key(x, y)
            st = id2stats.get(p["rec"]["id"], {}).get(sid)
            if st is None:
                continue
            target = next(r for r, _ in stats_by_pair if r["id"] == p["rec"]["id"])
            recs.append({"vid": p["vid"], "site": site, "real": p["real"], "label": p["label"], "seg": sid,
                         "point_loss": point_loss(p["rec"], p["lon"], p["lat"]),
                         **{k: st[k] for k in CUR}, **history(stats_by_pair, target, sid)})
            n_site += 1
        print(f"{site[:30]:30s} units {len(segs) if segs else len(last_st):5d} pairs {len(stats_by_pair)} labelled-on-segment {n_site}", flush=True)

    y = np.array([r["real"] for r in recs])
    site = np.array([r["site"] for r in recs])
    pa = np.array([r["point_loss"] for r in recs])
    Xc = np.array([[r[k] for k in CUR] for r in recs], float)
    Xh = np.array([[r[k] for k in HIST] for r in recs], float)
    pb = loso(Xc, y, site)
    pc = loso(np.hstack([Xc, Xh]), y, site)
    has_hist = np.array([r["hist_years"] > 0 for r in recs])
    pd_ = loso(Xh, y, site)
    pa_f = np.where(np.isfinite(pa), pa, np.nanmedian(pa))
    res = {
        "points_on_segments": int(len(y)), "real": int(y.sum()),
        "A_point_detector": score(y, pa_f),
        "B_segment_this_pair": score(y, pb),
        "C_segment_with_history": score(y, pc),
        "B_minus_A_auc_95ci": boot_diff(y, pa_f, pb),
        "C_minus_A_auc_95ci": boot_diff(y, pa_f, pc),
        "single_feature_auc": {k: round(float(max(a := roc_auc_score(y, np.nan_to_num(Xc[:, i], nan=np.nanmedian(Xc[:, i]))), 1 - a)), 3)
                               for i, k in enumerate(CUR)},
        "with_history_points": int(has_hist.sum()), "with_history_real": int(y[has_hist].sum()),
    }
    if has_hist.sum() >= 20 and 0 < y[has_hist].sum() < has_hist.sum():
        yh, sh = y[has_hist], site[has_hist]
        res["D_forecast_history_only"] = score(yh, loso(Xh[has_hist], yh, sh))
        res["A_point_detector_same_points"] = score(yh, pa_f[has_hist])
        res["C_with_history_same_points"] = score(yh, pc[has_hist])
    for lab_ in ("filled", "choked"):
        msk = np.array([r["label"] in (lab_, "water", "field") for r in recs])
        yy = np.array([r["label"] == lab_ for r in recs])[msk].astype(int)
        if 0 < yy.sum() < len(yy):
            res[f"{lab_}_vs_not"] = {"A": round(float(roc_auc_score(yy, pa_f[msk])), 3),
                                     "B": round(float(roc_auc_score(yy, pb[msk])), 3),
                                     "C": round(float(roc_auc_score(yy, pc[msk])), 3), "n_real": int(yy.sum())}
    res["unit"] = unit
    (OUT / f"{unit}_test.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
