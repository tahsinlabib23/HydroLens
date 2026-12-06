"""Does pooling a transect's migration rate with its neighbours beat the app's half-trend?

Same windows, transects, masks and no-look-ahead rules as scripts/backtest_jamuna_long.py.
For each forecast (issue year Y-1 -> target Y) every transect's own 5-year median rate is
computed from history only; then:

  half_trend        last + 0.5 x own rate                      (the app today)
  pooled_k{K}       last + 0.5 x median(own + K neighbours each side, same reach)
  shrink_k{K}_w{W}  last + 0.5 x (W x own + (1-W) x pooled)
  pooled_full_k{K}  last + F x pooled, with F chosen leave-one-window-out (no tuning on the test window)

Variant choice is also done leave-one-window-out, so the reported "selected" score is honest.
Outputs .data/research/erosion_pooling/summary.json and docs/guides/erosion-pooling-backtest.md.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import settings  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402

OUT_DIR = settings.DATA_DIR / "research" / "erosion_pooling"
REPORT_MD = ROOT / "docs" / "guides" / "erosion-pooling-backtest.md"
KS = (1, 2, 3, 5)
WS = (0.25, 0.5, 0.75)
FACTORS = (0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.0)


def collect(pilot: str, in_dir: Path, windows, transpose: bool = False) -> list[dict[str, Any]]:
    by_year = dict(bjl.read_scenes(in_dir, pilot))
    masks, pixel_m = {}, None
    for y, s in by_year.items():
        with rasterio.open(s.path) as src:
            masks[y] = src.read(1).T.copy() if transpose else src.read(1)  # transpose: east-west rivers
            pixel_m = src.transform.a
    cases: list[dict[str, Any]] = []
    for w_idx, (seed_year, first, last) in enumerate(windows):
        if seed_year not in masks:
            continue
        transects = sorted(seed_transects(masks[seed_year], pixel_m, pixel_m), key=lambda t: (t.reach, t.row))
        pos: dict[str, dict[int, float]] = {t.id: {} for t in transects}
        for y in sorted(masks):
            if y < seed_year - bjl.TRAIN_YEARS or y > last:
                continue
            for t in transects:
                _, p = measure(masks[y], t, pixel_m)
                if p is not None:
                    pos[t.id][y] = p
        for target in range(first, last + 1):
            issue = target - 1
            if target not in masks or issue not in masks:
                continue
            rates: dict[str, float] = {}
            for t in transects:
                if issue not in pos[t.id]:
                    continue
                hist = [(by_year[y].observed_on, pos[t.id][y]) for y in sorted(pos[t.id]) if issue - bjl.TRAIN_YEARS < y <= issue]
                r = bjl._median_rate(hist)
                if r is not None:
                    rates[t.id] = r
            lead = (date(target, 12, 15) - by_year[issue].observed_on).days / DAYS_PER_YEAR
            for reach in {t.reach for t in transects}:
                line = [t for t in transects if t.reach == reach]
                for i, t in enumerate(line):
                    if t.id not in rates or target not in pos[t.id]:
                        continue
                    case = {"pilot": pilot, "window": w_idx, "transect": t.id, "target_year": target,
                            "observed_m": pos[t.id][target], "last_m": pos[t.id][issue], "lead": lead,
                            "own_rate": rates[t.id]}
                    for k in KS:
                        neigh = [rates[u.id] for u in line[max(0, i - k): i + k + 1] if u.id in rates]
                        case[f"pooled_rate_k{k}"] = float(np.median(neigh))
                    cases.append(case)
    return cases


def predictions(c: dict[str, Any]) -> dict[str, float]:
    out = {"no_change": c["last_m"], "half_trend": c["last_m"] + 0.5 * c["own_rate"] * c["lead"]}
    for k in KS:
        pr = c[f"pooled_rate_k{k}"]
        out[f"pooled_k{k}"] = c["last_m"] + 0.5 * pr * c["lead"]
        for w in WS:
            out[f"shrink_k{k}_w{w}"] = c["last_m"] + 0.5 * (w * c["own_rate"] + (1 - w) * pr) * c["lead"]
        for f in FACTORS:
            out[f"pooled_k{k}_f{f}"] = c["last_m"] + f * pr * c["lead"]
    return out


def mae(cases, key) -> float:
    return float(np.mean([abs(c["pred"][key] - c["observed_m"]) for c in cases]))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--in-dir", type=Path, default=bjl.IN_DIR)
    ap.add_argument("--pilots", default=",".join(bjl.PILOTS))
    ap.add_argument("--tag", default="jamuna")
    ap.add_argument("--transpose", default="", help="Comma list of pilots whose masks are transposed (east-west rivers).")
    args = ap.parse_args()
    cases: list[dict[str, Any]] = []
    for pilot in [p for p in args.pilots.split(",") if p]:
        got = collect(pilot, args.in_dir, bjl.WINDOWS, transpose=pilot in args.transpose.split(","))
        print(f"{pilot}: {len(got)} cases", flush=True)
        cases += got
    if not cases:
        raise SystemExit("no cases")
    for c in cases:
        c["pred"] = predictions(c)
    keys = list(cases[0]["pred"])
    overall = {k: round(mae(cases, k), 1) for k in keys}
    # honest selection: choose the variant on the other windows (and pilots' same windows), test on the held-out one
    windows = sorted({c["window"] for c in cases})
    chosen, held = [], []
    candidates = [k for k in keys if k != "no_change"]
    for w in windows:
        train = [c for c in cases if c["window"] != w]
        test = [c for c in cases if c["window"] == w]
        if not train or not test:
            continue
        best = min(candidates, key=lambda k: mae(train, k))
        chosen.append({"held_out_window": w, "chosen": best, "n_test": len(test),
                       "chosen_mae": round(mae(test, best), 1), "half_trend_mae": round(mae(test, "half_trend"), 1),
                       "no_change_mae": round(mae(test, "no_change"), 1)})
        held += [(c, best) for c in test]
    sel_mae = float(np.mean([abs(c["pred"][k] - c["observed_m"]) for c, k in held]))
    ht_mae = float(np.mean([abs(c["pred"]["half_trend"] - c["observed_m"]) for c, _ in held]))
    nc_mae = float(np.mean([abs(c["pred"]["no_change"] - c["observed_m"]) for c, _ in held]))
    # paired bootstrap of the improvement over half-trend
    rng = np.random.default_rng(0)
    diff = np.asarray([abs(c["pred"]["half_trend"] - c["observed_m"]) - abs(c["pred"][k] - c["observed_m"]) for c, k in held])
    boots = [float(np.mean(rng.choice(diff, size=len(diff)))) for _ in range(2000)]
    summary = {
        "tag": args.tag, "cases": len(cases),
        "top_variants_in_sample": dict(sorted(overall.items(), key=lambda kv: kv[1])[:10]),
        "baselines_in_sample": {k: overall[k] for k in ("no_change", "half_trend")},
        "leave_one_window_out": chosen,
        "honest": {"selected_mae_m": round(sel_mae, 1), "half_trend_mae_m": round(ht_mae, 1), "no_change_mae_m": round(nc_mae, 1),
                   "gain_vs_half_trend_m": round(ht_mae - sel_mae, 2),
                   "gain_95ci_m": [round(float(np.percentile(boots, 2.5)), 2), round(float(np.percentile(boots, 97.5)), 2)]},
    }
    out = OUT_DIR / args.tag
    out.mkdir(parents=True, exist_ok=True)
    (out / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
