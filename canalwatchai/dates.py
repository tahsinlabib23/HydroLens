"""Dates as people in Bangladesh see them."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

BANGLADESH = timezone(timedelta(hours=6))


def picture_day(scene: dict[str, Any] | None, missing: str = "") -> str:
    """The Bangladesh date a satellite picture was taken. Radar passes just before midnight world time, which is the
    next morning here."""
    raw = str((scene or {}).get("datetime") or "")
    try:
        taken = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return raw[:10] or missing
    return (taken.astimezone(BANGLADESH) if taken.tzinfo else taken).date().isoformat()
