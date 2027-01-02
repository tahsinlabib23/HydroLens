"""What people found when they went to a flagged spot, and how often the warnings were right.

Only logged-in officials and partners can enter a result. The public sees the counts, never the notes or names. Each row
keeps what the site said at that time, because the warnings are made again every year.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import desc, select

from . import areas, database, rbac

# outcome -> (did the warning hold? None = cannot tell, English, Bangla)
OUTCOMES: dict[str, dict[str, tuple[bool | None, str, str]]] = {
    "bank": {
        "eroding": (True, "The bank is breaking (fresh cuts, cracks, fallen land)", "পাড় ভাঙছে (নতুন কাটা, ফাটল বা ধসে পড়া মাটি)"),
        "stable": (False, "The bank is not breaking", "পাড় ভাঙছে না"),
        "protected": (False, "Blocks or sandbags hold the bank", "ব্লক বা বালুর বস্তা পাড় ধরে রেখেছে"),
        "unsure": (None, "Could not tell or could not get there", "বোঝা যায়নি বা যাওয়া যায়নি"),
    },
    "pond": {
        "filled": (True, "Filled with earth or sand, or built on", "মাটি বা বালু দিয়ে ভরাট, বা ঘর উঠেছে"),
        "plants": (True, "Choked with water hyacinth or other plants", "কচুরিপানা বা গাছপালায় ভরে গেছে"),
        "water": (False, "There is still open water", "এখনো খোলা পানি আছে"),
        "seasonal": (False, "Only dry now; it fills again in the rains", "এখন শুধু শুকনা; বর্ষায় আবার পানি হয়"),
        "never_water": (False, "It was never a pond", "এখানে কখনো পুকুর ছিল না"),
        "unsure": (None, "Could not tell or could not get there", "বোঝা যায়নি বা যাওয়া যায়নি"),
    },
}
_t = database.field_checks


def _today() -> date:
    return datetime.now(timezone(timedelta(hours=6))).date()


def add(code: str, outcome: str, checked_on: date, note: str | None, actor: dict[str, Any]) -> dict[str, Any]:
    spot = areas.by_code(code)
    if spot is None:
        raise HTTPException(404, "unknown_spot")
    if outcome not in OUTCOMES[spot["kind"]]:
        raise HTTPException(422, "wrong_outcome")
    if not date(2026, 1, 1) <= checked_on <= _today():
        raise HTTPException(422, "check_date")
    p = spot["p"]
    said = {k: p.get(k) for k in ("level", "p_retreat_gt50m_pct", "last_year", "people_low", "people_high", "tier", "score_pct",
                                  "recheck_status", "area_m2", "before", "after") if p.get(k) is not None}
    row = {"id": str(uuid4()), "spot_code": spot["code"], "kind": spot["kind"], "site": spot["site"], "union_id": spot["union"],
           "latitude": spot["lat"], "longitude": spot["lon"], "said_json": {**said, "warned": areas.is_warning(spot)},
           "outcome": outcome, "note": (note or "").strip() or None, "checked_on": checked_on.isoformat(),
           "actor_name": actor["name"], "actor_username": actor.get("username"), "created_at": database.now_iso()}
    with database.engine.begin() as conn:
        conn.execute(_t.insert().values(**row))
    rbac.record_audit(actor, action="field_check", target_type="spot", target_id=spot["code"], detail={"outcome": outcome})
    return shown(row)


def shown(row: dict[str, Any]) -> dict[str, Any]:
    held, en, bn = OUTCOMES[row["kind"]][row["outcome"]]
    return {**row, "warning_was_right": held, "outcome_en": en, "outcome_bn": bn}


def newest(limit: int = 50) -> list[dict[str, Any]]:
    with database.engine.connect() as conn:
        rows = conn.execute(select(_t).order_by(desc(_t.c.created_at)).limit(limit)).all()
    return [shown(database.row_dict(r)) for r in rows]


def score(area: dict[str, Any] | None = None) -> dict[str, Any]:
    """Counts over the spots the site warned of, the newest visit of each. Spots without a warning are left out."""
    with database.engine.connect() as conn:
        rows = [database.row_dict(r) for r in conn.execute(select(_t).order_by(_t.c.checked_on, _t.c.created_at)).all()]
    last = {r["spot_code"]: r for r in rows if r["said_json"].get("warned")}
    out = {k: {"found": 0, "not_found": 0, "unsure": 0} for k in ("all", *areas.KINDS)}
    for r in last.values():
        if area is not None and not areas._in(area, {"site": r["site"], "union": r["union_id"]}):
            continue
        held = OUTCOMES[r["kind"]][r["outcome"]][0]
        key = "unsure" if held is None else "found" if held else "not_found"
        out["all"][key] += 1
        out[r["kind"]][key] += 1
    return {**out.pop("all"), "by_kind": out}
