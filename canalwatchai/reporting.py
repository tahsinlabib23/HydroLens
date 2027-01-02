from __future__ import annotations

import math
from io import BytesIO
from typing import Any

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.graphics.shapes import Circle, Drawing, Line, PolyLine, String
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether, PageBreak
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from pathlib import Path
from xml.sax.saxutils import escape

from .dates import picture_day
from .land_units import estimated_land_units


_DASH_TRANSLATION = str.maketrans({character: "-" for character in "\u2010\u2011\u2012\u2013\u2014\u2015\u2212"})


def _paragraph(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(text.translate(_DASH_TRANSLATION), style)


# Bangla: Noto Sans Bengali, Bengali + Latin subsets merged (SIL OFL 1.1), + HarfBuzz shaping so conjuncts and vowel signs join correctly.
_FONT_DIR = Path(__file__).resolve().parent / "fonts"


def _bangla_fonts() -> tuple[str, str] | None:
    try:
        import uharfbuzz  # noqa: F401  (ReportLab uses it for shaping)
        if "NotoBengali" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("NotoBengali", str(_FONT_DIR / "NotoSansBengali-Regular.ttf")))
            pdfmetrics.registerFont(TTFont("NotoBengali-Bold", str(_FONT_DIR / "NotoSansBengali-Bold.ttf")))
            pdfmetrics.registerFontFamily("NotoBengali", normal="NotoBengali", bold="NotoBengali-Bold",
                                          italic="NotoBengali", boldItalic="NotoBengali-Bold")
        return "NotoBengali", "NotoBengali-Bold"
    except Exception:  # fonts or shaping missing: the summary is printed in English only
        return None


def _bn_markup(text: str) -> str:
    """Bangla lines use one merged Noto Sans Bengali font (Bengali + Latin subsets), so no font switching is needed."""
    return text


def _ha_text(m2: float) -> str:
    units = estimated_land_units(m2)
    return (f"{m2 / 10000:,.2f} ha · {units['area_decimal_estimate']:,.0f} decimal · "
            f"{units['area_katha_estimate']:,.0f} katha")


def _bn_digits(text: str) -> str:
    return text.translate(str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯"))


def _summary_page(region: dict[str, Any], result: dict[str, Any]) -> list:
    """Page 1: a plain bilingual (English + Bangla) summary anyone can read."""
    bn = _bangla_fonts()
    base = getSampleStyleSheet()
    ink = colors.HexColor("#14211c")
    en_title = ParagraphStyle("SumTitle", parent=base["Title"], fontName="Helvetica-Bold", fontSize=18,
                              leading=22, alignment=0, textColor=colors.HexColor("#0a4a3c"), spaceAfter=1*mm)
    en_h = ParagraphStyle("SumH", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=12, leading=15,
                          textColor=colors.HexColor("#0a4a3c"), spaceBefore=4*mm, spaceAfter=1*mm, keepWithNext=1)
    en_b = ParagraphStyle("SumB", parent=base["BodyText"], fontName="Helvetica", fontSize=10, leading=13.5,
                          textColor=ink, spaceAfter=0.8*mm)
    en_cell = ParagraphStyle("SumCell", parent=en_b, fontSize=9.5, leading=12.5, spaceAfter=0)
    if bn:
        bn_title = ParagraphStyle("SumTitleBn", parent=en_title, fontName=bn[1], fontSize=15, leading=24, shaping=1)
        bn_h = ParagraphStyle("SumHBn", parent=en_h, fontName=bn[1], fontSize=11, leading=17, spaceBefore=0, shaping=1)
        bn_b = ParagraphStyle("SumBBn", parent=en_b, fontName=bn[0], fontSize=10, leading=16, shaping=1)
        bn_cell = ParagraphStyle("SumCellBn", parent=bn_b, fontSize=9.5, leading=15, spaceAfter=0)
    warn_bg = colors.HexColor("#fdf1e7")

    def both(en: str, bn_text: str, en_style, bn_style_name: str) -> list:
        out = [_paragraph(en, en_style)]
        if bn:
            out.append(Paragraph(_bn_markup(bn_text), {"title": bn_title, "h": bn_h, "b": bn_b}[bn_style_name]))
        return out

    def cell(en: str, bn_text: str | None = None, bold: bool = False) -> list:
        tag = (lambda t: f"<b>{t}</b>") if bold else (lambda t: t)
        out = [_paragraph(tag(en), en_cell)]
        if bn and bn_text:
            out.append(Paragraph(_bn_markup(bn_text), bn_cell))
        return out

    label = escape(str(region.get("label", "")))
    place_bits = [str(region.get(k) or "") for k in ("upazila", "district")]
    place = escape(", ".join(b for b in place_bits if b and "Nationwide" not in b))
    before = picture_day(result.get("before"))
    after = picture_day(result.get("after"))
    metrics = result.get("metrics", {}) or {}

    story: list = []
    story += both(f"HydroLens: satellite check of {label}", f"হাইড্রোলেন্স: {label} এলাকার স্যাটেলাইট পর্যবেক্ষণ", en_title, "title")
    if place:
        story.append(_paragraph(place, en_b))

    warn_rows = [cell("<b>Early warning only.</b> This comes from free satellite images and has not been checked on the ground. "
                      "It is not an official flood warning, a legal boundary or proof of who did what.",
                      "<b>এটি শুধু প্রাথমিক সতর্কতা।</b> বিনামূল্যের স্যাটেলাইট ছবি থেকে তৈরি, মাঠে যাচাই করা হয়নি। "
                      "এটি সরকারি বন্যা সতর্কতা, আইনি সীমানা বা কারও দোষের প্রমাণ নয়।")]
    warn = Table([warn_rows], colWidths=[174*mm])
    warn.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), warn_bg),
                              ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#e2b48f")),
                              ("LEFTPADDING", (0, 0), (-1, -1), 7), ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                              ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
    story += [Spacer(1, 2*mm), warn]

    # When, and how clear the images were
    overlap = (result.get("data_quality") or {}).get("cloud_free_overlap_percent")
    story += both("What was compared", "কী তুলনা করা হয়েছে", en_h, "h")
    story.append(_paragraph(
        f"Satellite images from <b>{escape(before)}</b> and <b>{escape(after)}</b>"
        + (f". {overlap}% of the area was clear of cloud in both." if overlap is not None else "."), en_b))
    if bn:
        story.append(Paragraph(_bn_markup(
            f"<b>{_bn_digits(escape(before))}</b> এবং <b>{_bn_digits(escape(after))}</b> তারিখের স্যাটেলাইট ছবি"
            + (f"। দুই ছবিতেই এলাকার {_bn_digits(str(overlap))}% মেঘমুক্ত ছিল।" if overlap is not None else "।")), bn_b))

    # Main findings
    findings = [
        ("water_to_land_change", "Water that became land", "পানি থেকে মাটি হয়েছে",
         "filling, a new sandbar or a shrinking canal", "ভরাট, নতুন চর বা খাল সরু হওয়া"),
        ("new_water_extent", "Land that became water", "মাটি থেকে পানি হয়েছে",
         "riverbank or sandbar washed away, or flooding", "তীর বা চর ভাঙন, বা জলাবদ্ধতা"),
        ("possible_vegetation_blockage", "Water covered by plants", "পানি গাছপালায় ঢাকা",
         "for example water hyacinth", "যেমন কচুরিপানা"),
        ("possible_bare_or_built_fill", "Bare earth or new building", "খালি মাটি বা নতুন স্থাপনা",
         "possible earth filling or construction", "সম্ভাব্য মাটি ভরাট বা নির্মাণ"),
    ]
    rows = [[cell("<b>What changed</b>", "<b>কী বদলেছে</b>"), cell("<b>How much</b>", "<b>কতটুকু</b>")]]
    for key, en, bn_t, en_hint, bn_hint in findings:
        value = metrics.get(key) or {}
        if not value:
            continue
        m2 = float(value.get("area_m2", 0) or 0)
        rows.append([cell(f"<b>{en}</b> ({en_hint})", f"{bn_t} ({bn_hint})"), cell(_ha_text(m2))])
    story += both("What the satellites found", "স্যাটেলাইটে যা পাওয়া গেছে", en_h, "h")
    table = Table(rows, colWidths=[104*mm, 70*mm], repeatRows=1)
    table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e6f0eb")),
                               ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#c9d6cf")),
                               ("VALIGN", (0, 0), (-1, -1), "TOP"),
                               ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                               ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    story.append(table)
    story.append(_paragraph("1 decimal ≈ 40.47 m², 1 katha ≈ 66.9 m² (Ministry of Land standard; local records can differ).", en_b))

    # Biggest spots, with a centre point people can type into a phone map
    locator = result.get("screened_candidate_locations") or {}
    spots = []
    for group in locator.get("classes", []) or []:
        for feature in group.get("features", []) or []:
            bounds = feature.get("bbox_wgs84") or []
            if len(bounds) == 4:
                lat, lon = feature.get("point") or ((bounds[1] + bounds[3]) / 2, (bounds[0] + bounds[2]) / 2)
                spots.append((float(feature.get("area_m2", 0) or 0), str(group.get("label", group.get("class", ""))), lat, lon))
    def plain_type(raw: str) -> tuple[str, str]:
        k = raw.lower()
        if "land-to-water" in k:
            return "Land became water", "মাটি থেকে পানি"
        if "veget" in k or "plant" in k:
            return "Covered by plants", "গাছপালায় ঢাকা"
        if "bare" in k or "built" in k:
            return "Bare earth or building", "খালি মাটি বা স্থাপনা"
        if "water" in k and "land" in k:
            return "Water became land", "পানি থেকে মাটি"
        return escape(raw), ""

    if spots:
        spots.sort(key=lambda r: -r[0])
        merged: list[list] = []  # one row per place: the same spot often appears under two change types
        for m2, cls, lat, lon in spots:
            for row in merged:
                if abs(row[2] - lat) < 0.0006 and abs(row[3] - lon) < 0.0006:
                    if plain_type(cls) not in row[1]:
                        row[1].append(plain_type(cls))
                    break
            else:
                merged.append([m2, [plain_type(cls)], lat, lon])
        story += both("Biggest spots to visit", "সবচেয়ে বড় যে জায়গাগুলো দেখতে হবে", en_h, "h")
        spot_rows = [[cell("<b>#</b>"), cell("<b>Type</b>", "<b>ধরন</b>"), cell("<b>Size</b>", "<b>আয়তন</b>"),
                      cell("<b>Centre (GPS)</b>", "<b>কেন্দ্র (জিপিএস)</b>")]]
        for i, (m2, types, lat, lon) in enumerate(merged[:6], start=1):
            spot_rows.append([cell(str(i)), cell(" + ".join(t[0] for t in types), " + ".join(t[1] for t in types if t[1])),
                              cell(_ha_text(m2)), cell(f"{lat:.5f}, {lon:.5f}")])
        st = Table(spot_rows, colWidths=[9*mm, 52*mm, 70*mm, 43*mm], repeatRows=1)
        st.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e6f0eb")),
                                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#c9d6cf")),
                                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                                ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                                ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
        story.append(st)
        story.append(_paragraph("Type the centre into Google Maps or any phone map to find the spot. Full outlines are in the appendix.", en_b))

    story += both("What to do next", "এখন কী করবেন", en_h, "h")
    steps = [
        ("Visit the biggest spots, or ask someone local, and take photos.",
         "সবচেয়ে বড় জায়গাগুলো সরেজমিনে দেখুন বা স্থানীয় কাউকে জিজ্ঞেস করুন, এবং ছবি তুলুন।"),
        ("Send what you find through Citizen Reports in HydroLens.",
         "যা দেখলেন তা হাইড্রোলেন্সের নাগরিক রিপোর্টে পাঠান।"),
        ("For filling of a canal, pond or wetland, inform the upazila office, the city corporation, RAJUK, the Department of Environment or BWDB.",
         "খাল, পুকুর বা জলাশয় ভরাট হলে উপজেলা অফিস, সিটি কর্পোরেশন, রাজউক, পরিবেশ অধিদপ্তর বা পানি উন্নয়ন বোর্ডকে জানান।"),
        ("For floods, follow official FFWC and BWDB warnings.",
         "বন্যার জন্য সরকারি বন্যা পূর্বাভাস ও সতর্কীকরণ কেন্দ্র (FFWC) ও পানি উন্নয়ন বোর্ডের সতর্কতা মেনে চলুন।"),
    ]
    for i, (en, bn_t) in enumerate(steps, start=1):
        story.append(_paragraph(f"{i}. {en}", en_b))
        if bn:
            story.append(Paragraph(_bn_markup(f"{_bn_digits(str(i))}. {bn_t}"), bn_b))
    story.append(_paragraph(
        f"<font color='#526173'>Analysis {escape(str(result.get('id', '')))} · created {escape(str(result.get('created_at', ''))[:16])}. "
        "Technical details, sources and limitations follow on the next pages.</font>", en_b))
    return story


def _water_history_chart(history: dict[str, Any]) -> Drawing | None:
    annual = history.get("annual_history") or []
    monthly = history.get("monthly_history") or []
    if not annual and not monthly:
        return None
    width, height = 170 * mm, 36 * mm
    drawing = Drawing(width, height)
    left, right, bottom, top = 24 * mm, width - 5 * mm, 8 * mm, height - 7 * mm
    x_min, x_max = 1984.0, 2025.0

    def x_of(value: float) -> float:
        return left + (value - x_min) / (x_max - x_min) * (right - left)

    def y_of(value: float) -> float:
        return bottom + max(0.0, min(100.0, value)) / 100 * (top - bottom)

    for value in (0, 50, 100):
        y = y_of(value)
        drawing.add(Line(left, y, right, y, strokeColor=colors.HexColor("#dfe6df"), strokeWidth=0.45))
        drawing.add(String(left - 2, y - 2, f"{value}%", fontName="Helvetica", fontSize=6.5,
                           textAnchor="end", fillColor=colors.HexColor("#77847a")))
    boundary = x_of(2021.5)
    drawing.add(Line(boundary, bottom, boundary, top, strokeColor=colors.HexColor("#9ba89d"),
                     strokeWidth=0.65, strokeDashArray=[2, 2]))
    for year in (1984, 2000, 2024):
        drawing.add(String(x_of(float(year)), 1, str(year), fontName="Helvetica", fontSize=6.5,
                           textAnchor="middle", fillColor=colors.HexColor("#77847a")))
    drawing.add(String(left, height - 4 * mm, "Observed open-water share", fontName="Helvetica-Bold",
                       fontSize=7.2, fillColor=colors.HexColor("#52665a")))

    def add_series(rows: list[dict[str, Any]], color, *, monthly_series: bool) -> None:
        points: list[tuple[float, float, float]] = []
        for row in rows:
            if float(row.get("observed_coverage_percent", 0)) < 50:
                continue
            value = row.get("water_share_of_observed_percent")
            if value is None:
                continue
            period = str(row.get("period", ""))
            if monthly_series:
                try:
                    year_text, month_text = period.split("-")
                    time_value = int(year_text) + (int(month_text) - 0.5) / 12
                except (ValueError, TypeError):
                    continue
            else:
                try:
                    time_value = float(period)
                except (ValueError, TypeError):
                    continue
            points.append((time_value, float(value), float(row.get("observed_coverage_percent", 0))))
        points.sort(key=lambda point: point[0])
        segments: list[list[tuple[float, float]]] = []
        current: list[tuple[float, float]] = []
        previous_time: float | None = None
        max_gap = 0.18 if monthly_series else 2.01
        for time_value, water_share, _coverage in points:
            chart_point = (x_of(time_value), y_of(water_share))
            if previous_time is not None and time_value - previous_time > max_gap:
                if len(current) > 1:
                    segments.append(current)
                current = []
            current.append(chart_point)
            previous_time = time_value
        if len(current) > 1:
            segments.append(current)
        for segment in segments:
            drawing.add(PolyLine([coordinate for point in segment for coordinate in point],
                                 strokeColor=color, strokeWidth=1.3, strokeLineCap=1, strokeLineJoin=1))
        for time_value, water_share, _coverage in points:
            drawing.add(Circle(x_of(time_value), y_of(water_share), 1.25, fillColor=color,
                               strokeColor=color, strokeWidth=0.3))

    add_series(annual, colors.HexColor("#3e7884"), monthly_series=False)
    add_series(monthly, colors.HexColor("#b17b3f"), monthly_series=True)
    drawing.add(Line(width - 65 * mm, height - 2 * mm, width - 58 * mm, height - 2 * mm,
                     strokeColor=colors.HexColor("#3e7884"), strokeWidth=1.4))
    drawing.add(String(width - 56 * mm, height - 4 * mm, "Annual", fontName="Helvetica", fontSize=6.5,
                       fillColor=colors.HexColor("#52665a")))
    drawing.add(Line(width - 33 * mm, height - 2 * mm, width - 26 * mm, height - 2 * mm,
                     strokeColor=colors.HexColor("#b17b3f"), strokeWidth=1.4))
    drawing.add(String(width - 24 * mm, height - 4 * mm, "Monthly", fontName="Helvetica", fontSize=6.5,
                       fillColor=colors.HexColor("#52665a")))
    return drawing


def _feature_spectral_history_chart(history: dict[str, Any]) -> Drawing | None:
    rows = history.get("points") or []
    if not rows:
        return None
    chartable = 0
    for row in rows:
        try:
            coverage = float(row.get("valid_coverage_percent", 0))
            pixels = int(row.get("valid_pixel_count", 0))
        except (TypeError, ValueError):
            continue
        if row.get("status") == "available" and pixels >= 3 and coverage >= 50:
            chartable += 1
    if not chartable:
        return None

    width, height = 170 * mm, 88 * mm
    drawing = Drawing(width, height)
    left, right = 17 * mm, width - 4 * mm
    index_top, index_bottom = height - 15 * mm, height - 43 * mm
    water_top, water_bottom = height - 56 * mm, 12 * mm

    def x_of(index: int) -> float:
        return left + index / max(1, len(rows) - 1) * (right - left)

    def finite_value(row: dict[str, Any], key: str, multiplier: float = 1.0) -> float | None:
        try:
            coverage = float(row.get("valid_coverage_percent", 0))
            pixels = int(row.get("valid_pixel_count", 0))
            value = float(row[key]) * multiplier
        except (KeyError, TypeError, ValueError):
            return None
        if (row.get("status") != "available" or pixels < 3 or coverage < 50
                or not math.isfinite(value)):
            return None
        return value

    def add_segments(key: str, color, y_of, multiplier: float = 1.0) -> None:
        segment: list[tuple[float, float]] = []
        previous_index: int | None = None
        for index, row in enumerate(rows):
            value = finite_value(row, key, multiplier)
            if value is None:
                if len(segment) > 1:
                    drawing.add(PolyLine([coordinate for point in segment for coordinate in point],
                                         strokeColor=color, strokeWidth=1.1, strokeLineCap=1,
                                         strokeLineJoin=1))
                segment = []
                previous_index = None
                continue
            if previous_index is not None and index - previous_index > 1:
                if len(segment) > 1:
                    drawing.add(PolyLine([coordinate for point in segment for coordinate in point],
                                         strokeColor=color, strokeWidth=1.1, strokeLineCap=1,
                                         strokeLineJoin=1))
                segment = []
            clamped = max(-1.0, min(1.0, value)) if y_of == index_y else max(0.0, min(100.0, value))
            point = (x_of(index), y_of(clamped))
            segment.append(point)
            previous_index = index
            drawing.add(Circle(point[0], point[1], 1.1, fillColor=color, strokeColor=color, strokeWidth=0.25))
        if len(segment) > 1:
            drawing.add(PolyLine([coordinate for point in segment for coordinate in point],
                                 strokeColor=color, strokeWidth=1.1, strokeLineCap=1,
                                 strokeLineJoin=1))

    def index_y(value: float) -> float:
        return index_bottom + ((value + 1.0) / 2.0) * (index_top - index_bottom)

    def water_y(value: float) -> float:
        return water_bottom + (value / 100.0) * (water_top - water_bottom)

    for value in (-1.0, 0.0, 1.0):
        y = index_y(value)
        drawing.add(Line(left, y, right, y, strokeColor=colors.HexColor("#dfe6df"), strokeWidth=0.4))
        drawing.add(String(left - 2, y - 2, f"{value:g}", fontName="Helvetica", fontSize=5.5,
                           textAnchor="end", fillColor=colors.HexColor("#77847a")))
    for value in (0, 50, 100):
        y = water_y(float(value))
        drawing.add(Line(left, y, right, y, strokeColor=colors.HexColor("#dfe6df"), strokeWidth=0.4))
        drawing.add(String(left - 2, y - 2, f"{value}%", fontName="Helvetica", fontSize=5.5,
                           textAnchor="end", fillColor=colors.HexColor("#77847a")))

    index_series = [
        ("MNDWI", "mndwi_mean", colors.HexColor("#287d8a")),
        ("NDVI", "ndvi_mean", colors.HexColor("#4b8b4c")),
        ("NDBI", "ndbi_mean", colors.HexColor("#b27935")),
        ("BSI", "bsi_mean", colors.HexColor("#8b6499")),
    ]
    water_series = [
        ("MNDWI water share", "water_share_percent", 1.0, colors.HexColor("#b93c2c")),
        ("Water-equivalent fraction", "water_fraction_mean", 100.0, colors.HexColor("#376eb1")),
    ]
    drawing.add(String(left, height - 4 * mm, "Spectral indices (unitless)", fontName="Helvetica-Bold",
                       fontSize=7, fillColor=colors.HexColor("#52665a")))
    legend_x = left + 39 * mm
    for label, _key, color in index_series:
        drawing.add(Line(legend_x, height - 3.2 * mm, legend_x + 4 * mm, height - 3.2 * mm,
                         strokeColor=color, strokeWidth=1.2))
        drawing.add(String(legend_x + 5 * mm, height - 4 * mm, label, fontName="Helvetica",
                           fontSize=5.5, fillColor=colors.HexColor("#52665a")))
        legend_x += 27 * mm
        add_segments(_key, color, index_y)

    drawing.add(String(left, height - 48 * mm, "Water indicators (%)", fontName="Helvetica-Bold",
                       fontSize=7, fillColor=colors.HexColor("#52665a")))
    legend_x = left + 39 * mm
    for label, key, multiplier, color in water_series:
        drawing.add(Line(legend_x, height - 47.2 * mm, legend_x + 4 * mm, height - 47.2 * mm,
                         strokeColor=color, strokeWidth=1.2))
        drawing.add(String(legend_x + 5 * mm, height - 48 * mm, label, fontName="Helvetica",
                           fontSize=5.5, fillColor=colors.HexColor("#52665a")))
        legend_x += 55 * mm
        add_segments(key, color, water_y, multiplier)

    for index, row in enumerate(rows):
        if index % 3 == 0 or index == len(rows) - 1:
            period = str(row.get("period", ""))
            label = period[-5:] if len(period) >= 7 else period
            drawing.add(String(x_of(index), 2.5 * mm, label, fontName="Helvetica", fontSize=5.2,
                               textAnchor="middle", fillColor=colors.HexColor("#77847a")))
    return drawing


def build_analysis_pdf(region: dict[str, Any], result: dict[str, Any], *,
                       feature_spectral_history: dict[str, Any] | None = None) -> bytes:
    buffer = BytesIO()
    document = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=18*mm, leftMargin=18*mm,
                                 topMargin=12*mm, bottomMargin=10*mm,
                                 title=f"HydroLens satellite check - {region['label']}")
    analysis_grid = result.get("analysis_grid") or {}
    grid_pixel_size_m = analysis_grid.get("pixel_size_m")
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(name="CWTitle", parent=styles["Title"], fontName="Helvetica-Bold",
                              fontSize=20, leading=24, textColor=colors.HexColor("#183e36"), alignment=0,
                              spaceAfter=5*mm))
    styles.add(ParagraphStyle(name="CWSection", parent=styles["Heading2"], fontSize=11.5, leading=13,
                              textColor=colors.HexColor("#24584d"), spaceBefore=2*mm, spaceAfter=0.6*mm,
                              keepWithNext=1))
    styles.add(ParagraphStyle(name="CWBody", parent=styles["BodyText"], fontSize=8.25, leading=10.1,
                              textColor=colors.HexColor("#31433c"), spaceAfter=0.6*mm))
    styles.add(ParagraphStyle(name="CWTable", parent=styles["BodyText"], fontSize=7, leading=8,
                              textColor=colors.HexColor("#31433c"), spaceAfter=0))
    styles.add(ParagraphStyle(name="CWWarn", parent=styles["BodyText"], fontName="Helvetica-Bold",
                              fontSize=8.5, leading=11, textColor=colors.HexColor("#873d2b"),
                              backColor=colors.HexColor("#f7e9df"), borderPadding=6, spaceBefore=1*mm, spaceAfter=1*mm))
    story = _summary_page(region, result) + [PageBreak(),
             _paragraph("Technical appendix (English)", styles["CWTitle"]),
             _paragraph("PRELIMINARY SATELLITE SCREENING · PENDING FIELD VERIFICATION · NOT LEGAL OR SAFETY-WARNING EVIDENCE", styles["CWWarn"]),
             _paragraph(escape(str(region["label"])), styles["Heading1"]),
             _paragraph(f"District: {escape(str(region['district']))} · Upazila: {escape(str(region['upazila']))} · "
                        f"AOI source: {escape(str(region['aoi_source']))}", styles["CWBody"]),
             _paragraph(f"AOI scope: {escape(str(result.get('aoi_scope', 'Approximate pilot review area; not an official boundary.')))}", styles["CWBody"]),
             _paragraph(f"Created: {result['created_at']} · Analysis: {result['id']} · Mode: {result['mode']}", styles["CWBody"]),
             _paragraph("Paired scenes", styles["CWSection"])]
    scene_rows = [["Role", "Collection", "Scene ID", "Acquisition (world time, UTC)"],
                  ["Reference", result["before"]["collection"], result["before"]["id"], result["before"]["datetime"]],
                  ["Comparison", result["after"]["collection"], result["after"]["id"], result["after"]["datetime"]]]
    radar_scenes = result.get("radar_scenes") or {}
    for role, label in (("reference", "Radar reference"), ("comparison", "Radar comparison")):
        scene = radar_scenes.get(role)
        if scene:
            scene_rows.append([label, scene.get("collection", "sentinel-1-rtc"),
                               scene.get("id", "Unavailable"), scene.get("datetime", "Unavailable")])
    scene_rows = [[_paragraph(escape(str(cell)).replace("_", "_<br/>"), styles["CWTable"]) for cell in row]
                  for row in scene_rows]
    table = Table(scene_rows, colWidths=[20*mm, 32*mm, 82*mm, 40*mm], repeatRows=1)
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e5eee7")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#183e36")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5ce")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
        ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5),
    ]))
    story += [table, _paragraph("Screening summary", styles["CWSection"])]
    metrics = result.get("metrics", {})
    def area(label: str, key: str) -> str:
        value = metrics.get(key, {}) or {}
        if not value:
            return {"possible_vegetation_blockage": "Not measured: radar alone cannot see plants",
                    "possible_high_vv_structure_backscatter_change": "N/A — no paired SAR structure proxy was available",
                    }.get(key, "Not measured in this check")
        units = estimated_land_units(float(value.get("area_m2", 0) or 0))
        return (f"{value.get('area_hectares', 0):,.4f} ha · {value.get('area_m2', 0):,.0f} m² · "
                f"{units['area_decimal_estimate']:,.2f} estimated decimal · "
                f"{units['area_katha_estimate']:,.2f} estimated katha")
    rows = [["Metric", "Screening result"],
            ["Water-to-land screen", area("", "water_to_land_change")],
            ["New-water extent", area("", "new_water_extent")],
            ["Possible vegetation/sediment blockage", area("", "possible_vegetation_blockage")],
            ["Possible bare/built change", area("", "possible_bare_or_built_fill")],
            ["High-VV structure proxy", area("", "possible_high_vv_structure_backscatter_change")],
            ["MNDWI water threshold", f"{(result.get('thresholds') or {}).get('mndwi_water', 'N/A')} · {(result.get('thresholds') or {}).get('mndwi_water_source', 'source not recorded')}"],
            ["Valid optical overlap", f"{result.get('data_quality', {}).get('cloud_free_overlap_percent') if result.get('data_quality', {}).get('cloud_free_overlap_percent') is not None else 'N/A'}%"],
            ["SAR valid overlap", f"{result.get('data_quality', {}).get('radar_valid_overlap_percent') if result.get('data_quality', {}).get('radar_valid_overlap_percent') is not None else 'N/A'}%"]]
    if metrics.get("subpixel_water_equivalent_area_loss") is not None:
        rows.append(["NIR/SWIR unmixed water-equivalent decline",
                     area("", "subpixel_water_equivalent_area_loss")])
        rows.append(["NDBI-supported water-equivalent decline",
                     area("", "subpixel_ndbi_supported_water_equivalent_area_loss")])
        if metrics.get("subpixel_sar_structure_supported_water_equivalent_area_loss") is not None:
            rows.append(["NDBI + SAR-structure-supported decline",
                         area("", "subpixel_sar_structure_supported_water_equivalent_area_loss")])
    validation = result.get("field_validation_context") or {}
    validation_metrics = validation.get("metrics") or {}
    validation_counts = validation.get("counts") or {}
    if validation.get("status") in {"no_eligible_labels", "no_holdout_labels"}:
        validation_summary = "No time-matched field-verified holdout open-water / bare-fill / built-surface labels"
    elif validation.get("status") == "unavailable":
        validation_summary = str(validation.get("reason", "Unavailable"))
    else:
        accuracy = validation_metrics.get("accuracy")
        accuracy_text = f"{float(accuracy) * 100:.1f}%" if accuracy is not None else "N/A"
        accuracy_envelopes = validation_counts.get("point_accuracy_envelope_records", 0)
        center_points = validation_counts.get("point_center_pixel_records", 0)
        excluded_accuracy_envelopes = (validation_counts.get("excluded_incomplete_accuracy_support", 0)
                                       + validation_counts.get("excluded_spatially_ambiguous_accuracy_support", 0))
        validation_summary = (f"{validation.get('status', 'unavailable')} · {validation_counts.get('used', 0)} holdout labels · "
                              f"accuracy {accuracy_text} · point support: {accuracy_envelopes} accuracy envelopes, "
                              f"{center_points} center pixels, {excluded_accuracy_envelopes} incomplete/mixed envelopes excluded")
    rows.append(["Reviewed-label water comparison", validation_summary])
    preprocessing = result.get("radar_preprocessing") or {}
    if preprocessing:
        filter_name = preprocessing.get("speckle_filter", "none")
        if filter_name == "lee_sigma":
            filter_label = (f"Lee Sigma · {preprocessing.get('window_size_pixels')}×{preprocessing.get('window_size_pixels')} px · "
                            f"ENL assumption {preprocessing.get('equivalent_looks_assumption')} · "
                            f"{preprocessing.get('sigma_multiplier')}σ")
        else:
            filter_label = "None"
        rows.append(["SAR preprocessing", filter_label])
    if metrics.get("sar_after_sdwi_mean") is not None:
        rows.append(["Sentinel-1 SDWI · comparison mean / change",
                     f"{metrics['sar_after_sdwi_mean']} / {metrics.get('sar_sdwi_change_mean', 'N/A')}"])
    rows = [[_paragraph(escape(str(cell)), styles["CWBody"]) for cell in row] for row in rows]
    metric_table = Table(rows, colWidths=[85*mm, 90*mm], repeatRows=1)
    metric_table.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e5eee7")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5ce")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    story += [metric_table]
    locator = result.get("screened_candidate_locations") or {}
    story.append(_paragraph("Candidate coordinate locator", styles["CWSection"]))
    if locator.get("status") == "available":
        locator_rows = [["Screening class", "Rank", "Area estimate", "Source cells", "WGS84 bounding box (west, south to east, north)"]]
        for group in locator.get("classes", []):
            for rank, feature in enumerate(group.get("features", []), start=1):
                bounds = feature.get("bbox_wgs84") or []
                bbox_text = ", ".join(f"{float(value):.6f}" for value in bounds) if len(bounds) == 4 else "Unavailable"
                locator_rows.append([
                    group.get("label", group.get("class", "candidate")),
                    str(rank),
                    f"{float(feature.get('area_m2', 0)) / 10000:,.4f} ha",
                    f"{int(feature.get('source_pixel_count', 0)):,}",
                    bbox_text,
                ])
        locator_rows = [[_paragraph(escape(str(cell)), styles["CWTable"]) for cell in row]
                         for row in locator_rows]
        locator_table = Table(locator_rows, colWidths=[39*mm, 9*mm, 23*mm, 17*mm, 69*mm], repeatRows=1)
        locator_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e5eee7")),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5ce")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        story += [locator_table,
                  _paragraph(f"Coordinates are {escape(str(locator.get('coordinate_reference', 'WGS84')))}. "
                             f"The table shows up to {locator.get('limit_per_class', 5)} largest polygons per class; "
                             "area estimates are not additive across overlapping classes. "
                             f"{escape(str(locator.get('notice', '')))}", styles["CWBody"])]
    else:
        story.append(_paragraph(
            f"No water-to-land, bare/built, or vegetation/sediment candidate polygons were saved for this screen. "
            f"{escape(str(locator.get('notice', '')))}", styles["CWBody"]))
    if feature_spectral_history:
        history = feature_spectral_history
        feature_number = history.get("feature_index")
        feature_label = str(int(feature_number) + 1) if isinstance(feature_number, int) else "unavailable"
        feature_area = history.get("feature_area_m2")
        try:
            feature_area_text = f"{float(feature_area):,.1f} m²" if feature_area is not None else "unavailable"
        except (TypeError, ValueError):
            feature_area_text = "unavailable"
        coverage_text = (f"{history.get('months_with_50_percent_coverage', 0)} of "
                         f"{history.get('months_requested', len(history.get('points') or []))} months meet the "
                         "minimum pixel and 50% valid-coverage rule")
        feature_rows = [
            ["Candidate feature", f"{feature_label} · {history.get('feature_class', 'screening candidate')}"],
            ["Area estimate", feature_area_text],
            ["Monthly sample", f"{history.get('period_start', 'unavailable')} to {history.get('period_end', 'unavailable')}"],
            ["Usable coverage", coverage_text],
        ]
        feature_rows = [[_paragraph(escape(str(cell)), styles["CWBody"]) for cell in row]
                        for row in feature_rows]
        feature_table = Table(feature_rows, colWidths=[38 * mm, 137 * mm])
        feature_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f0f3ed")),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5ce")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        story += [_paragraph("Candidate monthly spectral sample", styles["CWSection"]),
                  _paragraph("This appendix describes one selected parent candidate from the saved analysis. It is not field verification, a calibrated probability, a legal boundary, or proof of filling or its cause.", styles["CWBody"]),
                  feature_table]
        history_chart = _feature_spectral_history_chart(history)
        if history_chart is not None:
            story.append(history_chart)
        else:
            story.append(_paragraph("No month met the feature-chart coverage rule, so no monthly spectral points are plotted.", styles["CWBody"]))
        story.append(_paragraph(escape(str(history.get("notice", ""))), styles["CWBody"]))
        story.append(_paragraph(
            f"Source: {escape(str(history.get('source', 'Sentinel-2 L2A scene history')))}. "
            "Low-coverage months are left out of the chart rather than interpolated. SWIR1 resampling and the generic water-fraction estimate are uncalibrated.",
            styles["CWBody"]))
    story += [_paragraph("Method and interpretation", styles["CWSection"]),
              _paragraph("This report summarizes a two-date, threshold-based change screen over an approximate pilot rectangle. It does not estimate a calibrated probability, predict future erosion or flooding, or establish the legal status of a parcel.", styles["CWBody"]),
              _paragraph("Water-screen metrics use field-verified holdout labels only. Calibration-role labels are excluded, and holdout geometries within 1,000 m of a calibration geometry are excluded. This reduces direct spatial leakage but does not prove independent or representative sampling; threshold calibration is a separate admin action and must not use the holdout results.", styles["CWBody"]),
              _paragraph(f"Processing: {result.get('fusion', {}).get('method', 'Not available')} · Water-class rule: {result.get('fusion', {}).get('classification_rule', 'not recorded')} · Grid: {result.get('analysis_grid', {}).get('crs')} at approximately {result.get('analysis_grid', {}).get('pixel_area_m2')} m²/pixel.", styles["CWBody"]),
              _paragraph((f"For optical pairs, the NIR/SWIR water-equivalent estimate uses a constrained two-endmember linear mixture with generic reflectance values. Endmembers and thresholds are not locally calibrated. Sentinel-2 SWIR is natively 20 m and resampled to the analysis grid (approximately {grid_pixel_size_m or 'unknown'} m cells); mapped subpixel features use full analysis-grid support cells and are not sub-pixel canal boundaries. NDBI and Sentinel-1 high-VV/VH-contrast support remain screening cues, not proof of filling or double-bounce scattering." if result.get("after", {}).get("collection") != "sentinel-1-rtc" else "No optical NIR/SWIR subpixel-water estimate is available for this SAR-only pair."), styles["CWBody"]),
              _paragraph("Sentinel-1 SDWI uses ln(10 × VV × VH) − 8 and is shown as a continuous diagnostic without a calibrated class threshold. Lee Sigma parameters are reported above and are not locally calibrated." if metrics.get("sar_after_sdwi_mean") is not None else "No paired Sentinel-1 input was used; no SDWI value is reported.", styles["CWBody"]),
              _paragraph("Area-unit equivalents use the Ministry of Land's approximate standards (1 decimal ≈ 40.47 m²; 1 katha ≈ 66.9 m²). Check the applicable local land-record convention. Every area here is an imagery-based screening estimate, not a parcel measurement.", styles["CWBody"])]
    historical = result.get("historical_surface_water_context", {}) or {}
    occurrence = historical.get("occurrence") or {}
    seasonality = historical.get("seasonality_2024") or {}
    transitions = historical.get("transitions_1984_2024") or {}
    lost_permanent = next((item for item in transitions.get("classes", []) if item.get("code") == 3), {})
    story.append(KeepTogether([
        _paragraph("Historical water context", styles["CWSection"]),
        _paragraph(
            f"JRC GSW 1984–2024 mean occurrence: {occurrence.get('mean', 'not available')}% · "
            f"2024 seasonality mean: {seasonality.get('mean', 'not available')} months · "
            f"lost-permanent transition class: {lost_permanent.get('percent_of_categorized_pixels', 'not available')}% of categorized pixels · "
            f"source status: {historical.get('status', 'not available')}. This is historical context at the source raster resolution, not current-scene evidence or a parcel boundary.",
            styles["CWBody"]),
    ]))
    history = result.get("water_history_context", {}) or {}
    annual_count = int(history.get("annual_available_count", 0) or 0)
    monthly_count = int(history.get("monthly_available_count", 0) or 0)
    trend = history.get("annual_water_area_trend") or {}
    latest_month = (history.get("monthly_history") or [])
    latest_month_text = latest_month[-1].get("period", "not installed") if latest_month else "not installed"
    trend_text = "No coverage-filtered annual trend was available."
    if trend:
        trend_text = (f"Exploratory water-area slope {trend.get('linear_water_area_slope_ha_per_year')} ha/year "
                      f"across {trend.get('years_used')} years with at least {trend.get('coverage_threshold_percent')}% AOI coverage. "
                      "This is not a bank-retreat rate or forecast.")
    chart = _water_history_chart(history)
    story.append(_paragraph("Water persistence chronology", styles["CWSection"]))
    story.append(_paragraph(
        f"JRC annual water classes: {annual_count}/38 maps (1984–2021). JRC v1.5 monthly water classes: "
        f"{monthly_count}/36 maps (2022–2024); latest installed month: {escape(str(latest_month_text))}. "
        f"{escape(trend_text)} Water share is calculated only over observed cells.", styles["CWBody"]))
    if chart is not None:
        story.append(chart)
        story.append(_paragraph(
            "Annual classifications and monthly water detections are separate series; the vertical break marks the source-period transition. "
            f"{escape(str(history.get('method_caveat', '')))} {escape(str(history.get('scope', '')))}",
            styles["CWBody"]))
    else:
        story.append(_paragraph(
            f"No local chronology clips are installed. {escape(str(history.get('scope', '')))}",
            styles["CWBody"]))
    persistence = result.get("water_persistence_context", {}) or {}
    monthly_streak = persistence.get("monthly") or {}
    annual_streak = persistence.get("annual") or {}
    if monthly_streak.get("status") == "available" or annual_streak.get("status") == "available":
        streak_parts = []
        if monthly_streak.get("status") == "available":
            monthly_thresholds = monthly_streak.get("threshold_shares_percent", {})
            streak_parts.append(
                f"monthly to {monthly_streak.get('latest_source_map')} (coverage "
                f"{monthly_streak.get('latest_period_coverage_percent')}%): median/P90 "
                f"{monthly_streak.get('median_streak')}/{monthly_streak.get('p90_streak')} months; "
                f">=12 months on {monthly_thresholds.get('12')}% of observed area"
            )
        if annual_streak.get("status") == "available":
            annual_thresholds = annual_streak.get("threshold_shares_percent", {})
            streak_parts.append(
                f"annual to {annual_streak.get('latest_source_map')} (coverage "
                f"{annual_streak.get('latest_period_coverage_percent')}%): median/P90 "
                f"{annual_streak.get('median_streak')}/{annual_streak.get('p90_streak')} years; "
                f">=5 years on {annual_thresholds.get('5')}% of observed area"
            )
        story.append(_paragraph(
            "<b>Observed non-water run lengths:</b> " + "; ".join(escape(part) for part in streak_parts) + ". "
            "These runs count consecutive JRC non-water classes; water is zero and latest-map unobserved pixels are excluded. "
            "The separate source periods end in 2021 and 2024. This is not land/soil age or a forecast.",
            styles["CWBody"]))
    soil = result.get("soilgrids_context", {}) or {}
    soil_layers = soil.get("layers", {}) or {}
    story.append(_paragraph("Other background data", styles["CWTitle"]))
    story.append(_paragraph("Reference layers for context only. None of them changes the satellite findings above.", styles["CWBody"]))
    story.append(_paragraph("Soil and terrain reference context", styles["CWSection"]))
    if soil.get("status") in ("available", "partial"):
        def soil_stat(code: str) -> str:
            layer = soil_layers.get(code) or {}
            if not layer:
                return "not available"
            return (f"spatial median {layer.get('spatial_median')} {layer.get('units')} across "
                    f"{layer.get('valid_cell_count')} nonzero predicted cells; spatial P10–P90 "
                    f"{layer.get('spatial_p10')}–{layer.get('spatial_p90')} {layer.get('units')}; "
                    f"{layer.get('zero_value_cells_excluded', 0)} zero-valued cells excluded")

        story.append(_paragraph(
            f"{escape(str(soil.get('source', 'ISRIC SoilGrids')))} · {escape(str(soil.get('depth', '0–5 cm')))} · "
            f"{escape(str(soil.get('resolution_m', 250)))} m · {escape(str(soil.get('prediction_quantile', 'Q0.5')))}. "
            f"Soil organic carbon: {escape(soil_stat('soc'))}. Clay: {escape(soil_stat('clay'))}. "
            f"License: {escape(str(soil.get('license', 'CC BY 4.0')))}. {escape(str(soil.get('scope', '')))}",
            styles["CWBody"]))
    else:
        story.append(_paragraph(
            f"No local SoilGrids subset is installed for this area. {escape(str(soil.get('scope', '')))}",
            styles["CWBody"]))
    terrain = result.get("terrain_context", {}) or {}
    elevation = terrain.get("elevation") or {}
    if terrain.get("status") == "available" and elevation:
        story.append(_paragraph(
            f"<b>Terrain:</b> {escape(str(terrain.get('source', 'Copernicus DEM GLO-30')))} · "
            f"{escape(str(terrain.get('resolution_m', 30)))} m digital surface model. "
            f"Median elevation {escape(str(elevation.get('median_m')))} m; P10–P90 "
            f"{escape(str(elevation.get('p10_m')))}–{escape(str(elevation.get('p90_m')))} m; "
            f"P90–P10 relief {escape(str(elevation.get('p90_minus_p10_relief_m')))} m; "
            f"AOI coverage {escape(str(terrain.get('aoi_coverage_percent')))}%. "
            f"{escape(str(terrain.get('attribution', '')))} "
            f"{escape(str(terrain.get('liability_notice', '')))} "
            "This DSM includes buildings and vegetation; it is not hydrologically conditioned and cannot resolve narrow canals, drainage direction, or flood depth.",
            styles["CWBody"]))
    else:
        story.append(_paragraph(
            f"<b>Terrain:</b> No local Copernicus DEM subset is installed for this area. {escape(str(terrain.get('scope', '')))}",
            styles["CWBody"]))
    crop = result.get("crop_context", {}) or {}
    story.append(_paragraph("Seasonal crop and suitability references", styles["CWSection"]))
    for reference in crop.get("references", []):
        url = str(reference.get("url", ""))
        safe_url = escape(url, {'"': "&quot;"})
        crop_name = escape(str(reference.get("crop", "Crop calendar")))
        scope = escape(str(reference.get("regional_scope", "Regional reference")))
        if safe_url:
            crop_label = f'<link href="{safe_url}" color="#28745f">{crop_name} · BAMIS regional calendar</link>'
        else:
            crop_label = f"{crop_name} · BAMIS regional calendar"
        story.append(_paragraph(f"{crop_label} · {scope}", styles["CWBody"]))

    zoning_rows = crop.get("zoning_data", []) or []
    if zoning_rows:
        zoning_table_rows = [[
            "Crop / BARC zone",
            "BARC classified area (ha)",
            "Very suitable",
            "Suitable",
            "Moderate",
            "Marginal",
            "Not suitable",
        ]]
        class_keys = (
            "very_suitable_ha",
            "suitable_ha",
            "moderately_suitable_ha",
            "marginally_suitable_ha",
            "not_suitable_ha",
        )
        for item in zoning_rows:
            classes = item.get("area_classes_ha", {}) or {}
            def hectares(value: Any) -> str:
                try:
                    return f"{float(value):,.2f}"
                except (TypeError, ValueError):
                    return "N/A"
            zoning_table_rows.append([
                f"{item.get('crop', 'Crop')} · zone {item.get('zone_code', 'N/A')}",
                hectares(item.get("barc_classified_total_area_ha")),
                *(hectares(classes.get(key)) for key in class_keys),
            ])
        zoning_table_rows = [[_paragraph(escape(str(cell)), styles["CWTable"]) for cell in row]
                             for row in zoning_table_rows]
        zoning_table = Table(zoning_table_rows, colWidths=[33*mm, 26*mm, 23*mm, 23*mm, 22*mm, 22*mm, 25*mm],
                             repeatRows=1)
        zoning_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e5eee7")),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#cbd5ce")),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        story.append(zoning_table)
        crop_links = []
        for label, url in (
            ("BARC source tables", crop.get("zoning_source_page")),
            ("BARC methodology", crop.get("suitability_methodology_url")),
            ("License and attribution", crop.get("zoning_license_source")),
        ):
            if url:
                safe_url = escape(str(url)).replace(chr(34), "&quot;")
                crop_links.append(f'<link href="{safe_url}" color="#28745f">{label}</link>')
        attribution = escape(str(crop.get("zoning_attribution", "")))
        license_text = escape(str(crop.get("zoning_license", "license not recorded")))
        source_links = " · ".join(crop_links)
        story.append(_paragraph(
            f"BARC license: {license_text}. {attribution} {source_links}",
            styles["CWBody"]))
        scope_notice = escape(str(crop.get("zoning_scope_notice", "")))
        vintage_notice = escape(str(crop.get("zoning_vintage_notice", "")))
        story.append(_paragraph(f"{scope_notice} {vintage_notice}", styles["CWBody"]))
    else:
        zoning_status = escape(str(crop.get("zoning_data_status", "unavailable")))
        story.append(_paragraph(
            f"No exact BARC upazila area-class row is loaded for this pilot (status: {zoning_status}). "
            "BARC zone codes and crop-suitability areas are shown only where an exact upazila workbook row is available.",
            styles["CWBody"]))
    story.append(_paragraph(
        escape(str(crop.get("notice", "These are regional crop references only; no crop advisory is generated."))),
        styles["CWBody"]))
    nisar = result.get("nisar_context", {}) or {}
    nisar_layers = nisar.get("layers", {}) or {}
    story.append(_paragraph("NISAR L-band context", styles["CWSection"]))
    if nisar.get("status") in {"available", "partial"}:
        nisar_parts = []
        for term in ("HHHH", "HVHV"):
            layer = nisar_layers.get(term) or {}
            if layer:
                nisar_parts.append(
                    f"{escape(str(layer.get('label', term)))} median {escape(str(layer.get('spatial_median_power', 'not available')))} "
                    f"source power units across {escape(str(layer.get('positive_pixel_count', 'not available')))} positive pixels")
        alignment = nisar.get("temporal_alignment") or {}
        alignment_text = ""
        if alignment.get("absolute_difference_days") is not None:
            alignment_text = (f" Acquisition differs from the comparison scene by {alignment['absolute_difference_days']} days; "
                              f"within the five-day timing screen: {bool(alignment.get('within_five_days'))}.")
        scene_time = nisar.get("acquisition_datetime_utc") or "time unavailable"
        story.append(_paragraph(
            f"{escape(str(nisar.get('source', 'NASA-ISRO NISAR')))} acquisition {escape(str(scene_time))} UTC. "
            f"{' · '.join(nisar_parts)}. {escape(str(nisar.get('scope', '')))}{escape(alignment_text)} "
            "These terms are single-date L-band context; they are not fused into the change classes or treated as water/structure findings.",
            styles["CWBody"]))
    else:
        story.append(_paragraph(
            f"No AOI-clipped NISAR L-band context is installed for this area. {escape(str(nisar.get('scope', '')))}",
            styles["CWBody"]))
    diagnostic = result.get("nisar_diagnostic", {}) or {}
    story.append(_paragraph("Co-timed NISAR contextual comparison", styles["CWSection"]))
    if diagnostic.get("status") == "time_matched_context_only":
        candidate = diagnostic.get("candidate_medians", {}) or {}
        other = diagnostic.get("other_valid_medians", {}) or {}
        alignment = diagnostic.get("temporal_alignment", {}) or {}
        story.append(_paragraph(
            f"NISAR acquisition {escape(str(alignment.get('acquisition_datetime_utc', 'time unavailable')))} UTC; "
            f"{escape(str(alignment.get('absolute_difference_days', 'unknown')))} days from the comparison scene. "
            f"At native {escape(str(diagnostic.get('source_resolution_m', 'unknown')))} m pixels, "
            f"{escape(str(diagnostic.get('candidate_pixel_count', 0)))} candidate pixels and "
            f"{escape(str(diagnostic.get('other_valid_pixel_count', 0)))} other valid analysis pixels were compared. "
            f"Median HH/HV contrast: candidates {escape(str(candidate.get('hh_hv_contrast_median_db', 'unavailable')))} dB; "
            f"other pixels {escape(str(other.get('hh_hv_contrast_median_db', 'unavailable')))} dB; "
            f"difference {escape(str(diagnostic.get('candidate_minus_other_hh_hv_contrast_db', 'unavailable')))} dB. "
            "This descriptive single-date comparison does not change the screen, class, area, or confidence; "
            "the NISAR pixels are not independent samples and the contrast is not locally calibrated.",
            styles["CWBody"]))
    else:
        alignment = diagnostic.get("temporal_alignment", {}) or {}
        gap = alignment.get("absolute_difference_days")
        gap_text = f" The nearest local pair is {gap} days from the comparison scene." if gap is not None else ""
        story.append(_paragraph(
            f"No usable co-timed NISAR comparison was available for this analysis.{escape(gap_text)} "
            f"{escape(str(diagnostic.get('reason', 'A matching local HH/HV scene within five days is required.')))} "
            "NISAR does not affect the paired-scene screen.",
            styles["CWBody"]))
    story += [_paragraph("Known limitations", styles["CWSection"])]
    for limitation in result.get("limitations", []):
        story.append(_paragraph(f"- {escape(limitation)}", styles["CWBody"]))
    document.build(story)
    return buffer.getvalue()
