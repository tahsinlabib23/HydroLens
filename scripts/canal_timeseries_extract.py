"""Full-year Sentinel-2 + Sentinel-1 time series at the visually labelled canal points (docs/guides/canal-change-detection.md).

For each labelled point and its before/after pair (before date b, after date a):
  before year = [b - 330 d, b + 30 d],  after year = [a - 30 d, a + 330 d] (cut at today)
Sentinel-2 L2A (scene cloud < 70 %, pixel masked by SCL) gives MNDWI, NDVI, NDBI per clear date;
Sentinel-1 RTC gives VV and VH (dB) per date. Values are read from Microsoft Planetary Computer by small windows
around the site's points; nothing but the per-point values is kept.

Output: .data/research/canal_labels/timeseries/<site>__<year>.json  {vid: {"s2": [[date, mndwi, ndvi, ndbi]], "s1": [[date, vv, vh]]}}
--include-unchecked also fetches sampled points that are still waiting for review, so the comparison can run as soon
as they are checked. Resumable: points already in a site-year file are skipped; newly labelled points (e.g. from the review page) are
fetched and merged into the existing file.
"""
from __future__ import annotations

import csv
import json
import os
import sys
import time as _time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import planetary_computer
import rasterio
from pystac_client import Client
from rasterio.warp import transform as warp_transform
from rasterio.windows import Window

# fast remote COG reads: no directory listing, keep connections alive, small block cache
os.environ.update({"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MULTIPLEX": "YES", "GDAL_HTTP_VERSION": "2",
                   "CPL_VSIL_CURL_ALLOWED_EXTENSIONS": ".tif,.TIF,.tiff,.TIFF", "GDAL_HTTP_MERGE_CONSECUTIVE_RANGES": "YES",
                   "VSI_CACHE": "TRUE", "GDAL_INGESTED_BYTES_AT_OPEN": "32768"})

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from sqlalchemy import select  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
import canal_visual_point_test as vpt  # noqa: E402

LAB = settings.DATA_DIR / "research" / "canal_labels"
OLD = settings.DATA_DIR / "research" / "canal_strict"
OUT = LAB / "timeseries"
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"
S2_BANDS = ("B03", "B04", "B08", "B11", "SCL")
S2_VALID_SCL = {4, 5, 6, 7, 11}  # vegetation, bare, water, unclassified, snow (no cloud/shadow/saturated)
TODAY = date.today()
# Sentinel-2 L2A from processing baseline 04.00 on (Planetary Computer: late 2021 onwards) stores reflectance with a
# +1000 offset (BOA_ADD_OFFSET = -1000). Older scenes (02.xx) have none. Without removing it, NDVI/MNDWI/NDBI from
# newer scenes are pulled toward 0 and do not match older ones. Files written with the correction carry
# meta["s2_offset_corrected"] = True.
S2_OFFSET = 1000.0
S2_OFFSET_FROM_BASELINE = "04.00"


def s2_offset(item) -> float:
    """Reflectance offset to subtract for this Sentinel-2 L2A item (0 for processing baselines before 04.00)."""
    base = str(item.properties.get("s2:processing_baseline") or "")
    return S2_OFFSET if base and base >= S2_OFFSET_FROM_BASELINE else 0.0


INCLUDE_UNCHECKED = "--include-unchecked" in sys.argv  # also fetch sampled points still waiting for review


def labelled_points():
    """(site, year_key, b, a, vid, lon, lat) for every labelled point, new and 2024 sets."""
    with engine.connect() as c:
        rows = [row_dict(r) for r in c.execute(select(analyses)).all()]
    by_id = {r["id"]: r for r in rows}
    out = []
    # every judged point: first-pass labels, strict sheets and the user's own review-page verdicts
    from canal_timeseries_test import labels as _labels
    lab = {vid for vid, v in _labels().items() if v}
    for p in csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")):
        if p["vid"] in lab or (INCLUDE_UNCHECKED and p["analysis_id"] in by_id):
            r = by_id[p["analysis_id"]]
            out.append((p["site"], p["year"] + ("a" if p["stratum"] == "active" else ""), vpt._scene_date(r["before_item"]), vpt._scene_date(r["after_item"]),
                        p["vid"], float(p["lon"]), float(p["lat"])))
    for f in ("visual_sheet_labelled.csv", "visual_sheet_r2_labelled.csv", "detect_sheet_labelled.csv"):
        for p in csv.DictReader(open(OLD / f, encoding="utf-8")):
            r = vpt.pair_raster(rows, p["site"])
            if r and p.get("label"):
                out.append((p["site"], "2024v", vpt._scene_date(r["before_item"]), vpt._scene_date(r["after_item"]),
                            p["vid"], float(p["lon"]), float(p["lat"])))
    return out


def read_points(href, lons, lats):
    """Nearest-pixel values at the points from one COG, reading only the window that covers them."""
    for attempt in range(3):
        try:
            with rasterio.open(href) as s:
                xs, ys = warp_transform("EPSG:4326", s.crs, list(lons), list(lats))
                rc = [s.index(x, y) for x, y in zip(xs, ys)]
                r0, r1 = min(r for r, _ in rc), max(r for r, _ in rc)
                c0, c1 = min(c for _, c in rc), max(c for _, c in rc)
                if r1 < 0 or c1 < 0 or r0 >= s.height or c0 >= s.width:
                    return [np.nan] * len(rc)
                r0, c0 = max(r0, 0), max(c0, 0)
                r1, c1 = min(r1, s.height - 1), min(c1, s.width - 1)
                a = s.read(1, window=Window(c0, r0, c1 - c0 + 1, r1 - r0 + 1)).astype(np.float64)
                nod = s.nodata
            out = []
            for r, c in rc:
                if r0 <= r <= r1 and c0 <= c <= c1:
                    v = a[r - r0, c - c0]
                    out.append(np.nan if (nod is not None and v == nod) else v)
                else:
                    out.append(np.nan)
            return out
        except Exception:  # transient HTTP / token errors
            _time.sleep(2 + 3 * attempt)
    return None  # could not be read: not the same as no data there


def read_all(pool, jobs, lons, lats):
    """read_points for every (item, band). Stops when over a tenth fail: half-read answers are saved as if complete."""
    vals = list(pool.map(lambda j: read_points(j[0].assets[j[1]].href, lons, lats), jobs))
    failed = sum(v is None for v in vals)
    if failed > len(vals) / 10:
        raise RuntimeError(f"{failed} of {len(vals)} image reads failed; nothing saved, run again")
    return [[np.nan] * len(lons) if v is None else v for v in vals]


def search(cat, coll, bbox, start, end, query=None):
    for attempt in range(6):  # the STAC API sometimes returns "upstream request timeout"
        try:
            items = cat.search(collections=[coll], bbox=bbox, datetime=f"{start}/{end}", query=query, max_items=400).item_collection()
            return [planetary_computer.sign(i) for i in items]
        except Exception:
            if attempt == 5:
                raise
            _time.sleep(10 * (attempt + 1))


def site_year(cat, pool, pts):
    """Readings for the year before and the year after the pair, at every point."""
    b, a = pts[0][2], pts[0][3]
    res = {p[4]: {"s2": [], "s1": []} for p in pts}
    for start, end in ((b - timedelta(days=330), b + timedelta(days=30)),
                       (a - timedelta(days=30), min(a + timedelta(days=330), TODAY))):
        for vid, got in read_window(cat, pool, pts, start, end).items():
            res[vid]["s2"] += got["s2"]
            res[vid]["s1"] += got["s1"]
    return res


def read_window(cat, pool, pts, start, end):
    """Sentinel-2 and Sentinel-1 readings between two dates; pts are (.., vid, lon, lat) as in labelled_points()."""
    lons = [p[5] for p in pts]
    lats = [p[6] for p in pts]
    pad = 0.001
    bbox = [min(lons) - pad, min(lats) - pad, max(lons) + pad, max(lats) + pad]
    res = {p[4]: {"s2": [], "s1": []} for p in pts}
    s2 = search(cat, "sentinel-2-l2a", bbox, start, end, {"eo:cloud_cover": {"lt": 70}})
    jobs = [(it, band) for it in s2 for band in S2_BANDS if band in it.assets]
    vals = read_all(pool, jobs, lons, lats)
    got = defaultdict(dict)
    for (it, band), v in zip(jobs, vals):
        got[it.id][band] = v
    for it in s2:
        g = got[it.id]
        if not all(k in g for k in S2_BANDS):
            continue
        d = it.datetime.date().isoformat()
        for k, p in enumerate(pts):
            scl = g["SCL"][k]
            if not np.isfinite(scl) or int(scl) not in S2_VALID_SCL:
                continue
            off = s2_offset(it)
            g3, r4, n8, s11 = (g[x][k] - off for x in ("B03", "B04", "B08", "B11"))
            if not all(np.isfinite([g3, r4, n8, s11])) or min(g3, r4, n8, s11) <= 0:
                continue
            res[p[4]]["s2"].append([d, round((g3 - s11) / (g3 + s11), 4), round((n8 - r4) / (n8 + r4), 4),
                                    round((s11 - n8) / (s11 + n8), 4)])
    s1 = search(cat, "sentinel-1-rtc", bbox, start, end)
    jobs = [(it, band) for it in s1 for band in ("vv", "vh") if band in it.assets]
    vals = read_all(pool, jobs, lons, lats)
    got = defaultdict(dict)
    for (it, band), v in zip(jobs, vals):
        got[it.id][band] = v
    for it in s1:
        g = got[it.id]
        if "vv" not in g or "vh" not in g:
            continue
        d = it.datetime.date().isoformat()
        for k, p in enumerate(pts):
            vv, vh = g["vv"][k], g["vh"][k]
            if np.isfinite(vv) and np.isfinite(vh) and vv > 0 and vh > 0:
                res[p[4]]["s1"].append([d, round(10 * np.log10(vv), 2), round(10 * np.log10(vh), 2)])
    return res


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    groups, failed = defaultdict(list), []
    for p in labelled_points():
        groups[(p[0], p[1], p[2], p[3])].append(p)
    cat = Client.open(STAC)
    with ThreadPoolExecutor(max_workers=48) as pool:
        for n, ((site, yk, b, a), pts) in enumerate(sorted(groups.items(), key=lambda kv: str(kv[0]))):
            path = OUT / f"{site}__{yk}.json"
            doc = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
            # files read before the offset fix are re-read from scratch rather than mixed with corrected values
            existing = doc.get("points", {}) if doc.get("meta", {}).get("s2_offset_corrected") else {}
            pts = [p for p in pts if p[4] not in existing]
            if not pts:
                continue
            t0 = _time.time()
            try:
                res = {**existing, **site_year(cat, pool, pts)}
            except Exception as exc:  # noqa: BLE001 - keep what is saved and carry on with the next site
                failed.append(f"{site} {yk}")
                print(f"[{n + 1}/{len(groups)}] {site[:26]} {yk}: FAILED {exc}", flush=True)
                continue
            meta = {"site": site, "year": yk, "before": b.isoformat(), "after": a.isoformat(), "s2_offset_corrected": True}
            path.write_text(json.dumps({"meta": meta, "points": res}), encoding="utf-8")
            n2 = sum(len(v["s2"]) for v in res.values()) / max(len(res), 1)
            n1 = sum(len(v["s1"]) for v in res.values()) / max(len(res), 1)
            print(f"[{n + 1}/{len(groups)}] {site[:26]} {yk}: {len(pts)} pts, {n2:.0f} clear S2 / {n1:.0f} S1 obs per point, {_time.time() - t0:.0f}s", flush=True)
    if failed:
        raise SystemExit(f"{len(failed)} group(s) failed; run again to retry: {', '.join(failed)}")


if __name__ == "__main__":
    main()
