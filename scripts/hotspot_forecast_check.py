"""Would HydroLens' half-trend forecast have picked out CEGIS's predicted erosion hotspots?

Site: jamuna_sirajganj_hotspots (scripts/build_river_erosion_masks.py), covering CEGIS hotspots JL06-JL09 on the
Jamuna's LEFT (east) bank. Bankline transects only measure west-facing edges, so the masks are mirrored left-right
to measure the east bank.

For each target year Y (forecast issued from masks up to Y-1, as in the app):
  - forecast retreat per transect = 0.5 x median recent rate x lead (half-trend), positive = landward (erosion);
  - observed retreat = edge(Y) - edge(Y-1);
  - transect is "in a hotspot" if its bank point at Y-1 falls inside a CEGIS rectangle.
Scores: AUC of forecast retreat for in-hotspot transects (does the forecast rank hotspot banks higher?),
mean forecast and observed retreat inside vs outside, and the share of land eroded inside vs outside per year.

Writes .data/research/cegis_hotspots/forecast_check.json and appends to docs/guides/cegis-hotspots-check.md.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.features import rasterize
from shapely.geometry import shape
from shapely.ops import transform as shp_transform

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

SITE = "jamuna_sirajganj_hotspots"
MASK_DIR = settings.DATA_DIR / "reference" / "river_long_masks"
HOTSPOTS = settings.DATA_DIR / "reference" / "freihardt_frey_2023" / "cegis_hotspots.geojson"
OUT = settings.DATA_DIR / "research" / "cegis_hotspots" / "forecast_check.json"
REPORT = ROOT / "docs" / "guides" / "cegis-hotspots-check.md"
TARGETS = range(2016, 2026)


def auc(score: np.ndarray, y: np.ndarray) -> float | None:
    pos, neg = score[y], score[~y]
    if len(pos) < 3 or len(neg) < 3:
        return None
    ranks = np.argsort(np.argsort(np.r_[pos, neg])) + 1.0
    return round(float((ranks[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg))), 3)


def main() -> None:
    scenes = dict(bjl.read_scenes(MASK_DIR, SITE))
    raw, tf, crs, pixel_m = {}, None, None, None
    for y, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            raw[y] = src.read(1)
            tf, crs, pixel_m = src.transform, src.crs, src.transform.a
    width = next(iter(raw.values())).shape[1]
    masks = {y: np.ascontiguousarray(m[:, ::-1]) for y, m in raw.items()}  # mirror: east bank becomes west-facing
    to_r = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform
    hot = {f["properties"]["id"]: shp_transform(to_r, shape(f["geometry"]))
           for f in json.loads(HOTSPOTS.read_text(encoding="utf-8"))["features"]}
    shp = next(iter(raw.values())).shape
    hot_mask = rasterize([(g, 1) for g in hot.values()], out_shape=shp, transform=tf, fill=0, dtype=np.uint8) > 0
    hot_ids = {k: rasterize([(g, 1)], out_shape=shp, transform=tf, fill=0, dtype=np.uint8) > 0 for k, g in hot.items()}
    covered = [k for k, m in hot_ids.items() if m.sum() > 0]

    years_out, area_out = [], []
    for target in TARGETS:
        issue = target - 1
        if target not in masks or issue not in masks:
            continue
        seed = max(y for y in masks if y <= issue - 3) if any(y <= issue - 3 for y in masks) else issue
        transects = seed_transects(masks[seed], pixel_m, pixel_m)
        f_ret, o_ret, inside = [], [], []
        for t in transects:
            hist = []
            for y in sorted(masks):
                if issue - bjl.TRAIN_YEARS < y <= issue:
                    _, p = measure(masks[y], t, pixel_m)
                    if p is not None:
                        hist.append((scenes[y].observed_on, p))
            _, p_obs = measure(masks[target], t, pixel_m)
            rate = bjl._median_rate(hist)
            if rate is None or p_obs is None or not hist or hist[-1][0] != scenes[issue].observed_on:
                continue
            lead = (date(target, 12, 15) - scenes[issue].observed_on).days / DAYS_PER_YEAR
            p_issue = hist[-1][1]
            # bank pixel at issue, in original (unmirrored) column space
            col_m = t.water_col + 0.5 - p_issue / pixel_m
            col = int(round(width - 1 - col_m))
            if not (0 <= col < width):
                continue
            f_ret.append(0.5 * rate * lead)
            o_ret.append(p_obs - p_issue)
            inside.append(bool(hot_mask[t.row, col]))
        f, o, ins = np.asarray(f_ret), np.asarray(o_ret), np.asarray(inside, bool)
        if ins.sum() >= 3 and (~ins).sum() >= 3:
            years_out.append({"target": target, "transects": int(len(f)), "in_hotspot": int(ins.sum()),
                              "auc_forecast_for_hotspot": auc(f, ins), "auc_observed_for_hotspot": auc(o, ins),
                              "forecast_retreat_in_m": round(float(f[ins].mean()), 1), "forecast_retreat_out_m": round(float(f[~ins].mean()), 1),
                              "observed_retreat_in_m": round(float(o[ins].mean()), 1), "observed_retreat_out_m": round(float(o[~ins].mean()), 1)})
        a, b = raw[issue], raw[target]
        ok = (a > 0) & (b > 0)
        ero = ok & (a == 1) & (b == 2)
        fi = ero[hot_mask].sum() / max(int((ok & hot_mask & (a == 1)).sum()), 1)
        fo = ero[~hot_mask].sum() / max(int((ok & ~hot_mask & (a == 1)).sum()), 1)
        area_out.append({"target": target, "eroded_inside_pct": round(float(fi) * 100, 1),
                         "eroded_outside_pct": round(float(fo) * 100, 1), "ratio": round(float(fi / fo), 1) if fo else None})
    res = {"site": SITE, "hotspots_covered": covered, "transect_check": years_out, "area_check": area_out}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))
    L = ["", "## 3. Sirajganj: would half-trend have flagged hotspots JL06–09? (6 Dec 2026)", "",
         f"New masks for the Jamuna's left bank near Sirajganj (`{SITE}`, 1988–2026) cover hotspots {', '.join(covered)}. "
         "Masks are mirrored so the east bank is measured; transects reseed 3 years before each target. "
         "*AUC* = how well the forecast (or the observed movement) ranks hotspot banks above other banks (0.5 = no better than chance).", "",
         "| Target year | Transects (in hotspots) | Forecast retreat in / out | Observed retreat in / out | AUC forecast | AUC observed |",
         "|---|---|---|---|---|---|"]
    for r in years_out:
        L.append(f"| {r['target']} | {r['transects']} ({r['in_hotspot']}) | {r['forecast_retreat_in_m']} / {r['forecast_retreat_out_m']} m | "
                 f"{r['observed_retreat_in_m']} / {r['observed_retreat_out_m']} m | {r['auc_forecast_for_hotspot']} | {r['auc_observed_for_hotspot']} |")
    L += ["", "Share of the previous December's land eroded, inside the hotspots vs the rest of the area:", "",
          "| Year | Inside | Outside | Ratio |", "|---|---|---|---|"]
    L += [f"| {r['target']} | {r['eroded_inside_pct']}% | {r['eroded_outside_pct']}% | {r['ratio']} |" for r in area_out]
    with REPORT.open("a", encoding="utf-8") as fh:
        fh.write("\n".join(L) + "\n")


if __name__ == "__main__":
    main()
