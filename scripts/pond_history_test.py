"""Does long-term water history help the pond-loss model tell real loss from seasonal drying?

Adds JRC Global Surface Water v1.5 values at each labelled point (already on disk, .data/reference/gsw1_5):
  jrc_occurrence     % of 1984-2024 observations that were water (3x3-pixel mean, 30 m pixels)
  jrc_occ_max        highest occurrence in the 3x3 window (catches the point sitting at a pond edge)
  jrc_seasonality    months with water in 2024 (0-12)
  jrc_seasonal_type  1 if the JRC transition class is a seasonal one (seasonal / new seasonal / ephemeral / perm->seasonal)

Leak guard: these layers run to the end of 2024, so they only use information from before the change for points
whose "before" scene is December 2024 or later. Only those points are used (older pairs would see the fill itself
in the history). Both arms are trained and scored on the same points, each site held out in turn, at the model's
flag share (top 20 %), with a 95 % bootstrap over sites.

    .venv\\Scripts\\python.exe scripts\\pond_history_test.py
Writes .data/research/canal_labels/pond_history_test.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import Window

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ground_truth, surface_water  # noqa: E402
from canalwatchai.canal_change_detect import FEATURES, point_features  # noqa: E402
import canal_timeseries_test as tst  # noqa: E402
from build_pond_loss_layers import MAX_HA, MIN_HA, _model  # noqa: E402
from pond_retrain_compare import boot, fill, summarize  # noqa: E402

BEFORE_FROM = "2024-12-01"
SEASONAL_CODES = {4, 5, 6, 8, 10}  # seasonal, new seasonal, lost seasonal, permanent->seasonal, ephemeral seasonal
JRC_FEATURES = ("jrc_occurrence", "jrc_occ_max", "jrc_seasonality", "jrc_seasonal_type")


class JRC:
    def __init__(self):
        self.src = {}

    def _open(self, layer, lon, lat):
        tile = surface_water.tile_ids_for_bbox([lon, lat, lon, lat])[0]
        key = (layer, tile)
        if key not in self.src:
            self.src[key] = rasterio.open(surface_water.file_for(layer, tile))
        return self.src[key]

    def window(self, layer, lon, lat, maximum):
        s = self._open(layer, lon, lat)
        r, c = s.index(lon, lat)
        a = s.read(1, window=Window(c - 1, r - 1, 3, 3)).astype(float)
        a[(a < 0) | (a > maximum)] = np.nan
        return a

    def features(self, lon, lat) -> dict:
        occ = self.window("occurrence", lon, lat, 100)
        sea = self.window("seasonality", lon, lat, 12)
        tr = self.window("transitions", lon, lat, 10)
        centre = tr[1, 1]
        return {"jrc_occurrence": float(np.nanmean(occ)) if np.isfinite(occ).any() else 0.0,
                "jrc_occ_max": float(np.nanmax(occ)) if np.isfinite(occ).any() else 0.0,
                "jrc_seasonality": float(sea[1, 1]) if np.isfinite(sea[1, 1]) else 0.0,
                "jrc_seasonal_type": float(int(centre) in SEASONAL_CODES) if np.isfinite(centre) else 0.0}


def load() -> dict:
    gt = {r["vid"]: r for r in ground_truth.load()}
    jrc = JRC()
    X, H, y, site, vids = [], [], [], [], []
    seen = set()
    for f in sorted((tst.LAB / "timeseries").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d["meta"]["before"] < BEFORE_FROM:
            continue
        for vid, ts in d["points"].items():
            r = gt.get(vid)
            if vid in seen or not r or r["label"] not in ground_truth.REAL + ground_truth.NOT or r["water_body_ha"] == "":
                continue
            if not MIN_HA <= float(r["water_body_ha"]) <= MAX_HA:
                continue
            ft = point_features(ts, d["meta"])
            if not ft:
                continue
            seen.add(vid)
            X.append([ft[k] for k in FEATURES])
            h = jrc.features(float(r["lon"]), float(r["lat"]))
            H.append([h[k] for k in JRC_FEATURES])
            y.append(int(r["label"] in ground_truth.REAL))
            site.append(d["meta"]["site"])
            vids.append(vid)
    return {"X": np.array(X, float), "H": np.array(H, float), "y": np.array(y), "site": np.array(site), "vid": vids}


def held_out(X, y, site):
    X = fill(X, np.nanmedian(X, axis=0))
    p = np.zeros(len(y))
    for s in sorted(set(site)):
        te = site == s
        p[te] = y[~te].mean() if len(set(y[~te])) < 2 else _model().fit(X[~te], y[~te]).predict_proba(X[te])[:, 1]
    return p


def main() -> None:
    d = load()
    X, H, y, site = d["X"], d["H"], d["y"], d["site"]
    base = held_out(X, y, site)
    both = held_out(np.hstack([X, H]), y, site)
    hist_only = held_out(H, y, site)
    real, notr = y == 1, y == 0
    rep = {"points": int(len(y)), "real": int(y.sum()), "sites": int(len(set(site))), "before_from": BEFORE_FROM,
           "jrc_means": {k: {"real": round(float(H[real, i].mean()), 2), "not_real": round(float(H[notr, i].mean()), 2)}
                         for i, k in enumerate(JRC_FEATURES)},
           "current_features": summarize(y, base),
           "current_plus_history": summarize(y, both),
           "history_only": summarize(y, hist_only),
           "plus_history_vs_current": boot(y, base, both, site)}
    out = tst.LAB / "pond_history_test.json"
    out.write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(json.dumps(rep, indent=1))


if __name__ == "__main__":
    main()
