"""One ground-truth table for canal / pond change labels, with where every label came from.

Sources (merged by point id; a later source overrides an earlier one):
  1. claude_labels.txt                 first-pass visual label by Claude on Esri Wayback before/after images
  2. canal_strict/*_labelled.csv       Claude visual passes on the strict / detection sheets
  3. user_checks.csv                   the user's own verdicts on the review page ("agree" keeps the label above)
  4. observations table                reports a reviewer marked field_verified (GPS point <= 30 m, dated)

Each row records the label, who decided it (`decided_by`: user / claude / field), how the point was sampled
(`stratum`: random strata, active, detector, strict sheets, field report), the image dates, the water-body size,
and `used_by`: which models / tests already used it, so a new model can be compared on points the current one
never saw. Written to .data/ground_truth/canal_pond_points.csv (+ summary.json).

    .venv\\Scripts\\python.exe -m canalwatchai.ground_truth
"""
from __future__ import annotations

import csv
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import settings

LAB = settings.DATA_DIR / "research" / "canal_labels"
STRICT = settings.DATA_DIR / "research" / "canal_strict"
OUT_DIR = settings.DATA_DIR / "ground_truth"
OUT_CSV = OUT_DIR / "canal_pond_points.csv"
REAL, NOT = ("filled", "choked"), ("water", "field")
LABELS = REAL + NOT + ("notwater", "unclear")
FIELD_CATEGORY = {"bare_fill": "filled", "built_surface": "filled", "vegetation_covered_waterway": "choked",
                  "open_water": "water", "seasonal_waterway": "field", "unchanged_reference": "water"}
MAX_ACCURACY_M = 30.0
# not a fair sample: picked by the pond model itself, or found by eye while checking. Train on them, never score on them
TRAIN_ONLY_STRATA = {"queue_flagged", "visual_found"}
POND_HA = (0.3, 100.0)
COLUMNS = ["vid", "site", "lon", "lat", "label", "decided_by", "label_history", "stratum", "before_date", "after_date",
           "analysis_id", "water_body_ha", "used_by", "blind_review", "accuracy_m", "observed_at"]


def _iso(d: str) -> str:
    d = str(d or "")
    return f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 and d.isdigit() else d[:10]


def _csv(path: Path) -> list[dict[str, str]]:
    return list(csv.DictReader(open(path, encoding="utf-8"))) if path.is_file() else []


def _used_by() -> dict[str, set[str]]:
    used: dict[str, set[str]] = {}
    pond = LAB / "pond_loss_used_vids.json"
    if pond.is_file():  # written by build_pond_loss_layers / pond_retrain_compare when a pond model is trained
        for vid in json.loads(pond.read_text(encoding="utf-8")):
            used.setdefault(vid, set()).add("pond_loss_v1")
    hand = LAB / "unet_hand_eval.json"
    if hand.is_file():
        for p in json.loads(hand.read_text(encoding="utf-8")).get("points", []):
            used.setdefault(p["vid"], set()).add("unet_hand_eval")
    ts_dir = LAB / "timeseries"
    if ts_dir.is_dir():
        for f in ts_dir.glob("*.json"):
            for vid in json.loads(f.read_text(encoding="utf-8")).get("points", {}):
                used.setdefault(vid, set()).add("timeseries_test")
    return used


def field_rows(obs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Field-verified, dated reports with a GPS point accurate to MAX_ACCURACY_M, mapped to canal labels."""
    out = []
    for r in obs:
        if r.get("status") != "field_verified" or r.get("category") not in FIELD_CATEGORY:
            continue
        g = r.get("geometry_json") or {}
        acc = r.get("accuracy_m")
        if g.get("type") != "Point" or acc is None or float(acc) > MAX_ACCURACY_M:
            continue
        lon, lat = g["coordinates"][:2]
        out.append({"vid": f"obs_{str(r['id'])[:8]}", "site": r["region_id"], "lon": round(float(lon), 6),
                    "lat": round(float(lat), 6), "label": FIELD_CATEGORY[r["category"]], "decided_by": "field",
                    "label_history": f"field:{FIELD_CATEGORY[r['category']]}", "stratum": "field_report",
                    "accuracy_m": float(acc), "observed_at": r.get("observed_at") or ""})
    return out


def build(obs: list[dict[str, Any]] | None = None, write: bool = True) -> dict[str, Any]:
    rows: dict[str, dict[str, Any]] = {}
    for p in _csv(LAB / "sample_points.csv"):
        rows[p["vid"]] = {"vid": p["vid"], "site": p["site"], "lon": float(p["lon"]), "lat": float(p["lat"]),
                          "stratum": p.get("stratum") or "", "before_date": _iso(p.get("d1")), "after_date": _iso(p.get("d2")),
                          "analysis_id": p.get("analysis_id") or "", "label": "", "decided_by": "", "label_history": ""}

    def set_label(vid: str, label: str, who: str, base: dict[str, Any] | None = None) -> None:
        if label not in LABELS:
            return
        r = rows.setdefault(vid, base or {"vid": vid})
        r["label"], r["decided_by"] = label, who
        r["label_history"] = (r.get("label_history") + ";" if r.get("label_history") else "") + f"{who}:{label}"

    for line in (LAB / "claude_labels.txt").read_text(encoding="utf-8").splitlines() if (LAB / "claude_labels.txt").is_file() else []:
        parts = line.split()
        if len(parts) >= 2:
            set_label(parts[0], parts[1], "claude")
    for name, stratum in (("visual_sheet_labelled.csv", "strict_visual"), ("visual_sheet_r2_labelled.csv", "strict_visual_r2"),
                          ("detect_sheet_labelled.csv", "strict_detect")):
        for p in _csv(STRICT / name):
            base = {"vid": p["vid"], "site": p["site"], "lon": float(p["lon"]), "lat": float(p["lat"]), "stratum": stratum,
                    "before_date": p.get("before", ""), "after_date": p.get("after", ""), "analysis_id": "", "label_history": ""}
            set_label(p["vid"], p.get("label", ""), "claude", base)
    blind_at: set[str] = set()
    for p in _csv(LAB / "user_checks.csv"):
        v = (p.get("verdict") or p.get("your_check") or "").strip()
        if p.get("blind") == "1":
            blind_at.add(p["vid"])
        if v in ("", "agree"):
            if v == "agree" and p["vid"] in rows and rows[p["vid"]].get("label"):
                rows[p["vid"]]["decided_by"] = "user"
                rows[p["vid"]]["label_history"] += ";user:agree"
            continue
        set_label(p["vid"], v, "user")

    for f in field_rows(obs or []):
        rows[f["vid"]] = f

    size = json.loads((LAB / "water_body_size.json").read_text()) if (LAB / "water_body_size.json").is_file() else {}
    used = _used_by()
    out = []
    for vid, r in rows.items():
        if not r.get("label"):
            continue  # sampled but not judged yet (e.g. the detector round awaiting review)
        r["water_body_ha"] = size.get(vid, {}).get("body_ha", "")
        r["used_by"] = ",".join(sorted(used.get(vid, set())))
        r["blind_review"] = 1 if vid in blind_at else ""
        out.append({c: r.get(c, "") for c in COLUMNS})
    out.sort(key=lambda r: r["vid"])
    usable = [r for r in out if r["label"] in REAL + NOT]
    summary = {
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "points": len(out), "usable_real_or_not": len(usable),
        "by_label": dict(Counter(r["label"] for r in out)),
        "by_decided_by": dict(Counter(r["decided_by"] for r in out)),
        "by_stratum": dict(Counter(r["stratum"] for r in out)),
        "sites": len({r["site"] for r in out}),
        "pond_sized_usable": sum(1 for r in usable if r["water_body_ha"] != "" and POND_HA[0] <= float(r["water_body_ha"]) <= POND_HA[1]),
        "awaiting_review": sum(1 for r in rows.values() if not r.get("label")),
        "not_yet_used_by_any_model": sum(1 for r in usable if not r["used_by"]),
    }
    if write:
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        with OUT_CSV.open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=COLUMNS)
            w.writeheader()
            w.writerows(out)
        (OUT_DIR / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    return {"rows": out, "summary": summary}


def load(path: Path = OUT_CSV) -> list[dict[str, str]]:
    return _csv(path)


def main() -> None:
    from sqlalchemy import select
    from .database import engine, observations, row_dict
    with engine.connect() as conn:
        obs = [row_dict(r) for r in conn.execute(select(observations)).all()]
    print(json.dumps(build(obs)["summary"], indent=1))


if __name__ == "__main__":
    main()
