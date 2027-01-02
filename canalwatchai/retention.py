"""Forgetting people: after REPORT_KEEP_MONTHS a citizen report loses its name, note and photo. Its type, day and place stay.

Nothing is removed while REPORT_KEEP_MONTHS is not set, or while a case opened from the report is still being worked on.
"""
from __future__ import annotations

from datetime import date
from typing import Any

from sqlalchemy import or_, select

from . import cases, database, settings

GONE = "Anonymous", "-"  # the name and note of a report that has been cleaned


def _limit(today: date, months: int) -> str:
    years, month = divmod(today.year * 12 + today.month - 1 - months, 12)
    return date(years, month + 1, 1).isoformat()


def clean_old_reports(today: date) -> dict[str, Any]:
    """Whole months: with 12, a report from any day in January 2026 is cleaned from February 2027."""
    if not settings.REPORT_KEEP_MONTHS:
        return {"status": "not_due", "note": "REPORT_KEEP_MONTHS is not set"}
    o, c = database.observations, database.encroachment_cases
    busy = select(c.c.observation_id).where(c.c.observation_id.is_not(None), c.c.status.in_(cases.ACTIVE))
    old = (o.c.created_at < _limit(today, settings.REPORT_KEEP_MONTHS), o.c.id.not_in(busy),
           or_(o.c.reporter != GONE[0], o.c.note != GONE[1], o.c.photo_path.is_not(None)))
    with database.engine.begin() as conn:
        rows = conn.execute(select(o.c.id, o.c.photo_path).where(*old)).all()
        for row in rows:
            if row.photo_path:
                target = (settings.DATA_DIR / row.photo_path).resolve()
                if settings.DATA_DIR.resolve() in target.parents:
                    target.unlink(missing_ok=True)
            conn.execute(o.update().where(o.c.id == row.id).values(reporter=GONE[0], note=GONE[1], photo_path=None, photo_key_hash=None))
    return {"status": "ok", "cleaned": len(rows)}
