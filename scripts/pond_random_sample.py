"""Random ponds for a fair pond-model test: drawn without looking at any model score (learning loop).

Pixels that were water in the before scene, in water bodies of 0.3-100 ha, at sites with an Esri Wayback photo pair;
at least 150 m apart and from every point already sampled, and spread evenly over the sites. New points get the stratum
"random_pond" and go to sample_points.csv and the review page. The page's pre-filled answer is always "water".

    .venv\\Scripts\\python.exe scripts\\pond_random_sample.py --n 90 --dry-run
    .venv\\Scripts\\python.exe scripts\\pond_random_sample.py --n 90
"""
from __future__ import annotations

import argparse
import csv
import json

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform
from scipy import ndimage

from build_review_queue import LAB, WATER_THRESHOLD, _metres, _scene, analyses, append, engine, row_dict, select, wayback_for
from canalwatchai import settings
from canalwatchai.ground_truth import POND_HA

SPACING_M = 150.0


def draw(n: int, seed: int, skip: tuple[str, ...] = ()) -> tuple[list[dict], list[dict]]:
    rng = np.random.default_rng(seed)
    with engine.connect() as c:
        rows = {r["id"]: r for r in (row_dict(x) for x in c.execute(select(analyses)).all())}
    pairs = json.loads((LAB / "wayback_pairs.json").read_text(encoding="utf-8"))
    have = list(csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")))
    taken: dict[str, list[tuple[float, float]]] = {}
    pair_of: dict[str, tuple[str, str]] = {}  # the site's newest checked image pair
    for h in have:
        taken.setdefault(h["site"], []).append((float(h["lon"]), float(h["lat"])))
        if h["analysis_id"] in rows and h["year"].endswith("f"):
            pair_of[h["site"]] = (h["analysis_id"], h["year"])
    for h in have:
        if h["site"] not in pair_of and h["analysis_id"] in rows and str(h["year"]).startswith("2024"):
            pair_of[h["site"]] = (h["analysis_id"], h["year"])
    pools = {}
    for site, (aid, year) in sorted(pair_of.items()):
        rec = rows[aid]
        before, after = _scene(rec["before_item"]), _scene(rec["after_item"])
        try:
            wb = wayback_for(pairs, site, str(before), str(after))
        except ValueError:  # photo dates known only to the year (Barishal): cannot be matched to the scenes
            wb = None
        if site in skip or wb is None or not rec.get("after_raster"):
            continue
        with rasterio.open(settings.RESULTS_DIR / rec["after_raster"]) as s:
            names = list(s.descriptions)
            water = s.read(names.index("before_mndwi") + 1) >= WATER_THRESHOLD
            seen = s.read(names.index("after_mndwi") + 1) > -9000 if "after_mndwi" in names else np.ones(water.shape, bool)
            tf, crs = s.transform, s.crs
        body, k = ndimage.label(water)
        ha = ndimage.sum(water, body, range(k + 1)) * abs(tf.a * tf.e) / 1e4
        ok = np.isin(body, np.flatnonzero((ha >= POND_HA[0]) & (ha <= POND_HA[1]))) & water & seen
        idx = np.argwhere(ok)
        if len(idx):
            pick = idx[rng.permutation(len(idx))[:400]]
            xs, ys = rasterio.transform.xy(tf, pick[:, 0], pick[:, 1])
            lon, lat = warp_transform(crs, "EPSG:4326", list(xs), list(ys))
            pools[site] = [{"site": site, "year": year, "analysis_id": aid, "row": int(r), "col": int(c), "lon": round(x, 6),
                            "lat": round(y, 6), **{key: wb[key] for key in ("r1", "r2", "d1", "d2")}, "_loss": float("nan"),
                            "stratum": "random_pond", "stratum_pixels": int(len(idx))} for (r, c), x, y in zip(pick, lon, lat)]
    chosen: list[dict] = []
    while len(chosen) < n and any(pools.values()):
        for site in list(pools):
            while pools[site]:
                p = pools[site].pop()
                near = taken.setdefault(site, [])
                if all(_metres(p["lon"], p["lat"], a, b) >= SPACING_M for a, b in near):
                    near.append((p["lon"], p["lat"]))
                    chosen.append(p)
                    break
            if len(chosen) >= n:
                break
    return have, chosen


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=90)
    ap.add_argument("--seed", type=int, default=20261224)
    ap.add_argument("--skip", nargs="*", default=[], help="sites whose photo pair shows the same photo twice")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    have, chosen = draw(args.n, args.seed, tuple(args.skip))
    print(f"{len(chosen)} random ponds at {len({c['site'] for c in chosen})} sites")
    if not args.dry_run and chosen:
        append(have, chosen)


if __name__ == "__main__":
    main()
