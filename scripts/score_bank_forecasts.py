"""Score the frozen bank-strip forecasts once the next season's masks exist.

Each season, scripts/build_bank_risk_strips.py freezes one forecast per automatic transect in
.data/research/bank_forecast_log/issued_<season>.json (never overwritten). When the target season's post-monsoon
mask arrives, the same transect (same grid cells) is measured with the same rule (exactly one clear edge), and:
  - position error of the forecast vs a no-change baseline,
  - whether the edge fell inside the 90 % band,
  - for the risk score: Brier vs the logged rows' own base rate, and calibration in bins.
Hindcast logs (hindcast_<season>.json, from --as-of) are scored the same way, as a pipeline check.

Writes .data/research/bank_forecast_log/scorecard.json and docs/guides/bank-forecast-scorecard.md.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import rasterio

ROOT = Path(__file__).resolve().parents[1]
for p in (ROOT, ROOT / "scripts"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from canalwatchai import bank_shift, settings  # noqa: E402
import backtest_jamuna_long as bjl  # noqa: E402
import bank_band_calibration as bbc  # noqa: E402
import bank_risk_extend as bre  # noqa: E402

LOG_DIR = settings.DATA_DIR / "research" / "bank_forecast_log"
REPORT = ROOT / "docs" / "guides" / "bank-forecast-scorecard.md"
ROOTS = {r: root for r, root, _, _ in bbc.REACHES}


def outcome(row: dict, mask: np.ndarray, px: float) -> float | None:
    n, d, wc = row["n"], row["direction"], row["water_col"]
    idx = wc - d * np.arange(n)
    inside = (idx >= 0) & (idx < mask.shape[1])
    codes = np.zeros(n, dtype=np.uint8)
    codes[inside] = mask[row["row"], idx[inside]]
    dist = np.arange(n, dtype=float) * px
    if row.get("edge_rule") == "outer_v2":   # the rule the row was forecast with (bank_risk_extend.outer_edge)
        status, pos = bre.outer_edge(codes, dist)
        if status == "water_spans_transect":
            return float(dist[-1])               # bank / char gone past the transect's end
    else:
        status, pos = bank_shift._edge_position(codes, dist, water_codes=(2,), observed_codes=(1, 2))
    return float(pos) if status == "measured" and pos is not None else None


def score_log(path: Path) -> dict | None:
    doc = json.loads(path.read_text(encoding="utf-8"))
    rows = doc["forecasts"]
    masks: dict[str, tuple[np.ndarray, float] | None] = {}
    scored = []
    for r in rows:
        site = r["site"]
        if site not in masks:
            masks[site] = None
            root = ROOTS.get(site, settings.DATA_DIR / "reference" / "river_long_masks")
            if (root / f"{site}.json").is_file():
                scenes = dict(bjl.read_scenes(root, site))
                if r["target_season"] in scenes:
                    with rasterio.open(scenes[r["target_season"]].path) as src:
                        a = src.read(1)
                        masks[site] = (a.T.copy() if r["transpose"] else a, src.transform.a)
        if masks[site] is None:
            continue
        obs = outcome(r, *masks[site])
        if obs is None:
            continue
        scored.append({**r, "obs_m": obs})
    res = {"log": path.name, "kind": doc.get("kind"), "issue_season": doc.get("issue_season"),
           "forecasts": len(rows), "scored": len(scored)}
    if not scored:
        res["status"] = "pending" if not any(m is not None for m in masks.values()) else "no_measurable_edges"
        return res
    res["status"] = "scored"
    by = {}
    for grp, sel in [("all", scored)] + [(g, [s for s in scored if s["river"] == g]) for g in sorted({s["river"] for s in scored})]:
        if not sel:
            continue
        obs = np.array([s["obs_m"] for s in sel]); c = np.array([s["central_m"] for s in sel])
        last = np.array([s["last_m"] for s in sel]); h = np.array([s["half90_m"] for s in sel])
        out = {"n": len(sel), "mae_forecast_m": round(float(np.mean(np.abs(obs - c))), 1),
               "mae_no_change_m": round(float(np.mean(np.abs(obs - last))), 1),
               "inside_90_band_pct": round(100 * float(np.mean(np.abs(obs - c) <= h)), 1),
               "retreat_gt50_pct": round(100 * float(np.mean(obs - last > 50)), 1)}
        ps = [(s["p_retreat_gt50"], float(s["obs_m"] - s["last_m"] > 50)) for s in sel if s.get("p_retreat_gt50") is not None]
        if ps:
            pp = np.array([a for a, _ in ps]); oo = np.array([b for _, b in ps])
            out["risk_n"] = len(ps)
            out["brier"] = round(float(np.mean((pp - oo) ** 2)), 4)
            out["brier_base_rate"] = round(float(np.mean((oo.mean() - oo) ** 2)), 4)
            out["mean_predicted_pct"] = round(100 * float(pp.mean()), 1)
        by[grp] = out
    res["by_river"] = by
    return res


def main() -> None:
    logs = sorted(LOG_DIR.glob("issued_*.json")) + sorted(LOG_DIR.glob("hindcast_*.json"))
    results = [r for r in (score_log(p) for p in logs) if r]
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    (LOG_DIR / "scorecard.json").write_text(json.dumps({"generated_utc": datetime.now(timezone.utc).isoformat(),
                                                        "logs": results}, indent=1), encoding="utf-8")
    L = ["# Bank-forecast scorecard (frozen season forecasts)", "",
         "*Written by `scripts/score_bank_forecasts.py`.* Each season the bank-risk strip forecasts are frozen in "
         "`.data/research/bank_forecast_log/issued_<season>.json` and scored here when the next season's masks exist. "
         "Same transects, same edge rule. Hindcasts (`--as-of`) are pipeline checks, not out-of-sample results.", ""]
    for r in results:
        L.append(f"## {r['log']} ({r['kind']}, issued for season {r['issue_season']}): {r['status']}, "
                 f"{r['scored']} of {r['forecasts']} transects measurable")
        if r.get("by_river"):
            L += ["", "| River | n | Forecast MAE | No-change MAE | Inside 90 % band | >50 m retreats | Risk Brier (base rate) |",
                  "|---|---:|---:|---:|---:|---:|---|"]
            for g, o in r["by_river"].items():
                br = f"{o['brier']} ({o['brier_base_rate']})" if "brier" in o else "–"
                L.append(f"| {g} | {o['n']} | {o['mae_forecast_m']} m | {o['mae_no_change_m']} m | "
                         f"{o['inside_90_band_pct']} % | {o['retreat_gt50_pct']} % | {br} |")
        L.append("")
    REPORT.write_text("\n".join(L), encoding="utf-8")
    for r in results:
        print(json.dumps(r))


if __name__ == "__main__":
    main()
