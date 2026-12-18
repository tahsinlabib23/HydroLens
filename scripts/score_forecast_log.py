"""Score logged forecasts against what actually happened, and write a running scorecard.

  python scripts/score_forecast_log.py            score every pending/partial row, then report
  python scripts/score_forecast_log.py --issue    first issue today's forecasts for every
                                                  monitoring region (flood + canal fill), so the
                                                  log grows even on days nobody opens the app

Run it once a day (scripts/register_forecast_scoring_task.ps1 sets up Windows Task Scheduler).

Outcomes used (see canalwatchai/forecast_log.py):
  flood       GloFAS discharge later reported for each forecast day at the same river cell
              (Open-Meteo flood API). Model-consolidated, not gauge readings: FFWC gauge levels
              should replace it once that data is available. Days are scored once >= 3 days old.
  canal_fill  the next year-scale screen (>= 0.75 yr) starting within 60 days of the scan the
              forecast was based on.
  erosion     the satellite water edge on the same transect within +/-45 days (90-day horizon:
              +/-20 days) of the target date.

Writes .data/research/forecast_log/scorecard.json and docs/guides/forecast-log-scorecard.md.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from canalwatchai import forecast_log as fl, settings  # noqa: E402
from canalwatchai.database import engine, init_db, regions, row_dict  # noqa: E402

OUT = settings.DATA_DIR / "research" / "forecast_log"
REPORT_MD = ROOT / "docs" / "guides" / "forecast-log-scorecard.md"
FLOOD_API = "https://flood-api.open-meteo.com/v1/flood"
FLOOD_SETTLE_DAYS = 3


def _region(region_id: str) -> dict[str, Any] | None:
    from sqlalchemy import select
    with engine.connect() as conn:
        row = conn.execute(select(regions).where(regions.c.id == region_id)).first()
    return row_dict(row) if row else None


# ------------------------------------------------------------------ issue
def issue_all() -> int:
    failures = 0
    from sqlalchemy import select

    from canalwatchai import canal_fill_forecast, flood_forecast
    with engine.connect() as conn:
        regs = [row_dict(r) for r in conn.execute(select(regions))]
    for r in regs:
        if r.get("aoi_source") == "canal_model_training_site":
            continue
        try:
            fc = flood_forecast.forecast_region(r)
            print(f"issue flood {r['id']}: {'logged' if fl.record('flood', r['id'], fc) else 'not available'}", flush=True)
        except Exception as exc:
            failures += 1
            print(f"issue flood {r['id']}: failed {type(exc).__name__}", flush=True)
        if r.get("module") == "canalwatch":
            try:
                fc = canal_fill_forecast.forecast_region(r)
                print(f"issue canal {r['id']}: {'logged' if fl.record('canal_fill', r['id'], fc) else 'not available'}", flush=True)
            except Exception as exc:
                failures += 1
                print(f"issue canal {r['id']}: failed {type(exc).__name__}", flush=True)
    return failures


# ------------------------------------------------------------------ flood
def _observed_discharge(lat: float, lon: float, start: date, end: date) -> dict[str, float]:
    with httpx.Client(timeout=30.0) as client:
        resp = client.get(FLOOD_API, params={"latitude": lat, "longitude": lon, "daily": "river_discharge",
                                             "start_date": start.isoformat(), "end_date": end.isoformat()})
        resp.raise_for_status()
        daily = resp.json().get("daily") or {}
    return {d: float(v) for d, v in zip(daily.get("time") or [], daily.get("river_discharge") or [])
            if v is not None and math.isfinite(float(v))}


def score_flood(row: dict[str, Any], today: date) -> tuple[str, dict[str, Any]] | None:
    p = row["payload_json"]
    lat, lon = p.get("snapped_lat"), p.get("snapped_lon")
    if lat is None or lon is None:
        return "unscorable", {"reason": "no river cell stored"}
    settled = today - timedelta(days=FLOOD_SETTLE_DAYS)
    leads = [l for l in p.get("leads") or [] if fl.parse_day(l.get("date"))]
    due = [l for l in leads if fl.parse_day(l["date"]) <= settled]
    if not due:
        return None
    obs = _observed_discharge(float(lat), float(lon), fl.parse_day(due[0]["date"]), fl.parse_day(due[-1]["date"]))
    rp2, rp5 = p.get("rp2_m3s"), p.get("rp5_m3s")
    scored = []
    for l in due:
        q = obs.get(l["date"])
        if q is None:
            continue
        event = bool(rp2 and q >= rp2)
        trigger = p.get("warning_threshold_m3s") or rp2
        obs_tier = "severe" if rp5 and q >= rp5 else ("warning" if trigger and q >= trigger else "normal")
        scored.append({**l, "observed_m3s": q, "event_rp2": event, "observed_tier": obs_tier,
                       "abs_err_m3s": abs(l["q_median_m3s"] - q) if l.get("q_median_m3s") is not None else None,
                       "brier": (float(l["p_rp2"]) - float(event)) ** 2 if l.get("p_rp2") is not None else None})
    status = "scored" if len(due) == len(leads) and len(scored) == len(due) else "partial"
    return status, {"source": "GloFAS (Open-Meteo flood API), not gauge data", "leads": scored}


# ------------------------------------------------------------------ canal
def score_canal(row: dict[str, Any], today: date) -> tuple[str, dict[str, Any]] | None:
    from canalwatchai import canal_fill_forecast
    p = row["payload_json"]
    base = fl.parse_day(p.get("latest_scan_date"))
    if base is None:
        return "unscorable", {"reason": "no scan date stored"}
    if (today - base).days < 270:
        return None
    region = _region(row["region_id"])
    if not region:
        return "unscorable", {"reason": "region no longer exists"}
    fc = canal_fill_forecast.forecast_region(region)
    for h in fc.get("history_points") or []:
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
                "observed_fill_share_pct": round(100.0 * float(h.get("bare_fill_ha") or 0) / water, 2),
                "fill_prob_pct": p.get("fill_prob_pct"), "risk_tier": p.get("overall_risk_tier"),
            }
    return None  # no outcome screen yet


# ------------------------------------------------------------------ erosion
def score_erosion(row: dict[str, Any], today: date) -> tuple[str, dict[str, Any]] | None:
    from canalwatchai import bank_forecast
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
    if all(today < t - timedelta(days=45) for t in targets.values()):
        return None
    region = _region(row["region_id"])
    if not region:
        return "unscorable", {"reason": "region no longer exists"}
    coords = p["coordinates"]
    pts = bank_forecast._sample_multiyr_sentinel2_masks(region["id"], region, coords) + \
        bank_forecast._sample_recent_analyses_along_transect(region["id"], region, coords)
    dated = []
    for pt in pts:
        yf = float(pt["year_float"])
        d = date(int(yf), 1, 1) + timedelta(days=(yf - int(yf)) * 365.25)
        dated.append((d, float(pt["shoreline_position_m"])))
    out, done = [], 0
    for h in horizons:
        t = targets[h["horizon"]]
        tol = 20 if float(h["horizon_years"]) < 0.5 else 45
        near = [(abs((d - t).days), pos, d) for d, pos in dated if abs((d - t).days) <= tol]
        if not near:
            if today > t + timedelta(days=tol):
                done += 1
                out.append({"horizon": h["horizon"], "target_date": t.isoformat(), "observed": None})
            continue
        _, pos, d = min(near)
        lo, hi = h["band_90_m"]
        out.append({"horizon": h["horizon"], "target_date": t.isoformat(), "observed_date": d.isoformat(),
                    "observed_position_m": round(pos, 1), "predicted_position_m": h["predicted_position_m"],
                    "abs_err_m": round(abs(pos - h["predicted_position_m"]), 1),
                    "no_change_abs_err_m": round(abs(pos - float(p["last_observed_position_m"])), 1),
                    "inside_90_band": lo <= pos <= hi})
        done += 1
    if not out:
        return None
    return ("scored" if done == len(horizons) else "partial"), {"horizons": out}


SCORERS = {"flood": score_flood, "canal_fill": score_canal, "erosion": score_erosion}


# ------------------------------------------------------------------ report
def scorecard(all_rows: list[dict[str, Any]]) -> dict[str, Any]:
    card: dict[str, Any] = {"generated_at_utc": datetime.now(timezone.utc).isoformat(),
                            "rows": {m: {s: sum(1 for r in all_rows if r["model"] == m and r["status"] == s)
                                         for s in ("pending", "partial", "scored", "unscorable")} for m in SCORERS}}
    by_lead: dict[int, list[dict]] = defaultdict(list)
    for r in all_rows:
        if r["model"] == "flood" and r.get("outcome_json"):
            for l in r["outcome_json"].get("leads") or []:
                by_lead[int(l["lead_day"])].append(l)
    card["flood_by_lead"] = {}
    for lead in sorted(by_lead):
        ls = by_lead[lead]
        br = [l["brier"] for l in ls if l.get("brier") is not None]
        err = [l["abs_err_m3s"] for l in ls if l.get("abs_err_m3s") is not None]
        ev = [l["event_rp2"] for l in ls]
        pr = [l["p_rp2"] for l in ls if l.get("p_rp2") is not None]
        warn = [(l.get("tier") in ("warning", "severe"), l["observed_tier"] in ("warning", "severe")) for l in ls]
        hits = sum(a and b for a, b in warn); fa = sum(a and not b for a, b in warn); miss = sum(b and not a for a, b in warn)
        card["flood_by_lead"][lead] = {
            "n": len(ls), "events": int(sum(ev)), "mean_prob_pct": round(100 * float(np.mean(pr)), 1) if pr else None,
            "event_rate_pct": round(100 * float(np.mean(ev)), 1) if ev else None,
            "brier": round(float(np.mean(br)), 4) if br else None,
            "median_abs_err_m3s": round(float(np.median(err)), 0) if err else None,
            "warning_hits": hits, "warning_false_alarms": fa, "warning_misses": miss,
        }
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
    if card["flood_by_lead"]:
        lines += ["", "## Flood (against later GloFAS discharge, not gauges)", "",
                  "| Lead day | Days | 2-yr events | Mean forecast chance | Event rate | Brier | Median error (m³/s) | Issued trigger hits / false alarms / misses |",
                  "|---|---|---|---|---|---|---|---|"]
        for lead, s in card["flood_by_lead"].items():
            lines.append(f"| {lead} | {s['n']} | {s['events']} | {s['mean_prob_pct']}% | {s['event_rate_pct']}% | {s['brier']} | "
                         f"{s['median_abs_err_m3s']} | {s['warning_hits']} / {s['warning_false_alarms']} / {s['warning_misses']} |")
    lines += ["", "## Canal fill", "", f"Scored forecasts: {card['canal_fill']['n']}. "
              f"Mean error of the 1-year water-loss projection: {card['canal_fill']['mean_abs_err_ha_1yr']} ha."]
    if card["erosion"]:
        lines += ["", "## Erosion", "", "| Horizon | Cases | Error | No-change error | Inside 90% band |", "|---|---|---|---|---|"]
        for hz, s in card["erosion"].items():
            lines.append(f"| {hz} | {s['n']} | {s['mae_m']} m | {s['no_change_mae_m']} m | {s['inside_90_band_pct']}% |")
    else:
        lines += ["", "## Erosion", "", "No erosion forecasts have reached their target dates yet."]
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
        if row["status"] not in ("pending", "partial"):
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
