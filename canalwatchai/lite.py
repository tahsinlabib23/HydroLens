"""The light version: one small page of plain HTML (a few KB), no scripts, pictures or fonts to load."""
from __future__ import annotations

from html import escape
from typing import Any
from urllib.parse import quote, urlencode

from . import area_words, areas, link_preview

_TONE = {"danger": ("#b91c1c", "#fff"), "warn": ("#c2410c", "#fff"), "watch": ("#fde047", "#1c1917"), "ok": ("#047857", "#fff"),
         "unknown": ("#475569", "#fff")}
_CSS = """body{margin:0;background:#f4f7f5;color:#14211c;font:18px/1.55 "Noto Sans Bengali","Nirmala UI",sans-serif}
main{max-width:640px;margin:auto;padding:12px}h1{font-size:22px;margin:8px 0}h2{font-size:19px;margin:18px 0 6px}
a{color:#0a4a3c}.card{background:#fff;border:1px solid #cbd5d0;border-radius:10px;padding:12px;margin:10px 0}
.band{border-radius:10px 10px 0 0;padding:12px;margin:10px 0 0;font-size:21px;font-weight:bold}.band+.card{margin-top:0;border-radius:0 0 10px 10px}
input,button{font:inherit;padding:10px;border-radius:8px;border:1px solid #64748b;box-sizing:border-box}input{width:100%;margin:4px 0 8px}
button{background:#0a4a3c;color:#fff;border:0;width:100%}ul,ol{padding-left:24px;margin:6px 0}li{margin:8px 0}li a{display:inline-block;padding:4px 0}
p{margin:6px 0}small{color:#475569;font-size:15px}textarea{width:100%;box-sizing:border-box;font:16px/1.5 inherit;padding:8px;min-height:180px}"""


def _link(lang: str, **query: str) -> str:
    return escape("/lite?" + urlencode({"lang": lang, **{k: v for k, v in query.items() if v}}))


def _rows(rows: list[dict[str, Any]], lang: str) -> str:
    say = area_words.say_in(lang)
    kinds = {"union": say("union", "ইউনিয়ন"), "upazila": say("upazila", "উপজেলা"), "district": say("district", "জেলা")}
    out = []
    for a in rows:
        name, within = (a["name_bn"], a["within_bn"]) if lang == "bn" else (a["name"], a["within"])
        count = f" · {say('warnings', 'সতর্কতা')}: {area_words.num(a['warnings'], lang)}" if a["warnings"] else ""
        out.append(f'<li><a href="{_link(lang, area=a["id"])}">{escape(name)}</a> <small>{kinds[a["kind"]]}'
                   f'{", " + escape(within) if within else ""}{count}</small></li>')
    return f"<ul>{''.join(out)}</ul>"


def _area(a: dict[str, Any], lang: str) -> str:
    say = area_words.say_in(lang)
    answer, (band, ink) = a["answer"][lang], _TONE[a["answer"][lang]["tone"]]
    name, within = (a["name_bn"], a["within_bn"]) if lang == "bn" else (a["name"], a["within"])
    out = [f"<h1>{escape(name)}{', ' + escape(within) if within else ''}</h1>",
           f'<div class="band" style="background:{band};color:{ink}">{escape(answer["title"])}</div><div class="card">',
           *(f"<p>{escape(x)}</p>" for x in answer["lines"]),
           f"<p><b>{say('What to do:', 'কী করবেন:')}</b> {escape(answer['todo'])}</p><p><small>{escape(answer['note'])}</small></p></div>"]
    for kind, head in (("bank", say("Riverbanks to check first", "যে পাড়গুলো আগে দেখবেন")), ("pond", say("Ponds to check first", "যে পুকুরগুলো আগে দেখবেন"))):
        visits = a["visits"][kind][:5]
        if visits:
            sheet = f"/api/v1/areas/{quote(a['id'])}/field-sheet.pdf?kind={kind}&amp;lang={lang}"
            out.append(f"<h2>{head}</h2><ol>" + "".join(
                f'<li><b>{escape(s[f"name_{lang}"])}</b>, {escape(s[f"where_{lang}"])}<br>{escape(s[f"why_{lang}"])}<br>'
                f'<a href="{escape(s["directions"])}" rel="noreferrer">{say("Directions", "পথ দেখুন")}</a></li>' for s in visits)
                + f'</ol><p><a href="{sheet}">{say("Field-check sheet to print (PDF)", "ছাপানোর কাগজ (পিডিএফ)")}</a></p>')
    out.append(f"<p>{escape(a['checks'][lang])}</p>")
    if a["below"]:
        out.append(f"<h2>{say('Areas with warnings here', 'এখানে যেসব এলাকায় সতর্কতা আছে')}</h2>{_rows(a['below'], lang)}")
    out.append(f"<h2>{say('Message to forward', 'পাঠানোর জন্য বার্তা')}</h2><p><small>{say('Press and hold the text to copy it.', 'লেখাটি চেপে ধরে কপি করুন।')}</small></p>"
               f'<textarea readonly aria-label="{say("Message to forward", "পাঠানোর জন্য বার্তা")}">{escape(a["message"][lang])}</textarea>'
               f'<p><a rel="noreferrer" href="https://wa.me/?text={quote(a["message"][lang])}">{say("Send with WhatsApp", "হোয়াটসঅ্যাপে পাঠান")}</a></p>')
    return "".join(out)


def render(lang: str, *, q: str = "", area: dict[str, Any] | None = None, missing: bool = False, base: str = "") -> str:
    say, other = area_words.say_in(lang), "en" if lang == "bn" else "bn"
    body = [f'<p><a href="{_link(lang)}"><b>HydroLens</b></a> · {say("light version", "হালকা সংস্করণ")} · '
            f'<a lang="{other}" href="{_link(other, q=q, area=area["id"] if area else "")}">{"English" if lang == "bn" else "বাংলা"}</a> · '
            f'<a href="/">{say("full site", "পুরো সাইট")}</a></p>']
    if area:
        body.append(_area(area, lang))
    else:
        body.append(f"<h1>{say('Is my area at risk?', 'আমার এলাকা কি ঝুঁকিতে?')}</h1>")
        if missing:
            body.append(f"<p>{say('That area was not found.', 'এই এলাকাটি পাওয়া যায়নি।')}</p>")
    body.append(f'<form class="card" action="/lite"><input type="hidden" name="lang" value="{lang}">'
                f'<label for="q">{say("Name of your union, upazila or district", "আপনার ইউনিয়ন, উপজেলা বা জেলার নাম")}</label>'
                f'<input id="q" name="q" value="{escape(q, quote=True)}" maxlength="80" autocomplete="off"><button>{say("Search", "খুঁজুন")}</button></form>')
    if q and not area:
        found = areas.search(q)
        body.append(_rows(found, lang) if found else
                    f"<p>{say('Nothing found. Try the name of the upazila.', 'কিছু পাওয়া যায়নি। উপজেলার নাম লিখে দেখুন।')}</p>")
    if not area and not q:
        body.append(f"<h2>{say('Districts with warnings', 'যেসব জেলায় সতর্কতা আছে')}</h2>{_rows(areas.below(), lang)}")
    body.append(f"<p><small>{escape(area_words.warning(lang))} {say('Flood warnings: call 1090.', 'বন্যার সতর্কবার্তা: ১০৯০ নম্বরে ফোন করুন।')}</small></p>")
    title = f"{(area['name_bn'] if lang == 'bn' else area['name']) + ' · ' if area else ''}HydroLens"
    path = "/lite?" + urlencode({"lang": lang, **({"area": area["id"]} if area else {})})
    card = link_preview.tags(*link_preview.words(lang, area, "area"), base, path)
    return (f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f"<title>{escape(title)}</title>{card}<style>{_CSS}</style></head><body><main>{''.join(body)}</main></body></html>")
