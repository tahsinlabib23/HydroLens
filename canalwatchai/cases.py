"""Case tracking for officials: open -> assigned -> field checked -> resolved or false alarm.

Every step and note adds a row to case_events (who, when, from, to, note); rows are never changed. The case file
(dossier) is a PDF of the case, the satellite check behind it and that history, in English and Bangla.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any
from uuid import uuid4
from xml.sax.saxutils import escape

from fastapi import HTTPException
from sqlalchemy import select

from . import bangla_names, database, rbac, reporting

ACTIVE = ("open", "assigned", "field_verified")
STATUSES = ACTIVE + ("resolved", "false_alarm")
# step -> {next step: lowest role allowed to take it}
NEXT: dict[str, dict[str, str]] = {
    "open": {"assigned": "upazila_reviewer"},
    "assigned": {"field_verified": "field_inspector"},
    "field_verified": {"resolved": "upazila_reviewer", "false_alarm": "upazila_reviewer", "assigned": "upazila_reviewer"},
    "resolved": {"open": "upazila_reviewer"},
    "false_alarm": {"open": "upazila_reviewer"},
}
NAMES = {
    "open": ("Open", "খোলা"), "assigned": ("Assigned", "দায়িত্ব দেওয়া হয়েছে"),
    "field_verified": ("Field checked", "মাঠে দেখা হয়েছে"), "resolved": ("Resolved", "মিটেছে"),
    "false_alarm": ("False alarm", "ভুল সতর্কতা"),
}
_ROLE_NAMES = {"public_viewer": "সাধারণ দর্শক", "field_inspector": "মাঠ পরিদর্শক",
               "upazila_reviewer": "উপজেলা পর্যালোচক", "agency_admin": "সংস্থার অ্যাডমিন"}
_cases, _events = database.encroachment_cases, database.case_events


def _event(case: dict[str, Any], actor: dict[str, Any], from_status: str | None, note: str | None, at: str) -> dict[str, Any]:
    return {"id": str(uuid4()), "case_id": case["id"], "actor_name": actor["name"], "actor_role": actor["role"],
            "from_status": from_status, "to_status": case["status"], "agency": case["assigned_agency"],
            "officer": case.get("assigned_officer"), "note": note, "created_at": at}


def create(data: dict[str, Any], actor: dict[str, Any]) -> dict[str, Any]:
    if (data.get("latitude") is None) != (data.get("longitude") is None):
        raise HTTPException(422, "Give both latitude and longitude, or neither.")
    title = data["title"].strip()
    if len(title) < 3:
        raise HTTPException(422, "The case needs a title.")
    now = database.now_iso()
    with database.engine.begin() as conn:
        if conn.execute(select(database.regions.c.id).where(database.regions.c.id == data["region_id"])).first() is None:
            raise HTTPException(404, f"Unknown region_id '{data['region_id']}'.")
        if data.get("analysis_id"):
            owner = conn.execute(select(database.analyses.c.region_id).where(database.analyses.c.id == data["analysis_id"])).scalar()
            if owner != data["region_id"]:
                raise HTTPException(422, "That satellite check does not belong to this place.")
        if data.get("latitude") is not None:
            from .anywhere_scan import validate_bangladesh_coord
            try:
                validate_bangladesh_coord(data["latitude"], data["longitude"])
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from exc
        case = {
            "id": str(uuid4()), "region_id": data["region_id"], "analysis_id": data.get("analysis_id"), "title": title,
            "category": data["category"].strip(), "area_ha": data.get("area_ha"), "status": "open",
            "assigned_agency": data["assigned_agency"].strip(), "assigned_officer": None,
            "latitude": data.get("latitude"), "longitude": data.get("longitude"),
            "notes": (data.get("notes") or "").strip() or None, "created_by": actor["name"], "created_at": now, "updated_at": now,
        }
        conn.execute(_cases.insert().values(**case))
        conn.execute(_events.insert().values(**_event(case, actor, None, case["notes"], now)))
    rbac.record_audit(actor, action="create_case", target_type="encroachment_case", target_id=case["id"],
                      detail={"region_id": case["region_id"], "assigned_agency": case["assigned_agency"], "title": title})
    return load(case["id"])


def load(case_id: str) -> dict[str, Any]:
    with database.engine.connect() as conn:
        case = database.row_dict(conn.execute(select(_cases).where(_cases.c.id == case_id)).first())
        if not case:
            raise HTTPException(404, "Case not found.")
        events = [database.row_dict(r) for r in conn.execute(
            select(_events).where(_events.c.case_id == case_id).order_by(_events.c.created_at)).all()]
    return {**case, "events": events, "next_steps": list(NEXT.get(case["status"], {}))}


def update(case_id: str, data: dict[str, Any], actor: dict[str, Any]) -> dict[str, Any]:
    """Take the next step, hand the case to someone else, or add a note."""
    before = load(case_id)
    status, step = before["status"], data.get("status")
    note = (data.get("note") or "").strip() or None
    values: dict[str, Any] = {}
    for key in ("assigned_agency", "assigned_officer"):
        text = (data.get(key) or "").strip()
        if text and text != before.get(key):
            values[key] = text
    if values:  # who handles a case is the reviewer's decision, whatever step comes with it
        rbac.require_role(actor, "upazila_reviewer")
    if step is not None and step not in STATUSES:
        raise HTTPException(422, f"Unknown step. Use one of: {', '.join(STATUSES)}.")
    if step is not None and step != status:
        role = NEXT.get(status, {}).get(step)
        if role is None:
            raise HTTPException(409, f"A case that is '{NAMES[status][0]}' cannot go straight to '{NAMES[step][0]}'.")
        rbac.require_role(actor, role)
        if step == "assigned" and not (values.get("assigned_officer") or before.get("assigned_officer")):
            raise HTTPException(422, "Name the officer who will handle this case.")
        if step != "assigned" and not note:
            raise HTTPException(422, "Write a short note: what was seen, or why the case is changing.")
        values["status"] = step
    elif note:
        rbac.require_role(actor, "field_inspector")
    elif not values:
        raise HTTPException(422, "Nothing to change.")

    now = database.now_iso()
    with database.engine.begin() as conn:
        # only if nobody else moved the case since it was read
        changed = conn.execute(_cases.update().where(_cases.c.id == case_id, _cases.c.updated_at == before["updated_at"])
                               .values(**values, updated_at=now)).rowcount
        if not changed:
            raise HTTPException(409, "Someone else has just changed this case. Look at it again first.")
        conn.execute(_events.insert().values(**_event({**before, **values}, actor, status, note, now)))
    rbac.record_audit(actor, action="update_case", target_type="encroachment_case", target_id=case_id,
                      detail={**values, **({"note": note} if note else {})})
    return load(case_id)


def _local(iso: str) -> str:
    return datetime.fromisoformat(iso).astimezone(timezone(timedelta(hours=6))).strftime("%Y-%m-%d %H:%M")


def dossier_pdf(case: dict[str, Any]) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    with database.engine.connect() as conn:
        region = database.row_dict(conn.execute(select(database.regions).where(database.regions.c.id == case["region_id"])).first())
        check = database.row_dict(conn.execute(
            select(database.analyses).where(database.analyses.c.id == case["analysis_id"])).first()) if case["analysis_id"] else {}

    fonts = reporting._bangla_fonts()  # one font with Bangla and Latin letters, for names and notes in either
    regular, bold = fonts or ("Helvetica", "Helvetica-Bold")
    green = colors.HexColor("#0a4a3c")
    body = ParagraphStyle("b", fontName=regular, fontSize=9.5, leading=15, textColor=colors.HexColor("#14211c"), shaping=1 if fonts else 0)
    title = ParagraphStyle("t", parent=body, fontName=bold, fontSize=16, leading=24, textColor=green)
    head = ParagraphStyle("h", parent=body, fontName=bold, fontSize=11.5, leading=18, textColor=green, spaceBefore=5 * mm, spaceAfter=1.5 * mm, keepWithNext=1)
    small = ParagraphStyle("s", parent=body, fontSize=8, leading=12, textColor=colors.HexColor("#475569"))

    def two(en: str, bn: str) -> str:
        return f"{en} · {bn}" if fonts else en

    def text(value: Any) -> str:
        return escape(str(value)).replace("\n", "<br/>")

    def p(value: str, style=body) -> Paragraph:
        return Paragraph(value.translate(reporting._DASH_TRANSLATION), style)

    status_name = two(*NAMES.get(case["status"], (case["status"],) * 2))
    label = region.get("label", case["region_id"])
    place_bn = bangla_names.to_bangla(label)
    place = text(label) + (f" · {text(place_bn)}" if fonts and place_bn and place_bn != label else "")
    upazila = region.get("upazila")
    if upazila and upazila not in label:
        place += f" ({text(upazila)})"
    rows = [
        (two("Case number", "কেস নম্বর"), text(case["id"][:8].upper())),
        (two("Current step", "এখনকার ধাপ"), f"<b>{status_name}</b>"),
        (two("Place", "এলাকা"), place),
        (two("Exact spot", "নির্দিষ্ট জায়গা"),
         f"{case['latitude']:.5f}, {case['longitude']:.5f}<br/>https://www.google.com/maps?q={case['latitude']:.5f},{case['longitude']:.5f}"
         if case.get("latitude") is not None else two("Not recorded", "দেওয়া হয়নি")),
        (two("Agency", "সংস্থা"), text(case["assigned_agency"])),
        (two("Officer", "কর্মকর্তা"), text(case.get("assigned_officer") or "-")),
        (two("Opened", "খোলা হয়েছে"), f"{_local(case['created_at'])} · {text(case['created_by'])}"),
    ]
    result = check.get("result_json") or {}
    metrics = result.get("metrics") or {}
    if check:
        dates = [str((result.get(side) or {}).get("datetime") or "?")[:10] for side in ("before", "after")]
        rows.append((two("Satellite check", "স্যাটেলাইট পর্যবেক্ষণ"), " - ".join(dates)))
    for key, en, bn in (("water_to_land_change", "Water that became land, whole area", "পানি থেকে মাটি, পুরো এলাকা"),
                        ("new_water_extent", "Land that became water, whole area", "মাটি থেকে পানি, পুরো এলাকা")):
        area = (metrics.get(key) or {}).get("area_hectares") if isinstance(metrics.get(key), dict) else None
        if area is not None:
            rows.append((two(en, bn), f"{float(area):,.2f} ha" + (" (হেক্টর)" if fonts else "")))

    grid = [("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5d0")),
            ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 4), ("LEFTPADDING", (0, 0), (-1, -1), 3)]
    story: list = [
        p("HydroLens", small), p(two("Case file", "কেস ফাইল"), title), p(f"<b>{text(case['title'])}</b>", ParagraphStyle("ct", parent=body, fontSize=12, leading=18)),
        Spacer(1, 2 * mm),
        Table([[p(a), p(b)] for a, b in rows], colWidths=[66 * mm, 108 * mm], style=TableStyle(grid)),
    ]
    if case.get("notes"):
        story += [p(two("First note", "প্রথম মন্তব্য"), head), p(text(case["notes"]))]
    story.append(p(two("History (Bangladesh time)", "ইতিহাস (বাংলাদেশ সময়)"), head))
    history = [[p(f"<b>{two('When', 'কখন')}</b>"), p(f"<b>{two('Who', 'কে')}</b>"), p(f"<b>{two('What', 'কী হয়েছে')}</b>")]]
    for e in case["events"]:
        moved = e["from_status"] != e["to_status"]
        what = f"<b>{two(*NAMES.get(e['to_status'], (e['to_status'],) * 2))}</b>" if moved else two("Note or change", "মন্তব্য বা বদল")
        if e.get("officer"):
            what += f"<br/>{text(e['officer'])} ({text(e['agency'])})"
        if e.get("note"):
            what += f"<br/>{text(e['note'])}"
        role = str(e["actor_role"])
        history.append([p(_local(e["created_at"])), p(f"{text(e['actor_name'])}<br/>{two(role.replace('_', ' '), _ROLE_NAMES.get(role, role))}"), p(what)])
    story.append(Table(history, colWidths=[31 * mm, 53 * mm, 90 * mm], repeatRows=1, splitInRow=1,
                       style=TableStyle(grid + [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8f3ee"))])))
    story += [
        Spacer(1, 6 * mm),
        p(two("Satellite images are an early warning, not proof. Officer names are as typed and were not checked by this app.",
              "স্যাটেলাইট ছবি প্রাথমিক সতর্কতা, প্রমাণ নয়। কর্মকর্তার নাম যেভাবে লেখা হয়েছে সেভাবেই আছে, অ্যাপ যাচাই করেনি।"), small),
        Spacer(1, 12 * mm),
        Table([[p(two("Officer's signature", "কর্মকর্তার স্বাক্ষর")), "", p(two("Date", "তারিখ"))]], colWidths=[80 * mm, 14 * mm, 80 * mm],
              style=TableStyle([("LINEABOVE", (0, 0), (0, 0), 0.6, colors.black), ("LINEABOVE", (2, 0), (2, 0), 0.6, colors.black)])),
    ]
    out = BytesIO()

    def footer(canvas, doc) -> None:
        canvas.setFont("Helvetica", 7.5)
        canvas.drawString(18 * mm, 10 * mm, f"HydroLens case {case['id']}")
        canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, str(doc.page))

    SimpleDocTemplate(out, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=15 * mm, bottomMargin=18 * mm,
                      title=f"HydroLens case {case['id'][:8].upper()}").build(story, onFirstPage=footer, onLaterPages=footer)
    return out.getvalue()
