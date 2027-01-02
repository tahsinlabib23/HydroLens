"""Build the "erosion probability next year" map layer from the 2D water-mask U-Net.

Held-out skill (docs/guides/jamunet-stage2.md): on four reaches never used in training it ranked which land turns to
water the next year at AUC 0.91-0.92, against 0.80-0.85 for simple baselines. That skill is for whole reaches
(chars included); for the position of the main bank, half-trend stays better.

For deployment the same architecture is retrained on all six reaches and all years (as usual, the reported skill
comes from the held-out test, not from this model). Then, for each reach, the last four post-monsoon masks predict
next year's water; land pixels are grouped into probability classes and written as polygons:
  .data/reference/erosion_probability/erosion_probability.geojson   (+ metadata)

  python scripts/build_erosion_probability.py            # retrain + predict
  python scripts/build_erosion_probability.py --reuse     # predict with the saved production model
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
from affine import Affine
from pyproj import Transformer
from rasterio.features import shapes
from shapely.geometry import mapping, shape
from shapely.ops import transform as shp_transform

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import build_river_erosion_masks as brem  # noqa: E402
import jamunet_deep_test as jdt  # noqa: E402
import jamunet_pilot as jp  # noqa: E402
import jamunet_stage2 as js  # noqa: E402

OUT_DIR = settings.DATA_DIR / "reference" / "erosion_probability"
MODEL = OUT_DIR / "unet_deep_production.pt"
CLASSES = [(0.2, 0.4, "moderate"), (0.4, 0.6, "high"), (0.6, 1.01, "very high")]
EXTRA_SITES = [
    "jamuna_chilmari",
    "jamuna_gaibandha",
    "jamuna_bahadurabad",
    "jamuna_chouhali",
    "jamuna_bera",
    "padma_rajbari",
    "padma_munshiganj",
    "padma_shariatpur",
    "padma_rajshahi",  # predicted with the production model; never in its training data
    "ganges_hardinge",  # CEGIS 2026 Ganges sites; never in the model's training data
    "ganges_pabna",
    "meghna_char_bhairabi",
    "meghna_bhola_east",
]
# Raster only (for the bank-risk score), never in the U-Net's training data and not drawn as polygons: the Teesta's
# masks are active-belt masks (sand + water), so its "erosion" probability means the belt reaching that land.
PREDICT_ONLY = ["teesta_dalia"]
LABELS = {
    "sariakandi": "Jamuna · Sariakandi",
    "kazipur": "Jamuna · Kazipur",
    "jamuna_sirajganj_hotspots": "Jamuna · Sirajganj",
    "chandpur_meghna": "Lower Meghna · Chandpur",
    "padma_23p62_90p04": "Padma · below Goalundo",
    "haimchar_meghna": "Lower Meghna · Haimchar",
    **{s: str(brem.SITES[s]["label"]) for s in EXTRA_SITES if s in brem.SITES},
}


def class_polygons(prob: np.ndarray, land: np.ndarray, transform: Affine, crs, simplify_m: float = 15.0,
                   min_area_m2: float = 2700.0) -> list[dict]:
    """Polygons (WGS84) of current land grouped by next-year erosion probability class."""
    cls = np.zeros(prob.shape, np.uint8)
    for i, (lo, hi, _) in enumerate(CLASSES, start=1):
        cls[land & (prob >= lo) & (prob < hi)] = i
    to_ll = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform
    feats = []
    for geom, val in shapes(cls, mask=cls > 0, transform=transform, connectivity=8):
        g = shape(geom)
        if g.area < min_area_m2:
            continue
        g = shp_transform(to_ll, g.simplify(simplify_m))
        lo, hi, name = CLASSES[int(val) - 1]
        feats.append({"type": "Feature", "geometry": mapping(g),
                      "properties": {"class": name, "prob_low": lo, "prob_high": min(hi, 1.0)}})
    return feats


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reuse", action="store_true")
    args = ap.parse_args()
    torch.set_num_threads(4)
    jp.UNet, jp.PATCH, jp.predict = jdt.DeepUNet, 192, jdt.predict16
    jp.BATCH, jp.STEPS = 8, 80

    extra_specs = [
        (s, brem.LONG_DIR, bool(brem.SITES[s].get("transpose")))
        for s in EXTRA_SITES
        if s in brem.SITES and (brem.LONG_DIR / f"{s}.json").is_file()
    ]
    predict_only = [(s, brem.LONG_DIR, bool(brem.SITES.get(s, {}).get("transpose")))
                    for s in PREDICT_ONLY if (brem.LONG_DIR / f"{s}.json").is_file()]
    sites = js.TRAIN + js.HELD + extra_specs + predict_only
    data = {name: js.load(name, root, tr) for name, root, tr in sites}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if args.reuse and MODEL.is_file():
        model = jdt.DeepUNet()
        try:
            state = torch.load(MODEL, map_location="cpu", weights_only=True)
        except TypeError:
            state = torch.load(MODEL, map_location="cpu")
        model.load_state_dict(state)
        model.eval()
    else:
        train_set = [
            s
            for name, _, _ in sites
            if name not in PREDICT_ONLY
            for s in jp.samples(data[name][2], range(1992, max(data[name][2]) + 1))
            if s[1].shape[0] > 192 and s[1].shape[1] > 192
        ]
        print(f"production DeepUNet training sequences ({len(sites)} reaches): {len(train_set)}", flush=True)
        model = js.train(train_set)
        torch.save(model.state_dict(), MODEL)
    feats, meta_sites = [], {}
    for name, root, transpose in sites:
        scenes, full, coarse, px, agg = data[name]
        latest = max(coarse)
        yrs = [latest - jp.HIST + 1 + i for i in range(jp.HIST)]
        if not all(y in coarse for y in yrs):
            yrs = sorted(coarse)[-jp.HIST:]
        x = np.stack([coarse[y] for y in yrs])
        for i in range(1, jp.HIST):
            x[i] = np.where(np.isfinite(x[i]), x[i], x[i - 1])
        prob = jp.predict(model, x)
        land = np.isfinite(x[-1]) & (x[-1] < 0.5)
        import rasterio
        with rasterio.open(scenes[max(scenes)].path) as src:
            tf, crs = src.transform, src.crs
        if transpose:  # back to the raster's own orientation
            prob, land = prob.T, land.T
        ctf = tf * Affine.scale(agg)
        # raw probability + last-year water fraction, read by the app's per-transect bank risk score
        last_wf = x[-1].T if transpose else x[-1]
        prof = {"driver": "GTiff", "dtype": "float32", "count": 2, "height": prob.shape[0], "width": prob.shape[1],
                "crs": crs, "transform": ctf, "nodata": float("nan"), "compress": "DEFLATE"}
        with rasterio.open(OUT_DIR / f"prob_{name}.tif", "w", **prof) as dst:
            dst.write(prob.astype("float32"), 1)
            dst.write(last_wf.astype("float32"), 2)
            dst.set_band_description(1, "p_water_next_season")
            dst.set_band_description(2, "water_fraction_last_season")
        if name in PREDICT_ONLY:
            print(name, "raster only", flush=True)
            continue
        site_feats = class_polygons(prob, land, ctf, crs)
        for f in site_feats:
            f["properties"].update({"reach": LABELS.get(name, name), "site": name, "forecast_year": latest + 1,
                                    "based_on_years": f"{yrs[0]}-{yrs[-1]}"})
        feats += site_feats
        meta_sites[name] = {"forecast_year": latest + 1, "based_on": yrs, "polygons": len(site_feats),
                            "land_at_high_or_above_km2": round(float((land & (prob >= 0.4)).sum() * (px * agg) ** 2 / 1e6), 2)}
        print(name, json.dumps(meta_sites[name]), flush=True)
    fc = {"type": "FeatureCollection", "features": feats,
          "metadata": {"generated_utc": datetime.now(timezone.utc).isoformat(),
                       "model": "deep_unet_4level_192px",
                       "reaches_count": len(meta_sites),
                       "sites": meta_sites,
                       "classes": [{"class": n, "prob_low": lo, "prob_high": min(hi, 1.0)} for lo, hi, n in CLASSES],
                       "skill": {"held_out_auc": "0.915-0.928", "best_baseline_auc": "0.804-0.852", "report": "docs/guides/jamunet-scaleup.md"},
                       "note": ("Chance that land (including chars) is water by next post-monsoon, from a 4-level DeepUNet "
                                "(5.8 km context) trained on 16 reaches using four years of satellite water masks. "
                                "Ranks where erosion is likely; it does not give the bank's position and misses sudden new channels.")}}
    (OUT_DIR / "erosion_probability.geojson").write_text(json.dumps(fc), encoding="utf-8")
    print(f"wrote {len(feats)} polygons", flush=True)


if __name__ == "__main__":
    main()
