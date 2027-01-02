"""Files to take along or hand over for one area: the field-check sheet, the before- and after-monsoon report, and Excel.

One language per file. The sheet has a small map, a square code that opens directions on a phone, and boxes to tick.
"""
from __future__ import annotations

import math
import sqlite3
from datetime import datetime, timedelta, timezone
from io import BytesIO
from typing import Any
from xml.sax.saxutils import escape

from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Flowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from shapely.geometry import box

from . import area_words as words
from . import areas, basemap, exposure, field_checks, reporting, xlsx

GREEN, INK, SOFT, LINE = (colors.HexColor(c) for c in ("#0a4a3c", "#14211c", "#475569", "#cbd5d0"))
RED, WATER = colors.HexColor("#b91c1c"), colors.HexColor("#a9d3e6")
WIDTH = A4[0] - 28 * mm


def fonts(lang: str) -> tuple[str, str, int]:
    """(regular, bold, shaping). Raises when Bangla is asked for and cannot be printed."""
    found = reporting._bangla_fonts()
    if found:
        return (*found, 1)
    if lang == "bn":
        raise RuntimeError("The Bangla font is missing")
    return "Helvetica", "Helvetica-Bold", 0


def _today(lang: str) -> str:
    return words.num(datetime.now(timezone(timedelta(hours=6))).strftime("%d-%m-%Y"), lang)


def directions(s: dict[str, Any]) -> str:
    return f"https://www.google.com/maps/dir/?api=1&destination={s['lat']},{s['lon']}"


class _Styles:
    def __init__(self, lang: str):
        regular, bold, shaping = fonts(lang)
        self.regular, self.bold, self.shaping = regular, bold, shaping
        lead = 1.5 if lang == "bn" else 1.35

        def make(name: str, size: float, **kw: Any) -> ParagraphStyle:
            return ParagraphStyle(name, **{"fontName": regular, "fontSize": size, "leading": size * lead, "textColor": INK, "shaping": shaping, **kw})
        self.body = make("b", 10)
        self.small = make("s", 9, textColor=SOFT)
        self.title = make("t", 16, fontName=bold, textColor=GREEN)
        self.head = make("h", 12, fontName=bold, textColor=GREEN, spaceBefore=4 * mm, spaceAfter=1 * mm, keepWithNext=1)
        self.big = make("g", 12, fontName=bold)

    def line(self, canvas, x: float, y: float, text: str, size: float, *, bold: bool = False, align: int = 0, color=INK) -> None:
        """One line of text at x, y (0 left, 1 middle, 2 right of x). Only paragraphs join Bangla letters correctly."""
        style = ParagraphStyle("l", fontName=self.bold if bold else self.regular, fontSize=size, leading=size, textColor=color,
                               shaping=self.shaping, alignment=align)
        para, wide = Paragraph(escape(text), style), 400
        para.wrapOn(canvas, wide, size)
        para.drawOn(canvas, x - wide * align / 2, y - size * 0.2)

    def p(self, text: str, style: ParagraphStyle | None = None) -> Paragraph:
        """text may hold simple markup; put names through escape() first."""
        return Paragraph(text.translate(reporting._DASH_TRANSLATION), style or self.body)


class _Map(Flowable):
    """Numbered spots on the rivers and canals around them."""

    def __init__(self, spots: list[dict[str, Any]], lang: str, style: _Styles, height: float):
        super().__init__()
        self.spots, self.lang, self.style, self.width, self.height = spots, lang, style, WIDTH, height
        lats, lons = [s["lat"] for s in spots], [s["lon"] for s in spots]
        lat, lon = (min(lats) + max(lats)) / 2, (min(lons) + max(lons)) / 2
        self.kx, self.ky = 111_320 * math.cos(math.radians(lat)), 110_900.0  # metres per degree
        tall = max((max(lats) - min(lats)) * self.ky, (max(lons) - min(lons)) * self.kx * height / WIDTH) * 1.35
        self.scale = height / max(tall, 1600.0)  # points per metre
        half_h, half_w = height / self.scale / 2 / self.ky, WIDTH / self.scale / 2 / self.kx
        self.west, self.south, self.east, self.north = lon - half_w, lat - half_h, lon + half_w, lat + half_h

    def _xy(self, lon: float, lat: float) -> tuple[float, float]:
        return (lon - self.west) * self.kx * self.scale, (lat - self.south) * self.ky * self.scale

    def _waters(self):
        db = basemap.OSM_WATERWAYS_SQLITE
        if not db.is_file():
            return
        far = (self.north - self.south) * self.ky > 25_000
        kinds = "'river', 'riverbank'" if far else "'river', 'riverbank', 'canal', 'canal_area', 'stream', 'lake', 'pond', 'water'"
        frame = box(self.west, self.south, self.east, self.north)
        conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        try:
            for whole, _ in exposure._waters(conn, f"w.wtype IN ({kinds})", self.west, self.south, self.east, self.north, 1, 1):
                part = whole.intersection(frame).simplify(0.4 / self.scale / self.ky)
                yield from (g for g in getattr(part, "geoms", [part]) if not g.is_empty)
        finally:
            conn.close()

    def _path(self, points):
        path = self.canv.beginPath()
        for i, (x, y) in enumerate(self._xy(*q[:2]) for q in points):
            (path.lineTo if i else path.moveTo)(x, y)
        return path

    def _text(self, x: float, y: float, text: str, size: float, bold: bool = False, middle: bool = False, color=INK) -> None:
        self.style.line(self.canv, x, y, text, size, bold=bold, align=1 if middle else 0, color=color)

    def draw(self) -> None:
        c = self.canv
        c.saveState()
        frame = c.beginPath()
        frame.rect(0, 0, self.width, self.height)
        c.clipPath(frame, stroke=0, fill=0)
        c.setFillColor(colors.HexColor("#f6f8f3"))
        c.rect(0, 0, self.width, self.height, stroke=0, fill=1)
        shapes = list(self._waters())
        c.setFillColor(WATER)
        c.setStrokeColor(WATER)
        for g in shapes:
            if g.geom_type == "Polygon":
                path = c.beginPath()
                for ring in (g.exterior, *g.interiors):
                    for i, (x, y) in enumerate(self._xy(*q[:2]) for q in ring.coords):
                        (path.lineTo if i else path.moveTo)(x, y)
                    path.close()
                c.drawPath(path, stroke=0, fill=1, fillMode=0)  # even-odd: holes are islands
        c.setLineWidth(1)
        for g in shapes:
            if g.geom_type == "LineString":
                c.drawPath(self._path(g.coords), stroke=1, fill=0)

        taken = [(x - 12, y - 10, x + 12, y + 12) for x, y in (self._xy(s["lon"], s["lat"]) for s in self.spots)]
        taken.append((self.width - 32, self.height - 48, self.width, self.height))  # the north arrow
        near = [p for p in basemap.load_place_labels().get("labels", [])
                if self.west < p["lon"] < self.east and self.south < p["lat"] < self.north and p["kind"] != "division"]
        shown = 0
        for lab in sorted(near, key=lambda p: -p["rank"]):
            text = (lab.get("name_bn") if self.lang == "bn" else None) or lab["name_en"]
            x, y = self._xy(lab["lon"], lab["lat"])
            half = c.stringWidth(text, self.style.regular, 8) / 2
            spot = (x - half - 3, y - 4, x + half + 3, y + 10)
            if spot[0] < 2 or spot[2] > self.width - 2 or spot[1] < 20 or spot[3] > self.height - 2 or any(
                    spot[0] < t[2] and spot[2] > t[0] and spot[1] < t[3] and spot[3] > t[1] for t in taken):
                continue
            taken.append(spot)
            self._text(x, y, text, 8, middle=True, color=colors.HexColor("#334155"))
            shown += 1
            if shown == 14:
                break
        for i, s in reversed(list(enumerate(self.spots, 1))):
            x, y = self._xy(s["lon"], s["lat"])
            c.setFillColor(RED)
            c.setStrokeColor(colors.white)
            c.circle(x, y, 7.5, stroke=1, fill=1)
            self._text(x, y - 3.2, words.num(i, self.lang), 9, bold=True, middle=True, color=colors.white)

        room = self.width / 4 / self.scale
        step = 10 ** math.floor(math.log10(room))
        metres = max(k * step for k in (1, 2, 5) if k * step <= room)
        say = words.say_in(self.lang)
        label = say(f"{metres / 1000:g} km", f"{words.num(f'{metres / 1000:g}', 'bn')} কিমি") if metres >= 1000 else \
            say(f"{metres:g} m", f"{words.num(f'{metres:g}', 'bn')} মিটার")
        c.setFillColor(colors.white)
        c.rect(4, 4, metres * self.scale + 12, 17, stroke=0, fill=1)
        c.setStrokeColor(INK)
        c.setFillColor(INK)
        c.setLineWidth(1.5)
        c.line(10, 8, 10 + metres * self.scale, 8)
        self._text(10, 11.5, label, 8)
        self._text(self.width - 16, self.height - 24, say("N", "উ"), 9, bold=True, middle=True)
        c.line(self.width - 16, self.height - 42, self.width - 16, self.height - 27)
        c.line(self.width - 16, self.height - 27, self.width - 19, self.height - 32)
        c.line(self.width - 16, self.height - 27, self.width - 13, self.height - 32)
        c.restoreState()
        c.setStrokeColor(LINE)
        c.rect(0, 0, self.width, self.height, stroke=1, fill=0)


def _qr(text: str, size: float) -> Drawing:
    code = QrCodeWidget(text, barLevel="M")
    x0, y0, x1, y1 = code.getBounds()
    d = Drawing(size, size, transform=[size / (x1 - x0), 0, 0, size / (y1 - y0), 0, 0])
    d.add(code)
    return d


class _Box(Flowable):
    """An empty box to tick; fonts often lack the sign."""

    def __init__(self) -> None:
        super().__init__()
        self.width = self.height = 11

    def draw(self) -> None:
        self.canv.rect(0, 0.5, 8.5, 8.5, stroke=1, fill=0)


def _build(story: list, title: str, lang: str, style: _Styles) -> bytes:
    out = BytesIO()
    foot = words.warning(lang)

    def footer(canvas, doc) -> None:
        style.line(canvas, 14 * mm, 8 * mm, foot, 8, color=SOFT)
        style.line(canvas, A4[0] - 14 * mm, 8 * mm, f"HydroLens · {words.num(doc.page, lang)}", 8, align=2, color=SOFT)

    SimpleDocTemplate(out, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=11 * mm, bottomMargin=14 * mm,
                      title=title, author="HydroLens").build(story, onFirstPage=footer, onLaterPages=footer)
    return out.getvalue()


def _place_name(area: dict[str, Any], lang: str) -> str:
    n = areas.names(area)
    name, within = (n["name_bn"], n["within_bn"]) if lang == "bn" else (n["name"], n["within"])
    return f"{name}, {within}" if within else name


def _union_name(s: dict[str, Any], lang: str) -> str:
    return _place_name(areas.get(s["union"]), lang) if s["union"] else ""


def sheet_pdf(area: dict[str, Any], kind: str, lang: str, limit: int = 5) -> bytes | None:
    """The field-check sheet: where to go, how to get there, what to tick. None when there is nothing to check."""
    visits = areas.to_visit(area, kind, limit)
    if not visits:
        return None
    st, say = _Styles(lang), words.say_in(lang)
    line = "." * 34
    story: list = [
        st.p(say("Riverbanks to check", "যে নদীতীরগুলো দেখতে হবে") if kind == "bank" else say("Ponds to check", "যে পুকুর ও জলাভূমিগুলো দেখতে হবে"), st.title),
        st.p(f"<b>{escape(_place_name(area, lang))}</b> · {say('printed', 'ছাপা')} {_today(lang)}"),
        st.p(say("Point a phone camera at the square code to open directions. Look, tick one box, take a photo from a safe place. Do not stand on a cracked edge.",
                 "ফোনের ক্যামেরা চারকোনা কোডে ধরলে পথ দেখাবে। দেখে একটি ঘরে টিক দিন, নিরাপদ জায়গা থেকে ছবি তুলুন। ফাটল ধরা পাড়ে দাঁড়াবেন না।"), st.small),
        Spacer(1, 2 * mm), _Map(visits, lang, st, (85 if limit > 5 else 60 if kind == "bank" else 46) * mm), Spacer(1, 2 * mm),
    ]
    ticks = [en if lang == "en" else bn for _, en, bn in field_checks.OUTCOMES[kind].values()]
    for i, s in enumerate(visits, 1):
        half = math.ceil(len(ticks) / 2)
        pairs = [[c for t in row for c in ((_Box(), st.p(escape(t), st.small)) if t else ("", ""))]
                 for row in zip(ticks[:half], ticks[half:] + [""] * half)]
        boxes = Table(pairs, colWidths=[5 * mm, 69 * mm, 5 * mm, 69 * mm],
                      style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 0), (-1, -1), 0.5),
                                        ("BOTTOMPADDING", (0, 0), (-1, -1), 0.5), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
        about = [st.p(f"<b>{words.num(i, lang)}. {escape(words.spot_name(s, lang))}</b> · {escape(_union_name(s, lang))}"),
                 st.p(f"{escape(words.spot_why(s, lang))} <br/>{say('Code', 'কোড')}: <b>{s['code']}</b> · {s['lat']}, {s['lon']}", st.small),
                 boxes, st.p(f"{say('Date', 'তারিখ')} {line[:22]} {say('Note', 'মন্তব্য')} {line * 3}", st.small)]
        story.append(KeepTogether(Table([[_qr(directions(s), 23 * mm), about]], colWidths=[26 * mm, WIDTH - 26 * mm],
                                        style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEABOVE", (0, 0), (-1, 0), 0.5, LINE), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                                                          ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))))
    story.append(st.p(f"{say('Checked by', 'যিনি দেখেছেন')} {line * 2} {say('Phone', 'ফোন')} {line}"))
    story.append(st.p(say("Give this sheet to the office or partner with a HydroLens login. They enter it under Official Follow-up, with the code of each spot.",
                          "এই কাগজ এমন অফিস বা সংস্থাকে দিন যাদের HydroLens লগইন আছে। তারা “সরকারি পদক্ষেপ” পাতায় প্রতিটি জায়গার কোড দিয়ে ফল লিখবে।"), st.small))
    return _build(story, f"HydroLens field check {areas.names(area)['name']}", lang, st)


def _table(rows: list[list[Any]], widths: list[float], st: _Styles) -> Table:
    cells = [[c if isinstance(c, Flowable) else st.p(f"<b>{c}</b>" if r == 0 else c, st.small) for c in row] for r, row in enumerate(rows)]
    return Table(cells, colWidths=widths, repeatRows=1,
                 style=TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8f3ee")), ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
                                   ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))


def _visit_rows(visits: list[dict[str, Any]], lang: str) -> list[list[str]]:
    say = words.say_in(lang)
    return [[say("No.", "নং"), say("Where", "কোথায়"), say("Why", "কেন"), say("Map point and code", "মানচিত্রের বিন্দু ও কোড")]] + [
        [words.num(i, lang), f"<b>{escape(words.spot_name(s, lang))}</b><br/>{escape(_union_name(s, lang))}", escape(words.spot_why(s, lang)),
         f'<a href="{escape(directions(s))}" color="#0e5f4d">{s["lat"]}, {s["lon"]}</a><br/>{s["code"]}'] for i, s in enumerate(visits, 1)]


def season_report_pdf(area: dict[str, Any], season: str, lang: str) -> bytes | None:
    """'before': where to prepare. 'after': what the pictures and the visits showed. None for an area without any check."""
    f = areas.facts(area)
    b, p = f["banks"], f["ponds"]
    if not b and not p:
        return None
    st, say, n = _Styles(lang), words.say_in(lang), lambda v: words.num(v, lang)
    a = words.answer(f, lang)
    before = season == "before"
    title = say("Before the monsoon: where to prepare", "বর্ষার আগে: কোথায় প্রস্তুতি দরকার") if before else \
        say("After the monsoon: what was seen", "বর্ষার পরে: কী দেখা গেছে")
    story: list = [st.p(title, st.title), st.p(f"<b>{escape(_place_name(area, lang))}</b> · {say('made on', 'তৈরি')} {_today(lang)}"), Spacer(1, 2 * mm)]
    bullets = lambda lines: [st.p(f"- {escape(x)}") for x in lines]  # noqa: E731
    banks, ponds = areas.to_visit(area, "bank", 10), areas.to_visit(area, "pond", 10)
    if before:
        story += [st.p(escape(a["title"]), st.big), *bullets(a["lines"]), st.p(f"<b>{say('What to do:', 'কী করবেন:')}</b> {escape(a['todo'])}")]
        if b and b["high_stretches"]:
            story.append(st.p(say(f"High-risk bank found here: about {b['high_km']} km.", f"এখানে উচ্চ ঝুঁকির পাড়: প্রায় {n(b['high_km'])} কিমি।")))
    else:
        c = b["change"] if b else None
        if b:
            story.append(st.p(say("Riverbanks", "নদীতীর"), st.head))
        if c:
            least = say("at least ", "অন্তত ") if c["worst_is_at_least"] else say("about ", "প্রায় ")
            lines = [say(f"Pictures after the {c['from']} and the {c['to']} monsoon were compared at {c['measured']} points on the banks.",
                         f"{n(c['from'])} ও {n(c['to'])} সালের বর্ষার পরের ছবি পাড়ের {n(c['measured'])}টি জায়গায় মেলানো হয়েছে।"),
                     say(f"At {c['lost_over_50m']} of them the river took more than 50 m of land.", f"এর {n(c['lost_over_50m'])}টিতে নদী ৫০ মিটারের বেশি জমি নিয়েছে।")]
            if c["worst_m"] > 50:
                lines.append(say(f"The largest loss was {least}{c['worst_m']} m, near {c['lat']}, {c['lon']}.",
                                 f"সবচেয়ে বেশি ভেঙেছে {least}{n(c['worst_m'])} মিটার, {c['lat']}, {c['lon']} এর কাছে।"))
            lines.append(say("One measurement can be off by 20 to 30 m, and wet sandbars can mislead it. Check big losses on the ground.",
                             "একটি মাপে ২০ থেকে ৩০ মিটার ভুল হতে পারে, ভেজা চরও ভুল বোঝাতে পারে। বড় ভাঙন মাঠে গিয়ে মিলিয়ে নিন।"))
            story += bullets(lines)
        elif b:
            story.append(st.p(say("The bank could not be measured clearly in both of the last two years.", "গত দুই বছরের ছবিতে পাড় পরিষ্কারভাবে মাপা যায়নি।")))
        if p:
            dry = sum(s["p"].get("recheck_status") == "still_dry" for s in areas.in_area(area, "pond"))
            back = sum(s["p"].get("recheck_status") == "water_back" for s in areas.in_area(area, "pond"))
            story += [st.p(say("Ponds and wetlands", "পুকুর ও জলাভূমি"), st.head),
                      *bullets([say(f"Still without water after the monsoon: {dry}.", f"বর্ষার পরও পানি নেই: {n(dry)}টি।"),
                                say(f"Water came back: {back}. These were taken off the list.", f"পানি ফিরেছে: {n(back)}টি। এগুলো তালিকা থেকে বাদ।")])]
        story += [st.p(say("Checked on the ground", "মাঠে গিয়ে যা পাওয়া গেছে"), st.head), *bullets([words.checks_line(field_checks.score(area), lang)])]
    for visits, head in ((banks, say("Riverbanks to visit first", "যে পাড়গুলো আগে দেখবেন")), (ponds, say("Ponds to visit first", "যে পুকুরগুলো আগে দেখবেন"))):
        if visits:
            story += [st.p(head, st.head), _Map(visits, lang, st, 70 * mm), Spacer(1, 2 * mm),
                      _table(_visit_rows(visits, lang), [10 * mm, 55 * mm, WIDTH - 107 * mm, 42 * mm], st)]
    story += [st.p(say("Please remember", "মনে রাখবেন"), st.head), st.p(escape(a["note"]), st.small),
              st.p(say("People are estimates from building and population maps: those living near the danger, not expected victims. Union borders on the map are old and rough.",
                       "মানুষের সংখ্যা বাড়ি ও জনসংখ্যার মানচিত্র থেকে করা অনুমান: যাঁরা বিপদের কাছে থাকেন, ক্ষতিগ্রস্তের সংখ্যা নয়। ইউনিয়নের সীমানা পুরোনো ও মোটামুটি।"), st.small)]
    return _build(story, f"HydroLens {season} monsoon {areas.names(area)['name']}", lang, st)


def spots_xlsx(area: dict[str, Any], lang: str) -> bytes | None:
    """Every warning in the area, the most urgent first, with plain column names."""
    say, sheets = words.say_in(lang), []
    place = lambda s: [areas.names(x)["name_bn" if lang == "bn" else "name"] for x in  # noqa: E731
                       ([areas.get(s["union"]), *areas.parents(areas.get(s["union"]))] if s["union"] else [])] or [None] * 3
    where = [say("District", "জেলা"), say("Upazila", "উপজেলা"), say("Union (rough)", "ইউনিয়ন (মোটামুটি)")]
    point = [say("Latitude", "অক্ষাংশ"), say("Longitude", "দ্রাঘিমাংশ"), say("Directions", "পথ")]
    levels = {"high": say("High", "বেশি"), "very_high": say("Very high", "খুব বেশি")}
    banks = sorted((s for s in areas.in_area(area, "bank") if areas.is_warning(s)), key=areas._urgency, reverse=True)
    ponds = sorted((s for s in areas.in_area(area, "pond") if areas.is_warning(s)), key=areas._urgency, reverse=True)
    if banks:
        rows: list[list[Any]] = [[say("Order", "ক্রম"), say("Code", "কোড"), *where, say("River and bank", "নদী ও পাড়"), say("Risk", "ঝুঁকি"),
                                  say("Chance of losing more than 50 m in a year (%)", "এক বছরে ৫০ মিটারের বেশি ভাঙার সম্ভাবনা (%)"),
                                  say("People close by, from", "কাছের মানুষ, অন্তত"), say("People close by, to", "কাছের মানুষ, সর্বোচ্চ"),
                                  say("Schools close by", "কাছের স্কুল"), say("Newest picture (year)", "সর্বশেষ ছবি (সাল)"), *point]]
        for i, s in enumerate(banks, 1):
            p = s["p"]
            rows.append([i, s["code"], *reversed(place(s)), words.spot_name(s, lang), levels[p["level"]], p["p_retreat_gt50m_pct"],
                         p.get("people_low"), p.get("people_high"), p.get("schools_in_band"), p.get("last_year"), s["lat"], s["lon"], directions(s)])
        sheets.append((say("Riverbanks", "নদীতীর"), rows, [8, 12, 16, 18, 22, 28, 12, 20, 14, 14, 12, 14, 12, 12, 60], True))
    if ponds:
        sure = {"strong": say("Stronger", "জোরালো"), "possible": say("Weaker", "দুর্বল")}
        again = {"still_dry": say("Still dry after the monsoon", "বর্ষার পরও শুকনা"), "mixed": say("Not clear", "পরিষ্কার নয়")}
        rows = [[say("Order", "ক্রম"), say("Code", "কোড"), *where, say("Warning", "সতর্কতা"), say("Size (decimal)", "আয়তন (শতাংশ)"),
                 say("Last check", "শেষ দেখা"), say("Picture before", "আগের ছবি"), say("Picture after", "পরের ছবি"), *point]]
        for i, s in enumerate(ponds, 1):
            p = s["p"]
            rows.append([i, s["code"], *reversed(place(s)), sure.get(p.get("tier")), round((p.get("area_m2") or 0) / 40.47, 1),
                         again.get(p.get("recheck_status")), p.get("before"), p.get("after"), s["lat"], s["lon"], directions(s)])
        sheets.append((say("Ponds", "পুকুর"), rows, [8, 12, 16, 18, 22, 14, 14, 26, 14, 14, 12, 12, 60], True))
    if not sheets:
        return None
    a = words.answer(areas.facts(area), lang)
    about = [[f"HydroLens · {_place_name(area, lang)} · {_today(lang)}"], [a["note"]],
             [say("The most urgent are first: the chance of erosion times the people close by.", "সবচেয়ে জরুরিগুলো আগে: ভাঙার সম্ভাবনা ও কাছের মানুষের সংখ্যা মিলিয়ে।")],
             [say("Each riverbank row is a stretch of about 250 m. People live near the danger; they are not expected victims.",
                  "নদীতীরের প্রতিটি সারি প্রায় ২৫০ মিটার পাড়। মানুষের সংখ্যা মানে যাঁরা বিপদের কাছে থাকেন, ক্ষতিগ্রস্তের সংখ্যা নয়।")],
             [say("Check on the ground before any decision.", "সিদ্ধান্তের আগে মাঠে গিয়ে দেখুন।")]]
    return xlsx.workbook([*sheets, (say("About", "পড়ুন"), about, [110], False)])
