"""Prospective forecast log: store what each model predicted when it was issued, score it later.

Every canal-fill and bank-erosion forecast the app serves is reduced to the few numbers
that can be checked later and stored in the `forecast_log` table (one row per model, region,
transect and issue day; a later forecast the same day replaces the earlier one). Scoring is done
by scripts/score_forecast_log.py once outcomes exist (flood forecasts were removed in Dec 2026;
old flood rows stay in the table, unscored):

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


# Flood forecasts were removed in Dec 2026; old "flood" rows stay in the table but are no longer written or scored.
PAYLOADS = {"canal_fill": _canal_payload, "erosion": _erosion_payload}


def record(model: str, region_id: str, forecast: dict[str, Any], *, subject: str = "", issued_on: str | None = None) -> bool:
    """Store a forecast; returns True if a row was written. Never raises."""
    try:
        payload = PAYLOADS[model](forecast)
        if payload is None:
            return False
        issued_on = issued_on or _today()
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
