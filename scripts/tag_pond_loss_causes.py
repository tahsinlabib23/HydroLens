"""Tag Pond / Wetland Water-Loss Candidates with radar cause hints (likely plants vs. likely fill).

Uses unet_sar_monsoon_v3.pt in radar-only mode (sar_v3_no_prior: 2-date Sentinel-1 RTC with
optical prior channels zeroed; AUC 0.779 across all 85 labelled choked/filled points, 0.802 on
46 user-verified points), falling back to 1-date unet_sar_monsoon_pure_v2.pt (AUC 0.728 / 0.841)
if the before-date Sentinel-1 scene is unavailable.

Only runs on sites that already have flagged purple spots (>0 features) in
.data/research/pond_loss/<site>.geojson, caching Sentinel-1 RTC pairs into
.data/research/canal_labels/sar_eval_cache/.

Usage:
  python scripts/tag_pond_loss_causes.py [--sites a,b]
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
import planetary_computer
import pystac_client
import rasterio
import torch
from pyproj import Transformer
from rasterio import features as rfeatures
from shapely.geometry import shape
from shapely.ops import transform as shp_transform
from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import ml_classifier, settings  # noqa: E402
from canalwatchai.database import analyses, engine, row_dict  # noqa: E402
import build_pond_loss_layers as bpl  # noqa: E402
from evaluate_canal_fill import _scene_date  # noqa: E402
import evaluate_unet_on_hand_labels as eval_hl  # noqa: E402

PLANTS_THRESHOLD = 0.45
FILL_THRESHOLD = 0.15
MODEL_TAG = "unet_sar_monsoon_v3.pt (radar-only)"
MODEL_FALLBACK_TAG = "unet_sar_monsoon_pure_v2.pt (1-date radar)"


def classify_cause(choked_prob: float | None) -> tuple[str, str]:
    """Map radar P(vegetation_blockage) inside a water-loss spot to a human cause hint."""
    if choked_prob is None or not math.isfinite(float(choked_prob)):
        return "unclear", "Unclear cause"
    p = float(choked_prob)
    if p >= PLANTS_THRESHOLD:
        return "likely_plants", "Likely plants"
    if p <= FILL_THRESHOLD:
        return "likely_fill", "Likely fill"
    return "unclear", "Unclear / mixed"


def _find_matching_analysis(
    db_rows: list[dict[str, Any]],
    site_id: str,
    before_scene: str | None,
    after_scene: str | None,
) -> dict[str, Any] | None:
    if before_scene and after_scene:
        for r in db_rows:
            if r.get("region_id") != site_id or not r.get("after_raster"):
                continue
            b = _scene_date(r.get("before_item") or "")
            a = _scene_date(r.get("after_item") or "")
            if b and a and b.isoformat() == before_scene and a.isoformat() == after_scene:
                return r
    lp = bpl.latest_pair(db_rows, site_id)
    return lp[0] if lp else None


def _predict_choked_map(
    tif_path: Path,
    region_id: str,
    before_item: str,
    after_item: str,
    catalog: pystac_client.Client | None,
    device: torch.device,
) -> tuple[np.ndarray, Any, Any, str]:
    """Compute pixelwise P(vegetation_blockage) over tif_path using sar_v3_no_prior (or pure_v2 fallback)."""
    cache_npz = eval_hl.SAR_CACHE_DIR / f"{tif_path.stem}.npz"
    sar_data = None
    if cache_npz.is_file():
        with np.load(cache_npz) as d:
            sar_data = {k: d[k].astype(np.float32) for k in d.keys()}
    elif catalog is not None:
        sar_data = eval_hl._fetch_s1_pair_for_raster(catalog, tif_path, before_item, after_item)

    if sar_data is None:
        raise RuntimeError(f"Sentinel-1 RTC pair unavailable for {tif_path.name} ({before_item} -> {after_item})")

    stacks = eval_hl._extract_optical_and_sar_stacks(tif_path, region_id, sar_data)
    with rasterio.open(tif_path) as src:
        crs, tf = src.crs, src.transform

    if "sar_v3_no_prior" in stacks and ml_classifier.UNET_SAR_V3_CKPT.is_file():
        probs = eval_hl._predict_net_4x_tta(stacks["sar_v3_no_prior"], ml_classifier.UNET_SAR_V3_CKPT, device)
        return probs[..., 2].astype(np.float32), crs, tf, MODEL_TAG

    if "sar_pure_v2" in stacks and ml_classifier.UNET_SAR_PURE_V2_CKPT.is_file():
        probs = eval_hl._predict_net_4x_tta(stacks["sar_pure_v2"], ml_classifier.UNET_SAR_PURE_V2_CKPT, device)
        return probs[..., 2].astype(np.float32), crs, tf, MODEL_FALLBACK_TAG

    raise RuntimeError("No SAR U-Net checkpoint available for cause tagging.")


def tag_site_geojson(
    site_id: str,
    fc: dict[str, Any],
    db_rows: list[dict[str, Any]],
    catalog: pystac_client.Client | None,
    device: torch.device,
) -> dict[str, Any]:
    """Annotate every spot in a site's pond-loss FeatureCollection with radar cause hints."""
    feats = fc.get("features") or []
    if not feats:
        return fc

    meta = dict(fc.get("meta") or {})
    rec = _find_matching_analysis(db_rows, site_id, meta.get("before_scene"), meta.get("after_scene"))
    if rec is None:
        raise RuntimeError(f"No matching analysis raster in database for {site_id}")

    tif_path = settings.RESULTS_DIR / str(rec["after_raster"])
    if not tif_path.is_file():
        raise FileNotFoundError(f"Missing raster {tif_path}")

    choked_map, crs, tf, model_used = _predict_choked_map(
        tif_path,
        rec.get("region_id") or site_id,
        rec.get("before_item") or "",
        rec.get("after_item") or "",
        catalog,
        device,
    )
    h, w = choked_map.shape
    to_crs = Transformer.from_crs("EPSG:4326", crs, always_xy=True).transform

    counts: Counter[str] = Counter()
    for feat in feats:
        geom = shp_transform(to_crs, shape(feat["geometry"]))
        mask = rfeatures.geometry_mask([geom], (h, w), tf, invert=True, all_touched=True)
        vals = choked_map[mask]
        finite = vals[np.isfinite(vals)]
        mean_p = float(np.mean(finite)) if finite.size else None
        tag, label = classify_cause(mean_p)
        props = dict(feat.get("properties") or {})
        props["cause_tag"] = tag
        props["cause_label"] = label
        props["sar_choked_prob_pct"] = round(100.0 * mean_p) if mean_p is not None else None
        feat["properties"] = props
        counts[tag] += 1

    meta["cause_tagging"] = {
        "model": model_used,
        "thresholds": {"likely_plants_min": PLANTS_THRESHOLD, "likely_fill_max": FILL_THRESHOLD},
        "validation_auc_choked_vs_filled": {"all_85": 0.779, "user_checked_46": 0.802},
        "counts": {
            "likely_plants": int(counts["likely_plants"]),
            "likely_fill": int(counts["likely_fill"]),
            "unclear": int(counts["unclear"]),
        },
    }
    return {**fc, "features": feats, "meta": meta}


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Tag pond-loss GeoJSON spots with Sentinel-1 radar cause hints.")
    parser.add_argument("--sites", default="", help="Comma-separated site IDs (default: all non-empty pond-loss GeoJSONs).")
    parser.add_argument("--skip-fetch", action="store_true", help="Use cached Sentinel-1 pairs only (no STAC calls).")
    args = parser.parse_args(argv)

    pond_dir = bpl.OUT
    if not pond_dir.is_dir():
        raise SystemExit(f"Pond-loss directory not found: {pond_dir}")

    want = {s.strip() for s in args.sites.split(",") if s.strip()}
    targets = []
    for f in sorted(pond_dir.glob("*.geojson")):
        if want and f.stem not in want:
            continue
        fc = json.loads(f.read_text(encoding="utf-8"))
        if fc.get("features"):
            targets.append((f, fc))

    print(f"Found {len(targets)} sites with pond-loss spots to tag", flush=True)
    if not targets:
        return

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    catalog = None
    if not args.skip_fetch:
        catalog = pystac_client.Client.open(settings.STAC_URL, modifier=planetary_computer.sign_inplace)

    with engine.connect() as conn:
        db_rows = [row_dict(r) for r in conn.execute(select(analyses)).all()]

    totals: Counter[str] = Counter()
    failed: list[str] = []
    for idx, (path, fc) in enumerate(targets, 1):
        site_id = path.stem
        try:
            tagged = tag_site_geojson(site_id, fc, db_rows, catalog, device)
            path.write_text(json.dumps(tagged), encoding="utf-8")
            c = tagged["meta"]["cause_tagging"]["counts"]
            for k, v in c.items():
                totals[k] += v
            print(
                f"  [{idx:2d}/{len(targets)}] {site_id[:34]:34s} spots={len(tagged['features']):2d} "
                f"plants={c['likely_plants']:2d} fill={c['likely_fill']:2d} unclear={c['unclear']:2d}",
                flush=True,
            )
        except Exception as exc:
            failed.append(f"{site_id}: {exc}")
            print(f"  [{idx:2d}/{len(targets)}] {site_id[:34]:34s} FAILED: {exc}", flush=True)

    print(
        f"\nDone. Totals across {len(targets) - len(failed)}/{len(targets)} sites: "
        f"likely_plants={totals['likely_plants']}, likely_fill={totals['likely_fill']}, unclear={totals['unclear']}",
        flush=True,
    )
    if failed:
        print("Failures:", failed, flush=True)


if __name__ == "__main__":
    main()
