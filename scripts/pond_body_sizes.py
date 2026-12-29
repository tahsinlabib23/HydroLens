"""Size of the water body around each newly sampled canal / pond point (learning loop, before canal_timeseries_extract.py).

body_ha = area of the connected before-date water the point sits in (0 = not in water); halfwidth_px = distance in
pixels to the nearest non-water pixel. Points without an entry are left out of the pond model, so run this after
adding points. Existing entries are never changed.

    .venv\\Scripts\\python.exe scripts\\pond_body_sizes.py
"""
from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.warp import transform as warp_transform
from scipy import ndimage
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from canalwatchai.database import analyses, engine  # noqa: E402
from canalwatchai.ground_truth import LAB, POND_HA  # noqa: E402
from canalwatchai.pond_spots import write_json  # noqa: E402
from evaluate_canal_fill import WATER_THRESHOLD  # noqa: E402


def main() -> None:
    path = LAB / "water_body_size.json"
    have = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    with engine.connect() as c:
        raster = dict(c.execute(select(analyses.c.id, analyses.c.after_raster)).all())
    by_raster: dict[str, list[dict]] = {}
    for p in csv.DictReader(open(LAB / "sample_points.csv", encoding="utf-8")):
        if p["vid"] not in have and raster.get(p["analysis_id"]):
            by_raster.setdefault(raster[p["analysis_id"]], []).append(p)
    new = {}
    for name, pts in by_raster.items():
        with rasterio.open(settings.RESULTS_DIR / name) as s:
            water = s.read(list(s.descriptions).index("before_mndwi") + 1).astype(float) >= WATER_THRESHOLD
            crs, tf = s.crs, s.transform
        body, n = ndimage.label(water)
        pixels, dist = ndimage.sum(water, body, range(n + 1)), ndimage.distance_transform_edt(water)
        xs, ys = warp_transform("EPSG:4326", crs, [float(p["lon"]) for p in pts], [float(p["lat"]) for p in pts])
        for p, x, y in zip(pts, xs, ys):
            r, c = rasterio.transform.rowcol(tf, x, y)
            inside = 0 <= r < water.shape[0] and 0 <= c < water.shape[1]
            k = body[r, c] if inside else 0
            win = dist[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2]
            new[p["vid"]] = {"body_ha": float(pixels[k] * abs(tf.a * tf.e) / 1e4) if k else 0.0,
                             "halfwidth_px": float(win.max()) if win.size else 0.0}
    write_json(path, {**have, **new})
    ha = np.array([v["body_ha"] for v in new.values()])
    print(f"added {len(new)} points, {int(((ha >= POND_HA[0]) & (ha <= POND_HA[1])).sum())} in pond-sized water")


if __name__ == "__main__":
    main()
