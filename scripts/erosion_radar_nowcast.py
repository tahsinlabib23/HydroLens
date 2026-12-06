"""In-season update: does an October-November Sentinel-1 radar bankline beat last December's forecast?

The app forecasts December's bank position a year ahead (half-trend from the previous December). Radar sees
through monsoon cloud, so the bank can be mapped right after the monsoon. Test, at Sariakandi and Kazipur,
for each year Y with December masks for Y-1 and Y:
  1. Radar composite: median Sentinel-1 RTC VV (dB) of the scenes between 15 Oct and 15 Nov of year Y (Planetary
     Computer, no account), on the masks' grid. Water = VV below an Otsu threshold.
  2. Same transects (seeded on December Y-1) measured on the radar mask; nowcast for December Y = radar position +
     a bias (median December-minus-radar offset in the other years, leave-one-year-out).
  3. Compared with half-trend and no-change from December Y-1, by mean absolute error.

Radar composites are cached in .data/research/erosion_radar/cache/. Writes .data/research/erosion_radar/summary.json
and docs/guides/erosion-radar-nowcast.md.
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

from canalwatchai import analysis, catalog, settings  # noqa: E402
import backfill_landsat_jamuna as bl  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "erosion_radar"
CACHE = OUT_DIR / "cache"
REPORT = ROOT / "docs" / "guides" / "erosion-radar-nowcast.md"
YEARS = range(2016, 2026)
WINDOW = ("10-15", "11-15")


def otsu(v: np.ndarray) -> float:
    hist, edges = np.histogram(v, bins=200)
    w = np.cumsum(hist); mu = np.cumsum(hist * (edges[:-1] + edges[1:]) / 2)
    between = (mu[-1] * w - mu * w[-1]) ** 2 / np.maximum(w * (w[-1] - w), 1)
    return float(edges[int(np.argmax(between)) + 1])


def radar_mask(pilot: str, year: int, grid: dict) -> tuple[np.ndarray, dict] | None:
    CACHE.mkdir(parents=True, exist_ok=True)
    tag = "" if WINDOW == ("10-15", "11-15") else f"_{WINDOW[0]}_{WINDOW[1]}"
    cache = CACHE / f"{pilot}_{year}{tag}.npz"
    if cache.is_file():
        z = np.load(cache)
        vv = z["vv"]
    else:
        reg = settings.REGIONS[pilot]
        items = list(catalog.catalog().search(collections=["sentinel-1-rtc"], bbox=reg["bbox"],
                                              datetime=f"{year}-{WINDOW[0]}/{year}-{WINDOW[1]}", max_items=20).items())
        stack = []
        for it in items[:6]:
            try:
                a, _, valid = analysis._read_sar(it, grid)
            except Exception as exc:
                print(f"  {pilot} {year} {it.id}: read failed ({type(exc).__name__})", flush=True)
                continue
            if float(np.mean(valid)) > 0.5:
                stack.append(np.where(valid, a, np.nan).astype(np.float32))
        vv = np.nanmedian(np.stack(stack), axis=0).astype(np.float32) if stack else np.zeros((0, 0), np.float32)
        np.savez_compressed(cache, vv=vv, n=len(stack))
    if vv.size == 0:
        return None
    ok = np.isfinite(vv)
    thr = otsu(vv[ok])
    codes = np.zeros(vv.shape, np.uint8)
    codes[ok & (vv >= thr)] = 1
    codes[ok & (vv < thr)] = 2
    return codes, {"threshold_db": round(thr, 2), "coverage": round(float(ok.mean()), 3)}


def main() -> None:
    import argparse
    global WINDOW, REPORT, OUT_DIR
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--window", default="10-15,11-15", help="MM-DD,MM-DD radar window within year Y.")
    args = ap.parse_args()
    WINDOW = tuple(args.window.split(","))
    if WINDOW != ("10-15", "11-15"):
        REPORT = REPORT.with_name(f"erosion-radar-nowcast-{WINDOW[0]}_{WINDOW[1]}.md")
    summary_name = "summary.json" if WINDOW == ("10-15", "11-15") else f"summary_{WINDOW[0]}_{WINDOW[1]}.json"
    rows, meta = [], {}
    for pilot in bjl.PILOTS:
        grid = bl.reference_grid(pilot)
        scenes = dict(bjl.read_scenes(bjl.IN_DIR, pilot))
        masks, pixel_m = {}, None
        for y, sc in scenes.items():
            with rasterio.open(sc.path) as src:
                masks[y] = src.read(1)
                pixel_m = src.transform.a
        for year in YEARS:
            if year not in masks or year - 1 not in masks:
                continue
            rm = radar_mask(pilot, year, grid)
            if rm is None or rm[0].shape != masks[year].shape:
                print(f"  {pilot} {year}: no radar composite", flush=True)
                continue
            rmask, info = rm
            meta[f"{pilot}_{year}"] = info
            transects = seed_transects(masks[year - 1], pixel_m, pixel_m)
            for t in transects:
                hist = []
                for y in range(year - 1 - bjl.TRAIN_YEARS + 1, year):
                    if y in masks:
                        _, p = measure(masks[y], t, pixel_m)
                        if p is not None:
                            hist.append((scenes[y].observed_on, p))
                _, p_dec = measure(masks[year], t, pixel_m)
                _, p_rad = measure(rmask, t, pixel_m)
                if not hist or hist[-1][0] != scenes[year - 1].observed_on or p_dec is None or p_rad is None:
                    continue
                rate = bjl._median_rate(hist)
                lead = (date(year, 12, 15) - scenes[year - 1].observed_on).days / DAYS_PER_YEAR
                last = hist[-1][1]
                rows.append({"pilot": pilot, "year": year, "obs": p_dec, "last": last, "radar": p_rad,
                             "half": last + 0.5 * rate * lead if rate is not None else last})
            print(f"  {pilot} {year}: {sum(r['year'] == year and r['pilot'] == pilot for r in rows)} transects, {info}", flush=True)
    years = sorted({(r["pilot"], r["year"]) for r in rows})
    err = {"half_trend": [], "no_change": [], "radar_raw": [], "radar_bias_corrected": [], "blend": []}
    per_year = []
    for key in years:
        test = [r for r in rows if (r["pilot"], r["year"]) == key]
        train = [r for r in rows if r["pilot"] == key[0] and r["year"] != key[1]]
        bias = float(np.median([r["obs"] - r["radar"] for r in train])) if train else 0.0
        # blend: last December + alpha x (bias-corrected radar - last December), alpha fitted on the other years
        alpha = min(np.round(np.arange(0.0, 1.01, 0.05), 2),
                    key=lambda a: np.mean([abs(r["obs"] - (r["last"] + a * (r["radar"] + bias - r["last"]))) for r in train])) if train else 0.5
        e = {"half_trend": [abs(r["obs"] - r["half"]) for r in test], "no_change": [abs(r["obs"] - r["last"]) for r in test],
             "radar_raw": [abs(r["obs"] - r["radar"]) for r in test],
             "radar_bias_corrected": [abs(r["obs"] - (r["radar"] + bias)) for r in test],
             "blend": [abs(r["obs"] - (r["last"] + alpha * (r["radar"] + bias - r["last"]))) for r in test]}
        for k in err:
            err[k] += e[k]
        per_year.append({"pilot": key[0], "year": key[1], "transects": len(test), "bias_m": round(bias, 1), "alpha": float(alpha),
                         **{f"mae_{k}_m": round(float(np.mean(v)), 1) for k, v in e.items()}})
    d = np.asarray(err["half_trend"]) - np.asarray(err["radar_bias_corrected"])
    rng = np.random.default_rng(0)
    boots = [float(np.mean(rng.choice(d, len(d)))) for _ in range(2000)] if len(d) else [0.0]
    res = {"cases": len(rows), "radar_window": f"{WINDOW[0]} to {WINDOW[1]}",
           "mae_m": {k: round(float(np.mean(v)), 1) for k, v in err.items() if v},
           "gain_radar_vs_half_trend_m": round(float(d.mean()), 1) if len(d) else None,
           "gain_95ci_m": [round(float(np.percentile(boots, 2.5)), 1), round(float(np.percentile(boots, 97.5)), 1)],
           "per_year": per_year, "radar_meta": meta}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / summary_name).write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in res.items() if k not in ("per_year", "radar_meta")}, indent=1))
    L = ["# In-season radar update for the erosion forecast", "",
         "*Generated by `scripts/erosion_radar_nowcast.py`.* For December of year Y: half-trend and no-change from December Y-1 "
         f"(what the app does now) vs the bankline mapped on a Sentinel-1 radar composite from {WINDOW[0]} to {WINDOW[1]} of year Y "
         "(a 1–2 month lead), bias-corrected leave-one-year-out.", "",
         f"| Forecast | Mean absolute error ({res['cases']} cases) |", "|---|---|"]
    for k, v in res["mae_m"].items():
        L.append(f"| {k.replace('_', ' ')} | {v} m |")
    L += ["", f"Gain of the radar update over half-trend: {res['gain_radar_vs_half_trend_m']} m "
          f"(95% CI {res['gain_95ci_m'][0]} to {res['gain_95ci_m'][1]}).", "",
          "| Site | Year | Transects | Half-trend | No change | Radar (raw) | Radar (corrected) | Blend (alpha) |", "|---|---|---|---|---|---|---|---|"]
    for r in per_year:
        L.append(f"| {r['pilot']} | {r['year']} | {r['transects']} | {r['mae_half_trend_m']} m | {r['mae_no_change_m']} m | "
                 f"{r['mae_radar_raw_m']} m | {r['mae_radar_bias_corrected_m']} m | {r['mae_blend_m']} m ({r['alpha']}) |")
    REPORT.write_text("\n".join(L) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
