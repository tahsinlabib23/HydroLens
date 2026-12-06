"""Do bigger monsoon floods move the Jamuna banks further? And would knowing the flood improve the forecast?

Two tests at the Jamuna pilots (Sariakandi, Kazipur), 1998-2024:
  1. Year level: yearly bank movement on every transect (post-monsoon mask of year Y minus year Y-1,
     same transects and masks as scripts/backtest_jamuna_long.py), summarised per year, against that
     monsoon's GloFAS peak discharge over the site's 2-year flood (RP2, leave-one-year-out) and the
     number of days above 0.8 x RP2. Spearman rank correlation per pilot.
  2. Forecast level: on the long backtest's independent cases, replace the fixed half-trend (0.5 x the
     recent rate) with a multiplier that depends on the flood, fitted leave-one-year-out:
     forecast = last edge + (a + b * log(peak / RP2)) * rate * lead. Compared by mean absolute error.
     This is an in-season update: the peak is known by September, the bankline is measured in December.

Writes .data/research/erosion_flood_driver/summary.json and docs/guides/erosion-flood-driver.md.
"""
from __future__ import annotations

import csv
import json
import math
import sys
from pathlib import Path

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import measure, seed_transects  # noqa: E402

RAW = settings.DATA_DIR / "research" / "flood_daily" / "raw"
CASES = settings.DATA_DIR / "research" / "jamuna_long_backtest" / "cases.csv"
OUT = settings.DATA_DIR / "research" / "erosion_flood_driver" / "summary.json"
REPORT = ROOT / "docs" / "guides" / "erosion-flood-driver.md"
GLOFAS = {"sariakandi": "sariakandi", "kazipur": "kazipur"}
YEARS = range(1998, 2025)


def flood_stats(name: str) -> dict[int, dict[str, float]]:
    q = {k: float(v) for k, v in json.loads((RAW / f"glofas_{name}.json").read_text(encoding="utf-8")).items() if v is not None}
    by_year: dict[int, list[tuple[str, float]]] = {}
    for d, v in q.items():
        by_year.setdefault(int(d[:4]), []).append((d, v))
    ann_max = {y: max(v for _, v in vals) for y, vals in by_year.items() if len(vals) >= 300}
    out = {}
    for y in ann_max:
        rp2 = float(np.median([m for yy, m in ann_max.items() if yy != y]))
        season = [v for d, v in by_year[y] if f"{y}-06-01" <= d <= f"{y}-10-31"]
        out[y] = {"peak_over_rp2": ann_max[y] / rp2, "days_above_0p8_rp2": int(sum(v >= 0.8 * rp2 for v in season)),
                  "monsoon_volume_over_median": float(np.sum(season))}
    med = float(np.median([s["monsoon_volume_over_median"] for s in out.values()]))
    for s in out.values():
        s["monsoon_volume_over_median"] /= med
    return out


def spearman(a, b) -> float | None:
    a, b = np.asarray(a, float), np.asarray(b, float)
    ok = np.isfinite(a) & np.isfinite(b)
    if ok.sum() < 6:
        return None
    ra, rb = np.argsort(np.argsort(a[ok])), np.argsort(np.argsort(b[ok]))
    return round(float(np.corrcoef(ra, rb)[0, 1]), 2)


def yearly_movement(pilot: str) -> dict[int, dict[str, float]]:
    """Per year: median |move|, median signed move (+ = landward / erosion) and share of transects moving > 30 m."""
    scenes = dict(bjl.read_scenes(bjl.IN_DIR, pilot))
    masks, pixel_m = {}, None
    for y, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            masks[y] = src.read(1)
            pixel_m = src.transform.a
    moves: dict[int, list[float]] = {}
    for seed, _, last in bjl.WINDOWS:
        if seed not in masks:
            continue
        transects = seed_transects(masks[seed], pixel_m, pixel_m)
        for y in range(seed + 1, last + 1):
            if y not in masks or y - 1 not in masks:
                continue
            for t in transects:
                _, p0 = measure(masks[y - 1], t, pixel_m)
                _, p1 = measure(masks[y], t, pixel_m)
                if p0 is not None and p1 is not None:
                    moves.setdefault(y, []).append(p1 - p0)
    return {y: {"n": len(m), "median_abs_m": float(np.median(np.abs(m))), "median_signed_m": float(np.median(m)),
                "share_over_30m": float(np.mean(np.abs(m) > 30))} for y, m in moves.items() if len(m) >= 10}


def forecast_test(floods: dict[str, dict[int, dict[str, float]]]) -> dict:
    rows = [r for r in csv.DictReader(CASES.open(encoding="utf-8"))]
    cases = []
    for r in rows:
        y, f = int(r["target_year"]), floods.get(r["pilot"], {}).get(int(r["target_year"]))
        if f is None:
            continue
        cases.append({"year": y, "obs": float(r["observed_m"]), "last": float(r["no_change_m"]),
                      "step": float(r["rate_m_yr"]) * float(r["lead_years"]), "half": float(r["half_trend_m"]),
                      "x": math.log(f["peak_over_rp2"])})
    years = sorted({c["year"] for c in cases})
    grid_a, grid_b = np.round(np.arange(0.0, 1.21, 0.05), 2), np.round(np.arange(-2.0, 2.01, 0.1), 2)
    err_half, err_flood, err_const, picks = [], [], [], []
    for y in years:
        train = [c for c in cases if c["year"] != y]
        test = [c for c in cases if c["year"] == y]
        def mae(a, b, cs):
            return float(np.mean([abs(c["obs"] - (c["last"] + (a + b * c["x"]) * c["step"])) for c in cs]))
        a_c = min(grid_a, key=lambda a: mae(a, 0.0, train))
        a_f, b_f = min(((a, b) for a in grid_a for b in grid_b), key=lambda ab: mae(ab[0], ab[1], train))
        picks.append({"year": y, "const_multiplier": float(a_c), "flood_a": float(a_f), "flood_b": float(b_f)})
        for c in test:
            err_half.append(abs(c["obs"] - c["half"]))
            err_const.append(abs(c["obs"] - (c["last"] + a_c * c["step"])))
            err_flood.append(abs(c["obs"] - (c["last"] + (a_f + b_f * c["x"]) * c["step"])))
    d = np.asarray(err_half) - np.asarray(err_flood)
    rng = np.random.default_rng(0)
    boots = [float(np.mean(rng.choice(d, len(d)))) for _ in range(2000)]
    return {"cases": len(cases), "years": len(years),
            "mae_half_trend_m": round(float(np.mean(err_half)), 1), "mae_refit_constant_m": round(float(np.mean(err_const)), 1),
            "mae_flood_multiplier_m": round(float(np.mean(err_flood)), 1),
            "gain_vs_half_trend_m": round(float(d.mean()), 2),
            "gain_95ci_m": [round(float(np.percentile(boots, 2.5)), 2), round(float(np.percentile(boots, 97.5)), 2)],
            "flood_slope_b_range": [min(p["flood_b"] for p in picks), max(p["flood_b"] for p in picks)],
            "loyo_fits": picks}


def main() -> None:
    floods = {p: flood_stats(n) for p, n in GLOFAS.items()}
    res: dict = {"year_level": {}}
    for pilot in GLOFAS:
        mv = yearly_movement(pilot)
        yrs = [y for y in YEARS if y in mv and y in floods[pilot]]
        series = [{"year": y, **mv[y], **floods[pilot][y]} for y in yrs]
        corr = {}
        for m in ("median_abs_m", "share_over_30m", "median_signed_m"):
            for f in ("peak_over_rp2", "days_above_0p8_rp2", "monsoon_volume_over_median"):
                corr[f"{m}~{f}"] = spearman([s[m] for s in series], [s[f] for s in series])
        res["year_level"][pilot] = {"years": len(series), "spearman": corr, "series": series}
        print(pilot, len(series), "years", json.dumps(corr), flush=True)
    res["forecast_test"] = forecast_test(floods)
    print(json.dumps({k: v for k, v in res["forecast_test"].items() if k != "loyo_fits"}), flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    ft = res["forecast_test"]
    L = ["# Do bigger floods move the Jamuna banks further?", "",
         "*Generated by `scripts/erosion_flood_driver.py`.* Yearly bank movement at Sariakandi and Kazipur (same masks and "
         "transects as the long backtest) against GloFAS monsoon flood size at each site, 1998–2024.", "",
         "## 1. Year by year", "",
         "Spearman rank correlation across years between bank movement and flood size:", "",
         "| Site | Years | Median movement ~ peak/RP2 | ~ days above 0.8×RP2 | ~ monsoon volume | Share moving >30 m ~ peak/RP2 | ~ days above 0.8×RP2 |",
         "|---|---|---|---|---|---|---|"]
    for pilot, v in res["year_level"].items():
        c = v["spearman"]
        L.append(f"| {pilot} | {v['years']} | {c['median_abs_m~peak_over_rp2']} | {c['median_abs_m~days_above_0p8_rp2']} | "
                 f"{c['median_abs_m~monsoon_volume_over_median']} | {c['share_over_30m~peak_over_rp2']} | {c['share_over_30m~days_above_0p8_rp2']} |")
    L += ["", "## 2. Would knowing the flood improve the forecast?", "",
          f"On {ft['cases']} independent backtest cases ({ft['years']} target years), fitted leave-one-year-out:", "",
          "| Forecast | Mean absolute error |", "|---|---|",
          f"| Half-trend (the app today) | {ft['mae_half_trend_m']} m |",
          f"| Refitted constant multiplier | {ft['mae_refit_constant_m']} m |",
          f"| Flood-dependent multiplier | {ft['mae_flood_multiplier_m']} m |", "",
          f"Gain from the flood term over half-trend: {ft['gain_vs_half_trend_m']} m (95% CI {ft['gain_95ci_m'][0]} to {ft['gain_95ci_m'][1]}). "
          f"Fitted flood slope across held-out years: {ft['flood_slope_b_range'][0]} to {ft['flood_slope_b_range'][1]}.", ""]
    REPORT.write_text("\n".join(L), encoding="utf-8")


if __name__ == "__main__":
    main()
