"""How stable are the FFWC danger-level fractions (DL discharge as a multiple of RP2)?

Each station's fraction was fitted on only 4-12 years. This script:
  1. bootstraps years per station to get a 90% interval for each fraction;
  2. fits one shared Jamuna fraction on Bahadurabad + Sariakandi + Kazipur together (21 station-years,
     near-identical RP2 on the same reach) and scores it with leave-one-year-out (a held-out year is
     removed at all three stations), against per-station fractions scored the same way.

Writes .data/research/ffwc_danger/robustness.json. Run after scripts/evaluate_ffwc_danger_levels.py.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import evaluate_ffwc_danger_levels as ev  # noqa: E402

MULTS = np.round(np.arange(0.50, 1.61, 0.02), 2)
JAMUNA = ("Bahadurabad", "Sariakandi", "Kazipur")
DEPLOYED = ("Bahadurabad", "Sariakandi", "Kazipur", "Goalundo")
OUT = ev.OUT_DIR / "robustness.json"


def station_cases(rows):
    cases = {}
    for key in DEPLOYED:
        q = ev._load_q(ev.STATIONS[key])
        cs = []
        for r in rows:
            if r["station"] != key:
                continue
            season = ev._season_days(q, r["year"])
            if len(season) > 150:
                cs.append({"year": r["year"], "season": season, "rp2": ev._rp2_loyo(q, r["year"]), "obs": r["days_above_dl"]})
        cases[key] = cs
    return cases


def err(case, mu: float) -> int:
    return abs(int((case["season"] >= mu * case["rp2"]).sum()) - case["obs"])


def fit(cs) -> float:
    return float(min(MULTS, key=lambda mu: np.mean([err(c, mu) for c in cs])))


def main() -> None:
    rows = ev.parse_reports()
    cases = station_cases(rows)
    rng = np.random.default_rng(0)
    res: dict = {"stations": {}}
    for key, cs in cases.items():
        boots = [fit([cs[i] for i in rng.integers(0, len(cs), len(cs))]) for _ in range(500)]
        res["stations"][key] = {"years": len(cs), "fraction": fit(cs),
                                "fraction_90ci": [float(np.percentile(boots, 5)), float(np.percentile(boots, 95))]}
    jam = [c | {"station": k} for k in JAMUNA for c in cases[k]]
    years = sorted({c["year"] for c in jam})
    per_err, pool_err, pool_fracs = [], [], []
    for y in years:
        test = [c for c in jam if c["year"] == y]
        pooled_mu = fit([c for c in jam if c["year"] != y])
        pool_fracs.append(pooled_mu)
        for c in test:
            own = fit([o for o in cases[c["station"]] if o["year"] != y])
            per_err.append(err(c, own))
            pool_err.append(err(c, pooled_mu))
    boots = [fit([jam[i] for i in rng.integers(0, len(jam), len(jam))]) for _ in range(500)]
    d = np.asarray(per_err, float) - np.asarray(pool_err, float)
    dboot = [float(np.mean(rng.choice(d, len(d)))) for _ in range(2000)]
    res["jamuna_pooled"] = {
        "station_years": len(jam), "fraction": fit(jam),
        "fraction_90ci": [float(np.percentile(boots, 5)), float(np.percentile(boots, 95))],
        "loyo_fraction_range": [min(pool_fracs), max(pool_fracs)],
        "loyo_days_mae_per_station": round(float(np.mean(per_err)), 2),
        "loyo_days_mae_pooled": round(float(np.mean(pool_err)), 2),
        "pooled_gain_days": round(float(d.mean()), 2),
        "pooled_gain_95ci": [round(float(np.percentile(dboot, 2.5)), 2), round(float(np.percentile(dboot, 97.5)), 2)],
    }
    OUT.write_text(json.dumps(res, indent=1), encoding="utf-8")
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
