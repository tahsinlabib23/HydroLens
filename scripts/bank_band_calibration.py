"""Are the app's bank-forecast bands honest on every river? Also saves a case table for risk-score tests.

For each reach and backtest window (same seeding, scenes, flicker QA and no-look-ahead rules as
backtest_jamuna_long), every transect is forecast one season ahead exactly as the app does it:
the last 15 years of edges up to the issue year, the river's method (half-trend or no change),
the same sigma (own walk-forward RMSE, or robust year-move spread for no change), the same band
multipliers (BAND_Z90 / BAND_Z50) and any per-river floor. Then we count how often the observed
next edge fell inside the 50 % / 90 % bands, and how well the app's "P(retreat > 50 m)" matched reality.

Outputs .data/research/bank_bands/cases.json (one row per case, with history features) and summary.json.
"""
from __future__ import annotations

import argparse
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

from canalwatchai import bank_forecast as bf, settings  # noqa: E402
from backtest_jamuna_banklines import measure, seed_transects  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import build_river_erosion_masks as brm  # noqa: E402

OUT = settings.DATA_DIR / "research" / "bank_bands"
JL = settings.DATA_DIR / "reference" / "jamuna_long_masks"
RL = settings.DATA_DIR / "reference" / "river_long_masks"
HISTORY_YEARS = 15

# (reach, mask root, river group, app method). Non-app reaches use their river's method.
REACHES = [
    ("sariakandi", JL, "jamuna", "half_trend"), ("kazipur", JL, "jamuna", "half_trend"),
    ("jamuna_sirajganj_hotspots", RL, "jamuna", "half_trend"), ("jamuna_chilmari", RL, "jamuna", "half_trend"),
    ("jamuna_gaibandha", RL, "jamuna", "half_trend"), ("jamuna_bahadurabad", RL, "jamuna", "half_trend"),
    ("jamuna_chouhali", RL, "jamuna", "half_trend"), ("jamuna_bera", RL, "jamuna", "half_trend"),
    ("chandpur_meghna", RL, "meghna", "half_trend"), ("haimchar_meghna", RL, "meghna", "half_trend"),
    ("meghna_char_bhairabi", RL, "meghna", "half_trend"), ("meghna_bhola_east", RL, "meghna", "half_trend"),
    ("padma_23p62_90p04", RL, "padma", "no_change"), ("padma_rajbari", RL, "padma", "no_change"),
    ("padma_munshiganj", RL, "padma", "no_change"), ("padma_shariatpur", RL, "padma", "no_change"),
    ("padma_rajshahi", RL, "padma", "no_change"),  # added after the fits (independent check: padma-rajshahi.md)
    # Ganges between Kushtia and Pabna, added after the fits for the CEGIS 2026 sites (ganges-kushtia-pabna.md)
    ("ganges_hardinge", RL, "padma", "no_change"), ("ganges_pabna", RL, "padma", "no_change"),
    ("teesta_dalia", RL, "teesta", "no_change"),
]


def app_sigma(t: np.ndarray, y: np.ndarray, method: str, floor_m: float | None) -> float:
    """Mirror of bank_forecast.forecast_transect's sigma_eff (annual post-monsoon series)."""
    _, _, sigma_legacy, _ = bf._ensemble_predict(t, y, np.array([t[-1]]), seasonal=False, half_life=4.0)
    bt = bf._half_trend_backtest(t, y)
    sigma = float(bt["rmse_m"]) if bt.get("rmse_m") else max(float(sigma_legacy), 15.0)
    if method == "no_change":
        steps = [abs(b - a) for (ta, a), (tb, b) in zip(zip(t, y), zip(t[1:], y[1:])) if 0.6 <= tb - ta <= 1.6]
        if len(steps) >= 3:
            sigma = max(15.0, 1.4826 * float(np.median(steps)))
    sigma = max(sigma, 15.0)
    if floor_m:
        sigma = max(sigma, floor_m / bf.BAND_Z90)
    return sigma


def collect(reach: str, root: Path, group: str, method: str) -> list[dict]:
    transpose = bool(brm.SITES.get(reach, {}).get("transpose"))
    floor = settings.REGIONS.get(reach, {}).get("bank_band_floor_m")
    scenes = dict(bjl.read_scenes(root, reach))
    masks, px = {}, None
    for yr, sc in scenes.items():
        with rasterio.open(sc.path) as src:
            masks[yr] = src.read(1).T.copy() if transpose else src.read(1)
            px = src.transform.a
    rows = []
    for w, (seed, first, last) in enumerate(bjl.WINDOWS):
        if seed not in masks:
            continue
        for tr in seed_transects(masks[seed], px, px):
            pos = {}
            for yr in sorted(masks):
                if seed - HISTORY_YEARS <= yr <= last:
                    _, v = measure(masks[yr], tr, px)
                    if v is not None:
                        pos[yr] = v
            for target in range(first, last + 1):
                issue = target - 1
                if target not in pos or issue not in pos:
                    continue
                hist = [yr for yr in sorted(pos) if issue - HISTORY_YEARS < yr <= issue]
                if len(hist) < 4:  # the app needs at least 4 edges
                    continue
                t = np.array([scenes[yr].observed_on.year + (scenes[yr].observed_on.timetuple().tm_yday - 0.5) / 365.25
                              for yr in hist])
                y = np.array([pos[yr] for yr in hist], dtype=float)
                rate, _ = bf._recent_median_rate(t, y)
                lead = max(0.25, (scenes[target].observed_on - scenes[issue].observed_on).days / 365.25)
                central = y[-1] + (bf.HALF_TREND_FACTOR * rate * lead if method == "half_trend" else 0.0)
                sigma = app_sigma(t, y, method, floor) * math.sqrt(lead)
                obs = pos[target]
                delta = central - y[-1]
                moves = np.diff(y[-4:]) if len(y) >= 2 else np.array([])
                risk = bf._recent_max_retreat_risk(t, y)
                rows.append({
                    "reach": reach, "group": group, "method": method, "window": w, "transect": tr.id,
                    "issue": issue, "target": target, "last_m": float(y[-1]), "obs_m": float(obs),
                    "central_m": float(central), "sigma_m": float(sigma),
                    "in50": abs(obs - central) <= bf.BAND_Z50 * sigma,
                    "in90": abs(obs - central) <= bf.BAND_Z90 * sigma,
                    "p_gt50": float(1.0 - bf._norm_cdf((50.0 - delta) / max(sigma, 1.0))),
                    "retreat_gt50": bool(obs - y[-1] > 50.0),
                    "own_rate": float(rate), "max3_m": risk.get("max_3yr_retreat_m"),
                    "last_move_m": float(moves[-1]) if moves.size else 0.0,
                    "mean_abs_move_m": float(np.mean(np.abs(np.diff(y)))) if len(y) >= 2 else 0.0,
                    "n_hist": len(hist),
                })
    return rows


def summarise(rows: list[dict]) -> dict:
    if not rows:
        return {"cases": 0}
    p = np.array([r["p_gt50"] for r in rows]); o = np.array([r["retreat_gt50"] for r in rows], float)
    resid = np.array([abs(r["obs_m"] - r["central_m"]) for r in rows])
    sig = np.array([r["sigma_m"] for r in rows])
    # smallest floor on the 90 % half-width that gives 90 % coverage
    need = None
    for f in range(0, 301, 5):
        if np.mean(resid <= np.maximum(bf.BAND_Z90 * sig, f)) >= 0.90:
            need = f
            break
    return {"cases": len(rows), "transects": len({(r["reach"], r["window"], r["transect"]) for r in rows}),
            "cover50_pct": round(100 * np.mean([r["in50"] for r in rows]), 1),
            "cover90_pct": round(100 * np.mean([r["in90"] for r in rows]), 1),
            "median_half90_m": round(float(np.median(bf.BAND_Z90 * sig)), 1),
            "floor_for_90pct_m": need,
            "retreat_gt50_rate_pct": round(100 * o.mean(), 1),
            "mean_p_gt50_pct": round(100 * p.mean(), 1),
            "brier_p_gt50": round(float(np.mean((p - o) ** 2)), 4),
            "brier_climatology": round(float(np.mean((o.mean() - o) ** 2)), 4)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reuse", action="store_true", help="Re-summarise the saved case table.")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    if args.reuse:
        rows = json.loads((OUT / "cases.json").read_text(encoding="utf-8"))
    else:
        rows = []
        for reach, root, group, method in REACHES:
            if not (root / f"{reach}.json").is_file():
                print(f"skip {reach}: no masks", flush=True)
                continue
            got = collect(reach, root, group, method)
            print(f"{reach}: {len(got)} cases", flush=True)
            rows += got
        (OUT / "cases.json").write_text(json.dumps(rows, default=lambda o: o.item()), encoding="utf-8")
    summary = {"by_group": {g: summarise([r for r in rows if r["group"] == g]) for g in sorted({r["group"] for r in rows})},
               "by_reach": {re: summarise([r for r in rows if r["reach"] == re]) for re in sorted({r["reach"] for r in rows})},
               "all": summarise(rows)}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    for k, v in summary["by_group"].items():
        print(k, v)
    print("all", summary["all"])


if __name__ == "__main__":
    main()
