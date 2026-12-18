"""Prospective forecast log: store what each model predicted when it was issued, score it later.

Every flood, canal-fill and bank-erosion forecast the app serves is reduced to the few numbers
that can be checked later and stored in the `forecast_log` table (one row per model, region,
transect and issue day; a later forecast the same day replaces the earlier one). Scoring is done
by scripts/score_forecast_log.py once outcomes exist:

  flood       each lead day's P(Q >= 2-yr flood), median discharge and tier, checked against the
              GloFAS discharge later reported for that day at the same river cell (model-consolidated,
              not gauge data; swap in FFWC gauges when available).
  canal_fill  fill probability and 12-month projected water loss, checked against the next
              year-scale satellite screen of the same canal.
  erosion     predicted bank position and 90% band per horizon, checked against the satellite
              water edge measured near the target date on the same transect.

Logging never breaks a forecast: any error is swallowed and logged at debug level.
"""
from __future__ import annotations

import hashlib
import json
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import and_, select

from .database import engine, forecast_log

logger = logging.getLogger(__name__)


BANGLADESH_TZ = timezone(timedelta(hours=6))


def _today() -> str:
    """Issue date in Bangladesh time, the same calendar the forecast days use."""
    return datetime.now(BANGLADESH_TZ).date().isoformat()


def transect_key(coordinates: list[list[float]]) -> str:
    raw = json.dumps([[round(float(x), 5) for x in pt] for pt in coordinates])
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:12]


def _flood_payload(fc: dict[str, Any]) -> dict[str, Any] | None:
    if fc.get("status") != "available":
        return None
    th = fc.get("historical_thresholds") or {}
    cell = fc.get("snapped_channel_coordinate") or {}
    leads = []
    for i, row in enumerate(fc.get("daily_series") or []):
        leads.append({
            "lead_day": i, "date": row.get("date"),
            "q_median_m3s": row.get("discharge_median_m3s"),
            "p_rp2": row.get("rp2_exceedance_probability"),
            "p_statistical": row.get("statistical_exceedance_probability"),
            "tier": row.get("risk_tier"),
        })
    return {
        "warning_threshold_m3s": fc.get("warning_threshold_m3s"),
        "warning_trigger": fc.get("warning_trigger"),
        "rp2_m3s": th.get("rp2_m3s"), "rp5_m3s": th.get("rp5_m3s"),
        "snapped_lat": cell.get("snapped_lat"), "snapped_lon": cell.get("snapped_lon"),
        "peak_risk_tier": fc.get("peak_risk_tier"), "peak_risk_score": fc.get("peak_risk_score"),
        "leads": leads,
    }


def _canal_payload(fc: dict[str, Any]) -> dict[str, Any] | None:
    if fc.get("status") != "available":
        return None
    proj = {p.get("horizon"): p.get("projected_loss_ha") for p in (fc.get("projections") or [])}
    return {
        "overall_risk_score": fc.get("overall_risk_score"), "overall_risk_tier": fc.get("overall_risk_tier"),
        "fill_prob_pct": fc.get("ml_fill_prob_pct"), "choke_prob_pct": fc.get("ml_choke_prob_pct"),
        "latest_scan_date": fc.get("latest_scan_date"), "current_water_area_ha": fc.get("current_water_area_ha"),
        "narrowing_ha_yr": fc.get("estimated_annual_narrowing_ha_yr"),
        "projected_loss_ha": proj,
    }


def _erosion_payload(fc: dict[str, Any]) -> dict[str, Any] | None:
    if fc.get("status") != "available":
        return None
    return {
        "coordinates": fc.get("coordinates_wgs84"),
        "last_observed_period": fc.get("last_observed_period"),
        "last_observed_position_m": fc.get("last_observed_position_m"),
        "horizons": [{k: h.get(k) for k in ("horizon", "horizon_years", "predicted_position_m", "band_50_m", "band_90_m",
                                              "prob_retreat_gt_50m_pct")} for h in (fc.get("horizons") or [])],
    }


PAYLOADS = {"flood": _flood_payload, "canal_fill": _canal_payload, "erosion": _erosion_payload}


def record(model: str, region_id: str, forecast: dict[str, Any], *, subject: str = "", issued_on: str | None = None) -> bool:
    """Store a forecast; returns True if a row was written. Never raises."""
    try:
        payload = PAYLOADS[model](forecast)
        if payload is None:
            return False
        issued_on = issued_on or _today()
        if model == "flood":  # lead = days after the issue date; drop days that were already past
            issue_day = date.fromisoformat(issued_on)
            leads = []
            for lead in payload["leads"]:
                d = parse_day(lead.get("date"))
                if d is not None and d >= issue_day:
                    leads.append({**lead, "lead_day": (d - issue_day).days})
            payload["leads"] = leads
            if not leads:
                return False
        now = datetime.now(timezone.utc).isoformat()
        key = and_(forecast_log.c.model == model, forecast_log.c.region_id == region_id,
                   forecast_log.c.subject == subject, forecast_log.c.issued_on == issued_on)
        values = {"model_mode": str(forecast.get("model_mode") or ""), "issued_at": now, "payload_json": payload,
                  "outcome_json": None, "status": "pending", "scored_at": None}
        with engine.begin() as conn:
            if conn.execute(select(forecast_log.c.id).where(key)).first():
                conn.execute(forecast_log.update().where(key).values(**values))
            else:
                conn.execute(forecast_log.insert().values(id=str(uuid4()), model=model, region_id=region_id,
                                                          subject=subject, issued_on=issued_on, **values))
        return True
    except Exception:  # logging must never break the forecast itself
        logger.debug("forecast_log.record failed", exc_info=True)
        return False


def rows(model: str | None = None, status: str | None = None) -> list[dict[str, Any]]:
    stmt = select(forecast_log).order_by(forecast_log.c.issued_on)
    if model:
        stmt = stmt.where(forecast_log.c.model == model)
    if status:
        stmt = stmt.where(forecast_log.c.status == status)
    with engine.connect() as conn:
        return [dict(r._mapping) for r in conn.execute(stmt)]


def set_outcome(row_id: str, status: str, outcome: dict[str, Any]) -> None:
    with engine.begin() as conn:
        conn.execute(forecast_log.update().where(forecast_log.c.id == row_id).values(
            status=status, outcome_json=outcome, scored_at=datetime.now(timezone.utc).isoformat()))


def parse_day(raw: Any) -> date | None:
    try:
        return date.fromisoformat(str(raw)[:10])
    except (TypeError, ValueError):
        return None
