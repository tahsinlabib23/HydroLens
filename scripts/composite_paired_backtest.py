"""Paired test: does building the erosion forecast from dry-season composites, instead of single December images,
predict next year's bank better? Same transects (seeded on the single-image mask of each decade window), same
target years; both forecasts scored against the composite bank (the less noisy reference), and also against the
single-image bank. Writes .data/research/composite_masks/paired.json.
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

from canalwatchai import settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
from backtest_jamuna_banklines import DAYS_PER_YEAR, measure, seed_transects  # noqa: E402

WINDOWS = ((1992, 1993, 2002), (2002, 2003, 2012), (2012, 2013, 2025))
OUT = settings.DATA_DIR / "research" / "composite_masks" / "paired.json"
SUFFIX = "_seasonal"


def load(region: str):
    sc = dict(bjl.read_scenes(bjl.IN_DIR, region))
    masks, px = {}, None
    for y, s in sc.items():
        with rasterio.open(s.path) as src:
            masks[y] = src.read(1); px = src.transform.a
    return sc, masks, px


def forecast(pos: dict[int, float], dates: dict[int, date], issue: int, target: int) -> tuple[float, float] | None:
    hist = [(dates[y], pos[y]) for y in sorted(pos) if issue - bjl.TRAIN_YEARS < y <= issue]
    if not hist or hist[-1][0] != dates[issue]:
        return None
    rate = bjl._median_rate(hist)
    if rate is None:
        return None
    lead = (date(target, 12, 15) - dates[issue]).days / DAYS_PER_YEAR
    return hist[-1][1], hist[-1][1] + 0.5 * rate * lead


def main() -> None:
    import argparse
    global SUFFIX, OUT
    ap = argparse.ArgumentParser()
    ap.add_argument("--suffix", default="_seasonal")
    SUFFIX = ap.parse_args().suffix
    if SUFFIX != "_seasonal":
        OUT = OUT.with_name(f"paired{SUFFIX}.json")
    rows = []
    for pilot in bjl.PILOTS:
        s_sc, s_m, px = load(pilot)
        c_sc, c_m, _ = load(f"{pilot}{SUFFIX}")
        s_dates = {y: s.observed_on for y, s in s_sc.items()}
        c_dates = {y: s.observed_on for y, s in c_sc.items()}
        for w, (seed, first, last) in enumerate(WINDOWS):
            if seed not in s_m:
                continue
            for t in seed_transects(s_m[seed], px, px):
                ps = {y: p for y in s_m if seed - bjl.TRAIN_YEARS <= y <= last for _, p in [measure(s_m[y], t, px)] if p is not None}
                pc = {y: p for y in c_m if seed - bjl.TRAIN_YEARS <= y <= last for _, p in [measure(c_m[y], t, px)] if p is not None}
                for target in range(first, last + 1):
                    issue = target - 1
                    if not all(k in d for d in (ps, pc) for k in (issue, target)):
                        continue
                    fs, fc = forecast(ps, s_dates, issue, target), forecast(pc, c_dates, issue, target)
                    if fs is None or fc is None:
                        continue
                    rows.append({"pilot": pilot, "window": w, "target": target, "truth_c": pc[target], "truth_s": ps[target],
                                 "half_s": fs[1], "nochange_s": fs[0], "half_c": fc[1], "nochange_c": fc[0]})
    def mae(key, truth, sel=None):
        rs = [r for r in rows if sel is None or sel(r)]
        return round(float(np.mean([abs(r[truth] - r[key]) for r in rs])), 1) if rs else None
    res = {"cases": len(rows)}
    for truth in ("truth_c", "truth_s"):
        res[f"vs_{truth}"] = {k: mae(k, truth) for k in ("half_s", "nochange_s", "half_c", "nochange_c")}
        for w in range(3):
            res[f"vs_{truth}"][f"window{w}"] = {k: mae(k, truth, lambda r, w=w: r["window"] == w) for k in ("half_s", "half_c", "nochange_c")}
    d = np.array([abs(r["truth_c"] - r["half_s"]) - abs(r["truth_c"] - r["half_c"]) for r in rows])
    rng = np.random.default_rng(0); b = [float(np.mean(rng.choice(d, len(d)))) for _ in range(2000)]
    res["gain_composite_input_vs_single_m"] = round(float(d.mean()), 1)
    res["gain_95ci_m"] = [round(float(np.percentile(b, 2.5)), 1), round(float(np.percentile(b, 97.5)), 1)]
    d2 = np.array([abs(r["truth_c"] - r["nochange_c"]) - abs(r["truth_c"] - r["half_c"]) for r in rows])
    b2 = [float(np.mean(rng.choice(d2, len(d2)))) for _ in range(2000)]
    res["half_vs_nochange_on_composites_m"] = round(float(d2.mean()), 1)
    res["half_vs_nochange_95ci_m"] = [round(float(np.percentile(b2, 2.5)), 1), round(float(np.percentile(b2, 97.5)), 1)]
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
