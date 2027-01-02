"""New serious warnings since the last look, as a feed NGOs and offices can follow (RSS or JSON).

The list of warnings seen so far is kept in a file. The weekly refresh adds the ones that are new: a very-high-risk bank or a
strong pond warning with none of its kind seen close by before. The maps are drawn a little differently each year, so places are
compared by distance, not by code.
"""
from __future__ import annotations

import json
import os
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from . import area_words, areas, settings

SAME_M = {"bank": 300, "pond": 150}
DHAKA = timezone(timedelta(hours=6))


def log_path() -> Path:
    return settings.DATA_DIR / "refresh" / "warnings_seen.json"


def _serious(s: dict[str, Any]) -> bool:
    return areas.is_warning(s) and (s["p"].get("level") == "very_high" if s["kind"] == "bank" else s["p"].get("tier") == "strong")


def _read() -> list[dict[str, Any]] | None:
    """None before the first look. A damaged file is an error, so that it is not taken for a first look."""
    return json.loads(log_path().read_text(encoding="utf-8"))["seen"] if log_path().is_file() else None


def update(today: date) -> dict[str, int]:
    """Add the serious warnings not seen before. The first look only notes what is already there."""
    seen = _read()
    first, seen = seen is None, seen or []
    known = defaultdict(list)
    for s in seen:
        known[s["kind"]].append((s["lat"], s["lon"]))
    new = [s for s in areas.spots() if _serious(s)
           and all(areas._metres(s["lat"], s["lon"], *k) > SAME_M[s["kind"]] for k in known[s["kind"]])]
    if new or (first and areas.spots()):
        seen += [{"kind": s["kind"], "lat": s["lat"], "lon": s["lon"], "union": s["union"], "on": today.isoformat(), "first": first} for s in new]
        path = log_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix(".tmp")
        part.write_text(json.dumps({"seen": seen}, separators=(",", ":")), encoding="utf-8")
        os.replace(part, path)
    return {"new": 0 if first else len(new), "seen": len(seen)}


def _text(district: dict[str, Any], rows: list[dict[str, Any]], lang: str) -> tuple[str, str]:
    say, num = area_words.say_in(lang), lambda n: area_words.num(n, lang)
    name = "name_bn" if lang == "bn" else "name"
    parts = []
    for kind, one, many, bn in (("bank", "very high-risk stretch of riverbank", "very high-risk stretches of riverbank", "টি খুব বেশি ঝুঁকির নদীর পাড়"),
                                ("pond", "pond that seems to be filled", "ponds that seem to be filled", "টি পুকুর ভরাট হচ্ছে বলে মনে হয়")):
        n = sum(r["kind"] == kind for r in rows)
        if n:
            parts.append(say(f"{n} {one if n == 1 else many}", f"{num(n)}{bn}"))
    when = say("already known when this list began", "এই তালিকা শুরুর সময় থেকেই জানা") if rows[0]["first"] else say("new", "নতুন")
    unions: dict[str, int] = defaultdict(int)
    for r in rows:
        unions[r["union"]] += 1
    places = ", ".join(f"{areas.names(areas.get(u))[name]} ({num(n)})" for u, n in sorted(unions.items(), key=lambda x: -x[1]) if areas.get(u))
    title = f"{areas.names(district)[name]}: {', '.join(parts)} ({when})"
    return title, f"{say('Unions', 'ইউনিয়ন')}: {places}{say('.', '।')} {area_words.warning(lang)}"


def entries(base: str, lang: str, district: str | None = None) -> list[dict[str, Any]]:
    """One entry per district and day, the newest first."""
    groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
    for s in _read() or []:
        if s["union"]:
            groups[s["on"], ".".join(s["union"].split(".")[:2])].append(s)
    out = []
    for (day, area_id), rows in sorted(groups.items(), key=lambda g: (g[0][0], len(g[1])), reverse=True):
        area = areas.get(area_id)
        if area is None or (district and district != area_id):
            continue
        title, text = _text(area, rows, lang)
        at = datetime.combine(date.fromisoformat(day), time(10), DHAKA)
        out.append({"id": f"hydrolens-{day}-{area_id}", "url": f"{base}/lite?area={area_id}&lang={lang}", "title": title, "content_text": text,
                    "date_published": at.isoformat(), "_at": at})
    return out[:200]


def json_feed(base: str, lang: str, district: str | None = None) -> dict[str, Any]:
    return {"version": "https://jsonfeed.org/version/1.1", "title": "HydroLens", "language": lang, "home_page_url": f"{base}/lite?lang={lang}",
            "items": [{k: v for k, v in e.items() if k != "_at"} for e in entries(base, lang, district)]}


def rss(base: str, lang: str, district: str | None = None) -> str:
    about = area_words.say_in(lang)("New serious riverbank and pond warnings, by district. Checked every week.",
                                    "জেলা অনুযায়ী নদীর পাড় ও পুকুরের নতুন গুরুতর সতর্কতা। প্রতি সপ্তাহে দেখা হয়।")
    items = "".join(f"<item><title>{escape(e['title'])}</title><link>{escape(e['url'])}</link><guid isPermaLink=\"false\">{e['id']}</guid>"
                    f"<pubDate>{format_datetime(e['_at'])}</pubDate><description>{escape(e['content_text'])}</description></item>"
                    for e in entries(base, lang, district))
    return (f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>HydroLens</title><link>{escape(base)}/lite?lang={lang}</link>'
            f"<description>{escape(about)}</description><language>{lang}</language>{items}</channel></rss>")
