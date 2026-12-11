"""Does tracking the Teesta's active-belt edge make a bank forecast testable, and which method wins?

1. Transect count: water-edge masks (teesta_26p05_89p11) vs active-belt masks (teesta_belt).
2. Noise floor: December belt mask vs a Feb-Mar Sentinel-2 belt mask of the same season (2018-2025).
   Banks barely move in the dry season, but rabi crops green up, so this is an upper bound that also
   shows how sensitive the belt edge is to the crop calendar.
3. Year-ahead backtest (same windows, no look-ahead, flicker QA as backtest_jamuna_long):
   no_change vs half_trend, plus the year-to-year move.

Writes .data/research/teesta_belt/summary.json and docs/guides/teesta-active-belt.md.
"""
from __future__ import annotations

import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import analysis, catalog, processing, settings  # noqa: E402
from backtest_jamuna_banklines import measure, seed_transects  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402
import backtest_erosion_pooling as bep  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import build_teesta_active_belt as btb  # noqa: E402

OUT = settings.DATA_DIR / "research" / "teesta_belt" / "summary.json"
REPORT = ROOT / "docs" / "guides" / "teesta-active-belt.md"
DRY_DIR = btb.CACHE / "dry"


def read(p: Path):
    with rasterio.open(p) as src:
        return src.read(1), src.transform.a


def dry_belt(season_year: int, grid: dict, stac) -> np.ndarray | None:
    npz = DRY_DIR / f"{season_year + 1}.npz"
    if not npz.is_file():
        items = list(stac.search(collections=["sentinel-2-l2a"], bbox=settings.REGIONS.get(btb.SITE, {}).get("bbox")
                                 or [89.04, 26.00, 89.18, 26.10],
                                 datetime=f"{season_year + 1}-02-01/{season_year + 1}-03-31",
                                 query={"eo:cloud_cover": {"lt": 10}}, max_items=8).items())
        items.sort(key=lambda it: float(it.properties.get("eo:cloud_cover", 100)))
        for it in items[:3]:
            try:
                stack, _ = analysis._read_optical(it, grid)
            except Exception:
                continue
            idx = processing.optical_indices(stack)
            if float(idx["valid"].mean()) < 0.8:
                continue
            DRY_DIR.mkdir(parents=True, exist_ok=True)
            np.savez_compressed(npz, **{k: idx[k].astype(np.float16) for k in ("mndwi", "ndvi", "bsi")},
                                valid=idx["valid"].astype(np.uint8), date=np.array(it.datetime.date().isoformat()))
            break
    if not npz.is_file():
        return None
    return btb.belt_mask(npz)[0]


def noise_floor(grid: dict) -> dict:
    stac = catalog.catalog()
    scenes = dict(bjl.read_scenes(btb.LONG_DIR, btb.OUT_NAME))
    diffs, moves, pairs = [], [], []
    for y in range(2018, 2026):
        if y not in scenes:
            continue
        m0, px = read(scenes[y].path)
        m1 = dry_belt(y, grid, stac)
        if m1 is None:
            continue
        ts = seed_transects(m0, px, px)
        d = []
        for t in ts:
            _, a = measure(m0, t, px)
            _, b = measure(m1, t, px)
            if a is not None and b is not None:
                d.append(abs(b - a))
        if y + 1 in scenes:
            m2, _ = read(scenes[y + 1].path)
            for t in ts:
                _, a = measure(m0, t, px)
                _, c = measure(m2, t, px)
                if a is not None and c is not None:
                    moves.append(abs(c - a))
        if d:
            diffs += d
            pairs.append({"season": y, "transects": len(d), "median_abs_diff_m": round(float(np.median(d)), 1)})
            print("noise", pairs[-1], flush=True)
    return {"pairs": pairs, "median_abs_diff_m": round(float(np.median(diffs)), 1) if diffs else None,
            "p90_abs_diff_m": round(float(np.percentile(diffs, 90)), 1) if diffs else None,
            "median_abs_year_move_m": round(float(np.median(moves)), 1) if moves else None}


def backtest(name: str) -> dict:
    cases = bep.collect(name, btb.LONG_DIR, bjl.WINDOWS)
    for c in cases:
        c["pred"] = bep.predictions(c)
    res = {"cases": len(cases), "transects": len({(c["window"], c["transect"]) for c in cases})}
    if not cases:
        return res
    res["mae_no_change_m"] = round(bep.mae(cases, "no_change"), 1)
    res["mae_half_trend_m"] = round(bep.mae(cases, "half_trend"), 1)
    res["median_abs_year_move_m"] = round(float(np.median([abs(c["observed_m"] - c["last_m"]) for c in cases])), 1)
    per_w = {}
    for w in sorted({c["window"] for c in cases}):
        cw = [c for c in cases if c["window"] == w]
        per_w[str(bjl.WINDOWS[w])] = {"cases": len(cw), "no_change": round(bep.mae(cw, "no_change"), 1),
                                      "half_trend": round(bep.mae(cw, "half_trend"), 1)}
    res["per_window"] = per_w
    # paired bootstrap of the MAE difference (half_trend - no_change), resampling transects
    rng = np.random.default_rng(0)
    keys = sorted({(c["window"], c["transect"]) for c in cases})
    by = {k: [c for c in cases if (c["window"], c["transect"]) == k] for k in keys}
    diffs = []
    for _ in range(2000):
        pick = [by[keys[i]] for i in rng.integers(0, len(keys), len(keys))]
        cs = [c for grp in pick for c in grp]
        diffs.append(bep.mae(cs, "half_trend") - bep.mae(cs, "no_change"))
    res["half_minus_no_change_ci95_m"] = [round(float(np.percentile(diffs, 2.5)), 1),
                                          round(float(np.percentile(diffs, 97.5)), 1)]
    return res


def main() -> None:
    bl.S2_DIR = btb.S2_DIR
    grid = bl.reference_grid(btb.SITE)
    res = {"water_edge": backtest(btb.SITE), "active_belt": backtest(btb.OUT_NAME)}
    print(json.dumps(res, indent=1), flush=True)
    res["noise_floor_active_belt"] = noise_floor(grid)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res["noise_floor_active_belt"], indent=1))


if __name__ == "__main__":
    main()
