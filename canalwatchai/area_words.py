"""The plain words about an area or a spot, in Bangla and English: for the page, the light version, the paper sheets and the
message people forward. Same rounding and the same sentences as frontend/src/utils/placeAnswer.ts."""
from __future__ import annotations

from typing import Any, Callable

from . import bangla_names, place_summary

LANGS = ("bn", "en")
_DIGITS = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")
Say = Callable[[str, str], str]


def say_in(lang: str) -> Say:
    return lambda en, bn: bn if lang == "bn" else en


def num(value: Any, lang: str) -> str:
    text = f"{value:,}" if isinstance(value, int) and abs(value) >= 10_000 else str(value)
    return text.translate(_DIGITS) if lang == "bn" else text


def about(n: float | None) -> int | None:
    """People are estimates, so exact figures would promise too much."""
    if n is None:
        return None
    step = 10 if n < 100 else 50 if n < 1000 else 100
    return int(n / step + 0.5) * step


def people(low: float | None, high: float | None, lang: str) -> str:
    say = say_in(lang)
    if low is None or high is None:
        return say("number of people not known", "মানুষের সংখ্যা জানা নেই")
    a, b = about(low), about(high)
    show = lambda n: num(f"{n:,}", lang)  # noqa: E731
    if b == 0:
        return say("no people counted", "কোনো মানুষ গোনা হয়নি") if high < 1 else say("fewer than 10 people", "১০ জনের কম মানুষ")
    if a == b:
        return say(f"about {show(a)} people", f"প্রায় {show(a)} জন মানুষ")
    if a == 0:
        return say(f"up to about {show(b)} people", f"সর্বোচ্চ প্রায় {show(b)} জন মানুষ")
    return say(f"about {show(a)} to {show(b)} people", f"প্রায় {show(a)} থেকে {show(b)} জন মানুষ")


def in_ten(pct: float, lang: str) -> str:
    n = int(pct / 10 + 0.5)
    say = say_in(lang)
    if n < 1:
        return say("fewer than 1 in 10", "১০টির মধ্যে ১টিরও কম")
    if n > 9:
        return say("more than 9 in 10", "১০টির মধ্যে ৯টিরও বেশি")
    return say(f"about {n} in 10", f"১০টির মধ্যে প্রায় {num(n, lang)}টি")


def warning(lang: str) -> str:
    return say_in(lang)("Early warning from satellites, not an official warning.",
                        "স্যাটেলাইটের প্রাথমিক সতর্কতা, সরকারি সতর্কবার্তা নয়।")


_SIDES = {"west": ("west bank", "পশ্চিম পাড়"), "east": ("east bank", "পূর্ব পাড়"), "north": ("north bank", "উত্তর পাড়"),
          "south": ("south bank", "দক্ষিণ পাড়"), "char_w": ("west edge of a char", "চরের পশ্চিম কিনারা"),
          "char_e": ("east edge of a char", "চরের পূর্ব কিনারা"), "char_n": ("north edge of a char", "চরের উত্তর কিনারা"),
          "char_s": ("south edge of a char", "চরের দক্ষিণ কিনারা")}


def spot_name(s: dict[str, Any], lang: str) -> str:
    """'Jamuna, west bank' or 'Pond or wetland'."""
    if s["kind"] == "pond":
        return say_in(lang)("Pond or wetland", "পুকুর বা জলাভূমি")
    river = str(s["p"].get("reach") or "").split(" · ")[0]
    side = _SIDES.get(s["p"]["bank"], ("riverbank", "নদীর পাড়"))
    return f"{bangla_names.to_bangla(river) or river}, {side[1]}" if lang == "bn" else f"{river}, {side[0]}"


def spot_why(s: dict[str, Any], lang: str) -> str:
    p, say = s["p"], say_in(lang)
    if s["kind"] == "bank":
        odds = in_ten(p["p_retreat_gt50m_pct"], lang)
        return say(f"{odds[0].upper()}{odds[1:]} banks like this lose more than 50 m of land in a year. "
                   f"Close by: {people(p.get('people_low'), p.get('people_high'), lang)}.",
                   f"এমন {odds} পাড়ে এক বছরে ৫০ মিটারের বেশি জমি ভাঙে। কাছে থাকে: {people(p.get('people_low'), p.get('people_high'), lang)}।")
    size = num(max(1, round((p.get("area_m2") or 0) / 40.47)), lang)
    dry = p.get("recheck_status") == "still_dry"
    return say(f"The water seems to be gone: about {size} decimals." + (" It was still dry after the last monsoon." if dry else ""),
               f"পানি আর নেই বলে মনে হচ্ছে: প্রায় {size} শতাংশ জমি।" + (" গত বর্ষার পরও শুকনা ছিল।" if dry else ""))


def answer(f: dict[str, Any], lang: str) -> dict[str, Any]:
    """Tone, title, lines, what to do and the small print for an area; the same parts as placeAnswer.ts."""
    say, n = say_in(lang), lambda v: num(v, lang)
    b, p = f["banks"], f["ponds"]
    here = f["name_bn"] if lang == "bn" else f["name"]
    lines: list[str] = []
    note: list[str] = []
    title, tone = say("Not watched yet", "এখনো নজরদারি নেই"), "unknown"
    high = bool(b and b["level"] in place_summary.LEVELS[2:])
    if b:
        odds = in_ten(b["chance_pct"], lang)
        if high:
            tone = "danger" if b["level"] == "very_high" else "warn"
            title = say("Very high risk of erosion", "ভাঙনের ঝুঁকি খুব বেশি") if tone == "danger" else say("High risk of erosion", "ভাঙনের ঝুঁকি বেশি")
            if b["high_stretches"] / b["stretches"] < 0.25:
                title += say(" in a few spots", " (কয়েকটি জায়গায়)")
            lines.append(say(f"At the worst spot, the river may take more than 50 m of land within a year. {odds[0].upper()}{odds[1:]} banks like this lose that much.",
                             f"সবচেয়ে ঝুঁকির জায়গায় নদী এক বছরের মধ্যে ৫০ মিটারের বেশি জমি ভাঙতে পারে। এমন {odds} পাড়ে এতটা ভাঙে।"))
            if b["people_high"] is None:
                lines.append(say("We do not know how many people live near the high-risk banks.", "উচ্চ ঝুঁকির পাড়গুলোর কাছে কত মানুষ থাকে তা জানা নেই।"))
            elif about(b["people_high"]) == 0:
                lines.append(say("Almost no homes were counted near the high-risk banks.", "উচ্চ ঝুঁকির পাড়গুলোর কাছে প্রায় কোনো বাড়ি গোনা হয়নি।"))
            else:
                near = people(b["people_low"], b["people_high"], lang)
                lines.append(say(f"Near all the high-risk banks here: {near}.", f"এখানকার উচ্চ ঝুঁকির সব পাড়ের কাছে থাকে {near}।"))
            if b.get("schools"):
                lines.append(say(f"Schools close to these banks: {b['schools']}.", f"এসব পাড়ের কাছে স্কুল: {n(b['schools'])}টি।"))
        else:
            tone = "watch" if b["level"] == "moderate" else "ok"
            title = say("Medium risk of erosion", "ভাঙনের ঝুঁকি মাঝারি") if tone == "watch" else say("Low risk of erosion", "ভাঙনের ঝুঁকি কম")
            lines.append(say(f"Even at the worst spot, only {odds} banks like this lose more than 50 m of land in a year.",
                             f"সবচেয়ে ঝুঁকির জায়গাতেও এমন {odds} পাড়ে এক বছরে ৫০ মিটারের বেশি জমি ভাঙে।"))
        note.append(say(f"{b['high_stretches']} of the {b['stretches']} stretches of bank checked here are high risk. Newest picture: {b['last_year']}.",
                        f"এখানে দেখা {n(b['stretches'])}টি পাড়-অংশের মধ্যে {n(b['high_stretches'])}টি উচ্চ ঝুঁকির। সর্বশেষ ছবি: {n(b['last_year'])}।"))
        if b["less_sure"]:
            note.append(say("On this river the score is less sure.", "এই নদীতে হিসাবটি কম নিশ্চিত।"))
        if f["kind"] != "place":
            note.append(say("Only the big rivers are checked, and not every bank.", "শুধু বড় নদী দেখা হয়, তাও সব পাড় নয়।"))
    open_ponds = p["strong"] + p["weaker"] if p else 0
    if p:
        if open_ponds:
            lines.append(say(f"{open_ponds} ponds or wetlands seem to have lost their water.", f"{n(open_ponds)}টি পুকুর বা জলাভূমির পানি আর নেই বলে মনে হচ্ছে।")
                         if open_ponds > 1 else say("1 pond or wetland seems to have lost its water.", "১টি পুকুর বা জলাভূমির পানি আর নেই বলে মনে হচ্ছে।"))
            weak, strong = p["weaker_right_in_10"], p["strong_right_in_10"]
            if p["strong"] and p["weaker"] and weak and strong:
                lines.append(say(f"Of 10 weaker warnings like these, about {weak} are right; of 10 stronger ones, about {strong}.",
                                 f"এমন ১০টি দুর্বল সতর্কতার প্রায় {n(weak)}টি ঠিক, ১০টি জোরালো সতর্কতার প্রায় {n(strong)}টি।"))
            elif right := strong if p["strong"] else weak:
                lines.append(say(f"Of 10 warnings like these, about {right} are right.", f"এমন ১০টি সতর্কতার প্রায় {n(right)}টি ঠিক।"))
            if not high:
                title, tone = say("Some ponds may be filling up", "কিছু পুকুর ভরাট হচ্ছে বলে মনে হয়"), "watch"
        elif not b:
            title, tone = say("No pond loss seen", "পুকুর ভরাট চোখে পড়েনি"), "ok"
            lines.append(say("The satellites flagged no pond or wetland here.", "স্যাটেলাইট এখানে কোনো পুকুর বা জলাভূমি চিহ্নিত করেনি।"))
    if high:
        todo = say("Go and look at the bank. If it is breaking, tell the union council or the Water Development Board (BWDB).",
                   "গিয়ে পাড় দেখুন। ভাঙতে থাকলে ইউনিয়ন পরিষদ বা পানি উন্নয়ন বোর্ডকে (পাউবো) জানান।")
    elif open_ponds:
        todo = say("Go and look. If someone is filling a pond or canal, tell the union council or the upazila office.",
                   "গিয়ে দেখুন। কেউ পুকুর বা খাল ভরাট করলে ইউনিয়ন পরিষদ বা উপজেলা অফিসে জানান।")
    elif b:
        todo = say("Look at the bank after each monsoon. The river can still change.", "প্রতি বর্ষার পর পাড় দেখুন। নদী এরপরও বদলাতে পারে।")
    elif p:
        todo = say("Keep an eye on the ponds and canals, and report what you see.", "পুকুর ও খালের দিকে নজর রাখুন, কিছু দেখলে জানান।")
    else:
        lines.append(say(f"HydroLens has no riverbank or pond check for {here} yet. That does not mean it is safe.",
                         f"{here} এলাকার নদীতীর বা পুকুরের কোনো হিসাব HydroLens-এ এখনো নেই। এর মানে এই নয় যে জায়গাটি নিরাপদ।"))
        todo = say("If you see erosion or filling, tell the union council. For flood warnings call 1090 (FFWC).",
                   "ভাঙন বা ভরাট দেখলে ইউনিয়ন পরিষদকে জানান। বন্যার সতর্কবার্তার জন্য ১০৯০ নম্বরে ফোন করুন।")
    note.append(warning(lang))
    return {"tone": tone, "title": title, "lines": lines, "todo": todo, "note": " ".join(note)}


def checks_line(score: dict[str, Any], lang: str) -> str:
    """'People checked 40 of these spots on the ground. At 28 they found what the satellites warned of.'"""
    say = say_in(lang)
    clear = score["found"] + score["not_found"]
    if not clear:
        return say("Nobody has checked these spots on the ground yet.", "এই জায়গাগুলো এখনো কেউ মাঠে গিয়ে দেখেননি।")
    return say(f"Checked on the ground: {clear} {'spot' if clear == 1 else 'spots'}. At {score['found']} the warning was right.",
               f"মাঠে দেখা হয়েছে: {num(clear, lang)}টি জায়গা। এর মধ্যে {num(score['found'], lang)}টিতে সতর্কতা ঠিক ছিল।")


def message(f: dict[str, Any], lang: str, url: str = "") -> str:
    """A short text to forward on WhatsApp or read aloud."""
    say, a = say_in(lang), answer(f, lang)
    name, within = (f["name_bn"], f["within_bn"]) if lang == "bn" else (f["name"], f["within"])
    out = [f"{name}{', ' + within if within else ''}", a["title"] + say(".", "।"), *a["lines"], f"{say('What to do:', 'কী করবেন:')} {a['todo']}",
           warning(lang) + " " + say("Flood warnings: call 1090.", "বন্যার সতর্কবার্তা: ১০৯০ নম্বরে ফোন করুন।"), "HydroLens" + (f" {url}" if url else "")]
    return "\n".join(out)
