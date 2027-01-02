"""Score logged forecasts against what actually happened, and write a running scorecard.

  python scripts/score_forecast_log.py            score every pending/partial row, then report
  python scripts/score_forecast_log.py --issue    first issue today's forecasts for every
                                                  canal monitoring area (canal fill), so the
                                                  log grows even on days nobody opens the app

Run it once a day (scripts/register_forecast_scoring_task.ps1 sets up Windows Task Scheduler).

Outcomes used (see canalwatchai/forecast_log.py):
  canal_fill  the next year-scale screen (>= 0.75 yr) starting within 60 days of the scan the
              forecast was based on.
  erosion     the satellite water edge on the same transect within +/-45 days (90-day horizon:
              +/-20 days) of the target date.

Writes .data/research/forecast_log/scorecard.json and docs/guides/forecast-log-scorecard.md.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import forecast_log as fl, settings  # noqa: E402
from canalwatchai.database import UNLISTED, engine, init_db, regions, row_dict  # noqa: E402

OUT = settings.DATA_DIR / "research" / "forecast_log"
REPORT_MD = ROOT / "docs" / "guides" / "forecast-log-scorecard.md"


def _region(region_id: str) -> dict[str, Any] | None:
    from sqlalchemy import select
    with engine.connect() as conn:
        row = conn.execute(select(regions).where(regions.c.id == region_id)).first()
    return row_dict(row) if row else None


# ------------------------------------------------------------------ issue
def issue_all() -> int:
    failures = 0
    from sqlalchemy import select

    from canalwatchai import canal_fill_forecast
    with engine.connect() as conn:
        regs = [row_dict(r) for r in conn.execute(select(regions))]
    for r in regs:
        if r.get("aoi_source") in UNLISTED:
            continue
        if r.get("module") == "canalwatch":
            try:
                fc = canal_fill_forecast.forecast_region(r)
                print(f"issue canal {r['id']}: {'logged' if fl.record('canal_fill', r['id'], fc) else 'not available'}", flush=True)
            except Exception as exc:
                failures += 1
                print(f"issue canal {r['id']}: failed {type(exc).__name__}", flush=True)
    return failures


# ------------------------------------------------------------------ canal
@lru_cache(maxsize=None)
def _history_points(region_id: str) -> list[dict[str, Any]] | None:
    """The place's saved checks; worked out once per run, not once per logged day. None: the place is gone."""
    from canalwatchai import canal_fill_forecast
    region = _region(region_id)
    return (canal_fill_forecast.forecast_region(region).get("history_points") or []) if region else None


def score_canal(row: dict[str, Any], today: date) -> tuple[str, dict[str, Any]] | None:
    p = row["payload_json"]
    base = fl.parse_day(p.get("latest_scan_date"))
    if base is None:
        return "unscorable", {"reason": "no scan date stored"}
    if (today - base).days < 270:
        return None
    points = _history_points(row["region_id"])
    if points is None:
        return "unscorable", {"reason": "region no longer exists"}
    for h in points:
        b = fl.parse_day(h.get("before_date"))
        if b and abs((b - base).days) <= 60 and float(h.get("span_years") or 0) >= 0.75:
            span = float(h["span_years"])
            net_loss_yr = (float(h["water_area_before_ha"]) - float(h["water_area_after_ha"])) / span
            projected = (p.get("projected_loss_ha") or {}).get("1_year")
            water = max(float(h["water_area_before_ha"]), 0.5)
            return "scored", {
                "outcome_analysis_id": h.get("analysis_id"), "outcome_dates": [h.get("before_date"), h.get("date")],
                "observed_net_loss_ha_yr": round(net_loss_yr, 3), "projected_loss_ha_1yr": projected,
                "abs_err_ha": round(abs(projected - net_loss_yr), 3) if projected is not None else None,
                "observed_fill_share_pct": round(100.0 * float(h["bare_fill_ha"]) / water, 2) if h.get("bare_fill_ha") is not None else None,
                "fill_prob_pct": p.get("fill_prob_pct"), "risk_tier": p.get("overall_risk_tier"),
            }
    return None  # no outcome screen yet


# ------------------------------------------------------------------ erosion
def _bank_positions(region: dict[str, Any], coords: list[list[float]]) -> list[tuple[int, date, float]]:
    """(source order, day, position): first the yearly masks the forecast itself was anchored to."""
    from canalwatchai import bank_forecast as bf
    sources = []
    long_dir = bf._long_mask_dir(region)
    if long_dir is not None:
        sources.append(bf._sample_multiyr_sentinel2_masks(region["id"], region, coords, mask_dir=long_dir,
                                                          files=bf._calibrated_scene_files(long_dir)))
    if region.get("bank_edge") != "active_belt":  # there the bank is the edge of the sand belt, not of the water
        sources += [bf._sample_multiyr_sentinel2_masks(region["id"], region, coords),
                    bf._sample_recent_analyses_along_transect(region["id"], region, coords)]
    out = []
    for order, pts in enumerate(sources):
        for pt in pts:
            yf = float(pt["year_float"])
            out.append((order, date(int(yf), 1, 1) + timedelta(days=(yf - int(yf)) * 365.25), float(pt["shoreline_position_m"])))
    return out


def score_erosion(row: dict[str, Any], today: date) -> tuple[str, dict[str, Any]] | None:
    p = row["payload_json"]
    period = str(p.get("last_observed_period") or "")
    try:
        y, m = (int(v) for v in period[:7].split("-"))
        origin = date(y, m, 15)
    except ValueError:
        try:
            origin = date(int(period[:4]), 12, 15)
        except ValueError:
            return "unscorable", {"reason": f"cannot read last observation period {period!r}"}
    horizons = p.get("horizons") or []
    targets = {h["horizon"]: origin + timedelta(days=round(float(h["horizon_years"]) * 365.25)) for h in horizons}
    issued = fl.parse_day(row["issued_on"])
    ahead = [h for h in horizons if issued is None or targets[h["horizon"]] > issued]  # a day already past is no forecast
    if not ahead:
        return "unscorable", {"reason": "every target date was before the forecast was made"}
    if all(today < targets[h["horizon"]] - timedelta(days=45) for h in ahead):
        return None
    region = _region(row["region_id"])
    if not region:
        return "unscorable", {"reason": "region no longer exists"}
    coords = p["coordinates"]
    dated = _bank_positions(region, coords)
    # an outcome already measured stays as it was: the saved checks it came from may be gone by the next run
    known = {h["horizon"]: h for h in (row.get("outcome_json") or {}).get("horizons") or [] if h.get("observed_position_m") is not None}
    out, done = [], 0
    for h in ahead:
        if h["horizon"] in known:
            out.append(known[h["horizon"]])
            done += 1
            continue
        t = targets[h["horizon"]]
        tol = 20 if float(h["horizon_years"]) < 0.5 else 45
        near = [(order, abs((d - t).days), pos, d) for order, d, pos in dated if abs((d - t).days) <= tol]
        if not near:
            if today > t + timedelta(days=tol):
                done += 1
                out.append({"horizon": h["horizon"], "target_date": t.isoformat(), "observed": None})
            continue
        _, _, pos, d = min(near)
        lo, hi = h["band_90_m"]
        out.append({"horizon": h["horizon"], "target_date": t.isoformat(), "observed_date": d.isoformat(),
                    "observed_position_m": round(pos, 1), "predicted_position_m": h["predicted_position_m"],
                    "abs_err_m": round(abs(pos - h["predicted_position_m"]), 1),
                    "no_change_abs_err_m": round(abs(pos - float(p["last_observed_position_m"])), 1),
                    "inside_90_band": lo <= pos <= hi})
        done += 1
    if not out:
        return None
    if done < len(ahead):
        return "partial", {"horizons": out}
    if all(h.get("observed_position_m") is None for h in out):
        return "unscorable", {"reason": "no satellite bank reading near any target date", "horizons": out}
    return "scored", {"horizons": out}


# Flood forecasts were removed in Dec 2026: old "flood" rows are left in the log, unscored.
SCORERS = {"canal_fill": score_canal, "erosion": score_erosion}


# ------------------------------------------------------------------ report
def scorecard(all_rows: list[dict[str, Any]]) -> dict[str, Any]:
    card: dict[str, Any] = {"generated_at_utc": datetime.now(timezone.utc).isoformat(),
                            "rows": {m: {s: sum(1 for r in all_rows if r["model"] == m and r["status"] == s)
                                         for s in ("pending", "partial", "scored", "unscorable")} for m in SCORERS}}
    canal = [r["outcome_json"] for r in all_rows if r["model"] == "canal_fill" and r["status"] == "scored"]
    errs = [c["abs_err_ha"] for c in canal if c.get("abs_err_ha") is not None]
    card["canal_fill"] = {"n": len(canal), "mean_abs_err_ha_1yr": round(float(np.mean(errs)), 3) if errs else None}
    ero = [h for r in all_rows if r["model"] == "erosion" and r.get("outcome_json")
           for h in r["outcome_json"].get("horizons") or [] if h.get("observed_position_m") is not None]
    card["erosion"] = {}
    for hz in sorted({h["horizon"] for h in ero}):
        hs = [h for h in ero if h["horizon"] == hz]
        card["erosion"][hz] = {"n": len(hs), "mae_m": round(float(np.mean([h["abs_err_m"] for h in hs])), 1),
                               "no_change_mae_m": round(float(np.mean([h["no_change_abs_err_m"] for h in hs])), 1),
                               "inside_90_band_pct": round(100 * float(np.mean([h["inside_90_band"] for h in hs])), 1)}
    return card


def write_report(card: dict[str, Any]) -> None:
    lines = ["# Forecast log scorecard", "",
             "Written by `scripts/score_forecast_log.py`. This scores forecasts the app actually issued, after the fact.",
             "Unlike the backtests, nothing here could have been tuned on the outcome.", "",
             f"Updated {card['generated_at_utc'][:16].replace('T', ' ')} UTC.", "",
             "| Model | Pending | Partly scored | Scored | Unscorable |", "|---|---|---|---|---|"]
    for m, c in card["rows"].items():
        lines.append(f"| {m} | {c['pending']} | {c['partial']} | {c['scored']} | {c['unscorable']} |")
    lines += ["", "## Canal fill", "", f"Scored forecasts: {card['canal_fill']['n']}. "
              + (f"Mean error of the 1-year water-loss projection: {card['canal_fill']['mean_abs_err_ha_1yr']} ha."
                 if card["canal_fill"]["mean_abs_err_ha_1yr"] is not None else "The error is not known yet.")]
    if card["erosion"]:
        lines += ["", "## Erosion", "", "| Horizon | Cases | Error | No-change error | Inside 90% band |", "|---|---|---|---|---|"]
        for hz, s in card["erosion"].items():
            lines.append(f"| {hz} | {s['n']} | {s['mae_m']} m | {s['no_change_mae_m']} m | {s['inside_90_band_pct']}% |")
    else:
        lines += ["", "## Erosion", "", "No logged erosion forecast has a satellite reading of the bank near its target date yet."]
    lines += ["", "Canal and erosion outcomes take months to a year to arrive, so those sections fill in slowly.", ""]
    REPORT_MD.write_text("\n".join(lines), encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--issue", action="store_true", help="Issue today's forecasts for all monitoring regions first.")
    ap.add_argument("--today", type=date.fromisoformat, default=None, help=argparse.SUPPRESS)
    args = ap.parse_args()
    init_db()
    failures = issue_all() if args.issue else 0
    today = args.today or datetime.now(fl.BANGLADESH_TZ).date()
    for row in fl.rows():
        # rows marked scored without any reading (an old fault) are looked at again
        empty = row["model"] == "erosion" and row["status"] == "scored" and not any(
            h.get("observed_position_m") is not None for h in (row["outcome_json"] or {}).get("horizons") or [])
        if (row["status"] not in ("pending", "partial") and not empty) or row["model"] not in SCORERS:
            continue
        try:
            res = SCORERS[row["model"]](row, today)
        except Exception as exc:
            failures += 1
            print(f"score {row['model']} {row['region_id']} {row['issued_on']}: error {type(exc).__name__}: {exc}", flush=True)
            continue
        if res:
            fl.set_outcome(row["id"], *res)
            print(f"score {row['model']} {row['region_id']} {row['issued_on']}: {res[0]}", flush=True)
    card = scorecard(fl.rows())
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "scorecard.json").write_text(json.dumps(card, indent=1), encoding="utf-8")
    write_report(card)
    print(json.dumps(card["rows"]))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    from canalwatchai.refresh_status import track_run
    with track_run("daily" if "--issue" in sys.argv else "scoring"):
        main()
